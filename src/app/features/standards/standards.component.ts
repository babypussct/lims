import { ChangeDetectionStrategy, Component, inject, signal, computed, OnInit, OnDestroy, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { StateService } from '../../core/services/state.service';
import { StandardService } from './standard.service';
import {
  DeltaSyncDiagnostic,
  DeltaSyncResourceLimitState,
} from '../../core/services/delta-sync.service';
import { FirebaseService } from '../../core/services/firebase.service';
import { ReferenceStandard, UsageLog, ImportPreviewItem, ImportUsageLogPreviewItem, StandardRequest, PurchaseRequest, CoaMatchItem, StandardDeviceCode, StandardTagOption } from '../../core/models/standard.model';
import { formatNum, calculateSimilarityScore } from '../../shared/utils/utils';
import { getSameStandardLots, isFefoCandidate, sortStandardsByFefo } from '../../shared/utils/standard-fefo';
import { ToastService } from '../../core/services/toast.service';
import { ReadPathFlagsService } from '../../core/services/read-path-flags.service';
import { ConfirmationService } from '../../core/services/confirmation.service';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { AuthService, UserProfile } from '../../core/services/auth.service';
import { GoogleDriveService } from '../../core/services/google-drive.service';
import { PrintService } from '../../core/services/print.service';
import { ProgressService } from '../../core/services/progress.service';
import { QueryDocumentSnapshot, Unsubscribe } from 'firebase/firestore';

import { StandardsFormModalComponent } from './components/standards-form-modal.component';
import { StandardsPrintModalComponent } from './components/standards-print-modal.component';
import { StandardsImportUsageModalComponent } from './components/standards-import-modal.component';
import { StandardsImportDataModalComponent } from './components/standards-import-data-modal.component';
import { StandardsHistoryModalComponent } from './components/standards-history-modal.component';
import { StandardsPurchaseModalComponent } from './components/standards-purchase-modal.component';
import { StandardsBulkCoaModalComponent } from './components/standards-bulk-coa-modal.component';
import { StandardsToolbarComponent } from './components/standards-toolbar.component';
import { StandardsInternalIdSyncModalComponent } from './components/standards-internal-id-sync-modal.component';
import { StandardsHiddenCodeRecallModalComponent } from './components/standards-hidden-code-recall-modal.component';
import { StandardsDuplicateCodeReconciliationModalComponent } from './components/standards-duplicate-code-reconciliation-modal.component';
import { StandardsFilterComponent } from './components/standards-filter.component';
import { StandardsListViewComponent } from './components/standards-list-view.component';
import { StandardsGridViewComponent } from './components/standards-grid-view.component';
import { StandardsAssignModalComponent } from './components/standards-assign-modal.component';
import { StandardsDataCleanupModalComponent } from './components/standards-data-cleanup-modal.component';
import { StandardsBackfillModalComponent, BackfillData } from './components/standards-backfill-modal.component';
import { StandardsBulkTagModalComponent } from './components/standards-bulk-tag-modal.component';
import { StandardsTagManagerModalComponent } from './components/standards-tag-manager-modal.component';
import { StandardsExportModalComponent } from './components/standards-export-modal.component';
import { StandardExportPreparedWorkbook } from './export/standard-export.types';
import { downloadPreparedStandardExport } from './export/standard-export.writer';
import { readStandardText } from './standard-detail.utils';
import { StandardTagCatalogService } from './services/standard-tag-catalog.service';
import { StandardBulkTagMode, formatMethodOptionLabel, summarizeStockByUnit, StockSummaryResult } from './services/standard-tag.utils';

type StandardAuditSort = 'name_asc' | 'name_desc' | 'expiry_asc' | 'expiry_desc' | 'manufacturer' | 'internal_id';
@Component({
  selector: 'app-standards',
  standalone: true,
  imports: [CommonModule, FormsModule, StandardsFormModalComponent, StandardsPrintModalComponent, StandardsImportDataModalComponent, StandardsImportUsageModalComponent, StandardsHistoryModalComponent, StandardsPurchaseModalComponent, StandardsBulkCoaModalComponent, StandardsToolbarComponent, StandardsInternalIdSyncModalComponent, StandardsHiddenCodeRecallModalComponent, StandardsDuplicateCodeReconciliationModalComponent, StandardsFilterComponent, StandardsListViewComponent, StandardsGridViewComponent, StandardsAssignModalComponent, StandardsDataCleanupModalComponent, StandardsBackfillModalComponent, StandardsBulkTagModalComponent, StandardsTagManagerModalComponent, StandardsExportModalComponent],
  templateUrl: './standards.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class StandardsComponent implements OnInit, OnDestroy {
  state = inject(StateService);
  auth = inject(AuthService);
  stdService = inject(StandardService);
  firebaseService = inject(FirebaseService);
  toast = inject(ToastService);
  confirmationService = inject(ConfirmationService);
  sanitizer: DomSanitizer = inject(DomSanitizer);
  router = inject(Router);
  private route = inject(ActivatedRoute);
  private routeSub?: { unsubscribe(): void };
  googleDriveService = inject(GoogleDriveService);
  printService = inject(PrintService);
  progressService = inject(ProgressService);
  tagCatalog = inject(StandardTagCatalogService);
  private readPaths = inject(ReadPathFlagsService);
  Math = Math;
  isLoading = signal(true);
  quickUploadStdId = signal<string>(''); // Track which std is being quick-uploaded
  private quickUploadStd: ReferenceStandard | null = null;
  isImporting = signal(false);
  isParsingImport = signal(false);
  isProcessing = signal(false); // Hardened UX State
  showTagManagerModal = signal(false);

  // Responsive view mode: mobile (touch device) defaults to grid, desktop defaults to list
  private mobileMediaQuery = window.matchMedia('(max-width: 767px), (hover: none) and (pointer: coarse)');
  viewMode = signal<'list' | 'grid'>(this.mobileMediaQuery.matches ? 'grid' : (this.stdService.listState.viewMode || 'list'));
  private onMediaChange = (e: MediaQueryListEvent) => this.viewMode.set(e.matches ? 'grid' : 'list');
  searchTerm = signal(this.stdService.listState.searchTerm || '');
  sortOption = signal<string>(this.stdService.listState.sortOption || 'received_desc');
  searchSubject = new Subject<string>();

  // --- CHANGED: CLIENT-SIDE STATE ---
  allStandards = signal<ReferenceStandard[]>([]); // Holds ALL data from Firebase stream
  displayLimit = signal<number>(50); // Virtual scroll limit
  readonly isAuditMode = computed(() => this.auth.isStandardAuditMode());
  auditSortOption = signal<StandardAuditSort>('name_asc');
  auditDisplayLimit = signal<number>(50);
  activeWidgetFilter = signal<'all' | 'expired' | 'expiring_soon' | 'expiring_3months' | 'low_stock'>('all');
  activeMethodTagFilter = signal<string | null>(null);
  activeDeviceFilter = signal<StandardDeviceCode | 'all'>('all');
  private snapshotUnsub?: Unsubscribe;
  syncPauseState = signal<DeltaSyncResourceLimitState | null>(null);
  syncDiagnosticError = signal<DeltaSyncDiagnostic | null>(null);
  isRetryingDeltaSync = signal(false);

  // --- Export State ---
  showExportModal = signal(false);
  isExporting = signal(false);
  exportCompleted = signal(false);
  private readonly EXPORT_CATALOGUE_TTL_MS = 3 * 60_000;
  /** Verified rows the live list does not carry, held only while exporting. */
  private exportOnlyRows = signal<ReferenceStandard[]>([]);
  private exportOpenToken = 0;
  /** Live rows win, so an update received during export is never overwritten. */
  catalogueRows = computed(() => {
    const live = this.allStandards();
    const extra = this.exportOnlyRows();
    if (extra.length === 0) return live;
    const liveIds = new Set(live.map(item => item.id));
    return [...live, ...extra.filter(item => !liveIds.has(item.id))];
  });

  // --- Purchase Requests State (Staff) ---
  showPurchaseRequestModal = signal(false);
  selectedPurchaseStd = signal<ReferenceStandard | null>(null);

  // Stats Computed
  stats = computed(() => {
      const data = this.allStandards();
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const thirtyDays = today + 30 * 24 * 60 * 60 * 1000;
      // Logic 3 thang: lay thang hien tai + 3 thang, bat ke ngay
      const threeMonthsEnd = new Date(now.getFullYear(), now.getMonth() + 4, 1).getTime(); // exclusive
      const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

      let expired = 0;
      let expiringSoon = 0;
      let expiring3Months = 0;
      let lowStock = 0;

      data.forEach(item => {
          if ((item.current_amount / (item.initial_amount || 1)) <= 0.2) {
              lowStock++;
          }
          if (item.expiry_date) {
              const expDate = new Date(item.expiry_date).getTime();
              if (expDate < today) {
                  expired++;
              } else if (expDate <= thirtyDays) {
                  expiringSoon++;
              }
              if (expDate >= thisMonthStart && expDate < threeMonthsEnd) {
                  expiring3Months++;
              }
          }
      });

      return { expired, expiringSoon, expiring3Months, lowStock, total: data.length };
  });

  filteredItems = computed(() => {
      let data = this.catalogueRows().filter(item => !item._isDeleted && (item.status as any) !== 'DELETED');
      const term = this.searchTerm().trim().toLowerCase();
      const widgetFilter = this.activeWidgetFilter();

      const methodKey = this.activeMethodTagFilter();
      if (methodKey) {
          // An exact method is the authoritative filter. The device facet is
          // only a discovery aid for narrowing the method catalog.
          data = data.filter(item => (item.sop_tags || []).includes(methodKey));
      } else if (this.activeDeviceFilter() !== 'all') {
          const device = this.activeDeviceFilter() as StandardDeviceCode;
          data = data.filter(item => {
              const codes = new Set<StandardDeviceCode>();
              for (const key of item.sop_tags || []) {
                  const option = this.tagCatalog.resolveTag(key);
                  for (const code of option.deviceCodes || []) codes.add(code);
              }
              return codes.has(device);
          });
      }

      // 1. WIDGET FILTER
      if (widgetFilter !== 'all') {
          const now = new Date();
          const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          const thirtyDays = today + 30 * 24 * 60 * 60 * 1000;
          const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
          const threeMonthsEnd = new Date(now.getFullYear(), now.getMonth() + 4, 1).getTime(); // exclusive

          data = data.filter(item => {
              if (widgetFilter === 'low_stock') {
                  return (item.current_amount / (item.initial_amount || 1)) <= 0.2;
              }

              if (!item.expiry_date) return false;
              const expDate = new Date(item.expiry_date).getTime();

              if (widgetFilter === 'expired') {
                  return expDate < today;
              }
              if (widgetFilter === 'expiring_soon') {
                  return expDate >= today && expDate <= thirtyDays;
              }
              if (widgetFilter === 'expiring_3months') {
                  return expDate >= thisMonthStart && expDate < threeMonthsEnd;
              }
              return true;
          });
      }

      // 2. SEARCH FILTER
      if (term) {
          const normalize = (s: any) => s ? String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() : '';
          const searchTerms = term.split('+').map(t => normalize(t.trim())).filter(t => t.length > 0);

          data = data.filter(item => {
              // Cover ALL information of the standard by concatenating all values
              // Additionally, format YYYY-MM-DD dates as DD/MM/YYYY so user can search exactly what they see
              const searchStr = Object.values(item)
                  .filter(val => val !== null && val !== undefined && typeof val !== 'object')
                  .map(val => {
                      let str = String(val);
                      if (typeof val === 'string' && val.match(/^\d{4}-\d{2}-\d{2}/)) {
                          const parts = val.split('T')[0].split('-');
                          if (parts.length === 3) str += ` ${parts[2]}/${parts[1]}/${parts[0]}`;
                      }
                      return normalize(str);
                  })
                  .join(' ');

              return searchTerms.every(t => searchStr.includes(t));
          });

          // Inject search score if search term is active
          data = data.map(item => ({
              ...item,
              search_score: calculateSimilarityScore(term, item)
          }));
      }

      // 3. SORT
      const option = this.sortOption();
      return data.sort((a, b) => {
          // If searching, prioritize search score over fallback sort method
          if (term && (b as any).search_score !== (a as any).search_score) {
              return ((b as any).search_score || 0) - ((a as any).search_score || 0);
          }

          switch (option) {
              case 'name_asc': return (a.name || '').localeCompare(b.name || '');
              case 'name_desc': return (b.name || '').localeCompare(a.name || '');
              case 'received_desc': return (b.received_date || '').localeCompare(a.received_date || '');
              case 'expiry_asc': return (a.expiry_date || '9999').localeCompare(b.expiry_date || '9999');
              case 'expiry_desc': return (b.expiry_date || '').localeCompare(a.expiry_date || '');
              case 'updated_desc':
                  const ta = (a.lastUpdated?.seconds || 0);
                  const tb = (b.lastUpdated?.seconds || 0);
                  return tb - ta;
              default: return (b.received_date || '').localeCompare(a.received_date || '');
          }
      });
  });

  /** Overview numbers always follow the active method/device/widget/search set. */
  groupFilteredStats = computed(() => this.computeStats(this.filteredItems()));
  filteredStockSummary = computed<StockSummaryResult>(() => summarizeStockByUnit(this.filteredItems()));

  // Display subset for DOM performance
  visibleItems = computed(() => {
      return this.filteredItems().slice(0, this.displayLimit()).map(item => ({
          ...item,
           derivedDeviceCodes: this.tagCatalog.deriveDeviceCodes(item.sop_tags),
           derivedMethodLabels: (item.sop_tags || [])
               .map(key => formatMethodOptionLabel(this.tagCatalog.resolveTag(key)))
               .filter(Boolean),
      }));
  });

  hasMore = computed(() => this.visibleItems().length < this.filteredItems().length);

  /**
   * Audit search/sort deliberately uses only the ten approved fields. This
   * keeps the normal all-field search and its derived operational facets out
   * of the Audit surface while reusing the same in-memory DeltaSync result.
   */
  auditFilteredItems = computed(() => {
      let data = this.catalogueRows().filter(item => !item._isDeleted && (item.status as any) !== 'DELETED');
      const normalize = (value: unknown) => String(value ?? '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();
      const term = normalize(this.searchTerm().trim());
      const searchTerms = term.split('+').map(value => value.trim()).filter(Boolean);

      if (searchTerms.length > 0) {
          data = data.filter(item => {
              const expiry = item.expiry_date || '';
              const expiryDisplay = expiry.match(/^\d{4}-\d{2}-\d{2}/)
                  ? expiry.slice(0, 10).split('-').reverse().join('/')
                  : '';
              const searchable = normalize([
                  item.name,
                  formatNum(item.initial_amount),
                  item.unit,
                  item.product_code,
                  item.lot_number,
                  item.manufacturer,
                  item.cas_number,
                  expiry,
                  expiryDisplay,
                  item.storage_condition,
                  item.internal_id,
              ].join(' '));
              return searchTerms.every(value => searchable.includes(value));
          });
      }

      const compareText = (left: unknown, right: unknown) => normalize(left).localeCompare(normalize(right));
      const option = this.auditSortOption();
      return data.sort((left, right) => {
          switch (option) {
              case 'name_desc': return compareText(right.name, left.name);
              case 'expiry_asc': return compareText(left.expiry_date || '9999-12-31', right.expiry_date || '9999-12-31');
              case 'expiry_desc': return compareText(right.expiry_date || '', left.expiry_date || '');
              case 'manufacturer': return compareText(left.manufacturer, right.manufacturer) || compareText(left.name, right.name);
              case 'internal_id': return compareText(left.internal_id, right.internal_id) || compareText(left.name, right.name);
              case 'name_asc':
              default: return compareText(left.name, right.name);
          }
      });
  });

  auditVisibleItems = computed(() => this.auditFilteredItems().slice(0, this.auditDisplayLimit()));
  auditHasMore = computed(() => this.auditVisibleItems().length < this.auditFilteredItems().length);

  selectedIds = signal<Set<string>>(new Set());
  showBulkTagModal = signal(false);

  /** Danh sach lo cung ten voi selectedStd(), da sap xep FEFO. Dung cho Assign Modal. */
  sameNameAsSelected = computed(() => {
    const sel = this.selectedStd();
    if (!sel) return [];
    return sortStandardsByFefo(getSameStandardLots(sel, this.allStandards(), false));
  });

  /** Các chuẩn đang được tick chọn để truyền vào trình cấu hình xuất Excel. */
  selectedExportItems = computed(() => {
    const ids = this.selectedIds();
    if (ids.size === 0) return [];
    return this.catalogueRows().filter(
      item => !item._isDeleted && (item.status as any) !== 'DELETED' && ids.has(item.id)
    );
  });

  /** Mô tả ngắn bộ lọc đang áp dụng trên danh sách chuẩn. */
  exportFilterSummary = computed(() => {
    const parts: string[] = [];
    const filter = this.activeWidgetFilter();
    const filterLabels: Record<string, string> = {
      expired: 'Đã hết hạn',
      expiring_soon: 'Sắp hết hạn 30 ngày',
      expiring_3months: 'Sắp hết hạn 3 tháng tới',
      low_stock: 'Tồn kho thấp',
    };
    if (filter !== 'all') parts.push(`Lọc: ${filterLabels[filter] || filter}`);
    const methodKey = this.activeMethodTagFilter();
    if (methodKey) {
      parts.push(`Phương pháp: ${formatMethodOptionLabel(this.tagCatalog.resolveTag(methodKey))}`);
    } else if (this.activeDeviceFilter() !== 'all') {
      parts.push(`Thiết bị: ${this.activeDeviceFilter()}`);
    }
    const search = this.searchTerm().trim();
    if (search) parts.push(`Tìm: “${search}”`);
    return parts.length > 0 ? parts.join(' · ') : 'Đang hiển thị theo bộ lọc hiện tại';
  });

  // Import Preview State
  importPreviewData = signal<ImportPreviewItem[]>([]);
  pendingImportFile = signal<File | null>(null);
  importSheetNames = signal<string[]>([]);
  selectedImportSheet = signal('');
  importUsageLogPreviewData = signal<ImportUsageLogPreviewItem[]>([]);
  validUsageLogsCount = computed(() => this.importUsageLogPreviewData().filter(i => i.isValid && !i.isDuplicate).length);
  duplicateUsageLogsCount = computed(() => this.importUsageLogPreviewData().filter(i => i.isDuplicate).length);
  errorUsageLogsCount = computed(() => this.importUsageLogPreviewData().filter(i => !i.isValid && !i.isDuplicate).length);

  selectedStd = signal<ReferenceStandard | null>(null);
  selectedStandardsToPrint = signal<ReferenceStandard[]>([]);

  historyStd = signal<ReferenceStandard | null>(null);
  historyLogs = signal<UsageLog[]>([]);
  loadingHistory = signal(false);
  loadingMoreHistory = signal(false);
  hasMoreHistory = signal(false);
  private readonly usageHistoryPageSize = 100;
  private historyLastDoc: QueryDocumentSnapshot | null = null;

  showModal = signal(false);
  isEditing = signal(false);

  showAssignModal = signal(false);
  isAssignMode = signal(true);
  userList = signal<UserProfile[]>([]);

  showPrintModal = signal(false);

  // Bulk CoA Upload State
  bulkCoaItems = signal<CoaMatchItem[]>([]);
  showBulkCoaModal = signal(false);
  isBulkUploading = signal(false);
  bulkUploadComplete = signal(false);

  showDataCleanupModal = signal(false);
  showInternalIdSyncModal = signal(false);
  openInternalIdSyncModal(view: 'scan' | 'history' | 'registry' = 'scan'): void {
    this.initialSyncModalView.set(view);
    this.showInternalIdSyncModal.set(true);
  }

  openStocktake(): void {
    void this.router.navigate(['/standard-stocktake']);
  }

  initialSyncModalView = signal<'scan' | 'history' | 'registry'>('scan');
  showHiddenCodeRecallModal = signal(false);
  showDuplicateReconciliationModal = signal(false);

  // --- Backfill Usage Log State (Manager) ---
  showBackfillModal = signal(false);
  selectedBackfillStd = signal<ReferenceStandard | null>(null);

  formatNum = formatNum;

  constructor() {
      this.searchSubject.pipe(debounceTime(300), distinctUntilChanged()).subscribe(term => {
          this.searchTerm.set(term);
          // Reset pagination on search
          this.displayLimit.set(50);
      });

      // Sync state to service so it persists when navigating away
      effect(() => {
          this.stdService.listState.searchTerm = this.searchTerm();
          this.stdService.listState.sortOption = this.sortOption();
          this.stdService.listState.viewMode = this.viewMode();
      });
  }

  ngOnInit() {
      this.routeSub = this.route.queryParamMap.subscribe(params => {
          const search = params.get('search')?.trim();
          if (!search) return;
          this.searchTerm.set(search);
          this.displayLimit.set(50);
      });
      this.isLoading.set(true);
      // Pre-load Google Drive SDK script in background so when user interacts, we don't block for network request
      if (!this.isAuditMode()) {
          this.googleDriveService.ensureInitialized().catch(e => console.warn('GIS preload deferred:', e));
      }
      // Reactive view mode listener (updates on window resize / device rotation)
      this.mobileMediaQuery.addEventListener('change', this.onMediaChange);
      // Setup Real-time Listener (Load All)
      const cached = this.stdService.getAllStandardsFromCache();
      if (cached && cached.length > 0) {
          this.allStandards.set(cached);
      }

      const initialPause = this.stdService.getStandardsResourceLimitState?.() ?? null;
      this.syncPauseState.set(initialPause);

      this.snapshotUnsub = this.stdService.listenToStandards(
        (items) => {
          this.allStandards.set([...items]);
          const latestPause = this.stdService.getStandardsResourceLimitState?.() ?? null;
          this.syncPauseState.set(latestPause);
          if (!latestPause) {
            this.syncDiagnosticError.set(null);
            this.isRetryingDeltaSync.set(false);
          }
          this.isLoading.set(false);
        },
        (diagnostic) => {
          this.syncDiagnosticError.set(diagnostic);
          const latestPause = this.stdService.getStandardsResourceLimitState?.() ?? null;
          this.syncPauseState.set(latestPause);
          this.isRetryingDeltaSync.set(false);
          this.isLoading.set(false);
        },
        () => {
          const latestPause = this.stdService.getStandardsResourceLimitState?.() ?? null;
          this.syncPauseState.set(latestPause);
          if (!latestPause) {
            this.syncDiagnosticError.set(null);
            this.isRetryingDeltaSync.set(false);
          }
          this.isLoading.set(false);
        },
      );
  }

  retryDeltaSync(): void {
      if (this.isRetryingDeltaSync()) return;
      this.isRetryingDeltaSync.set(true);
      this.syncDiagnosticError.set(null);
      if (this.allStandards().length === 0) {
          this.isLoading.set(true);
      }
      const started = this.stdService.retryStandardsSync?.() ?? false;
      this.syncPauseState.set(this.stdService.getStandardsResourceLimitState?.() ?? null);
      if (!started) {
          this.isRetryingDeltaSync.set(false);
          this.isLoading.set(false);
      }
  }

  ngOnDestroy() {
      this.exportOpenToken++;
      this.searchSubject.complete();
      if (this.snapshotUnsub) this.snapshotUnsub();
      this.routeSub?.unsubscribe();
      this.mobileMediaQuery.removeEventListener('change', this.onMediaChange);
  }

  // --- Purchase Requests Logic (Staff) ---
  openPurchaseRequestModal(std: ReferenceStandard) {
      if (this.isProcessing()) return;
      this.selectedPurchaseStd.set(std);
      this.showPurchaseRequestModal.set(true);
  }

  closePurchaseRequestModal() {
      this.showPurchaseRequestModal.set(false);
      this.selectedPurchaseStd.set(null);
  }


  onInternalIdChange(event: any) {
      // Logic removed as per user request (Internal ID is manual, Location is based on Storage Condition)
  }

  toggleSelection(id: string) {
      this.selectedIds.update(set => {
          const newSet = new Set(set);
          if (newSet.has(id)) newSet.delete(id); else newSet.add(id);
          return newSet;
      });
  }

  isAllSelected() { return this.visibleItems().length > 0 && this.visibleItems().every(i => this.selectedIds().has(i.id)); }
  toggleAll() {
      if (this.isAllSelected()) this.selectedIds.set(new Set());
      else this.selectedIds.set(new Set(this.visibleItems().map(i => i.id)));
  }

  async confirmBulkTagUpdate(data: { tags: string[]; mode: StandardBulkTagMode }): Promise<void> {
      if (this.isProcessing()) return;
      const ids = [...this.selectedIds()];
      if (!ids.length) return;
      if (data.mode === 'REPLACE' && !await this.confirmationService.confirm({
          message: `Chế độ thay thế sẽ ghi lại toàn bộ nhãn trên ${ids.length} lọ. Tiếp tục?`,
          confirmText: 'Xác nhận thay thế',
          isDangerous: true,
      })) return;
      this.isProcessing.set(true);
      try {
          const result = await this.stdService.bulkUpdateStandardTags(ids, data.tags, data.mode);
          const message = `Đã cập nhật ${result.successIds.length} lọ` +
              (result.failed.length ? `; ${result.failed.length} lỗi` : '') +
              (result.skippedIds.length ? `; ${result.skippedIds.length} không còn tồn tại` : '');
          this.toast.show(message, result.failed.length ? 'error' : 'success');
          this.showBulkTagModal.set(false);
          if (!result.failed.length) this.selectedIds.set(new Set());
      } catch (error: any) {
          this.toast.show('Lỗi gán nhãn: ' + (error?.message || error), 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  refreshData() {
      // Just reset the view limit, data is live synced
      this.displayLimit.set(50);
  }

  loadMore() {
      // Increase visible limit
      this.displayLimit.update(l => l + 50);
  }

  onSearchInput(val: string) { this.searchSubject.next(val); }
  onSortChange(val: string) { this.sortOption.set(val); }

  onSearchInputForMode(val: string) {
      if (this.isAuditMode()) this.onAuditSearchInput(val);
      else this.onSearchInput(val);
  }

  onSortChangeForMode(val: string) {
      if (this.isAuditMode()) this.onAuditSortChange(val as StandardAuditSort);
      else this.onSortChange(val);
  }

  loadMoreForMode() {
      if (this.isAuditMode()) this.loadMoreAudit();
      else this.loadMore();
  }

  onAuditSearchInput(val: string) {
      this.auditDisplayLimit.set(50);
      this.searchSubject.next(val);
  }

  onAuditSortChange(val: StandardAuditSort) {
      this.auditSortOption.set(val);
  }

  loadMoreAudit() {
      this.auditDisplayLimit.update(limit => limit + 50);
  }

  openAddModal() {
      this.isEditing.set(false);
      this.selectedStd.set(null);
      this.showModal.set(true);
  }

  openEditModal(std: ReferenceStandard) {
      if (!this.auth.canEditStandards()) return;
      this.selectedStd.set(std);
      this.isEditing.set(true);
      this.showModal.set(true);
  }

  closeModal() {
      if (!this.isProcessing()) {
          this.showModal.set(false);
      }
  }

  // --- HARDENED: Bulk Delete ---
  async deleteSelected() {
      if (this.isProcessing()) return;
      const ids = Array.from(this.selectedIds());
      if (ids.length === 0) return;
      const active = this.allStandards().filter(standard => ids.includes(standard.id) && (
          standard.status === 'IN_USE' || standard.current_holder || standard.current_holder_uid ||
          standard.current_request_id || standard.has_pending_request
      ));
      if (active.length) {
          this.toast.show(`Không thể ẩn ${active.length} lô đang mượn/trả hoặc chờ duyệt.`, 'error');
          return;
      }

      if (await this.confirmationService.confirm({ message: `Bạn có chắc muốn ẩn ${ids.length} chuẩn đã chọn khỏi danh sách?\n\n• Lịch sử sử dụng vẫn được lưu giữ đầy đủ.\n• Dữ liệu có thể khôi phục từ Thùng rác (quản trị viên).`, confirmText: 'Xác nhận ẩn', isDangerous: true })) {
          this.isProcessing.set(true);
          try {
              await this.stdService.deleteSelectedStandards(ids);
              this.toast.show(`Đã ẩn ${ids.length} chuẩn. Lịch sử sử dụng vẫn được giữ lại.`, 'success');
              this.selectedIds.set(new Set());
          } catch(e: any) {
              this.toast.show('Lỗi xóa: ' + e.message, 'error');
          } finally {
              this.isProcessing.set(false);
          }
      }
  }

  // --- NEW IMPORT LOGIC ---
  async handleFileSelect(event: any) {
     const file = event.target.files[0];
     if (!file) return;
     this.isParsingImport.set(true);
     try {
         const preview = await this.stdService.parseExcelWorkbook(file);
         if (!preview.items.length) throw new Error('Trang tính đã chọn không có dòng dữ liệu.');
         this.pendingImportFile.set(file);
         this.importSheetNames.set(preview.sheetNames);
         this.selectedImportSheet.set(preview.selectedSheet);
         this.importPreviewData.set(preview.items);
         const validCount = preview.items.filter(item => item.isValid).length;
         const invalidCount = preview.items.length - validCount;
         this.toast.show(
           invalidCount > 0
              ? `Đã đọc ${preview.items.length} dòng từ trang tính ${preview.selectedSheet}: ${validCount} hợp lệ, ${invalidCount} cần kiểm tra.`
              : `Đã đọc ${preview.items.length} dòng hợp lệ từ trang tính ${preview.selectedSheet}.`,
           invalidCount > 0 ? 'warning' : 'info'
         );
     } catch (e: any) {
         this.toast.show('Lỗi đọc tệp: ' + e.message, 'error');
     } finally {
         this.isParsingImport.set(false);
         event.target.value = ''; // Reset input
     }
  }

  async changeImportSheet(sheetName: string) {
      const file = this.pendingImportFile();
      if (!file || !sheetName || sheetName === this.selectedImportSheet() || this.isParsingImport()) return;
      this.isParsingImport.set(true);
      try {
          const preview = await this.stdService.parseExcelWorkbook(file, sheetName);
          if (!preview.items.length) throw new Error('Trang tính đã chọn không có dòng dữ liệu.');
          this.selectedImportSheet.set(preview.selectedSheet);
          this.importPreviewData.set(preview.items);
      } catch (e: any) {
          this.toast.show('Không thể đọc trang tính: ' + e.message, 'error');
      } finally {
          this.isParsingImport.set(false);
      }
  }

  async handleUsageLogFileSelect(event: any) {
     const file = event.target.files[0];
     if (!file) return;
     this.isLoading.set(true);
     try {
         const data = await this.stdService.parseUsageLogExcelData(file);
         this.importUsageLogPreviewData.set(data);
         this.toast.show(`Đã đọc ${data.length} dòng nhật ký.`);
     } catch (e: any) {
         this.toast.show('Lỗi đọc tệp: ' + e.message, 'error');
     } finally {
         this.isLoading.set(false);
         event.target.value = ''; // Reset input
     }
  }

  cancelImport() {
      this.importPreviewData.set([]);
      this.importUsageLogPreviewData.set([]);
      this.pendingImportFile.set(null);
      this.importSheetNames.set([]);
      this.selectedImportSheet.set('');
  }

  // --- HARDENED: Confirm Import ---
  async confirmImport() {
      if (this.importPreviewData().length === 0 || this.isImporting()) return;
      if (this.importPreviewData().some(item => item.mode === 'CONFLICT')) return;
      this.isImporting.set(true);
      try {
          const result = await this.stdService.saveImportedData(this.importPreviewData());
          const parts = [
            result.created > 0 ? `${result.created} chuẩn mới` : '',
            result.updated > 0 ? `${result.updated} chuẩn đã có` : '',
            result.restored > 0 ? `khôi phục ${result.restored} chuẩn` : '',
            result.skippedLogs > 0 ? `không nhập lại ${result.skippedLogs} nhật ký của chuẩn đã có` : '',
            result.skippedInvalid > 0 ? `bỏ qua ${result.skippedInvalid} dòng lỗi` : ''
          ].filter(Boolean);
          this.toast.show(`Nhập dữ liệu thành công: ${parts.join(', ')}.`, 'success');
          this.cancelImport();
      } catch (e: any) {
          this.importPreviewData.update(items => [...items]);
          this.toast.show('Không thể lưu dữ liệu nhập: ' + e.message, 'error');
      } finally {
          this.isImporting.set(false);
      }
  }

  async confirmUsageLogImport() {
      if (this.importUsageLogPreviewData().length === 0 || this.isImporting()) return;
      this.isImporting.set(true);
      try {
          await this.stdService.saveImportedUsageLogs(this.importUsageLogPreviewData());
          this.toast.show('Nhập nhật ký thành công!', 'success');
          this.importUsageLogPreviewData.set([]);
      } catch (e: any) {
          this.toast.show('Không thể lưu nhật ký vừa nhập: ' + e.message, 'error');
      } finally {
          this.isImporting.set(false);
      }
  }

  // --- Quick Drive Upload (from list/grid view) ---
  triggerQuickDriveUpload(std: ReferenceStandard, event: Event) {
      event.stopPropagation();
      this.quickUploadStd = std;

      if (this.googleDriveService.hasValidToken) {
          const input = document.querySelector('#quickDriveInput') as HTMLInputElement;
          if (input) {
              input.click();
              return;
          }
          // Fallback: try by ref
          const inputs = document.querySelectorAll('input[type="file"][accept]');
          const driveInput = Array.from(inputs).find(el => (el as HTMLInputElement).accept.includes('.pdf')) as HTMLInputElement;
          if (driveInput && driveInput.classList.contains('hidden')) {
              driveInput.click();
              return;
          }
          this.toast.show('Không tìm thấy ô chọn tệp.', 'error');
      } else {
          // XÁC THỰC TRƯỚC: Nếu chưa có token, xác thực xong yêu cầu user nhấn lại để có user activation
          this.googleDriveService.authenticateSync(
              () => {
                  this.toast.show('Đã kết nối Google Drive! Vui lòng nhấn lại nút Tải lên để chọn tệp.', 'success');
              },
              (err) => {
                  this.toast.show('Lỗi đăng nhập Google: ' + err, 'error');
                  this.quickUploadStd = null;
              }
          );
      }
  }

  async handleQuickDriveUpload(event: any) {
      const file = event.target.files[0];
      const std = this.quickUploadStd;
      if (!file || !std) {
          event.target.value = '';
          return;
      }

      this.quickUploadStdId.set(std.id);
      try {
          const fileName = GoogleDriveService.generateFileName(std.name, std.lot_number || '', file.name);
          this.toast.show(`Đang tải CoA lên cho "${std.name}"...`);

          // Đã có token rồi nên hàm này sẽ upload luôn mà không bị hỏi lại
          const previewUrl = await this.googleDriveService.uploadFile(file, fileName);

          // Tìm tất cả các chuẩn cùng Tên và Số Lô
          const lot = (std.lot_number || '').trim().toLowerCase();
          const siblings = lot
              ? this.allStandards().filter(s =>
                  s.name?.trim().toLowerCase() === std.name?.trim().toLowerCase() &&
                  (s.lot_number || '').trim().toLowerCase() === lot &&
                  !s._isDeleted
              )
              : [std];
          await this.stdService.completeCoaUpload(siblings.length ? siblings : [std], previewUrl);

          if (siblings.length > 1) {
              this.toast.show(`Tải lên thành công! Đã tự động áp dụng CoA cho ${siblings.length} lọ chuẩn cùng lô.`);
          } else {
              this.toast.show(`Tải CoA lên thành công! ${fileName}`);
          }
      } catch (e: any) {
          console.error('Quick Drive upload error:', e);
          this.toast.show('Không thể tải CoA lên: ' + (e.message || 'Không xác định'), 'error');
      } finally {
          this.quickUploadStdId.set('');
          this.quickUploadStd = null;
          event.target.value = '';
      }
  }

  // --- Bulk CoA Match & Upload Logic ---
  handleBulkCoaSelect(event: any) {
     const files = event.target.files as FileList;
     if (!files || files.length === 0) return;

     const newItems: CoaMatchItem[] = [];
     const standards = this.allStandards();

     for (const file of Array.from(files)) {
        if (!file.name.toLowerCase().match(/\.(pdf|jpeg|jpg|png|webp|bmp|doc|docx)$/)) continue;

        const nameLower = file.name.toLowerCase();

        // Match logic: Generate suggested standards sorted by global similarity score
        const scoredStandards = standards.map(s => {
            const score = calculateSimilarityScore(nameLower, s);
            return { std: s, score };
        });

        // Top ones first, fallback to alphabetical on tie
        scoredStandards.sort((a, b) => b.score - a.score || (a.std.name || '').localeCompare(b.std.name || ''));
        const suggestedStandards = scoredStandards.map(ss => ({ std: ss.std, score: ss.score }));

        // Define matched standard as top 1 IF the score is reasonably high enough
        // (to avoid forcing a match when nothing is actually similar)
        let matched: ReferenceStandard | null = null;
        let matchScore = 0;
        if (scoredStandards[0] && scoredStandards[0].score >= 80) { // arbitrary threshold for confident auto-match
            matched = scoredStandards[0].std;
            matchScore = scoredStandards[0].score;
        }

        newItems.push({
            file,
            fileName: file.name,
            matchedStandard: matched,
            matchScore: matchScore,
            suggestedStandards: suggestedStandards, // Feed sorted array to dropdown
            status: 'pending'
        });
     }

     if (newItems.length > 0) {
         this.bulkCoaItems.set(newItems);
         this.showBulkCoaModal.set(true);
         this.bulkUploadComplete.set(false);
     } else {
         this.toast.show('Không tìm thấy tệp tài liệu hợp lệ trong thư mục/số tệp đã chọn (yêu cầu .pdf, .jpg, v.v.)', 'error');
     }
     event.target.value = '';
  }

  cancelBulkCoa() {
      if (this.isBulkUploading()) return;
      this.showBulkCoaModal.set(false);
      this.bulkCoaItems.set([]);
  }

  // Xóa hàm triggerBulkUpload vì không cần nữa

  async confirmBulkCoaUpload() {
      const items = this.bulkCoaItems();
      const toUpload = items.filter(i => i.matchedStandard && i.status !== 'success');
      if (toUpload.length === 0 || this.isBulkUploading()) return;
      const targetKeys = toUpload.map(item => {
          const standard = item.matchedStandard!;
          const lot = (standard.lot_number || '').trim().toLowerCase();
          return lot ? `${standard.name.trim().toLowerCase()}|${lot}` : standard.id;
      });
      if (new Set(targetKeys).size !== targetKeys.length) {
          this.toast.show('Có nhiều tệp cùng ghép vào một chuẩn/lô. Vui lòng chỉ giữ một tệp cho mỗi lô.', 'error');
          return;
      }

      // NÚT "XÁC NHẬN UPLOAD" TRONG MODAL SẼ KÍCH HOẠT HÀM NÀY, TỨC LÀ MỘT USER GESTURE.
      this.googleDriveService.authenticateSync(
          async () => {
              this.isBulkUploading.set(true);
              this.bulkUploadComplete.set(false);

              this.progressService.start('Đang tải lên CoA hàng loạt', 'Vui lòng không đóng trình duyệt', toUpload.length);
              let processed = 0;

              try {
                  for (const item of toUpload) {
                      processed++;
                      this.progressService.update(processed, `Đang xử lý tải lên cho chuẩn ${item.matchedStandard?.name}`);

                      item.status = 'uploading';
                      this.bulkCoaItems.set([...items]); // Trigger UI update

                      const std = item.matchedStandard!;
                      const fileName = GoogleDriveService.generateFileName(std.name, std.lot_number || '', item.file.name);

                      try {
                          const previewUrl = await this.googleDriveService.uploadFile(item.file, fileName);

                          // Tìm tất cả các chuẩn cùng Tên và Số Lô (1-to-N matching)
                          const lot = (std.lot_number || '').trim().toLowerCase();
                          const siblings = lot
                              ? this.allStandards().filter(s =>
                                  s.name?.trim().toLowerCase() === std.name?.trim().toLowerCase() &&
                                  (s.lot_number || '').trim().toLowerCase() === lot &&
                                  !s._isDeleted
                              )
                              : [std];
                          await this.stdService.completeCoaUpload(siblings.length ? siblings : [std], previewUrl);

                          item.status = 'success';
                      } catch(e: any) {
                          item.status = 'error';
                          item.uploadError = e.message || 'Lỗi kết nối';
                      }
                      this.bulkCoaItems.set([...items]); // Update progress for this file
                  }
              } finally {
                  this.isBulkUploading.set(false);
                  this.bulkUploadComplete.set(true);
                  const successCount = items.filter(item => item.status === 'success').length;
                  const errorCount = items.filter(item => item.status === 'error').length;
                  this.toast.show(
                      errorCount > 0
                          ? `Hoàn tất: ${successCount} thành công, ${errorCount} lỗi.`
                          : `Hoàn tất ${successCount} tệp CoA.`,
                      errorCount > 0 ? 'error' : 'success'
                  );
                  this.progressService.complete();
              }
          },
          (err) => {
              this.toast.show('Lỗi đăng nhập Google: ' + err, 'error');
          }
      );
  }

  // --- Helpers ---


  async copyText(text: string | undefined, event: Event) {
      event.stopPropagation();
      const value = readStandardText(text);
      if (!value) return;
      try {
          await navigator.clipboard.writeText(value);
          this.toast.show('Đã sao chép: ' + value, 'success');
      } catch {
          this.toast.show('Không thể sao chép. Vui lòng chọn nội dung và sao chép thủ công.', 'error');
      }
  }

  goToReturn(std: ReferenceStandard) {
      if (!std.current_request_id) {
          this.toast.show('Không tìm thấy yêu cầu mượn chuẩn này', 'error');
          return;
      }
      this.toast.show('Chuyển đến trang Yêu cầu để trả chuẩn');
      this.router.navigate(['/standard-requests']);
  }

   async openAssignModal(std: ReferenceStandard, isAssign = true) {
      if (this.isProcessing()) return;
      this.selectedStd.set(std);
      this.isAssignMode.set(isAssign);

      this.showAssignModal.set(true);

      if (isAssign && this.userList().length === 0) {
          try {
              const users = await this.firebaseService.getAllUsers();
              this.userList.set(users.filter(user => this.auth.canHandOverStandardTo(user.uid)));
          } catch (error) {
              console.error('Error fetching users:', error);
          }
      }
  }

  async confirmAssign(data: {userId: string, userName: string, purpose: string, expectedAmount: number | null}) {
      const std = this.selectedStd();

      if (!std || !data.userId || !data.purpose) {
          this.toast.show('Vui lòng điền đầy đủ thông tin bắt buộc (*)', 'error');
          return;
      }
      if (!isFefoCandidate(std)) {
          this.toast.show('Lô chuẩn không còn sẵn sàng để cấp. Vui lòng tải lại và chọn lô khác.', 'error');
          return;
      }

      this.isProcessing.set(true);
      try {
          const request: StandardRequest = {
              standardId: std.id!,
              internalId: std.internal_id,
              standardName: std.name,
              lotNumber: std.lot_number,
              requestedBy: data.userId,
              requestedByName: data.userName,
              requestDate: Date.now(),
              purpose: data.purpose.trim(),
              expectedAmount: data.expectedAmount || 0,
              status: 'PENDING_APPROVAL',
              totalAmountUsed: 0
          };

          // If it's "Assign Mode", it implies an admin is giving it to someone,
          // but we still follow the request workflow for tracking.
          await this.stdService.createRequest(request, this.isAssignMode());

          if (this.isAssignMode()) {
              this.toast.show('Đã gán chuẩn thành công', 'success');
          } else {
              this.toast.show('Đã gửi yêu cầu mượn chuẩn', 'success');
          }

          this.showAssignModal.set(false);
      } catch (error: any) {
          console.error('[Standards] Không thể xử lý dữ liệu:', error);
          this.toast.show('Đã xảy ra lỗi. Vui lòng thử lại hoặc liên hệ quản trị viên.', 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  openPrintModal(std: ReferenceStandard) {
      this.selectedStd.set(std);
      this.selectedStandardsToPrint.set([]);
      this.showPrintModal.set(true);
  }

  openBatchPrintModal() {
      const ids = Array.from(this.selectedIds());
      const list = this.allStandards().filter(s => s.id && ids.includes(s.id));
      if (list.length === 0) return;
      this.selectedStd.set(null);
      this.selectedStandardsToPrint.set(list);
      this.showPrintModal.set(true);
  }

  navigateToDetail(std: ReferenceStandard) {
      this.router.navigate(['/standards', std.id]);
  }

  async viewHistory(std: ReferenceStandard) {
      this.historyStd.set(std);
      this.loadingHistory.set(true);
      this.historyLastDoc = null;
      this.hasMoreHistory.set(false);
      try {
          const page = await this.stdService.getUsageHistoryPage(std.id, this.usageHistoryPageSize);
          this.historyLogs.set(page.items);
          this.historyLastDoc = page.lastDoc;
          this.hasMoreHistory.set(page.hasMore);
      } finally {
          this.loadingHistory.set(false);
      }
  }

  async loadMoreHistory() {
      const std = this.historyStd();
      if (!std || !this.hasMoreHistory() || !this.historyLastDoc || this.loadingMoreHistory()) return;

      this.loadingMoreHistory.set(true);
      try {
          const page = await this.stdService.getUsageHistoryPage(
              std.id,
              this.usageHistoryPageSize,
              this.historyLastDoc
          );
          if (this.historyStd()?.id !== std.id) return;

          const existingIds = new Set(this.historyLogs().map(log => log.id));
          this.historyLogs.update(logs => [
              ...logs,
              ...page.items.filter(log => !existingIds.has(log.id))
          ]);
          this.historyLastDoc = page.lastDoc;
          this.hasMoreHistory.set(page.hasMore);
      } finally {
          this.loadingMoreHistory.set(false);
      }
  }

  async deleteLog(log: UsageLog) {
      if (this.isProcessing()) return;
      if (!this.historyStd() || !log.id) return;

      if (await this.confirmationService.confirm({ message: `Xóa lịch sử dụng ngày ${log.date}?`, confirmText: 'Xóa & Hoàn kho', isDangerous: true })) {
          this.isProcessing.set(true);
          try {
              await this.stdService.deleteUsageLog(this.historyStd()!.id, log.id);
              this.toast.show('Đã xóa', 'success');
              await this.viewHistory(this.historyStd()!);
          } catch (e: any) {
              this.toast.show('Lỗi: ' + e.message, 'error');
          } finally {
              this.isProcessing.set(false);
          }
      }
  }

  // --- Backfill Usage Log (Manager) ---
  async openBackfillModal(std: ReferenceStandard) {
      if (this.isProcessing()) return;
      this.selectedBackfillStd.set(std);
      this.showBackfillModal.set(true);
      if (this.userList().length === 0) {
          try {
              const users = await this.firebaseService.getAllUsers();
              this.userList.set(users.filter(user => this.auth.canHandOverStandardTo(user.uid)));
          } catch (error) {
              console.error('Error fetching users:', error);
          }
      }
  }

  async confirmBackfill(data: BackfillData) {
      const std = this.selectedBackfillStd();
      if (!std || this.isProcessing()) return;

      this.isProcessing.set(true);
      try {
          // Tạo timestamp từ ngày nhập: đặt vào 12:00:00 để tránh nhầm timezone
          const dateObj = new Date(data.date + 'T12:00:00');
          const log = {
              date: data.date + 'T12:00:00',
              timestamp: dateObj.getTime(),
              amount_used: data.amountUsed,
              unit: data.unit,
              purpose: data.purpose,
              user: data.userName,
              isDepleted: data.isDepleted
          };
          await this.stdService.recordBackfillUsage(std.id, log as any, data.userId, data.userName);
          this.toast.show(`Đã ghi nhật ký ${data.amountUsed} ${data.unit} cho ${data.userName} ngày ${data.date.split('-').reverse().join('/')}`, 'success');
          this.showBackfillModal.set(false);
          this.selectedBackfillStd.set(null);
      } catch (e: any) {
          this.toast.show('Lỗi: ' + e.message, 'error');
      } finally {
          this.isProcessing.set(false);
      }
  }

  openCoaPreview(url: string, event: Event) {
      event.stopPropagation();
      this.printService.openCoaPreview(url, 'Chung chi chat luong (CoA)');
  }

  // --- EXPORT EXCEL ---

  async openExportModal(): Promise<void> {
      this.exportCompleted.set(false);
      if (this.readPaths.isEnabled('standardsExport')) {
          const token = ++this.exportOpenToken;
          this.toast.show('Đang kiểm tra đủ danh sách chuẩn trước khi xuất...', 'info');
          try {
              const complete = await this.stdService.loadCompleteActiveCatalogue(this.EXPORT_CATALOGUE_TTL_MS);
              if (token !== this.exportOpenToken) return;
              const liveIds = new Set(this.allStandards().map(item => item.id));
              this.exportOnlyRows.set(complete.filter(item => !liveIds.has(item.id)));
          } catch (error) {
              if (token !== this.exportOpenToken) return;
              console.warn('Không xác nhận được đủ danh sách chuẩn:', error);
              this.exportOnlyRows.set([]);
              this.toast.show('Chưa xác nhận được đủ danh sách chuẩn. Tệp xuất có thể thiếu hồ sơ cũ.', 'error');
          }
      }
      this.showExportModal.set(true);
  }

  closeExportModal(): void {
      this.exportOpenToken++;
      this.showExportModal.set(false);
      this.exportOnlyRows.set([]);
  }

  async runExport(prepared: StandardExportPreparedWorkbook) {
      if (prepared.rows.length === 0 || prepared.columns.length === 0) {
          this.toast.show('Không có dữ liệu hoặc cột để xuất.', 'info');
          return;
      }
      this.isExporting.set(true);
      this.exportCompleted.set(false);

      try {
          const fileName = await downloadPreparedStandardExport(prepared);
          this.exportCompleted.set(true);
          this.toast.show(`Đã xuất tệp ${fileName} thành công!`, 'success');
      } catch (err: any) {
          console.error('Lỗi xuất Excel:', err);
          this.toast.show('Lỗi xuất tệp Excel: ' + (err?.message || err), 'error');
      } finally {
          this.isExporting.set(false);
      }
  }

  // Private helpers

  private computeStats(data: ReferenceStandard[]) {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const thirtyDays = today + 30 * 24 * 60 * 60 * 1000;
      const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      const threeMonthsEnd = new Date(now.getFullYear(), now.getMonth() + 4, 1).getTime();
      let expired = 0;
      let expiringSoon = 0;
      let expiring3Months = 0;
      let lowStock = 0;
      for (const item of data) {
          if ((item.current_amount / (item.initial_amount || 1)) <= 0.2) lowStock++;
          if (!item.expiry_date) continue;
          const expDate = new Date(item.expiry_date).getTime();
          if (expDate < today) expired++;
          else if (expDate <= thirtyDays) expiringSoon++;
          if (expDate >= thisMonthStart && expDate < threeMonthsEnd) expiring3Months++;
      }
      return { expired, expiringSoon, expiring3Months, lowStock, total: data.length };
  }
}
