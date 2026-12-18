import { gunzipSync, gzipSync } from 'node:zlib';
import {
  QC_ARCHIVE_MAPPING,
  QC_ARCHIVE_SCHEMA,
  canonicalJson,
  partitionForRecord,
  sha256Bytes,
  validSourceRevision,
  verifyQcRecord,
  type InventoryStatus,
  type QcSpikeRecord,
} from './contract.js';

export const MAX_COMPRESSED_SHARD = 4 * 1024 * 1024;
export const MAX_UNCOMPRESSED_SHARD = 32 * 1024 * 1024;
export const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
export const MAX_RECORDS = 100_000;
export const MAX_TOTAL_BYTES = 128 * 1024 * 1024;
export const TARGET_SHARD_UNCOMPRESSED_BYTES = 2 * 1024 * 1024;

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

export interface RevisionShardDescriptor {
  fileId: string;
  partition: string;
  compressedBytes: number;
  uncompressedBytes: number;
  count: number;
  sha256: string;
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
  /** Previous verified generations retained for rollback/compaction safety. */
  retainedManifests: Array<{ generation: number; fileId: string; sha256: string }>;
}

export interface ArchivePointer {
  appId: string;
  permissionScope: string;
  generation: number;
  manifestFileId: string;
  manifestHash: string;
  format: 'snapshot-v1' | 'archive-v2';
  complete: boolean;
  publishedAt: string;
  fence: number;
}

const HASH_RE = /^[0-9a-f]{64}$/;
const FILE_ID_RE = /^[A-Za-z0-9_-]{1,200}$/;
const PARTITION_RE = /^(?:undated|\d{4}-(?:0[1-9]|1[0-2]))$/;

export function gzipCanonical(value: unknown): { compressed: Uint8Array; uncompressedBytes: number; sha256: string } {
  const json = canonicalJson(value);
  const raw = Buffer.from(json, 'utf8');
  const compressed = new Uint8Array(gzipSync(raw, { level: 6 }));
  if (raw.byteLength > MAX_UNCOMPRESSED_SHARD) throw new Error('ARCHIVE_SHARD_UNCOMPRESSED_TOO_LARGE');
  if (compressed.byteLength > MAX_COMPRESSED_SHARD) throw new Error('ARCHIVE_SHARD_COMPRESSED_TOO_LARGE');
  return {
    compressed,
    uncompressedBytes: raw.byteLength,
    sha256: sha256Bytes(compressed),
  };
}

export function gunzipVerifiedJson<T = unknown>(
  bytes: Uint8Array,
  expectedCompressedBytes: number,
  expectedUncompressedBytes: number,
  expectedSha256: string,
): T {
  if (bytes.byteLength !== expectedCompressedBytes || bytes.byteLength > MAX_COMPRESSED_SHARD) {
    throw new Error('ARCHIVE_SHARD_HASH');
  }
  if (!HASH_RE.test(expectedSha256) || sha256Bytes(bytes) !== expectedSha256) {
    throw new Error('ARCHIVE_SHARD_HASH');
  }
  if (!Number.isSafeInteger(expectedUncompressedBytes) || expectedUncompressedBytes < 2 || expectedUncompressedBytes > MAX_UNCOMPRESSED_SHARD) {
    throw new Error('ARCHIVE_SHARD_SIZE');
  }
  const inflated = gunzipSync(bytes, { maxOutputLength: expectedUncompressedBytes });
  if (inflated.byteLength !== expectedUncompressedBytes) {
    throw new Error('ARCHIVE_SHARD_SIZE');
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(inflated)) as T;
}

export function computeInventorySummary(records: readonly QcSpikeRecord[]): {
  inventoryCounters: Record<InventoryStatus, number>;
  unresolvedErrors: number;
  coverage: { earliestDate: string | null; latestDate: string | null; partitions: string[] };
} {
  const inventoryCounters: Record<InventoryStatus, number> = {
    ELIGIBLE: 0,
    INELIGIBLE: 0,
    NO_SPIKE: 0,
    UNSUPPORTED_SOP: 0,
    MISSING_DETAIL: 0,
    ERROR: 0,
    DELETED: 0,
  };
  let earliestDate: string | null = null;
  let latestDate: string | null = null;
  const partitions = new Set<string>();
  for (const r of records) {
    inventoryCounters[r.inventory]++;
    const p = partitionForRecord(r) ?? 'undated';
    partitions.add(p);
    const d = r.run.analysisDate;
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
      if (!earliestDate || d < earliestDate) earliestDate = d;
      if (!latestDate || d > latestDate) latestDate = d;
    }
  }
  const unresolvedErrors = inventoryCounters.ERROR + inventoryCounters.MISSING_DETAIL + inventoryCounters.UNSUPPORTED_SOP;
  return {
    inventoryCounters,
    unresolvedErrors,
    coverage: { earliestDate, latestDate, partitions: [...partitions].sort() },
  };
}

/** Split records by month/undated partition and target shard byte cap. */
export function partitionRecordsForShards(
  records: readonly QcSpikeRecord[],
  targetUncompressedBytes = TARGET_SHARD_UNCOMPRESSED_BYTES,
): Array<{ partition: string; part: number; records: QcSpikeRecord[] }> {
  const byPartition = new Map<string, QcSpikeRecord[]>();
  const sorted = [...records].sort((a, b) => a.run.id.localeCompare(b.run.id));
  for (const record of sorted) {
    const partKey = partitionForRecord(record) ?? 'undated';
    const list = byPartition.get(partKey) ?? [];
    list.push(record);
    byPartition.set(partKey, list);
  }
  const chunks: Array<{ partition: string; part: number; records: QcSpikeRecord[] }> = [];
  for (const [partition, list] of [...byPartition.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    let part = 1;
    let current: QcSpikeRecord[] = [];
    let currentBytes = 2;
    for (const record of list) {
      const size = Buffer.byteLength(canonicalJson(record), 'utf8') + 1;
      if (current.length > 0 && currentBytes + size > targetUncompressedBytes) {
        chunks.push({ partition, part: part++, records: current });
        current = [];
        currentBytes = 2;
      }
      current.push(record);
      currentBytes += size;
    }
    if (current.length > 0) chunks.push({ partition, part, records: current });
  }
  return chunks;
}

/** Collect every blob fileId referenced by a manifest (for ACL membership + orphan protection). */
export function manifestReferencedFileIds(manifest: SnapshotManifest | ArchiveManifestV2): Set<string> {
  const ids = new Set<string>();
  for (const s of manifest.shards) ids.add(s.fileId);
  if (manifest.format === 'archive-v2') {
    for (const d of manifest.deltaSegments) ids.add(d.fileId);
    for (const r of manifest.revisionShards) ids.add(r.fileId);
    for (const prev of manifest.retainedManifests) ids.add(prev.fileId);
    if (manifest.previousManifestFileId) ids.add(manifest.previousManifestFileId);
  }
  return ids;
}

export function verifyManifestBytes(
  bytes: Uint8Array,
  expectedHash: string,
  expectedAppId: string,
  expectedScope: string,
): SnapshotManifest | ArchiveManifestV2 {
  if (bytes.byteLength > MAX_MANIFEST_BYTES || !HASH_RE.test(expectedHash) || sha256Bytes(bytes) !== expectedHash) {
    throw new Error('ARCHIVE_MANIFEST_HASH');
  }
  const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as Record<string, unknown>;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  if (raw['schemaVersion'] !== QC_ARCHIVE_SCHEMA || raw['mappingVersion'] !== QC_ARCHIVE_MAPPING
    || raw['appId'] !== expectedAppId || raw['permissionScope'] !== expectedScope
    || !validSourceRevision(raw['createdAt']) || typeof raw['complete'] !== 'boolean') {
    throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  }
  const gen = raw['generation'];
  const prev = raw['previousGeneration'];
  if (typeof gen !== 'number' || !Number.isSafeInteger(gen) || gen < 1) throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  if (prev === null ? gen !== 1 : (typeof prev !== 'number' || !Number.isSafeInteger(prev) || prev !== gen - 1)) {
    throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  }
  if (!Array.isArray(raw['shards'])) throw new Error('ARCHIVE_MANIFEST_SCHEMA');
  const ids = new Set<string>();
  let totalUncompressed = 0;
  let shardCount = 0;
  for (const s of raw['shards'] as SnapshotShard[]) {
    if (!s || typeof s !== 'object' || !FILE_ID_RE.test(s.fileId) || ids.has(s.fileId)
      || !PARTITION_RE.test(s.partition)
      || !Number.isSafeInteger(s.compressedBytes) || s.compressedBytes < 1 || s.compressedBytes > MAX_COMPRESSED_SHARD
      || !Number.isSafeInteger(s.uncompressedBytes) || s.uncompressedBytes < 2 || s.uncompressedBytes > MAX_UNCOMPRESSED_SHARD
      || !Number.isSafeInteger(s.count) || s.count < 1 || s.count > MAX_RECORDS
      || !HASH_RE.test(s.sha256)) {
      throw new Error('ARCHIVE_SHARD_DESCRIPTOR');
    }
    ids.add(s.fileId);
    shardCount += s.count;
    totalUncompressed += s.uncompressedBytes;
    if (totalUncompressed > MAX_TOTAL_BYTES) throw new Error('ARCHIVE_GENERATION_TOO_LARGE');
  }
  if (raw['format'] === 'snapshot-v1') {
    if (raw['count'] !== shardCount) throw new Error('ARCHIVE_MANIFEST_COUNT');
    return raw as unknown as SnapshotManifest;
  }
  if (raw['format'] === 'archive-v2') {
    if (!Array.isArray(raw['deltaSegments']) || !Array.isArray(raw['revisionShards']) || !Array.isArray(raw['retainedManifests'])) {
      throw new Error('ARCHIVE_MANIFEST_SCHEMA');
    }
    for (const d of raw['deltaSegments'] as DeltaSegmentDescriptor[]) {
      if (!d || !FILE_ID_RE.test(d.fileId) || ids.has(d.fileId) || !HASH_RE.test(d.sha256)
        || !Number.isSafeInteger(d.compressedBytes) || d.compressedBytes < 1 || d.compressedBytes > MAX_COMPRESSED_SHARD
        || !Number.isSafeInteger(d.uncompressedBytes) || d.uncompressedBytes < 2 || d.uncompressedBytes > MAX_UNCOMPRESSED_SHARD
        || !Number.isSafeInteger(d.count) || d.count < 1) {
        throw new Error('ARCHIVE_DELTA_DESCRIPTOR');
      }
      ids.add(d.fileId);
    }
    for (const r of raw['revisionShards'] as RevisionShardDescriptor[]) {
      if (!r || !FILE_ID_RE.test(r.fileId) || ids.has(r.fileId) || !HASH_RE.test(r.sha256)
        || !PARTITION_RE.test(r.partition)
        || !Number.isSafeInteger(r.compressedBytes) || r.compressedBytes < 1 || r.compressedBytes > MAX_COMPRESSED_SHARD
        || !Number.isSafeInteger(r.uncompressedBytes) || r.uncompressedBytes < 2 || r.uncompressedBytes > MAX_UNCOMPRESSED_SHARD
        || !Number.isSafeInteger(r.count) || r.count < 1) {
        throw new Error('ARCHIVE_REVISION_DESCRIPTOR');
      }
      ids.add(r.fileId);
    }
    return raw as unknown as ArchiveManifestV2;
  }
  throw new Error('ARCHIVE_MANIFEST_SCHEMA');
}

/** Apply verified delta change entries onto a record map (full replacement or hard-delete removal). */
export function applyDeltaEntries(
  baseRecords: ReadonlyMap<string, QcSpikeRecord>,
  entries: readonly DeltaChangeEntry[],
  expectedAppId: string,
): Map<string, QcSpikeRecord> {
  const next = new Map(baseRecords);
  for (const entry of entries) {
    const verified = verifyQcRecord(entry.record, expectedAppId);
    if (verified.run.id !== entry.requestId) throw new Error('ARCHIVE_DELTA_IDENTITY_MISMATCH');
    if (entry.operation === 'DELETE') {
      next.delete(entry.requestId);
    } else if (entry.operation === 'REPLACE') {
      next.set(entry.requestId, verified);
    } else {
      throw new Error('ARCHIVE_DELTA_INVALID_OP');
    }
  }
  return next;
}
