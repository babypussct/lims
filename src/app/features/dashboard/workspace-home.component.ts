import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { StateService } from '../../core/services/state.service';
import { QrGlobalService } from '../../core/services/qr-global.service';
import { ToastService } from '../../core/services/toast.service';
import { UnifiedSearchService } from '../../core/services/unified-search.service';
import { WorkspacePreferencesService } from '../../core/services/workspace-preferences.service';
import { StandardService } from '../standards/standard.service';
import { StandardExpiryAlertSummary, summarizeStandardExpiryAlerts } from '../../shared/utils/standard-fefo';
import {
  NAVIGATION_GROUPS,
  NavigationAccessContext,
  NavigationItem,
  canAccessNavigationTarget,
  canAccessRouteSegment,
  getNavigationPermissionLabel
} from '../../core/layout/navigation.config';
import { AppButtonComponent, AppPageHeaderComponent } from '../../shared/components/ui';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import { WorkspaceLauncherModalComponent } from './workspace-launcher-modal.component';
import type { WorkspaceLauncherKind } from './workspace-launcher.utils';
import {
  WorkspaceActionItem,
  WorkspaceContinueItem,
  buildWorkspaceActionItems,
  buildWorkspaceContinueItems
} from './workspace-home.utils';

export interface QuickStartCard {
  id: string;
  title: string;
  description: string;
  icon: string;
  path: string;
  accentClass: string;
  launcherKind?: WorkspaceLauncherKind;
}

interface ResolvedDirectoryItem extends NavigationItem {
  isLocked: boolean;
}

interface ResolvedDirectoryGroup {
  id: string;
  title: string;
  items: ResolvedDirectoryItem[];
}

@Component({
  selector: 'app-workspace-home',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, AppButtonComponent, AppPageHeaderComponent, SkeletonComponent, WorkspaceLauncherModalComponent],
  templateUrl: './workspace-home.component.html'
})
export class WorkspaceHomeComponent {
  readonly auth = inject(AuthService);
  readonly state = inject(StateService);
  readonly qrService = inject(QrGlobalService);
  readonly unifiedSearch = inject(UnifiedSearchService);
  readonly workspacePrefs = inject(WorkspacePreferencesService);
  private readonly stdService = inject(StandardService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly showAllModules = signal(false);
  readonly editingPins = signal(false);
  readonly activeLauncher = signal<WorkspaceLauncherKind | null>(null);
  readonly expiryAlertSummary = signal<StandardExpiryAlertSummary | null>(null);
  readonly standardsAlertLoading = signal(false);

  private activeUid: string | null = null;
  private standardsLoadGeneration = 0;

  private readonly accessContext = computed<NavigationAccessContext>(() => ({
    isAdmin: this.state.isAdmin(),
    isStandardAuditMode: this.auth.isStandardAuditMode(),
    hasPermission: (permission: string) => this.auth.hasPermission(permission)
  }));

  constructor() {
    // Shared-device safety + cold-start hydration + in-flight invalidation on logout or permission loss.
    effect(() => {
      const uid = this.auth.currentUser()?.uid || null;
      const context = this.accessContext();
      this.stdService.cacheVersion();

      if (uid !== this.activeUid) {
        this.activeUid = uid;
        this.standardsLoadGeneration++;
        this.showAllModules.set(false);
        this.editingPins.set(false);
        this.activeLauncher.set(null);
        this.expiryAlertSummary.set(null);
        this.standardsAlertLoading.set(false);
      }

      if (!uid) {
        this.standardsLoadGeneration++;
        this.expiryAlertSummary.set(null);
        this.standardsAlertLoading.set(false);
        return;
      }

      if (canAccessRouteSegment('results', context)) {
        this.state.ensureApprovedRequestsListener();
      }

      if (canAccessRouteSegment('standards', context)) {
        void this.loadExpiryAlertSummary();
      } else {
        this.standardsLoadGeneration++;
        this.expiryAlertSummary.set(null);
        this.standardsAlertLoading.set(false);
      }
    });
  }

  private async loadExpiryAlertSummary(): Promise<void> {
    const generation = ++this.standardsLoadGeneration;
    this.standardsAlertLoading.set(true);
    try {
      const summary = await this.stdService.getExpiryAlertSummary(30);
      if (generation !== this.standardsLoadGeneration) return;
      this.expiryAlertSummary.set(summary);
    } catch {
      if (generation !== this.standardsLoadGeneration) return;
      this.expiryAlertSummary.set(summarizeStandardExpiryAlerts([], 30, new Date(), true));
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
    !this.state.approvedRequestsReady()
  );

  /** Zone 2: Action items (things the user needs to act on + things waiting on others). */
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
      expiryAlertSummary: this.expiryAlertSummary()
    });
  });

  readonly actionRequiredItems = computed(() =>
    this.actionItems().filter(item => item.kind === 'action')
  );

  readonly waitingItems = computed(() =>
    this.actionItems().filter(item => item.kind === 'waiting')
  );

  /** Zone 3: Continue Working (recent in-progress batches & user-scoped local drafts). */
  readonly continueItems = computed<WorkspaceContinueItem[]>(() => {
    const user = this.auth.currentUser();
    return buildWorkspaceContinueItems({
      uid: user?.uid,
      displayName: user?.displayName,
      accessContext: this.accessContext(),
      approvedRequests: this.state.approvedRequests(),
      localDraftIds: this.readLocalDraftRequestIds(user?.email)
    });
  });

  readonly recentPages = computed(() => this.workspacePrefs.recentlyVisited().slice(0, 4));

  /** Zone 4: Quick Start — up to 6 high-frequency workflow entry points filtered by permissions. */
  readonly quickStartCards = computed<QuickStartCard[]>(() => {
    const context = this.accessContext();
    const candidates: (QuickStartCard & { segment: string })[] = [
      {
        id: 'qs-smart-batch',
        segment: 'smart-batch',
        title: 'Lập mẻ phân tích',
        description: 'Chọn SOP, mẫu và lập phiếu phân tích mới',
        icon: 'fa-layer-group',
        path: '/smart-batch',
        launcherKind: 'smart-batch',
        accentClass: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
      },
      {
        id: 'qs-prep',
        segment: 'prep',
        title: 'Chuẩn bị dung dịch',
        description: 'Tính nhanh khối lượng, thể tích pha chế',
        icon: 'fa-flask-vial',
        path: '/prep',
        launcherKind: 'prep',
        accentClass: 'bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-300'
      },
      {
        id: 'qs-standards',
        segment: canAccessRouteSegment('standard-requests', context) ? 'standard-requests' : 'standards',
        title: canAccessRouteSegment('standard-requests', context) ? 'Sử dụng chất chuẩn' : 'Tra cứu chất chuẩn',
        description: canAccessRouteSegment('standard-requests', context)
          ? 'Gửi yêu cầu mượn hoặc theo dõi chất chuẩn'
          : 'Xem danh mục và thông tin chất chuẩn',
        icon: 'fa-vial-circle-check',
        path: canAccessRouteSegment('standard-requests', context) ? '/standard-requests' : '/standards',
        launcherKind: 'standards',
        accentClass: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300'
      },
      {
        id: 'qs-results',
        segment: 'results',
        title: 'Nhập kết quả',
        description: 'Mở danh sách mẻ để nhập và duyệt kết quả',
        icon: 'fa-square-poll-vertical',
        path: '/results',
        launcherKind: 'results',
        accentClass: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300'
      },
      {
        id: 'qs-documents',
        segment: 'documents',
        title: 'Phiếu giao nhận mẫu',
        description: 'Tìm thư mục hoặc mở nhanh phiếu giao nhận trên Drive',
        icon: 'fa-file-signature',
        path: '/documents',
        launcherKind: 'documents',
        accentClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
      },
      {
        id: 'qs-traceability',
        segment: 'traceability',
        title: 'Truy xuất nguồn gốc',
        description: !context.isStandardAuditMode && canAccessRouteSegment('results', context)
          ? 'Quét QR, tra mã hồ sơ hoặc tìm mẻ theo mã mẫu'
          : 'Quét QR hoặc nhập mã hồ sơ truy xuất nguồn gốc',
        icon: 'fa-route',
        path: '/traceability',
        launcherKind: 'traceability',
        accentClass: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300'
      },
      {
        id: 'qs-result-explorer',
        segment: 'result-explorer',
        title: 'Tra cứu kết quả',
        description: 'Tìm kiếm nhanh kết quả đã công bố',
        icon: 'fa-magnifying-glass',
        path: '/result-explorer',
        accentClass: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
      }
    ];

    return candidates
      .filter(card => canAccessRouteSegment(card.segment, context))
      .slice(0, 6);
  });

  /** Zone 5: Pinned shortcuts for the current user. */
  readonly pinnedItems = this.workspacePrefs.pinnedItems;

  /** Zone 6: Collapsible module directory grouped by domain & access rights. */
  readonly directoryGroups = computed<ResolvedDirectoryGroup[]>(() => {
    const context = this.accessContext();
    return NAVIGATION_GROUPS.map(group => ({
      id: group.id,
      title: group.title,
      items: group.items
        .filter(item => !item.menuHidden && item.id !== 'dashboard')
        .map(item => ({
          ...item,
          isLocked: !canAccessNavigationTarget(item.access, item.denyStandardAuditMode, context)
        }))
        .filter(item => !item.isLocked || this.state.showLockedFeatures())
    })).filter(group => group.items.length > 0);
  });

  openSearch() {
    this.unifiedSearch.openPalette('');
  }

  openOverview() {
    void this.router.navigate(['/overview']);
  }

  handleQuickStart(card: QuickStartCard) {
    if (card.launcherKind) {
      this.activeLauncher.set(card.launcherKind);
      return;
    }
    this.navigateTo(card.path);
  }

  closeLauncher() {
    this.activeLauncher.set(null);
  }

  navigateTo(path: string, queryParams?: Record<string, string>) {
    const target = path.startsWith('/') ? path : `/${path}`;
    void this.router.navigate([target], queryParams ? { queryParams } : undefined);
  }

  navigateCommands(commands: string[]) {
    void this.router.navigate(commands);
  }

  handleLockedDirectoryClick(item: NavigationItem) {
    const label = getNavigationPermissionLabel(
      item.lockPermission || item.access,
      permission => this.auth.getPermissionName(permission)
    );
    this.toast.show(`Cần quyền "${label}" · Liên hệ quản trị viên để được cấp`, 'warning');
  }

  togglePin(event: Event, item: NavigationItem) {
    event.stopPropagation();
    const result = this.workspacePrefs.togglePin(item.id);
    if (!result.changed && result.reason === 'limit') {
      this.toast.show('Bạn chỉ có thể ghim tối đa 6 chức năng. Hãy bỏ ghim một mục trước.', 'warning');
    }
  }

  movePin(event: Event, itemId: string, delta: -1 | 1) {
    event.stopPropagation();
    this.workspacePrefs.movePin(itemId, delta);
  }

  resetPins() {
    this.workspacePrefs.resetPins();
    this.toast.show('Đã khôi phục danh sách ghim mặc định theo quyền tài khoản.', 'info');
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
