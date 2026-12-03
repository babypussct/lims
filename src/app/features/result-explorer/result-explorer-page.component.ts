import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { PERMISSIONS } from '../../core/auth/permission-catalog';
import { AppPageHeaderComponent } from '../../shared/components/ui/page-header/page-header.component';
import { AppToolbarComponent } from '../../shared/components/ui/toolbar/toolbar.component';
import { AppButtonComponent } from '../../shared/components/ui/button/button.component';
import { AppEmptyStateComponent } from '../../shared/components/ui/empty-state/empty-state.component';
import { AppDatePickerComponent } from '../../shared/components/ui/date-picker/date-picker.component';
import { ExplorerApiError, ExplorerBatch, ExplorerDetail, ExplorerFilters, ExplorerPublication, ExplorerWarning, ResultExplorerApiService } from './result-explorer-api.service';
import { getSafeGoogleUrl } from '../../shared/utils/report-url';

function vnDate(offset = 0): string {
  return new Date(Date.now() + (7 * 3600 + offset * 86400) * 1000).toISOString().slice(0, 10);
}

@Component({
  selector: 'app-result-explorer-page',
  standalone: true,
  imports: [FormsModule, DatePipe, NgTemplateOutlet, AppPageHeaderComponent, AppToolbarComponent, AppButtonComponent, AppEmptyStateComponent, AppDatePickerComponent],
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
  readonly filters = signal<ExplorerFilters>({ from: vnDate(-29), to: vnDate(), search: '' });
  readonly selected = signal('');
  readonly batches = signal<ExplorerBatch[]>([]);
  readonly detail = signal<ExplorerDetail | null>(null);
  readonly historyItems = signal<ExplorerPublication[]>([]);
  readonly selectedPublication = signal<ExplorerPublication | null>(null);
  readonly publicationBusy = signal(false);
  readonly publicationError = signal('');
  readonly publicationWarnings = signal<ExplorerWarning[]>([]);
  readonly listWarnings = signal<ExplorerWarning[]>([]);
  readonly historyWarnings = signal<ExplorerWarning[]>([]);
  readonly listCursor = signal<string | null>(null);
  readonly historyCursor = signal<string | null>(null);
  readonly listBusy = signal(false);
  readonly detailBusy = signal(false);
  readonly historyBusy = signal(false);
  readonly listError = signal('');
  readonly detailError = signal('');
  readonly historyError = signal('');
  readonly partial = signal(false);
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
  private detailRequest?: AbortController;
  private historyRequest?: AbortController;
  private publicationRequest?: AbortController;
  private appliedFilters: ExplorerFilters | null = null;
  private activeId = '';

  constructor() {
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(takeUntilDestroyed(this.destroy)).subscribe(([params, query]) => {
      this.selected.set(params.get('id') || '');
      this.filters.set({ from: query.get('from') || vnDate(-29), to: query.get('to') || vnDate(), search: query.get('search') || '' });
      this.appliedFilters = this.filters();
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
  updateFilter(key: keyof ExplorerFilters, value: string): void { this.filters.update(f => ({ ...f, [key]: value })); }
  applyFilters(): void {
    void this.router.navigate(['/result-explorer'], { queryParams: this.filters() });
  }
  select(id: string): void {
    void this.router.navigate(id ? ['/result-explorer', id] : ['/result-explorer'], { queryParams: this.appliedFilters || this.filters() });
  }
  switchTab(tab: typeof this.tabs[number]['id']): void {
    if (tab !== this.tab()) this.closePublication();
    this.tab.set(tab);
    if (tab === 'history' && this.historyOwner() && !this.historyItems().length && !this.historyCursor() && !this.historyBusy()) void this.loadHistory(false);
  }
  changeOwner(owner: string): void {
    this.closePublication();
    this.historyOwner.set(owner);
    void this.loadHistory(false);
  }
  private syncRoute(): void {
    const current = this.appliedFilters || this.filters();
    const key = JSON.stringify(current);
    if (key !== this.listKey) { this.listKey = key; void this.loadList(false); }
    const id = this.selected();
    if (id !== this.activeId) { this.activeId = id; void this.loadDetail(); }
  }
  private listKey = '';
  private clear(): void {
    this.listRequest?.abort(); this.detailRequest?.abort(); this.historyRequest?.abort();
    this.closePublication();
    this.listKey = ''; this.activeId = '';
    this.batches.set([]); this.detail.set(null); this.historyItems.set([]);
    this.listCursor.set(null); this.historyCursor.set(null); this.historyOwner.set('');
    this.listWarnings.set([]); this.historyWarnings.set([]); this.partial.set(false); this.historyPartial.set(false);
    this.listBusy.set(false); this.detailBusy.set(false); this.historyBusy.set(false);
    this.listError.set(''); this.detailError.set(''); this.historyError.set('');
  }
  private errorMessage(error: unknown): string {
    if (error instanceof ExplorerApiError && [401, 403].includes(error.status)) {
      this.deniedUid.set(this.auth.currentUserUid());
      this.clear();
    }
    return error instanceof ExplorerApiError ? error.message : 'Không thể kết nối. Vui lòng thử lại.';
  }
  retryAccess(): void { this.deniedUid.set(null); }

  async loadList(more: boolean): Promise<void> {
    if (!this.allowed() || (more && !this.listCursor())) return;
    const cursor = more ? this.listCursor() : null;
    this.listRequest?.abort();
    const request = this.listRequest = new AbortController();
    if (!more) { this.batches.set([]); this.listCursor.set(null); this.partial.set(false); this.listWarnings.set([]); }
    this.listBusy.set(true); this.listError.set('');
    try {
      const page = await this.api.batches(this.appliedFilters || this.filters(), cursor, request.signal);
      if (request.signal.aborted || !this.allowed()) return;
      this.batches.update(items => [...new Map([...items, ...page.items].map(item => [item.requestId, item])).values()]);
      this.listCursor.set(page.nextCursor); this.partial.set(page.completeness === 'partial'); this.listWarnings.set(page.warnings);
    } catch (error) { if (!request.signal.aborted) this.listError.set(this.errorMessage(error)); }
    finally { if (!request.signal.aborted) this.listBusy.set(false); }
  }
  async loadDetail(): Promise<void> {
    this.detailRequest?.abort(); this.historyRequest?.abort();
    this.closePublication(); this.historyPartial.set(false);
    this.detail.set(null); this.historyItems.set([]); this.historyOwner.set(''); this.historyCursor.set(null);
    this.historyWarnings.set([]); this.historyError.set(''); this.historyBusy.set(false); this.detailError.set(''); this.detailBusy.set(false);
    this.tab.set('pdf');
    const id = this.selected();
    if (!id || !this.allowed()) return;
    const request = this.detailRequest = new AbortController();
    this.detailBusy.set(true);
    try {
      const detail = await this.api.batch(id, request.signal);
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
    if (!owner || !this.detail() || !this.allowed() || (more && !this.historyCursor())) return;
    const cursor = more ? this.historyCursor() : null;
    this.historyRequest?.abort();
    const request = this.historyRequest = new AbortController();
    if (!more) { this.closePublication(); this.historyItems.set([]); this.historyCursor.set(null); this.historyWarnings.set([]); this.historyPartial.set(false); }
    this.historyBusy.set(true); this.historyError.set('');
    try {
      const page = await this.api.history(this.selected(), owner, cursor, request.signal);
      if (request.signal.aborted || !this.allowed()) return;
      this.historyItems.update(items => [...new Map([...items, ...page.items].map(item => [item.historyId, item])).values()]);
      this.historyCursor.set(page.nextCursor); this.historyWarnings.set(page.warnings);
      this.historyPartial.set(page.completeness === 'partial');
    } catch (error) {
      if (!request.signal.aborted) {
        this.historyError.set(this.errorMessage(error));
        if (error instanceof ExplorerApiError && [404, 409].includes(error.status)) void this.loadDetail();
      }
    } finally { if (!request.signal.aborted) this.historyBusy.set(false); }
  }

  closePublication(): void {
    this.publicationRequest?.abort();
    this.selectedPublication.set(null);
    this.publicationBusy.set(false);
    this.publicationError.set('');
    this.publicationWarnings.set([]);
  }

  async openPublication(report: ExplorerPublication): Promise<void> {
    if ((!report.historyId && (!report.seriesId || report.version === null || !report.pdfUrl)) || !this.allowed() || !this.detail()) return;
    this.closePublication();
    const request = this.publicationRequest = new AbortController();
    this.publicationBusy.set(true);
    try {
      const result = report.historyId
        ? await this.api.publication(this.selected(), report.ownerRequestId, report.historyId, request.signal)
        : await this.api.currentPublication(this.selected(), report.ownerRequestId, report.seriesId!, report.version!, request.signal);
      if (request.signal.aborted || !this.allowed()) return;
      this.selectedPublication.set(result.publication);
      this.publicationWarnings.set(result.warnings);
    } catch (error) {
      if (!request.signal.aborted) {
        this.publicationError.set(this.errorMessage(error));
        if (error instanceof ExplorerApiError && [404, 409].includes(error.status)) {
          void this.loadDetail();
        }
      }
    } finally { if (!request.signal.aborted) this.publicationBusy.set(false); }
  }
}
