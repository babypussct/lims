import '@angular/compiler';
import assert from 'node:assert/strict';
import {
  Injector,
  computed,
  runInInjectionContext,
  signal,
  ɵChangeDetectionScheduler,
  ɵEffectScheduler
} from '@angular/core';
import test from 'node:test';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { QrGlobalService } from './qr-global.service';
import { StateService } from './state.service';
import { UnifiedSearchService } from './unified-search.service';
import { StandardService } from '../../features/standards/standard.service';
import { StandardCacheService } from '../../features/standards/services/standard-cache.service';
import type { ReferenceStandard } from '../models/standard.model';

function createStandardCacheHarness() {
  const cache = Object.create(StandardCacheService.prototype) as any;
  let scope = 'user-1';
  let singletonStatus: 'idle' | 'starting' | 'listening' | 'failed' = 'idle';
  let deltaCacheItems: ReferenceStandard[] = [];

  cache.cacheVersion = signal(0);
  cache.syncDiagnosticError = signal(null);
  cache.resourceLimitState = signal(null);
  cache.isRetryingSync = signal(false);
  cache.fb = { APP_ID: 'search-test' };
  cache.auth = {
    getDeltaCacheScope: () => scope,
    canViewStandards: () => true,
    canViewStandardAudit: () => false
  };
  cache.deltaSync = {
    getCache: () => deltaCacheItems,
    getSingletonStatus: () => singletonStatus,
    getResourceLimitState: () => null,
    mergeSingletonCache: (_key: string, changed: ReferenceStandard[], removed: string[]) => {
      const removedSet = new Set(removed);
      deltaCacheItems = [
        ...changed,
        ...deltaCacheItems.filter(item => !removedSet.has(item.id) && !changed.some(c => c.id === item.id))
      ];
      return deltaCacheItems;
    },
    destroySingleton: () => {},
    clearCache: () => {}
  };
  cache.standardByIdInFlight = new Map();

  let fullScanCalls = 0;
  cache.loadCompleteCatalogueRows = async () => {
    fullScanCalls++;
    return [];
  };

  return {
    cache,
    setScope: (next: string) => { scope = next; },
    setSingletonStatus: (next: 'idle' | 'starting' | 'listening' | 'failed') => { singletonStatus = next; },
    setDeltaCacheItems: (items: ReferenceStandard[]) => { deltaCacheItems = items; },
    getFullScanCalls: () => fullScanCalls
  };
}

test('StandardCacheService.searchOperationalStandards handles cold search, listening fallback, forceRefresh, fromCache, and in-flight invalidation races', async () => {
  const { cache, setScope, setSingletonStatus, setDeltaCacheItems, getFullScanCalls } = createStandardCacheHarness();

  let remoteSearchCalls = 0;
  let nextFromCache = false;
  let resolveSlowQuery!: (rows: ReferenceStandard[]) => void;
  cache.runBoundedOperationalSearchQueries = async (term: string, maxResults: number) => {
    remoteSearchCalls++;
    assert.ok(maxResults <= 25);
    if (term === 'SlowStd' || term === 'RaceStd' || term === 'ScopeRaceStd') {
      const items = await new Promise<ReferenceStandard[]>(resolve => { resolveSlowQuery = resolve; });
      return { items, fromCache: nextFromCache, hitLimit: false };
    }
    return {
      items: [
        { id: 'std-1', name: 'Atrazine', internal_id: 'A001', lot_number: 'LOT-1', status: 'AVAILABLE' } as ReferenceStandard,
        { id: 'std-legacy', name: 'Chloramphenicol Legacy', internal_id: 'C011', status: 'AVAILABLE' } as ReferenceStandard
      ],
      fromCache: nextFromCache,
      hitLimit: false
    };
  };

  // Short queries never hit Firestore
  const shortRes = await cache.searchOperationalStandards('A');
  assert.equal(remoteSearchCalls, 0);
  assert.deepEqual(shortRes.items, []);

  // Cold query hits bounded search once and caches within TTL
  const cold1 = await cache.searchOperationalStandards('Atrazine', { limit: 8 });
  assert.equal(remoteSearchCalls, 1);
  assert.equal(cold1.source, 'query');
  assert.equal(cold1.items.length, 1);
  assert.equal(cold1.items[0].id, 'std-1');
  assert.equal(cache.getCompleteCatalogueFromMemory(), null, 'bounded search must never populate complete catalogue');

  const cold2 = await cache.searchOperationalStandards('atrazine', { limit: 8 });
  assert.equal(remoteSearchCalls, 1, 'repeated query within TTL must hit query cache (0 reads)');
  assert.equal(cold2.items.length, 1);

  // forceRefresh always bypasses query cache
  await cache.searchOperationalStandards('atrazine', { limit: 8, forceRefresh: true });
  assert.equal(remoteSearchCalls, 2, 'forceRefresh must bypass query cache');

  // Concurrent identical cold queries are deduplicated
  const p1 = cache.searchOperationalStandards('SlowStd', { limit: 8 });
  const p2 = cache.searchOperationalStandards('SlowStd', { limit: 8 });
  assert.equal(remoteSearchCalls, 3);
  resolveSlowQuery([{ id: 'std-slow', name: 'SlowStd', internal_id: 'B002', status: 'AVAILABLE' } as ReferenceStandard]);
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.items[0].id, 'std-slow');
  assert.equal(r2.items[0].id, 'std-slow');

  // In-flight mutation race: mutation while query is in-flight must prevent stale promise from populating cache
  const racePromise = cache.searchOperationalStandards('RaceStd', { limit: 8 });
  assert.equal(remoteSearchCalls, 4);
  cache._mergeAndSave(
    [{ id: 'std-1', name: 'Atrazine Updated', internal_id: 'A001', status: 'AVAILABLE' } as ReferenceStandard],
    []
  );
  resolveSlowQuery([{ id: 'std-race-stale', name: 'RaceStd Stale', status: 'AVAILABLE' } as ReferenceStandard]);
  await racePromise;
  const afterRace = cache.searchOperationalStandards('RaceStd', { limit: 8 });
  assert.equal(remoteSearchCalls, 5, 'stale in-flight query invalidated by mutation must not populate cache');
  resolveSlowQuery([{ id: 'std-race-fresh', name: 'RaceStd Fresh', status: 'AVAILABLE' } as ReferenceStandard]);
  assert.equal((await afterRace).items[0].id, 'std-race-fresh');

  // Scope change while in-flight discards stale result and never caches it
  const scopeRacePromise = cache.searchOperationalStandards('ScopeRaceStd', { limit: 8 });
  assert.equal(remoteSearchCalls, 6);
  setScope('user-2');
  resolveSlowQuery([{ id: 'std-scope-stale', name: 'ScopeRaceStd', status: 'AVAILABLE' } as ReferenceStandard]);
  const discarded = await scopeRacePromise;
  assert.deepEqual(discarded.items, [], 'in-flight query from old auth scope must be discarded');
  setScope('user-1');

  // Offline fromCache result is NOT cached for 60s
  nextFromCache = true;
  const offlineRes = await cache.searchOperationalStandards('Atrazine', { limit: 8 });
  assert.equal(remoteSearchCalls, 7);
  assert.equal(offlineRes.fromCache, true);
  assert.equal(offlineRes.truncated, true);
  nextFromCache = false;
  await cache.searchOperationalStandards('Atrazine', { limit: 8 });
  assert.equal(remoteSearchCalls, 8, 'offline fromCache search result must not block next online query');

  // Listening DeltaSync cache is NOT treated as complete:
  // when local hits < maxResults, bounded server query still runs to catch legacy rows missing lastUpdated
  setDeltaCacheItems([
    { id: 'std-live', name: 'Chloramphenicol Live', internal_id: 'C010', status: 'AVAILABLE' } as ReferenceStandard
  ]);
  setSingletonStatus('listening');
  assert.equal(cache.isOperationalStandardsCacheReady(), false, 'DeltaSync listening must not certify completeness');
  const mergedRes = await cache.searchOperationalStandards('Chloramphenicol', { limit: 8 });
  assert.equal(remoteSearchCalls, 9, 'listening cache with < maxResults hits must still query server for legacy rows');
  assert.equal(mergedRes.items.some((s: ReferenceStandard) => s.id === 'std-live'), true);
  assert.equal(mergedRes.items.some((s: ReferenceStandard) => s.id === 'std-legacy'), true);

  // When listening cache already satisfies >= maxResults, it answers fast unless forceRefresh=true
  const fastRes = await cache.searchOperationalStandards('Chloramphenicol', { limit: 1 });
  assert.equal(remoteSearchCalls, 9, 'listening cache with >= maxResults hits returns fast with 0 queries');
  assert.equal(fastRes.source, 'cache');
  await cache.searchOperationalStandards('Chloramphenicol', { limit: 1, forceRefresh: true });
  assert.equal(remoteSearchCalls, 10, 'forceRefresh must bypass listening DeltaSync fast path');

  assert.equal(getFullScanCalls(), 0, 'searchOperationalStandards must never invoke full catalogue scan');
});

test('StandardCacheService.lookupStandardByCode enforces uniqueness authority, bypasses incomplete DeltaSync, and guards against cache races', async () => {
  const { cache, setSingletonStatus, setDeltaCacheItems, getFullScanCalls } = createStandardCacheHarness();

  let lookupCalls = 0;
  let nextBatchMeta = { fromCache: false, hitLimit: false };
  cache.runBoundedCodeLookupQueries = async (code: string) => {
    lookupCalls++;
    if (code === 'CZ05') {
      return {
        items: [
          { id: 'std-1', name: 'Atrazine Lot 1', internal_id: 'CZ05', lot_number: 'LOT-A', lot_number_norm: 'lot-a', status: 'AVAILABLE' },
          { id: 'std-2', name: 'Atrazine Lot 2', internal_id: 'CZ05', lot_number: 'LOT-B', lot_number_norm: 'lot-b', status: 'AVAILABLE' }
        ] as ReferenceStandard[],
        ...nextBatchMeta
      };
    }
    if (code === 'LEGACY-LOT') {
      return {
        items: [
          { id: 'std-leg', name: 'Legacy Standard', lot_number: 'LEGACY-LOT', status: 'AVAILABLE' } as ReferenceStandard
        ],
        ...nextBatchMeta
      };
    }
    return {
      items: [
        { id: 'std-1', name: 'Atrazine Lot 1', internal_id: 'CZ05', lot_number: 'LOT-A', lot_number_norm: 'lot-a', status: 'AVAILABLE' }
      ] as ReferenceStandard[],
      ...nextBatchMeta
    };
  };

  // Even when DeltaSync is listening with only 1 copy, QR lookup MUST still check server to detect hidden legacy duplicates
  setSingletonStatus('listening');
  setDeltaCacheItems([
    { id: 'std-1', name: 'Atrazine Lot 1', internal_id: 'CZ05', lot_number: 'LOT-A', status: 'AVAILABLE' } as ReferenceStandard
  ]);

  const ambiguous = await cache.lookupStandardByCode('CZ05');
  assert.equal(lookupCalls, 1, 'QR lookup must never short-circuit on listening DeltaSync');
  assert.equal(ambiguous.ambiguousExact, true);
  assert.equal(ambiguous.exactMatches.length, 2);

  // Cached repeat is 0 queries
  const ambiguousCached = await cache.lookupStandardByCode('cz05');
  assert.equal(lookupCalls, 1);
  assert.equal(ambiguousCached.ambiguousExact, true);

  // Indexed lot_number_norm single match is authoritative
  const uniqueIndexed = await cache.lookupStandardByCode('LOT-A');
  assert.equal(lookupCalls, 2);
  assert.equal(uniqueIndexed.ambiguousExact, false);
  assert.equal(uniqueIndexed.exactMatches.length, 1);
  assert.equal(uniqueIndexed.authoritative, true);
  assert.equal(uniqueIndexed.truncated, false);

  // Unindexed legacy alphabetic lot_number without lot_number_norm must NOT be treated as authoritative
  const legacySingle = await cache.lookupStandardByCode('LEGACY-LOT');
  assert.equal(lookupCalls, 3);
  assert.equal(legacySingle.exactMatches.length, 1);
  assert.equal(legacySingle.authoritative, false, 'legacy alphabetic lot without *_norm must require manual confirmation');
  assert.ok(legacySingle.uniquenessWarning);

  // hitLimit or fromCache must mark authoritative=false and truncated=true (and fromCache must not cache)
  nextBatchMeta = { fromCache: true, hitLimit: false };
  const offlineLookup = await cache.lookupStandardByCode('LOT-A', { forceRefresh: true });
  assert.equal(lookupCalls, 4);
  assert.equal(offlineLookup.authoritative, false);
  assert.equal(offlineLookup.truncated, true);
  assert.equal(offlineLookup.fromCache, true);

  nextBatchMeta = { fromCache: false, hitLimit: true };
  const truncatedLookup = await cache.lookupStandardByCode('LOT-A', { forceRefresh: true });
  assert.equal(lookupCalls, 5);
  assert.equal(truncatedLookup.authoritative, false);
  assert.equal(truncatedLookup.truncated, true);

  assert.equal(getFullScanCalls(), 0);
});

test('UnifiedSearchService performs 0 Firestore reads for pages, SOPs, inventory, and traceability codes, and debounces bounded standards queries', async () => {
  const cacheVersion = signal(0);
  const currentUser = signal<any>({ uid: 'u-1', role: 'staff', permissions: ['sop_view', 'inventory_view', 'standard_view', 'batch_run'] });
  const isAdmin = signal(false);
  const darkMode = signal(false);
  const sops = signal<any[]>([
    { id: 'sop-1', name: 'Định lượng thuốc BVTV GC-MS/MS', ref: 'QT-914', category: 'Dư lượng' }
  ]);
  const inventory = signal<any[]>([
    { id: 'inv-1', name: 'Methanol HPLC', stock: 500, unit: 'mL', casNumber: '67-56-1' }
  ]);
  const standards = signal<ReferenceStandard[]>([]);
  const selectedSop = signal<any>(null);

  let fullCatalogueCalls = 0;
  const boundedSearchCalls: { query: string; limit?: number }[] = [];

  const mockStdService = {
    cacheVersion,
    getCompleteCatalogueFromMemory: () => null,
    getAllStandardsFromCache: () => [],
    isOperationalStandardsCacheReady: () => false,
    getCompleteCatalogue: async () => {
      fullCatalogueCalls++;
      throw new Error('UnifiedSearchService must never call getCompleteCatalogue()');
    },
    searchOperationalStandards: async (rawQuery: string, options?: { limit?: number }) => {
      boundedSearchCalls.push({ query: rawQuery, limit: options?.limit });
      return {
        items: [
          { id: 'std-atz', name: 'Atrazine', internal_id: 'A001', lot_number: 'LOT-ATZ', status: 'AVAILABLE' } as ReferenceStandard
        ],
        source: 'query' as const,
        truncated: false
      };
    }
  };

  const mockAuth = {
    currentUser,
    isStandardAuditMode: computed(() => false),
    isStandardsAccount: () => false,
    hasPermission: (p: string) => currentUser()?.permissions?.includes(p) ?? false,
    getDeltaCacheScope: () => 'u-1'
  };

  const mockState = {
    isAdmin,
    darkMode,
    toggleDarkMode: () => darkMode.update(v => !v),
    sops,
    inventory,
    standards,
    selectedSop
  };

  const injector = Injector.create({
    providers: [
      { provide: ɵChangeDetectionScheduler, useValue: { notify() {} } },
      { provide: ɵEffectScheduler, useValue: { add() {}, remove() {} } },
      { provide: StateService, useValue: mockState },
      { provide: AuthService, useValue: mockAuth },
      { provide: QrGlobalService, useValue: { startScan: () => {} } },
      { provide: StandardService, useValue: mockStdService },
      { provide: Router, useValue: { navigate: async () => true } }
    ]
  });

  const searchService = runInInjectionContext(injector, () => new UnifiedSearchService());

  try {
    searchService.openPalette('');

    // 1. Page search ("Kho"), SOP search ("QT-914"), inventory ("Methanol"), traceability ("TRC-2026-001") -> 0 Firestore reads!
    for (const localQuery of ['Kho', 'Lập mẻ', 'QT-914', 'Methanol', 'TRC-2026-001']) {
      searchService.onSearchInput(localQuery);
      assert.equal(searchService.shouldAutoQueryStandards(localQuery), false, `query "${localQuery}" must stay local (0 reads)`);
      assert.ok(searchService.filteredItems().length > 0, `query "${localQuery}" must return local matches`);
    }
    await new Promise(resolve => setTimeout(resolve, 420));
    assert.equal(boundedSearchCalls.length, 0, 'searching pages/SOP/inventory/traceability must incur 0 standards queries');
    assert.equal(fullCatalogueCalls, 0);

    // 2. Typing a standard name with no local hits debounces and cancels cleanly if closed early
    searchService.onSearchInput('Chlorpyrifos');
    searchService.closePalette();
    await new Promise(resolve => setTimeout(resolve, 420));
    assert.equal(boundedSearchCalls.length, 0, 'closing palette before debounce must cancel query');

    // 3. Typing a standard name while open runs a single debounced bounded query
    searchService.openPalette('');
    searchService.onSearchInput('Atr');
    searchService.onSearchInput('Atraz');
    searchService.onSearchInput('Atrazine');
    assert.equal(boundedSearchCalls.length, 0, 'debounce must prevent immediate query on each keystroke');

    await new Promise(resolve => setTimeout(resolve, 420));
    assert.equal(boundedSearchCalls.length, 1, 'exactly one debounced bounded query should execute');
    assert.equal(boundedSearchCalls[0].query, 'Atrazine');
    assert.equal(boundedSearchCalls[0].limit, 8);
    assert.equal(searchService.standardsSearchState(), 'ready');
    assert.equal(searchService.filteredItems().some(item => item.id === 'std-std-atz'), true);

    // 4. Explicit standards scope queries standards directly even for short code tokens
    searchService.setSearchScope('standards');
    searchService.onSearchInput('A001');
    await new Promise(resolve => setTimeout(resolve, 360));
    assert.equal(boundedSearchCalls.length, 2);
    assert.equal(boundedSearchCalls[1].query, 'A001');
    assert.equal(fullCatalogueCalls, 0);
  } finally {
    searchService.ngOnDestroy();
  }
});

test('StandardCacheService.getExpiryAlertSummary caches by (scope, date, windowDays), deduplicates in-flight, preserves IN_USE/audit/truncated, and invalidates on real changes', async () => {
  const { cache, setScope } = createStandardCacheHarness();
  cache.EXPIRY_ALERT_LIMIT = 25;
  cache.EXPIRY_ALERT_MAX_PAGES = 3;
  cache.EXPIRY_ALERT_CACHE_TTL_MS = 5 * 60_000;

  let canAuditOnly = false;
  cache.auth = {
    getDeltaCacheScope: () => currentScope,
    canViewStandards: () => !canAuditOnly,
    canViewStandardAudit: () => canAuditOnly
  };
  let currentScope = 'scope-a';
  const origSetScope = setScope;
  const switchScope = (next: string) => {
    currentScope = next;
    origSetScope(next);
  };

  let queryCalls = 0;
  let fromCacheNext = false;
  let delayNext = false;
  let releaseDelayed!: () => void;
  const nextPageDocs: ReferenceStandard[] = [
    { id: 'in-use-exp', name: 'Expired In Use', status: 'IN_USE', expiry_date: '2026-12-07' } as ReferenceStandard,
    { id: 'avail-soon', name: 'Soon Available', status: 'AVAILABLE', expiry_date: '2026-12-20' } as ReferenceStandard
  ];

  cache.runExpiryAlertPageQuery = async () => {
    queryCalls++;
    if (delayNext) {
      delayNext = false;
      await new Promise<void>(resolve => { releaseDelayed = resolve; });
    }
    const docs = nextPageDocs.map(item => ({ id: item.id, data: () => ({ ...item }) }));
    return {
      size: docs.length,
      docs,
      metadata: { fromCache: fromCacheNext }
    };
  };

  const t0 = new Date(2026, 11, 8, 10, 0, 0);

  // 1. Cold call queries Firestore once and includes IN_USE expired lots
  const s1 = await cache.getExpiryAlertSummary(30, t0);
  assert.equal(queryCalls, 1);
  assert.equal(s1?.expiredCount, 1);
  assert.equal(s1?.expiringSoonCount, 1);
  assert.equal(s1?.totalCount, 2);
  assert.equal(s1?.mostUrgent?.id, 'in-use-exp');
  assert.equal(s1?.truncated, false);

  // 2. Warm revisit within 5-minute TTL incurs 0 queries
  const tWithinTtl = new Date(2026, 11, 8, 10, 4, 0);
  const s2 = await cache.getExpiryAlertSummary(30, tWithinTtl);
  assert.equal(queryCalls, 1, 'warm Home revisit within TTL must incur 0 summary reads');
  assert.equal(s2?.totalCount, 2);

  // 3. Different windowDays or next day or different scope misses cache appropriately
  await cache.getExpiryAlertSummary(60, tWithinTtl);
  assert.equal(queryCalls, 2);

  const nextDay = new Date(2026, 11, 9, 8, 0, 0);
  await cache.getExpiryAlertSummary(30, nextDay);
  assert.equal(queryCalls, 3);

  // 4. STANDARD_AUDIT_VIEW user on different auth scope still works and caches separately
  canAuditOnly = true;
  switchScope('scope-audit');
  const auditSummary = await cache.getExpiryAlertSummary(30, t0);
  assert.equal(queryCalls, 4);
  assert.equal(auditSummary?.totalCount, 2);
  await cache.getExpiryAlertSummary(30, tWithinTtl);
  assert.equal(queryCalls, 4, 'audit user warm revisit hits its own scoped cache');

  // 5. Real mutation invalidates summary cache
  cache._mergeAndSave([nextPageDocs[0]], []);
  await cache.getExpiryAlertSummary(30, tWithinTtl);
  assert.equal(queryCalls, 5, 'mutation must invalidate expiry summary cache');

  // 6. Concurrent calls deduplicate in-flight query
  switchScope('scope-dedupe');
  delayNext = true;
  const p1 = cache.getExpiryAlertSummary(30, t0);
  const p2 = cache.getExpiryAlertSummary(30, t0);
  assert.equal(queryCalls, 6, 'concurrent calls for same key must dedupe into 1 query');
  releaseDelayed();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1?.totalCount, 2);
  assert.equal(r2?.totalCount, 2);

  // 7. Offline fromCache response marks truncated=true and is NOT cached for 5 min
  switchScope('scope-offline');
  fromCacheNext = true;
  const offlineSummary = await cache.getExpiryAlertSummary(30, t0);
  assert.equal(queryCalls, 7);
  assert.equal(offlineSummary?.truncated, true);
  fromCacheNext = false;
  const recoveredSummary = await cache.getExpiryAlertSummary(30, tWithinTtl);
  assert.equal(queryCalls, 8, 'degraded fromCache summary must not block fresh re-fetch after recovery');
  assert.equal(recoveredSummary?.truncated, false);

  // 8. In-flight invalidation race: mutation while summary is in-flight prevents stale cache repopulation
  switchScope('scope-race');
  delayNext = true;
  const inFlightSummary = cache.getExpiryAlertSummary(30, t0);
  assert.equal(queryCalls, 9);
  cache._mergeAndSave([nextPageDocs[0]], []);
  releaseDelayed();
  await inFlightSummary;
  await cache.getExpiryAlertSummary(30, tWithinTtl);
  assert.equal(queryCalls, 10, 'in-flight expiry summary invalidated by mutation must not repopulate cache');
});

test('StateService.loadWorkspaceContinueBatches enforces sop_view permission, preserves all drafts, guards in-flight races, and reuses live approvedRequests', async () => {
  const state = Object.create(StateService.prototype) as any;
  let scope = 'u-1|staff';
  let permissions = new Set<string>(['sop_view', 'batch_run']);
  let auditMode = false;
  state.initGeneration = 1;
  state.WORKSPACE_CONTINUE_BATCH_LIMIT = 25;
  state.WORKSPACE_CONTINUE_CACHE_TTL_MS = 3 * 60_000;
  state.workspaceContinueCacheGeneration = 0;
  state.requests = signal([]);
  state.approvedRequests = signal([]);
  state.approvedRequestsReady = signal(false);
  state.workspaceContinueRevision = signal(0);
  state.approvedRecentRequests = new Map();
  state.approvedHistoryRequests = new Map();
  state.approvedHistoryRangeCache = new Map();
  state.approvedHistoryCacheRevision = 0;
  state.fb = { APP_ID: 'home-test' };
  state.auth = {
    currentUser: () => ({ uid: 'u-1', displayName: 'An', email: 'an@lab.test' }),
    hasPermission: (p: string) => permissions.has(p),
    isStandardAuditMode: () => auditMode,
    isStandardsAccount: () => false,
    getDeltaCacheScope: () => scope
  };
  state.deltaSync = {
    getSingletonStatus: () => null,
    mergeSingletonCache: () => {}
  };

  let projectionCalls = 0;
  let lastReceivedDraftIds: string[] = [];
  let delayNext = false;
  let releaseDelayed!: () => void;
  let remoteBatches: any[] = [
    { id: 'req-open-1', sopName: 'SOP A', status: 'approved', approvedAt: 1700000001000, createdByUid: 'u-1' },
    { id: 'req-del-1', sopName: 'Deleted', status: 'approved', _isDeleted: true, approvedAt: 1700000002000 }
  ];

  state.fetchWorkspaceContinueProjection = async (draftIds: readonly string[]) => {
    projectionCalls++;
    lastReceivedDraftIds = [...draftIds];
    if (delayNext) {
      delayNext = false;
      await new Promise<void>(resolve => { releaseDelayed = resolve; });
    }
    return { items: remoteBatches, fromCache: false };
  };

  // 0. Permission contract: batch_run without sop_view (and Audit Mode) must return [] with 0 queries
  permissions = new Set(['batch_run']);
  assert.deepEqual(await state.loadWorkspaceContinueBatches(new Set()), []);
  assert.equal(projectionCalls, 0, 'batch_run-only user must not query requests (rules require sop_view)');

  permissions = new Set(['sop_view', 'batch_run']);
  auditMode = true;
  assert.deepEqual(await state.loadWorkspaceContinueBatches(new Set()), []);
  assert.equal(projectionCalls, 0, 'Standard Audit Mode must not query requests');
  auditMode = false;

  // 1. Cold fetch passes ALL local draft IDs (never truncated to 5) and filters deleted rows
  const sevenDrafts = new Set(['d-1', 'd-2', 'd-3', 'd-4', 'd-5', 'd-6', 'd-7']);
  const first = await state.loadWorkspaceContinueBatches(sevenDrafts);
  assert.equal(projectionCalls, 1);
  assert.equal(lastReceivedDraftIds.length, 7, 'all 7 local draft IDs must be forwarded without 5-ID truncation');
  assert.deepEqual(first.map((r: any) => r.id), ['req-open-1']);

  // 2. Warm revisit within TTL incurs 0 queries
  const second = await state.loadWorkspaceContinueBatches(sevenDrafts);
  assert.equal(projectionCalls, 1, 'warm Home revisit must reuse cached projection (0 reads)');
  assert.deepEqual(second.map((r: any) => r.id), ['req-open-1']);

  // 3. Pending -> Approved mutation invalidates projection cache & bumps revision
  const prevRev = state.workspaceContinueRevision();
  const newlyApproved = { id: 'req-open-2', sopName: 'SOP B', status: 'approved', approvedAt: 1700000005000, createdByUid: 'u-1' };
  remoteBatches = [newlyApproved, remoteBatches[0]];
  state.publishRequestChanges([newlyApproved]);
  assert.equal(state.workspaceContinueRevision(), prevRev + 1);

  const afterApprove = await state.loadWorkspaceContinueBatches(new Set());
  assert.equal(projectionCalls, 2, 'pending -> approved transition must refresh Home projection');
  assert.deepEqual(afterApprove.map((r: any) => r.id), ['req-open-2', 'req-open-1']);

  // 4. In-flight invalidation race: mutation while projection is in-flight prevents stale cache write
  scope = 'u-race|staff';
  delayNext = true;
  const racePromise = state.loadWorkspaceContinueBatches(new Set());
  assert.equal(projectionCalls, 3);
  state.publishRequestChanges([newlyApproved]);
  releaseDelayed();
  await racePromise;
  await state.loadWorkspaceContinueBatches(new Set());
  assert.equal(projectionCalls, 4, 'stale in-flight continue projection must not repopulate cache after invalidation');

  // 5. Scope switch while in-flight discards stale result
  scope = 'u-scope-a|staff';
  delayNext = true;
  const scopePromise = state.loadWorkspaceContinueBatches(new Set());
  assert.equal(projectionCalls, 5);
  scope = 'u-scope-b|staff';
  releaseDelayed();
  const discarded = await scopePromise;
  assert.deepEqual(discarded, [], 'in-flight projection from old auth scope must be discarded');

  // 6. Concurrent in-flight calls dedupe into 1 query
  scope = 'u-2|staff';
  delayNext = true;
  const p1 = state.loadWorkspaceContinueBatches(new Set());
  const p2 = state.loadWorkspaceContinueBatches(new Set());
  assert.equal(projectionCalls, 6);
  releaseDelayed();
  const [c1, c2] = await Promise.all([p1, p2]);
  assert.equal(c1.length, 2);
  assert.equal(c2.length, 2);

  // 7. Once full operational approvedRequests stream is already ready (e.g. after visiting /results), 0 extra queries run
  state.approvedRequests.set([{ id: 'req-live', sopName: 'Live', status: 'approved' }]);
  state.approvedRequestsReady.set(true);
  const fromLive = await state.loadWorkspaceContinueBatches(new Set());
  assert.equal(projectionCalls, 6, 'must reuse live approvedRequests with 0 extra queries');
  assert.deepEqual(fromLive.map((r: any) => r.id), ['req-live']);
});
