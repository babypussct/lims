import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQcSource, type RawQcPair } from './qc-spike-source';
import { projectQcSpike } from './qc-spike-projector';
import { verifyQcRecord } from './qc-spike-record';

const id = 'run';
const stamp = '2026-12-17T10:00:00.000Z';
const meta = { sopId: 'fipronil-gcmsms', sopName: 'fipronil-gcmsms', status: 'completed',
  analysisDate: '2026-12-17', inputs: { batchCode: 'B', secret: 'private' } };
const detail = { updatedAt: stamp, page1Data: {}, resultData: { QC_SPIKE: { kqFip: 0 } } };
const pair = (m: unknown = meta, d: unknown = detail): RawQcPair => ({
  consistent: true, metadata: { kind: 'VERIFIED', id, data: m }, detail: { kind: 'VERIFIED', id, data: d },
});

test('authoritative split detail retains actual revision and zero, omits unrelated metadata', async () => {
  const parsed = parseQcSource(id, pair());
  assert.equal(parsed.kind, 'RUN');
  if (parsed.kind !== 'RUN') throw new Error('expected run');
  const projected = await projectQcSpike('fixture', parsed.run, parsed.source, stamp);
  await verifyQcRecord(projected, 'fixture');
  assert.equal(projected.inventory, 'ELIGIBLE');
  assert.equal(projected.sourceRevision, stamp);
  assert.equal(projected.rawQc['kqFip'], 0);
  assert.equal(Object.hasOwn(parsed.run.inputs, 'secret'), false);
});

test('legacy embedded precedence preserves embedded revision, never substitutes split detail', async () => {
  const legacy = { ...detail, id, requestId: id, sopId: meta.sopId, sopName: meta.sopName,
    updatedAt: '2026-12-16T10:00:00Z', resultData: { QC_SPIKE: { kqFip: 12 } } };
  const parsed = parseQcSource(id, pair({ ...meta, analysisResult: legacy }));
  assert.equal(parsed.kind, 'RUN');
  if (parsed.kind !== 'RUN') throw new Error('expected run');
  const projected = await projectQcSpike('fixture', parsed.run, parsed.source, stamp);
  assert.equal(projected.sourceRevision, legacy.updatedAt);
  assert.equal(projected.rawQc['kqFip'], 12);
  assert.deepEqual(parseQcSource(id, pair({ ...meta, analysisResult: { ...legacy, id: 'other' } })).diagnostic,
    'EMBEDDED_ID_MISMATCH');
});

test('missing, orphan, unverified, inconsistent and malformed sources remain distinct', () => {
  assert.equal(parseQcSource(id, pair(null, null)).kind, 'MISSING');
  assert.equal(parseQcSource(id, pair(null)).diagnostic, 'ORPHAN_DETAIL');
  assert.equal(parseQcSource(id, pair(meta, null)).diagnostic, 'DETAIL_NOT_FOUND');
  assert.equal(parseQcSource(id, { ...pair(), consistent: false }).diagnostic, 'SOURCE_READ_UNVERIFIED');
  assert.equal(parseQcSource(id, { ...pair(), detail: { kind: 'UNKNOWN' } }).diagnostic, 'SOURCE_READ_UNVERIFIED');
  assert.equal(parseQcSource(id, pair({ ...meta, childRequestIds: 'bad' })).diagnostic, 'MALFORMED_REQUEST');
  assert.equal(parseQcSource(id, pair(meta, { ...detail, page1Data: [] })).diagnostic, 'MALFORMED_DETAIL');
});

test('absent revision is never replaced with current time or summary timestamp', async () => {
  for (const updatedAt of [undefined, null, 'invalid', { seconds: 1 }]) {
    const parsed = parseQcSource(id, pair({ ...meta, analysisResultSummary: { updatedAt: stamp } }, { ...detail, updatedAt }));
    assert.equal(parsed.kind, 'RUN');
    if (parsed.kind !== 'RUN') throw new Error('expected run');
    const record = await projectQcSpike('fixture', parsed.run, parsed.source, stamp);
    assert.equal(record.sourceRevision, null);
    assert.equal(record.reason, 'MISSING_SOURCE_REVISION');
  }
});

test('split detail omitting page1Data defaults to empty map matching ResultService.getDraft', async () => {
  const withoutPage1 = { updatedAt: stamp, resultData: { QC_SPIKE: { kqFip: 8.5 } } };
  const parsed = parseQcSource(id, pair(meta, withoutPage1));
  assert.equal(parsed.kind, 'RUN');
  if (parsed.kind !== 'RUN') throw new Error('expected run');
  assert.equal(parsed.diagnostic, null);
  const record = await projectQcSpike('fixture', parsed.run, parsed.source, stamp);
  await verifyQcRecord(record, 'fixture');
  assert.equal(record.inventory, 'ELIGIBLE');
  assert.equal(record.snapshot?.cells.find(c => c.id === 'fipronil')?.value, 8.5);
});

test('incomplete detail maps and legacy SOP identity are unresolved, not verified empty QC', async () => {
  const legacy = { ...detail, id, requestId: id, sopId: meta.sopId, sopName: meta.sopName };
  for (const p of [pair(meta, { ...detail, resultData: null }), pair(meta, { ...detail, page1Data: null }),
    pair({ ...meta, analysisResult: { ...legacy, page1Data: undefined } }),
    pair({ ...meta, analysisResult: { ...legacy, resultData: undefined } }),
    pair({ ...meta, analysisResult: { ...legacy, sopName: undefined } })]) {
    const parsed = parseQcSource(id, p);
    assert.equal(parsed.kind, 'RUN');
    if (parsed.kind !== 'RUN') throw new Error('expected run');
    assert.equal(parsed.diagnostic, 'MALFORMED_DETAIL');
    const record = await projectQcSpike('fixture', parsed.run, parsed.source, stamp);
    assert.equal(record.inventory, 'ERROR');
    assert.equal(record.reason, 'MALFORMED_DETAIL');
  }
});

test('contradictory explicit split identity is preserved as an inventory error', async () => {
  const parsed = parseQcSource(id, pair(meta, { ...detail, requestId: 'another' }));
  assert.equal(parsed.kind, 'RUN');
  if (parsed.kind !== 'RUN') throw new Error('expected run');
  const record = await projectQcSpike('fixture', parsed.run, parsed.source, stamp);
  assert.equal(record.inventory, 'ERROR');
  assert.equal(record.reason, 'SPLIT_ID_MISMATCH');
  assert.equal(record.snapshot, null);
});
