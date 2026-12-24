import '@angular/compiler';
import assert from 'node:assert/strict';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDoc, type Firestore, getFirestore, setDoc, terminate, Timestamp, writeBatch } from 'firebase/firestore';
import { Subject } from 'rxjs';
import { DailyChecklistDataService } from '../src/app/features/checklist/daily-checklist-data.service';
import { DailyChecklistResultCache } from '../src/app/features/checklist/daily-checklist-data-cache';
import { DailyChecklistMaterializerService } from '../src/app/core/services/daily-checklist-materializer.service';
import { ResultService } from '../src/app/features/results/services/result.service';
import { DutyScheduleService } from '../src/app/features/duty-stats/duty-schedule.service';
import { DutyShiftSwapService } from '../src/app/features/duty-stats/duty-shift-swap.service';
import { AuthService } from '../src/app/core/services/auth.service';
import { FirebaseService } from '../src/app/core/services/firebase.service';
import { FirestoreReadMonitor } from '../src/app/core/services/firestore-read-monitor.service';
import { NotificationCenterService } from '../src/app/core/services/notification-center.service';
import { NotificationService } from '../src/app/core/services/notification.service';
import { ActivityEventService } from '../src/app/core/services/activity-event.service';

// Local emulator only, with generated data. See docs/LIMS-Checklist-v3.md (GĐ5).
const APP_ID = 'gd5-' + Date.now();
const at = (db: Firestore, path: string) => doc(db, `artifacts/${APP_ID}/${path}`);

/** M16: legacy days over several pages, empty days, one load per day, date changes and account changes. */
async function dailyChecklist(db: Firestore) {
  let uid = 'a', legacyPages = 0;
  const fb = { db, APP_ID };
  const materializer = Object.assign(Object.create(DailyChecklistMaterializerService.prototype), { fb, invalidatedDateSubject: new Subject<string>() }) as any;
  const service = Object.assign(Object.create(DailyChecklistDataService.prototype), {
    fb, scope: '', auth: { currentUser: () => ({ uid }), getDeltaCacheScope: () => uid },
    readMonitor: { record: (_: string, path: string) => { if (path.includes('legacyFallback')) legacyPages++; } },
    requestCache: new DailyChecklistResultCache(300_000), requestLoads: new Map(), legacyPageSize: 100, documentSizeWarningBytes: 800 * 1024,
  }) as any;
  materializer.invalidatedDateSubject.subscribe((date: string) => service.invalidateDate(date));

  const batch = writeBatch(db);
  const row = (analysisDate: string) => ({ status: 'approved', analysisDate, sopId: 'S', sopName: 'S', sampleList: ['A1'], approvedAt: Timestamp.now() });
  for (let i = 0; i < 230; i++) batch.set(at(db, 'requests/d' + String(i).padStart(3, '0')), row('2026-03-02'));
  await batch.commit();
  const [one, two] = await Promise.all([service.loadRequestsForDate('2026-03-02'), service.loadRequestsForDate('2026-03-02')]);
  assert.equal(one.requests.length, 230);
  assert.equal(new Set(two.requests.map((item: any) => item.id)).size, 230);
  assert.equal(legacyPages, 3, 'two viewers of one day share its pages');

  assert.deepEqual((await service.loadRequestsForDate('2026-03-03')).requests, []);

  const moved = { id: 'move', ...row('2026-03-05'), timestamp: Timestamp.now(), user: 'x', items: [] };
  await materializer.materializeRequest(moved);
  const ids = async (date: string) => (await service.loadRequestsForDate(date)).requests.map((item: any) => item.id);
  assert.deepEqual([await ids('2026-03-05'), await ids('2026-03-06')], [['move'], []]);
  await materializer.syncRequestBestEffort({ ...moved, analysisDate: '2026-03-06' }, '2026-03-05', 'test');
  assert.deepEqual([await ids('2026-03-05'), await ids('2026-03-06')], [[], ['move']], 'both days follow a date change');
  await materializer.deleteEntryBestEffort('2026-03-06', 'move', 'test');
  assert.deepEqual(await ids('2026-03-06'), []);

  const running = service.loadRequestsForDate('2026-03-02', undefined, true);
  uid = 'b';
  await assert.rejects(running, /Phiên truy cập/);
  assert.equal(service.requestCache.get('2026-03-02'), undefined);
}

/** M17: another person saves both documents of a batch; the viewer never sees a mixed pair. */
async function resultPairs(viewer: Firestore, writer: Firestore) {
  const save = async (value: string) => {
    const batch = writeBatch(writer);
    batch.set(at(writer, 'requests/pair'), {
      sopId: 'S', status: 'draft', sampleList: ['A1'], targetIds: ['t'], sampleTargetMap: { A1: ['t'] }, targetNames: {},
      analysisResultSummary: { version: Number(value) },
    });
    batch.set(at(writer, 'results_details/pair'), { resultData: { A1: { v: value } }, updatedAt: value });
    await batch.commit();
  };
  const service = Object.assign(Object.create(ResultService.prototype), {
    fb: { db: viewer, APP_ID }, auth: { currentUser: () => ({ uid: 'a' }) }, toast: { show() {} },
  }) as any;
  await setDoc(at(writer, 'requests/bare'), { sopId: 'S', status: 'approved', targetIds: ['t'], sampleTargetMap: { A1: ['t'] }, targetNames: {} });
  await new Promise<void>((resolve, reject) => {
    const stop = service.subscribeToDraft('bare', (draft: any, run: any) => {
      try { assert.equal(draft, null); assert.equal(run.id, 'bare'); stop(); resolve(); } catch (error) { reject(error); }
    });
  });

  await save('1');
  const seen: string[] = [];
  const stop = service.subscribeToDraft('pair', (draft: any) => seen.push(`${draft.version}/${draft.resultData.A1.v}`));
  const until = async (value: string) => {
    for (let i = 0; i < 200 && seen.at(-1) !== value; i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(seen.at(-1), value);
  };
  await until('1/1');
  for (const value of ['2', '3', '4', '5']) { await save(value); await until(`${value}/${value}`); }
  assert.ok(seen.every(pair => pair.split('/')[0] === pair.split('/')[1]), 'mixed pair: ' + seen.join(' '));
  stop();
  await save('6');
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(seen.at(-1), '5/5', 'nothing arrives after leaving the batch');
}

/** M22: month and role changes, two managers deciding at once, changed shifts and people who stopped taking shifts. */
async function dutySchedule(db: Firestore, other: Firestore) {
  const session = (firestore: Firestore, uid: string, manager: boolean) => {
    const user = signal<any>({ uid, displayName: uid, email: uid + '@fixture.lims' }), role = signal(manager);
    const use = (provide: any, useValue: any) => ({ provide, useValue });
    const parent = Injector.create({ providers: [
      use(FirebaseService, { db: firestore, APP_ID }),
      use(AuthService, { currentUser: user, isManager: role, hasPermission: () => false }),
      use(FirestoreReadMonitor, { record() {} }), use(NotificationCenterService, {}),
      use(NotificationService, { notifyDutySwap: async () => ({}) }),
      use(ActivityEventService, { build: (event: any) => event, write: async () => {} }),
    ] });
    const duty = runInInjectionContext(parent, () => new DutyScheduleService());
    const swap = runInInjectionContext(Injector.create({ parent, providers: [use(DutyScheduleService, duty)] }), () => new DutyShiftSwapService());
    return { user, role, duty, swap };
  };
  const until = async (label: string, ready: () => boolean) => {
    for (let i = 0; i < 200 && !ready(); i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(ready(), label);
  };
  const shift = (date: string, staffIds: string[]) => ({ date, staffIds, unresolvedAssignees: [], needsVerification: false,
    sourceAssignees: '', startTime: '18:00', status: 'planned', note: '', source: 'manual' });
  const reset = async () => {
    const batch = writeBatch(db);
    for (const id of ['a', 'b']) batch.set(at(db, 'duty_staff/' + id), { displayName: id.toUpperCase(), linkedUserUid: id, active: true, note: '' });
    batch.set(at(db, 'duty_schedules/2026-09-21'), shift('2026-09-21', ['a']));
    batch.set(at(db, 'duty_schedules/2026-10-05'), shift('2026-10-05', ['b']));
    await batch.commit();
  };
  await reset();
  const boss = session(db, 'boss', true), boss2 = session(other, 'boss2', true), a = session(db, 'a', false), b = session(db, 'b', false);
  for (const one of [boss, boss2, a, b]) one.duty.ensureStaffListener();
  await until('staff', () => [boss, boss2, a, b].every(one => one.duty.staff().length === 2));

  a.duty.watchRange('2026-09-01', '2026-09-30');
  a.duty.watchRange('2026-10-01', '2026-10-31');
  assert.deepEqual(a.duty.schedules(), [], 'the previous month is cleared at once');
  await until('october', () => a.duty.schedules().length === 1);
  await setDoc(at(other, 'duty_schedules/2026-09-22'), shift('2026-09-22', ['a']));
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.deepEqual(a.duty.schedules().map(item => item.date), ['2026-10-05'], 'only the open month is followed');

  const accepted = async () => {
    const id = await a.swap.createRequest({ type: 'SWAP', targetStaffId: 'b', sourceDate: '2026-09-21', targetDate: '2026-10-05', reason: 'Bận' } as any);
    await b.swap.respondAsTarget({ id } as any, true);
    return { id, ...(await getDoc(at(db, 'duty_swap_requests/' + id))).data() } as any;
  };
  const staffOn = async (date: string) => (await getDoc(at(db, 'duty_schedules/' + date))).data()!['staffIds'];
  const statusOf = async (id: string) => (await getDoc(at(db, 'duty_swap_requests/' + id))).data()!['status'];

  const first = await accepted();
  const decisions = await Promise.allSettled([boss.swap.decideAsManager(first, true), boss2.swap.decideAsManager(first, true)]);
  assert.equal(decisions.filter(item => item.status === 'fulfilled').length, 1, 'one decision wins: ' + decisions.map(item => item.status === 'rejected' ? item.reason : 'ok').join(' | '));
  assert.deepEqual([await staffOn('2026-09-21'), await staffOn('2026-10-05')], [['b'], ['a']]);

  await reset();
  const changed = await accepted();
  await setDoc(at(other, 'duty_schedules/2026-10-05'), { note: 'Đổi giờ' }, { merge: true });
  await assert.rejects(boss.swap.decideAsManager(changed, true), /đã thay đổi/);
  await reset();
  for (const id of ['a', 'b']) {
    await setDoc(at(other, 'duty_staff/' + id), { active: false }, { merge: true });
    await assert.rejects(boss.swap.decideAsManager(changed, true), /ngừng xếp lịch/);
    await setDoc(at(other, 'duty_staff/' + id), { active: true }, { merge: true });
  }
  assert.deepEqual([await staffOn('2026-09-21'), await staffOn('2026-10-05'), await statusOf(changed.id)], [['a'], ['b'], 'PENDING_MANAGER']);

  await setDoc(at(other, 'duty_swap_requests/foreign'), { participantUids: ['x', 'y'], status: 'PENDING_TARGET', createdAt: Timestamp.now() });
  boss.swap.watchRelevantRequests();
  await until('manager list', () => boss.swap.requests().some(item => item.id === 'foreign'));
  boss.role.set(false);
  boss.swap.watchRelevantRequests();
  assert.deepEqual(boss.swap.requests(), [], 'losing the role clears the full list at once');
  await until('participant list', () => !boss.swap.loading());
  assert.deepEqual(boss.swap.requests(), []);
  for (const one of [boss, boss2, a, b]) { one.duty.stopAllListeners(); one.swap.stopListener(); }
}

async function run() {
  const apps = ['viewer', 'writer'].map(name => initializeApp({ projectId: 'demo-lims-gd5' }, name));
  const [viewer, writer] = apps.map(app => { const db = getFirestore(app); connectFirestoreEmulator(db, '127.0.0.1', 18876); return db; });
  try {
    await dailyChecklist(viewer);
    console.log('M16 passed');
    await resultPairs(viewer, writer);
    console.log('M17 passed');
    await dutySchedule(viewer, writer);
    console.log('M22 passed');
  } finally {
    await Promise.all([terminate(viewer), terminate(writer)]);
    await Promise.all(apps.map(app => deleteApp(app)));
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
