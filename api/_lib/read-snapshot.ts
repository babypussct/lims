import { gunzipSync, gzipSync } from 'node:zlib';
import { getAuth } from 'firebase-admin/auth';
import {
  FieldPath, Timestamp, getFirestore,
  type Firestore, type Query, type QueryDocumentSnapshot, type QuerySnapshot,
} from 'firebase-admin/firestore';
import { fallbackRolePermissions } from './activity-notification-dispatch.js';
import { configuredBackupAppId } from './backup-contract.js';
import { initializeFirebaseAdminIfNeeded } from './firebase-admin.js';
import { sendFirestoreQuotaError } from './firestore-quota.js';
import { resolveStaffPermissions } from './qc-spike/auth.js';
import { sha256Bytes } from './qc-spike/contract.js';
import {
  DriveQcArchiveStore, QcArchiveStorageError, getQcSpikeDriveAccessToken, qcSpikeDriveFolderId, type QcArchiveBlobStore,
} from './qc-spike/storage.js';
import type { VercelRequest, VercelResponse } from './vercel-types.js';

/**
 * Read snapshots: compressed copies of slow-changing collections kept in the
 * private Google Drive archive folder. A browser takes the bulk from here and
 * asks Firestore only for what changed after `cursorMillis`, so opening the app
 * or a year-long report no longer bills one Firestore read per old document.
 *
 * Firestore stays the only source of truth. A snapshot is derived data: every
 * reader falls back to Firestore when it is missing, stale or unreadable.
 */
interface SnapshotDataset {
  collection: string;
  /** Only documents with this field value belong to the snapshot. */
  only?: { field: string; value: string };
  /** The collection sits under every document of this parent; rows are keyed `parentId/id`. */
  under?: 'reference_standards';
  /** Never broader than the Firestore Rules read condition of the collection. */
  permissions: readonly string[];
}

export const SNAPSHOT_DATASETS = {
  standards: {
    collection: 'reference_standards',
    permissions: ['standard_view', 'standard_audit_view', 'report_view'],
  },
  standard_requests: {
    collection: 'standard_requests',
    permissions: ['standard_edit', 'standard_approve', 'standard_log_view', 'standard_log_delete', 'report_view'],
  },
  print_jobs: { collection: 'print_jobs', permissions: ['sop_view', 'report_view'] },
  audit_logs: {
    collection: 'logs',
    only: { field: 'auditClass', value: 'BUSINESS' },
    permissions: ['report_view'],
  },
  requests: { collection: 'requests', permissions: ['sop_view', 'report_view'] },
  standard_usages: {
    collection: 'standard_usages',
    permissions: ['standard_log_view', 'standard_log_delete', 'standard_edit', 'standard_approve'],
  },
  standard_code_registry: { collection: 'standard_code_registry', permissions: ['standard_view', 'standard_edit'] },
  standard_logs: { collection: 'logs', under: 'reference_standards', permissions: ['standard_view'] },
} as const satisfies Record<string, SnapshotDataset>;

export type SnapshotDatasetName = keyof typeof SNAPSHOT_DATASETS;

export interface SnapshotPart { fileId: string; sha256: string; count: number; bytes: number }

export interface SnapshotPointer {
  version: 1;
  dataset: SnapshotDatasetName;
  generation: number;
  cursorMillis: number;
  count: number;
  builtAt: string;
  parts: SnapshotPart[];
  /** Files of the generation before, kept for readers that are mid-download. */
  previousFileIds: string[];
}

type Row = [id: string, data: Record<string, unknown>];

const POINTER_COLLECTION = 'read_snapshots';
export const READ_SNAPSHOT_FLAG = 'readPathDriveSnapshot';
const PAGE_SIZE = 500;
const RAW_PART_BYTES = 6 * 1024 * 1024;
/** Vercel refuses response bodies above 4.5 MB. */
const MAX_PART_BYTES = 4 * 1024 * 1024;
/** Commit times and `lastUpdated` can differ slightly; re-read a small overlap. */
const DELTA_OVERLAP_MS = 60_000;
/** Spreads the first builds over several nights instead of one large burst. */
const FULL_READ_BUDGET_PER_RUN = 8_000;
const PART_CACHE_MAX_BYTES = 24 * 1024 * 1024;

export function encodeSnapshotValue(value: unknown): unknown {
  if (value instanceof Timestamp) return { $ts: [value.seconds, value.nanoseconds] };
  if (Array.isArray(value)) return value.map(encodeSnapshotValue);
  if (value && typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value) as unknown;
    // References, bytes and geo points do not occur in these collections. Stop
    // instead of publishing a value the browser would read as something else.
    if (prototype !== Object.prototype && prototype !== null) throw new Error('SNAPSHOT_UNSUPPORTED_VALUE');
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encodeSnapshotValue(item)]));
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('SNAPSHOT_UNSUPPORTED_VALUE');
  return value;
}

function updatedMillis(data: Record<string, unknown>): number {
  const encoded = (data['lastUpdated'] as { $ts?: [number, number] } | undefined)?.$ts;
  return encoded ? encoded[0] * 1000 + Math.floor(encoded[1] / 1e6) : 0;
}

function splitParts(rows: Row[]): Buffer[] {
  const parts: string[][] = [[]];
  let size = 0;
  for (const row of rows) {
    const json = JSON.stringify(row);
    if (size > 0 && size + json.length > RAW_PART_BYTES) { parts.push([]); size = 0; }
    parts[parts.length - 1].push(json);
    size += json.length;
  }
  return parts.map(lines => gzipSync(`[${lines.join(',')}]`));
}

function readPart(bytes: Uint8Array, part: SnapshotPart): Row[] {
  if (sha256Bytes(bytes) !== part.sha256) throw new Error('SNAPSHOT_CORRUPT');
  const rows = JSON.parse(gunzipSync(bytes).toString('utf8')) as Row[];
  if (rows.length !== part.count) throw new Error('SNAPSHOT_CORRUPT');
  return rows;
}

export interface SnapshotRefreshResult {
  dataset: SnapshotDatasetName;
  mode: 'full' | 'delta' | 'unchanged' | 'deferred';
  reads: number;
  count: number;
}

export async function readSnapshotPointer(db: Firestore, appId: string, dataset: SnapshotDatasetName): Promise<SnapshotPointer | null> {
  const snap = await db.doc(`artifacts/${appId}/${POINTER_COLLECTION}/${dataset}`).get();
  const pointer = snap.data() as SnapshotPointer | undefined;
  return pointer?.version === 1 && Array.isArray(pointer.parts) && pointer.cursorMillis > 0 ? pointer : null;
}

/**
 * Usage logs under each standard often carry no change date of their own. Every
 * write that touches one also dates the standard, its entry in the shared usage
 * journal, or an audited code-sync batch, so those name the logs to read again.
 */
async function standardsWithChangedLogs(db: Firestore, appId: string, since: Timestamp): Promise<{ ids: Set<string>; reads: number }> {
  const at = (name: string) => db.collection(`artifacts/${appId}/${name}`);
  const [standards, usages, batches] = await Promise.all([
    at('reference_standards').where('lastUpdated', '>', since).select().get(),
    at('standard_usages').where('lastUpdated', '>', since).select('standardId').get(),
    at('standard_code_sync_batches').where('createdAt', '>', since).get(),
  ]);
  const ids = new Set(standards.docs.map(row => row.id));
  for (const row of usages.docs) ids.add(String(row.get('standardId') ?? ''));
  for (const row of batches.docs) {
    for (const change of (row.get('changes') ?? []) as { collection?: string; documentId?: string }[]) {
      if (change.collection === 'reference_standard_logs') ids.add(String(change.documentId ?? '').split('::')[0]);
    }
  }
  ids.delete('');
  return { ids, reads: standards.size + usages.size + batches.size };
}

/**
 * Brings one snapshot up to date. The usual run reads only documents changed
 * since the last one. The row count is then compared with Firestore, because a
 * hard-deleted document leaves no trace in a "changed since" query.
 */
export async function refreshSnapshot(
  db: Firestore,
  store: QcArchiveBlobStore,
  appId: string,
  dataset: SnapshotDatasetName,
  mayReadAll: (documents: number) => boolean = () => true,
): Promise<SnapshotRefreshResult> {
  const definition: SnapshotDataset = SNAPSHOT_DATASETS[dataset];
  const collection = db.collection(`artifacts/${appId}/${definition.collection}`);
  // A path range keeps the main `logs` collection, which shares the name, out of the group.
  const scoped: Query = definition.under
    ? db.collectionGroup(definition.collection)
      .where(FieldPath.documentId(), '>', db.doc(`artifacts/${appId}/${definition.under}/!`))
      .where(FieldPath.documentId(), '<', db.doc(`artifacts/${appId}/${definition.under}!/!`))
    : definition.only
      ? collection.where(definition.only.field, '==', definition.only.value)
      : collection;
  const rowId = (row: QueryDocumentSnapshot) => definition.under ? `${row.ref.parent.parent!.id}/${row.id}` : row.id;
  const startedAt = Date.now();
  const previous = await readSnapshotPointer(db, appId, dataset);
  let reads = 1;
  const countAll = async () => {
    const total = (await scoped.count().get()).data().count;
    reads += Math.max(1, Math.ceil(total / 1000));
    return total;
  };

  const rows = new Map<string, Record<string, unknown>>();
  let mode: SnapshotRefreshResult['mode'] = 'full';
  if (previous) {
    try {
      for (const part of previous.parts) {
        for (const [id, data] of readPart(await store.downloadBytes(part.fileId, MAX_PART_BYTES), part)) rows.set(id, data);
      }
      const since = Timestamp.fromMillis(previous.cursorMillis - DELTA_OVERLAP_MS);
      let changed: QueryDocumentSnapshot[];
      let differs = false;
      if (definition.under) {
        const parents = await standardsWithChangedLogs(db, appId, since);
        const logs = await Promise.all([...parents.ids].map(id =>
          db.collection(`artifacts/${appId}/${definition.under}/${id}/${definition.collection}`).get()));
        changed = logs.flatMap(log => log.docs);
        reads += parents.reads + logs.reduce((sum, log) => sum + Math.max(1, log.size), 0);
        // Publish even when no log differs: a newer cursor spares every reader these parents.
        differs = parents.ids.size > 0;
      } else {
        changed = (await collection.where('lastUpdated', '>', since).get()).docs;
        reads += changed.length;
      }
      for (const row of changed) {
        const id = rowId(row);
        const data = encodeSnapshotValue(row.data()) as Record<string, unknown>;
        const belongs = !definition.only || data[definition.only.field] === definition.only.value;
        if (belongs ? JSON.stringify(rows.get(id)) === JSON.stringify(data) : !rows.has(id)) continue;
        differs = true;
        if (belongs) rows.set(id, data); else rows.delete(id);
      }
      if (await countAll() === rows.size) {
        if (!differs) return { dataset, mode: 'unchanged', reads, count: rows.size };
        mode = 'delta';
      }
    } catch (error) {
      // Only an unreadable file is worth a rebuild. A Firestore failure (quota,
      // network) must stop here rather than trigger a much larger read.
      const unreadable = error instanceof QcArchiveStorageError
        ? error.code === 'NOT_FOUND' || error.code === 'TOO_LARGE'
        : error instanceof Error && error.message === 'SNAPSHOT_CORRUPT';
      if (!unreadable) throw error;
    }
  }

  if (mode === 'full') {
    const total = await countAll();
    if (!mayReadAll(total)) return { dataset, mode: 'deferred', reads, count: total };
    rows.clear();
    let last: QueryDocumentSnapshot | null = null;
    for (;;) {
      const ordered: Query = scoped.orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
      const page: QuerySnapshot = await (last === null ? ordered : ordered.startAfter(last)).get();
      reads += page.size;
      for (const row of page.docs) rows.set(rowId(row), encodeSnapshotValue(row.data()) as Record<string, unknown>);
      if (page.size < PAGE_SIZE) break;
      last = page.docs[page.size - 1];
    }
  }

  // The newest change this run has seen. A date in the future (wrong clock on a
  // workstation) is ignored: used as a cursor it would hide later changes.
  // Rows found through their parents have no reliable date: use the start of this run.
  const cursorMillis = definition.under ? startedAt - DELTA_OVERLAP_MS
    : [...rows.values()].map(updatedMillis).filter(time => time <= startedAt)
      .reduce((newest, time) => Math.max(newest, time), Math.max(1, previous?.cursorMillis ?? 0));
  const generation = (previous?.generation ?? 0) + 1;
  const namespace = { environment: process.env['VERCEL_ENV'] || 'local', appId, permissionScope: 'read-snapshots' };
  const parts: SnapshotPart[] = [];
  let published = 0;
  for (const bytes of splitParts([...rows.entries()])) {
    if (bytes.byteLength > MAX_PART_BYTES) throw new Error('SNAPSHOT_PART_TOO_LARGE');
    const count = (JSON.parse(gunzipSync(bytes).toString('utf8')) as Row[]).length;
    const file = await store.uploadBytes(namespace, 'snapshots', `${dataset}-g${generation}-${parts.length}.json.gz`, bytes, 'application/gzip');
    parts.push({ fileId: file.fileId, sha256: file.sha256, count, bytes: bytes.byteLength });
    published += count;
  }
  if (published !== rows.size) throw new Error('SNAPSHOT_SPLIT_MISMATCH');

  const pointer: SnapshotPointer = {
    version: 1, dataset, generation, cursorMillis, count: rows.size,
    builtAt: new Date().toISOString(), parts, previousFileIds: previous?.parts.map(part => part.fileId) ?? [],
  };
  // Published last: until this write every reader still uses the old files.
  await db.doc(`artifacts/${appId}/${POINTER_COLLECTION}/${dataset}`).set(pointer);
  for (const fileId of previous?.previousFileIds ?? []) {
    await store.deleteUnreferenced(fileId).catch(() => undefined);
  }
  return { dataset, mode, reads, count: rows.size };
}

/** Nightly maintenance. Does nothing until the read path is switched on. */
export async function refreshReadSnapshots(
  db: Firestore,
  appId: string,
  openStore: () => Promise<QcArchiveBlobStore> = () => openDriveStore(db, appId),
): Promise<SnapshotRefreshResult[]> {
  const config = (await db.doc(`artifacts/${appId}/config/system`).get()).data() ?? {};
  const canary = config['readPathCanaryUids'];
  if (config[READ_SNAPSHOT_FLAG] !== true && !(Array.isArray(canary) && canary.length > 0)) return [];

  const store = await openStore();
  const results: SnapshotRefreshResult[] = [];
  let budget = FULL_READ_BUDGET_PER_RUN;
  let builtAny = false;
  for (const dataset of Object.keys(SNAPSHOT_DATASETS) as SnapshotDatasetName[]) {
    results.push(await refreshSnapshot(db, store, appId, dataset, documents => {
      if (builtAny && documents > budget) return false;
      builtAny = true;
      budget -= documents;
      return true;
    }));
  }
  return results;
}

let driveToken: { value: string; expiresAt: number } | null = null;
async function openDriveStore(db: Firestore, appId: string): Promise<QcArchiveBlobStore> {
  if (!driveToken || driveToken.expiresAt < Date.now()) {
    driveToken = { value: await getQcSpikeDriveAccessToken(fetch, { db, appId }), expiresAt: Date.now() + 45 * 60_000 };
  }
  return new DriveQcArchiveStore(driveToken.value, qcSpikeDriveFolderId());
}

const partCache = new Map<string, Uint8Array>();
async function cachedPart(part: SnapshotPart, openStore: () => Promise<QcArchiveBlobStore>): Promise<Uint8Array> {
  const cached = partCache.get(part.fileId);
  if (cached) return cached;
  const bytes = await (await openStore()).downloadBytes(part.fileId, MAX_PART_BYTES);
  if (sha256Bytes(bytes) !== part.sha256) throw new Error('SNAPSHOT_CORRUPT');
  partCache.set(part.fileId, bytes);
  let total = [...partCache.values()].reduce((sum, item) => sum + item.byteLength, 0);
  for (const [key, item] of partCache) {
    if (total <= PART_CACHE_MAX_BYTES) break;
    partCache.delete(key);
    total -= item.byteLength;
  }
  return bytes;
}

/** Managers, or staff holding one of the dataset's permissions. Everyone else keeps reading Firestore. */
export function canReadSnapshot(
  dataset: SnapshotDatasetName,
  profile: Record<string, unknown> | undefined,
  rolePermissions: readonly string[],
): boolean {
  if (!profile || profile['accountAnonymizedAt'] != null) return false;
  if (profile['role'] === 'manager') return true;
  if (profile['role'] !== 'staff') return false;
  const granted = resolveStaffPermissions(profile, rolePermissions);
  return SNAPSHOT_DATASETS[dataset].permissions.some(permission => granted.includes(permission));
}

export interface ReadSnapshotDeps {
  db?: Firestore;
  appId?: string;
  verifyIdToken?: (token: string) => Promise<{ uid: string }>;
  openStore?: () => Promise<QcArchiveBlobStore>;
}

/**
 * GET ?dataset=…                    -> what the current snapshot contains
 * GET ?dataset=…&generation=…&part=… -> one gzip part of exactly that snapshot
 */
export async function handleReadSnapshot(req: VercelRequest, res: VercelResponse, deps: ReadSnapshotDeps = {}): Promise<unknown> {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Allow', 'GET');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method Not Allowed' });
  const dataset = String(req.query['dataset'] ?? '') as SnapshotDatasetName;
  if (!Object.hasOwn(SNAPSHOT_DATASETS, dataset)) return res.status(400).json({ error: 'Bộ dữ liệu không hợp lệ.' });
  const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
  if (!token) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });

  try {
    if (!deps.db) initializeFirebaseAdminIfNeeded();
    const db = deps.db ?? getFirestore();
    const appId = deps.appId ?? configuredBackupAppId();
    let uid: string;
    try {
      uid = (await (deps.verifyIdToken ?? (value => getAuth().verifyIdToken(value, true)))(token)).uid;
    } catch {
      return res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
    }
    const profile = (await db.doc(`artifacts/${appId}/users/${uid}`).get()).data();
    const roleId = profile?.['role'] === 'staff' && typeof profile['roleId'] === 'string' ? profile['roleId'] : '';
    let rolePermissions: string[] = [];
    if (roleId) {
      const role = await db.doc(`artifacts/${appId}/roles_config/${roleId}`).get();
      const configured = role.data()?.['permissions'] as unknown;
      rolePermissions = role.exists
        ? (Array.isArray(configured) ? configured.filter((item): item is string => typeof item === 'string') : [])
        : fallbackRolePermissions(roleId);
    }
    if (!canReadSnapshot(dataset, profile, rolePermissions)) return res.status(403).json({ error: 'Không có quyền đọc dữ liệu này.' });

    const pointer = await readSnapshotPointer(db, appId, dataset);
    if (!pointer) return res.status(404).json({ error: 'Chưa có bản chụp dữ liệu.' });
    if (req.query['part'] === undefined) {
      return res.status(200).json({
        dataset, generation: pointer.generation, cursorMillis: pointer.cursorMillis,
        count: pointer.count, builtAt: pointer.builtAt, parts: pointer.parts.length,
      });
    }
    const part = pointer.parts[Number(req.query['part'])];
    if (Number(req.query['generation']) !== pointer.generation) return res.status(409).json({ error: 'Bản chụp vừa được thay mới.' });
    if (!part) return res.status(400).json({ error: 'Phần dữ liệu không hợp lệ.' });
    const bytes = await cachedPart(part, deps.openStore ?? (() => openDriveStore(db, appId)));
    res.setHeader('Content-Type', 'application/octet-stream');
    return res.status(200).send(Buffer.from(bytes));
  } catch (error) {
    console.error('[ReadSnapshot] Request failed:', error instanceof Error ? error.message : error);
    if (sendFirestoreQuotaError(res, error)) return;
    return res.status(503).json({ error: 'Chưa đọc được bản chụp dữ liệu.' });
  }
}
