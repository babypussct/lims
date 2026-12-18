import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { canonicalJson } from './qc-spike-record';
import { projectQcSpike } from './qc-spike-projector';
import { archiveByteHash, type ArchiveManifestV2, type DeltaChangeEntry } from './qc-spike-manifest';
import { syncQcArchiveIncremental, type ArchiveCache, type ArchivePointer, type IncrementalArchiveTransport } from './qc-spike-sync';
import type { ArchiveAccess, ArchiveGeneration } from './qc-spike-repository';

const STAMP = '2026-12-17T10:00:00Z';
const scope = { appId: 'app', uid: 'u1', permissionScope: 'sop_workspace' };

async function gzJson(value: unknown) {
  const raw = new TextEncoder().encode(canonicalJson(value));
  const compressed = new Uint8Array(gzipSync(raw));
  const copy = new Uint8Array(new ArrayBuffer(compressed.byteLength));
  copy.set(compressed);
  return { bytes: copy, uncompressedBytes: raw.byteLength, sha256: await archiveByteHash(copy) };
}

async function makeRecord(id: string, value: number) {
  return projectQcSpike(scope.appId, {
    id, sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed', analysisDate: '2026-12-17',
    inputs: { batchCode: `B-${id}`, loai_mau: '' },
  }, {
    kind: 'PRESENT',
    draft: { id, requestId: id, sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed', page1Data: {}, resultData: { QC_SPIKE: { kqFip: value } }, updatedAt: STAMP, updatedBy: 'u' },
    verifiedSourceRevision: STAMP,
  }, STAMP);
}

test('SPK-19 / ST05 / ST18 incremental delta sync downloads only delta segment, respects TTL/ETag 304 and aborts on mid-flight scope change', async () => {
  const r1 = await makeRecord('r1', 4.5);
  const r2 = await makeRecord('r2', 5.5);

  // Generation 1: snapshot-only archive-v2 with r1
  const shard1 = await gzJson([r1]);
  const m1Obj: ArchiveManifestV2 = {
    schemaVersion: 1, mappingVersion: 'saved-spike-1', format: 'archive-v2',
    appId: scope.appId, permissionScope: scope.permissionScope, generation: 1, previousGeneration: null,
    previousManifestFileId: null, createdAt: STAMP, complete: true, count: 1,
    coverage: { earliestDate: '2026-12-17', latestDate: '2026-12-17', partitions: ['2026-12'] },
    inventoryCounters: { ELIGIBLE: 1, INELIGIBLE: 0, NO_SPIKE: 0, UNSUPPORTED_SOP: 0, MISSING_DETAIL: 0, ERROR: 0, DELETED: 0 },
    unresolvedErrors: 0, outboxWatermark: { lastEventId: null, ackedEventIds: [] },
    shards: [{ fileId: 'shard_1', partition: '2026-12', compressedBytes: shard1.bytes.byteLength, uncompressedBytes: shard1.uncompressedBytes, count: 1, sha256: shard1.sha256 }],
    deltaSegments: [], revisionShards: [], retainedManifests: [],
  };
  const m1Raw = new TextEncoder().encode(canonicalJson(m1Obj));
  const m1Bytes = new Uint8Array(new ArrayBuffer(m1Raw.byteLength));
  m1Bytes.set(m1Raw);
  const m1Hash = await archiveByteHash(m1Bytes);

  // Generation 2: adds r2 via delta segment ONLY (shard_1 stays untouched!)
  const deltaEntry: DeltaChangeEntry = {
    eventId: 'e'.repeat(64), requestId: 'r2', ordinal: 1, operation: 'REPLACE',
    previousRevision: null, qcRevision: r2.qcRevision, oldPartition: null, newPartition: '2026-12',
    occurredAt: STAMP, record: r2,
  };
  const delta2 = await gzJson([deltaEntry]);
  const m2Obj: ArchiveManifestV2 = {
    ...m1Obj,
    generation: 2,
    previousGeneration: 1,
    previousManifestFileId: 'm_1',
    count: 2,
    inventoryCounters: { ELIGIBLE: 2, INELIGIBLE: 0, NO_SPIKE: 0, UNSUPPORTED_SOP: 0, MISSING_DETAIL: 0, ERROR: 0, DELETED: 0 },
    deltaSegments: [{
      fileId: 'delta_2', segmentId: 'seg-2', baseGeneration: 1, targetGeneration: 2,
      compressedBytes: delta2.bytes.byteLength, uncompressedBytes: delta2.uncompressedBytes,
      count: 1, sha256: delta2.sha256, eventIds: [deltaEntry.eventId],
    }],
    retainedManifests: [{ generation: 1, fileId: 'm_1', sha256: m1Hash }],
  };
  const m2Raw = new TextEncoder().encode(canonicalJson(m2Obj));
  const m2Bytes = new Uint8Array(new ArrayBuffer(m2Raw.byteLength));
  m2Bytes.set(m2Raw);
  const m2Hash = await archiveByteHash(m2Bytes);

  const blobs = new Map<string, Uint8Array<ArrayBuffer>>([
    ['m_1', m1Bytes], ['shard_1', shard1.bytes], ['m_2', m2Bytes], ['delta_2', delta2.bytes],
  ]);

  let currentPtr: ArchivePointer = { appId: scope.appId, permissionScope: scope.permissionScope, generation: 1, manifestFileId: 'm_1', manifestHash: m1Hash };
  let stored: ArchiveGeneration | null = null;
  let fetchedBlobs: string[] = [];
  let pointerCalls = 0;

  const cache: ArchiveCache = {
    read: async () => stored,
    activate: async (_a, candidate, expected) => {
      assert.equal(stored?.generation ?? null, expected);
      stored = candidate;
    },
  };

  const transport: IncrementalArchiveTransport = {
    pointer: async (_a, etag) => {
      pointerCalls++;
      const curEtag = `"${currentPtr.generation}:${currentPtr.manifestHash}"`;
      if (etag && etag === curEtag) return { notModified: true, etag: curEtag };
      return { notModified: false, pointer: currentPtr, etag: curEtag };
    },
    manifest: async (_a, p) => blobs.get(p.manifestFileId)!,
    blob: async (_a, _p, fileId) => {
      fetchedBlobs.push(fileId);
      return blobs.get(fileId)!;
    },
  };

  let active = true;
  const access: ArchiveAccess = { scope, isCurrent: () => active };

  // 1. Cold start loads snapshot shard_1.
  const cold = await syncQcArchiveIncremental(access, cache, transport, { nowMs: 1_000 });
  assert.equal(cold.status, 'ACTIVATED');
  assert.equal(cold.mode, 'SNAPSHOT');
  assert.deepEqual(fetchedBlobs, ['shard_1']);
  assert.equal(stored?.count, 1);

  // 2. Within 5-minute TTL -> 0 network calls!
  const beforeCalls = pointerCalls;
  const cached = await syncQcArchiveIncremental(access, cache, transport, {
    etag: cold.etag, lastCheckedAtMs: 1_000, nowMs: 2_000,
  });
  assert.equal(cached.status, 'CURRENT');
  assert.equal(cached.mode, 'CACHE');
  assert.equal(pointerCalls, beforeCalls);

  // 3. Past TTL with matching ETag -> 304 Not Modified, 0 blob fetches!
  fetchedBlobs = [];
  const notMod = await syncQcArchiveIncremental(access, cache, transport, {
    etag: cold.etag, lastCheckedAtMs: 1_000, nowMs: 400_000,
  });
  assert.equal(notMod.status, 'CURRENT');
  assert.deepEqual(fetchedBlobs, []);

  // 4. Advance server to generation 2 -> incremental DELTA download fetches ONLY delta_2 (never re-fetches shard_1!).
  currentPtr = { appId: scope.appId, permissionScope: scope.permissionScope, generation: 2, manifestFileId: 'm_2', manifestHash: m2Hash };
  fetchedBlobs = [];
  const deltaRes = await syncQcArchiveIncremental(access, cache, transport, { etag: cold.etag, force: true, nowMs: 500_000 });
  assert.equal(deltaRes.status, 'ACTIVATED');
  assert.equal(deltaRes.mode, 'DELTA');
  assert.deepEqual(fetchedBlobs, ['delta_2']);
  assert.equal(stored?.generation, 2);
  assert.equal(stored?.count, 2);

  // 5. ST18: permission scope invalidated mid-download aborts before CAS activation!
  stored = null;
  const revokingTransport: IncrementalArchiveTransport = {
    ...transport,
    blob: async (_a, _p, fileId) => {
      active = false; // Permission revoked mid-download!
      return blobs.get(fileId)!;
    },
  };
  await assert.rejects(
    syncQcArchiveIncremental(access, cache, revokingTransport, { force: true }),
    /ARCHIVE_ACCESS_CHANGED/,
  );
  assert.equal(stored, null);
});
