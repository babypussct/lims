import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGeneratePdfRequestId, GeneratePdfRequestIdInput, publicationRevision, publicationInputSignature } from './report-request-id';

function baseInput(): GeneratePdfRequestIdInput {
  return {
    batchRequestId: 'batch-001',
    version: 1,
    prefix: 'A',
    includedSamples: ['A02', 'A01'],
    sopId: 'nhom-cuc',
    metadata: {
      batchCode: 'BATCH-001',
      ngayNguoiPhanTich: '26/08/2026',
      targetInfo: { b: 'Beta', a: 'Alpha' },
    },
    samples: [
      { maSoMau: 'A01', etofenprox: '1.20' },
      { maSoMau: 'A02', etofenprox: 'ND' },
    ],
  };
}

test('keeps the same request ID for an identical payload regardless of object key order', () => {
  const first = baseInput();
  const second = baseInput();
  second.metadata = {
    targetInfo: { a: 'Alpha', b: 'Beta' },
    ngayNguoiPhanTich: '26/08/2026',
    batchCode: 'BATCH-001',
  };

  assert.equal(buildGeneratePdfRequestId(first), buildGeneratePdfRequestId(second));
});

test('changes the request ID when a result value changes under the same report scope and version', () => {
  const changed = baseInput();
  changed.samples = [
    { maSoMau: 'A01', etofenprox: '9.99' },
    { maSoMau: 'A02', etofenprox: 'ND' },
  ];

  assert.notEqual(buildGeneratePdfRequestId(baseInput()), buildGeneratePdfRequestId(changed));
});

test('changes the request ID when metadata or SOP changes', () => {
  const changedMetadata = baseInput();
  changedMetadata.metadata = {
    ...(changedMetadata.metadata as Record<string, unknown>),
    batchCode: 'BATCH-002',
  };
  const changedSop = { ...baseInput(), sopId: 'nhom-i' };

  assert.notEqual(buildGeneratePdfRequestId(baseInput()), buildGeneratePdfRequestId(changedMetadata));
  assert.notEqual(buildGeneratePdfRequestId(baseInput()), buildGeneratePdfRequestId(changedSop));
});

test('keeps the key within GAS requestId limits for normal batch IDs', () => {
  const requestId = buildGeneratePdfRequestId(baseInput());

  assert.match(requestId, /^pdf:v2:batch-001:v1:[0-9a-f]{16}:[0-9a-f]{16}$/);
  assert.ok(requestId.length <= 200);
});

test('v3 keys bind the saved source and distinguish newly authorized attempts', () => {
  const input = { ...baseInput(), sourceDigest: 'a'.repeat(64), attemptNonce: 'first' };
  const id = buildGeneratePdfRequestId(input);
  assert.match(id, /^pdf:v3:batch-001:v1:[0-9a-f]{16}:[0-9a-f]{16}$/);
  assert.equal(id, buildGeneratePdfRequestId({ ...input }));
  assert.notEqual(id, buildGeneratePdfRequestId({ ...input, sourceDigest: 'b'.repeat(64) }));
  assert.notEqual(id, buildGeneratePdfRequestId({ ...input, attemptNonce: 'second' }));
});


test('publication revision ignores heartbeat timestamps and object key order but detects report or result changes', () => {
  const meta = { status: 'draft', lockedBy: 'test', lastUpdated: 1, lastActiveAt: 2, analysisResultSummary: { version: 1 } };
  const detail = { page1Data: { a: '1', b: '2' }, resultData: { A: { value: '3' } } };
  const original = publicationRevision(meta, detail);
  assert.equal(original, publicationRevision({ ...meta, lastUpdated: 10, lastActiveAt: 20 }, { ...detail, page1Data: { b: '2', a: '1' } }));
  assert.notEqual(original, publicationRevision({ ...meta, lockedBy: 'other' }, detail));
  assert.notEqual(original, publicationRevision({ ...meta, analysisResultSummary: { version: 2 } }, detail));
  assert.notEqual(original, publicationRevision(meta, { ...detail, resultData: { A: { value: '4' } } }));
  assert.notEqual(original, publicationRevision(undefined, detail));
});

test('publication input signature freezes samples, SOP and data independently of key order', () => {
  const original = publicationInputSignature(['A', 'B'], 'sop', { a: 1, b: 2 }, { A: { selected: true, value: 3 } });
  assert.equal(original, publicationInputSignature(['A', 'B'], 'sop', { b: 2, a: 1 }, { A: { value: 3, selected: true } }));
  assert.notEqual(original, publicationInputSignature(['B', 'A'], 'sop', { a: 1, b: 2 }, { A: { selected: true, value: 3 } }));
  assert.notEqual(original, publicationInputSignature(['A', 'B'], 'sop', { a: 1, b: 2 }, { A: { selected: false, value: 3 } }));
});
