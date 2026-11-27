import { Component, inject, signal, effect, computed, ViewChild, ElementRef, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer } from '@angular/platform-browser';
import { PrintService, PrintOptions } from '../../../core/services/print.service';
import { PrintLayoutComponent, PrintLayoutState } from '../print-layout/print-layout.component';
import { AppModalShellComponent } from '../ui/modal-shell/modal-shell.component';
import { AppButtonComponent } from '../ui/button/button.component';
import { ToastService } from '../../../core/services/toast.service';
import { timestampToDate } from '../../utils/timestamp';
import { downloadPreparedA4, printPreparedA4 } from '../../utils/a4-output';
import { openInNewTab } from '../../utils/browser-navigation';
import { ReportBulkPrintComponent } from '../../../features/results/components/report-bulk-print.component';

@Component({
  selector: 'app-print-preview-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, PrintLayoutComponent, AppModalShellComponent, AppButtonComponent, ReportBulkPrintComponent],
  template: `
    @if (printService.isPreviewOpen()) {
      <app-modal-shell title="Xem trước phiếu A4" size="xl"
        [description]="printService.previewJobs().length + ' phiếu · ' + layoutStatus().pageCount + ' trang A4'"
        [closeDisabled]="busy()" (closed)="close()">
        <div modalBody class="print-workspace flex min-h-0 flex-col gap-3 sm:gap-4 lg:flex-row h-[min(68dvh,760px)] lg:h-[min(65vh,760px)]">
          <details class="shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800 lg:w-56" [attr.open]="showOptionsByDefault ? '' : null">
            <summary class="cursor-pointer min-h-[36px] flex items-center text-sm font-bold text-slate-700 dark:text-slate-200">Tùy chọn bản in</summary>
            <div class="mt-3 grid grid-cols-2 gap-3 text-sm text-slate-700 dark:text-slate-200 lg:grid-cols-1">
              @for (option of optionLabels; track option.key) {
                <label class="flex items-center gap-2">
                  <input type="checkbox" [ngModel]="options[option.key]" (ngModelChange)="setOption(option.key, $event)"
                    [disabled]="busy()" class="h-4 w-4 accent-indigo-600">
                  {{option.label}}
                </label>
              }
            </div>
            <p class="mt-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Phiếu ngắn ghép đôi. Phiếu dài được phân trang theo dòng của bảng.</p>
          </details>
          <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span role="status" class="text-xs text-slate-600 dark:text-slate-300">
                {{layoutStatus().ready ? 'Bản in đã sẵn sàng' : layoutStatus().error ? 'Bản in chưa sẵn sàng' : 'Đang chuẩn bị bản in và mã QR…'}}
              </span>
              <div class="flex items-center gap-2">
                <app-button variant="ghost" size="sm" (click)="zoomOut()" [disabled]="busy()" title="Thu nhỏ">
                  <i class="fa-solid fa-minus" aria-hidden="true"></i><span class="sr-only">Thu nhỏ</span>
                </app-button>
                <span class="w-12 text-center text-xs text-slate-600 dark:text-slate-300">{{zoomLevel()}}%</span>
                <app-button variant="ghost" size="sm" (click)="zoomIn()" [disabled]="busy()" title="Phóng to">
                  <i class="fa-solid fa-plus" aria-hidden="true"></i><span class="sr-only">Phóng to</span>
                </app-button>
                <app-button variant="secondary" size="sm" (click)="fitWidth()" [disabled]="busy()">Vừa chiều rộng</app-button>
              </div>
            </div>
            @if (layoutStatus().error) {
              <div role="alert" class="rounded-xl bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                {{layoutStatus().error}}
                <app-button variant="secondary" size="sm" (click)="layout?.retryLayout()" [disabled]="busy()">Thử lại</app-button>
              </div>
            }
            <div #previewViewport class="min-h-0 flex-1 overflow-auto rounded-xl bg-slate-200 p-3 dark:bg-slate-950">
              <div [style.width.px]="794 * zoomLevel()/100" [style.height.px]="(1123 + 16) * layoutStatus().pageCount * zoomLevel()/100" class="mx-auto">
                <div class="origin-top-left" [style.transform]="'scale(' + zoomLevel()/100 + ')'">
                  <app-print-layout [jobs]="printService.previewJobs()" [options]="options"
                    [preparedAt]="printService.previewPreparedAt()" (layoutState)="onLayoutState($event)"></app-print-layout>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div modalFooter class="print-workspace flex w-full flex-wrap justify-end gap-2">
          <app-button variant="secondary" (click)="close()" [disabled]="busy()">Đóng</app-button>
          <app-button variant="secondary" (click)="doPdf()" [loading]="isGeneratingPdf()" [disabled]="!layoutStatus().ready || printService.isPrinting()">
            <i class="fa-solid fa-file-pdf" aria-hidden="true"></i> Tải PDF
          </app-button>
          <app-button class="print-primary" (click)="doPrint()" [loading]="printService.isPrinting()" [disabled]="!layoutStatus().ready || isGeneratingPdf()">
            <i class="fa-solid fa-print" aria-hidden="true"></i> In
          </app-button>
        </div>
      </app-modal-shell>
    }

    @if (printService.isPreviewPdfOpen()) {
      <app-modal-shell [title]="printService.pdfTitle() || 'Xem tài liệu'" size="2xl" variant="viewer" [showFooter]="false"
        [description]="pdfDescription()" [closeDisabled]="printService.isPrinting()" (closed)="closePdfModal()">
        <div modalHeaderActions class="print-workspace order-last flex w-full flex-wrap items-center gap-2 lg:order-none lg:w-auto">
          @if (printService.publicationPreview(); as publication) {
            <app-button variant="secondary" size="sm" [disabled]="!publication.cards || publication.position <= 1 || printService.isPrinting() || printService.isDownloading()" (click)="printService.selectPublication(publication.position - 1)">Phiếu trước</app-button>
            <span class="text-xs font-bold">Phiếu {{ publication.position }}/{{ publication.count }}</span>
            <app-button variant="secondary" size="sm" [disabled]="!publication.cards || publication.position >= publication.count || printService.isPrinting() || printService.isDownloading()" (click)="printService.selectPublication(publication.position + 1)">Phiếu sau</app-button>
            <label class="flex items-center gap-1 text-xs">Thu phóng
              <select class="rounded-lg border bg-transparent p-1" [ngModel]="pdfZoom()" (ngModelChange)="setPdfZoom($event)">
                <option value="auto">Mặc định</option>
                <option value="FitH">Vừa chiều rộng</option>
                <option value="Fit">Vừa trang</option>
                @for (zoom of pdfZoomOptions; track zoom) { <option [value]="zoom">{{ zoom }}%</option> }
              </select>
            </label>
          }
          @if (printService.docsUrl()) {
            <a [href]="printService.docsUrl()" target="_blank" rel="noopener noreferrer" title="Google Docs"
              class="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-bold text-indigo-600 hover:bg-slate-50 dark:border-slate-700 dark:text-indigo-300 dark:hover:bg-slate-800 sm:h-9">
              <i class="fa-solid fa-file-word" aria-hidden="true"></i>
              <span class="sr-only sm:hidden">Google Docs</span><span class="hidden sm:inline">Google Docs</span>
            </a>
          }
          <app-button variant="secondary" size="sm" (click)="copyPdfLink()" [disabled]="!printService.pdfUrl()"
            [title]="isCopying() ? 'Đã sao chép' : 'Sao chép liên kết'">
            <i class="fa-solid fa-copy" aria-hidden="true"></i>
            <span class="sr-only sm:hidden">{{isCopying() ? 'Đã sao chép' : 'Sao chép liên kết'}}</span>
            <span class="hidden sm:inline">{{isCopying() ? 'Đã sao chép' : 'Sao chép liên kết'}}</span>
          </app-button>
          <app-button variant="secondary" size="sm" (click)="downloadPdf()" [loading]="printService.isDownloading()"
            [disabled]="printService.isPdfBlobLoading() || !printService.isCurrentPublicationReady()" title="Tải tài liệu">
            <i class="fa-solid fa-download" aria-hidden="true"></i>
            <span class="sr-only sm:hidden">Tải tài liệu</span><span class="hidden sm:inline">Tải tài liệu</span>
          </app-button>
          <app-button class="print-primary" size="sm" (click)="printPdf()" [loading]="printService.isPrinting()"
            [disabled]="printService.isPdfBlobLoading() || !pdfModalSafeUrl() || !printService.isCurrentPublicationReady()">
            <i class="fa-solid fa-print" aria-hidden="true"></i> {{printService.pdfPreviewType() === 'image' ? 'Mở để in' : 'In PDF'}}
          </app-button>
        </div>
        <div modalBody class="print-workspace flex min-h-0 flex-1 flex-col">
          @if (printService.publicationPreview(); as publication) {
            <div class="shrink-0 border-b p-2 text-xs font-semibold break-words">{{ publication.identity }} · {{ printService.pdfTitle() }} · {{ pdfDescription() }}</div>
            @if (printService.newerPublicationVersion(); as newerVersion) {
              <p role="alert" class="shrink-0 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">Đã có phiên bản mới hơn v{{ newerVersion }}. Bạn đang xem đúng bản v{{ printService.pdfVersion() }} đã chọn.</p>
            } @else if (printService.publicationVersionCheckFailed()) {
              <p role="status" class="shrink-0 p-2 text-xs text-amber-700">Chưa xác minh được phiên bản mới nhất. <button type="button" class="underline" (click)="printService.checkPublicationVersion()">Kiểm tra lại</button></p>
            }
            @if (publication.cards; as cards) {
              @if (cards.length > 1) {
                <details class="shrink-0 border-b p-2">
                  <summary class="cursor-pointer text-sm font-semibold">Danh sách {{ cards.length }} phiếu</summary>
                  <div class="max-h-32 overflow-auto flex flex-col gap-1 py-2">
                    @for (card of cards; track card.id; let i = $index) {
                      <button type="button" class="text-left rounded-lg border p-2 text-xs" [class.font-bold]="publication.position === i + 1" [attr.aria-current]="publication.position === i + 1 ? 'true' : null" [disabled]="printService.isPrinting() || printService.isDownloading()" (click)="printService.selectPublication(i + 1)">{{ card.subtitle }} · {{ card.title }} · v{{ card.version }}</button>
                    }
                  </div>
                </details>
                <div class="shrink-0 p-2">
                  <app-report-bulk-print [cards]="cards" [samples]="publication.samples || []" [inline]="true" [printing]="printService.isPrinting()" label="In tất cả" (redirecting)="printService.preservePreviewForRedirect()" (printRequested)="printService.printMergedPublication($event.url, $event.cards)" />
                </div>
              }
            }
          }
          <div class="min-h-0 flex-1 overflow-auto rounded-xl bg-slate-100 dark:bg-slate-950">
            @if (printService.isPdfBlobLoading()) {
              <div role="status" class="flex h-full items-center justify-center gap-3 p-6 text-slate-600 dark:text-slate-300">
                <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Đang tải tài liệu…
              </div>
            } @else if (pdfModalSafeUrl()) {
              @if (printService.pdfPreviewType() === 'image') {
                <img [src]="rawPdfUrl()" alt="Chứng chỉ phân tích" class="mx-auto max-h-full max-w-full object-contain">
              } @else {
                <iframe [src]="pdfModalSafeUrl()" title="Bản xem trước tài liệu PDF" class="h-full w-full border-0 bg-white"></iframe>
              }
            } @else {
              <div class="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                <p class="font-bold text-slate-700 dark:text-slate-200">Chưa tải được tài liệu</p>
                <p class="text-sm text-slate-500 dark:text-slate-400">Thử tải lại hoặc xác thực Google Drive để tiếp tục.</p>
                <app-button class="print-primary" (click)="retryLoadBlob()">Xác thực và tải lại</app-button>
              </div>
            }
          </div>
        </div>
      </app-modal-shell>
    }
  `,
})
export class PrintPreviewModalComponent implements OnDestroy {
  printService = inject(PrintService);
  toast = inject(ToastService);
  private sanitizer = inject(DomSanitizer);
  @ViewChild(PrintLayoutComponent) layout?: PrintLayoutComponent;
  @ViewChild('previewViewport') viewport?: ElementRef<HTMLElement>;
  zoomLevel = signal(75);
  isGeneratingPdf = signal(false);
  layoutStatus = signal<PrintLayoutState>({ ready: false, pageCount: 0, error: null });
  options: PrintOptions = { ...this.printService.defaultOptions };
  optionLabels: { key: keyof PrintOptions; label: string }[] = [
    { key: 'showHeader', label: 'Tiêu đề' }, { key: 'showFooter', label: 'Chân trang' },
    { key: 'showSignature', label: 'Người duyệt' }, { key: 'showCutLine', label: 'Đường cắt' },
  ];
  isCopying = signal(false);
  readonly showOptionsByDefault = typeof window === 'undefined' || window.innerWidth >= 1024;
  busy = computed(() => this.isGeneratingPdf() || this.printService.isPrinting());
  private printController?: AbortController;
  readonly pdfZoomOptions = ['50', '75', '100', '125', '150', '200'];
  private readonly pdfZoomStorageKey = 'lims.publication.pdfZoom';
  pdfZoom = signal(this.readPdfZoom());
  pdfModalSafeUrl = computed(() => {
    const url = this.printService.pdfBlobUrl();
    if (!url) return null;
    const zoom = this.pdfZoom();
    const fragment = zoom === 'auto' ? '' : zoom === 'FitH' || zoom === 'Fit' ? '#view=' + zoom : '#zoom=' + zoom;
    return this.sanitizer.bypassSecurityTrustResourceUrl(this.printService.publicationPreview() && url.startsWith('blob:') ? url + fragment : url);
  });
  rawPdfUrl = computed(() => this.printService.pdfUrl() || '');
  pdfDescription = computed(() => this.printService.pdfVersion() > 0
    ? `Phiên bản ${this.printService.pdfVersion()} · ${this.printService.pdfAnalyst()} · ${this.formatPublishDate(this.printService.pdfPublishDate())}`
    : 'Chứng chỉ phân tích');

  constructor() {
    effect(() => {
      if (this.printService.isPreviewPdfOpen()) this.isCopying.set(false);
    });
    effect(() => {
      if (this.printService.isPreviewOpen()) {
        this.options = { ...this.printService.defaultOptions };
        this.layoutStatus.set({ ready: false, pageCount: 0, error: null });
        this.zoomLevel.set(75);
      }
    });
  }

  ngOnDestroy() { this.printController?.abort(); }
  private validPdfZoom(value: string | null): value is string {
    return value !== null && ['auto', 'FitH', 'Fit', ...this.pdfZoomOptions].includes(value);
  }
  private readPdfZoom(): string {
    try { const value = localStorage.getItem(this.pdfZoomStorageKey); return this.validPdfZoom(value) ? value : 'auto'; }
    catch { return 'auto'; }
  }
  setPdfZoom(value: string): void {
    if (!this.validPdfZoom(value)) return;
    this.pdfZoom.set(value);
    try { localStorage.setItem(this.pdfZoomStorageKey, value); } catch { /* preference still applies in memory */ }
  }
  close() { if (!this.busy()) this.printService.closePreview(); }
  zoomIn() { this.zoomLevel.update(value => Math.min(value + 10, 150)); }
  zoomOut() { this.zoomLevel.update(value => Math.max(value - 10, 25)); }
  fitWidth() {
    const width = this.viewport?.nativeElement.clientWidth;
    if (width) this.zoomLevel.set(Math.max(25, Math.min(100, Math.floor((width - 24) / 794 * 100))));
  }
  onLayoutState(state: PrintLayoutState) {
    this.layoutStatus.set(state);
    if (state.ready && window.innerWidth < 1024) this.fitWidth();
  }
  setOption(key: keyof PrintOptions, value: boolean) { this.options = { ...this.options, [key]: value }; }

  async doPrint(): Promise<void> {
    if (this.busy() || !this.layoutStatus().ready) return;
    this.printService.isPrinting.set(true);
    this.printController = new AbortController();
    try {
      await printPreparedA4(this.layout!.getPreparedContent(), this.printController.signal);
    } catch (error) {
      this.toast.show(error instanceof Error ? error.message : 'Không chuẩn bị được bản in.', 'error');
    } finally {
      this.printController = undefined;
      this.printService.isPrinting.set(false);
    }
  }

  async doPdf(): Promise<void> {
    if (this.busy() || !this.layoutStatus().ready) return;
    this.isGeneratingPdf.set(true);
    try {
      const date = this.printService.previewPreparedAt();
      const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      await downloadPreparedA4(this.layout!.getPreparedContent(), `LIMS_Phieu_${dateKey}.pdf`);
      this.toast.show('Đã tải PDF.', 'success');
    } catch (error) {
      this.toast.show(error instanceof Error ? error.message : 'Không tạo được PDF.', 'error');
    } finally {
      this.isGeneratingPdf.set(false);
    }
  }

  closePdfModal() { if (!this.printService.isPrinting()) this.printService.closePdfPreview(); }
  printPdf() {
    const url = this.printService.pdfUrl();
    if (!url || !this.printService.isCurrentPublicationReady()) return;
    if (this.printService.pdfPreviewType() === 'image') openInNewTab(url);
    else void this.printService.quickPrint(url);
  }
  downloadPdf() {
    const url = this.printService.pdfUrl();
    if (url && this.printService.isCurrentPublicationReady()) void this.printService.quickDownload(url, `${this.printService.pdfTitle().replace(/[\/\\]/g, '_')}_v${this.printService.pdfVersion()}.pdf`);
  }
  retryLoadBlob() { void this.printService.retryLoadPdfBlob(); }
  async copyPdfLink() {
    const url = this.printService.pdfUrl();
    if (!url) return;
    try { await navigator.clipboard.writeText(url); this.isCopying.set(true); this.toast.show('Đã sao chép liên kết.', 'success'); }
    catch { this.toast.show('Không sao chép được liên kết.', 'error'); }
  }
  formatPublishDate(value: unknown): string { return timestampToDate(value)?.toLocaleString('vi-VN') || 'Chưa rõ ngày phát hành'; }
}
