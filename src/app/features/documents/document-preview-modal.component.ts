import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { openInNewTab } from '../../shared/utils/browser-navigation';
import { DocumentPreviewKind, DocumentViewerSource, DriveItem } from './document-viewer.models';
import {
  detectDocumentKind,
  documentTypeLabel,
  formatDocumentSize,
  getExportFileName,
  googlePreviewUrl,
  needsGoogleViewer,
} from './document-viewer.utils';
import { PublicDriveError, PublicDriveService } from './public-drive.service';
import { ExcelDocumentViewerComponent } from './excel-document-viewer.component';
import { PdfDocumentViewerComponent } from './pdf-document-viewer.component';

const VIEWER_PREFERENCE_KEY = 'documents_viewer_';
/** Below this a percentage would only flicker. */
const SHOW_PROGRESS_FROM_BYTES = 1024 * 1024;

@Component({
  selector: 'app-document-preview-modal',
  standalone: true,
  imports: [CommonModule, ExcelDocumentViewerComponent, PdfDocumentViewerComponent],
  template: `
    <div class="document-preview-overlay fixed inset-0 z-[100] bg-slate-950/80 backdrop-blur-sm p-0 md:p-2 lg:p-3 animate-fade-in"
         (mousedown)="closeMenus()">
      <section #dialog
               class="document-preview-dialog w-full h-full min-h-0 bg-white dark:bg-slate-900 md:rounded-2xl shadow-2xl ring-1 ring-white/10 overflow-hidden flex flex-col"
               role="dialog"
               aria-modal="true"
               aria-labelledby="document-preview-title"
               tabindex="-1"
               (mousedown)="$event.stopPropagation()">
        <header class="document-preview-header min-h-14 md:h-14 shrink-0 flex items-center gap-2 px-2.5 md:px-3 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <div class="document-preview-file-icon w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
               [class.bg-red-50]="kind() === 'pdf'" [class.dark:bg-red-950]="kind() === 'pdf'"
               [class.text-red-600]="kind() === 'pdf'"
               [class.bg-emerald-50]="kind() === 'excel'" [class.dark:bg-emerald-950]="kind() === 'excel'"
               [class.text-emerald-600]="kind() === 'excel'"
               [class.bg-fuchsia-50]="kind() !== 'pdf' && kind() !== 'excel'"
               [class.dark:bg-fuchsia-950]="kind() !== 'pdf' && kind() !== 'excel'"
               [class.text-fuchsia-600]="kind() !== 'pdf' && kind() !== 'excel'">
            <i class="fa-solid" [class]="fileIcon()"></i>
          </div>

          <div class="min-w-0 flex-1">
            <h2 id="document-preview-title"
                class="text-sm md:text-[15px] font-black text-slate-800 dark:text-white truncate leading-tight"
                [title]="item.name">{{ item.name }}</h2>
            <div class="document-preview-meta mt-0.5 flex items-center gap-1.5 text-[10px] md:text-[11px] font-semibold text-slate-400 whitespace-nowrap overflow-hidden">
              <span class="uppercase">{{ typeLabel() }}</span>
              <span>•</span>
              <span>{{ formatSize(item.size) }}</span>
              <span class="hidden sm:inline">•</span>
              <span class="hidden sm:inline">{{ formatDate(item.modifiedTime) }}</span>
            </div>
          </div>

          <div class="hidden sm:flex items-center gap-1.5 shrink-0">
            @if (canSwitchViewer()) {
              <button type="button" (click)="switchViewer()" class="preview-action-button" [title]="switchViewerLabel()" [attr.aria-label]="switchViewerLabel()">
                <i class="fa-solid fa-eye" aria-hidden="true"></i><span class="hidden lg:inline">{{ switchViewerLabel() }}</span>
              </button>
            }
            @if (kind() === 'pdf' && source() === 'lims') {
              <button type="button" (click)="printDocument()" [disabled]="loading() || !!error()"
                      class="preview-action-button" title="Mở PDF để in">
                <i class="fa-solid fa-print"></i><span class="hidden lg:inline">Mở để in</span>
              </button>
            }
            <button type="button" (click)="downloadOriginal()"
                    class="preview-action-button preview-action-primary" title="Tải bản gốc">
              <i class="fa-solid fa-download"></i><span class="hidden lg:inline">Tải xuống</span>
            </button>
            <button type="button" (click)="openOriginal()" class="preview-action-button" title="Mở trong Google Drive">
              <i class="fa-solid fa-arrow-up-right-from-square"></i><span class="hidden xl:inline">Mở Drive</span>
            </button>
            <button type="button" (click)="toggleFullscreen()" class="preview-icon-button" title="Toàn màn hình" aria-label="Toàn màn hình">
              <i class="fa-solid" [class.fa-expand]="!fullscreen()" [class.fa-compress]="fullscreen()"></i>
            </button>
          </div>

          <div class="sm:hidden flex items-center gap-1 shrink-0">
            <button type="button" (click)="downloadOriginal()"
                    class="preview-icon-button text-fuchsia-600 dark:text-fuchsia-300" aria-label="Tải bản gốc">
              <i class="fa-solid fa-download"></i>
            </button>
            <div class="relative">
              <button type="button" (click)="toggleMobileMenu($event)" class="preview-icon-button" aria-label="Thêm hành động">
                <i class="fa-solid fa-ellipsis-vertical"></i>
              </button>
              @if (mobileMenuOpen()) {
                <div class="absolute right-0 top-11 z-50 w-48 p-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl">
                  @if (canSwitchViewer()) {
                    <button type="button" (click)="switchViewer()" class="preview-menu-item">
                      <i class="fa-solid fa-eye" aria-hidden="true"></i><span>{{ switchViewerLabel() }}</span>
                    </button>
                  }
                  @if (kind() === 'pdf' && source() === 'lims') {
                    <button type="button" (click)="printDocument()" [disabled]="loading() || !!error()"
                            class="preview-menu-item" title="Mở PDF để in">
                      <i class="fa-solid fa-print"></i><span>Mở PDF để in</span>
                    </button>
                  }
                  <button type="button" (click)="openOriginal()" class="preview-menu-item">
                    <i class="fa-solid fa-arrow-up-right-from-square"></i><span>Mở Google Drive</span>
                  </button>
                  <button type="button" (click)="toggleFullscreen()" class="preview-menu-item">
                    <i class="fa-solid" [class.fa-expand]="!fullscreen()" [class.fa-compress]="fullscreen()"></i>
                    <span>{{ fullscreen() ? 'Thoát toàn màn hình' : 'Toàn màn hình' }}</span>
                  </button>
                </div>
              }
            </div>
          </div>

          <button #closeButton type="button" (click)="requestClose()"
                  class="preview-icon-button hover:!bg-slate-100 dark:hover:!bg-slate-800"
                  title="Đóng (Esc)" aria-label="Đóng xem trước">
            <i class="fa-solid fa-xmark text-lg"></i>
          </button>
        </header>

        @if (fallbackNotice()) {
          <div class="shrink-0 px-3 py-2 flex items-center gap-2 text-xs bg-amber-50 text-amber-800 border-b border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-900" role="status">
            <i class="fa-solid fa-circle-info shrink-0" aria-hidden="true"></i>
            <span class="flex-1 min-w-0">Đang xem bằng Google. {{ fallbackNotice() }}</span>
            <button type="button" (click)="retry()" class="shrink-0 font-bold hover:underline">Thử lại bằng LIMS</button>
          </div>
        }

        <main class="flex-1 min-h-0 relative bg-slate-100 dark:bg-slate-950">
          @if (loading()) {
            <div class="absolute inset-0 z-30 flex flex-col items-center justify-center bg-white dark:bg-slate-900">
              <div class="w-11 h-11 rounded-xl bg-fuchsia-50 dark:bg-fuchsia-950/50 flex items-center justify-center">
                <i class="fa-solid fa-circle-notch fa-spin text-2xl text-fuchsia-600"></i>
              </div>
              <h3 class="mt-3 text-sm font-black text-slate-700 dark:text-slate-200">
                {{ loadingLabel() }}
              </h3>
              @if (downloadPercent() !== null) {
                <div class="mt-3 w-48 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden" role="progressbar"
                     aria-label="Tiến độ tải tệp" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="downloadPercent()">
                  <div class="h-full bg-fuchsia-600 transition-[width] duration-150" [style.width.%]="downloadPercent()"></div>
                </div>
                <p class="mt-1 text-xs text-slate-400 tabular-nums">{{ downloadPercent() }}%</p>
              } @else {
                <p class="mt-1 text-xs text-slate-400">Tệp lớn có thể cần thêm vài giây</p>
              }
              <button type="button" (click)="requestClose()" class="mt-4 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                Hủy
              </button>
            </div>
          }

          @if (error()) {
            <div class="absolute inset-0 z-40 flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
              <div class="w-full max-w-md p-5 md:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl text-center">
                <div class="mx-auto w-12 h-12 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-500 flex items-center justify-center">
                  <i class="fa-solid fa-triangle-exclamation text-xl"></i>
                </div>
                <h3 class="mt-3 text-base font-black text-slate-800 dark:text-white">Không thể xem trước tài liệu</h3>
                <p class="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{{ error() }}</p>
                <div class="mt-4 flex flex-col sm:flex-row justify-center gap-2">
                  <button type="button" (click)="retry()" class="px-4 py-2 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-xs font-bold">
                    <i class="fa-solid fa-rotate-right mr-1.5"></i>Thử lại
                  </button>
                  <button type="button" (click)="showWithGoogle()" class="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold">
                    <i class="fa-solid fa-eye mr-1.5"></i>Xem bằng Google
                  </button>
                  <button type="button" (click)="downloadOriginal()" class="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold">
                    <i class="fa-solid fa-download mr-1.5"></i>Tải bản gốc
                  </button>
                  <button type="button" (click)="openOriginal()" class="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold">
                    Mở Drive
                  </button>
                </div>
              </div>
            </div>
          }

          @if (!error() && source() === 'google') {
            @if (googleUrl(); as url) {
              <iframe [src]="url" [title]="'Google xem trước: ' + item.name" (load)="onViewerReady()"
                      class="block w-full h-full border-0 bg-white"
                      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-downloads"
                      referrerpolicy="strict-origin-when-cross-origin"></iframe>
            }
          } @else if (!error()) {
            <!-- Each viewer is its own download, started together with the file. -->
            @switch (kind()) {
              @case ('pdf') {
                @defer (when previewBlob() !== null; prefetch on immediate) {
                  @if (previewBlob(); as blob) {
                    <app-pdf-document-viewer class="block h-full"
                      [blob]="blob"
                      (ready)="onViewerReady()"
                      (failed)="onViewerError($event)">
                    </app-pdf-document-viewer>
                  }
                } @error {
                  <ng-container *ngTemplateOutlet="viewerMissing"></ng-container>
                }
              }
              @case ('excel') {
                @defer (when previewBlob() !== null; prefetch on immediate) {
                  @if (previewBlob(); as blob) {
                    <app-excel-document-viewer #excelViewer class="block h-full"
                      [blob]="blob"
                      [fileName]="item.name"
                      (ready)="onViewerReady()"
                      (failed)="onViewerError($event)">
                    </app-excel-document-viewer>
                  }
                } @error {
                  <ng-container *ngTemplateOutlet="viewerMissing"></ng-container>
                }
              }
              @case ('image') {
                @if (objectUrl()) {
                <div class="w-full h-full overflow-auto p-3 md:p-6 flex items-center justify-center">
                  <img [src]="objectUrl()" [alt]="item.name" (load)="onViewerReady()" (error)="onViewerError('Không thể hiển thị ảnh.')"
                       class="max-w-full max-h-full object-contain rounded-lg shadow-xl bg-white">
                </div>
                }
              }
              @case ('audio') {
                <div class="w-full h-full p-5 flex flex-col items-center justify-center">
                  <div class="w-24 h-24 rounded-2xl bg-fuchsia-100 dark:bg-fuchsia-950 text-fuchsia-600 flex items-center justify-center shadow-inner">
                    <i class="fa-solid fa-wave-square text-4xl"></i>
                  </div>
                  @if (objectUrl()) {
                    <audio [src]="objectUrl()" controls (loadedmetadata)="onViewerReady()" (error)="onViewerError('Không thể phát tệp âm thanh.')" class="mt-6 w-full max-w-xl"></audio>
                  }
                </div>
              }
              @case ('text') {
                <div class="w-full h-full overflow-auto p-3 md:p-6">
                  <pre class="min-h-full max-w-6xl mx-auto p-4 md:p-6 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs md:text-sm leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words">{{ previewText() }}</pre>
                </div>
              }
            }
          }
        </main>
      </section>
    </div>

    <ng-template #viewerMissing>
      <div class="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 p-4 bg-slate-50 dark:bg-slate-950 text-center text-xs text-slate-600 dark:text-slate-300" role="alert">
        <p>Không tải được trình xem của LIMS. Hãy kiểm tra kết nối mạng.</p>
        <button type="button" (click)="showWithGoogle()" class="px-4 py-2 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-white font-bold">Xem bằng Google</button>
      </div>
    </ng-template>
  `,
  styles: [`
    .document-preview-overlay {
      height: 100dvh;
      min-height: 100dvh;
      max-height: 100dvh;
      overflow: hidden;
      padding-top: max(0px, env(safe-area-inset-top));
      padding-bottom: max(0px, env(safe-area-inset-bottom));
    }
    .document-preview-dialog {
      height: 100%;
      max-height: 100%;
      min-height: 0;
    }
    .preview-action-button {
      height: 2.25rem;
      padding-inline: .7rem;
      border-radius: .6rem;
      border: 1px solid #e2e8f0;
      color: #475569;
      display: inline-flex;
      align-items: center;
      gap: .4rem;
      font-size: .72rem;
      font-weight: 800;
      transition: color .15s, background-color .15s, border-color .15s;
    }
    .preview-action-button:hover:not(:disabled) { color: #c026d3; background: #fdf4ff; border-color: #f0abfc; }
    .preview-action-button:disabled { opacity: .4; cursor: not-allowed; }
    .preview-action-primary { color: white; background: #c026d3; border-color: #c026d3; }
    .preview-action-primary:hover:not(:disabled) { color: white; background: #a21caf; border-color: #a21caf; }
    .preview-icon-button {
      width: 2.25rem;
      height: 2.25rem;
      border-radius: .6rem;
      color: #64748b;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: color .15s, background-color .15s;
    }
    @media (max-width: 639px) {
      .preview-icon-button {
        width: 2.75rem;
        height: 2.75rem;
      }
    }
    .preview-icon-button:hover { color: #c026d3; background: #fdf4ff; }
    .preview-menu-item {
      width: 100%;
      min-height: 2.5rem;
      padding-inline: .65rem;
      border-radius: .55rem;
      color: #475569;
      display: flex;
      align-items: center;
      gap: .65rem;
      font-size: .75rem;
      font-weight: 700;
      text-align: left;
    }
    .preview-menu-item i { width: 1rem; color: #a21caf; }
    .preview-menu-item:hover:not(:disabled) { background: #f8fafc; }
    .preview-menu-item:disabled { opacity: .4; cursor: not-allowed; }
    :host-context(.dark) .preview-action-button { color: #cbd5e1; border-color: #334155; }
    :host-context(.dark) .preview-action-button:hover:not(:disabled) { color: #f0abfc; background: rgba(112,26,117,.3); border-color: #86198f; }
    :host-context(.dark) .preview-action-primary { color: white; background: #a21caf; border-color: #a21caf; }
    :host-context(.dark) .preview-icon-button { color: #cbd5e1; }
    :host-context(.dark) .preview-icon-button:hover { color: #f0abfc; background: rgba(112,26,117,.3); }
    :host-context(.dark) .preview-menu-item { color: #e2e8f0; }
    :host-context(.dark) .preview-menu-item:hover:not(:disabled) { background: #334155; }
    :host-context(.dark) .preview-menu-item:disabled { opacity: .4; }
    @media (max-width: 640px), (max-height: 640px) {
      .document-preview-header {
        min-height: 3rem;
        height: 3rem;
      }
      .document-preview-file-icon {
        width: 2rem;
        height: 2rem;
      }
      .document-preview-meta {
        display: none;
      }
    }
  `],
})
export class DocumentPreviewModalComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input({ required: true }) item!: DriveItem;
  @Output() closed = new EventEmitter<void>();

  @ViewChild('dialog') dialog?: ElementRef<HTMLElement>;
  @ViewChild('closeButton') closeButton?: ElementRef<HTMLButtonElement>;
  // Read by template name: naming the class here would load Excel for every file.
  @ViewChild('excelViewer') excelViewer?: { handleEscape(): boolean };

  private readonly drive = inject(PublicDriveService);
  private readonly sanitizer = inject(DomSanitizer);

  kind = signal<DocumentPreviewKind>('drive');
  previewBlob = signal<Blob | null>(null);
  objectUrl = signal('');
  previewText = signal('');
  loading = signal(true);
  error = signal<string | null>(null);
  mobileMenuOpen = signal(false);
  fullscreen = signal(false);
  source = signal<DocumentViewerSource>('lims');
  googleUrl = signal<SafeResourceUrl | null>(null);
  /** Why LIMS handed the file over to Google; empty when the user chose it. */
  fallbackNotice = signal('');
  downloadPercent = signal<number | null>(null);
  canSwitchViewer = computed(() => !needsGoogleViewer(this.kind()));
  switchViewerLabel = computed(() => this.source() === 'google' ? 'Xem bằng LIMS' : 'Xem bằng Google');
  loadingLabel = computed(() => {
    if (this.source() === 'google') return 'Đang mở bằng Google...';
    if (this.kind() === 'pdf') return 'Đang chuẩn bị PDF...';
    if (this.kind() === 'excel') return 'Đang đọc workbook...';
    return 'Đang tải bản xem trước...';
  });
  typeLabel = computed(() => documentTypeLabel(this.item, this.kind()));
  fileIcon = computed(() => {
    const icons: Record<DocumentPreviewKind, string> = {
      pdf: 'fa-file-pdf',
      excel: 'fa-file-excel',
      image: 'fa-file-image',
      video: 'fa-file-video',
      audio: 'fa-file-audio',
      text: 'fa-file-lines',
      drive: 'fa-file',
    };
    return icons[this.kind()];
  });

  private abortController?: AbortController;
  private previousFocus?: HTMLElement | null;
  private previousBodyOverflow = '';

  ngOnInit(): void {
    const kind = detectDocumentKind(this.item);
    this.kind.set(kind);
    this.source.set(needsGoogleViewer(kind) ? 'google' : this.preferredSource());
    this.previousFocus = document.activeElement as HTMLElement | null;
    this.previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    void this.loadPreview();
  }

  ngAfterViewInit(): void {
    setTimeout(() => this.dialog?.nativeElement.focus());
  }

  ngOnDestroy(): void {
    this.abortController?.abort();
    this.releaseObjectUrl();
    document.body.style.overflow = this.previousBodyOverflow;
    if (document.fullscreenElement === this.dialog?.nativeElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setTimeout(() => this.previousFocus?.focus());
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    this.fullscreen.set(document.fullscreenElement === this.dialog?.nativeElement);
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      // Univer's find dialog is rendered outside this component's preview
      // section. Let the top-most external dialog consume Escape first;
      // otherwise the preview modal would close together with the search UI.
      if (event.defaultPrevented || this.isEscapeOwnedByExternalDialog(event)) return;
      if (this.kind() === 'excel' && this.excelViewer?.handleEscape()) {
        event.preventDefault();
        return;
      }
      if (this.mobileMenuOpen()) {
        this.mobileMenuOpen.set(false);
      } else if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else {
        this.requestClose();
      }
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p' && this.kind() === 'pdf') {
      event.preventDefault();
      this.printDocument();
      return;
    }

    if (event.key !== 'Tab') return;
    const container = this.dialog?.nativeElement;
    if (!container) return;
    const focusable = Array.from(container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), video[controls], audio[controls], [tabindex]:not([tabindex="-1"])'
    )).filter(element => !element.hasAttribute('hidden') && element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  private isEscapeOwnedByExternalDialog(event: KeyboardEvent): boolean {
    const target = event.target;
    const preview = this.dialog?.nativeElement;
    if (!(target instanceof Element) || !preview || preview.contains(target)) return false;

    const owner = target.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]');
    if (!owner || owner === preview) return false;
    return owner.getAttribute('aria-hidden') !== 'true' && owner.getAttribute('data-state') !== 'closed';
  }

  requestClose(): void {
    this.closed.emit();
  }

  closeMenus(): void {
    this.mobileMenuOpen.set(false);
  }

  toggleMobileMenu(event: Event): void {
    event.stopPropagation();
    this.mobileMenuOpen.update(value => !value);
  }

  retry(): void {
    this.source.set(needsGoogleViewer(this.kind()) ? 'google' : 'lims');
    void this.loadPreview();
  }

  /** The user's choice is remembered for files of the same kind. */
  switchViewer(): void {
    this.mobileMenuOpen.set(false);
    this.source.update(source => source === 'google' ? 'lims' : 'google');
    try {
      localStorage.setItem(VIEWER_PREFERENCE_KEY + this.kind(), this.source());
    } catch {
      // The choice still applies to this file.
    }
    void this.loadPreview();
  }

  showWithGoogle(reason = ''): void {
    this.source.set('google');
    void this.loadPreview();
    this.fallbackNotice.set(reason);
  }

  onViewerReady(): void {
    this.loading.set(false);
  }

  /** Google can show most files LIMS cannot, unless the network itself is down. */
  onViewerError(message: string): void {
    const reason = message || 'Không thể hiển thị tài liệu.';
    if (navigator.onLine && this.source() === 'lims') {
      this.showWithGoogle(reason);
      return;
    }
    this.loading.set(false);
    this.error.set(reason);
  }

  openOriginal(): void {
    const link = this.item.webViewLink || `https://drive.google.com/file/d/${this.item.id}/view`;
    openInNewTab(link);
    this.mobileMenuOpen.set(false);
  }

  downloadOriginal(): void {
    const blob = this.previewBlob();
    if (blob) {
      const url = this.objectUrl() || URL.createObjectURL(blob);
      const temporary = !this.objectUrl();
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = this.exportFileName();
      anchor.click();
      if (temporary) setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else if (this.item.webContentLink) {
      openInNewTab(this.item.webContentLink);
    } else {
      this.openOriginal();
    }
    this.mobileMenuOpen.set(false);
  }

  printDocument(): void {
    if (this.loading() || this.error()) return;
    const url = this.objectUrl();
    if (url) openInNewTab(url);
    else this.openOriginal();
    this.mobileMenuOpen.set(false);
  }

  async toggleFullscreen(): Promise<void> {
    const container = this.dialog?.nativeElement;
    if (!container) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await container.requestFullscreen();
    } catch {
      // Fullscreen may be blocked by managed mobile browsers.
    }
    this.mobileMenuOpen.set(false);
  }

  formatSize(bytes?: string): string {
    return formatDocumentSize(bytes);
  }

  formatDate(value?: string): string {
    if (!value) return 'Không rõ ngày cập nhật';
    return new Date(value).toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private async loadPreview(): Promise<void> {
    this.abortController?.abort();
    this.releaseObjectUrl();
    const controller = new AbortController();
    this.abortController = controller;
    this.previewBlob.set(null);
    this.previewText.set('');
    this.googleUrl.set(null);
    this.fallbackNotice.set('');
    this.downloadPercent.set(null);
    this.loading.set(true);
    this.error.set(null);

    if (this.source() === 'google') {
      const url = googlePreviewUrl(this.item.id);
      if (url) {
        this.googleUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
      } else {
        this.loading.set(false);
        this.error.set('Mã tệp Google Drive không hợp lệ.');
      }
      return;
    }

    try {
      const kind = this.kind();
      const total = Number(this.item.size) || 0;
      const content = await this.drive.readFile(this.item, {
        signal: controller.signal,
        onProgress: total >= SHOW_PROGRESS_FROM_BYTES
          ? received => this.downloadPercent.set(Math.min(100, Math.floor(received / total * 100)))
          : undefined,
      });
      if (controller.signal.aborted) return;
      this.downloadPercent.set(null);
      // Printing opens this blob as a page of LIMS, so its type must be PDF even
      // if Drive reports something else for a file named .pdf.
      const blob = kind === 'pdf' ? content.slice(0, content.size, 'application/pdf') : content;
      const text = kind === 'text' ? await blob.text() : '';
      if (controller.signal.aborted) return;
      this.objectUrl.set(URL.createObjectURL(blob));
      this.previewText.set(text);
      this.previewBlob.set(blob);
      if (kind === 'text') this.loading.set(false);
    } catch (error) {
      if (controller.signal.aborted) return;
      this.downloadPercent.set(null);
      // Google answered but refused the direct download; its own viewer may still open it.
      if (error instanceof PublicDriveError && error.status !== 404) {
        this.onViewerError(error.message);
        return;
      }
      this.loading.set(false);
      this.error.set(error instanceof PublicDriveError
        ? error.message
        : 'Không thể tải tệp từ Google Drive. Hãy kiểm tra kết nối mạng rồi thử lại.');
    }
  }

  private preferredSource(): DocumentViewerSource {
    try {
      return localStorage.getItem(VIEWER_PREFERENCE_KEY + this.kind()) === 'google' ? 'google' : 'lims';
    } catch {
      return 'lims';
    }
  }

  private exportFileName(): string {
    return getExportFileName(this.item);
  }

  private releaseObjectUrl(): void {
    const url = this.objectUrl();
    if (url) URL.revokeObjectURL(url);
    this.objectUrl.set('');
  }
}
