import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  SOP_FIELDS_BY_CONFIG,
  canonicalJson,
  projectQcSpike as apiProjectQcSpike,
  quotaPeriodForTimestamp,
  sha256Bytes,
  spikeColumns as apiSpikeColumns,
  verifyQcRecord,
} from './contract.js';
import { canAccessQcSpikeArchive, authorizeQcSpikeRequest, QC_SPIKE_PERMISSION_SCOPE } from './auth.js';
import {
  DriveQcArchiveStore,
  InMemoryQcArchiveBlobStore,
  QcArchiveStorageError,
  getQcSpikeDriveAccessToken,
  getQcSpikeDriveOAuthStatus,
  qcSpikeDriveFolderId,
  saveEncryptedQcSpikeRefreshToken,
  verifyAndRestoreArchive,
} from './storage.js';
import { gunzipVerifiedJson, gzipCanonical, type ArchiveManifestV2, type RevisionEntry, type SnapshotManifest } from './manifest.js';
import { createQcSpikeRouter } from './http.js';
import { safeCleanupOrphans } from './worker.js';
import type { VercelResponse } from '../vercel-types.js';

const STAMP = '2026-12-17T10:00:00Z';

function mockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown;
  const res: VercelResponse = {
    status(code: number) { statusCode = code; return res; },
    json(payload: unknown) { body = payload; return res; },
    send(payload: unknown) { body = payload; return res; },
    end(payload?: unknown) { if (payload !== undefined) body = payload; return res; },
    setHeader(name: string, value: string | string[]) { headers[name.toLowerCase()] = Array.isArray(value) ? value.join(',') : value; return res; },
    getHeader(name: string) { return headers[name.toLowerCase()]; },
    redirect(statusOrUrl: number | string, url?: string) {
      statusCode = typeof statusOrUrl === 'number' ? statusOrUrl : 302;
      headers['location'] = typeof statusOrUrl === 'string' ? statusOrUrl : (url ?? '');
      return res;
    },
  };
  return { res, get status() { return statusCode; }, get body() { return body; }, headers };
}

test('API contract projects and verifies every configured SOP cleanly', () => {
  for (const sopKey of Object.keys(SOP_FIELDS_BY_CONFIG)) {
    const cols = apiSpikeColumns(sopKey, false);
    const firstCol = Object.values(cols)[0];
    const run = {
      id: `run-${sopKey}`,
      sopId: sopKey,
      sopName: sopKey,
      status: 'completed' as const,
      analysisDate: '2026-12-17',
      inputs: { batchCode: 'B1', loai_mau: 'Thủy sản' },
    };
    const draft = {
      id: run.id,
      requestId: run.id,
      sopId: sopKey,
      sopName: sopKey,
      status: 'completed' as const,
      page1Data: { spikeName: 'Spike API', loai_mau: 'Thủy sản' },
      resultData: { QC_SPIKE: { [firstCol]: 0 } },
      updatedAt: STAMP,
      updatedBy: 'tester',
    };
    const apiRec = apiProjectQcSpike('app-p', run, { kind: 'PRESENT', draft, verifiedSourceRevision: STAMP }, STAMP);
    assert.equal(verifyQcRecord(apiRec, 'app-p').inventory, 'ELIGIBLE');
  }
});

test('SPK-14 Drive store enforces separate folder, private ACL, bounded retry on 429/5xx, and fails closed on 401/403', async () => {
  const prevQc = process.env['LIMS_QC_SPIKE_DRIVE_FOLDER_ID'];
  const prevBk = process.env['LIMS_BACKUP_DRIVE_FOLDER_ID'];
  try {
    process.env['LIMS_BACKUP_DRIVE_FOLDER_ID'] = 'same_folder_123';
    process.env['LIMS_QC_SPIKE_DRIVE_FOLDER_ID'] = 'same_folder_123';
    assert.throws(() => qcSpikeDriveFolderId(), /không được trùng/);
    process.env['LIMS_QC_SPIKE_DRIVE_FOLDER_ID'] = 'qc_dedicated_folder_456';
    assert.equal(qcSpikeDriveFolderId(), 'qc_dedicated_folder_456');
  } finally {
    if (prevQc === undefined) delete process.env['LIMS_QC_SPIKE_DRIVE_FOLDER_ID']; else process.env['LIMS_QC_SPIKE_DRIVE_FOLDER_ID'] = prevQc;
    if (prevBk === undefined) delete process.env['LIMS_BACKUP_DRIVE_FOLDER_ID']; else process.env['LIMS_BACKUP_DRIVE_FOLDER_ID'] = prevBk;
  }

  // 429 retry succeeds on 3rd attempt.
  let attempts = 0;
  const retryStore = new DriveQcArchiveStore('tok', 'root_1', async () => {
    attempts++;
    if (attempts < 3) return new Response('rate limited', { status: 429 });
    return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
  }, 4, 1);
  const downloaded = await retryStore.downloadBytes('file_1', 1024);
  assert.deepEqual([...downloaded], [1, 2, 3]);
  assert.equal(attempts, 3);

  // 401 fails immediately without retrying.
  let authAttempts = 0;
  const authFailStore = new DriveQcArchiveStore('tok', 'root_1', async () => {
    authAttempts++;
    return new Response('unauthorized', { status: 401 });
  }, 4, 1);
  await assert.rejects(authFailStore.downloadBytes('file_1', 1024), (err: unknown) =>
    err instanceof QcArchiveStorageError && err.code === 'AUTH');
  assert.equal(authAttempts, 1);

  // Public ACL permission ("anyone") is rejected on verifyPrivateAcl.
  const aclStore = new DriveQcArchiveStore('tok', 'root_1', async () =>
    new Response(JSON.stringify({ permissions: [{ type: 'anyone', role: 'reader' }] }), { status: 200 }), 2, 1);
  const acl = await aclStore.verifyPrivateAcl('file_pub');
  assert.equal(acl.privateOnly, false);
  assert.deepEqual(acl.publicPermissions, ['anyone:reader']);
});

test('ST11 gzip verification rejects corrupt bytes, size mismatch and hash tamper', () => {
  const packed = gzipCanonical([{ hello: 'world' }]);
  assert.deepEqual(gunzipVerifiedJson(packed.compressed, packed.compressed.byteLength, packed.uncompressedBytes, packed.sha256), [{ hello: 'world' }]);
  const tampered = new Uint8Array(packed.compressed);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => gunzipVerifiedJson(tampered, packed.compressed.byteLength, packed.uncompressedBytes, packed.sha256), /ARCHIVE_SHARD_HASH/);
  assert.throws(() => gunzipVerifiedJson(packed.compressed, packed.compressed.byteLength, packed.uncompressedBytes + 1, packed.sha256), /ARCHIVE_SHARD_SIZE/);
});

test('SPK-16 / ST13 authorization and HTTP router reject unauthorized roles, cross-app, revoked token, query token, arbitrary fileId, and enforce no-store + rate limit', async () => {
  assert.equal(canAccessQcSpikeArchive({ role: 'manager' }).allowed, true);
  assert.equal(canAccessQcSpikeArchive({ role: 'viewer' }).allowed, false);
  assert.equal(canAccessQcSpikeArchive({ role: 'pending' }).allowed, false);
  assert.equal(canAccessQcSpikeArchive({ role: 'manager', accountAnonymizedAt: '2026-01-01' }).allowed, false);
  assert.equal(canAccessQcSpikeArchive({ role: 'staff', roleId: 'r1' }, ['sop_view']).allowed, true);
  assert.equal(canAccessQcSpikeArchive({ role: 'staff', roleId: 'r1' }, ['inventory_view']).allowed, false);

  // Cross-app query denied.
  const mCross = mockRes();
  const sessCross = await authorizeQcSpikeRequest(
    { method: 'GET', headers: { authorization: 'Bearer tok' }, query: { appId: 'other-app' } },
    mCross.res,
    {},
    { appId: 'app-a', verifyIdToken: async () => ({ uid: 'u1' }), getDb: () => ({}) as any },
  );
  assert.equal(sessCross, null);
  assert.equal(mCross.status, 403);

  // Revoked token denied with 401.
  const mRevoked = mockRes();
  const sessRevoked = await authorizeQcSpikeRequest(
    { method: 'GET', headers: { authorization: 'Bearer revoked' }, query: {} },
    mRevoked.res,
    {},
    { appId: 'app-a', verifyIdToken: async () => { throw new Error('auth/id-token-revoked'); }, getDb: () => ({}) as any },
  );
  assert.equal(sessRevoked, null);
  assert.equal(mRevoked.status, 401);

  // Build in-memory store with 1 published manifest + 1 shard + 1 unreferenced private file.
  const store = new InMemoryQcArchiveBlobStore();
  const ns = { environment: 'test', appId: 'app-a', permissionScope: QC_SPIKE_PERMISSION_SCOPE };
  const rec = apiProjectQcSpike('app-a', {
    id: 'r1', sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed', analysisDate: '2026-12-17',
    inputs: { batchCode: 'B1', loai_mau: '' },
  }, {
    kind: 'PRESENT',
    draft: { id: 'r1', requestId: 'r1', sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed', page1Data: {}, resultData: { QC_SPIKE: { kqFip: 5 } }, updatedAt: STAMP, updatedBy: 't' },
    verifiedSourceRevision: STAMP,
  }, STAMP);
  const shardPack = gzipCanonical([rec]);
  const shardUp = await store.uploadBytes(ns, 'snapshots', '2026-12.json.gz', shardPack.compressed, 'application/gzip');
  const unrefUp = await store.uploadBytes(ns, 'recovery', 'secret.bin', new Uint8Array([9, 9, 9]), 'application/octet-stream');
  const manifestObj: SnapshotManifest = {
    schemaVersion: 1,
    mappingVersion: 'saved-spike-1',
    format: 'snapshot-v1',
    appId: 'app-a',
    permissionScope: QC_SPIKE_PERMISSION_SCOPE,
    generation: 1,
    previousGeneration: null,
    createdAt: STAMP,
    complete: true,
    count: 1,
    shards: [{ fileId: shardUp.fileId, partition: '2026-12', compressedBytes: shardPack.compressed.byteLength, uncompressedBytes: shardPack.uncompressedBytes, count: 1, sha256: shardPack.sha256 }],
  };
  const mBytes = Buffer.from(canonicalJson(manifestObj), 'utf8');
  const mHash = sha256Bytes(mBytes);
  const mUp = await store.uploadBytes(ns, 'manifests', 'g00000001.json', mBytes, 'application/json');

  const fakeDb = {
    doc: (p: string) => ({
      get: async () => p.endsWith('/manifest')
        ? {
            exists: true,
            data: () => ({
              appId: 'app-a', permissionScope: QC_SPIKE_PERMISSION_SCOPE, generation: 1,
              manifestFileId: mUp.fileId, manifestHash: mHash, format: 'snapshot-v1', complete: true, publishedAt: STAMP, fence: 1,
            }),
          }
        : { exists: false, data: () => undefined },
    }),
  } as any;

  const router = createQcSpikeRouter({
    authorize: async (_req, _res, opts) => {
      if (opts?.requireAdmin) {
        _res.status(403).json({ error: 'admin only' });
        return null;
      }
      return { uid: 'u1', appId: 'app-a', permissionScope: QC_SPIKE_PERMISSION_SCOPE, isManager: false, canAdminSync: false, isCron: false, db: fakeDb };
    },
    getBlobStore: async () => store,
    rateLimitMax: 4,
    rateLimitWindowMs: 60_000,
  });

  // Query token rejected (400).
  const rTok = mockRes();
  await router({ method: 'GET', headers: {}, query: { operation: 'manifest', token: 'leak' } }, rTok.res);
  assert.equal(rTok.status, 400);

  // Manifest fetch returns private no-store headers + ETag.
  const rMan = mockRes();
  await router({ method: 'GET', headers: {}, query: { operation: 'manifest' } }, rMan.res);
  assert.equal(rMan.status, 200);
  assert.match(rMan.headers['cache-control'], /no-store/);
  assert.match(rMan.headers['cache-control'], /private/);
  const etag = rMan.headers['etag'];
  assert.ok(etag);

  // Conditional ETag match returns 304.
  const r304 = mockRes();
  await router({ method: 'GET', headers: { 'if-none-match': etag }, query: { operation: 'manifest' } }, r304.res);
  assert.equal(r304.status, 304);

  // Arbitrary fileId NOT in manifest is denied with 403!
  const rArb = mockRes();
  await router({ method: 'GET', headers: {}, query: { operation: 'blob', fileId: unrefUp.fileId } }, rArb.res);
  assert.equal(rArb.status, 403);

  // Authorized shard in manifest succeeds (200).
  const rOk = mockRes();
  await router({ method: 'GET', headers: {}, query: { operation: 'blob', fileId: shardUp.fileId } }, rOk.res);
  assert.equal(rOk.status, 200);
  assert.equal(sha256Bytes(rOk.body as Uint8Array), shardPack.sha256);

  // 5th call in window hits rate limit (429).
  const rLim = mockRes();
  await router({ method: 'GET', headers: {}, query: { operation: 'status' } }, rLim.res);
  assert.equal(rLim.status, 429);

  // Non-admin sync denied (403).
  const rSync = mockRes();
  await router({ method: 'POST', headers: {}, query: { operation: 'sync' } }, rSync.res);
  assert.equal(rSync.status, 403);
});

test('the scheduled sync accepts only the Vercel cron signature, and that signature opens nothing else', async () => {
  const deps = {
    appId: 'app-a', vercelCronSecret: 'cron-secret', getDb: () => ({}) as any,
    verifyIdToken: async () => { throw new Error('not an ID token'); },
  };
  const attempt = async (authorization: string | undefined, options: Parameters<typeof authorizeQcSpikeRequest>[2], extra = {}) => {
    const out = mockRes();
    const session = await authorizeQcSpikeRequest({ method: 'GET', headers: authorization ? { authorization } : {}, query: {} } as any, out.res, options, { ...deps, ...extra });
    return session?.uid ?? out.status;
  };
  const nightly = { requireAdmin: true, cronOnly: true };
  assert.equal(await attempt('Bearer cron-secret', nightly), 'system-cron');
  assert.equal(await attempt('Bearer wrong-secret', nightly), 401);
  assert.equal(await attempt(undefined, nightly), 401);
  assert.equal(await attempt('Bearer ', nightly, { vercelCronSecret: '' }), 401);
  assert.equal(await attempt('Bearer cron-secret', { requireAdmin: true, allowCron: true }), 401);
  assert.equal(await attempt('Bearer cron-secret', {}), 401);

  const seen: unknown[] = [];
  const router = createQcSpikeRouter({ authorize: async (_req, res, options) => { seen.push(options); res.status(401).json({}); return null; } });
  const wrongMethod = mockRes();
  await router({ method: 'POST', headers: {}, query: { operation: 'nightly' } } as any, wrongMethod.res);
  assert.equal(wrongMethod.status, 405);
  await router({ method: 'GET', headers: {}, query: { operation: 'nightly' } } as any, mockRes().res);
  assert.deepEqual(seen, [nightly]);

  const { crons } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string }[] };
  assert.ok(crons.some(cron => cron.path === '/api/qc-spike?operation=nightly'));
});

test('SPK-25 / ST14 independent archive restore and safe orphan cleanup preserve referenced blobs', async () => {
  const source = new InMemoryQcArchiveBlobStore();
  const independentBackup = new InMemoryQcArchiveBlobStore();
  const ns = { environment: 'test', appId: 'app-r', permissionScope: QC_SPIKE_PERMISSION_SCOPE };
  const rec = apiProjectQcSpike('app-r', {
    id: 'run-1', sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed', analysisDate: '2026-12-17',
    inputs: { batchCode: 'B1', loai_mau: '' },
  }, {
    kind: 'PRESENT',
    draft: { id: 'run-1', requestId: 'run-1', sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed', page1Data: {}, resultData: { QC_SPIKE: { kqFip: 5.5 } }, updatedAt: STAMP, updatedBy: 't' },
    verifiedSourceRevision: STAMP,
  }, STAMP);
  verifyQcRecord(rec, 'app-r');

  const shardPack = gzipCanonical([rec]);
  const shardUp = await source.uploadBytes(ns, 'snapshots', '2026-12.json.gz', shardPack.compressed, 'application/gzip');
  const revEntry: RevisionEntry = {
    eventId: 'e'.repeat(64), requestId: 'run-1', ordinal: 1, operation: 'REPLACE',
    previousRevision: null, qcRevision: rec.qcRevision, occurredAt: STAMP,
    sourceRevision: STAMP, inventory: 'ELIGIBLE', record: rec,
  };
  const revPack = gzipCanonical([revEntry]);
  const revUp = await source.uploadBytes(ns, 'revisions', 'rev-2026-12.json.gz', revPack.compressed, 'application/gzip');
  const strayOrphan = await source.uploadBytes(ns, 'changes', 'orphan.json.gz', new Uint8Array([1, 2]), 'application/gzip');

  const manifest: ArchiveManifestV2 = {
    schemaVersion: 1, mappingVersion: 'saved-spike-1', format: 'archive-v2',
    appId: 'app-r', permissionScope: QC_SPIKE_PERMISSION_SCOPE, generation: 1, previousGeneration: null,
    previousManifestFileId: null, createdAt: STAMP, complete: true, count: 1,
    coverage: { earliestDate: '2026-12-17', latestDate: '2026-12-17', partitions: ['2026-12'] },
    inventoryCounters: { ELIGIBLE: 1, INELIGIBLE: 0, NO_SPIKE: 0, UNSUPPORTED_SOP: 0, MISSING_DETAIL: 0, ERROR: 0, DELETED: 0 },
    unresolvedErrors: 0, outboxWatermark: { lastEventId: revEntry.eventId, ackedEventIds: [revEntry.eventId] },
    shards: [{ fileId: shardUp.fileId, partition: '2026-12', compressedBytes: shardPack.compressed.byteLength, uncompressedBytes: shardPack.uncompressedBytes, count: 1, sha256: shardPack.sha256 }],
    deltaSegments: [],
    revisionShards: [{ fileId: revUp.fileId, partition: '2026-12', compressedBytes: revPack.compressed.byteLength, uncompressedBytes: revPack.uncompressedBytes, count: 1, sha256: revPack.sha256 }],
    retainedManifests: [],
  };
  const mBytes = Buffer.from(canonicalJson(manifest), 'utf8');
  const mHash = sha256Bytes(mBytes);
  const mUp = await source.uploadBytes(ns, 'manifests', 'g00000001.json', mBytes, 'application/json');

  const report = await verifyAndRestoreArchive({
    sourceStore: source,
    targetStore: independentBackup,
    namespace: ns,
    manifestFileId: mUp.fileId,
    manifestHash: mHash,
  });
  assert.equal(report.verified, true);
  assert.equal(report.recordCount, 1);
  assert.equal(report.revisionCount, 1);
  assert.equal(report.copiedBlobs, 3);
  assert.equal(report.records[0].qcRevision, rec.qcRevision);

  // Safe orphan cleanup deletes ONLY unreferenced strayOrphan, protecting referenced shard/rev!
  const cleanup = await safeCleanupOrphans(source, [shardUp.fileId, revUp.fileId, strayOrphan.fileId], [manifest]);
  assert.deepEqual(cleanup.deleted, [strayOrphan.fileId]);
  assert.deepEqual(cleanup.protected.sort(), [revUp.fileId, shardUp.fileId].sort());
  assert.equal(source.files.has(strayOrphan.fileId), false);
  assert.equal(source.files.has(shardUp.fileId), true);

  // Pacific Time quota period check (UTC 2026-12-18T06:30:00Z is still 2026-12-17 in Los Angeles PST -08:00).
  assert.equal(quotaPeriodForTimestamp(Date.parse('2026-12-18T06:30:00Z')), '2026-12-17');
  assert.equal(quotaPeriodForTimestamp(Date.parse('2026-12-18T08:30:00Z')), '2026-12-18');
});

test('Encrypted server-side QC Spike Drive OAuth token storage and /api/qc-spike/config safety guards', async () => {
  const prevSecret = process.env['OAUTH_COOKIE_SECRET'];
  const prevClientId = process.env['GOOGLE_OAUTH_CLIENT_ID'];
  const prevClientSecret = process.env['GOOGLE_OAUTH_CLIENT_SECRET'];
  const prevRefresh = process.env['LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN'];
  process.env['OAUTH_COOKIE_SECRET'] = '0123456789abcdef0123456789abcdef';
  process.env['GOOGLE_OAUTH_CLIENT_ID'] = '498845778988-testclient.apps.googleusercontent.com';
  process.env['GOOGLE_OAUTH_CLIENT_SECRET'] = 'client-secret';
  delete process.env['LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN'];

  const docs = new Map<string, Record<string, unknown>>();
  const fakeDb = {
    doc(path: string) {
      return {
        async get() {
          const data = docs.get(path);
          return { exists: !!data, data: () => data };
        },
        async set(payload: Record<string, unknown>, opts?: { merge?: boolean }) {
          const prev = opts?.merge ? (docs.get(path) ?? {}) : {};
          docs.set(path, { ...prev, ...payload });
        },
      };
    },
    collection() {
      return { where() { return { limit() { return { async get() { return { size: 0 }; } }; } }; } };
    },
  } as any;

  try {
    const appId = 'app-cfg';
    assert.deepEqual(await getQcSpikeDriveOAuthStatus(fakeDb, appId), { configured: false, source: 'none' });

    const router = createQcSpikeRouter({
      authorize: async (req, res, opts) => {
        if (opts?.requireAdmin && req.headers?.authorization !== 'Bearer admin') {
          res.status(403).json({ error: 'Forbidden' });
          return null;
        }
        return {
          uid: 'mgr-1',
          appId,
          permissionScope: QC_SPIKE_PERMISSION_SCOPE,
          isManager: true,
          canAdminSync: req.headers?.authorization === 'Bearer admin',
          isCron: false,
          db: fakeDb,
        };
      },
    });

    // Cannot enable capture before Drive OAuth is connected (409).
    const beforeDrive = mockRes();
    await router({
      method: 'POST',
      url: '/api/qc-spike/config',
      headers: { authorization: 'Bearer admin' },
      query: { operation: 'config' },
      body: { capture: true },
    } as any, beforeDrive.res);
    assert.equal(beforeDrive.status, 409);

    // Save encrypted refresh token and confirm plaintext never appears in stored document.
    await saveEncryptedQcSpikeRefreshToken(fakeDb, appId, {
      refreshToken: 'top-secret-refresh-token-999',
      scope: 'https://www.googleapis.com/auth/drive',
      actorUid: 'mgr-1',
      connectedAt: STAMP,
    });
    const storedRaw = JSON.stringify(docs.get(`artifacts/${appId}/qc_spike_sync/oauth_credentials`));
    assert.equal(storedRaw.includes('top-secret-refresh-token-999'), false);
    const status = await getQcSpikeDriveOAuthStatus(fakeDb, appId);
    assert.equal(status.configured, true);
    assert.equal(status.source, 'firestore-encrypted');

    // Token exchange reads and decrypts refresh token transparently.
    let exchangedBody = '';
    const accessToken = await getQcSpikeDriveAccessToken(async (_url, init) => {
      exchangedBody = String(init?.body || '');
      return new Response(JSON.stringify({ access_token: 'fresh-drive-token' }), { status: 200 });
    }, { db: fakeDb, appId });
    assert.equal(accessToken, 'fresh-drive-token');
    assert.ok(exchangedBody.includes('refresh_token=top-secret-refresh-token-999'));

    // Capture can now be enabled (200), while Read is still blocked (409) because no manifest pointer exists yet.
    const capOk = mockRes();
    await router({
      method: 'POST',
      url: '/api/qc-spike/config',
      headers: { authorization: 'Bearer admin' },
      query: { operation: 'config' },
      body: { capture: true },
    } as any, capOk.res);
    assert.equal(capOk.status, 200);
    assert.equal(docs.get(`artifacts/${appId}/config/system`)?.['qcSpikeArchiveCapture'], true);

    const readBlocked = mockRes();
    await router({
      method: 'POST',
      url: '/api/qc-spike/config',
      headers: { authorization: 'Bearer admin' },
      query: { operation: 'config' },
      body: { read: true },
    } as any, readBlocked.res);
    assert.equal(readBlocked.status, 409);

    // Once manifest pointer exists, Read can be enabled (200).
    docs.set(`artifacts/${appId}/qc_spike_sync/manifest`, {
      appId,
      permissionScope: QC_SPIKE_PERMISSION_SCOPE,
      generation: 1,
      manifestFileId: 'man_1',
      manifestHash: 'a'.repeat(64),
      format: 'archive-v2',
      complete: true,
      publishedAt: STAMP,
      fence: 1,
    });
    const readOk = mockRes();
    await router({
      method: 'POST',
      url: '/api/qc-spike/config',
      headers: { authorization: 'Bearer admin' },
      query: { operation: 'config' },
      body: { read: true },
    } as any, readOk.res);
    assert.equal(readOk.status, 200);
    assert.equal(docs.get(`artifacts/${appId}/config/system`)?.['qcSpikeArchiveRead'], true);
  } finally {
    if (prevSecret === undefined) delete process.env['OAUTH_COOKIE_SECRET']; else process.env['OAUTH_COOKIE_SECRET'] = prevSecret;
    if (prevClientId === undefined) delete process.env['GOOGLE_OAUTH_CLIENT_ID']; else process.env['GOOGLE_OAUTH_CLIENT_ID'] = prevClientId;
    if (prevClientSecret === undefined) delete process.env['GOOGLE_OAUTH_CLIENT_SECRET']; else process.env['GOOGLE_OAUTH_CLIENT_SECRET'] = prevClientSecret;
    if (prevRefresh === undefined) delete process.env['LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN']; else process.env['LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN'] = prevRefresh;
  }
});
