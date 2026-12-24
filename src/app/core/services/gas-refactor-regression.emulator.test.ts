import '@angular/compiler';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, serverTimestamp, setDoc, terminate,
} from 'firebase/firestore';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';
import { StateService } from './state.service';
import { StatsService } from './stats.service';
import { MasterDeviceService } from '../../features/config/master-device.service';
import { MatrixTypeService } from '../../features/config/matrix-type.service';
import { SampleDescriptionMasterService } from '../../features/config/sample-description-master.service';
import { RecipeService } from '../../features/recipes/recipe.service';
import { StandardCodeRegistryService } from '../../features/standards/services/standard-code-registry.service';
import { StandardImportService } from '../../features/standards/services/standard-import.service';

// Regression coverage for commit 1ebc0658. Runs only against a loopback
// emulator with synthetic data; the owner token bypasses Security Rules, which
// have their own suites.
const host = process.env['FIRESTORE_EMULATOR_HOST'];
assert.ok(host && /^(127\.0\.0\.1|localhost):\d+$/.test(host), 'FIRESTORE_EMULATOR_HOST must be a loopback emulator');
const [hostname, port] = host.split(':');

const app = initializeApp({ projectId: process.env['GCLOUD_PROJECT'] || 'demo-lims-regression' }, 'gas-refactor');
const db = getFirestore(app);
connectFirestoreEmulator(db, hostname, Number(port), { mockUserToken: 'owner' });
after(async () => {
  await terminate(db);
  await deleteApp(app);
});

let sequence = 0;
function workspace() {
  const APP_ID = `gas-refactor-${Date.now()}-${sequence++}`;
  const base = `artifacts/${APP_ID}`;
  return {
    APP_ID,
    ref: (path: string) => doc(db, `${base}/${path}`),
    read: async (path: string) => (await getDoc(doc(db, `${base}/${path}`))).data(),
    list: async (path: string) => (await getDocs(collection(db, `${base}/${path}`))).docs.map(row => row.data()),
  };
}

const user = { uid: 'tester', email: 'tester@example.test', displayName: 'Tester' };
const activityEvents = {
  createRef: (id = `event-${sequence++}`) => ({ id }),
  build: () => ({}),
  setInTransaction() {},
  setInBatch() {},
};

function stateHarness(space: ReturnType<typeof workspace>, sops: unknown[]) {
  const toasts: string[] = [];
  const auth = {
    canApprove: () => true,
    canRunBatch: () => true,
    getRequestScope: () => 'session',
    currentUser: () => user,
  };
  const statsService: any = Object.assign(Object.create(StatsService.prototype), {
    fb: { db, APP_ID: space.APP_ID },
    auth,
    reconciliationPromise: null,
    // Keep the opportunistic retry out of the way; tests reconcile explicitly.
    lastReconciliationAttempt: Number.MAX_SAFE_INTEGER,
    months: new Map(),
    revision: signal(0),
  });
  const pending: Promise<unknown>[] = [];
  const track = (name: string) => {
    const original = statsService[name].bind(statsService);
    statsService[name] = (...args: unknown[]) => {
      const run = original(...args);
      pending.push(run);
      return run;
    };
  };
  track('incrementStatsWithReconciliation');
  track('reconcilePendingStats');

  const state: any = Object.assign(Object.create(StateService.prototype), {
    fb: { db, APP_ID: space.APP_ID },
    auth,
    statsService,
    activityEvents,
    sops: signal(sops),
    inventoryMap: signal({}),
    safetyConfig: signal({ defaultMargin: 0, rules: {} }),
    injector: { get: () => ({ calculateSopNeeds: () => [] }) },
    confirmationService: { confirm: async () => true },
    toast: { show: (message: string) => toasts.push(message) },
    dailyChecklistMaterializer: { materializeRequestBestEffort: async () => {}, syncRequestBestEffort: async () => {} },
    dispatchActivityNotificationIfEnabled: async () => {},
    getAvailableTargetGroupsForTraceability: async () => [],
    getCurrentUserName: () => user.displayName,
  });
  return { state, statsService, toasts, settled: () => Promise.all(pending) };
}

async function pendingRequest(space: ReturnType<typeof workspace>, sopVersion?: number) {
  await setDoc(space.ref('inventory/chem'), { id: 'chem', stock: 10 });
  await setDoc(space.ref('requests/R'), {
    status: 'pending', sopId: 'S', sopName: 'SOP S', ...(sopVersion ? { sopVersion } : {}),
    analysisDate: '2026-03-01', inputs: { n_sample: 1 }, sampleList: ['A1'],
    items: [{ name: 'chem', amount: 1, unit: 'ml' }],
    timestamp: serverTimestamp(), lastUpdated: serverTimestamp(),
  });
  return { id: 'R', ...(await space.read('requests/R')) } as any;
}

test('a pending batch can still be approved after its SOP is archived', async () => {
  const space = workspace();
  // archiveSop() only flags the live document. It writes nothing to history, and
  // the operational SOP list no longer contains it.
  await setDoc(space.ref('sops/S'), { name: 'SOP S', category: 'c', version: 3, isArchived: true, consumables: [], targets: [] });
  const request = await pendingRequest(space, 3);
  const { state, toasts, settled } = stateHarness(space, []);

  const result = await state.approveRequest(request);
  await settled();

  assert.equal(result?.requestId, 'R', toasts.join(' | '));
  const saved = await space.read('requests/R');
  assert.equal(saved?.['status'], 'approved');
  assert.equal(saved?.['sopVersion'], 3);
  assert.equal((await space.read('inventory/chem'))?.['stock'], 9);
});

test('approval never substitutes another SOP version for the recorded one', async () => {
  const space = workspace();
  await setDoc(space.ref('sops/S'), { name: 'SOP S', category: 'c', version: 4, isArchived: true, consumables: [], targets: [] });
  const request = await pendingRequest(space, 3);
  const { state, toasts } = stateHarness(space, []);

  assert.equal(await state.approveRequest(request), undefined);
  assert.match(toasts.join(' | '), /phiên bản SOP/);
  assert.equal((await space.read('requests/R'))?.['status'], 'pending');
  assert.equal((await space.read('inventory/chem'))?.['stock'], 10);

  await setDoc(space.ref('sops/S/history/v3'), { name: 'SOP S cũ', category: 'c', version: 3, consumables: [], targets: [] });
  const result = await state.approveRequest(request);
  assert.equal((await space.read(`print_jobs/${result?.printJobId}`))?.['sop'].name, 'SOP S cũ');
});

test('approval without a worksheet still records the stock it deducted', async () => {
  const space = workspace();
  await setDoc(space.ref('sops/S'), { name: 'SOP S', category: 'c', version: 1, consumables: [], targets: [] });
  const request = await pendingRequest(space, 1);
  delete request.inputs;
  const { state, toasts } = stateHarness(space, [{ id: 'S', name: 'SOP S', category: 'c', version: 1, consumables: [], targets: [] }]);
  const events: any[] = [];
  state.activityEvents = { ...activityEvents, build: (input: unknown) => { events.push(input); return {}; } };

  const result = await state.approveRequest(request);

  assert.ok(result, toasts.join(' | '));
  assert.equal(result.printJobId, undefined);
  assert.equal((await space.read('inventory/chem'))?.['stock'], 9);
  assert.deepEqual(events.map(event => event.legacyFields?.inventoryDeltas), [{ chem: -1 }]);
});

const catalogues = [
  ['matrix_types', MatrixTypeService, 'getAll'],
  ['master_devices', MasterDeviceService, 'getAll'],
  ['sample_description_master', SampleDescriptionMasterService, 'getAll'],
  ['recipes', RecipeService, 'getAllRecipes'],
] as const;

function catalogueHarness(space: ReturnType<typeof workspace>, Service: new () => unknown) {
  const session = { scope: 'A', version: 0 };
  const injector = Injector.create({ providers: [
    { provide: FirebaseService, useValue: { db, APP_ID: space.APP_ID, catalogueVersion: () => session.version, updateMetadata: async () => {} } },
    { provide: AuthService, useValue: { getRequestScope: () => session.scope } },
  ] });
  return { session, service: runInInjectionContext(injector, () => new Service()) as any };
}

for (const [name, Service, method] of catalogues) {
  test(`${name}: metadata arriving during the first load does not fail the screen`, async () => {
    const space = workspace();
    await setDoc(space.ref(`${name}/one`), { name: 'one' });
    const { session, service } = catalogueHarness(space, Service);

    const load = service[method]();
    // Same order as a cold start: the screen loads, then the first
    // system/metadata snapshot reports the real catalogue version.
    session.version = 123;
    const rows = await load;
    assert.deepEqual(rows.map((row: { name: string }) => row.name), ['one']);
  });

  test(`${name}: a response from a previous session is still rejected`, async () => {
    const space = workspace();
    await setDoc(space.ref(`${name}/one`), { name: 'one' });
    const { session, service } = catalogueHarness(space, Service);

    const load = service[method]();
    session.scope = 'B';
    await assert.rejects(load, /CATALOGUE_CHANGED/);
  });
}

test('recipe lookup by id survives a metadata update during the read', async () => {
  const space = workspace();
  await setDoc(space.ref('recipes/one'), { name: 'one' });
  const { session, service } = catalogueHarness(space, RecipeService);
  const load = service.getRecipesByIds(['one']);
  session.version = 123;
  assert.equal((await load)[0].name, 'one');
});

test('moving an approved batch to another day moves its statistics exactly once', async () => {
  const space = workspace();
  const sop = { id: 'S', name: 'SOP S', category: 'c', version: 1, consumables: [], targets: [] };
  const { state, statsService, settled, toasts } = stateHarness(space, [sop]);
  await state.approveRequest(await pendingRequest(space, 1));
  await settled();
  assert.equal((await space.read('monthly_stats/2026-03'))?.['2026-03-01'].totalBatches, 1);

  const approved = { id: 'R', ...(await space.read('requests/R')) } as any;
  const inputs = { ...approved.inputs, sampleList: ['A1', 'A2'], analysisDate: '2026-02-28', safetyMargin: 0 };
  const result = await state.updateApprovedRequest(approved, sop, [], inputs);
  assert.ok(result, toasts.join(' | '));
  await settled();
  await statsService.reconcilePendingStats();

  assert.equal((await space.read('monthly_stats/2026-03'))?.['2026-03-01']?.totalBatches ?? 0, 0);
  const moved = (await space.read('monthly_stats/2026-02'))?.['2026-02-28'];
  assert.equal(moved.totalBatches, 1);
  assert.equal(moved.sops['SOP S'].batches, 1);
});

function importHarness(space: ReturnType<typeof workspace>) {
  const fb = {
    db, APP_ID: space.APP_ID,
    getMetadataUpdateOp: () => ({ ref: space.ref('system/metadata'), data: { standards: 1 } }),
  };
  const published: any[] = [];
  const service: any = Object.assign(Object.create(StandardImportService.prototype), {
    fb,
    auth: { canEditStandards: () => true, currentUser: () => user, getRequestScope: () => 'session' },
    cache: { getCompleteCatalogue: async () => [], _mergeAndSave: (rows: unknown[]) => published.push(...rows) },
    crud: { generateSearchKey: () => 'key' },
    codeRegistry: Object.assign(Object.create(StandardCodeRegistryService.prototype), { fb, testCertifiedOverride: true }),
    progressService: { start() {}, update() {}, complete() {}, fail() {}, error() {} },
    activityEvents,
  });
  return { service, published };
}

function importRow(id: string, code: string, extra: Record<string, unknown> = {}) {
  const parsed = {
    id, internal_id: code, name: `Chuẩn ${id}`, lot_number: 'L1', cas_number: '1-1-1', product_code: 'P',
    manufacturer: 'M', unit: 'mg', initial_amount: 10, current_amount: 10, expiry_date: '2030-01-01', status: 'AVAILABLE', ...extra,
  };
  return { raw: {}, parsed, logs: [], isValid: true, mode: 'CREATE', presentFields: Object.keys(parsed) };
}

test('standard import creates and safely updates standards in one commit', async () => {
  const space = workspace();
  await setDoc(space.ref('reference_standards/kept'), {
    internal_id: 'A001', name: 'cũ', lot_number: 'L1', unit: 'mg', current_amount: 4, status: 'AVAILABLE',
    lifecycle_status: 'ACTIVE', expiry_date: '2030-01-01', lastUpdated: serverTimestamp(),
  });
  const { service, published } = importHarness(space);

  const result = await service.saveImportedData([importRow('kept', 'A001'), importRow('fresh', 'A003')]);

  assert.deepEqual([result.created, result.updated], [1, 1]);
  const kept = await space.read('reference_standards/kept');
  assert.equal(kept?.['name'], 'Chuẩn kept');
  assert.equal(kept?.['current_amount'], 4, 'import must not overwrite live stock');
  assert.equal((await space.read('standard_code_registry/A003'))?.['currentStandardId'], 'fresh');
  assert.equal((await space.list('standard_code_events')).length, 1);
  assert.equal(published.length, 2);
});

test('standard import writes nothing when a record changes after preflight', async () => {
  const space = workspace();
  await setDoc(space.ref('reference_standards/kept'), {
    internal_id: 'A001', name: 'cũ', unit: 'mg', current_amount: 4, status: 'AVAILABLE', lifecycle_status: 'ACTIVE',
  });
  const { service } = importHarness(space);
  const getRegistryRef = service.codeRegistry.getRegistryRef.bind(service.codeRegistry);
  // The registry read is the last preflight step before the transaction.
  let raced: Promise<void> | undefined;
  service.progressService.start = () => { raced = setDoc(space.ref('reference_standards/kept'), { current_amount: 3 }, { merge: true }); };
  service.codeRegistry.getRegistryRef = getRegistryRef;

  await assert.rejects(service.saveImportedData([importRow('kept', 'A001'), importRow('fresh', 'A003')]));
  await raced;
  assert.equal((await space.read('reference_standards/kept'))?.['name'], 'cũ');
  assert.equal(await space.read('reference_standards/fresh'), undefined);
});
