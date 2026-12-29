import type { VercelRequest, VercelResponse } from '../vercel-types.js';
import { authorizeQcSpikeRequest, type QcSpikeAuthSession } from './auth.js';
import { sendFirestoreQuotaError } from '../firestore-quota.js';
import { gunzipVerifiedJson, MAX_COMPRESSED_SHARD, MAX_MANIFEST_BYTES, manifestReferencedFileIds, verifyManifestBytes, type ArchiveManifestV2, type RevisionEntry } from './manifest.js';
import {
  DriveQcArchiveStore,
  InMemoryQcArchiveBlobStore,
  QcArchiveStorageError,
  getQcSpikeDriveAccessToken,
  getQcSpikeDriveOAuthStatus,
  qcSpikeDriveFolderId,
  type QcArchiveBlobStore,
} from './storage.js';
import { readCurrentPointer, runArchiveCompaction, runBackfillStep, runNightlySync, runOutboxSyncCycle, runPartitionReconcile } from './worker.js';

export type QcSpikeHttpHandler = (req: VercelRequest, res: VercelResponse) => Promise<unknown>;

export interface QcSpikeApiDeps {
  authorize?: (req: VercelRequest, res: VercelResponse, options?: { requireAdmin?: boolean; allowCron?: boolean; cronOnly?: boolean }) => Promise<QcSpikeAuthSession | null>;
  getBlobStore?: (session: QcSpikeAuthSession) => Promise<QcArchiveBlobStore>;
  now?: () => number;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

const FILE_ID_RE = /^[A-Za-z0-9_-]{1,200}$/;
const PARTITION_RE = /^(?:all|undated|\d{4}-(?:0[1-9]|1[0-2]))$/;

/** In-memory per-UID/scope sliding-window rate limiter (defense-in-depth on serverless instances). */
export class ScopeRateLimiter {
  private readonly hits = new Map<string, number[]>();

  check(key: string, nowMs: number, maxRequests: number, windowMs: number): boolean {
    const cutoff = nowMs - windowMs;
    const list = (this.hits.get(key) ?? []).filter(t => t > cutoff);
    if (list.length >= maxRequests) {
      this.hits.set(key, list);
      return false;
    }
    list.push(nowMs);
    this.hits.set(key, list);
    return true;
  }
}

const defaultLimiter = new ScopeRateLimiter();

function setPrivateNoStoreHeaders(res: VercelResponse, allow: string): void {
  res.setHeader('Allow', allow);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function queryString(req: VercelRequest, key: string, maxLen = 200): string {
  const raw = req.query?.[key];
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function bodyObject(req: VercelRequest): Record<string, unknown> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) return req.body as Record<string, unknown>;
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return {};
}

async function resolveBlobStore(session: QcSpikeAuthSession, deps?: QcSpikeApiDeps): Promise<QcArchiveBlobStore> {
  if (deps?.getBlobStore) return deps.getBlobStore(session);
  const rootFolderId = qcSpikeDriveFolderId();
  const accessToken = await getQcSpikeDriveAccessToken(fetch, { db: session.db, appId: session.appId });
  return new DriveQcArchiveStore(accessToken, rootFolderId);
}

async function readArchiveFlags(session: QcSpikeAuthSession): Promise<{ capture: boolean; read: boolean; canaryUids: string[] }> {
  // Must not fall back to "off" on a failed read: `config` merges these values
  // back, so a guess here would switch a live flag off and drop its canary list.
  const snap = await session.db.doc(`artifacts/${session.appId}/config/system`).get();
  const data = snap.exists ? ((snap.data() || {}) as Record<string, unknown>) : {};
  const canaryUids = Array.isArray(data['qcSpikeArchiveCanaryUids'])
    ? data['qcSpikeArchiveCanaryUids'].filter((u): u is string => typeof u === 'string' && !!u.trim())
    : [];
  return {
    capture: data['qcSpikeArchiveCapture'] === true,
    read: data['qcSpikeArchiveRead'] === true,
    canaryUids,
  };
}

/** Never answers 401/403/404: clients drop their local archive or session on those. */
function sendQcSpikeFailure(res: VercelResponse, error: unknown): unknown {
  console.error('[QcSpike] Request failed:', error instanceof Error ? error.message : error);
  if (sendFirestoreQuotaError(res, error)) return;
  if (error instanceof QcArchiveStorageError) {
    return res.status(503).json(error.code === 'AUTH'
      ? { error: 'Kho QC Spike chưa kết nối được Google Drive. Quản trị viên cần kiểm tra kết nối.', code: 'QC_DRIVE_AUTH' }
      : { error: 'Máy chủ chưa đọc được tệp kho QC Spike trên Google Drive.', code: 'QC_DRIVE_UNAVAILABLE' });
  }
  return res.status(500).json({ error: 'Máy chủ chưa xử lý được yêu cầu kho QC Spike.', code: 'QC_INTERNAL' });
}

export function createQcSpikeRouter(deps: QcSpikeApiDeps = {}): QcSpikeHttpHandler {
  const limiter = new ScopeRateLimiter();
  const now = deps.now ?? (() => Date.now());
  const maxReqs = deps.rateLimitMax ?? 60;
  const windowMs = deps.rateLimitWindowMs ?? 60_000;
  const authFn = deps.authorize ?? ((req, res, opts) => authorizeQcSpikeRequest(req, res, opts));

  function enforceRateLimit(session: QcSpikeAuthSession, res: VercelResponse): boolean {
    const key = `${session.appId}:${session.uid}:${session.permissionScope}`;
    const ok = (deps.rateLimitMax ? limiter : defaultLimiter).check(key, now(), maxReqs, windowMs);
    if (!ok) {
      res.status(429).json({ error: 'Vượt giới hạn tần suất truy cập QC Spike. Hãy thử lại sau.' });
      return false;
    }
    return true;
  }

  return async function guardedQcSpikeHandler(req, res) {
    try {
      return await qcSpikeHandler(req, res);
    } catch (error) {
      return sendQcSpikeFailure(res, error);
    }
  };

  async function qcSpikeHandler(req: VercelRequest, res: VercelResponse): Promise<unknown> {
    // Reject tokens passed via query string (Section 7 security requirement).
    if (req.query?.['token'] || req.query?.['access_token'] || req.query?.['idToken']) {
      setPrivateNoStoreHeaders(res, 'GET,POST,OPTIONS');
      return res.status(400).json({ error: 'Không gửi token xác thực qua query string.' });
    }

    const op = (queryString(req, 'operation', 40)
      || String(req.url || '').split('?')[0].match(/\/api\/qc-spike\/([a-z-]+)\/?$/i)?.[1]
      || '').toLowerCase();

    if (req.method === 'OPTIONS') {
      setPrivateNoStoreHeaders(res, 'GET,POST,OPTIONS');
      return res.status(204).end();
    }

    switch (op) {
      case 'status': {
        setPrivateNoStoreHeaders(res, 'GET');
        if (req.method !== 'GET') return res.status(405).json({ error: 'Method Not Allowed' });
        const session = await authFn(req, res);
        if (!session || !enforceRateLimit(session, res)) return;
        const pointer = await readCurrentPointer(session.db, session.appId);
        const pendingSnap = session.canAdminSync
          ? await session.db.collection(`artifacts/${session.appId}/qc_spike_outbox`).where('status', '==', 'PENDING').limit(25).get()
          : null;
        const driveOAuth = session.canAdminSync
          ? await getQcSpikeDriveOAuthStatus(session.db, session.appId)
          : undefined;
        const flags = session.canAdminSync ? await readArchiveFlags(session) : undefined;
        return res.status(200).json({
          appId: session.appId,
          permissionScope: session.permissionScope,
          pointer,
          pendingSampleCount: pendingSnap ? pendingSnap.size : undefined,
          canAdminSync: session.canAdminSync,
          ...(driveOAuth ? { driveOAuth } : {}),
          ...(flags ? { flags } : {}),
        });
      }

      case 'manifest': {
        setPrivateNoStoreHeaders(res, 'GET');
        if (req.method !== 'GET') return res.status(405).json({ error: 'Method Not Allowed' });
        const session = await authFn(req, res);
        if (!session || !enforceRateLimit(session, res)) return;
        const pointer = await readCurrentPointer(session.db, session.appId);
        if (!pointer) return res.status(404).json({ error: 'Kho lịch sử QC Spike chưa được khởi tạo.' });
        if (pointer.appId !== session.appId || pointer.permissionScope !== session.permissionScope) {
          return res.status(403).json({ error: 'Phạm vi quyền không khớp manifest.' });
        }
        const ifNoneMatch = typeof req.headers?.['if-none-match'] === 'string' ? req.headers['if-none-match'].trim() : '';
        const etag = `"${pointer.generation}:${pointer.manifestHash}"`;
        res.setHeader('ETag', etag);
        if (ifNoneMatch === etag) {
          return res.status(304).end();
        }
        const includeManifest = queryString(req, 'includeManifest') === '1';
        if (!includeManifest) {
          return res.status(200).json({ pointer });
        }
        const blobStore = await resolveBlobStore(session, deps);
        const manifestBytes = await blobStore.downloadBytes(pointer.manifestFileId, MAX_MANIFEST_BYTES);
        const manifest = verifyManifestBytes(manifestBytes, pointer.manifestHash, session.appId, session.permissionScope);
        return res.status(200).json({ pointer, manifest, manifestJson: new TextDecoder().decode(manifestBytes) });
      }

      case 'blob': {
        setPrivateNoStoreHeaders(res, 'GET');
        if (req.method !== 'GET') return res.status(405).json({ error: 'Method Not Allowed' });
        const session = await authFn(req, res);
        if (!session || !enforceRateLimit(session, res)) return;
        const fileId = queryString(req, 'fileId');
        if (!FILE_ID_RE.test(fileId)) return res.status(400).json({ error: 'fileId không hợp lệ.' });
        const pointer = await readCurrentPointer(session.db, session.appId);
        if (!pointer || pointer.appId !== session.appId || pointer.permissionScope !== session.permissionScope) {
          return res.status(404).json({ error: 'Kho lịch sử chưa khả dụng.' });
        }
        const blobStore = await resolveBlobStore(session, deps);
        const manifestBytes = await blobStore.downloadBytes(pointer.manifestFileId, MAX_MANIFEST_BYTES);
        const manifest = verifyManifestBytes(manifestBytes, pointer.manifestHash, session.appId, session.permissionScope);
        const allowedFiles = manifestReferencedFileIds(manifest);
        allowedFiles.add(pointer.manifestFileId);
        // Strictly reject any fileId outside the verified manifest (ST13 arbitrary file ID guard!).
        if (!allowedFiles.has(fileId)) {
          return res.status(403).json({ error: 'Tệp không thuộc generation hợp lệ của phạm vi này.' });
        }
        const bytes = fileId === pointer.manifestFileId
          ? manifestBytes
          : await blobStore.downloadBytes(fileId, MAX_COMPRESSED_SHARD);
        res.setHeader('Content-Type', fileId === pointer.manifestFileId ? 'application/json; charset=utf-8' : 'application/octet-stream');
        res.setHeader('X-Qc-Generation', String(pointer.generation));
        return res.status(200).send(Buffer.from(bytes));
      }

      case 'revisions': {
        setPrivateNoStoreHeaders(res, 'GET');
        if (req.method !== 'GET') return res.status(405).json({ error: 'Method Not Allowed' });
        const session = await authFn(req, res);
        if (!session || !enforceRateLimit(session, res)) return;
        const requestId = queryString(req, 'requestId');
        if (!requestId || requestId.includes('/')) return res.status(400).json({ error: 'requestId không hợp lệ.' });
        const pointer = await readCurrentPointer(session.db, session.appId);
        if (!pointer) return res.status(404).json({ error: 'Kho lịch sử chưa khả dụng.' });
        const blobStore = await resolveBlobStore(session, deps);
        const manifestBytes = await blobStore.downloadBytes(pointer.manifestFileId, MAX_MANIFEST_BYTES);
        const manifest = verifyManifestBytes(manifestBytes, pointer.manifestHash, session.appId, session.permissionScope);
        const items: RevisionEntry[] = [];
        if (manifest.format === 'archive-v2') {
          for (const revShard of (manifest as ArchiveManifestV2).revisionShards) {
            const raw = await blobStore.downloadBytes(revShard.fileId, revShard.compressedBytes);
            const entries = gunzipVerifiedJson<RevisionEntry[]>(raw, revShard.compressedBytes, revShard.uncompressedBytes, revShard.sha256);
            for (const entry of entries) {
              if (entry.requestId === requestId) items.push(entry);
            }
          }
        }
        items.sort((a, b) => a.ordinal - b.ordinal || a.occurredAt.localeCompare(b.occurredAt));
        return res.status(200).json({ requestId, generation: pointer.generation, revisions: items });
      }

      case 'sync': {
        setPrivateNoStoreHeaders(res, 'POST');
        if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
        const session = await authFn(req, res, { requireAdmin: true, allowCron: true });
        if (!session || !enforceRateLimit(session, res)) return;
        const body = bodyObject(req);
        const maxBatchSize = Math.min(100, Math.max(1, Number(body['maxBatchSize'] ?? 50) || 50));
        const blobStore = await resolveBlobStore(session, deps);
        const result = await runOutboxSyncCycle({
          db: session.db,
          blobStore,
          appId: session.appId,
          permissionScope: session.permissionScope,
          owner: `api-${session.uid}-${now()}`,
          now,
          maxBatchSize,
        });
        return res.status(200).json(result);
      }

      // Called by the schedule in vercel.json, which can only send GET.
      case 'nightly': {
        setPrivateNoStoreHeaders(res, 'GET');
        if (req.method !== 'GET') return res.status(405).json({ error: 'Method Not Allowed' });
        const session = await authFn(req, res, { requireAdmin: true, cronOnly: true });
        if (!session) return;
        const result = await runNightlySync({
          db: session.db,
          blobStore: await resolveBlobStore(session, deps),
          appId: session.appId,
          permissionScope: session.permissionScope,
          owner: `nightly-${now()}`,
          now,
        });
        console.info('[QcSpike] Nightly sync:', JSON.stringify(result));
        return res.status(200).json(result);
      }

      case 'reconcile': {
        setPrivateNoStoreHeaders(res, 'POST');
        if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
        const session = await authFn(req, res, { requireAdmin: true });
        if (!session || !enforceRateLimit(session, res)) return;
        const body = bodyObject(req);
        const partition = typeof body['partition'] === 'string' ? body['partition'].trim() : 'all';
        if (!PARTITION_RE.test(partition)) return res.status(400).json({ error: 'partition không hợp lệ.' });
        const maxDocs = Math.min(250, Math.max(1, Number(body['maxDocs'] ?? 100) || 100));
        const onlyErrors = body['onlyErrors'] === true;
        const rawMaxDailyReads = Number(body['maxDailyReads']);
        const hasCapOverride = Number.isFinite(rawMaxDailyReads) && rawMaxDailyReads >= 500;
        const maxDailyReads = hasCapOverride ? Math.min(5000, Math.max(500, Math.floor(rawMaxDailyReads))) : undefined;
        const blobStore = await resolveBlobStore(session, deps);
        const result = await runPartitionReconcile({
          db: session.db,
          blobStore,
          appId: session.appId,
          permissionScope: session.permissionScope,
          owner: `reconcile-${session.uid}-${now()}`,
          now,
          partition,
          maxDocs,
          onlyErrors,
          ...(maxDailyReads ? { dailyCap: { reads: maxDailyReads, writes: 500 }, allowCapRaise: true } : {}),
        });
        return res.status(200).json(result);
      }

      case 'backfill': {
        setPrivateNoStoreHeaders(res, 'POST');
        if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
        const session = await authFn(req, res, { requireAdmin: true });
        if (!session || !enforceRateLimit(session, res)) return;
        const body = bodyObject(req);
        const runId = typeof body['runId'] === 'string' && FILE_ID_RE.test(body['runId'].trim())
          ? body['runId'].trim()
          : `bf_${now()}`;
        const dryRun = body['dryRun'] !== false; // Safe default: dryRun = true unless explicitly false.
        const pageSize = Math.min(200, Math.max(1, Number(body['pageSize'] ?? 50) || 50));
        const maxPagesPerStep = Math.min(10, Math.max(1, Number(body['maxPagesPerStep'] ?? 5) || 5));
        const rawMaxDailyReads = Number(body['maxDailyReads']);
        const hasCapOverride = Number.isFinite(rawMaxDailyReads) && rawMaxDailyReads >= 500;
        const maxDailyReads = hasCapOverride ? Math.min(5000, Math.max(500, Math.floor(rawMaxDailyReads))) : undefined;
        const blobStore = dryRun && !deps?.getBlobStore
          ? new InMemoryQcArchiveBlobStore()
          : await resolveBlobStore(session, deps);
        const result = await runBackfillStep({
          db: session.db,
          blobStore,
          appId: session.appId,
          permissionScope: session.permissionScope,
          owner: `backfill-${session.uid}-${now()}`,
          now,
          runId,
          dryRun,
          pageSize,
          maxPagesPerStep,
          ...(maxDailyReads ? { dailyCap: { reads: maxDailyReads, writes: 500 }, allowCapRaise: true } : {}),
        });
        return res.status(200).json(result);
      }

      case 'config': {
        setPrivateNoStoreHeaders(res, 'POST');
        if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
        const session = await authFn(req, res, { requireAdmin: true });
        if (!session || !enforceRateLimit(session, res)) return;
        const body = bodyObject(req);
        const current = await readArchiveFlags(session);
        const nextCapture = typeof body['capture'] === 'boolean' ? body['capture'] : current.capture;
        const nextRead = typeof body['read'] === 'boolean' ? body['read'] : current.read;
        const nextCanaryUids = Array.isArray(body['canaryUids'])
          ? body['canaryUids'].filter((u): u is string => typeof u === 'string' && FILE_ID_RE.test(u.trim())).map(u => u.trim()).slice(0, 50)
          : current.canaryUids;

        if (nextCapture || nextRead) {
          const driveOAuth = await getQcSpikeDriveOAuthStatus(session.db, session.appId);
          if (!driveOAuth.configured) {
            return res.status(409).json({ error: 'Cần kết nối Google Drive kho QC Spike trước khi bật tính năng.' });
          }
        }
        if (nextRead) {
          const pointer = await readCurrentPointer(session.db, session.appId);
          if (!pointer || pointer.generation < 1) {
            return res.status(409).json({ error: 'Chưa có bản snapshot kho QC Spike được công bố. Hãy chạy backfill trước khi bật chế độ đọc.' });
          }
        }

        const updatedAt = new Date(now()).toISOString();
        await session.db.doc(`artifacts/${session.appId}/config/system`).set({
          qcSpikeArchiveCapture: nextCapture,
          qcSpikeArchiveRead: nextRead,
          qcSpikeArchiveCanaryUids: nextCanaryUids,
          qcSpikeArchiveUpdatedAt: updatedAt,
          qcSpikeArchiveUpdatedBy: session.uid,
        }, { merge: true });
        return res.status(200).json({
          updated: true,
          flags: { capture: nextCapture, read: nextRead, canaryUids: nextCanaryUids },
          updatedAt,
        });
      }

      case 'compact': {
        setPrivateNoStoreHeaders(res, 'POST');
        if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
        const session = await authFn(req, res, { requireAdmin: true });
        if (!session || !enforceRateLimit(session, res)) return;
        const blobStore = await resolveBlobStore(session, deps);
        const result = await runArchiveCompaction({
          db: session.db,
          blobStore,
          appId: session.appId,
          permissionScope: session.permissionScope,
          owner: `compact-${session.uid}-${now()}`,
          now,
        });
        return res.status(200).json(result);
      }

      default: {
        setPrivateNoStoreHeaders(res, 'GET,POST,OPTIONS');
        return res.status(404).json({ error: 'QC Spike operation không hợp lệ.' });
      }
    }
  }
}

export const qcSpikeRouter = createQcSpikeRouter();
