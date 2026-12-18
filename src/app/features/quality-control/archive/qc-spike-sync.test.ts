import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { syncQcArchive, type ArchivePointer, type ArchiveTransport, type ArchiveCache } from './qc-spike-sync';
import { archiveByteHash, type SnapshotManifest } from './qc-spike-manifest';
import { QC_ARCHIVE_SCHEMA, QC_ARCHIVE_MAPPING } from './qc-spike-record';
import { projectQcSpike } from './qc-spike-projector';
import { requireCurrent, type ArchiveGeneration } from './qc-spike-repository';

const scope = { appId: 'fixture', uid: 'u1', permissionScope: 'qc' };
const stamp = '2026-12-17T10:00:00Z';
const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

async function fixture(generation = 2) {
  let active = true;
  const access = { scope: { ...scope }, isCurrent: () => active };
  const record = await projectQcSpike(scope.appId, { id: 'r1', sopId: 'SOP-01', sopName: 'fixture',
    status: 'completed', analysisDate: '2026-12-17' }, { kind: 'MISSING' }, stamp);
  const payload = encode([record]);
  const compressed = new Uint8Array(gzipSync(payload));
  const manifest: SnapshotManifest = { schemaVersion: QC_ARCHIVE_SCHEMA, mappingVersion: QC_ARCHIVE_MAPPING,
    format: 'snapshot-v1', appId: scope.appId, permissionScope: scope.permissionScope,
    generation, previousGeneration: generation === 1 ? null : generation - 1, createdAt: stamp, complete: false,
    count: 1, shards: [{ fileId: 'blob1', partition: '2026-12', compressedBytes: compressed.length,
      uncompressedBytes: payload.length, count: 1, sha256: await archiveByteHash(compressed) }] };
  const bytes = encode(manifest);
  const pointer: ArchivePointer = { appId: scope.appId, permissionScope: scope.permissionScope,
    generation, manifestFileId: 'manifest1', manifestHash: await archiveByteHash(bytes) };
  const calls = { pointer: 0, manifest: 0, shard: 0, activate: 0 };
  let stored: ArchiveGeneration | null = null;
  const cache: ArchiveCache = {
    read: async a => { requireCurrent(a); return stored; },
    activate: async (a, candidate, expected) => {
      requireCurrent(a); calls.activate++;
      if ((stored?.generation ?? null) !== expected) throw new Error('ARCHIVE_GENERATION_CONFLICT');
      stored = candidate;
    },
  };
  const transport: ArchiveTransport = {
    pointer: async () => { calls.pointer++; return { ...pointer }; },
    manifest: async () => { calls.manifest++; return bytes; },
    shard: async (_a, _p, s) => { calls.shard++; assert.equal(s.fileId, 'blob1'); return compressed; },
  };
  return { access, cache, transport, pointer, calls, compressed, stored: () => stored,
    seed: (g: ArchiveGeneration) => { stored = g; }, revoke: () => { active = false; } };
}

test('cold start loads only verified manifest membership; current pointer skips downloads', async () => {
  const f = await fixture();
  assert.deepEqual(await syncQcArchive(f.access, f.cache, f.transport), { status: 'ACTIVATED', generation: 2, complete: false });
  assert.equal(f.stored()?.count, 1);
  assert.deepEqual(await syncQcArchive(f.access, f.cache, f.transport), { status: 'CURRENT', generation: 2, complete: false });
  assert.deepEqual(f.calls, { pointer: 3, manifest: 1, shard: 1, activate: 1 });
});

test('rejects pointer rollback, same generation hash conflict and wrong permission scope', async () => {
  const f = await fixture();
  await syncQcArchive(f.access, f.cache, f.transport);
  f.pointer.generation = 1;
  await assert.rejects(syncQcArchive(f.access, f.cache, f.transport), /ARCHIVE_POINTER_ROLLBACK/);
  f.pointer.generation = 2; f.pointer.manifestHash = 'a'.repeat(64);
  await assert.rejects(syncQcArchive(f.access, f.cache, f.transport), /ARCHIVE_POINTER_CONFLICT/);
  f.pointer.permissionScope = 'other';
  await assert.rejects(syncQcArchive(f.access, f.cache, f.transport), /INVALID_ARCHIVE_POINTER/);
  assert.equal(f.calls.manifest, 1);
});

test('pointer generation mismatch fails before shard access', async () => {
  const f = await fixture();
  f.pointer.generation++;
  await assert.rejects(syncQcArchive(f.access, f.cache, f.transport), /ARCHIVE_POINTER_GENERATION_MISMATCH/);
  assert.equal(f.calls.shard, 0);
  assert.equal(f.stored(), null);
});

test('corrupt download and a changed pointer keep the previous generation intact', async () => {
  const f = await fixture();
  const old = { generation: 1, count: 0, records: [], manifestHash: 'a'.repeat(64), complete: true };
  f.seed(old);
  const original = f.transport.shard;
  f.transport.shard = async () => { const bad = f.compressed.slice(); bad[0] ^= 1; return bad; };
  await assert.rejects(syncQcArchive(f.access, f.cache, f.transport), /ARCHIVE_SHARD_HASH/);
  assert.equal(f.stored(), old);
  f.transport.shard = async (...args) => { const b = await original(...args); f.pointer.generation++; return b; };
  await assert.rejects(syncQcArchive(f.access, f.cache, f.transport), /ARCHIVE_POINTER_CHANGED/);
  assert.equal(f.stored(), old);
  assert.equal(f.calls.activate, 0);
});

test('revocation and scope mutation during awaited operations prevent activation', async () => {
  for (const revoke of [true, false]) {
    const f = await fixture();
    const original = f.transport.shard;
    f.transport.shard = async (...args) => {
      const b = await original(...args);
      if (revoke) f.revoke(); else f.access.scope.uid = 'u2';
      return b;
    };
    await assert.rejects(syncQcArchive(f.access, f.cache, f.transport), /ARCHIVE_ACCESS_CHANGED/);
    assert.equal(f.calls.activate, 0);
  }
});

test('concurrent newer cache activation cannot be overwritten by a stale sync', async () => {
  const f = await fixture();
  const newer = { generation: 3, count: 0, records: [], manifestHash: 'b'.repeat(64), complete: true };
  const original = f.transport.shard;
  f.transport.shard = async (...args) => { const b = await original(...args); f.seed(newer); return b; };
  await assert.rejects(syncQcArchive(f.access, f.cache, f.transport), /ARCHIVE_GENERATION_CONFLICT/);
  assert.equal(f.stored(), newer);
});
