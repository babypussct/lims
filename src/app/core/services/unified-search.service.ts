import { Injectable, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { QrGlobalService } from './qr-global.service';
import { StateService } from './state.service';
import { StandardService } from '../../features/standards/standard.service';
import { ReferenceStandard } from '../models/standard.model';
import {
  NavigationAccessContext,
  ROUTE_ICONS,
  ROUTE_TITLES,
  canAccessRouteSegment,
  normalizeVietnameseSearchText
} from '../layout/navigation.config';
import { getTraceabilitySearchCandidate } from '../../shared/utils/traceability-lookup';
import { isLikelyStandardCodeToken, matchesOperationalStandardQuery } from '../../shared/utils/standard-query';

export type StandardsSearchState = 'idle' | 'loading' | 'ready' | 'error';
export type UnifiedSearchScope = 'all' | 'standards';

export interface UnifiedSearchItem {
  id: string;
  name: string;
  icon: string;
  path?: string;
  action?: () => void;
  category: string;
  keywords?: string;
}

const UNIFIED_STANDARDS_SCOPE_DEBOUNCE_MS = 300;
const UNIFIED_FALLBACK_STANDARDS_DEBOUNCE_MS = 350;
const UNIFIED_STANDARDS_QUERY_LIMIT = 8;

@Injectable({ providedIn: 'root' })
export class UnifiedSearchService implements OnDestroy {
  private readonly state = inject(StateService);
  private readonly auth = inject(AuthService);
  private readonly qrService = inject(QrGlobalService);
  private readonly stdService = inject(StandardService);
  private readonly router = inject(Router);

  readonly paletteOpen = signal(false);
  readonly searchQuery = signal('');
  readonly searchScope = signal<UnifiedSearchScope>('all');
  readonly activeIndex = signal(0);
  readonly standardsSearchState = signal<StandardsSearchState>('idle');
  private readonly remoteStandards = signal<ReferenceStandard[]>([]);
  private readonly lastRemoteStandardsQuery = signal('');

  private activeUid: string | null = null;
  private activeScopeKey: string | null = null;
  private standardsLoadGeneration = 0;
  private standardsDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  readonly accessContext = computed<NavigationAccessContext>(() => ({
    isAdmin: this.state.isAdmin(),
    isStandardAuditMode: this.auth.isStandardAuditMode(),
    isStandardsAccount: this.auth.isStandardsAccount(),
    hasPermission: (permission: string) => this.auth.hasPermission(permission)
  }));

  /**
   * Warm local standards source synced directly with StandardCacheService (via cacheVersion)
   * merged with any bounded on-demand search results for the active query.
   */
  private readonly liveStandards = computed<ReferenceStandard[]>(() => {
    this.stdService.cacheVersion();
    if (!this.canAccessRoute('standards')) return [];

    const mem = this.stdService.getCompleteCatalogueFromMemory();
    if (mem) return mem;

    const cached = this.stdService.getAllStandardsFromCache();
    const stateStandards = this.state.standards();
    const remote = this.remoteStandards();

    if (cached.length === 0 && stateStandards.length === 0 && remote.length === 0) {
      return [];
    }

    const byId = new Map<string, ReferenceStandard>();
    for (const std of [...remote, ...cached, ...stateStandards]) {
      if (std?.id && std._isDeleted !== true && std.status !== 'DELETED' && !byId.has(std.id)) {
        byId.set(std.id, std);
      }
    }
    return [...byId.values()];
  });

  constructor() {
    // Shared-device & permission-change safety: reset search state on user OR scope/permission change.
    effect(() => {
      const uid = this.auth.currentUser()?.uid || null;
      const canStd = this.canAccessRoute('standards');
      const scopeKey = `${uid || ''}|${this.auth.getDeltaCacheScope() || ''}|${canStd}`;

      if (uid !== this.activeUid) {
        this.activeUid = uid;
        this.clearPendingStandardsSearch();
        this.paletteOpen.set(false);
        this.searchQuery.set('');
        this.searchScope.set('all');
        this.activeIndex.set(0);
        this.remoteStandards.set([]);
        this.lastRemoteStandardsQuery.set('');
      }

      if (scopeKey !== this.activeScopeKey) {
        this.activeScopeKey = scopeKey;
        this.clearPendingStandardsSearch();
        this.standardsLoadGeneration++;
        this.remoteStandards.set([]);
        this.lastRemoteStandardsQuery.set('');
        if (!canStd && this.searchScope() === 'standards') {
          this.searchScope.set('all');
        }
        const isWarm = canStd && this.stdService.isOperationalStandardsCacheReady();
        this.standardsSearchState.set(isWarm ? 'ready' : 'idle');
        untracked(() => {
          if (canStd && !isWarm && this.paletteOpen()) {
            this.scheduleStandardsSearch(this.searchQuery());
          }
        });
      }
    });
  }

  ngOnDestroy(): void {
    this.clearPendingStandardsSearch();
    this.standardsLoadGeneration++;
  }

  canAccessRoute(segment: string): boolean {
    return canAccessRouteSegment(segment, this.accessContext());
  }

  /** True when the user can click once to run a bounded standards lookup without auto-querying on local hits. */
  readonly canExpandStandardsSearch = computed<boolean>(() => {
    this.stdService.cacheVersion();
    if (!this.canAccessRoute('standards')) return false;
    if (this.searchScope() !== 'all' || this.auth.isStandardsAccount()) return false;
    if (this.stdService.isOperationalStandardsCacheReady()) return false;
    const normalized = normalizeVietnameseSearchText(this.searchQuery());
    if (normalized.length < 2) return false;
    if (this.standardsSearchState() === 'loading') return false;
    if (this.lastRemoteStandardsQuery() === normalized) return false;
    return this.hasLocalNonFallbackMatches(this.searchQuery());
  });

  /** Base items shown in the Command Palette when query is empty or matched by text. */
  readonly baseItems = computed<UnifiedSearchItem[]>(() => {
    const items: UnifiedSearchItem[] = [];

    items.push({
      id: 'route-traceability',
      name: ROUTE_TITLES['traceability'],
      icon: ROUTE_ICONS['traceability'],
      path: '/traceability',
      category: 'Hành động nhanh'
    });
    items.push({
      id: 'qr-scan',
      name: 'Quét Mã QR / Barcode',
      icon: 'fa-qrcode',
      action: () => this.qrService.startScan(),
      category: 'Hành động nhanh'
    });
    items.push({
      id: 'toggle-dark',
      name: this.state.darkMode() ? 'Chuyển sang Giao diện Sáng' : 'Chuyển sang Giao diện Tối',
      icon: this.state.darkMode() ? 'fa-sun' : 'fa-moon',
      action: () => this.state.toggleDarkMode(),
      category: 'Hành động nhanh'
    });

    for (const [segment, title] of Object.entries(ROUTE_TITLES)) {
      if (segment === 'printing' || segment === 'results-view' || segment === 'traceability') continue;
      if (!this.canAccessRoute(segment)) continue;
      items.push({
        id: `route-${segment}`,
        name: title,
        icon: ROUTE_ICONS[segment] || 'fa-cube',
        path: `/${segment}`,
        category: 'Trang'
      });
    }

    if (this.canAccessRoute('calculator')) {
      const quickSops = this.state.sops()
        .filter(sop => !sop.isArchived)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

      for (const sop of quickSops) {
        const categoryParts = ['Tra cứu SOP nhanh', sop.category, sop.ref].filter(Boolean);
        items.push({
          id: `sop-${sop.id}`,
          name: sop.name,
          icon: 'fa-book-open-reader',
          action: () => {
            this.state.selectedSop.set(sop);
            void this.router.navigate(['/calculator']);
          },
          category: categoryParts.join(' · '),
          keywords: [sop.id, sop.ref, sop.category].filter(Boolean).join(' ')
        });
      }
    }

    return items;
  });

  /** Filtered items for the active Command Palette query. */
  readonly filteredItems = computed<UnifiedSearchItem[]>(() => {
    return this.search(this.searchQuery());
  });

  search(rawQuery: string): UnifiedSearchItem[] {
    const q = normalizeVietnameseSearchText(rawQuery);
    if (this.searchScope() === 'standards') {
      return this.searchStandardsItems(q, 10);
    }

    if (!q) return this.baseItems();

    const matches = this.baseItems().filter(item =>
      normalizeVietnameseSearchText(item.name).includes(q) ||
      normalizeVietnameseSearchText(item.category).includes(q) ||
      (item.path && normalizeVietnameseSearchText(item.path).includes(q)) ||
      (item.keywords && normalizeVietnameseSearchText(item.keywords).includes(q))
    );

    const businessMatches = q.length >= 2 ? this.searchInMemoryBusinessRecords(q) : [];
    const combined = [...matches, ...businessMatches];

    const lookup = getTraceabilitySearchCandidate(rawQuery);
    if (!lookup) return combined;

    const traceItem: UnifiedSearchItem = {
      id: 'traceability-lookup',
      name: `Truy xuất mã: ${lookup.code}`,
      icon: ROUTE_ICONS['traceability'],
      action: () => { void this.router.navigate(['/traceability', lookup.code]); },
      category: 'Truy xuất nguồn gốc · Enter để mở hồ sơ'
    };

    return lookup.preferred ? [traceItem, ...combined] : [...combined, traceItem];
  }

  private searchInMemoryBusinessRecords(normalizedQuery: string): UnifiedSearchItem[] {
    const results: UnifiedSearchItem[] = [];

    if (this.canAccessRoute('inventory')) {
      const invMatches = this.state.inventory()
        .filter(item => {
          const text = normalizeVietnameseSearchText(
            `${item.name || ''} ${item.id || ''} ${item.casNumber || ''} ${item.ref_code || ''}`
          );
          return text.includes(normalizedQuery);
        })
        .slice(0, 5);

      for (const item of invMatches) {
        const searchTerm = item.id || item.name;
        results.push({
          id: `inv-${item.id}`,
          name: item.name,
          icon: ROUTE_ICONS['inventory'],
          action: () => {
            void this.router.navigate(['/inventory'], { queryParams: { search: searchTerm } });
          },
          category: `Kho Hóa Chất · Tồn: ${item.stock} ${item.unit || ''}`.trim()
        });
      }
    }

    if (this.canAccessRoute('standards')) {
      results.push(...this.searchStandardsItems(normalizedQuery, 5));
    }

    return results;
  }

  private searchStandardsItems(normalizedQuery: string, limitCount: number): UnifiedSearchItem[] {
    if (!this.canAccessRoute('standards')) return [];
    const source = this.liveStandards();
    const matched = (normalizedQuery
      ? source.filter(std => matchesOperationalStandardQuery(std, normalizedQuery))
      : source
    ).slice(0, limitCount);

    return matched.map(std => {
      const label = std.internal_id ? `${std.name} (${std.internal_id})` : std.name;
      const searchTerm = std.internal_id || std.name;
      return {
        id: `std-${std.id}`,
        name: label,
        icon: ROUTE_ICONS['standards'],
        action: () => {
          if (std.id) {
            void this.router.navigate(['/standards', std.id]);
          } else {
            void this.router.navigate(['/standards'], { queryParams: { search: searchTerm } });
          }
        },
        category: `Chất Chuẩn Đối Chiếu${std.lot_number ? ' · Lô ' + std.lot_number : ''}`
      };
    });
  }

  setSearchScope(scope: UnifiedSearchScope): void {
    if (scope === 'standards' && !this.canAccessRoute('standards')) return;
    if (this.searchScope() === scope) return;
    this.searchScope.set(scope);
    this.activeIndex.set(0);
    this.scheduleStandardsSearch(this.searchQuery());
  }

  searchStandardsNow(force = false): void {
    this.clearPendingStandardsSearch();
    this.runBoundedStandardsSearch(this.searchQuery(), force);
  }

  retryStandardsSearch(): void {
    this.searchStandardsNow(true);
  }

  /**
   * Determines whether typing should automatically trigger a bounded Firestore standards query.
   * Guarantees 0 reads when searching pages, SOPs, inventory, traceability codes, or when
   * warm standards cache is already available in memory/DeltaSync.
   */
  shouldAutoQueryStandards(rawQuery: string): boolean {
    if (!this.paletteOpen() || !this.canAccessRoute('standards')) return false;
    if (this.stdService.isOperationalStandardsCacheReady()) return false;

    const normalized = normalizeVietnameseSearchText(rawQuery);
    if (normalized.length < 2) return false;

    if (this.searchScope() === 'standards' || this.auth.isStandardsAccount()) {
      return true;
    }

    const traceCandidate = getTraceabilitySearchCandidate(rawQuery);
    if (traceCandidate?.preferred) return false;

    // Local pages, SOPs, inventory, or already-warm standards matched -> 0 Firestore reads!
    if (this.hasLocalNonFallbackMatches(rawQuery)) return false;

    return normalized.length >= 3 || isLikelyStandardCodeToken(rawQuery.trim());
  }

  private hasLocalNonFallbackMatches(rawQuery: string): boolean {
    return this.search(rawQuery).some(item => item.id !== 'traceability-lookup');
  }

  private scheduleStandardsSearch(rawQuery: string): void {
    this.clearPendingStandardsSearch();

    if (!this.canAccessRoute('standards')) {
      this.standardsSearchState.set('idle');
      return;
    }
    if (this.stdService.isOperationalStandardsCacheReady()) {
      this.standardsSearchState.set('ready');
      return;
    }
    if (!this.shouldAutoQueryStandards(rawQuery)) {
      this.standardsSearchState.set('idle');
      return;
    }

    const normalized = normalizeVietnameseSearchText(rawQuery);
    if (this.lastRemoteStandardsQuery() === normalized && this.standardsSearchState() === 'ready') {
      return;
    }

    const delayMs = this.searchScope() === 'standards'
      ? UNIFIED_STANDARDS_SCOPE_DEBOUNCE_MS
      : UNIFIED_FALLBACK_STANDARDS_DEBOUNCE_MS;

    this.standardsDebounceTimer = setTimeout(() => {
      this.standardsDebounceTimer = null;
      this.runBoundedStandardsSearch(rawQuery, false);
    }, delayMs);
  }

  private runBoundedStandardsSearch(rawQuery: string, force = false): void {
    if (!this.paletteOpen() || !this.canAccessRoute('standards')) return;
    if (!force && this.stdService.isOperationalStandardsCacheReady()) {
      this.standardsSearchState.set('ready');
      return;
    }

    const normalized = normalizeVietnameseSearchText(rawQuery);
    if (normalized.length < 2) {
      this.standardsSearchState.set('idle');
      return;
    }

    const generation = ++this.standardsLoadGeneration;
    this.standardsSearchState.set('loading');

    void this.stdService.searchOperationalStandards(rawQuery, {
      limit: UNIFIED_STANDARDS_QUERY_LIMIT,
      forceRefresh: force
    })
      .then((result) => {
        if (generation !== this.standardsLoadGeneration || !this.paletteOpen()) return;
        this.remoteStandards.set(result.items);
        this.lastRemoteStandardsQuery.set(normalized);
        this.standardsSearchState.set('ready');
      })
      .catch(() => {
        if (generation !== this.standardsLoadGeneration || !this.paletteOpen()) return;
        this.standardsSearchState.set('error');
      });
  }

  private clearPendingStandardsSearch(): void {
    if (this.standardsDebounceTimer !== null) {
      clearTimeout(this.standardsDebounceTimer);
      this.standardsDebounceTimer = null;
    }
  }

  openPalette(initialQuery = '', initialScope: UnifiedSearchScope = 'all') {
    this.clearPendingStandardsSearch();
    this.searchScope.set(initialScope === 'standards' && this.canAccessRoute('standards') ? 'standards' : 'all');
    this.searchQuery.set(initialQuery);
    this.activeIndex.set(0);
    this.paletteOpen.set(true);
    this.scheduleStandardsSearch(initialQuery);
  }

  closePalette() {
    this.clearPendingStandardsSearch();
    this.standardsLoadGeneration++;
    this.paletteOpen.set(false);
    this.searchQuery.set('');
    this.searchScope.set('all');
    this.activeIndex.set(0);
    this.remoteStandards.set([]);
    this.lastRemoteStandardsQuery.set('');
    this.standardsSearchState.set(
      this.canAccessRoute('standards') && this.stdService.isOperationalStandardsCacheReady() ? 'ready' : 'idle'
    );
  }

  onSearchInput(value: string) {
    this.searchQuery.set(value);
    this.activeIndex.set(0);
    if (normalizeVietnameseSearchText(value).length < 2) {
      this.remoteStandards.set([]);
      this.lastRemoteStandardsQuery.set('');
    }
    this.scheduleStandardsSearch(value);
  }

  selectItem(item: UnifiedSearchItem) {
    this.closePalette();
    if (item.action) {
      item.action();
    } else if (item.path) {
      void this.router.navigate([item.path]);
    }
  }
}
