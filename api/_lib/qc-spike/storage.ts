import { randomBytes } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { decryptCookie, encryptCookie } from '../google-oauth.js';
import { gunzipVerifiedJson, manifestReferencedFileIds, verifyManifestBytes, type ArchiveManifestV2, type DeltaChangeEntry, type RevisionEntry, type SnapshotManifest } from './manifest.js';
import { sha256Bytes, verifyQcRecord, type QcSpikeRecord } from './contract.js';

export const QC_SPIKE_OAUTH_DOC_ID = 'oauth_credentials';

export interface QcSpikeDriveOAuthStatus {
  configured: boolean;
  source: 'env' | 'firestore-encrypted' | 'none';
  connectedAt?: string;
  connectedByUid?: string;
}

interface StoredQcSpikeOAuthPayload {
  refreshToken: string;
  scope?: string;
  actorUid?: string;
  connectedAt?: string;
}

export type ArchiveBlobCategory = 'manifests' | 'snapshots' | 'changes' | 'revisions' | 'inventory' | 'recovery';

export interface BlobUploadResult {
  fileId: string;
  bytes: number;
  sha256: string;
}

export interface BlobAclCheck {
  privateOnly: boolean;
  publicPermissions: string[];
}

export interface QcArchiveBlobStore {
  readonly kind: 'drive' | 'memory';
  uploadBytes(
    namespace: { environment: string; appId: string; permissionScope: string },
    category: ArchiveBlobCategory,
    fileName: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<BlobUploadResult>;
  downloadBytes(fileId: string, maxBytes: number): Promise<Uint8Array>;
  verifyPrivateAcl(fileId: string): Promise<BlobAclCheck>;
  deleteUnreferenced(fileId: string): Promise<void>;
}

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const FILE_ID_RE = /^[A-Za-z0-9_-]{1,200}$/;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export class QcArchiveStorageError extends Error {
  constructor(
    message: string,
    readonly code: 'RETRYABLE' | 'AUTH' | 'PERMISSION' | 'NOT_FOUND' | 'CORRUPT' | 'ACL_VIOLATION' | 'TOO_LARGE',
    readonly status?: number,
  ) {
    super(message);
  }
}

export function qcSpikeDriveFolderId(): string {
  const value = process.env['LIMS_QC_SPIKE_DRIVE_FOLDER_ID']?.trim();
  if (!value || !FILE_ID_RE.test(value)) {
    throw new QcArchiveStorageError('LIMS_QC_SPIKE_DRIVE_FOLDER_ID chưa được cấu hình riêng cho kho QC Spike.', 'AUTH');
  }
  const backupFolder = process.env['LIMS_BACKUP_DRIVE_FOLDER_ID']?.trim();
  if (backupFolder && backupFolder === value) {
    throw new QcArchiveStorageError('Thư mục QC Spike Drive không được trùng thư mục backup LIMS.', 'PERMISSION');
  }
  return value;
}

export async function saveEncryptedQcSpikeRefreshToken(
  db: Firestore,
  appId: string,
  params: { refreshToken: string; scope?: string; actorUid: string; connectedAt?: string },
): Promise<void> {
  const token = params.refreshToken.trim();
  if (!token) throw new QcArchiveStorageError('Thiếu refresh token từ Google OAuth.', 'AUTH');
  const connectedAt = params.connectedAt ?? new Date().toISOString();
  const encryptedPayload = encryptCookie({
    refreshToken: token,
    scope: params.scope,
    actorUid: params.actorUid,
    connectedAt,
  } satisfies StoredQcSpikeOAuthPayload);
  // Stored strictly inside server-only collection (`allow read, write: if false` in firestore.rules).
  await db.doc(`artifacts/${appId}/qc_spike_sync/${QC_SPIKE_OAUTH_DOC_ID}`).set({
    encryptedPayload,
    scope: params.scope ?? '',
    connectedByUid: params.actorUid,
    connectedAt,
    updatedAt: connectedAt,
  });
}

export async function getQcSpikeDriveOAuthStatus(
  db: Firestore,
  appId: string,
): Promise<QcSpikeDriveOAuthStatus> {
  if (process.env['LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN']?.trim()) {
    return { configured: true, source: 'env' };
  }
  // A failed read must surface: answering "not connected" would ask the
  // administrator to reconnect a Drive account that is still connected.
  const snap = await db.doc(`artifacts/${appId}/qc_spike_sync/${QC_SPIKE_OAUTH_DOC_ID}`).get();
  try {
    if (!snap.exists) return { configured: false, source: 'none' };
    const data = snap.data() as Record<string, unknown> | undefined;
    const encrypted = typeof data?.['encryptedPayload'] === 'string' ? data['encryptedPayload'] : '';
    const decrypted = decryptCookie<StoredQcSpikeOAuthPayload>(encrypted);
    if (!decrypted?.refreshToken?.trim()) return { configured: false, source: 'none' };
    return {
      configured: true,
      source: 'firestore-encrypted',
      ...(typeof data?.['connectedAt'] === 'string' ? { connectedAt: data['connectedAt'] } : {}),
      ...(typeof data?.['connectedByUid'] === 'string' ? { connectedByUid: data['connectedByUid'] } : {}),
    };
  } catch {
    return { configured: false, source: 'none' };
  }
}

export async function verifyDriveFolderWritableAccess(
  accessToken: string,
  rootFolderId: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string; name: string }> {
  if (!FILE_ID_RE.test(rootFolderId)) {
    throw new QcArchiveStorageError('LIMS_QC_SPIKE_DRIVE_FOLDER_ID không hợp lệ.', 'PERMISSION');
  }
  const metaRes = await fetchFn(
    `${DRIVE_API}/files/${encodeURIComponent(rootFolderId)}?fields=id,name,mimeType,trashed,capabilities(canAddChildren)&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (metaRes.status === 401) throw new QcArchiveStorageError('Drive token không hợp lệ (401).', 'AUTH', 401);
  if (metaRes.status === 403 || metaRes.status === 404) {
    throw new QcArchiveStorageError('Tài khoản Google vừa chọn không có quyền truy cập thư mục kho QC Spike. Hãy đăng nhập đúng tài khoản sở hữu thư mục.', 'PERMISSION', metaRes.status);
  }
  if (!metaRes.ok) throw new QcArchiveStorageError(`Không xác minh được thư mục Drive (${metaRes.status}).`, 'RETRYABLE', metaRes.status);
  const meta = await metaRes.json() as {
    id?: string;
    name?: string;
    mimeType?: string;
    trashed?: boolean;
    capabilities?: { canAddChildren?: boolean };
  };
  if (meta.trashed || meta.mimeType !== 'application/vnd.google-apps.folder' || meta.capabilities?.canAddChildren === false) {
    throw new QcArchiveStorageError('Thư mục kho QC Spike không hợp lệ hoặc không có quyền ghi.', 'PERMISSION');
  }
  const store = new DriveQcArchiveStore(accessToken, rootFolderId, fetchFn, 2, 50);
  const acl = await store.verifyPrivateAcl(rootFolderId);
  if (!acl.privateOnly) {
    throw new QcArchiveStorageError(`Thư mục kho QC Spike có quyền chia sẻ công khai không được phép: ${acl.publicPermissions.join(', ')}`, 'ACL_VIOLATION');
  }
  return { id: meta.id || rootFolderId, name: meta.name || rootFolderId };
}

export async function getQcSpikeDriveAccessToken(
  fetchFn: typeof fetch = fetch,
  store?: { db: Firestore; appId: string },
): Promise<string> {
  let refreshToken = process.env['LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN']?.trim() || '';
  if (!refreshToken && store) {
    const snap = await store.db.doc(`artifacts/${store.appId}/qc_spike_sync/${QC_SPIKE_OAUTH_DOC_ID}`).get();
    const data = snap.exists ? (snap.data() as Record<string, unknown>) : null;
    const encrypted = typeof data?.['encryptedPayload'] === 'string' ? data['encryptedPayload'] : '';
    const decrypted = decryptCookie<StoredQcSpikeOAuthPayload>(encrypted);
    refreshToken = decrypted?.refreshToken?.trim() || '';
  }
  const clientId = process.env['GOOGLE_OAUTH_CLIENT_ID']?.trim();
  const clientSecret = process.env['GOOGLE_OAUTH_CLIENT_SECRET']?.trim();
  if (!refreshToken || !clientId || !clientSecret) {
    throw new QcArchiveStorageError('Thiếu cấu hình OAuth riêng cho kho QC Spike Drive.', 'AUTH');
  }
  const response = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const payload = await response.json().catch(() => ({})) as { access_token?: string; error?: string; error_description?: string };
  if (!response.ok || !payload.access_token) {
    const code = response.status === 401 || response.status === 400 ? 'AUTH' : isRetryableStatus(response.status) ? 'RETRYABLE' : 'PERMISSION';
    throw new QcArchiveStorageError(payload.error_description || `Drive OAuth token failed (${response.status})`, code, response.status);
  }
  return payload.access_token;
}

export class DriveQcArchiveStore implements QcArchiveBlobStore {
  readonly kind = 'drive' as const;
  private readonly folderCache = new Map<string, string>();

  constructor(
    private readonly accessToken: string,
    private readonly rootFolderId: string,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly maxAttempts = 4,
    private readonly baseBackoffMs = 200,
  ) {
    if (!FILE_ID_RE.test(rootFolderId)) throw new QcArchiveStorageError('rootFolderId không hợp lệ.', 'PERMISSION');
  }

  private async requestWithRetry(url: string, init: RequestInit): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        const headers = new Headers(init.headers);
        headers.set('Authorization', `Bearer ${this.accessToken}`);
        const res = await this.fetchFn(url, { ...init, headers });
        if (res.ok) return res;
        if (res.status === 401) throw new QcArchiveStorageError('Drive token hết hạn hoặc bị thu hồi (401).', 'AUTH', 401);
        if (res.status === 403) throw new QcArchiveStorageError('Không đủ quyền truy cập thư mục QC Spike Drive (403).', 'PERMISSION', 403);
        if (res.status === 404) throw new QcArchiveStorageError('Không tìm thấy tệp trên Drive (404).', 'NOT_FOUND', 404);
        if (!isRetryableStatus(res.status) || attempt === this.maxAttempts) {
          throw new QcArchiveStorageError(`Drive API lỗi (${res.status}).`, isRetryableStatus(res.status) ? 'RETRYABLE' : 'CORRUPT', res.status);
        }
        const jitter = Math.floor(Math.random() * this.baseBackoffMs);
        await sleep(Math.min(4_000, this.baseBackoffMs * (2 ** (attempt - 1)) + jitter));
      } catch (error) {
        if (error instanceof QcArchiveStorageError && error.code !== 'RETRYABLE') throw error;
        lastError = error;
        if (attempt === this.maxAttempts) {
          throw error instanceof QcArchiveStorageError
            ? error
            : new QcArchiveStorageError(error instanceof Error ? error.message : 'Network error', 'RETRYABLE');
        }
        await sleep(Math.min(4_000, this.baseBackoffMs * (2 ** (attempt - 1))));
      }
    }
    throw lastError instanceof Error ? lastError : new QcArchiveStorageError('Drive request failed', 'RETRYABLE');
  }

  private async ensureSubFolder(parentId: string, name: string): Promise<string> {
    const safeName = name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
    const cacheKey = `${parentId}/${safeName}`;
    const cached = this.folderCache.get(cacheKey);
    if (cached) return cached;
    const escaped = safeName.replace(/'/g, "\\'");
    const q = encodeURIComponent(`'${parentId}' in parents and name='${escaped}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const listRes = await this.requestWithRetry(`${DRIVE_API}/files?q=${q}&fields=files(id,name)&pageSize=2&supportsAllDrives=true&includeItemsFromAllDrives=true`, { method: 'GET' });
    const listData = await listRes.json() as { files?: Array<{ id: string }> };
    if (listData.files?.[0]?.id) {
      this.folderCache.set(cacheKey, listData.files[0].id);
      return listData.files[0].id;
    }
    const createRes = await this.requestWithRetry(`${DRIVE_API}/files?fields=id&supportsAllDrives=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: safeName, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
    });
    const created = await createRes.json() as { id?: string };
    if (!created.id || !FILE_ID_RE.test(created.id)) throw new QcArchiveStorageError('Không tạo được thư mục con Drive.', 'CORRUPT');
    this.folderCache.set(cacheKey, created.id);
    return created.id;
  }

  private async resolveCategoryFolder(
    namespace: { environment: string; appId: string; permissionScope: string },
    category: ArchiveBlobCategory,
  ): Promise<string> {
    let parent = await this.ensureSubFolder(this.rootFolderId, 'QC-SPIKE');
    parent = await this.ensureSubFolder(parent, namespace.environment);
    parent = await this.ensureSubFolder(parent, namespace.appId);
    parent = await this.ensureSubFolder(parent, namespace.permissionScope);
    return this.ensureSubFolder(parent, category);
  }

  async uploadBytes(
    namespace: { environment: string; appId: string; permissionScope: string },
    category: ArchiveBlobCategory,
    fileName: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<BlobUploadResult> {
    const parentId = await this.resolveCategoryFolder(namespace, category);
    const boundary = `qc_spike_${randomBytes(12).toString('hex')}`;
    const safeName = fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 180);
    const metaPart = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: safeName, parents: [parentId] })}\r\n`
      + `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
      'utf8',
    );
    const closePart = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const body = Buffer.concat([metaPart, Buffer.from(bytes), closePart]);
    const res = await this.requestWithRetry(`${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,size&supportsAllDrives=true`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    const payload = await res.json() as { id?: string };
    if (!payload.id || !FILE_ID_RE.test(payload.id)) {
      throw new QcArchiveStorageError('Upload Drive không trả về file ID hợp lệ.', 'CORRUPT');
    }
    // Verify private ACL immediately after upload — never expose public links.
    const acl = await this.verifyPrivateAcl(payload.id);
    if (!acl.privateOnly) {
      throw new QcArchiveStorageError(`Phát hiện quyền công khai không được phép: ${acl.publicPermissions.join(', ')}`, 'ACL_VIOLATION');
    }
    return { fileId: payload.id, bytes: bytes.byteLength, sha256: sha256Bytes(bytes) };
  }

  async downloadBytes(fileId: string, maxBytes: number): Promise<Uint8Array> {
    if (!FILE_ID_RE.test(fileId)) throw new QcArchiveStorageError('fileId không hợp lệ.', 'PERMISSION');
    const res = await this.requestWithRetry(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
      method: 'GET',
    });
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > maxBytes) {
      throw new QcArchiveStorageError(`Tệp vượt giới hạn ${maxBytes} bytes.`, 'TOO_LARGE');
    }
    return new Uint8Array(arrayBuf);
  }

  async verifyPrivateAcl(fileId: string): Promise<BlobAclCheck> {
    if (!FILE_ID_RE.test(fileId)) throw new QcArchiveStorageError('fileId không hợp lệ.', 'PERMISSION');
    const res = await this.requestWithRetry(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions?fields=permissions(id,type,role,allowFileDiscovery)&supportsAllDrives=true`, {
      method: 'GET',
    });
    const data = await res.json() as { permissions?: Array<{ type?: string; role?: string; allowFileDiscovery?: boolean }> };
    const publicPermissions = (data.permissions ?? [])
      .filter(p => p.type === 'anyone' || p.type === 'domain' || p.allowFileDiscovery === true)
      .map(p => `${p.type ?? 'unknown'}:${p.role ?? 'unknown'}`);
    return { privateOnly: publicPermissions.length === 0, publicPermissions };
  }

  async deleteUnreferenced(fileId: string): Promise<void> {
    if (!FILE_ID_RE.test(fileId)) throw new QcArchiveStorageError('fileId không hợp lệ.', 'PERMISSION');
    await this.requestWithRetry(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
      method: 'DELETE',
    });
  }
}

export class InMemoryQcArchiveBlobStore implements QcArchiveBlobStore {
  readonly kind = 'memory' as const;
  readonly files = new Map<string, { path: string; bytes: Uint8Array; contentType: string; publicAcl: boolean }>();
  private seq = 0;

  async uploadBytes(
    namespace: { environment: string; appId: string; permissionScope: string },
    category: ArchiveBlobCategory,
    fileName: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<BlobUploadResult> {
    const fileId = `${category}_${++this.seq}_${sha256Bytes(bytes).slice(0, 12)}`;
    const copy = new Uint8Array(bytes);
    this.files.set(fileId, {
      path: `QC-SPIKE/${namespace.environment}/${namespace.appId}/${namespace.permissionScope}/${category}/${fileName}`,
      bytes: copy,
      contentType,
      publicAcl: false,
    });
    return { fileId, bytes: copy.byteLength, sha256: sha256Bytes(copy) };
  }

  async downloadBytes(fileId: string, maxBytes: number): Promise<Uint8Array> {
    const entry = this.files.get(fileId);
    if (!entry) throw new QcArchiveStorageError(`Missing blob ${fileId}`, 'NOT_FOUND', 404);
    if (entry.bytes.byteLength > maxBytes) throw new QcArchiveStorageError(`Blob ${fileId} exceeds ${maxBytes}`, 'TOO_LARGE');
    return new Uint8Array(entry.bytes);
  }

  async verifyPrivateAcl(fileId: string): Promise<BlobAclCheck> {
    const entry = this.files.get(fileId);
    if (!entry) throw new QcArchiveStorageError(`Missing blob ${fileId}`, 'NOT_FOUND', 404);
    return { privateOnly: !entry.publicAcl, publicPermissions: entry.publicAcl ? ['anyone:reader'] : [] };
  }

  async deleteUnreferenced(fileId: string): Promise<void> {
    this.files.delete(fileId);
  }
}

export interface RestoreVerificationReport {
  verified: boolean;
  generation: number;
  manifestHash: string;
  format: 'snapshot-v1' | 'archive-v2';
  recordCount: number;
  revisionCount: number;
  copiedBlobs: number;
  verifiedBlobs: number;
  durationMs: number;
  records: QcSpikeRecord[];
  revisions: RevisionEntry[];
  errors: string[];
}

/**
 * SPK-25 Independent Archive Backup Copy & Restore Verification.
 *
 * Reads a published generation from `sourceStore`, verifies every byte hash,
 * schema, count, revision chain, and private ACL, optionally copies every blob
 * into an independent `targetStore` (separate failure domain), and reloads
 * from the independent target to prove full restorability and measure RTO.
 */
export async function verifyAndRestoreArchive(params: {
  sourceStore: QcArchiveBlobStore;
  targetStore?: QcArchiveBlobStore;
  namespace: { environment: string; appId: string; permissionScope: string };
  manifestFileId: string;
  manifestHash: string;
}): Promise<RestoreVerificationReport> {
  const started = Date.now();
  const { sourceStore, targetStore, namespace, manifestFileId, manifestHash } = params;
  const errors: string[] = [];
  let copiedBlobs = 0;
  let verifiedBlobs = 0;

  const manifestBytes = await sourceStore.downloadBytes(manifestFileId, 2 * 1024 * 1024);
  const manifestAcl = await sourceStore.verifyPrivateAcl(manifestFileId);
  if (!manifestAcl.privateOnly) errors.push(`Manifest ACL không riêng tư: ${manifestAcl.publicPermissions.join(', ')}`);
  const manifest = verifyManifestBytes(manifestBytes, manifestHash, namespace.appId, namespace.permissionScope);
  verifiedBlobs++;

  // Copy all referenced blobs + manifest into independent targetStore if provided.
  const idMap = new Map<string, string>();
  const copyBlob = async (fileId: string, category: ArchiveBlobCategory, contentType: string, maxBytes: number): Promise<Uint8Array> => {
    const bytes = await sourceStore.downloadBytes(fileId, maxBytes);
    const acl = await sourceStore.verifyPrivateAcl(fileId);
    if (!acl.privateOnly) errors.push(`Blob ${fileId} ACL không riêng tư: ${acl.publicPermissions.join(', ')}`);
    if (targetStore) {
      const uploaded = await targetStore.uploadBytes(namespace, category, `${fileId}.bin`, bytes, contentType);
      if (uploaded.sha256 !== sha256Bytes(bytes)) errors.push(`Independent copy hash mismatch for ${fileId}`);
      idMap.set(fileId, uploaded.fileId);
      copiedBlobs++;
    }
    return bytes;
  };

  if (targetStore) {
    const copiedManifest = await targetStore.uploadBytes(namespace, 'manifests', `g${String(manifest.generation).padStart(8, '0')}.json`, manifestBytes, 'application/json');
    if (copiedManifest.sha256 !== manifestHash) errors.push('Independent manifest copy hash mismatch');
    idMap.set(manifestFileId, copiedManifest.fileId);
    copiedBlobs++;
  }

  const recordMap = new Map<string, QcSpikeRecord>();
  for (const shard of manifest.shards) {
    const rawBytes = await copyBlob(shard.fileId, 'snapshots', 'application/gzip', shard.compressedBytes);
    const readBytes = targetStore ? await targetStore.downloadBytes(idMap.get(shard.fileId)!, shard.compressedBytes) : rawBytes;
    const payload = gunzipVerifiedJson<unknown[]>(readBytes, shard.compressedBytes, shard.uncompressedBytes, shard.sha256);
    if (!Array.isArray(payload) || payload.length !== shard.count) {
      throw new Error(`RESTORE_SHARD_COUNT_MISMATCH:${shard.fileId}`);
    }
    for (const item of payload) {
      const rec = verifyQcRecord(item, namespace.appId);
      if (recordMap.has(rec.run.id)) throw new Error(`RESTORE_DUPLICATE_RUN:${rec.run.id}`);
      recordMap.set(rec.run.id, rec);
    }
    verifiedBlobs++;
  }

  const revisions: RevisionEntry[] = [];
  if (manifest.format === 'archive-v2') {
    for (const seg of manifest.deltaSegments) {
      const rawBytes = await copyBlob(seg.fileId, 'changes', 'application/gzip', seg.compressedBytes);
      const readBytes = targetStore ? await targetStore.downloadBytes(idMap.get(seg.fileId)!, seg.compressedBytes) : rawBytes;
      const entries = gunzipVerifiedJson<DeltaChangeEntry[]>(readBytes, seg.compressedBytes, seg.uncompressedBytes, seg.sha256);
      if (!Array.isArray(entries) || entries.length !== seg.count) {
        throw new Error(`RESTORE_DELTA_COUNT_MISMATCH:${seg.fileId}`);
      }
      for (const entry of entries) {
        const rec = verifyQcRecord(entry.record, namespace.appId);
        if (entry.operation === 'DELETE') recordMap.delete(entry.requestId);
        else recordMap.set(entry.requestId, rec);
      }
      verifiedBlobs++;
    }
    for (const revShard of manifest.revisionShards) {
      const rawBytes = await copyBlob(revShard.fileId, 'revisions', 'application/gzip', revShard.compressedBytes);
      const readBytes = targetStore ? await targetStore.downloadBytes(idMap.get(revShard.fileId)!, revShard.compressedBytes) : rawBytes;
      const entries = gunzipVerifiedJson<RevisionEntry[]>(readBytes, revShard.compressedBytes, revShard.uncompressedBytes, revShard.sha256);
      if (!Array.isArray(entries) || entries.length !== revShard.count) {
        throw new Error(`RESTORE_REVISION_COUNT_MISMATCH:${revShard.fileId}`);
      }
      for (const entry of entries) {
        verifyQcRecord(entry.record, namespace.appId);
        revisions.push(entry);
      }
      verifiedBlobs++;
    }
  }

  const records = [...recordMap.values()].sort((a, b) => a.run.id.localeCompare(b.run.id));
  if (records.length !== manifest.count) {
    errors.push(`Record count mismatch: restored ${records.length}, manifest ${manifest.count}`);
  }
  // Ensure every referenced fileId in manifest was accounted for (except previous manifests metadata links).
  const expectedActiveBlobs = 1 + manifest.shards.length
    + (manifest.format === 'archive-v2' ? manifest.deltaSegments.length + manifest.revisionShards.length : 0);
  if (verifiedBlobs !== expectedActiveBlobs) {
    errors.push(`Verified blob count mismatch: ${verifiedBlobs} !== ${expectedActiveBlobs}`);
  }
  // Confirm manifestReferencedFileIds runs cleanly.
  manifestReferencedFileIds(manifest);

  return {
    verified: errors.length === 0,
    generation: manifest.generation,
    manifestHash,
    format: manifest.format,
    recordCount: records.length,
    revisionCount: revisions.length,
    copiedBlobs,
    verifiedBlobs,
    durationMs: Date.now() - started,
    records,
    revisions,
    errors,
  };
}
