import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { PERMISSIONS } from '../../core/auth/permission-catalog';
import { StateService } from '../../core/services/state.service';
import { MasterTargetService } from '../targets/master-target.service';
import { getSafeGoogleUrl } from '../../shared/utils/report-url';
import type { PublishedValue } from '../../shared/utils/published-report-values';
import {
  ExplorerApiError,
  ExplorerBatch,
  ExplorerBatchScan,
  ExplorerCatalogSop,
  ExplorerDetail,
  ExplorerFilters,
  ExplorerPage,
  ExplorerPublication,
  ExplorerSampleFilters,
  ExplorerSamplePublication,
  ExplorerScope,
  ExplorerWarning,
  ResultExplorerApiService,
} from './result-explorer-api.service';
import {
  areBatchFiltersEqual,
  areSampleFiltersEqual,
  BatchDraftFilters,
  canFetchPublicationDetail,
  cloneBatchDraft,
  cloneSampleDraft,
  computeScanProgress,
  countActiveBatchAdvancedFilters,
  countUniqueSampleBatches,
  createDefaultBatchDraft,
  createDefaultSampleDraft,
  DatePresetKey,
  detectDatePreset,
  detectSingleSampleHint,
  ExplorerDetailTab,
  ExplorerMode,
  filterPublishedValues,
  groupHistoryBySeries,
  matchSampleSourcePublication,
  mergeTokenLists,
  presetDateRange,
  publicationRequestKey,
  resolveAutoSelectPublication,
  SampleDraftFilters,
  SampleSourceContext,
  splitExplorerWarnings,
  splitPublicationWarnings,
  toExplorerBatchFilters,
  toExplorerSampleFilters,
  TokenGroupKey,
  validateBatchDraft,
  validateSampleDraft,
  vnDate,
} from './result-explorer.utils';

export type ExplorerQueryStatus = 'idle' | 'loading' | 'loading-more' | 'success' | 'error';

@Injectable()
export class ResultExplorerFacade {
  private readonly api = inject(ResultExplorerApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly masterTargetService = inject(MasterTargetService, { optional: true });
  readonly sops = inject(StateService).sops;

  // Read-only SOP & Analyte catalogs for list-only pickers (loaded lazily when Advanced Filters open)
  private readonly apiSopCatalog = signal<ExplorerCatalogSop[]>([]);
  readonly sopCatalogLoading = signal(false);
  readonly sopCatalogError = signal('');
  readonly analyteCatalogLoading = signal(false);
  private sopCatalogLoadedForSession = false;
  private readonly analyteCatalogLoaded = signal(false);
  private analyteCatalogGen = 0;

  readonly sopCatalog = computed<ExplorerCatalogSop[]>(() => {
    if (!this.allowed()) return [];
    const stateSops = this.canViewUnfinished() ? this.sops() : [];
    if (stateSops.length > 0) {
      return stateSops
        .map(sop => ({ id: sop.id, name: sop.name || sop.id }))
        .sort((a, b) => a.id.localeCompare(b.id, 'vi'));
    }
    return this.apiSopCatalog();
  });

  readonly analyteCatalog = computed(() => {
    const raw = this.allowed() && this.analyteCatalogLoaded() ? this.masterTargetService?.analytes() ?? [] : [];
    return raw
      .filter(item => item && item._isDeleted !== true && !!item.id)
      .map(item => ({
        id: item.id,
        name: item.name || item.id,
        aliases: item.aliases ?? [],
        casNumber: item.cas_number || '',
        unit: item.default_unit || '',
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  });

  readonly scopeLabels: Record<ExplorerScope, string> = {
    completed: 'Mẻ đã hoàn thành',
    unfinished: 'Mẻ đã duyệt (chưa hoàn thành)',
  };

  readonly detailTabs: readonly { id: ExplorerDetailTab; label: string; icon: string }[] = [
    { id: 'pdf', label: 'Phiếu PDF', icon: 'fa-file-pdf' },
    { id: 'results', label: 'Kết quả', icon: 'fa-table' },
    { id: 'qc', label: 'QC', icon: 'fa-shield-halved' },
    { id: 'history', label: 'Lịch sử', icon: 'fa-clock-rotate-left' },
  ];

  // Mode & layout state
  readonly mode = signal<ExplorerMode>('batches');
  readonly advancedOpen = signal(false);
  readonly detailExpanded = signal(false);

  // Access & connectivity
  readonly offline = signal(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  private readonly deniedUid = signal<string | null>(null);
  readonly denied = computed(() => !!this.deniedUid() && this.deniedUid() === this.auth.currentUserUid());
  private readonly authorized = computed(
    () => !!this.auth.currentUserUid()
      && this.auth.hasPermission(PERMISSIONS.RESULT_VIEW)
      && !this.offline()
      && !this.denied()
  );
  private readonly session = signal('');
  readonly allowed = computed(() => this.authorized() && this.session() === this.auth.currentUserUid());
  /** Chỉ Manager (wildcard '*') hoặc nhân sự có thêm quyền sop_view mới được xem metadata mẻ approved (chưa hoàn thành). */
  readonly canViewUnfinished = computed(() => this.allowed() && this.auth.hasPermission(PERMISSIONS.SOP_VIEW));

  // ── Batches Mode State ──
  readonly batchDraft = signal<BatchDraftFilters>(createDefaultBatchDraft());
  readonly batchApplied = signal<ExplorerFilters | null>(null);
  readonly batchStatus = signal<ExplorerQueryStatus>('idle');
  readonly batches = signal<ExplorerBatch[]>([]);
  readonly batchCursor = signal<string | null>(null);
  readonly batchScan = signal<ExplorerBatchScan | null>(null);
  readonly batchPartial = signal(false);
  readonly batchWarnings = signal<ExplorerWarning[]>([]);
  readonly batchError = signal('');

  readonly batchValidation = computed(() => validateBatchDraft(this.batchDraft(), vnDate()));
  readonly batchDirty = computed(() => !!this.batchApplied() && !areBatchFiltersEqual(this.batchDraft(), this.batchApplied()));
  readonly batchBusy = computed(() => this.batchStatus() === 'loading' || this.batchStatus() === 'loading-more');
  readonly batchLoadingMore = computed(() => this.batchStatus() === 'loading-more');
  readonly batchConfirmed = computed(() => this.batchApplied() !== null);
  readonly batchActiveAdvancedCount = computed(() => countActiveBatchAdvancedFilters(this.batchDraft()));
  readonly batchDatePreset = computed(() => detectDatePreset(this.batchDraft().from, this.batchDraft().to));
  readonly batchScanProgress = computed(() => computeScanProgress(this.batchScan(), !!this.batchCursor()));
  readonly batchWarningBuckets = computed(() => splitExplorerWarnings(this.batchWarnings()));
  readonly batchSingleSampleHint = computed(() => detectSingleSampleHint(this.batchDraft()));

  // ── Sample Mode State ──
  readonly sampleDraft = signal<SampleDraftFilters>(createDefaultSampleDraft());
  readonly sampleApplied = signal<ExplorerSampleFilters | null>(null);
  readonly sampleStatus = signal<ExplorerQueryStatus>('idle');
  readonly samplePublications = signal<ExplorerSamplePublication[]>([]);
  readonly sampleCursor = signal<string | null>(null);
  readonly sampleScan = signal<ExplorerBatchScan | null>(null);
  readonly samplePartial = signal(false);
  readonly sampleWarnings = signal<ExplorerWarning[]>([]);
  readonly sampleError = signal('');

  readonly sampleValidation = computed(() => validateSampleDraft(this.sampleDraft(), vnDate()));
  readonly sampleDirty = computed(() => !!this.sampleApplied() && !areSampleFiltersEqual(this.sampleDraft(), this.sampleApplied()));
  readonly sampleBusy = computed(() => this.sampleStatus() === 'loading' || this.sampleStatus() === 'loading-more');
  readonly sampleLoadingMore = computed(() => this.sampleStatus() === 'loading-more');
  readonly sampleConfirmed = computed(() => this.sampleApplied() !== null);
  readonly sampleDatePreset = computed(() => detectDatePreset(this.sampleDraft().from, this.sampleDraft().to));
  readonly sampleScanProgress = computed(() => computeScanProgress(this.sampleScan(), !!this.sampleCursor()));
  readonly sampleWarningBuckets = computed(() => splitExplorerWarnings(this.sampleWarnings()));
  readonly sampleUniqueBatchCount = computed(() => countUniqueSampleBatches(this.samplePublications()));

  readonly showList = computed(() =>
    (this.mode() === 'batches' && this.batchConfirmed())
    || (this.mode() === 'sample' && this.sampleConfirmed())
  );

  // ── Detail, Publication & History State ──
  readonly selectedBatchId = signal('');
  readonly selectedScope = signal<ExplorerScope>('completed');
  readonly sampleSourceContext = signal<SampleSourceContext | null>(null);
  readonly detail = signal<ExplorerDetail | null>(null);
  readonly detailBusy = signal(false);
  readonly detailError = signal('');
  readonly tab = signal<ExplorerDetailTab>('pdf');

  readonly selectedPublication = signal<ExplorerPublication | null>(null);
  readonly activePublicationKey = signal<string | null>(null);
  readonly resultValues = signal<PublishedValue[]>([]);
  readonly qcValues = signal<PublishedValue[]>([]);
  readonly publicationBusy = signal(false);
  readonly publicationError = signal('');
  readonly publicationWarnings = signal<ExplorerWarning[]>([]);
  readonly detailLocalFilter = signal('');

  readonly historyOwner = signal('');
  readonly historyItems = signal<ExplorerPublication[]>([]);
  readonly historyCursor = signal<string | null>(null);
  readonly historyBusy = signal(false);
  readonly historyLoadingMore = signal(false);
  readonly historyError = signal('');
  readonly historyWarnings = signal<ExplorerWarning[]>([]);
  readonly historyPartial = signal(false);

  readonly isApprovedUnfinished = computed(() => this.detail()?.batch.completed === false);
  readonly detailWarningBuckets = computed(() => splitExplorerWarnings(this.detail()?.warnings ?? []));
  readonly publicationWarningBuckets = computed(() => splitPublicationWarnings(this.publicationWarnings()));
  readonly historyWarningBuckets = computed(() => splitExplorerWarnings(this.historyWarnings()));
  readonly historyGrouped = computed(() => groupHistoryBySeries(this.historyItems()));

  readonly activeSampleContextForDetail = computed<SampleSourceContext | null>(() => {
    const ctx = this.sampleSourceContext();
    const id = this.selectedBatchId();
    return ctx && id && ctx.requestId === id ? ctx : null;
  });

  readonly matchedSourcePublication = computed<ExplorerPublication | null>(() => {
    const current = this.detail();
    const ctx = this.activeSampleContextForDetail();
    if (!current || !ctx) return null;
    return matchSampleSourcePublication(current.publications, ctx);
  });

  readonly filteredResultValues = computed(() =>
    filterPublishedValues(this.resultValues(), this.detailLocalFilter())
  );
  readonly filteredQcValues = computed(() =>
    filterPublishedValues(this.qcValues(), this.detailLocalFilter())
  );

  // Per-mode in-memory scroll positions for mobile back restoration
  private scrollPositions: Record<ExplorerMode, number> = { batches: 0, sample: 0 };

  // Request controllers & monotonic generation counters
  private catalogController?: AbortController;
  private batchController?: AbortController;
  private sampleController?: AbortController;
  private detailController?: AbortController;
  private historyController?: AbortController;
  private publicationController?: AbortController;

  private catalogGen = 0;
  private batchGen = 0;
  private sampleGen = 0;
  private detailGen = 0;
  private historyGen = 0;
  private publicationGen = 0;

  private activeDetailRouteKey = '';
  private pendingPublicationKey: string | null = null;
  private prevCanViewUnfinished: boolean | null = null;
  private readonly historyPages = new Map<string, ExplorerPage<ExplorerPublication>>();

  readonly safePdf = (url: string | null) => getSafeGoogleUrl(url, 'pdf');
  readonly todayIso = () => vnDate();

  constructor() {
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(([params, query]) => {
        const nextScope: ExplorerScope = query.get('scope') === 'unfinished' ? 'unfinished' : 'completed';
        const nextId = params.get('id') || query.get('batch') || '';
        this.selectedScope.set(nextScope);
        this.selectedBatchId.set(nextId);
        if (!nextId || (this.sampleSourceContext() && this.sampleSourceContext()!.requestId !== nextId)) {
          this.sampleSourceContext.set(null);
        }
        if (this.allowed()) this.syncRoute();
      });

    effect(() => {
      const uid = this.auth.currentUserUid();
      const key = this.authorized() ? uid || '' : '';
      const currentSession = this.session();
      untracked(() => {
        if (!uid) this.deniedUid.set(null);
        if (key === currentSession) return;
        this.clearAllSensitiveState();
        this.session.set(key);
        if (key) this.syncRoute();
      });
    });

    effect(() => {
      const canUnfinished = this.canViewUnfinished();
      untracked(() => {
        const previous = this.prevCanViewUnfinished;
        this.prevCanViewUnfinished = canUnfinished;
        if (!canUnfinished) {
          this.clearUnfinishedState();
          return;
        }
        // Recover open unfinished deep link automatically when sop_view is re-granted in the same session.
        if (
          previous === false
          && this.selectedScope() === 'unfinished'
          && this.selectedBatchId()
          && !this.detail()
          && !this.detailBusy()
        ) {
          void this.loadDetail();
        }
      });
    });

    this.destroy.onDestroy(() => this.clearAllSensitiveState());
  }

  setOffline(value: boolean): void {
    this.offline.set(value);
    if (value) {
      this.clearAllSensitiveState();
      this.session.set('');
    }
  }

  retryAccess(): void {
    this.deniedUid.set(null);
  }

  // ── Mode & Scroll ──
  setMode(next: ExplorerMode): void {
    if (this.mode() === next) return;
    this.mode.set(next);
  }

  saveListScroll(scrollTop: number, mode = this.mode()): void {
    this.scrollPositions[mode] = Math.max(0, Math.round(scrollTop));
  }

  getListScroll(mode = this.mode()): number {
    return this.scrollPositions[mode] ?? 0;
  }

  toggleAdvanced(): void {
    const next = !this.advancedOpen();
    this.advancedOpen.set(next);
    if (next) void this.ensureCatalogsLoaded();
  }

  async ensureCatalogsLoaded(): Promise<void> {
    if (!this.allowed()) return;
    await Promise.all([this.ensureAnalyteCatalogLoaded(), this.ensureSopCatalogLoaded()]);
  }

  private async ensureAnalyteCatalogLoaded(): Promise<void> {

    // 1. Master Analytes (readable by all signed-in users via DeltaSync cache)
    if (this.masterTargetService && !this.analyteCatalogLoaded() && !this.analyteCatalogLoading()) {
      const gen = ++this.analyteCatalogGen;
      const expectedUid = this.auth.currentUserUid();
      this.analyteCatalogLoading.set(true);
      try {
        const items = await this.masterTargetService.getAll();
        if (gen !== this.analyteCatalogGen || expectedUid !== this.auth.currentUserUid() || !this.allowed()) return;
        this.analyteCatalogLoaded.set(items.length > 0);
      } catch {
        // Keep silent; user can retry opening dropdown
      } finally {
        if (gen === this.analyteCatalogGen) this.analyteCatalogLoading.set(false);
      }
    }
  }

  private async ensureSopCatalogLoaded(): Promise<void> {
    // 2. SOP catalog: reuse StateService.sops when available (0 reads); fallback to op=catalog for result_view-only accounts
    if (!this.allowed() || (this.canViewUnfinished() && this.sops().length > 0) || this.sopCatalogLoadedForSession || this.sopCatalogLoading()) return;
    if (typeof this.api.catalog !== 'function') return;

    this.catalogController?.abort();
    const controller = (this.catalogController = new AbortController());
    const gen = ++this.catalogGen;
    const expectedUid = this.auth.currentUserUid();
    this.sopCatalogLoading.set(true);
    this.sopCatalogError.set('');
    try {
      const response = await this.api.catalog(controller.signal);
      if (this.isStaleRequest(gen, this.catalogGen, controller.signal, expectedUid)) return;
      this.apiSopCatalog.set(response.sops ?? []);
      this.sopCatalogLoadedForSession = true;
    } catch (error) {
      if (this.isStaleRequest(gen, this.catalogGen, controller.signal, expectedUid)) return;
      this.sopCatalogError.set(this.handleApiError(error));
    } finally {
      if (gen === this.catalogGen && !controller.signal.aborted) {
        this.sopCatalogLoading.set(false);
      }
    }
  }

  toggleBatchCatalogSelection(group: 'sops' | 'targets', id: string): void {
    const trimmed = id.trim();
    if (!trimmed) return;
    const key = trimmed.toLocaleLowerCase('vi');
    this.batchDraft.update(draft => {
      const next = cloneBatchDraft(draft);
      const idx = next[group].findIndex(item => item.trim().toLocaleLowerCase('vi') === key);
      if (idx >= 0) {
        next[group].splice(idx, 1);
      } else {
        next[group].push(trimmed);
      }
      return next;
    });
  }

  toggleDetailExpanded(): void {
    this.detailExpanded.update(expanded => !expanded);
  }

  // ── Batch Draft Mutators (never trigger API calls) ──
  updateBatchSearch(search: string): void {
    this.batchDraft.update(draft => ({ ...cloneBatchDraft(draft), search }));
  }

  updateBatchScope(scope: ExplorerScope): void {
    const effectiveScope: ExplorerScope = scope === 'unfinished' && !this.canViewUnfinished() ? 'completed' : scope;
    this.batchDraft.update(draft => ({ ...cloneBatchDraft(draft), scope: effectiveScope }));
  }

  updateBatchDates(from: string, to: string): void {
    this.batchDraft.update(draft => ({ ...cloneBatchDraft(draft), from, to }));
  }

  applyBatchDatePreset(preset: Exclude<DatePresetKey, 'custom'>): void {
    const { from, to } = presetDateRange(preset);
    this.updateBatchDates(from, to);
  }

  addBatchTokens(group: TokenGroupKey, raw: string): { addedCount: number; duplicateCount: number } {
    let result = { addedCount: 0, duplicateCount: 0 };
    this.batchDraft.update(draft => {
      const merged = mergeTokenLists(draft[group], raw);
      result = { addedCount: merged.addedCount, duplicateCount: merged.duplicateCount };
      return { ...cloneBatchDraft(draft), [group]: merged.tokens };
    });
    return result;
  }

  removeBatchToken(group: TokenGroupKey, index: number): void {
    this.batchDraft.update(draft => {
      const next = cloneBatchDraft(draft);
      next[group].splice(index, 1);
      return next;
    });
  }

  clearBatchGroup(group: TokenGroupKey): void {
    this.batchDraft.update(draft => ({ ...cloneBatchDraft(draft), [group]: [] }));
  }

  resetBatchDraft(): void {
    this.batchDraft.set(createDefaultBatchDraft());
  }

  // ── Sample Draft Mutators (never trigger API calls) ──
  updateSampleQuery(sample: string): void {
    this.sampleDraft.update(draft => ({ ...cloneSampleDraft(draft), sample }));
  }

  updateSampleDates(from: string, to: string): void {
    this.sampleDraft.update(draft => ({ ...cloneSampleDraft(draft), from, to }));
  }

  applySampleDatePreset(preset: Exclude<DatePresetKey, 'custom'>): void {
    const { from, to } = presetDateRange(preset);
    this.updateSampleDates(from, to);
  }

  resetSampleDraft(): void {
    this.sampleDraft.set(createDefaultSampleDraft());
  }

  // ── Pure Client Mode Transfer Hints (0 API calls) ──
  transferMultiSamplesToBatches(tokens: readonly string[]): void {
    const { from, to } = this.sampleDraft();
    this.batchDraft.update(draft => {
      const next = cloneBatchDraft(draft);
      next.from = from;
      next.to = to;
      next.scope = 'completed';
      next.samples = [...tokens];
      return next;
    });
    this.advancedOpen.set(true);
    this.mode.set('batches');
    void this.ensureCatalogsLoaded();
  }

  transferSingleSampleToSampleMode(sampleCode: string): void {
    const { from, to } = this.batchDraft();
    this.sampleDraft.set({ from, to, sample: sampleCode.trim() });
    this.mode.set('sample');
  }

  // ── Search Execution (explicit user confirmation only) ──
  submitBatchSearch(): void {
    if (!this.allowed() || !this.batchValidation().valid) return;
    const draft = cloneBatchDraft(this.batchDraft());
    if (draft.scope === 'unfinished' && !this.canViewUnfinished()) {
      draft.scope = 'completed';
      this.batchDraft.set(cloneBatchDraft(draft));
    }
    const applied = toExplorerBatchFilters(draft);
    this.batchApplied.set(applied);
    this.scrollPositions.batches = 0;
    void this.loadBatches(false);
  }

  async loadBatches(more: boolean): Promise<void> {
    const applied = this.batchApplied();
    if (!applied || !this.allowed()) return;
    if (applied.scope === 'unfinished' && !this.canViewUnfinished()) {
      this.clearUnfinishedState('Bạn không có quyền xem mẻ đã duyệt (chưa hoàn thành).');
      return;
    }
    if (more && (!this.batchCursor() || this.batchBusy())) return;

    const cursor = more ? this.batchCursor() : null;
    this.batchController?.abort();
    const controller = (this.batchController = new AbortController());
    const gen = ++this.batchGen;
    const expectedUid = this.auth.currentUserUid();

    if (!more) {
      this.batches.set([]);
      this.batchCursor.set(null);
      this.batchScan.set(null);
      this.batchPartial.set(false);
      this.batchWarnings.set([]);
      this.batchStatus.set('loading');
    } else {
      this.batchStatus.set('loading-more');
    }
    this.batchError.set('');

    try {
      const page = await this.api.batches(applied, cursor, controller.signal);
      if (this.isStaleRequest(gen, this.batchGen, controller.signal, expectedUid)) return;

      this.batches.update(items =>
        [...new Map([...items, ...page.items].map(item => [item.requestId, item])).values()]
      );
      this.batchScan.set(page.scan ?? null);
      this.batchCursor.set(page.nextCursor);
      this.batchPartial.set(page.completeness === 'partial');
      if (more) {
        this.batchWarnings.update(prev => this.mergeWarnings(prev, page.warnings));
      } else {
        this.batchWarnings.set(page.warnings);
      }
      this.batchStatus.set('success');
    } catch (error) {
      if (this.isStaleRequest(gen, this.batchGen, controller.signal, expectedUid)) return;
      if (error instanceof ExplorerApiError && error.status === 403 && error.code === 'SCOPE_FORBIDDEN') {
        this.clearUnfinishedState(error.message);
        return;
      }
      this.batchError.set(this.handleApiError(error));
      this.batchStatus.set('error');
    }
  }

  submitSampleSearch(): void {
    if (!this.allowed() || !this.sampleValidation().valid) return;
    const applied = toExplorerSampleFilters(cloneSampleDraft(this.sampleDraft()));
    this.sampleApplied.set(applied);
    this.scrollPositions.sample = 0;
    void this.loadSamplePublications(false);
  }

  async loadSamplePublications(more: boolean): Promise<void> {
    const applied = this.sampleApplied();
    if (!applied || !this.allowed()) return;
    if (more && (!this.sampleCursor() || this.sampleBusy())) return;

    const cursor = more ? this.sampleCursor() : null;
    this.sampleController?.abort();
    const controller = (this.sampleController = new AbortController());
    const gen = ++this.sampleGen;
    const expectedUid = this.auth.currentUserUid();

    if (!more) {
      this.samplePublications.set([]);
      this.sampleCursor.set(null);
      this.sampleScan.set(null);
      this.samplePartial.set(false);
      this.sampleWarnings.set([]);
      this.sampleStatus.set('loading');
    } else {
      this.sampleStatus.set('loading-more');
    }
    this.sampleError.set('');

    try {
      const page = await this.api.samplePublications(applied, cursor, controller.signal);
      if (this.isStaleRequest(gen, this.sampleGen, controller.signal, expectedUid)) return;

      // Preserve backend rowKey contract for dedup across child batches of a master publication
      this.samplePublications.update(items => {
        const unique = new Map(items.map(item => [item.rowKey, item]));
        for (const item of page.items) {
          if (!unique.has(item.rowKey)) unique.set(item.rowKey, item);
        }
        return [...unique.values()];
      });
      this.sampleScan.set(page.scan ?? null);
      this.sampleCursor.set(page.nextCursor);
      this.samplePartial.set(page.completeness === 'partial');
      if (more) {
        this.sampleWarnings.update(prev => this.mergeWarnings(prev, page.warnings));
      } else {
        this.sampleWarnings.set(page.warnings);
      }
      this.sampleStatus.set('success');
    } catch (error) {
      if (this.isStaleRequest(gen, this.sampleGen, controller.signal, expectedUid)) return;
      this.sampleError.set(this.handleApiError(error));
      this.sampleStatus.set('error');
    }
  }

  // ── Navigation to Detail ──
  selectBatch(id: string): void {
    this.sampleSourceContext.set(null);
    if (!id) this.detailExpanded.set(false);
    const scope = this.batchApplied()?.scope || 'completed';
    void this.router.navigate(['/result-explorer'], {
      queryParams: id ? { batch: id, scope } : {},
    });
  }

  openSampleSource(row: ExplorerSamplePublication): void {
    this.sampleSourceContext.set({
      requestId: row.requestId,
      ownerRequestId: row.ownerRequestId,
      seriesId: row.seriesId,
      version: row.version,
      pdfUrl: row.pdfUrl,
      sampleCode: row.sampleCode,
    });
    void this.router.navigate(['/result-explorer'], {
      queryParams: { batch: row.requestId, scope: 'completed' },
    });
  }

  // ── Detail, Tabs, Publication & History ──
  switchTab(nextTab: ExplorerDetailTab): void {
    if (this.isApprovedUnfinished() && nextTab !== 'pdf') return;
    const prevTab = this.tab();
    this.tab.set(nextTab);

    if (nextTab === 'results' || nextTab === 'qc') {
      // Share in-flight publication request across Results <-> QC without aborting!
      if (this.publicationBusy()) return;
      if (this.selectedPublication()) return;

      const current = this.detail();
      if (!current || current.batch.completed === false) return;
      const auto = resolveAutoSelectPublication(current.publications, this.activeSampleContextForDetail());
      if (!auto) return;
      if (auto.shouldFetch) {
        void this.openPublication(auto.publication);
      } else {
        this.selectLegacyPdfOnlyPublication(auto.publication);
      }
      return;
    }

    // Leaving Results/QC to PDF/History cancels an unfinished publication load
    if ((prevTab === 'results' || prevTab === 'qc') && this.publicationBusy()) {
      this.closePublication();
    }

    if (nextTab === 'history') {
      const owner = this.historyOwner();
      if (owner && !this.historyPages.has(owner) && !this.historyBusy()) {
        void this.loadHistory(false);
      }
    }
  }

  changeHistoryOwner(owner: string): void {
    if (owner === this.historyOwner()) return;
    this.closePublication();
    this.historyController?.abort();
    this.historyGen++;
    this.historyOwner.set(owner);

    const cached = this.historyPages.get(owner);
    if (cached) {
      this.applyHistoryPage(cached);
      this.historyError.set('');
      this.historyBusy.set(false);
      this.historyLoadingMore.set(false);
    } else {
      this.historyItems.set([]);
      this.historyCursor.set(null);
      this.historyWarnings.set([]);
      this.historyPartial.set(false);
      this.historyError.set('');
      this.historyBusy.set(false);
      this.historyLoadingMore.set(false);
      void this.loadHistory(false);
    }
  }

  async loadDetail(): Promise<void> {
    this.detailController?.abort();
    this.historyController?.abort();
    this.historyGen++;
    this.historyPages.clear();
    this.closePublication();

    this.detail.set(null);
    this.detailError.set('');
    this.detailBusy.set(false);
    this.historyItems.set([]);
    this.historyOwner.set('');
    this.historyCursor.set(null);
    this.historyWarnings.set([]);
    this.historyPartial.set(false);
    this.historyError.set('');
    this.historyBusy.set(false);
    this.historyLoadingMore.set(false);
    this.tab.set('pdf');

    const id = this.selectedBatchId();
    if (!id || !this.allowed()) return;

    const scope = this.selectedScope();
    if (scope === 'unfinished' && !this.canViewUnfinished()) {
      this.detailError.set('Bạn không có quyền xem mẻ đã duyệt (chưa hoàn thành).');
      return;
    }

    const controller = (this.detailController = new AbortController());
    const gen = ++this.detailGen;
    const expectedUid = this.auth.currentUserUid();
    this.detailBusy.set(true);

    try {
      const detail = await this.api.batch(id, controller.signal, scope);
      if (this.isStaleRequest(gen, this.detailGen, controller.signal, expectedUid)) return;
      this.detail.set(detail);
      this.historyOwner.set(detail.historyOwners[0]?.id || '');
      this.detailBusy.set(false);
    } catch (error) {
      if (this.isStaleRequest(gen, this.detailGen, controller.signal, expectedUid)) return;
      if (error instanceof ExplorerApiError && error.status === 403 && error.code === 'SCOPE_FORBIDDEN') {
        this.clearUnfinishedState(error.message);
        return;
      }
      this.detailError.set(this.handleApiError(error));
      if (error instanceof ExplorerApiError && error.status === 404) {
        this.batches.update(items => items.filter(item => item.requestId !== id));
      }
      this.detailBusy.set(false);
    }
  }

  async loadHistory(more: boolean): Promise<void> {
    const owner = this.historyOwner();
    const batchId = this.selectedBatchId();
    if (!owner || !batchId || !this.detail() || this.isApprovedUnfinished() || !this.allowed()) return;
    if (this.historyBusy() || (more && !this.historyCursor())) return;

    const cursor = more ? this.historyCursor() : null;
    this.historyController?.abort();
    const controller = (this.historyController = new AbortController());
    const gen = ++this.historyGen;
    const expectedUid = this.auth.currentUserUid();

    if (!more) {
      this.historyPages.delete(owner);
      this.closePublication();
      this.historyItems.set([]);
      this.historyCursor.set(null);
      this.historyWarnings.set([]);
      this.historyPartial.set(false);
    }
    this.historyBusy.set(true);
    this.historyLoadingMore.set(more);
    this.historyError.set('');

    try {
      const page = await this.api.history(batchId, owner, cursor, controller.signal);
      if (this.isStaleRequest(gen, this.historyGen, controller.signal, expectedUid)) return;
      const items = [...new Map([...this.historyItems(), ...page.items].map(item => [item.historyId, item])).values()];
      const warnings = more ? this.mergeWarnings(this.historyWarnings(), page.warnings) : page.warnings;
      const combined: ExplorerPage<ExplorerPublication> = { ...page, items, warnings };
      this.historyPages.set(owner, combined);
      this.applyHistoryPage(combined);
      this.historyBusy.set(false);
      this.historyLoadingMore.set(false);
    } catch (error) {
      if (this.isStaleRequest(gen, this.historyGen, controller.signal, expectedUid)) return;
      if (!this.invalidateDetailIfNeeded(error)) {
        this.historyError.set(this.handleApiError(error));
      }
      this.historyBusy.set(false);
      this.historyLoadingMore.set(false);
    }
  }

  closePublication(): void {
    this.publicationController?.abort();
    this.publicationGen++;
    this.pendingPublicationKey = null;
    this.selectedPublication.set(null);
    this.activePublicationKey.set(null);
    this.resultValues.set([]);
    this.qcValues.set([]);
    this.detailLocalFilter.set('');
    this.publicationBusy.set(false);
    this.publicationError.set('');
    this.publicationWarnings.set([]);
  }

  async openPublication(report: ExplorerPublication, targetTab?: 'results' | 'qc'): Promise<void> {
    const batchId = this.selectedBatchId();
    if (!this.allowed() || !batchId || !this.detail() || this.isApprovedUnfinished()) return;

    const reqKey = publicationRequestKey(batchId, report);
    if (targetTab) this.tab.set(targetTab);

    // Already loading this exact publication version -> share in-flight request!
    if (this.publicationBusy() && this.pendingPublicationKey === reqKey) return;
    // Already loaded this exact publication version -> reuse directly!
    if (!this.publicationBusy() && this.selectedPublication() && this.activePublicationKey() === reqKey) return;

    // Switching to a different publication -> immediately clear old numbers & warnings
    this.closePublication();

    if (!canFetchPublicationDetail(report)) {
      this.selectLegacyPdfOnlyPublication(report);
      return;
    }

    const controller = (this.publicationController = new AbortController());
    const gen = ++this.publicationGen;
    const expectedUid = this.auth.currentUserUid();
    this.pendingPublicationKey = reqKey;
    this.publicationBusy.set(true);

    try {
      const result = report.historyId
        ? await this.api.publication(batchId, report.ownerRequestId, report.historyId, controller.signal)
        : await this.api.currentPublication(batchId, report.ownerRequestId, report.seriesId!, report.version!, controller.signal);

      if (this.isStaleRequest(gen, this.publicationGen, controller.signal, expectedUid)) return;
      if (this.selectedBatchId() !== batchId) return;

      this.selectedPublication.set(result.publication);
      this.activePublicationKey.set(reqKey);
      this.resultValues.set(result.results ?? []);
      this.qcValues.set(result.qc ?? []);
      this.publicationWarnings.set(result.warnings);
      this.publicationBusy.set(false);
      this.pendingPublicationKey = null;
    } catch (error) {
      if (this.isStaleRequest(gen, this.publicationGen, controller.signal, expectedUid)) return;
      this.pendingPublicationKey = null;
      this.publicationBusy.set(false);
      if (this.invalidateDetailIfNeeded(error)) return;
      if (error instanceof ExplorerApiError && error.status === 422 && report.pdfUrl) {
        this.selectedPublication.set(report);
        this.activePublicationKey.set(reqKey);
        this.publicationWarnings.set([{ code: 'SNAPSHOT_UNVERIFIED', message: error.message }]);
        this.publicationError.set('');
        return;
      }
      this.publicationError.set(this.handleApiError(error));
    }
  }

  private selectLegacyPdfOnlyPublication(report: ExplorerPublication): void {
    const batchId = this.selectedBatchId();
    this.selectedPublication.set(report);
    this.activePublicationKey.set(batchId ? publicationRequestKey(batchId, report) : null);
    this.resultValues.set([]);
    this.qcValues.set([]);
    this.publicationError.set('');
    this.publicationWarnings.set([
      {
        code: 'SNAPSHOT_UNVERIFIED',
        message: report.pdfUrl
          ? 'Phiếu legacy chưa có định danh phiên bản để đối chiếu số liệu. Hãy mở PDF đã phát hành.'
          : 'Phiếu này chưa có định danh phiên bản hoặc liên kết PDF hợp lệ.',
      },
    ]);
  }

  private syncRoute(): void {
    const id = this.selectedBatchId();
    const key = id ? `${this.selectedScope()}:${id}` : '';
    if (key !== this.activeDetailRouteKey) {
      this.activeDetailRouteKey = key;
      void this.loadDetail();
    }
  }

  private clearUnfinishedState(errorMessage?: string): void {
    if (this.batchDraft().scope === 'unfinished') {
      this.batchDraft.update(draft => ({ ...cloneBatchDraft(draft), scope: 'completed' }));
    }
    if (this.batchApplied()?.scope === 'unfinished') {
      this.batchController?.abort();
      this.batchGen++;
      this.batchApplied.set(null);
      this.batchStatus.set(errorMessage ? 'error' : 'idle');
      this.batches.set([]);
      this.batchCursor.set(null);
      this.batchScan.set(null);
      this.batchPartial.set(false);
      this.batchWarnings.set([]);
      this.batchError.set(errorMessage ?? '');
    } else if (errorMessage) {
      this.batchError.set(errorMessage);
    }
    if (this.selectedScope() === 'unfinished' && this.selectedBatchId()) {
      this.detailController?.abort();
      this.detailGen++;
      this.closePublication();
      this.detail.set(null);
      this.detailBusy.set(false);
      this.detailError.set(errorMessage ?? 'Bạn không có quyền xem mẻ đã duyệt (chưa hoàn thành).');
    }
  }

  private clearAllSensitiveState(): void {
    this.catalogController?.abort();
    this.batchController?.abort();
    this.sampleController?.abort();
    this.detailController?.abort();
    this.historyController?.abort();
    this.catalogGen++;
    this.batchGen++;
    this.sampleGen++;
    this.detailGen++;
    this.historyGen++;
    this.closePublication();

    this.apiSopCatalog.set([]);
    this.sopCatalogLoadedForSession = false;
    this.sopCatalogLoading.set(false);
    this.sopCatalogError.set('');
    this.analyteCatalogGen++;
    this.analyteCatalogLoaded.set(false);
    this.analyteCatalogLoading.set(false);
    this.advancedOpen.set(false);

    this.activeDetailRouteKey = '';
    this.scrollPositions = { batches: 0, sample: 0 };
    this.sampleSourceContext.set(null);
    this.detailExpanded.set(false);

    this.batchDraft.set(createDefaultBatchDraft());
    this.batchApplied.set(null);
    this.batchStatus.set('idle');
    this.batches.set([]);
    this.batchCursor.set(null);
    this.batchScan.set(null);
    this.batchPartial.set(false);
    this.batchWarnings.set([]);
    this.batchError.set('');

    this.sampleDraft.set(createDefaultSampleDraft());
    this.sampleApplied.set(null);
    this.sampleStatus.set('idle');
    this.samplePublications.set([]);
    this.sampleCursor.set(null);
    this.sampleScan.set(null);
    this.samplePartial.set(false);
    this.sampleWarnings.set([]);
    this.sampleError.set('');

    this.historyPages.clear();
    this.detail.set(null);
    this.detailBusy.set(false);
    this.detailError.set('');
    this.historyItems.set([]);
    this.historyOwner.set('');
    this.historyCursor.set(null);
    this.historyWarnings.set([]);
    this.historyPartial.set(false);
    this.historyBusy.set(false);
    this.historyLoadingMore.set(false);
    this.historyError.set('');
    this.tab.set('pdf');
  }

  private applyHistoryPage(page: ExplorerPage<ExplorerPublication>): void {
    this.historyItems.set(page.items);
    this.historyCursor.set(page.nextCursor);
    this.historyWarnings.set(page.warnings);
    this.historyPartial.set(page.completeness === 'partial');
  }

  private mergeWarnings(existing: readonly ExplorerWarning[], incoming: readonly ExplorerWarning[]): ExplorerWarning[] {
    const retained = existing.filter(w => w.code !== 'READ_BUDGET' && w.code !== 'HISTORY_READ_BUDGET');
    return [...new Map([...retained, ...incoming].map(w => [w.code, w])).values()];
  }

  private isStaleRequest(gen: number, currentGen: number, signal: AbortSignal, expectedUid: string | null): boolean {
    return gen !== currentGen || signal.aborted || !this.allowed() || expectedUid !== this.auth.currentUserUid();
  }

  private handleApiError(error: unknown): string {
    if (error instanceof ExplorerApiError && (error.status === 401 || error.status === 403)) {
      if (error.status === 403 && error.code === 'SCOPE_FORBIDDEN') {
        return error.message;
      }
      this.deniedUid.set(this.auth.currentUserUid());
      this.clearAllSensitiveState();
    }
    return error instanceof ExplorerApiError ? error.message : 'Không thể kết nối. Vui lòng thử lại.';
  }

  private invalidateDetailIfNeeded(error: unknown): boolean {
    if (!(error instanceof ExplorerApiError) || (error.status !== 404 && error.status !== 409)) return false;
    this.detail.set(null);
    this.historyPages.clear();
    this.closePublication();
    this.detailError.set(error.message);
    return true;
  }
}
