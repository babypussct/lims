import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { RulesTestEnvironment, assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteField, doc, getDoc, getDocs, query, serverTimestamp, setDoc, setLogLevel, updateDoc, where, writeBatch } from 'firebase/firestore';
import { STANDARDS_ACCOUNT_PRESETS, resolveEffectiveUserPermissions, type StandardsAccountPreset } from '../../../core/auth/access-control';
import { ActivityEventService } from '../../../core/services/activity-event.service';
import { AuthService } from '../../../core/services/auth.service';
import type { StandardRequest } from '../../../core/models/standard.model';
import { StandardRequestService } from './standard-request.service';
import { StandardStocktakeService } from './standard-stocktake.service';
import { StandardUsageService } from './standard-usage.service';

// Standards-only accounts, against the repository's real rules and the shipped services.
setLogLevel('silent');

const APP_ID = 'lims-standards-account-test-app';
const base = `artifacts/${APP_ID}`;
const preset = (id: StandardsAccountPreset['id']) => [...STANDARDS_ACCOUNT_PRESETS.find(item => item.id === id)!.permissions];
const account = (uid: string, customPermissions: string[], role = 'standards', extra: object = {}) => ({
  uid, email: `${uid}@example.test`, displayName: uid, role, roleId: '', permissions: [] as string[], customPermissions, ...extra,
});
type Account = ReturnType<typeof account>;

const lookup = account('lookup', preset('lookup'));
const requester = account('requester', preset('requester'));
const keeper = account('keeper', preset('storekeeper'));
const approver = account('approver', preset('approver'));
const secondApprover = account('approver-2', preset('approver'));
// Everything an administrator could tick by mistake, on every field the other roles use.
const everything = [
  'standard_audit_view', 'standard_delete', 'standard_log_delete', 'inventory_view', 'inventory_edit', 'sop_view', 'sop_edit',
  'sop_approve', 'batch_run', 'report_view', 'recipe_view', 'recipe_edit', 'user_manage', 'system_manage', 'master_data_manage',
  'policy_manage', 'duty_manage', 'result_view', '*',
];
const misgranted = account('misgranted', ['standard_view', ...everything], 'standards', { roleId: 'role_qc_lead', permissions: everything });
const empty = account('empty', [], 'standards', { roleId: 'role_qc_lead', permissions: ['standard_view'] });
const staffEditor = account('staff-editor', ['standard_view', 'standard_edit'], 'staff');
const portal = [lookup, requester, keeper, approver, misgranted, empty];
const everyone = [...portal, secondApprover, staffEditor];

let env: RulesTestEnvironment;
const dbFor = (user: Account) => env.authenticatedContext(user.uid, { email: user.email }).firestore();
async function admin<T>(work: (db: any) => Promise<T>): Promise<T> {
  let result!: T;
  await env.withSecurityRulesDisabled(async context => { result = await work(context.firestore()); });
  return result;
}
const seed = (path: string, data: object, merge = false) => admin(db => setDoc(doc(db, `${base}/${path}`), data, { merge }));
const read = (path: string) => admin(async db => (await getDoc(doc(db, `${base}/${path}`))).data() as any);
const get = (user: Account, path: string) => getDoc(doc(dbFor(user), `${base}/${path}`));

function session(user: Account) {
  const fb: any = { db: dbFor(user), APP_ID, updateMetadata: async () => {} };
  const granted = resolveEffectiveUserPermissions(user as any, {});
  const auth: any = Object.assign(Object.create(AuthService.prototype), {
    currentUser: () => user, currentUserUid: () => user.uid, isStandardsAccount: () => user.role === 'standards',
    isManager: () => false, hasPermission: (permission: string) => granted.includes(permission),
  });
  const activityEvents = Object.assign(Object.create(ActivityEventService.prototype), { fb, auth });
  const deltaSync = { getSingletonStatus: () => 'idle' };
  const shared = { deltaSync, fb, auth, activityEvents, cache: { _mergeAndSave: () => {}, invalidateExpiryAlertCache: () => {} } };
  const notificationCenter = {
    publishActivityProjection: async () => {}, dispatchActivityProjectionIfEnabled: async () => {},
    publishLegacyIfActivityProjectionDisabled: async () => {},
  };
  return {
    requests: Object.assign(Object.create(StandardRequestService.prototype), { ...shared, notificationCenter }) as StandardRequestService,
    usage: Object.assign(Object.create(StandardUsageService.prototype), { ...shared, notificationCenter, invalidateUsageHistory: () => {} }) as StandardUsageService,
    stocktake: Object.assign(Object.create(StandardStocktakeService.prototype), shared) as StandardStocktakeService,
  };
}
const borrow = async (user: Account, standardId = 'lot'): Promise<string> => {
  const request = { standardId, purpose: 'Chạy mẫu', expectedAmount: 5, requestDate: Date.now() } as StandardRequest;
  await session(user).requests.createRequest(request);
  return request.id!;
};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-lims-standards-account',
    firestore: { rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8') },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  for (const user of everyone) await seed(`users/${user.uid}`, user);
  await seed('roles_config/role_qc_lead', { permissions: everything });
  await seed('reference_standards/lot', {
    id: 'lot', name: 'Chuẩn A', internal_id: 'AA01', lot_number: 'L1', unit: 'mg', initial_amount: 100, current_amount: 50,
    status: 'AVAILABLE', lastUpdated: serverTimestamp(),
  });
});
after(() => env.cleanup());

test('a standards-only account reads nothing of the laboratory outside standards, whatever was granted to it', async () => {
  const closed = [
    'inventory/item', 'sops/item', 'recipes/item', 'requests/item', 'results_details/item', 'print_jobs/item', 'daily_checklists/2026-12-30',
    'sample_description_master/item', 'system_updates/item', 'duty_staff/item', 'duty_schedules/2026-12-30', 'master_targets/item',
    'master_analytes/item', 'matrix_types/item', 'master_devices/item', 'stats/item',
  ];
  for (const path of closed) await seed(path, { name: 'seed', status: 'approved' });
  for (const user of portal) {
    for (const path of closed) {
      await assertFails(get(user, path));
      await assertFails(getDocs(collection(dbFor(user), `${base}/${path.slice(0, path.lastIndexOf('/'))}`)));
      await assertFails(setDoc(doc(dbFor(user), `${base}/${path}`), { name: 'changed' }, { merge: true }));
    }
    await assertFails(setDoc(doc(dbFor(user), `${base}/config/system`), { maintenance: true }));
    // It can neither promote itself nor widen its own list.
    await assertFails(updateDoc(doc(dbFor(user), `${base}/users/${user.uid}`), { role: 'staff' }));
    await assertFails(updateDoc(doc(dbFor(user), `${base}/users/${user.uid}`), { customPermissions: ['standard_approve', 'standard_edit'] }));
  }
});

test('each preset opens exactly its own part of the standards module', async () => {
  await seed('target_groups/item', { name: 'Nhóm' });
  await seed('standard_requests/other', { requestedBy: 'someone', status: 'PENDING_APPROVAL', standardId: 'lot' });
  for (const user of [lookup, requester, keeper, approver, misgranted]) {
    await assertSucceeds(get(user, 'reference_standards/lot'));
    await assertSucceeds(get(user, 'target_groups/item'));
    await assertFails(setDoc(doc(dbFor(user), `${base}/target_groups/item`), { name: 'changed' }));
  }
  // Only customPermissions counts: this account has none, though its role group and old list say otherwise.
  await assertFails(get(empty, 'reference_standards/lot'));
  await assertFails(get(empty, 'target_groups/item'));

  for (const user of [keeper, approver]) {
    await assertSucceeds(get(user, 'standard_requests/other'));
    await assertSucceeds(get(user, `users/${requester.uid}`));
  }
  for (const user of [lookup, requester, misgranted, empty]) {
    await assertFails(get(user, 'standard_requests/other'));
    await assertFails(get(user, `users/${keeper.uid}`));
    await assertSucceeds(get(user, `users/${user.uid}`));
  }

  const rename = (user: Account) => updateDoc(doc(dbFor(user), `${base}/reference_standards/lot`), { location: `Tủ ${user.uid}`, lastUpdated: serverTimestamp() });
  await assertSucceeds(rename(keeper));
  for (const user of [lookup, requester, approver, misgranted, empty]) await assertFails(rename(user));
  await assert.rejects(borrow(lookup), /không có quyền đăng ký/);
});

test('borrow, approve and return run end to end between a requester, an approver and a storekeeper', async () => {
  const id = await borrow(requester);
  assert.equal((await read(`standard_requests/${id}`)).status, 'PENDING_APPROVAL');
  const own = await assertSucceeds(getDocs(query(collection(dbFor(requester), `${base}/standard_requests`), where('requestedBy', '==', requester.uid))));
  assert.equal(own.size, 1);

  await assert.rejects(session(keeper).requests.dispenseStandard(id, 'lot', keeper.uid, keeper.displayName), /không có quyền duyệt/);
  await assert.rejects(session(keeper).requests.updateRequestStatus(id, 'REJECTED', { rejectionReason: 'x' }), /Chỉ người duyệt/);
  await session(approver).requests.dispenseStandard(id, 'lot', approver.uid, approver.displayName);
  assert.equal((await read('reference_standards/lot')).current_holder_uid, requester.uid);

  await session(requester).requests.updateRequestStatus(id, 'PENDING_RETURN', { reportedAmountUsed: 5, reportedUnit: 'mg' });
  await session(keeper).requests.returnStandard(id, 'lot', keeper.uid, keeper.displayName, false, 5, 'mg');
  const lot = await read('reference_standards/lot');
  assert.deepEqual([lot.status, lot.current_amount, lot.current_holder_uid], ['AVAILABLE', 45, undefined]);
  assert.equal((await read(`standard_requests/${id}`)).receivedBy, keeper.uid);
  const actions = await admin(async db => (await getDocs(collection(db, `${base}/logs`))).docs.map(item => item.data() as any));
  assert.deepEqual(actions.map(item => item.action).sort(), ['APPROVE_STANDARD_REQUEST', 'REPORT_RETURN_STANDARD', 'REQUEST_STANDARD', 'RETURN_STANDARD']);
});

test('nobody approves or assigns to themselves, in the app or by writing to the database directly', async () => {
  const id = await borrow(approver);
  await assert.rejects(session(approver).requests.dispenseStandard(id, 'lot', approver.uid, approver.displayName), /không thể tự duyệt/);

  const handOver = (actor: Account, holder: Account, requestId: string) => {
    const db = dbFor(actor), batch = writeBatch(db), now = Date.now();
    batch.update(doc(db, `${base}/reference_standards/lot`), {
      status: 'IN_USE', current_holder: holder.displayName, current_holder_uid: holder.uid, current_request_id: requestId,
      has_pending_request: deleteField(), lastUpdated: serverTimestamp(),
    });
    batch.update(doc(db, `${base}/standard_requests/${requestId}`), {
      status: 'IN_PROGRESS', approvedBy: actor.uid, approvedByName: actor.displayName, approvalDate: now, updatedAt: now, lastUpdated: serverTimestamp(),
    });
    return batch.commit();
  };
  await assertFails(handOver(approver, approver, id));
  await assertFails(handOver(keeper, approver, id));
  // The lot alone cannot be marked as held either.
  const hold = (actor: Account, holderFields: object) => updateDoc(doc(dbFor(actor), `${base}/reference_standards/lot`), {
    status: 'IN_USE', ...holderFields, lastUpdated: serverTimestamp(),
  });
  for (const actor of [approver, keeper]) {
    await assertFails(hold(actor, { current_holder: actor.displayName, current_holder_uid: actor.uid }));
    await assertFails(hold(actor, { current_holder: actor.displayName }));
  }
  await assertFails(hold(keeper, { current_holder: requester.displayName, current_holder_uid: requester.uid }));
  // Another approver can, so the rule blocks the person and not the request.
  await assertSucceeds(handOver(secondApprover, approver, id));
});

test('direct assignment and backfill stay with the people allowed to hand over', async () => {
  const assign = (actor: Account, to: Account) => session(actor).requests.createRequest(
    { standardId: 'lot', purpose: 'Gán', requestedBy: to.uid, requestedByName: to.displayName, requestDate: Date.now() } as StandardRequest, true);
  await assert.rejects(assign(keeper, requester), /không có quyền gán/);
  await assert.rejects(assign(approver, approver), /không thể tự gán/);
  await assign(approver, requester);
  assert.equal((await read('reference_standards/lot')).current_holder_uid, requester.uid);
  await assert.rejects(session(keeper).usage.recordBackfillUsage('lot', { amount_used: 1 } as any, requester.uid, requester.displayName), /không có quyền nhập bù/);
});

test('the holder records usage, including the entry that raises the low-stock warning', async () => {
  const id = await borrow(requester);
  await session(approver).requests.dispenseStandard(id, 'lot', approver.uid, approver.displayName);
  await session(requester).usage.logUsageForRequest(id, 'lot', 35, 'mg', 'Chạy mẫu', requester.uid, requester.displayName);
  assert.equal((await read('reference_standards/lot')).current_amount, 15);
  await assert.rejects(session(keeper).usage.logUsageForRequest(id, 'lot', 1, 'mg', 'x', keeper.uid, keeper.displayName), /của người khác/);
});

test('an approver declines a request and the lot is free again', async () => {
  const id = await borrow(requester);
  await session(approver).requests.updateRequestStatus(id, 'REJECTED', { rejectionReason: 'Đang kiểm kê' });
  assert.equal((await read(`standard_requests/${id}`)).status, 'REJECTED');
  assert.equal((await read('reference_standards/lot')).has_pending_request, undefined);
});

test('a storekeeper counts, an approver closes the stocktake', async () => {
  const counter = session(keeper).stocktake, closer = session(approver).stocktake;
  const id = await counter.create('Tháng 12', [], 1);
  await counter.recordCount(id, 'lot', 48, 50, 'Cân lại');
  const lots = [await read('reference_standards/lot')];
  await assert.rejects(counter.approve(await read(`standard_stocktakes/${id}`), lots, new Set()), /không có quyền duyệt/);
  await closer.approve(await read(`standard_stocktakes/${id}`), lots, new Set());
  await closer.applyApproved(await read(`standard_stocktakes/${id}`));
  assert.equal((await read('reference_standards/lot')).current_amount, 48);
  assert.equal((await read(`standard_stocktakes/${id}`)).status, 'COMPLETED');
});

test('activity: standards events only, never a public trace or another module', async () => {
  const event = (user: Account, id: string, overrides: object = {}) => setDoc(doc(dbFor(user), `${base}/logs/${id}`), {
    id, eventId: id, schemaVersion: 2, action: 'REQUEST_STANDARD', module: 'STANDARD', audience: 'STANDARD_VIEW', importance: 'IMPORTANT',
    auditClass: 'BUSINESS', activityVisible: true, actorUid: user.uid, actorName: user.displayName, user: user.displayName,
    details: 'x', timestamp: serverTimestamp(), lastUpdated: serverTimestamp(), publicTraceable: false, ...overrides,
  });
  await assertFails(event(lookup, 'lookup-event'));
  await assertFails(event(misgranted, 'mis-event', { action: 'SAVE_RESULT_DRAFT', module: 'RESULT', audience: 'RESULT_OPERATOR', importance: 'NORMAL' }));
  await assertFails(event(keeper, 'result-event', { action: 'SAVE_RESULT_DRAFT', module: 'RESULT', audience: 'RESULT_OPERATOR', importance: 'NORMAL' }));
  await seed('logs/result', { audience: 'RESULT_VIEW', activityVisible: true, auditClass: 'BUSINESS', schemaVersion: 2 });
  for (const user of portal) {
    await assertFails(get(user, 'logs/result'));
    await assertFails(setDoc(doc(dbFor(user), `${base}/public_traceability/any`), { requestId: 'any' }));
  }
});

test('staff keep their current way of working: the edit permission still hands a standard over', async () => {
  const id = await borrow(requester);
  await session(staffEditor).requests.dispenseStandard(id, 'lot', staffEditor.uid, staffEditor.displayName);
  assert.equal((await read('reference_standards/lot')).status, 'IN_USE');
});
