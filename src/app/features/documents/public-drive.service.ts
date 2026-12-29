import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { GoogleDriveService } from '../../core/services/google-drive.service';
import {
  DRIVE_FOLDER_MIME_TYPE,
  DRIVE_SHORTCUT_MIME_TYPE,
  DriveItem,
  isValidDriveItemId,
} from './document-viewer.models';
import { driveExportFormat } from './document-viewer.utils';

const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const LIST_FIELDS = 'nextPageToken,files(id,name,mimeType,webViewLink,webContentLink,modifiedTime,size,thumbnailLink,shortcutDetails(targetId,targetMimeType))';
const FOLDER_FRESH_MS = 3 * 60 * 1000;
const MAX_KEPT_FOLDERS = 100;
const MAX_KEPT_FILE_BYTES = 30 * 1024 * 1024;
const MAX_KEPT_BYTES = 80 * 1024 * 1024;
const RETRY_DELAYS_MS = [600, 1800];

export class PublicDriveError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'PublicDriveError';
  }
}

export interface ReadFileOptions {
  signal?: AbortSignal;
  /** Keep the content in memory so reopening the file needs no download. */
  keep?: boolean;
  onProgress?: (receivedBytes: number) => void;
}

interface DriveListFile extends DriveItem {
  shortcutDetails?: { targetId?: string; targetMimeType?: string };
}

/**
 * Reads the publicly shared sample delivery folder straight from Google.
 *
 * Nothing here goes through the LIMS server or Firestore, so browsing, viewing
 * and downloading cost no Spark quota. Only use it for files that anyone with
 * the link may open: reports, QC data and backups stay on GoogleDriveService,
 * whose proxy checks the signed-in account.
 */
@Injectable({ providedIn: 'root' })
export class PublicDriveService {
  private readonly session = inject(GoogleDriveService, { optional: true });
  private generation = this.session?.accessGeneration() ?? 0;
  private readonly folders = new Map<string, { items: DriveItem[]; loadedAt: number }>();
  private readonly files = new Map<string, Blob>();
  private keptBytes = 0;

  /** The last listing of a folder; `fresh` is false once it should be re-read. */
  cachedFolder(folderId: string): { items: DriveItem[]; fresh: boolean } | null {
    this.forgetOtherSessions();
    const cached = this.folders.get(folderId);
    return cached ? { items: cached.items, fresh: Date.now() - cached.loadedAt < FOLDER_FRESH_MS } : null;
  }

  async listFolder(folderId: string, signal?: AbortSignal): Promise<DriveItem[]> {
    if (!isValidDriveItemId(folderId)) throw new PublicDriveError('Mã thư mục Google Drive không hợp lệ.', 400);
    this.forgetOtherSessions();
    const generation = this.generation;
    const items: DriveListFile[] = [];
    const seenPageTokens = new Set<string>();
    let pageToken = '';

    do {
      const params = new URLSearchParams({
        q: `'${folderId}' in parents and trashed=false`,
        fields: LIST_FIELDS,
        orderBy: 'folder,name',
        pageSize: '1000',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const data = await (await this.request(FILES_URL, params, signal)).json();
      if (Array.isArray(data.files)) items.push(...data.files);

      pageToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : '';
      if (pageToken && seenPageTokens.has(pageToken)) {
        throw new Error('Google Drive trả về mã phân trang lặp lại. Vui lòng thử làm mới.');
      }
      seenPageTokens.add(pageToken);
    } while (pageToken);

    const resolved = resolveShortcuts(items);
    this.forgetOtherSessions();
    if (generation === this.generation) {
      this.folders.delete(folderId);
      this.folders.set(folderId, { items: resolved, loadedAt: Date.now() });
      if (this.folders.size > MAX_KEPT_FOLDERS) this.folders.delete(this.folders.keys().next().value!);
    }
    return resolved;
  }

  /** File content; Google Workspace files are exported to PDF or XLSX. */
  async readFile(item: DriveItem, { signal, keep = true, onProgress }: ReadFileOptions = {}): Promise<Blob> {
    signal?.throwIfAborted();
    if (!isValidDriveItemId(item.id)) throw new PublicDriveError('Mã tệp Google Drive không hợp lệ.', 400);
    this.forgetOtherSessions();
    const generation = this.generation;
    // A changed file gets a new modifiedTime, so an old copy is never shown for it.
    const key = `${item.id}|${item.modifiedTime ?? ''}`;
    const kept = this.files.get(key);
    if (kept) {
      this.files.delete(key);
      this.files.set(key, kept);
      return kept;
    }

    const format = driveExportFormat(item);
    const url = `${FILES_URL}/${encodeURIComponent(item.id)}`;
    const response = format
      ? await this.request(`${url}/export`, new URLSearchParams({ mimeType: format.mimeType }), signal)
      : await this.request(url, new URLSearchParams({ alt: 'media', supportsAllDrives: 'true' }), signal);
    const blob = await readBody(response, format?.mimeType ?? item.mimeType, onProgress);

    this.forgetOtherSessions();
    if (keep && item.modifiedTime && generation === this.generation) this.keepFile(key, blob);
    return blob;
  }

  private keepFile(key: string, blob: Blob): void {
    if (blob.size > MAX_KEPT_FILE_BYTES || this.files.has(key)) return;
    this.files.set(key, blob);
    this.keptBytes += blob.size;
    for (const [oldest, old] of this.files) {
      if (this.keptBytes <= MAX_KEPT_BYTES) break;
      this.files.delete(oldest);
      this.keptBytes -= old.size;
    }
  }

  /** Signing out or changing account starts with nothing in memory. */
  private forgetOtherSessions(): void {
    const current = this.session?.accessGeneration() ?? 0;
    if (current === this.generation) return;
    this.generation = current;
    this.folders.clear();
    this.files.clear();
    this.keptBytes = 0;
  }

  private async request(url: string, params: URLSearchParams, signal?: AbortSignal): Promise<Response> {
    const apiKey = environment.googleDrive?.apiKey;
    if (!apiKey) throw new Error('Chưa thiết lập kết nối Google Drive để đọc thư mục công khai.');
    params.set('key', apiKey);

    for (let attempt = 0; ; attempt++) {
      const response = await fetch(`${url}?${params}`, { signal, credentials: 'omit' });
      if (response.ok) return response;
      const reason = await response.json().then(body => String(body?.error?.errors?.[0]?.reason ?? ''), () => '');
      signal?.throwIfAborted();
      const busy = response.status === 429 || response.status >= 500 || /rateLimitExceeded/i.test(reason);
      if (!busy || attempt >= RETRY_DELAYS_MS.length) throw driveError(response.status, busy);
      await wait(RETRY_DELAYS_MS[attempt] + Math.random() * 300, signal);
    }
  }
}

function driveError(status: number, busy: boolean): PublicDriveError {
  if (busy) return new PublicDriveError('Google Drive đang bận. Vui lòng thử lại sau ít phút.', status);
  if (status === 404) return new PublicDriveError('Không tìm thấy trên Google Drive. Mục này có thể đã bị xóa hoặc chưa được chia sẻ công khai.', status);
  if (status === 403) return new PublicDriveError('Google Drive không cho tải trực tiếp mục này.', status);
  return new PublicDriveError(`Google Drive trả về lỗi ${status}.`, status);
}

/** Shows what a shortcut points at, once per folder even if it is listed twice. */
function resolveShortcuts(files: DriveListFile[]): DriveItem[] {
  const seen = new Set(files.filter(file => file.mimeType !== DRIVE_SHORTCUT_MIME_TYPE).map(file => file.id));
  const items: DriveItem[] = [];
  for (const { shortcutDetails, ...file } of files) {
    if (file.mimeType !== DRIVE_SHORTCUT_MIME_TYPE) {
      items.push(file);
      continue;
    }
    const id = shortcutDetails?.targetId ?? '';
    const mimeType = shortcutDetails?.targetMimeType ?? '';
    if (!isValidDriveItemId(id) || !mimeType || seen.has(id)) continue;
    seen.add(id);
    const hasBytes = mimeType !== DRIVE_FOLDER_MIME_TYPE && !mimeType.startsWith('application/vnd.google-apps.');
    items.push({
      id,
      name: file.name,
      mimeType,
      // The shortcut's own date says nothing about the target's content.
      isShortcut: true,
      ...(hasBytes ? { webContentLink: `https://drive.google.com/uc?id=${id}&export=download` } : {}),
    });
  }
  return items;
}

async function readBody(response: Response, type: string, onProgress?: (receivedBytes: number) => void): Promise<Blob> {
  if (!onProgress || !response.body) return new Blob([await response.arrayBuffer()], { type });
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    chunks.push(part.value);
    received += part.value.byteLength;
    onProgress(received);
  }
  return new Blob(chunks, { type });
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(signal!.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
