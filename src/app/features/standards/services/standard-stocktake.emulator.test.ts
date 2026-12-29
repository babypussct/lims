import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { RulesTestEnvironment, assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, setLogLevel, updateDoc } from 'firebase/firestore';
import { ActivityEventService } from '../../../core/services/activity-event.service';
import { StandardStocktakeService } from './standard-stocktake.service';

// The shipped service against the repository's real rules; only the local cache is replaced.
setLogLevel('silent');

const APP_ID = 'lims-stocktake-test-app';
const base = `artifacts/${APP_ID}`;
const person = (uid: string, customPermissions: string[]) => ({
  uid, email: `${uid}@example.test`, displayName: uid, role: 'staff', roleId: '', permissions: [] as string[], customPermissions,
});
const approver = person('approver', ['standard_view', 'standard_edit', 'standard_approve']);
const counter = person('counter', ['standard_view', 'standard_edit']);
const borrower = person('borrower', ['standard_view', 'standard_request']);

let env: RulesTestEnvironment;
const dbFor = (user: typeof approver) => env.authenticatedContext(user.uid, { email: user.email }).firestore();
async function admin<T>(work: (db: any) => Promise<T>): Promise<T> {
  let result!: T;
  await env.withSecurityRulesDisabled(async context => { result = await work(context.firestore()); });
  return result;
}
const seed = (path: string, data: object, merge = false) => admin(db => setDoc(doc(db, `${base}/${path}`), data, { merge }));
const read = (path: string) => admin(async db => (await getDoc(doc(db, `${base}/${path}`))).data() as any);
const events = () => admin(async db => (await getDocs(collection(db, `${base}/logs`))).docs.map(item => item.data() as any));

function session(user: typeof approver) {
  const fb: any = { db: dbFor(user), APP_ID, updateMetadata: async () => {} };
  const allowed = (permission: string) => user.customPermissions.includes(permission);
  const auth: any = {
    currentUser: () => user, hasPermission: allowed, canAssignStandards: () => allowed('standard_edit') || allowed('standard_approve'),
  };
  const cached: any[] = [];
  const service = Object.assign(Object.create(StandardStocktakeService.prototype), {
    fb, auth, cache: { _mergeAndSave: (items: any[]) => cached.push(...items) },
    activityEvents: Object.assign(Object.create(ActivityEventService.prototype), { fb, auth }),
  }) as StandardStocktakeService;
  return { service, db: fb.db, cached };
}

const lots = ['1', '2', '3', '4', '5.b'];
const allLots = () => Promise.all(lots.map(id => read(`reference_standards/${id}`)));

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-lims-stocktake',
    firestore: { rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8') },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  for (const user of [approver, counter, borrower]) await seed(`users/${user.uid}`, user);
  for (const id of lots) {
    await seed(`reference_standards/${id}`, {
      id, name: `Chuẩn ${id}`, internal_id: `A00${id[0]}`, unit: 'mg', initial_amount: 100, current_amount: 50, status: 'AVAILABLE',
      location: 'Tủ 1', lastUpdated: serverTimestamp(),
    });
  }
});
after(() => env.cleanup());

test('count, approve and adjust: every difference is written once and the record keeps the reasons', async () => {
  const an = session(counter), chi = session(approver);
  const id = await an.service.create(' Tháng 12 ', [], lots.length);
  await an.service.recordCount(id, '1', 50, 50);
  await an.service.recordCount(id, '2', 42.5, 50, 'Cân lại');
  await chi.service.recordCount(id, '3', 0, 50);
  await an.service.recordCount(id, '4', 10, 50);
  await an.service.recordCount(id, '5.b', 49, 50);
  await assert.rejects(an.service.recordCount(id, '1', 50, 49), /vừa đổi thành 50/);

  const reviewed = await read(`standard_stocktakes/${id}`);
  assert.equal(reviewed.title, 'Tháng 12');
  assert.deepEqual(Object.keys(reviewed.counts).sort(), [...lots].sort());
  await assert.rejects(an.service.approve(reviewed, await allLots(), new Set()), /không có quyền duyệt/);

  // A corrected count sends the approver back to the list.
  await an.service.recordCount(id, '5.b', 48, 50);
  await assert.rejects(chi.service.approve(reviewed, await allLots(), new Set()), /số đếm mới/);
  const fresh = await read(`standard_stocktakes/${id}`);
  await chi.service.approve(fresh, await allLots(), new Set(['5.b']));

  // Lot 4 is borrowed between approval and adjustment.
  await seed('reference_standards/4', { status: 'IN_USE', current_holder_uid: 'borrower', current_request_id: 'r' }, true);
  const approved = await read(`standard_stocktakes/${id}`);
  await chi.service.applyApproved(approved);
  await chi.service.applyApproved(approved);

  assert.deepEqual((await allLots()).map(item => [item.current_amount, item.status]), [
    [50, 'AVAILABLE'], [42.5, 'AVAILABLE'], [0, 'DEPLETED'], [50, 'IN_USE'], [50, 'AVAILABLE'],
  ]);
  const record = await read(`standard_stocktakes/${id}`);
  assert.equal(record.status, 'COMPLETED');
  assert.deepEqual(Object.entries(record.outcomes).map(([key, value]: any) => [key, value.result, value.reason]).sort(), [
    ['2', 'APPLIED', ''], ['3', 'APPLIED', ''], ['4', 'SKIPPED', 'Lọ đang được mượn'],
  ]);
  const logged = await events();
  assert.deepEqual(logged.map(item => [item.action, item.targetId, item.metadata.newValue]).sort(), [['UPDATE_STOCK', '2', 42.5], ['UPDATE_STOCK', '3', 0]]);
  assert.deepEqual(chi.cached.map(item => item.id), ['2', '3']);
});

test('an interrupted adjustment resumes without writing a lot twice', async () => {
  const chi = session(approver);
  const id = await chi.service.create('Tủ 1', ['Tủ 1'], 2);
  await chi.service.recordCount(id, '1', 40, 50);
  await chi.service.recordCount(id, '2', 30, 50);
  await chi.service.approve(await read(`standard_stocktakes/${id}`), await allLots(), new Set());
  const approved = await read(`standard_stocktakes/${id}`);
  await assert.rejects(chi.service.applyApproved(approved, done => { if (done === 1) throw new Error('mất mạng'); }), /mất mạng/);
  assert.equal((await read(`standard_stocktakes/${id}`)).status, 'APPLYING');

  // The first lot is corrected by hand before someone resumes with an old screen.
  await seed('reference_standards/1', { current_amount: 35 }, true);
  await chi.service.applyApproved(approved);
  assert.deepEqual([(await read('reference_standards/1')).current_amount, (await read('reference_standards/2')).current_amount], [35, 30]);
  assert.equal((await read(`standard_stocktakes/${id}`)).status, 'COMPLETED');
  assert.equal((await events()).length, 2);
});

test('borrowed lots cannot be counted, a count can be removed and a cancelled session is closed', async () => {
  const an = session(counter);
  await seed('reference_standards/2', { status: 'IN_USE', current_holder: 'borrower' }, true);
  const id = await an.service.create('Thử', [], 5);
  await assert.rejects(an.service.recordCount(id, '2', 50, 50), /đang được mượn/);
  await an.service.recordCount(id, '5.b', 1, 50);
  await an.service.removeCount(id, '5.b');
  assert.deepEqual((await read(`standard_stocktakes/${id}`)).counts, {});
  await an.service.cancel(id);
  assert.equal((await read(`standard_stocktakes/${id}`)).status, 'CANCELLED');
  await assert.rejects(an.service.recordCount(id, '1', 1, 50));
  assert.equal((await an.service.listRecent()).length, 1);
});

test('the rules refuse shortcuts around counting, approval and the finished record', async () => {
  const an = session(counter), chi = session(approver);
  const path = (id: string) => `${base}/standard_stocktakes/${id}`;
  const id = await an.service.create('Thử', [], 5);
  await an.service.recordCount(id, '1', 40, 50);
  const stamp = { lastUpdated: serverTimestamp() };
  const approval = { status: 'APPLYING', lines: [{ id: '1' }], outcomes: {}, approvedByName: 'counter', approvedBy: 'counter', approvedAt: 1, ...stamp };

  await assertFails(getDoc(doc(dbFor(borrower), path(id))));
  await assertFails(updateDoc(doc(dbFor(borrower), path(id)), { counts: {}, ...stamp }));
  await assertFails(updateDoc(doc(an.db, path(id)), approval));
  await assertFails(updateDoc(doc(an.db, path(id)), { status: 'COMPLETED', completedAt: 1, ...stamp }));
  await assertFails(updateDoc(doc(an.db, path(id)), { createdByName: 'khác', ...stamp }));
  await assertFails(updateDoc(doc(chi.db, path(id)), approval));
  await assertFails(deleteDoc(doc(chi.db, path(id))));
  await assertFails(setDoc(doc(an.db, path('x')), {
    id: 'x', title: 'x', status: 'COMPLETED', locations: [], createdBy: 'counter', createdByName: 'counter', createdAt: 1, counts: {}, ...stamp,
  }));

  await assertSucceeds(updateDoc(doc(chi.db, path(id)), { ...approval, approvedBy: 'approver', approvedByName: 'approver' }));
  await assertFails(updateDoc(doc(chi.db, path(id)), { counts: {}, ...stamp }));
  await assertFails(updateDoc(doc(an.db, path(id)), { 'outcomes.1': { result: 'APPLIED' }, ...stamp }));
  await assertSucceeds(updateDoc(doc(chi.db, path(id)), { 'outcomes.1': { result: 'APPLIED' }, ...stamp }));
  await assertFails(updateDoc(doc(chi.db, path(id)), { 'outcomes.1': { result: 'SKIPPED' }, ...stamp }));
  await assertSucceeds(updateDoc(doc(chi.db, path(id)), { status: 'COMPLETED', completedAt: 1, ...stamp }));
  await assertFails(updateDoc(doc(chi.db, path(id)), { lines: [], ...stamp }));
});
