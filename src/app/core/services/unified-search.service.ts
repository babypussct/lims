import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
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

export type StandardsSearchState = 'idle' | 'loading' | 'ready' | 'error';

export interface UnifiedSearchItem {
  id: string;
  name: string;
  icon: string;
  path?: string;
  action?: () => void;
  category: string;
  keywords?: string;
}

@Injectable({ providedIn: 'root' })
export class UnifiedSearchService {
  private readonly state = inject(StateService);
  private readonly auth = inject(AuthService);
  private readonly qrService = inject(QrGlobalService);
  private readonly stdService = inject(StandardService);
  private readonly router = inject(Router);

  readonly paletteOpen = signal(false);
  readonly searchQuery = signal('');
  readonly activeIndex = signal(0);
  readonly standardsSearchState = signal<StandardsSearchState>('idle');

  private activeUid: string | null = null;
  private activeScopeKey: string | null = null;
  private standardsLoadGeneration = 0;

  readonly accessContext = computed<NavigationAccessContext>(() => ({
    isAdmin: this.state.isAdmin(),
    isStandardAuditMode: this.auth.isStandardAuditMode(),
    hasPermission: (permission: string) => this.auth.hasPermission(permission)
  }));

  /**
   * Live standards source synced directly with StandardCacheService (via cacheVersion)
   * so in-session creates/edits/deletes appear immediately without keeping a stale local copy.
   */
  private readonly liveStandards = computed<ReferenceStandard[]>(() => {
    this.stdService.cacheVersion();
    if (!this.canAccessRoute('standards')) return [];
    const mem = this.stdService.getCompleteCatalogueFromMemory();
    if (mem) return mem;
    return this.state.standards();
  });

  constructor() {
    // Shared-device & permission-change safety: reset search state on user OR scope/permission change.
    effect(() => {
      const uid = this.auth.currentUser()?.uid || null;
      const canStd = this.canAccessRoute('standards');
      const scopeKey = `${uid || ''}|${this.auth.getDeltaCacheScope() || ''}|${canStd}`;

      if (uid !== this.activeUid) {
        this.activeUid = uid;
        this.paletteOpen.set(false);
        this.searchQuery.set('');
        this.activeIndex.set(0);
      }

      if (scopeKey !== this.activeScopeKey) {
        this.activeScopeKey = scopeKey;
        this.standardsLoadGeneration++;
        const hasMem = canStd && !!this.stdService.getCompleteCatalogueFromMemory();
        this.standardsSearchState.set(hasMem ? 'ready' : 'idle');
        untracked(() => {
          if (canStd && !hasMem && this.paletteOpen() && normalizeVietnameseSearchText(this.searchQuery()).length >= 2) {
            this.ensureStandardsLoadedForSearch();
          }
        });
      }
    });
  }

  canAccessRoute(segment: string): boolean {
    return canAccessRouteSegment(segment, this.accessContext());
  }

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
      const stdMatches = this.liveStandards()
        .filter(std => {
          const text = normalizeVietnameseSearchText(
            `${std.name || ''} ${std.internal_id || ''} ${std.lot_number || ''} ${std.cas_number || ''}`
          );
          return text.includes(normalizedQuery);
        })
        .slice(0, 5);

      for (const std of stdMatches) {
        const label = std.internal_id ? `${std.name} (${std.internal_id})` : std.name;
        const searchTerm = std.internal_id || std.name;
        results.push({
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
        });
      }
    }

    return results;
  }

  retryStandardsSearch(): void {
    this.ensureStandardsLoadedForSearch(true);
  }

  private ensureStandardsLoadedForSearch(force = false): void {
    if (!this.canAccessRoute('standards')) return;
    if (!force && this.stdService.getCompleteCatalogueFromMemory()) {
      this.standardsSearchState.set('ready');
      return;
    }
    if (!force && this.standardsSearchState() === 'loading') return;

    const generation = ++this.standardsLoadGeneration;
    this.standardsSearchState.set('loading');

    void this.stdService.getCompleteCatalogue({ allowStale: !force, forceRefresh: force })
      .then(() => {
        if (generation !== this.standardsLoadGeneration) return;
        this.standardsSearchState.set('ready');
      })
      .catch(() => {
        if (generation !== this.standardsLoadGeneration) return;
        this.standardsSearchState.set('error');
      });
  }

  openPalette(initialQuery = '') {
    this.searchQuery.set(initialQuery);
    this.activeIndex.set(0);
    this.paletteOpen.set(true);
    if (normalizeVietnameseSearchText(initialQuery).length >= 2) {
      this.ensureStandardsLoadedForSearch();
    }
  }

  closePalette() {
    this.paletteOpen.set(false);
    this.searchQuery.set('');
    this.activeIndex.set(0);
  }

  onSearchInput(value: string) {
    this.searchQuery.set(value);
    this.activeIndex.set(0);
    if (normalizeVietnameseSearchText(value).length >= 2) {
      this.ensureStandardsLoadedForSearch();
    }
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
