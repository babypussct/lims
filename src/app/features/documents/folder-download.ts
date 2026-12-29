import { isDriveFolder, type DriveItem } from './document-viewer.models';
import { driveExportFormat, getExportFileName } from './document-viewer.utils';

const MAX_FILES = 1000;
const MAX_BYTES = 250 * 1024 * 1024;
const TOO_LARGE = 'Thư mục vượt quá 250 MB. Hãy tải từng thư mục con.';
/** Few enough that Google does not start refusing requests. */
const PARALLEL_DOWNLOADS = 4;

export interface FolderReader {
  listFolder(folderId: string, signal?: AbortSignal): Promise<DriveItem[]>;
  /** `keep: false` leaves the viewer's file cache alone. */
  readFile(item: DriveItem, options?: { signal?: AbortSignal; keep?: boolean }): Promise<Blob>;
}

interface ArchiveEntry { item: DriveItem; path: string }

function safeName(name: string): string {
  const cleaned = name.replace(/[\\/\u0000-\u001f<>:"|?*]/g, '_').replace(/^[. _]+|[. ]+$/g, '').trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'Không tên';
}

function uniqueName(name: string, used: Set<string>): string {
  const extensionIndex = name.lastIndexOf('.');
  const stem = extensionIndex > 0 ? name.slice(0, extensionIndex) : name;
  const extension = extensionIndex > 0 ? name.slice(extensionIndex) : '';
  let candidate = name;
  let suffix = 2;
  while (used.has(candidate.toLocaleLowerCase())) {
    candidate = `${stem} (${suffix++})${extension}`;
  }
  used.add(candidate.toLocaleLowerCase());
  return candidate;
}

/** Build a complete archive in the browser; any failed file aborts the whole download. */
export async function createFolderZip(
  folder: Pick<DriveItem, 'id' | 'name'>,
  drive: FolderReader,
  signal: AbortSignal,
  onProgress: (message: string) => void,
): Promise<Blob> {
  const folders: string[] = [];
  const files: ArchiveEntry[] = [];
  const root = `${safeName(folder.name)}/`;
  const visited = new Set<string>();

  async function collect(folderId: string, path: string): Promise<void> {
    signal.throwIfAborted();
    visited.add(folderId);
    folders.push(path);
    onProgress(`Đang đọc thư mục: ${path}`);
    const children = await drive.listFolder(folderId, signal);
    const used = new Set<string>();
    for (const child of children) {
      signal.throwIfAborted();
      const isFolder = isDriveFolder(child);
      // Shortcuts can lead back to a folder this archive already holds.
      if (isFolder && visited.has(child.id)) continue;
      if (child.mimeType.startsWith('application/vnd.google-apps.') && !isFolder && !driveExportFormat(child)) {
        throw new Error(`Không hỗ trợ tải tệp Google Drive: ${child.name}`);
      }
      const cleanName = safeName(child.name);
      const name = uniqueName(isFolder ? cleanName : getExportFileName({ name: cleanName, mimeType: child.mimeType }), used);
      if (isFolder) {
        await collect(child.id, `${path}${name}/`);
      } else {
        files.push({ item: child, path: `${path}${name}` });
        if (files.length > MAX_FILES) throw new Error(`Thư mục vượt quá ${MAX_FILES} tệp. Hãy tải từng thư mục con.`);
      }
    }
  }

  await collect(folder.id, root);
  const knownBytes = files.reduce((total, { item }) => total + (Number(item.size) || 0), 0);
  if (knownBytes > MAX_BYTES) throw new Error(TOO_LARGE);

  const contents: Record<string, Uint8Array<ArrayBuffer>> = {};
  for (const path of folders) contents[path] = new Uint8Array();
  // One failed file stops the other downloads too, not only its own.
  const downloads = new AbortController();
  const cancel = () => downloads.abort(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  let bytes = 0;
  let next = 0;
  let done = 0;

  async function download(): Promise<void> {
    while (next < files.length) {
      downloads.signal.throwIfAborted();
      const { item, path } = files[next++];
      let blob: Blob;
      try {
        blob = await drive.readFile(item, { signal: downloads.signal, keep: false });
      } catch (error) {
        if (downloads.signal.aborted) throw error;
        const detail = error instanceof Error ? error.message : 'Lỗi không xác định';
        throw new Error(`Không thể tải "${item.name}": ${detail}`);
      }
      bytes += blob.size;
      if (bytes > MAX_BYTES) throw new Error(TOO_LARGE);
      contents[path] = new Uint8Array(await blob.arrayBuffer());
      onProgress(`Đã tải ${++done}/${files.length} tệp: ${item.name}`);
    }
  }

  signal.throwIfAborted();
  try {
    if (files.length) onProgress(`Đang tải ${files.length} tệp...`);
    await Promise.all(Array.from({ length: Math.min(PARALLEL_DOWNLOADS, files.length) }, download));
  } catch (error) {
    downloads.abort();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
  signal.throwIfAborted();
  onProgress('Đang tạo tệp ZIP...');
  const { zip } = await import('fflate');
  const archive = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    zip(contents, { level: 0 }, (error, data) => error ? reject(error) : resolve(data));
  });
  signal.throwIfAborted();
  return new Blob([archive], { type: 'application/zip' });
}

export function folderZipFileName(name: string): string {
  return `${safeName(name)}.zip`;
}
