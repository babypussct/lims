import { ReportBulkPrintComponent } from './components/report-bulk-print.component';
import { getPublishedReportPdfUrl, ReportCardProjection } from './services/result-reports-projection';
import { Component, inject, signal, OnInit, OnDestroy, computed, effect, HostListener, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { StateService } from '../../core/services/state.service';
import { ResultService } from './services/result.service';
import { publicationInputSignature } from './services/report-request-id';
import { publicationJobPayload } from './services/report-publication-job';
import { MasterTargetService } from '../targets/master-target.service';
import { AnalysisResultDraft } from '../../core/models/analysis-result.model';
import { Sop } from '../../core/models/sop.model';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmationService } from '../../core/services/confirmation.service';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import {
  resolveConfigKey,
  ANGULAR_SOP_CONFIG,
  SOP914_TBVTV_THUC_PHAM_TEMPLATE_DOC_IDS,
  SOP914_TBVTV_THUC_PHAM_TEMPLATE_URLS
} from './config/sop-configs';
import { getSafeGoogleUrl, getSafeGooglePreviewUrl, formatSampleList } from '../../shared/utils/utils';
import { timestampToDate, timestampToLocalDateKey } from '../../shared/utils/timestamp';
import { GenerateReportPayload } from '../../core/services/report.service';
import { PrintService } from '../../core/services/print.service';
import { BatchWorksheetService } from '../../core/services/batch-worksheet.service';
import { worksheetReference } from '../../shared/utils/batch-worksheet';
import { ReloadSafetyService } from '../../core/services/reload-safety.service';
import { openInNewTab } from '../../shared/utils/browser-navigation';
import { Subject, Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { AuthService } from '../../core/services/auth.service';
import { SopDraftFactoryService } from './services/sop-draft-factory.service';
import {
  SopReassignmentPreview,
  SopReassignmentService
} from './services/sop-reassignment.service';
import { getReassignmentSamples, getSopReassignmentBlockReason, getSopReassignmentSourceSignature, SopReassignmentOption } from './services/sop-reassignment.utils';
import { 
  buildTrifluralinPdfPayload, 
  buildFipronilPdfPayload, 
  buildDichlorvosPdfPayload, 
  buildDefaultSopPdfPayload,
  buildUnifiedType3bPdfPayload,
  buildChloroformPdfPayload
} from './result-pdf-helper';
import { buildPublishPreflightSummary, PublishPreflightSummary } from './result-preflight';
import {
  buildLivePreflightState,
  LivePreflightState,
  PreflightActionItem,
  resolvePublishPreflightConfig,
} from './result-preflight-ui';
import { buildBatchReportsProjection } from './services/result-reports-projection';
import { buildReportCoverage } from './report-completion.utils';
import {
  canUserEditResults,
  evaluateResultWriteGuard,
  isRunActivelyLockedByOthers,
  ResultEditCapability,
  ResultWriteOperation
} from './services/result-write-guard';

// Refactored sub-components
import { ResultPrefixTabsComponent } from './components/result-prefix-tabs.component';
import { ResultRunMetadataComponent } from './components/result-run-metadata.component';
import { ResultEntryStatusBannerComponent } from './components/result-entry-status-banner.component';
import { ResultPdfReportPaneComponent, PdfPaneModalEvent } from './components/result-pdf-report-pane.component';
import { ResultEntryHeaderComponent } from './components/result-entry-header.component';
import { SopEntryOutletComponent } from './components/sop-entry-outlet.component';
import { ExcelResultImportModalComponent } from './components/excel-result-import-modal.component';
import { ReportPublishProgressModalComponent, ReportPublishState } from './components/report-publish-progress-modal.component';
import { AppButtonComponent, AppEmptyStateComponent, AppModalShellComponent } from '../../shared/components/ui';

type AutoSaveStatus = 'synced' | 'modified' | 'saving' | 'error';

interface AutoSaveEnvelope {
  draft: AnalysisResultDraft;
  generation: number;
  revision: number;
}

@Component({
  selector: 'app-result-entry',
  standalone: true,
  imports: [ReportBulkPrintComponent,
    CommonModule, 
    RouterModule,
    SkeletonComponent,
    // Refactored sub-components
    ResultPrefixTabsComponent,
    ResultRunMetadataComponent,
    ResultEntryStatusBannerComponent,
    ResultPdfReportPaneComponent,
    ResultEntryHeaderComponent,
    SopEntryOutletComponent,
    ExcelResultImportModalComponent,
    ReportPublishProgressModalComponent,
    AppButtonComponent,
    AppEmptyStateComponent,
    AppModalShellComponent
  ],
  templateUrl: './result-entry.component.html'
})
export class ResultEntryComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private state = inject(StateService);
  private resultService = inject(ResultService);
  private toast = inject(ToastService);
  private confirmation = inject(ConfirmationService);
  private sanitizer = inject(DomSanitizer);
  private masterService = inject(MasterTargetService);
  private auth = inject(AuthService);
  private draftFactory = inject(SopDraftFactoryService);
  private sopReassignment = inject(SopReassignmentService);
  private reloadSafety = inject(ReloadSafetyService);
  printService = inject(PrintService);
  readonly worksheets = inject(BatchWorksheetService);
  printWorksheet(): void { const request = this.run(); if (request) void this.worksheets.open([worksheetReference(request)]); }

  // Locking mechanism variables
  private heartbeatInterval: any;
  private hasUnsavedChangesActivity = false;
  private previousLockedBy: string | null = null;

  canEditResults = computed(() => canUserEditResults(this.getEditCapability()));

  isReadOnly = computed(() => {
    if (!this.canEditResults()) return true;
    const d = this.draft();
    const r = this.run();
    const user = this.auth.currentUser();

    if (d?.status === 'completed') return true;
    return isRunActivelyLockedByOthers(r, user?.email);
  });

  lockedByOthers = computed(() => {
    const r = this.run();
    const user = this.auth.currentUser();
    return isRunActivelyLockedByOthers(r, user?.email);
  });

  private getEditCapability(): ResultEditCapability {
    return {
      isManager: this.auth.isManager(),
      canRunBatch: this.auth.canRunBatch(),
      canApprove: this.auth.canApprove(),
      permissions: this.auth.userPermissions()
    };
  }

  private assertWriteAllowed(operation: ResultWriteOperation, showToast = true): boolean {
    const guard = evaluateResultWriteGuard({
      capability: this.getEditCapability(),
      userEmail: this.auth.currentUser()?.email,
      run: this.run(),
      draftStatus: this.draft()?.status,
      isPublishing: this.isPublishing(),
      operation
    });
    if (!guard.allowed && showToast && guard.reason) {
      this.toast.show(guard.reason, 'error');
    }
    return guard.allowed;
  }

  convertToDate(timestamp: any): Date | null {
    return timestampToDate(timestamp);
  }

  @HostListener('document:keyup')
  @HostListener('document:click')
  onUserActivity() {
    this.hasUnsavedChangesActivity = true;
  }

  @HostListener('window:beforeunload', ['$event'])
  unloadNotification($event: any) {
    if (this.autoSaveStatus() !== 'synced') {
      $event.returnValue = true;
    }
    this.releaseLockIfNeeded();
  }

  private releaseLockIfNeeded() {
    if (!this.canEditResults()) return;
    const r = this.run();
    const user = this.auth.currentUser();
    if (r && user && r.lockedBy?.toLowerCase() === user.email.toLowerCase()) {
      this.resultService.releaseLock(this.requestId);
    }
  }

  masterTargets = signal<any[]>([]);

  requestId = '';
  
  isLoading = signal(true);
  isSavingDraft = signal(false);
  isPublishing = signal(false);
  recentPublishedReports = signal<ReportCardProjection[]>([]);
  recentPublishSamples = signal<string[]>([]);
  recentPublishExpected = signal(0);
  publishProgressOpen = signal(false);
  publishProgressState = signal<ReportPublishState>('working');
  publishStepIndex = signal(0);
  publishElapsedSeconds = signal(0);
  publishChunkIndex = signal(1);
  publishChunkCount = signal(1);
  publishError = signal('');
  publishPlanChunks = signal<string[][]>([]);
  private publishPlan: { requestId: string; signature: string; committedSignature?: string; retryRevision?: string; batchCode: string; sop: string; chunks: { samples: string[]; draft: AnalysisResultDraft; payload: GenerateReportPayload; prefix: string }[] } | null = null;
  expiredPublicationId = signal<string | null>(null);
  private publishRetryChunkIndex = 0;
  private publishStartedAt = 0;
  private publishElapsedTimer: ReturnType<typeof setInterval> | null = null;
  isReassigningSop = signal(false);
  isProcessing = computed(() => this.isSavingDraft() || this.isPublishing() || this.isReassigningSop());
  formIsReadOnly = computed(() => this.isReadOnly() || this.isProcessing());

  // Auto-save state
  autoSaveStatus = signal<AutoSaveStatus>('synced');
  lastSavedAt = signal<Date | null>(null);
  renderDraftForm = signal(true);
  private draftChangeSubject = new Subject<AutoSaveEnvelope>();
  private autoSaveSub?: Subscription;
  private autoSaveGeneration = 0;
  private autoSaveRevision = 0;
  private lastSavedRevision = 0;
  private autoSavePaused = false;
  private autoSaveQueue: Promise<void> = Promise.resolve();
  private completionReconcileChecked = false;
  private lockAcquireInFlight = false;
  private isTakingOverLock = false;

  // Emergency feature toggle for the new modular strategy architecture
  readonly ENABLE_MODULAR_SOPS = true;

  // Approved request (run)
  run = signal<any | null>(null);
  
  // Draft data matching AnalysisResultDraft model
  draft = signal<AnalysisResultDraft | null>(null);

  // SOP configuration matching ANGULAR_SOP_CONFIG keys
  config = signal<any | null>(null);

  // Resolved config key (vd: 'trifluralin-gcms') — dùng để gửi sang GAS
  configKey = signal<string | null>(null);

  // Sub-collection history signal
  historyList = signal<any[]>([]);
  showResetModal = signal(false);
  showSopReassignmentModal = signal(false);
  sopReassignmentCandidates = signal<Sop[]>([]);
  sopReassignmentUnavailableOptions = signal<SopReassignmentOption[]>([]);
  selectedReassignmentSopId = signal('');
  sopReassignmentPreview = signal<SopReassignmentPreview | null>(null);
  sopReassignmentNote = signal('');
  sopReassignmentError = signal('');
  isLoadingSopReassignment = signal(false);
  sopReassignmentScope = signal<'all' | 'selected'>('all');
  selectedReassignmentSamples = signal<string[]>([]);
  reassignmentSampleSearch = signal('');
  reassignmentSamples = computed(() => this.run() ? getReassignmentSamples(this.run()) : []);
  visibleReassignmentSamples = computed(() => this.reassignmentSamples().filter(sample =>
    sample.toLocaleLowerCase('vi').includes(this.reassignmentSampleSearch().trim().toLocaleLowerCase('vi'))));
  private sopReassignmentLoadId = 0;
  showPreflightModal = signal(false);
  excelImportFile = signal<File | null>(null);
  preflightSummary = signal<PublishPreflightSummary | null>(null);
  resetConfirmText = signal('');
  isMetadataExpanded = signal(false);

  // Actions dropdown toggle (click-based instead of hover)
  showActionsMenu = signal(false);
  private sopReassignmentRouteRequested = false;

  // Workspace Split-Pane, Focus Mode & Live Preflight
  isFocusMode = this.state.focusMode;
  isPdfPaneOpen = signal(false);
  pdfPaneInitialTab = signal<'preview' | 'reports'>('preview');
  selectedPdfReportId = signal('');
  focusedSampleCode = signal('');
  workspaceWidth = signal(typeof window !== 'undefined' ? window.innerWidth : 1280);
  canSplitSideBySide = computed(() => this.workspaceWidth() >= 1120);
  private workspaceResizeObserver?: ResizeObserver;
  private preflightJumpTimers: ReturnType<typeof setTimeout>[] = [];

  @ViewChild('workspaceContainer')
  set workspaceContainerRef(el: ElementRef<HTMLElement> | undefined) {
    this.workspaceResizeObserver?.disconnect();
    this.workspaceResizeObserver = undefined;
    if (!el) return;
    const measure = () => {
      const w = el.nativeElement.clientWidth;
      if (w > 0) this.workspaceWidth.set(w);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      this.workspaceResizeObserver = new ResizeObserver(entries => {
        const width = entries[0]?.contentRect?.width;
        if (typeof width === 'number' && width > 0) {
          this.workspaceWidth.set(width);
        }
      });
      this.workspaceResizeObserver.observe(el.nativeElement);
    }
  }

  @HostListener('window:lims-active-sample-changed', ['$event'])
  onChildActiveSampleChanged(event: Event) {
    const sampleCode = (event as CustomEvent<{ sampleCode?: string }>).detail?.sampleCode;
    if (typeof sampleCode === 'string' && sampleCode) {
      this.focusedSampleCode.set(sampleCode);
    }
  }

  toggleFocusMode() {
    this.state.toggleFocusMode();
  }

  togglePdfPane() {
    if (!this.isPdfPaneOpen()) {
      this.pdfPaneInitialTab.set('preview');
    }
    this.isPdfPaneOpen.update(v => !v);
  }

  openReportsHistoryPane() {
    this.pdfPaneInitialTab.set('reports');
    this.isPdfPaneOpen.set(true);
  }

  closePdfPane() {
    this.isPdfPaneOpen.set(false);
  }

  onPdfPaneModalPreview(event: PdfPaneModalEvent) {
    this.openPdfPreview(
      event.pdfUrl,
      event.docsUrl,
      event.version,
      event.publishedBy,
      event.publishedAt,
      event.prefix
    );
  }

  private announceSelectSample(sampleCode: string) {
    if (!sampleCode || typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('lims-preflight-select-sample', { detail: { sampleCode } }));
  }

  jumpToPreflightTarget(item: PreflightActionItem) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const runScrollAndFocus = (selector: string) => {
      const targetEl = document.querySelector(selector) as HTMLElement | null;
      if (!targetEl) return;
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const focusable = (targetEl.matches('input, select, textarea, button')
        ? targetEl
        : targetEl.querySelector('input, select, textarea, button')) as HTMLElement | null;
      focusable?.focus({ preventScroll: true });
    };

    if (item.targetKind === 'date_analyst' || item.targetKind === 'date_reviewer' || item.targetKind === 'r2') {
      window.dispatchEvent(new CustomEvent('lims-preflight-expand-metadata'));
      const timer = setTimeout(() => {
        runScrollAndFocus(`[data-preflight-target="${item.targetKind}"]`);
      }, 90);
      this.preflightJumpTimers.push(timer);
      return;
    }

    if (item.targetKind === 'sample_selection') {
      runScrollAndFocus('[data-preflight-target="sample_selection"], .sop-sample-selector');
      return;
    }

    if (item.targetKind === 'incomplete_sample' && item.sampleCode) {
      this.focusedSampleCode.set(item.sampleCode);
      this.announceSelectSample(item.sampleCode);
      const timer = setTimeout(() => {
        const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(item.sampleCode!) : item.sampleCode!;
        runScrollAndFocus(`[data-sample-code="${escaped}"]`);
      }, 90);
      this.preflightJumpTimers.push(timer);
    }
  }

  canReassignSop = computed(() => {
    const request = this.run();
    return Boolean(
      request &&
      this.auth.canApprove() &&
      !this.isReassigningSop() &&
      !getSopReassignmentBlockReason(request) &&
      this.historyList().length === 0
    );
  });

  toggleActionsMenu() {
    this.showActionsMenu.update(v => !v);
  }

  closeActionsMenu() {
    this.showActionsMenu.set(false);
  }

  private tryOpenRequestedSopReassignment(): void {
    if (!this.sopReassignmentRouteRequested || !this.run() || this.showSopReassignmentModal()) return;
    this.sopReassignmentRouteRequested = false;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { action: null },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
    void this.openSopReassignment();
  }

  async openSopReassignment(): Promise<void> {
    const request = this.run();
    if (!request || this.isProcessing()) return;
    if (!this.auth.canApprove()) {
      this.toast.show('Bạn không có quyền chuyển SOP cho mẻ đã duyệt.', 'error');
      return;
    }
    const blockReason = getSopReassignmentBlockReason(request);
    if (blockReason) {
      this.toast.show(blockReason, 'warning');
      return;
    }
    if (this.historyList().length > 0) {
      this.toast.show('Mẻ đã có lịch sử báo cáo. Chuyển SOP trực tiếp đã bị khóa để bảo toàn truy vết.', 'warning');
      return;
    }

    this.closeActionsMenu();
    this.selectedReassignmentSopId.set('');
    this.sopReassignmentPreview.set(null);
    this.sopReassignmentNote.set('');
    this.sopReassignmentError.set('');
    this.sopReassignmentCandidates.set([]);
    this.sopReassignmentUnavailableOptions.set([]);
    this.sopReassignmentScope.set('all');
    this.selectedReassignmentSamples.set([]);
    this.reassignmentSampleSearch.set('');
    this.showSopReassignmentModal.set(true);
    await this.refreshSopReassignmentOptions();
  }

  async setSopReassignmentScope(scope: 'all' | 'selected'): Promise<void> {
    this.sopReassignmentScope.set(scope);
    await this.refreshSopReassignmentOptions();
  }

  async toggleReassignmentSample(sample: string): Promise<void> {
    this.selectedReassignmentSamples.update(samples => samples.includes(sample)
      ? samples.filter(code => code !== sample) : [...samples, sample]);
    await this.refreshSopReassignmentOptions();
  }

  async selectReassignmentSamples(all: boolean): Promise<void> {
    this.selectedReassignmentSamples.set(all ? this.reassignmentSamples() : []);
    await this.refreshSopReassignmentOptions();
  }

  onReassignmentSampleSearch(event: Event): void {
    this.reassignmentSampleSearch.set((event.target as HTMLInputElement).value);
  }

  private selectedSamplesForReassignment(): string[] | undefined {
    return this.sopReassignmentScope() === 'selected' ? this.selectedReassignmentSamples() : undefined;
  }

  private async refreshSopReassignmentOptions(): Promise<void> {
    const request = this.run();
    if (!request) return;
    const loadId = ++this.sopReassignmentLoadId;
    this.sopReassignmentPreview.set(null);
    this.sopReassignmentError.set('');
    this.isLoadingSopReassignment.set(true);
    try {
      const options = await this.sopReassignment.getOptions(request, this.selectedSamplesForReassignment());
      if (loadId !== this.sopReassignmentLoadId) return;
      const candidates = options.filter(option => !option.blockReason).map(option => option.sop);
      this.sopReassignmentCandidates.set(candidates);
      this.sopReassignmentUnavailableOptions.set(options.filter(option => option.blockReason));
      if (candidates.length === 0) {
        this.selectedReassignmentSopId.set('');
        this.sopReassignmentError.set(
          'Chưa có SOP đích đáp ứng điều kiện chuyển. Xem lý do của từng SOP bên dưới.'
        );
        return;
      }
      const previous = this.selectedReassignmentSopId();
      const target = candidates.find(sop => sop.id === previous) || (candidates.length === 1 ? candidates[0] : null);
      this.selectedReassignmentSopId.set(target?.id || '');
      if (target) await this.loadSopReassignmentPreview(target.id);
    } catch (error: any) {
      if (loadId === this.sopReassignmentLoadId) {
        this.sopReassignmentCandidates.set([]);
        this.sopReassignmentUnavailableOptions.set([]);
        this.selectedReassignmentSopId.set('');
        this.sopReassignmentError.set(error?.message || 'Không thể tải danh sách SOP đích.');
      }
    } finally {
      if (loadId === this.sopReassignmentLoadId) this.isLoadingSopReassignment.set(false);
    }
  }

  closeSopReassignmentModal(): void {
    if (this.isReassigningSop()) return;
    this.showSopReassignmentModal.set(false);
    ++this.sopReassignmentLoadId;
    this.sopReassignmentPreview.set(null);
    this.sopReassignmentError.set('');
  }

  async onSopReassignmentTargetChange(event: Event): Promise<void> {
    const targetSopId = (event.target as HTMLSelectElement).value;
    this.selectedReassignmentSopId.set(targetSopId);
    this.sopReassignmentPreview.set(null);
    this.sopReassignmentError.set('');
    if (targetSopId) await this.loadSopReassignmentPreview(targetSopId);
  }

  onSopReassignmentNoteInput(event: Event): void {
    this.sopReassignmentNote.set((event.target as HTMLTextAreaElement).value);
  }

  private async loadSopReassignmentPreview(targetSopId: string): Promise<void> {
    if (!targetSopId) return;
    const loadId = ++this.sopReassignmentLoadId;
    this.isLoadingSopReassignment.set(true);
    this.sopReassignmentError.set('');
    try {
      const preview = await this.sopReassignment.preview(this.requestId, targetSopId, this.selectedSamplesForReassignment());
      if (loadId === this.sopReassignmentLoadId && this.showSopReassignmentModal()) {
        this.sopReassignmentPreview.set(preview);
      }
    } catch (error: any) {
      if (loadId === this.sopReassignmentLoadId) {
        this.sopReassignmentPreview.set(null);
        this.sopReassignmentError.set(error?.message || 'SOP đích không hợp lệ cho mẻ này.');
      }
    } finally {
      if (loadId === this.sopReassignmentLoadId) {
        this.isLoadingSopReassignment.set(false);
      }
    }
  }

  async confirmSopReassignment(): Promise<void> {
    const request = this.run();
    const preview = this.sopReassignmentPreview();
    if (!request || !preview || this.isProcessing()) return;

    const oldDraft = this.draft() ? this.cloneDraft(this.draft()!) : null;
    const oldDraftWasDirty = this.autoSaveStatus() !== 'synced';
    let succeeded = false;

    this.isReassigningSop.set(true);
    this.renderDraftForm.set(false);
    this.excelImportFile.set(null);
    this.showPreflightModal.set(false);
    this.showResetModal.set(false);
    this.closeActionsMenu();
    this.closeRestoreMenu();

    try {
      // Invalidate every pending SOP-A autosave and wait for any request that
      // already reached the queue. From this point no A draft may write after
      // the reassignment transaction.
      await this.pauseAutoSave();
      if (preview.remainingRequest && oldDraftWasDirty && oldDraft && !(await this.flushCurrentDraft(false))) {
        throw new Error('Chưa lưu được bản nháp hiện tại. Vui lòng lưu thành công trước khi tách chuyển SOP.');
      }

      const result = await this.sopReassignment.reassign(
        this.requestId,
        request.sopId,
        preview.targetSop.id,
        this.sopReassignmentNote(),
        preview.movingRequest.sampleList,
        getSopReassignmentSourceSignature(preview.request)
      );
      const updatedRequest = result.sourceRequest;

      const userEmail = this.auth.currentUser()?.email;
      if (userEmail) {
        try {
          localStorage.removeItem(`backup_draft_${userEmail}_${this.requestId}`);
        } catch (error) {
          console.warn('[SOP reassignment] Local backup cleanup failed', error);
        }
      }

      // Build the clean B form immediately. This avoids depending on the
      // delivery order of the request and results_details snapshot listeners.
      const nextConfigKey = result.isPartial ? this.configKey()! : preview.configKey;
      const targetConfig = ANGULAR_SOP_CONFIG[nextConfigKey];
      this.run.set(updatedRequest);
      this.config.set({ ...targetConfig, id: nextConfigKey });
      this.configKey.set(nextConfigKey);
      this.draft.set(result.sourceDraft || this.createDefaultDraft(updatedRequest, targetConfig));
      this.activeFilter.set('ALL');
      this.historyList.set([]);
      this.previousLockedBy = null;
      this.previousDraftStatus = null;
      this.completionReconcileChecked = false;
      this.autoSaveRevision = 0;
      this.lastSavedRevision = 0;
      this.lastSavedAt.set(null);
      this.autoSaveStatus.set('synced');
      this.showSopReassignmentModal.set(false);
      this.sopReassignmentPreview.set(null);
      this.sopReassignmentError.set('');
      succeeded = true;

      if (result.isPartial) this.toast.showEvent({
        message: `Đã chuyển ${preview.movingRequest.sampleList?.length} mẫu sang SOP “${preview.targetSop.name}”. Mẻ hiện tại còn ${updatedRequest.sampleList?.length} mẫu, giữ nguyên kết quả nháp.`,
        type: 'success', durationMs: 15000, actionLabel: 'Mở mẻ mới',
        action: () => openInNewTab(`${window.location.href.split('#')[0]}#${this.router.serializeUrl(this.router.createUrlTree(['/results', result.targetRequest.id]))}`)
      });
      else this.toast.show(
        `Đã chuyển SOP từ “${preview.sourceSop.name}” sang “${preview.targetSop.name}”. Dữ liệu kết quả của SOP cũ đã được xóa.`,
        'success'
      );
    } catch (error: any) {
      this.sopReassignmentError.set(error?.message || 'Không thể chuyển SOP. Không có dữ liệu nào được thay đổi.');
      this.toast.show(this.sopReassignmentError(), 'error');
    } finally {
      this.resumeAutoSave();
      this.isReassigningSop.set(false);
      await Promise.resolve();
      this.renderDraftForm.set(true);

      // A failed reassignment must not accidentally discard an unsaved edit
      // that existed before the user opened the destructive workflow.
      if (!succeeded && oldDraftWasDirty && oldDraft) {
        const revision = ++this.autoSaveRevision;
        this.autoSaveStatus.set('modified');
        this.draftChangeSubject.next({
          draft: oldDraft,
          generation: this.autoSaveGeneration,
          revision
        });
      }
    }
  }

  // Restore Version dropdown toggle (click-based instead of hover)
  showRestoreMenu = signal(false);

  toggleRestoreMenu() {
    this.showRestoreMenu.update(v => !v);
  }

  closeRestoreMenu() {
    this.showRestoreMenu.set(false);
  }

  // Global Prefix Filtering
  activeFilter = signal<string>('ALL');
  samplesPerReport = signal<number | null>(null);
  
  detectedPrefixes = computed(() => {
    const r = this.run();
    if (!r) return [];
    const prefixes = new Set<string>();
    
    // 1. Scan from actual sample list
    (r.sampleList || []).forEach((sample: string) => {
      const startsWithLetter = /^[a-zA-Z]/.test(sample);
      const prefix = startsWithLetter ? sample.charAt(0).toUpperCase() : '';
      prefixes.add(prefix);
    });
    
    return Array.from(prefixes).sort();
  });

  filteredRun = computed(() => {
    const r = this.run();
    if (!r) return null;
    const filter = this.activeFilter();
    if (filter === 'ALL') return r;
    
    return {
      ...r,
      sampleList: (r.sampleList || []).filter((sample: string) => {
        const startsWithLetter = /^[a-zA-Z]/.test(sample);
        const prefix = startsWithLetter ? sample.charAt(0).toUpperCase() : '';
        return prefix === filter;
      })
    };
  });

  samplePublishProgress = computed(() => {
    const r = this.run();
    const d = this.draft();
    if (!r || !d) return { published: 0, total: 0, percent: 0, unpublishedSamples: [] as string[] };

    const coverage = buildReportCoverage({
      sampleList: r.sampleList || [],
      reports: d.reports,
      allReportPdfUrl: d.pdfUrl,
      allReportStatus: d.allReportStatus,
      allReportIncludedSamples: d.includedSamples
    });

    return {
      published: coverage.published,
      total: coverage.total,
      percent: coverage.percent,
      unpublishedSamples: coverage.unpublishedSamples
    };
  });

  publishedSampleSet = computed(() => {
    const progress = this.samplePublishProgress();
    const allSamples = (this.run()?.sampleList || []).filter((s: string) => !s.startsWith('QC_'));
    const published = new Set<string>(allSamples.filter((s: string) => !progress.unpublishedSamples.includes(s)));
    return published;
  });

  reportsProjection = computed(() => buildBatchReportsProjection(this.run(), this.draft()));

  livePreflightState = computed<LivePreflightState | null>(() => {
    const r = this.run();
    const d = this.draft();
    const conf = this.config();
    if (!r || !d || !conf) return null;
    const preflightConfig = resolvePublishPreflightConfig(this.configKey(), d, conf);
    return buildLivePreflightState({
      run: r,
      draft: d,
      config: preflightConfig,
      configKey: this.configKey(),
      activeFilter: this.activeFilter(),
      samplesPerReport: this.samplesPerReport(),
      unpublishedSamples: this.samplePublishProgress().unpublishedSamples,
      masterTargets: this.masterTargets(),
    });
  });

  getDisplayDevice(): string {
    const r = this.run();
    if (!r) return 'GC-MS/MS / LC-MS/MS';
    
    // Tier 1 & 2: Explicitly passed from smart batch or legacy input
    if (r.inputs?.device) return r.inputs.device;
    if (r.inputs?.instrument) return r.inputs.instrument;

    // Tier 3: Custom entry field (e.g. dichlorvosMethod for Trichlorfon/Dichlorvos)
    const d = this.draft();
    if (d?.page1Data?.['dichlorvosMethod']) return d.page1Data['dichlorvosMethod'];

    // Tier 4: Default from SOP metadata
    const sopList = this.state.sops();
    const sopObj = sopList.find(s => s.id === r.sopId);
    if (sopObj?.device) return sopObj.device;

    // Tier 5: System fallback based on configKey or generic
    const key = this.configKey();
    if (key && key.includes('gcms')) return 'GC-MS/MS';
    if (key && key.includes('lcms')) return 'LC-MS/MS';
    
    return 'GC-MS/MS / LC-MS/MS';
  }

  unsubscribeFromDraft?: () => void;
  private previousDraftStatus: string | null = null;

  constructor() {
    effect(() => {
      const status = this.autoSaveStatus();
      const isBlocked = status !== 'synced';
      const reason = status === 'error'
        ? 'Không thể tự động lưu kết quả. Hãy kiểm tra trạng thái lưu trước khi cập nhật.'
        : 'Dữ liệu kết quả đang được lưu. Hệ thống sẽ cập nhật ngay khi lưu xong.';

      this.reloadSafety.setBlocker('result-entry-autosave', isBlocked, reason);
    });

    // getAll() có timeout để UI không bị treo, nhưng DeltaSync có thể trả dữ liệu
    // sau timeout đó. Luôn đồng bộ signal sống để import Excel không giữ mãi
    // danh mục Master Analyte rỗng của lần tải đầu.
    effect(() => {
      const targets = this.masterService.analytes();
      if (targets.length > 0) {
        this.masterTargets.set(targets);
      }
    });

    effect(() => {
      const prefixes = this.detectedPrefixes();
      if (prefixes.length === 1) {
        this.activeFilter.set(prefixes[0]);
      }
    });

    effect(() => {
      const status = this.draft()?.status;
      if (status === 'completed' && this.previousDraftStatus === 'draft') {
        this.toast.show(
          '🔒 Mẻ đã được khoá — Toàn bộ mẫu đã có báo cáo PDF. Dùng "Mở khóa & chỉnh sửa" nếu cần sửa.',
          'success'
        );
      }
      this.previousDraftStatus = status || null;
    });

    // Tự động giành khóa một cách phản ứng (Reactive Lock Acquisition)
    effect(() => {
      const user = this.auth.currentUser();
      const runDoc = this.run();
      if (!this.canEditResults() || this.lockAcquireInFlight || this.isTakingOverLock) return;
      if (user && runDoc && runDoc.status !== 'completed') {
        const isLockedByMe = runDoc.lockedBy?.toLowerCase() === user.email.toLowerCase();
        const lockedOthers = isRunActivelyLockedByOthers(runDoc, user.email);
        if (!runDoc.lockedBy || (!isLockedByMe && !lockedOthers)) {
          this.lockAcquireInFlight = true;
          void this.resultService
            .acquireLock(this.requestId, user.email, user.displayName, { mode: 'acquire' })
            .then((result) => {
              if (!result.acquired && result.reason === 'locked_by_others') {
                this.toast.show(
                  `Mẻ này vừa được mở chỉnh sửa bởi ${result.lockedByName || 'người dùng khác'}.`,
                  'info'
                );
              }
            })
            .finally(() => {
              this.lockAcquireInFlight = false;
            });
        }
      }
    });
  }

  ngOnInit() {
    this.requestId = this.route.snapshot.paramMap.get('id') || '';
    if (!this.requestId) {
      this.toast.show('Không tìm thấy mã mẻ chạy!', 'error');
      this.router.navigate(['/results']);
      return;
    }

    // Gom thao tác nhập nhanh, sau đó xếp hàng tuần tự để không có request cũ
    // hoàn tất sau request mới và ghi đè dữ liệu/trạng thái.
    this.autoSaveSub = this.draftChangeSubject.pipe(
      debounceTime(1500)
    ).subscribe((envelope) => {
      this.autoSaveQueue = this.autoSaveQueue.then(() => this.performAutoSave(envelope));
    });

    // Cập nhật heartbeat định kỳ để cập nhật lastActiveAt (Optimized 1 - Throttled)
    this.heartbeatInterval = setInterval(async () => {
      const r = this.run();
      const user = this.auth.currentUser();
      if (this.canEditResults() && r && user && r.lockedBy?.toLowerCase() === user.email.toLowerCase() && this.hasUnsavedChangesActivity) {
        this.hasUnsavedChangesActivity = false;
        await this.resultService.updateHeartbeat(this.requestId);
      }
      if (this.canEditResults() && r?.resultStatusReason === 'manual_edit' && this.autoSaveStatus() === 'synced') {
        await this.resultService.relockUnchangedManualEdit(this.requestId);
      }
    }, 60000);
    
    // Read prefix & sample from route query params
    this.route.queryParams.subscribe(params => {
      if (params['prefix'] !== undefined) {
        this.activeFilter.set(params['prefix']);
      }
      if (params['sample']) {
        this.focusedSampleCode.set(params['sample']);
        this.announceSelectSample(params['sample']);
      }
      if (params['action'] === 'reassign-sop') {
        this.sopReassignmentRouteRequested = true;
        this.tryOpenRequestedSopReassignment();
      }
    });

    this.isLoading.set(true);

    // Subscribe to real-time changes of the request document
    this.unsubscribeFromDraft = this.resultService.subscribeToDraft(this.requestId, async (draftDoc: any, runDoc: any) => {
      // Metadata and result rows arrive on separate listeners. The transaction
      // result below supplies a consistent projection while SOP transfer runs.
      if (this.isReassigningSop()) return;
      if (runDoc) {
        const user = this.auth.currentUser();

        // Phát hiện bị giành khóa chỉnh sửa (Take Over - Optimized 2)
        if (this.previousLockedBy && user && this.previousLockedBy.toLowerCase() === user.email.toLowerCase() && runDoc.lockedBy && runDoc.lockedBy.toLowerCase() !== user.email.toLowerCase()) {
          this.autoSaveGeneration++;
          this.toast.show(`Quyền chỉnh sửa mẻ này đã bị giành bởi ${runDoc.lockedByName || 'người dùng khác'}. Trạng thái của bạn chuyển về Chỉ xem.`, 'warning');
          if (this.autoSaveStatus() !== 'synced') {
            this.autoSaveStatus.set('synced');
          }
          
          // Lưu backup cục bộ phần thay đổi chưa kịp lưu
          if (this.draft()) {
            try {
              localStorage.setItem(`backup_draft_${user.email}_${this.requestId}`, JSON.stringify(this.draft()));
              console.log('[Locking] Unsaved changes backed up to localStorage');
            } catch (e) {
              console.warn('[Locking] Local backup write failed', e);
            }
          }
        }

        this.previousLockedBy = runDoc.lockedBy || null;
        this.run.set(runDoc);
        
        const sopObj = this.state.sops().find((s: any) => s.id === runDoc.sopId) || null;
        const resolvedKey = resolveConfigKey(runDoc.sopId, runDoc.sopName || '', sopObj);
        const sopConf = resolvedKey ? ANGULAR_SOP_CONFIG[resolvedKey] : null;

          if (sopConf && resolvedKey) {
            this.config.set({ ...sopConf, id: resolvedKey });
            this.configKey.set(resolvedKey);

            if (!draftDoc) {
              // Nếu chưa có nháp, tạo bản nháp mặc định ban đầu
              draftDoc = this.createDefaultDraft(runDoc, sopConf);
            }

            const explicitEditMode = this.route.snapshot.queryParamMap.get('edit') === '1';
            if (draftDoc.status === 'completed' && (!explicitEditMode || !this.canEditResults())) {
              const queryParams: Record<string, string> = {};
              if (this.activeFilter() !== 'ALL') queryParams['prefix'] = this.activeFilter();
              if (this.focusedSampleCode()) queryParams['sample'] = this.focusedSampleCode();
              this.router.navigate(['/results-view', this.requestId], { queryParams, replaceUrl: true });
              return;
            }

            // Cập nhật draft signal thời gian thực
            // Chỉ cập nhật nếu đang loading lần đầu hoặc không có thay đổi chưa lưu
          // để tránh overwrite các giá trị đã được onSopSpecificInit() khởi tạo
          // nhưng chưa kịp auto-save vào Firestore
          if (this.isLoading() || this.autoSaveStatus() === 'synced') {
            this.draft.set(draftDoc);
          }

          // Phiên manual_edit cũ hoặc bị bỏ quên sẽ tự khóa lại sau thời gian chờ
          // nếu chưa có bất kỳ thay đổi dữ liệu báo cáo nào.
          if (this.canEditResults() && runDoc.resultStatusReason === 'manual_edit' && this.autoSaveStatus() === 'synced') {
            void this.resultService.relockUnchangedManualEdit(this.requestId);
          }

          // Tự chữa các mẻ cũ đã in đủ 100% nhưng bị autosave kéo ngược về draft.
          if (this.canEditResults() && !this.completionReconcileChecked && draftDoc.status !== 'completed') {
            this.completionReconcileChecked = true;
            void this.resultService.reconcileCompletionStatus(
              this.requestId,
              draftDoc,
              runDoc.sampleList || [],
              runDoc.resultStatusReason
            );
          }
        }
      }
      this.isLoading.set(false);
      this.tryOpenRequestedSopReassignment();
      if (this.focusedSampleCode()) {
        const sampleTimer = setTimeout(() => this.announceSelectSample(this.focusedSampleCode()), 120);
        this.preflightJumpTimers.push(sampleTimer);
      }
    }, () => this.isLoading.set(false));

    // Load Master Targets
    this.masterService.getAll().then(targets => {
      this.masterTargets.set(targets);
    });

    // Tải lịch sử in
    this.loadHistory();
  }

  async loadHistory() {
    const hist = await this.resultService.getHistory(this.requestId);
    this.historyList.set(hist);
  }

  ngOnDestroy() {
    this.state.focusMode.set(false);
    this.workspaceResizeObserver?.disconnect();
    this.preflightJumpTimers.forEach(t => clearTimeout(t));
    this.preflightJumpTimers = [];
    this.stopPublishElapsedTimer();
    this.reloadSafety.clearBlocker('result-entry-autosave');
    if (this.unsubscribeFromDraft) {
      this.unsubscribeFromDraft();
    }
    if (this.autoSaveSub) {
      this.autoSaveSub.unsubscribe();
    }
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }
    
    // Giải phóng khóa khi thoát trang nếu mình là người giữ khóa
    this.releaseLockIfNeeded();
  }

  private stopPublishElapsedTimer() {
    if (this.publishElapsedTimer !== null) {
      clearInterval(this.publishElapsedTimer);
      this.publishElapsedTimer = null;
    }
    if (this.publishStartedAt) {
      this.publishElapsedSeconds.set(Math.floor((Date.now() - this.publishStartedAt) / 1000));
    }
  }

  private startPublishProgress(retryFromChunkIndex: number) {
    this.stopPublishElapsedTimer();
    this.publishRetryChunkIndex = retryFromChunkIndex;
    this.publishProgressState.set('working');
    this.publishStepIndex.set(0);
    this.publishChunkIndex.set(retryFromChunkIndex + 1);
    this.publishChunkCount.set(1);
    this.publishError.set('');
    this.expiredPublicationId.set(null);
    this.publishElapsedSeconds.set(0);
    this.publishProgressOpen.set(true);
    this.publishStartedAt = Date.now();
    this.publishElapsedTimer = setInterval(() => {
      this.publishElapsedSeconds.set(Math.floor((Date.now() - this.publishStartedAt) / 1000));
    }, 1000);
  }

  closePublishProgress() {
    if (this.isPublishing()) return;
    this.publishProgressOpen.set(false);
  }

  retryPublishProgress() {
    if (this.isPublishing()) return;
    void this.triggerPublishReport(true, this.publishRetryChunkIndex, true);
  }

  async abandonExpiredPublication() {
    const jobId = this.expiredPublicationId();
    if (!jobId || this.isPublishing()) return;
    const confirmed = await this.confirmation.confirm({
      message: 'Chỉ kết thúc giao dịch sau khi đã kiểm tra Google Drive và lịch sử xuất phiếu. Giao dịch sẽ được lưu để đối chiếu; các tệp trên Drive vẫn được giữ lại. Sau đó có thể tạo lượt xuất mới.',
      confirmText: 'Đã đối chiếu, kết thúc giao dịch',
      isDangerous: true
    });
    if (!confirmed || this.isPublishing()) return;
    this.isPublishing.set(true);
    try {
      await this.resultService.abandonExpiredPublication(this.requestId, jobId);
      this.expiredPublicationId.set(null);
      this.publishPlan = null;
      this.publishProgressOpen.set(false);
      this.toast.show('Đã lưu giao dịch cũ để đối chiếu. Có thể tạo lượt xuất mới.', 'success');
    } catch (error) {
      this.toast.show(error instanceof Error ? error.message : 'Không thể kết thúc giao dịch.', 'error');
    } finally {
      this.isPublishing.set(false);
    }
  }

  previewPublishedPdf(reportId: string) {
    if (this.isPublishing() || this.publishProgressState() !== 'success') return;
    const report = this.recentPublishedReports().find(card => card.id === reportId);
    if (!report) return;
    const url = getPublishedReportPdfUrl(report);
    if (!url) {
      this.toast.show('Không có liên kết PDF hợp lệ cho phiếu đã chọn.', 'error');
      return;
    }
    this.printService.openPdfPreview(
      getSafeGooglePreviewUrl(url),
      `${report.subtitle} — ${report.title}`,
      report.version,
      report.publishedBy || 'Chưa rõ',
      report.publishedAt ?? null,
      'iframe',
      report.docsUrl || undefined,
      {
        identity: 'Mẻ ' + (report.batchCode || this.requestId) + ' · SOP ' + (report.sop || '') + ' · ' + (report.publicationId || report.id),
        position: this.recentPublishedReports().findIndex(card => card.id === reportId) + 1,
        count: this.recentPublishedReports().length,
        requestId: this.requestId,
        cards: structuredClone(this.recentPublishedReports()),
        samples: [...this.recentPublishSamples()],
      }
    );
  }

  onDraftChanged(updatedDraft: AnalysisResultDraft) {
    if (this.formIsReadOnly() || !this.assertWriteAllowed('autosave', false)) return;
    // Tạo shallow copy để Angular signal luôn nhận new reference,
    // đảm bảo signal trigger change detection ngay cả khi child emit
    // cùng object reference (e.g., sau onSopSpecificInit trong ngOnInit).
    this.draft.set({ ...updatedDraft });
    if (this.autoSavePaused) return;

    const revision = ++this.autoSaveRevision;
    this.autoSaveStatus.set('modified');
    this.draftChangeSubject.next({
      draft: this.cloneDraft(updatedDraft),
      generation: this.autoSaveGeneration,
      revision
    });
  }

  /**
   * Lưu nháp thủ công (Force manual save)
   */
  async triggerSaveDraft() {
    if (!this.draft() || this.isProcessing() || !this.assertWriteAllowed('manual_save')) return;
    this.isSavingDraft.set(true);
    try {
      const success = await this.flushCurrentDraft(true);
      if (success) {
        this.toast.show('Đã lưu bản nháp kết quả phân tích thành công!', 'success');
      }
    } finally {
      this.resumeAutoSave();
      this.isSavingDraft.set(false);
    }
  }

  openExcelImport(file: File) {
    if (this.formIsReadOnly() || !this.assertWriteAllowed('import')) return;
    this.closeActionsMenu();
    this.excelImportFile.set(file);
  }

  closeExcelImport() {
    this.excelImportFile.set(null);
  }

  onExcelImportApplied(event: {
    draft: AnalysisResultDraft;
    appliedCount: number;
    originalFileSaved: boolean;
    originalFileName?: string;
  }) {
    if (this.formIsReadOnly() || !this.assertWriteAllowed('import')) {
      this.excelImportFile.set(null);
      return;
    }
    this.onDraftChanged(event.draft);
    this.excelImportFile.set(null);
    this.toast.show(
      event.originalFileSaved
        ? `Đã áp dụng ${event.appliedCount} thông tin và lưu tệp Excel gốc ${event.originalFileName || ''}. Dữ liệu đang được tự động lưu.`
        : `Đã áp dụng ${event.appliedCount} thông tin từ Excel. Dữ liệu đang được tự động lưu.`,
      'success'
    );
  }

  /**
   * Giành quyền chỉnh sửa mẻ chạy (Take Over)
   */
  async takeOverLock() {
    if (!this.assertWriteAllowed('acquire_lock') || this.isTakingOverLock) return;
    const user = this.auth.currentUser();
    const run = this.run();
    if (!user || !run) return;

    const confirmed = await this.confirmation.confirm({
      message: `Bạn có chắc chắn muốn giành quyền chỉnh sửa mẻ này?\nThao tác này sẽ chuyển màn hình của ${run.lockedByName || 'người khác'} về chế độ Chỉ xem. Dữ liệu chưa lưu của họ có thể bị mất.`,
      confirmText: 'Giành quyền chỉnh sửa',
      isDangerous: true
    });
    if (!confirmed) return;

    this.isTakingOverLock = true;
    this.isLoading.set(true);
    try {
      const result = await this.resultService.acquireLock(
        this.requestId,
        user.email,
        user.displayName,
        { mode: 'takeover', expectedLockerEmail: run.lockedBy }
      );
      if (result.acquired) {
        this.toast.show('Bạn đã giành quyền chỉnh sửa mẻ này thành công!', 'success');
      } else if (result.reason === 'completed') {
        this.toast.show('Mẻ đã hoàn thành, cần mở khóa trước khi giành quyền chỉnh sửa.', 'warning');
      } else if (result.reason === 'conflict' || result.reason === 'locked_by_others') {
        this.toast.show(
          `Trạng thái khóa đã thay đổi (${result.lockedByName || 'người dùng khác'} đang giữ khóa). Vui lòng kiểm tra và thử lại.`,
          'warning'
        );
      } else {
        this.toast.show('Không thể giành quyền chỉnh sửa mẻ này. Vui lòng thử lại.', 'error');
      }
    } finally {
      this.isTakingOverLock = false;
      this.isLoading.set(false);
    }
  }

  /**
   * Phục hồi bản in trước đó (Fallback backup)
   */
  async restoreBackup() {
    if (!this.assertWriteAllowed('restore')) return;
    this.isSavingDraft.set(true);
    const restored = await this.resultService.restoreFromBackup(this.requestId);
    if (restored) {
      this.draft.set(restored);
    }
    this.isSavingDraft.set(false);
  }

  /**
   * Khôi phục số liệu từ một phiên bản cụ thể
   */
  async restoreFromVersion(version: number, prefix?: string, reportId?: string) {
    if (this.isProcessing() || !this.assertWriteAllowed('restore')) return;
    
    const displayName = prefix && prefix !== 'ALL' ? (prefix === '_NO_PREFIX_' ? ' (Không tiền tố)' : ` (${prefix})`) : '';
    const confirmed = await this.confirmation.confirm({
      message: `Bạn có chắc chắn muốn khôi phục số liệu nhập liệu của bản v${version}${displayName}? Dữ liệu chưa lưu hiện tại sẽ bị ghi đè.`,
      confirmText: 'Khôi phục phiên bản',
      isDangerous: true
    });
    if (!confirmed) return;

    this.closeRestoreMenu();
    this.isSavingDraft.set(true);
    const restored = await this.resultService.restoreFromVersion(this.requestId, version, prefix, reportId);
    if (restored) {
      this.draft.set(restored);
      // Reload lịch sử
      const hist = await this.resultService.getHistory(this.requestId);
      this.historyList.set(hist);
    }
    this.isSavingDraft.set(false);
  }

  /**
   * Xuất bản kết quả -> Tạo tệp PDF
   */
  async triggerPublishReport(skipPreflight = false, retryFromChunkIndex = 0, retry = false) {
    if (this.isPublishing()) return;
    
    const currentRun = this.run();
    const currentDraft = this.draft();
    const currentConf = this.config();
    if (!currentRun || !currentDraft || !currentConf) return;

    if (!this.assertWriteAllowed('publish')) {
      return;
    }

    const signature = publicationInputSignature(currentRun.sampleList, currentDraft.sopId, currentDraft.page1Data, currentDraft.resultData);
    let savedPlan = retry ? this.publishPlan : null;
    if (!savedPlan && !retry) {
      this.isPublishing.set(true);
      try {
        const pending = await this.resultService.getPendingPublication(this.requestId);
        if (pending) {
          const payload = publicationJobPayload(pending);
          savedPlan = {
            requestId: this.requestId, signature,
            batchCode: payload.metadata.batchCode || currentRun.inputs?.batchCode || this.requestId,
            sop: currentDraft.sopName || currentDraft.sopId,
            chunks: [{ samples: [...pending.includedSamples], prefix: pending.prefix, payload,
              draft: { ...currentDraft, page1Data: JSON.parse(pending.page1Json) } }],
          };
        }
      } catch (error) {
        this.toast.show(error instanceof Error ? error.message : 'Không thể kiểm tra giao dịch xuất phiếu đang chờ.', 'error');
        return;
      } finally {
        this.isPublishing.set(false);
      }
    }
    if (retry && (!savedPlan || !Number.isInteger(retryFromChunkIndex) || retryFromChunkIndex < 0 || retryFromChunkIndex >= savedPlan.chunks.length)) {
      this.publishError.set('Không còn snapshot hợp lệ để thử lại. Hãy kiểm tra các phiếu đã xuất rồi tạo lượt xuất mới.');
      return;
    }
    if (savedPlan && (savedPlan.requestId !== this.requestId || (savedPlan.signature !== signature && savedPlan.committedSignature !== signature))) {
      this.publishError.set('Dữ liệu mẻ đã thay đổi. Hãy tạo lượt xuất mới để tránh ghi đè dữ liệu.');
      return;
    }
    if (!savedPlan) {
      const preflightConfig = resolvePublishPreflightConfig(this.configKey(), currentDraft, currentConf);

      const preflight = buildPublishPreflightSummary({
        run: currentRun,
        draft: currentDraft,
        config: preflightConfig,
        configKey: this.configKey(),
        activeFilter: this.activeFilter(),
        samplesPerReport: this.samplesPerReport(),
        unpublishedSamples: this.samplePublishProgress().unpublishedSamples,
        masterTargets: this.masterTargets()
      });
      if (!skipPreflight) {
        this.preflightSummary.set(preflight);
        this.showPreflightModal.set(true);
        return;
      }

      if (preflight.blockers.length > 0) {
        this.preflightSummary.set(preflight);
        this.showPreflightModal.set(true);
        this.toast.show('Cần xử lý các lỗi bắt buộc trước khi tạo báo cáo.', 'error');
        return;
      }

    }
    if (!retry) {
      this.publishPlan = null;
      this.publishPlanChunks.set([]);
      this.recentPublishedReports.set([]);
      this.recentPublishSamples.set([]);
      this.recentPublishExpected.set(0);
      if (savedPlan) {
        this.publishPlan = savedPlan;
        this.publishPlanChunks.set(savedPlan.chunks.map(chunk => [...chunk.samples]));
        this.recentPublishSamples.set(savedPlan.chunks.flatMap(chunk => chunk.samples));
        this.recentPublishExpected.set(savedPlan.chunks.length);
      }
    }
    this.isPublishing.set(true);
    this.startPublishProgress(retryFromChunkIndex);

    try {
      // Chờ mọi autosave cũ kết thúc và lưu snapshot mới nhất trước khi tạo PDF.
      // Autosave tiếp tục bị tạm dừng cho đến khi publish hoàn tất.
      if (savedPlan) await this.pauseAutoSave();
      const flushed = savedPlan ? true : await this.flushCurrentDraft(false);
      if (!flushed) {
        throw new Error('Không thể lưu dữ liệu mới nhất. Đã dừng xuất báo cáo để tránh tạo PDF sai.');
      }

      if (!savedPlan) {
        const activeFilter = this.activeFilter();
        const key = this.configKey();

        // 1. Get all included samples based on activeFilter
        const allIncludedSamples = (currentRun.sampleList || []).filter((s: string) => {
          const resObj = currentDraft.resultData[s] || {};
          const startsWithLetter = /^[a-zA-Z]/.test(s);
          const prefix = startsWithLetter ? s.charAt(0).toUpperCase() : '';
          const isSelected = resObj['selected'] !== false;
          const matchesFilter = activeFilter === 'ALL' || prefix === activeFilter;
          return isSelected && matchesFilter;
        });

        if (allIncludedSamples.length === 0) {
          throw new Error('Vui lòng chọn ít nhất một mẫu để tạo báo cáo!');
        }

        // 2. Chunking
        const chunkSize = Math.max(1, Math.floor(this.samplesPerReport() || allIncludedSamples.length));
        const chunks = [];
        for (let i = 0; i < allIncludedSamples.length; i += chunkSize) {
          chunks.push(allIncludedSamples.slice(i, i + chunkSize));
        }
        this.publishChunkCount.set(chunks.length);
        this.publishPlanChunks.set(chunks.map(chunk => [...chunk]));
        this.recentPublishSamples.set([...allIncludedSamples]);
        this.recentPublishExpected.set(chunks.length);

        const prepared: NonNullable<typeof this.publishPlan>['chunks'] = [];

        // 3. Process each chunk. Khi retry sau lỗi, tiếp tục từ đúng chunk lỗi
        // để không tạo phiên bản mới cho các PDF đã xuất thành công trước đó.
        for (const chunk of chunks) {
          // Clone draft and set selected=false for non-chunk samples
          const chunkDraft = JSON.parse(JSON.stringify(currentDraft));
          (currentRun.sampleList || []).forEach((s: string) => {
            if (!chunk.includes(s)) {
              if (!chunkDraft.resultData[s]) chunkDraft.resultData[s] = {};
              chunkDraft.resultData[s].selected = false;
            }
          });

          // SOP TBVTV Thực Phẩm: maHoSo = danh sách mẫu trong chunk
          // Nếu user chưa nhập (trống) → tự động điền; nếu đã nhập → giữ nguyên khi 1 chunk
          // Khi có nhiều chunk (tách phiếu) → luôn override để đúng với mỗi phiếu
          if (key === 'tbvtv-thuc-pham-gcmsms' && chunk.length > 0) {
            if (!chunkDraft.page1Data) chunkDraft.page1Data = {};
            const currentMaHoSo = chunkDraft.page1Data['maHoSo'] || '';
            if (chunks.length > 1 || !currentMaHoSo.trim()) {
              chunkDraft.page1Data['maHoSo'] = chunk.join(', ');
            }
          }


          let prefixForReport = activeFilter === 'ALL' ? 'ALL' : activeFilter;
          if (activeFilter === 'ALL' && chunk.length > 0) {
            const detectedPrefixes = new Set<string>();
            chunk.forEach((s: string) => {
              const startsWithLetter = /^[a-zA-Z]/.test(s);
              detectedPrefixes.add(startsWithLetter ? s.charAt(0).toUpperCase() : '');
            });
            if (detectedPrefixes.size === 1) {
              prefixForReport = Array.from(detectedPrefixes)[0];
            }
          }

          let reportPayload = null;

          if (key === 'trifluralin-gcms') {
            reportPayload = buildTrifluralinPdfPayload(chunkDraft, currentRun, activeFilter, this.formatAnalysisDate.bind(this), this.getRunDate.bind(this));
          } else if (key === 'tbvtv-thuc-pham-gcmsms') {
            const isRutGon = chunkDraft.page1Data['printFormType'] === 'formRutGon';
            if (isRutGon) {
              const shortConf = { ...ANGULAR_SOP_CONFIG['tbvtv-thuc-pham-gcmsms-rut-gon'], id: 'tbvtv-thuc-pham-gcmsms-rut-gon' };
              reportPayload = buildFipronilPdfPayload(chunkDraft, currentRun, activeFilter, shortConf, this.formatAnalysisDate.bind(this), this.getRunDate.bind(this), this.masterTargets());
              reportPayload.sopId = 'tbvtv-thuc-pham-gcmsms-rut-gon';
              reportPayload.metadata = { ...reportPayload.metadata, printFormType: 'formRutGon', sourceSopId: chunkDraft.sopId || currentRun.sopId, templateDocId: SOP914_TBVTV_THUC_PHAM_TEMPLATE_DOC_IDS.formRutGon, templateDocUrl: SOP914_TBVTV_THUC_PHAM_TEMPLATE_URLS.formRutGon };
            } else {
              reportPayload = buildUnifiedType3bPdfPayload(chunkDraft, currentRun, activeFilter, currentConf, this.formatAnalysisDate.bind(this), this.getRunDate.bind(this), this.masterTargets());
              reportPayload.metadata = { ...reportPayload.metadata, printFormType: 'formDayDu', templateDocId: SOP914_TBVTV_THUC_PHAM_TEMPLATE_DOC_IDS.formDayDu, templateDocUrl: SOP914_TBVTV_THUC_PHAM_TEMPLATE_URLS.formDayDu };
            }
          } else if (key === 'lan-huu-co' || key === 'chlor-huu-co' || key === 'nhom-cuc' || key === 'nhom-i' || currentConf.formType === 'type3b') {
            reportPayload = buildUnifiedType3bPdfPayload(chunkDraft, currentRun, activeFilter, currentConf, this.formatAnalysisDate.bind(this), this.getRunDate.bind(this), this.masterTargets());
          } else if (key === 'fipronil-chlorpyrifos') {
            reportPayload = buildFipronilPdfPayload(chunkDraft, currentRun, activeFilter, currentConf, this.formatAnalysisDate.bind(this), this.getRunDate.bind(this), this.masterTargets());
          } else if (key === 'dichlorvos-gcms') {
            reportPayload = buildDichlorvosPdfPayload(chunkDraft, currentRun, activeFilter, currentConf, this.formatAnalysisDate.bind(this), this.getRunDate.bind(this));
          } else if (key === 'chloroform-gcms') {
            reportPayload = buildChloroformPdfPayload(chunkDraft, currentRun, activeFilter, currentConf, this.formatAnalysisDate.bind(this), this.getRunDate.bind(this));
          } else {
            reportPayload = buildDefaultSopPdfPayload(chunkDraft, currentRun, activeFilter, currentConf, this.formatAnalysisDate.bind(this), this.getRunDate.bind(this), this.masterTargets());
          }

          // Tách dữ liệu dùng để build PDF (chunkDraft, có selected=false cho các mẫu ngoài chunk)
          // khỏi dữ liệu lưu xuống Firestore (draftForSave, giữ nguyên selected gốc của mọi mẫu).
          // Chỉ kế thừa page1Data từ chunkDraft (có thể đã sửa maHoSo) để phản ánh đúng tên hồ sơ.
          const draftForSave = {
            ...currentDraft,
            page1Data: { ...(chunkDraft.page1Data || currentDraft.page1Data) }
          };
          prepared.push({ samples: [...chunk], draft: JSON.parse(JSON.stringify(draftForSave)), payload: JSON.parse(JSON.stringify(reportPayload)), prefix: prefixForReport });
        }
        this.publishPlan = { requestId: this.requestId, signature, batchCode: prepared[0].payload.metadata.batchCode || currentRun.inputs?.batchCode || this.requestId, sop: currentDraft.sopName || currentDraft.sopId, chunks: prepared };
      }
      const plan = savedPlan || this.publishPlan!;
      const chunks = plan.chunks;
      this.publishChunkCount.set(chunks.length);
      let lastResult = null;
      for (let chunkIndex = retryFromChunkIndex; chunkIndex < chunks.length; chunkIndex++) {
        this.publishRetryChunkIndex = chunkIndex;
        this.publishChunkIndex.set(chunkIndex + 1);
        this.publishStepIndex.set(0);
        const { samples: chunk, draft, payload, prefix: prefixForReport } = chunks[chunkIndex];
        const result = await this.resultService.publishReport(
          plan.requestId, draft, JSON.parse(JSON.stringify(payload)), prefixForReport, chunk,
          phase => this.publishStepIndex.set(phase === 'sending' ? 1 : phase === 'waiting' ? 2 : 3),
          plan.retryRevision,
          revision => { plan.retryRevision = revision; },
          plan.signature,
          (revision, inputSignature) => { plan.retryRevision = revision; plan.committedSignature = inputSignature; }
        );
        lastResult = result;

        if (!result.success) {
          const chunkLabel = chunks.length > 1 ? ` (phần ${chunkIndex + 1}/${chunks.length})` : '';
          throw new Error(`Xuất báo cáo${chunkLabel} thất bại: ${result.error || 'Không xác định được nguyên nhân lỗi.'}`);
        }
        this.recentPublishedReports.update(cards => [...cards.filter(c => c.id !== 'recent_' + chunkIndex), {
          id: 'recent_' + chunkIndex, kind: prefixForReport === 'ALL' ? 'all' : 'group', prefix: prefixForReport,
          batchCode: plan.batchCode, sop: plan.sop, publicationId: result.publicationId,
          title: chunk.join(', '), subtitle: 'Phiếu vừa xuất ' + (chunkIndex + 1), samples: [...chunk],
          version: result.version || 1, pdfUrl: result.pdfUrl, pdfViewUrl: result.pdfViewUrl, docsUrl: result.docsUrl,
          publishedAt: result.publishedAt, publishedBy: result.publishedBy, status: 'completed', isStale: false,
        }]);
      }

      if (lastResult && lastResult.success) {
        const serverDraft = await this.resultService.getDraft(plan.requestId).catch(() => null);
        if (serverDraft) this.draft.set(serverDraft);
        this.lastSavedAt.set(new Date());
        this.autoSaveStatus.set('synced');
        try {
          const hist = await this.resultService.getHistory(this.requestId);
          this.historyList.set(hist);
        } catch {
          this.toast.show('PDF đã xuất bản nhưng chưa cập nhật được danh sách lịch sử.', 'info');
        }
        if (this.recentPublishedReports().some(report => !getPublishedReportPdfUrl(report))) {
          this.toast.show('PDF đã lưu trên Drive nhưng không nhận được liên kết trực tiếp.', 'info');
        }
        this.publishStepIndex.set(4);
        this.publishProgressState.set('success');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Đã xảy ra lỗi không xác định khi xuất bản báo cáo.';
      this.publishError.set(message);
      this.publishProgressState.set(/hết thời gian chờ|timeout/i.test(message) ? 'timeout' : 'error');
      const pending = await this.resultService.getPendingPublication(this.requestId).catch(() => null);
      if (pending && Date.now() - pending.createdAt.toMillis() > 86_400_000) this.expiredPublicationId.set(pending.requestId);
    } finally {
      this.stopPublishElapsedTimer();
      this.resumeAutoSave();
      this.isPublishing.set(false);
      if (this.publishProgressState() === 'success') {
        const report = this.recentPublishedReports().find(card => !!getPublishedReportPdfUrl(card));
        if (report) this.previewPublishedPdf(report.id);
      }
    }
  }

  closePreflightModal() {
    this.showPreflightModal.set(false);
  }

  async confirmPublishAfterPreflight() {
    const summary = this.preflightSummary();
    if (summary?.blockers.length) return;
    this.showPreflightModal.set(false);
    await this.triggerPublishReport(true);
  }

  /**
   * Hủy xuất bản kết quả (Mở khóa chỉnh sửa)
   */
  async triggerUnlockToEdit() {
    if (this.isProcessing() || !this.assertWriteAllowed('unlock')) return;
    const confirmed = await this.confirmation.confirm({
      message: 'Bạn có chắc chắn muốn mở khóa mẻ chạy này để chỉnh sửa?\nNếu không thay đổi số liệu, mẻ sẽ tự khóa lại và giữ nguyên báo cáo hiện tại. Chỉ khi có thay đổi dữ liệu, báo cáo cũ mới cần xuất lại phiên bản mới.',
      confirmText: 'Mở khóa chỉnh sửa',
      isDangerous: true
    });
    if (!confirmed) return;

    this.isSavingDraft.set(true);
    try {
      const updated = await this.resultService.unlockToEdit(this.requestId);
      if (updated) {
        this.draft.set(updated);
        // Reload lịch sử
        const hist = await this.resultService.getHistory(this.requestId);
        this.historyList.set(hist);
      }
    } finally {
      this.isSavingDraft.set(false);
    }
  }

  // Reset results modal actions
  openResetModal() {
    if (!this.assertWriteAllowed('reset')) return;
    this.resetConfirmText.set('');
    this.showResetModal.set(true);
  }

  closeResetModal() {
    this.showResetModal.set(false);
    this.resetConfirmText.set('');
  }

  onResetConfirmInput(event: Event) {
    const val = (event.target as HTMLInputElement).value;
    this.resetConfirmText.set(val);
  }

  async triggerResetResults() {
    if (this.resetConfirmText() !== 'XÓA' || this.isProcessing() || !this.assertWriteAllowed('reset')) return;
    const run = this.run();
    const config = this.config();
    if (!run || !config) return;

    this.showResetModal.set(false);
    this.isSavingDraft.set(true);

    try {
      // Chặn mọi request autosave cũ trước khi reset. Nếu không, một request chậm
      // có thể merge ngược số liệu vừa xóa vào document mới.
      await this.pauseAutoSave();
      const freshDraft = this.createDefaultDraft(run, config);
      const updated = await this.resultService.resetResults(this.requestId, freshDraft);
      if (updated) {
        // Remount component SOP để các hook khởi tạo chuyên biệt chạy đúng như
        // lần đầu mở mẻ (loại mẫu, khối lượng, form in, vial, QC...).
        this.renderDraftForm.set(false);
        this.draft.set(updated);
        this.autoSaveRevision = 0;
        this.lastSavedRevision = 0;
        this.lastSavedAt.set(new Date());
        this.autoSaveStatus.set('synced');
        await Promise.resolve();
        // Mở autosave trước khi remount để mọi mặc định bổ sung từ hook ngOnInit
        // của SOP cũng được ghi lại, không chỉ tồn tại tạm thời trên giao diện.
        this.resumeAutoSave();
        this.renderDraftForm.set(true);
        // Reload lịch sử
        const hist = await this.resultService.getHistory(this.requestId);
        this.historyList.set(hist);
      }
    } finally {
      this.resumeAutoSave();
      this.isSavingDraft.set(false);
      this.resetConfirmText.set('');
    }
  }

  async triggerDeleteVirtualMaster() {
    if (!this.run()?.isVirtualMaster || this.isProcessing() || !this.assertWriteAllowed('delete_master')) return;
    
    // Yêu cầu confirm
    if (!await this.confirmation.confirm({
      message: 'Bạn có chắc chắn muốn gỡ gộp và xóa mẻ tổng hợp này không?\nDữ liệu kết quả mẫu đã nhập sẽ vẫn được giữ nguyên ở các mẻ con.',
      confirmText: 'Gỡ gộp và xóa',
      isDangerous: true
    })) {
      return;
    }

    this.isSavingDraft.set(true);
    try {
      const success = await this.resultService.deleteVirtualMaster(this.requestId);
      if (success) {
        // Điều hướng về dashboard kết quả
        this.router.navigate(['/results']);
      }
    } finally {
      this.isSavingDraft.set(false);
    }
  }

  findReportForFilter(activeFilter: string): any | null {
    const d = this.draft();
    const r = this.run();
    if (!d || activeFilter === 'ALL') return null;
    const prefixKey = activeFilter === '' ? '_NO_PREFIX_' : activeFilter;

    // Compute current included samples for this filter to match exactly if possible
    const currentRun = r;
    const currentDraft = d;
    const includedSamples = (currentRun?.sampleList || []).filter((s: string) => {
      const resObj = currentDraft?.resultData?.[s] || {};
      const startsWithLetter = /^[a-zA-Z]/.test(s);
      const prefix = startsWithLetter ? s.charAt(0).toUpperCase() : '';
      const isSelected = resObj['selected'] !== false;
      return isSelected && prefix === activeFilter;
    });
    const sortedCurrent = [...includedSamples].sort().join(',');

    const findInReports = (reportsObj: any) => {
      if (!reportsObj) return null;
      const candidates = Object.entries(reportsObj).map(([key, rep]: [string, any]) => {
        if (!rep) return null;
        const repPrefix = rep.prefix || key;
        return { ...rep, repPrefix, originalKey: key };
      }).filter((rep: any) => {
        return rep && rep.repPrefix === prefixKey;
      });
      if (candidates.length === 0) return null;

      // 1. Try to find exact match on includedSamples
      const exactMatch = candidates.find((rep: any) => {
        const repSamples = [...(rep.includedSamples || [])].sort().join(',');
        return repSamples === sortedCurrent;
      });
      if (exactMatch) return exactMatch;

      // 2. Fallback to the latest report for this prefix
      candidates.sort((a: any, b: any) => {
        const valA = a.version || 0;
        const valB = b.version || 0;
        return valB - valA;
      });
      return candidates[0];
    };

    const draftReport = findInReports(d.reports);
    if (draftReport && (draftReport.pdfUrl || draftReport.pdfViewUrl || draftReport.docsUrl)) {
      return draftReport;
    }

    const runReports = r?.analysisResultSummary?.reports || r?.analysisResult?.reports;
    const runReport = findInReports(runReports);
    if (runReport && (runReport.pdfUrl || runReport.pdfViewUrl || runReport.docsUrl)) {
      return runReport;
    }

    return null;
  }

  getPrintButtonLabel(): string {
    const activeFilter = this.activeFilter();
    if (activeFilter === 'ALL') {
      const v = (this.draft()?.version || 0) + 1;
      return `Tạo & In bản v${v} (Tất cả mẫu)`;
    }
    const reportForFilter = this.findReportForFilter(activeFilter) || {};
    const v = (reportForFilter.version || 0) + 1;
    const filterName = activeFilter === '' ? 'Không tiền tố' : `Nhóm ${activeFilter}`;
    return `Tạo & In bản v${v} (${filterName})`;
  }

  getCurrentPdfUrl(): string | null {
    const activeFilter = this.activeFilter();
    let url: string | null = null;
    const d = this.draft();
    const r = this.run();
    if (!d) return null;

    if (activeFilter === 'ALL') {
      url = d.pdfViewUrl || (d as any).pdfUrl || null;
      if (!url && r) {
        url = r.analysisResultSummary?.pdfViewUrl || r.analysisResultSummary?.pdfUrl || r.analysisResult?.pdfViewUrl || r.analysisResult?.pdfUrl || null;
      }
    } else {
      const reportForFilter = this.findReportForFilter(activeFilter) || {};
      url = reportForFilter.pdfViewUrl || reportForFilter.pdfUrl || null;
    }
    return getSafeGoogleUrl(url, 'pdf');
  }

  formatSampleList = formatSampleList;

  getRunDate(): string {
    const run = this.run();
    const today = timestampToLocalDateKey(new Date()) || '';
    if (!run) return today;
    if (run.analysisDate) return run.analysisDate;
    return timestampToLocalDateKey(run.approvedAt ?? run.timestamp) || today;
  }

  getCurrentDocsUrl(): string | null {
    const activeFilter = this.activeFilter();
    let url: string | null = null;
    const d = this.draft();
    const r = this.run();
    if (!d) return null;

    if (activeFilter === 'ALL') {
      url = d.docsUrl || null;
      if (!url && r) {
        url = r.analysisResultSummary?.docsUrl || r.analysisResult?.docsUrl || null;
      }
    } else {
      const reportForFilter = this.findReportForFilter(activeFilter) || {};
      url = reportForFilter.docsUrl || null;
    }
    return getSafeGoogleUrl(url, 'doc');
  }

  hasAnyActiveReports(): boolean {
    const d = this.draft();
    const r = this.run();
    if (!d || !r) return false;
    if (d.pdfUrl || d.pdfViewUrl || (d as any).docsUrl || r.analysisResultSummary?.pdfUrl || r.analysisResultSummary?.pdfViewUrl || r.analysisResult?.pdfUrl || r.analysisResult?.pdfViewUrl) return true;
    const reports = d.reports || {};
    if (Object.values(reports).some((rep: any) => rep && (rep.pdfUrl || rep.pdfViewUrl || rep.docsUrl))) return true;
    const runReports = r.analysisResultSummary?.reports || r.analysisResult?.reports || {};
    return Object.values(runReports).some((rep: any) => rep && (rep.pdfUrl || rep.pdfViewUrl || rep.docsUrl));
  }

  getPrefixReport(prefix: string): any | null {
    return this.findReportForFilter(prefix);
  }

  /**
   * Trả về TẤT CẢ các báo cáo (chunks) thuộc một prefix,
   * bao gồm cả trường hợp tách phiếu nhiều chunk cùng tiền tố.
   * Sắp xếp theo thời gian tạo (cũ → mới).
   */
  getAllReportsForPrefix(prefix: string): any[] {
    const d = this.draft();
    const r = this.run();
    const prefixKey = prefix === '' ? '_NO_PREFIX_' : prefix;

    const extractFromReports = (reportsObj: any): any[] => {
      if (!reportsObj) return [];
      return Object.values(reportsObj)
        .filter((rep: any) => rep && (rep.prefix || '') === prefixKey && (rep.pdfUrl || rep.pdfViewUrl || rep.docsUrl))
        .sort((a: any, b: any) => {
          // Sort by creation time ascending
          const ta = a.pdfCreatedAt || '';
          const tb = b.pdfCreatedAt || '';
          return ta.localeCompare(tb);
        });
    };

    const draftReports = extractFromReports(d?.reports);
    if (draftReports.length > 0) return draftReports;

    const runReports = r?.analysisResultSummary?.reports || r?.analysisResult?.reports;
    return extractFromReports(runReports);
  }

  getGeneralReport(): any | null {
    const d = this.draft();
    const r = this.run();
    
    // Ưu tiên draft nếu có
    if (d && (d.pdfUrl || d.pdfViewUrl || (d as any).docsUrl)) {
      return {
        version: d.version,
        publishedBy: d.updatedBy,
        pdfUrl: d.pdfUrl,
        pdfViewUrl: d.pdfViewUrl,
        docsUrl: (d as any).docsUrl
      };
    }
    
    // Lấy từ run
    if (r) {
       const sum = r.analysisResultSummary || r.analysisResult;
       if (sum && (sum.pdfUrl || sum.pdfViewUrl || sum.docsUrl)) {
         return {
           version: sum.version || d?.version || 1,
           publishedBy: sum.updatedBy || sum.publishedBy || 'System',
           pdfUrl: sum.pdfUrl,
           pdfViewUrl: sum.pdfViewUrl,
           docsUrl: sum.docsUrl
         };
       }
    }
    return null;
  }

  getSafeGoogleUrl = getSafeGoogleUrl;

  openUrl(url: string | null) {
    if (url) openInNewTab(url);
  }

  private cloneDraft(draft: AnalysisResultDraft): AnalysisResultDraft {
    return JSON.parse(JSON.stringify(draft));
  }

  private createDefaultDraft(runDoc: any, sopConf: any): AnalysisResultDraft {
    return this.draftFactory.createInitialDraft(runDoc, sopConf, {
      requestId: this.requestId,
      updatedBy: this.auth.currentUser()?.displayName || 'System',
      masterTargets: this.masterTargets()
    });
  }

  private async performAutoSave(envelope: AutoSaveEnvelope): Promise<void> {
    if (this.autoSavePaused
      || envelope.generation !== this.autoSaveGeneration
      || envelope.revision <= this.lastSavedRevision) {
      return;
    }

    if (!this.assertWriteAllowed('autosave', false)) return;

    this.autoSaveStatus.set('saving');
    const success = await this.resultService.saveDraft(
      this.requestId,
      envelope.draft,
      false,
      false
    );

    // Một thao tác reset/publish có thể đã bắt đầu trong lúc request đang chạy.
    if (envelope.generation !== this.autoSaveGeneration) return;

    if (success) {
      this.lastSavedRevision = Math.max(this.lastSavedRevision, envelope.revision);
      this.lastSavedAt.set(new Date());
      this.autoSaveStatus.set(
        this.autoSaveRevision <= this.lastSavedRevision ? 'synced' : 'modified'
      );
    } else {
      this.autoSaveStatus.set('error');
    }
  }

  private async pauseAutoSave(): Promise<void> {
    this.autoSavePaused = true;
    this.autoSaveGeneration++;
    await this.autoSaveQueue;
  }

  private resumeAutoSave(): void {
    this.autoSavePaused = false;
  }

  private async flushCurrentDraft(isManualSave: boolean): Promise<boolean> {
    const currentDraft = this.draft();
    if (!currentDraft) return false;

    await this.pauseAutoSave();
    this.autoSaveStatus.set('saving');

    // Chỉ flush dữ liệu người dùng có thể chỉnh sửa. Metadata xuất bản
    // (version/reports/pdfUrl/...) có thể vừa được cập nhật bởi một chunk PDF
    // trước đó và draft trên UI chưa kịp nhận snapshot Firestore mới. Nếu gửi
    // toàn bộ currentDraft ở đây, lần retry có thể ghi đè metadata mới bằng
    // snapshot cũ.
    const editableDraft: Partial<AnalysisResultDraft> = {
      page1Data: JSON.parse(JSON.stringify(currentDraft.page1Data || {})),
      resultData: JSON.parse(JSON.stringify(currentDraft.resultData || {}))
    };
    const success = await this.resultService.saveDraft(
      this.requestId,
      editableDraft,
      isManualSave,
      false
    );

    if (success) {
      this.lastSavedRevision = this.autoSaveRevision;
      this.lastSavedAt.set(new Date());
      this.autoSaveStatus.set('synced');
    } else {
      this.autoSaveStatus.set('error');
    }
    return success;
  }

  formatAnalysisDate(dateStr: string): string {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return dateStr;
  }

  async goBack() {
    const r = this.run();
    if (this.canEditResults() && r?.resultStatusReason === 'manual_edit' && this.draft()) {
      if (this.autoSaveStatus() !== 'synced') {
        const saved = await this.flushCurrentDraft(false);
        this.resumeAutoSave();
        if (!saved) return;
      }
      await this.resultService.relockUnchangedManualEdit(this.requestId, 0, true);
    }
    this.router.navigate(['/results']);
  }

  async goToViewMode() {
    if (this.canEditResults() && this.autoSaveStatus() !== 'synced' && this.draft()) {
      const saved = await this.flushCurrentDraft(false);
      this.resumeAutoSave();
      if (!saved) return;
    }
    const queryParams: Record<string, string> = {};
    if (this.activeFilter() !== 'ALL') {
      queryParams['prefix'] = this.activeFilter();
    }
    if (this.focusedSampleCode()) {
      queryParams['sample'] = this.focusedSampleCode();
    }
    this.router.navigate(['/results-view', this.requestId], { queryParams });
  }

  openPdfPreview(
    pdfUrl: string | null | undefined,
    docsUrl?: string | null | undefined,
    versionOverride?: number,
    analystOverride?: string,
    publishDateOverride?: any,
    prefixOverride?: string
  ) {
    if (!pdfUrl) return;
    const activeFilter = prefixOverride === 'ALL' || prefixOverride === undefined
      ? this.activeFilter()
      : (prefixOverride === '_NO_PREFIX_' ? '' : prefixOverride);
    const filterName = activeFilter === 'ALL' ? 'Tất cả mẫu' : (activeFilter === '' ? 'Không tiền tố' : `Nhóm ${activeFilter}`);
    const previewUrl = getGoogleDrivePreviewUrl(pdfUrl);
    const docPreviewUrl = docsUrl ? getGoogleDrivePreviewUrl(docsUrl) : undefined;

    this.printService.openPdfPreview(
      previewUrl,
      `Báo cáo kết quả — ${this.run()?.sopName || ''} (${filterName})`,
      versionOverride ?? this.draft()?.version ?? 1,
      analystOverride ?? this.draft()?.updatedBy ?? 'Chưa rõ',
      publishDateOverride ?? this.draft()?.updatedAt,
      'iframe',
      docPreviewUrl
    );
  }
}

/**
 * Trích xuất Google Drive File ID và chuyển đổi sang dạng URL preview an toàn cho iframe nhúng
 */
function getGoogleDrivePreviewUrl(url: string | null | undefined): string {
  return getSafeGooglePreviewUrl(url);
}
