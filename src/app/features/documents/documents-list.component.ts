import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, input, output, viewChild } from '@angular/core';
import { SkeletonComponent } from '../../shared/components/skeleton/skeleton.component';
import { DriveItem, isDriveFolder } from './document-viewer.models';
import { documentIcon, formatDocumentDate, formatDocumentSize } from './document-viewer.utils';
import { DocumentsBrowserStore } from './documents-browser.store';
import { FolderDownloadStore } from './folder-download.store';

/** Touch-friendly views that need no grid library: phone rows and thumbnail cards. */
@Component({
  selector: 'app-documents-list',
  standalone: true,
  imports: [SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (layout() === 'rows') {
      <div #scroller class="max-h-[calc(100dvh-13rem)] md:max-h-none h-auto md:h-full overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700/50" (scroll)="onScroll()">
        @if (store.showSkeleton()) {
          @for (row of [1, 2, 3, 4, 5]; track row) {
            <div class="p-4 flex items-center gap-3">
              <app-skeleton shape="rect" width="40px" height="40px" class="shrink-0"></app-skeleton>
              <div class="flex-1 space-y-2">
                <app-skeleton width="66%" height="16px"></app-skeleton>
                <app-skeleton width="33%" height="12px"></app-skeleton>
              </div>
            </div>
          }
        } @else {
          @for (item of items(); track item.id) {
            <div class="flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors cursor-pointer active:bg-slate-100 dark:active:bg-slate-700"
                 [class.p-3]="!compact()" [class.p-2]="compact()"
                 (click)="opened.emit(item)">
              <div class="rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0"
                   [class.w-10]="!compact()" [class.h-10]="!compact()"
                   [class.w-8]="compact()" [class.h-8]="compact()">
                <i class="fa-solid {{ icon(item) }}" [class.text-lg]="!compact()" [class.text-sm]="compact()" aria-hidden="true"></i>
              </div>
              <div class="flex-1 min-w-0">
                <div class="font-medium text-slate-800 dark:text-slate-200 text-sm line-clamp-2 leading-snug">{{ item.name }}</div>
                <div class="text-[11px] text-slate-400 dark:text-slate-500 mt-1 flex items-center gap-1.5">
                  <span>{{ size(item) }}</span>
                  @if (item.modifiedTime) {
                    <span>•</span>
                    <span>{{ date(item) }}</span>
                  }
                </div>
              </div>
              <div class="shrink-0 flex items-center gap-1 text-slate-400 dark:text-slate-600 pr-1">
                @if (canDownload(item)) {
                  <button type="button" (click)="download(item, $event)" [disabled]="downloadDisabled(item)"
                          class="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-fuchsia-50 hover:text-fuchsia-600 dark:hover:bg-fuchsia-900/30 disabled:opacity-40"
                          [title]="downloadTitle(item)" [attr.aria-label]="downloadTitle(item) + ': ' + item.name">
                    <i class="fa-solid text-xs" [class.fa-file-zipper]="isFolder(item)" [class.fa-download]="!isFolder(item)" aria-hidden="true"></i>
                  </button>
                }
                @if (isFolder(item)) {
                  <i class="fa-solid fa-chevron-right text-xs" aria-hidden="true"></i>
                }
              </div>
            </div>
          }
        }
      </div>
    } @else {
      <div #scroller class="max-h-[calc(100dvh-13rem)] md:max-h-none md:h-full overflow-y-auto" (scroll)="onScroll()" [class.p-4]="!compact()" [class.p-2]="compact()">
        @if (store.showSkeleton()) {
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            @for (card of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; track card) {
              <div class="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 flex flex-col">
                <div class="flex-1 flex flex-col items-center justify-center py-4">
                  <app-skeleton shape="rect" width="64px" height="64px"></app-skeleton>
                </div>
                <div class="mt-2 border-t border-slate-100 dark:border-slate-700/50 pt-3 space-y-2">
                  <app-skeleton width="75%" height="16px" class="mx-auto block"></app-skeleton>
                  <div class="flex justify-between items-center mt-2">
                    <app-skeleton width="48px" height="12px"></app-skeleton>
                    <app-skeleton width="32px" height="12px"></app-skeleton>
                  </div>
                </div>
              </div>
            }
          </div>
        } @else {
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 animate-fade-in" [class.gap-4]="!compact()" [class.gap-2]="compact()">
            @for (item of items(); track item.id) {
              <div class="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl flex flex-col hover:border-fuchsia-300 dark:hover:border-fuchsia-700 hover:shadow-md transition-all cursor-pointer group"
                   [class.p-4]="!compact()" [class.p-2.5]="compact()"
                   (click)="opened.emit(item)">
                <div class="flex-1 flex flex-col items-center justify-center py-4 relative min-h-[96px]">
                  @if (item.thumbnailLink && !isFolder(item)) {
                    <img [src]="item.thumbnailLink" loading="lazy" decoding="async" (error)="onThumbnailError($event)" alt=""
                         class="w-16 h-16 rounded shadow-sm border border-slate-200 dark:border-slate-700 object-cover group-hover:scale-110 transition-transform">
                  } @else {
                    <i class="fa-solid {{ icon(item) }} text-5xl group-hover:scale-110 transition-transform" aria-hidden="true"></i>
                  }
                  @if (canDownload(item)) {
                    <button type="button" (click)="download(item, $event)" [disabled]="downloadDisabled(item)"
                            class="flex absolute top-0 right-0 w-10 h-10 sm:w-9 sm:h-9 rounded-full bg-white/90 dark:bg-slate-700/90 shadow-sm text-slate-500 hover:bg-fuchsia-500 hover:text-white transition-colors items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus-visible:opacity-100 disabled:opacity-40"
                            [title]="downloadTitle(item)" [attr.aria-label]="downloadTitle(item) + ': ' + item.name">
                      <i class="fa-solid text-xs" [class.fa-file-zipper]="isFolder(item)" [class.fa-download]="!isFolder(item)" aria-hidden="true"></i>
                    </button>
                  }
                </div>
                <div class="mt-2 border-t border-slate-100 dark:border-slate-700/50 pt-3">
                  <div class="font-medium text-slate-800 dark:text-slate-200 text-sm line-clamp-2 text-center group-hover:text-fuchsia-600 dark:group-hover:text-fuchsia-400 transition-colors"
                       [class.text-fuchsia-600]="store.sortCol() === 'name'" [class.dark:text-fuchsia-400]="store.sortCol() === 'name'"
                       [title]="item.name">{{ item.name }}</div>
                  <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 mt-2">
                    <span class="text-[11px] text-slate-400"
                          [class.text-fuchsia-500]="store.sortCol() === 'modifiedTime'" [class.dark:text-fuchsia-400]="store.sortCol() === 'modifiedTime'">{{ date(item) }}</span>
                    <span class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 sm:text-right"
                          [class.text-fuchsia-500]="store.sortCol() === 'size'" [class.dark:text-fuchsia-400]="store.sortCol() === 'size'">{{ size(item) }}</span>
                  </div>
                </div>
              </div>
            }
          </div>
        }
      </div>
    }
  `,
  styles: [`
    :host { display: block; min-height: 0; }
    div::-webkit-scrollbar { height: 6px; width: 6px; }
    div::-webkit-scrollbar-track { background: transparent; }
    div::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 3px; }
    :host-context(.dark) div::-webkit-scrollbar-thumb { background: #475569; }
  `],
})
export class DocumentsListComponent {
  readonly store = inject(DocumentsBrowserStore);
  private readonly folderDownload = inject(FolderDownloadStore);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  readonly items = input.required<DriveItem[]>();
  readonly layout = input.required<'rows' | 'cards'>();
  readonly opened = output<DriveItem>();
  readonly downloadRequested = output<DriveItem>();

  readonly isFolder = isDriveFolder;
  readonly icon = documentIcon;

  constructor() {
    effect(() => {
      const { top } = this.store.scrollTarget();
      const element = this.scroller()?.nativeElement;
      if (element) setTimeout(() => { element.scrollTop = top; });
    });
  }

  compact(): boolean {
    return this.store.density() === 'compact';
  }

  size(item: DriveItem): string {
    return formatDocumentSize(item.size, isDriveFolder(item));
  }

  date(item: DriveItem): string {
    return formatDocumentDate(item.modifiedTime, true);
  }

  canDownload(item: DriveItem): boolean {
    return isDriveFolder(item) || !!item.webContentLink;
  }

  downloadDisabled(item: DriveItem): boolean {
    return isDriveFolder(item) && this.folderDownload.active();
  }

  downloadTitle(item: DriveItem): string {
    return isDriveFolder(item) ? 'Tải thư mục thành ZIP' : 'Tải xuống';
  }

  download(item: DriveItem, event: Event): void {
    event.stopPropagation();
    this.downloadRequested.emit(item);
  }

  onScroll(): void {
    const element = this.scroller()?.nativeElement;
    if (element && !this.store.showSkeleton()) this.store.rememberScroll(element.scrollTop);
  }

  onThumbnailError(event: Event): void {
    (event.currentTarget as HTMLImageElement).hidden = true;
  }
}
