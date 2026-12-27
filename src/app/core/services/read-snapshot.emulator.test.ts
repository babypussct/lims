import '@angular/compiler';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { Injector, runInInjectionContext } from '@angular/core';
import { deleteApp as deleteClientApp, initializeApp as initializeClientApp } from 'firebase/app';
import { collection as clientCollection, connectFirestoreEmulator, getFirestore as getClientFirestore, terminate } from 'firebase/firestore';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { filterReportRequests } from '../../features/dashboard/statistics-report.utils';
import { Request } from '../models/request.model';
import { loadRequestsInDateRange } from './approved-request-range';
import { AuditLogService } from './audit-log.service';
import { AuthService } from './auth.service';
import { DeltaSyncService } from './delta-sync.service';
import { FirebaseService } from './firebase.service';
import { FirestoreReadMonitor } from './firestore-read-monitor.service';
import { ReadPathFlagsService } from './read-path-flags.service';
import { ReadSnapshotService } from './read-snapshot.service';
import { StandardCacheService } from '../../features/standards/services/standard-cache.service';
import { InMemoryQcArchiveBlobStore } from '../../../../api/_lib/qc-spike/storage';
import { READ_SNAPSHOT_FLAG, handleReadSnapshot, refreshReadSnapshots, refreshSnapshot } from '../../../../api/_lib/read-snapshot';

// Runs only against a loopback emulator with synthetic data.
const host = process.env['FIRESTORE_EMULATOR_HOST'];
assert.ok(host && /^(127\.0\.0\.1|localhost):\d+$/.test(host), 'FIRESTORE_EMULATOR_HOST must be a loopback emulator');
const [hostname, port] = host.split(':');
// Test files run in parallel and clearFirestore() wipes a whole project.
const projectId = 'demo-lims-read-snapshot';
const adminApp = initializeApp({ projectId }, 'read-snapshot');
const db = getFirestore(adminApp);
const clientApp = initializeClientApp({ projectId }, 'read-snapshot-client');
const clientDb = getClientFirestore(clientApp);
connectFirestoreEmulator(clientDb, hostname, Number(port), { mockUserToken: 'owner' });
const realFetch = globalThis.fetch;
after(async () => {
  globalThis.fetch = realFetch;
  await terminate(clientDb);
  await Promise.all([deleteClientApp(clientApp), deleteApp(adminApp)]);
});

const HOUR = 3_600_000;
const ago = (hours: number) => Timestamp.fromMillis(Date.now() - hours * HOUR);
let sequence = 0;

function lab() {
  const appId = `read-snapshot-${Date.now()}-${sequence++}`;
  const store = new InMemoryQcArchiveBlobStore();
  const at = (path: string) => db.doc(`artifacts/${appId}/${path}`);
  const seed = async (collection: string, rows: Record<string, Record<string, unknown>>) => {
    const batch = db.batch();
    for (const [id, data] of Object.entries(rows)) batch.set(at(`${collection}/${id}`), data);
    await batch.commit();
  };
  const call = async (query: Record<string, string>, uid: string | null = 'manager') => {
    const out = { status: 0, body: undefined as any };
    const res: any = {
      setHeader: () => res, status: (code: number) => { out.status = code; return res; },
      json: (body: unknown) => { out.body = body; return res; }, send: (body: unknown) => { out.body = body; return res; }
    };
    await handleReadSnapshot({ method: 'GET', query, headers: uid ? { authorization: `Bearer ${uid}` } : {} } as any, res, {
      db, appId, openStore: async () => store,
      verifyIdToken: async token => { if (token === 'expired') throw new Error('expired'); return { uid: token }; }
    });
    return out;
  };
  /** The real browser services, talking to the real handler. */
  const browser = (uid = 'manager', enabled = true) => {
    const session = { scope: uid };
    const reads: Record<string, number> = {};
    const injector: Injector = Injector.create({ providers: [
      { provide: FirebaseService, useValue: { db: clientDb, APP_ID: appId, emulatorConfig: null } },
      { provide: AuthService, useValue: {
        canViewReports: () => true, getRequestScope: () => session.scope, currentUserUid: () => uid, getIdToken: async () => uid
      } },
      { provide: FirestoreReadMonitor, useValue: { record: (_op: string, path: string, count: number) => {
        const name = path.split('/').at(-1)!; reads[name] = (reads[name] ?? 0) + count;
      } } },
      { provide: ReadPathFlagsService, useFactory: () => runInInjectionContext(injector, () => new ReadPathFlagsService()) },
      { provide: ReadSnapshotService, useFactory: () => runInInjectionContext(injector, () => new ReadSnapshotService()) }
    ] });
    injector.get(ReadPathFlagsService).applySystemConfig({ [READ_SNAPSHOT_FLAG]: enabled, other: 1 });
    globalThis.fetch = (async (input: unknown, init?: any) => {
      const url = new URL(String(input), 'http://lims.test');
      if (url.pathname !== '/api/read-snapshot') return realFetch(input as any, init);
      const result = await call(Object.fromEntries(url.searchParams), String(init.headers.Authorization).slice(7));
      return new Response(Buffer.isBuffer(result.body) ? new Uint8Array(result.body) : JSON.stringify(result.body), { status: result.status });
    }) as typeof fetch;
    return {
      reads, session, snapshots: injector.get(ReadSnapshotService),
      audit: runInInjectionContext(injector, () => new AuditLogService())
    };
  };
  return { appId, store, at, seed, call, browser, refresh: (dataset: any) => refreshSnapshot(db, store, appId, dataset) };
}

const standards = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [
  `std-${i}`, { name: `Chuẩn ${i}`, status: 'AVAILABLE', lastUpdated: ago(48 + i), nested: { opened: ago(1000), list: [ago(5), null, 0] } }
]));
const YEAR_START = new Date(2026, 0, 1);
const YEAR_END = new Date(2026, 11, 31);
const logs = (count: number, extra: (i: number) => Record<string, unknown> = () => ({})) => Object.fromEntries(
  Array.from({ length: count }, (_, i) => [`log-${i}`, {
    auditClass: 'BUSINESS', action: 'STOCK_OUT', timestamp: Timestamp.fromDate(new Date(2026, i % 11, 5, i % 24)),
    lastUpdated: ago(48 + i), ...extra(i)
  }]));

test('nightly refresh reads only changes, and a hard delete forces a verified rebuild', async () => {
  const { at, seed, store, refresh } = lab();
  await seed('reference_standards', standards(40));
  assert.deepEqual({ ...await refresh('standards'), reads: 0 }, { dataset: 'standards', mode: 'full', reads: 0, count: 40 });

  const idle = await refresh('standards');
  assert.equal(idle.mode, 'unchanged');
  assert.ok(idle.reads <= 3, `idle night cost ${idle.reads}`);

  await at('reference_standards/std-3').update({ name: 'Đổi tên', lastUpdated: Timestamp.now() });
  await at('reference_standards/std-new').set({ name: 'Mới', status: 'AVAILABLE', lastUpdated: Timestamp.now() });
  const delta = await refresh('standards');
  assert.deepEqual([delta.mode, delta.count], ['delta', 41]);
  assert.ok(delta.reads <= 5, `delta cost ${delta.reads}`);

  await at('reference_standards/std-7').delete();
  assert.deepEqual([(await refresh('standards')).mode, (await refresh('standards')).mode], ['full', 'unchanged']);
  assert.ok(store.files.size <= 2, 'only the current and previous files are kept');
});

test('an unreadable Drive file is rebuilt, a Firestore failure is not answered with a bigger read', async () => {
  const { appId, seed, store, refresh } = lab();
  await seed('reference_standards', standards(5));
  await refresh('standards');
  store.files.clear();
  assert.equal((await refresh('standards')).mode, 'full');
  store.downloadBytes = async () => { throw Object.assign(new Error('8 RESOURCE_EXHAUSTED'), { code: 8 }); };
  await assert.rejects(refreshSnapshot(db, store, appId, 'standards'), /RESOURCE_EXHAUSTED/);
});

test('a future date from a wrong workstation clock cannot hide later changes', async () => {
  const { at, seed, refresh } = lab();
  await seed('reference_standards', { ...standards(3), odd: { status: 'AVAILABLE', lastUpdated: Timestamp.fromMillis(Date.now() + 500 * HOUR) } });
  await refresh('standards');
  assert.ok((await at('read_snapshots/standards').get()).data()!['cursorMillis'] <= Date.now());
});

test('nothing is built while the switch is off; large first builds are spread out', async () => {
  const { appId, at, seed, store } = lab();
  await seed('reference_standards', standards(2));
  assert.deepEqual(await refreshReadSnapshots(db, appId, async () => store), []);
  await at('config/system').set({ [READ_SNAPSHOT_FLAG]: true });
  const results = await refreshReadSnapshots(db, appId, async () => store);
  assert.deepEqual(results.map(row => [row.dataset, row.mode]), [
    ['standards', 'full'], ['standard_requests', 'full'], ['print_jobs', 'full'], ['audit_logs', 'full'], ['requests', 'full']
  ]);
  const { appId: other, seed: seedOther, store: otherStore } = lab();
  await seedOther('reference_standards', standards(2));
  assert.equal((await refreshSnapshot(db, otherStore, other, 'standards', () => false)).mode, 'deferred');
});

test('access is never wider than the Firestore Rules of each collection', async () => {
  const { at, seed, call, refresh } = lab();
  await seed('users', {
    manager: { role: 'manager' }, pending: { role: 'pending' }, viewer: { role: 'viewer' },
    gone: { role: 'manager', accountAnonymizedAt: ago(1) },
    borrower: { role: 'staff', roleId: 'r1', customPermissions: ['standard_view', 'standard_request'], permissions: ['report_view'] },
    reporter: { role: 'staff', roleId: 'r2' }
  });
  await seed('roles_config', { r1: { permissions: [] }, r2: { permissions: ['report_view'] } });
  await seed('reference_standards', standards(2));
  await at('standard_requests/a').set({ requestedBy: 'x', lastUpdated: ago(1) });
  for (const name of ['standards', 'standard_requests', 'audit_logs', 'print_jobs', 'requests']) await refresh(name);

  const status = async (uid: string | null, dataset: string) => (await call({ dataset }, uid)).status;
  for (const dataset of ['standards', 'standard_requests', 'audit_logs', 'print_jobs', 'requests']) {
    assert.equal(await status(null, dataset), 401);
    assert.equal(await status('expired', dataset), 401);
    for (const uid of ['pending', 'viewer', 'gone', 'unknown']) assert.equal(await status(uid, dataset), 403, `${uid} ${dataset}`);
    for (const uid of ['manager', 'reporter']) assert.equal(await status(uid, dataset), 200, `${uid} ${dataset}`);
  }
  assert.equal(await status('borrower', 'standards'), 200);
  for (const dataset of ['standard_requests', 'audit_logs', 'print_jobs', 'requests']) assert.equal(await status('borrower', dataset), 403);
  assert.equal((await call({ dataset: '__proto__' })).status, 400);
  assert.equal((await call({ dataset: 'standards', part: '0', generation: '99' })).status, 409);
  assert.equal((await call({ dataset: 'standards', part: '9', generation: '1' })).status, 400);
});

test('a year-long report costs a handful of reads and equals the direct read exactly', async () => {
  const { at, seed, refresh, browser } = lab();
  await seed('users', { manager: { role: 'manager' } });
  await seed('logs', logs(300, i => ({ printJobId: `job-${i}`, metadata: { at: ago(i), amount: 0 } })));
  await seed('logs', { system: { auditClass: 'SYSTEM', timestamp: ago(500), lastUpdated: ago(500) } });
  await seed('print_jobs', Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`job-${i}`, { items: [{ amount: i }], createdAt: ago(i) }])));
  await refresh('audit_logs');
  await refresh('print_jobs');
  await at('logs/log-5').update({ action: 'SUPERSEDED', lastUpdated: Timestamp.now() });
  await seed('logs', { 'log-new': { auditClass: 'BUSINESS', action: 'STOCK_IN', printJobId: 'job-new', timestamp: ago(400), lastUpdated: Timestamp.now() } });
  await at('print_jobs/job-new').set({ items: [], createdAt: Timestamp.now() });

  const direct = browser('manager', false);
  const expected = await direct.audit.getLogsByDateRange(YEAR_START, YEAR_END);
  const expectedPrint = await direct.audit.getPrintDataForLogs(expected);
  const archived = browser();
  const actual = await archived.audit.getLogsByDateRange(YEAR_START, YEAR_END);
  const actualPrint = await archived.audit.getPrintDataForLogs(actual);

  const byId = (rows: { id: string }[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
  assert.equal(actual.length, 301);
  assert.deepEqual(byId(actual), byId(expected));
  assert.deepEqual(new Map([...actualPrint].sort()), new Map([...expectedPrint].sort()));
  assert.equal(direct.reads['logs'], 301);
  assert.equal(direct.reads['print_jobs'], 301);
  assert.ok(archived.reads['logs'] <= 4, `logs cost ${archived.reads['logs']}`);
  assert.equal(archived.reads['print_jobs'], 1, 'only the job created after the snapshot');
});

test('widening an open month to the whole year takes the older months from the snapshot', async () => {
  const { at, seed, refresh, browser } = lab();
  await seed('users', { manager: { role: 'manager' } });
  await seed('logs', logs(300));
  await refresh('audit_logs');
  await at('logs/log-3').update({ action: 'SUPERSEDED', lastUpdated: Timestamp.now() });
  await seed('logs', { 'log-new': {
    auditClass: 'BUSINESS', action: 'STOCK_IN', timestamp: Timestamp.fromDate(new Date(2026, 10, 20)), lastUpdated: Timestamp.now()
  } });
  const byId = (rows: { id: string }[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
  const openMonth = (tab: ReturnType<typeof browser>) => tab.audit.getLogsByDateRange(new Date(2026, 10, 1), new Date(2026, 10, 30));
  const direct = byId(await browser('manager', false).audit.getLogsByDateRange(YEAR_START, YEAR_END));

  const tab = browser();
  assert.equal((await openMonth(tab)).length, 28);
  const before = tab.reads['logs'];
  const year = byId(await tab.audit.getLogsByDateRange(YEAR_START, YEAR_END));
  assert.equal(year.length, 301);
  assert.deepEqual(year, direct);
  assert.ok(tab.reads['logs'] - before <= 4, `widening cost ${tab.reads['logs'] - before}`);

  // Without a usable snapshot the missing months are still read directly.
  const plain = browser('manager', false);
  await openMonth(plain);
  assert.deepEqual(byId(await plain.audit.getLogsByDateRange(YEAR_START, YEAR_END)), direct);
});

test('a year of requests comes from the snapshot with the same rows as the direct read', async () => {
  const { appId, at, seed, refresh, browser } = lab();
  const on = (month: number, day = 10) => Timestamp.fromDate(new Date(2026, month - 1, day, 9));
  const dated = (month: number, extra: Record<string, unknown> = {}) => ({
    status: 'completed', analysisDate: `2026-${String(month).padStart(2, '0')}-10`, approvedAt: on(month), timestamp: on(month),
    lastUpdated: ago(500), ...extra
  });
  await seed('users', { manager: { role: 'manager' }, borrower: { role: 'staff', customPermissions: ['standard_view'] } });
  await seed('requests', {
    ...Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`r${i}`, dated(1 + i % 11, { lastUpdated: ago(48 + i) })])),
    // Old rows: no change date, no usable analysis date.
    old: { status: 'approved', approvedAt: on(4), timestamp: on(4) },
    slashes: { status: 'approved', analysisDate: '10/05/2026', approvedAt: on(5), timestamp: on(5) },
    createdBefore: { status: 'approved', approvedAt: Timestamp.fromDate(new Date(2027, 1, 1)), timestamp: on(6) },
    otherYear: { ...dated(3), analysisDate: '2025-03-10' },
    first: { status: 'approved', approvedAt: Timestamp.fromDate(new Date(2026, 0, 1)), timestamp: ago(1) },
    next: { status: 'approved', approvedAt: Timestamp.fromDate(new Date(2027, 0, 1)), timestamp: Timestamp.fromDate(new Date(2027, 0, 1)) },
    pending: dated(7, { status: 'pending' })
  });
  await refresh('requests');
  await at('requests/r3').update({ status: 'approved', analysisDate: '2026-12-01', lastUpdated: Timestamp.now() });
  await at('requests/r4').update({ analysisDate: '2025-12-31', lastUpdated: Timestamp.now() });
  await at('requests/old').update({ status: 'rejected', lastUpdated: Timestamp.now() });
  await at('requests/added').set(dated(9, { lastUpdated: Timestamp.now() }));

  const load = async (uid: string, archived: boolean, startDate = '2026-01-01', endDate = '2026-12-31') => {
    const tab = browser(uid);
    const result = await loadRequestsInDateRange({
      source: clientCollection(clientDb, `artifacts/${appId}/requests`), startDate, endDate, pageSize: 100, maxPages: 1000,
      isCurrent: () => true, onRead: () => undefined,
      ...(archived ? { loadSnapshot: () => tab.snapshots.load<Request>('requests') } : {})
    });
    assert.equal(result.complete, true);
    // The direct read may add neighbours of a window; every consumer filters by the period.
    const range = { start: new Date(`${startDate}T00:00:00`), end: new Date(`${endDate}T23:59:59.999`) };
    return { reads: result.reads, items: filterReportRequests(result.items, range, 'all', '').sort((a, b) => a.id.localeCompare(b.id)) };
  };
  const direct = await load('manager', false);
  const archived = await load('manager', true);
  assert.deepEqual(archived.items, direct.items);
  assert.ok(archived.items.some(row => row.id === 'added') && !archived.items.some(row => row.id === 'r4'));
  assert.ok(direct.reads > 200);
  assert.ok(archived.reads <= 6, `a year cost ${archived.reads} reads`);

  // A quarter is filtered from the same copy; a month with few requests is read directly.
  assert.deepEqual((await load('manager', true, '2026-04-01', '2026-06-30')).items, (await load('manager', false, '2026-04-01', '2026-06-30')).items);
  assert.ok((await load('manager', true, '2026-03-01', '2026-03-31')).reads > 15);

  // Refused or unconfirmed copies fall back to the direct read.
  assert.deepEqual((await load('borrower', true)).items, direct.items);
  await at('requests/r5').delete();
  const afterDelete = await load('manager', true);
  assert.equal(afterDelete.items.some(row => row.id === 'r5'), false);
  assert.equal(afterDelete.items.length, direct.items.length - 1);
});

test('a busy month comes from the snapshot, a quiet one is read directly', async () => {
  const { appId, at, seed, refresh, browser } = lab();
  const on = (month: number, i: number) => Timestamp.fromDate(new Date(2026, month, 1 + i % 28, i % 24));
  await seed('users', { manager: { role: 'manager' } });
  const rows = (month: number, count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`m${month}-${i}`, i]));
  for (const [month, count] of [[10, 150], [9, 40]] as const) {
    await seed('logs', Object.fromEntries(Object.entries(rows(month, count)).map(([id, i]) => [id, {
      auditClass: 'BUSINESS', action: 'STOCK_OUT', timestamp: on(month, i), lastUpdated: ago(48 + i)
    }])));
    await seed('requests', Object.fromEntries(Object.entries(rows(month, count)).map(([id, i]) => [id, {
      status: 'approved', analysisDate: `2026-${month + 1}-${String(1 + i % 28).padStart(2, '0')}`,
      approvedAt: on(month, i), timestamp: on(month, i), lastUpdated: ago(48 + i)
    }])));
  }
  await refresh('audit_logs');
  await refresh('requests');
  await at('logs/m10-3').update({ action: 'SUPERSEDED', lastUpdated: Timestamp.now() });
  await seed('logs', { added: { auditClass: 'BUSINESS', action: 'STOCK_IN', timestamp: on(10, 2), lastUpdated: Timestamp.now() } });
  await at('requests/m10-4').update({ analysisDate: '2026-10-31', lastUpdated: Timestamp.now() });

  const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
  const open = async (month: number, enabled: boolean) => {
    const tab = browser('manager', enabled);
    const range = { start: new Date(2026, month, 1), end: new Date(2026, month + 1, 0, 23, 59, 59, 999) };
    const logRows = byId(await tab.audit.getLogsByDateRange(range.start, range.end));
    const result = await loadRequestsInDateRange({
      source: clientCollection(clientDb, `artifacts/${appId}/requests`),
      startDate: `2026-${month + 1}-01`, endDate: `2026-${month + 1}-${range.end.getDate()}`, pageSize: 100, maxPages: 1000,
      isCurrent: () => true, onRead: () => undefined, loadSnapshot: () => tab.snapshots.load<Request>('requests')
    });
    return { logs: logRows, logReads: tab.reads['logs'], requests: byId(filterReportRequests(result.items, range, 'all', '')), requestReads: result.reads };
  };

  const [busy, busyDirect] = [await open(10, true), await open(10, false)];
  assert.deepEqual([busy.logs, busy.requests], [busyDirect.logs, busyDirect.requests]);
  assert.deepEqual([busy.logs.length, busy.requests.length], [151, 149]);
  // Two counts, the changed rows and the two rows inside the overlap at the cursor.
  assert.deepEqual([busy.logReads, busy.requestReads], [6, 5]);
  assert.ok(busyDirect.logReads >= 151 && busyDirect.requestReads >= 149);

  const [quiet, quietDirect] = [await open(9, true), await open(9, false)];
  assert.deepEqual([quiet.logs, quiet.requests], [quietDirect.logs, quietDirect.requests]);
  assert.ok(quiet.logReads >= 40 && quiet.logReads <= 42, 'only the count is added');
});

test('a deleted log or a failing snapshot falls back to the complete read', async () => {
  const { at, seed, refresh, store, browser } = lab();
  await seed('users', { manager: { role: 'manager' } });
  await seed('logs', logs(60));
  await refresh('audit_logs');
  await at('logs/log-9').delete();
  const tab = browser();
  const rows = await tab.audit.getLogsByDateRange(YEAR_START, YEAR_END);
  assert.equal(rows.length, 59);
  assert.equal(rows.some(row => row.id === 'log-9'), false);
  assert.ok(tab.reads['logs'] >= 59);

  await refresh('audit_logs');
  store.files.clear();
  assert.equal((await browser().audit.getLogsByDateRange(YEAR_START, YEAR_END)).length, 59);
});

test('rows requested by one session are never delivered to the next one', async () => {
  const { seed, refresh, browser } = lab();
  await seed('users', { manager: { role: 'manager' } });
  await seed('reference_standards', standards(2));
  await refresh('standards');
  const tab = browser();
  const pending = tab.snapshots.load('standards');
  tab.session.scope = 'someone-else';
  assert.equal(await pending, null);
  assert.equal(await browser('manager', false).snapshots.load('standards'), null, 'switched off');
});

test('the standards list opens from the snapshot, applies later changes and falls back when it is missing', async () => {
  const { appId, at, seed, refresh, browser } = lab();
  await seed('users', { manager: { role: 'manager' } });
  await seed('reference_standards', standards(50));
  await refresh('standards');
  await at('reference_standards/std-1').update({ name: 'Mới nhất', lastUpdated: Timestamp.now() });
  await at('reference_standards/std-2').update({ status: 'DELETED', _isDeleted: true, lastUpdated: Timestamp.now() });

  const open = async (loadSeed: () => Promise<any>) => {
    let reads = 0;
    const sync = Object.create(DeltaSyncService.prototype) as any;
    Object.assign(sync, {
      fb: clientDb, coverage: new WeakMap(), _singletons: new Map(), _diagnostics: [], _persistenceDisabledKeys: new Set(),
      _volatileCursors: new Map(), _resourceLimitPauses: new Map(), canPersist: () => false,
      _idbStorage: { isAvailable: () => false, remove: async () => {} },
      readMonitor: { record: (_op: string, _path: string, count: number) => { reads += count; } }
    });
    let rows: any[] = [];
    const stop = sync.startSingletonListener({
      cacheKey: 'k', cursorKey: 'c', collectionPath: `artifacts/${appId}/reference_standards`, maxCacheSize: 1000,
      orderByField: 'lastUpdated', listenerQueryConstraints: [], loadSeed,
      isDeletedFn: (row: any) => row._isDeleted === true
    }, (next: any[]) => { rows = next; });
    assert.equal(await sync.waitForSingletonReady('k', 8000), true);
    stop();
    return { rows, reads };
  };
  const { snapshots } = browser();
  const seeded = await open(() => snapshots.load('standards'));
  const direct = await open(async () => null);
  const view = (rows: any[]) => rows.map(row => `${row.id}:${row.name}`).sort();
  assert.equal(seeded.rows.length, 49);
  assert.deepEqual(view(seeded.rows), view(direct.rows));
  assert.ok(seeded.reads <= 3, `opened with ${seeded.reads} reads`);
  assert.ok(direct.reads >= 50);
});

test('statistics and export take the whole catalogue from the snapshot, or read it in full when it cannot be confirmed', async () => {
  const { appId, at, seed, refresh, browser } = lab();
  await seed('users', { manager: { role: 'manager' } });
  await seed('reference_standards', {
    ...standards(60), gone: { name: 'Đã xóa', status: 'DELETED', _isDeleted: true, lastUpdated: ago(50) }
  });
  await refresh('standards');
  await at('reference_standards/std-1').update({ name: 'Mới nhất', lastUpdated: Timestamp.now() });
  await at('reference_standards/std-2').update({ status: 'DELETED', _isDeleted: true, lastUpdated: Timestamp.now() });
  await seed('reference_standards', { added: { name: 'Mới nhập', status: 'IN_USE', lastUpdated: Timestamp.now() } });

  const read = async (enabled: boolean) => {
    let reads = 0;
    const cache = Object.create(StandardCacheService.prototype) as any;
    Object.assign(cache, {
      fb: { APP_ID: appId, db: clientDb }, auth: { getDeltaCacheScope: () => 'manager' }, cacheVersion: { update: () => {} },
      readMonitor: { record: (_op: string, _path: string, count: number) => { reads += count; } },
      readSnapshots: browser('manager', enabled).snapshots
    });
    const view = (rows: any[]) => rows.map(({ id, name, status }) => `${id}:${name}:${status}`).sort();
    const active = view((await cache.loadCompleteActiveCatalogue()).items);
    const activeReads = reads;
    return { active, activeReads, all: view(await cache.fetchAllAndCache()), allReads: reads - activeReads };
  };
  const same = async () => {
    const [snapshot, direct] = [await read(true), await read(false)];
    assert.deepEqual([snapshot.active, snapshot.all], [direct.active, direct.all]);
    return snapshot;
  };

  const confirmed = await same();
  assert.equal(confirmed.active.length, 60);
  assert.ok(confirmed.active.includes('std-1:Mới nhất:AVAILABLE'));
  assert.ok(confirmed.activeReads <= 5 && confirmed.allReads <= 5, JSON.stringify([confirmed.activeReads, confirmed.allReads]));

  await at('reference_standards/std-3').delete();
  assert.ok((await same()).activeReads >= 59, 'a hard delete leaves no trace, so the count forces a full read');

  await seed('reference_standards', { undated: { name: 'Không có ngày', status: 'AVAILABLE' }, undated2: { name: 'Không có ngày', status: 'AVAILABLE' } });
  assert.ok((await same()).active.includes('undated:Không có ngày:AVAILABLE'));
});
