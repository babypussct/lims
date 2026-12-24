import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import {
  RulesTestEnvironment, assertFails, assertSucceeds, initializeTestEnvironment
} from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, setLogLevel, updateDoc, writeBatch
} from 'firebase/firestore';
import { signal } from '@angular/core';
import type { StockHistoryItem } from '../models/inventory.model';
import { buildStockCardDocument } from '../../features/inventory/inventory-print-document';
import { ActivityEventService } from './activity-event.service';
import { StateService } from './state.service';

// Runs the shipped batch workflows against the repository's real rules: every
// stock change must leave a matching stock card entry in the same commit.
setLogLevel('silent');

const APP_ID = 'lims-stock-ledger-test-app';
const base = `artifacts/${APP_ID}`;
const approver = { uid: 'ledger-qc', email: 'ledger-qc@example.test', displayName: 'QC Lead', role: 'staff', roleId: 'role_qc_lead' };
const technician = { uid: 'ledger-ktv', email: 'ledger-ktv@example.test', displayName: 'KTV', role: 'staff', roleId: 'role_lab_technician' };
const sop: any = { id: 'S', name: 'SOP S', category: 'c', ref: 'R', version: 1, consumables: [], targets: [] };

let env: RulesTestEnvironment;
const dbFor = (user: typeof approver) => env.authenticatedContext(user.uid, { email: user.email }).firestore();

async function admin<T>(work: (db: any) => Promise<T>): Promise<T> {
  let result!: T;
  await env.withSecurityRulesDisabled(async context => { result = await work(context.firestore()); });
  return result;
}
const seed = (path: string, data: object) => admin(db => setDoc(doc(db, `${base}/${path}`), data));
const read = (path: string) => admin(async db => (await getDoc(doc(db, `${base}/${path}`))).data() as any);
const list = (path: string) => admin(async db =>
  (await getDocs(collection(db, `${base}/${path}`))).docs.map(row => ({ id: row.id, ...row.data() }) as any));

async function seedStock(id: string, stock: number) {
  await seed(`inventory/${id}`, { id, name: id, stock, unit: 'ml', lastUpdated: serverTimestamp() });
  await seed(`inventory/${id}/history/start`, {
    timestamp: serverTimestamp(), lastUpdated: serverTimestamp(), actionType: 'CREATE',
    amountChange: stock, stockAfter: stock, reference: 'Khởi tạo', user: 'x'
  });
}

/** The printed stock card is the strictest check that history explains the balance. */
async function assertStockCard(id: string, stock: number, actions: string[]) {
  const item = await read(`inventory/${id}`);
  const history = await list(`inventory/${id}/history`) as StockHistoryItem[];
  assert.ok(Math.abs(item.stock - stock) < 1e-9, `${id}: ${item.stock} != ${stock}`);
  history.sort((a, b) => a.timestamp.toMillis() - b.timestamp.toMillis());
  assert.deepEqual(history.map(row => row.actionType), ['CREATE', ...actions]);
  assert.doesNotThrow(() => buildStockCardDocument(item, history));
  return history;
}

function stateFor(user: typeof approver) {
  const fb = { db: dbFor(user), APP_ID };
  const auth = {
    canApprove: () => true, canRunBatch: () => true, getRequestScope: () => 'session', currentUser: () => user
  };
  const toasts: string[] = [];
  const state: any = Object.assign(Object.create(StateService.prototype), {
    fb, auth,
    MAX_DIRECT_REQUEST_PAYLOAD_BYTES: 850_000,
    statsService: { incrementStatsWithReconciliation: async () => {}, reconcilePendingStats: async () => {} },
    activityEvents: Object.assign(Object.create(ActivityEventService.prototype), { fb, auth }),
    sops: signal([sop]),
    inventoryMap: signal({}),
    safetyConfig: signal({ defaultMargin: 0, rules: {} }),
    injector: { get: () => ({ calculateSopNeeds: () => [] }) },
    confirmationService: { confirm: async () => true },
    toast: { show: (message: string) => toasts.push(message) },
    dailyChecklistMaterializer: {
      materializeRequestBestEffort: async () => {}, materializeRequestsBestEffort: async () => {},
      syncRequestBestEffort: async () => {}, deleteEntryBestEffort: async () => {}
    },
    dispatchActivityNotificationIfEnabled: async () => {},
    getAvailableTargetGroupsForTraceability: async () => []
  });
  return { state, toasts };
}

const need = (name: string, amount: number): any => ({
  name, isComposite: false, stockNeed: amount, totalQty: amount, baseAmount: amount, unit: 'ml', stockUnit: 'ml', breakdown: []
});
const inputs = (extra: object = {}) => ({ n_sample: 1, analysisDate: '2026-12-24', sampleList: ['A1'], safetyMargin: 0, ...extra });

async function pendingRequest(items: { name: string; amount: number }[], id = 'R') {
  await seed(`requests/${id}`, {
    status: 'pending', sopId: 'S', sopName: 'SOP S', sopVersion: 1, analysisDate: '2026-12-24',
    inputs: inputs(), sampleList: ['A1'], items: items.map(item => ({ ...item, unit: 'ml' })),
    user: technician.displayName, createdByUid: technician.uid,
    timestamp: serverTimestamp(), lastUpdated: serverTimestamp()
  });
  return requestRow(id);
}
const requestRow = async (id = 'R') => ({ id, ...(await read(`requests/${id}`)) });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-lims-stock-ledger',
    firestore: { rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8') }
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  for (const user of [approver, technician]) {
    await seed(`users/${user.uid}`, { ...user, permissions: [], customPermissions: [] });
  }
  await seed('sops/S', sop);
  await seedStock('chem', 10);
  await seedStock('acid', 5);
});
after(() => env.cleanup());

test('approving, editing and revoking a batch keeps every stock card continuous', async () => {
  const { state, toasts } = stateFor(approver);
  // The same chemical listed twice must become one entry, not two with the same time.
  const request = await pendingRequest([{ name: 'chem', amount: 0.1 }, { name: 'chem', amount: 0.2 }, { name: 'acid', amount: 1 }]);
  assert.ok(await state.approveRequest(request), toasts.join(' | '));
  const [, deduct] = await assertStockCard('chem', 9.7, ['SOP_DEDUCT']);
  assert.equal(deduct.requestId, 'R');
  assert.equal(deduct.user, approver.displayName);
  assert.match(deduct.reference, /SOP S \(phiếu R\)/);

  assert.ok(await state.updateApprovedRequest(await requestRow(), sop, [need('chem', 2)], inputs()), toasts.join(' | '));
  await assertStockCard('chem', 8, ['SOP_DEDUCT', 'SOP_DEDUCT']);
  await assertStockCard('acid', 5, ['SOP_DEDUCT', 'SOP_RETURN']);

  await state.revokeApproval(await requestRow(), 'pending');
  assert.equal((await requestRow()).status, 'pending', toasts.join(' | '));
  await assertStockCard('chem', 10, ['SOP_DEDUCT', 'SOP_DEDUCT', 'SOP_RETURN']);
});

test('a second revoke from a stale screen never returns stock twice', async () => {
  for (const second of ['rejected', 'pending']) {
    const id = `R-${second}`;
    const { state, toasts } = stateFor(approver);
    await state.approveRequest(await pendingRequest([{ name: 'chem', amount: 4 }], id));
    const stale = await requestRow(id);
    await state.revokeApproval(stale, 'pending');
    await state.revokeApproval(stale, second);
    assert.equal((await read('inventory/chem')).stock, 10, second);
    assert.equal((await requestRow(id)).status, 'pending');
    assert.match(toasts.at(-1)!, /không còn ở trạng thái đã duyệt/);
  }
});

test('rejecting from a stale screen cannot close a batch that was just approved', async () => {
  const { state, toasts } = stateFor(approver);
  const stale = await pendingRequest([{ name: 'chem', amount: 1 }]);
  assert.ok(await state.approveRequest(stale), toasts.join(' | '));
  await state.rejectRequest(stale);
  assert.equal((await requestRow()).status, 'approved');
  assert.match(toasts.at(-1)!, /đã thay đổi trạng thái/);
  await assertStockCard('chem', 9, ['SOP_DEDUCT']);

  await state.rejectRequest(await pendingRequest([{ name: 'chem', amount: 1 }], 'R2'));
  assert.equal((await requestRow('R2')).status, 'rejected', toasts.join(' | '));
  await assertStockCard('chem', 9, ['SOP_DEDUCT']);
});

test('revoke returns what the batch holds now, not what the screen showed', async () => {
  const { state } = stateFor(approver);
  await state.approveRequest(await pendingRequest([{ name: 'chem', amount: 4 }]));
  const stale = await requestRow();
  await state.updateApprovedRequest(stale, sop, [need('chem', 1)], inputs());
  await state.revokeApproval(stale, 'rejected');
  assert.equal((await requestRow()).status, 'rejected');
  assert.equal((await read('inventory/chem')).stock, 10);
});

test('revoke changes nothing and names the chemical when an inventory record is gone', async () => {
  const { state, toasts } = stateFor(approver);
  await state.approveRequest(await pendingRequest([{ name: 'chem', amount: 4 }, { name: 'acid', amount: 1 }]));
  await admin(db => deleteDoc(doc(db, `${base}/inventory/acid`)));
  await state.revokeApproval(await requestRow(), 'pending');
  assert.equal((await requestRow()).status, 'approved');
  await assertStockCard('chem', 6, ['SOP_DEDUCT']);
  assert.equal(await read('inventory/acid'), undefined);
  assert.match(toasts.at(-1)!, /"acid" không còn trong kho/);
});

test('approval that lacks stock changes neither the batch, the balance nor the card', async () => {
  const { state } = stateFor(approver);
  // Each line fits on its own; together they do not.
  const request = await pendingRequest([{ name: 'acid', amount: 1 }, { name: 'chem', amount: 6 }, { name: 'chem', amount: 6 }]);
  assert.equal(await state.approveRequest(request), undefined);
  assert.equal((await requestRow()).status, 'pending');
  await assertStockCard('chem', 10, []);
  await assertStockCard('acid', 5, []);
});

test('direct approval and a large batch plan record every item within the rules read limit', async () => {
  const { state, toasts } = stateFor(approver);
  assert.ok(await state.directApproveWithWorksheet(sop, [need('chem', 1)], inputs()), toasts.join(' | '));
  await assertStockCard('chem', 9, ['SOP_DEDUCT']);

  // The whole chemical inventory holds about 30 items.
  const ids = Array.from({ length: 35 }, (_, i) => `bulk-${i}`);
  await Promise.all(ids.map(id => seedStock(id, 10)));
  const plan = [0, 1, 2].map(() => ({ sop, calculatedItems: ids.map(id => need(id, 0.1)), formInputs: inputs() }));
  const result = await state.directApproveBatchPlan(plan);
  assert.equal(result?.length, 3, toasts.join(' | '));
  const [, entry] = await assertStockCard('bulk-34', 9.7, ['SOP_DEDUCT']);
  for (const row of result) assert.ok(entry.reference.includes(row.requestId));
});

test('workflow entries cannot be forged outside a batch commit or by non-approvers', async () => {
  await pendingRequest([{ name: 'chem', amount: 1 }]);
  const entry = (user: typeof approver, extra: object = {}) => ({
    timestamp: serverTimestamp(), lastUpdated: serverTimestamp(), actionType: 'SOP_DEDUCT',
    amountChange: -1, stockAfter: 9, reference: 'x', user: user.displayName, requestId: 'R', ...extra
  });
  const commit = (user: typeof approver, data: object, touchRequest: boolean) => {
    const db = dbFor(user);
    const batch = writeBatch(db);
    batch.update(doc(db, `${base}/inventory/chem`), { stock: 9, lastUpdated: serverTimestamp() });
    batch.set(doc(collection(db, `${base}/inventory/chem/history`)), data);
    if (touchRequest) batch.update(doc(db, `${base}/requests/R`), { status: 'rejected', rejectedAt: serverTimestamp(), lastUpdated: serverTimestamp() });
    return batch.commit();
  };
  await assertFails(commit(approver, entry(approver), false));
  await assertFails(commit(technician, entry(technician), false));
  for (const extra of [
    { amountChange: 1 }, { actionType: 'SOP_RETURN' }, { stockAfter: -1 }, { user: 'Người khác' },
    { requestId: 'missing' }, { requestId: 'R/x' }, { requestId: 5 }, { note: 'x' }
  ]) await assertFails(commit(approver, entry(approver, extra), true));
  await assertSucceeds(commit(approver, entry(approver), true));
  const [row] = (await list('inventory/chem/history')).filter(item => item.actionType === 'SOP_DEDUCT');
  await assertFails(updateDoc(doc(dbFor(approver), `${base}/inventory/chem/history/${row.id}`), { stockAfter: 1 }));
});
