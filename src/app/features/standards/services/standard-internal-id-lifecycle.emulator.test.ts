import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { Injector, runInInjectionContext } from '@angular/core';
import { RulesTestEnvironment, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  setLogLevel,
} from 'firebase/firestore';
import { ActivityEventService } from '../../../core/services/activity-event.service';
import { AuthService } from '../../../core/services/auth.service';
import { DeltaSyncService } from '../../../core/services/delta-sync.service';
import { FirebaseService } from '../../../core/services/firebase.service';
import { FirestoreReadMonitor } from '../../../core/services/firestore-read-monitor.service';
import { NotificationCenterService } from '../../../core/services/notification-center.service';
import { ProgressService } from '../../../core/services/progress.service';
import { ToastService } from '../../../core/services/toast.service';
import type {
  ImportPreviewItem,
  ReferenceStandard,
  StandardInternalIdSyncReport,
  StandardRequest,
  UsageLog,
} from '../../../core/models/standard.model';
import { StandardSyncPartialFailureError } from '../../../shared/utils/standard-internal-id';
import { StandardCacheService } from './standard-cache.service';
import { StandardCodeRegistryService } from './standard-code-registry.service';
import { StandardCrudService } from './standard-crud.service';
import { StandardImportService } from './standard-import.service';
import { StandardInternalIdSyncService } from './standard-internal-id-sync.service';
import { StandardRequestService } from './standard-request.service';
import { StandardTagCatalogService } from './standard-tag-catalog.service';
import { StandardUsageService } from './standard-usage.service';

// Every case drives the real services against the real firestore.rules on the
// emulator. Only non-Firestore collaborators (cache, toast, push) are stubbed.
setLogLevel('silent');

const PROJECT_ID = 'demo-lims-standard-lifecycle';
const APP_ID = 'lims-standard-lifecycle';
const BASE = `artifacts/${APP_ID}`;
const SEED_TIME = Timestamp.fromMillis(1_700_000_000_000);

const manager = { uid: 'manager', email: 'manager@example.test', displayName: 'Manager', role: 'manager', roleId: 'role_manager' };
const technician = { uid: 'tech', email: 'tech@example.test', displayName: 'Technician', role: 'staff', roleId: 'role_lab_technician' };
const keeper = { uid: 'keeper', email: 'keeper@example.test', displayName: 'Keeper', role: 'standards', roleId: '' };

type Data = Record<string, any>;
type Snapshot = Record<string, Data>;

let env: RulesTestEnvironment;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8') },
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed({
    [`users/${manager.uid}`]: { ...manager, permissions: [], customPermissions: [] },
    [`users/${keeper.uid}`]: { ...keeper, permissions: [], customPermissions: ['standard_view', 'standard_request', 'standard_edit', 'standard_log_view'] },
    [`users/${technician.uid}`]: { ...technician, permissions: [], customPermissions: [] },
  });
});

after(async () => env?.cleanup());

async function seed(docs: Snapshot): Promise<void> {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all(Object.entries(docs).map(([path, data]) => setDoc(doc(db, `${BASE}/${path}`), data)));
  });
}

const BUSINESS_COLLECTIONS = [
  'reference_standards', 'standard_code_registry', 'standard_requests',
  'purchase_requests', 'standard_usages',
];

/** Raw server state keyed by path, including each standard's nested logs. */
async function dump(collections: readonly string[] = BUSINESS_COLLECTIONS): Promise<Snapshot> {
  const result: Snapshot = {};
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const read = async (path: string) => {
      const snapshot = await getDocs(collection(db, `${BASE}/${path}`));
      for (const item of snapshot.docs) result[`${path}/${item.id}`] = item.data();
      return snapshot.docs.map(item => item.id);
    };
    for (const name of collections) {
      const ids = await read(name);
      if (name === 'reference_standards') {
        for (const id of ids) await read(`reference_standards/${id}/logs`);
      }
    }
  });
  return result;
}

function servicesFor(user: typeof manager) {
  const db = env.authenticatedContext(user.uid, { email: user.email }).firestore();
  const isManager = user.role === 'manager';
  const canEdit = isManager || user.uid === keeper.uid;
  const notifications = {
    publishActivityProjection: async () => {},
    dispatchActivityProjectionIfEnabled: async () => {},
    publishLegacyIfActivityProjectionDisabled: async () => {},
  };
  const auth = {
    currentUser: () => user,
    canEditStandards: () => canEdit,
    canAssignStandards: () => canEdit,
    canHandOverStandards: () => isManager,
    canHandOverStandardTo: () => isManager,
    hasPermission: () => true,
    getRequestScope: () => user.uid,
    getDeltaCacheScope: () => user.uid,
  };
  const cache = { getAllStandardsFromCache: () => [], _mergeAndSave: () => {}, invalidateExpiryAlertCache: () => {} };
  const values = new Map<unknown, unknown>([
    [FirebaseService, {
      db, APP_ID, updateMetadata: async () => {},
      getMetadataUpdateOp: () => ({ ref: doc(db, `${BASE}/system/metadata`), data: { standards: serverTimestamp() } }),
    }],
    [AuthService, auth],
    [ToastService, { show: () => {} }],
    [StandardCacheService, cache],
    [NotificationCenterService, notifications],
    [FirestoreReadMonitor, { record: () => {} }],
    [StandardTagCatalogService, {}],
    [DeltaSyncService, { getSingletonStatus: () => null }],
    [ProgressService, new Proxy({}, { get: () => () => {} })],
  ]);
  const create = <T>(type: new () => T): T => {
    const injector = Injector.create({
      providers: [...values].map(([provide, useValue]) => ({ provide: provide as never, useValue })),
    });
    const instance = runInInjectionContext(injector, () => new type());
    values.set(type, instance);
    return instance;
  };
  const activity = create(ActivityEventService);
  const registry = create(StandardCodeRegistryService);
  const crud = create(StandardCrudService);
  // The constructor only registers a logout effect(), which needs a running
  // Angular app; the request workflow itself does not depend on it.
  const requests = Object.assign(Object.create(StandardRequestService.prototype), {
    fb: values.get(FirebaseService), auth, crud, cache, activityEvents: activity,
    notificationCenter: notifications,
  }) as StandardRequestService;
  return {
    registry, crud, requests,
    usage: create(StandardUsageService),
    imports: create(StandardImportService),
    sync: create(StandardInternalIdSyncService),
  };
}

function standard(id: string, code: string | undefined, overrides: Partial<ReferenceStandard> = {}): ReferenceStandard {
  return {
    id, name: `Standard ${id}`, lot_number: `LOT-${id}`, cas_number: '50-00-0', manufacturer: 'Test Lab',
    ...(code === undefined ? {} : { internal_id: code }),
    initial_amount: 100, current_amount: 100, unit: 'mg', expiry_date: '2099-12-31',
    ...overrides,
  } as ReferenceStandard;
}

/** Stored record as it exists server-side, for seeding legacy/unsynced data. */
function stored(id: string, code: string | undefined, overrides: Data = {}): Data {
  return { ...standard(id, code), status: 'AVAILABLE', lifecycle_status: 'ACTIVE', lastUpdated: SEED_TIME, ...overrides };
}

function assigned(code: string, standardId: string, assignmentCount = 1): Data {
  return { id: code, internal_id: code, status: 'ASSIGNED', currentStandardId: standardId, assignmentCount, lastUpdated: SEED_TIME };
}

function usageLog(amount: number, timestamp: number, purpose: string): UsageLog {
  return { date: new Date(timestamp).toISOString(), timestamp, user: '', amount_used: amount, unit: 'mg', purpose };
}

function borrowRequest(standardId: string): StandardRequest {
  return {
    standardId, standardName: '', requestedBy: '', requestedByName: '', requestDate: Date.now(),
    purpose: 'Lifecycle test', status: 'PENDING_APPROVAL', totalAmountUsed: 0, usageLogs: [],
  } as unknown as StandardRequest;
}

async function events(): Promise<Data[]> {
  return Object.values(await dump(['standard_code_events']));
}

// ─── Add / release / reuse ──────────────────────────────────────────────────

test('add, release and reuse move one code between two independent physical records', async () => {
  const { crud, registry } = servicesFor(manager);

  await crud.addStandard(standard('lot-old', ' aa01 '));
  let state = await dump();
  assert.equal(state['reference_standards/lot-old']['internal_id'], 'AA01');
  assert.equal(state['reference_standards/lot-old']['lifecycle_status'], 'ACTIVE');
  assert.equal(state['reference_standards/lot-old']['internal_id_assignment_sequence'], 1);
  assert.equal(state['standard_code_registry/AA01']['currentStandardId'], 'lot-old');

  await crud.releaseInternalId('lot-old', 'Hết lọ');
  state = await dump();
  const releasedOld = state['reference_standards/lot-old'];
  assert.equal(releasedOld['lifecycle_status'], 'RELEASED');
  assert.equal(releasedOld['internal_id'], 'AA01', 'the closed record keeps the code it carried');
  assert.equal(releasedOld['internal_id_release_reason'], 'Hết lọ');
  assert.equal(state['standard_code_registry/AA01']['status'], 'AVAILABLE');
  assert.equal('currentStandardId' in state['standard_code_registry/AA01'], false);

  await crud.addStandard(standard('lot-new', 'AA01'));
  state = await dump();
  assert.deepEqual(state['reference_standards/lot-old'], releasedOld, 'reuse must not touch the closed record');
  assert.equal(state['reference_standards/lot-new']['internal_id_assignment_sequence'], 2);
  assert.equal(state['standard_code_registry/AA01']['currentStandardId'], 'lot-new');
  assert.equal(state['standard_code_registry/AA01']['assignmentCount'], 2);
  assert.equal(state['standard_code_registry/AA01']['lastReleasedStandardId'], 'lot-old');

  const history = (await registry.listCodeEvents({ internalId: 'AA01' })).reverse();
  assert.deepEqual(
    history.map(event => [event.type, event.standardId, event.assignmentSequence]),
    [['ASSIGNED', 'lot-old', 1], ['RELEASED', 'lot-old', 1], ['ASSIGNED', 'lot-new', 2]],
  );
});

test('a standards-only storekeeper adds and releases a standard with the whole code history', async () => {
  const { crud, registry } = servicesFor(keeper);
  await crud.addStandard(standard('kept', 'AA05'));
  await crud.releaseInternalId('kept', 'Hết lọ');
  assert.equal((await dump())['reference_standards/kept']['lifecycle_status'], 'RELEASED');
  assert.deepEqual((await registry.listCodeEvents({ internalId: 'AA05' })).map(event => event.type), ['RELEASED', 'ASSIGNED']);
});

test('a code held by a valid lot cannot be added again and the rejected add leaves no trace', async () => {
  const { crud } = servicesFor(manager);
  await crud.addStandard(standard('holder', 'AA02'));
  const collections = [...BUSINESS_COLLECTIONS, 'standard_code_events', 'logs'];
  const beforeAdd = await dump(collections);

  await assert.rejects(crud.addStandard(standard('intruder', 'aa02')), /AA02/);
  await assert.rejects(crud.addStandard(standard('holder', 'AB02')), /đã tồn tại/);

  assert.deepEqual(await dump(collections), beforeAdd);
});

test('an unregistered legacy owner with a lower-case code still blocks reuse', async () => {
  await seed({ 'reference_standards/legacy': stored('legacy', ' aa03 ', { lifecycle_status: null }) });
  const beforeAdd = await dump();
  await assert.rejects(servicesFor(manager).crud.addStandard(standard('new-lot', 'AA03')), /chưa được đóng vòng đời/);
  assert.deepEqual(await dump(), beforeAdd);
});

test('adding over an expired idle owner closes the old lifecycle in the same transaction', async () => {
  const { crud } = servicesFor(manager);
  await crud.addStandard(standard('expired', 'AA04', { expiry_date: '2020-01-01' }));
  await crud.addStandard(standard('replacement', 'AA04'));

  const state = await dump();
  assert.equal(state['reference_standards/expired']['lifecycle_status'], 'RELEASED');
  assert.equal(state['reference_standards/expired']['internal_id_release_reason'], 'AUTO_EXPIRED_REUSE');
  assert.equal(state['reference_standards/expired']['current_amount'], 100);
  assert.equal(state['reference_standards/replacement']['lifecycle_status'], 'ACTIVE');
  assert.equal(state['standard_code_registry/AA04']['currentStandardId'], 'replacement');
  assert.equal(state['standard_code_registry/AA04']['assignmentCount'], 2);

  assert.deepEqual(
    (await events()).map(event => `${event['type']}:${event['standardId']}:${event['assignmentSequence']}`).sort(),
    ['ASSIGNED:expired:1', 'REASSIGNED:replacement:2', 'RELEASED:expired:1'],
  );
});

test('an expired owner with any open workflow is never evicted', async () => {
  const { crud } = servicesFor(manager);
  const openWorkflows: Data[] = [
    { has_pending_request: true },
    { status: 'IN_USE', current_holder: 'Technician', current_holder_uid: 'tech', current_request_id: 'req-1' },
  ];
  for (const [index, workflow] of openWorkflows.entries()) {
    const code = `AB0${index}`;
    await seed({
      [`reference_standards/busy-${index}`]: stored(`busy-${index}`, code, { expiry_date: '2020-01-01', ...workflow }),
      [`standard_code_registry/${code}`]: assigned(code, `busy-${index}`),
    });
    const beforeAttempts = await dump();
    await assert.rejects(crud.addStandard(standard(`next-${index}`, code)), /chưa đủ điều kiện tự động trả/);
    await assert.rejects(crud.releaseInternalId(`busy-${index}`, 'Thử trả'), /còn người giữ, yêu cầu mượn/);
    assert.deepEqual(await dump(), beforeAttempts);
  }
  assert.equal((await events()).length, 0);
});

test('two simultaneous adds of a freed code leave exactly one owner', async () => {
  const { crud } = servicesFor(manager);
  await crud.addStandard(standard('first', 'AA05'));
  await crud.releaseInternalId('first', 'Hết lọ');

  const results = await Promise.allSettled([
    servicesFor(manager).crud.addStandard(standard('race-a', 'AA05')),
    servicesFor(manager).crud.addStandard(standard('race-b', 'AA05')),
  ]);
  assert.deepEqual(results.map(result => result.status).sort(), ['fulfilled', 'rejected']);

  const winner = results[0].status === 'fulfilled' ? 'race-a' : 'race-b';
  const loser = winner === 'race-a' ? 'race-b' : 'race-a';
  const state = await dump();
  assert.equal(state['standard_code_registry/AA05']['currentStandardId'], winner);
  assert.equal(state['standard_code_registry/AA05']['assignmentCount'], 2);
  assert.equal(state[`reference_standards/${loser}`], undefined);
  assert.equal((await events()).filter(event => event['standardId'] === loser).length, 0);
});

test('repeating a release after the code was reused does not take it from the new owner', async () => {
  const { crud, registry } = servicesFor(manager);
  await crud.addStandard(standard('old', 'AA06'));
  const first = await registry.releaseStandardCode('old', 'Hết lọ', { operationId: 'release-old' });
  assert.equal(first.status, 'RELEASED');
  await crud.addStandard(standard('new', 'AA06'));
  const beforeRetry = await dump([...BUSINESS_COLLECTIONS, 'standard_code_events']);

  const replay = await registry.releaseStandardCode('old', 'Hết lọ', { operationId: 'release-old' });
  assert.equal(replay.status, 'RELEASED', 'the same operation replays its recorded result');
  const again = await registry.releaseStandardCode('old', 'Bấm lại');
  assert.equal(again.status, 'ALREADY_RELEASED');
  await assert.rejects(
    registry.releaseStandardCode('new', 'Sai hồ sơ', { operationId: 'release-old' }),
    /không thuộc hồ sơ new/,
  );

  assert.deepEqual(await dump([...BUSINESS_COLLECTIONS, 'standard_code_events']), beforeRetry);
});

// ─── History isolation ──────────────────────────────────────────────────────

test('requests, usage, stock and code events of a reused code stay with their own physical record', async () => {
  const admin = servicesFor(manager);
  const staff = servicesFor(technician);
  await admin.crud.addStandard(standard('old', 'BA01'));
  await admin.usage.recordUsage('old', usageLog(10, 1_700_000_000_000, 'Old use 1'));
  await admin.usage.recordUsage('old', usageLog(5, 1_700_000_100_000, 'Old use 2'));

  const oldRequest = borrowRequest('old');
  await staff.requests.createRequest(oldRequest);
  await assert.rejects(admin.crud.releaseInternalId('old', 'Hết lọ'), /yêu cầu mượn/);
  await admin.requests.updateRequestStatus(oldRequest.id!, 'REJECTED');
  await admin.crud.releaseInternalId('old', 'Hết lọ');

  const closed = await dump();
  await admin.crud.addStandard(standard('new', 'BA01'));
  await admin.usage.recordUsage('new', usageLog(30, 1_700_000_200_000, 'New use'));
  const newRequest = borrowRequest('new');
  await staff.requests.createRequest(newRequest);
  await assert.rejects(staff.requests.createRequest(borrowRequest('old')), /không còn sẵn sàng/);

  const state = await dump();
  for (const [path, data] of Object.entries(closed)) {
    if (path.startsWith('standard_code_registry/')) continue;
    assert.deepEqual(state[path], data, `${path} belongs to the closed lifecycle and must not change`);
  }

  const historyOf = async (id: string) => (await admin.usage.getUsageHistory(id))
    .map(log => [log.standardId, log.lotNumber, log.internalId, log.purpose]);
  assert.deepEqual(await historyOf('old'), [
    ['old', 'LOT-old', 'BA01', 'Old use 2'],
    ['old', 'LOT-old', 'BA01', 'Old use 1'],
  ]);
  assert.deepEqual(await historyOf('new'), [['new', 'LOT-new', 'BA01', 'New use']]);

  assert.equal(state['reference_standards/old']['current_amount'], 85);
  assert.equal(state['reference_standards/new']['current_amount'], 70);

  const requestLink = (id: string) => {
    const request = state[`standard_requests/${id}`];
    return [request['standardId'], request['lotNumber'], request['internalId'], request['status']];
  };
  assert.deepEqual(requestLink(oldRequest.id!), ['old', 'LOT-old', 'BA01', 'REJECTED']);
  assert.deepEqual(requestLink(newRequest.id!), ['new', 'LOT-new', 'BA01', 'PENDING_APPROVAL']);

  const eventTypes = (id: string) => events().then(all => all
    .filter(event => event['standardId'] === id).map(event => event['type']).sort());
  assert.deepEqual(await eventTypes('old'), ['ASSIGNED', 'RELEASED']);
  assert.deepEqual(await eventTypes('new'), ['ASSIGNED']);
});

test('sync fills missing snapshots per physical record and leaves both lifecycles of a reused code apart', async () => {
  await seed({
    'reference_standards/old': stored('old', 'BA02', { lifecycle_status: 'RELEASED' }),
    'reference_standards/new': stored('new', 'BA02', { internal_id_assignment_sequence: 2 }),
    'standard_code_registry/BA02': assigned('BA02', 'new', 2),
    'standard_usages/use-old': { id: 'use-old', standardId: 'old', amount_used: 1, lastUpdated: SEED_TIME },
    'standard_usages/use-new': { id: 'use-new', standardId: 'new', amount_used: 2, lastUpdated: SEED_TIME },
    // Pre-registry data stored the business code as the reference: two
    // lifecycles match it, so nothing may be guessed.
    'standard_usages/use-ambiguous': { id: 'use-ambiguous', standardId: 'BA02', internalId: 'BA02', amount_used: 3, lastUpdated: SEED_TIME },
  });
  const { sync } = servicesFor(manager);
  const beforeApply = await dump();
  const report = await sync.scan();
  assert.ok(report.issues.some(issue => issue.documentId === 'use-ambiguous' && issue.blocking));
  await sync.apply(report);

  const state = await dump();
  assert.deepEqual([state['standard_usages/use-old']['standardId'], state['standard_usages/use-old']['internalId']], ['old', 'BA02']);
  assert.deepEqual([state['standard_usages/use-new']['standardId'], state['standard_usages/use-new']['internalId']], ['new', 'BA02']);
  for (const path of ['standard_usages/use-ambiguous', 'reference_standards/old', 'reference_standards/new', 'standard_code_registry/BA02']) {
    assert.deepEqual(state[path], beforeApply[path]);
  }
});

test('sync does not attach a legacy code reference to the new lot when the old lot is hidden', async () => {
  await seed({
    'reference_standards/old': stored('old', 'BA03', { lifecycle_status: 'RELEASED', status: 'DELETED', _isDeleted: true }),
    'reference_standards/new': stored('new', 'BA03', { internal_id_assignment_sequence: 2 }),
    'standard_code_registry/BA03': assigned('BA03', 'new', 2),
    'standard_usages/use-ambiguous': {
      id: 'use-ambiguous', standardId: 'BA03', internalId: 'BA03', lotNumber: 'LOT-old', amount_used: 3, lastUpdated: SEED_TIME,
    },
  });
  const report = await servicesFor(manager).sync.scan();
  assert.deepEqual(report.safeChanges.filter(change => change.documentId === 'use-ambiguous'), []);
  assert.ok(report.issues.some(issue => issue.documentId === 'use-ambiguous' && issue.blocking && /trùng nhiều vòng đời/.test(issue.message)));
});

test('sync still repairs a legacy code reference when only one record ever carried the code', async () => {
  await seed({
    'reference_standards/only': stored('only', 'BA05'),
    'standard_code_registry/BA05': assigned('BA05', 'only'),
    'standard_usages/use-legacy': { id: 'use-legacy', standardId: 'BA05', internalId: 'BA05', amount_used: 3, lastUpdated: SEED_TIME },
  });
  const { sync } = servicesFor(manager);
  await sync.apply(await sync.scan());
  assert.equal((await dump())['standard_usages/use-legacy']['standardId'], 'only');
});

function importRow(parsed: ReferenceStandard): ImportPreviewItem {
  return {
    raw: {}, parsed, logs: [], isValid: true, mode: 'CREATE',
    presentFields: ['name', 'lot_number', 'expiry_date', 'internal_id'],
  };
}

test('importing a new lot over an expired owner keeps the old physical record intact', async () => {
  const { crud, imports } = servicesFor(manager);
  await crud.addStandard(standard('expired', 'BA04', { expiry_date: '2020-01-01' }));
  const result = await imports.saveImportedData([importRow(standard('imported', 'BA04'))]);
  assert.deepEqual([result.created, result.updated], [1, 0]);

  const state = await dump();
  assert.equal(state['reference_standards/expired']['lot_number'], 'LOT-expired');
  assert.equal(state['reference_standards/expired']['expiry_date'], '2020-01-01');
  assert.equal(state['reference_standards/expired']['lifecycle_status'], 'RELEASED');
  assert.equal(state['reference_standards/imported']['lot_number'], 'LOT-imported');
  assert.equal(state['reference_standards/imported']['internal_id_assignment_sequence'], 2);
  assert.equal(state['standard_code_registry/BA04']['currentStandardId'], 'imported');
  assert.deepEqual(
    (await events()).map(event => `${event['type']}:${event['standardId']}`).sort(),
    ['ASSIGNED:expired', 'REASSIGNED:imported', 'RELEASED:expired'],
  );
});

test('import still updates in place for the same expired lot or a lot that has not expired', async () => {
  const { crud, imports } = servicesFor(manager);
  await crud.addStandard(standard('same-lot', 'BA06', { expiry_date: '2020-01-01' }));
  await crud.addStandard(standard('valid', 'BA07'));
  const result = await imports.saveImportedData([
    importRow(standard('row-a', 'BA06', { lot_number: ' lot-SAME-lot ', expiry_date: '2098-01-01' })),
    importRow(standard('row-b', 'BA07', { lot_number: 'LOT-corrected' })),
  ]);
  assert.deepEqual([result.created, result.updated], [0, 2]);
  const state = await dump();
  assert.equal(state['reference_standards/same-lot']['expiry_date'], '2098-01-01');
  assert.equal(state['reference_standards/valid']['lot_number'], 'LOT-corrected');
  assert.equal(state['reference_standards/row-a'], undefined);
});

test('import refuses a replacement it cannot close safely and writes nothing', async () => {
  await seed({
    'reference_standards/unregistered': stored('unregistered', 'BA08', { expiry_date: '2020-01-01' }),
    'reference_standards/stale': stored('stale', 'BA09', { expiry_date: '2020-01-01' }),
    'standard_code_registry/BA09': assigned('BA09', 'stale'),
  });
  const { imports } = servicesFor(manager);
  const original = await dump();
  await assert.rejects(imports.saveImportedData([importRow(standard('new-lot', 'BA08'))]), /chưa ghi nhận lô cũ/);
  // Previewed before midnight: the row was matched to the then-valid record.
  await assert.rejects(imports.saveImportedData([importRow(standard('stale', 'BA09', { lot_number: 'LOT-next' }))]), /xem trước lại tệp/);
  assert.deepEqual(await dump(), original);
});

// ─── Sync: dry-run / apply / idempotency / conflict ─────────────────────────

/** One repairable item of each kind plus one snapshot that must be preserved. */
async function seedRepairable(): Promise<void> {
  await seed({
    'reference_standards/lower': stored('lower', ' ca01 '),
    'reference_standards/lower/logs/nested': { id: 'nested', amount_used: 1, lastUpdated: SEED_TIME },
    'reference_standards/ok': stored('ok', 'CA02'),
    'standard_code_registry/CA02': assigned('CA02', 'ok'),
    'reference_standards/closed': stored('closed', 'CA03', { lifecycle_status: 'RELEASED' }),
    'standard_requests/req': { id: 'req', standardId: 'ok', status: 'COMPLETED', usageLogs: [], lastUpdated: SEED_TIME },
    'purchase_requests/buy': { id: 'buy', standardId: 'ok', internalId: 'ca02', status: 'PENDING', lastUpdated: SEED_TIME },
    'standard_usages/historic': { id: 'historic', standardId: 'ok', internalId: 'CA99', lastUpdated: SEED_TIME },
  });
}

function keysOf(report: StandardInternalIdSyncReport): string[] {
  return report.safeChanges.map(change => `${change.collection}/${change.documentId}.${change.field}`).sort();
}

const REPAIRABLE_KEYS = [
  'purchase_requests/buy.internalId',
  'reference_standard_logs/lower::nested.internalId',
  'reference_standard_logs/lower::nested.standardId',
  'reference_standards/lower.internal_id',
  'reference_standards/lower.search_key',
  'standard_code_registry/CA01.__document__',
  'standard_code_registry/CA03.__document__',
  'standard_requests/req.internalId',
];

test('dry-run reports every repair without writing business data or an audit batch', async () => {
  await seedRepairable();
  const { sync } = servicesFor(manager);
  const collections = [...BUSINESS_COLLECTIONS, 'standard_code_sync_batches', 'standard_code_events'];
  const beforeScan = await dump(collections);

  const first = await sync.scan();
  const second = await sync.scan();

  assert.deepEqual(keysOf(first), REPAIRABLE_KEYS);
  assert.deepEqual(second.safeChanges, first.safeChanges, 'a dry-run is repeatable');
  assert.deepEqual(await dump(collections), beforeScan);
});

test('apply writes exactly the reported repairs with a before/after audit, and a second run is a no-op', async () => {
  await seedRepairable();
  const { sync } = servicesFor(manager);
  const original = await dump();
  const report = await sync.scan();
  const batchIds = await sync.apply(report);

  const state = await dump();
  assert.equal(state['reference_standards/lower']['internal_id'], 'CA01');
  assert.match(state['reference_standards/lower']['search_key'], /ca01/);
  assert.equal(state['reference_standards/lower/logs/nested']['standardId'], 'lower');
  assert.equal(state['reference_standards/lower/logs/nested']['internalId'], 'CA01');
  assert.equal(state['standard_code_registry/CA01']['currentStandardId'], 'lower');
  assert.equal(state['standard_code_registry/CA03']['status'], 'AVAILABLE');
  assert.equal('currentStandardId' in state['standard_code_registry/CA03'], false);
  assert.equal(state['standard_requests/req']['internalId'], 'CA02');
  assert.equal(state['purchase_requests/buy']['internalId'], 'CA02');
  for (const path of ['reference_standards/ok', 'reference_standards/closed', 'standard_code_registry/CA02', 'standard_usages/historic']) {
    assert.deepEqual(state[path], original[path], `${path} was not part of the report`);
  }

  const batches = await dump(['standard_code_sync_batches']);
  assert.deepEqual(Object.keys(batches).sort(), batchIds.map(id => `standard_code_sync_batches/${id}`).sort());
  const audited = Object.values(batches).flatMap(batch => {
    assert.equal(batch['createdBy'], manager.uid);
    assert.equal(batch['recordCount'], batch['changes'].length);
    return batch['changes'] as Data[];
  });
  assert.deepEqual(audited.map(change => `${change['collection']}/${change['documentId']}.${change['field']}`).sort(), REPAIRABLE_KEYS);
  const codeChange = audited.find(change => change['field'] === 'internal_id')!;
  assert.deepEqual([codeChange['before'], codeChange['after']], [' ca01 ', 'CA01']);

  // Re-running with the stale preview must rely on a fresh scan and write nothing.
  await assert.rejects(sync.apply(report), /Không có thay đổi an toàn/);
  assert.deepEqual((await sync.scan()).safeChanges, []);
  assert.deepEqual(await dump(), state);
  assert.deepEqual(await dump(['standard_code_sync_batches']), batches);
});

test('apply honours the reviewed selection and leaves the rest for a later run', async () => {
  await seedRepairable();
  const { sync } = servicesFor(manager);
  await sync.apply(await sync.scan(), {}, ['standard_requests/req']);
  assert.equal((await dump())['standard_requests/req']['internalId'], 'CA02');
  assert.deepEqual(keysOf(await sync.scan()), REPAIRABLE_KEYS.filter(key => key !== 'standard_requests/req.internalId'));
});

test('conflicting ownership is reported and left untouched while unrelated repairs are applied', async () => {
  await seed({
    'reference_standards/dup-a': stored('dup-a', 'CB01'),
    'reference_standards/dup-b': stored('dup-b', 'CB01'),
    'standard_code_registry/CB01': assigned('CB01', 'dup-a'),
    'reference_standards/mismatch': stored('mismatch', 'CB02'),
    'standard_code_registry/CB02': { ...assigned('CB02', 'mismatch'), status: 'CONFLICT' },
    'reference_standards/missing': stored('missing', undefined),
    'reference_standards/fine': stored('fine', 'cb03'),
  });
  const { sync } = servicesFor(manager);
  const original = await dump();
  const report = await sync.scan();

  assert.deepEqual(
    report.conflicts.filter(issue => issue.kind === 'DUPLICATE_ACTIVE').map(issue => issue.documentId).sort(),
    ['dup-a', 'dup-b'],
  );
  assert.ok(report.conflicts.some(issue => issue.kind === 'REGISTRY_MISMATCH' && issue.internalId === 'CB02'));
  assert.ok(report.conflicts.some(issue => issue.kind === 'MISSING' && issue.documentId === 'missing'));

  // A manual correction may not take a disputed, conflicted or owned code,
  // nor rename a record that already has a valid one; each fails before writing.
  const refused: [id: string, code: string, reason: RegExp][] = [
    ['missing', 'CB01', /CB01 đang có nhiều chủ sở hữu/],
    ['missing', 'CB02', /CB02 đã có chuẩn hiện tại khác/],
    ['missing', 'CB03', /CB03 đã có chuẩn hiện tại khác/],
    ['dup-b', 'CB09', /đã có mã hợp lệ CB01/],
  ];
  for (const [id, code, reason] of refused) {
    await assert.rejects(sync.apply(report, { [id]: code }), reason);
  }
  assert.deepEqual(await dump(), original);
  assert.deepEqual(await dump(['standard_code_sync_batches']), {});

  await sync.apply(report);
  const state = await dump();
  assert.equal(state['reference_standards/fine']['internal_id'], 'CB03');
  assert.equal(state['standard_code_registry/CB03']['currentStandardId'], 'fine');
  for (const path of Object.keys(original).filter(path => path !== 'reference_standards/fine')) {
    assert.deepEqual(state[path], original[path], `${path} is in conflict and must wait for a manager`);
  }
});

test('a manual correction assigns a free code, but not one taken after the preview', async () => {
  await seed({
    'reference_standards/missing-a': stored('missing-a', undefined),
    'reference_standards/missing-b': stored('missing-b', 'bad code'),
  });
  const { crud, sync } = servicesFor(manager);
  const report = await sync.scan();
  await crud.addStandard(standard('newcomer', 'CC01'));
  const beforeStale = await dump();

  await assert.rejects(sync.apply(report, { 'missing-a': 'CC01' }), /CC01 đã có chuẩn hiện tại khác/);
  assert.deepEqual(await dump(), beforeStale);

  await sync.apply(report, { 'missing-a': 'cc02', 'missing-b': 'CC03' });
  const state = await dump();
  assert.equal(state['reference_standards/missing-a']['internal_id'], 'CC02');
  assert.equal(state['reference_standards/missing-b']['internal_id'], 'CC03');
  assert.equal(state['standard_code_registry/CC02']['currentStandardId'], 'missing-a');
  assert.equal(state['standard_code_registry/CC03']['currentStandardId'], 'missing-b');
  assert.equal(state['standard_code_registry/CC01']['currentStandardId'], 'newcomer');
});

test('an apply cut off between batches reports its progress and resumes without repeating work', async () => {
  const ids = Array.from({ length: 6 }, (_, index) => `chunk-${index}`);
  await seed(Object.fromEntries(ids.map((id, index) => [`reference_standards/${id}`, stored(id, `cd0${index}`)])));
  const { sync } = servicesFor(manager);
  const report = await sync.scan();

  // Lose the authenticated session as soon as the first batch is committed.
  const internals = sync as unknown as { fb: Data };
  const online = internals.fb;
  const signedOut = { ...online, db: env.unauthenticatedContext().firestore() };
  const failure = await sync.apply(report, {}, undefined, progress => {
    if (progress.phase === 'BATCH_COMPLETED') internals.fb = signedOut;
  }).then(() => null, error => error);
  internals.fb = online;

  assert.ok(failure instanceof StandardSyncPartialFailureError, String(failure));
  assert.equal(failure.completedBatchIds.length, 1);
  assert.equal(failure.failedBatchIndex, 2);
  assert.ok(failure.totalBatches > 1);
  const partial = await dump();
  const written = ids.filter(id => partial[`reference_standards/${id}`]['internal_id'].startsWith('CD'));
  assert.ok(written.length > 0 && written.length < ids.length);
  for (const id of ids) {
    const code = `CD0${id.slice(-1)}`;
    assert.equal(partial[`standard_code_registry/${code}`]?.['currentStandardId'], written.includes(id) ? id : undefined,
      'a record and its registry row are committed together or not at all');
  }

  await sync.apply(report);
  const state = await dump();
  for (const id of ids) {
    const code = `CD0${id.slice(-1)}`;
    assert.equal(state[`reference_standards/${id}`]['internal_id'], code);
    assert.deepEqual([state[`standard_code_registry/${code}`]['currentStandardId'], state[`standard_code_registry/${code}`]['assignmentCount']], [id, 1]);
    if (written.includes(id)) {
      assert.deepEqual(state[`reference_standards/${id}`], partial[`reference_standards/${id}`]);
    }
  }
  const audited = Object.values(await dump(['standard_code_sync_batches'])).flatMap(batch => batch['changes'] as Data[]);
  assert.equal(audited.length, report.safeChanges.length, 'every change is audited exactly once');
});
