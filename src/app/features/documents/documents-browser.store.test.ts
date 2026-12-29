import '@angular/compiler';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Injector, runInInjectionContext } from '@angular/core';
import { convertToParamMap } from '@angular/router';
import { DOCUMENTS_ROOT_FOLDER_ID, type DriveItem } from './document-viewer.models';
import { DocumentsBrowserStore } from './documents-browser.store';
import { PublicDriveService } from './public-drive.service';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    key: index => [...values.keys()][index] ?? null,
    removeItem: key => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); },
  };
}
for (const name of ['localStorage', 'sessionStorage']) {
  Object.defineProperty(globalThis, name, { configurable: true, value: memoryStorage() });
}
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const pdf = (id: string, name = id, extra: Partial<DriveItem> = {}): DriveItem => ({ id, name, mimeType: 'application/pdf', ...extra });
const tick = () => new Promise(resolve => setTimeout(resolve));

function setup() {
  sessionStorage.clear();
  localStorage.clear();
  const cache = new Map<string, { items: DriveItem[]; fresh: boolean }>();
  const requests: { id: string; signal?: AbortSignal; resolve(items: DriveItem[]): void; reject(error: Error): void }[] = [];
  const drive = {
    cachedFolder: (id: string) => cache.get(id) ?? null,
    listFolder: (id: string, signal?: AbortSignal) =>
      new Promise<DriveItem[]>((resolve, reject) => requests.push({ id, signal, resolve, reject })),
  };
  const injector = Injector.create({ providers: [{ provide: PublicDriveService, useValue: drive }] });
  return { store: runInInjectionContext(injector, () => new DocumentsBrowserStore()), cache, requests };
}

test('shows an older listing at once, then replaces it with the current one', async () => {
  const { store, cache, requests } = setup();
  cache.set(DOCUMENTS_ROOT_FOLDER_ID, { items: [pdf('old-file')], fresh: false });
  void store.load();
  assert.deepEqual(store.files().map(item => item.id), ['old-file']);
  assert.equal(store.showSkeleton(), false);
  requests[0].resolve([pdf('new-file')]);
  await tick();
  assert.deepEqual(store.files().map(item => item.id), ['new-file']);
  assert.equal(store.loading(), false);
});

test('a fresh listing needs no request, and a failed refresh keeps what is shown', async () => {
  const { store, cache, requests } = setup();
  cache.set(DOCUMENTS_ROOT_FOLDER_ID, { items: [pdf('kept-file')], fresh: true });
  await store.load();
  assert.equal(requests.length, 0);
  store.searchTerm.set('kept');
  store.refresh();
  requests[0].reject(new Error('Google Drive đang bận.'));
  await tick();
  assert.equal(store.folderError(), 'Google Drive đang bận.');
  assert.deepEqual(store.displayFiles().map(item => item.id), ['kept-file']);
  assert.equal(store.searchTerm(), 'kept');
});

test('a slow answer for the previous folder is cancelled and ignored', async () => {
  const { store, requests } = setup();
  void store.load();
  store.openFolder({ id: 'child-folder', name: 'Con' });
  assert.equal(requests[0].signal?.aborted, true);
  requests[1].resolve([pdf('child-file')]);
  await tick();
  requests[0].resolve([pdf('root-file')]);
  await tick();
  assert.deepEqual(store.files().map(item => item.id), ['child-file']);
});

test('a shortcut to an open parent goes back instead of nesting it again', () => {
  const { store } = setup();
  store.openFolder({ id: 'month-folder', name: 'Tháng' });
  store.openFolder({ id: 'day-folder', name: 'Ngày' });
  store.openFolder({ id: 'month-folder', name: 'Lối tắt' });
  assert.deepEqual(store.folderStack().map(entry => entry.id), [DOCUMENTS_ROOT_FOLDER_ID, 'month-folder']);
});

test('a launcher link opens its PDF, and only a current listing may say it is missing', async () => {
  const { store, cache, requests } = setup();
  cache.set('month-folder', { items: [pdf('other-file')], fresh: false });
  const link = store.applyLauncherParams(convertToParamMap({ folderId: 'month-folder', folderName: 'Tháng', previewFileId: 'wanted-file' }));
  assert.equal(link.folderChanged, true);
  void store.load({ previewFileId: link.previewFileId });
  assert.equal(store.previewNotice(), null);
  requests[0].resolve([pdf('wanted-file')]);
  await tick();
  assert.equal(store.previewItem()?.id, 'wanted-file');

  store.requestPreview('gone-file-1');
  assert.match(store.previewNotice()!, /Không tìm thấy tệp PDF/);
});

test('offline stops loading and refuses to read or open; back online reloads', async () => {
  const { store, requests } = setup();
  void store.load();
  store.goOffline();
  assert.equal(requests[0].signal?.aborted, true);
  assert.equal(store.loading(), false);
  await store.load();
  store.refresh();
  assert.equal(requests.length, 1);
  store.requestPreview('wanted-file');
  assert.equal(store.previewItem(), null);
  assert.match(store.previewNotice()!, /ngoại tuyến/);
  store.goOnline();
  assert.equal(requests.length, 2);
});

test('sorts folders first, finds names without accents and restores the open folder', () => {
  const { store } = setup();
  store.files.set([
    pdf('b-file', 'Đợt 2.pdf', { size: '10' }), pdf('a-file', 'Đợt 1.pdf', { size: '9' }),
    { id: 'z-folder', name: 'Z', mimeType: FOLDER_MIME },
  ]);
  store.setSort('size', 'asc');
  assert.deepEqual(store.displayFiles().map(item => item.id), ['z-folder', 'a-file', 'b-file']);
  store.searchTerm.set('dot 2');
  assert.deepEqual(store.displayFiles().map(item => item.id), ['b-file']);

  sessionStorage.setItem('__documents_navigation_state', JSON.stringify([{ id: DOCUMENTS_ROOT_FOLDER_ID, name: 'Gốc' }, { id: 'month-folder', name: 'Tháng' }]));
  store.restoreSession();
  assert.equal(store.currentFolderId(), 'month-folder');
  store.reset();
  assert.equal(store.currentFolderId(), DOCUMENTS_ROOT_FOLDER_ID);
});
