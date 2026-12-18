import {
  requireCurrent,
  scopeKey,
  verifyGeneration,
  type ArchiveAccess,
  type ArchiveGeneration,
  type ArchiveScope,
} from './qc-spike-repository';
import { canonicalJson, verifyQcRecord, type QcSpikeRecord } from './qc-spike-record';

const DB_VERSION = 2;
const STORE_GENERATIONS = 'generations';
const STORE_STAGING = 'staging';
const STORE_SYNC_STATE = 'syncState';
const CHANNEL_NAME = 'lims_qc_spike_archive_sync_v1';

interface StoredGeneration {
  key: string;
  data: ArchiveGeneration;
  digest: string;
}

interface StagedShardRow {
  stagingKey: string;
  scopeKey: string;
  generation: number;
  shardId: string;
  records: QcSpikeRecord[];
}

export interface StoredSyncState {
  key: string;
  generation: number | null;
  etag: string | null;
  lastCheckedAtMs: number;
  lastSyncedAtIso: string | null;
  complete: boolean;
}

export type ArchiveTabPayload =
  | { type: 'ACTIVATED'; scopeKey: string; generation: number }
  | { type: 'PURGED'; scopeKey: string | 'ALL' };

export type ArchiveTabEvent = ArchiveTabPayload & { tabId: string };

// Local integrity only. This detects corruption, including provenance changes
// omitted from qcRevision. It does not authenticate a client-controlled database.
async function storedDigest(key: string, data: ArchiveGeneration): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson({ key, data }));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
}

function normalizeDbError(error: unknown, fallback: string): Error {
  if (error instanceof Error) {
    if (error.name === 'QuotaExceededError' || /quota/i.test(error.message)) {
      return new Error('ARCHIVE_STORAGE_QUOTA');
    }
    return error;
  }
  return new Error(fallback);
}

/**
 * Scoped IndexedDB archive store (schema v2) with:
 * - Atomic CAS generation activation and full-generation SHA-256 integrity digest
 * - Safe schema migration (v1 -> v2) and corrupt-cache rebuild
 * - Sharded staging before atomic activation (avoids partial updates)
 * - BroadcastChannel multi-tab coordination (prevents stale tab overwrites)
 * - Quota/eviction error normalization and logout/shared-device full purge
 */
export class QcSpikeIndexedDb {
  private dbPromise: Promise<IDBDatabase> | undefined;
  private channel: BroadcastChannel | undefined;
  private readonly tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  private readonly listeners = new Set<(event: ArchiveTabEvent) => void>();

  constructor(
    private readonly factory: IDBFactory = indexedDB,
    private readonly dbName = 'lims_qc_spike_archive_v1',
  ) {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (ev: MessageEvent<ArchiveTabEvent>) => {
          const msg = ev.data;
          if (!msg || msg.tabId === this.tabId) return;
          for (const listener of this.listeners) {
            try { listener(msg); } catch { /* listener errors must not break channel */ }
          }
        };
      } catch {
        this.channel = undefined;
      }
    }
  }

  onTabEvent(listener: (event: ArchiveTabEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private broadcast(event: ArchiveTabPayload): void {
    try {
      this.channel?.postMessage({ ...event, tabId: this.tabId } as ArchiveTabEvent);
    } catch {
      // BroadcastChannel is best-effort multi-tab coordination.
    }
  }

  close(): void {
    try { this.channel?.close(); } catch { /* ignore */ }
    this.channel = undefined;
    if (this.dbPromise) {
      void this.dbPromise.then(db => db.close()).catch(() => undefined);
      this.dbPromise = undefined;
    }
  }

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.factory.open(this.dbName, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_GENERATIONS)) {
          db.createObjectStore(STORE_GENERATIONS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_STAGING)) {
          const staging = db.createObjectStore(STORE_STAGING, { keyPath: 'stagingKey' });
          staging.createIndex('byScopeGen', ['scopeKey', 'generation'], { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_SYNC_STATE)) {
          db.createObjectStore(STORE_SYNC_STATE, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          this.dbPromise = undefined;
        };
        resolve(request.result);
      };
      request.onerror = () => reject(normalizeDbError(request.error, 'ARCHIVE_DB_OPEN_FAILED'));
      request.onblocked = () => reject(new Error('ARCHIVE_DB_BLOCKED'));
    }).catch(error => { this.dbPromise = undefined; throw normalizeDbError(error, 'ARCHIVE_DB_OPEN_FAILED'); });
    return this.dbPromise;
  }

  async read(access: ArchiveAccess): Promise<ArchiveGeneration | null> {
    const key = requireCurrent(access);
    const check = () => { if (requireCurrent(access) !== key) throw new Error('ARCHIVE_ACCESS_CHANGED'); };
    const scope = { ...access.scope };
    const db = await this.open();
    check();
    const stored = await new Promise<StoredGeneration | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_GENERATIONS, 'readonly');
      const request = tx.objectStore(STORE_GENERATIONS).get(key);
      tx.oncomplete = () => resolve(request.result as StoredGeneration | undefined);
      tx.onabort = () => reject(normalizeDbError(tx.error, 'ARCHIVE_READ_FAILED'));
    });
    check();
    if (!stored) return null;
    if (stored.key !== key || typeof stored.digest !== 'string'
      || await storedDigest(key, stored.data) !== stored.digest) {
      throw new Error('ARCHIVE_CACHE_INTEGRITY');
    }
    check();
    const generation = await verifyGeneration(scope, stored.data);
    check();
    return generation;
  }

  /**
   * Safe read with automatic corrupt-cache recovery: if local integrity check fails
   * (e.g. legacy unhashed entry or browser storage corruption), purges ONLY the
   * corrupted local entry and returns null so the caller reloads cleanly from server.
   */
  async readOrRebuild(access: ArchiveAccess): Promise<{ generation: ArchiveGeneration | null; rebuilt: boolean }> {
    try {
      return { generation: await this.read(access), rebuilt: false };
    } catch (error) {
      if (error instanceof Error && (error.message === 'ARCHIVE_CACHE_INTEGRITY' || error.message === 'INVALID_ARCHIVE_GENERATION')) {
        await this.purge(access.scope);
        return { generation: null, rebuilt: true };
      }
      throw error;
    }
  }

  async stageShard(
    access: ArchiveAccess,
    generation: number,
    shardId: string,
    records: readonly QcSpikeRecord[],
  ): Promise<void> {
    const key = requireCurrent(access);
    const check = () => { if (requireCurrent(access) !== key) throw new Error('ARCHIVE_ACCESS_CHANGED'); };
    const verified: QcSpikeRecord[] = [];
    for (const rec of records) {
      verified.push(await verifyQcRecord(structuredClone(rec), access.scope.appId));
    }
    check();
    const db = await this.open();
    check();
    const row: StagedShardRow = {
      stagingKey: `${key}|${generation}|${shardId}`,
      scopeKey: key,
      generation,
      shardId,
      records: verified,
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_STAGING, 'readwrite');
      tx.objectStore(STORE_STAGING).put(row);
      tx.oncomplete = () => {
        try { check(); resolve(); } catch (err) { reject(err); }
      };
      tx.onabort = () => reject(normalizeDbError(tx.error, 'ARCHIVE_STAGE_FAILED'));
    });
  }

  async activateStaged(
    access: ArchiveAccess,
    meta: { generation: number; manifestHash: string; complete: boolean; expectedCount: number },
    expectedGeneration: number | null,
  ): Promise<ArchiveGeneration> {
    const key = requireCurrent(access);
    const check = () => { if (requireCurrent(access) !== key) throw new Error('ARCHIVE_ACCESS_CHANGED'); };
    const db = await this.open();
    check();
    const stagedRows = await new Promise<StagedShardRow[]>((resolve, reject) => {
      const tx = db.transaction(STORE_STAGING, 'readonly');
      const idx = tx.objectStore(STORE_STAGING).index('byScopeGen');
      const req = idx.getAll([key, meta.generation]);
      tx.oncomplete = () => resolve((req.result as StagedShardRow[]) ?? []);
      tx.onabort = () => reject(normalizeDbError(tx.error, 'ARCHIVE_STAGE_READ_FAILED'));
    });
    check();
    const records = stagedRows.flatMap(r => r.records);
    const candidate: ArchiveGeneration = {
      generation: meta.generation,
      manifestHash: meta.manifestHash,
      complete: meta.complete,
      count: meta.expectedCount,
      records,
    };
    await this.activate(access, candidate, expectedGeneration);
    await this.clearStaging(access.scope, meta.generation).catch(() => undefined);
    return candidate;
  }

  async clearStaging(scope: ArchiveScope, generation?: number): Promise<void> {
    const key = scopeKey(scope);
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_STAGING, 'readwrite');
      const store = tx.objectStore(STORE_STAGING);
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        const row = cursor.value as StagedShardRow;
        if (row.scopeKey === key && (generation === undefined || row.generation === generation)) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(normalizeDbError(tx.error, 'ARCHIVE_STAGE_CLEAR_FAILED'));
    });
  }

  async activate(access: ArchiveAccess, candidate: ArchiveGeneration, expectedGeneration: number | null): Promise<void> {
    const key = requireCurrent(access);
    const check = () => { if (requireCurrent(access) !== key) throw new Error('ARCHIVE_ACCESS_CHANGED'); };
    const scope = { ...access.scope };
    // Clone before validation so callers cannot mutate the verified candidate while awaiting I/O.
    const data = await verifyGeneration(scope, structuredClone(candidate));
    const digest = await storedDigest(key, data);
    check();
    const db = await this.open();
    check();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_GENERATIONS, 'readwrite');
      const store = tx.objectStore(STORE_GENERATIONS);
      const read = store.get(key);
      let reason: Error | undefined;
      read.onsuccess = () => {
        try {
          check();
          const old = read.result as StoredGeneration | undefined;
          const current = old?.data.generation ?? null;
          if (current !== expectedGeneration || (current !== null && data.generation <= current)) {
            throw new Error('ARCHIVE_GENERATION_CONFLICT');
          }
          store.put({ key, data, digest } satisfies StoredGeneration);
        } catch (error) {
          reason = normalizeDbError(error, 'ARCHIVE_ACTIVATION_FAILED');
          tx.abort();
        }
      };
      tx.oncomplete = () => {
        try { check(); resolve(); } catch (error) { reject(error); }
      };
      tx.onabort = () => reject(reason ?? normalizeDbError(tx.error, 'ARCHIVE_ACTIVATION_FAILED'));
    });
    this.broadcast({ type: 'ACTIVATED', scopeKey: key, generation: data.generation });
  }

  async readSyncState(access: ArchiveAccess): Promise<StoredSyncState | null> {
    const key = requireCurrent(access);
    const db = await this.open();
    return new Promise<StoredSyncState | null>((resolve, reject) => {
      const tx = db.transaction(STORE_SYNC_STATE, 'readonly');
      const req = tx.objectStore(STORE_SYNC_STATE).get(key);
      tx.oncomplete = () => resolve((req.result as StoredSyncState | undefined) ?? null);
      tx.onabort = () => reject(normalizeDbError(tx.error, 'ARCHIVE_SYNC_STATE_READ_FAILED'));
    });
  }

  async writeSyncState(access: ArchiveAccess, state: Omit<StoredSyncState, 'key'>): Promise<void> {
    const key = requireCurrent(access);
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SYNC_STATE, 'readwrite');
      tx.objectStore(STORE_SYNC_STATE).put({ key, ...state } satisfies StoredSyncState);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(normalizeDbError(tx.error, 'ARCHIVE_SYNC_STATE_WRITE_FAILED'));
    });
  }

  /** Logout/scope revocation may purge the prior scope without requiring a live session. */
  async purge(scope: ArchiveScope): Promise<void> {
    const key = scopeKey(scope);
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_GENERATIONS, STORE_STAGING, STORE_SYNC_STATE], 'readwrite');
      tx.objectStore(STORE_GENERATIONS).delete(key);
      tx.objectStore(STORE_SYNC_STATE).delete(key);
      const cursorReq = tx.objectStore(STORE_STAGING).openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        if ((cursor.value as StagedShardRow).scopeKey === key) cursor.delete();
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(normalizeDbError(tx.error, 'ARCHIVE_PURGE_FAILED'));
    });
    this.broadcast({ type: 'PURGED', scopeKey: key });
  }

  /** Shared-device / full logout cleanup: wipes all local archive scopes safely. */
  async purgeAll(): Promise<void> {
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_GENERATIONS, STORE_STAGING, STORE_SYNC_STATE], 'readwrite');
      tx.objectStore(STORE_GENERATIONS).clear();
      tx.objectStore(STORE_STAGING).clear();
      tx.objectStore(STORE_SYNC_STATE).clear();
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(normalizeDbError(tx.error, 'ARCHIVE_PURGE_ALL_FAILED'));
    });
    this.broadcast({ type: 'PURGED', scopeKey: 'ALL' });
  }

  static async purgeAllSafe(dbName = 'lims_qc_spike_archive_v1'): Promise<void> {
    if (typeof indexedDB === 'undefined') return;
    try {
      const store = new QcSpikeIndexedDb(indexedDB, dbName);
      await store.purgeAll();
      store.close();
    } catch {
      // Best-effort cleanup during logout must never block sign-out.
    }
  }
}
