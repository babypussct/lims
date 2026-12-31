import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { StateService } from '../../core/services/state.service';
import { QrGlobalService } from '../../core/services/qr-global.service';
import { ToastService } from '../../core/services/toast.service';
import { WorkspacePreferencesService } from '../../core/services/workspace-preferences.service';
import { StandardService } from '../standards/standard.service';
import type { Request } from '../../core/models/request.model';
import { StandardExpiryAlertSummary, summarizeStandardExpiryAlerts } from '../../shared/utils/standard-fefo';
import {
  NavigationAccessContext,
  NavigationItem,
  canAccessRouteSegment,
  getNavigationPermissionLabel
} from '../../core/layout/navigation.config';
import { AppButtonComponent, AppModalShellComponent, AppPageHeaderComponent } from '../../shared/components/ui';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import { WorkspaceLauncherModalComponent } from './workspace-launcher-modal.component';
import type { WorkspaceLauncherKind } from './workspace-launcher.utils';
import {
  WorkspaceActionItem,
  WorkspaceContinueItem,
  WorkspaceShortcutMeta,
  buildWorkspaceActionItems,
  buildWorkspaceContinueItems,
  getWorkspaceShortcutMeta,
  resolveWorkspaceShortcutAction
} from './workspace-home.utils';

export interface WorkspaceShortcutCard extends NavigationItem, WorkspaceShortcutMeta {}

@Component({
  selector: 'app-workspace-home',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    AppButtonComponent,
    AppModalShellComponent,
    AppPageHeaderComponent,
    SkeletonComponent,
    WorkspaceLauncherModalComponent
  ],
  templateUrl: './workspace-home.component.html'
})
export class WorkspaceHomeComponent implements OnDestroy {
  readonly auth = inject(AuthService);
  readonly state = inject(StateService);
  readonly qrService = inject(QrGlobalService);
  readonly workspacePrefs = inject(WorkspacePreferencesService);
  private readonly stdService = inject(StandardService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  private readonly EXPIRY_REFRESH_TTL_MS = 5 * 60_000;
  private readonly CONTINUE_REFRESH_TTL_MS = 3 * 60_000;

  readonly customizerOpen = signal(false);
  readonly activeLauncher = signal<WorkspaceLauncherKind | null>(null);
  readonly expiryAlertSummary = signal<StandardExpiryAlertSummary | null>(null);
  readonly standardsAlertLoading = signal(false);
  private readonly workspaceContinueBatches = signal<Request[]>([]);
  private readonly continueBatchesLoading = signal(false);
  private readonly expiryRefreshTick = signal(0);
  private readonly continueRefreshTick = signal(0);

  private activeUid: string | null = null;
  private lastExpiryLoadKey: string | null = null;
  private readonly expiryLoadedScope = signal<string | null>(null);
  private lastContinueLoadKey: string | null = null;
  private lastExpiryLoadedAt = 0;
  private lastContinueLoadedAt = 0;
  private lastExpiryDateKey = this.toLocalDateKey(new Date());
  private standardsLoadGeneration = 0;
  private continueLoadGeneration = 0;

  private readonly handleControlledRefresh = (): void => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!this.auth.currentUser()?.uid) return;

    const now = Date.now();
    const todayKey = this.toLocalDateKey(new Date(now));
    const context = this.accessContext();

    if (canAccessRouteSegment('standards', context) && !this.standardsAlertLoading()) {
      const dayChanged = todayKey !== this.lastExpiryDateKey;
      const ttlExpired = this.lastExpiryLoadedAt > 0 && now - this.lastExpiryLoadedAt >= this.EXPIRY_REFRESH_TTL_MS;
      if (dayChanged || ttlExpired) {
        this.lastExpiryDateKey = todayKey;
        this.expiryRefreshTick.update(v => v + 1);
      }
    }

    if (
      canAccessRouteSegment('results', context) &&
      !this.state.approvedRequestsReady() &&
      !this.continueBatchesLoading()
    ) {
      if (this.lastContinueLoadedAt > 0 && now - this.lastContinueLoadedAt >= this.CONTINUE_REFRESH_TTL_MS) {
        this.continueRefreshTick.update(v => v + 1);
      }
    }
  };

  private readonly accessContext = computed<NavigationAccessContext>(() => ({
    isAdmin: this.state.isAdmin(),
    isStandardAuditMode: this.auth.isStandardAuditMode(),
    isStandardsAccount: this.auth.isStandardsAccount(),
    hasPermission: (permission: string) => this.auth.hasPermission(permission)
  }));

  constructor() {
    // Shared-device safety + bounded hydration + in-flight invalidation on logout or permission loss.
    effect(() => {
      const user = this.auth.currentUser();
      const uid = user?.uid || null;
      const context = this.accessContext();
      const cacheVersion = this.stdService.cacheVersion();
      const deltaScope = this.auth.getDeltaCacheScope();
      const canStandards = canAccessRouteSegment('standards', context);
      const canResults = canAccessRouteSegment('results', context);
      const approvedReady = this.state.approvedRequestsReady();
      const continueRevision = this.state.workspaceContinueRevision();
      const expiryTick = this.expiryRefreshTick();
      const continueTick = this.continueRefreshTick();

      if (uid !== this.activeUid) {
        this.activeUid = uid;
        this.lastExpiryLoadKey = null;
        this.lastContinueLoadKey = null;
        this.lastExpiryLoadedAt = 0;
        this.lastContinueLoadedAt = 0;
        this.standardsLoadGeneration++;
        this.continueLoadGeneration++;
        this.customizerOpen.set(false);
        this.activeLauncher.set(null);
        this.expiryAlertSummary.set(null);
        this.standardsAlertLoading.set(false);
        this.workspaceContinueBatches.set([]);
        this.continueBatchesLoading.set(false);
      }

      if (!uid) {
        this.lastExpiryLoadKey = null;
        this.lastContinueLoadKey = null;
        this.lastExpiryLoadedAt = 0;
        this.lastContinueLoadedAt = 0;
        this.standardsLoadGeneration++;
        this.continueLoadGeneration++;
        this.expiryAlertSummary.set(null);
        this.standardsAlertLoading.set(false);
        this.workspaceContinueBatches.set([]);
        this.continueBatchesLoading.set(false);
        return;
      }

      if (canResults) {
        if (approvedReady) {
          this.continueBatchesLoading.set(false);
        } else {
          const continueKey = `${uid}|${deltaScope}|${continueRevision}|${continueTick}`;
          if (continueKey !== this.lastContinueLoadKey) {
            this.lastContinueLoadKey = continueKey;
            void this.loadWorkspaceContinueBatches(this.readLocalDraftRequestIds(user?.email));
          }
        }
      } else {
        this.lastContinueLoadKey = null;
        this.lastContinueLoadedAt = 0;
        this.continueLoadGeneration++;
        this.workspaceContinueBatches.set([]);
        this.continueBatchesLoading.set(false);
      }

      if (canStandards) {
        const loadKey = `${uid}|${deltaScope}|${cacheVersion}|${expiryTick}`;
        if (loadKey !== this.lastExpiryLoadKey) {
          this.lastExpiryLoadKey = loadKey;
          void this.loadExpiryAlertSummary();
        }
      } else {
        this.lastExpiryLoadKey = null;
        this.lastExpiryLoadedAt = 0;
        this.standardsLoadGeneration++;
        this.expiryAlertSummary.set(null);
        this.standardsAlertLoading.set(false);
      }
    });

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleControlledRefresh);
      window.addEventListener('focus', this.handleControlledRefresh);
      document.addEventListener('pointerdown', this.handleControlledRefresh, true);
      document.addEventListener('keydown', this.handleControlledRefresh, true);
      document.addEventListener('wheel', this.handleControlledRefresh, { capture: true, passive: true });
    }
  }

  ngOnDestroy(): void {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleControlledRefresh);
      window.removeEventListener('focus', this.handleControlledRefresh);
      document.removeEventListener('pointerdown', this.handleControlledRefresh, true);
      document.removeEventListener('keydown', this.handleControlledRefresh, true);
      document.removeEventListener('wheel', this.handleControlledRefresh, true);
    }
    this.standardsLoadGeneration++;
    this.continueLoadGeneration++;
  }

  private toLocalDateKey(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  private async loadWorkspaceContinueBatches(localDraftIds: ReadonlySet<string>): Promise<void> {
    const generation = ++this.continueLoadGeneration;
    this.continueBatchesLoading.set(true);
    try {
      const batches = await this.state.loadWorkspaceContinueBatches(localDraftIds);
      if (generation !== this.continueLoadGeneration) return;
      this.lastContinueLoadedAt = Date.now();
      this.workspaceContinueBatches.set(batches);
    } catch {
      if (generation !== this.continueLoadGeneration) return;
      this.workspaceContinueBatches.set([]);
    } finally {
      if (generation === this.continueLoadGeneration) {
        this.continueBatchesLoading.set(false);
      }
    }
  }

  private async loadExpiryAlertSummary(): Promise<void> {
    const generation = ++this.standardsLoadGeneration;
    const scope = this.auth.getDeltaCacheScope();
    if (this.expiryLoadedScope() !== scope) this.expiryAlertSummary.set(null);
    this.standardsAlertLoading.set(true);
    try {
      const now = new Date();
      const summary = await this.stdService.getExpiryAlertSummary(30, now);
      if (generation !== this.standardsLoadGeneration || scope !== this.auth.getDeltaCacheScope()) return;
      this.lastExpiryLoadedAt = now.getTime();
      this.lastExpiryDateKey = this.toLocalDateKey(now);
      this.expiryAlertSummary.set(summary);
      this.expiryLoadedScope.set(scope);
    } catch {
      if (generation !== this.standardsLoadGeneration || scope !== this.auth.getDeltaCacheScope()) return;
      this.lastExpiryLoadedAt = Date.now();
      this.expiryAlertSummary.set(this.auth.canAssignStandards()
        ? summarizeStandardExpiryAlerts([], 30, new Date(), true) : null);
      this.expiryLoadedScope.set(scope);
    } finally {
      if (generation === this.standardsLoadGeneration) {
        this.standardsAlertLoading.set(false);
      }
    }
  }

  readonly userDisplayName = computed(() => this.auth.currentUser()?.displayName || 'bạn');
  readonly isAuditMode = computed(() => this.auth.isStandardAuditMode());

  readonly actionsLoading = computed(() => this.standardsAlertLoading());
  readonly continueLoading = computed(() =>
    !!this.auth.currentUser()?.uid &&
    canAccessRouteSegment('results', this.accessContext()) &&
    !this.state.approvedRequestsReady() &&
    this.continueBatchesLoading()
  );

  /** Work-first Zone A: Action items (things the user needs to act on + things waiting on others). */
  readonly actionItems = computed<WorkspaceActionItem[]>(() => {
    const user = this.auth.currentUser();
    return buildWorkspaceActionItems({
      uid: user?.uid,
      displayName: user?.displayName,
      canApproveSop: this.auth.canApprove(),
      canApproveStandards: this.auth.canApproveStandards(),
      accessContext: this.accessContext(),
      requests: this.state.requests(),
      standardRequests: this.state.standardRequests(),
      inventory: this.state.inventory(),
      expiryAlertSummary: this.expiryLoadedScope() === this.auth.getDeltaCacheScope()
        ? this.expiryAlertSummary() : null
    });
  });

  readonly actionRequiredItems = computed(() =>
    this.actionItems().filter(item => item.kind === 'action')
  );

  readonly waitingItems = computed(() =>
    this.actionItems().filter(item => item.kind === 'waiting')
  );

  /** Work-first Zone B: Continue Working (recent in-progress batches & user-scoped local drafts). */
  readonly continueItems = computed<WorkspaceContinueItem[]>(() => {
    const user = this.auth.currentUser();
    const sourceBatches = this.state.approvedRequestsReady()
      ? this.state.approvedRequests()
      : this.workspaceContinueBatches();
    return buildWorkspaceContinueItems({
      uid: user?.uid,
      displayName: user?.displayName,
      userEmail: user?.email,
      accessContext: this.accessContext(),
      approvedRequests: sourceBatches,
      localDraftIds: this.readLocalDraftRequestIds(user?.email)
    });
  });

  readonly recentPages = computed(() => this.workspacePrefs.recentlyVisited().slice(0, 4));

  /** Unified customizable shortcuts (merges Quick Start + Pinned Shortcuts). */
  readonly shortcutItems = computed<WorkspaceShortcutCard[]>(() =>
    this.workspacePrefs.pinnedItems().map(item => ({
      ...item,
      ...getWorkspaceShortcutMeta(item.id)
    }))
  );

  /** Grouped shortcut catalog displayed inside the Tùy chỉnh lối tắt modal. */
  readonly customizerGroups = this.workspacePrefs.shortcutCatalogGroups;

  openCustomizer() {
    this.customizerOpen.set(true);
  }

  closeCustomizer() {
    this.customizerOpen.set(false);
  }

  handleShortcutClick(item: NavigationItem) {
    const decision = resolveWorkspaceShortcutAction(item, this.accessContext());
    if (!decision.allowed) {
      this.handleLockedShortcutClick(item);
      return;
    }
    if (decision.kind === 'launcher') {
      this.activeLauncher.set(decision.launcherKind);
      return;
    }
    this.navigateTo(decision.path);
  }

  closeLauncher() {
    this.activeLauncher.set(null);
  }

  navigateTo(path: string, queryParams?: Record<string, string>) {
    const target = path.startsWith('/') ? path : `/${path}`;
    if (!canAccessRouteSegment(target, this.accessContext())) {
      this.toast.show('Tài khoản hiện tại không có quyền truy cập chức năng này.', 'warning');
      return;
    }
    void this.router.navigate([target], queryParams ? { queryParams } : undefined);
  }

  navigateCommands(commands: string[]) {
    const primary = commands[0] || '';
    if (primary && !canAccessRouteSegment(primary, this.accessContext())) {
      this.toast.show('Tài khoản hiện tại không có quyền truy cập chức năng này.', 'warning');
      return;
    }
    void this.router.navigate(commands);
  }

  handleLockedShortcutClick(item: NavigationItem) {
    const label = getNavigationPermissionLabel(
      item.lockPermission || item.access,
      permission => this.auth.getPermissionName(permission)
    );
    this.toast.show(`Cần quyền "${label}" · Liên hệ quản trị viên để được cấp`, 'warning');
  }

  toggleShortcutPin(event: Event, item: NavigationItem) {
    event.stopPropagation();
    const result = this.workspacePrefs.togglePin(item.id);
    if (!result.changed) {
      if (result.reason === 'limit') {
        this.toast.show('Bạn chỉ có thể ghim tối đa 6 lối tắt. Hãy bỏ một mục trước.', 'warning');
      } else if (result.reason === 'forbidden') {
        this.handleLockedShortcutClick(item);
      }
    }
  }

  moveShortcutPin(event: Event, itemId: string, delta: -1 | 1) {
    event.stopPropagation();
    this.workspacePrefs.movePin(itemId, delta);
  }

  resetShortcuts() {
    this.workspacePrefs.resetPins();
    this.toast.show('Đã khôi phục danh sách lối tắt mặc định theo quyền tài khoản.', 'info');
  }

  private readLocalDraftRequestIds(email: string | undefined): Set<string> {
    const ids = new Set<string>();
    if (!email) return ids;
    const prefix = `backup_draft_${email}_`;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(prefix)) {
          const requestId = key.slice(prefix.length).trim();
          if (requestId) ids.add(requestId);
        }
      }
    } catch {
      // Ignore storage access errors in restricted contexts.
    }
    return ids;
  }
}
