import { Injectable, computed, effect, inject, OnDestroy, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { AuthService } from './auth.service';
import { StateService } from './state.service';
import {
  NAVIGATION_GROUPS,
  NavigationAccessContext,
  NavigationItem,
  ROUTE_ICONS,
  ROUTE_TITLES,
  canAccessNavigationTarget,
  canAccessRouteSegment
} from '../layout/navigation.config';

export interface VisitedPage {
  name: string;
  path: string;
  icon: string;
}

interface StoredWorkspacePrefs {
  recent: VisitedPage[];
  pinnedIds: string[] | null;
}

const STORAGE_PREFIX = 'lims_workspace_prefs_v1:';
const MAX_RECENT_ITEMS = 6;
const MAX_PINNED_ITEMS = 6;
const DEFAULT_PIN_PRIORITY = [
  'smart-batch',
  'prep',
  'results',
  'standards',
  'inventory',
  'documents',
  'overview',
  'result-explorer'
];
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
    hasPermission: (permission: string) => this.auth.hasPermission(permission)
  }));

  private readonly allNavigationItems = NAVIGATION_GROUPS.flatMap(group => group.items);

  /** Accessible recently visited pages for the current user (max 6). */
  readonly recentlyVisited = computed<VisitedPage[]>(() => {
    const context = this.accessContext();
    return this.rawRecent().filter(page => canAccessRouteSegment(page.path, context));
  });

  /** Resolved pinned shortcuts for the current user (custom or permission-aware defaults). */
  readonly pinnedItems = computed<NavigationItem[]>(() => {
    const context = this.accessContext();
    const accessibleById = new Map<string, NavigationItem>();
    for (const item of this.allNavigationItems) {
      if (item.id === 'dashboard' || item.menuHidden) continue;
      if (canAccessNavigationTarget(item.access, item.denyStandardAuditMode, context)) {
        accessibleById.set(item.id, item);
      }
    }

    const customIds = this.rawPinnedIds();
    if (customIds !== null) {
      return customIds
        .map(id => accessibleById.get(id))
        .filter((item): item is NavigationItem => !!item)
        .slice(0, MAX_PINNED_ITEMS);
    }

    const defaults: NavigationItem[] = [];
    for (const id of DEFAULT_PIN_PRIORITY) {
      const item = accessibleById.get(id);
      if (item) defaults.push(item);
      if (defaults.length >= MAX_PINNED_ITEMS) break;
    }
    return defaults;
  });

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

  togglePin(itemId: string): { changed: boolean; reason?: 'limit' } {
    if (!this.activeUid) return { changed: false };
    const current = this.pinnedItems().map(item => item.id);
    if (current.includes(itemId)) {
      const next = current.filter(id => id !== itemId);
      this.rawPinnedIds.set(next);
      this.persistForUid(this.activeUid);
      return { changed: true };
    }
    if (current.length >= MAX_PINNED_ITEMS) {
      return { changed: false, reason: 'limit' };
    }
    const next = [...current, itemId];
    this.rawPinnedIds.set(next);
    this.persistForUid(this.activeUid);
    return { changed: true };
  }

  movePin(itemId: string, delta: -1 | 1): void {
    if (!this.activeUid) return;
    const current = this.pinnedItems().map(item => item.id);
    const index = current.indexOf(itemId);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= current.length) return;
    const next = [...current];
    [next[index], next[target]] = [next[target], next[index]];
    this.rawPinnedIds.set(next);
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
    return `${STORAGE_PREFIX}${uid}`;
  }

  private loadForUid(uid: string): void {
    try {
      const raw = localStorage.getItem(this.getStorageKey(uid));
      if (!raw) {
        this.rawRecent.set([]);
        this.rawPinnedIds.set(null);
        return;
      }
      const parsed = JSON.parse(raw) as Partial<StoredWorkspacePrefs>;
      const validRecent = Array.isArray(parsed.recent)
        ? parsed.recent
            .filter((page): page is VisitedPage =>
              !!page &&
              typeof page.name === 'string' &&
              typeof page.path === 'string' &&
              typeof page.icon === 'string'
            )
            .slice(0, MAX_RECENT_ITEMS)
        : [];
      const validPins = Array.isArray(parsed.pinnedIds)
        ? parsed.pinnedIds.filter((id): id is string => typeof id === 'string').slice(0, MAX_PINNED_ITEMS)
        : null;

      this.rawRecent.set(validRecent);
      this.rawPinnedIds.set(validPins);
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
