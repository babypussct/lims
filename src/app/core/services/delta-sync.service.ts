import { resolveDeviceMode } from '../auth/device-mode';
import { Injectable, inject } from '@angular/core';
import {
  documentId, startAfter, type QueryDocumentSnapshot, type QuerySnapshot, collection, query, onSnapshot, where, orderBy, getDocs, getDocsFromServer, limit, QueryConstraint
} from 'firebase/firestore';
import { FirebaseService } from './firebase.service';
import { timestampToMillis } from '../../shared/utils/timestamp';
import { FirestoreReadMonitor } from './firestore-read-monitor.service';
import { DeltaIndexedDbStorage } from './delta-indexeddb';

export type DeltaCoverage = 'unknown' | 'partial' | 'complete';

export function seedCoverage(count: number, cap: number, fromCache: boolean): DeltaCoverage {
  if (fromCache) return 'unknown';
  return count >= cap ? 'partial' : 'complete';
}

export interface DeltaSyncConfig {
  cacheKey: string;
  cursorKey: string;
  collectionPath: string;
  maxCacheSize?: number;
  orderByField?: string;
  orderDirection?: 'asc' | 'desc';
  queryConstraints?: QueryConstraint[];
  /**
   * Optional constraints used only by the live delta listener. When omitted,
   * queryConstraints are reused for both the initial fetch and the listener.
   * An explicit [] lets callers seed a filtered projection once, then listen
   * to the whole collection so status transitions can evict stale cached rows.
   */
  listenerQueryConstraints?: QueryConstraint[];
  /** Initial scan without orderBy, for legacy collections where the sort field may be missing. */
  initialCollectionScan?: boolean;
  /** Field used to select the initial batch. Defaults to lastUpdated for cursor safety. */
  initialOrderByField?: string;
  initialOrderDirection?: 'asc' | 'desc';
  /** Rebuild a bounded cache instead of replaying a very old offline delta window. */
  maxCatchUpAgeMs?: number;
  retryInitialDelayMs?: number;
  retryMaxDelayMs?: number;
  retryMaxAttempts?: number;
  onError?: (diagnostic: DeltaSyncDiagnostic) => void;
  onReady?: () => void;
  /**
   * Optional bulk copy used instead of the first full read. It must contain
   * every row up to `cursorMillis`; null means "read Firestore as usual".
   */
  loadSeed?: () => Promise<{ items: any[]; cursorMillis: number } | null>;
  /**
   * Hàm kiểm tra doc đã bị xóa hay chưa.
   * Mặc định: (doc) => doc._isDeleted === true
   */
  isDeletedFn?: (doc: any) => boolean;
}

export function resolveDeltaListenerConstraints(
  config: Pick<DeltaSyncConfig, 'queryConstraints' | 'listenerQueryConstraints'>
): QueryConstraint[] {
  return config.listenerQueryConstraints ?? config.queryConstraints ?? [];
}

export type DeltaSyncPhase = 'initial-fetch' | 'listener' | 'cache-read' | 'cache-write';
export type DeltaSyncStatus = 'starting' | 'listening' | 'retrying' | 'failed' | 'destroyed';

export interface DeltaSyncDiagnostic {
  timestamp: number;
  phase: DeltaSyncPhase;
  collectionPath: string;
  cacheKey: string;
  errorCode: string;
  message: string;
  attempt: number;
  willRetry: boolean;
}

export interface DeltaSyncResourceLimitState {
  cacheKey: string;
  collectionPath: string;
  pausedAt: number;
  diagnostic: DeltaSyncDiagnostic;
  hasUsableCache: boolean;
  message: string;
}

interface DeltaErrorLike {
  code?: unknown;
  message?: unknown;
  name?: unknown;
  status?: unknown;
  statusCode?: unknown;
  cause?: unknown;
}

const CACHE_REGISTRY_KEY = 'lims_delta_sync_registry_v3';
const CACHE_MIGRATION_KEY = 'lims_delta_sync_cache_v3_migrated';
const CURSOR_OVERLAP_MS = 1000;
const MAX_CURSOR_FUTURE_SKEW_MS = 5 * 60 * 1000;
const DEFAULT_RETRY_INITIAL_MS = 1000;
const DEFAULT_RETRY_MAX_MS = 30000;
const DEFAULT_MAX_CATCH_UP_AGE_MS = 14 * 24 * 60 * 60 * 1000;
// Firestore quota errors must not create an unbounded client-side retry loop.
// A later app/session initialization can recover after the quota incident is cleared.
const DEFAULT_RETRY_ATTEMPTS = 3;
const TERMINAL_ERROR_CODES = new Set([
  'permission-denied',
  'unauthenticated',
  'failed-precondition',
  'invalid-argument',
  'not-found',
  'already-exists',
  'unimplemented',
  'resource-exhausted'
]);

const LEGACY_CACHE_PREFIXES = [
  'lims_logs_cache_',
  'lims_logs_cursor_',
  'lims_approved_requests_cache_',
  'lims_approved_requests_cursor_',
  'lims_reference_standards_cache_',
  'lims_reference_standards_sync_seconds_',
  'delta_master_analytes_',
  'delta_master_analytes_cursor_',
  'lims_usage_cache_',
  'lims_usage_sync_seconds_',
  'lims_std_req_cache_',
  'lims_std_req_cursor_'
];

const LEGACY_CACHE_KEYS = new Set([
  'lims_std_list_cache',
  'lims_std_sync_seconds'
]);

export function mergeDeltaItems<T extends { id?: string }>(
  base: readonly T[],
  changed: readonly T[],
  deletedIds: readonly string[] = []
): T[] {
  const deleted = new Set(deletedIds);
  const items = base.filter(item => !item.id || !deleted.has(item.id));

  changed.forEach(item => {
    if (!item.id || deleted.has(item.id)) return;
    const index = items.findIndex(existing => existing.id === item.id);
    if (index >= 0) items[index] = item;
    else items.unshift(item);
  });

  return items;
}

export function replaceDeltaArrayContents<T>(target: T[], source: readonly T[]): T[] {
  target.splice(0, target.length, ...source);
  return target;
}

export function deltaValueToMillis(value: unknown): number {
  return timestampToMillis(value) ?? 0;
}

export function sanitizeDeltaCursorMillis(
  value: unknown,
  nowMillis = Date.now()
): number {
  const cursorMillis = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(cursorMillis) || cursorMillis < 0) return 0;
  return cursorMillis <= nowMillis + MAX_CURSOR_FUTURE_SKEW_MS ? cursorMillis : 0;
}

export function shouldUseDeltaCache(cachedItemCount: number, cursorMillis: number): boolean {
  return cachedItemCount === 0 || sanitizeDeltaCursorMillis(cursorMillis) > 0;
}

export function shouldResetStaleDeltaCache(
  cursorMillis: number,
  lastSyncAtMillis: number,
  maxAgeMs = DEFAULT_MAX_CATCH_UP_AGE_MS,
  nowMillis = Date.now()
): boolean {
  if (cursorMillis <= 0 || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0) return false;
  // Legacy caches from before the sync-at marker are kept once during the
  // rollout to avoid forcing every existing browser into a full refetch.
  if (lastSyncAtMillis <= 0) return false;
  return nowMillis - lastSyncAtMillis > maxAgeMs;
}

export interface ValidPersistedDeltaEntry<T> {
  items: T[];
  cursorMillis: number;
}

/**
 * Validates a persisted IndexedDB delta-sync snapshot.
 * Explicitly accepts a valid empty snapshot (`items: []`) when paired with a
 * valid non-stale cursor so empty collections do not lose their cursor and
 * re-seed on every reload.
 */
export function extractValidPersistedDeltaEntry<T>(
  persisted: { items?: unknown; cursorMillis?: unknown; updatedAt?: unknown } | null | undefined,
  maxCatchUpAgeMs?: number,
  nowMillis = Date.now()
): ValidPersistedDeltaEntry<T> | null {
  if (!persisted || !Array.isArray(persisted.items)) return null;
  const cursorMillis = sanitizeDeltaCursorMillis(persisted.cursorMillis, nowMillis);
  if (cursorMillis <= 0) return null;
  const updatedAt = typeof persisted.updatedAt === 'number' && Number.isFinite(persisted.updatedAt)
    ? persisted.updatedAt
    : 0;
  if (shouldResetStaleDeltaCache(cursorMillis, updatedAt, maxCatchUpAgeMs, nowMillis)) return null;
  return {
    items: persisted.items as T[],
    cursorMillis
  };
}

export interface DeltaInitialBatchResult<T> {
  items: T[];
  fromCache: boolean;
}

export function normalizeDeltaInitialBatchResult<T>(
  result: T[] | DeltaInitialBatchResult<T>
): DeltaInitialBatchResult<T> {
  if (Array.isArray(result)) {
    return { items: result, fromCache: false };
  }
  return {
    items: Array.isArray(result?.items) ? result.items : [],
    fromCache: result?.fromCache === true
  };
}

/**
 * Computes the cursor to persist after an initial seed batch.
 * Never synthesizes or advances a cursor from an unconfirmed offline (`fromCache`)
 * snapshot. When server-confirmed (`fromCache === false`), uses the newest server
 * timestamp from fetched documents (including soft-deleted rows), or anchors
 * safely behind `seedStartedAtMs` by `MAX_CURSOR_FUTURE_SKEW_MS` when the server
 * confirmed an empty initial batch.
 */
export function resolveSeedObservedCursorMillis(
  rawItems: readonly { lastUpdated?: any }[],
  seedStartedAtMs: number,
  storedCursorMillis = 0,
  nowMillis = Date.now(),
  fromCache = false
): number {
  if (fromCache) return 0;
  const fromItems = getMaxDeltaCursorMillis(rawItems, 0, storedCursorMillis, nowMillis);
  if (fromItems > 0) return fromItems;
  return Math.max(1, Math.min(seedStartedAtMs, nowMillis) - MAX_CURSOR_FUTURE_SKEW_MS);
}

export function getMaxDeltaCursorMillis<T extends { lastUpdated?: unknown }>(
  items: readonly T[],
  observedCursorMillis = 0,
  storedCursorMillis = 0,
  nowMillis = Date.now()
): number {
  let maxMillis = Math.max(
    sanitizeDeltaCursorMillis(observedCursorMillis, nowMillis),
    sanitizeDeltaCursorMillis(storedCursorMillis, nowMillis)
  );
  for (const item of items) {
    maxMillis = Math.max(
      maxMillis,
      sanitizeDeltaCursorMillis(deltaValueToMillis(item.lastUpdated), nowMillis)
    );
  }
  return maxMillis;
}

export function sortAndTrimDeltaItems<T extends Record<string, any>>(
  items: T[],
  sortField: string,
  sortDirection: 'asc' | 'desc',
  maxCacheSize: number
): T[] {
  items.sort((a, b) => {
    const rawA = a[sortField];
    const rawB = b[sortField];
    const timeA = deltaValueToMillis(rawA);
    const timeB = deltaValueToMillis(rawB);
    let comparison: number;

    if (timeA > 0 || timeB > 0) {
      comparison = timeA - timeB;
    } else if (typeof rawA === 'string' || typeof rawB === 'string') {
      comparison = String(rawA ?? '').localeCompare(String(rawB ?? ''), undefined, { numeric: true });
    } else {
      comparison = Number(rawA ?? 0) - Number(rawB ?? 0);
      if (!Number.isFinite(comparison)) comparison = 0;
    }
    return sortDirection === 'asc' ? comparison : -comparison;
  });

  if (Number.isFinite(maxCacheSize) && maxCacheSize >= 0 && items.length > maxCacheSize) {
    items.splice(maxCacheSize);
  }
  return items;
}

function stableScopeHash(value: string): string {
  let hashA = 0x811c9dc5;
  let hashB = 0x9e3779b9;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    hashA = Math.imul(hashA ^ code, 0x01000193);
    hashB = Math.imul(hashB ^ code, 0x85ebca6b);
  }
  return `${(hashA >>> 0).toString(36)}${(hashB >>> 0).toString(36)}`;
}

export function buildDeltaAuthScope(
  user: { uid?: string; role?: string; roleId?: string } | null | undefined,
  permissions: readonly string[] = []
): string {
  if (!user?.uid) return 'signed-out';
  const permissionScope = [...new Set(permissions)].sort().join(',');
  return `${user.uid}|${user.role || ''}|${user.roleId || ''}|${permissionScope}`;
}

export function buildScopedDeltaKey(baseKey: string, authScope: string): string {
  return `${baseKey}__ds3__${stableScopeHash(authScope)}`;
}

export function getDeltaStorageScopeId(key: string): string | null {
  const marker = '__ds3__';
  const markerIndex = key.lastIndexOf(marker);
  if (markerIndex < 0) return null;
  const scopedPart = key.slice(markerIndex + marker.length);
  const separatorIndex = scopedPart.indexOf('__');
  const scopeId = separatorIndex >= 0 ? scopedPart.slice(0, separatorIndex) : scopedPart;
  return scopeId || null;
}

export function buildDeltaStorageEvictionPlan(
  registeredKeys: string[],
  protectedKeys: Iterable<string>,
  currentScopeKey: string
): { foreignScope: string[]; inactiveCurrentScope: string[] } {
  const protectedSet = new Set(protectedKeys);
  const currentScopeId = getDeltaStorageScopeId(currentScopeKey);
  const foreignScope: string[] = [];
  const inactiveCurrentScope: string[] = [];

  registeredKeys.forEach(key => {
    if (!key || protectedSet.has(key)) return;
    const scopeId = getDeltaStorageScopeId(key);
    if (!currentScopeId || scopeId !== currentScopeId) foreignScope.push(key);
    else inactiveCurrentScope.push(key);
  });

  return { foreignScope, inactiveCurrentScope };
}

export function getDeltaErrorCode(error: unknown): string {
  const errorLike = error as DeltaErrorLike | null;
  const code = errorLike?.code;
  const name = errorLike?.name;
  const raw = String(
    (typeof code === 'string' && code ? code : undefined)
    || ((code === 22 || code === 1014) && name ? name : undefined)
    || code
    || name
    || 'unknown'
  );
  const slashIndex = raw.lastIndexOf('/');
  return (slashIndex >= 0 ? raw.slice(slashIndex + 1) : raw).toLowerCase();
}

export function isDeltaStorageQuotaError(error: unknown): boolean {
  const errorLike = error as (DeltaErrorLike & { message?: unknown }) | null;
  const code = Number(errorLike?.code);
  const name = String(errorLike?.name || '').toLowerCase();
  const message = String(errorLike?.message || '').toLowerCase();
  return code === 22
    || code === 1014
    || name === 'quotaexceedederror'
    || name === 'ns_error_dom_quota_reached'
    || (message.includes('quota') && (message.includes('storage') || message.includes('localstorage') || message.includes('indexeddb') || name.includes('quota')));
}

export function isDeltaResourceExhaustedError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object' && !seen.has(current); depth++) {
    seen.add(current);
    const errorLike = current as DeltaErrorLike;
    const rawCode = errorLike.code;
    if (typeof rawCode === 'string' && rawCode.trim()) {
      const normalizedCode = getDeltaErrorCode(errorLike);
      if (normalizedCode === 'resource-exhausted') return true;
      if (normalizedCode !== 'unknown' && normalizedCode !== 'error') {
        current = errorLike.cause;
        continue;
      }
    }
    if (isDeltaStorageQuotaError(errorLike)) {
      current = errorLike.cause;
      continue;
    }
    if (rawCode === 8) {
      return true;
    }
    const httpStatus = typeof errorLike.status === 'number'
      ? errorLike.status
      : typeof errorLike.statusCode === 'number'
        ? errorLike.statusCode
        : null;
    if (httpStatus === 429) {
      return true;
    }
    const message = String(errorLike.message || '');
    if (/\bresource[_\s-]?exhausted\b/i.test(message) || /\bquota exceeded\b/i.test(message)) {
      return true;
    }
    current = errorLike.cause;
  }
  return false;
}

export function isRetryableDeltaError(error: unknown): boolean {
  if (isDeltaResourceExhaustedError(error)) return false;
  return !TERMINAL_ERROR_CODES.has(getDeltaErrorCode(error));
}

export function isDeltaAuthorizationError(error: unknown): boolean {
  const code = getDeltaErrorCode(error);
  return code === 'permission-denied' || code === 'unauthenticated';
}

export function computeDeltaRetryDelay(
  attempt: number,
  initialDelayMs = DEFAULT_RETRY_INITIAL_MS,
  maxDelayMs = DEFAULT_RETRY_MAX_MS
): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const cappedExponent = Math.min(safeAttempt - 1, 30);
  const exponential = Math.max(0, initialDelayMs) * (2 ** cappedExponent);
  return Math.min(Math.max(0, maxDelayMs), exponential);
}

export function isDeltaGenerationActive(
  currentGeneration: number,
  capturedGeneration: number,
  destroyed: boolean
): boolean {
  return !destroyed && currentGeneration === capturedGeneration;
}

/**
 * A singleton has no consumer once its last callback is removed. Dispose it
 * immediately so the Firestore listener does not outlive the route/component
 * that registered it.
 */
interface SingletonEntry<T = any> {
  key: string;
  unsub: () => void;
  callbacks: Set<(data: T[]) => void>;
  memCache: T[];
  hasHydratedCache: boolean;
  needsServerSeed: boolean;
  config: DeltaSyncConfig;
  generation: number;
  destroyed: boolean;
  retryAttempt: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
  status: DeltaSyncStatus;
  lastError?: DeltaSyncDiagnostic;
}

/** A confirmed snapshot left behind by the last screen that used it. */
interface ParkedSnapshot {
  items: unknown[];
  cursorMillis: number;
  coverage: DeltaCoverage;
  parkedAt: number;
}

/**
 * Deltas cannot reveal a document that was hard-deleted, so a parked snapshot
 * is only trusted for part of a working day before it is read again in full.
 */
const PARKED_SNAPSHOT_MAX_AGE_MS = 4 * 60 * 60_000;

@Injectable({ providedIn: 'root' })
export class DeltaSyncService {
  private readonly coverage = new WeakMap<DeltaSyncConfig, DeltaCoverage>();

  getCoverage(key: string): DeltaCoverage {
    const entry = this._singletons.get(key);
    return entry ? this.coverage?.get(entry.config) ?? 'unknown' : 'unknown';
  }

  private canPersist(): boolean {
    try { return typeof window === 'undefined' || resolveDeviceMode(window.localStorage) === 'personal'; }
    catch { return false; }
  }

  private firebaseService = inject(FirebaseService);
  private fb = this.firebaseService.db;
  private readMonitor = inject(FirestoreReadMonitor);
  private _singletons = new Map<string, SingletonEntry>();
  private _diagnostics: DeltaSyncDiagnostic[] = [];
  private _persistenceDisabledKeys = new Set<string>();
  private _volatileCursors = new Map<string, number>();
  private _parkedSnapshots?: Map<string, ParkedSnapshot>;
  private _resourceLimitPauses = new Map<string, DeltaSyncResourceLimitState>();
  private readonly _idbStorage = DeltaIndexedDbStorage.getInstance();
  private get idb(): DeltaIndexedDbStorage { return this._idbStorage || DeltaIndexedDbStorage.getInstance(); }

  constructor() {
    this._purgeLegacyUnscopedCachesOnce();
  }

  public startSingletonListener<T extends {
    id?: string;
    lastUpdated?: any;
    _isDeleted?: boolean;
    [key: string]: any;
  }>(
    config: DeltaSyncConfig,
    onData: (data: T[]) => void
  ): () => void {
    const key = config.cacheKey;
    const existing = this._singletons.get(key) as SingletonEntry<T> | undefined;
    if (existing) {
      if (config.onError || config.onReady) {
        Object.assign(existing.config, {
          ...(config.onError ? { onError: config.onError } : {}),
          ...(config.onReady ? { onReady: config.onReady } : {}),
        });
      }
      existing.callbacks.add(onData);
      const pauseState = this._resourceLimitPauses?.get(key);
      if (pauseState) {
        if (pauseState.hasUsableCache || existing.memCache.length > 0) {
          onData([...existing.memCache]);
        } else {
          config.onError?.(pauseState.diagnostic);
        }
      } else {
        if (existing.status === 'listening') {
          try {
            config.onReady?.();
          } catch {}
        }
        const existingHasUsableCache = existing.hasHydratedCache
          || existing.memCache.length > 0
          || existing.status === 'listening'
          || this._hasConfirmedUsableCache(
            existing.memCache.length,
            this._loadCursor(config.cursorKey, config),
            false
          );
        if (existingHasUsableCache) {
          onData([...existing.memCache]);
        }
        if (existing.status === 'failed' && !existing.retryTimer) {
          existing.retryAttempt = 0;
          this._startSingleton(existing);
        }
      }
      return () => {
        const current = this._singletons.get(key);
        if (current !== existing || !current.callbacks.delete(onData)) return;
        if (current.callbacks.size === 0) this._releaseSingleton(current);
      };
    }

    if (this.canPersist()) this._registerStorageKeys(config.cacheKey, config.cursorKey, this._syncAtKey(config.cursorKey));
    const isDeleted = config.isDeletedFn || ((document: any) => document._isDeleted === true);
    const parked = this._takeParkedSnapshot(config);
    const cachedCursor = this._loadCursor(config.cursorKey, config);
    const resetStaleCache = !parked && shouldResetStaleDeltaCache(
      cachedCursor,
      this._loadSyncAt(config.cursorKey),
      config.maxCatchUpAgeMs
    );
    const cachedItems = (parked
      ? parked.items as T[]
      : resetStaleCache ? [] : this._loadFromCache<T>(config.cacheKey, config))
      .filter(document => !isDeleted(document));
    if (resetStaleCache) this._clearPersistentData(config);
    const memCache = shouldUseDeltaCache(cachedItems.length, cachedCursor) ? cachedItems : [];
    if (cachedItems.length > 0 && memCache.length === 0) {
      this._clearPersistentData(config);
    }
    const pauseState = this._resourceLimitPauses?.get(key);
    const idbEnabled = this.idb.isAvailable();
    const hasUsableCache = parked ? true : idbEnabled
      ? false
      : this._hasConfirmedUsableCache(memCache.length, cachedCursor, resetStaleCache);
    const entry: SingletonEntry<T> = {
      key,
      unsub: () => {},
      callbacks: new Set([onData]),
      memCache,
      hasHydratedCache: hasUsableCache || memCache.length > 0,
      needsServerSeed: false,
      config,
      generation: 0,
      destroyed: false,
      retryAttempt: 0,
      retryTimer: null,
      status: pauseState ? 'failed' : 'starting',
      ...(pauseState ? { lastError: pauseState.diagnostic } : {})
    };
    this._singletons.set(key, entry);
    if (pauseState) {
      pauseState.hasUsableCache = hasUsableCache;
      pauseState.message = this._buildResourceLimitMessage(hasUsableCache);
      if (hasUsableCache) {
        onData([...entry.memCache]);
      } else {
        config.onError?.(pauseState.diagnostic);
      }
    } else {
      if (hasUsableCache || entry.memCache.length > 0) {
        onData([...entry.memCache]);
      }
      this._startSingleton(entry);
    }

    return () => {
      const current = this._singletons.get(key);
      if (current !== entry || !current.callbacks.delete(onData as any)) return;
      if (current.callbacks.size === 0) this._releaseSingleton(current);
    };
  }

  public startListener<T extends {
    id?: string;
    lastUpdated?: any;
    _isDeleted?: boolean;
    [key: string]: any;
  }>(
    config: DeltaSyncConfig,
    onData: (data: T[]) => void
  ): () => void {
    if (this.canPersist()) this._registerStorageKeys(config.cacheKey, config.cursorKey, this._syncAtKey(config.cursorKey));
    const isDeleted = config.isDeletedFn || ((document: any) => document._isDeleted === true);
    const cachedCursor = this._loadCursor(config.cursorKey, config);
    const resetStaleCache = shouldResetStaleDeltaCache(
      cachedCursor,
      this._loadSyncAt(config.cursorKey),
      config.maxCatchUpAgeMs
    );
    const loadedItems = (resetStaleCache ? [] : this._loadFromCache<T>(config.cacheKey, config))
      .filter(document => !isDeleted(document));
    if (resetStaleCache) this._clearPersistentData(config);
    const cachedItems = shouldUseDeltaCache(loadedItems.length, cachedCursor) ? loadedItems : [];
    if (loadedItems.length > 0 && cachedItems.length === 0) {
      this._clearPersistentData(config);
    }
    const idbEnabled = this.idb.isAvailable();
    const initialHasUsableCache = idbEnabled
      ? false
      : this._hasConfirmedUsableCache(cachedItems.length, cachedCursor, resetStaleCache);
    let hasHydratedCache = initialHasUsableCache || cachedItems.length > 0;
    let needsServerSeed = false;
    let listenerUnsub: (() => void) | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryAttempt = 0;
    let generation = 0;
    let destroyed = false;

    const cleanupListener = () => {
      if (listenerUnsub) listenerUnsub();
      listenerUnsub = null;
    };

    const scheduleRetry = (error: unknown, phase: DeltaSyncPhase) => {
      generation++;
      cleanupListener();
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (destroyed) return;
      retryAttempt++;
      const resourceExhausted = isDeltaResourceExhaustedError(error);
      const maxAttempts = config.retryMaxAttempts ?? DEFAULT_RETRY_ATTEMPTS;
      const willRetry = !resourceExhausted && isRetryableDeltaError(error) && retryAttempt <= maxAttempts;
      const diagnostic = this._recordDiagnostic(
        config,
        error,
        phase,
        retryAttempt,
        willRetry,
        recorded => {
          if (resourceExhausted) {
            const hasUsableCache = cachedItems.length > 0
              || this._hasConfirmedUsableCache(0, this._loadCursor(config.cursorKey, config), false);
            this._recordResourceLimitPause(config, recorded, hasUsableCache);
          }
        }
      );
      if (!willRetry) {
        if (isDeltaAuthorizationError(error)) {
          cachedItems.splice(0);
          hasHydratedCache = false;
          needsServerSeed = false;
          this._clearPersistentData(config);
          onData([]);
        }
        return;
      }
      const delay = computeDeltaRetryDelay(
        retryAttempt,
        config.retryInitialDelayMs,
        config.retryMaxDelayMs
      );
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void start();
      }, delay);
    };

    const attachListener = (capturedGeneration: number) => {
      if (destroyed || capturedGeneration !== generation || this.isResourceLimitPaused(config.cacheKey)) return;
      const cursor = needsServerSeed ? 0 : this._loadCursor(config.cursorKey, config);
      listenerUnsub = this._setupSnapshotListener(
        config,
        cursor,
        cachedItems,
        data => {
          if (destroyed || capturedGeneration !== generation || this.isResourceLimitPaused(config.cacheKey)) return;
          retryAttempt = 0;
          this._resourceLimitPauses?.delete(config.cacheKey);
          try {
            config.onReady?.();
          } catch {}
          onData(data);
        },
        isDeleted,
        error => scheduleRetry(error, 'listener'),
        () => {
          if (!destroyed && capturedGeneration === generation && !this.isResourceLimitPaused(config.cacheKey)) {
            retryAttempt = 0;
            this._resourceLimitPauses?.delete(config.cacheKey);
            try {
              config.onReady?.();
            } catch {}
          }
        },
        () => {
          if (!needsServerSeed) return false;
          if (destroyed || capturedGeneration !== generation || this.isResourceLimitPaused(config.cacheKey)) return true;
          void start();
          return true;
        },
        needsServerSeed
      );
    };

    const start = async () => {
      if (destroyed) return;
      cleanupListener();
      const pauseState = this._resourceLimitPauses?.get(config.cacheKey);
      if (pauseState) {
        pauseState.hasUsableCache = initialHasUsableCache;
        pauseState.message = this._buildResourceLimitMessage(initialHasUsableCache);
        if (initialHasUsableCache) {
          onData([...cachedItems]);
        } else {
          config.onError?.(pauseState.diagnostic);
        }
        return;
      }
      const capturedGeneration = ++generation;
      try {
        if (!hasHydratedCache && !needsServerSeed && this.canPersist() && this.idb.isAvailable()) {
          const persisted = await this.idb.getEntry<T>(config.cacheKey);
          if (destroyed || capturedGeneration !== generation || this.isResourceLimitPaused(config.cacheKey)) return;
          const validPersisted = extractValidPersistedDeltaEntry<T>(persisted, config.maxCatchUpAgeMs);
          if (validPersisted) {
            this.coverage?.set(config, persisted?.coverage ?? 'unknown');
            this._volatileCursors.set(config.cursorKey, validPersisted.cursorMillis);
            replaceDeltaArrayContents(
              cachedItems,
              validPersisted.items.filter(document => !isDeleted(document))
            );
            hasHydratedCache = true;
          } else if (persisted) {
            this._clearPersistentData(config);
          }
        }
        if (!hasHydratedCache) {
          const seedStartedAt = Date.now();
          const initialBatch = normalizeDeltaInitialBatchResult(
            await this._fetchInitialBatch<T>(config, needsServerSeed)
          );
          if (destroyed || capturedGeneration !== generation || this.isResourceLimitPaused(config.cacheKey)) return;
          const filtered = initialBatch.items.filter(document => !isDeleted(document));
          if (initialBatch.fromCache) {
            // Unconfirmed offline cache: do NOT anchor or persist a cursor.
            // Keep seed incomplete until the server confirms connectivity.
            needsServerSeed = true;
            if (filtered.length > 0) {
              replaceDeltaArrayContents(cachedItems, filtered);
              onData([...cachedItems]);
            }
          } else {
            const seedCursor = resolveSeedObservedCursorMillis(
              initialBatch.items,
              seedStartedAt,
              this._loadCursor(config.cursorKey, config),
              Date.now(),
              false
            );
            replaceDeltaArrayContents(cachedItems, filtered);
            this.coverage?.set(config, seedCoverage(initialBatch.items.length, config.maxCacheSize ?? 1000, false));
            this._updateCacheAndCursor(cachedItems, config, seedCursor);
            hasHydratedCache = true;
            needsServerSeed = false;
            onData([...cachedItems]);
          }
        } else {
          onData([...cachedItems]);
        }
        if (destroyed || capturedGeneration !== generation || this.isResourceLimitPaused(config.cacheKey)) return;
        attachListener(capturedGeneration);
      } catch (error) {
        if (destroyed || capturedGeneration !== generation) return;
        scheduleRetry(error, 'initial-fetch');
      }
    };

    void start();
    return () => {
      destroyed = true;
      generation++;
      cleanupListener();
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
    };
  }

  /**
   * The last screen using a collection has closed. Stop the listener, but keep
   * the confirmed rows and their cursor in this tab's memory: coming back then
   * reads only what changed instead of the whole collection again. Personal
   * devices already resume from IndexedDB, so this serves shared devices, where
   * nothing may be written to disk. Every explicit teardown (logout, account or
   * permission change, forced refresh) goes through destroySingleton/clearCache
   * and drops the parked rows.
   */
  private _releaseSingleton(entry: SingletonEntry): void {
    const cursorMillis = sanitizeDeltaCursorMillis(this._loadCursor(entry.config.cursorKey, entry.config));
    const resumable = entry.hasHydratedCache && !entry.needsServerSeed && cursorMillis > 0
      && !(this.canPersist() && this.idb.isAvailable());
    const parked: ParkedSnapshot | null = resumable
      ? { items: [...entry.memCache], cursorMillis, coverage: this.getCoverage(entry.key), parkedAt: Date.now() }
      : null;
    this.destroySingleton(entry.key);
    if (parked) (this._parkedSnapshots ??= new Map()).set(entry.key, parked);
  }

  private _takeParkedSnapshot(config: DeltaSyncConfig): ParkedSnapshot | null {
    const parked = this._parkedSnapshots?.get(config.cacheKey);
    if (!parked) return null;
    this._parkedSnapshots!.delete(config.cacheKey);
    const age = Date.now() - parked.parkedAt;
    if (age < 0 || age > PARKED_SNAPSHOT_MAX_AGE_MS) return null;
    this._volatileCursors.set(config.cursorKey, parked.cursorMillis);
    this.coverage?.set(config, parked.coverage);
    return parked;
  }

  public destroySingleton(cacheKey: string): void {
    this._parkedSnapshots?.delete(cacheKey);
    const entry = this._singletons.get(cacheKey);
    if (!entry) return;
    entry.destroyed = true;
    entry.status = 'destroyed';
    entry.generation++;
    entry.unsub();
    entry.unsub = () => {};
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
    entry.callbacks.clear();
    entry.memCache.splice(0);
    this._volatileCursors?.delete(entry.config.cursorKey);
    this._singletons.delete(cacheKey);
  }

  public destroyAll(clearPersistentCaches = false): void {
    [...this._singletons.keys()].forEach(key => this.destroySingleton(key));
    this._parkedSnapshots?.clear();
    this._pauses().clear();
    if (clearPersistentCaches) this.clearAllPersistentCaches();
  }

  public destroyInactiveSingletons(): void {
    [...this._singletons.entries()]
      .filter(([, entry]) => entry.callbacks.size === 0)
      .forEach(([key]) => this.destroySingleton(key));
  }

  public clearCache(cacheKey: string, cursorKey: string): void {
    try {
      localStorage.removeItem(cacheKey);
      localStorage.removeItem(cursorKey);
      localStorage.removeItem(this._syncAtKey(cursorKey));
      this._unregisterStorageKeys(cacheKey, cursorKey, this._syncAtKey(cursorKey));
    } catch {}
    this._persistenceDisabledKeys.delete(cacheKey);
    this._volatileCursors.delete(cursorKey);
    this._parkedSnapshots?.delete(cacheKey);
    this._pauses().delete(cacheKey);
    void this.idb.remove(cacheKey);
  }

  public clearAllPersistentCaches(): void {
    try {
      const registered = this._loadStorageRegistry();
      registered.forEach(key => localStorage.removeItem(key));
      const scopedKeys: string[] = [];
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (key?.includes('__ds3__')) scopedKeys.push(key);
      }
      scopedKeys.forEach(key => localStorage.removeItem(key));
      localStorage.removeItem(CACHE_REGISTRY_KEY);
      this._purgeLegacyUnscopedCaches();
    } catch {}
    this._persistenceDisabledKeys.clear();
    this._volatileCursors.clear();
    this._parkedSnapshots?.clear();
    this._pauses().clear();
    void this.idb.clear();
  }

  public isResourceLimitPaused(cacheKey: string): boolean {
    return this._pauses().has(cacheKey);
  }

  public getResourceLimitState(cacheKey: string): DeltaSyncResourceLimitState | null {
    const state = this._pauses().get(cacheKey);
    return state ? { ...state, diagnostic: { ...state.diagnostic } } : null;
  }

  public clearResourceLimitPausesForScope(authScopeOrKey?: string): void {
    const pauses = this._pauses();
    if (!authScopeOrKey) {
      pauses.clear();
      return;
    }
    const targetScopeId = getDeltaStorageScopeId(authScopeOrKey) || authScopeOrKey;
    for (const key of [...pauses.keys()]) {
      const keyScopeId = getDeltaStorageScopeId(key);
      if (key === authScopeOrKey || keyScopeId === targetScopeId) {
        pauses.delete(key);
      }
    }
  }

  /**
   * Intentionally resume one or all resource-limited singletons. Rapid repeated
   * calls while a singleton is already in `starting` are ignored so manual
   * retries cannot spawn parallel initial fetches or duplicate listeners.
   */
  public retryResourceLimitedSync(cacheKey?: string): boolean {
    const pauses = this._pauses();
    if (cacheKey) {
      const entry = this._singletons.get(cacheKey);
      if (entry && !entry.destroyed && entry.status === 'starting') {
        return false;
      }
      pauses.delete(cacheKey);
      if (entry && !entry.destroyed) {
        entry.retryAttempt = 0;
        this._startSingleton(entry);
        return true;
      }
      return true;
    }

    let resumedAny = false;
    const candidateKeys = new Set<string>([
      ...pauses.keys(),
      ...[...this._singletons.entries()]
        .filter(([, entry]) => entry.status === 'failed')
        .map(([key]) => key)
    ]);
    for (const key of candidateKeys) {
      if (this.retryResourceLimitedSync(key)) {
        resumedAny = true;
      }
    }
    return resumedAny;
  }

  public getCache<T>(key: string): T[] {
    const entry = this._singletons.get(key);
    if (entry) return [...entry.memCache] as T[];
    return this._loadFromCache<T>(key);
  }

  public getMemCache<T>(key: string): T[] | null {
    const entry = this._singletons.get(key);
    return entry ? [...entry.memCache] as T[] : null;
  }

  private readonly catalogueLoads = new WeakMap<SingletonEntry, Promise<unknown[]>>();

  // Only for unfiltered catalogues. Walk by ID so documents without a
  // timestamp are included. Never replace the listener with a partial page.
  async completeCatalogue<T>(key: string): Promise<T[]> {
    const entry = this._singletons.get(key);
    if (!entry || entry.config.queryConstraints?.length || !entry.config.initialCollectionScan) {
      throw new Error('CATALOGUE_NOT_REGISTERED');
    }
    if (entry.status === 'starting') await this.waitForSingletonReady(key);
    const current = () => this._singletons.get(key) === entry && !entry.destroyed;
    if (!current()) throw new Error('CATALOGUE_CHANGED');
    if (this.getCoverage(key) === 'complete') return [...entry.memCache] as T[];
    if (entry.status !== 'listening' || this.isResourceLimitPaused(key)) throw new Error('CATALOGUE_INCOMPLETE');
    const pending = this.catalogueLoads.get(entry);
    if (pending) return pending as Promise<T[]>;
    const read = async () => {
      const result: T[] = [];
      const path = entry.config.collectionPath;
      let cursor: QueryDocumentSnapshot | undefined;
      for (;;) {
        const page: QuerySnapshot = await getDocsFromServer(query(collection(this.fb, path),
          orderBy(documentId()), ...(cursor ? [startAfter(cursor)] : []), limit(500)));
        if (!current() || this.isResourceLimitPaused(key)) throw new Error('CATALOGUE_CHANGED');
        this.readMonitor.record('getDocs', path, page.size, { phase: 'batch' });
        for (const row of page.docs) {
          const data = row.data();
          data['id'] = row.id;
          if (!(entry.config.isDeletedFn?.(data) ?? data['_isDeleted'] === true)) result.push(data as T);
        }
        if (page.size < 500) return result;
        cursor = page.docs[page.size - 1];
      }
    };
    const load = read();
    this.catalogueLoads.set(entry, load);
    try { return await load; }
    finally { this.catalogueLoads.delete(entry); }
  }

  public getSingletonStatus(key: string): DeltaSyncStatus | null {
    return this._singletons.get(key)?.status ?? null;
  }

  /**
   * Wait for an already-registered singleton to finish its initial fetch.
   * This is intentionally read-free; callers can reuse the singleton cache
   * instead of issuing a second getDocs() for the same collection.
   */
  public waitForSingletonReady(key: string, timeoutMs = 10000): Promise<boolean> {
    const startedAt = Date.now();
    return new Promise(resolve => {
      const check = () => {
        const status = this._singletons.get(key)?.status;
        if (status === 'listening') {
          resolve(true);
          return;
        }
        if (!status || status === 'failed' || Date.now() - startedAt >= timeoutMs) {
          resolve(false);
          return;
        }
        setTimeout(check, 50);
      };
      check();
    });
  }

  public getDiagnostics(): DeltaSyncDiagnostic[] {
    return this._diagnostics.map(diagnostic => ({ ...diagnostic }));
  }

  public mergeSingletonCache<T extends { id?: string; [key: string]: any }>(
    key: string,
    changed: T[],
    deletedIds: string[] = []
  ): T[] {
    const entry = this._singletons.get(key) as SingletonEntry<T> | undefined;
    const base = entry?.memCache ?? this._loadFromCache<T>(key);
    const items = mergeDeltaItems(base, changed, deletedIds);

    if (entry) {
      const sortField = entry.config.orderByField || 'timestamp';
      const sortDirection = entry.config.orderDirection || 'desc';
      const maxCacheSize = entry.config.maxCacheSize || 1000;
      if (items.length >= maxCacheSize) this.coverage?.set(entry.config, 'partial');
      sortAndTrimDeltaItems(items, sortField, sortDirection, maxCacheSize);
      replaceDeltaArrayContents(entry.memCache, items);
      this._emitEntry(entry);
    }

    const published = entry?.memCache ?? items;
    if (entry) {
      this._updateCacheAndCursor(entry.memCache, entry.config);
    }
    return [...published];
  }

  private _pauses(): Map<string, DeltaSyncResourceLimitState> {
    return (this._resourceLimitPauses ??= new Map());
  }

  private _hasConfirmedUsableCache(
    itemCount: number,
    cursorMillis: number,
    resetStaleCache: boolean
  ): boolean {
    if (resetStaleCache) return false;
    const validCursor = sanitizeDeltaCursorMillis(cursorMillis) > 0;
    return itemCount > 0 ? validCursor : validCursor;
  }

  private _buildResourceLimitMessage(hasUsableCache: boolean): string {
    return hasUsableCache
      ? 'Đồng bộ đang tạm dừng do giới hạn tài nguyên Firestore. Dữ liệu hiển thị có thể chưa cập nhật.'
      : 'Đồng bộ đang tạm dừng do giới hạn tài nguyên Firestore. Chưa tải được dữ liệu cho mục này.';
  }

  private _recordResourceLimitPause(
    config: DeltaSyncConfig,
    diagnostic: DeltaSyncDiagnostic,
    hasUsableCache: boolean
  ): DeltaSyncResourceLimitState {
    const state: DeltaSyncResourceLimitState = {
      cacheKey: config.cacheKey,
      collectionPath: config.collectionPath,
      pausedAt: Date.now(),
      diagnostic,
      hasUsableCache,
      message: this._buildResourceLimitMessage(hasUsableCache)
    };
    this._pauses().set(config.cacheKey, state);
    return state;
  }

  private _startSingleton<T extends {
    id?: string;
    lastUpdated?: any;
    _isDeleted?: boolean;
    [key: string]: any;
  }>(entry: SingletonEntry<T>): void {
    if (entry.destroyed || this._singletons.get(entry.key) !== entry || this.isResourceLimitPaused(entry.key)) return;
    entry.unsub();
    entry.unsub = () => {};
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
    entry.status = 'starting';
    const capturedGeneration = ++entry.generation;
    const isDeleted = entry.config.isDeletedFn || ((document: any) => document._isDeleted === true);

    const finish = async () => {
      try {
        if (!entry.hasHydratedCache && !entry.needsServerSeed && this.canPersist() && this.idb.isAvailable()) {
          const persisted = await this.idb.getEntry<T>(entry.config.cacheKey);
          if (!this._entryIsActive(entry, capturedGeneration) || this.isResourceLimitPaused(entry.key)) return;
          const validPersisted = extractValidPersistedDeltaEntry<T>(persisted, entry.config.maxCatchUpAgeMs);
          if (validPersisted) {
            this.coverage?.set(entry.config, persisted?.coverage ?? 'unknown');
            this._volatileCursors.set(entry.config.cursorKey, validPersisted.cursorMillis);
            replaceDeltaArrayContents(
              entry.memCache,
              validPersisted.items.filter(document => !isDeleted(document))
            );
            entry.hasHydratedCache = true;
            this._emitEntry(entry);
          } else if (persisted) {
            this._clearPersistentData(entry.config);
          }
        }
        if (!entry.hasHydratedCache && !entry.needsServerSeed && entry.config.loadSeed) {
          const seed = await entry.config.loadSeed().catch(() => null);
          if (!this._entryIsActive(entry, capturedGeneration) || this.isResourceLimitPaused(entry.key)) return;
          const cursorMillis = sanitizeDeltaCursorMillis(seed?.cursorMillis);
          if (seed && cursorMillis > 0) {
            const items = seed.items as T[];
            items.forEach(item => this._normalizeTimestamps(item, entry.config.orderByField || 'timestamp'));
            replaceDeltaArrayContents(entry.memCache, items.filter(document => !isDeleted(document)));
            this.coverage?.set(entry.config, seedCoverage(entry.memCache.length, entry.config.maxCacheSize ?? 1000, false));
            // From here on this is an ordinary resume: the listener below adds
            // what changed since the snapshot was taken.
            this._updateCacheAndCursor(entry.memCache, entry.config, cursorMillis);
            entry.hasHydratedCache = true;
            this._emitEntry(entry);
          }
        }
        if (!entry.hasHydratedCache) {
          const seedStartedAt = Date.now();
          const initialBatch = normalizeDeltaInitialBatchResult(
            await this._fetchInitialBatch<T>(entry.config, entry.needsServerSeed)
          );
          if (!this._entryIsActive(entry, capturedGeneration) || this.isResourceLimitPaused(entry.key)) return;
          const filtered = initialBatch.items.filter(document => !isDeleted(document));
          if (initialBatch.fromCache) {
            // Unconfirmed offline cache: do NOT anchor or persist a cursor.
            // Keep seed incomplete until the server confirms connectivity.
            entry.needsServerSeed = true;
            if (filtered.length > 0) {
              replaceDeltaArrayContents(entry.memCache, filtered);
              this._emitEntry(entry);
            }
          } else {
            const seedCursor = resolveSeedObservedCursorMillis(
              initialBatch.items,
              seedStartedAt,
              this._loadCursor(entry.config.cursorKey, entry.config),
              Date.now(),
              false
            );
            replaceDeltaArrayContents(entry.memCache, filtered);
            this.coverage?.set(entry.config, seedCoverage(initialBatch.items.length, entry.config.maxCacheSize ?? 1000, false));
            this._updateCacheAndCursor(entry.memCache, entry.config, seedCursor);
            entry.hasHydratedCache = true;
            entry.needsServerSeed = false;
            this._emitEntry(entry);
          }
        }
        if (!this._entryIsActive(entry, capturedGeneration) || this.isResourceLimitPaused(entry.key)) return;
        this._attachSingletonSnapshot(entry, capturedGeneration, isDeleted);
      } catch (error) {
        if (!this._entryIsActive(entry, capturedGeneration)) return;
        this._handleSingletonError(entry, error, 'initial-fetch');
      }
    };
    void finish();
  }

  private _attachSingletonSnapshot<T extends {
    id?: string;
    lastUpdated?: any;
    _isDeleted?: boolean;
    [key: string]: any;
  }>(
    entry: SingletonEntry<T>,
    capturedGeneration: number,
    isDeleted: (document: any) => boolean
  ): void {
    if (!this._entryIsActive(entry, capturedGeneration) || this.isResourceLimitPaused(entry.key)) return;
    const cursor = entry.needsServerSeed ? 0 : this._loadCursor(entry.config.cursorKey, entry.config);
    entry.unsub = this._setupSnapshotListener(
      entry.config,
      cursor,
      entry.memCache,
      data => {
        if (!this._entryIsActive(entry, capturedGeneration) || this.isResourceLimitPaused(entry.key)) return;
        entry.retryAttempt = 0;
        entry.status = 'listening';
        entry.lastError = undefined;
        this._pauses().delete(entry.key);
        try {
          entry.config.onReady?.();
        } catch {}
        this._emitEntry(entry, data);
      },
      isDeleted,
      error => {
        if (!this._entryIsActive(entry, capturedGeneration)) return;
        this._handleSingletonError(entry, error, 'listener');
      },
      () => {
        if (this._entryIsActive(entry, capturedGeneration) && !this.isResourceLimitPaused(entry.key)) {
          entry.retryAttempt = 0;
          entry.status = 'listening';
          entry.lastError = undefined;
          this._pauses().delete(entry.key);
          try {
            entry.config.onReady?.();
          } catch {}
        }
      },
      () => {
        if (!entry.needsServerSeed) return false;
        if (!this._entryIsActive(entry, capturedGeneration) || this.isResourceLimitPaused(entry.key)) return true;
        this._startSingleton(entry);
        return true;
      },
      entry.needsServerSeed
    );
  }

  private _handleSingletonError(
    entry: SingletonEntry,
    error: unknown,
    phase: DeltaSyncPhase
  ): void {
    entry.generation++;
    entry.unsub();
    entry.unsub = () => {};
    if (entry.retryTimer) {
      clearTimeout(entry.retryTimer);
      entry.retryTimer = null;
    }
    entry.retryAttempt++;
    const resourceExhausted = isDeltaResourceExhaustedError(error);
    const maxAttempts = entry.config.retryMaxAttempts ?? DEFAULT_RETRY_ATTEMPTS;
    const willRetry = !resourceExhausted && isRetryableDeltaError(error) && entry.retryAttempt <= maxAttempts;
    const diagnostic = this._recordDiagnostic(
      entry.config,
      error,
      phase,
      entry.retryAttempt,
      willRetry,
      recorded => {
        entry.lastError = recorded;
        entry.status = willRetry ? 'retrying' : 'failed';
        if (resourceExhausted) {
          const hasUsableCache = entry.memCache.length > 0
            || this._hasConfirmedUsableCache(0, this._loadCursor(entry.config.cursorKey, entry.config), false);
          this._recordResourceLimitPause(entry.config, recorded, hasUsableCache);
        }
      }
    );
    if (!willRetry) {
      if (isDeltaAuthorizationError(error)) {
        entry.memCache.splice(0);
        entry.hasHydratedCache = false;
        entry.needsServerSeed = false;
        this._clearPersistentData(entry.config);
        this._emitEntry(entry);
      }
      return;
    }

    const delay = computeDeltaRetryDelay(
      entry.retryAttempt,
      entry.config.retryInitialDelayMs,
      entry.config.retryMaxDelayMs
    );
    entry.retryTimer = setTimeout(() => {
      entry.retryTimer = null;
      if (!entry.destroyed && this._singletons.get(entry.key) === entry && !this.isResourceLimitPaused(entry.key)) {
        this._startSingleton(entry);
      }
    }, delay);
  }

  private _setupSnapshotListener<T extends {
    id?: string;
    lastUpdated?: any;
    _isDeleted?: boolean;
    [key: string]: any;
  }>(
    config: DeltaSyncConfig,
    cursorMillis: number,
    cachedItems: T[],
    onData: (data: T[]) => void,
    isDeleted: (document: any) => boolean,
    onError: (error: unknown) => void,
    onReady?: () => void,
    onServerConfirmed?: () => boolean,
    probeOnly = false
  ): () => void {
    const colRef = collection(this.fb, config.collectionPath);
    const constraints = resolveDeltaListenerConstraints(config);
    const snapshotQuery = cursorMillis > 0
      ? query(
          colRef,
          ...constraints,
          where('lastUpdated', '>', new Date(Math.max(0, cursorMillis - CURSOR_OVERLAP_MS))),
          orderBy('lastUpdated', 'asc')
        )
      : query(colRef, ...constraints, orderBy('lastUpdated', 'desc'), limit(probeOnly ? 1 : 100));

    let isFirstSnapshot = true;
    return onSnapshot(snapshotQuery, snapshot => {
      const fromCache = snapshot.metadata?.fromCache === true;
      const changedDocuments = snapshot.docChanges()
        .filter(change => change.type !== 'removed')
        .length;
      this.readMonitor.record(
        'onSnapshot',
        config.collectionPath,
        isFirstSnapshot ? snapshot.size : changedDocuments,
        {
          phase: isFirstSnapshot ? 'initial' : 'delta',
          fromCache
        }
      );
      isFirstSnapshot = false;

      if (!fromCache && onServerConfirmed?.()) {
        return;
      }

      onReady?.();
      let hasChanges = false;
      let observedCursorMillis = cursorMillis;

      snapshot.docChanges().forEach(change => {
        const docData = change.doc.data() as T;
        (docData as any).id = change.doc.id;
        this._normalizeTimestamps(docData, config.orderByField || 'timestamp');
        observedCursorMillis = Math.max(
          observedCursorMillis,
          deltaValueToMillis(docData.lastUpdated)
        );

        if (change.type === 'removed' || isDeleted(docData)) {
          const index = cachedItems.findIndex(item => item.id === docData.id);
          if (index !== -1) {
            cachedItems.splice(index, 1);
            hasChanges = true;
          }
        } else {
          const index = cachedItems.findIndex(item => item.id === docData.id);
          if (index !== -1) cachedItems[index] = docData;
          else cachedItems.push(docData);
          hasChanges = true;
        }
      });

      // Never advance persistent cache/cursor from an unconfirmed offline snapshot.
      if (!fromCache && !snapshot.empty) {
        this._updateCacheAndCursor(cachedItems, config, observedCursorMillis);
      }
      if (hasChanges) onData([...cachedItems]);
    }, onError);
  }

  private async _fetchInitialBatch<T>(
    config: DeltaSyncConfig,
    forceServer = false
  ): Promise<DeltaInitialBatchResult<T>> {
    const colRef = collection(this.fb, config.collectionPath);
    const maxCacheSize = config.maxCacheSize ?? 1000;
    const constraints = config.queryConstraints || [];
    const initialOrderField = config.initialOrderByField || 'lastUpdated';
    const initialOrderDirection = config.initialOrderDirection || 'desc';
    const limitConstraints: QueryConstraint[] = Number.isFinite(maxCacheSize)
      ? [limit(maxCacheSize)]
      : [];
    const initialQuery = config.initialCollectionScan
      ? query(colRef, ...constraints, ...limitConstraints)
      : query(colRef, ...constraints, orderBy(initialOrderField, initialOrderDirection), ...limitConstraints);
    const snapshot = forceServer
      ? await getDocsFromServer(initialQuery)
      : await getDocs(initialQuery);
    const fromCache = snapshot.metadata?.fromCache === true;
    this.readMonitor.record('getDocs', config.collectionPath, snapshot.size, {
      phase: 'initial',
      fromCache
    });

    const items: T[] = [];
    snapshot.forEach(document => {
      const data = document.data() as T;
      (data as any).id = document.id;
      this._normalizeTimestamps(data, config.orderByField || 'timestamp');
      items.push(data);
    });
    return { items, fromCache };
  }

  private _normalizeTimestamps(data: any, sortField: string): void {
    const normalize = (value: any): any => {
      if (!value || typeof value.toMillis !== 'function') return value;
      const milliseconds = value.toMillis();
      return {
        seconds: Math.floor(milliseconds / 1000),
        nanoseconds: typeof value.nanoseconds === 'number' ? value.nanoseconds : 0,
        milliseconds
      };
    };

    data.lastUpdated = normalize(data.lastUpdated);
    if (sortField !== 'lastUpdated') data[sortField] = normalize(data[sortField]);
  }

  private _updateCacheAndCursor<T extends { lastUpdated?: any; [key: string]: any }>(
    items: T[],
    config: DeltaSyncConfig,
    observedCursorMillis = 0
  ): number {
    const sortField = config.orderByField || 'timestamp';
    const sortDirection = config.orderDirection || 'desc';
    const maxCacheSize = config.maxCacheSize ?? 1000;
    const storedCursor = this._loadCursor(config.cursorKey, config);
    const cursorMillis = getMaxDeltaCursorMillis(items, observedCursorMillis, storedCursor);
    if (items.length >= maxCacheSize) this.coverage?.set(config, 'partial');
    sortAndTrimDeltaItems(items, sortField, sortDirection, maxCacheSize);
    if (cursorMillis > 0) this._volatileCursors.set(config.cursorKey, cursorMillis);

    // IndexedDB is the only durable snapshot. On failure keep the active
    // listener in RAM and reseed from the server when the session restarts.
    if (this.canPersist() && this.idb.isAvailable()) {
      void this.idb.set(config.cacheKey, items, cursorMillis, this.coverage?.get(config));
    }
    return cursorMillis;
  }

  private _loadFromCache<T>(_key: string, _config?: DeltaSyncConfig): T[] {
    // Synchronous reads can only use an active in-memory projection.
    return [];
  }

  private _loadCursor(key: string, _config?: DeltaSyncConfig): number {
    return this._volatileCursors.get(key) ?? 0;
  }

  private _clearPersistentData(config: DeltaSyncConfig, clearVolatileCursor = true): void {
    try {
      localStorage.removeItem(config.cacheKey);
      if (config.cursorKey) {
        localStorage.removeItem(config.cursorKey);
        localStorage.removeItem(this._syncAtKey(config.cursorKey));
      }
    } catch {}
    void this.idb.remove(config.cacheKey);
    if (clearVolatileCursor && config.cursorKey) this._volatileCursors.delete(config.cursorKey);
  }

  private _handlePersistentCacheWriteFailure(config: DeltaSyncConfig, error: unknown): void {
    if (isDeltaStorageQuotaError(error)) {
      const firstFailure = !this._persistenceDisabledKeys.has(config.cacheKey);
      this._persistenceDisabledKeys.add(config.cacheKey);
      // A cache without its matching cursor can make the next session skip data.
      // Keep the current cursor in memory for this tab and force a clean fetch next load.
      this._clearPersistentData(config, false);
      if (firstFailure) this._recordDiagnostic(config, error, 'cache-write', 0, false);
      return;
    }
    this._recordDiagnostic(config, error, 'cache-write', 0, false);
  }

  private _persistWithQuotaRecovery(config: DeltaSyncConfig, write: () => void): boolean {
    try {
      write();
      return true;
    } catch (initialError) {
      if (!isDeltaStorageQuotaError(initialError)) {
        this._handlePersistentCacheWriteFailure(config, initialError);
        return false;
      }

      const protectedKeys = new Set<string>([
        config.cacheKey,
        config.cursorKey,
        config.cursorKey ? this._syncAtKey(config.cursorKey) : ''
      ].filter(Boolean));
      this._singletons.forEach(entry => {
        protectedKeys.add(entry.config.cacheKey);
        if (entry.config.cursorKey) {
          protectedKeys.add(entry.config.cursorKey);
          protectedKeys.add(this._syncAtKey(entry.config.cursorKey));
        }
      });

      const plan = buildDeltaStorageEvictionPlan(
        this._loadKnownStorageKeys(),
        protectedKeys,
        config.cacheKey || config.cursorKey
      );

      let lastError: unknown = initialError;
      for (const candidates of [plan.foreignScope, plan.inactiveCurrentScope]) {
        if (candidates.length === 0) continue;
        this._evictPersistentKeys(candidates);
        try {
          write();
          this._registerStorageKeys(
            config.cacheKey,
            config.cursorKey,
            config.cursorKey ? this._syncAtKey(config.cursorKey) : ''
          );
          return true;
        } catch (retryError) {
          lastError = retryError;
          if (!isDeltaStorageQuotaError(retryError)) break;
        }
      }

      this._handlePersistentCacheWriteFailure(config, lastError);
      return false;
    }
  }

  private _evictPersistentKeys(keys: string[]): void {
    if (keys.length === 0) return;
    try {
      keys.forEach(key => {
        localStorage.removeItem(key);
        void this.idb.remove(key);
      });
    } catch {}
    this._unregisterStorageKeys(...keys);
  }

  private _syncAtKey(cursorKey: string): string {
    return `${cursorKey}__syncAt`;
  }

  private _loadSyncAt(cursorKey: string): number {
    try {
      const value = Number(localStorage.getItem(this._syncAtKey(cursorKey)) || 0);
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch {
      return 0;
    }
  }

  private _entryIsActive(entry: SingletonEntry, capturedGeneration: number): boolean {
    return this._singletons.get(entry.key) === entry
      && isDeltaGenerationActive(entry.generation, capturedGeneration, entry.destroyed);
  }

  private _emitEntry<T>(entry: SingletonEntry<T>, data: T[] = entry.memCache): void {
    entry.callbacks.forEach(callback => {
      try {
        callback([...data]);
      } catch (error) {
        console.error('[DeltaSync] Subscriber callback failed:', error);
      }
    });
  }

  private _recordDiagnostic(
    config: DeltaSyncConfig,
    error: unknown,
    phase: DeltaSyncPhase,
    attempt: number,
    willRetry: boolean,
    beforeNotify?: (diagnostic: DeltaSyncDiagnostic) => void
  ): DeltaSyncDiagnostic {
    const diagnostic: DeltaSyncDiagnostic = {
      timestamp: Date.now(),
      phase,
      collectionPath: config.collectionPath,
      cacheKey: config.cacheKey,
      errorCode: getDeltaErrorCode(error),
      message: String((error as DeltaErrorLike | null)?.message || error || 'Unknown DeltaSync error'),
      attempt,
      willRetry
    };
    this._diagnostics.push(diagnostic);
    if (this._diagnostics.length > 100) this._diagnostics.splice(0, this._diagnostics.length - 100);
    beforeNotify?.(diagnostic);
    config.onError?.(diagnostic);
    console.warn(
      `[DeltaSync] ${diagnostic.phase} ${diagnostic.collectionPath}: ${diagnostic.errorCode} `
      + `(attempt ${diagnostic.attempt}, retry=${diagnostic.willRetry})`,
      diagnostic
    );
    return diagnostic;
  }

  private _registerStorageKeys(...keys: string[]): void {
    try {
      const registry = new Set(this._loadStorageRegistry());
      keys.filter(Boolean).forEach(key => registry.add(key));
      localStorage.setItem(CACHE_REGISTRY_KEY, JSON.stringify([...registry]));
    } catch {}
  }

  private _unregisterStorageKeys(...keys: string[]): void {
    try {
      const removed = new Set(keys);
      const registry = this._loadStorageRegistry().filter(key => !removed.has(key));
      if (registry.length) localStorage.setItem(CACHE_REGISTRY_KEY, JSON.stringify(registry));
      else localStorage.removeItem(CACHE_REGISTRY_KEY);
    } catch {}
  }

  private _loadStorageRegistry(): string[] {
    try {
      const raw = localStorage.getItem(CACHE_REGISTRY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(key => typeof key === 'string') : [];
    } catch {
      return [];
    }
  }

  private _loadKnownStorageKeys(): string[] {
    const keys = new Set(this._loadStorageRegistry());
    try {
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (key?.includes('__ds3__')) keys.add(key);
      }
    } catch {}
    return [...keys];
  }

  private _purgeLegacyUnscopedCachesOnce(): void {
    try {
      if (localStorage.getItem(CACHE_MIGRATION_KEY) === 'true') return;
      this._purgeLegacyUnscopedCaches();
      localStorage.setItem(CACHE_MIGRATION_KEY, 'true');
    } catch {}
  }

  private _purgeLegacyUnscopedCaches(): void {
    try {
      const keysToRemove: string[] = [];
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (
          key &&
          (LEGACY_CACHE_KEYS.has(key) || LEGACY_CACHE_PREFIXES.some(prefix => key.startsWith(prefix))) &&
          !key.includes('__ds3__')
        ) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(key => localStorage.removeItem(key));
    } catch {}
  }
}
