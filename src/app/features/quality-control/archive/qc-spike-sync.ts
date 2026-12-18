import {
  loadArchiveGeneration,
  loadSnapshotGeneration,
  verifyArchiveManifest,
  verifySnapshotManifest,
  type SnapshotShard,
  type VerifiedArchiveManifest,
} from './qc-spike-manifest';
import { requireCurrent, type ArchiveAccess, type ArchiveGeneration } from './qc-spike-repository';

/** The transport must authenticate each request and enforce scope and manifest membership.
 * This module deliberately has no Firestore fallback and no credentials. */
export interface ArchivePointer {
  appId: string;
  permissionScope: string;
  generation: number;
  manifestFileId: string;
  manifestHash: string;
}

export interface ArchiveTransport {
  pointer(access: ArchiveAccess): Promise<ArchivePointer>;
  manifest(access: ArchiveAccess, pointer: Readonly<ArchivePointer>): Promise<Uint8Array<ArrayBuffer>>;
  shard(access: ArchiveAccess, pointer: Readonly<ArchivePointer>, shard: Readonly<SnapshotShard>): Promise<Uint8Array<ArrayBuffer>>;
}

export interface IncrementalArchiveTransport {
  pointer(
    access: ArchiveAccess,
    etag?: string | null,
  ): Promise<{ notModified: true; etag?: string | null } | { notModified: false; pointer: ArchivePointer; etag?: string | null }>;
  manifest(access: ArchiveAccess, pointer: Readonly<ArchivePointer>): Promise<Uint8Array<ArrayBuffer>>;
  blob(access: ArchiveAccess, pointer: Readonly<ArchivePointer>, fileId: string): Promise<Uint8Array<ArrayBuffer>>;
}

export interface ArchiveCache {
  read(access: ArchiveAccess): Promise<ArchiveGeneration | null>;
  activate(access: ArchiveAccess, candidate: ArchiveGeneration, expectedGeneration: number | null): Promise<void>;
}

export interface ArchiveSyncResult {
  status: 'CURRENT' | 'ACTIVATED';
  generation: number;
  complete: boolean;
  mode?: 'CACHE' | 'SNAPSHOT' | 'DELTA';
  etag?: string | null;
  manifest?: VerifiedArchiveManifest;
}

export const DEFAULT_ARCHIVE_TTL_MS = 5 * 60 * 1000;

function checkedPointer(p: ArchivePointer, access: ArchiveAccess): Readonly<ArchivePointer> {
  if (!p || p.appId !== access.scope.appId || p.permissionScope !== access.scope.permissionScope
    || !Number.isSafeInteger(p.generation) || p.generation < 1
    || typeof p.manifestFileId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(p.manifestFileId)
    || typeof p.manifestHash !== 'string' || !/^[a-f0-9]{64}$/.test(p.manifestHash)) {
    throw new Error('INVALID_ARCHIVE_POINTER');
  }
  return Object.freeze({ ...p });
}

/** Full snapshot cold start/refresh. A failed download leaves the previous generation
 * intact. Concurrent activation is delegated to the cache transaction CAS. */
export async function syncQcArchive(
  access: ArchiveAccess,
  cache: ArchiveCache,
  transport: ArchiveTransport,
): Promise<ArchiveSyncResult> {
  const key = requireCurrent(access);
  const check = () => { if (requireCurrent(access) !== key) throw new Error('ARCHIVE_ACCESS_CHANGED'); };
  const session: ArchiveAccess = Object.freeze({
    scope: Object.freeze({ ...access.scope }),
    isCurrent: () => { try { check(); return true; } catch { return false; } },
  });
  const current = await cache.read(session);
  check();
  const raw = await transport.pointer(session);
  check();
  const pointer = checkedPointer(raw, session);
  if (current) {
    if (pointer.generation < current.generation) throw new Error('ARCHIVE_POINTER_ROLLBACK');
    if (pointer.generation === current.generation) {
      if (pointer.manifestHash !== current.manifestHash) throw new Error('ARCHIVE_POINTER_CONFLICT');
      return { status: 'CURRENT', generation: current.generation, complete: current.complete };
    }
  }
  const bytes = (await transport.manifest(session, pointer)).slice();
  check();
  const manifest = await verifySnapshotManifest(bytes, pointer.manifestHash, session.scope);
  check();
  if (manifest.generation !== pointer.generation) throw new Error('ARCHIVE_POINTER_GENERATION_MISMATCH');
  const candidate = await loadSnapshotGeneration(bytes, pointer.manifestHash, session.scope, async shard => {
    check();
    const result = (await transport.shard(session, pointer, shard)).slice();
    check();
    return result;
  });
  check();
  const latestRaw = await transport.pointer(session);
  check();
  const latest = checkedPointer(latestRaw, session);
  if (latest.generation !== pointer.generation || latest.manifestHash !== pointer.manifestHash
    || latest.manifestFileId !== pointer.manifestFileId) throw new Error('ARCHIVE_POINTER_CHANGED');
  await cache.activate(session, candidate, current?.generation ?? null);
  check();
  return { status: 'ACTIVATED', generation: candidate.generation, complete: candidate.complete };
}

/**
 * SPK-19: Incremental archive sync supporting `snapshot-v1` and `archive-v2`
 * delta-only updates, ETag 304 conditional checks, TTL skip, and mid-flight
 * permission-scope invalidation (ST18). Never silently falls back to Firestore.
 */
export async function syncQcArchiveIncremental(
  access: ArchiveAccess,
  cache: ArchiveCache,
  transport: IncrementalArchiveTransport,
  options: {
    etag?: string | null;
    lastCheckedAtMs?: number;
    ttlMs?: number;
    force?: boolean;
    nowMs?: number;
  } = {},
): Promise<ArchiveSyncResult> {
  const key = requireCurrent(access);
  const check = () => { if (requireCurrent(access) !== key) throw new Error('ARCHIVE_ACCESS_CHANGED'); };
  const session: ArchiveAccess = Object.freeze({
    scope: Object.freeze({ ...access.scope }),
    isCurrent: () => { try { check(); return true; } catch { return false; } },
  });
  const nowMs = options.nowMs ?? Date.now();
  const ttlMs = options.ttlMs ?? DEFAULT_ARCHIVE_TTL_MS;
  const current = await cache.read(session);
  check();

  if (!options.force && current && options.lastCheckedAtMs && (nowMs - options.lastCheckedAtMs) < ttlMs) {
    return {
      status: 'CURRENT',
      generation: current.generation,
      complete: current.complete,
      mode: 'CACHE',
      etag: options.etag ?? null,
    };
  }

  const pointerRes = await transport.pointer(session, current ? options.etag : null);
  check();
  if (pointerRes.notModified) {
    if (!current) throw new Error('INVALID_ARCHIVE_POINTER');
    return {
      status: 'CURRENT',
      generation: current.generation,
      complete: current.complete,
      mode: 'CACHE',
      etag: pointerRes.etag ?? options.etag ?? null,
    };
  }

  const pointer = checkedPointer(pointerRes.pointer, session);
  if (current) {
    if (pointer.generation < current.generation) throw new Error('ARCHIVE_POINTER_ROLLBACK');
    if (pointer.generation === current.generation) {
      if (pointer.manifestHash !== current.manifestHash) throw new Error('ARCHIVE_POINTER_CONFLICT');
      return {
        status: 'CURRENT',
        generation: current.generation,
        complete: current.complete,
        mode: 'CACHE',
        etag: pointerRes.etag ?? null,
      };
    }
  }

  const manifestBytes = (await transport.manifest(session, pointer)).slice();
  check();
  const verifiedManifest = await verifyArchiveManifest(manifestBytes, pointer.manifestHash, session.scope);
  check();
  if (verifiedManifest.generation !== pointer.generation) throw new Error('ARCHIVE_POINTER_GENERATION_MISMATCH');

  const loaded = await loadArchiveGeneration(
    manifestBytes,
    pointer.manifestHash,
    session.scope,
    async fileId => {
      check();
      const blob = (await transport.blob(session, pointer, fileId)).slice();
      check();
      return blob;
    },
    current,
  );
  check();

  // Re-verify pointer didn't advance during download before CAS activation.
  const latestRes = await transport.pointer(session, null);
  check();
  if (latestRes.notModified) throw new Error('ARCHIVE_POINTER_CHANGED');
  const latest = checkedPointer(latestRes.pointer, session);
  if (latest.generation !== pointer.generation || latest.manifestHash !== pointer.manifestHash
    || latest.manifestFileId !== pointer.manifestFileId) {
    throw new Error('ARCHIVE_POINTER_CHANGED');
  }

  await cache.activate(session, loaded.generation, current?.generation ?? null);
  check();
  return {
    status: 'ACTIVATED',
    generation: loaded.generation.generation,
    complete: loaded.generation.complete,
    mode: loaded.mode,
    etag: latestRes.etag ?? pointerRes.etag ?? null,
    manifest: loaded.manifest,
  };
}
