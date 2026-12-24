import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  setLogLevel,
  updateDoc,
} from 'firebase/firestore';
import { ResultService } from '../../../results/services/result.service';
import {
  QC_SPIKE_BLOCKS_COLLECTION,
  QC_SPIKE_LEDGER_COLLECTION,
  QC_SPIKE_OUTBOX_COLLECTION,
  QC_SPIKE_OUTBOX_HEADS_COLLECTION,
  QC_SPIKE_SYNC_COLLECTION,
  QC_SPIKE_SYNC_RUNS_COLLECTION,
  applyDocMutation,
  applyQcSpikeCaptureInTransaction,
  buildOutboxEnvelope,
  buildOutboxHeadDocument,
  pairFromTransactionSnapshots,
  pairFromVerifiedData,
  prepareQcSpikeCaptureInTransaction,
} from '../qc-spike-capture';
import { planOutboxEvent, verifyOutboxEvent } from '../qc-spike-outbox';

setLogLevel('silent');

const PROJECT_ID = 'demo-lims-qc-spike-capture';
const APP_ID = 'lims-qc-capture-emu';
const STAMP = '2026-12-17T10:00:00Z';

interface TestUser {
  uid: string;
  email: string;
  displayName: string;
  role: 'manager' | 'staff' | 'viewer' | 'pending';
  roleId?: string;
  customPermissions?: string[];
}

const users: Record<string, TestUser> = {
  manager: { uid: 'mgr-1', email: 'mgr@test.local', displayName: 'Manager One', role: 'manager' },
  batchUser: { uid: 'batch-1', email: 'batch@test.local', displayName: 'Batch Analyst', role: 'staff', roleId: 'role_lab_technician' },
  approver: { uid: 'approve-1', email: 'approve@test.local', displayName: 'QC Lead', role: 'staff', roleId: 'role_qc_lead' },
  readOnlyStaff: { uid: 'ro-1', email: 'ro@test.local', displayName: 'Staff View', role: 'staff', roleId: 'role_staff_default' },
  viewer: { uid: 'view-1', email: 'view@test.local', displayName: 'Viewer', role: 'viewer' },
};

let env: RulesTestEnvironment;

function dbFor(user: TestUser) {
  return env.authenticatedContext(user.uid, { email: user.email }).firestore();
}

function makeResultService(user: TestUser, db: any, captureEnabled: boolean): ResultService {
  return Object.assign(Object.create(ResultService.prototype), {
    fb: { db, APP_ID },
    auth: {
      currentUser: () => ({ uid: user.uid, email: user.email, displayName: user.displayName, role: user.role }),
      currentUserUid: () => user.uid,
      canRunBatch: () => user.role === 'manager' || user.roleId === 'role_lab_technician' || user.roleId === 'role_qc_lead',
      canApprove: () => user.role === 'manager' || user.roleId === 'role_qc_lead',
      userPermissions: () => user.role === 'manager' ? ['batch_run', 'sop_view', 'sop_approve'] : ['batch_run', 'sop_view'],
      hasPermission: (perm: string) => user.role === 'manager' || perm === 'batch_run' || perm === 'sop_view',
      isManager: () => user.role === 'manager',
    },
    toast: { show: () => {} },
    dailyChecklistMaterializer: {
      materializeEntryGroupsBestEffort: async () => {},
      materializeRequestBestEffort: async () => {},
    },
    activityEvents: {
      build: (payload: any) => ({ eventId: 'evt', ...payload }),
      write: async () => {},
    },
    notificationCenter: { dispatchActivityProjectionIfEnabled: async () => {} },
    readMonitor: { record: () => {} },
    reportService: { archiveReports: async () => {} },
    qcArchiveFlags: { captureEnabled: () => captureEnabled },
  }) as ResultService;
}

before(async () => {
  const emulatorHost = process.env['FIRESTORE_EMULATOR_HOST'];
  assert.match(emulatorHost || '', /^(127\.0\.0\.1|localhost):\d+$/);
  const [host, portText] = emulatorHost!.split(':');
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host,
      port: Number(portText),
      rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8'),
    },
  });
});

after(async () => {
  if (env) await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const user of Object.values(users)) {
      await setDoc(doc(db, `artifacts/${APP_ID}/users/${user.uid}`), {
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        ...(user.roleId ? { roleId: user.roleId } : {}),
        ...(user.customPermissions ? { customPermissions: user.customPermissions } : {}),
      });
    }
  });
});

async function seedRun(id: string, metaOverrides: Record<string, unknown> = {}, detail: Record<string, unknown> | null = null) {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, `artifacts/${APP_ID}/requests/${id}`), {
      sopId: 'SOP-01',
      sopName: 'SOP-01 Fipronil',
      status: 'approved',
      analysisDate: '2026-12-17',
      inputs: { batchCode: `B-${id}` },
      sampleList: ['S1'],
      ...metaOverrides,
    });
    if (detail) {
      await setDoc(doc(db, `artifacts/${APP_ID}/results_details/${id}`), {
        requestId: id,
        sopId: 'SOP-01',
        page1Data: {},
        resultData: {},
        updatedAt: STAMP,
        updatedBy: 'Seeder',
        ...detail,
      });
    }
  });
}

async function listOutboxDocs() {
  let docs: { id: string; data: Record<string, unknown> }[] = [];
  await env.withSecurityRulesDisabled(async ctx => {
    const snap = await getDocs(collection(ctx.firestore(), `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_COLLECTION}`));
    docs = snap.docs.map(d => ({ id: d.id, data: d.data() }));
  });
  return docs;
}

test('SPK-12 rules enforce server-only sync/ledger/runs/blocks and strict outbox create-only proof', async () => {
  await seedRun('run-sec-1');
  const batchDb = dbFor(users.batchUser);
  const viewerDb = dbFor(users.viewer);
  const roDb = dbFor(users.readOnlyStaff);
  const mgrDb = dbFor(users.manager);

  for (const col of [QC_SPIKE_SYNC_COLLECTION, QC_SPIKE_SYNC_RUNS_COLLECTION, QC_SPIKE_LEDGER_COLLECTION, QC_SPIKE_BLOCKS_COLLECTION]) {
    await assertFails(getDoc(doc(mgrDb, `artifacts/${APP_ID}/${col}/doc1`)));
    await assertFails(setDoc(doc(mgrDb, `artifacts/${APP_ID}/${col}/doc1`), { test: true }));
    await assertFails(getDoc(doc(batchDb, `artifacts/${APP_ID}/${col}/doc1`)));
  }

  await assertFails(getDocs(collection(mgrDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_COLLECTION}`)));
  await assertFails(getDocs(collection(batchDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_COLLECTION}`)));
  await assertFails(getDocs(collection(mgrDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_HEADS_COLLECTION}`)));

  const before = pairFromVerifiedData('run-sec-1', { sopId: 'SOP-01', sopName: 'SOP-01 Fipronil', status: 'approved', analysisDate: '2026-12-17', inputs: { batchCode: 'B-run-sec-1' } }, null);
  const after = pairFromVerifiedData('run-sec-1', { sopId: 'SOP-01', sopName: 'SOP-01 Fipronil', status: 'completed', analysisDate: '2026-12-17', inputs: { batchCode: 'B-run-sec-1' } }, { updatedAt: STAMP, page1Data: {}, resultData: { QC_SPIKE: { kqFip: 5.1 } } });
  const ev = await planOutboxEvent({ appId: APP_ID, requestId: 'run-sec-1', mutationId: 'm-forged', nextOrdinal: 1, capturedAt: STAMP, before, after });
  assert.ok(ev);
  const envDoc = buildOutboxEnvelope(ev, users.batchUser.uid);

  await assertFails(setDoc(doc(batchDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_COLLECTION}/${ev.payload.eventId}`), envDoc));
  await assertFails(setDoc(doc(viewerDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_COLLECTION}/${ev.payload.eventId}`), envDoc));
  await assertFails(setDoc(doc(roDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_COLLECTION}/${ev.payload.eventId}`), envDoc));

  await assertFails(runTransaction(batchDb, async tx => {
    const reqRef = doc(batchDb, `artifacts/${APP_ID}/requests/run-sec-1`);
    const outboxRef = doc(batchDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_COLLECTION}/${ev.payload.eventId}`);
    const headRef = doc(batchDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_HEADS_COLLECTION}/run-sec-1`);
    tx.update(reqRef, { status: 'draft', resultStatusReason: 'explicit_draft', lastUpdated: serverTimestamp() });
    tx.set(outboxRef, { ...envDoc, payloadHash: '0'.repeat(64) });
    tx.set(headRef, { ...buildOutboxHeadDocument(ev), payloadHash: '0'.repeat(64) });
  }));

  const evSkip = await planOutboxEvent({ appId: APP_ID, requestId: 'run-sec-1', mutationId: 'm-skip', nextOrdinal: 2, capturedAt: STAMP, before, after });
  assert.ok(evSkip);
  await assertFails(runTransaction(batchDb, async tx => {
    const reqRef = doc(batchDb, `artifacts/${APP_ID}/requests/run-sec-1`);
    const outboxRef = doc(batchDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_COLLECTION}/${evSkip.payload.eventId}`);
    const headRef = doc(batchDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_HEADS_COLLECTION}/run-sec-1`);
    tx.update(reqRef, { status: 'draft', resultStatusReason: 'explicit_draft', lastUpdated: serverTimestamp() });
    tx.set(outboxRef, buildOutboxEnvelope(evSkip, users.batchUser.uid));
    tx.set(headRef, buildOutboxHeadDocument(evSkip));
  }));
});

test('SPK-10 real Firestore ResultService saveDraft, completion, autosave no-op, reopen, relock and reset capture atomically', async () => {
  await seedRun('run-flow-1');
  const batchDb = dbFor(users.batchUser);
  const svc = makeResultService(users.batchUser, batchDb, true);

  const ok1 = await svc.saveDraft('run-flow-1', {
    status: 'draft',
    page1Data: { spikeName: 'Spike A' },
    resultData: { QC_SPIKE: { kqFip: 0, kqClp: 'KPH' }, S1: { kqFip: 1.2 } },
  }, true, true, 'explicit_draft', 'manual_save');
  assert.equal(ok1, true);

  let outbox = await listOutboxDocs();
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].data['ordinal'], 1);
  assert.equal(outbox[0].data['status'], 'PENDING');
  const ev1 = await verifyOutboxEvent({
    payload: JSON.parse(String(outbox[0].data['payloadJson'])),
    payloadHash: String(outbox[0].data['payloadHash']),
  }, APP_ID);
  assert.equal(ev1.payload.record.rawQc['kqFip'], 0);
  assert.equal(ev1.payload.record.inventory, 'INELIGIBLE');

  await assertFails(updateDoc(doc(batchDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_COLLECTION}/${outbox[0].id}`), { status: 'ACKED' }));
  await assertFails(deleteDoc(doc(batchDb, `artifacts/${APP_ID}/${QC_SPIKE_OUTBOX_COLLECTION}/${outbox[0].id}`)));

  // Autosave changing only S1 -> NO-OP (still 1 outbox doc).
  const okNoop = await svc.saveDraft('run-flow-1', {
    resultData: { QC_SPIKE: { kqFip: 0, kqClp: 'KPH' }, S1: { kqFip: 9.9 } },
  }, false, false, undefined, 'autosave');
  assert.equal(okNoop, true);
  outbox = await listOutboxDocs();
  assert.equal(outbox.length, 1);

  const okComplete = await svc.saveDraft('run-flow-1', {
    status: 'completed',
    page1Data: { spikeName: 'Spike A' },
    resultData: { QC_SPIKE: { kqFip: 0, kqClp: 'KPH' }, S1: { kqFip: 9.9 } },
  }, true, true, 'published', 'manual_save');
  assert.equal(okComplete, true);
  outbox = await listOutboxDocs();
  assert.equal(outbox.length, 2);
  const ord2 = outbox.find(d => d.data['ordinal'] === 2);
  assert.ok(ord2);
  const ev2 = await verifyOutboxEvent({
    payload: JSON.parse(String(ord2.data['payloadJson'])),
    payloadHash: String(ord2.data['payloadHash']),
  }, APP_ID);
  assert.equal(ev2.payload.record.inventory, 'ELIGIBLE');
  assert.equal(ev2.payload.previousRevision, ev1.payload.qcRevision);

  const reopened = await svc.unlockToEdit('run-flow-1');
  assert.ok(reopened);
  outbox = await listOutboxDocs();
  assert.equal(outbox.length, 3);
  const ord3 = outbox.find(d => d.data['ordinal'] === 3);
  assert.ok(ord3);
  const ev3 = await verifyOutboxEvent({
    payload: JSON.parse(String(ord3.data['payloadJson'])),
    payloadHash: String(ord3.data['payloadHash']),
  }, APP_ID);
  assert.equal(ev3.payload.record.inventory, 'INELIGIBLE');

  const reset = await svc.resetResults('run-flow-1', {
    id: 'run-flow-1',
    requestId: 'run-flow-1',
    sopId: 'SOP-01',
    sopName: 'SOP-01 Fipronil',
    status: 'draft',
    page1Data: {},
    resultData: {},
    updatedAt: STAMP,
    updatedBy: 'Batch Analyst',
  });
  assert.ok(reset);
  outbox = await listOutboxDocs();
  assert.equal(outbox.length, 4);
  const ord4 = outbox.find(d => d.data['ordinal'] === 4);
  assert.ok(ord4);
  const ev4 = await verifyOutboxEvent({
    payload: JSON.parse(String(ord4.data['payloadJson'])),
    payloadHash: String(ord4.data['payloadHash']),
  }, APP_ID);
  assert.deepEqual(ev4.payload.record.rawQc, {});
});

test('SPK-10 flag OFF leaves ResultService writeBatch completely untouched with 0 outbox writes', async () => {
  await seedRun('run-off-1');
  const batchDb = dbFor(users.batchUser);
  const svc = makeResultService(users.batchUser, batchDb, false);
  const ok = await svc.saveDraft('run-off-1', {
    status: 'completed',
    page1Data: {},
    resultData: { QC_SPIKE: { kqFip: 7.5 } },
  }, true, true, 'published', 'manual_save');
  assert.equal(ok, true);
  assert.equal((await listOutboxDocs()).length, 0);
});

test('with capture off, deleting a group releases the children it has now and never runs twice', async () => {
  await seedRun('vm-off', { isVirtualMaster: true, childRequestIds: ['off-1'], status: 'draft' }, { page1Data: {}, resultData: {} });
  for (const id of ['off-1', 'off-2']) await seedRun(id, { parentMasterId: 'vm-off', status: 'approved' }, { page1Data: {}, resultData: {} });
  const db = dbFor(users.batchUser);
  const svc = makeResultService(users.batchUser, db, false);
  // A child joins after this screen read the group.
  const assertWriteAllowed = (svc as any).assertWriteAllowed;
  const joined: Promise<void>[] = [];
  (svc as any).assertWriteAllowed = function (...args: any[]) {
    if (!joined.length) joined.push(env.withSecurityRulesDisabled(async context => {
      await updateDoc(doc(context.firestore(), `artifacts/${APP_ID}/requests/vm-off`), { childRequestIds: ['off-1', 'off-2'] });
    }));
    return assertWriteAllowed.apply(this, args);
  };
  assert.equal(await svc.deleteVirtualMaster('vm-off'), true);
  await joined[0];
  for (const id of ['off-1', 'off-2']) {
    assert.equal((await getDoc(doc(db, `artifacts/${APP_ID}/requests/${id}`))).data()?.['parentMasterId'], undefined, id);
  }
  assert.equal((await listOutboxDocs()).length, 0);
  assert.equal(await svc.deleteVirtualMaster('vm-off'), false);
});

test('SPK-11 virtual master deleteVirtualMaster and hard delete tombstone commit atomically with rollback on failure', async () => {
  await seedRun('vm-1', {
    isVirtualMaster: true,
    childRequestIds: ['child-1'],
    status: 'draft',
  }, { page1Data: {}, resultData: { QC_SPIKE: { kqFip: 4.1 } } });
  await seedRun('child-1', {
    parentMasterId: 'vm-1',
    status: 'completed',
  }, { page1Data: {}, resultData: { QC_SPIKE: { kqFip: 4.2 } } });

  const batchDb = dbFor(users.batchUser);
  const svc = makeResultService(users.batchUser, batchDb, true);
  const deleted = await svc.deleteVirtualMaster('vm-1');
  assert.equal(deleted, true);

  const outbox = await listOutboxDocs();
  assert.equal(outbox.length, 2);
  const vmEv = outbox.find(d => d.data['requestId'] === 'vm-1');
  const childEv = outbox.find(d => d.data['requestId'] === 'child-1');
  assert.ok(vmEv && childEv);
  const vmParsed = JSON.parse(String(vmEv.data['payloadJson']));
  const childParsed = JSON.parse(String(childEv.data['payloadJson']));
  assert.equal(vmParsed.record.inventory, 'DELETED');
  assert.equal(childParsed.record.inventory, 'ELIGIBLE');
  assert.equal(childParsed.record.run.parentMasterId, undefined);

  const mgrDb = dbFor(users.manager);
  await runTransaction(mgrDb, async tx => {
    const reqRef = doc(mgrDb, `artifacts/${APP_ID}/requests/child-1`);
    const detRef = doc(mgrDb, `artifacts/${APP_ID}/results_details/child-1`);
    const [mSnap, dSnap] = await Promise.all([tx.get(reqRef), tx.get(detRef)]);
    const staged = await prepareQcSpikeCaptureInTransaction(mgrDb as any, tx as any, {
      appId: APP_ID,
      actorUid: users.manager.uid,
      mutationId: 'hard-del-1',
      capturedAt: STAMP,
      changes: [{
        requestId: 'child-1',
        before: pairFromTransactionSnapshots('child-1', mSnap as any, dSnap as any),
        after: pairFromVerifiedData('child-1', null, null),
      }],
    });
    tx.delete(reqRef);
    applyQcSpikeCaptureInTransaction(mgrDb as any, tx as any, APP_ID, staged);
  });
  const afterDeleteOutbox = await listOutboxDocs();
  const tombstone = afterDeleteOutbox.find(d => d.data['requestId'] === 'child-1' && d.data['operation'] === 'DELETE');
  assert.ok(tombstone);
  assert.equal(tombstone.data['ordinal'], 2);
  const tombPayload = JSON.parse(String(tombstone.data['payloadJson']));
  assert.equal(tombPayload.record.rawQc.kqFip, 4.2);

  await seedRun('run-rb-1', { status: 'approved' });
  await assert.rejects(runTransaction(batchDb, async tx => {
    const reqRef = doc(batchDb, `artifacts/${APP_ID}/requests/run-rb-1`);
    const detRef = doc(batchDb, `artifacts/${APP_ID}/results_details/run-rb-1`);
    const [mSnap, dSnap] = await Promise.all([tx.get(reqRef), tx.get(detRef)]);
    const patch = { status: 'draft', resultStatusReason: 'explicit_draft', lastUpdated: serverTimestamp() };
    const det = { requestId: 'run-rb-1', sopId: 'SOP-01', page1Data: {}, resultData: { QC_SPIKE: { kqFip: 9 } }, updatedAt: STAMP, updatedBy: 'B' };
    const staged = await prepareQcSpikeCaptureInTransaction(batchDb as any, tx as any, {
      appId: APP_ID,
      actorUid: users.batchUser.uid,
      mutationId: 'rb-1',
      capturedAt: STAMP,
      changes: [{
        requestId: 'run-rb-1',
        before: pairFromTransactionSnapshots('run-rb-1', mSnap as any, dSnap as any),
        after: pairFromVerifiedData('run-rb-1', applyDocMutation(mSnap.data() ?? null, patch, 'update'), det),
      }],
    });
    tx.update(reqRef, patch);
    tx.set(detRef, det);
    applyQcSpikeCaptureInTransaction(batchDb as any, tx as any, APP_ID, staged);
    throw new Error('SIMULATED_ABORT');
  }), /SIMULATED_ABORT/);
  const rbSnap = await getDoc(doc(batchDb, `artifacts/${APP_ID}/requests/run-rb-1`));
  assert.equal(rbSnap.data()?.['status'], 'approved');
  assert.equal((await listOutboxDocs()).filter(d => d.data['requestId'] === 'run-rb-1').length, 0);
});
