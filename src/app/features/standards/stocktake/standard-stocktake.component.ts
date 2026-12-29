import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { StandardStocktake, StocktakeLine } from '../../../core/models/standard-stocktake.model';
import { ReferenceStandard } from '../../../core/models/standard.model';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmationService } from '../../../core/services/confirmation.service';
import { ToastService } from '../../../core/services/toast.service';
import { A4DocumentPreviewComponent } from '../../../shared/components/a4-document-preview/a4-document-preview.component';
import { QrScannerComponent } from '../../../shared/components/qr-scanner/qr-scanner.component';
import { AppButtonComponent } from '../../../shared/components/ui/button/button.component';
import { AppModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { AppPageHeaderComponent } from '../../../shared/components/ui/page-header/page-header.component';
import { A4Document } from '../../../shared/utils/a4-document';
import { normalizeStandardName } from '../../../shared/utils/standard-fefo';
import {
  buildStocktakeDocument, buildStocktakeLines, findScannedLots, isBorrowedLot, isCountOutdated, sameStocktakeAmount,
  stocktakeAmount, stocktakeExportRows, stocktakeLineResult, stocktakeLocation, stocktakeLocations, stocktakeScope,
  summarizeStocktakeLines,
} from '../../../shared/utils/standard-stocktake';
import { StandardStocktakeService } from '../services/standard-stocktake.service';
import { StandardService } from '../standard.service';

type LineFilter = 'UNCOUNTED' | 'COUNTED' | 'DIFF' | 'BORROWED' | 'ALL';
const PAGE = 60;
const STATUS_LABELS = { COUNTING: 'Đang đếm', APPLYING: 'Đang điều chỉnh', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã hủy' } as const;

@Component({
  selector: 'app-standard-stocktake',
  standalone: true,
  imports: [
    DatePipe, FormsModule, A4DocumentPreviewComponent, QrScannerComponent, AppButtonComponent, AppModalShellComponent, AppPageHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './standard-stocktake.component.html',
})
export class StandardStocktakeComponent implements OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly standards = inject(StandardService);
  private readonly stocktakes = inject(StandardStocktakeService);
  private readonly toast = inject(ToastService);
  private readonly confirmation = inject(ConfirmationService);
  private readonly router = inject(Router);

  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly busy = signal(false);
  readonly progress = signal('');
  readonly recent = signal<StandardStocktake[]>([]);
  readonly session = signal<StandardStocktake | null>(null);
  readonly lots = signal<ReferenceStandard[]>([]);

  // New session
  readonly newTitle = signal('');
  readonly newLocations = signal<ReadonlySet<string>>(new Set());
  readonly locations = computed(() => stocktakeLocations(this.lots()));
  readonly newLotCount = computed(() => stocktakeScope(this.lots(), [...this.newLocations()]).length);

  // Counting and review
  readonly search = signal('');
  readonly filter = signal<LineFilter>('UNCOUNTED');
  readonly shown = signal(PAGE);
  readonly reviewing = signal(false);
  readonly declined = signal<ReadonlySet<string>>(new Set());
  readonly scanning = signal(false);
  readonly scanChoices = signal<ReferenceStandard[]>([]);
  readonly target = signal<ReferenceStandard | null>(null);
  readonly targetBook = signal(0);
  readonly actual = signal<number | null>(null);
  readonly note = signal('');
  readonly countError = signal('');
  readonly fromScan = signal(false);
  readonly printDocument = signal<A4Document | null>(null);

  readonly canApprove = computed(() => this.stocktakes.canApprove());
  readonly lotsById = computed(() => new Map(this.lots().map(lot => [lot.id, lot])));
  readonly lines = computed(() => {
    const session = this.session();
    if (!session) return [];
    return session.lines ?? buildStocktakeLines(session.counts, this.lots(), session.locations, this.declined());
  });
  readonly summary = computed(() => summarizeStocktakeLines(this.lines()));
  /** Differences whose book amount moved after counting: they must be counted again. */
  readonly outdated = computed(() => {
    if (this.session()?.status !== 'COUNTING') return [];
    return this.lines().filter(line => line.actual !== null && this.isOutdated(line));
  });
  readonly filteredLines = computed(() => {
    const term = normalizeStandardName(this.search());
    const filter = this.reviewing() ? 'DIFF' : this.filter();
    return this.lines().filter(line =>
      (filter === 'ALL' || line.kind === filter || (filter === 'COUNTED' && line.actual !== null)) &&
      (!term || normalizeStandardName(`${line.code} ${line.name} ${line.lot} ${line.location}`).includes(term)));
  });
  readonly visibleLines = computed(() => this.filteredLines().slice(0, this.shown()));
  readonly filters = computed((): { id: LineFilter; label: string; count: number }[] => {
    const summary = this.summary();
    return [
      { id: 'UNCOUNTED', label: 'Chưa đếm', count: summary.uncounted },
      { id: 'COUNTED', label: 'Đã đếm', count: summary.match + summary.diff },
      { id: 'DIFF', label: 'Lệch', count: summary.diff },
      { id: 'BORROWED', label: 'Đang mượn', count: summary.borrowed },
      { id: 'ALL', label: 'Tất cả', count: summary.total },
    ];
  });

  readonly statusLabels = STATUS_LABELS;
  readonly amount = stocktakeAmount;
  readonly locationOf = stocktakeLocation;

  private scope = '';
  private generation = 0;
  private stopSession?: () => void;
  private stopLots?: () => void;

  constructor() {
    // Everything on this page belongs to one signed-in account.
    effect(() => {
      const user = this.auth.isAuthReady() ? this.auth.currentUser() : null;
      const scope = user && this.auth.canAssignStandards() ? `${user.uid}|${this.auth.getDeltaCacheScope()}` : '';
      untracked(() => {
        if (scope === this.scope) return;
        this.reset();
        this.scope = scope;
        if (scope) void this.load();
      });
    });
  }

  ngOnDestroy(): void {
    this.reset();
  }

  private reset(): void {
    this.generation++;
    this.stopLots?.();
    this.stopLots = undefined;
    this.closeSession();
    this.lots.set([]);
    this.recent.set([]);
    this.loading.set(true);
  }

  async load(): Promise<void> {
    const generation = ++this.generation;
    this.stopLots?.();
    this.stopLots = undefined;
    this.loading.set(true);
    this.loadError.set('');
    try {
      const [lots, recent] = await Promise.all([this.standards.loadCompleteActiveCatalogue(3 * 60_000), this.stocktakes.listRecent()]);
      if (generation !== this.generation) return;
      this.lots.set(lots);
      this.recent.set(recent);
      this.followLots();
    } catch (error) {
      if (generation === this.generation) this.loadError.set(this.message(error));
    } finally {
      if (generation === this.generation) this.loading.set(false);
    }
  }

  /** The live list lacks some old records, so it only updates the complete list loaded above. */
  private followLots(): void {
    let previous = new Set<string>();
    this.stopLots = this.standards.listenToStandards(live => {
      const ids = new Set(live.map(lot => lot.id));
      const merged = new Map(this.lots().filter(lot => !previous.has(lot.id) || ids.has(lot.id)).map(lot => [lot.id, lot]));
      for (const lot of live) merged.set(lot.id, lot);
      previous = ids;
      this.lots.set([...merged.values()]);
    });
  }

  goBack(): void {
    if (this.session()) this.closeSession();
    else void this.router.navigate(['/standards']);
  }

  openSession(id: string): void {
    this.closeSession();
    this.stopSession = this.stocktakes.watch(id, session => {
      this.session.set(session);
      if (session) this.recent.update(items => [session, ...items.filter(item => item.id !== session.id)].sort((a, b) => b.createdAt - a.createdAt));
      if (session?.status !== 'COUNTING') this.closeCount();
      if (session && session.status !== 'COUNTING') this.reviewing.set(false);
    }, error => {
      this.toast.show(`Không mở được phiên kiểm kê: ${this.message(error)}`, 'error');
      this.closeSession();
    });
  }

  closeSession(): void {
    this.stopSession?.();
    this.stopSession = undefined;
    this.session.set(null);
    this.reviewing.set(false);
    this.declined.set(new Set());
    this.search.set('');
    this.setFilter('UNCOUNTED');
    this.printDocument.set(null);
    this.closeCount();
  }

  toggleLocation(name: string): void {
    this.newLocations.update(current => this.toggled(current, name));
  }

  async create(): Promise<void> {
    await this.guard(async () => {
      const id = await this.stocktakes.create(this.newTitle(), [...this.newLocations()], this.newLotCount());
      this.newTitle.set('');
      this.newLocations.set(new Set());
      this.openSession(id);
    });
  }

  setFilter(filter: LineFilter): void {
    this.filter.set(filter);
    this.shown.set(PAGE);
  }

  isOutdated(line: StocktakeLine): boolean {
    const lot = this.lotsById().get(line.id);
    return !!lot && isCountOutdated(line, lot);
  }

  result(line: StocktakeLine): string {
    const session = this.session();
    return session ? stocktakeLineResult(line, session) : '';
  }

  difference(line: StocktakeLine): string {
    if (line.actual === null || sameStocktakeAmount(line.actual, line.book)) return '';
    const diff = line.actual - line.book;
    return `${diff > 0 ? '+' : ''}${stocktakeAmount(diff)} ${line.unit}`;
  }

  // ─── Counting ────────────────────────────────────────────────────────────
  startScan(): void {
    this.closeCount();
    this.scanning.set(true);
  }

  onScan(text: string): void {
    this.scanning.set(false);
    const found = findScannedLots(text, this.lots());
    if (!found.length) {
      this.toast.show('Không tìm thấy lọ chuẩn đang dùng theo mã vừa quét.', 'warning');
      return;
    }
    if (found.length > 1) {
      this.fromScan.set(true);
      this.scanChoices.set(found);
      return;
    }
    this.openCount(found[0], true);
  }

  openLine(line: StocktakeLine): void {
    const lot = this.lotsById().get(line.id);
    if (lot) this.openCount(lot);
    else this.toast.show('Lọ không còn trong danh mục đang dùng.', 'warning');
  }

  openCount(lot: ReferenceStandard, fromScan = false): void {
    this.scanChoices.set([]);
    if (isBorrowedLot(lot)) {
      this.toast.show(`${lot.internal_id || lot.name} đang được ${lot.current_holder || 'người khác'} mượn, chỉ kiểm sau khi trả.`, 'warning');
      return;
    }
    const count = this.session()?.counts[lot.id];
    this.target.set(lot);
    this.targetBook.set(Number(lot.current_amount || 0));
    this.actual.set(count ? count.actual : null);
    this.note.set(count?.note || '');
    this.countError.set('');
    this.fromScan.set(fromScan);
  }

  closeCount(): void {
    this.target.set(null);
    this.scanning.set(false);
    this.scanChoices.set([]);
    this.countError.set('');
  }

  async markMatch(line: StocktakeLine): Promise<void> {
    const lot = this.lotsById().get(line.id);
    const session = this.session();
    if (!lot || !session) return;
    const book = Number(lot.current_amount || 0);
    await this.guard(() => this.stocktakes.recordCount(session.id, lot.id, book, book));
  }

  async saveCount(scanNext = false): Promise<void> {
    const lot = this.target();
    const session = this.session();
    const actual = this.actual();
    if (!lot || !session || this.busy()) return;
    if (actual === null || !Number.isFinite(actual) || actual < 0) {
      this.countError.set('Nhập lượng thực tế, là số không âm.');
      return;
    }
    this.busy.set(true);
    try {
      await this.stocktakes.recordCount(session.id, lot.id, actual, this.targetBook(), this.note());
      if (this.session()?.id !== session.id) return;
      this.closeCount();
      if (scanNext) this.scanning.set(true);
    } catch (error) {
      this.countError.set(this.message(error));
      // Show the amount that is on the book now, so the next save compares with it.
      const latest = this.lotsById().get(lot.id);
      if (latest) this.targetBook.set(Number(latest.current_amount || 0));
    } finally {
      this.busy.set(false);
    }
  }

  async removeCount(line: StocktakeLine): Promise<void> {
    const session = this.session();
    if (session) await this.guard(() => this.stocktakes.removeCount(session.id, line.id));
  }

  // ─── Approval ────────────────────────────────────────────────────────────
  toggleReview(): void {
    this.reviewing.update(value => !value);
    this.search.set('');
    this.shown.set(PAGE);
  }

  toggleAdjust(line: StocktakeLine): void {
    this.declined.update(current => this.toggled(current, line.id));
  }

  async approve(): Promise<void> {
    const session = this.session();
    if (!session || this.busy() || this.outdated().length) return;
    const summary = this.summary();
    const confirmed = await this.confirmation.confirm({
      title: 'Duyệt kiểm kê',
      message: `Tồn của ${summary.adjust} lọ sẽ đổi theo số thực tế. ${summary.uncounted} lọ chưa kiểm và ${summary.borrowed} lọ đang mượn giữ nguyên. Sau khi duyệt không sửa được số đếm.`,
      confirmText: 'Duyệt',
    });
    if (!confirmed) return;
    await this.guard(async () => {
      const lots = await this.standards.loadCompleteActiveCatalogue(0);
      if (this.session()?.id !== session.id) return;
      await this.stocktakes.approve(session, lots, this.declined());
      const lines = buildStocktakeLines(session.counts, lots, session.locations, this.declined());
      await this.applyLines({ ...session, status: 'APPLYING', lines, outcomes: {} });
    });
  }

  async resume(): Promise<void> {
    const session = this.session();
    if (session?.status === 'APPLYING') await this.guard(() => this.applyLines(session));
  }

  private async applyLines(session: StandardStocktake): Promise<void> {
    try {
      await this.stocktakes.applyApproved(session, (done, total) => this.progress.set(total ? `Đang điều chỉnh ${done}/${total} lọ` : ''));
      this.toast.show('Đã hoàn tất kiểm kê và lưu biên bản', 'success');
    } finally {
      this.progress.set('');
    }
  }

  async cancel(): Promise<void> {
    const session = this.session();
    if (!session || this.busy()) return;
    const confirmed = await this.confirmation.confirm({
      title: 'Hủy phiên kiểm kê',
      message: `Hủy phiên "${session.title}"? Số đã đếm vẫn được lưu để xem, tồn kho không đổi. Phiên đã hủy không mở lại được.`,
      confirmText: 'Hủy phiên', cancelText: 'Quay lại', isDangerous: true,
    });
    if (confirmed) await this.guard(() => this.stocktakes.cancel(session.id));
  }

  // ─── Record ──────────────────────────────────────────────────────────────
  print(): void {
    const session = this.session();
    if (session?.lines) this.printDocument.set(buildStocktakeDocument(session));
  }

  async exportExcel(): Promise<void> {
    const session = this.session();
    if (!session?.lines) return;
    await this.guard(async () => {
      const XLSX = await import('xlsx');
      const rows = stocktakeExportRows(session);
      const sheet = XLSX.utils.json_to_sheet(rows);
      sheet['!cols'] = Object.keys(rows[0] || {}).map(key => ({
        wch: Math.min(50, Math.max(key.length, ...rows.map(row => String(row[key]).length)) + 2),
      }));
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Biên bản kiểm kê');
      XLSX.writeFile(book, `KiemKeChuan_${new Date(session.approvedAt || session.createdAt).toLocaleDateString('sv-SE')}.xlsx`);
    });
  }

  private toggled(current: ReadonlySet<string>, value: string): ReadonlySet<string> {
    const next = new Set(current);
    if (!next.delete(value)) next.add(value);
    return next;
  }

  private async guard(work: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await work();
    } catch (error) {
      this.toast.show(this.message(error), 'error');
    } finally {
      this.busy.set(false);
    }
  }

  private message(error: unknown): string {
    const code = (error as { code?: string })?.code;
    if (code === 'permission-denied') return 'Thao tác không được phép. Phiên có thể đã được duyệt hoặc hủy, hoặc bạn không có quyền.';
    if (code === 'unavailable') return 'Mất kết nối. Kiểm tra mạng rồi thử lại.';
    return error instanceof Error ? error.message : String(error);
  }
}
