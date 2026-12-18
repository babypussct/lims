import assert from 'node:assert/strict';
import test from 'node:test';
import { projectQcSpike } from './qc-spike-projector';
import { queryArchive, requireCurrent, scopeKey, verifyGeneration, type ArchiveGeneration } from './qc-spike-repository';
import type { HistoryRun } from '../engine/spike-history';

const scope = { appId: 'test-app', uid: 'user', permissionScope: 'sop-view-v1' };
const stamp = '2026-12-17T10:00:00Z';
async function record(id: string, date: string, revision: string | null = stamp) {
  const run: HistoryRun = { id, sopId: 'SOP-01', sopName: 'fixture', status: 'completed', analysisDate: date };
  return projectQcSpike(scope.appId, run, { kind: 'PRESENT', verifiedSourceRevision: revision,
    draft: { id, requestId: id, sopId: run.sopId, sopName: run.sopName, status: 'completed',
      updatedAt: stamp, updatedBy: 'test', page1Data: {}, resultData: { QC_SPIKE: { kqFip: 0 } } } }, stamp);
}
async function generation(): Promise<ArchiveGeneration> {
  return { generation: 1, manifestHash: 'a'.repeat(64), complete: true, count: 2,
    records: [await record('a', '2026-12-16'), await record('b', '2026-12-17')] };
}

test('range and SOP filters are local and preserve zero', async () => {
  const data = await verifyGeneration(scope, await generation());
  assert.equal(queryArchive(data, { start: '2026-12-17' }).records.length, 1);
  assert.equal(queryArchive(data, { sopId: 'SOP-01' }).groups[0].points.length, 2);
  assert.equal(queryArchive(data).groups[0].points[0].value, 0);
  assert.equal(queryArchive(data).baselineReady, true);
  assert.throws(() => queryArchive(data, { start: '2026-12-17', end: '2026-12-16' }), /INVALID_ARCHIVE_RANGE/);
});

test('generation validation rejects duplicate IDs, invalid counts and other apps', async () => {
  const data = await generation();
  await assert.rejects(verifyGeneration(scope, { ...data, count: 1 }), /INVALID_ARCHIVE_GENERATION/);
  await assert.rejects(verifyGeneration(scope, { ...data, records: [data.records[0], data.records[0]] }), /DUPLICATE_ARCHIVE_RUN/);
  await assert.rejects(verifyGeneration({ ...scope, appId: 'other' }, data), /INVALID_QC_RECORD/);
});

test('partial coverage and missing source revision block baseline readiness', async () => {
  const data = await generation();
  assert.equal(queryArchive({ ...data, complete: false }).baselineReady, false);
  const missingRevision = await record('b', '2026-12-17', null);
  assert.equal(queryArchive({ ...data, records: [data.records[0], missingRevision] }).baselineReady, false);
});

test('scope keys separate users and permissions and access guard rejects stale session', () => {
  assert.notEqual(scopeKey(scope), scopeKey({ ...scope, uid: 'other' }));
  assert.notEqual(scopeKey(scope), scopeKey({ ...scope, permissionScope: 'other' }));
  assert.throws(() => requireCurrent({ scope, isCurrent: () => false }), /ARCHIVE_ACCESS_CHANGED/);
});
