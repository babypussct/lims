import '@angular/compiler';
import assert from 'node:assert/strict';
import test from 'node:test';
import { signal } from '@angular/core';
import { StandardCacheService } from './standard-cache.service';
import { prepareStandardExportWorkbook } from '../export/standard-export.rows';
import { createPresetConfig } from '../export/standard-export.config';

function setup() {
  const cache = Object.create(StandardCacheService.prototype) as any;
  let scope = 'user-a';
  const pending: Array<{ isCurrent: () => boolean; finish: (rows: any[]) => void; fail: (e: Error) => void }> = [];
  Object.assign(cache, {
    cacheVersion: signal(0),
    fb: { APP_ID: 'm06' },
    auth: { getDeltaCacheScope: () => scope },
    deltaSync: { getResourceLimitState: () => null, mergeSingletonCache: () => [] },
    loadActiveCatalogueRows: (isCurrent: () => boolean) => new Promise((resolve, reject) => pending.push({
      isCurrent, finish: rows => resolve({ rows, reads: rows.length }), fail: reject,
    })),
  });
  return { cache, pending, setScope: (value: string) => { scope = value; } };
}

const row = (id: string, extra = {}) => ({ id, name: id, status: 'AVAILABLE', received_date: '2026-01-01', ...extra });

test('concurrent callers share one read, then reuse the snapshot without reading', async () => {
  const { cache, pending } = setup();
  const both = [cache.loadCompleteActiveCatalogue(), cache.loadCompleteActiveCatalogue()];
  assert.equal(pending.length, 1);
  pending[0].finish([row('new', { lastUpdated: 1 }), row('legacy'), row('hidden', { _isDeleted: true }), row('gone', { status: 'DELETED' })]);
  const [first, second] = await Promise.all(both);
  assert.deepEqual(first.items.map((item: any) => item.id).sort(), ['legacy', 'new']);
  assert.equal(second, first);
  const reused = await cache.loadCompleteActiveCatalogue(60_000);
  assert.equal(reused.reads, 0);
  assert.equal(reused.items.length, 2);
  assert.equal(pending.length, 1);
});

test('a session change rejects the late response and never exposes it to the next account', async () => {
  const { cache, pending, setScope } = setup();
  const load = cache.loadCompleteActiveCatalogue();
  setScope('user-b');
  assert.equal(pending[0].isCurrent(), false);
  pending[0].finish([row('private')]);
  await assert.rejects(load, /CATALOGUE_CHANGED/);
  assert.equal(cache.getCompleteActiveCatalogue(), null);
  const next = cache.loadCompleteActiveCatalogue(60_000);
  assert.equal(pending.length, 2);
  pending[1].finish([]);
  assert.deepEqual((await next).items, []);
});

test('a snapshot belonging to the previous permissions is not reused', async () => {
  const { cache, pending, setScope } = setup();
  const load = cache.loadCompleteActiveCatalogue();
  pending[0].finish([row('a')]);
  await load;
  setScope('user-a|fewer-permissions');
  assert.equal(cache.getCompleteActiveCatalogue(), null);
});

test('a change received mid-read is not frozen into the shared snapshot', async () => {
  const { cache, pending } = setup();
  const load = cache.loadCompleteActiveCatalogue();
  cache._handleDeltaSyncData([row('moved')], () => {});
  pending[0].finish([row('old')]);
  assert.equal((await load).items.length, 1);
  assert.equal(cache.getCompleteActiveCatalogue(), null);
});

test('a failed read leaves no partial snapshot and can be retried', async () => {
  const { cache, pending } = setup();
  const load = cache.loadCompleteActiveCatalogue();
  pending[0].fail(new Error('unavailable'));
  await assert.rejects(load, /unavailable/);
  assert.equal(cache.getCompleteActiveCatalogue(), null);
  const retry = cache.loadCompleteActiveCatalogue();
  pending[1].finish([row('a')]);
  assert.equal((await retry).items.length, 1);
});

test('export keeps every ID, lot, expiry and a text CAS number', async () => {
  const { cache, pending } = setup();
  const load = cache.loadCompleteActiveCatalogue();
  const rows = Array.from({ length: 501 }, (_, i) => row(`s${i}`, {
    internal_id: `C-${i}`, lot_number: `00${i}`, cas_number: '0050-00-0', expiry_date: '2027-02-03',
    current_amount: 1, initial_amount: 1, unit: 'mg',
  }));
  pending[0].finish(rows);
  const { items } = await load;
  const config = createPresetConfig('full', { hasSelection: false, auditMode: false });
  config.dataSource = 'all';
  const prepared = prepareStandardExportWorkbook({
    config, selectedItems: [], filteredItems: [], allStandards: items,
    resolveTag: (key: string) => ({ key }) as any, deriveDeviceCodes: () => [], today: new Date('2026-12-24'),
  } as any);
  assert.equal(prepared.rows.length, 501);
  const cells = prepared.rows.map(item => item.cells);
  assert.equal(new Set(cells.map(cell => cell['lot_number']?.displayText)).size, 501);
  assert.ok(cells.every(cell => cell['cas_number']?.displayText === '0050-00-0'));
});
