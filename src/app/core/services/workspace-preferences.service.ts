import { Injectable, computed, effect, inject, OnDestroy, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { AuthService } from './auth.service';
import { StateService } from './state.service';
import {
  NavigationAccessContext,
  NavigationItem,
  ROUTE_ICONS,
  ROUTE_TITLES,
  canAccessRouteSegment
} from '../layout/navigation.config';
import {
  MAX_RECENT_ITEMS,
  ResolvedShortcutCatalogGroup,
  StoredWorkspacePrefs,
  VisitedPage,
  WORKSPACE_PREFS_STORAGE_PREFIX,
  buildShortcutCustomizerGroups,
  getAccessibleShortcutMap,
  movePinnedShortcutId,
  parseStoredWorkspacePrefs,
  resolvePinnedShortcuts,
  togglePinnedShortcutId
} from './workspace-preferences.utils';

export type { VisitedPage, ResolvedShortcutCatalogGroup } from './workspace-preferences.utils';

const IGNORED_RECENT_SEGMENTS = new Set([
  '',
  'dashboard',
  'login',
  '403',
  'mobile-login',
  'privacy-policy',
  'terms-of-service',
  'changelog'
]);

@Injectable({ providedIn: 'root' })
export class WorkspacePreferencesService implements OnDestroy {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly state = inject(StateService);

  private readonly rawRecent = signal<VisitedPage[]>([]);
  private readonly rawPinnedIds = signal<string[] | null>(null);
  private activeUid: string | null = null;
  private routerSub?: Subscription;

  private readonly accessContext = computed<NavigationAccessContext>(() => ({
    isAdmin: this.state.isAdmin(),
    isStandardAuditMode: this.auth.isStandardAuditMode(),
    isStandardsAccount: this.auth.isStandardsAccount(),
    hasPermission: (permission: string) => this.auth.hasPermission(permission)
  }));

  /** Accessible recently visited pages for the current user (max 6). */
  readonly recentlyVisited = computed<VisitedPage[]>(() => {
    const context = this.accessContext();
    return this.rawRecent().filter(page => canAccessRouteSegment(page.path, context));
  });

  /** Resolved shortcut items for the current user (custom or permission/mode-aware defaults). */
  readonly pinnedItems = computed<NavigationItem[]>(() =>
    resolvePinnedShortcuts(this.rawPinnedIds(), this.accessContext())
  );

  /** Grouped catalog of shortcuts available in the Tùy chỉnh lối tắt modal. */
  readonly shortcutCatalogGroups = computed<ResolvedShortcutCatalogGroup[]>(() =>
    buildShortcutCustomizerGroups(this.accessContext(), this.state.showLockedFeatures())
  );

  readonly hasCustomPins = computed(() => this.rawPinnedIds() !== null);

  constructor() {
    effect(() => {
      const uid = this.auth.currentUser()?.uid || null;
      if (uid === this.activeUid) return;
      this.activeUid = uid;
      if (!uid) {
        this.rawRecent.set([]);
        this.rawPinnedIds.set(null);
        return;
      }
      this.loadForUid(uid);
    });

    this.routerSub = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(event => this.recordNavigationUrl(event.urlAfterRedirects));
  }

  ngOnDestroy() {
    this.routerSub?.unsubscribe();
  }

  isPinned(itemId: string): boolean {
    return this.pinnedItems().some(item => item.id === itemId);
  }

  togglePin(itemId: string): { changed: boolean; reason?: 'limit' | 'forbidden' } {
    if (!this.activeUid) return { changed: false };
    const accessibleIds = new Set(getAccessibleShortcutMap(this.accessContext()).keys());
    const visibleIds = this.pinnedItems().map(item => item.id);
    const result = togglePinnedShortcutId(this.rawPinnedIds(), visibleIds, itemId, accessibleIds);
    if (!result.changed) {
      return { changed: false, reason: result.reason };
    }
    this.rawPinnedIds.set(result.nextIds);
    this.persistForUid(this.activeUid);
    return { changed: true };
  }

  movePin(itemId: string, delta: -1 | 1): void {
    if (!this.activeUid) return;
    const visibleIds = this.pinnedItems().map(item => item.id);
    const result = movePinnedShortcutId(this.rawPinnedIds(), visibleIds, itemId, delta);
    if (!result.changed) return;
    this.rawPinnedIds.set(result.nextIds);
    this.persistForUid(this.activeUid);
  }

  resetPins(): void {
    if (!this.activeUid) return;
    this.rawPinnedIds.set(null);
    this.persistForUid(this.activeUid);
  }

  recordNavigationUrl(url: string): void {
    if (!this.activeUid) return;
    const cleanPath = (url || '').split(/[?#]/)[0];
    const segment = cleanPath.replace(/^\//, '').split('/')[0] || '';
    if (IGNORED_RECENT_SEGMENTS.has(segment)) return;
    if (!canAccessRouteSegment(segment, this.accessContext())) return;

    const title = ROUTE_TITLES[segment];
    if (!title) return;

    const page: VisitedPage = {
      name: title,
      path: `/${segment}`,
      icon: ROUTE_ICONS[segment] || 'fa-cube'
    };

    const next = [
      page,
      ...this.rawRecent().filter(item => item.path !== page.path)
    ].slice(0, MAX_RECENT_ITEMS);

    this.rawRecent.set(next);
    this.persistForUid(this.activeUid);
  }

  private getStorageKey(uid: string): string {
    return `${WORKSPACE_PREFS_STORAGE_PREFIX}${uid}`;
  }

  private loadForUid(uid: string): void {
    try {
      const parsed = parseStoredWorkspacePrefs(localStorage.getItem(this.getStorageKey(uid)));
      this.rawRecent.set(parsed.recent);
      this.rawPinnedIds.set(parsed.pinnedIds);
    } catch {
      this.rawRecent.set([]);
      this.rawPinnedIds.set(null);
    }
  }

  private persistForUid(uid: string): void {
    try {
      const payload: StoredWorkspacePrefs = {
        recent: this.rawRecent(),
        pinnedIds: this.rawPinnedIds()
      };
      localStorage.setItem(this.getStorageKey(uid), JSON.stringify(payload));
    } catch {
      // Storage may be unavailable in restricted or private browsing contexts.
    }
  }
}
