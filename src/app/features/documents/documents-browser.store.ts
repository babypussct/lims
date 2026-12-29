import { Injectable, computed, inject, signal } from '@angular/core';
import type { ParamMap } from '@angular/router';
import {
  DOCUMENTS_ROOT_FOLDER_ID,
  DOCUMENTS_ROOT_FOLDER_NAME,
  DocumentBreadcrumb,
  DriveItem,
  isDriveFolder,
  isValidDriveFolderId,
  isValidDriveItemId,
} from './document-viewer.models';
import { parseDocumentsFolderPath, removeDiacritics, resolvePendingPdfPreview } from './document-viewer.utils';
import { PublicDriveService } from './public-drive.service';

export type SortColumn = 'name' | 'modifiedTime' | 'size';
export type SortDirection = 'asc' | 'desc';
export type ViewMode = 'list' | 'grid';
export type DensityMode = 'comfortable' | 'compact';

const NAVIGATION_STATE_KEY = '__documents_navigation_state';
const SCROLL_POSITIONS_KEY = '__documents_scroll_positions';
const VIEW_MODE_KEY = 'documents_view_mode';
const DENSITY_KEY = 'documents_density';
const SORT_COLUMN_KEY = 'documents_sort_column';
const SORT_DIRECTION_KEY = 'documents_sort_direction';
const SCROLL_SAVE_DELAY_MS = 200;
const OFFLINE_PREVIEW_NOTICE = 'Không thể mở xem trước PDF khi đang ngoại tuyến.';

function readStoredOption<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T | null;
    return value && allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function storePreference(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Preferences are non-critical when storage is unavailable.
  }
}

function rootPath(): DocumentBreadcrumb[] {
  return [{ id: DOCUMENTS_ROOT_FOLDER_ID, name: DOCUMENTS_ROOT_FOLDER_NAME }];
}

/** Which folder is open, what it holds and how it is shown. Provided per page. */
@Injectable()
export class DocumentsBrowserStore {
  private readonly drive = inject(PublicDriveService);

  readonly files = signal<DriveItem[]>([]);
  readonly loading = signal(true);
  readonly folderError = signal<string | null>(null);
  readonly previewNotice = signal<string | null>(null);
  readonly previewItem = signal<DriveItem | null>(null);
  readonly isOnline = signal(navigator.onLine);
  readonly folderStack = signal<DocumentBreadcrumb[]>(rootPath());
  readonly currentFolderId = computed(() => this.folderStack().at(-1)!.id);

  readonly viewMode = signal<ViewMode>(readStoredOption(VIEW_MODE_KEY, ['list', 'grid'] as const, 'list'));
  readonly density = signal<DensityMode>(readStoredOption(DENSITY_KEY, ['comfortable', 'compact'] as const, 'compact'));
  readonly sortCol = signal<SortColumn>(readStoredOption(SORT_COLUMN_KEY, ['name', 'modifiedTime', 'size'] as const, 'modifiedTime'));
  readonly sortDir = signal<SortDirection>(readStoredOption(SORT_DIRECTION_KEY, ['asc', 'desc'] as const, 'desc'));
  readonly searchTerm = signal('');

  /** A new object each time a list should move to `top`. */
  readonly scrollTarget = signal({ top: 0 });

  /** First load of a folder: nothing to show yet. */
  readonly showSkeleton = computed(() => this.loading() && this.files().length === 0);

  readonly displayFiles = computed(() => {
    const term = removeDiacritics(this.searchTerm().trim()).toLowerCase();
    const items = term
      ? this.files().filter(item => removeDiacritics(item.name).toLowerCase().includes(term))
      : [...this.files()];
    const column = this.sortCol();
    const direction = this.sortDir() === 'asc' ? 1 : -1;
    const sortValue = (item: DriveItem): string | number => {
      if (column === 'size') return parseInt(item.size || '', 10) || 0;
      if (column === 'modifiedTime') return new Date(item.modifiedTime || '').getTime() || 0;
      return item.name.toLowerCase();
    };
    return items.sort((a, b) => {
      const folders = Number(isDriveFolder(b)) - Number(isDriveFolder(a));
      if (folders) return folders;
      const left = sortValue(a);
      const right = sortValue(b);
      return left < right ? -direction : left > right ? direction : 0;
    });
  });

  private abortController?: AbortController;
  private requestId = 0;
  private pendingPreview: { fileId: string; requestId: number } | null = null;
  private scrollPositions: Record<string, number> = {};
  private scrollTimer?: ReturnType<typeof setTimeout>;

  restoreSession(): void {
    this.restoreScrollPositions();
    this.restoreNavigationState();
  }

  destroy(): void {
    this.cancelLoad();
    if (this.scrollTimer) {
      clearTimeout(this.scrollTimer);
      this.persistScrollPositions();
    }
  }

  /** Another account signed in: keep nothing on screen from the previous one. */
  reset(): void {
    this.cancelLoad();
    this.files.set([]);
    this.previewItem.set(null);
    this.folderStack.set(rootPath());
  }

  goOffline(): void {
    this.isOnline.set(false);
    this.cancelLoad();
  }

  goOnline(): void {
    this.isOnline.set(true);
    this.refresh();
  }

  /** Reads links coming from the Home launcher. */
  applyLauncherParams(params: ParamMap): { matched: boolean; folderChanged: boolean; query: string; previewFileId: string | null } {
    const folderId = params.get('folderId')?.trim() || '';
    const folderName = params.get('folderName')?.trim() || '';
    const folderPath = params.get('folderPath');
    const query = params.get('q')?.trim() || '';
    const rawPreviewFileId = params.get('previewFileId')?.trim() || '';
    const matched = !!(folderId || folderName || folderPath !== null || query || rawPreviewFileId);

    const folderChanged = isValidDriveFolderId(folderId);
    if (folderChanged) {
      this.folderStack.set(this.pathTo(folderId, folderName, folderPath));
      this.saveNavigationState();
    }
    if (query) this.searchTerm.set(query);
    return { matched, folderChanged, query, previewFileId: isValidDriveItemId(rawPreviewFileId) ? rawPreviewFileId : null };
  }

  openFolder(folder: Pick<DriveItem, 'id' | 'name'>): void {
    const index = this.folderStack().findIndex(entry => entry.id === folder.id);
    // A shortcut can point back at a folder that is already open above.
    if (index >= 0) this.goToBreadcrumb(index);
    else this.moveTo([...this.folderStack(), { id: folder.id, name: folder.name }]);
  }

  goToBreadcrumb(index: number): void {
    const stack = this.folderStack();
    if (index >= 0 && index < stack.length - 1) this.moveTo(stack.slice(0, index + 1));
  }

  refresh(): void {
    if (this.isOnline()) void this.load({ force: true, keepSearch: true });
  }

  /**
   * Shows the last listing at once and re-reads it from Google when it is older
   * than a few minutes, so going back to a folder never waits for the network.
   */
  async load(options: { force?: boolean; keepSearch?: boolean; previewFileId?: string | null } = {}): Promise<void> {
    const folderId = this.currentFolderId();
    const requestId = this.cancelLoad();
    this.folderError.set(null);
    this.previewNotice.set(null);
    if (!options.keepSearch) this.searchTerm.set('');
    if (!this.isOnline()) return;

    this.pendingPreview = options.previewFileId ? { fileId: options.previewFileId, requestId } : null;
    const top = this.scrollPositions[folderId] || 0;
    const cached = this.drive.cachedFolder(folderId);
    this.files.set(cached?.items ?? []);
    if (cached) {
      this.scrollTarget.set({ top });
      const complete = cached.fresh && !options.force;
      this.openPendingPreview(requestId, complete);
      if (complete) return;
    }

    const controller = new AbortController();
    this.abortController = controller;
    this.loading.set(true);
    try {
      const items = await this.drive.listFolder(folderId, controller.signal);
      if (requestId !== this.requestId) return;
      this.files.set(items);
      if (!cached) this.scrollTarget.set({ top });
      this.openPendingPreview(requestId, true);
    } catch (error) {
      if (requestId !== this.requestId) return;
      this.pendingPreview = null;
      this.folderError.set(error instanceof Error && error.message ? error.message : 'Có lỗi xảy ra khi tải thư mục.');
    } finally {
      if (requestId === this.requestId) this.loading.set(false);
    }
  }

  requestPreview(fileId: string): void {
    this.previewNotice.set(null);
    if (!this.isOnline()) {
      this.previewNotice.set(OFFLINE_PREVIEW_NOTICE);
      return;
    }
    this.pendingPreview = { fileId, requestId: this.requestId };
    this.openPendingPreview(this.requestId, !this.loading());
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode.set(mode);
    storePreference(VIEW_MODE_KEY, mode);
    this.scrollTarget.set({ top: this.scrollPositions[this.currentFolderId()] || 0 });
  }

  toggleDensity(): void {
    this.density.update(value => value === 'compact' ? 'comfortable' : 'compact');
    storePreference(DENSITY_KEY, this.density());
  }

  setSort(column: SortColumn, direction: SortDirection): void {
    this.sortCol.set(column);
    this.sortDir.set(direction);
    storePreference(SORT_COLUMN_KEY, column);
    storePreference(SORT_DIRECTION_KEY, direction);
  }

  rememberScroll(top: number): void {
    this.scrollPositions[this.currentFolderId()] = top;
    if (this.scrollTimer) return;
    this.scrollTimer = setTimeout(() => {
      this.scrollTimer = undefined;
      this.persistScrollPositions();
    }, SCROLL_SAVE_DELAY_MS);
  }

  private moveTo(stack: DocumentBreadcrumb[]): void {
    this.folderStack.set(stack);
    this.saveNavigationState();
    void this.load();
  }

  private cancelLoad(): number {
    this.abortController?.abort();
    this.abortController = undefined;
    this.pendingPreview = null;
    this.loading.set(false);
    return ++this.requestId;
  }

  /** An older listing may only open a file it has; it cannot say one is gone. */
  private openPendingPreview(requestId: number, listingIsCurrent: boolean): void {
    const pending = this.pendingPreview;
    if (!pending || pending.requestId !== requestId) return;
    const resolution = resolvePendingPdfPreview(this.files(), pending.fileId);
    if (resolution.status !== 'open' && !listingIsCurrent) return;
    this.pendingPreview = null;
    if (resolution.status === 'open') this.previewItem.set(resolution.item);
    else this.previewNotice.set(resolution.message);
  }

  private pathTo(folderId: string, folderName: string, rawPath: string | null): DocumentBreadcrumb[] {
    const path = parseDocumentsFolderPath(rawPath, folderId);
    if (path) return path;
    if (folderId === DOCUMENTS_ROOT_FOLDER_ID) return rootPath();
    const index = this.folderStack().findIndex(entry => entry.id === folderId);
    if (index >= 0) return this.folderStack().slice(0, index + 1);
    return [...rootPath(), { id: folderId, name: folderName.slice(0, 120) || 'Thư mục đã chọn' }];
  }

  private saveNavigationState(): void {
    try {
      sessionStorage.setItem(NAVIGATION_STATE_KEY, JSON.stringify(this.folderStack()));
    } catch {
      // Navigation persistence is optional.
    }
  }

  private restoreNavigationState(): void {
    try {
      const stored = JSON.parse(sessionStorage.getItem(NAVIGATION_STATE_KEY) || 'null');
      if (!Array.isArray(stored) || stored[0]?.id !== DOCUMENTS_ROOT_FOLDER_ID) return;
      if (stored.every(entry => isValidDriveFolderId(entry?.id) && typeof entry.name === 'string')) {
        this.folderStack.set(stored);
      }
    } catch {
      // Unreadable state: start at the root folder.
    }
  }

  private restoreScrollPositions(): void {
    try {
      const stored = JSON.parse(sessionStorage.getItem(SCROLL_POSITIONS_KEY) || 'null');
      if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return;
      this.scrollPositions = Object.fromEntries(
        Object.entries(stored).filter((entry): entry is [string, number] =>
          isValidDriveFolderId(entry[0]) && Number.isFinite(entry[1]) && Number(entry[1]) >= 0
        )
      );
    } catch {
      // Scroll restoration is optional.
    }
  }

  private persistScrollPositions(): void {
    try {
      sessionStorage.setItem(SCROLL_POSITIONS_KEY, JSON.stringify(this.scrollPositions));
    } catch {
      // Scroll restoration is optional.
    }
  }
}
