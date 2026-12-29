import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { GoogleDriveService } from '../../core/services/google-drive.service';
import type { DriveItem } from './document-viewer.models';
import { PublicDriveError, PublicDriveService } from './public-drive.service';

const FOLDER = 'folder-id-1';
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

function setup(respond: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
  const accessGeneration = signal(0);
  const calls: URL[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url);
    return respond(url, init);
  }) as typeof fetch;
  const injector = Injector.create({ providers: [{ provide: GoogleDriveService, useValue: { accessGeneration } }] });
  const drive = runInInjectionContext(injector, () => new PublicDriveService());
  return { drive, calls, accessGeneration };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const pdf = (id: string, modifiedTime = '2026-01-01'): DriveItem => ({ id, name: `${id}.pdf`, mimeType: 'application/pdf', modifiedTime });

test('reads every page of a folder straight from Google and keeps the listing', async () => {
  const { drive, calls } = setup(url => url.searchParams.get('pageToken')
    ? json({ files: [{ id: 'file-b', name: 'B', mimeType: 'application/pdf' }] })
    : json({ files: [{ id: 'file-a', name: 'A', mimeType: 'application/pdf' }], nextPageToken: 'page-2' }));
  assert.equal(drive.cachedFolder(FOLDER), null);
  const items = await drive.listFolder(FOLDER);
  assert.deepEqual(items.map(item => item.id), ['file-a', 'file-b']);
  assert.deepEqual(calls.map(url => url.origin + url.pathname), Array(2).fill('https://www.googleapis.com/drive/v3/files'));
  assert.equal(drive.cachedFolder(FOLDER)?.items, items);
  assert.equal(drive.cachedFolder(FOLDER)?.fresh, true);
});

test('rejects a repeated page token and a folder id that could change the query', async () => {
  const { drive, calls } = setup(() => json({ files: [], nextPageToken: 'same' }));
  await assert.rejects(drive.listFolder(FOLDER), /mã phân trang lặp lại/);
  const before = calls.length;
  await assert.rejects(drive.listFolder("x' or name contains '"), /không hợp lệ/);
  assert.equal(calls.length, before);
});

test('opens shortcuts as the folder or file they point at, once', async () => {
  const shortcut = (id: string, targetId: string, targetMimeType: string) =>
    ({ id, name: id, mimeType: 'application/vnd.google-apps.shortcut', shortcutDetails: { targetId, targetMimeType } });
  const { drive } = setup(() => json({ files: [
    shortcut('s1', 'target-folder', 'application/vnd.google-apps.folder'),
    shortcut('s2', 'target-file', 'application/pdf'),
    shortcut('s3', 'target-file', 'application/pdf'),
    shortcut('s4', 'plain-file', 'application/pdf'),
    { id: 'plain-file', name: 'Có sẵn.pdf', mimeType: 'application/pdf' },
    shortcut('s5', '', ''),
  ] }));
  const items = await drive.listFolder(FOLDER);
  assert.deepEqual(items.map(item => [item.id, item.mimeType, !!item.isShortcut]), [
    ['target-folder', 'application/vnd.google-apps.folder', true],
    ['target-file', 'application/pdf', true],
    ['plain-file', 'application/pdf', false],
  ]);
  assert.equal(items[0].webContentLink, undefined);
  assert.match(items[1].webContentLink!, /id=target-file/);
});

test('downloads a file once, and again only after it changes', async () => {
  const { drive, calls } = setup(() => new Response('noi dung'));
  const first = await drive.readFile(pdf('file-0001'));
  assert.equal(await first.text(), 'noi dung');
  assert.equal(first.type, 'application/pdf');
  assert.equal(await drive.readFile(pdf('file-0001')), first);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].searchParams.get('alt'), 'media');
  await drive.readFile(pdf('file-0001', '2026-02-02'));
  assert.equal(calls.length, 2);
  await drive.readFile(pdf('file-0002'), { keep: false });
  await drive.readFile(pdf('file-0002'), { keep: false });
  assert.equal(calls.length, 4);
});

test('drops the oldest files once the memory limit is reached', async () => {
  const { drive, calls } = setup(() => new Response(new Uint8Array(25 * 1024 * 1024)));
  for (const id of ['file-0001', 'file-0002', 'file-0003', 'file-0004']) await drive.readFile(pdf(id));
  assert.equal(calls.length, 4);
  await drive.readFile(pdf('file-0004'));
  assert.equal(calls.length, 4);
  await drive.readFile(pdf('file-0001'));
  assert.equal(calls.length, 5);
});

test('exports a Google Sheet as XLSX and reports download progress', async () => {
  const { drive, calls } = setup(() => new Response('sheet'));
  const progress: number[] = [];
  const blob = await drive.readFile(
    { id: 'sheet-0001', name: 'Bảng', mimeType: 'application/vnd.google-apps.spreadsheet' },
    { onProgress: bytes => progress.push(bytes) },
  );
  assert.match(calls[0].pathname, /\/sheet-0001\/export$/);
  assert.match(calls[0].searchParams.get('mimeType')!, /spreadsheetml\.sheet$/);
  assert.match(blob.type, /spreadsheetml\.sheet$/);
  assert.equal(progress.at(-1), 5);
});

test('retries while Google is busy but not when access is refused, and never leaks the key', async () => {
  let failures = 1;
  const { drive, calls } = setup(() => failures-- > 0
    ? json({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, 403)
    : new Response('ok'));
  assert.equal(await (await drive.readFile(pdf('file-0001'))).text(), 'ok');
  assert.equal(calls.length, 2);

  const refused = setup(() => json({ error: { message: 'key=secret', errors: [{ reason: 'forbidden' }] } }, 403));
  await assert.rejects(refused.drive.readFile(pdf('file-0001')), error =>
    error instanceof PublicDriveError && error.status === 403 && !/key|secret/.test(error.message));
  assert.equal(refused.calls.length, 1);
});

test('cancelling stops the request and a waiting retry', async () => {
  const controller = new AbortController();
  const { drive, calls } = setup(() => json({}, 503));
  const pending = drive.listFolder(FOLDER, controller.signal);
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(calls.length, 1);
});

test('changing account forgets listings and files, including a late answer', async () => {
  let release = () => {};
  const { drive, calls, accessGeneration } = setup(async url => {
    if (url.searchParams.get('q')?.includes('late-folder')) await new Promise<void>(resolve => { release = resolve; });
    return url.searchParams.has('q') ? json({ files: [] }) : new Response('x');
  });
  await drive.listFolder(FOLDER);
  await drive.readFile(pdf('file-0001'));
  const late = drive.listFolder('late-folder');
  await new Promise(resolve => setTimeout(resolve));
  accessGeneration.set(1);
  release();
  await late;
  assert.equal(drive.cachedFolder(FOLDER), null);
  assert.equal(drive.cachedFolder('late-folder'), null);
  const before = calls.length;
  await drive.readFile(pdf('file-0001'));
  assert.equal(calls.length, before + 1);
});
