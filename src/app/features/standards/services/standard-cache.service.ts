import { Injectable, inject, effect, signal } from '@angular/core';
import { FirebaseService } from '../../../core/services/firebase.service';
import { AuthService } from '../../../core/services/auth.service';
import { FirestoreReadMonitor } from '../../../core/services/firestore-read-monitor.service';
import {
  collection, getCountFromServer, getDocs, getDocsFromServer, getDoc, getDocFromServer, doc, documentId,
  Timestamp, Unsubscribe, limit, orderBy, query, startAfter, where,
  Query, QueryDocumentSnapshot, QuerySnapshot
} from 'firebase/firestore';
import { ReferenceStandard, StandardRequest, UsageLog } from '../../../core/models/standard.model';
import { readExportHistory } from '../../../core/services/export-history';
import { ReadSnapshotService } from '../../../core/services/read-snapshot.service';
import {
  buildScopedDeltaKey,
  DeltaSyncDiagnostic,
  DeltaSyncResourceLimitState,
  DeltaSyncService,
} from '../../../core/services/delta-sync.service';
import {
  StandardExpiryAlertSummary,
  getPersonallyUsedStandardIds,
  isFefoCandidate,
  parseStandardDate,
  summarizeStandardExpiryAlerts
} from '../../../shared/utils/standard-fefo';
import { normalizeLegacyStandardRequestStatus } from '../../../shared/utils/standard-workflow';
import {
  ACTIVE_STANDARD_STATUSES,
  StandardCodeMatchClassification,
  buildLegacyCaseVariants,
  classifyStandardCodeMatches,
  isActiveStandardStatus,
  isLikelyCasToken,
  isLikelyInternalIdToken,
  isLikelyStandardCodeToken,
  normalizeStandardMatchText,
  normalizeStandardSearchKeyTerm,
  selectPrimaryStandardQueryToken
} from '../../../shared/utils/standard-query';

export interface BoundedStandardsQueryBatch {
  items: ReferenceStandard[];
  fromCache: boolean;
  hitLimit: boolean;
}

export interface OperationalStandardSearchResult {
  items: ReferenceStandard[];
  source: 'memory' | 'cache' | 'query';
  truncated: boolean;
  /** True only when backed by a certified complete in-memory catalogue snapshot. */
  complete: boolean;
  fromCache: boolean;
}

export interface StandardCodeLookupResult extends StandardCodeMatchClassification {
  source: 'memory' | 'cache' | 'query';
  /**
   * True only when the lookup can reliably rule out duplicate matches (certified
   * complete memory catalogue, or online un-truncated server lookup on unique/normalized ID).
   */
  authoritative: boolean;
  truncated: boolean;
  fromCache: boolean;
  uniquenessWarning?: string;
}

function normalizeBoundedBatchResult(
  raw: ReferenceStandard[] | BoundedStandardsQueryBatch
): BoundedStandardsQueryBatch {
  if (Array.isArray(raw)) {
    return { items: raw, fromCache: false, hitLimit: false };
  }
  return {
    items: Array.isArray(raw?.items) ? raw.items : [],
    fromCache: raw?.fromCache === true,
    hitLimit: raw?.hitLimit === true
  };
}

function isMissingCompositeIndexError(error: unknown): boolean {
  const err = error as { code?: unknown; message?: unknown } | null | undefined;
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === 'failed-precondition' || code === 'firestore/failed-precondition' || msg.includes('requires an index');
}

/** Re-read a little before the snapshot cursor so late commits are not missed. */
const SNAPSHOT_OVERLAP_MS = 5 * 60_000;

/**
 * StandardCacheService — Quản lý cache cho ReferenceStandards.
 *
 * v2: Dùng DeltaSyncService singleton mode thay vì tự quản lý listener.
 * Chiến lược cache:
 *  L1: DeltaSync memCache (in-memory, 0 reads, mất khi F5)
 *  L2: DeltaSync localStorage (0 reads, sống qua F5)
 *  L3: DeltaSync delta listener (chỉ đọc docs THAY ĐỔI kể từ cursor)
 */
@Injectable({ providedIn: 'root' })
export class StandardCacheService {
  /**
   * Dashboard FEFO lookup must never fall back to a collection-wide read.
   * The query is ordered by the normalized YYYY-MM-DD expiry value, so the
   * first eligible document is the nearest usable lot. A small bounded scan
   * is retained for legacy rows whose workflow flags make the first rows
   * unavailable.
   */
  private readonly FEFO_PAGE_SIZE = 50;
  private readonly FEFO_MAX_PAGES = 10;
  private readonly EXPIRY_ALERT_LIMIT = 25;
  private readonly EXPIRY_ALERT_MAX_PAGES = 3;
  private readonly EXPIRY_ALERT_CACHE_TTL_MS = 5 * 60_000;
  private readonly PERSONAL_REQUEST_DELTA_MAX_CACHE_SIZE = 1000;
  private readonly SEARCH_QUERY_CACHE_TTL_MS = 60_000;
  private readonly SEARCH_QUERY_CACHE_MAX_ENTRIES = 40;
  private readonly CODE_LOOKUP_LIMIT = 25;

  /** Incremented whenever the complete/operational standards cache changes. */
  readonly cacheVersion = signal(0);

  private fb = inject(FirebaseService);
  private auth = inject(AuthService);
  private readMonitor = inject(FirestoreReadMonitor);
  private readSnapshots = inject(ReadSnapshotService, { optional: true });
  deltaSync = inject(DeltaSyncService);

  /** @deprecated Không dùng trực tiếp, chỉ để tương thích ngược */
  readonly STD_CACHE_KEY        = 'lims_std_list_cache';
  readonly STD_SYNC_SECONDS_KEY = 'lims_std_sync_seconds';

  // Key thực sự DeltaSync đang dùng (computed sau khi APP_ID sẵn sàng)
  get _deltaCacheKey()  {
    return buildScopedDeltaKey(
      'lims_reference_standards_cache_' + this.fb.APP_ID,
      this.auth.getDeltaCacheScope()
    );
  }
  get _deltaCursorKey() {
    return buildScopedDeltaKey(
      'lims_reference_standards_sync_seconds_' + this.fb.APP_ID,
      this.auth.getDeltaCacheScope()
    );
  }

  // Complete non-deleted catalogue snapshot. This must never be populated from
  // the bounded/operational DeltaSync cache because import/admin flows rely on
  // it as proof that the whole catalogue was scanned.
  _memStandards: ReferenceStandard[] | null = null;
  private completeCatalogueScope: string | null = null;
  private completeCatalogueLoadedAt = 0;
  private completeActiveStandards: ReferenceStandard[] | null = null;
  private completeActiveScope: string | null = null;
  private completeActiveLoadedAt = 0;
  private fullCatalogueLoad?: Promise<ReferenceStandard[]>;
  private fullCatalogueLoadScope: string | null = null;
  private activeCatalogueLoad?: Promise<{ items: ReferenceStandard[]; reads: number }>;
  private activeCatalogueLoadScope: string | null = null;

  // Dedupe concurrent cache misses for the same standard ID. Without this,
  // two components opening at the same time can issue identical getDoc reads
  // before either result has a chance to populate the shared cache.
  private readonly standardByIdInFlight = new Map<string, Promise<ReferenceStandard | null>>();

  // Bounded search & QR code lookup caches (scoped by authScope, short TTL).
  // Kept strictly separate from _memStandards so partial search hits are never
  // mistaken for a complete catalogue snapshot.
  private searchQueryCache = new Map<string, { result: OperationalStandardSearchResult; expiresAt: number }>();
  private standardSearchInFlight = new Map<string, Promise<OperationalStandardSearchResult>>();
  private codeLookupCache = new Map<string, { result: StandardCodeLookupResult; expiresAt: number }>();
  private codeLookupInFlight = new Map<string, Promise<StandardCodeLookupResult>>();

  // Scoped TTL cache & in-flight dedupe for Home expiry alert summaries.
  private expiryAlertSummaryCache = new Map<string, { summary: StandardExpiryAlertSummary; expiresAt: number }>();
  private expiryAlertInFlight = new Map<string, Promise<StandardExpiryAlertSummary | null>>();

  // Monotonic invalidation generations prevent stale in-flight queries from
  // repopulating caches after a mutation, DeltaSync update, or logout.
  private searchCacheGeneration = 0;
  private expiryAlertCacheGeneration = 0;
  private lastObservedScope: string | null = null;

  readonly syncDiagnosticError = signal<DeltaSyncDiagnostic | null>(null);
  readonly resourceLimitState = signal<DeltaSyncResourceLimitState | null>(null);
  readonly isRetryingSync = signal(false);
  private errorCallbacks = new Set<(diagnostic: DeltaSyncDiagnostic) => void>();
  private readyCallbacks = new Set<() => void>();

  // Trạng thái view (giữ lại khi Back từ detail)
  listState = {
    searchTerm: '',
    sortOption: 'received_desc',
    viewMode: '' as 'list' | 'grid' | ''
  };

  private _deltaSyncConfig() {
    return {
      cacheKey: this._deltaCacheKey,
      cursorKey: this._deltaCursorKey,
      collectionPath: `artifacts/${this.fb.APP_ID}/reference_standards`,
      // Giữ toàn bộ danh mục trong L1 để tìm khóa import/idempotency chính xác.
      // localStorage có thể từ chối ở quy mô lớn, nhưng DeltaSync vẫn giữ L1 và
      // tự phục hồi từ Firestore thay vì âm thầm cắt danh mục ở 3.000 bản ghi.
      maxCacheSize: 10000,
      // Operational consumers never need historical soft-deleted standards.
      // Keep the client-side isDeletedFn below as defense in depth for
      // inconsistent legacy documents whose status and delete flag disagree.
      queryConstraints: [
        where('status', 'in', [...ACTIVE_STANDARD_STATUSES])
      ],
      // OPTIMIZED (sau migration lastUpdated): cursor-based delta sync
      // Lần đầu: fetch toàn collection 1 lần → ghi cursor lastUpdated
      // Các lần sau: chỉ fetch docs có lastUpdated > cursor (~95% tiết kiệm reads)
      orderByField: 'lastUpdated',
      orderDirection: 'desc' as const,
      initialCollectionScan: false,
      // Deltas must see every status: with the seed filter above, a standard
      // deleted while the list was closed would never leave the resumed cache.
      listenerQueryConstraints: [],
      isDeletedFn: (doc: any) => doc._isDeleted === true
        || (doc.status !== undefined && !isActiveStandardStatus(doc.status)),
      loadSeed: async () => await this.readSnapshots?.load<ReferenceStandard>('standards') ?? null,
      onError: (diagnostic: DeltaSyncDiagnostic) => this._handleDeltaSyncError(diagnostic),
      onReady: () => this._handleDeltaSyncReady(),
    };
  }

  private _handleDeltaSyncError(diagnostic: DeltaSyncDiagnostic): void {
    this.syncDiagnosticError?.set(diagnostic);
    this.resourceLimitState?.set(this.deltaSync.getResourceLimitState(this._deltaCacheKey));
    this.isRetryingSync?.set(false);
    for (const cb of [...(this.errorCallbacks ?? [])]) {
      try {
        cb(diagnostic);
      } catch (err) {
        console.error('[StandardCacheService] Error in onError listener:', err);
      }
    }
  }

  private _handleDeltaSyncReady(): void {
    const pauseState = this.deltaSync.getResourceLimitState(this._deltaCacheKey);
    this.resourceLimitState?.set(pauseState);
    if (!pauseState) {
      this.syncDiagnosticError?.set(null);
      this.isRetryingSync?.set(false);
      for (const cb of [...(this.readyCallbacks ?? [])]) {
        try {
          cb();
        } catch (err) {
          console.error('[StandardCacheService] Error in onReady listener:', err);
        }
      }
    }
  }

  private _handleDeltaSyncData(
    data: ReferenceStandard[],
    callback: (standards: ReferenceStandard[]) => void,
  ): void {
    const pauseState = this.deltaSync.getResourceLimitState(this._deltaCacheKey);
    this.resourceLimitState?.set(pauseState);
    if (!pauseState) {
      this.syncDiagnosticError?.set(null);
      this.isRetryingSync?.set(false);
    }
    // A filtered/bounded delta projection cannot prove catalogue completeness.
    // Invalidate full snapshots when remote data changes; the next bulk caller
    // shares a fresh server load, including legacy rows without lastUpdated.
    this._memStandards = null;
    this.completeCatalogueScope = null;
    this.completeActiveStandards = null;
    this.completeActiveScope = null;
    this._clearOperationalSearchCaches();
    this.cacheVersion.update(v => v + 1);
    callback(data);
  }

  private _clearOperationalSearchCaches(): void {
    this.searchCacheGeneration = (this.searchCacheGeneration ?? 0) + 1;
    this.expiryAlertCacheGeneration = (this.expiryAlertCacheGeneration ?? 0) + 1;
    this.searchQueryCache?.clear();
    this.standardSearchInFlight?.clear();
    this.codeLookupCache?.clear();
    this.codeLookupInFlight?.clear();
    this.expiryAlertSummaryCache?.clear();
    this.expiryAlertInFlight?.clear();
  }

  /**
   * Invalidate cached expiry alert summaries (both manager and personal) after
   * request/usage/lifecycle mutations so Workspace Home refreshes promptly.
   */
  invalidateExpiryAlertCache(bumpVersion = true): void {
    this.expiryAlertCacheGeneration = (this.expiryAlertCacheGeneration ?? 0) + 1;
    this.expiryAlertSummaryCache?.clear();
    this.expiryAlertInFlight?.clear();
    if (bumpVersion) {
      this.cacheVersion.update(v => v + 1);
    }
  }


  constructor() {
    effect(() => {
      const user = this.auth.currentUser();
      const scope = this.auth.getDeltaCacheScope();
      if (!user) {
        this.lastObservedScope = null;
        this._cleanupOnLogout();
        return;
      }
      if (this.lastObservedScope !== null && this.lastObservedScope !== scope) {
        this._clearOperationalSearchCaches();
        this.cacheVersion.update(v => v + 1);
      }
      this.lastObservedScope = scope;
    });
  }

  // ─── Cleanup khi logout ──────────────────────────────────────────────────────
  private _cleanupOnLogout(): void {
    this.listState = { searchTerm: '', sortOption: 'received_desc', viewMode: '' };
    this.deltaSync.destroySingleton(this._deltaCacheKey);
    this._memStandards = null;
    this.completeCatalogueScope = null;
    this.completeCatalogueLoadedAt = 0;
    this.completeActiveStandards = null;
    this.completeActiveScope = null;
    this.completeActiveLoadedAt = 0;
    this.fullCatalogueLoad = undefined;
    this.fullCatalogueLoadScope = null;
    this.activeCatalogueLoad = undefined;
    this.activeCatalogueLoadScope = null;
    this.standardByIdInFlight.clear();
    this._clearOperationalSearchCaches();
    this.syncDiagnosticError?.set(null);
    this.resourceLimitState?.set(null);
    this.isRetryingSync?.set(false);
  }

  // ─── Singleton Listener (thay thế cả startRealtimeDeltaListener + listenToStandards) ──
  /**
   * Subscribe vào DeltaSync singleton cho reference_standards.
   *
   * Trước v2: Có 2 listener riêng biệt:
   *  - startRealtimeDeltaListener() → singleton tự xây (lastUpdated > now)
   *  - listenToStandards() → DeltaSync classic (cursor-based)
   * → 2 listener cho 1 collection = lãng phí.
   *
   * Sau v2: 1 singleton duy nhất, cursor-based, in-memory cache.
   */
  startRealtimeDeltaListener(
    cb: () => void,
    onError?: (diagnostic: DeltaSyncDiagnostic) => void,
    onReady?: () => void,
  ): () => void {
    return this.listenToStandards(() => cb(), onError, onReady);
  }

  // ─── Delta Sync Listener (backward compat) ─────────────────────────────────
  listenToStandards(
    callback: (standards: ReferenceStandard[]) => void,
    onError?: (diagnostic: DeltaSyncDiagnostic) => void,
    onReady?: () => void,
  ): Unsubscribe {
    this.errorCallbacks ??= new Set();
    this.readyCallbacks ??= new Set();
    if (onError) {
      this.errorCallbacks.add(onError);
    }
    if (onReady) {
      this.readyCallbacks.add(onReady);
    }
    const unregister = this.deltaSync.startSingletonListener<ReferenceStandard>(
      this._deltaSyncConfig(),
      (data) => this._handleDeltaSyncData(data, callback),
    );
    const currentPause = this.deltaSync.getResourceLimitState(this._deltaCacheKey);
    this.resourceLimitState?.set(currentPause);
    if (currentPause && onError) {
      const currentDiag: DeltaSyncDiagnostic =
        this.syncDiagnosticError?.() ?? currentPause.diagnostic;
      onError(currentDiag);
    } else if (!currentPause && onReady && this.deltaSync.getSingletonStatus?.(this._deltaCacheKey) === 'listening') {
      onReady();
    }
    // Trả về dưới dạng Unsubscribe để giữ type compatibility
    return (() => {
      if (onError) {
        this.errorCallbacks?.delete(onError);
      }
      if (onReady) {
        this.readyCallbacks?.delete(onReady);
      }
      unregister();
    }) as unknown as Unsubscribe;
  }

  getStandardsResourceLimitState(): DeltaSyncResourceLimitState | null {
    const state = this.deltaSync.getResourceLimitState(this._deltaCacheKey);
    this.resourceLimitState?.set(state);
    return state;
  }

  retryStandardsSync(): boolean {
    const beforeStatus = this.deltaSync.getSingletonStatus?.(this._deltaCacheKey);
    if (this.isRetryingSync?.() && beforeStatus === 'starting') return false;
    this.isRetryingSync?.set(true);
    this.syncDiagnosticError?.set(null);
    const started = this.deltaSync.retryResourceLimitedSync(this._deltaCacheKey);
    this.resourceLimitState?.set(this.deltaSync.getResourceLimitState(this._deltaCacheKey));
    const afterStatus = this.deltaSync.getSingletonStatus?.(this._deltaCacheKey);
    if (!started || afterStatus === 'listening') {
      this.isRetryingSync?.set(false);
    }
    return started;
  }

  // ─── Cache Invalidation ──────────────────────────────────────────────────────
  /**
   * Xóa toàn bộ cache standards (memory + localStorage).
   * Buộc lần tải tiếp theo phải fetch lại từ Firestore.
   */
  invalidateLocalStandardsCache(): void {
    this._memStandards = null;
    this.completeCatalogueScope = null;
    this.completeCatalogueLoadedAt = 0;
    this.completeActiveStandards = null;
    this.completeActiveScope = null;
    this.completeActiveLoadedAt = 0;
    this.fullCatalogueLoad = undefined;
    this.fullCatalogueLoadScope = null;
    this.activeCatalogueLoad = undefined;
    this.activeCatalogueLoadScope = null;
    this._clearOperationalSearchCaches();
    this.syncDiagnosticError.set(null);
    this.resourceLimitState.set(null);
    this.isRetryingSync.set(false);
    this.deltaSync.destroySingleton(this._deltaCacheKey);
    this.deltaSync.clearCache(this._deltaCacheKey, this._deltaCursorKey);
    // Xóa cả key cũ (legacy)
    localStorage.removeItem(this.STD_SYNC_SECONDS_KEY);
    localStorage.removeItem(this.STD_CACHE_KEY);
  }

  /** @deprecated Dùng invalidateLocalStandardsCache() */
  invalidateStandardsCache(): void { this.invalidateLocalStandardsCache(); }

  // ─── Single Standard Lookup ──────────────────────────────────────────────────
  /** Verify the selected lot against the server before opening a borrow request. */
  async getStandardForBorrow(stdId: string): Promise<ReferenceStandard | null> {
    const scope = this.auth.getDeltaCacheScope();
    const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'reference_standards', stdId);
    const snap = await getDocFromServer(ref);
    this.readMonitor.record('getDoc', ref.path, 1, { fromCache: snap.metadata.fromCache });
    if (scope !== this.auth.getDeltaCacheScope()) return null;
    const data = snap.data();
    if (!data || data['_isDeleted'] === true || data['status'] === 'DELETED') return null;
    return { ...data, id: snap.id } as ReferenceStandard;
  }

  async getStandardById(stdId: string): Promise<ReferenceStandard | null> {
    const cached = this.deltaSync.getCache<ReferenceStandard>(this._deltaCacheKey);
    if (cached) {
      const found = cached.find(s => s.id === stdId);
      if (found) return found;
    }

    const existingRead = this.standardByIdInFlight.get(stdId);
    if (existingRead) return existingRead;

    const read = (async (): Promise<ReferenceStandard | null> => {
      try {
        const path = `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}`;
        const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'reference_standards', stdId);
        const snap = await getDoc(ref);
        this.readMonitor.record('getDoc', path, 1, { fromCache: snap.metadata.fromCache });

        if (!snap.exists()) {
          // Clear any stale persisted copy so the next lookup does not revive it.
          this._mergeAndSave([], [stdId]);
          return null;
        }

        const data = snap.data();
        if (data['_isDeleted'] === true || data['status'] === 'DELETED') {
          this._mergeAndSave([], [stdId]);
          return null;
        }

        const standard = { id: snap.id, ...data } as ReferenceStandard;
        // A successful fallback read becomes part of the canonical shared cache,
        // so repeated detail/lookups for the same ID are zero-read afterwards.
        this._mergeAndSave([standard], []);
        return standard;
      } catch (e) {
        console.error('[StandardCacheService] getStandardById error:', e);
        return null;
      } finally {
        this.standardByIdInFlight.delete(stdId);
      }
    })();

    this.standardByIdInFlight.set(stdId, read);
    return read;
  }

  getAllStandardsFromCache(): ReferenceStandard[] {
    return this.deltaSync.getCache<ReferenceStandard>(this._deltaCacheKey) ?? [];
  }

  /**
   * True ONLY when a certified complete non-deleted catalogue is already loaded
   * in memory for the current auth scope. A bounded/listening DeltaSync cache
   * is NOT treated as complete (it filters statuses, caps at 10,000, and orders
   * by lastUpdated, so legacy rows lacking lastUpdated may be absent).
   */
  isOperationalStandardsCacheReady(): boolean {
    return this.getCompleteCatalogueFromMemory() !== null;
  }

  /**
   * Bounded on-demand search for Unified Search and Workspace Standards Launcher.
   * Uses a certified in-memory complete catalogue when available (0 reads),
   * otherwise uses local DeltaSync hits as fast suggestions and runs small
   * indexed server queries (`search_key` prefix + `search_tokens` array-contains
   * + normalized & case-variant code queries) without scanning the collection.
   * `forceRefresh: true` always bypasses local caches and queries Firestore fresh.
   */
  async searchOperationalStandards(
    rawQuery: string,
    options?: { limit?: number; forceRefresh?: boolean }
  ): Promise<OperationalStandardSearchResult> {
    if (!this.auth.canViewStandards() && !this.auth.canViewStandardAudit()) {
      return { items: [], source: 'cache', truncated: false, complete: false, fromCache: false };
    }

    const maxResults = Math.max(1, Math.min(options?.limit ?? 15, 25));
    const trimmed = String(rawQuery || '').trim();
    const normalized = normalizeStandardMatchText(trimmed);

    // 1. Complete memory catalogue already loaded (skipped on explicit forceRefresh) -> 0 reads
    if (!options?.forceRefresh) {
      const mem = this.getCompleteCatalogueFromMemory();
      if (mem) {
        const classified = classifyStandardCodeMatches(mem, trimmed, maxResults + 1);
        return {
          items: classified.matches.slice(0, maxResults),
          source: 'memory',
          truncated: classified.matches.length > maxResults,
          complete: true,
          fromCache: false
        };
      }
    }

    // 2. Empty or 1-char query -> never hit Firestore; return whatever is already warm locally
    if (normalized.length < 2) {
      const warmLocal = this.getAllStandardsFromCache();
      const classified = classifyStandardCodeMatches(warmLocal, trimmed, maxResults + 1);
      return {
        items: classified.matches.slice(0, maxResults),
        source: 'cache',
        truncated: classified.matches.length > maxResults,
        complete: false,
        fromCache: false
      };
    }

    // 3. When DeltaSync is listening and NOT forceRefresh: return warm hits immediately ONLY
    //    if they already fill `maxResults`; if fewer matches exist (e.g. legacy doc missing
    //    `lastUpdated`), fall through to bounded server queries (TTL-cached for 60s).
    if (!options?.forceRefresh && this.deltaSync.getSingletonStatus?.(this._deltaCacheKey) === 'listening') {
      const warmLocal = this.getAllStandardsFromCache();
      const localClassified = classifyStandardCodeMatches(warmLocal, trimmed, maxResults + 1);
      if (localClassified.matches.length >= maxResults) {
        return {
          items: localClassified.matches.slice(0, maxResults),
          source: 'cache',
          truncated: localClassified.matches.length > maxResults,
          complete: false,
          fromCache: false
        };
      }
    }

    const scope = this.auth.getDeltaCacheScope();
    const cacheKey = `${scope}|${maxResults}|${normalized}`;
    this.searchQueryCache ??= new Map();
    this.standardSearchInFlight ??= new Map();

    if (!options?.forceRefresh) {
      const cachedEntry = this.searchQueryCache.get(cacheKey);
      if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
        return {
          ...cachedEntry.result,
          items: [...cachedEntry.result.items]
        };
      }
      const inFlight = this.standardSearchInFlight.get(cacheKey);
      if (inFlight) return inFlight;
    }

    const capturedGen = this.searchCacheGeneration ?? 0;
    const load = (async (): Promise<OperationalStandardSearchResult> => {
      const remoteBatch = normalizeBoundedBatchResult(
        await this.runBoundedOperationalSearchQueries(trimmed, maxResults)
      );
      if (scope !== this.auth.getDeltaCacheScope()) {
        return { items: [], source: 'query', truncated: false, complete: false, fromCache: remoteBatch.fromCache };
      }
      const localWarm = this.getAllStandardsFromCache();
      const byId = new Map<string, ReferenceStandard>();
      for (const item of [...remoteBatch.items, ...localWarm]) {
        if (item?.id && item._isDeleted !== true && item.status !== 'DELETED' && !byId.has(item.id)) {
          byId.set(item.id, item);
        }
      }
      const classified = classifyStandardCodeMatches([...byId.values()], trimmed, maxResults + 1);
      const result: OperationalStandardSearchResult = {
        items: classified.matches.slice(0, maxResults),
        source: 'query',
        truncated: remoteBatch.hitLimit || remoteBatch.fromCache || classified.matches.length > maxResults,
        complete: false,
        fromCache: remoteBatch.fromCache
      };

      if (
        !remoteBatch.fromCache &&
        capturedGen === (this.searchCacheGeneration ?? 0) &&
        scope === this.auth.getDeltaCacheScope()
      ) {
        this.putBoundedMapEntry(
          this.searchQueryCache,
          cacheKey,
          { result, expiresAt: Date.now() + (this.SEARCH_QUERY_CACHE_TTL_MS ?? 60_000) }
        );
      }

      return {
        ...result,
        items: [...result.items]
      };
    })();

    this.standardSearchInFlight.set(cacheKey, load);
    try {
      return await load;
    } finally {
      if (this.standardSearchInFlight.get(cacheKey) === load) {
        this.standardSearchInFlight.delete(cacheKey);
      }
    }
  }

  /**
   * Bounded exact/targeted lookup for QR code scans in Standards Launcher.
   * Never treats the bounded DeltaSync cache as sufficient proof of uniqueness:
   * always checks the certified complete catalogue or runs bounded server queries
   * (normalized fields + case variants + status-filtered indexes) and only sets
   * `authoritative: true` when duplicates can be reliably ruled out.
   */
  async lookupStandardByCode(
    rawCode: string,
    options?: { forceRefresh?: boolean }
  ): Promise<StandardCodeLookupResult> {
    if (!this.auth.canViewStandards() && !this.auth.canViewStandardAudit()) {
      return {
        matches: [],
        exactMatches: [],
        ambiguousExact: false,
        source: 'cache',
        authoritative: false,
        truncated: false,
        fromCache: false
      };
    }

    const code = String(rawCode || '').trim();
    const normalized = normalizeStandardMatchText(code);
    if (!normalized) {
      return {
        matches: [],
        exactMatches: [],
        ambiguousExact: false,
        source: 'cache',
        authoritative: false,
        truncated: false,
        fromCache: false
      };
    }

    if (!options?.forceRefresh) {
      const mem = this.getCompleteCatalogueFromMemory();
      if (mem) {
        return {
          ...classifyStandardCodeMatches(mem, code),
          source: 'memory',
          authoritative: true,
          truncated: false,
          fromCache: false
        };
      }
    }

    const scope = this.auth.getDeltaCacheScope();
    const cacheKey = `${scope}|${normalized}`;
    this.codeLookupCache ??= new Map();
    this.codeLookupInFlight ??= new Map();

    if (!options?.forceRefresh) {
      const cachedEntry = this.codeLookupCache.get(cacheKey);
      if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
        return {
          ...cachedEntry.result,
          matches: [...cachedEntry.result.matches],
          exactMatches: [...cachedEntry.result.exactMatches]
        };
      }
      const inFlight = this.codeLookupInFlight.get(cacheKey);
      if (inFlight) return inFlight;
    }

    const capturedGen = this.searchCacheGeneration ?? 0;
    const load = (async (): Promise<StandardCodeLookupResult> => {
      const remoteBatch = normalizeBoundedBatchResult(await this.runBoundedCodeLookupQueries(code));
      if (scope !== this.auth.getDeltaCacheScope()) {
        return {
          matches: [],
          exactMatches: [],
          ambiguousExact: false,
          source: 'query',
          authoritative: false,
          truncated: true,
          fromCache: remoteBatch.fromCache
        };
      }
      const localWarm = this.getAllStandardsFromCache();
      const byId = new Map<string, ReferenceStandard>();
      for (const item of [...remoteBatch.items, ...localWarm]) {
        if (item?.id && item._isDeleted !== true && item.status !== 'DELETED' && !byId.has(item.id)) {
          byId.set(item.id, item);
        }
      }
      const classified = classifyStandardCodeMatches([...byId.values()], code);
      const truncated = remoteBatch.hitLimit || remoteBatch.fromCache;
      const { authoritative, uniquenessWarning } = this.evaluateQrUniquenessAuthority(
        code,
        normalized,
        classified,
        remoteBatch.fromCache,
        remoteBatch.hitLimit
      );

      const result: StandardCodeLookupResult = {
        ...classified,
        source: 'query',
        authoritative,
        truncated,
        fromCache: remoteBatch.fromCache,
        ...(uniquenessWarning ? { uniquenessWarning } : {})
      };

      if (
        !remoteBatch.fromCache &&
        capturedGen === (this.searchCacheGeneration ?? 0) &&
        scope === this.auth.getDeltaCacheScope()
      ) {
        this.putBoundedMapEntry(
          this.codeLookupCache,
          cacheKey,
          { result, expiresAt: Date.now() + (this.SEARCH_QUERY_CACHE_TTL_MS ?? 60_000) }
        );
      }

      return {
        ...result,
        matches: [...result.matches],
        exactMatches: [...result.exactMatches]
      };
    })();

    this.codeLookupInFlight.set(cacheKey, load);
    try {
      return await load;
    } finally {
      if (this.codeLookupInFlight.get(cacheKey) === load) {
        this.codeLookupInFlight.delete(cacheKey);
      }
    }
  }

  private evaluateQrUniquenessAuthority(
    rawCode: string,
    normalizedCode: string,
    classified: StandardCodeMatchClassification,
    fromCache: boolean,
    hitLimit: boolean
  ): { authoritative: boolean; uniquenessWarning?: string } {
    if (fromCache) {
      return {
        authoritative: false,
        uniquenessWarning: 'Đang dùng dữ liệu bộ đệm offline, chưa thể kiểm tra mã trùng trên máy chủ.'
      };
    }
    if (hitLimit) {
      return {
        authoritative: false,
        uniquenessWarning: 'Kết quả truy vấn chạm giới hạn an toàn nên chưa thể loại trừ hoàn toàn lô trùng mã.'
      };
    }
    if (classified.exactMatches.length !== 1) {
      return { authoritative: true };
    }

    const match = classified.exactMatches[0];
    // Document ID or uppercase-enforced internal_id match is unambiguous on server.
    if (match.id === rawCode || normalizeStandardMatchText(match.internal_id || '') === normalizedCode) {
      return { authoritative: true };
    }

    // Lot number / product code match: if alphabetic letters exist and the record
    // predates normalized `*_norm` indexing, arbitrary mixed-case legacy siblings
    // (beyond exact/UPPER/lower) cannot be excluded without full scan.
    const hasAlpha = /[a-z]/i.test(rawCode);
    const matchedLot = normalizeStandardMatchText(match.lot_number || '') === normalizedCode;
    const matchedProduct = normalizeStandardMatchText(match.product_code || '') === normalizedCode;
    const missingNormIndex =
      (matchedLot && !match.lot_number_norm) ||
      (matchedProduct && !match.product_code_norm);

    if (hasAlpha && missingNormIndex) {
      return {
        authoritative: false,
        uniquenessWarning: 'Hồ sơ dữ liệu cũ chưa có chỉ mục chuẩn hóa hoa/thường nên cần xác nhận thủ công để tránh chọn nhầm lô.'
      };
    }

    return { authoritative: true };
  }

  protected async runBoundedOperationalSearchQueries(
    trimmedQuery: string,
    maxResults: number
  ): Promise<ReferenceStandard[] | BoundedStandardsQueryBatch> {
    const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'reference_standards');
    const colPath = `artifacts/${this.fb.APP_ID}/reference_standards`;
    const searchKeyTerm = normalizeStandardSearchKeyTerm(trimmedQuery);
    const normalized = normalizeStandardMatchText(trimmedQuery);
    const primaryToken = selectPrimaryStandardQueryToken(trimmedQuery);
    const fetchLimit = Math.max(maxResults, 20);
    const codeLimit = this.CODE_LOOKUP_LIMIT ?? 25;
    const queries: Promise<BoundedStandardsQueryBatch>[] = [];

    if (searchKeyTerm.length >= 2) {
      queries.push(
        this.execBoundedStandardsQuery(
          query(
            colRef,
            where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
            where('search_key', '>=', searchKeyTerm),
            where('search_key', '<=', searchKeyTerm + '\uf8ff'),
            orderBy('search_key', 'asc'),
            limit(fetchLimit)
          ),
          colPath,
          fetchLimit
        )
      );
    }

    // Mid-name / chemical-name / manufacturer / CAS / partial lot lookup via single-field array-contains
    if (primaryToken && primaryToken.length >= 2) {
      queries.push(
        this.execBoundedStandardsQuery(
          query(colRef, where('search_tokens', 'array-contains', primaryToken), limit(fetchLimit)),
          colPath,
          fetchLimit
        )
      );
    }

    if (isLikelyStandardCodeToken(trimmedQuery)) {
      const caseVariants = buildLegacyCaseVariants(trimmedQuery);
      if (isLikelyInternalIdToken(trimmedQuery)) {
        const upper = trimmedQuery.toUpperCase();
        queries.push(
          this.execBoundedStandardsQueryWithIndexFallback(
            query(
              colRef,
              where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
              where('internal_id', '==', upper),
              limit(codeLimit)
            ),
            query(colRef, where('internal_id', '==', upper), limit(codeLimit)),
            colPath,
            codeLimit
          )
        );
      }
      if (isLikelyCasToken(trimmedQuery)) {
        queries.push(
          this.execBoundedStandardsQueryWithIndexFallback(
            query(
              colRef,
              where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
              where('cas_number_norm', '==', normalized),
              limit(codeLimit)
            ),
            query(colRef, where('cas_number_norm', '==', normalized), limit(codeLimit)),
            colPath,
            codeLimit
          )
        );
        queries.push(
          this.execBoundedStandardsQuery(
            query(colRef, where('cas_number', '==', trimmedQuery), limit(codeLimit)),
            colPath,
            codeLimit
          )
        );
      } else {
        queries.push(
          this.execBoundedStandardsQueryWithIndexFallback(
            query(
              colRef,
              where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
              where('lot_number_norm', '==', normalized),
              limit(codeLimit)
            ),
            query(colRef, where('lot_number_norm', '==', normalized), limit(codeLimit)),
            colPath,
            codeLimit
          )
        );
        queries.push(
          this.execBoundedStandardsQueryWithIndexFallback(
            query(
              colRef,
              where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
              where('product_code_norm', '==', normalized),
              limit(codeLimit)
            ),
            query(colRef, where('product_code_norm', '==', normalized), limit(codeLimit)),
            colPath,
            codeLimit
          )
        );
        if (caseVariants.length > 0) {
          queries.push(
            this.execBoundedStandardsQuery(
              query(colRef, where('lot_number', 'in', caseVariants), limit(codeLimit)),
              colPath,
              codeLimit
            )
          );
          queries.push(
            this.execBoundedStandardsQuery(
              query(colRef, where('product_code', 'in', caseVariants), limit(codeLimit)),
              colPath,
              codeLimit
            )
          );
        }
      }
    }

    return this.mergeBoundedQueryBatches(await Promise.all(queries));
  }

  protected async runBoundedCodeLookupQueries(
    trimmedCode: string
  ): Promise<ReferenceStandard[] | BoundedStandardsQueryBatch> {
    const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'reference_standards');
    const colPath = `artifacts/${this.fb.APP_ID}/reference_standards`;
    const normalized = normalizeStandardMatchText(trimmedCode);
    const caseVariants = buildLegacyCaseVariants(trimmedCode);
    const codeLimit = this.CODE_LOOKUP_LIMIT ?? 25;
    const tasks: Promise<BoundedStandardsQueryBatch>[] = [];

    // Direct doc ID lookup (handles QR URLs containing document IDs in 1 read)
    if (trimmedCode.length > 0 && trimmedCode.length <= 128 && !trimmedCode.includes('/')) {
      tasks.push(
        (async (): Promise<BoundedStandardsQueryBatch> => {
          const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'reference_standards', trimmedCode);
          const snap = await getDoc(ref);
          this.readMonitor?.record?.('getDoc', `${colPath}/${trimmedCode}`, 1, {
            phase: 'page',
            fromCache: snap.metadata.fromCache
          });
          if (!snap.exists()) {
            return { items: [], fromCache: snap.metadata.fromCache, hitLimit: false };
          }
          const data = snap.data();
          if (data['_isDeleted'] === true || data['status'] === 'DELETED') {
            return { items: [], fromCache: snap.metadata.fromCache, hitLimit: false };
          }
          return {
            items: [{ id: snap.id, ...data } as ReferenceStandard],
            fromCache: snap.metadata.fromCache,
            hitLimit: false
          };
        })()
      );
    }

    const upper = trimmedCode.toUpperCase();
    // 1. internal_id (excludes DELETED before limit via composite index when deployed)
    tasks.push(
      this.execBoundedStandardsQueryWithIndexFallback(
        query(
          colRef,
          where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
          where('internal_id', '==', upper),
          limit(codeLimit)
        ),
        query(colRef, where('internal_id', '==', upper), limit(codeLimit)),
        colPath,
        codeLimit
      )
    );
    // 2. Normalized lot_number_norm & product_code_norm (case-insensitive, excludes DELETED before limit)
    tasks.push(
      this.execBoundedStandardsQueryWithIndexFallback(
        query(
          colRef,
          where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
          where('lot_number_norm', '==', normalized),
          limit(codeLimit)
        ),
        query(colRef, where('lot_number_norm', '==', normalized), limit(codeLimit)),
        colPath,
        codeLimit
      )
    );
    tasks.push(
      this.execBoundedStandardsQueryWithIndexFallback(
        query(
          colRef,
          where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
          where('product_code_norm', '==', normalized),
          limit(codeLimit)
        ),
        query(colRef, where('product_code_norm', '==', normalized), limit(codeLimit)),
        colPath,
        codeLimit
      )
    );
    // 3. Legacy unindexed lot_number & product_code across exact/UPPER/lower case variants
    if (caseVariants.length > 0) {
      tasks.push(
        this.execBoundedStandardsQuery(
          query(colRef, where('lot_number', 'in', caseVariants), limit(codeLimit)),
          colPath,
          codeLimit
        )
      );
      tasks.push(
        this.execBoundedStandardsQuery(
          query(colRef, where('product_code', 'in', caseVariants), limit(codeLimit)),
          colPath,
          codeLimit
        )
      );
    }

    const mergedExact = this.mergeBoundedQueryBatches(await Promise.all(tasks));

    if (mergedExact.items.length === 0) {
      const fallbackTasks: Promise<BoundedStandardsQueryBatch>[] = [];
      const searchKeyTerm = normalizeStandardSearchKeyTerm(trimmedCode);
      const primaryToken = selectPrimaryStandardQueryToken(trimmedCode);
      if (searchKeyTerm.length >= 2) {
        fallbackTasks.push(
          this.execBoundedStandardsQuery(
            query(
              colRef,
              where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
              where('search_key', '>=', searchKeyTerm),
              where('search_key', '<=', searchKeyTerm + '\uf8ff'),
              orderBy('search_key', 'asc'),
              limit(codeLimit)
            ),
            colPath,
            codeLimit
          )
        );
      }
      if (primaryToken && primaryToken.length >= 2) {
        fallbackTasks.push(
          this.execBoundedStandardsQuery(
            query(colRef, where('search_tokens', 'array-contains', primaryToken), limit(codeLimit)),
            colPath,
            codeLimit
          )
        );
      }
      if (fallbackTasks.length > 0) {
        const fallbackMerged = this.mergeBoundedQueryBatches(await Promise.all(fallbackTasks));
        return this.mergeBoundedQueryBatches([mergedExact, fallbackMerged]);
      }
    }

    return mergedExact;
  }

  private async execBoundedStandardsQueryWithIndexFallback(
    indexedQuery: Query,
    fallbackQuery: Query,
    colPath: string,
    pageLimit: number
  ): Promise<BoundedStandardsQueryBatch> {
    try {
      return await this.execBoundedStandardsQuery(indexedQuery, colPath, pageLimit);
    } catch (error) {
      if (!isMissingCompositeIndexError(error)) throw error;
      return this.execBoundedStandardsQuery(fallbackQuery, colPath, pageLimit);
    }
  }

  private async execBoundedStandardsQuery(
    q: Query,
    colPath: string,
    pageLimit: number
  ): Promise<BoundedStandardsQueryBatch> {
    const snap: QuerySnapshot = await getDocs(q);
    this.readMonitor?.record?.('getDocs', colPath, snap.size, {
      phase: 'page',
      fromCache: snap.metadata.fromCache
    });
    const items = snap.docs
      .map(d => ({ id: d.id, ...d.data() } as ReferenceStandard))
      .filter(std => std._isDeleted !== true && std.status !== 'DELETED');
    return {
      items,
      fromCache: snap.metadata.fromCache === true,
      hitLimit: snap.size >= pageLimit
    };
  }

  private mergeBoundedQueryBatches(batches: readonly BoundedStandardsQueryBatch[]): BoundedStandardsQueryBatch {
    const byId = new Map<string, ReferenceStandard>();
    let fromCache = false;
    let hitLimit = false;
    for (const batch of batches) {
      if (batch.fromCache) fromCache = true;
      if (batch.hitLimit) hitLimit = true;
      for (const item of batch.items) {
        if (item?.id && item._isDeleted !== true && item.status !== 'DELETED' && !byId.has(item.id)) {
          byId.set(item.id, item);
        }
      }
    }
    return {
      items: [...byId.values()],
      fromCache,
      hitLimit
    };
  }

  private putBoundedMapEntry<T>(map: Map<string, T>, key: string, value: T): void {
    const maxEntries = this.SEARCH_QUERY_CACHE_MAX_ENTRIES ?? 40;
    if (map.has(key)) map.delete(key);
    while (map.size >= maxEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
    map.set(key, value);
  }

  /**
   * Return a catalogue only when this service knows a full non-deleted scan was
   * completed for the current auth scope. A non-empty operational cache is not
   * sufficient proof of completeness.
   */
  /**
   * Unified asynchronous access to the complete standard catalogue.
   * Only reuses snapshots obtained from a completed, unfiltered server scan.
   */
  async getCompleteCatalogue(options?: { allowStale?: boolean; forceRefresh?: boolean }): Promise<ReferenceStandard[]> {
    if (!options?.forceRefresh) {
      const mem = this.getCompleteCatalogueFromMemory();
      if (mem) return mem;
    }
    return this.fetchAllAndCache();
  }

  getCompleteCatalogueFromMemory(maxAgeMs = Number.POSITIVE_INFINITY): ReferenceStandard[] | null {
    if (!this._memStandards || this.completeCatalogueScope !== this.auth.getDeltaCacheScope()) return null;
    if (Date.now() - this.completeCatalogueLoadedAt > maxAgeMs) return null;
    return [...this._memStandards];
  }

  /** Complete active-status snapshot shared by report/statistics consumers. */
  getCompleteActiveCatalogue(maxAgeMs = Number.POSITIVE_INFINITY): ReferenceStandard[] | null {
    if (!this.completeActiveStandards || this.completeActiveScope !== this.auth.getDeltaCacheScope()) return null;
    if (Date.now() - this.completeActiveLoadedAt > maxAgeMs) return null;
    return [...this.completeActiveStandards];
  }

  publishCompleteActiveCatalogue(items: ReferenceStandard[], loadedAt = Date.now()): void {
    this.completeActiveStandards = items
      .filter(standard => this.isOperationalStandard(standard))
      .sort((a, b) => (b.received_date || '').localeCompare(a.received_date || ''));
    this.completeActiveScope = this.auth.getDeltaCacheScope();
    this.completeActiveLoadedAt = loadedAt;
  }

  /**
   * Every active standard, walked by document ID so rows without `lastUpdated`
   * (absent from the DeltaSync list) are included. Reports and Excel export
   * share one verified snapshot; a partial or cross-session read is rejected.
   */
  async loadCompleteActiveCatalogue(maxAgeMs = 0): Promise<{ items: ReferenceStandard[]; reads: number }> {
    const scope = this.auth.getDeltaCacheScope();
    const fresh = maxAgeMs > 0
      ? this.getCompleteActiveCatalogue(maxAgeMs) ?? this.activeFromCompleteCatalogue(maxAgeMs)
      : null;
    if (fresh) return { items: fresh, reads: 0 };
    if (this.activeCatalogueLoad && this.activeCatalogueLoadScope === scope) return this.activeCatalogueLoad;

    const load = (async () => {
      const generation = this.searchCacheGeneration ?? 0;
      const archived = this.readSnapshots ? await this.loadCatalogueFromSnapshot(true) : null;
      if (scope !== this.auth.getDeltaCacheScope()) throw new Error('CATALOGUE_CHANGED');
      const { rows, reads } = archived ?? await this.loadActiveCatalogueRows(() => scope === this.auth.getDeltaCacheScope());
      if (scope !== this.auth.getDeltaCacheScope()) throw new Error('CATALOGUE_CHANGED');
      const items = rows
        .filter(standard => this.isOperationalStandard(standard))
        .sort((a, b) => (b.received_date || '').localeCompare(a.received_date || ''));
      // A change that arrived mid-read may be missing from earlier pages: serve
      // this server read once, but do not keep it as a reusable snapshot.
      if (generation === (this.searchCacheGeneration ?? 0)) this.publishCompleteActiveCatalogue(items);
      return { items, reads };
    })();
    this.activeCatalogueLoad = load;
    this.activeCatalogueLoadScope = scope;
    try {
      return await load;
    } finally {
      if (this.activeCatalogueLoad === load) {
        this.activeCatalogueLoad = undefined;
        this.activeCatalogueLoadScope = null;
      }
    }
  }

  private activeFromCompleteCatalogue(maxAgeMs: number): ReferenceStandard[] | null {
    return this.getCompleteCatalogueFromMemory(maxAgeMs)
      ?.filter(standard => this.isOperationalStandard(standard)) ?? null;
  }

  /**
   * The same rows as a complete read, taken from the Drive copy plus everything
   * changed since. Used only when Firestore confirms the number of rows; null
   * means "read Firestore in full as before".
   */
  protected async loadCatalogueFromSnapshot(
    activeOnly: boolean
  ): Promise<{ rows: ReferenceStandard[]; reads: number } | null> {
    const snapshot = await this.readSnapshots?.load<ReferenceStandard>('standards') ?? null;
    if (!snapshot) return null;
    const path = `artifacts/${this.fb.APP_ID}/reference_standards`;
    const colRef = collection(this.fb.db, path);
    try {
      const changed = await getDocsFromServer(query(colRef,
        where('lastUpdated', '>', Timestamp.fromMillis(snapshot.cursorMillis - SNAPSHOT_OVERLAP_MS)),
        orderBy('lastUpdated', 'asc')));
      this.readMonitor.record('getDocs', path, changed.size, { phase: 'delta', fromCache: false });
      const byId = new Map(snapshot.items.map(row => [row.id, row]));
      changed.forEach(row => byId.set(row.id, { ...row.data(), id: row.id } as ReferenceStandard));
      const rows = [...byId.values()].filter(row => !activeOnly || isActiveStandardStatus(row.status));

      const expected = (await getCountFromServer(activeOnly
        ? query(colRef, where('status', 'in', [...ACTIVE_STANDARD_STATUSES]))
        : colRef)).data().count;
      const countReads = Math.max(1, Math.ceil(expected / 1000));
      this.readMonitor.record('aggregate', path, countReads);
      if (expected === rows.length) return { rows, reads: changed.size + countReads };
      console.warn(`[StandardCacheService] Bản chụp có ${rows.length} chuẩn, Firestore có ${expected}; đọc lại đầy đủ.`);
    } catch (error) {
      console.warn('[StandardCacheService] Không dùng được bản chụp kho chuẩn:', error instanceof Error ? error.message : error);
    }
    return null;
  }

  protected async loadActiveCatalogueRows(
    isCurrent: () => boolean,
    pageSize = 500
  ): Promise<{ rows: ReferenceStandard[]; reads: number }> {
    const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'reference_standards');
    const rows: ReferenceStandard[] = [];
    let cursor: QueryDocumentSnapshot | null = null;
    let reads = 0;
    for (;;) {
      const page: QuerySnapshot = await getDocsFromServer(query(colRef,
        where('status', 'in', [...ACTIVE_STANDARD_STATUSES]), orderBy(documentId()),
        ...(cursor ? [startAfter(cursor)] : []), limit(pageSize)));
      reads += page.size;
      this.readMonitor.record('getDocs', `artifacts/${this.fb.APP_ID}/reference_standards`,
        page.size, { phase: 'report-page', fromCache: page.metadata.fromCache });
      if (!isCurrent()) throw new Error('CATALOGUE_CHANGED');
      rows.push(...page.docs.map(row => ({ ...row.data(), id: row.id } as ReferenceStandard)));
      if (page.size < pageSize) return { rows, reads };
      cursor = page.docs[page.docs.length - 1];
    }
  }

  async getNearestExpiry(): Promise<ReferenceStandard | null> {
    if (!this.auth.canViewStandards()) return null;

    // A warm DeltaSync cache is useful as a zero-read fast path only when it
    // already contains an eligible lot. It is not treated as complete: the
    // cache is ordered by lastUpdated and may not contain the oldest expiry.
    const cached = this.deltaSync.getCache<ReferenceStandard>(this._deltaCacheKey) ?? [];
    const cachedCandidate = cached
      .filter(standard => isFefoCandidate(standard) && parseStandardDate(standard.expiry_date) !== null)
      .sort((a, b) =>
        (parseStandardDate(a.expiry_date) || Number.MAX_SAFE_INTEGER) -
        (parseStandardDate(b.expiry_date) || Number.MAX_SAFE_INTEGER)
      )[0];

    const todayKey = this.toLocalDateKey(new Date());
    let cursor: QueryDocumentSnapshot | null = null;
    const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'reference_standards');

    try {
      for (let page = 0; page < this.FEFO_MAX_PAGES; page++) {
        const constraints = [
          where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
          where('expiry_date', '>=', todayKey),
          orderBy('expiry_date', 'asc'),
          limit(this.FEFO_PAGE_SIZE)
        ] as const;
        const expiryQuery: Query = cursor
          ? query(colRef, ...constraints.slice(0, 2), startAfter(cursor), constraints[2])
          : query(colRef, ...constraints);
        const snap: QuerySnapshot = await getDocs(expiryQuery);
        this.readMonitor.record(
          'getDocs',
          `artifacts/${this.fb.APP_ID}/reference_standards`,
          snap.size,
          { phase: 'earliest', fromCache: snap.metadata.fromCache }
        );

        const candidates = snap.docs
          .map(d => ({ id: d.id, ...d.data() } as ReferenceStandard))
          .filter(standard =>
            !standard._isDeleted &&
            standard.status !== 'DELETED' &&
            isFefoCandidate(standard) &&
            parseStandardDate(standard.expiry_date) !== null
          );

        if (candidates.length > 0) {
          return candidates[0];
        }
        if (snap.size < this.FEFO_PAGE_SIZE) break;
        cursor = snap.docs[snap.docs.length - 1];
      }

      // If the bounded server scan found nothing, a stale cache candidate is
      // safer than returning a false "no standard" result during a transient
      // Firestore failure or a legacy-data boundary.
      return cachedCandidate ?? null;
    } catch (error) {
      console.warn('[StandardCacheService] bounded FEFO lookup failed:', error);
      return cachedCandidate ?? null;
    }
  }

  /**
   * Dedicated expiry-alert query for Workspace Home monitoring.
   * Covers both already-expired and soon-to-expire active lots (including in-use/reserved),
   * supports both STANDARD_VIEW and STANDARD_AUDIT_VIEW, excludes empty expiry_date docs,
   * caches per (authScope, localDate, windowDays) with TTL + in-flight deduplication,
   * and scans at most three small pages.
   */
  async getExpiryAlertSummary(windowDays = 30, now: Date = new Date()): Promise<StandardExpiryAlertSummary | null> {
    if (!this.auth.canViewStandards() && !this.auth.canViewStandardAudit()) return null;

    const mem = this.getCompleteCatalogueFromMemory();
    if (mem) {
      return summarizeStandardExpiryAlerts(mem, windowDays, now);
    }

    const scope = this.auth.getDeltaCacheScope();
    const todayKey = this.toLocalDateKey(now);
    const summaryCacheKey = `${scope}|${todayKey}|${windowDays}`;

    this.expiryAlertSummaryCache ??= new Map();
    this.expiryAlertInFlight ??= new Map();

    const cachedEntry = this.expiryAlertSummaryCache.get(summaryCacheKey);
    if (cachedEntry && cachedEntry.expiresAt > now.getTime()) {
      return { ...cachedEntry.summary };
    }

    const inFlight = this.expiryAlertInFlight.get(summaryCacheKey);
    if (inFlight) {
      return inFlight;
    }

    const cutoffDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + windowDays);
    const cutoffKey = this.toLocalDateKey(cutoffDate);
    const cacheKey = this._deltaCacheKey;
    const capturedGen = this.expiryAlertCacheGeneration ?? 0;

    const load = (async (): Promise<StandardExpiryAlertSummary | null> => {
      const docs: ReferenceStandard[] = [];
      let cursor: QueryDocumentSnapshot | null = null;
      let sawOfflineCache = false;

      try {
        for (let page = 0; page < this.EXPIRY_ALERT_MAX_PAGES; page++) {
          const snap: QuerySnapshot = await this.runExpiryAlertPageQuery(cutoffKey, cursor);
          if (scope !== this.auth.getDeltaCacheScope()) return null;
          this.readMonitor?.record?.(
            'getDocs',
            `artifacts/${this.fb.APP_ID}/reference_standards`,
            snap.size,
            { phase: 'earliest', fromCache: snap.metadata.fromCache }
          );
          if (snap.metadata.fromCache) sawOfflineCache = true;
          docs.push(...snap.docs.map(d => ({ id: d.id, ...d.data() } as ReferenceStandard)));

          const truncated = snap.metadata.fromCache || snap.size >= this.EXPIRY_ALERT_LIMIT;
          const summary = summarizeStandardExpiryAlerts(docs, windowDays, now, truncated);
          if (snap.metadata.fromCache || !truncated || summary.totalCount >= this.EXPIRY_ALERT_LIMIT) {
            if (
              !sawOfflineCache &&
              capturedGen === (this.expiryAlertCacheGeneration ?? 0) &&
              scope === this.auth.getDeltaCacheScope()
            ) {
              this.expiryAlertSummaryCache.set(summaryCacheKey, {
                summary,
                expiresAt: now.getTime() + (this.EXPIRY_ALERT_CACHE_TTL_MS ?? 5 * 60_000)
              });
            }
            return { ...summary };
          }
          cursor = snap.docs[snap.docs.length - 1];
        }
        const finalSummary = summarizeStandardExpiryAlerts(docs, windowDays, now, true);
        if (
          !sawOfflineCache &&
          capturedGen === (this.expiryAlertCacheGeneration ?? 0) &&
          scope === this.auth.getDeltaCacheScope()
        ) {
          this.expiryAlertSummaryCache.set(summaryCacheKey, {
            summary: finalSummary,
            expiresAt: now.getTime() + (this.EXPIRY_ALERT_CACHE_TTL_MS ?? 5 * 60_000)
          });
        }
        return { ...finalSummary };
      } catch (error) {
        if (scope !== this.auth.getDeltaCacheScope()) return null;
        console.warn('[StandardCacheService] bounded expiry-alert lookup failed:', error);
        const cached = docs.length ? docs : this.deltaSync.getCache<ReferenceStandard>(cacheKey) ?? [];
        return summarizeStandardExpiryAlerts(cached, windowDays, now, true);
      }
    })();

    this.expiryAlertInFlight.set(summaryCacheKey, load);
    try {
      return await load;
    } finally {
      if (this.expiryAlertInFlight.get(summaryCacheKey) === load) {
        this.expiryAlertInFlight.delete(summaryCacheKey);
      }
    }
  }

  protected runExpiryAlertPageQuery(
    cutoffKey: string,
    cursor: QueryDocumentSnapshot | null
  ): Promise<QuerySnapshot> {
    const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'reference_standards');
    const alertQuery: Query = query(
      colRef,
      where('status', 'in', ['AVAILABLE', 'IN_USE', 'ACTIVE']),
      where('expiry_date', '>', ''),
      where('expiry_date', '<=', cutoffKey),
      orderBy('expiry_date', 'asc'),
      ...(cursor ? [startAfter(cursor)] : []),
      limit(this.EXPIRY_ALERT_LIMIT)
    );
    return getDocs(alertQuery);
  }

  /** Personal monitoring reads only the signed-in employee's historical records. */
  async getPersonalExpiryAlertSummary(windowDays = 30, now: Date = new Date()): Promise<StandardExpiryAlertSummary | null> {
    const uid = this.auth.currentUser()?.uid;
    const canViewStandards = this.auth.canViewStandards();
    const canViewAudit = this.auth.canViewStandardAudit();
    if (!uid || (!canViewStandards && !canViewAudit)) return null;

    const scope = this.auth.getDeltaCacheScope();
    const canAssign = this.auth.canAssignStandards();
    const canViewLogs = this.auth.canViewStandardLogs() || this.auth.hasPermission('standard_log_delete');
    const permissionScope = `${canViewStandards ? 1 : 0}${canViewAudit ? 1 : 0}${canAssign ? 1 : 0}${canViewLogs ? 1 : 0}`;
    const todayKey = this.toLocalDateKey(now);
    const summaryCacheKey = `personal|${uid}|${scope}|${permissionScope}|${todayKey}|${windowDays}`;

    this.expiryAlertSummaryCache ??= new Map();
    this.expiryAlertInFlight ??= new Map();

    const cachedEntry = this.expiryAlertSummaryCache.get(summaryCacheKey);
    if (cachedEntry && cachedEntry.expiresAt > now.getTime()) {
      return { ...cachedEntry.summary };
    }

    const inFlight = this.expiryAlertInFlight.get(summaryCacheKey);
    if (inFlight) {
      return inFlight;
    }

    const capturedGen = this.expiryAlertCacheGeneration ?? 0;
    const load = (async (): Promise<StandardExpiryAlertSummary | null> => {
      const requests = await this.loadPersonalStandardRequests(uid, scope);
      if (requests === null || scope !== this.auth.getDeltaCacheScope() || uid !== this.auth.currentUser()?.uid) {
        return null;
      }

      // Global journals are restricted by existing Firestore permissions. Ordinary
      // borrowers' usage is represented by their own loan/return history.
      const logs = canViewLogs ? await this.loadPersonalUsageLogs(uid) : [];
      if (scope !== this.auth.getDeltaCacheScope() || uid !== this.auth.currentUser()?.uid) {
        return null;
      }

      const ids = getPersonallyUsedStandardIds(uid, requests, logs);
      const standards = ids.length > 0 ? await this.loadStandardsByIds(ids, scope) : [];
      if (standards === null || scope !== this.auth.getDeltaCacheScope() || uid !== this.auth.currentUser()?.uid) {
        return null;
      }

      const summary = summarizeStandardExpiryAlerts(standards, windowDays, now);
      if (
        !summary.truncated &&
        capturedGen === (this.expiryAlertCacheGeneration ?? 0) &&
        scope === this.auth.getDeltaCacheScope() &&
        uid === this.auth.currentUser()?.uid
      ) {
        this.expiryAlertSummaryCache.set(summaryCacheKey, {
          summary,
          expiresAt: now.getTime() + (this.EXPIRY_ALERT_CACHE_TTL_MS ?? 5 * 60_000)
        });
      }
      return { ...summary };
    })();

    this.expiryAlertInFlight.set(summaryCacheKey, load);
    try {
      return await load;
    } finally {
      if (this.expiryAlertInFlight.get(summaryCacheKey) === load) {
        this.expiryAlertInFlight.delete(summaryCacheKey);
      }
    }
  }

  protected async loadPersonalStandardRequests(uid: string, scope: string): Promise<StandardRequest[] | null> {
    const reqCacheKey = buildScopedDeltaKey(`lims_std_req_cache_user_${this.fb.APP_ID}`, scope);
    if (
      this.deltaSync?.getSingletonStatus?.(reqCacheKey) &&
      !this.deltaSync.getResourceLimitState?.(reqCacheKey) &&
      await this.deltaSync.waitForSingletonReady?.(reqCacheKey)
    ) {
      if (scope !== this.auth.getDeltaCacheScope() || uid !== this.auth.currentUser()?.uid) return null;
      const cached = this.deltaSync.getMemCache<StandardRequest>(reqCacheKey);
      if (
        cached !== null &&
        cached.length < this.PERSONAL_REQUEST_DELTA_MAX_CACHE_SIZE &&
        cached.every(request => !request.requestedBy || request.requestedBy === uid)
      ) {
        return cached.map(request => ({
          ...request,
          status: normalizeLegacyStandardRequestStatus(request.status)
        }));
      }
    }

    if (scope !== this.auth.getDeltaCacheScope() || uid !== this.auth.currentUser()?.uid) return null;
    const requestsPath = `artifacts/${this.fb.APP_ID}/standard_requests`;
    const requests = await readExportHistory<StandardRequest>(
      this.fb.db,
      requestsPath,
      [where('requestedBy', '==', uid)],
      size => this.readMonitor?.record?.('getDocs', requestsPath, size)
    );
    return requests.map(request => ({
      ...request,
      status: normalizeLegacyStandardRequestStatus(request.status)
    }));
  }

  protected async loadPersonalUsageLogs(uid: string): Promise<UsageLog[]> {
    const usagePath = `artifacts/${this.fb.APP_ID}/standard_usages`;
    return readExportHistory<UsageLog>(
      this.fb.db,
      usagePath,
      [where('userId', '==', uid)],
      size => this.readMonitor?.record?.('getDocs', usagePath, size)
    );
  }

  protected async loadStandardsByIds(ids: string[], scope: string): Promise<ReferenceStandard[] | null> {
    const standards: ReferenceStandard[] = [];
    const standardsPath = `artifacts/${this.fb.APP_ID}/reference_standards`;
    for (let offset = 0; offset < ids.length; offset += 30) {
      const snap = await getDocsFromServer(query(collection(this.fb.db, standardsPath),
        where(documentId(), 'in', ids.slice(offset, offset + 30))));
      if (scope !== this.auth.getDeltaCacheScope()) return null;
      this.readMonitor?.record?.('getDocs', standardsPath, snap.size);
      standards.push(...snap.docs.map(d => ({ ...d.data(), id: d.id } as ReferenceStandard)));
    }
    return standards;
  }

  private toLocalDateKey(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  // ─── Optimistic Cache Update ────────────────────────────────────────────────
  /**
   * Merge changed/deleted docs vào cache ngay lập tức (optimistic update).
   * Dùng sau khi write Firestore để UI cập nhật tức thì, không chờ live listener.
   */
  _mergeAndSave(changed: ReferenceStandard[], deletedIds: string[]): void {
    const activeChanged = changed.filter(standard => this.isOperationalStandard(standard));
    const activeRemoved = [
      ...deletedIds,
      ...changed
        .filter(standard => !this.isOperationalStandard(standard))
        .map(standard => standard.id)
    ];
    const items = this.deltaSync.mergeSingletonCache<ReferenceStandard>(
      this._deltaCacheKey,
      activeChanged,
      [...new Set(activeRemoved)]
    );

    const scope = this.auth.getDeltaCacheScope();
    if (this._memStandards && this.completeCatalogueScope === scope) {
      this._memStandards = this.mergeCompleteSnapshot(this._memStandards, changed, deletedIds, false);
    }
    if (this.completeActiveStandards && this.completeActiveScope === scope) {
      this.completeActiveStandards = this.mergeCompleteSnapshot(
        this.completeActiveStandards,
        changed,
        deletedIds,
        true
      );
    }
    this._clearOperationalSearchCaches();
    this.cacheVersion.update(v => v + 1);
  }

  // ─── Admin Bulk Operations ──────────────────────────────────────────────────
  async fetchAllAndCache(): Promise<ReferenceStandard[]> {
    const scope = this.auth.getDeltaCacheScope();
    if (this.fullCatalogueLoad && this.fullCatalogueLoadScope === scope) return this.fullCatalogueLoad;

    const load = (async (): Promise<ReferenceStandard[]> => {
      const archived = this.readSnapshots ? await this.loadCatalogueFromSnapshot(false) : null;
      const items: ReferenceStandard[] = (archived?.rows ?? await this.loadCompleteCatalogueRows())
        .filter(item => item._isDeleted !== true && item.status !== 'DELETED')
        .sort((a, b) => (b.received_date || '').localeCompare(a.received_date || ''));

      // Do not mix legacy/non-operational rows into the DeltaSync projection.
      // Keep the full catalogue separately and publish its active subset as a
      // completeness-certified snapshot for report/statistics reuse.
      if (scope === this.auth.getDeltaCacheScope()) {
        const loadedAt = Date.now();
        this._memStandards = items;
        this.completeCatalogueScope = scope;
        this.completeCatalogueLoadedAt = loadedAt;
        this.publishCompleteActiveCatalogue(items, loadedAt);
        this.cacheVersion.update(v => v + 1);
      }
      return items;
    })();

    this.fullCatalogueLoad = load;
    this.fullCatalogueLoadScope = scope;
    try {
      return await load;
    } finally {
      if (this.fullCatalogueLoad === load) {
        this.fullCatalogueLoad = undefined;
        this.fullCatalogueLoadScope = null;
      }
    }
  }

  protected async loadCompleteCatalogueRows(): Promise<ReferenceStandard[]> {
    const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'reference_standards');
    const items: ReferenceStandard[] = [];
    let cursor: QueryDocumentSnapshot | null = null;
    const pageSize = 500;
    for (;;) {
      const page: QuerySnapshot = await getDocsFromServer(query(colRef, orderBy(documentId()),
        ...(cursor ? [startAfter(cursor)] : []), limit(pageSize)));
      this.readMonitor.record('getDocs', `artifacts/${this.fb.APP_ID}/reference_standards`,
        page.size, { phase: 'initial', fromCache: false });
      items.push(...page.docs.map(snapshot => ({ id: snapshot.id, ...snapshot.data() } as ReferenceStandard)));
      if (page.size < pageSize) return items;
      cursor = page.docs[page.docs.length - 1];
    }
  }

  private isOperationalStandard(standard: ReferenceStandard): boolean {
    return standard._isDeleted !== true
      && standard.status !== 'DELETED'
      && isActiveStandardStatus(standard.status);
  }

  private mergeCompleteSnapshot(
    base: ReferenceStandard[],
    changed: ReferenceStandard[],
    deletedIds: string[],
    activeOnly: boolean
  ): ReferenceStandard[] {
    const byId = new Map(base.map(standard => [standard.id, standard]));
    deletedIds.forEach(id => byId.delete(id));
    changed.forEach(standard => {
      const keep = activeOnly
        ? this.isOperationalStandard(standard)
        : standard._isDeleted !== true && standard.status !== 'DELETED';
      if (keep) byId.set(standard.id, standard);
      else byId.delete(standard.id);
    });
    return [...byId.values()]
      .sort((a, b) => (b.received_date || '').localeCompare(a.received_date || ''));
  }

}
