import assert from 'node:assert/strict';
import test from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { createFolderZip, folderZipFileName } from './folder-download';
import type { DriveItem } from './document-viewer.models';

const folder = (id: string, name: string): DriveItem => ({ id, name, mimeType: 'application/vnd.google-apps.folder' });
const file = (id: string, name: string, mimeType = 'application/pdf'): DriveItem => ({ id, name, mimeType });

test('downloads nested folders, empty folders and Google files into one ZIP without overwriting duplicate names', async () => {
  const downloads: string[] = [];
  const drive = {
    async listFolder(id: string): Promise<DriveItem[]> {
      if (id === 'root') return [folder('child', 'Mẫu/2026'), folder('empty', 'Trống'), file('a', 'Phiếu.pdf'), file('b', 'phiếu.pdf')];
      if (id === 'child') return [file('sheet', 'Kết quả', 'application/vnd.google-apps.spreadsheet')];
      return [];
    },
    async readFile(item: DriveItem, options?: { keep?: boolean }): Promise<Blob> {
      assert.equal(options?.keep, false, 'a ZIP must not push viewed files out of memory');
      downloads.push(item.id);
      return new Blob([item.id === 'sheet' ? 'xlsx' : item.id]);
    },
  };
  const progress: string[] = [];
  const result = await createFolderZip(folder('root', 'Giao nhận'), drive, new AbortController().signal, message => progress.push(message));
  const entries = unzipSync(new Uint8Array(await result.arrayBuffer()));
  assert.deepEqual(Object.keys(entries).sort(), [
    'Giao nhận/', 'Giao nhận/Mẫu_2026/', 'Giao nhận/Mẫu_2026/Kết quả.xlsx',
    'Giao nhận/Trống/', 'Giao nhận/Phiếu.pdf', 'Giao nhận/phiếu (2).pdf',
  ].sort());
  assert.equal(strFromU8(entries['Giao nhận/Phiếu.pdf']), 'a');
  assert.equal(strFromU8(entries['Giao nhận/phiếu (2).pdf']), 'b');
  assert.equal(strFromU8(entries['Giao nhận/Mẫu_2026/Kết quả.xlsx']), 'xlsx');
  assert.deepEqual(downloads.sort(), ['a', 'b', 'sheet']);
  assert.match(progress.at(-1) || '', /ZIP/);
  assert.equal(folderZipFileName('../Giao:nhận'), 'Giao_nhận.zip');
});

test('fails instead of silently producing an incomplete archive', async () => {
  const drive = {
    async listFolder(): Promise<DriveItem[]> { return [file('bad', 'Lỗi.pdf')]; },
    async readFile(): Promise<Blob> { throw new Error('Tải tệp thất bại'); },
  };
  await assert.rejects(
    createFolderZip(folder('root', 'Giao nhận'), drive, new AbortController().signal, () => {}),
    /Không thể tải "Lỗi.pdf": Tải tệp thất bại/,
  );
});

test('cancellation stops before downloading a file', async () => {
  const controller = new AbortController();
  let downloaded = false;
  const drive = {
    async listFolder(): Promise<DriveItem[]> {
      controller.abort();
      return [file('a', 'A.pdf')];
    },
    async readFile(): Promise<Blob> {
      downloaded = true;
      return new Blob();
    },
  };
  await assert.rejects(createFolderZip(folder('root', 'Giao nhận'), drive, controller.signal, () => {}), /aborted/i);
  assert.equal(downloaded, false);
});

test('downloads a few files at a time and stops the rest after a failure', async () => {
  const names = Array.from({ length: 12 }, (_, index) => `f${index}`);
  let running = 0, busiest = 0, started = 0, cancelled = 0;
  const drive = {
    async listFolder(): Promise<DriveItem[]> { return names.map(name => file(name, `${name}.pdf`)); },
    async readFile(item: DriveItem, options?: { signal?: AbortSignal }): Promise<Blob> {
      started++;
      busiest = Math.max(busiest, ++running);
      await new Promise<void>((resolve, reject) => {
        if (item.id === 'f1') return void setTimeout(() => reject(new Error('hỏng')), 5);
        const timer = setTimeout(resolve, 30);
        options?.signal?.addEventListener('abort', () => { cancelled++; clearTimeout(timer); reject(options.signal!.reason); });
      }).finally(() => running--);
      return new Blob([item.id]);
    },
  };
  await assert.rejects(createFolderZip(folder('root', 'Giao nhận'), drive, new AbortController().signal, () => {}), /"f1.pdf": hỏng/);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(busiest, 4);
  assert.equal(started, 4);
  assert.equal(cancelled, 3);
});

test('refuses an oversized folder before downloading anything', async () => {
  const drive = {
    async listFolder(): Promise<DriveItem[]> { return [{ ...file('big', 'Lớn.pdf'), size: String(251 * 1024 * 1024) }]; },
    async readFile(): Promise<Blob> { throw new Error('Unexpected download'); },
  };
  await assert.rejects(createFolderZip(folder('root', 'Giao nhận'), drive, new AbortController().signal, () => {}), /250 MB/);
});

test('a shortcut back to an open folder does not loop', async () => {
  const drive = {
    async listFolder(id: string): Promise<DriveItem[]> {
      return id === 'root' ? [folder('child', 'Con')] : [{ ...folder('root', 'Về gốc'), isShortcut: true }, file('a', 'A.pdf')];
    },
    async readFile(): Promise<Blob> { return new Blob(['a']); },
  };
  const zip = await createFolderZip(folder('root', 'Gốc'), drive, new AbortController().signal, () => {});
  assert.deepEqual(Object.keys(unzipSync(new Uint8Array(await zip.arrayBuffer()))), ['Gốc/', 'Gốc/Con/', 'Gốc/Con/A.pdf']);
});
