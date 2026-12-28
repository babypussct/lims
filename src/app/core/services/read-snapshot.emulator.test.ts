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
import { StandardCodeDuplicateReconciliationService } from '../../features/standards/services/standard-code-duplicate-reconciliation.service';
import { StandardCodeRegistryService } from '../../features/standards/services/standard-code-registry.service';
import { StandardInternalIdSyncService } from '../../features/standards/services/standard-internal-id-sync.service';
import { StandardRequestService } from '../../features/standards/services/standard-request.service';
import { StandardUsageService } from '../../features/standards/services/standard-usage.service';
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
    ['standards', 'full'], ['standard_requests', 'full'], ['print_jobs', 'full'], ['audit_logs', 'full'], ['requests', 'full'],
    ['standard_usages', 'full'], ['standard_code_registry', 'full'], ['standard_logs', 'full']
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
  await at('roles_config/r3').set({ permissions: [] });
  for (const permission of ['standard_view', 'standard_edit', 'standard_approve', 'standard_log_view', 'standard_request', 'report_view']) {
    await at(`users/${permission}`).set({ role: 'staff', roleId: 'r3', customPermissions: [permission] });
  }
  const allowed: Record<string, string[]> = {
    standard_usages: ['standard_edit', 'standard_approve', 'standard_log_view'],
    standard_code_registry: ['standard_view', 'standard_edit'],
    standard_logs: ['standard_view'],
  };
  for (const [dataset, permissions] of Object.entries(allowed)) {
    await refresh(dataset);
    for (const uid of ['standard_view', 'standard_edit', 'standard_approve', 'standard_log_view', 'standard_request', 'report_view']) {
      assert.equal(await status(uid, dataset), permissions.includes(uid) ? 200 : 403, `${uid} ${dataset}`);
    }
  }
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

/** Standards with a code, its registry entry, a request, and the same usage log in both places. */
async function codeLab(count = 30) {
  const kit = lab();
  const code = (i: number) => `A${String(i).padStart(3, '0')}`;
  const rows = (prefix: string, make: (i: number) => Record<string, unknown>) =>
    Object.fromEntries(Array.from({ length: count }, (_, i) => [`${prefix}${i}`, make(i)]));
  const old = (i: number) => ago(2000 + i);
  await kit.seed('users', { manager: { role: 'manager' } });
  await kit.seed('reference_standards', rows('s', i => ({
    name: `Chuẩn ${i}`, internal_id: code(i), status: 'AVAILABLE', lifecycle_status: 'ACTIVE', lastUpdated: ago(100 + i)
  })));
  await kit.seed('standard_code_registry', Object.fromEntries(Array.from({ length: count }, (_, i) => [code(i), {
    id: code(i), internal_id: code(i), status: 'ASSIGNED', currentStandardId: `s${i}`, assignmentCount: 1, lastUpdated: old(i)
  }])));
  await kit.seed('standard_requests', rows('q', i => ({ standardId: `s${i}`, internalId: code(i), status: 'COMPLETED', lastUpdated: old(i) })));
  // Old logs carry no change date, in either collection.
  await kit.seed('standard_usages', rows('u', i => ({ standardId: `s${i}`, internalId: code(i), timestamp: 1000 + i, amount_used: 0 })));
  for (let i = 0; i < count; i += 2) await kit.at(`reference_standards/s${i}/logs/u${i}`).set({ standardId: `s${i}`, internalId: code(i), timestamp: 1000 + i });
  // Shares the collection name with the logs above, but is the main audit trail.
  await kit.seed('logs', logs(5));
  const refreshAll = async () => {
    for (const name of ['standards', 'standard_requests', 'standard_usages', 'standard_code_registry', 'standard_logs']) await kit.refresh(name);
  };
  const open = (enabled = true) => {
    const tab = kit.browser('manager', enabled);
    const reads = { total: 0 };
    const saved: boolean[] = [];
    const injector = Injector.create({ providers: [
      { provide: FirebaseService, useValue: { db: clientDb, APP_ID: kit.appId } },
      { provide: AuthService, useValue: {
        canEditStandards: () => true, currentUser: () => ({ uid: 'manager' }), getRequestScope: () => 'manager'
      } },
      { provide: FirestoreReadMonitor, useValue: { record: (_op: string, _path: string, size: number) => { reads.total += size; } } },
      { provide: ReadSnapshotService, useValue: tab.snapshots },
      { provide: StandardCodeRegistryService, useFactory: () => runInInjectionContext(injector, () => new StandardCodeRegistryService()) }
    ] });
    const sync = runInInjectionContext(injector, () => new StandardInternalIdSyncService());
    const save = sync.saveNormalizationCertification.bind(sync);
    sync.saveNormalizationCertification = async (verified, stats) => { saved.push(verified); await save(verified, stats); };
    return {
      reads, saved, sync, registry: injector.get(StandardCodeRegistryService),
      duplicates: runInInjectionContext(injector, () => new StandardCodeDuplicateReconciliationService())
    };
  };
  return { ...kit, code, refreshAll, open };
}
const comparable = ({ scanId, generatedAt, ...report }: any) => report;

test('logs under each standard are copied apart from the main log and follow every kind of change', async () => {
  const { at, refresh } = await codeLab(10);
  assert.deepEqual({ ...await refresh('standard_logs'), reads: 0 }, { dataset: 'standard_logs', mode: 'full', reads: 0, count: 5 });
  const idle = await refresh('standard_logs');
  assert.equal(idle.mode, 'unchanged');
  assert.ok(idle.reads <= 3, `idle night cost ${idle.reads}`);

  // New log: only the standard is dated.
  await at('reference_standards/s1/logs/new').set({ standardId: 's1', timestamp: 5 });
  await at('reference_standards/s1').update({ lastUpdated: Timestamp.now() });
  assert.deepEqual([(await refresh('standard_logs')).mode, (await refresh('standard_logs')).count], ['delta', 6]);
  // Withdrawn log: only its journal entry is dated.
  await at('reference_standards/s2/logs/u2').update({ _isDeleted: true });
  await at('standard_usages/u2').update({ _isDeleted: true, lastUpdated: Timestamp.now() });
  assert.equal((await refresh('standard_logs')).mode, 'delta');
  // An untraced removal shows in the count and rebuilds the copy.
  await at('reference_standards/s4/logs/u4').delete();
  assert.deepEqual([(await refresh('standard_logs')).mode, (await refresh('standard_logs')).count], ['full', 5]);
});

test('a code scan from the copies equals the direct scan and costs a few reads', async () => {
  const { at, code, refreshAll, open } = await codeLab(30);
  // Findings of every sort, some of them older than the copy.
  await at('standard_requests/q3').update({ internalId: 'B999' });
  await at(`standard_code_registry/${code(5)}`).update({ currentStandardId: 's6' });
  await at('standard_code_registry/legacy one').set({ id: 'A005', internal_id: 'a005', status: 'AVAILABLE', lastUpdated: ago(900) });
  await at('reference_standards/s8/logs/u8').update({ internalId: 'C111' });
  await refreshAll();
  // And some made after it, one per way a nested log can change.
  await at('reference_standards/s7').update({ internal_id: ' a007', lastUpdated: Timestamp.now() });
  await at('standard_usages/u9').update({ internalId: 'B111', lastUpdated: Timestamp.now() });
  await at('reference_standards/s9/logs/late').set({ standardId: 's9', internalId: 'B111', timestamp: 9 });
  await at('reference_standards/s10/logs/u10').update({ internalId: 'B222' });
  await at('standard_code_sync_batches/b1').set({
    createdAt: Timestamp.now(), changes: [{ collection: 'reference_standard_logs', documentId: 's10::u10', field: 'internalId' }]
  });

  const direct = open(false);
  const expected = comparable(await direct.sync.scan());
  const preview = open();
  const actual = comparable(await preview.sync.scan());
  assert.ok(expected.issues.length >= 6, `only ${expected.issues.length} findings`);
  assert.deepEqual(actual, expected);
  assert.deepEqual([preview.saved, direct.saved], [[false], [false]]);
  assert.ok(direct.reads.total >= 135, `direct cost ${direct.reads.total}`);
  assert.ok(preview.reads.total <= 25, `preview cost ${preview.reads.total}`);

  // Before writing, every row is read again whatever the copies say.
  const fresh = open();
  assert.deepEqual(comparable(await fresh.sync.scan({ fresh: true })), expected);
  assert.equal(fresh.reads.total, direct.reads.total);

  const cases = ({ cases: rows }: any) => rows;
  assert.deepEqual(cases(await open().duplicates.scan()), cases(await open(false).duplicates.scan()));
  const listed = open();
  assert.deepEqual(await listed.registry.listRegistryEntries(), await open(false).registry.listRegistryEntries());
  assert.ok(listed.reads.total <= 3, `registry cost ${listed.reads.total}`);
});

test('only a direct scan may certify the codes; a copy may only withdraw the certificate', async () => {
  const { at, refreshAll, open } = await codeLab(6);
  await refreshAll();
  const first = open();
  assert.equal((await first.sync.scan()).summary!.totalIssues, 0);
  assert.deepEqual(first.saved, [true]);
  assert.ok(first.reads.total >= 30, 'a clean preview is confirmed by a direct scan once');

  const again = open();
  await again.sync.scan();
  assert.deepEqual(again.saved, [], 'an existing certificate is left as it is');
  assert.ok(again.reads.total <= 15, `second preview cost ${again.reads.total}`);

  await at('reference_standards/s1').update({ internal_id: 'a001 ', lastUpdated: Timestamp.now() });
  const broken = open();
  await broken.sync.scan();
  assert.deepEqual(broken.saved, [false]);
});

test('a copy that misses a row is refused, and the sync history reads only what it shows', async () => {
  const { at, seed, refreshAll, open } = await codeLab(8);
  await refreshAll();
  await at('standard_code_registry/A003').delete();
  const tab = open();
  const rows = await tab.registry.listRegistryEntries();
  assert.deepEqual(rows.map(row => row.id), ['A000', 'A001', 'A002', 'A004', 'A005', 'A006', 'A007']);
  assert.ok(tab.reads.total >= 7);

  await seed('standard_code_sync_batches', Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`b${i}`, { createdAt: ago(i), changes: [] }])));
  const history = open();
  assert.deepEqual((await history.sync.getRecentBatches(20)).map(row => row.id), Array.from({ length: 20 }, (_, i) => `b${i}`));
  assert.equal(history.reads.total, 20);
});

test('the usage journal opens newest first from the copy, and its export equals the direct read', async () => {
  const { appId, at, refreshAll, browser } = await codeLab(40);
  await refreshAll();
  await at('standard_usages/u4').update({ _isDeleted: true, lastUpdated: Timestamp.now() });
  await at('standard_usages/fresh').set({ standardId: 's1', timestamp: 9_999, lastUpdated: Timestamp.now() });

  const open = async (enabled: boolean) => {
    const reads = { list: 0, export: 0 };
    let phase: keyof typeof reads = 'list';
    const readMonitor = { record: (_op: string, _path: string, size: number) => { reads[phase] += size; } };
    const sync = Object.create(DeltaSyncService.prototype) as any;
    Object.assign(sync, {
      fb: clientDb, coverage: new WeakMap(), _singletons: new Map(), _diagnostics: [], _persistenceDisabledKeys: new Set(),
      _volatileCursors: new Map(), _resourceLimitPauses: new Map(), canPersist: () => false,
      _idbStorage: { isAvailable: () => false, remove: async () => {} }, readMonitor
    });
    const usage = Object.create(StandardUsageService.prototype) as any;
    Object.assign(usage, {
      fb: { db: clientDb, APP_ID: appId }, deltaSync: sync, readMonitor, historyPages: new Map(), readSnapshots: browser('manager', enabled).snapshots,
      auth: { currentUser: () => ({ uid: 'manager' }), getDeltaCacheScope: () => 'manager', getRequestScope: () => 'manager' }
    });
    let list: any[] = [];
    const stop = usage.listenToGlobalUsageLogs((next: any[]) => { list = next; });
    assert.equal(await sync.waitForSingletonReady(usage.usageCacheKey, 8000), true);
    // A use recorded while closing a request shows in the open journal at once.
    const opened = list;
    const requests = Object.create(StandardRequestService.prototype) as any;
    Object.assign(requests, { fb: usage.fb, auth: usage.auth, deltaSync: sync, cache: { invalidateExpiryAlertCache() {} } });
    requests.publishUsageChanges([{ id: 'closing', standardId: 's2', timestamp: 10_000 }]);
    assert.equal(list[0].id, 'closing');
    list = opened;
    stop();
    phase = 'export';
    const exported = await usage.getUsageLogsForExport();
    return { reads, list: list.map(row => row.id), exported };
  };
  const [copied, direct] = [await open(true), await open(false)];
  assert.deepEqual(copied.list, direct.list);
  assert.deepEqual([copied.list[0], copied.list.length, copied.list.includes('u4')], ['fresh', 40, false]);
  assert.deepEqual(copied.exported, direct.exported);
  assert.ok(copied.reads.list <= 4 && copied.reads.export <= 4, JSON.stringify(copied.reads));
  assert.ok(direct.reads.list >= 41 && direct.reads.export >= 41, JSON.stringify(direct.reads));
});
