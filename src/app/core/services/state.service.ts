import { dayStart, requestDay, statsDay } from './stats-day';
import { resolveBatchSop } from './sop-version';
import { changedConfigGroups, configRevisions, type ConfigRevision, type ConfigGroup } from './config-revisions';
import { Injectable, signal, computed, inject, effect, OnDestroy, Injector } from '@angular/core';
import { FirebaseService } from './firebase.service';
import { AuthService, type UserProfile } from './auth.service';
import {
  collection, onSnapshot, doc, getDoc, runTransaction,
  addDoc, updateDoc, query, orderBy, limit, where,
  serverTimestamp, increment, setDoc, getDocs, getDocsFromServer, deleteDoc, deleteField,
  Unsubscribe, DocumentReference, writeBatch, QueryDocumentSnapshot,
  Query, QueryConstraint, QuerySnapshot, startAfter, documentId
} from 'firebase/firestore';
import { ToastService } from './toast.service';
import { ConfirmationService } from './confirmation.service';
import { CalculatorService } from './calculator.service';
import { buildScopedDeltaKey, DeltaSyncService, DeltaSyncConfig } from './delta-sync.service';
import { StatsService } from './stats.service';
import { FirestoreReadMonitor } from './firestore-read-monitor.service';
import { DailyChecklistMaterializerService } from './daily-checklist-materializer.service';

// Import Models
import { InventoryItem, StockHistoryItem } from '../models/inventory.model';
import { Sop, CalculatedItem, TargetGroup } from '../models/sop.model';
import { Request, RequestItem } from '../models/request.model';
import { Log, PrintData } from '../models/log.model';
import { PrintConfig, SafetyConfig, CategoryItem } from '../models/config.model';
import { ReferenceStandard, StandardRequest } from '../models/standard.model';
import { sanitizeForFirebase } from '../../shared/utils/utils';
import { ACTIVE_STANDARD_STATUSES } from '../../shared/utils/standard-query';
import { timestampToMillis } from '../../shared/utils/timestamp';
import { TargetService } from '../../features/targets/target.service';
import { buildTargetScopeSnapshots } from '../../features/targets/target-scope-classifier';
import { getCanonicalId } from '../../features/results/shared/compound-id-resolver';
import { resolveMetadataSyncToast } from './notification-policy';
import { ActivityEventService } from './activity-event.service';
import { NotificationService } from './notification.service';
import { isFeatureEnabledForUser, normalizeFeatureCanaryUids, resolveActivityFeedEnabled } from './feature-rollout';
import { QcSpikeArchiveFlagsService } from '../../features/quality-control/archive/qc-spike-archive-flags.service';
import {
  applyDocMutation,
  applyQcSpikeCaptureInTransaction,
  createMutationId,
  pairFromTransactionSnapshots,
  pairFromVerifiedData,
  prepareQcSpikeCaptureInTransaction,
} from '../../features/quality-control/archive/qc-spike-capture';
import { resolveRequestStatsCounts } from './request-stats.utils';
import { canEditWorksheet } from '../../shared/utils/batch-worksheet';
import { RequestDateBasis, requestDateKey } from '../../shared/utils/request-history-page';

export interface DirectBatchPlanItem {
  sop: Sop;
  calculatedItems: CalculatedItem[];
  formInputs: any;
}

export interface DirectBatchPlanResult {
  requestId: string;
  printJobId: string;
  logId: string;
}

export interface ApprovedRequestsHistoryLoadResult {
  complete: boolean;
  loaded: number;
  reads: number;
}

interface ApprovedRequestsHistoryCacheEntry {
  result: ApprovedRequestsHistoryLoadResult;
  loadedAt: number;
}

export interface ReportCollectionLoadResult {
  complete: boolean;
  loaded: number;
  reads: number;
}

@Injectable({ providedIn: 'root' })
export class StateService implements OnDestroy {
  private fb = inject(FirebaseService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private confirmationService = inject(ConfirmationService);
  private injector = inject(Injector);
  private deltaSync = inject(DeltaSyncService);
  private targetService = inject(TargetService);
  private statsService = inject(StatsService);
  private readMonitor = inject(FirestoreReadMonitor);
  private dailyChecklistMaterializer = inject(DailyChecklistMaterializerService);
  private activityEvents = inject(ActivityEventService);
  private notificationInbox = inject(NotificationService);

  private listeners: Unsubscribe[] = [];
  private initGeneration = 0;
  private approvedRunsSub?: Unsubscribe;
  private usersInfoSub?: Unsubscribe;
  /** Singleton request listener — unregister callback (không hủy listener) */
  private _unregisterStdReqListener?: () => void;
  readonly publicPage = signal(false);
  private activeInitScope: string | null | undefined;
  private readonly ON_DEMAND_CACHE_TTL_MS = 2 * 60 * 1000;
  private borrowedStandardRequestsScope?: string;
  private referenceStandardsScope?: string;
  private borrowedStandardRequestsLoad?: Promise<ReportCollectionLoadResult>;
  private borrowedStandardRequestsLoadedAt = 0;
  private referenceStandardsLoad?: Promise<ReportCollectionLoadResult>;
  private referenceStandardsLoadedAt = 0;
  private readonly APPROVED_REQUEST_RECENT_LIMIT = 100;
  private readonly APPROVED_REQUEST_HISTORY_PAGE_SIZE = 100;
  private readonly APPROVED_REQUEST_HISTORY_MAX_PAGES = 1000;
  private readonly APPROVED_REQUEST_HISTORY_CACHE_TTL_MS = 30_000;
  private readonly REPORT_COLLECTION_PAGE_SIZE = 250;
  private readonly USER_DIRECTORY_PAGE_SIZE = 100;
  private readonly MAX_DIRECT_REQUEST_PAYLOAD_BYTES = 900_000;
  private approvedRecentRequests = new Map<string, Request>();
  private approvedHistoryRequests = new Map<string, Request>();
  private approvedHistoryLoads = new Map<string, Promise<ApprovedRequestsHistoryLoadResult>>();
  private approvedHistoryRangeCache = new Map<string, ApprovedRequestsHistoryCacheEntry>();
  private approvedHistoryCacheRevision = 0;

  // --- DATA SIGNALS ---
  inventory = signal<InventoryItem[]>([]);

  async completeInventory(): Promise<InventoryItem[]> {
    if (!this.auth.hasPermission('inventory_view')) return [];
    return this.deltaSync.completeCatalogue<InventoryItem>(this.inventoryDeltaCacheKey);
  }

  hasFullInventory(): boolean {
    return this.auth.hasPermission('inventory_view') &&
      this.deltaSync.getCoverage(this.inventoryDeltaCacheKey) === 'complete';
  }
  inventoryMap = computed(() => {
    const map: Record<string, InventoryItem> = {};
    this.inventory().forEach(i => map[i.id] = i);
    return map;
  });

  sops = signal<Sop[]>([]);
  requests = signal<Request[]>([]);
  standards = signal<ReferenceStandard[]>([]);
  standardRequests = signal<StandardRequest[]>([]);
  borrowedStandardRequests = signal<StandardRequest[]>([]);
  approvedRequests = signal<Request[]>([]);
  approvedRequestsReady = signal<boolean>(false);
  workspaceContinueRevision = signal<number>(0);

  private readonly WORKSPACE_CONTINUE_BATCH_LIMIT = 25;
  private readonly WORKSPACE_CONTINUE_CACHE_TTL_MS = 3 * 60_000;
  private workspaceContinueCacheGeneration = 0;
  private workspaceContinueCache: {
    scope: string;
    draftKey: string;
    loadedAt: number;
    items: Request[];
  } | null = null;
  private workspaceContinueInFlight: Promise<Request[]> | null = null;
  private workspaceContinueInFlightKey: string | null = null;

  private get inventoryDeltaCacheKey(): string {
    return buildScopedDeltaKey(
      `lims_inventory_cache_${this.fb.APP_ID}`,
      this.auth.getDeltaCacheScope()
    );
  }

  private get sopDeltaCacheKey(): string {
    return buildScopedDeltaKey(
      `lims_sops_cache_${this.fb.APP_ID}`,
      this.auth.getDeltaCacheScope()
    );
  }

  private get approvedRequestsDeltaCacheKey(): string {
    return buildScopedDeltaKey(
      `lims_approved_requests_recent_cache_${this.fb.APP_ID}`,
      this.auth.getDeltaCacheScope()
    );
  }

  private get pendingRequestsDeltaCacheKey(): string {
    return buildScopedDeltaKey(
      `lims_pending_requests_cache_${this.fb.APP_ID}`,
      this.auth.getDeltaCacheScope()
    );
  }

  /** Publish a committed inventory mutation to the active DeltaSync projection. */
  publishInventoryChanges(changed: InventoryItem[], deletedIds: string[] = []): void {
    const key = this.inventoryDeltaCacheKey;
    if (this.deltaSync.getSingletonStatus(key)) {
      this.deltaSync.mergeSingletonCache<InventoryItem>(key, changed, deletedIds);
      return;
    }

    const deleted = new Set(deletedIds);
    const merged = new Map(this.inventory().map(item => [item.id, item]));
    deleted.forEach(id => merged.delete(id));
    changed.forEach(item => {
      if (item._isDeleted) merged.delete(item.id);
      else merged.set(item.id, item);
    });
    this.inventory.set(Array.from(merged.values()));
  }

  /** Publish a committed SOP mutation to the active DeltaSync projection. */
  publishSopChanges(changed: Sop[], deletedIds: string[] = []): void {
    const key = this.sopDeltaCacheKey;
    if (this.deltaSync.getSingletonStatus(key)) {
      this.deltaSync.mergeSingletonCache<Sop>(key, changed, deletedIds);
      return;
    }

    const deleted = new Set(deletedIds);
    const merged = new Map(this.sops().map(item => [item.id, item]));
    deleted.forEach(id => merged.delete(id));
    changed.forEach(item => {
      if (item.isArchived) merged.delete(item.id);
      else merged.set(item.id, item);
    });
    this.sops.set(Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name)));
  }

  /**
   * Keep pending and approved request projections coherent immediately after a
   * successful mutation. The recent approved DeltaSync cache is updated only
   * when its singleton is active; report history remains independently loaded.
   */
  publishRequestChanges(changed: Request[], deletedIds: string[] = []): void {
    this.invalidateApprovedHistoryRangeCache();
    this.invalidateWorkspaceContinueCache(true);
    const changedIds = new Set(changed.map(request => request.id));
    const deleted = new Set(deletedIds);

    const pending = this.requests()
      .filter(request => !changedIds.has(request.id) && !deleted.has(request.id));
    changed.forEach(request => {
      if (request.status === 'pending' && !request._isDeleted) pending.push(request);
    });
    this.requests.set(pending.sort((a, b) =>
      (timestampToMillis(b.timestamp ?? b.lastUpdated) ?? 0) -
      (timestampToMillis(a.timestamp ?? a.lastUpdated) ?? 0)
    ));

    const pendingKey = this.pendingRequestsDeltaCacheKey;
    if (this.deltaSync.getSingletonStatus(pendingKey)) {
      const pendingChanges = changed.filter(request =>
        request.status === 'pending' && !request._isDeleted
      );
      const pendingRemovals = [
        ...deletedIds,
        ...changed
          .filter(request => request.status !== 'pending' || request._isDeleted)
          .map(request => request.id)
      ];
      this.deltaSync.mergeSingletonCache<Request>(pendingKey, pendingChanges, pendingRemovals);
    }

    deleted.forEach(id => {
      this.approvedRecentRequests.delete(id);
      this.approvedHistoryRequests.delete(id);
    });
    changed.forEach(request => {
      if (this.isApprovedRequest(request) && !request._isDeleted) {
        this.approvedRecentRequests.set(request.id, request);
      } else {
        this.approvedRecentRequests.delete(request.id);
        this.approvedHistoryRequests.delete(request.id);
      }
    });
    this.publishApprovedRequests();

    const key = this.approvedRequestsDeltaCacheKey;
    if (this.deltaSync.getSingletonStatus(key)) {
      this.deltaSync.mergeSingletonCache<Request>(key, changed, deletedIds);
    }
  }

  stats = signal<{ totalSopsRun: number; totalItemsUsed: number }>({ totalSopsRun: 0, totalItemsUsed: 0 });

  printConfig = signal<PrintConfig>({
    footerText: 'Cam kết sử dụng đúng mục đích.', showSignature: false
  });

  // NEW: Safety Configuration
  safetyConfig = signal<SafetyConfig>({
    defaultMargin: 10,
    rules: {}
  });

  // NEW: Categories
  categories = signal<CategoryItem[]>([
    { id: 'reagent', name: 'Hóa chất thông dụng' },
    { id: 'solvent', name: 'Dung môi (Solvent)' },
    { id: 'standard', name: 'Chất chuẩn (Standard)' },
    { id: 'consumable', name: 'Vật tư (Consumable)' },
    { id: 'kit', name: 'Kit xét nghiệm' }
  ]);

  categoriesMap = computed(() => {
    const map = new Map<string, string>();
    this.categories().forEach(c => map.set(c.id, c.name));
    return map;
  });

  // Global avatar style chosen by the protected Superadmin.
  // Individual users may override it for their own profile only.
  avatarStyle = signal<string>('bottts-neutral');

  // Keep only persisted per-user overrides here. Never copy the global style
  // into the cache, otherwise a fallback can be mistaken for a personal choice.
  usersInfoCache = signal<Map<string, {
    avatarStyle: string | null;
    photoURL: string;
    protectedAdmin: boolean;
  }>>(new Map());
  usersInfoByUidCache = signal<Map<string, {
    displayName: string;
    avatarStyle: string | null;
    photoURL: string;
    protectedAdmin: boolean;
  }>>(new Map());

  systemVersion = signal<string>('v26.12.21-b03');
  maintenanceMode = signal<boolean>(false);
  maintenanceMessage = signal<string>('Hệ thống đang được bảo trì. Vui lòng quay lại sau ít phút.');
  maintenanceScheduledTime = signal<string | null>(null);
  showLockedFeatures = signal<boolean>(false);
  /**
   * Rollout switches for the unified Activity/Bell projections. They are
   * fail-closed for unauthenticated users and support a UID-scoped canary
   * while the global switch remains false.
   */
  // The Activity Feed reader is now the canonical Dashboard source. Keep it
  // enabled by default so a missing/stale config document does not silently
  // leave the Dashboard "Hoạt Động Gần Đây" panel empty.
  private activityFeedV2Configured = signal<boolean>(true);
  private activityFeedV2CanaryUids = signal<string[]>([]);
  private notificationEventSyncV2Configured = signal<boolean>(false);
  private notificationEventSyncV2CanaryUids = signal<string[]>([]);
  private qcSpikeArchiveFlags = inject(QcSpikeArchiveFlagsService);
  activityFeedV2 = computed(() => isFeatureEnabledForUser(
    this.activityFeedV2Configured(),
    this.activityFeedV2CanaryUids(),
    this.auth.currentUserUid(),
  ));
  notificationEventSyncV2 = computed(() => isFeatureEnabledForUser(
    this.notificationEventSyncV2Configured(),
    this.notificationEventSyncV2CanaryUids(),
    this.auth.currentUserUid(),
  ));
  qcSpikeArchiveCapture = this.qcSpikeArchiveFlags.captureEnabled;
  qcSpikeArchiveRead = this.qcSpikeArchiveFlags.readEnabled;
  private sysConfigSub?: Unsubscribe;

  selectedSop = signal<Sop | null>(null);
  editingSop = signal<Sop | null>(null);

  cachedCalculatorState = signal<{ sopId: string, formValues: any } | null>(null);

  currentUser = this.auth.currentUser;
  isAdmin = computed(() => this.auth.isManager());

  isSystemHealthy = signal<boolean>(true);
  permissionError = signal<boolean>(false);

  // Trạng thái kết nối Firestore — hiển thị banner khi listener lỗi
  isOffline = signal<boolean>(false);
  offlineSource = signal<string>('');

  clearOfflineState() {
    this.isOffline.set(false);
    this.offlineSource.set('');
  }

  // UI STATE
  sidebarCollapsed = signal<boolean>(
    localStorage.getItem('sidebar_collapsed') !== 'false' // Mặc định: collapsed (trừ khi user đã mở trước đó)
  );

  // --- FOCUS MODE (New Feature) ---
  focusMode = signal<boolean>(false);

  // --- DARK MODE ---
  darkMode = signal<boolean>(false);
  themeTransitioning = signal<boolean>(false);

  constructor() {
    // Initialize Dark Mode from localStorage
    const savedDarkMode = localStorage.getItem('darkMode') === 'true';
    this.darkMode.set(savedDarkMode);
    this.applyDarkMode(savedDarkMode);

    effect(() => {
      const userId = this.auth.currentUserUid();
      const perms = this.auth.userPermissions();
      const scope = !this.publicPage() && userId && perms.length > 0
        ? `${this.fb.APP_ID}|${this.auth.getDeltaCacheScope()}`
        : null;

      if (scope) {
        // Profile snapshots (for example an FCM token update) must not restart
        // every Firestore listener when the effective auth scope is unchanged.
        if (this.activeInitScope === scope) return;
        this.activeInitScope = scope;
        void this.initData();
        // checkSystemHealth() removed from auto-call — call manually from Admin panel
      } else if (this.activeInitScope !== null) {
        this.activeInitScope = null;
        this.cleanupListeners();
      }
    });
  }

  toggleSidebarCollapse() {
    this.sidebarCollapsed.update(v => {
      const next = !v;
      localStorage.setItem('sidebar_collapsed', String(next));
      return next;
    });
  }

  // Toggle Focus Mode
  toggleFocusMode() { this.focusMode.update(v => !v); }

  // Toggle Dark Mode
  toggleDarkMode() {
    if (this.themeTransitioning()) return;

    const newVal = !this.darkMode();
    const root = document.documentElement;
    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const documentWithTransitions = document as Document & {
      startViewTransition?: (update: () => void) => { finished: Promise<void> };
    };

    this.themeTransitioning.set(true);
    root.classList.add('theme-switching');

    const commitTheme = () => {
      localStorage.setItem('darkMode', String(newVal));
      this.applyDarkMode(newVal);
      this.darkMode.set(newVal);
    };

    const finishTransition = () => {
      requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
        this.themeTransitioning.set(false);
      });
    };

    if (documentWithTransitions.startViewTransition && !prefersReducedMotion && !root.classList.contains('performance-lite')) {
      try {
        documentWithTransitions.startViewTransition(commitTheme).finished.finally(finishTransition);
        return;
      } catch {
        // Fall back to an immediate, transition-free theme swap.
      }
    }

    commitTheme();
    finishTransition();
  }

  private applyDarkMode(isDark: boolean) {
    if (isDark) {
      document.documentElement.classList.add('dark');
      document.body.classList.add('dark');
      document.documentElement.style.colorScheme = 'dark';
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.remove('dark');
      document.documentElement.style.colorScheme = 'light';
    }
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      ?.setAttribute('content', isDark ? '#0f172a' : '#f8f9fa');
  }

  private cleanupListeners() {
    this.initGeneration++;
    this.listeners.forEach(unsub => unsub());
    this.listeners = [];
    this.approvedRunsSub = undefined;
    this.usersInfoSub = undefined;
    this.borrowedStandardRequestsLoad = undefined;
    this.borrowedStandardRequestsLoadedAt = 0;
    this.referenceStandardsLoad = undefined;
    this.referenceStandardsLoadedAt = 0;
    this.approvedRecentRequests.clear();
    this.approvedRequestsReady.set(false);
    this.approvedHistoryRequests.clear();
    this.approvedHistoryLoads.clear();
    this.invalidateApprovedHistoryRangeCache();
    this.invalidateWorkspaceContinueCache(false);
    if (this.sysConfigSub) {
      this.sysConfigSub();
      this.sysConfigSub = undefined;
    }
    if (this._unregisterStdReqListener) {
      this._unregisterStdReqListener();
      this._unregisterStdReqListener = undefined;
    }
    // Giữ singleton còn subscriber ở màn hình khác, nhưng hủy listener mồ côi sau
    // khi quyền/scope thay đổi để tránh tiếp tục tốn reads cho cache không còn dùng.
    this.deltaSync.destroyInactiveSingletons();
    this.configEpoch++;
    this.configRevision = {};
    this.printConfig.set(this.configDefaults.print);
    this.safetyConfig.set(this.configDefaults.safety);
    this.categories.set(this.configDefaults.categories);
    this.applyFeatureRolloutConfig({});
    this.stats.set({ totalSopsRun: 0, totalItemsUsed: 0 });
    this.sops.set([]);
    this.inventory.set([]);
    this.standards.set([]);
    this.requests.set([]); this.approvedRequests.set([]); this.standardRequests.set([]); this.borrowedStandardRequests.set([]);
    this.usersInfoCache.set(new Map());
    this.usersInfoByUidCache.set(new Map());
  }

  ngOnDestroy() { this.cleanupListeners(); }

  async initData() {
    this.cleanupListeners();
    const initGeneration = this.initGeneration;
    this.permissionError.set(false);

    const isCurrentInit = () => initGeneration === this.initGeneration;
    const addListener = (unsub: Unsubscribe) => {
      if (!isCurrentInit()) {
        unsub();
        return false;
      }
      this.listeners.push(unsub);
      return true;
    };

    const handleError = (source: string) => (error: any) => {
      if (!isCurrentInit()) return;
      console.warn(`${source} listener error:`, error.message);
      if (error.code === 'permission-denied') {
        this.permissionError.set(true);
      } else {
        // Lỗi mạng/quota → hiển thị banner offline cho user
        this.isOffline.set(true);
        this.offlineSource.set(source);
      }
    };

    // 1. Inventory Listener — OPTIMIZED: onSnapshot → DeltaSync singleton (cursor-based)
    // Trước: đọc toàn bộ collection mỗi lần login (~200+ reads)
    // Sau: initial fetch 1 lần, sau đó chỉ delta kể từ cursor (~5-10 reads/lần)
    if (this.auth.hasPermission('inventory_view')) {
      const invCacheKey = this.inventoryDeltaCacheKey;
      const invSub = this.deltaSync.startSingletonListener<InventoryItem>({
        cacheKey: invCacheKey,
        cursorKey: buildScopedDeltaKey(
          `lims_inventory_cursor_${this.fb.APP_ID}`,
          this.auth.getDeltaCacheScope()
        ),
        collectionPath: `artifacts/${this.fb.APP_ID}/inventory`,
        initialCollectionScan: true,
        maxCacheSize: 2000,
        orderByField: 'lastUpdated',
        orderDirection: 'desc',
        isDeletedFn: (doc) => doc._isDeleted === true
      }, (items) => {
        if (!isCurrentInit()) return;
        this.inventory.set(items);
      });
      addListener(invSub);
    }

    // 2. SOPs Listener — OPTIMIZED: onSnapshot → DeltaSync singleton (cursor-based)
    // Trước: đọc toàn bộ sops mỗi lần login
    // Sau: initial fetch 1 lần, sau đó chỉ delta. isArchived=true bị lọc ra khỏi cache.
    if (this.auth.hasPermission('sop_view')) {
      const sopSub = this.deltaSync.startSingletonListener<Sop>({
        cacheKey: this.sopDeltaCacheKey,
        cursorKey: buildScopedDeltaKey(
          `lims_sops_cursor_${this.fb.APP_ID}`,
          this.auth.getDeltaCacheScope()
        ),
        collectionPath: `artifacts/${this.fb.APP_ID}/sops`,
        maxCacheSize: 500,
        orderByField: 'lastUpdated',
        orderDirection: 'desc',
        isDeletedFn: (doc) => doc.isArchived === true
      }, (items) => {
        if (!isCurrentInit()) return;
        this.sops.set(items.sort((a, b) => a.name.localeCompare(b.name)));
      });
      addListener(sopSub);
    }


    // 3. Pending requests — seed the bounded pending projection once, then
    // listen globally by lastUpdated so pending -> approved/rejected transitions
    // remove stale cached rows without rereading up to 100 pending docs/login.
    if (this.auth.hasPermission('sop_view') || this.auth.hasPermission('batch_run')) {
      let prevPendingIds: string | null = null;
      const reqSub = this.deltaSync.startSingletonListener<Request>({
        cacheKey: this.pendingRequestsDeltaCacheKey,
        cursorKey: buildScopedDeltaKey(
          `lims_pending_requests_cursor_${this.fb.APP_ID}`,
          this.auth.getDeltaCacheScope()
        ),
        collectionPath: `artifacts/${this.fb.APP_ID}/requests`,
        maxCacheSize: 100,
        orderByField: 'timestamp',
        orderDirection: 'desc',
        queryConstraints: [where('status', '==', 'pending')],
        initialOrderByField: 'timestamp',
        initialOrderDirection: 'desc',
        // The initial query is status-filtered, but deltas must see every status
        // transition. DeltaSync adds the lastUpdated cursor constraint itself.
        listenerQueryConstraints: [],
        isDeletedFn: request => request._isDeleted === true || request.status !== 'pending'
      }, (items) => {
        if (!isCurrentInit()) return;
        this.requests.set(items);
        const nextPendingIds = items.map(r => r.id).sort().join(',');
        if (prevPendingIds !== null && prevPendingIds !== nextPendingIds) {
          // A pending batch transitioned (e.g. approved remotely) -> refresh Home continue cache.
          this.invalidateWorkspaceContinueCache(true);
        }
        prevPendingIds = nextPendingIds;
      });
      addListener(reqSub);
    }

    // OPTIMIZED: standards listener removed (legacy collection, no writes exist)
    // statistics.component.ts uses loadBorrowedStandards() on-demand instead

    // standard_requests: chỉ mở listener khi user có thể sử dụng màn hình
    // yêu cầu/mượn chuẩn hoặc cần dữ liệu duyệt/nhật ký chuẩn.
    const canUseStandardRequests = this.auth.canViewStandards()
      || this.auth.hasPermission('standard_request')
      || this.auth.canAssignStandards()
      || this.auth.canViewStandardLogs()
      || this.auth.canDeleteStandardLogs();
    if (canUseStandardRequests) {
      // Subscribe vào singleton của StandardRequestService
      // (tránh tạo listener trùng lặp — tiết kiệm reads)
      const { StandardRequestService } = await import('../../features/standards/services/standard-request.service');
      if (!isCurrentInit()) return;
      const reqService = this.injector.get(StandardRequestService);

      if (this._unregisterStdReqListener) this._unregisterStdReqListener();

      // Lọc theo role ở client-side (singleton đã fetch đúng data theo role)
      const isApprover = this.auth.canApproveStandards();
      const validStatuses = isApprover
        ? ['PENDING_APPROVAL', 'PENDING_RETURN']
        : ['PENDING_APPROVAL', 'IN_PROGRESS', 'PENDING_RETURN'];

      const unregisterStdReqListener = reqService.startRequestsListener((reqs) => {
        if (!isCurrentInit()) return;
        this.borrowedStandardRequestsLoadedAt = 0;
        this.standardRequests.set(
          reqs.filter(r => !r._isDeleted && validStatuses.includes(r.status))
        );
      });
      if (isCurrentInit()) {
        this._unregisterStdReqListener = unregisterStdReqListener;
      } else {
        unregisterStdReqListener();
        return;
      }
    }

    // OPTIMIZED: borrowedStandardRequests is now loaded on-demand via loadBorrowedStandards()
    // Call it from statistics.component.ts / standard-requests page as needed

    // Approved/result runs feed — now started on-demand via ensureApprovedRequestsListener().
    // This avoids opening the broad result-history stream for users/routes that do not need it.

    // 4. Activity Feed — owned by ActivityFeedService and started by the
    // Dashboard only when the canonical V2 rollout is enabled.

    // 5. Stats — chỉ tải cho user có quyền Báo cáo
    if (this.auth.canViewReports()) {
      try {
        const statsPath = `artifacts/${this.fb.APP_ID}/stats/master`;
        const statSnap = await getDoc(doc(this.fb.db, statsPath));
        this.readMonitor.record('getDoc', statsPath, 1);
        if (!isCurrentInit()) return;
        if (statSnap.exists()) this.stats.set(statSnap.data() as { totalSopsRun: number; totalItemsUsed: number });
      } catch (e) { console.warn('Stats load error:', e); }
    }

    // 6. Config — OPTIMIZED: 4 onSnapshot listeners → single loadConfig() call
    await this.loadConfig(initGeneration);
    if (!isCurrentInit()) return;

    // 6.5. Users Info Cache — now started on-demand via ensureUserInfoCacheListener()
    // Avatar cache is only needed on log/detail screens.

    // 7. System Force Reload Listener & Delta Sync Architecture
    let isFirstMetaLoad = true;
    let lastSyncTimes: Record<string, number> = {};

    const metadataPath = `artifacts/${this.fb.APP_ID}/system/metadata`;
    let isFirstMetadataSnapshot = true;
    const sysMetaSub = onSnapshot(doc(this.fb.db, metadataPath), (docSnap) => {
      this.readMonitor.record('onSnapshot', metadataPath, 1, {
        phase: isFirstMetadataSnapshot ? 'initial' : 'delta',
        fromCache: docSnap.metadata.fromCache
      });
      isFirstMetadataSnapshot = false;
      if (!isCurrentInit()) return;
      if (docSnap.exists()) {
        const data = docSnap.data();
        this.fb.observeCatalogueVersions(data);
        const forceTime = data['force_clear_cache_time'] || 0;
        const localTime = Number(localStorage.getItem('lims_cache_purge_time') || 0);

        if (forceTime > localTime) {
          localStorage.setItem('lims_cache_purge_time', forceTime.toString());
          this.toast.show('Quản trị viên vừa dọn dữ liệu hệ thống. Đang kết nối lại sau 2 giây...', 'info');
          setTimeout(() => {
            this.fb.purgeSystemCache();
          }, 2000);
          return;
        }

        // Delta Sync Logic
        if (isFirstMetaLoad) {
          lastSyncTimes = { ...data };
          isFirstMetaLoad = false;
          return;
        }

        // Delta Sync Logic: mỗi field thay đổi hiện 1 toast riêng, độc lập nhau
        if (data['standards'] > (lastSyncTimes['standards'] || 0)) {
          lastSyncTimes['standards'] = data['standards'];
          this.referenceStandardsLoadedAt = 0;
          const syncToast = resolveMetadataSyncToast(
            'standards',
            data['standards'],
            data['standards_event'],
            this.auth.currentUser()?.uid,
            '📊 Danh sách chuẩn đối chiếu vừa được cập nhật.'
          );
          if (syncToast) this.toast.showEvent({ ...syncToast, type: 'info' });
        }

        if (data['inventory'] > (lastSyncTimes['inventory'] || 0)) {
          lastSyncTimes['inventory'] = data['inventory'];
          const syncToast = resolveMetadataSyncToast(
            'inventory',
            data['inventory'],
            data['inventory_event'],
            this.auth.currentUser()?.uid,
            '🧪 Kho hóa chất vừa có thay đổi.'
          );
          if (syncToast) this.toast.showEvent({ ...syncToast, type: 'info' });
        }

        if (data['config'] > (lastSyncTimes['config'] || 0)) {
          lastSyncTimes['config'] = data['config'];
          const wasMaintenance = this.maintenanceMode();
          // Tự động tải lại cấu hình ngầm để nhận trạng thái bảo trì hoặc cấu hình mới nhất
          this.loadConfig(initGeneration).then(() => {
            if (!isCurrentInit()) return;
            if (wasMaintenance === this.maintenanceMode()) {
              this.toast.show('⚙️ Cấu hình hệ thống đã được cập nhật.', 'success');
            }
          });
        }
      }
    }, handleError('System Metadata'));
    addListener(sysMetaSub);
  }

  ensureApprovedRequestsListener(): void {
    if (this.approvedRunsSub || !this.auth.currentUser()) return;
    // This is an operational/recent-feed listener only. Reporting deliberately
    // uses loadApprovedRequestsForDateRange() so a report_view-only account does
    // not keep a background listener alive or mistake a bounded recent cache for
    // complete report history.
    if (!(this.auth.hasPermission('sop_view') || this.auth.hasPermission('batch_run'))) return;

    const initGeneration = this.initGeneration;
    const isCurrentInit = () => initGeneration === this.initGeneration;

    const approvedRunsConfig: DeltaSyncConfig = {
      // The listener is intentionally a recent feed. Older history is loaded
      // explicitly by date below, so a cold start cannot scan requests forever.
      cacheKey: this.approvedRequestsDeltaCacheKey,
      cursorKey: buildScopedDeltaKey(`lims_approved_requests_recent_cursor_${this.fb.APP_ID}`, this.auth.getDeltaCacheScope()),
      collectionPath: `artifacts/${this.fb.APP_ID}/requests`,
      maxCacheSize: this.APPROVED_REQUEST_RECENT_LIMIT,
      orderByField: 'approvedAt',
      orderDirection: 'desc'
    };

    const appSub = this.deltaSync.startSingletonListener<Request>(approvedRunsConfig, (runs) => {
      if (!isCurrentInit()) return;
      // Lọc client-side để truy vấn cursor chỉ cần single-field index lastUpdated.
      // Bộ lọc status trước đây bao phủ gần như mọi trạng thái và buộc Firestore
      // yêu cầu một composite index không cần thiết.
      this.approvedRecentRequests.clear();
      this.invalidateApprovedHistoryRangeCache();
      runs.forEach(run => {
        if (this.isApprovedRequest(run)) {
          this.approvedRecentRequests.set(run.id, run);
        } else if (run.id) {
          // A status transition can arrive through the recent delta feed. Remove
          // its older range-loaded copy so stale approved rows are not displayed.
          this.approvedHistoryRequests.delete(run.id);
        }
      });
      this.publishApprovedRequests();
      this.approvedRequestsReady.set(true);
    });

    this.approvedRunsSub = () => {
      appSub();
      this.approvedRunsSub = undefined;
    };
    this.listeners.push(this.approvedRunsSub);
  }

  /**
   * Load exactly the requested date window in bounded Firestore pages.
   *
   * The UI date semantics are analysisDate -> approvedAt -> timestamp. Three
   * single-field range queries cover all persisted shapes; the result is
   * merged by id and still filtered by the caller's existing date logic.
   * This replaces the old all-time listener without silently treating the
   * latest N requests as complete history.
   */
  async loadApprovedRequestsForDateRange(
    startDate: string,
    endDate: string
  ): Promise<ApprovedRequestsHistoryLoadResult> {
    if (!this.auth.currentUser() || !(
      this.auth.hasPermission('sop_view') ||
      this.auth.hasPermission('batch_run') ||
      this.auth.canViewReports()
    )) {
      return { complete: true, loaded: 0, reads: 0 };
    }

    const range = this.normalizeDateRange(startDate, endDate);
    if (!range) return { complete: true, loaded: 0, reads: 0 };

    const key = `${range.start}:${range.end}`;
    const existing = this.approvedHistoryLoads.get(key);
    if (existing) return existing;

    const cached = this.approvedHistoryRangeCache.get(key);
    if (cached) {
      if (Date.now() - cached.loadedAt < this.APPROVED_REQUEST_HISTORY_CACHE_TTL_MS) {
        return { ...cached.result, reads: 0 };
      }
      this.approvedHistoryRangeCache.delete(key);
    }

    const initGeneration = this.initGeneration;
    const cacheRevision = this.approvedHistoryCacheRevision;
    const load = (async (): Promise<ApprovedRequestsHistoryLoadResult> => {
      try {
        const [analysisDateResult, approvedAtResult, timestampResult] = await Promise.all([
          this.fetchApprovedRequestsByRange('analysisDate', range.start, range.end, initGeneration),
          this.fetchApprovedRequestsByRange('approvedAt', range.start, range.end, initGeneration),
          this.fetchApprovedRequestsByRange('timestamp', range.start, range.end, initGeneration)
        ]);

        if (initGeneration !== this.initGeneration) {
          return {
            complete: false,
            loaded: 0,
            reads: analysisDateResult.reads + approvedAtResult.reads + timestampResult.reads
          };
        }

        const merged = new Map<string, Request>();
        [...analysisDateResult.items, ...approvedAtResult.items, ...timestampResult.items].forEach(request => {
          if (this.isApprovedRequest(request)) merged.set(request.id, request);
        });
        merged.forEach((request, id) => this.approvedHistoryRequests.set(id, request));
        this.publishApprovedRequests();
      this.approvedRequestsReady.set(true);

        const result = {
          complete: analysisDateResult.complete && approvedAtResult.complete && timestampResult.complete,
          loaded: merged.size,
          reads: analysisDateResult.reads + approvedAtResult.reads + timestampResult.reads
        };
        if (result.complete && cacheRevision === this.approvedHistoryCacheRevision) {
          this.approvedHistoryRangeCache.set(key, { result, loadedAt: Date.now() });
        }
        return result;
      } catch (error) {
        console.warn('[StateService] approved history range load failed:', error);
        return { complete: false, loaded: 0, reads: 0 };
      }
    })();

    this.approvedHistoryLoads.set(key, load);
    try {
      return await load;
    } finally {
      if (this.approvedHistoryLoads.get(key) === load) this.approvedHistoryLoads.delete(key);
    }
  }

  private invalidateApprovedHistoryRangeCache(): void {
    this.approvedHistoryCacheRevision++;
    this.approvedHistoryRangeCache.clear();
  }

  private isApprovedRequest(request: Request): boolean {
    return ['approved', 'draft', 'completed'].includes(request.status);
  }

  private publishApprovedRequests(): void {
    const merged = new Map<string, Request>();
    this.approvedHistoryRequests.forEach((request, id) => merged.set(id, request));
    // The realtime recent feed is authoritative when the same document exists
    // in both maps because it reflects status/summary changes immediately.
    this.approvedRecentRequests.forEach((request, id) => merged.set(id, request));
    this.approvedRequests.set(
      Array.from(merged.values()).filter(request => this.isApprovedRequest(request) && !request._isDeleted).sort((a, b) =>
        (timestampToMillis(b.approvedAt ?? b.timestamp ?? b.lastUpdated) ?? 0) -
        (timestampToMillis(a.approvedAt ?? a.timestamp ?? a.lastUpdated) ?? 0)
      )
    );
  }

  private invalidateWorkspaceContinueCache(bumpRevision: boolean): void {
    this.workspaceContinueCacheGeneration = (this.workspaceContinueCacheGeneration ?? 0) + 1;
    this.workspaceContinueCache = null;
    this.workspaceContinueInFlight = null;
    this.workspaceContinueInFlightKey = null;
    if (bumpRevision) {
      this.workspaceContinueRevision?.update(v => v + 1);
    }
  }

  /**
   * Lightweight user-scoped projection for Workspace Home "Tiếp tục công việc".
   * Avoids opening a second broad realtime `onSnapshot` listener on `requests`
   * when visiting Home and avoids global top-N truncation that could hide a
   * user's open batch behind newer colleague batches. Queries only the current
   * user's created/locked/legacy batches plus all local draft IDs, aligned with
   * Firestore Rules (`sop_view`, non-audit mode), with 3-minute TTL caching,
   * in-flight deduplication, and generation guards against invalidation races.
   */
  async loadWorkspaceContinueBatches(
    localDraftIds?: ReadonlySet<string>,
    options?: { forceRefresh?: boolean }
  ): Promise<Request[]> {
    const user = this.auth.currentUser();
    if (!user || this.auth.isStandardAuditMode?.() || !this.auth.hasPermission('sop_view')) {
      return [];
    }

    if (this.approvedRequestsReady()) {
      return [...this.approvedRequests()];
    }

    const scope = this.auth.getDeltaCacheScope();
    const draftIds = [...new Set([...(localDraftIds ?? [])].map(id => String(id || '').trim()).filter(Boolean))].sort();
    const draftKey = draftIds.join(',');
    const requestKey = `${scope}|${draftKey}`;
    const ttlMs = this.WORKSPACE_CONTINUE_CACHE_TTL_MS ?? 3 * 60_000;

    if (
      !options?.forceRefresh &&
      this.workspaceContinueCache &&
      this.workspaceContinueCache.scope === scope &&
      this.workspaceContinueCache.draftKey === draftKey &&
      Date.now() - this.workspaceContinueCache.loadedAt < ttlMs
    ) {
      return [...this.workspaceContinueCache.items];
    }

    if (!options?.forceRefresh && this.workspaceContinueInFlight && this.workspaceContinueInFlightKey === requestKey) {
      return this.workspaceContinueInFlight;
    }

    const initGeneration = this.initGeneration;
    const capturedCacheGen = this.workspaceContinueCacheGeneration ?? 0;
    const load = (async (): Promise<Request[]> => {
      try {
        const { items, fromCache } = await this.fetchWorkspaceContinueProjection(draftIds, user);
        if (initGeneration !== this.initGeneration || scope !== this.auth.getDeltaCacheScope()) {
          return [];
        }
        const filtered = items
          .filter(request => request?.id && this.isApprovedRequest(request) && !request._isDeleted)
          .sort((a, b) =>
            (timestampToMillis(b.lastUpdated ?? b.approvedAt ?? b.timestamp) ?? 0) -
            (timestampToMillis(a.lastUpdated ?? a.approvedAt ?? a.timestamp) ?? 0)
          );
        if (
          !fromCache &&
          capturedCacheGen === (this.workspaceContinueCacheGeneration ?? 0) &&
          initGeneration === this.initGeneration &&
          scope === this.auth.getDeltaCacheScope()
        ) {
          this.workspaceContinueCache = {
            scope,
            draftKey,
            loadedAt: Date.now(),
            items: filtered
          };
        }
        return [...filtered];
      } catch (error) {
        console.warn('[StateService] bounded workspace continue batches load failed:', error);
        return [];
      }
    })();

    this.workspaceContinueInFlight = load;
    this.workspaceContinueInFlightKey = requestKey;
    try {
      return await load;
    } finally {
      if (this.workspaceContinueInFlight === load) {
        this.workspaceContinueInFlight = null;
        this.workspaceContinueInFlightKey = null;
      }
    }
  }

  protected async fetchWorkspaceContinueProjection(
    draftIds: readonly string[],
    user?: Pick<UserProfile, 'uid' | 'displayName' | 'email'> | null
  ): Promise<{ items: Request[]; fromCache: boolean }> {
    const activeUser = user ?? this.auth.currentUser();
    const uid = activeUser?.uid?.trim() || '';
    const legacyOwnerName = activeUser?.displayName?.trim() || '';
    const email = activeUser?.email?.trim() || '';
    const requestsPath = `artifacts/${this.fb.APP_ID}/requests`;
    const colRef = collection(this.fb.db, requestsPath);
    const batchLimit = this.WORKSPACE_CONTINUE_BATCH_LIMIT ?? 25;

    const byId = new Map<string, Request>();
    let fromCache = false;

    const recordSnap = (snap: QuerySnapshot): void => {
      this.readMonitor?.record?.('getDocs', requestsPath, snap.size, {
        phase: 'page',
        fromCache: snap.metadata.fromCache
      });
      if (snap.metadata.fromCache) fromCache = true;
      snap.forEach(d => {
        const req = { id: d.id, ...d.data() } as Request;
        byId.set(req.id, req);
      });
    };

    const runWithMissingIndexFallback = async (
      primary: Query,
      fallbacks: () => Query[],
      allowEmptyFallback = false
    ): Promise<void> => {
      try {
        const snap = await getDocs(primary);
        recordSnap(snap);
        if (allowEmptyFallback && snap.empty && !snap.metadata.fromCache) {
          const fallbackSnaps = await Promise.all(fallbacks().map(q => getDocs(q)));
          fallbackSnaps.forEach(recordSnap);
        }
      } catch (error: any) {
        const code = String(error?.code || '');
        const msg = String(error?.message || '').toLowerCase();
        if (code === 'failed-precondition' || msg.includes('requires an index')) {
          const fallbackSnaps = await Promise.all(fallbacks().map(q => getDocs(q)));
          fallbackSnaps.forEach(recordSnap);
          return;
        }
        throw error;
      }
    };

    const primaryTasks: Promise<void>[] = [];

    // 1. Batches created by current user (never hidden by newer colleague batches)
    if (uid) {
      primaryTasks.push(
        runWithMissingIndexFallback(
          query(colRef, where('createdByUid', '==', uid), orderBy('lastUpdated', 'desc'), limit(batchLimit)),
          () => [
            query(colRef, where('createdByUid', '==', uid), where('status', '==', 'draft'), limit(20)),
            query(colRef, where('createdByUid', '==', uid), where('status', '==', 'approved'), limit(batchLimit))
          ],
          true
        )
      );
    }

    // 2. Batches actively locked by current user (matches uid or email written by result-entry)
    const lockIdentifiers = [...new Set([uid, email, email.toLowerCase()].filter(Boolean))];
    if (lockIdentifiers.length > 0) {
      primaryTasks.push(
        getDocs(query(colRef, where('lockedBy', 'in', lockIdentifiers), limit(20))).then(recordSnap)
      );
    }

    // 3. Legacy batches without `createdByUid` (owned by `user == legacyOwnerName`).
    // Bounded to at most 10 recent docs so a newer legacy batch is never hidden
    // behind older local drafts or colleague activity.
    if (legacyOwnerName) {
      primaryTasks.push(
        runWithMissingIndexFallback(
          query(colRef, where('user', '==', legacyOwnerName), orderBy('lastUpdated', 'desc'), limit(10)),
          () => [
            query(colRef, where('user', '==', legacyOwnerName), where('status', '==', 'draft'), limit(10)),
            query(colRef, where('user', '==', legacyOwnerName), where('status', '==', 'approved'), limit(10))
          ],
          true
        )
      );
    }

    await Promise.all(primaryTasks);

    // 4. ALL local draft IDs (chunked by Firestore's 30-item `in` limit — never truncated to 5)
    const missingDraftIds = draftIds.filter(id => id && !byId.has(id));
    if (missingDraftIds.length > 0) {
      const draftTasks: Promise<void>[] = [];
      for (let i = 0; i < missingDraftIds.length; i += 30) {
        const chunk = missingDraftIds.slice(i, i + 30);
        draftTasks.push(getDocs(query(colRef, where(documentId(), 'in', chunk))).then(recordSnap));
      }
      await Promise.all(draftTasks);
    }

    return { items: [...byId.values()], fromCache };
  }

  mergeApprovedHistoryPage(requests: readonly Request[], startDate: string, endDate: string, basis: RequestDateBasis = 'analysisDate'): void {
    // A page is cumulative for this range. Replace its previous history copy so
    // refresh does not retain deleted records or records moved to another date.
    const start = startDate || '0001-01-01';
    const end = endDate || '9999-12-31';
    for (const [id, request] of this.approvedHistoryRequests) {
      const date = requestDateKey(request, basis);
      if (date >= start && date <= end) this.approvedHistoryRequests.delete(id);
    }
    this.invalidateApprovedHistoryRangeCache();
    for (const request of requests) {
      if (this.isApprovedRequest(request) && !request._isDeleted) this.approvedHistoryRequests.set(request.id, request);
    }
    this.publishApprovedRequests();
  }

  private normalizeDateRange(startDate: string, endDate: string): { start: string; end: string } | null {
    const start = startDate?.trim();
    const end = endDate?.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
      return null;
    }
    return { start, end };
  }

  private async fetchApprovedRequestsByRange(
    field: 'analysisDate' | 'approvedAt' | 'timestamp',
    startDate: string,
    endDate: string,
    initGeneration: number
  ): Promise<{ items: Request[]; complete: boolean; reads: number }> {
    const requestsPath = `artifacts/${this.fb.APP_ID}/requests`;
    const colRef = collection(this.fb.db, requestsPath);
    const lowerBound = field === 'analysisDate'
      ? startDate
      : new Date(`${startDate}T00:00:00`);
    const upperBound = field === 'analysisDate'
      ? endDate
      : new Date(`${endDate}T23:59:59.999`);
    const items: Request[] = [];
    let cursor: QueryDocumentSnapshot | null = null;
    let reads = 0;

    for (let page = 0; page < this.APPROVED_REQUEST_HISTORY_MAX_PAGES; page++) {
      if (initGeneration !== this.initGeneration) {
        return { items, complete: false, reads };
      }

      const constraints: QueryConstraint[] = [
        where(field, '>=', lowerBound),
        where(field, '<=', upperBound),
        orderBy(field, 'desc'),
        limit(this.APPROVED_REQUEST_HISTORY_PAGE_SIZE)
      ];
      const pageQuery: Query = cursor
        ? query(colRef, ...constraints.slice(0, 3), startAfter(cursor), constraints[3])
        : query(colRef, ...constraints);
      const snap: QuerySnapshot = await getDocs(pageQuery);
      reads += snap.size;
      this.readMonitor.record('getDocs', requestsPath, snap.size, {
        phase: 'history',
        fromCache: snap.metadata.fromCache
      });
      snap.forEach(document => items.push({ id: document.id, ...document.data() } as Request));

      if (snap.size < this.APPROVED_REQUEST_HISTORY_PAGE_SIZE) {
        return { items, complete: true, reads };
      }
      cursor = snap.docs[snap.docs.length - 1];
    }

    return { items, complete: false, reads };
  }

  ensureUserInfoCacheListener(): void {
    if (this.usersInfoSub || !this.auth.currentUser()) return;
    const initGeneration = this.initGeneration;
    const isCurrentInit = () => initGeneration === this.initGeneration;
    const usersPath = `artifacts/${this.fb.APP_ID}/users`;
    let cancelled = false;
    this.usersInfoSub = () => {
      cancelled = true;
      this.usersInfoSub = undefined;
    };
    this.listeners.push(this.usersInfoSub);

    // Load the complete directory in bounded pages. This removes the 100-user
    // correctness cap without keeping an unbounded live listener that re-reads
    // the whole directory on every reconnect.
    void (async () => {
      const cacheMap = new Map<string, {
        avatarStyle: string | null;
        photoURL: string;
        protectedAdmin: boolean;
      }>();
      const uidCacheMap = new Map<string, {
        displayName: string;
        avatarStyle: string | null;
        photoURL: string;
        protectedAdmin: boolean;
      }>();
      let cursor: QueryDocumentSnapshot | undefined;

      try {
        do {
          const constraints: QueryConstraint[] = [
            orderBy(documentId()),
            limit(this.USER_DIRECTORY_PAGE_SIZE)
          ];
          const pageQuery = cursor
            ? query(collection(this.fb.db, usersPath), orderBy(documentId()), startAfter(cursor), limit(this.USER_DIRECTORY_PAGE_SIZE))
            : query(collection(this.fb.db, usersPath), ...constraints);
          const snapshot = await getDocs(pageQuery);
          this.readMonitor.record('getDocs', usersPath, snapshot.size, {
            phase: 'page',
            fromCache: snapshot.metadata.fromCache
          });

          for (const userDoc of snapshot.docs) {
            const data = userDoc.data();
            if (!data['displayName']) continue;
            const avatarStyle = typeof data['avatarStyle'] === 'string' && data['avatarStyle'].trim()
              ? data['avatarStyle'].trim()
              : null;
            const photoURL = data['photoURL'] || '';
            const protectedAdmin = data['protectedAdmin'] === true;
            cacheMap.set(data['displayName'], { avatarStyle, photoURL, protectedAdmin });
            uidCacheMap.set(userDoc.id, {
              displayName: data['displayName'],
              avatarStyle,
              photoURL,
              protectedAdmin,
            });
          }

          if (cancelled || !isCurrentInit()) return;
          cursor = snapshot.size === this.USER_DIRECTORY_PAGE_SIZE
            ? snapshot.docs[snapshot.docs.length - 1]
            : undefined;
        } while (cursor);

        if (cancelled || !isCurrentInit()) return;
        this.usersInfoCache.set(cacheMap);
        this.usersInfoByUidCache.set(uidCacheMap);
      } catch (error: any) {
        if (cancelled || !isCurrentInit()) return;
        console.warn('Users Cache load error:', error.message);
        if (error.code === 'permission-denied') this.permissionError.set(true);
      }
    })();
  }

  // ─── CONFIG: Version-based Caching (Optimized for Spark Plan) ───────────
  private configEpoch = 0;
  private configRevision: ConfigRevision = {};
  private readonly configDefaults = {
    print: this.printConfig(), safety: this.safetyConfig(), categories: this.categories(),
  };

  private applyFeatureRolloutConfig(config: Record<string, unknown>): void {
    this.activityFeedV2Configured.set(resolveActivityFeedEnabled(config['activityFeedV2']));
    this.activityFeedV2CanaryUids.set(
      normalizeFeatureCanaryUids(config['activityFeedV2CanaryUids']),
    );
    this.notificationEventSyncV2Configured.set(config['notificationEventSyncV2'] === true);
    this.notificationEventSyncV2CanaryUids.set(
      normalizeFeatureCanaryUids(config['notificationEventSyncV2CanaryUids']),
    );
    this.qcSpikeArchiveFlags.applySystemConfig(config);
  }

  private applySystemConfig(config: Record<string, unknown>): void {

    if (config['avatarStyle']) this.avatarStyle.set(config['avatarStyle'] as string);
    if (config['maintenanceMode'] !== undefined) this.maintenanceMode.set(config['maintenanceMode'] as boolean);
    this.maintenanceMessage.set(String(config['maintenanceMessage'] ?? ''));
    if (config['showLockedFeatures'] !== undefined) this.showLockedFeatures.set(config['showLockedFeatures'] as boolean);
    this.applyFeatureRolloutConfig(config);
    this.maintenanceScheduledTime.set((config['maintenanceScheduledTime'] as string | null | undefined) || null);
  }

  private applyConfigGroup(group: ConfigGroup, value: Record<string, unknown> | null): void {
    if (group === 'print') this.printConfig.set((value as PrintConfig | null) ?? this.configDefaults.print);
    if (group === 'safety') this.safetyConfig.set((value as SafetyConfig | null) ?? this.configDefaults.safety);
    if (group === 'categories') {
      this.categories.set(Array.isArray(value?.['items']) ? value['items'] : this.configDefaults.categories);
    }
  }

  async loadConfig(initGeneration = this.initGeneration): Promise<void> {
    if (initGeneration !== this.initGeneration) return;
    const base = `artifacts/${this.fb.APP_ID}/config`;
    const scope = this.auth.getDeltaCacheScope();
    const current = () => initGeneration === this.initGeneration && scope === this.auth.getDeltaCacheScope();
    const key = buildScopedDeltaKey('lims_cfg_v2_' + this.fb.APP_ID, scope);
    const refresh = async (metadata: Record<string, unknown>): Promise<void> => {
      const epoch = ++this.configEpoch;
      const next = configRevisions(metadata);
      const groups = changedConfigGroups(this.configRevision, next);
      if (!groups.length) return;
      const rows = await Promise.all(groups.map(async group => {
        const snapshot = await getDoc(doc(this.fb.db, base, group));
        this.readMonitor.record('getDoc', base + '/' + group, 1, { fromCache: snapshot.metadata.fromCache });
        return { group, data: snapshot.data() ?? null, cached: snapshot.metadata.fromCache };
      }));
      if (!current() || epoch !== this.configEpoch || rows.some(row => row.cached)) return;
      for (const row of rows) this.applyConfigGroup(row.group, row.data);
      this.configRevision = next;
      if (persistent) {
        try {
          localStorage.setItem(key, JSON.stringify({ scope, revision: next, groups: {
            print: this.printConfig(), safety: this.safetyConfig(), categories: { items: this.categories() }
          } }));
        } catch { /* Keep the in-memory configuration if persistence fails. */ }
      }
    };
    const persistent = !this.auth.isSharedDevice();
    const fail = (error: unknown) => console.warn('Config load error:', error);

    if (!this.sysConfigSub) {
      // System flags always come from the live listener, never another session's cache.
      this.sysConfigSub = onSnapshot(doc(this.fb.db, base, 'system'), snap => {
        if (current()) this.applySystemConfig(snap.data() ?? {});
      }, fail);
      try {
        localStorage.removeItem('lims_cfg_version');
        localStorage.removeItem('lims_cfg_cache');
        const cached = persistent ? JSON.parse(localStorage.getItem(key) || 'null') : null;
        if (cached?.scope === scope && cached.groups && cached.revision) {
          for (const group of ['print', 'safety', 'categories'] as const) {
            if (Object.hasOwn(cached.groups, group)) {
              this.applyConfigGroup(group, cached.groups[group]);
              this.configRevision[group] = cached.revision[group];
            }
          }
        }
      } catch { /* Storage unavailable or invalid. Fetch authoritative values below. */ }

      // Use one subscription for the version document, including remote policy changes.
      await new Promise<void>(resolve => {
        const stop = onSnapshot(doc(this.fb.db, base, '_metadata'), { includeMetadataChanges: true }, snap => {
          if (!current() || snap.metadata.hasPendingWrites || snap.metadata.fromCache) {
            resolve();
            return;
          }
          this.readMonitor.record('onSnapshot', base + '/_metadata', 1);
          void refresh(snap.data() ?? {}).catch(fail).finally(resolve);
        }, error => { fail(error); resolve(); });
        this.listeners.push(() => { stop(); resolve(); });
      });
    } else {
      const snap = await getDoc(doc(this.fb.db, base, '_metadata'));
      if (current() && !snap.metadata.fromCache) await refresh(snap.data() ?? {});
    }
  }

  // ─── borrowedStandardRequests: Load on-demand (not realtime) ──────────────────────
  async loadBorrowedStandards(forceRefresh = false): Promise<ReportCollectionLoadResult> {
    const scope = this.auth.getRequestScope();
    if (this.borrowedStandardRequestsScope !== scope) {
      this.borrowedStandardRequestsScope = scope;
      this.borrowedStandardRequestsLoadedAt = 0;
      this.borrowedStandardRequestsLoad = undefined;
      this.borrowedStandardRequests.set([]);
    }
    if (!forceRefresh && this.borrowedStandardRequestsLoadedAt > 0
      && Date.now() - this.borrowedStandardRequestsLoadedAt < this.ON_DEMAND_CACHE_TTL_MS) {
      return { complete: true, loaded: this.borrowedStandardRequests().length, reads: 0 };
    }
    if (this.borrowedStandardRequestsLoad) return this.borrowedStandardRequestsLoad;

    const initGeneration = this.initGeneration;
    const load = (async (): Promise<ReportCollectionLoadResult> => {
      try {
        const canReadAll = this.auth.canAssignStandards()
          || this.auth.canViewStandardLogs()
          || this.auth.canDeleteStandardLogs()
          || this.auth.canViewReports();
        const currentUser = this.auth.currentUser();
        if (!currentUser) {
          this.borrowedStandardRequests.set([]);
          return { complete: false, loaded: 0, reads: 0 };
        }

        const requestsPath = `artifacts/${this.fb.APP_ID}/standard_requests`;
        const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'standard_requests');
        const items: StandardRequest[] = [];
        let cursor: QueryDocumentSnapshot | null = null;
        let reads = 0;
        while (true) {
          const constraints: QueryConstraint[] = [where('status', '==', 'IN_PROGRESS')];
          if (!canReadAll) constraints.push(where('requestedBy', '==', currentUser.uid));
          constraints.push(orderBy(documentId()), limit(this.REPORT_COLLECTION_PAGE_SIZE));
          if (cursor) constraints.splice(constraints.length - 1, 0, startAfter(cursor));
          const snap = await getDocsFromServer(query(colRef, ...constraints));
          reads += snap.size;
          this.readMonitor.record('getDocs', requestsPath, snap.size, {
            phase: 'report-page',
            fromCache: snap.metadata.fromCache
          });
          snap.forEach(d => items.push({ ...d.data(), id: d.id } as StandardRequest));
          if (initGeneration !== this.initGeneration || scope !== this.auth.getRequestScope()) return { complete: false, loaded: 0, reads };
          if (snap.size < this.REPORT_COLLECTION_PAGE_SIZE) break;
          cursor = snap.docs[snap.docs.length - 1];
        }
        const visibleItems = items
          .filter(request => !request._isDeleted && !request.rolledBackAt)
          .sort((a, b) =>
            (timestampToMillis(b.requestDate ?? b.createdAt) ?? 0)
            - (timestampToMillis(a.requestDate ?? a.createdAt) ?? 0)
          );
        this.borrowedStandardRequests.set(visibleItems);
        this.borrowedStandardRequestsLoadedAt = Date.now();
        return { complete: true, loaded: visibleItems.length, reads };
      } catch (e) {
        console.warn('loadBorrowedStandards error:', e);
        throw e;
      }
    })();

    this.borrowedStandardRequestsLoad = load;
    try {
      return await load;
    } finally {
      if (this.borrowedStandardRequestsLoad === load) this.borrowedStandardRequestsLoad = undefined;
    }
  }

  // ─── standards (reference_standards): Load on-demand for Statistics ───────────
  // Replaces the removed realtime listener on the legacy 'standards' collection.
  // Populates state.standards() signal so statistics.component.ts works unchanged.
  async loadReferenceStandards(forceRefresh = false): Promise<ReportCollectionLoadResult> {
    const scope = this.auth.getRequestScope();
    if (this.referenceStandardsScope !== scope) {
      this.referenceStandardsScope = scope;
      this.referenceStandardsLoadedAt = 0;
      this.referenceStandardsLoad = undefined;
      this.standards.set([]);
    }
    if (!forceRefresh && this.referenceStandardsLoadedAt > 0
      && Date.now() - this.referenceStandardsLoadedAt < this.ON_DEMAND_CACHE_TTL_MS) {
      return { complete: true, loaded: this.standards().length, reads: 0 };
    }
    if (this.referenceStandardsLoad) return this.referenceStandardsLoad;

    const initGeneration = this.initGeneration;
    const load = (async (): Promise<ReportCollectionLoadResult> => {
      try {
        if (!this.auth.currentUser() || !(this.auth.hasPermission('standard_view') || this.auth.canViewReports())) {
          return { complete: false, loaded: 0, reads: 0 };
        }
        const { StandardCacheService } = await import('../../features/standards/services/standard-cache.service');
        if (initGeneration !== this.initGeneration || scope !== this.auth.getRequestScope()) return { complete: false, loaded: 0, reads: 0 };
        const standardCache = this.injector.get(StandardCacheService);
        const completeActive = !forceRefresh
          ? standardCache.getCompleteActiveCatalogue(this.ON_DEMAND_CACHE_TTL_MS)
          : null;
        if (completeActive) {
          this.standards.set(completeActive);
          this.referenceStandardsLoadedAt = Date.now();
          return { complete: true, loaded: completeActive.length, reads: 0 };
        }
        const standardsPath = `artifacts/${this.fb.APP_ID}/reference_standards`;
        const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'reference_standards');
        const standards: ReferenceStandard[] = [];
        let cursor: QueryDocumentSnapshot | null = null;
        let reads = 0;
        while (true) {
          const constraints: QueryConstraint[] = [
            // Dashboard/report collection loads use the current operational
            // set. Audit and restore tools have separate full-scan paths.
            where('status', 'in', [...ACTIVE_STANDARD_STATUSES]),
            orderBy(documentId())
          ];
          if (cursor) constraints.push(startAfter(cursor));
          constraints.push(limit(this.REPORT_COLLECTION_PAGE_SIZE));
          const snap = await getDocsFromServer(query(colRef, ...constraints));
          reads += snap.size;
          this.readMonitor.record('getDocs', standardsPath, snap.size, {
            phase: 'report-page',
            fromCache: snap.metadata.fromCache
          });
          snap.forEach(d => standards.push({ ...d.data(), id: d.id } as ReferenceStandard));
          if (initGeneration !== this.initGeneration || scope !== this.auth.getRequestScope()) return { complete: false, loaded: 0, reads };
          if (snap.size < this.REPORT_COLLECTION_PAGE_SIZE) break;
          cursor = snap.docs[snap.docs.length - 1];
        }
        const visibleStandards = standards
          .filter(standard => !standard._isDeleted && standard.status !== 'DELETED')
          .sort((a, b) => (b.received_date || '').localeCompare(a.received_date || ''));
        this.standards.set(visibleStandards);
        standardCache.publishCompleteActiveCatalogue(visibleStandards);
        this.referenceStandardsLoadedAt = Date.now();
        return { complete: true, loaded: visibleStandards.length, reads };
      } catch (e) {
        console.warn('loadReferenceStandards error:', e);
        throw e;
      }
    })();

    this.referenceStandardsLoad = load;
    try {
      return await load;
    } finally {
      if (this.referenceStandardsLoad === load) this.referenceStandardsLoad = undefined;
    }
  }

  async checkSystemHealth() { return true; }

  // Config save helpers — each refreshes the local cache after writing
  private async writeConfig(ref: DocumentReference, data: object): Promise<void> {
    const metadata = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'config', '_metadata');
    const batch = writeBatch(this.fb.db);
    const now = Date.now();
    // Preserve the legacy numeric clock and commit the changed group atomically.
    batch.set(ref, data, ref.id === 'safety' ? { mergeFields: ['rules', 'defaultMargin'] } : { merge: true });
    batch.set(metadata, { lastUpdated: now, groupStamp: now, [ref.id]: increment(1) }, { merge: true });
    await batch.commit();
  }

  async savePrintConfig(config: PrintConfig) {
    const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'config', 'print');
    await this.writeConfig(ref, config);
    await this.loadConfig();
  }

  async saveSafetyConfig(config: SafetyConfig) {
    const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'config', 'safety');
    await this.writeConfig(ref, config);
    await this.loadConfig();
  }

  async saveCategoriesConfig(items: CategoryItem[]) {
    const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'config', 'categories');
    await this.writeConfig(ref, { items });
    await this.loadConfig();
  }

  async saveSystemVersion(version: string) {
    const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'config', 'system');
    await this.writeConfig(ref, { version });
    await this.loadConfig();
  }

  async saveAvatarStyle(style: string) {
    const user = this.auth.currentUser();
    if (!user || !this.auth.isSuperAdmin()) {
      throw new Error('Chỉ Superadmin được thay đổi avatar mặc định toàn hệ thống.');
    }
    const normalizedStyle = style?.trim();
    if (!normalizedStyle) {
      throw new Error('Avatar mặc định toàn hệ thống không được để trống.');
    }
    const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'config', 'system');
    await this.writeConfig(ref, { avatarStyle: normalizedStyle });
    await this.loadConfig();
  }

  async saveMyAvatarStyle(style: string) {
    const user = this.auth.currentUser();
    if (!user) return;
    const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'users', user.uid);

    // Superadmin's choice is the system-wide default. Remove any legacy
    // personal override so the protected account follows the global setting too.
    if (this.auth.isSuperAdmin()) {
      await this.saveAvatarStyle(style);
      if (user.avatarStyle) {
        await updateDoc(ref, { avatarStyle: deleteField() });
      }
      return;
    }

    const normalizedStyle = style?.trim();
    await updateDoc(ref, {
      avatarStyle: normalizedStyle || deleteField(),
    });
    // currentUser signal is updated automatically by AuthService's listener
  }

  getUserAvatarOptions(displayName: string | undefined | null): { style: string, photoURL: string | null } {
    if (!displayName) return { style: this.avatarStyle(), photoURL: null };
    const currentUser = this.auth.currentUser();
    if (currentUser?.displayName === displayName) {
      return this.getAvatarOptionsForProfile(currentUser);
    }
    const cache = this.usersInfoCache().get(displayName);
    if (cache) {
        return {
          style: this.resolveAvatarStyle(cache.avatarStyle, cache.protectedAdmin),
          photoURL: cache.photoURL || null,
        };
    }
    return { style: this.avatarStyle(), photoURL: null };
  }

  getUserAvatarOptionsByUid(
    uid: string | undefined | null,
    fallbackDisplayName?: string | null,
  ): { displayName: string, style: string, photoURL: string | null } {
    if (!uid) {
      const options = this.getUserAvatarOptions(fallbackDisplayName);
      return { displayName: fallbackDisplayName || '', ...options };
    }
    const currentUser = this.auth.currentUser();
    if (currentUser?.uid === uid) {
      return {
        displayName: currentUser.displayName || fallbackDisplayName || '',
        ...this.getAvatarOptionsForProfile(currentUser),
      };
    }
    const cache = this.usersInfoByUidCache().get(uid);
    if (cache) {
      return {
        displayName: cache.displayName,
        style: this.resolveAvatarStyle(cache.avatarStyle, cache.protectedAdmin),
        photoURL: cache.photoURL || null,
      };
    }
    const options = this.getUserAvatarOptions(fallbackDisplayName);
    return { displayName: fallbackDisplayName || '', ...options };
  }

  getAvatarOptionsForProfile(
    user: Pick<UserProfile, 'avatarStyle' | 'photoURL' | 'protectedAdmin'> | null | undefined,
  ): { style: string, photoURL: string | null } {
    return {
      style: this.resolveAvatarStyle(user?.avatarStyle, user?.protectedAdmin === true),
      photoURL: user?.photoURL || null,
    };
  }

  getCurrentUserAvatarOptions(): { style: string, photoURL: string | null } {
    return this.getAvatarOptionsForProfile(this.auth.currentUser());
  }

  private resolveAvatarStyle(userStyle: string | null | undefined, protectedAdmin: boolean): string {
    if (protectedAdmin) return this.avatarStyle();
    const override = typeof userStyle === 'string' ? userStyle.trim() : '';
    return override || this.avatarStyle();
  }

  async saveMaintenanceConfig(mode: boolean, message: string, scheduledTime: string | null = null) {
    const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'config', 'system');
    await this.writeConfig(ref, {
      maintenanceMode: mode,
      maintenanceMessage: message,
      maintenanceScheduledTime: scheduledTime
    });

    // Ghi nhận Audit Log
    let details = mode ? `Bật chế độ bảo trì. Nội dung: "${message}"` : 'Tắt chế độ bảo trì.';
    if (scheduledTime) {
      const formattedTime = new Date(scheduledTime).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
      details += ` (Lịch hẹn bảo trì: ${formattedTime})`;
    }
    await this.logMaintenanceActivity(mode ? 'MAINTENANCE_ON' : 'MAINTENANCE_OFF', details);

    await this.loadConfig();
  }

  async saveShowLockedFeaturesConfig(showLocked: boolean) {
    const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'config', 'system');
    await this.writeConfig(ref, {
      showLockedFeatures: showLocked
    });

    this.showLockedFeatures.set(showLocked);
    await this.logMaintenanceActivity(showLocked ? 'SHOW_LOCKED_ON' : 'SHOW_LOCKED_OFF', showLocked ? 'Bật hiển thị tính năng khóa toàn hệ thống' : 'Tắt hiển thị tính năng khóa toàn hệ thống');
    await this.loadConfig();
  }

  async postSystemUpdate(content: string, updateType: string, actionUrl: string): Promise<string> {
    const currentUser = this.auth.currentUser();
    if (!currentUser || !this.auth.hasPermission('system_manage')) {
      throw new Error('Bạn cần quyền quản lý cấu hình hệ thống để đăng thông báo.');
    }
    const normalizedContent = content.trim();
    if (!normalizedContent) throw new Error('Nội dung thông báo hệ thống không được để trống.');
    const normalizedActionUrl = actionUrl.trim();
    const safeActionUrl = normalizedActionUrl.startsWith('/') && !normalizedActionUrl.startsWith('//')
      ? normalizedActionUrl
      : '';

    const updateRef = doc(collection(this.fb.db, `artifacts/${this.fb.APP_ID}/system_updates`));
    const activityRef = this.activityEvents.createRef(updateRef.id);
    const batch = writeBatch(this.fb.db);
    batch.set(updateRef, {
      content: normalizedContent,
      type: updateType,
      actionUrl: safeActionUrl,
      timestamp: serverTimestamp()
    });
    const activityEvent = this.activityEvents.build({
      eventId: activityRef.id,
      action: 'POST_SYSTEM_UPDATE',
      details: normalizedContent,
      targetType: 'SYSTEM_UPDATE',
      targetId: updateRef.id,
      targetName: 'Thông báo hệ thống',
      actionUrl: safeActionUrl || '/settings/system',
      metadata: { updateType }
    });
    this.activityEvents.setInBatch(batch, activityRef, activityEvent);
    await batch.commit();

    if (this.notificationEventSyncV2()) {
      await this.dispatchActivityNotificationIfEnabled(activityRef.id);
    } else {
      await this.notificationInbox.notify({
        recipientUid: 'role:all',
        senderUid: currentUser.uid,
        senderName: currentUser.displayName || 'Quản trị viên',
        type: 'SYSTEM_UPDATE',
        level: 'info',
        title: 'Thông báo hệ thống',
        message: normalizedContent,
        actionUrl: safeActionUrl,
        groupId: activityRef.id,
        eventId: activityRef.id
      });
    }
    return updateRef.id;
  }

  async logMaintenanceActivity(action: string, details: string) {
    try {
      const event = this.activityEvents.build({
        action,
        details,
        printable: false
      });
      await this.activityEvents.write(event);
      if (action === 'MAINTENANCE_ON' || action === 'MAINTENANCE_OFF') {
        await this.dispatchActivityNotificationIfEnabled(event.eventId);
      }
    } catch (e) {
      console.warn("Failed to write maintenance audit log:", e);
    }
  }

  private async dispatchActivityNotificationIfEnabled(eventId: string): Promise<void> {
    if (!this.notificationEventSyncV2()) return;
    try {
      await this.notificationInbox.dispatchEvent(eventId);
    } catch (error) {
      console.warn('[StateService] Canonical notification dispatch failed:', error);
      this.toast.showEvent({
        message: 'Tác vụ đã hoàn thành nhưng chưa thể đồng bộ thông báo từ Activity event.',
        type: 'warning',
        dedupeKey: `notification-dispatch-error:${eventId}`
      });
    }
  }

  public getCurrentUserName(): string {
    const user = this.auth.currentUser();
    return user?.displayName || user?.email || user?.uid || 'Người dùng không xác định';
  }

  // Request approval and worksheet snapshots share the same business transaction.

  private getItemsToDeduct(calculatedItems: CalculatedItem[]) {
    const itemsToDeduct = new Map<string, number>();
    calculatedItems.forEach(item => {
      if (item.isComposite) {
        item.breakdown.forEach(sub => {
          const current = itemsToDeduct.get(sub.name) || 0;
          itemsToDeduct.set(sub.name, current + sub.totalNeed);
        });
      } else {
        const current = itemsToDeduct.get(item.name) || 0;
        itemsToDeduct.set(item.name, current + item.stockNeed);
      }
    });
    return Array.from(itemsToDeduct.entries()).map(([name, amount]) => ({ name, amount }));
  }

  private getRequestItemInventoryDeltas(items: readonly RequestItem[], multiplier: 1 | -1): Record<string, number> {
    const deltas: Record<string, number> = {};
    items.forEach(item => {
      deltas[item.name] = (deltas[item.name] || 0) + (item.amount * multiplier);
    });
    return deltas;
  }

  private mapToRequestItems(calculatedItems: CalculatedItem[], invMap: Record<string, InventoryItem>): RequestItem[] {
    const requestItems: RequestItem[] = [];
    calculatedItems.forEach(item => {
      if (item.isComposite) {
        item.breakdown.forEach(sub => {
          const displayName = invMap[sub.name]?.name || sub.name;
          requestItems.push({
            name: sub.name, displayName,
            amount: sub.totalNeed, displayAmount: sub.displayAmount,
            baseAmount: sub.baseAmount,
            unit: sub.unit, stockUnit: sub.stockUnit
          });
        });
      } else {
        const displayName = invMap[item.name]?.name || item.name;
        requestItems.push({
          name: item.name, displayName,
          amount: item.stockNeed, displayAmount: item.totalQty,
          baseAmount: item.baseAmount,
          unit: item.unit, stockUnit: item.stockUnit
        });
      }
    });
    return requestItems;
  }

  private getStatsDateForRequest(req: any, fallbackDate: Date): Date {
    const key = requestDay(req);
    return key ? dayStart(key) : fallbackDate;
  }

  private buildSopTraceability(sop: Sop): Pick<Request, 'sopVersion' | 'sopRef' | 'targetNames'> {
    return {
      sopVersion: sop.version || 1,
      sopRef: sop.ref || '',
      targetNames: Object.fromEntries((sop.targets || []).map(target => [
        getCanonicalId(target.name || target.id),
        target.name
      ]))
    };
  }

  private async getAvailableTargetGroupsForTraceability(): Promise<TargetGroup[]> {
    try {
      return await this.targetService.getAllGroups();
    } catch {
      // Scope classification can still safely snapshot SOP-all/manual without current groups.
      return [];
    }
  }

  private async buildTargetScopeTraceability(
    sop: Sop,
    formInputs: any,
    cachedAvailableGroups?: TargetGroup[]
  ) {
    const availableGroups = cachedAvailableGroups ?? await this.getAvailableTargetGroupsForTraceability();
    return sanitizeForFirebase(buildTargetScopeSnapshots({
      sampleTargetMap: formInputs.sampleTargetMap,
      fallbackTargetIds: formInputs.targetIds,
      sopId: sop.id,
      sopVersion: sop.version || 1,
      sopTargetSnapshot: this.buildSopTraceability(sop).targetNames,
      availableGroups,
      explicitGroupId: formInputs.explicitGroupId
    }));
  }

  private async buildLegacyTargetScopeTraceability(req: Request, currentSop?: Sop) {
    if (req.targetScopeSnapshots?.length) return req.targetScopeSnapshots;
    const availableGroups = await this.getAvailableTargetGroupsForTraceability();
    return sanitizeForFirebase(buildTargetScopeSnapshots({
      sampleTargetMap: req.sampleTargetMap,
      fallbackTargetIds: req.targetIds,
      sopId: req.sopId,
      sopVersion: req.sopVersion,
      sopTargetSnapshot: req.targetNames || (currentSop
        ? Object.fromEntries((currentSop.targets || []).map(target => [target.id, target.name]))
        : undefined),
      availableGroups
    }));
  }

  private estimateUtf8Bytes(value: unknown): number {
    const json = JSON.stringify(value) || '';
    return typeof TextEncoder === 'undefined'
      ? json.length
      : new TextEncoder().encode(json).byteLength;
  }

  private hasValidAnalysisDate(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const candidate = new Date(year, month - 1, day);
    return candidate.getFullYear() === year
      && candidate.getMonth() === month - 1
      && candidate.getDate() === day;
  }

  async submitRequest(sop: Sop, calculatedItems: CalculatedItem[], formInputs: any, invMap: Record<string, InventoryItem> = {}) {
    if (!this.hasValidAnalysisDate(formInputs.analysisDate)) {
      this.toast.show('Vui lòng chọn ngày kiểm nghiệm hợp lệ trước khi gửi yêu cầu.', 'error');
      return;
    }
    try {
      const requestItems = this.mapToRequestItems(calculatedItems, invMap);
      const targetScopeSnapshots = await this.buildTargetScopeTraceability(sop, formInputs);

      const reqData: any = {
        sopId: sop.id,
        sopName: sop.name,
        items: requestItems,
        status: 'pending',
        timestamp: serverTimestamp(),
        lastUpdated: serverTimestamp(),
        user: this.getCurrentUserName(),
        createdByUid: this.auth.currentUser()?.uid || '',
        inputs: formInputs,
        margin: formInputs.safetyMargin || 0,
        analysisDate: formInputs.analysisDate,
        ...this.buildSopTraceability(sop)
      };
      reqData.targetScopeSnapshots = targetScopeSnapshots;

      if (formInputs.sampleList) reqData.sampleList = formInputs.sampleList;
      if (formInputs.targetIds) reqData.targetIds = formInputs.targetIds;
      if (formInputs.sampleTargetMap) reqData.sampleTargetMap = formInputs.sampleTargetMap;
      if (formInputs.sampleDescriptionMap) reqData.sampleDescriptionMap = formInputs.sampleDescriptionMap;

      await addDoc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests'), sanitizeForFirebase(reqData));
      this.toast.show('Đã gửi yêu cầu duyệt!', 'success');
    } catch (e: any) {
      console.error('[StateService] Không thể gửi yêu cầu:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
    }
  }

  async directApproveWithWorksheet(
    sop: Sop,
    calculatedItems: CalculatedItem[],
    formInputs: any,
    invMap: Record<string, InventoryItem> = {},
    options: { showSuccessToast?: boolean } = {}
  ): Promise<DirectBatchPlanResult | null> {
    if (!this.auth.canApprove()) { this.toast.show('Bạn không có quyền duyệt!', 'error'); return null; }
    if (!this.hasValidAnalysisDate(formInputs.analysisDate)) {
      this.toast.show('Vui lòng chọn ngày kiểm nghiệm hợp lệ trước khi duyệt.', 'error');
      return null;
    }

    const itemsToDeduct = this.getItemsToDeduct(calculatedItems);
    const requestItems = this.mapToRequestItems(calculatedItems, invMap);

    const reqRef = doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests'));
    const printJobRef = doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'print_jobs'));

    const logId = `TRC-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const logRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'logs', logId);
    let dailyProjection: Request | null = null;

    try {
      const targetScopeSnapshots = await this.buildTargetScopeTraceability(sop, formInputs);
      await runTransaction(this.fb.db, async (transaction) => {
        const invRefs = itemsToDeduct.map(item => doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', item.name));
        const invSnaps = await Promise.all(invRefs.map(ref => transaction.get(ref)));

        for (let i = 0; i < itemsToDeduct.length; i++) {
          const item = itemsToDeduct[i];
          const invSnap = invSnaps[i];
          if (!invSnap.exists()) throw new Error(`Hóa chất "${item.name}" không tồn tại!`);
          const currentStock = invSnap.data()['stock'] || 0;
          if (currentStock < item.amount) throw new Error(`Kho không đủ "${item.name}". Tồn: ${currentStock}, Cần: ${item.amount}`);
        }

        for (let i = 0; i < itemsToDeduct.length; i++) {
          transaction.update(invRefs[i], { stock: increment(-itemsToDeduct[i].amount), lastUpdated: serverTimestamp() });
        }

        const reqData: any = {
          sopId: sop.id,
          currentPrintJobId: printJobRef.id,
          sopName: sop.name,
          items: requestItems,
          status: 'approved',
          timestamp: serverTimestamp(),
          lastUpdated: serverTimestamp(),
          approvedAt: serverTimestamp(),
          user: this.getCurrentUserName(),
          createdByUid: this.auth.currentUser()?.uid || '',
          inputs: formInputs,
          margin: formInputs.safetyMargin || 0,
          analysisDate: formInputs.analysisDate,
          ...this.buildSopTraceability(sop)
        };
        reqData.targetScopeSnapshots = targetScopeSnapshots;

        if (formInputs.sampleList) reqData.sampleList = formInputs.sampleList;
        if (formInputs.targetIds) reqData.targetIds = formInputs.targetIds;
        if (formInputs.sampleTargetMap) reqData.sampleTargetMap = formInputs.sampleTargetMap;
        if (formInputs.sampleDescriptionMap) reqData.sampleDescriptionMap = formInputs.sampleDescriptionMap;

        transaction.set(reqRef, sanitizeForFirebase(reqData));
        dailyProjection = {
          id: reqRef.id,
          ...reqData
        } as Request;

        const printData: PrintData = {
          traceLogId: logRef.id,
          sop,
          inputs: formInputs,
          margin: formInputs.safetyMargin || 0,
          items: calculatedItems,
          analysisDate: formInputs.analysisDate,
          requestId: reqRef.id
        };
        transaction.set(printJobRef, {
          ...sanitizeForFirebase(printData),
          createdAt: serverTimestamp(),
          lastUpdated: serverTimestamp(),
          createdBy: this.getCurrentUserName(),
          createdByUid: this.auth.currentUser()?.uid || ''
        });

        const activityEvent = this.activityEvents.build({
          eventId: logRef.id,
          action: 'DIRECT_APPROVE',
          details: `Duyệt trực tiếp SOP: ${sop.name}`,
          targetType: 'REQUEST',
          targetId: reqRef.id,
          targetName: sop.name,
          requestId: reqRef.id,
          printJobId: printJobRef.id,
          publicTraceable: true,
          metadata: { sopId: sop.id, analysisDate: formInputs.analysisDate },
          legacyFields: {
            inventoryDeltas: Object.fromEntries(
              itemsToDeduct.map(item => [item.name, -item.amount])
            ),
            sopBasicInfo: {
              name: sop.name,
              category: sop.category,
              ref: sop.ref
            }
          }
        });
        this.activityEvents.setInTransaction(transaction, logRef, activityEvent);
      });
      await this.dispatchActivityNotificationIfEnabled(logRef.id);
      if (dailyProjection) {
        await this.dailyChecklistMaterializer.materializeRequestBestEffort(
          dailyProjection,
          'directApproveWithWorksheet'
        );
      }
      if (options.showSuccessToast !== false) {
        this.toast.show(`Đã duyệt mẻ và lưu phiếu phân tích: "${sop.name}"`, 'success');
      }

      const { samples, qcs } = resolveRequestStatsCounts({ sampleList: formInputs?.sampleList, inputs: formInputs });
      void this.statsService.incrementStatsWithReconciliation(
        this.getStatsDateForRequest({ analysisDate: formInputs?.analysisDate }, new Date()),
        sop.id, sop.name, samples, 1, qcs, false,
        { requestId: reqRef.id, operation: 'direct-approve' }
      );

      return { requestId: reqRef.id, logId: logRef.id, printJobId: printJobRef.id };

    } catch (e: any) {
      console.error('[StateService] Không thể duyệt yêu cầu:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
      return null;
    }
  }

  async directApproveBatchPlan(
    planItems: DirectBatchPlanItem[],
    invMap: Record<string, InventoryItem> = {}
  ): Promise<DirectBatchPlanResult[] | null> {
    if (!this.auth.canRunBatch()) {
      this.toast.show('Bạn không có quyền lập và vận hành mẻ.', 'error');
      return null;
    }
    if (planItems.length === 0) {
      this.toast.show('Kế hoạch không có mẻ nào để duyệt.', 'error');
      return null;
    }
    if (planItems.some(item => !this.hasValidAnalysisDate(item.formInputs?.analysisDate))) {
      this.toast.show('Vui lòng chọn ngày kiểm nghiệm hợp lệ cho tất cả các mẻ.', 'error');
      return null;
    }

    const deductions = new Map<string, number>();
    const requestItemsByBatch: RequestItem[][] = [];
    for (const item of planItems) {
      const margin = Number(item.formInputs?.safetyMargin);
      const hasInvalidCalculatedItem = item.calculatedItems.some(calculated =>
        Boolean(calculated.validationError)
        || calculated.displayWarning?.includes('Khác ĐV')
        || (calculated.isComposite
          ? calculated.breakdown.some(sub =>
              !Number.isFinite(sub.totalNeed)
              || sub.totalNeed < 0
              || sub.displayWarning?.includes('Khác ĐV')
            )
          : !Number.isFinite(calculated.stockNeed) || calculated.stockNeed < 0)
      );
      if (
        hasInvalidCalculatedItem
        || !Number.isFinite(margin)
        || (margin !== -1 && (margin < 0 || margin > 100))
      ) {
        this.toast.show(`Mẻ “${item.sop.name}” có công thức, đơn vị hoặc hao hụt không hợp lệ.`, 'error');
        return null;
      }
      const batchDeductions = this.getItemsToDeduct(item.calculatedItems);
      if (batchDeductions.some(deduction => !Number.isFinite(deduction.amount) || deduction.amount < 0)) {
        this.toast.show(`Mẻ “${item.sop.name}” có lượng tiêu hao không hợp lệ.`, 'error');
        return null;
      }
      batchDeductions.forEach(deduction =>
        deductions.set(deduction.name, (deductions.get(deduction.name) || 0) + deduction.amount)
      );
      requestItemsByBatch.push(this.mapToRequestItems(item.calculatedItems, invMap));
    }

    const estimatedWrites = deductions.size + planItems.length * 3;
    if (estimatedWrites > 450) {
      this.toast.show('Kế hoạch quá lớn để duyệt trong một lần. Hãy chia thành các kế hoạch nhỏ hơn.', 'error');
      return null;
    }

    const planTimestamp = Date.now();
    try {
      // Target groups are immutable for this approval attempt; load them once
      // instead of once per physical batch created by SmartBatch.
      const availableTargetGroups = await this.getAvailableTargetGroupsForTraceability();
      const prepared = await Promise.all(planItems.map(async (item, index) => {
        const requestItems = requestItemsByBatch[index];
        const targetScopeSnapshots = await this.buildTargetScopeTraceability(
          item.sop,
          item.formInputs,
          availableTargetGroups
        );
        const requestRef = doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests'));
        const printJobRef = doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'print_jobs'));
        const logRef = doc(
          this.fb.db,
          'artifacts',
          this.fb.APP_ID,
          'logs',
          `TRC-${planTimestamp}-${index}-${Math.floor(Math.random() * 1000)}`
        );
        const reqData: any = {
          sopId: item.sop.id,
          currentPrintJobId: printJobRef.id,
          sopName: item.sop.name,
          items: requestItems,
          status: 'approved',
          timestamp: serverTimestamp(),
          lastUpdated: serverTimestamp(),
          approvedAt: serverTimestamp(),
          user: this.getCurrentUserName(),
          createdByUid: this.auth.currentUser()?.uid || '',
          inputs: item.formInputs,
          margin: item.formInputs.safetyMargin || 0,
          analysisDate: item.formInputs.analysisDate,
          targetScopeSnapshots,
          ...this.buildSopTraceability(item.sop)
        };
        if (item.formInputs.sampleList) reqData.sampleList = item.formInputs.sampleList;
        if (item.formInputs.targetIds) reqData.targetIds = item.formInputs.targetIds;
        if (item.formInputs.sampleTargetMap) reqData.sampleTargetMap = item.formInputs.sampleTargetMap;
        if (item.formInputs.sampleDescriptionMap) reqData.sampleDescriptionMap = item.formInputs.sampleDescriptionMap;

        const payloadBytes = this.estimateUtf8Bytes(sanitizeForFirebase(reqData));
        if (payloadBytes > this.MAX_DIRECT_REQUEST_PAYLOAD_BYTES) {
          throw new Error(
            `Request của SOP “${item.sop.name}” quá lớn (${Math.round(payloadBytes / 1024).toLocaleString('vi-VN')} KB). Hãy chia nhỏ nhóm mẫu trước khi duyệt.`
          );
        }

        return {
          ...item,
          requestItems,
          targetScopeSnapshots,
          reqData,
          requestRef,
          printJobRef,
          logRef
        };
      }));

      let dailyProjections: Request[] = [];
      await runTransaction(this.fb.db, async transaction => {
        dailyProjections = [];
        const deductionEntries = Array.from(deductions.entries());
        const inventoryRefs = deductionEntries.map(([name]) =>
          doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', name)
        );
        const inventorySnapshots = await Promise.all(inventoryRefs.map(ref => transaction.get(ref)));

        deductionEntries.forEach(([name, amount], index) => {
          const snapshot = inventorySnapshots[index];
          if (!snapshot.exists()) throw new Error(`Hóa chất "${name}" không tồn tại!`);
          const currentStock = Number(snapshot.data()['stock'] || 0);
          if (currentStock < amount) {
            throw new Error(`Kho không đủ "${name}". Tồn: ${currentStock}, Cần: ${amount}`);
          }
        });

        deductionEntries.forEach(([, amount], index) => {
          transaction.update(inventoryRefs[index], {
            stock: increment(-amount),
            lastUpdated: serverTimestamp()
          });
        });

        prepared.forEach(item => {
          const reqData = item.reqData;
          transaction.set(item.requestRef, sanitizeForFirebase(reqData));
          dailyProjections.push({ id: item.requestRef.id, ...reqData } as Request);

          const printData: PrintData = {
            traceLogId: item.logRef.id,
            sop: item.sop,
            inputs: item.formInputs,
            margin: item.formInputs.safetyMargin || 0,
            items: item.calculatedItems,
            analysisDate: item.formInputs.analysisDate,
            requestId: item.requestRef.id
          };
          transaction.set(item.printJobRef, {
            ...sanitizeForFirebase(printData),
            createdAt: serverTimestamp(),
            lastUpdated: serverTimestamp(),
            createdBy: this.getCurrentUserName(),
            createdByUid: this.auth.currentUser()?.uid || ''
          });

          const activityEvent = this.activityEvents.build({
            eventId: item.logRef.id,
            action: 'DIRECT_APPROVE_PLAN',
            details: `Duyệt kế hoạch SmartBatch, SOP: ${item.sop.name}`,
            targetType: 'REQUEST',
            targetId: item.requestRef.id,
            targetName: item.sop.name,
            requestId: item.requestRef.id,
            printJobId: item.printJobRef.id,
            publicTraceable: true,
            metadata: {
              sopId: item.sop.id,
              analysisDate: item.formInputs.analysisDate,
              planId: `PLAN-${planTimestamp}`
            },
            legacyFields: {
              planId: `PLAN-${planTimestamp}`,
              inventoryDeltas: Object.fromEntries(
                this.getItemsToDeduct(item.calculatedItems).map(deduction => [deduction.name, -deduction.amount])
              ),
              sopBasicInfo: {
                name: item.sop.name,
                category: item.sop.category,
                ref: item.sop.ref
              }
            }
          });
          this.activityEvents.setInTransaction(transaction, item.logRef, activityEvent);
        });
      });
      await this.dailyChecklistMaterializer.materializeRequestsBestEffort(
        dailyProjections,
        'directApproveBatchPlan'
      );

      prepared.forEach(item => {
        const { samples, qcs } = resolveRequestStatsCounts({ sampleList: item.formInputs?.sampleList, inputs: item.formInputs });
        void this.statsService.incrementStatsWithReconciliation(
          this.getStatsDateForRequest({ analysisDate: item.formInputs?.analysisDate }, new Date()),
          item.sop.id, item.sop.name, samples, 1, qcs, false,
          { requestId: item.requestRef.id, operation: 'direct-batch-approve' }
        );
      });

      return prepared.map(item => ({
        requestId: item.requestRef.id,
        printJobId: item.printJobRef.id,
        logId: item.logRef.id
      }));
    } catch (e: any) {
      console.error('[StateService] Không thể duyệt kế hoạch phân tích:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
      return null;
    }
  }

  async sopForBatch(req: Pick<Request, 'sopId' | 'sopVersion'>): Promise<Sop | undefined> {
    const scope = this.auth.getRequestScope();
    const current = this.sops().find(sop => sop.id === req.sopId);
    const result = await resolveBatchSop(this.fb.db, this.fb.APP_ID, req.sopId, req.sopVersion, current);
    if (scope !== this.auth.getRequestScope()) throw new Error('SCOPE_CHANGED');
    return result;
  }

  async approveRequest(req: Request): Promise<{ requestId: string; printJobId?: string; logId: string } | undefined> {
    if (!this.auth.canApprove()) return;
    if (!this.hasValidAnalysisDate(req.analysisDate)) {
      this.toast.show('Yêu cầu chưa có ngày kiểm nghiệm hợp lệ. Hãy bổ sung trước khi duyệt.', 'error');
      return;
    }
    if (!await this.confirmationService.confirm('Xác nhận duyệt và trừ kho?')) return;
    try {
      const scope = this.auth.getRequestScope();
      const currentSop = await this.sopForBatch(req);
      if (scope !== this.auth.getRequestScope() || !this.auth.canApprove()) return;
      const printJobRef = currentSop && req.inputs
        ? doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'print_jobs')) : null;
      const activityRef = this.activityEvents.createRef(`TRC-${Date.now()}-${Math.floor(Math.random() * 1000)}`);
      const targetScopeSnapshots = await this.buildLegacyTargetScopeTraceability(req, currentSop);
      const approvedProjection: Request = {
        ...req,
        status: 'approved',
        analysisDate: req.analysisDate,
        inputs: { ...(req.inputs || {}), analysisDate: req.analysisDate },
        approvedAt: serverTimestamp(),
        currentPrintJobId: printJobRef?.id,
        targetScopeSnapshots,
        ...(currentSop ? {
          sopVersion: req.sopVersion ?? currentSop.version ?? 1,
          sopRef: req.sopRef ?? currentSop.ref ?? '',
          targetNames: req.targetNames ?? this.buildSopTraceability(currentSop).targetNames
        } : {})
      };
      const captureEnabled = this.qcSpikeArchiveFlags?.captureEnabled?.() === true;
      const captureMutationId = captureEnabled ? createMutationId('approve') : '';
      const captureAt = captureEnabled ? new Date().toISOString() : '';
      const captureUid = this.auth.currentUser()?.uid || '';
      await runTransaction(this.fb.db, async (transaction) => {
        const freshRequest = await transaction.get(doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', req.id));
        if (!freshRequest.exists() || freshRequest.data()['status'] !== 'pending'
          || timestampToMillis(freshRequest.data()['lastUpdated']) !== timestampToMillis(req.lastUpdated)) {
          throw new Error('Yêu cầu đã thay đổi trạng thái. Vui lòng tải lại danh sách.');
        }
        const invRefs = req.items.map(item => doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', item.name));
        const invSnaps = await Promise.all(invRefs.map(ref => transaction.get(ref)));
        const approveUpdate: Record<string, unknown> = {
          status: 'approved',
          analysisDate: req.analysisDate,
          inputs: { ...(req.inputs || {}), analysisDate: req.analysisDate },
          approvedAt: serverTimestamp(),
          currentPrintJobId: printJobRef?.id ?? deleteField(),
          lastUpdated: serverTimestamp(),
          targetScopeSnapshots,
          ...(currentSop ? {
            sopVersion: req.sopVersion ?? currentSop.version ?? 1,
            sopRef: req.sopRef ?? currentSop.ref ?? '',
            targetNames: req.targetNames ?? this.buildSopTraceability(currentSop).targetNames
          } : {})
        };
        const stagedCapture = captureEnabled ? await (async () => {
          const detailSnap = await transaction.get(doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', req.id));
          const before = pairFromTransactionSnapshots(req.id, freshRequest, detailSnap);
          const afterMeta = applyDocMutation(freshRequest.data(), approveUpdate, 'update');
          const after = pairFromVerifiedData(req.id, afterMeta, detailSnap.exists() ? detailSnap.data() : null);
          return prepareQcSpikeCaptureInTransaction(this.fb.db, transaction, {
            appId: this.fb.APP_ID,
            actorUid: captureUid,
            mutationId: captureMutationId,
            capturedAt: captureAt,
            changes: [{ requestId: req.id, before, after }],
          });
        })() : [];

        for (let i = 0; i < req.items.length; i++) {
          const item = req.items[i];
          const invSnap = invSnaps[i];
          if (!invSnap.exists()) throw new Error(`Hóa chất "${item.name}" không tồn tại!`);
          const currentStock = invSnap.data()['stock'] || 0;
          if (currentStock < item.amount) throw new Error(`Kho không đủ "${item.name}". Hiện có: ${currentStock}, Cần: ${item.amount}`);
        }
        for (let i = 0; i < req.items.length; i++) {
          transaction.update(invRefs[i], { stock: increment(-req.items[i].amount), lastUpdated: serverTimestamp() });
        }

        const reqRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', req.id);
        transaction.update(reqRef, approveUpdate);
        applyQcSpikeCaptureInTransaction(this.fb.db, transaction, this.fb.APP_ID, stagedCapture);
        const sop = currentSop;

        if (sop && req.inputs && printJobRef) {
          const calcService = this.injector.get(CalculatorService);

          const calculatedItems = calcService.calculateSopNeeds(
            sop,
            req.inputs,
            req.margin || 0,
            this.inventoryMap(),
            {},
            this.safetyConfig()
          );

          calculatedItems.forEach(ci => {
            const ri = req.items.find(r => r.name === ci.name);
            if (ri && ri.displayName) ci.displayName = ri.displayName;

            if (ci.isComposite) {
              ci.breakdown.forEach(sub => {
                const riSub = req.items.find(r => r.name === sub.name);
                if (riSub && riSub.displayName) sub.displayName = riSub.displayName;
              });
            }
          });

          const extendedInputs = { ...req.inputs, analysisDate: req.analysisDate };
          if (req.sampleList) extendedInputs.sampleList = req.sampleList;
          if (req.targetIds) extendedInputs.targetIds = req.targetIds;
          if (req.sampleTargetMap) extendedInputs.sampleTargetMap = req.sampleTargetMap;
          if (req.sampleDescriptionMap) extendedInputs.sampleDescriptionMap = req.sampleDescriptionMap;

          const printData: PrintData = {
            traceLogId: activityRef.id,
            sop,
            inputs: extendedInputs,
            margin: req.margin || 0,
            items: calculatedItems,
            analysisDate: req.analysisDate,
            requestId: req.id
          };
          transaction.set(printJobRef, {
            ...sanitizeForFirebase(printData),
            createdAt: serverTimestamp(),
            lastUpdated: serverTimestamp(),
            createdBy: this.getCurrentUserName(),
            createdByUid: this.auth.currentUser()?.uid || ''
          });

          const activityEvent = this.activityEvents.build({
            eventId: activityRef.id,
            action: 'APPROVE_REQUEST',
            details: `Duyệt yêu cầu: ${req.sopName}`,
            targetType: 'REQUEST',
            targetId: req.id,
            targetName: req.sopName,
            requestId: req.id,
            printJobId: printJobRef.id,
            publicTraceable: true,
            metadata: { sopId: req.sopId, analysisDate: req.analysisDate },
            legacyFields: {
              inventoryDeltas: this.getRequestItemInventoryDeltas(req.items, -1),
              sopBasicInfo: {
                name: sop.name,
                category: sop.category,
                ref: sop.ref
              }
            }
          });
          this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
        } else {
          const activityEvent = this.activityEvents.build({
            eventId: activityRef.id,
            action: 'APPROVE_REQUEST',
            details: `Duyệt yêu cầu: ${req.sopName}`,
            targetType: 'REQUEST',
            targetId: req.id,
            targetName: req.sopName,
            requestId: req.id,
            printable: false,
            publicTraceable: true,
            metadata: { sopId: req.sopId, analysisDate: req.analysisDate }
          });
          this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
        }
      });
      await this.dispatchActivityNotificationIfEnabled(activityRef.id);
      await this.dailyChecklistMaterializer.materializeRequestBestEffort(
        approvedProjection,
        'approveRequest'
      );

      const { samples, qcs } = resolveRequestStatsCounts(req);
      void this.statsService.incrementStatsWithReconciliation(
        this.getStatsDateForRequest(req, new Date()), req.sopId, req.sopName, samples, 1, qcs, false,
        { requestId: req.id, operation: 'approve-request' }
      );

      this.toast.show(`Duyệt thành công yêu cầu "${req.sopName}"`, 'success');
      return { requestId: req.id, printJobId: printJobRef?.id, logId: activityRef.id };
    } catch (e: any) {
      if (e?.message === 'SOP_VERSION_UNRESOLVED') {
        this.toast.show('Không xác định được duy nhất phiên bản SOP của mẻ. Hãy kiểm tra lịch sử SOP.', 'error');
        return;
      }
      console.error('[StateService] Không thể duyệt yêu cầu:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
      return undefined;
    }
  }

  async revokeApproval(req: Request, targetStatus: 'pending' | 'rejected' = 'pending') {
    if (!this.auth.canApprove()) return;
    const activityRef = this.activityEvents.createRef();

    try {
      const captureEnabled = this.qcSpikeArchiveFlags?.captureEnabled?.() === true;
      const captureMutationId = captureEnabled ? createMutationId('revoke') : '';
      const captureAt = captureEnabled ? new Date().toISOString() : '';
      const captureUid = this.auth.currentUser()?.uid || '';
      await runTransaction(this.fb.db, async (transaction) => {
        const invRefs: DocumentReference[] = []; const existingItems: RequestItem[] = [];
        const readPromises = req.items.map(item => { const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', item.name); return transaction.get(ref); });
        const publicTraceabilityRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'public_traceability', req.id);
        const reqRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', req.id);
        const detailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', req.id);
        const [invSnaps, publicTraceabilitySnap, freshReqSnap, freshDetailSnap] = await Promise.all([
          Promise.all(readPromises),
          transaction.get(publicTraceabilityRef),
          captureEnabled ? transaction.get(reqRef) : Promise.resolve(null),
          captureEnabled ? transaction.get(detailRef) : Promise.resolve(null),
        ]);
        const updates: any = {
          status: targetStatus,
          currentPrintJobId: deleteField(),
          approvedAt: deleteField(),
          lastUpdated: serverTimestamp()
        };
        if (targetStatus === 'rejected') {
          updates.rejectedAt = serverTimestamp();
        }
        const stagedCapture = captureEnabled && freshReqSnap?.exists()
          ? await prepareQcSpikeCaptureInTransaction(this.fb.db, transaction, {
              appId: this.fb.APP_ID,
              actorUid: captureUid,
              mutationId: captureMutationId,
              capturedAt: captureAt,
              changes: [{
                requestId: req.id,
                before: pairFromTransactionSnapshots(req.id, freshReqSnap, freshDetailSnap),
                after: pairFromVerifiedData(
                  req.id,
                  applyDocMutation(freshReqSnap.data(), updates, 'update'),
                  freshDetailSnap?.exists() ? freshDetailSnap.data() : null,
                ),
              }],
            })
          : [];
        for (let i = 0; i < invSnaps.length; i++) { if (invSnaps[i].exists()) { invRefs.push(invSnaps[i].ref); existingItems.push(req.items[i]); } }
        for (let i = 0; i < existingItems.length; i++) { transaction.update(invRefs[i], { stock: increment(existingItems[i].amount), lastUpdated: serverTimestamp() }); }

        transaction.update(reqRef, updates);
        applyQcSpikeCaptureInTransaction(this.fb.db, transaction, this.fb.APP_ID, stagedCapture);
        const actionText = targetStatus === 'rejected' ? 'Hủy & từ chối trực tiếp' : 'Hoàn tác';
        const activityEvent = this.activityEvents.build({
          eventId: activityRef.id,
          action: targetStatus === 'rejected' ? 'REVOKE_AND_REJECT' : 'REVOKE_APPROVE',
          details: `${actionText}: ${req.sopName}`,
          targetType: 'REQUEST',
          targetId: req.id,
          targetName: req.sopName,
          requestId: req.id,
          printable: false,
          metadata: { sopId: req.sopId, newStatus: targetStatus },
          legacyFields: {
            inventoryDeltas: this.getRequestItemInventoryDeltas(req.items, 1)
          }
        });
        this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
        if (publicTraceabilitySnap.exists()) {
          this.activityEvents.updatePublicTraceabilityStatusInTransaction(transaction, req.id, targetStatus);
        }
      });
      await this.dispatchActivityNotificationIfEnabled(activityRef.id);
      await this.dailyChecklistMaterializer.deleteEntryBestEffort(
        req.analysisDate,
        req.id,
        'revokeApproval'
      );

      const { samples, qcs } = resolveRequestStatsCounts(req);
      const reqDate = this.getStatsDateForRequest(req, new Date());
      void this.statsService.incrementStatsWithReconciliation(
        reqDate, req.sopId, req.sopName, samples, 1, qcs, true,
        { requestId: req.id, operation: 'revoke-approval' }
      );

      this.toast.show(targetStatus === 'rejected' ? 'Đã hủy và từ chối yêu cầu thành công!' : 'Đã hoàn tác yêu cầu thành công!', 'success');
    } catch (e: any) {
      console.error('[StateService] Không thể cập nhật trạng thái yêu cầu:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
    }
  }

  async updateApprovedRequest(req: Request, sop: Sop, calculatedItems: CalculatedItem[], formInputs: any, invMap: Record<string, InventoryItem> = {}) {
    if (!this.auth.canApprove()) return;
    if (!canEditWorksheet(req, this.auth.currentUser()?.email)) {
      this.toast.show('Chỉ sửa thông số mẻ đã duyệt, chưa có kết quả và không bị khóa bởi người khác.', 'warning');
      return false;
    }
    if (sop.id !== req.sopId) {
      this.toast.show('Đổi SOP của phiếu đã duyệt phải thực hiện bằng nghiệp vụ “Chuyển SOP”.', 'warning');
      return false;
    }
    if (!this.hasValidAnalysisDate(formInputs.analysisDate)) {
      this.toast.show('Vui lòng chọn ngày kiểm nghiệm hợp lệ trước khi cập nhật.', 'error');
      return false;
    }
    if (!await this.confirmationService.confirm('Xác nhận lưu thay đổi và cập nhật kho?')) return;

    try {
      const oldItems = req.items;
      const newItems = this.mapToRequestItems(calculatedItems, invMap);
      const targetScopeSnapshots = await this.buildTargetScopeTraceability(sop, formInputs);
      const printJobRef = doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'print_jobs'));
      const editDiff = this.buildRequestEditDiff(req, formInputs, newItems);
      const updatedProjection: Request = {
        ...req,
        currentPrintJobId: printJobRef.id,
        items: newItems,
        inputs: formInputs,
        margin: formInputs.safetyMargin || 0,
        analysisDate: formInputs.analysisDate,
        sampleList: formInputs.sampleList || [],
        targetIds: formInputs.targetIds || [],
        sampleTargetMap: formInputs.sampleTargetMap || {},
        sampleDescriptionMap: formInputs.sampleDescriptionMap,
        targetScopeSnapshots,
        ...this.buildSopTraceability(sop)
      };

      // Calculate inventory diff
      const inventoryDiff: Record<string, number> = {};

      // Add back old items (positive diff)
      oldItems.forEach(item => {
        inventoryDiff[item.name] = (inventoryDiff[item.name] || 0) + item.amount;
      });

      // Subtract new items (negative diff)
      const itemsToDeduct = this.getItemsToDeduct(calculatedItems);
      itemsToDeduct.forEach(item => {
        inventoryDiff[item.name] = (inventoryDiff[item.name] || 0) - item.amount;
      });

      // Round to avoid floating point issues
      Object.keys(inventoryDiff).forEach(key => {
        inventoryDiff[key] = Math.round(inventoryDiff[key] * 1000000) / 1000000;
      });

      const captureEnabled = this.qcSpikeArchiveFlags?.captureEnabled?.() === true;
      const captureMutationId = captureEnabled ? createMutationId('update-req') : '';
      const captureAt = captureEnabled ? new Date().toISOString() : '';
      const captureUid = this.auth.currentUser()?.uid || '';
      await runTransaction(this.fb.db, async (transaction) => {
        const freshRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', req.id);
        const freshSnap = await transaction.get(freshRef);
        const detailsSnap = await transaction.get(doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', req.id));
        if (!freshSnap.exists() || detailsSnap.exists()
          || !canEditWorksheet({ id: req.id, ...freshSnap.data() } as Request, this.auth.currentUser()?.email)
          || (freshSnap.data()['currentPrintJobId'] || '') !== (req.currentPrintJobId || '')
          || timestampToMillis(freshSnap.data()['lastUpdated']) !== timestampToMillis(req.lastUpdated)) {
          throw new Error('Mẻ đã thay đổi hoặc đã bắt đầu nhập kết quả. Vui lòng mở lại hồ sơ.');
        }
        // 1. Check inventory for negative diffs
        const invRefs: Record<string, DocumentReference> = {};
        const invSnaps: Record<string, any> = {};

        for (const itemName of Object.keys(inventoryDiff)) {
          const ref = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', itemName);
          invRefs[itemName] = ref;
          invSnaps[itemName] = await transaction.get(ref);

          if (inventoryDiff[itemName] < 0) {
            if (!invSnaps[itemName].exists()) throw new Error(`Hóa chất "${itemName}" không tồn tại!`);
            const currentStock = invSnaps[itemName].data()['stock'] || 0;
            if (currentStock < Math.abs(inventoryDiff[itemName])) {
              throw new Error(`Kho không đủ "${itemName}" để cập nhật. Hiện có: ${currentStock}, Cần thêm: ${Math.abs(inventoryDiff[itemName])}`);
            }
          }
        }

        const reqData: any = {
          items: newItems,
          currentPrintJobId: printJobRef.id,
          inputs: formInputs,
          margin: formInputs.safetyMargin || 0,
          analysisDate: formInputs.analysisDate || null,
          updatedAt: serverTimestamp(),
          lastUpdated: serverTimestamp(),
          ...this.buildSopTraceability(sop)
        };
        reqData.targetScopeSnapshots = targetScopeSnapshots;
        if (formInputs.sampleList) reqData.sampleList = formInputs.sampleList;
        else reqData.sampleList = deleteField();

        if (formInputs.targetIds) reqData.targetIds = formInputs.targetIds;
        else reqData.targetIds = deleteField();

        if (formInputs.sampleTargetMap) reqData.sampleTargetMap = formInputs.sampleTargetMap;
        else reqData.sampleTargetMap = deleteField();

        if (formInputs.sampleDescriptionMap) reqData.sampleDescriptionMap = formInputs.sampleDescriptionMap;
        else if ('sampleDescriptionMap' in formInputs) reqData.sampleDescriptionMap = deleteField();

        const sanitizedReqData = sanitizeForFirebase(reqData);
        const stagedCapture = captureEnabled
          ? await prepareQcSpikeCaptureInTransaction(this.fb.db, transaction, {
              appId: this.fb.APP_ID,
              actorUid: captureUid,
              mutationId: captureMutationId,
              capturedAt: captureAt,
              changes: [{
                requestId: req.id,
                before: pairFromTransactionSnapshots(req.id, freshSnap, detailsSnap),
                after: pairFromVerifiedData(
                  req.id,
                  applyDocMutation(freshSnap.data(), sanitizedReqData, 'update'),
                  null,
                ),
              }],
            })
          : [];

        // 2. Update inventory
        for (const itemName of Object.keys(inventoryDiff)) {
          if (inventoryDiff[itemName] !== 0) {
            transaction.set(invRefs[itemName], { stock: increment(inventoryDiff[itemName]), lastUpdated: serverTimestamp() }, { merge: true });
          }
        }

        // 3. Update request document
        const reqRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', req.id);
        const beforeDay = requestDay(freshSnap.data());
        const afterDay = requestDay({ ...freshSnap.data(), analysisDate: formInputs.analysisDate });
        if (beforeDay !== afterDay) {
          for (const statsDate of [beforeDay, afterDay]) {
            if (!statsDate) continue;
            transaction.set(doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'stats_reconciliation')), {
              statsDate, status:'pending', requestId:req.id, operation:'edit-approved-date',
              createdAt:serverTimestamp(), createdByUid:captureUid
            });
          }
        }
        transaction.update(reqRef, sanitizedReqData);
        applyQcSpikeCaptureInTransaction(this.fb.db, transaction, this.fb.APP_ID, stagedCapture);

        // 4. Create a new log and print job for the update
        const logId = `TRC-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const logRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'logs', logId);

        const printData: PrintData = {
          traceLogId: logRef.id,
          sop,
          inputs: formInputs,
          margin: formInputs.safetyMargin || 0,
          items: calculatedItems,
          analysisDate: formInputs.analysisDate,
          requestId: req.id
        };
        transaction.set(printJobRef, {
          ...sanitizeForFirebase(printData),
          createdAt: serverTimestamp(),
          lastUpdated: serverTimestamp(),
          createdBy: this.getCurrentUserName(),
          createdByUid: this.auth.currentUser()?.uid || ''
        });

        const activityEvent = this.activityEvents.build({
          eventId: logRef.id,
          action: 'EDIT_REQUEST',
          details: `Chỉnh sửa phiếu: ${req.sopName}`,
          targetType: 'REQUEST',
          targetId: req.id,
          targetName: req.sopName,
          requestId: req.id,
          printJobId: printJobRef.id,
          publicTraceable: true,
          metadata: { sopId: req.sopId, analysisDate: formInputs.analysisDate },
          legacyFields: {
            diff: editDiff,
            inventoryDeltas: inventoryDiff,
            previousPrintJobId: req.currentPrintJobId || null,
            sopBasicInfo: {
              name: sop.name,
              category: sop.category,
              ref: sop.ref
            }
          }
        });
        this.activityEvents.setInTransaction(transaction, logRef, activityEvent);
      });
      await this.dailyChecklistMaterializer.syncRequestBestEffort(
        updatedProjection,
        req.analysisDate,
        'updateApprovedRequest'
      );

      const { samples: oldSamples, qcs: oldQcs } = resolveRequestStatsCounts(req);
      const { samples: newSamples, qcs: newQcs } = resolveRequestStatsCounts({
        sampleList: formInputs.sampleList,
        inputs: formInputs
      });

      const oldStatsDate = this.getStatsDateForRequest(req, new Date());
      const newStatsDate = this.getStatsDateForRequest({ ...req, analysisDate: formInputs.analysisDate }, new Date());
      if (statsDay(oldStatsDate) !== statsDay(newStatsDate)) {
        void this.statsService.reconcilePendingStats().catch(error => console.warn('Stats reconciliation pending', error));
      } else {
        const sampleDelta = newSamples - oldSamples;
        const qcDelta = newQcs - oldQcs;
        if (sampleDelta !== 0) {
          void this.statsService.incrementStatsWithReconciliation(oldStatsDate, sop.id, sop.name, Math.abs(sampleDelta), 0, 0, sampleDelta < 0, { requestId: req.id, operation: 'edit-approved-sample-delta' });
        }
        if (qcDelta !== 0) {
          void this.statsService.incrementStatsWithReconciliation(oldStatsDate, sop.id, sop.name, 0, 0, Math.abs(qcDelta), qcDelta < 0, { requestId: req.id, operation: 'edit-approved-qc-delta' });
        }
      }

      this.toast.show('Đã cập nhật phiếu thành công.', 'success');
      return { requestId: req.id, printJobId: printJobRef.id };
    } catch (e: any) {
      console.error('[StateService] Không thể cập nhật phiếu:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
      return false;
    }
  }

  private buildRequestEditDiff(req: Request, formInputs: any, newItems: RequestItem[]) {
    const diff: { field: string; oldValue: any; newValue: any }[] = [];
    const add = (field: string, oldValue: any, newValue: any) => {
      if (JSON.stringify(oldValue ?? null) !== JSON.stringify(newValue ?? null)) {
        diff.push({ field, oldValue: oldValue ?? null, newValue: newValue ?? null });
      }
    };

    add('analysisDate', req.analysisDate, formInputs.analysisDate);
    add('sampleList', req.sampleList || [], formInputs.sampleList || []);
    add('targetIds', [...(req.targetIds || [])].sort(), [...(formInputs.targetIds || [])].sort());
    add('sampleTargetMap', req.sampleTargetMap || {}, formInputs.sampleTargetMap || {});
    add('sampleDescriptionMap', req.sampleDescriptionMap || req.inputs?.sampleDescriptionMap || {}, formInputs.sampleDescriptionMap || {});
    add('margin', req.margin ?? req.inputs?.safetyMargin, formInputs.safetyMargin);

    const ignoredInputKeys = new Set(['analysisDate', 'safetyMargin', 'sampleList', 'targetIds', 'sampleTargetMap', 'sampleDescriptionMap', 'explicitGroupId']);
    const oldInputs = req.inputs || {};
    const inputKeys = new Set([...Object.keys(oldInputs), ...Object.keys(formInputs || {})]);
    inputKeys.forEach(key => {
      if (!ignoredInputKeys.has(key)) add(`input.${key}`, oldInputs[key], formInputs[key]);
    });

    const summarizeItems = (items: RequestItem[]) => Object.fromEntries(
      [...items].sort((a, b) => a.name.localeCompare(b.name)).map(item => [
        item.name,
        {
          amount: Math.round(Number(item.amount || 0) * 1000000) / 1000000,
          unit: item.stockUnit || item.unit || ''
        }
      ])
    );
    add('inventoryItems', summarizeItems(req.items || []), summarizeItems(newItems || []));

    return diff;
  }

  async rejectRequest(req: Request) {
    if (!this.auth.canApprove()) return;
    if (!await this.confirmationService.confirm({ message: 'Từ chối yêu cầu này?', confirmText: 'Từ chối', isDangerous: true, })) return;
    try {
      const reqRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', req.id);
      const rejectPatch = { status: 'rejected', rejectedAt: serverTimestamp(), lastUpdated: serverTimestamp() };
      if (this.qcSpikeArchiveFlags?.captureEnabled?.() === true) {
        const mutationId = createMutationId('reject');
        const capturedAt = new Date().toISOString();
        const actorUid = this.auth.currentUser()?.uid || '';
        await runTransaction(this.fb.db, async transaction => {
          const detailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', req.id);
          const [metaSnap, detailSnap] = await Promise.all([transaction.get(reqRef), transaction.get(detailRef)]);
          if (!metaSnap.exists()) return;
          const staged = await prepareQcSpikeCaptureInTransaction(this.fb.db, transaction, {
            appId: this.fb.APP_ID,
            actorUid,
            mutationId,
            capturedAt,
            changes: [{
              requestId: req.id,
              before: pairFromTransactionSnapshots(req.id, metaSnap, detailSnap),
              after: pairFromVerifiedData(
                req.id,
                applyDocMutation(metaSnap.data(), rejectPatch, 'update'),
                detailSnap.exists() ? detailSnap.data() : null,
              ),
            }],
          });
          transaction.update(reqRef, rejectPatch);
          applyQcSpikeCaptureInTransaction(this.fb.db, transaction, this.fb.APP_ID, staged);
        });
      } else {
        await updateDoc(reqRef, rejectPatch);
      }
      await this.dailyChecklistMaterializer.deleteEntryBestEffort(
        req.analysisDate,
        req.id,
        'rejectRequest'
      );
      this.toast.show('Đã từ chối', 'info');
    } catch (e) { this.toast.show('Lỗi xử lý', 'error'); }
  }

}
