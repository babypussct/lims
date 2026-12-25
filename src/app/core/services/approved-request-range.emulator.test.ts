import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { deleteApp, initializeApp } from 'firebase/app';
import { collection, connectFirestoreEmulator, doc, getFirestore, terminate, writeBatch } from 'firebase/firestore';
import { getReportRequestDate } from '../../features/dashboard/statistics-report.utils';
import { Request } from '../models/request.model';
import { loadRequestsInDateRange } from './approved-request-range';

// Runs only against a loopback emulator with synthetic data.
const host = process.env['FIRESTORE_EMULATOR_HOST'];
assert.ok(host && /^(127\.0\.0\.1|localhost):\d+$/.test(host), 'FIRESTORE_EMULATOR_HOST must be a loopback emulator');
const [hostname, port] = host.split(':');

const app = initializeApp({ projectId: process.env['GCLOUD_PROJECT'] || 'demo-lims-regression' }, 'approved-request-range');
const db = getFirestore(app);
connectFirestoreEmulator(db, hostname, Number(port), { mockUserToken: 'owner' });
after(async () => {
  await terminate(db);
  await deleteApp(app);
});

type Row = Record<string, unknown>;
let sequence = 0;

async function harness(rows: Record<string, Row>) {
  const source = collection(db, `artifacts/request-range-${Date.now()}-${sequence++}/requests`);
  const entries = Object.entries(rows);
  for (let i = 0; i < entries.length; i += 400) {
    const batch = writeBatch(db);
    entries.slice(i, i + 400).forEach(([id, row]) => batch.set(doc(source, id), { status: 'approved', ...row }));
    await batch.commit();
  }
  return async (startDate: string, endDate: string, overrides: { maxPages?: number; isCurrent?: () => boolean; countMatches?: () => Promise<number> } = {}) => {
    const billed = { documents: 0, counts: 0 };
    const result = await loadRequestsInDateRange({
      source, startDate, endDate, pageSize: 100, maxPages: 1000, isCurrent: () => true,
      onRead: (operation, documents) => { billed[operation === 'aggregate' ? 'counts' : 'documents'] += documents; },
      ...overrides
    });
    assert.equal(result.reads, billed.documents + billed.counts);
    const from = new Date(`${startDate}T00:00:00`);
    const to = new Date(`${endDate}T23:59:59.999`);
    // Same rule the report applies after loading.
    const inReport = result.items
      .filter(row => { const date = getReportRequestDate(row as Request); return !!date && date >= from && date <= to; })
      .map(row => row.id).sort();
    return { ...result, ...billed, inReport };
  };
}

const key = (day: number) => {
  const date = new Date(2026, 0, 1 + day);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const at = (day: number, hour = 9) => new Date(2026, 0, 1 + day, hour);
const dated = (day: number): Row => ({ analysisDate: key(day), approvedAt: at(day), timestamp: at(day) });

test('a request carrying all three dates is read once', async () => {
  const rows = Object.fromEntries(Array.from({ length: 350 }, (_, day) => [`r${day}`, dated(day)]));
  const load = await harness(rows);
  const result = await load('2026-01-01', '2026-12-31');

  assert.equal(result.complete, true);
  assert.equal(result.inReport.length, 350);
  assert.equal(result.documents, 350);
  assert.equal(result.counts, 4);
});

test('older requests without a usable analysis date are still found', async () => {
  const load = await harness({
    dated: dated(40),
    missing: { approvedAt: at(41), timestamp: at(41) },
    empty: { analysisDate: '', approvedAt: at(42), timestamp: at(42) },
    nothing: { analysisDate: null, approvedAt: at(43), timestamp: at(43) },
    slashes: { analysisDate: '14/02/2026', approvedAt: at(44), timestamp: at(44) },
    twentieth: { analysisDate: '20/02/2026', approvedAt: at(45), timestamp: at(45) },
    neverApproved: { timestamp: at(46) },
    createdEarlier: { approvedAt: at(47), timestamp: at(2) },
    outside: { approvedAt: at(200), timestamp: at(200) },
  });
  const result = await load('2026-02-01', '2026-03-31');
  assert.deepEqual(result.inReport, [
    'createdEarlier', 'dated', 'empty', 'missing', 'neverApproved', 'nothing', 'slashes', 'twentieth'
  ]);
});

test('the analysis date decides the period even when approval falls outside it', async () => {
  const load = await harness({
    approvedLater: { analysisDate: '2026-03-31', approvedAt: at(95), timestamp: at(95) },
    analysedBefore: { analysisDate: '2026-02-28', approvedAt: at(60), timestamp: at(60) },
  });
  assert.deepEqual((await load('2026-03-01', '2026-03-31')).inReport, ['approvedLater']);
});

test('both edges of the period are included', async () => {
  const load = await harness({
    first: { approvedAt: new Date(2026, 1, 1, 0, 0, 0, 0), timestamp: at(0) },
    last: { approvedAt: new Date(2026, 1, 28, 23, 59, 59, 999), timestamp: at(0) },
    before: { approvedAt: new Date(2026, 0, 31, 23, 59, 59, 999), timestamp: at(0) },
    next: { approvedAt: new Date(2026, 2, 1, 0, 0, 0, 0), timestamp: at(0) },
  });
  assert.deepEqual((await load('2026-02-01', '2026-02-28')).inReport, ['first', 'last']);
});

test('a few old requests do not make the whole year read again', async () => {
  const rows: Record<string, Row> = {};
  for (let day = 0; day < 360; day++) for (let n = 0; n < 3; n++) rows[`r${day}-${n}`] = dated(day);
  for (let day = 5; day < 15; day++) rows[`old${day}`] = { approvedAt: at(day), timestamp: at(day) };
  const load = await harness(rows);
  const result = await load('2026-01-01', '2026-12-31');

  assert.equal(result.inReport.length, 1090);
  // Three separate queries billed 1080 + 1090 + 1090 = 3260 documents.
  assert.ok(result.reads < 1090 * 1.15, `billed ${result.reads} reads`);
});

test('an unfinished or superseded load is never reported as complete', async () => {
  const rows = Object.fromEntries(Array.from({ length: 150 }, (_, day) => [`r${day}`, dated(day)]));
  const load = await harness(rows);
  assert.equal((await load('2026-01-01', '2026-12-31', { maxPages: 1 })).complete, false);
  assert.equal((await load('2026-01-01', '2026-12-31', { isCurrent: () => false })).complete, false);
});

test('while the index is still building every request is still loaded', async () => {
  const load = await harness({ dated: dated(40), missing: { approvedAt: at(41), timestamp: at(41) } });
  const result = await load('2026-02-01', '2026-03-31', {
    countMatches: () => Promise.reject(Object.assign(new Error('requires an index'), { code: 'failed-precondition' }))
  });
  assert.equal(result.complete, true);
  assert.deepEqual(result.inReport, ['dated', 'missing']);
});

test('any other counting failure stops the load instead of hiding requests', async () => {
  const load = await harness({ dated: dated(40) });
  await assert.rejects(load('2026-02-01', '2026-03-31', {
    countMatches: () => Promise.reject(Object.assign(new Error('quota'), { code: 'resource-exhausted' }))
  }), /quota/);
});

test('the counting queries have their composite indexes', () => {
  const { indexes } = JSON.parse(readFileSync('firestore.indexes.json', 'utf8')) as {
    indexes: { collectionGroup: string; fields: { fieldPath: string; order: string }[] }[];
  };
  for (const field of ['approvedAt', 'timestamp']) {
    assert.ok(indexes.some(index => index.collectionGroup === 'requests'
      && JSON.stringify(index.fields.map(item => [item.fieldPath, item.order]))
        === JSON.stringify([[field, 'ASCENDING'], ['analysisDate', 'ASCENDING']])), field);
  }
});
