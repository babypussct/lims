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
import { NavigationAccessContext, canAccessRouteSegment, normalizeVietnameseSearchText } from '../../core/layout/navigation.config';
import { AppButtonComponent, AppModalShellComponent } from '../../shared/components/ui';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import {
  LauncherSopOption,
  LauncherTraceBatchMatch,
  PREP_LAUNCHER_MODES,
  PrepLauncherModeOption,
  WorkspaceLauncherKind,
  analyzeTraceabilityLauncherInput,
  evaluateStandardLauncherActions,
  filterLauncherSops,
  matchSampleBatchesForTraceability,
  matchStandardsForLauncher,
  parseStandardQrCapture,
  parseTraceabilityQrCapture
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
  private readonly remoteStandardMatches = signal<ReferenceStandard[]>([]);
  readonly prepModes: readonly PrepLauncherModeOption[] = PREP_LAUNCHER_MODES;

  private activeUid: string | null = this.auth.currentUser()?.uid || null;
  private launcherSessionId = 0;
  private qrCaptureDispose: (() => void) | null = null;
  private pendingQrCode: string | null = null;
  private standardsDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly accessContext = computed<NavigationAccessContext>(() => ({
    isAdmin: this.state.isAdmin(),
    isStandardAuditMode: this.auth.isStandardAuditMode(),
    isStandardsAccount: this.auth.isStandardsAccount(),
    hasPermission: (permission: string) => this.auth.hasPermission(permission)
  }));

  /**
   * Warm local standards synced with StandardCacheService merged with any bounded
   * on-demand query/QR hits for the active launcher session.
   */
  private readonly availableStandardsCatalogue = computed<ReferenceStandard[]>(() => {
    this.stdService.cacheVersion();
    if (!canAccessRouteSegment('standards', this.accessContext())) return [];
    const mem = this.stdService.getCompleteCatalogueFromMemory();
    if (mem) return mem;

    const cached = this.stdService.getAllStandardsFromCache();
    const stateStandards = this.state.standards();
    const remote = this.remoteStandardMatches();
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

  readonly hasWarmStandardsCache = computed(() => {
    this.stdService.cacheVersion();
    return this.stdService.isOperationalStandardsCacheReady();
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

  // Traceability launcher signals
  readonly isAuditMode = computed(() => this.auth.isStandardAuditMode());
  readonly canSearchSampleBatches = computed(() =>
    !this.isAuditMode() && canAccessRouteSegment('results', this.accessContext())
  );
  readonly canViewResultExplorer = computed(() =>
    canAccessRouteSegment('result-explorer', this.accessContext())
  );
  readonly canViewStandardsDirectory = computed(() =>
    canAccessRouteSegment('standards', this.accessContext())
  );
  readonly traceInput = computed(() => analyzeTraceabilityLauncherInput(this.query()));
  readonly traceSampleMatches = computed<LauncherTraceBatchMatch[]>(() =>
    matchSampleBatchesForTraceability(this.state.approvedRequests(), this.query(), this.accessContext())
  );
  readonly traceHydrating = computed(() =>
    this._kind() === 'traceability' &&
    this.canSearchSampleBatches() &&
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
      case 'standards':
        return {
          title: 'Chất chuẩn đối chiếu',
          description: 'Quét mã QR hoặc tìm tên, mã nội bộ, số lô để xem chi tiết hoặc thao tác nhanh.',
          directLabel: 'Mở danh mục chất chuẩn',
          directPath: '/standards',
          searchPlaceholder: 'Tìm tên chuẩn, mã nội bộ, số lô, CAS hoặc quét QR...'
        };
      case 'traceability':
        return {
          title: 'Truy xuất nguồn gốc',
          description: context.isStandardAuditMode
            ? 'Quét mã QR hoặc nhập mã hồ sơ truy xuất (TRC-, REQ-, LOG-...) trong phạm vi Audit.'
            : 'Quét mã QR, nhập mã hồ sơ (TRC-, REQ-, LOG-...) hoặc tìm theo mã mẫu trong các mẻ gần đây.',
          directLabel: 'Mở thẳng Truy xuất nguồn gốc',
          directPath: '/traceability',
          searchPlaceholder: context.isStandardAuditMode
            ? 'Nhập mã hồ sơ (TRC-, REQ-, LOG-...) hoặc quét QR...'
            : 'Nhập mã hồ sơ (TRC-, REQ-, LOG-...), mã mẫu hoặc quét QR...'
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
      this.remoteStandardMatches.set([]);
      this.standardsLoadState.set(this.stdService.isOperationalStandardsCacheReady() ? 'ready' : 'idle');
    }
    if (kind === 'traceability' && this.canSearchSampleBatches()) {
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

  private scheduleBoundedStandardsSearch(rawQuery: string): void {
    this.clearStandardsDebounce();
    if (!canAccessRouteSegment('standards', this.accessContext())) return;

    if (this.stdService.isOperationalStandardsCacheReady()) {
      this.standardsLoadState.set('ready');
      return;
    }

    const normalized = normalizeVietnameseSearchText(rawQuery);
    if (normalized.length < 2) {
      this.remoteStandardMatches.set([]);
      this.standardsLoadState.set('idle');
      return;
    }

    const sessionId = this.launcherSessionId;
    const expectedUid = this.auth.currentUser()?.uid || null;
    this.standardsDebounceTimer = setTimeout(() => {
      this.standardsDebounceTimer = null;
      void this.runBoundedStandardsSearch(rawQuery, sessionId, expectedUid, false);
    }, 300);
  }

  private async runBoundedStandardsSearch(
    rawQuery: string,
    sessionId: number,
    expectedUid: string | null,
    forceRefresh: boolean
  ): Promise<void> {
    const normalized = normalizeVietnameseSearchText(rawQuery);
    if (normalized.length < 2) {
      this.standardsLoadState.set(this.stdService.isOperationalStandardsCacheReady() ? 'ready' : 'idle');
      return;
    }

    this.standardsLoadState.set('loading');
    try {
      const result = await this.stdService.searchOperationalStandards(rawQuery, {
        limit: 15,
        forceRefresh
      });
      if (
        sessionId !== this.launcherSessionId ||
        this._kind() !== 'standards' ||
        (this.auth.currentUser()?.uid || null) !== expectedUid ||
        normalizeVietnameseSearchText(this.query()) !== normalized
      ) {
        return;
      }
      this.remoteStandardMatches.set(result.items);
      this.standardsLoadState.set('ready');
    } catch {
      if (
        sessionId !== this.launcherSessionId ||
        this._kind() !== 'standards' ||
        (this.auth.currentUser()?.uid || null) !== expectedUid
      ) {
        return;
      }
      const hasLocal = this.availableStandardsCatalogue().length > 0;
      this.standardsLoadState.set(hasLocal ? 'partial' : 'error');
    }
  }

  retryLoadStandards() {
    const sessionId = this.launcherSessionId;
    const expectedUid = this.auth.currentUser()?.uid || null;
    if (this.pendingQrCode) {
      void this.resolveCapturedStandardCode(this.pendingQrCode, sessionId, expectedUid, true);
      return;
    }
    if (normalizeVietnameseSearchText(this.query()).length >= 2) {
      void this.runBoundedStandardsSearch(this.query(), sessionId, expectedUid, true);
    }
  }

  startQrScan() {
    const activeKind = this._kind();
    if (activeKind !== 'standards' && activeKind !== 'traceability') return;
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
        if (sessionId !== this.launcherSessionId || this._kind() !== activeKind) return;
        if ((this.auth.currentUser()?.uid || null) !== expectedUid) return;
        if (activeKind === 'standards') {
          this.handleCapturedStandardCode(rawValue);
        } else {
          this.handleCapturedTraceabilityCode(rawValue);
        }
      },
      () => {
        this.qrCaptureDispose = null;
      }
    );
  }

  private handleCapturedStandardCode(rawValue: string) {
    this.clearStandardsDebounce();
    this.pendingQrCode = null;
    this.selectedStandardId.set(null);
    const parsed = parseStandardQrCapture(rawValue);
    if (!parsed) {
      this.qrNotice.set({ tone: 'warning', text: 'Mã QR trống hoặc không hợp lệ. Vui lòng thử quét lại.' });
      return;
    }

    this.query.set(parsed);
    this.activeIndex.set(0);
    this.pendingQrCode = parsed;

    const sessionId = this.launcherSessionId;
    const expectedUid = this.auth.currentUser()?.uid || null;
    void this.resolveCapturedStandardCode(parsed, sessionId, expectedUid, false);
  }

  private async resolveCapturedStandardCode(
    parsed: string,
    sessionId: number,
    expectedUid: string | null,
    forceRefresh: boolean
  ): Promise<void> {
    this.standardsLoadState.set('loading');
    this.qrNotice.set({ tone: 'info', text: `Đang đối chiếu mã "${parsed}"...` });

    try {
      const match = await this.stdService.lookupStandardByCode(parsed, { forceRefresh });
      if (
        sessionId !== this.launcherSessionId ||
        this._kind() !== 'standards' ||
        (this.auth.currentUser()?.uid || null) !== expectedUid ||
        this.pendingQrCode !== parsed
      ) {
        return;
      }

      this.pendingQrCode = null;
      this.remoteStandardMatches.set(match.matches);
      this.standardsLoadState.set('ready');

      if (match.exactMatches.length === 1 && match.authoritative && !match.truncated && !match.ambiguousExact) {
        this.selectedStandardId.set(match.exactMatches[0].id);
        this.qrNotice.set({ tone: 'info', text: `Đã nhận diện mã "${parsed}". Chọn thao tác bên dưới.` });
      } else if (match.exactMatches.length === 1) {
        this.selectedStandardId.set(null);
        this.qrNotice.set({
          tone: 'warning',
          text: `Tìm thấy 1 lô khớp "${parsed}", nhưng chưa thể loại trừ hoàn toàn mã trùng (${match.uniquenessWarning || 'vui lòng xác nhận thủ công'}). Chọn đúng lô bên dưới hoặc mở Danh mục Chất chuẩn.`
        });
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
    } catch {
      if (
        sessionId !== this.launcherSessionId ||
        this._kind() !== 'standards' ||
        (this.auth.currentUser()?.uid || null) !== expectedUid ||
        this.pendingQrCode !== parsed
      ) {
        return;
      }
      this.standardsLoadState.set('error');
      this.qrNotice.set({
        tone: 'warning',
        text: `Không thể tra cứu mã "${parsed}" lúc này. Vui lòng thử lại hoặc mở Danh mục Chất chuẩn.`
      });
    }
  }

  private handleCapturedTraceabilityCode(rawValue: string) {
    const parsed = parseTraceabilityQrCapture(rawValue);
    if (parsed.kind === 'invalid') {
      this.qrNotice.set({ tone: 'warning', text: 'Mã QR trống hoặc không hợp lệ. Vui lòng thử quét lại.' });
      return;
    }

    if (parsed.kind === 'record') {
      this.launchTraceRecord(parsed.code);
      return;
    }

    this.query.set(parsed.value);
    this.activeIndex.set(0);
    if (!this.canSearchSampleBatches()) {
      this.qrNotice.set({
        tone: 'warning',
        text: `Mã "${parsed.value}" chưa đúng định dạng mã hồ sơ truy xuất. Hãy nhập mã hồ sơ hoặc quét QR truy xuất.`
      });
    } else {
      this.qrNotice.set({
        tone: 'info',
        text: `Đã nhận mã "${parsed.value}". Đang đối chiếu với các mẻ gần đây đã tải.`
      });
    }
  }

  onQueryChange(value: string) {
    this.pendingQrCode = null;
    this.query.set(value);
    this.activeIndex.set(0);
    if (this._kind() === 'standards') {
      this.selectedStandardId.set(null);
      this.qrNotice.set(null);
      this.scheduleBoundedStandardsSearch(value);
    } else if (this._kind() === 'traceability') {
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
      case 'traceability':
        return (this.traceInput().preferredRecord ? 1 : 0) + this.traceSampleMatches().length;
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
    } else if (kind === 'traceability') {
      const input = this.traceInput();
      if (input.preferredRecord && input.recordCode) {
        if (index === 0) {
          this.launchTraceRecord(input.recordCode);
          return;
        }
        const batch = this.traceSampleMatches()[index - 1];
        if (batch) this.launchTraceCommands(batch.traceRoute);
      } else {
        const batch = this.traceSampleMatches()[index];
        if (batch) this.launchTraceCommands(batch.traceRoute);
      }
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

  launchTraceRecord(code: string) {
    this.close();
    void this.router.navigate(['/traceability', code]);
  }

  launchTraceCommands(commands: string[]) {
    this.close();
    void this.router.navigate(commands);
  }

  openResultExplorer() {
    this.close();
    void this.router.navigate(['/result-explorer']);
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
    this.clearStandardsDebounce();
    this.pendingQrCode = null;
    this.remoteStandardMatches.set([]);
    this.launcherSessionId++;
    this.disposeQrCapture();
  }

  private clearStandardsDebounce() {
    if (this.standardsDebounceTimer !== null) {
      clearTimeout(this.standardsDebounceTimer);
      this.standardsDebounceTimer = null;
    }
  }

  private disposeQrCapture() {
    if (this.qrCaptureDispose) {
      const dispose = this.qrCaptureDispose;
      this.qrCaptureDispose = null;
      dispose();
    }
  }
}
