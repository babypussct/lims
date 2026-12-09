import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe, NgClass, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest } from 'rxjs';
import { StateService } from '../../core/services/state.service';
import { AuthService } from '../../core/services/auth.service';
import { PERMISSIONS } from '../../core/auth/permission-catalog';
import { AppPageHeaderComponent } from '../../shared/components/ui/page-header/page-header.component';
import { AppButtonComponent } from '../../shared/components/ui/button/button.component';
import { AppEmptyStateComponent } from '../../shared/components/ui/empty-state/empty-state.component';
import { AppDatePickerComponent } from '../../shared/components/ui/date-picker/date-picker.component';
import { ExplorerApiError, ExplorerBatch, ExplorerBatchScan, ExplorerDetail, ExplorerFilters, ExplorerPage, ExplorerPublication, ExplorerSampleFilters, ExplorerSamplePublication, ExplorerScope, ExplorerWarning, ResultExplorerApiService } from './result-explorer-api.service';
import { getSafeGoogleUrl } from '../../shared/utils/report-url';
import type { PublishedValue } from '../../shared/utils/published-report-values';

function vnDate(offset = 0): string {
  return new Date(Date.now() + (7 * 3600 + offset * 86400) * 1000).toISOString().slice(0, 10);
}

const criteria = [
  { key: 'samples', label: 'Mã số mẫu', icon: 'fa-vial' },
  { key: 'sops', label: 'SOP', icon: 'fa-book' },
  { key: 'batches', label: 'Mã mẻ', icon: 'fa-layer-group' },
  { key: 'dates', label: 'Khoảng ngày', icon: 'fa-calendar' },
  { key: 'targets', label: 'Chỉ tiêu', icon: 'fa-flask' },
  { key: 'search', label: 'Từ khóa gần đúng', icon: 'fa-magnifying-glass' },
] as const;
type Criterion = typeof criteria[number]['key'];

function defaultFilters(): ExplorerFilters {
  const today = vnDate();
  return { from: today.slice(0, 7) + '-01', to: today, search: '' };
}

@Component({
  selector: 'app-result-explorer-page',
  standalone: true,
  imports: [FormsModule, DatePipe, NgClass, NgTemplateOutlet, AppPageHeaderComponent, AppButtonComponent, AppEmptyStateComponent, AppDatePickerComponent],
  templateUrl: './result-explorer-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:offline)': 'setOffline(true)', '(window:online)': 'setOffline(false)' },
})
export class ResultExplorerPageComponent {
  private readonly api = inject(ResultExplorerApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  readonly mode = signal<'batches' | 'sample'>('batches');
  readonly filters = signal(defaultFilters());
  readonly sampleQuery = signal('');
  readonly criteria = criteria;
  readonly scope = signal<ExplorerScope>('completed');
  readonly scopeLabels = { completed: 'Mẻ đã hoàn thành', unfinished: 'Mẻ chưa hoàn thành' };
  readonly today = vnDate;
  readonly month = defaultFilters;
  private selectedScope: ExplorerScope = 'completed';
  readonly sops = inject(StateService).sops;
  readonly chosen = signal<Criterion[]>(['dates']);
  readonly step = signal(1);
  readonly confirmed = signal(false);
  readonly sampleConfirmed = signal(false);
  readonly validation = computed(() => {
    const filters = this.filters();
    for (const { key, label } of criteria) {
      if (!this.chosen().includes(key) || key === 'dates') continue;
      const values = filters[key]?.split(/[,\n]+/).map(value => value.trim()).filter(Boolean) ?? [];
      if (!values.length) return 'Nhập ' + label.toLocaleLowerCase('vi') + '.';
      if (values.length > 20 || (filters[key]?.length ?? 0) > (key === 'search' ? 120 : 360)) {
        return 'Rút ngắn điều kiện ' + label.toLocaleLowerCase('vi') + '.';
      }
    }
    if (!this.chosen().includes('dates')) return '';
    return this.validateDateRange(filters.from, filters.to);
  });
  readonly sampleValidation = computed(() => {
    const sample = this.sampleQuery().trim();
    if (!sample) return 'Nhập một mã số mẫu chính xác.';
    if (sample.length > 120 || /[,\r\n]/.test(sample)) return 'Nhập một mã số mẫu duy nhất (tối đa 120 ký tự, không có dấu phẩy).';
    const { from, to } = this.filters();
    return this.validateDateRange(from, to);
  });
  readonly selected = signal('');
  readonly batches = signal<ExplorerBatch[]>([]);
  readonly samplePublications = signal<ExplorerSamplePublication[]>([]);
  readonly detail = signal<ExplorerDetail | null>(null);
  readonly historyItems = signal<ExplorerPublication[]>([]);
  readonly selectedPublication = signal<ExplorerPublication | null>(null);
  readonly resultValues = signal<PublishedValue[]>([]);
  readonly qcValues = signal<PublishedValue[]>([]);
  readonly publicationBusy = signal(false);
  readonly publicationError = signal('');
  readonly publicationWarnings = signal<ExplorerWarning[]>([]);
  readonly listWarnings = signal<ExplorerWarning[]>([]);
  readonly sampleWarnings = signal<ExplorerWarning[]>([]);
  readonly historyWarnings = signal<ExplorerWarning[]>([]);
  readonly listScan = signal<ExplorerBatchScan | null>(null);
  readonly sampleScan = signal<ExplorerBatchScan | null>(null);
  readonly listScope = computed(() => this.confirmed() ? this.appliedFilters : null);
  readonly sampleScope = computed(() => this.sampleConfirmed() ? this.appliedSampleFilters : null);
  readonly listCursor = signal<string | null>(null);
  readonly sampleCursor = signal<string | null>(null);
  readonly historyCursor = signal<string | null>(null);
  readonly listBusy = signal(false);
  readonly sampleBusy = signal(false);
  readonly showList = computed(() =>
    (this.mode() === 'batches' && this.confirmed()) ||
    (this.mode() === 'sample' && this.sampleConfirmed())
  );
  readonly detailBusy = signal(false);
  readonly historyBusy = signal(false);
  readonly listError = signal('');
  readonly sampleError = signal('');
  readonly detailError = signal('');
  readonly historyError = signal('');
  readonly partial = signal(false);
  readonly samplePartial = signal(false);
  readonly historyPartial = signal(false);
  readonly historyOwner = signal('');
  readonly offline = signal(!navigator.onLine);
  private readonly deniedUid = signal<string | null>(null);
  readonly denied = computed(() => !!this.deniedUid() && this.deniedUid() === this.auth.currentUserUid());
  readonly tab = signal<'results' | 'qc' | 'pdf' | 'history'>('pdf');
  readonly tabs = [{ id: 'results', label: 'Kết quả' }, { id: 'qc', label: 'QC' }, { id: 'pdf', label: 'PDF' }, { id: 'history', label: 'Lịch sử' }] as const;
  private readonly authorized = computed(() => !!this.auth.currentUserUid() && this.auth.hasPermission(PERMISSIONS.RESULT_VIEW) && !this.offline() && !this.denied());
  private readonly session = signal('');
  readonly allowed = computed(() => this.authorized() && this.session() === this.auth.currentUserUid());
  readonly safePdf = (url: string | null) => getSafeGoogleUrl(url, 'pdf');
  private listRequest?: AbortController;
  private sampleRequest?: AbortController;
  private detailRequest?: AbortController;
  private historyRequest?: AbortController;
  private publicationRequest?: AbortController;
  private appliedFilters: ExplorerFilters | null = null;
  private appliedSampleFilters: ExplorerSampleFilters | null = null;
  private activeId = '';
  private readonly historyPages = new Map<string, ExplorerPage<ExplorerPublication>>();

  constructor() {
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(takeUntilDestroyed(this.destroy)).subscribe(([params, query]) => {
      this.selectedScope = query.get('scope') === 'unfinished' ? 'unfinished' : 'completed';
      this.selected.set(params.get('id') || query.get('batch') || '');
      if (this.allowed()) this.syncRoute();
    });
    effect(() => {
      const uid = this.auth.currentUserUid();
      const key = this.authorized() ? uid || '' : '';
      const currentSession = this.session();
      untracked(() => {
        if (!uid) this.deniedUid.set(null);
        if (key === currentSession) return;
        this.clear();
        this.session.set(key);
        if (key) this.syncRoute();
      });
    });
    this.destroy.onDestroy(() => this.clear());
  }

  setOffline(value: boolean): void {
    this.offline.set(value);
    if (value) {
      this.clear();
      this.session.set('');
    }
  }
  private validateDateRange(from: string, to: string): string {
    const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
    return validDate(from) && validDate(to) && from <= to && to <= vnDate() && Date.parse(to) - Date.parse(from) <= 89 * 86400_000
      ? '' : 'Chọn khoảng ngày hợp lệ, tối đa 90 ngày và không sau hôm nay.';
  }

  setMode(next: 'batches' | 'sample'): void {
    if (this.mode() === next) return;
    this.mode.set(next);
  }

  updateFilter(key: keyof ExplorerFilters, value: string): void { this.filters.update(f => ({ ...f, [key]: value })); }
  updateSampleQuery(value: string): void { this.sampleQuery.set(value); }
  toggleCriterion(key: Criterion): void {
    this.chosen.update(keys => keys.includes(key) ? keys.filter(item => item !== key) : [...keys, key]);
  }
  choosePreset(key: Criterion): void {
    this.chosen.set([key]);
    this.step.set(2);
  }
  chooseDates(days: number): void {
    this.filters.update(filters => ({ ...filters, from: vnDate(1 - days), to: vnDate() }));
  }
  chooseMonth(): void {
    const { from, to } = defaultFilters();
    this.filters.update(filters => ({ ...filters, from, to }));
  }
  addSop(id: string): void {
    if (!id) return;
    const values = (this.filters().sops || '').split(/[,\n]+/).map(value => value.trim()).filter(Boolean);
    this.updateFilter('sops', [...new Set([...values, id])].join(', '));
  }
  applyFilters(): void {
    if (this.step() !== 3 || !this.chosen().length || this.validation() || !this.allowed()) return;
    const filters = this.filters();
    const applied = this.chosen().includes('dates') ? { from: filters.from, to: filters.to, search: '' } : defaultFilters();
    this.appliedFilters = { ...applied, scope: this.scope() };
    for (const key of this.chosen()) if (key !== 'dates') this.appliedFilters[key] = filters[key]?.trim() || '';
    this.confirmed.set(true);
    void this.loadList(false);
  }
  editConditions(): void {
    this.listRequest?.abort();
    this.listBusy.set(false);
    this.confirmed.set(false);
    this.step.set(1);
  }
  applySampleSearch(): void {
    if (this.sampleValidation() || !this.allowed()) return;
    const { from, to } = this.filters();
    this.appliedSampleFilters = { sample: this.sampleQuery().trim(), from, to };
    this.sampleConfirmed.set(true);
    void this.loadSamplePublications(false);
  }
  editSampleSearch(): void {
    this.sampleRequest?.abort();
    this.sampleBusy.set(false);
    this.sampleConfirmed.set(false);
  }
  openSampleSource(row: ExplorerSamplePublication): void {
    void this.router.navigate(['/result-explorer'], { queryParams: { batch: row.requestId, scope: 'completed' } });
  }
  select(id: string): void {
    void this.router.navigate(['/result-explorer'], { queryParams: id ? { batch: id, scope: this.appliedFilters?.scope } : {} });
  }
  switchTab(tab: typeof this.tabs[number]['id']): void {
    if (tab !== this.tab() && this.publicationBusy()) this.closePublication();
    this.tab.set(tab);
    if (tab === 'history' && this.historyOwner() && !this.historyPages.has(this.historyOwner()) && !this.historyBusy()) void this.loadHistory(false);
  }
  changeOwner(owner: string): void {
    if (owner === this.historyOwner()) return;
    this.closePublication();
    this.historyRequest?.abort();
    this.historyOwner.set(owner);
    const cached = this.historyPages.get(owner);
    if (cached) {
      this.setHistoryPage(cached);
      this.historyError.set('');
      this.historyBusy.set(false);
    } else {
      this.historyBusy.set(false);
      void this.loadHistory(false);
    }
  }
  private syncRoute(): void {
    const id = this.selected();
    const key = id ? this.selectedScope + ':' + id : '';
    if (key !== this.activeId) { this.activeId = key; void this.loadDetail(); }
  }
  private clear(): void {
    this.listRequest?.abort(); this.sampleRequest?.abort(); this.detailRequest?.abort(); this.historyRequest?.abort();
    this.closePublication();
    this.activeId = '';
    this.appliedFilters = null;
    this.appliedSampleFilters = null;
    this.confirmed.set(false); this.sampleConfirmed.set(false); this.step.set(1);
    this.chosen.set(['dates']); this.scope.set('completed'); this.filters.set(defaultFilters()); this.sampleQuery.set('');
    this.historyPages.clear();
    this.batches.set([]); this.samplePublications.set([]); this.detail.set(null); this.historyItems.set([]);
    this.listScan.set(null); this.sampleScan.set(null);
    this.listCursor.set(null); this.sampleCursor.set(null); this.historyCursor.set(null); this.historyOwner.set('');
    this.listWarnings.set([]); this.sampleWarnings.set([]); this.historyWarnings.set([]);
    this.partial.set(false); this.samplePartial.set(false); this.historyPartial.set(false);
    this.listBusy.set(false); this.sampleBusy.set(false); this.detailBusy.set(false); this.historyBusy.set(false);
    this.listError.set(''); this.sampleError.set(''); this.detailError.set(''); this.historyError.set('');
  }
  private errorMessage(error: unknown): string {
    if (error instanceof ExplorerApiError && [401, 403].includes(error.status)) {
      this.deniedUid.set(this.auth.currentUserUid());
      this.clear();
    }
    return error instanceof ExplorerApiError ? error.message : 'Không thể kết nối. Vui lòng thử lại.';
  }
  private invalidateDetail(error: unknown): boolean {
    if (!(error instanceof ExplorerApiError) || ![404, 409].includes(error.status)) return false;
    this.detail.set(null);
    this.historyPages.clear();
    this.closePublication();
    this.detailError.set(error.message);
    return true;
  }
  retryAccess(): void { this.deniedUid.set(null); }

  async loadList(more: boolean): Promise<void> {
    const filters = this.appliedFilters;
    if (!filters || !this.confirmed() || !this.allowed() || (more && (!this.listCursor() || this.listBusy()))) return;
    const cursor = more ? this.listCursor() : null;
    this.listRequest?.abort();
    const request = this.listRequest = new AbortController();
    if (!more) { this.batches.set([]); this.listCursor.set(null); this.listScan.set(null); this.partial.set(false); this.listWarnings.set([]); }
    this.listBusy.set(true); this.listError.set('');
    try {
      const page = await this.api.batches(filters, cursor, request.signal);
      if (request.signal.aborted || !this.allowed()) return;
      this.batches.update(items => [...new Map([...items, ...page.items].map(item => [item.requestId, item])).values()]);
      this.listScan.set(page.scan ?? null);
      this.listCursor.set(page.nextCursor); this.partial.set(page.completeness === 'partial'); this.listWarnings.set(page.warnings);
    } catch (error) { if (!request.signal.aborted) this.listError.set(this.errorMessage(error)); }
    finally { if (!request.signal.aborted) this.listBusy.set(false); }
  }
  async loadSamplePublications(more: boolean): Promise<void> {
    const filters = this.appliedSampleFilters;
    if (!filters || !this.sampleConfirmed() || !this.allowed() || (more && (!this.sampleCursor() || this.sampleBusy()))) return;
    const cursor = more ? this.sampleCursor() : null;
    this.sampleRequest?.abort();
    const request = this.sampleRequest = new AbortController();
    if (!more) {
      this.samplePublications.set([]);
      this.sampleCursor.set(null);
      this.sampleScan.set(null);
      this.samplePartial.set(false);
      this.sampleWarnings.set([]);
    }
    this.sampleBusy.set(true);
    this.sampleError.set('');
    try {
      const page = await this.api.samplePublications(filters, cursor, request.signal);
      if (request.signal.aborted || !this.allowed()) return;
      this.samplePublications.update(items => {
        const unique = new Map(items.map(item => [item.rowKey, item]));
        for (const item of page.items) if (!unique.has(item.rowKey)) unique.set(item.rowKey, item);
        return [...unique.values()];
      });
      this.sampleScan.set(page.scan ?? null);
      this.sampleCursor.set(page.nextCursor);
      this.samplePartial.set(page.completeness === 'partial');
      this.sampleWarnings.update(warnings => [...new Map([
        ...warnings.filter(warning => warning.code !== 'READ_BUDGET'), ...page.warnings,
      ].map(warning => [warning.code, warning])).values()]);
    } catch (error) {
      if (!request.signal.aborted) this.sampleError.set(this.errorMessage(error));
    } finally {
      if (!request.signal.aborted) this.sampleBusy.set(false);
    }
  }
  async loadDetail(): Promise<void> {
    this.detailRequest?.abort(); this.historyRequest?.abort();
    this.historyPages.clear();
    this.closePublication(); this.historyPartial.set(false);
    this.detail.set(null); this.historyItems.set([]); this.historyOwner.set(''); this.historyCursor.set(null);
    this.historyWarnings.set([]); this.historyError.set(''); this.historyBusy.set(false); this.detailError.set(''); this.detailBusy.set(false);
    this.tab.set('pdf');
    const id = this.selected();
    if (!id || !this.allowed()) return;
    const request = this.detailRequest = new AbortController();
    this.detailBusy.set(true);
    try {
      const detail = await this.api.batch(id, request.signal, this.selectedScope);
      if (request.signal.aborted || !this.allowed()) return;
      this.detail.set(detail); this.historyOwner.set(detail.historyOwners[0]?.id || '');
    } catch (error) {
      if (!request.signal.aborted) {
        this.detailError.set(this.errorMessage(error));
        if (error instanceof ExplorerApiError && error.status === 404) this.batches.update(items => items.filter(item => item.requestId !== id));
      }
    } finally { if (!request.signal.aborted) this.detailBusy.set(false); }
  }
  async loadHistory(more: boolean): Promise<void> {
    const owner = this.historyOwner();
    if (!owner || !this.detail() || !this.allowed() || this.historyBusy() || (more && !this.historyCursor())) return;
    const cursor = more ? this.historyCursor() : null;
    this.historyRequest?.abort();
    const request = this.historyRequest = new AbortController();
    if (!more) { this.historyPages.delete(owner); this.closePublication(); this.historyItems.set([]); this.historyCursor.set(null); this.historyWarnings.set([]); this.historyPartial.set(false); }
    this.historyBusy.set(true); this.historyError.set('');
    try {
      const page = await this.api.history(this.selected(), owner, cursor, request.signal);
      if (request.signal.aborted || !this.allowed()) return;
      const items = [...new Map([...this.historyItems(), ...page.items].map(item => [item.historyId, item])).values()];
      const current = { ...page, items };
      this.historyPages.set(owner, current);
      this.setHistoryPage(current);
    } catch (error) {
      if (!request.signal.aborted) {
        if (!this.invalidateDetail(error)) this.historyError.set(this.errorMessage(error));
      }
    } finally { if (!request.signal.aborted) this.historyBusy.set(false); }
  }

  private setHistoryPage(page: ExplorerPage<ExplorerPublication>): void {
    this.historyItems.set(page.items);
    this.historyCursor.set(page.nextCursor);
    this.historyWarnings.set(page.warnings);
    this.historyPartial.set(page.completeness === 'partial');
  }

  closePublication(): void {
    this.publicationRequest?.abort();
    this.selectedPublication.set(null);
    this.resultValues.set([]);
    this.qcValues.set([]);
    this.publicationBusy.set(false);
    this.publicationError.set('');
    this.publicationWarnings.set([]);
  }

  async openPublication(report: ExplorerPublication, tab?: 'results' | 'qc'): Promise<void> {
    if (!this.allowed() || !this.detail() || this.publicationBusy() && this.pendingPublication === report) return;
    this.closePublication();
    if (!report.historyId && (!report.seriesId || report.version === null || !report.pdfUrl)) {
      this.selectedPublication.set(report);
      if (tab) this.tab.set(tab);
      return;
    }
    const request = this.publicationRequest = new AbortController();
    this.pendingPublication = report;
    this.publicationBusy.set(true);
    try {
      const result = report.historyId
        ? await this.api.publication(this.selected(), report.ownerRequestId, report.historyId, request.signal)
        : await this.api.currentPublication(this.selected(), report.ownerRequestId, report.seriesId!, report.version!, request.signal);
      if (request.signal.aborted || !this.allowed()) return;
      this.selectedPublication.set(result.publication);
      this.resultValues.set(result.results ?? []);
      this.qcValues.set(result.qc ?? []);
      this.publicationWarnings.set(result.warnings);
      if (tab) this.tab.set(tab);
    } catch (error) {
      if (!request.signal.aborted) {
        if (this.invalidateDetail(error)) return;
        this.publicationError.set(this.errorMessage(error));
        if (error instanceof ExplorerApiError && error.status === 422 && report.pdfUrl) {
          this.selectedPublication.set(report);
          this.publicationWarnings.set([{ code: 'SNAPSHOT_UNVERIFIED', message: error.message }]);
          this.publicationError.set('');
          if (tab) this.tab.set(tab);
        }
      }
    } finally { if (!request.signal.aborted) this.publicationBusy.set(false); }
  }
  private pendingPublication?: ExplorerPublication;
}
