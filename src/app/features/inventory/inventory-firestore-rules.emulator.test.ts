import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import {
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  serverTimestamp,
  setDoc,
  setLogLevel,
  updateDoc,
  writeBatch
} from 'firebase/firestore';
import { ActivityEventService } from '../../core/services/activity-event.service';
import type { InventoryItem } from '../../core/models/inventory.model';
import { buildStockCardDocument } from './inventory-print-document';
import { INVENTORY_ITEM_EXISTS, INVENTORY_STOCK_CHANGED, InventoryService } from './inventory.service';

// Expected Rules denials are part of these tests; keep them out of the output.
setLogLevel('silent');

const PROJECT_ID = 'demo-lims-inventory-rules';
// Test files run in parallel and clearFirestore() wipes a whole project.
const APP_ID = 'lims-inventory-rules-test-app';
const INVENTORY = `artifacts/${APP_ID}/inventory`;
const ITEM = `${INVENTORY}/methanol`;
const HISTORY = `${ITEM}/history`;

const users = {
  technician: { uid: 'inv-technician', email: 'inv-technician@example.test', displayName: 'Kiểm nghiệm viên', role: 'staff', roleId: 'role_lab_technician', customPermissions: [] as string[] },
  approver: { uid: 'inv-approver', email: 'inv-approver@example.test', displayName: 'QC Lead', role: 'staff', roleId: 'role_qc_lead', customPermissions: [] as string[] },
  batchOnly: { uid: 'inv-batch-only', email: 'inv-batch-only@example.test', displayName: 'Batch Only', role: 'staff', roleId: '', customPermissions: ['inventory_view', 'batch_run'] },
  staffDefault: { uid: 'inv-staff', email: 'inv-staff@example.test', displayName: 'Staff', role: 'staff', roleId: 'role_staff_default', customPermissions: [] as string[] },
  manager: { uid: 'inv-manager', email: 'inv-manager@example.test', displayName: 'Manager', role: 'manager', roleId: 'role_manager', customPermissions: [] as string[] }
};
type TestUser = (typeof users)[keyof typeof users];

const seedTime = Timestamp.fromMillis(1_700_000_000_000);
const methanol = {
  id: 'methanol', name: 'Methanol', stock: 100, unit: 'ml', category: 'solvent',
  threshold: 10, location: 'Tủ A', lastUpdated: seedTime
};

let env: RulesTestEnvironment;

function dbFor(user: TestUser) {
  return env.authenticatedContext(user.uid, { email: user.email }).firestore();
}

async function seed(path: string, data: Record<string, unknown>): Promise<void> {
  await env.withSecurityRulesDisabled(context => setDoc(doc(context.firestore(), path), data));
}

async function read(path: string) {
  let data: Record<string, any> | undefined;
  await env.withSecurityRulesDisabled(async context => {
    data = (await getDoc(doc(context.firestore(), path))).data();
  });
  return data;
}

async function historyRows(itemId = 'methanol') {
  let rows: Record<string, any>[] = [];
  await env.withSecurityRulesDisabled(async context => {
    rows = (await getDocs(collection(context.firestore(), `${INVENTORY}/${itemId}/history`))).docs.map(d => d.data());
  });
  return rows;
}

/** Runs the shipped service, so the payloads are the ones the app really sends. */
function inventoryService(user: TestUser): InventoryService {
  const fb = { db: dbFor(user), APP_ID, updateMetadata: async () => undefined };
  const auth = { currentUser: () => user };
  return Object.assign(Object.create(InventoryService.prototype), {
    fb,
    auth,
    state: { getCurrentUserName: () => user.displayName, publishInventoryChanges: () => undefined },
    readMonitor: { record: () => undefined },
    notificationCenter: { dispatchActivityProjectionIfEnabled: async () => undefined },
    activityEvents: Object.assign(Object.create(ActivityEventService.prototype), { fb, auth }),
    invalidateLocalInventoryCache: () => undefined
  }) as InventoryService;
}

function historyEntry(user: TestUser, overrides: Record<string, unknown> = {}) {
  return {
    timestamp: serverTimestamp(),
    lastUpdated: serverTimestamp(),
    actionType: 'IMPORT',
    amountChange: 5,
    stockAfter: 105,
    reference: 'Nhập nhanh',
    user: user.displayName,
    ...overrides
  };
}

/** Commits a parent stock change together with one history entry. */
function commitStock(user: TestUser, stock: number, entry: Record<string, unknown>) {
  const db = dbFor(user);
  const batch = writeBatch(db);
  batch.update(doc(db, ITEM), { stock, lastUpdated: serverTimestamp() });
  batch.set(doc(collection(db, HISTORY)), entry);
  return batch.commit();
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8') }
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await Promise.all(Object.values(users).map(user => seed(`artifacts/${APP_ID}/users/${user.uid}`, {
    email: user.email, displayName: user.displayName, role: user.role, roleId: user.roleId,
    permissions: [], customPermissions: user.customPermissions
  })));
  await seed(ITEM, methanol);
  await seed(`${HISTORY}/seeded`, {
    timestamp: seedTime, lastUpdated: seedTime, actionType: 'CREATE',
    amountChange: 100, stockAfter: 100, reference: 'Khởi tạo', user: users.manager.displayName
  });
});

after(async () => {
  await env.cleanup();
});

// --- Direct SDK abuse ---

test('inventory editor cannot store negative, non-finite or non-numeric stock', async () => {
  for (const user of [users.technician, users.manager]) {
    const db = dbFor(user);
    for (const stock of [-1, -0.0001, NaN, Infinity, -Infinity, '50', null]) {
      await assertFails(updateDoc(doc(db, ITEM), { stock, lastUpdated: serverTimestamp() }));
      await assertFails(setDoc(doc(db, `${INVENTORY}/new-item`), {
        ...methanol, id: 'new-item', stock, lastUpdated: serverTimestamp()
      }));
    }
    await assertFails(updateDoc(doc(db, ITEM), { stock: increment(-101), lastUpdated: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, ITEM), { stock: deleteField(), lastUpdated: serverTimestamp() }));
  }
  assert.equal((await read(ITEM))?.['stock'], 100);
});

test('inventory editor cannot write unknown fields, workflow markers or malformed metadata', async () => {
  const db = dbFor(users.technician);
  for (const patch of [
    { isAdmin: true },
    { expiryDate: '2030-01-01' },
    { lastSopReassignmentRequestId: 'forged' },
    { status: 'APPROVED' },
    { _isDeleted: true },
    { name: '' },
    { name: deleteField() },
    { unit: 5 },
    { threshold: 'low' },
    { notes: 'x'.repeat(5001) },
    { ghsWarnings: 'GHS02' }
  ]) {
    await assertFails(updateDoc(doc(db, ITEM), { ...patch, lastUpdated: serverTimestamp() }));
  }
  await assertFails(setDoc(doc(db, `${INVENTORY}/extra`), {
    ...methanol, id: 'extra', extra: 1, lastUpdated: serverTimestamp()
  }));
});

test('inventory identity is bound to the document id', async () => {
  const db = dbFor(users.technician);
  await assertFails(updateDoc(doc(db, ITEM), { id: 'acetonitrile', lastUpdated: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, ITEM), { id: deleteField(), lastUpdated: serverTimestamp() }));
  await assertFails(setDoc(doc(db, `${INVENTORY}/acetone`), { ...methanol, lastUpdated: serverTimestamp() }));

  // A record from before the id field existed may receive its own id only.
  const { id: _id, ...legacy } = methanol;
  await seed(`${INVENTORY}/legacy`, legacy);
  await assertFails(updateDoc(doc(db, `${INVENTORY}/legacy`), { id: 'methanol', lastUpdated: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(db, `${INVENTORY}/legacy`), { id: 'legacy', lastUpdated: serverTimestamp() }));
});

test('inventory writes must carry the server timestamp', async () => {
  for (const user of [users.technician, users.batchOnly]) {
    const db = dbFor(user);
    await assertFails(updateDoc(doc(db, ITEM), { stock: 90 }));
    await assertFails(updateDoc(doc(db, ITEM), { stock: 90, lastUpdated: seedTime }));
    await assertFails(updateDoc(doc(db, ITEM), { stock: 90, lastUpdated: Timestamp.fromMillis(4_000_000_000_000) }));
  }
});

test('incomplete inventory records cannot be created by a merge write', async () => {
  // updateApprovedRequest() returns stock with set(merge). If the record is
  // gone, that write must fail instead of recreating it without metadata.
  for (const user of [users.technician, users.approver, users.manager]) {
    await assertFails(setDoc(doc(dbFor(user), `${INVENTORY}/missing`), {
      stock: increment(5), lastUpdated: serverTimestamp()
    }, { merge: true }));
  }
  assert.equal(await read(`${INVENTORY}/missing`), undefined);
});

test('physical deletion is Manager-only and requires a prior soft delete', async () => {
  for (const user of [users.technician, users.approver, users.batchOnly, users.staffDefault, users.manager]) {
    await assertFails(deleteDoc(doc(dbFor(user), ITEM)));
  }
  await seed(ITEM, { ...methanol, _isDeleted: true, status: 'DELETED' });
  for (const user of [users.technician, users.approver, users.batchOnly, users.staffDefault]) {
    await assertFails(deleteDoc(doc(dbFor(user), ITEM)));
  }
  await assertSucceeds(deleteDoc(doc(dbFor(users.manager), ITEM)));
});

test('soft delete cannot carry other changes and only a Manager can restore', async () => {
  const db = dbFor(users.technician);
  const tombstone = { _isDeleted: true, status: 'DELETED', lastUpdated: serverTimestamp() };
  await assertFails(updateDoc(doc(db, ITEM), { ...tombstone, stock: 0 }));
  await assertFails(updateDoc(doc(db, ITEM), { ...tombstone, status: 'ACTIVE' }));
  await assertSucceeds(updateDoc(doc(db, ITEM), tombstone));

  const restore = { _isDeleted: deleteField(), status: 'ACTIVE', lastUpdated: serverTimestamp() };
  await assertFails(updateDoc(doc(db, ITEM), restore));
  await assertFails(updateDoc(doc(dbFor(users.approver), ITEM), restore));
  await assertFails(updateDoc(doc(dbFor(users.manager), ITEM), { ...restore, stock: 999 }));
  await assertSucceeds(updateDoc(doc(dbFor(users.manager), ITEM), restore));
});

test('stock history is append-only for every role', async () => {
  for (const user of [users.technician, users.approver, users.manager]) {
    const entry = doc(dbFor(user), `${HISTORY}/seeded`);
    await assertFails(updateDoc(entry, { amountChange: 1 }));
    await assertFails(setDoc(entry, historyEntry(user)));
    await assertFails(deleteDoc(entry));
  }
  assert.equal((await read(`${HISTORY}/seeded`))?.['amountChange'], 100);
});

test('history cannot be written without the matching stock change in the same commit', async () => {
  const db = dbFor(users.technician);
  await assertFails(setDoc(doc(collection(db, HISTORY)), historyEntry(users.technician)));
  await assertFails(setDoc(doc(collection(db, HISTORY)), historyEntry(users.technician, {
    actionType: 'ADJUST', amountChange: 0, stockAfter: 100
  })));
  await assertFails(setDoc(doc(collection(db, `${INVENTORY}/ghost/history`)), historyEntry(users.technician, {
    actionType: 'CREATE', amountChange: 5, stockAfter: 5
  })));

  // The same entry is accepted when it describes the change being committed.
  await assertSucceeds(commitStock(users.technician, 105, historyEntry(users.technician)));
});

test('history cannot misreport amount, balance, direction, actor, time or shape', async () => {
  const user = users.technician;
  const { reference: _reference, ...withoutReference } = historyEntry(user);
  const forged: Record<string, Record<string, unknown>> = {
    'wrong amount': historyEntry(user, { amountChange: 4 }),
    'wrong balance': historyEntry(user, { stockAfter: 200 }),
    'wrong direction': historyEntry(user, { actionType: 'EXPORT' }),
    'create on an existing item': historyEntry(user, { actionType: 'CREATE' }),
    'unknown action': historyEntry(user, { actionType: 'GIFT' }),
    'another user': historyEntry(user, { user: users.manager.displayName }),
    'backdated timestamp': historyEntry(user, { timestamp: seedTime }),
    'backdated lastUpdated': historyEntry(user, { lastUpdated: seedTime }),
    'unknown field': historyEntry(user, { approvedBy: 'QC' }),
    'text amount': historyEntry(user, { amountChange: '5' }),
    'missing reference': withoutReference
  };
  for (const [label, entry] of Object.entries(forged)) {
    await assert.doesNotReject(assertFails(commitStock(user, 105, entry)), label);
  }
  assert.equal((await read(ITEM))?.['stock'], 100);
  assert.equal((await historyRows()).length, 1);
});

test('users without inventory_edit cannot create, edit, delete or write history', async () => {
  for (const user of [users.staffDefault, users.batchOnly]) {
    const db = dbFor(user);
    await assertFails(setDoc(doc(db, `${INVENTORY}/acetone`), { ...methanol, id: 'acetone', lastUpdated: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, ITEM), { name: 'Khác', lastUpdated: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, ITEM), { stock: 101, lastUpdated: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, ITEM), { _isDeleted: true, status: 'DELETED', lastUpdated: serverTimestamp() }));
    await assertFails(commitStock(user, 95, historyEntry(user, { actionType: 'EXPORT', amountChange: -5, stockAfter: 95 })));
  }
  await assertFails(updateDoc(doc(dbFor(users.staffDefault), ITEM), { stock: 90, lastUpdated: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(dbFor(users.batchOnly), ITEM), { stock: 90, lastUpdated: serverTimestamp() }));
});

// --- Valid application flows ---

const formItem = {
  id: 'acetone', name: 'Acetone', category: 'reagent', stock: 2.5, unit: 'L', threshold: null,
  location: null, supplier: '', notes: 'Lô mới', gtin: '08934567890128', lotNumber: 'L1', casNumber: '67-64-1',
  englishName: 'Acetone', ghsWarnings: ['GHS02'], hazardStatements: ['H225'], precautionaryStatements: []
} as unknown as InventoryItem;

test('InventoryService creates and edits items with matching history', async () => {
  const service = inventoryService(users.technician);
  await assertSucceeds(service.upsertItem(formItem, true, 'Tạo mới'));
  const created = (await read(`${INVENTORY}/acetone`))!;
  assert.equal(created['stock'], 2500);
  assert.equal(created['unit'], 'ml');
  assert.deepEqual((await historyRows('acetone')).map(row => [row['actionType'], row['amountChange'], row['stockAfter']]), [['CREATE', 2500, 2500]]);

  const edited = { ...formItem, stock: 2400.1, unit: 'ml', notes: 'Đã mở' };
  await assertSucceeds(service.upsertItem(edited, false, 'Kiểm kê', 2500));
  await assertSucceeds(service.upsertItem({ ...edited, notes: 'Chỉ sửa ghi chú' }, false, 'Ghi chú', 2400.1));
  assert.equal((await read(`${INVENTORY}/acetone`))?.['notes'], 'Chỉ sửa ghi chú');
  assert.equal((await historyRows('acetone')).length, 2);
});

test('InventoryService create cannot overwrite an existing record and stale edits with history are rejected', async () => {
  const service = inventoryService(users.technician);
  await assert.rejects(service.upsertItem({ ...methanol, name: 'Chất khác', stock: 1 } as InventoryItem, true, 'Tạo mới'), { message: INVENTORY_ITEM_EXISTS });
  // The form was opened at stock 80, but the server already holds 100.
  await assert.rejects(service.upsertItem({ ...methanol, stock: 90 } as InventoryItem, false, 'Sửa', 80), { message: INVENTORY_STOCK_CHANGED });
  const current = (await read(ITEM))!;
  assert.equal(current['name'], 'Methanol');
  assert.equal(current['stock'], 100);
});

test('editing details from a stale form keeps the balance a batch has changed since', async () => {
  // The form was opened at 100; a batch then took 30.
  await seed(ITEM, { ...methanol, stock: 70 });
  await assertSucceeds(inventoryService(users.technician).upsertItem(
    { ...methanol, location: 'Tủ B' } as InventoryItem, false, 'Đổi vị trí', 100
  ));
  const current = (await read(ITEM))!;
  assert.equal(current['stock'], 70);
  assert.equal(current['location'], 'Tủ B');
  assert.equal((await historyRows()).length, 1);
});

test('normalizing a legacy unit records the rescaled balance', async () => {
  await seed(`${INVENTORY}/legacy`, { ...methanol, id: 'legacy', stock: 2.5, unit: 'L' });
  await assertSucceeds(inventoryService(users.technician).upsertItem(
    { ...methanol, id: 'legacy', stock: 2.5, unit: 'L' } as InventoryItem, false, 'Sửa', 2.5
  ));
  assert.equal((await read(`${INVENTORY}/legacy`))?.['stock'], 2500);
  assert.equal((await historyRows('legacy'))[0]['stockAfter'], 2500);
});

test('only a Manager can start a new stock card period, and it never changes the balance', async () => {
  await seed(ITEM, { ...methanol, stock: 64.5 });
  const card = async () => buildStockCardDocument((await read(ITEM)) as InventoryItem, (await historyRows()) as any);
  await assert.rejects(card(), /chưa khớp/);

  await assertFails(inventoryService(users.technician).createStockCheckpoint('methanol'));
  await assertFails(commitStock(users.manager, 60, historyEntry(users.manager, { actionType: 'RECONCILE', amountChange: -4.5, stockAfter: 60 })));
  await assertSucceeds(inventoryService(users.manager).createStockCheckpoint('methanol'));
  assert.equal((await read(ITEM))?.['stock'], 64.5);
  assert.equal((await historyRows()).length, 2);
  await assertSucceeds(inventoryService(users.technician).updateStock('methanol', 64.5, 1, 'Nhập nhanh'));
  assert.equal((await card()).sections[1].rows.length, 2);
});

test('InventoryService quick adjustments keep stock and history in step', async () => {
  const service = inventoryService(users.technician);
  await assertSucceeds(service.updateStock('methanol', 100, 0.1, 'Nhập nhanh'));
  await assertSucceeds(service.updateStock('methanol', 100, 0.2, 'Nhập nhanh'));
  // This one also crosses the low-stock threshold and writes a second event.
  await assertSucceeds(service.updateStock('methanol', 100, -95.7, 'Xuất nhanh'));
  const rows = await historyRows();
  const total = rows.reduce((sum, row) => sum + row['amountChange'], 0);
  assert.equal(rows.length, 4);
  assert.ok(Math.abs(total - (await read(ITEM))!['stock']) < 1e-6);
  await assert.rejects(service.updateStock('methanol', 0, -1000, 'Xuất nhanh'), /không đủ/);
});

test('legacy records without optional fields or with numeric-string stock remain adjustable', async () => {
  await seed(`${INVENTORY}/legacy`, { name: 'Legacy', stock: '7', unit: 'g', expiryDate: '2020-01-01' });
  await assertSucceeds(inventoryService(users.technician).updateStock('legacy', 7, 3, 'Nhập nhanh'));
  assert.equal((await read(`${INVENTORY}/legacy`))?.['stock'], 10);
  await seed(`${INVENTORY}/no-stock`, { name: 'No stock', unit: 'g' });
  await assertSucceeds(inventoryService(users.technician).updateStock('no-stock', 0, 3, 'Nhập nhanh'));
});

test('InventoryService soft delete, Manager restore and recycle-bin deletion work in sequence', async () => {
  await assertSucceeds(inventoryService(users.technician).deleteItem('methanol', 'Xóa thủ công'));
  assert.equal((await read(ITEM))?.['_isDeleted'], true);
  await assertFails(inventoryService(users.technician).restoreItem('methanol'));
  await assertSucceeds(inventoryService(users.manager).restoreItem('methanol'));
  assert.equal((await read(ITEM))?.['status'], 'ACTIVE');
  await assertSucceeds(inventoryService(users.manager).deleteItem('methanol'));
  await assertSucceeds(deleteDoc(doc(dbFor(users.manager), ITEM)));
});

test('InventoryService bulk zero writes one correlated adjustment per item', async () => {
  const ids = Array.from({ length: 5 }, (_, i) => `bulk-${i}`);
  await Promise.all(ids.map((id, i) => seed(`${INVENTORY}/${id}`, { ...methanol, id, stock: i })));
  await assertSucceeds(inventoryService(users.technician).bulkZeroStock(ids, 'Kiểm kê'));
  for (const [i, id] of ids.entries()) {
    assert.equal((await read(`${INVENTORY}/${id}`))?.['stock'], 0);
    assert.equal((await historyRows(id))[0]['amountChange'] + i, 0);
  }
});

test('approval and worksheet-edit stock writes still work for the roles that perform them', async () => {
  // state.service.ts: approve/direct approve deduct with increment(-n).
  for (const user of [users.approver, users.batchOnly]) {
    await assertSucceeds(updateDoc(doc(dbFor(user), ITEM), { stock: increment(-10), lastUpdated: serverTimestamp() }));
  }
  // revokeApproval() returns stock; updateApprovedRequest() uses set(merge).
  const db = dbFor(users.approver);
  await assertSucceeds(updateDoc(doc(db, ITEM), { stock: increment(10), lastUpdated: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(db, ITEM), { stock: increment(5), lastUpdated: serverTimestamp() }, { merge: true }));
  await assertSucceeds(setDoc(doc(db, ITEM), { stock: increment(-5), lastUpdated: serverTimestamp() }, { merge: true }));
  assert.equal((await read(ITEM))?.['stock'], 90);
});

test('a Smart Batch plan can deduct many items in one commit', async () => {
  const ids = Array.from({ length: 60 }, (_, i) => `plan-${i}`);
  await Promise.all(ids.map(id => seed(`${INVENTORY}/${id}`, { ...methanol, id })));
  for (const user of [users.approver, users.batchOnly]) {
    const db = dbFor(user);
    const batch = writeBatch(db);
    ids.forEach(id => batch.update(doc(db, `${INVENTORY}/${id}`), { stock: increment(-1), lastUpdated: serverTimestamp() }));
    await assertSucceeds(batch.commit());
  }
});
