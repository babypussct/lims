import { QC_ARCHIVE_MAPPING, QC_ARCHIVE_SCHEMA, validSourceRevision, verifyQcRecord } from './qc-spike-record';
import { verifyGeneration, scopeKey, type ArchiveGeneration, type ArchiveScope } from './qc-spike-repository';
import type { InventoryStatus, QcSpikeRecord } from './qc-spike-record';
import { isQcAnalysisDate } from '../models/qc.models';

export const MAX_COMPRESSED_SHARD = 4 * 1024 * 1024;
export const MAX_UNCOMPRESSED_SHARD = 32 * 1024 * 1024;
const MAX_MANIFEST = 2 * 1024 * 1024;
const MAX_RECORDS = 100_000;
const MAX_TOTAL_BYTES = 128 * 1024 * 1024;

export interface SnapshotShard {
  fileId: string;
  partition: string;
  compressedBytes: number;
  uncompressedBytes: number;
  count: number;
  sha256: string;
}

export interface DeltaChangeEntry {
  eventId: string;
  requestId: string;
  ordinal: number;
  operation: 'REPLACE' | 'DELETE';
  previousRevision: string | null;
  qcRevision: string | null;
  oldPartition: string | null;
  newPartition: string | null;
  occurredAt: string;
  record: QcSpikeRecord;
}

export interface DeltaSegmentDescriptor {
  fileId: string;
  segmentId: string;
  baseGeneration: number;
  targetGeneration: number;
  compressedBytes: number;
  uncompressedBytes: number;
  count: number;
  sha256: string;
  eventIds: string[];
}

export interface RevisionShardDescriptor {
  fileId: string;
  partition: string;
  compressedBytes: number;
  uncompressedBytes: number;
  count: number;
  sha256: string;
}

export interface RevisionEntry {
  eventId: string;
  requestId: string;
  ordinal: number;
  operation: 'REPLACE' | 'DELETE';
  previousRevision: string | null;
  qcRevision: string | null;
  occurredAt: string;
  sourceRevision: string | null;
  inventory: InventoryStatus;
  record: QcSpikeRecord;
}

export interface SnapshotManifest {
  schemaVersion: typeof QC_ARCHIVE_SCHEMA;
  mappingVersion: typeof QC_ARCHIVE_MAPPING;
  format: 'snapshot-v1';
  appId: string;
  permissionScope: string;
  generation: number;
  previousGeneration: number | null;
  createdAt: string;
  complete: boolean;
  count: number;
  shards: SnapshotShard[];
}

export interface ArchiveManifestV2 {
  schemaVersion: typeof QC_ARCHIVE_SCHEMA;
  mappingVersion: typeof QC_ARCHIVE_MAPPING;
  format: 'archive-v2';
  appId: string;
  permissionScope: string;
  generation: number;
  previousGeneration: number | null;
  previousManifestFileId: string | null;
  createdAt: string;
  complete: boolean;
  count: number;
  coverage: {
    earliestDate: string | null;
    latestDate: string | null;
    partitions: string[];
  };
  inventoryCounters: Record<InventoryStatus, number>;
  unresolvedErrors: number;
  outboxWatermark: {
    lastEventId: string | null;
    ackedEventIds: string[];
  };
  shards: SnapshotShard[];
  deltaSegments: DeltaSegmentDescriptor[];
  revisionShards: RevisionShardDescriptor[];
  retainedManifests: { generation: number; fileId: string; sha256: string }[];
}

export type VerifiedArchiveManifest = SnapshotManifest | ArchiveManifestV2;

const hashPattern = /^[0-9a-f]{64}$/;
const fileIdPattern = /^[A-Za-z0-9_-]{1,200}$/;
const partitionPattern = /^(?:undated|\d{4}-(?:0[1-9]|1[0-2]))$/;
const integer = (n: unknown, max: number) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max;
const keys = (v: unknown, allowed: string): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === allowed.split(' ').length && Object.keys(v).every(k => allowed.split(' ').includes(k));
const decode = (bytes: Uint8Array<ArrayBuffer>) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));

export async function archiveByteHash(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
}

function validateShards(shards: unknown, seenIds: Set<string>): { count: number; totalBytes: number } {
  if (!Array.isArray(shards) || shards.length > 10000) throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  let count = 0;
  let totalBytes = 0;
  for (const s of shards as SnapshotShard[]) {
    if (!keys(s, 'fileId partition compressedBytes uncompressedBytes count sha256')
      || typeof s.fileId !== 'string' || !fileIdPattern.test(s.fileId) || seenIds.has(s.fileId)
      || typeof s.partition !== 'string' || !partitionPattern.test(s.partition)
      || !integer(s.compressedBytes, MAX_COMPRESSED_SHARD) || s.compressedBytes < 1
      || !integer(s.uncompressedBytes, MAX_UNCOMPRESSED_SHARD) || s.uncompressedBytes < 2
      || !integer(s.count, MAX_RECORDS) || s.count < 1 || typeof s.sha256 !== 'string' || !hashPattern.test(s.sha256)) {
      throw new Error('ARCHIVE_SHARD_DESCRIPTOR');
    }
    seenIds.add(s.fileId);
    count += s.count;
    totalBytes += s.uncompressedBytes;
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error('ARCHIVE_GENERATION_TOO_LARGE');
  }
  return { count, totalBytes };
}

/** expectedHash must come from the authenticated server pointer, not the downloaded manifest. */
export async function verifySnapshotManifest(bytes: Uint8Array<ArrayBuffer>, expectedHash: string, scope: ArchiveScope): Promise<SnapshotManifest> {
  scopeKey(scope);
  if (bytes.byteLength > MAX_MANIFEST || !hashPattern.test(expectedHash) || await archiveByteHash(bytes) !== expectedHash) {
    throw new Error('ARCHIVE_MANIFEST_HASH');
  }
  const value: unknown = decode(bytes);
  if (!keys(value, 'schemaVersion mappingVersion format appId permissionScope generation previousGeneration createdAt complete count shards')) {
    throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  }
  const m = value as unknown as SnapshotManifest;
  if (m.schemaVersion !== QC_ARCHIVE_SCHEMA || m.mappingVersion !== QC_ARCHIVE_MAPPING || m.format !== 'snapshot-v1'
    || m.appId !== scope.appId || m.permissionScope !== scope.permissionScope
    || !integer(m.generation, Number.MAX_SAFE_INTEGER) || m.generation < 1
    || (m.previousGeneration === null ? m.generation !== 1 : !integer(m.previousGeneration, Number.MAX_SAFE_INTEGER) || m.previousGeneration !== m.generation - 1)
    || !validSourceRevision(m.createdAt) || typeof m.complete !== 'boolean' || !integer(m.count, MAX_RECORDS)) {
    throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  }
  const { count } = validateShards(m.shards, new Set<string>());
  if (count !== m.count) throw new Error('ARCHIVE_MANIFEST_COUNT');
  return m;
}

/** Supports both snapshot-v1 and archive-v2 (snapshot + immutable delta segments + revision archive). */
export async function verifyArchiveManifest(bytes: Uint8Array<ArrayBuffer>, expectedHash: string, scope: ArchiveScope): Promise<VerifiedArchiveManifest> {
  scopeKey(scope);
  if (bytes.byteLength > MAX_MANIFEST || !hashPattern.test(expectedHash) || await archiveByteHash(bytes) !== expectedHash) {
    throw new Error('ARCHIVE_MANIFEST_HASH');
  }
  const value: unknown = decode(bytes);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  const format = (value as Record<string, unknown>)['format'];
  if (format === 'snapshot-v1') return verifySnapshotManifest(bytes, expectedHash, scope);
  if (format !== 'archive-v2') throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  if (!keys(value, 'schemaVersion mappingVersion format appId permissionScope generation previousGeneration previousManifestFileId createdAt complete count coverage inventoryCounters unresolvedErrors outboxWatermark shards deltaSegments revisionShards retainedManifests')) {
    throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  }
  const m = value as unknown as ArchiveManifestV2;
  if (m.schemaVersion !== QC_ARCHIVE_SCHEMA || m.mappingVersion !== QC_ARCHIVE_MAPPING
    || m.appId !== scope.appId || m.permissionScope !== scope.permissionScope
    || !integer(m.generation, Number.MAX_SAFE_INTEGER) || m.generation < 1
    || (m.previousGeneration === null ? m.generation !== 1 : !integer(m.previousGeneration, Number.MAX_SAFE_INTEGER) || m.previousGeneration !== m.generation - 1)
    || !validSourceRevision(m.createdAt) || typeof m.complete !== 'boolean' || !integer(m.count, MAX_RECORDS)) {
    throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  }
  const seen = new Set<string>();
  validateShards(m.shards, seen);
  if (!Array.isArray(m.deltaSegments) || !Array.isArray(m.revisionShards) || !Array.isArray(m.retainedManifests)) {
    throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  }
  for (const d of m.deltaSegments) {
    if (!d || typeof d !== 'object' || !fileIdPattern.test(d.fileId) || seen.has(d.fileId)
      || !integer(d.compressedBytes, MAX_COMPRESSED_SHARD) || d.compressedBytes < 1
      || !integer(d.uncompressedBytes, MAX_UNCOMPRESSED_SHARD) || d.uncompressedBytes < 2
      || !integer(d.count, MAX_RECORDS) || d.count < 1 || !hashPattern.test(d.sha256)) {
      throw new Error('ARCHIVE_DELTA_DESCRIPTOR');
    }
    seen.add(d.fileId);
  }
  return m;
}

export async function inflateArchiveBytes(bytes: Uint8Array<ArrayBuffer>, expectedSize: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const output = new Uint8Array(expectedSize);
  let offset = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > expectedSize) throw new Error('ARCHIVE_SHARD_SIZE');
      output.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== expectedSize) throw new Error('ARCHIVE_SHARD_SIZE');
    return output;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Fetch only entries in the verified manifest. The actual API must enforce this independently. */
export async function loadSnapshotGeneration(
  manifestBytes: Uint8Array<ArrayBuffer>,
  expectedHash: string,
  scope: ArchiveScope,
  fetchShard: (shard: Readonly<SnapshotShard>) => Promise<Uint8Array<ArrayBuffer>>,
): Promise<ArchiveGeneration> {
  const m = await verifySnapshotManifest(manifestBytes, expectedHash, scope);
  const records: QcSpikeRecord[] = [];
  for (const shard of m.shards) {
    const bytes = await fetchShard(Object.freeze({ ...shard }));
    if (bytes.byteLength !== shard.compressedBytes || await archiveByteHash(bytes) !== shard.sha256) {
      throw new Error('ARCHIVE_SHARD_HASH');
    }
    const payload: unknown = decode(await inflateArchiveBytes(bytes, shard.uncompressedBytes));
    if (!Array.isArray(payload) || payload.length !== shard.count) throw new Error('ARCHIVE_SHARD_COUNT');
    const verified = await verifyGeneration(scope, {
      generation: m.generation, manifestHash: expectedHash, complete: m.complete, count: payload.length, records: payload,
    });
    for (const record of verified.records) {
      const date = record.run.analysisDate;
      const partition = date && isQcAnalysisDate(date) ? date.slice(0, 7) : 'undated';
      if (partition !== shard.partition) throw new Error('ARCHIVE_SHARD_PARTITION');
      records.push(record);
    }
  }
  return verifyGeneration(scope, { generation: m.generation, manifestHash: expectedHash, complete: m.complete, count: m.count, records });
}

/**
 * Load either a cold archive generation (snapshot shards + delta segments) OR
 * an incremental update applying ONLY delta segments strictly after `baseGeneration`.
 */
export async function loadArchiveGeneration(
  manifestBytes: Uint8Array<ArrayBuffer>,
  expectedHash: string,
  scope: ArchiveScope,
  fetchBlob: (fileId: string, expectedBytes: number, expectedHash: string) => Promise<Uint8Array<ArrayBuffer>>,
  current: ArchiveGeneration | null = null,
): Promise<{ generation: ArchiveGeneration; mode: 'SNAPSHOT' | 'DELTA'; manifest: VerifiedArchiveManifest }> {
  const m = await verifyArchiveManifest(manifestBytes, expectedHash, scope);
  if (m.format === 'snapshot-v1') {
    const gen = await loadSnapshotGeneration(manifestBytes, expectedHash, scope, shard =>
      fetchBlob(shard.fileId, shard.compressedBytes, shard.sha256));
    return { generation: gen, mode: 'SNAPSHOT', manifest: m };
  }

  // Check whether incremental delta application from `current` is strictly contiguous.
  const canApplyDelta = Boolean(current) && m.deltaSegments.length > 0 && (() => {
    const relevant = m.deltaSegments.filter(seg => seg.targetGeneration > current!.generation);
    if (!relevant.length) return false;
    let expectedBase = current!.generation;
    for (const seg of relevant) {
      if (seg.baseGeneration !== expectedBase) return false;
      expectedBase = seg.targetGeneration;
    }
    return expectedBase === m.generation;
  })();

  const recordMap = new Map<string, QcSpikeRecord>();
  let deltasToFetch: DeltaSegmentDescriptor[];

  if (canApplyDelta && current) {
    for (const rec of current.records) recordMap.set(rec.run.id, rec);
    deltasToFetch = m.deltaSegments.filter(seg => seg.targetGeneration > current.generation);
  } else {
    for (const shard of m.shards) {
      const bytes = await fetchBlob(shard.fileId, shard.compressedBytes, shard.sha256);
      if (bytes.byteLength !== shard.compressedBytes || await archiveByteHash(bytes) !== shard.sha256) {
        throw new Error('ARCHIVE_SHARD_HASH');
      }
      const payload: unknown = decode(await inflateArchiveBytes(bytes, shard.uncompressedBytes));
      if (!Array.isArray(payload) || payload.length !== shard.count) throw new Error('ARCHIVE_SHARD_COUNT');
      for (const item of payload) {
        const record = await verifyQcRecord(item, scope.appId);
        const date = record.run.analysisDate;
        const partition = date && isQcAnalysisDate(date) ? date.slice(0, 7) : 'undated';
        if (partition !== shard.partition) throw new Error('ARCHIVE_SHARD_PARTITION');
        recordMap.set(record.run.id, record);
      }
    }
    deltasToFetch = m.deltaSegments;
  }

  for (const seg of deltasToFetch) {
    const bytes = await fetchBlob(seg.fileId, seg.compressedBytes, seg.sha256);
    if (bytes.byteLength !== seg.compressedBytes || await archiveByteHash(bytes) !== seg.sha256) {
      throw new Error('ARCHIVE_SHARD_HASH');
    }
    const payload: unknown = decode(await inflateArchiveBytes(bytes, seg.uncompressedBytes));
    if (!Array.isArray(payload) || payload.length !== seg.count) throw new Error('ARCHIVE_SHARD_COUNT');
    for (const entry of payload as DeltaChangeEntry[]) {
      const record = await verifyQcRecord(entry.record, scope.appId);
      if (record.run.id !== entry.requestId) throw new Error('ARCHIVE_DELTA_IDENTITY_MISMATCH');
      if (entry.operation === 'DELETE') recordMap.delete(entry.requestId);
      else if (entry.operation === 'REPLACE') recordMap.set(entry.requestId, record);
      else throw new Error('ARCHIVE_DELTA_INVALID_OP');
    }
  }

  const records = [...recordMap.values()];
  const generation = await verifyGeneration(scope, {
    generation: m.generation,
    manifestHash: expectedHash,
    complete: m.complete,
    count: m.count,
    records,
  });
  return { generation, mode: canApplyDelta ? 'DELTA' : 'SNAPSHOT', manifest: m };
}
