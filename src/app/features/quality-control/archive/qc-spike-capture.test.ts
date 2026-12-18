import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteField, serverTimestamp } from 'firebase/firestore';
import {
  applyDocMutation,
  buildOutboxEnvelope,
  buildOutboxHeadDocument,
  isQcSpikeArchiveReadEnabled,
  isQcSpikeCaptureEnabled,
  pairFromVerifiedData,
  parseHeadSnapshot,
  resolveQcSpikeArchiveFlags,
} from './qc-spike-capture';
import { planOutboxEvent } from './qc-spike-outbox';
import { parseQcSource } from './qc-spike-source';
import { projectQcSpike } from './qc-spike-projector';

const stamp = '2026-12-17T10:00:00Z';

test('QC Spike archive rollout flags fail closed by default and respect canary UIDs', () => {
  assert.deepEqual(resolveQcSpikeArchiveFlags(null), { capture: false, read: false, canaryUids: [] });
  assert.equal(isQcSpikeCaptureEnabled({}, 'u1'), false);
  assert.equal(isQcSpikeArchiveReadEnabled({}, 'u1'), false);
  assert.equal(isQcSpikeCaptureEnabled({ qcSpikeArchiveCapture: true }, ''), false);
  assert.equal(isQcSpikeCaptureEnabled({ qcSpikeArchiveCapture: true }, 'u1'), true);
  assert.equal(isQcSpikeCaptureEnabled({ qcSpikeArchiveCapture: false, qcSpikeArchiveCanaryUids: ['u2'] }, 'u1'), false);
  assert.equal(isQcSpikeCaptureEnabled({ qcSpikeArchiveCapture: false, qcSpikeArchiveCanaryUids: ['u2'] }, 'u2'), true);
  assert.equal(isQcSpikeArchiveReadEnabled({ qcSpikeArchiveRead: false, qcSpikeArchiveCanaryUids: ['u2'] }, 'u2'), true);
});

test('applyDocMutation resolves update, merge, set, delete and FieldValue sentinels deterministically', () => {
  const before = {
    sopId: 'SOP-01',
    status: 'completed',
    analysisResult: { legacy: true },
    parentMasterId: 'master-1',
    nested: { a: 1, b: 2 },
  };
  const updated = applyDocMutation(before, {
    status: 'draft',
    analysisResult: deleteField(),
    parentMasterId: deleteField(),
    lastUpdated: serverTimestamp(),
  }, 'update');
  assert.deepEqual(updated, { sopId: 'SOP-01', status: 'draft', nested: { a: 1, b: 2 } });

  const merged = applyDocMutation(before, { nested: { b: 9, c: 3 } }, 'merge');
  assert.deepEqual(merged?.['nested'], { a: 1, b: 9, c: 3 });

  const replaced = applyDocMutation(before, { sopId: 'SOP-02', lastUpdated: serverTimestamp() }, 'set');
  assert.deepEqual(replaced, { sopId: 'SOP-02' });
  assert.equal(applyDocMutation(before, null, 'delete'), null);
});

test('parseQcSource and projectQcSpike classify soft-deleted virtual master with uppercase REJECTED as DELETED', async () => {
  const meta = {
    sopId: 'SOP-01',
    sopName: 'SOP-01',
    status: 'REJECTED',
    _isDeleted: true,
    isVirtualMaster: true,
    childRequestIds: ['c1', 'c2'],
    analysisDate: '2026-12-17',
    inputs: { batchCode: 'VM-1' },
  };
  const parsed = parseQcSource('vm-1', pairFromVerifiedData('vm-1', meta, null));
  assert.equal(parsed.kind, 'RUN');
  assert.equal(parsed.run.status, 'rejected');
  assert.equal(parsed.run._isDeleted, true);
  const record = await projectQcSpike('app', parsed.run, parsed.source, stamp);
  assert.equal(record.inventory, 'DELETED');
  assert.equal(record.reason, 'SOURCE_DELETED');

  // Non-deleted uppercase REJECTED stays rejected as malformed.
  const bad = parseQcSource('vm-2', pairFromVerifiedData('vm-2', { ...meta, _isDeleted: false }, null));
  assert.equal(bad.kind, 'UNKNOWN');
  assert.equal(bad.diagnostic, 'MALFORMED_REQUEST');
});

test('outbox envelope and head builders produce strict schema and parseHeadSnapshot rejects corruption', async () => {
  const meta = { sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed', analysisDate: '2026-12-17', inputs: { batchCode: 'B1' } };
  const detail = { updatedAt: stamp, page1Data: {}, resultData: { QC_SPIKE: { kqFip: 4.5 } } };
  const event = await planOutboxEvent({
    appId: 'app',
    requestId: 'r1',
    mutationId: 'm1',
    nextOrdinal: 1,
    capturedAt: stamp,
    before: pairFromVerifiedData('r1', null, null),
    after: pairFromVerifiedData('r1', meta, detail),
  });
  assert.ok(event);
  const envelope = buildOutboxEnvelope(event, 'uid-1');
  const head = buildOutboxHeadDocument(event);
  assert.equal(envelope.status, 'PENDING');
  assert.equal(envelope.actorUid, 'uid-1');
  assert.equal(envelope.payloadHash, event.payloadHash);
  assert.equal(head.ordinal, 1);
  assert.deepEqual(parseHeadSnapshot(head), {
    ordinal: 1,
    revision: event.payload.qcRevision,
    eventId: event.payload.eventId,
    payloadHash: event.payloadHash,
  });
  assert.throws(() => parseHeadSnapshot({ ordinal: 0, eventId: 'bad', payloadHash: 'bad' }), /INVALID_OUTBOX_HEAD/);
});
