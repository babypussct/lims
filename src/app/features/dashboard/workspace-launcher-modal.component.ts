import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
  ViewChild,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { QrGlobalService } from '../../core/services/qr-global.service';
import { StateService } from '../../core/services/state.service';
import { StandardService } from '../standards/standard.service';
import { ReferenceStandard } from '../../core/models/standard.model';
import { NavigationAccessContext, canAccessRouteSegment } from '../../core/layout/navigation.config';
import { AppButtonComponent, AppModalShellComponent } from '../../shared/components/ui';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import {
  LauncherResultBatchOption,
  LauncherSopOption,
  PREP_LAUNCHER_MODES,
  PrepLauncherModeOption,
  WorkspaceLauncherKind,
  buildLauncherResultBatches,
  evaluateStandardLauncherActions,
  filterLauncherSops,
  matchStandardsForLauncher,
  parseStandardQrCapture
} from './workspace-launcher.utils';

@Component({
  selector: 'app-workspace-launcher-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, AppModalShellComponent, AppButtonComponent, SkeletonComponent],
  templateUrl: './workspace-launcher-modal.component.html'
})
export class WorkspaceLauncherModalComponent implements OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly state = inject(StateService);
  private readonly stdService = inject(StandardService);
  private readonly qrService = inject(QrGlobalService);
  private readonly router = inject(Router);

  @Input() set launcherKind(val: WorkspaceLauncherKind | null) {
    const prev = this._kind();
    if (prev !== val) {
      this.cleanupSession();
      this._kind.set(val);
      this.query.set('');
      this.activeIndex.set(0);
      this.qrNotice.set(null);
      this.selectedStandardId.set(null);
      if (val) {
        this.onLauncherOpened(val);
      }
    }
  }
  get launcherKind(): WorkspaceLauncherKind | null {
    return this._kind();
  }

  @Output() closed = new EventEmitter<void>();

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  readonly _kind = signal<WorkspaceLauncherKind | null>(null);
  readonly query = signal('');
  readonly activeIndex = signal(0);
  readonly qrNotice = signal<{ tone: 'info' | 'warning'; text: string } | null>(null);
  private readonly selectedStandardId = signal<string | null>(null);
  readonly selectedStandard = computed(() =>
    this.availableStandardsCatalogue().find(std => std.id === this.selectedStandardId()) ?? null
  );

  readonly standardsLoadState = signal<'idle' | 'loading' | 'ready' | 'partial' | 'error'>('idle');
  readonly prepModes: readonly PrepLauncherModeOption[] = PREP_LAUNCHER_MODES;

  private activeUid: string | null = this.auth.currentUser()?.uid || null;
  private launcherSessionId = 0;
  private qrCaptureDispose: (() => void) | null = null;
  private pendingQrCode: string | null = null;

  private readonly accessContext = computed<NavigationAccessContext>(() => ({
    isAdmin: this.state.isAdmin(),
    isStandardAuditMode: this.auth.isStandardAuditMode(),
    hasPermission: (permission: string) => this.auth.hasPermission(permission)
  }));

  private readonly editCapability = computed(() => {
    const user = this.auth.currentUser();
    return {
      isManager: this.auth.isManager(),
      canRunBatch: this.auth.canRunBatch(),
      permissions: user?.permissions || []
    };
  });

  /** Live standards source synced directly with StandardCacheService. */
  private readonly availableStandardsCatalogue = computed<ReferenceStandard[]>(() => {
    this.stdService.cacheVersion();
    if (!canAccessRouteSegment('standards', this.accessContext())) return [];
    const mem = this.stdService.getCompleteCatalogueFromMemory();
    if (mem) return mem;
    const cached = this.stdService.getAllStandardsFromCache();
    if (cached && cached.length > 0) return cached;
    return this.state.standards();
  });

  readonly filteredSops = computed<LauncherSopOption[]>(() =>
    filterLauncherSops(this.state.sops(), this.query())
  );

  readonly standardMatchResult = computed(() =>
    matchStandardsForLauncher(this.availableStandardsCatalogue(), this.query())
  );

  readonly selectedStandardActions = computed(() => {
    const std = this.selectedStandard();
    if (!std) return null;
    return evaluateStandardLauncherActions(std, this.state.standardRequests(), this.accessContext());
  });

  readonly filteredResultBatches = computed<LauncherResultBatchOption[]>(() => {
    const user = this.auth.currentUser();
    return buildLauncherResultBatches({
      approvedRequests: this.state.approvedRequests(),
      rawQuery: this.query(),
      uid: user?.uid,
      displayName: user?.displayName,
      userEmail: user?.email,
      editCapability: this.editCapability(),
      localDraftIds: this.readLocalDraftRequestIds(user?.email)
    });
  });

  readonly resultSopFilterOptions = computed<LauncherSopOption[]>(() => {
    if (this._kind() !== 'results') return [];
    return filterLauncherSops(this.state.sops(), this.query(), 6);
  });

  readonly resultsHydrating = computed(() =>
    this._kind() === 'results' &&
    !!this.auth.currentUser()?.uid &&
    !this.state.approvedRequestsReady()
  );

  readonly modalMeta = computed(() => {
    const kind = this._kind();
    const context = this.accessContext();
    switch (kind) {
      case 'smart-batch':
        return {
          title: 'Lập mẻ phân tích',
          description: 'Chọn nhanh SOP để điền sẵn khi mở màn hình Lập mẻ phân tích.',
          directLabel: 'Mở thẳng Lập mẻ',
          directPath: '/smart-batch',
          searchPlaceholder: 'Tìm theo tên SOP, mã quy trình hoặc danh mục...'
        };
      case 'prep':
        return {
          title: 'Chuẩn bị dung dịch',
          description: 'Chọn tình huống tính toán pha chế để mở đúng chế độ.',
          directLabel: 'Mở thẳng Chuẩn bị dung dịch',
          directPath: '/prep',
          searchPlaceholder: ''
        };
      case 'standards': {
        const directPath = canAccessRouteSegment('standard-requests', context)
          ? '/standard-requests'
          : '/standards';
        return {
          title: canAccessRouteSegment('standard-requests', context) ? 'Sử dụng chất chuẩn' : 'Tra cứu chất chuẩn',
          description: 'Quét mã QR hoặc tìm tên, mã nội bộ, số lô để mở đúng thao tác.',
          directLabel: directPath === '/standard-requests' ? 'Mở thẳng Yêu cầu chuẩn' : 'Mở danh mục chuẩn',
          directPath,
          searchPlaceholder: 'Tìm tên chuẩn, mã nội bộ, số lô, CAS hoặc quét QR...'
        };
      }
      case 'results':
        return {
          title: 'Nhập & xem kết quả',
          description: 'Chọn mẻ cần thao tác hoặc lọc nhanh danh sách kết quả theo SOP.',
          directLabel: 'Mở thẳng Danh sách kết quả',
          directPath: '/results',
          searchPlaceholder: 'Tìm theo tên SOP, mã mẻ, mã mẫu hoặc KTV...'
        };
      default:
        return { title: '', description: '', directLabel: '', directPath: '/dashboard', searchPlaceholder: '' };
    }
  });

  constructor() {
    // Shared-device safety: close launcher and invalidate all pending QR/async sessions on account switch.
    effect(() => {
      const uid = this.auth.currentUser()?.uid || null;
      if (uid === this.activeUid) return;
      this.activeUid = uid;
      if (this._kind()) {
        this.close();
      } else {
        this.cleanupSession();
      }
    });
  }

  ngOnDestroy() {
    this.cleanupSession();
  }

  private onLauncherOpened(kind: WorkspaceLauncherKind) {
    const sessionId = ++this.launcherSessionId;
    const context = this.accessContext();

    if (kind === 'standards' && canAccessRouteSegment('standards', context)) {
      void this.ensureStandardsCatalogue(sessionId, false);
    }
    if (kind === 'results' && canAccessRouteSegment('results', context)) {
      this.state.ensureApprovedRequestsListener();
    }

    if (kind !== 'prep') {
      setTimeout(() => {
        if (sessionId === this.launcherSessionId && this._kind() === kind) {
          this.searchInput?.nativeElement?.focus();
        }
      }, 60);
    }
  }

  private async ensureStandardsCatalogue(sessionId: number, forceRefresh: boolean): Promise<void> {
    if (!forceRefresh && this.stdService.getCompleteCatalogueFromMemory()) {
      this.standardsLoadState.set('ready');
      return;
    }

    this.standardsLoadState.set('loading');
    try {
      await this.stdService.getCompleteCatalogue({ allowStale: !forceRefresh, forceRefresh });
      if (sessionId !== this.launcherSessionId || this._kind() !== 'standards') return;
      if (!this.stdService.getCompleteCatalogueFromMemory()) {
        this.standardsLoadState.set(this.availableStandardsCatalogue().length ? 'partial' : 'error');
        return;
      }
      this.standardsLoadState.set('ready');
      if (this.pendingQrCode && this.query() === this.pendingQrCode) {
        this.handleCapturedStandardCode(this.pendingQrCode);
      }
    } catch {
      if (sessionId !== this.launcherSessionId || this._kind() !== 'standards') return;
      const hasPartial = this.availableStandardsCatalogue().length > 0;
      this.standardsLoadState.set(hasPartial ? 'partial' : 'error');
    }
  }

  retryLoadStandards() {
    const sessionId = this.launcherSessionId;
    void this.ensureStandardsCatalogue(sessionId, true);
  }

  startQrScan() {
    if (this._kind() !== 'standards') return;
    this.disposeQrCapture();
    this.pendingQrCode = null;
    this.selectedStandardId.set(null);
    this.query.set('');
    this.activeIndex.set(0);
    this.qrNotice.set(null);

    const sessionId = this.launcherSessionId;
    const expectedUid = this.auth.currentUser()?.uid || null;

    this.qrCaptureDispose = this.qrService.startScanForCapture(
      (rawValue) => {
        this.qrCaptureDispose = null;
        if (sessionId !== this.launcherSessionId || this._kind() !== 'standards') return;
        if ((this.auth.currentUser()?.uid || null) !== expectedUid) return;
        this.handleCapturedStandardCode(rawValue);
      },
      () => {
        this.qrCaptureDispose = null;
      }
    );
  }

  private handleCapturedStandardCode(rawValue: string) {
    this.pendingQrCode = null;
    this.selectedStandardId.set(null);
    const parsed = parseStandardQrCapture(rawValue);
    if (!parsed) {
      this.qrNotice.set({ tone: 'warning', text: 'Mã QR trống hoặc không hợp lệ. Vui lòng thử quét lại.' });
      return;
    }

    this.query.set(parsed);
    this.activeIndex.set(0);

    const catalogue = this.stdService.getCompleteCatalogueFromMemory();
    if (!catalogue) {
      this.pendingQrCode = parsed;
      this.qrNotice.set({ tone: 'warning', text: 'Chưa thể xác nhận mã QR khi danh mục chuẩn chưa tải đầy đủ. Vui lòng tải lại danh mục.' });
      if (this.standardsLoadState() === 'ready') this.retryLoadStandards();
      return;
    }
    this.pendingQrCode = null;
    const match = matchStandardsForLauncher(catalogue, parsed);
    if (match.exactMatches.length === 1) {
      this.selectedStandardId.set(match.exactMatches[0].id);
      this.qrNotice.set({ tone: 'info', text: `Đã nhận diện mã "${parsed}". Chọn thao tác bên dưới.` });
    } else if (match.ambiguousExact) {
      this.selectedStandardId.set(null);
      this.qrNotice.set({
        tone: 'warning',
        text: `Mã "${parsed}" trùng với ${match.exactMatches.length} lô chuẩn. Hãy chọn đúng lô bên dưới hoặc quét lại.`
      });
    } else if (match.matches.length > 0) {
      this.selectedStandardId.set(null);
      this.qrNotice.set({ tone: 'info', text: `Tìm thấy ${match.matches.length} lô phù hợp với "${parsed}".` });
    } else {
      this.selectedStandardId.set(null);
      this.qrNotice.set({ tone: 'warning', text: `Không tìm thấy chất chuẩn cho mã "${parsed}". Vui lòng kiểm tra mã hoặc quét lại.` });
    }
  }

  onQueryChange(value: string) {
    this.pendingQrCode = null;
    this.query.set(value);
    this.activeIndex.set(0);
    if (this._kind() === 'standards') {
      this.selectedStandardId.set(null);
      this.qrNotice.set(null);
    }
  }

  onKeydown(event: KeyboardEvent) {
    if (event.isComposing) return;
    const count = this.currentSelectableCount();
    if (count === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.activeIndex.update(i => (i + 1) % count);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.activeIndex.update(i => (i - 1 + count) % count);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.activateIndex(this.activeIndex());
    }
  }

  private currentSelectableCount(): number {
    switch (this._kind()) {
      case 'smart-batch': return this.filteredSops().length;
      case 'prep': return this.prepModes.length;
      case 'standards': return this.selectedStandard() ? 0 : this.standardMatchResult().matches.length;
      case 'results': return this.filteredResultBatches().length;
      default: return 0;
    }
  }

  private activateIndex(index: number) {
    const kind = this._kind();
    if (kind === 'smart-batch') {
      const sop = this.filteredSops()[index];
      if (sop) this.launchSmartBatch(sop.id);
    } else if (kind === 'prep') {
      const mode = this.prepModes[index];
      if (mode) this.launchPrepMode(mode.id);
    } else if (kind === 'standards') {
      const std = this.standardMatchResult().matches[index];
      if (std) this.selectStandard(std);
    } else if (kind === 'results') {
      const batch = this.filteredResultBatches()[index];
      if (batch) this.launchResultBatch(batch);
    }
  }

  launchSmartBatch(sopId: string) {
    this.close();
    void this.router.navigate(['/smart-batch'], { queryParams: { sopId } });
  }

  launchPrepMode(mode: PrepLauncherModeOption['id']) {
    this.close();
    void this.router.navigate(['/prep'], { queryParams: { mode } });
  }

  selectStandard(std: ReferenceStandard) {
    this.pendingQrCode = null;
    this.selectedStandardId.set(std.id);
  }

  clearSelectedStandard() {
    this.selectedStandardId.set(null);
    setTimeout(() => this.searchInput?.nativeElement?.focus(), 30);
  }

  launchStandardAction(commands: string[], queryParams?: Record<string, string>) {
    this.close();
    void this.router.navigate(commands, queryParams ? { queryParams } : undefined);
  }

  launchResultBatch(batch: LauncherResultBatchOption) {
    this.close();
    void this.router.navigate(batch.commands);
  }

  launchResultsBySop(sopId: string) {
    this.close();
    void this.router.navigate(['/results'], { queryParams: { sopId } });
  }

  openDirectModule() {
    const path = this.modalMeta().directPath;
    this.close();
    void this.router.navigate([path]);
  }

  openStandardsDirectoryWithQuery() {
    const search = this.query().trim();
    this.close();
    void this.router.navigate(['/standards'], search ? { queryParams: { search } } : undefined);
  }

  close() {
    this.cleanupSession();
    this._kind.set(null);
    this.query.set('');
    this.activeIndex.set(0);
    this.qrNotice.set(null);
    this.selectedStandardId.set(null);
    this.closed.emit();
  }

  private cleanupSession() {
    this.pendingQrCode = null;
    this.launcherSessionId++;
    this.disposeQrCapture();
  }

  private disposeQrCapture() {
    if (this.qrCaptureDispose) {
      const dispose = this.qrCaptureDispose;
      this.qrCaptureDispose = null;
      dispose();
    }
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
