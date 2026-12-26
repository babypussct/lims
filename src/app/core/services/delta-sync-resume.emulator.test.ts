import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { RulesTestEnvironment, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, doc, serverTimestamp, setDoc, setLogLevel, updateDoc } from 'firebase/firestore';
import { StandardCacheService } from '../../features/standards/services/standard-cache.service';
import type { ReferenceStandard } from '../models/standard.model';
import { DeltaSyncService } from './delta-sync.service';

setLogLevel('silent');

const APP_ID = 'lims-delta-resume';
const BASE = `artifacts/${APP_ID}`;
const TOTAL = 60;
let env: RulesTestEnvironment;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-lims-delta-resume',
    firestore: { rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8') }
  });
});
after(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await admin(async db => {
    await setDoc(doc(db, `${BASE}/users/viewer`), {
      email: 'viewer@lims.test', displayName: 'Viewer', role: 'staff', roleId: 'role_view',
      permissions: [], customPermissions: ['standard_view']
    });
    await setDoc(doc(db, `${BASE}/roles_config/role_view`), { permissions: [] });
    await Promise.all(Array.from({ length: TOTAL }, (_, i) => setDoc(doc(db, `${BASE}/reference_standards/std-${i}`), {
      name: `Standard ${i}`, status: i % 5 ? 'AVAILABLE' : 'DEPLETED', _isDeleted: false,
      lastUpdated: Timestamp.fromMillis(Date.now() - 3_600_000 - i * 1000)
    })));
  });
});

const admin = (work: (db: any) => Promise<unknown>) =>
  env.withSecurityRulesDisabled(async context => { await work(context.firestore()); });

/** The real services on a shared device: nothing may be persisted to disk. */
function openTab() {
  const reads: number[] = [];
  const db = env.authenticatedContext('viewer', { email: 'viewer@lims.test' }).firestore() as any;
  const sync = Object.create(DeltaSyncService.prototype) as any;
  Object.assign(sync, {
    fb: db, coverage: new WeakMap(), _singletons: new Map(), _diagnostics: [], _persistenceDisabledKeys: new Set(),
    _volatileCursors: new Map(), _resourceLimitPauses: new Map(),
    _idbStorage: { isAvailable: () => false, remove: async () => {}, clear: async () => {} },
    readMonitor: { record: (_op: string, _path: string, count: number) => reads.push(count) }
  });
  sync.canPersist = () => false;
  const cache = Object.create(StandardCacheService.prototype) as any;
  Object.assign(cache, { fb: { APP_ID }, auth: { getDeltaCacheScope: () => 'viewer-scope' }, deltaSync: sync });
  const config = cache._deltaSyncConfig();

  const visit = async (until: (rows: ReferenceStandard[]) => boolean) => {
    reads.length = 0;
    let rows: ReferenceStandard[] = [];
    const close = sync.startSingletonListener(
      { ...config, onReady: undefined, onError: undefined }, (next: ReferenceStandard[]) => { rows = next; });
    const deadline = Date.now() + 8000;
    while (sync.getSingletonStatus(config.cacheKey) !== 'listening' || !until(rows)) {
      if (Date.now() > deadline) throw new Error(`Timed out with ${rows.length} rows`);
      await new Promise(done => setTimeout(done, 20));
    }
    return { rows, reads: reads.reduce((sum, n) => sum + n, 0), close: close as () => void };
  };
  return { sync, visit, config };
}

test('returning to the standards screen on a shared device reads only what changed', async () => {
  const { visit } = openTab();
  const first = await visit(rows => rows.length === TOTAL);
  assert.ok(first.reads >= TOTAL);
  first.close();

  await admin(async db => {
    await updateDoc(doc(db, `${BASE}/reference_standards/std-1`), { name: 'Renamed', lastUpdated: serverTimestamp() });
    await updateDoc(doc(db, `${BASE}/reference_standards/std-2`), {
      status: 'DELETED', _isDeleted: true, lastUpdated: serverTimestamp()
    });
    await setDoc(doc(db, `${BASE}/reference_standards/std-new`), {
      name: 'New', status: 'AVAILABLE', _isDeleted: false, lastUpdated: serverTimestamp()
    });
  });

  const second = await visit(rows => rows.some(row => row.id === 'std-new'));
  assert.equal(second.rows.length, TOTAL, 'one deleted, one added');
  assert.equal(second.rows.find(row => row.id === 'std-1')?.name, 'Renamed');
  assert.equal(second.rows.some(row => row.id === 'std-2'), false, 'a deletion made while away must be applied');
  assert.ok(second.reads <= 5, `expected only the changes to be read, got ${second.reads}`);
  second.close();

  const third = await visit(rows => rows.length === TOTAL);
  // The cursor deliberately overlaps by one second, so the last edits may be read once more.
  assert.ok(third.reads <= 3, `nothing changed, got ${third.reads}`);
  third.close();
});

test('logout, a forced refresh and an expired snapshot all read the collection again', async () => {
  const { sync, visit, config } = openTab();
  const rereads = async (invalidate: () => void) => {
    (await visit(rows => rows.length === TOTAL)).close();
    invalidate();
    const next = await visit(rows => rows.length === TOTAL);
    next.close();
    return next.reads;
  };
  assert.ok(await rereads(() => sync.destroyAll(true)) >= TOTAL);
  assert.ok(await rereads(() => sync.clearCache(config.cacheKey, config.cursorKey)) >= TOTAL);
  assert.ok(await rereads(() => sync.destroySingleton(config.cacheKey)) >= TOTAL);
  assert.ok(await rereads(() => { sync._parkedSnapshots.get(config.cacheKey).parkedAt -= 5 * 3_600_000; }) >= TOTAL);
});

test('another account never receives rows parked by the previous one', async () => {
  const { sync, visit, config } = openTab();
  (await visit(rows => rows.length === TOTAL)).close();
  let received: unknown[] | null = null;
  const stop = sync.startSingletonListener({ ...config, cacheKey: 'other-scope', cursorKey: 'other-cursor' },
    (rows: unknown[]) => { received ??= rows; });
  assert.equal(received, null, 'the new scope must wait for its own server read');
  stop();
});
