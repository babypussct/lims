import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { projectQcSpike } from './qc-spike-projector';
import { archiveByteHash, loadSnapshotGeneration, verifySnapshotManifest, type SnapshotManifest } from './qc-spike-manifest';
import { QC_ARCHIVE_SCHEMA, QC_ARCHIVE_MAPPING } from './qc-spike-record';

const scope = { appId: 'fixture', uid: 'test-user', permissionScope: 'qc' };
const stamp = '2026-12-17T10:00:00Z';
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
async function fixture() {
  const record = await projectQcSpike(scope.appId, { id: 'r1', sopId: 'SOP-01', sopName: 'fixture',
    status: 'completed', analysisDate: '2026-12-17' }, { kind: 'MISSING' }, stamp);
  const json = encode([record]);
  const compressed = new Uint8Array(gzipSync(json));
  const manifest: SnapshotManifest = { schemaVersion: QC_ARCHIVE_SCHEMA, mappingVersion: QC_ARCHIVE_MAPPING,
    format: 'snapshot-v1', appId: scope.appId, permissionScope: scope.permissionScope, generation: 1,
    previousGeneration: null, createdAt: stamp, complete: false, count: 1, shards: [{ fileId: 'blob1',
      partition: '2026-12', compressedBytes: compressed.length, uncompressedBytes: json.length, count: 1,
      sha256: await archiveByteHash(compressed) }] };
  return { record, compressed, manifest };
}
async function load(m: SnapshotManifest, compressed: Uint8Array<ArrayBuffer>) {
  const bytes = encode(m);
  return loadSnapshotGeneration(bytes, await archiveByteHash(bytes), scope, async () => compressed);
}

test('checks exact manifest and gzip bytes before returning a partial snapshot', async () => {
  const { record, compressed, manifest } = await fixture();
  const generation = await load(manifest, compressed);
  assert.equal(generation.complete, false);
  assert.deepEqual(generation.records, [JSON.parse(JSON.stringify(record))]);
  assert.equal(generation.count, 1);
  await assert.rejects(verifySnapshotManifest(encode(manifest), 'a'.repeat(64), scope), /ARCHIVE_MANIFEST_HASH/);
  const wrong = compressed.slice(); wrong[0] ^= 1;
  await assert.rejects(load(manifest, wrong), /ARCHIVE_SHARD_HASH/);
});

test('rejects mismatched scope, duplicate file, generation and count', async () => {
  const { compressed, manifest } = await fixture();
  await assert.rejects(load({ ...manifest, permissionScope: 'other' }, compressed), /ARCHIVE_MANIFEST_SCHEMA/);
  await assert.rejects(load({ ...manifest, generation: 2 }, compressed), /ARCHIVE_MANIFEST_SCHEMA/);
  await assert.rejects(load({ ...manifest, count: 2 }, compressed), /ARCHIVE_MANIFEST_COUNT/);
  await assert.rejects(load({ ...manifest, count: 2, shards: [manifest.shards[0], manifest.shards[0]] }, compressed), /ARCHIVE_SHARD_DESCRIPTOR/);
});

test('rejects incorrect gzip expansion size, counts, partition and duplicate runs across shards', async () => {
  const { compressed, manifest } = await fixture();
  const shard = manifest.shards[0];
  await assert.rejects(load({ ...manifest, shards: [{ ...shard, uncompressedBytes: shard.uncompressedBytes - 1 }] }, compressed), /ARCHIVE_SHARD_SIZE/);
  await assert.rejects(load({ ...manifest, count: 2, shards: [{ ...shard, count: 2 }] }, compressed), /ARCHIVE_SHARD_COUNT/);
  await assert.rejects(load({ ...manifest, shards: [{ ...shard, partition: '2026-11' }] }, compressed), /ARCHIVE_SHARD_PARTITION/);
  await assert.rejects(load({ ...manifest, count: 2, shards: [shard, { ...shard, fileId: 'blob2' }] }, compressed), /DUPLICATE_ARCHIVE_RUN/);
});
