import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalJson } from './qc-spike-record';
import { planOutboxEvent, verifyOutboxEvent, outboxDelivery, stageOutboxChanges,
  type CaptureChange, type OutboxEvent, type OutboxHead } from './qc-spike-outbox';
import type { RawQcPair } from './qc-spike-source';

const stamp = '2026-12-17T10:00:00Z';
const next = '2026-12-18T10:00:00Z';
const meta = { sopId: 'fipronil-gcmsms', sopName: 'fipronil-gcmsms', status: 'completed',
  analysisDate: '2026-12-17', inputs: { batchCode: 'B', privateField: 'secret' } };
const detail = { updatedAt: stamp, page1Data: {}, resultData: { QC_SPIKE: { kqFip: 0 },
  unrelated: { privateField: 'secret' } } };
function pair(m: unknown = meta, d: unknown = detail, id = 'run'): RawQcPair {
  return { consistent: true, metadata: { kind: 'VERIFIED', id, data: m },
    detail: { kind: 'VERIFIED', id, data: d } };
}
const absent = pair(null, null);
const change = (before: RawQcPair, after: RawQcPair, mutationId = 'save-1', nextOrdinal = 1,
  requestId = 'run'): CaptureChange =>
  ({ appId: 'fixture', requestId, mutationId, nextOrdinal, capturedAt: stamp, before, after });
async function event(c: CaptureChange): Promise<OutboxEvent> {
  const e = await planOutboxEvent(c);
  assert.ok(e);
  return e;
}
const head = (e: OutboxEvent): OutboxHead => ({ ordinal: e.payload.ordinal,
  revision: e.payload.qcRevision, eventId: e.payload.eventId, payloadHash: e.payloadHash });

test('outbox no-op for lock/heartbeat, Report-only and identical QC autosave', async () => {
  assert.equal(await planOutboxEvent(change(pair(), pair({ ...meta, lock: 'other', heartbeat: next },
    { ...detail, updatedAt: next, resultData: { ...detail.resultData, report: { value: 1 } } }))), null);
  assert.equal(await planOutboxEvent(change(absent, absent)), null);
});

test('outbox creation, deterministic retry identity and minimal full replacement preserve zero', async () => {
  const c = change(absent, pair());
  const e = await event(c);
  assert.deepEqual(await event(c), e);
  assert.equal(e.payload.operation, 'REPLACE');
  assert.equal(e.payload.previousRevision, null);
  assert.equal(e.payload.record.rawQc['kqFip'], 0);
  assert.equal(e.payload.newPartition, '2026-12');
  assert.doesNotMatch(canonicalJson(e), /privateField|secret|unrelated/);
  assert.deepEqual(await verifyOutboxEvent(JSON.parse(JSON.stringify(e)), 'fixture'), e);
  const changed = await event(change(absent, pair(meta, { ...detail, updatedAt: next })));
  assert.equal(changed.payload.eventId, e.payload.eventId);
  assert.notEqual(changed.payloadHash, e.payloadHash);
  assert.equal(outboxDelivery(head(e), changed), 'CONFLICT');
});

test('outbox removes vanished Spike cells and handles reopening, completion and merge', async () => {
  const empty = pair(meta, { ...detail, resultData: { QC_SPIKE: {} } });
  const removed = await event(change(pair(), empty));
  assert.equal(removed.payload.record.inventory, 'NO_SPIKE');
  assert.deepEqual(removed.payload.record.rawQc, {});
  assert.deepEqual(removed.payload.record.snapshot?.cells, []);
  const draft = pair({ ...meta, status: 'draft' });
  const reopened = await event(change(pair(), draft));
  assert.equal(reopened.payload.record.inventory, 'INELIGIBLE');
  assert.equal((await event(change(draft, pair()))).payload.record.inventory, 'ELIGIBLE');
  assert.equal((await event(change(pair(), pair({ ...meta, parentMasterId: 'master' })))).payload.record.inventory,
    'INELIGIBLE');
});

test('outbox date move, SOP change, soft delete, hard delete and restoration retain partition evidence', async () => {
  const moved = await event(change(pair(), pair({ ...meta, analysisDate: '2027-01-01' })));
  assert.equal(moved.payload.oldPartition, '2026-12');
  assert.equal(moved.payload.newPartition, '2027-01');
  // Legacy mapping may resolve the previous method name when only ID changes.
  const reassigned = await event(change(pair(), pair({ ...meta, sopId: 'unknown-sop', sopName: 'unknown-sop' })));
  assert.equal(reassigned.payload.record.inventory, 'UNSUPPORTED_SOP');
  const soft = await event(change(pair(), pair({ ...meta, _isDeleted: true })));
  assert.equal(soft.payload.record.inventory, 'DELETED');
  const deleted = await event(change(pair(), absent));
  assert.equal(deleted.payload.operation, 'DELETE');
  assert.equal(deleted.payload.qcRevision, null);
  assert.equal(deleted.payload.newPartition, null);
  assert.equal(deleted.payload.record.rawQc['kqFip'], 0);
  const restored = await event(change(absent, pair(), 'restore', 2));
  assert.equal(restored.payload.operation, 'REPLACE');
  assert.equal(restored.payload.oldPartition, null);
});

test('outbox rejects ambiguous source, identity mismatch and tampered provenance', async () => {
  await assert.rejects(planOutboxEvent(change(pair(), { ...absent, detail: { kind: 'UNKNOWN' } })),
    /OUTBOX_SOURCE_UNVERIFIED/);
  await assert.rejects(planOutboxEvent(change(pair(), pair(null, detail))), /OUTBOX_SOURCE_UNVERIFIED/);
  await assert.rejects(planOutboxEvent(change(pair(), pair(meta, detail, 'another'))), /OUTBOX_SOURCE_UNVERIFIED/);
  const e = await event(change(absent, pair()));
  await assert.rejects(verifyOutboxEvent(e, 'other'), /INVALID_OUTBOX_EVENT/);
  await assert.rejects(verifyOutboxEvent({ ...e, payload: { ...e.payload,
    record: { ...e.payload.record, capturedAt: next } } }, 'fixture'), /OUTBOX_HASH_MISMATCH/);
});

test('outbox delivery detects duplicates, late events, gaps, conflicts and recreate after deletion', async () => {
  const created = await event(change(absent, pair(), 'create', 1));
  const deleted = await event(change(pair(), absent, 'delete', 2));
  const restored = await event(change(absent, pair(), 'restore', 3));
  assert.equal(outboxDelivery(null, created), 'APPLY');
  assert.equal(outboxDelivery(head(created), created), 'DUPLICATE');
  assert.equal(outboxDelivery(head(created), restored), 'GAP');
  assert.equal(outboxDelivery(head(created), deleted), 'APPLY');
  assert.equal(outboxDelivery(head(deleted), created), 'STALE');
  assert.equal(outboxDelivery(head(deleted), restored), 'APPLY');
  assert.equal(outboxDelivery({ ...head(created), revision: 'bad' }, deleted), 'CONFLICT');
  assert.notEqual(restored.payload.eventId, created.payload.eventId);
});

test('outbox stages multiple affected runs only after all projections verify', async () => {
  const staged: OutboxEvent[] = [];
  const first = change(absent, pair());
  const other = change(pair(null, null, 'child'), pair(meta, detail, 'child'), 'save-1', 1, 'child');
  await assert.rejects(stageOutboxChanges({ stageCreate: e => staged.push(e) }, [
    first, { ...other, after: { ...other.after, consistent: false } },
  ]), /OUTBOX_SOURCE_UNVERIFIED/);
  assert.equal(staged.length, 0);
  await assert.rejects(stageOutboxChanges({ stageCreate: e => staged.push(e) }, [first, first]),
    /OUTBOX_DUPLICATE_RUN/);
  assert.equal(staged.length, 0);
  assert.equal((await stageOutboxChanges({ stageCreate: e => staged.push(e) }, [first, other])).length, 2);
  assert.notEqual(staged[0].payload.eventId, staged[1].payload.eventId);
});

test('mock atomic commit rolls back source and event together, create-only retry detects conflict', async () => {
  let source = new Map<string, RawQcPair>();
  let outbox = new Map<string, OutboxEvent>();
  async function commit(c: CaptureChange, fail = false) {
    const nextSource = new Map(source);
    const nextOutbox = new Map(outbox);
    nextSource.set(c.requestId, c.after);
    await stageOutboxChanges({ stageCreate(e) {
      const existing = nextOutbox.get(e.payload.eventId);
      if (existing && existing.payloadHash !== e.payloadHash) throw new Error('OUTBOX_ID_CONFLICT');
      nextOutbox.set(e.payload.eventId, e);
    } }, [c]);
    if (fail) throw new Error('COMMIT_FAILED');
    source = nextSource;
    outbox = nextOutbox;
  }
  const c = change(absent, pair());
  await assert.rejects(commit(c, true), /COMMIT_FAILED/);
  assert.equal(source.size, 0);
  assert.equal(outbox.size, 0);
  await commit(c);
  await commit(c);
  assert.equal(source.size, 1);
  assert.equal(outbox.size, 1);
  await assert.rejects(commit(change(absent, pair(meta, { ...detail, updatedAt: next }))), /OUTBOX_ID_CONFLICT/);
  assert.deepEqual(source.get('run'), pair());
  assert.equal(outbox.size, 1);
});
