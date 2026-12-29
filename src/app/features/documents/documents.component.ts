import { Component, ElementRef, OnDestroy, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { GoogleDriveService } from '../../core/services/google-drive.service';
import { openInNewTab } from '../../shared/utils/browser-navigation';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import {
  AppButtonComponent,
  AppEmptyStateComponent,
  AppPageHeaderComponent,
  AppToolbarComponent,
} from '../../shared/components/ui';
import { DocumentPreviewModalComponent } from './document-preview-modal.component';
import { DriveItem, isDriveFolder } from './document-viewer.models';
import { DocumentsBrowserStore } from './documents-browser.store';
import { DocumentsListComponent } from './documents-list.component';
import { DocumentsTableComponent } from './documents-table.component';
import { FolderDownloadStore } from './folder-download.store';

const SEARCH_DELAY_MS = 300;

/**
 * Sample delivery slips. The folder is public on Google Drive, so this page and
 * everything it opens reads Google directly and never Firestore.
 */
@Component({
  selector: 'app-documents',
  standalone: true,
  imports: [
    FormsModule,
    SkeletonComponent,
    AppButtonComponent,
    AppEmptyStateComponent,
    AppPageHeaderComponent,
    AppToolbarComponent,
    DocumentPreviewModalComponent,
    DocumentsListComponent,
    DocumentsTableComponent,
  ],
  providers: [DocumentsBrowserStore, FolderDownloadStore],
  host: {
    '[class.document-preview-active]': 'store.previewItem() !== null'
  },
  template: `
    <div class="documents-page-enter min-h-full md:h-full md:min-h-0 w-full flex flex-col p-4 md:p-6 relative md:overflow-hidden">
      
      <app-page-header
        class="mb-4 block shrink-0"
        title="Phiếu giao nhận mẫu"
        subtitle="Quản lý tài liệu giao nhận mẫu phòng thí nghiệm."
        icon="fa-folder-open">
        <div pageHeaderActions class="flex items-center gap-1.5">
          <!-- View Toggle -->
          <div class="hidden sm:inline-flex items-center soft-ui-segmented" role="group" aria-label="Chế độ hiển thị">
            <button type="button"
                    (click)="store.setViewMode('list')"
                    class="soft-ui-segmented__item flex items-center justify-center"
                    [class.soft-ui-segmented__item--active]="store.viewMode() === 'list'"
                    [attr.aria-pressed]="store.viewMode() === 'list'"
                    title="Chế độ danh sách" aria-label="Chế độ danh sách">
              <i class="fa-solid fa-list"></i>
            </button>
            <button type="button"
                    (click)="store.setViewMode('grid')"
                    class="soft-ui-segmented__item flex items-center justify-center"
                    [class.soft-ui-segmented__item--active]="store.viewMode() === 'grid'"
                    [attr.aria-pressed]="store.viewMode() === 'grid'"
                    title="Chế độ lưới" aria-label="Chế độ lưới">
              <i class="fa-solid fa-border-all"></i>
            </button>
          </div>

          <button (click)="store.toggleDensity()"
                  class="hidden md:flex w-9 h-9 items-center justify-center bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 rounded-lg hover:text-fuchsia-600 dark:hover:text-fuchsia-300 transition-colors"
                  [title]="store.density() === 'compact' ? 'Chuyển sang hiển thị thoáng' : 'Chuyển sang hiển thị gọn'"
                  [attr.aria-label]="store.density() === 'compact' ? 'Chuyển sang hiển thị thoáng' : 'Chuyển sang hiển thị gọn'">
            <i class="fa-solid" [class.fa-compress]="store.density() === 'compact'" [class.fa-arrows-up-down]="store.density() !== 'compact'"></i>
          </button>

          <!-- Refresh Button -->
          <button (click)="store.refresh()" 
                  [disabled]="!store.isOnline()"
                  class="w-9 h-9 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Làm mới dữ liệu" aria-label="Làm mới dữ liệu">
            <i class="fa-solid fa-rotate-right" [class.fa-spin]="store.loading() && store.isOnline()"></i>
          </button>
        </div>
      </app-page-header>

      <!-- Breadcrumbs -->
      <nav class="mb-2 min-h-9 flex items-center text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 px-2.5 py-1.5 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 overflow-x-auto scrollbar-none shrink-0"
           aria-label="Đường dẫn thư mục">
        @for (bcItem of collapsedFolderStack(); track bcItem.item.id || bcItem.originalIndex; let i = $index; let last = $last) {
          @if (bcItem.isEllipsis) {
            <div class="flex items-center text-slate-400 cursor-default select-none px-1">
              <span>...</span>
            </div>
          } @else {
            <button class="flex items-center cursor-pointer hover:text-fuchsia-600 dark:hover:text-fuchsia-400 transition-colors whitespace-nowrap max-w-[180px] md:max-w-[320px]"
                 [class.text-fuchsia-600]="last"
                 [class.dark:text-fuchsia-400]="last"
                 (click)="store.goToBreadcrumb(bcItem.originalIndex)"
                 [title]="bcItem.item.name">
              @if (bcItem.originalIndex === 0) {
                <i class="fa-solid fa-home mr-1.5"></i>
              }
              <span class="truncate">{{ bcItem.item.name }}</span>
            </button>
          }
          @if (!last) {
            <i class="fa-solid fa-chevron-right mx-2 text-slate-400 text-xs shrink-0"></i>
          }
        }
      </nav>

      <!-- Content Area -->
      <div class="flex-1 md:min-h-0 bg-white dark:bg-slate-800 rounded-xl shadow-soft-xl border border-slate-200 dark:border-slate-700 flex flex-col relative md:overflow-hidden">
        @if (store.loading() && store.files().length > 0) {
          <div class="absolute top-0 inset-x-0 h-0.5 bg-fuchsia-100 dark:bg-fuchsia-950 z-30 overflow-hidden">
            <div class="h-full w-1/3 bg-fuchsia-500 animate-[loading-bar_1.2s_ease-in-out_infinite]"></div>
          </div>
        }
        
        <!-- Toolbar: Search & Filter -->
        <app-toolbar>
          <div toolbarSearch class="relative max-w-md flex-1">
            <div class="relative flex-1">
              <i class="fa-solid fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"></i>
              <input #searchBox
                     type="text" 
                     [ngModel]="searchInput()" 
                     (ngModelChange)="onSearchChange($event)"
                     [placeholder]="isMobile() ? 'Tìm tài liệu...' : 'Tìm tài liệu trong thư mục hiện tại...'" 
                     class="w-full h-10 sm:h-9 pl-9 pr-10 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-sm focus:ring-2 focus:ring-fuchsia-500/40 dark:text-white transition-shadow">
              @if (searchInput()) {
                <button type="button"
                        aria-label="Xóa tìm kiếm"
                        (click)="clearSearch()"
                        class="absolute right-1.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 flex items-center justify-center rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                  <i class="fa-solid fa-xmark"></i>
                </button>
              }
            </div>
          </div>
          <div toolbarActions class="flex items-center gap-2 shrink-0">
            <span class="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 font-semibold bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 rounded-full">{{ store.displayFiles().length }} mục</span>
            @if (folderDownload.active()) {
              <button type="button" (click)="folderDownload.cancel()" class="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300" title="Hủy tải thư mục">Hủy tải</button>
            } @else {
              <button type="button" (click)="downloadCurrentFolder()" [disabled]="!store.isOnline() || store.loading()" class="h-9 px-2.5 rounded-lg border border-fuchsia-200 dark:border-fuchsia-800 text-xs font-semibold text-fuchsia-700 dark:text-fuchsia-300 hover:bg-fuchsia-50 dark:hover:bg-fuchsia-900/30 disabled:opacity-50 disabled:cursor-not-allowed" title="Tải thư mục hiện tại thành tệp ZIP" aria-label="Tải thư mục hiện tại thành ZIP">
                <i class="fa-solid fa-file-zipper mr-1" aria-hidden="true"></i><span class="hidden sm:inline">Tải thư mục này</span><span class="sm:hidden">Tải ZIP</span>
              </button>
            }
          </div>
        </app-toolbar>

        @if (folderDownload.status()) {
          <div class="mx-2.5 mt-2 px-3 py-2 rounded-lg text-xs flex items-center gap-2 shrink-0" [class.bg-red-50]="folderDownload.failed()" [class.text-red-700]="folderDownload.failed()" [class.bg-fuchsia-50]="!folderDownload.failed()" [class.text-fuchsia-700]="!folderDownload.failed()" role="status" aria-live="polite">
            <i class="fa-solid" [class.fa-triangle-exclamation]="folderDownload.failed()" [class.fa-spinner]="folderDownload.active() && !folderDownload.failed()" [class.fa-spin]="folderDownload.active() && !folderDownload.failed()" [class.fa-circle-check]="!folderDownload.active() && !folderDownload.failed()" aria-hidden="true"></i>
            <span>{{ folderDownload.status() }}</span>
          </div>
        }

        @if (store.previewNotice()) {
          <div class="mx-2.5 mt-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-300 flex flex-wrap items-center gap-2 shrink-0" role="status" aria-live="polite">
            <i class="fa-solid fa-circle-info shrink-0" aria-hidden="true"></i>
            <span class="flex-1 min-w-0">{{ store.previewNotice() }}</span>
            @if (store.searchTerm()) {
              <button type="button" (click)="clearSearch()" class="font-bold hover:underline shrink-0">Hiện tất cả tệp</button>
            }
            <button type="button" (click)="store.previewNotice.set(null)" class="font-bold hover:underline shrink-0">Đóng</button>
          </div>
        }

        @if (!store.isOnline()) {
          <!-- Offline State -->
          <div class="flex flex-1 items-center justify-center animate-fade-in">
            <app-empty-state
              icon="fa-plug-circle-xmark"
              title="Không có kết nối mạng"
              message="Vui lòng kiểm tra lại kết nối Internet để duyệt và tải tài liệu từ Google Drive.">
            </app-empty-state>
          </div>
        } @else {
          <!-- Error State -->
          @if (store.folderError() && store.files().length === 0) {
            <div class="flex flex-1 items-center justify-center animate-fade-in">
              <app-empty-state icon="fa-triangle-exclamation" title="Lỗi tải dữ liệu" [message]="store.folderError() || ''">
                <app-button emptyStateActions variant="secondary" size="sm" (click)="store.refresh()">Thử lại</app-button>
              </app-empty-state>
            </div>
          }

          @if (store.folderError() && store.files().length > 0) {
            <div class="mx-2.5 mt-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2 shrink-0">
              <i class="fa-solid fa-triangle-exclamation"></i>
              <span class="flex-1 truncate" [title]="store.folderError() || ''">Không thể cập nhật. Đang hiển thị dữ liệu gần nhất.</span>
              <button (click)="store.refresh()" class="font-bold hover:underline">Thử lại</button>
            </div>
          }

          <!-- Empty State (No loading, no files) -->
          @if (!store.loading() && !store.folderError() && store.files().length === 0) {
            <div class="flex flex-1 items-center justify-center animate-fade-in">
              <app-empty-state
                icon="fa-folder-open"
                title="Thư mục trống"
                message="Không có tài liệu nào trong thư mục này.">
              </app-empty-state>
            </div>
          }

          <!-- Search Empty State -->
          @if (!store.loading() && !store.folderError() && store.files().length > 0 && store.displayFiles().length === 0) {
            <div class="flex flex-1 items-center justify-center animate-fade-in">
              <app-empty-state
                icon="fa-magnifying-glass"
                title="Không tìm thấy kết quả"
                message="Thử tìm với từ khóa khác xem sao.">
              </app-empty-state>
            </div>
          }

          @if (showItems()) {
            <div class="flex-1 min-h-0">
              @if (store.viewMode() === 'grid') {
                <app-documents-list class="h-full" layout="cards" [items]="store.displayFiles()" (opened)="open($event)" (downloadRequested)="download($event)"></app-documents-list>
              } @else if (isMobile()) {
                <app-documents-list class="h-full" layout="rows" [items]="store.displayFiles()" (opened)="open($event)" (downloadRequested)="download($event)"></app-documents-list>
              } @else {
                @defer (on immediate) {
                  <app-documents-table [items]="store.displayFiles()" (opened)="open($event)" (downloadRequested)="download($event)" (searchRequested)="focusSearch()"></app-documents-table>
                } @placeholder {
                  <div class="p-4 space-y-4" aria-hidden="true">
                    @for (row of [1, 2, 3, 4, 5, 6]; track row) {
                      <app-skeleton width="100%" height="18px" class="block"></app-skeleton>
                    }
                  </div>
                } @error {
                  <app-documents-list class="h-full" layout="rows" [items]="store.displayFiles()" (opened)="open($event)" (downloadRequested)="download($event)"></app-documents-list>
                }
              }
            </div>
          }
        }
      </div>

    </div>

    @defer (when store.previewItem() !== null) {
      @if (store.previewItem(); as item) {
        <app-document-preview-modal [item]="item" (closed)="store.previewItem.set(null)"></app-document-preview-modal>
      }
    } @loading (after 100ms; minimum 200ms) {
      <div class="absolute inset-0 z-[100] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm animate-fade-in" role="status" aria-live="polite">
        <div class="flex items-center gap-3 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-700 shadow-xl dark:bg-slate-900 dark:text-slate-200">
          <i class="fa-solid fa-circle-notch fa-spin text-fuchsia-600" aria-hidden="true"></i>
          <span>Đang mở xem trước...</span>
        </div>
      </div>
    } @error {
      <div class="absolute inset-0 z-[100] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm animate-fade-in" role="alert">
        <div class="flex items-center gap-3 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-red-700 shadow-xl dark:bg-slate-900 dark:text-red-300">
          <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
          <span>Không thể mở xem trước tài liệu.</span>
        </div>
      </div>
    }
  `,
  styles: [`
    :host {
      display: block;
      height: 100%;
      min-height: 0;
    }
    :host(.document-preview-active) {
      position: relative;
      z-index: 200;
    }
    .scrollbar-none::-webkit-scrollbar {
      display: none;
    }
    .scrollbar-none {
      -ms-overflow-style: none;
      scrollbar-width: none;
    }
    @keyframes loading-bar {
      0% { transform: translateX(-120%); }
      100% { transform: translateX(420%); }
    }
    /* Keep the route host free of transform so preview dialogs remain fixed
       to the viewport while the page enters. */
    .documents-page-enter {
      animation: documents-page-enter 180ms ease-out;
    }
    @keyframes documents-page-enter {
      from { opacity: 0; }
      to { opacity: 1; }
    }
  `]
})
export class DocumentsComponent implements OnInit, OnDestroy {
  readonly store = inject(DocumentsBrowserStore);
  readonly folderDownload = inject(FolderDownloadStore);
  private readonly session = inject(GoogleDriveService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');

  /** What is typed; the store gets it once typing pauses. */
  readonly searchInput = signal('');
  private readonly phoneWidth = window.matchMedia('(max-width: 639.98px)');
  readonly isMobile = signal(this.phoneWidth.matches);

  readonly showItems = computed(() =>
    this.store.showSkeleton() || this.store.displayFiles().length > 0
  );

  readonly collapsedFolderStack = computed(() => {
    const stack = this.store.folderStack().map((item, index) => ({ item, originalIndex: index, isEllipsis: false }));
    if (stack.length <= 3) return stack;
    return [stack[0], { item: { id: '', name: '...' }, originalIndex: -1, isEllipsis: true }, ...stack.slice(-2)];
  });

  private accessGeneration = this.session.accessGeneration();
  private queryParamsSub?: Subscription;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private readonly onOnline = () => this.store.goOnline();
  private readonly onOffline = () => {
    this.store.goOffline();
    this.folderDownload.cancel();
  };
  private readonly onWidthChange = (event: MediaQueryListEvent) => this.isMobile.set(event.matches);

  constructor() {
    effect(() => {
      const current = this.session.accessGeneration();
      if (current === this.accessGeneration) return;
      this.accessGeneration = current;
      this.folderDownload.cancel();
      this.store.reset();
    });
    // Opening another folder clears the search in the store; follow it here,
    // also when the user was still typing.
    effect(() => {
      this.store.currentFolderId();
      const term = this.store.searchTerm();
      clearTimeout(this.searchTimer);
      this.searchInput.set(term);
    });
  }

  ngOnInit(): void {
    this.store.restoreSession();
    this.applyLauncherLink(this.route?.snapshot?.queryParamMap ?? null, true);

    let isInitial = true;
    this.queryParamsSub = this.route?.queryParamMap.subscribe(params => {
      if (!isInitial) this.applyLauncherLink(params, false);
      isInitial = false;
    });
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
    this.phoneWidth.addEventListener('change', this.onWidthChange);
  }

  ngOnDestroy(): void {
    this.queryParamsSub?.unsubscribe();
    clearTimeout(this.searchTimer);
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.onOffline);
    this.phoneWidth.removeEventListener('change', this.onWidthChange);
    this.folderDownload.cancel();
    this.store.destroy();
  }

  open(item: DriveItem): void {
    if (isDriveFolder(item)) this.store.openFolder(item);
    else if (this.store.isOnline()) this.store.previewItem.set(item);
  }

  download(item: Pick<DriveItem, 'id' | 'name' | 'mimeType' | 'webContentLink'>): void {
    if (!this.store.isOnline()) return;
    if (isDriveFolder(item)) void this.folderDownload.start(item);
    else if (item.webContentLink) openInNewTab(item.webContentLink);
  }

  downloadCurrentFolder(): void {
    if (this.store.isOnline()) void this.folderDownload.start(this.store.folderStack().at(-1)!);
  }

  onSearchChange(value: string): void {
    this.searchInput.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.store.searchTerm.set(value), SEARCH_DELAY_MS);
  }

  clearSearch(): void {
    clearTimeout(this.searchTimer);
    this.store.previewNotice.set(null);
    this.searchInput.set('');
    this.store.searchTerm.set('');
    this.searchBox()?.nativeElement.focus();
  }

  focusSearch(): void {
    const box = this.searchBox()?.nativeElement;
    box?.focus();
    box?.select();
  }

  private applyLauncherLink(params: ParamMap | null, isInitial: boolean): void {
    const link = params ? this.store.applyLauncherParams(params) : null;
    if (link?.matched) {
      void this.router?.navigate([], {
        relativeTo: this.route ?? undefined,
        queryParams: { folderId: null, folderName: null, folderPath: null, q: null, previewFileId: null },
        queryParamsHandling: 'merge',
        replaceUrl: true
      });
    }
    if (isInitial || link?.folderChanged) {
      void this.store.load({ keepSearch: !!link?.query, previewFileId: link?.previewFileId });
    } else if (link?.previewFileId) {
      this.store.requestPreview(link.previewFileId);
    }
  }
}
