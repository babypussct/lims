import assert from 'node:assert/strict';
import test from 'node:test';
import { nextFreeVersion, scannedHistory, targetedHistory, type HistoryRecord, type PublicationHistoryReader } from './publication-history';

function reader(rows: Record<string, HistoryRecord>) {
  const reads = { get: 0, latest: 0, all: 0 };
  const versioned = () => Object.values(rows).filter(row => row['version'] !== undefined)
    // Firestore descending order: text before numbers.
    .sort((a, b) => Number(typeof b['version'] === 'string') - Number(typeof a['version'] === 'string')
      || Number(b['version']) - Number(a['version']));
  const source: PublicationHistoryReader = {
    get: async id => { reads.get++; return rows[id]; },
    latest: async () => { reads.latest++; return versioned()[0]; },
    all: async () => { reads.all++; return Object.entries(rows).map(([id, data]) => ({ id, data })); },
  };
  return { source, reads };
}

const cases: Record<string, Record<string, HistoryRecord>> = {
  empty: {},
  normal: { v1: { version: 1 }, 'v2_ALL_2': { version: 2 }, 'v3_ALL_2': { version: 3 } },
  'gap after revoke': { v1: { version: 1 }, 'v7_ALL_7': { version: 7 } },
  'text versions': { v1: { version: '1' }, 'v9_ALL_9': { version: 9 } },
  'old rows without a version': { v1: {}, v2: {} },
};

for (const [name, rows] of Object.entries(cases)) {
  test(`targeted lookup proposes the same version as a full scan: ${name}`, async () => {
    const scanned = scannedHistory(reader(rows).source), targeted = targetedHistory(reader(rows).source);
    assert.equal(await targeted.maxVersion(), await scanned.maxVersion());
    for (const id of [...Object.keys(rows), 'v99']) assert.deepEqual(await targeted.data(id), await scanned.data(id));
    assert.equal(await nextFreeVersion(targeted, 'ALL_2', 1), await nextFreeVersion(scanned, 'ALL_2', 1));
  });
}

test('a long history costs one ordered read instead of every published snapshot', async () => {
  const rows = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`v${i + 1}_ALL_1`, { version: i + 1 }]));
  const { source, reads } = reader(rows);
  assert.equal(await targetedHistory(source).maxVersion(), 40);
  assert.deepEqual(reads, { get: 0, latest: 1, all: 0 });
});

test('versions already issued for the same series are skipped, other series are not', async () => {
  const history = targetedHistory(reader({ v1_A_1: { version: 1 }, v2_A_1: { version: 2 }, v1_B_1: { version: 1 } }).source);
  assert.equal(await nextFreeVersion(history, 'A_1', 1), 3);
  assert.equal(await nextFreeVersion(history, 'C_1', 1), 1);
});

test('an unavailable history stops the publication instead of guessing a version', async () => {
  const { source } = reader({});
  source.latest = async () => { throw new Error('unavailable'); };
  await assert.rejects(targetedHistory(source).maxVersion(), /unavailable/);
});
