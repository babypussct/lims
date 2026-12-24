import assert from 'node:assert/strict';
import { Injector, runInInjectionContext } from '@angular/core';
import test from 'node:test';
import { GoogleDriveService } from './google-drive.service';
import { ToastService } from './toast.service';

function createSessionStorageMock(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    key: index => Array.from(values.keys())[index] ?? null,
    removeItem: key => { values.delete(key); },
    setItem: (key, value) => values.set(key, value),
  };
}

test('loads every Google Drive page before returning folder contents', async () => {
  const originalFetch = globalThis.fetch;
  const originalSessionStorage = globalThis.sessionStorage;
  const requestedUrls: string[] = [];
  let callCount = 0;

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: createSessionStorageMock(),
  });

  globalThis.fetch = (async (input: string | URL | Request) => {
    requestedUrls.push(String(input));
    callCount++;
    if (callCount === 1) {
      return new Response(JSON.stringify({
        files: [{ id: 'file-a', name: 'A' }],
        nextPageToken: 'page-2',
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      files: [{ id: 'file-b', name: 'B' }],
    }), { status: 200 });
  }) as typeof fetch;

  try {
    const items = await new GoogleDriveService().getFolderContents('folder-id');
    assert.deepEqual(items.map(item => item.id), ['file-a', 'file-b']);
    assert.equal(requestedUrls.length, 2);
    assert.match(requestedUrls[0], /pageSize=1000/);
    assert.match(requestedUrls[1], /pageToken=page-2/);
    assert.match(decodeURIComponent(requestedUrls[0]), /nextPageToken,files/);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: originalSessionStorage,
    });
  }
});

test('rejects a repeated Drive page token instead of looping forever', async () => {
  const originalFetch = globalThis.fetch;
  const originalSessionStorage = globalThis.sessionStorage;

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: createSessionStorageMock(),
  });

  globalThis.fetch = (async () => new Response(JSON.stringify({
    files: [],
    nextPageToken: 'same-token',
  }), { status: 200 })) as typeof fetch;

  try {
    await assert.rejects(
      () => new GoogleDriveService().getFolderContents('folder-id'),
      /mã phân trang lặp lại/
    );
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: originalSessionStorage,
    });
  }
});

test('forwards AbortSignal so obsolete folder requests can be cancelled', async () => {
  const originalFetch = globalThis.fetch;
  const originalSessionStorage = globalThis.sessionStorage;
  const controller = new AbortController();

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: createSessionStorageMock(),
  });

  globalThis.fetch = ((_: string | URL | Request, init?: RequestInit) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(new DOMException('Aborted', 'AbortError'));
    }, { once: true });
  })) as typeof fetch;

  try {
    const request = new GoogleDriveService().getFolderContents('folder-id', controller.signal);
    controller.abort();
    await assert.rejects(request, error => error instanceof DOMException && error.name === 'AbortError');
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: originalSessionStorage,
    });
  }
});

test('exports a public Google Sheet as XLSX with the configured API key', async () => {
  const originalFetch = globalThis.fetch;
  const originalSessionStorage = globalThis.sessionStorage;
  let requestedUrl = '';
  let requestedSignal: AbortSignal | null | undefined;
  const controller = new AbortController();

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: createSessionStorageMock(),
  });

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    requestedUrl = String(input);
    requestedSignal = init?.signal;
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
    });
  }) as typeof fetch;

  try {
    const blob = await new GoogleDriveService().exportPublicFile(
      'sheet/id',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      controller.signal
    );
    assert.equal(blob.size, 3);
    assert.match(requestedUrl, /files\/sheet%2Fid\/export\?/);
    assert.match(decodeURIComponent(requestedUrl), /mimeType=application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
    assert.equal(requestedSignal, controller.signal);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: originalSessionStorage,
    });
  }
});

test('exports Google Workspace files through the same-origin Drive proxy', async () => {
  const originalFetch = globalThis.fetch;
  const originalSessionStorage = globalThis.sessionStorage;
  let requestedUrl = '';
  let requestedSignal: AbortSignal | null | undefined;
  const controller = new AbortController();

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: createSessionStorageMock(),
  });

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    requestedUrl = String(input);
    requestedSignal = init?.signal;
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer synthetic');
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { 'Content-Type': 'application/pdf' },
    });
  }) as typeof fetch;

  try {
    const drive = new GoogleDriveService();
    drive.bindLimsToken(async () => 'synthetic');
    const blob = await drive.exportFile('doc-id', 'application/pdf', controller.signal);
    assert.equal(blob.size, 3);
    assert.match(requestedUrl, /^\/api\/google\/drive\/download\?/);
    assert.match(decodeURIComponent(requestedUrl), /fileId=doc-id/);
    assert.match(decodeURIComponent(requestedUrl), /exportMimeType=application\/pdf/);
    assert.equal(requestedSignal, controller.signal);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: originalSessionStorage,
    });
  }
});

test('uploadFile skips public sharing when sharePublicly is false and disables discovery otherwise', async () => {
  const originalFetch = globalThis.fetch;
  const originalSessionStorage = globalThis.sessionStorage;
  const requests: { url: string; method: string; body?: string }[] = [];

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: createSessionStorageMock(),
  });

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    requests.push({
      url,
      method,
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    if (url.includes('/upload/drive/v3/files')) {
      return new Response(JSON.stringify({ id: 'uploaded-file-1', name: 'CoA_Test.pdf' }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: 'anyoneWithLink' }), { status: 200 });
  }) as typeof fetch;

  try {
    const service = new GoogleDriveService();
    (service as any).initialized = true;
    service.setAccessToken('test-token', 3600);
    const file = new File(['%PDF-1.4'], 'CoA_Test.pdf', { type: 'application/pdf' });

    const privatePreview = await service.uploadFile(file, 'CoA_Test.pdf', { sharePublicly: false });
    assert.equal(privatePreview, 'https://drive.google.com/file/d/uploaded-file-1/preview');
    assert.equal(requests.length, 1);

    requests.length = 0;
    const sharedPreview = await service.uploadFile(file, 'CoA_Test.pdf');
    assert.equal(sharedPreview, 'https://drive.google.com/file/d/uploaded-file-1/preview');
    assert.equal(requests.length, 2);
    assert.match(requests[1].url, /\/drive\/v3\/files\/uploaded-file-1\/permissions$/);
    const permissionPayload = JSON.parse(requests[1].body || '{}');
    assert.deepEqual(permissionPayload, {
      role: 'reader',
      type: 'anyone',
      allowFileDiscovery: false,
    });
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: originalSessionStorage,
    });
  }
});

test('clearSession revokes client-only GIS tokens, treats HTTP 204 as unconfirmed, distinguishes network failure messaging, and preserves reload warnings', async () => {
  const originalFetch = globalThis.fetch;
  const originalSessionStorage = globalThis.sessionStorage;

  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: createSessionStorageMock(),
  });

  try {
    const createService = (toast: ToastService) => {
      const injector = Injector.create({
        providers: [{ provide: ToastService, useValue: toast }],
      });
      return runInInjectionContext(injector, () => new GoogleDriveService());
    };

    // 1. In-memory GIS popup access token (not in sessionStorage or cookie) is sent for revocation and cleared first
    const memoryToast = new ToastService();
    const memoryService = createService(memoryToast);
    (memoryService as any).accessToken = 'gis-memory-only-token';
    (memoryService as any).tokenExpiry = Date.now() + 3600_000;
    memoryService.isAuthenticated.set(true);
    let logoutBody = '';
    let accessClearedBeforeFetch = false;
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      accessClearedBeforeFetch = !memoryService.hasValidToken && (memoryService as any).accessToken === '';
      logoutBody = String(init?.body || '');
      return new Response(JSON.stringify({ revoked: true, failedCount: 0 }), { status: 200 });
    }) as typeof fetch;
    const gisOk = await memoryService.clearSession();
    assert.equal(accessClearedBeforeFetch, true);
    assert.deepEqual(JSON.parse(logoutBody), { clientTokens: ['gis-memory-only-token'] });
    assert.deepEqual(gisOk, { revoked: true, failedCount: 0, serverCookiesClearedConfirmed: true });
    assert.equal(memoryToast.toasts().length, 0);

    // 2. sessionStorage token (silent/redirect auth) is cleared and passed for revocation
    const storageToast = new ToastService();
    const storageService = createService(storageToast);
    storageService.setAccessToken('gis-storage-token', 3600);
    let storageBody = '';
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      storageBody = String(init?.body || '');
      return new Response(JSON.stringify({ revoked: true, failedCount: 0 }), { status: 200 });
    }) as typeof fetch;
    const storageOk = await storageService.clearSession();
    assert.equal(sessionStorage.getItem('__gd_token'), null);
    assert.deepEqual(JSON.parse(storageBody), { clientTokens: ['gis-storage-token'] });
    assert.deepEqual(storageOk, { revoked: true, failedCount: 0, serverCookiesClearedConfirmed: true });
    assert.equal(storageToast.toasts().length, 0);

    // 3. Partial/failed Google revocation after server cookie clear emits cookie-cleared warning
    storageService.setAccessToken('token-partial', 3600);
    globalThis.fetch = (async () => new Response(JSON.stringify({ revoked: false, failedCount: 1 }), { status: 200 })) as typeof fetch;
    const partialResult = await storageService.clearSession();
    assert.deepEqual(partialResult, { revoked: false, failedCount: 1, serverCookiesClearedConfirmed: true });
    assert.equal(storageToast.toasts().length, 1);
    assert.equal(storageToast.toasts()[0].type, 'warning');
    assert.equal(storageToast.toasts()[0].persistent, true);
    assert.match(storageToast.toasts()[0].message, /Đã xóa cookie phiên Google Drive tại máy chủ/);

    // 4. Legacy HTTP 204 must NOT count as confirmed revocation or confirmed server cookie clear
    globalThis.fetch = (async () => new Response(null, { status: 204 })) as typeof fetch;
    const legacy204Toast = new ToastService();
    const legacy204Result = await createService(legacy204Toast).clearSession();
    assert.deepEqual(legacy204Result, { revoked: false, failedCount: 1, serverCookiesClearedConfirmed: false });
    assert.equal(legacy204Toast.toasts().length, 1);
    assert.match(legacy204Toast.toasts()[0].message, /không thể xác nhận với máy chủ/);

    // 5. HTTP 502 and network failure do NOT claim browser/server cookies were deleted
    globalThis.fetch = (async () => new Response('Bad Gateway', { status: 502 })) as typeof fetch;
    const httpErrorToast = new ToastService();
    const httpErrorResult = await createService(httpErrorToast).clearSession();
    assert.deepEqual(httpErrorResult, { revoked: false, failedCount: 1, serverCookiesClearedConfirmed: false });
    assert.equal(httpErrorToast.toasts().length, 1);
    assert.match(httpErrorToast.toasts()[0].message, /không thể xác nhận với máy chủ việc xóa cookie phiên/);

    globalThis.fetch = (async () => { throw new Error('network down'); }) as typeof fetch;
    const sharedBeforeReloadToast = new ToastService();
    const sharedService = createService(sharedBeforeReloadToast);
    sharedService.setAccessToken('shared-gis-token', 3600);
    const networkResult = await sharedService.clearSession({ deferToastOnReload: true });
    assert.deepEqual(networkResult, { revoked: false, failedCount: 1, serverCookiesClearedConfirmed: false });
    assert.ok(sessionStorage.getItem('__gd_pending_revoke_warning'));

    // Simulated full-page reload on shared device consumes pending warning once and displays it
    const reloadedToast = new ToastService();
    createService(reloadedToast);
    assert.equal(reloadedToast.toasts().length, 1);
    assert.equal(reloadedToast.toasts()[0].type, 'warning');
    assert.match(reloadedToast.toasts()[0].message, /không thể xác nhận với máy chủ/);
    assert.equal(sessionStorage.getItem('__gd_pending_revoke_warning'), null);

    const secondLoadToast = new ToastService();
    createService(secondLoadToast);
    assert.equal(secondLoadToast.toasts().length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: originalSessionStorage,
    });
  }
});

test('rejects a delayed Drive response and forgets cached folders after a scope change', async () => {
  const originalFetch = globalThis.fetch;
  const drive = new GoogleDriveService();
  await assert.rejects(drive.downloadFile('test'), /LIMS_AUTH_REQUIRED/);
  drive.bindLimsToken(async () => 'synthetic');
  drive.setCachedFolder('shared', [{ id: 'test' }]);
  globalThis.fetch = async () => {
    drive.invalidateAccess();
    return new Response('synthetic');
  };
  try {
    await assert.rejects(drive.downloadFile('test'), /DRIVE_SCOPE_CHANGED/);
    assert.equal(drive.getCachedFolder('shared'), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ignores late silent OAuth grants after changing access scope', async () => {
  const drive = new GoogleDriveService();
  const client = drive as unknown as {
    tokenClient: { requestAccessToken(): void };
    currentCallback(data: object): void;
  };
  client.tokenClient = { requestAccessToken() {} };
  const pending = drive.tryAuthSilent();
  drive.invalidateAccess();
  client.currentCallback({ access_token: 'synthetic' });
  await assert.rejects(pending, /DRIVE_SCOPE_CHANGED/);
  assert.equal(drive.hasValidToken, false);
});

test('shares one download between viewers only while enabled, and never across accounts', async () => {
  const originalFetch = globalThis.fetch;
  const drive = new GoogleDriveService();
  drive.bindLimsToken(async () => 'synthetic');
  let enabled = false, requests = 0;
  drive.bindSharedReads(() => enabled);
  const waiting: Array<() => void> = [];
  globalThis.fetch = async () => {
    requests++;
    await new Promise<void>(resolve => waiting.push(resolve));
    return new Response('pdf');
  };
  const settle = async () => { await new Promise(resolve => setTimeout(resolve)); waiting.splice(0).forEach(done => done()); };
  try {
    let both = [drive.downloadFile('a'), drive.downloadFile('a')];
    await settle();
    await Promise.all(both);
    assert.equal(requests, 2, 'switched off keeps the previous behaviour');

    enabled = true;
    both = [drive.downloadFile('a'), drive.downloadFile('a')];
    await settle();
    await Promise.all(both);
    assert.equal(requests, 3);
    const reopened = drive.downloadFile('a');
    await settle();
    await reopened;
    assert.equal(requests, 4, 'reopening checks access again');

    const old = drive.downloadFile('a');
    const denied = assert.rejects(old);
    await new Promise(resolve => setTimeout(resolve));
    drive.invalidateAccess();
    const next = drive.downloadFile('a');
    await settle();
    await denied;
    await next;
    assert.equal(requests, 6, 'another session never joins the old request');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
