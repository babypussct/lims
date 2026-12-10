import '@angular/compiler';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { signal } from '@angular/core';
import type { ReferenceStandard, StandardRequest, UsageLog } from '../../../core/models/standard.model';
import { buildScopedDeltaKey } from '../../../core/services/delta-sync.service';
import { StandardCacheService } from './standard-cache.service';

interface MockAuthState {
  uid: string | null;
  scope: string;
  canViewStandards: boolean;
  canViewStandardAudit: boolean;
  canAssignStandards: boolean;
  canViewStandardLogs: boolean;
  canDeleteStandardLogs: boolean;
}

interface MockDeltaState {
  status: string | null;
  ready: boolean;
  resourceLimited: boolean;
  memCache: StandardRequest[] | null;
}

class TestableStandardCacheService extends StandardCacheService {
  requestFallbackCalls = 0;
  usageLogCalls = 0;
  standardsLookupCalls = 0;
  lastRequestedStandardIds: string[] = [];

  fallbackRequests: StandardRequest[] = [];
  usageLogs: UsageLog[] = [];
  standardsById = new Map<string, ReferenceStandard>();
  failNextLookup = false;
  pendingLookupGate: { promise: Promise<void>; resolve: () => void } | null = null;

  protected override async loadPersonalStandardRequests(uid: string, scope: string): Promise<StandardRequest[] | null> {
    const reqCacheKey = buildScopedDeltaKey(`lims_std_req_cache_user_${(this as any).fb.APP_ID}`, scope);
    if (
      this.deltaSync?.getSingletonStatus?.(reqCacheKey) &&
      !this.deltaSync.getResourceLimitState?.(reqCacheKey) &&
      await this.deltaSync.waitForSingletonReady?.(reqCacheKey)
    ) {
      if (scope !== (this as any).auth.getDeltaCacheScope() || uid !== (this as any).auth.currentUser()?.uid) return null;
      const cached = this.deltaSync.getMemCache<StandardRequest>(reqCacheKey);
      if (
        cached !== null &&
        cached.length < 1000 &&
        cached.every(request => !request.requestedBy || request.requestedBy === uid)
      ) {
        return cached;
      }
    }
    this.requestFallbackCalls++;
    if (this.failNextLookup) {
      this.failNextLookup = false;
      throw new Error('simulated firestore error');
    }
    return this.fallbackRequests;
  }

  protected override async loadPersonalUsageLogs(_uid: string): Promise<UsageLog[]> {
    this.usageLogCalls++;
    return this.usageLogs;
  }

  protected override async loadStandardsByIds(ids: string[], scope: string): Promise<ReferenceStandard[] | null> {
    this.standardsLookupCalls++;
    this.lastRequestedStandardIds = [...ids];
    if (this.pendingLookupGate) {
      await this.pendingLookupGate.promise;
    }
    if (scope !== (this as any).auth.getDeltaCacheScope()) return null;
    if (this.failNextLookup) {
      this.failNextLookup = false;
      throw new Error('simulated standards fetch error');
    }
    return ids
      .map(id => this.standardsById.get(id))
      .filter((item): item is ReferenceStandard => Boolean(item));
  }
}

function createHarness(
  authOverrides: Partial<MockAuthState> = {},
  deltaOverrides: Partial<MockDeltaState> = {}
) {
  const authState: MockAuthState = {
    uid: 'u1',
    scope: 'u1:tech',
    canViewStandards: true,
    canViewStandardAudit: false,
    canAssignStandards: false,
    canViewStandardLogs: false,
    canDeleteStandardLogs: false,
    ...authOverrides
  };

  const deltaState: MockDeltaState = {
    status: 'listening',
    ready: true,
    resourceLimited: false,
    memCache: [],
    ...deltaOverrides
  };

  const svc = Object.create(TestableStandardCacheService.prototype) as TestableStandardCacheService;
  (svc as any).EXPIRY_ALERT_CACHE_TTL_MS = 5 * 60_000;
  (svc as any).PERSONAL_REQUEST_DELTA_MAX_CACHE_SIZE = 1000;
  (svc as any).cacheVersion = signal(0);
  (svc as any).expiryAlertSummaryCache = new Map();
  (svc as any).expiryAlertInFlight = new Map();
  (svc as any).expiryAlertCacheGeneration = 0;
  (svc as any).searchCacheGeneration = 0;
  (svc as any).searchQueryCache = new Map();
  (svc as any).standardSearchInFlight = new Map();
  (svc as any).codeLookupCache = new Map();
  (svc as any).codeLookupInFlight = new Map();
  (svc as any).fb = { APP_ID: 'lims-test' };
  (svc as any).auth = {
    currentUser: () => (authState.uid ? { uid: authState.uid } : null),
    getDeltaCacheScope: () => authState.scope,
    canViewStandards: () => authState.canViewStandards,
    canViewStandardAudit: () => authState.canViewStandardAudit,
    canAssignStandards: () => authState.canAssignStandards,
    canViewStandardLogs: () => authState.canViewStandardLogs,
    hasPermission: (perm: string) => perm === 'standard_log_delete' && authState.canDeleteStandardLogs
  };
  (svc as any).deltaSync = {
    getSingletonStatus: () => deltaState.status,
    getResourceLimitState: () => (deltaState.resourceLimited ? { pausedAt: Date.now() } : null),
    waitForSingletonReady: async () => deltaState.ready,
    getMemCache: () => deltaState.memCache,
    mergeSingletonCache: () => []
  };
  svc.requestFallbackCalls = 0;
  svc.usageLogCalls = 0;
  svc.standardsLookupCalls = 0;
  svc.lastRequestedStandardIds = [];
  svc.fallbackRequests = [];
  svc.usageLogs = [];
  svc.standardsById = new Map();
  svc.failNextLookup = false;
  svc.pendingLookupGate = null;

  return { svc, authState, deltaState };
}

function makeStandard(overrides: Partial<ReferenceStandard> & { id: string }): ReferenceStandard {
  return {
    name: 'Atrazine',
    lot_number: 'LOT-01',
    internal_id: 'ATZ-01',
    status: 'AVAILABLE',
    expiry_date: '2026-12-20',
    ...overrides
  } as ReferenceStandard;
}

function makeRequest(overrides: Partial<StandardRequest> & { id: string; standardId: string }): StandardRequest {
  return {
    standardName: 'Atrazine',
    requestedBy: 'u1',
    requestedByName: 'An',
    requestDate: Date.parse('2026-12-01T00:00:00Z'),
    purpose: 'GC-MS',
    status: 'COMPLETED',
    ...overrides
  } as StandardRequest;
}

describe('StandardCacheService.getPersonalExpiryAlertSummary', () => {
  const dec10 = new Date('2026-12-10T09:00:00+07:00');

  it('hides soft-deleted, depleted, or closed old lots and does not inherit history onto a replacement lot with the same name or internal_id', async () => {
    const { svc, deltaState } = createHarness();
    deltaState.memCache = [
      makeRequest({ id: 'r1', standardId: 'std-deleted' }),
      makeRequest({ id: 'r2', standardId: 'std-depleted' }),
      makeRequest({ id: 'r3', standardId: 'std-closed' }),
      makeRequest({ id: 'r4', standardId: 'std-disposed' })
    ];
    svc.standardsById.set('std-deleted', makeStandard({ id: 'std-deleted', _isDeleted: true }));
    svc.standardsById.set('std-depleted', makeStandard({ id: 'std-depleted', status: 'DEPLETED' }));
    svc.standardsById.set('std-closed', makeStandard({ id: 'std-closed', lifecycle_status: 'CLOSED' }));
    svc.standardsById.set('std-disposed', makeStandard({ id: 'std-disposed', status: 'DISPOSED' }));
    // Replacement lot shares identical name and recycled internal_id, but KNV never used it.
    svc.standardsById.set('std-new-replacement', makeStandard({
      id: 'std-new-replacement',
      name: 'Atrazine',
      internal_id: 'ATZ-01',
      status: 'AVAILABLE',
      expiry_date: '2026-12-18'
    }));

    const summary = await svc.getPersonalExpiryAlertSummary(30, dec10);
    assert.equal(summary?.totalCount, 0);
    assert.equal(summary?.expiredCount, 0);
    assert.equal(summary?.expiringSoonCount, 0);
    assert.deepEqual(svc.lastRequestedStandardIds.sort(), ['std-closed', 'std-deleted', 'std-depleted', 'std-disposed']);
  });

  it('reuses StandardRequestService DeltaSync cache when complete and falls back when incomplete or at cache cap', async () => {
    const { svc, deltaState } = createHarness();
    deltaState.memCache = [makeRequest({ id: 'r1', standardId: 'std-1' })];
    svc.standardsById.set('std-1', makeStandard({ id: 'std-1', expiry_date: '2026-12-20' }));

    const fromDelta = await svc.getPersonalExpiryAlertSummary(30, dec10);
    assert.equal(fromDelta?.totalCount, 1);
    assert.equal(svc.requestFallbackCalls, 0);

    // Hit 1000-doc cap -> must fall back to direct query so older history is not silently truncated.
    svc.invalidateExpiryAlertCache(false);
    deltaState.memCache = Array.from({ length: 1000 }, (_, i) =>
      makeRequest({ id: `r-${i}`, standardId: `std-cap-${i}` })
    );
    svc.fallbackRequests = [makeRequest({ id: 'r-old', standardId: 'std-1' })];

    const fromCapFallback = await svc.getPersonalExpiryAlertSummary(30, dec10);
    assert.equal(fromCapFallback?.totalCount, 1);
    assert.equal(svc.requestFallbackCalls, 1);

    // Listener paused due to resource limit -> must fall back.
    svc.invalidateExpiryAlertCache(false);
    deltaState.memCache = [makeRequest({ id: 'r1', standardId: 'std-1' })];
    deltaState.resourceLimited = true;

    const fromLimitFallback = await svc.getPersonalExpiryAlertSummary(30, dec10);
    assert.equal(fromLimitFallback?.totalCount, 1);
    assert.equal(svc.requestFallbackCalls, 2);
  });

  it('caches within the 5-minute TTL and isolates cache keys by UID, permissions, windowDays, and calendar date', async () => {
    const { svc, authState, deltaState } = createHarness();
    deltaState.memCache = [makeRequest({ id: 'r1', standardId: 'std-1' })];
    svc.standardsById.set('std-1', makeStandard({ id: 'std-1', expiry_date: '2026-12-20' }));

    const first = await svc.getPersonalExpiryAlertSummary(30, dec10);
    assert.equal(first?.totalCount, 1);
    assert.equal(svc.standardsLookupCalls, 1);

    // Within 5-minute TTL -> cache hit, 0 additional lookups.
    const withinTtl = await svc.getPersonalExpiryAlertSummary(30, new Date(dec10.getTime() + 4 * 60_000));
    assert.equal(withinTtl?.totalCount, 1);
    assert.equal(svc.standardsLookupCalls, 1);

    // Past 5-minute TTL -> refreshes.
    await svc.getPersonalExpiryAlertSummary(30, new Date(dec10.getTime() + 5 * 60_000 + 1));
    assert.equal(svc.standardsLookupCalls, 2);

    // Different windowDays -> separate key.
    await svc.getPersonalExpiryAlertSummary(60, new Date(dec10.getTime() + 5 * 60_000 + 2));
    assert.equal(svc.standardsLookupCalls, 3);

    // Next calendar day -> separate key.
    await svc.getPersonalExpiryAlertSummary(30, new Date('2026-12-11T09:00:00+07:00'));
    assert.equal(svc.standardsLookupCalls, 4);

    // Permission change (canViewStandardLogs enabled) -> separate key and queries usage logs.
    authState.canViewStandardLogs = true;
    await svc.getPersonalExpiryAlertSummary(30, new Date(dec10.getTime() + 5 * 60_000 + 3));
    assert.equal(svc.standardsLookupCalls, 5);
    assert.equal(svc.usageLogCalls, 1);

    // Different UID -> isolated cache entry.
    authState.uid = 'u2';
    authState.scope = 'u2:tech';
    authState.canViewStandardLogs = false;
    deltaState.memCache = [];
    const user2Summary = await svc.getPersonalExpiryAlertSummary(30, dec10);
    assert.equal(user2Summary?.totalCount, 0);
  });

  it('deduplicates concurrent in-flight requests for the same personal alert key', async () => {
    const { svc, deltaState } = createHarness();
    deltaState.memCache = [makeRequest({ id: 'r1', standardId: 'std-1' })];
    svc.standardsById.set('std-1', makeStandard({ id: 'std-1', expiry_date: '2026-12-20' }));

    let release!: () => void;
    svc.pendingLookupGate = {
      promise: new Promise<void>(resolve => { release = resolve; }),
      resolve: () => release()
    };

    const p1 = svc.getPersonalExpiryAlertSummary(30, dec10);
    const p2 = svc.getPersonalExpiryAlertSummary(30, dec10);
    release();

    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1?.totalCount, 1);
    assert.equal(r2?.totalCount, 1);
    assert.equal(svc.standardsLookupCalls, 1);
  });

  it('invalidates cached personal alerts immediately when a standard is soft-deleted and does not cache failed loads', async () => {
    const { svc, deltaState } = createHarness();
    deltaState.memCache = [makeRequest({ id: 'r1', standardId: 'std-1' })];
    svc.standardsById.set('std-1', makeStandard({ id: 'std-1', expiry_date: '2026-12-20' }));

    // Failed lookup must not populate cache.
    svc.failNextLookup = true;
    await assert.rejects(() => svc.getPersonalExpiryAlertSummary(30, dec10), /simulated standards fetch error/);

    // Subsequent call succeeds and caches totalCount: 1.
    const beforeDelete = await svc.getPersonalExpiryAlertSummary(30, dec10);
    assert.equal(beforeDelete?.totalCount, 1);
    assert.equal(svc.standardsLookupCalls, 2);

    // Manager soft-deletes std-1 -> _mergeAndSave clears cache and bumps cacheVersion.
    const versionBefore = svc.cacheVersion();
    svc.standardsById.set('std-1', makeStandard({ id: 'std-1', _isDeleted: true }));
    svc._mergeAndSave([], ['std-1']);
    assert.equal(svc.cacheVersion(), versionBefore + 1);

    const afterDelete = await svc.getPersonalExpiryAlertSummary(30, dec10);
    assert.equal(afterDelete?.totalCount, 0);
    assert.equal(svc.standardsLookupCalls, 3);
  });

  it('returns null without querying when the user lacks both standard view and audit permissions', async () => {
    const { svc } = createHarness({ canViewStandards: false, canViewStandardAudit: false });
    const summary = await svc.getPersonalExpiryAlertSummary(30, dec10);
    assert.equal(summary, null);
    assert.equal(svc.requestFallbackCalls, 0);
    assert.equal(svc.usageLogCalls, 0);
    assert.equal(svc.standardsLookupCalls, 0);
  });
});
