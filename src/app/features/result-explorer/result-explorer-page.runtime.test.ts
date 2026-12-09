import '@angular/compiler';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Injector, runInInjectionContext, signal, ɵChangeDetectionScheduler as ChangeDetectionScheduler,
  ɵEffectScheduler as EffectScheduler, ɵMicrotaskEffectScheduler as MicrotaskEffectScheduler,
  ɵPendingTasksInternal as PendingTasksInternal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { StateService } from '../../core/services/state.service';
import { AuthService } from '../../core/services/auth.service';
import { ResultExplorerPageComponent } from './result-explorer-page.component';
import { ExplorerApiError, ResultExplorerApiService, type ExplorerBatch, type ExplorerDetail, type ExplorerFilters, type ExplorerPage, type ExplorerPublication, type ExplorerPublicationDetail, type ExplorerSampleFilters, type ExplorerSamplePublication, type ExplorerSamplePublicationPage } from './result-explorer-api.service';

function fixture(initialId?: string) {
  const uid = signal<string | null>('user-a');
  const permission = signal(true);
  const queryParamMap = new BehaviorSubject(convertToParamMap({ from: '2026-12-01', to: '2026-12-03' }));
  const paramMap = new BehaviorSubject(convertToParamMap(initialId ? { id: initialId } : {}));
  const calls: { filters: ExplorerFilters; signal: AbortSignal; resolve: (page: ExplorerPage<ExplorerBatch>) => void; reject: (error: Error) => void }[] = [];
  const sampleCalls: { filters: ExplorerSampleFilters; cursor: string | null; signal: AbortSignal; resolve: (page: ExplorerSamplePublicationPage) => void; reject: (error: Error) => void }[] = [];
  const detailCalls: string[] = [];
  const historyCalls: string[] = [];
  const navigated: unknown[] = [];
  const publicationCalls: { signal: AbortSignal; owner: string; series: string; version: number;
    resolve: (result: ExplorerPublicationDetail) => void }[] = [];
  const injector = Injector.create({ providers: [
    { provide: StateService, useValue: { sops: signal([]) } },
    { provide: AuthService, useValue: { currentUserUid: uid, hasPermission: () => permission() } },
    { provide: ActivatedRoute, useValue: { paramMap, queryParamMap } },
    { provide: Router, useValue: { navigate: async (...args: unknown[]) => { navigated.push(args); return true; } } },
    { provide: ResultExplorerApiService, useValue: { batches: (filters: ExplorerFilters, _cursor: unknown, request: AbortSignal) =>
      new Promise<ExplorerPage<ExplorerBatch>>((resolve, reject) => calls.push({ filters, signal: request, resolve, reject })),
      samplePublications: (filters: ExplorerSampleFilters, cursor: string | null, request: AbortSignal) =>
        new Promise<ExplorerSamplePublicationPage>((resolve, reject) => sampleCalls.push({ filters, cursor, signal: request, resolve, reject })),
      batch: async (id: string): Promise<ExplorerDetail> => {
        detailCalls.push(id);
        return { batch: page(id).items[0], samples: [], publications: [], historyOwners: [{ id, master: false }], warnings: [] };
      },
      history: async (_id: string, owner: string): Promise<ExplorerPage<ExplorerPublication>> => {
        historyCalls.push(owner);
        return { items: [], nextCursor: null, hasMore: false, completeness: 'complete', warnings: [] };
      },
      currentPublication: (_id: string, owner: string, series: string, version: number, request: AbortSignal) =>
        new Promise<ExplorerPublicationDetail>(resolve =>
          publicationCalls.push({ signal: request, owner, series, version, resolve })) } },
    { provide: ChangeDetectionScheduler, useValue: { notify() {}, runningTick: false } },
    PendingTasksInternal, { provide: EffectScheduler, useClass: MicrotaskEffectScheduler },
  ] });
  const component = runInInjectionContext(injector, () => new ResultExplorerPageComponent());
  const flush = () => injector.get(EffectScheduler).flush();
  component.setOffline(false);
  flush();
  const search = () => {
    component.choosePreset('dates');
    component.step.set(3);
    component.applyFilters();
  };
  return { component, search, uid, permission, paramMap, queryParamMap, calls, sampleCalls, detailCalls, historyCalls, publicationCalls, navigated, flush, destroy: () => injector.destroy() };
}

function page(id: string): ExplorerPage<ExplorerBatch> {
  return { items: [{ requestId: id, batchCode: id, sopId: '', sopName: '', analyst: '', effectiveDate: null,
    dateSource: null, sampleCount: 1 }], nextCursor: null, hasMore: false, completeness: 'complete', warnings: [] };
}

test('current publication selection uses owner, series and version and clears warnings on tab change', async () => {
  const f = fixture();
  try {
    const report: ExplorerPublication = { ownerRequestId: 'owner', seriesId: 'group', historyId: null, version: 2,
      samples: ['S1'], pdfUrl: 'https://drive.google.com/file/d/abcdefghijk/view', publishedAt: null, stale: false, sourceKind: 'pdf-only' };
    const historical = { ...report, historyId: 'v2_group' };
    f.component.selected.set('child');
    f.component.detail.set({ batch: page('child').items[0], samples: ['S1'], publications: [report], historyOwners: [], warnings: [] });
    const pending = f.component.openPublication(report);
    const call = f.publicationCalls[0];
    assert.deepEqual([call.owner, call.series, call.version], ['owner', 'group', 2]);
    f.component.switchTab('qc');
    assert.equal(call.signal.aborted, true);
    call.resolve({ publication: historical, results: [], qc: [], warnings: [{ code: 'OLD', message: 'old' }] });
    await pending;
    assert.equal(f.component.selectedPublication(), null);
    assert.deepEqual(f.component.publicationWarnings(), []);
    f.component.switchTab('pdf');
    const selected = f.component.openPublication(report);
    f.publicationCalls[1].resolve({ publication: historical, results: [], qc: [], warnings: [{ code: 'SNAPSHOT_UNVERIFIED', message: 'PDF-only' }] });
    await selected;
    assert.equal(f.component.selectedPublication()?.historyId, 'v2_group');
    assert.equal(f.component.publicationWarnings()[0].code, 'SNAPSHOT_UNVERIFIED');
    f.component.closePublication();
    assert.deepEqual(f.component.publicationWarnings(), []);
  } finally { f.destroy(); }
});

test('deep links read only the selected batch and an empty history loads once', async () => {
  const f = fixture('direct');
  try {
    await Promise.resolve();
    assert.deepEqual(f.detailCalls, ['direct']);
    assert.equal(f.calls.length, 0);
    f.component.switchTab('history');
    await Promise.resolve();
    f.component.switchTab('pdf');
    f.component.switchTab('history');
    assert.deepEqual(f.historyCalls, ['direct']);
    await f.component.loadHistory(false);
    assert.deepEqual(f.historyCalls, ['direct', 'direct']);
    f.paramMap.next(convertToParamMap({}));
    assert.equal(f.calls.length, 0);
  } finally { f.destroy(); }
});

test('result and QC tabs use the same selected version and do not load it twice', async () => {
  const f = fixture('batch');
  try {
    await Promise.resolve();
    const base: ExplorerPublication = { ownerRequestId: 'batch', seriesId: 'group', historyId: null, version: 1,
      samples: ['S1'], pdfUrl: 'https://drive.google.com/file/d/abcdefghijk/view', publishedAt: null, stale: false, sourceKind: 'pdf-only' };
    for (const version of [1, 2]) {
      const report = { ...base, version };
      const pending = f.component.openPublication(report, 'results');
      const result = { label: 'S1', analyte: 'Trifluralin', unit: 'µg/kg', value: version === 1 ? '0' : 'ND' };
      const qc = { ...result, label: 'Blank' };
      f.publicationCalls[version - 1].resolve({ publication: { ...report, historyId: `v${version}_group`, sourceKind: 'published-values' },
        results: [result], qc: [qc], warnings: [] });
      await pending;
      assert.equal(f.component.tab(), 'results');
      assert.deepEqual(f.component.resultValues(), [result]);
      f.component.switchTab('qc');
      assert.equal(f.component.selectedPublication()?.version, version);
      assert.deepEqual(f.component.qcValues(), [qc]);
      assert.equal(f.publicationCalls.length, version);
    }
  } finally { f.destroy(); }
});

test('switching accounts immediately hides previous results and discards aborted responses', async () => {
  const f = fixture();
  try {
    assert.equal(f.calls.length, 0);
    f.search();
    assert.equal(f.calls.length, 1);
    f.calls[0].resolve({ ...page('old-account'), nextCursor: 'next', hasMore: true });
    await Promise.resolve();
    assert.equal(f.component.batches()[0]?.requestId, 'old-account');
    void f.component.loadList(true);
    const oldRequest = f.calls[1];
    assert.equal(f.component.batches()[0]?.requestId, 'old-account');
    f.uid.set('user-b');
    assert.equal(f.component.allowed(), false);
    f.flush();
    assert.equal(oldRequest.signal.aborted, true);
    assert.deepEqual(f.component.batches(), []);
    assert.equal(f.component.allowed(), true);
    oldRequest.resolve(page('late-old-account'));
    assert.equal(f.calls.length, 2);
    f.search();
    f.calls[2].resolve(page('new-account'));
    await Promise.resolve();
    assert.deepEqual(f.component.batches().map(item => item.requestId), ['new-account']);
  } finally { f.destroy(); }
});

test('API bypasses the service worker and discards an error body resolved after account switch', async () => {
  const uid = signal<string | null>('user-a');
  const injector = Injector.create({ providers: [
    { provide: AuthService, useValue: { currentUserUid: uid, getIdToken: async () => 'fixture-token' } },
  ] });
  const api = runInInjectionContext(injector, () => new ResultExplorerApiService());
  const originalFetch = globalThis.fetch;
  let resolveBody!: (body: unknown) => void;
  let bodyStarted!: () => void;
  const started = new Promise<void>(resolve => { bodyStarted = resolve; });
  const body = new Promise<unknown>(resolve => { resolveBody = resolve; });
  const controller = new AbortController();
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /^\/api\/result-explorer\?/);
    assert.equal(options?.method, 'GET');
    assert.equal(options?.cache, 'no-store');
    assert.equal(new Headers(options?.headers).get('ngsw-bypass'), 'true');
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer fixture-token');
    assert.equal(options?.signal, controller.signal);
    const response = new Response(null, { status: 403 });
    response.json = () => { bodyStarted(); return body; };
    return response;
  };
  try {
    const request = api.batches({ from: '2026-12-01', to: '2026-12-03', search: '' }, null, controller.signal);
    await started;
    uid.set('user-b');
    resolveBody({ error: 'denied for user-a' });
    await assert.rejects(request, { name: 'AbortError' });
  } finally {
    globalThis.fetch = originalFetch;
    injector.destroy();
  }
});

test('wizard edits and reconnects never trigger list reads before confirmation', async () => {
  const f = fixture();
  try {
    f.component.choosePreset('samples');
    f.component.updateFilter('samples', 'A, B');
    f.component.applyFilters();
    assert.equal(f.calls.length, 0);
    f.component.step.set(3);
    f.component.applyFilters();
    f.component.editConditions();
    assert.equal(f.calls[0].signal.aborted, true);
    assert.equal(f.calls.length, 1);
    f.search();
    f.calls[1].resolve(page('new-filter'));
    f.calls[0].resolve(page('old-filter'));
    await Promise.resolve();
    assert.deepEqual(f.component.batches().map(item => item.requestId), ['new-filter']);
    f.component.setOffline(true);
    assert.equal(f.component.allowed(), false);
    assert.deepEqual(f.component.batches(), []);
    f.component.setOffline(false);
    f.flush();
    assert.equal(f.calls.length, 2);
    assert.equal(f.component.allowed(), true);
  } finally { f.destroy(); }
});

test('wizard defaults to this month and sends the selected scope only for valid dates', () => {
  const f = fixture();
  try {
    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    const from = today.slice(0, 7) + '-01';
    assert.deepEqual(f.component.filters(), { from, to: today, search: '' });
    f.component.scope.set('unfinished');
    f.component.updateFilter('to', '2099-01-01');
    f.search();
    assert.equal(f.calls.length, 0);
    f.component.chooseMonth();
    f.search();
    assert.deepEqual(f.calls[0].filters, { from, to: today, search: '', scope: 'unfinished' });
  } finally { f.destroy(); }
});

test('server denial clears results until retry and local permission revocation hides data immediately', async () => {
  const f = fixture();
  try {
    f.search();
    f.calls[0].reject(new ExplorerApiError(403, 'denied'));
    await Promise.resolve();
    assert.equal(f.component.denied(), true);
    assert.equal(f.component.allowed(), false);
    f.flush();
    assert.deepEqual(f.component.batches(), []);
    f.component.retryAccess();
    f.flush();
    assert.equal(f.calls.length, 1);
    f.search();
    assert.equal(f.calls.length, 2);
    f.calls[1].resolve(page('allowed'));
    await Promise.resolve();
    f.permission.set(false);
    assert.equal(f.component.allowed(), false);
    f.flush();
    assert.deepEqual(f.component.batches(), []);
  } finally { f.destroy(); }
});

test('switching search modes preserves pending confirmed searches without triggering new reads', async () => {
  const f = fixture();
  try {
    f.search();
    const batchRequest = f.calls[0];
    f.component.setMode('sample');
    f.component.updateSampleQuery('L2207');
    f.component.applySampleSearch();
    const sampleRequest = f.sampleCalls[0];
    f.component.setMode('batches');
    assert.equal(f.component.listBusy(), true);
    assert.equal(f.component.sampleBusy(), true);
    assert.equal(batchRequest.signal.aborted, false);
    assert.equal(sampleRequest.signal.aborted, false);
    batchRequest.resolve(page('batch-1'));
    sampleRequest.resolve({ sample: 'L2207', items: [], nextCursor: null, hasMore: false,
      completeness: 'complete', warnings: [], scan: { from: '2026-12-01', to: '2026-12-09',
        checkedFrom: '2026-12-01', remainingTo: null } });
    await Promise.resolve();
    assert.equal(f.component.listBusy(), false);
    assert.deepEqual(f.component.batches().map(item => item.requestId), ['batch-1']);
    f.component.setMode('sample');
    assert.equal(f.component.sampleBusy(), false);
    assert.equal(f.component.sampleConfirmed(), true);
    assert.equal(f.component.sampleScan()?.checkedFrom, '2026-12-01');
    assert.equal(f.calls.length, 1);
    assert.equal(f.sampleCalls.length, 1);
  } finally { f.destroy(); }
});

test('sample publications mode validates exact single sample, paginates partial scans, preserves reruns, and aborts on account switch or offline', async () => {
  const f = fixture();
  const sampleRow = (requestId: string, batchCode: string, version: number): ExplorerSamplePublication => ({
    rowKey: `${requestId}:${requestId}:all:${version}:pdf`,
    sampleCode: 'L2207',
    requestId,
    batchCode,
    sopId: 'SOP-03',
    sopName: 'Trifluralin GC-MS',
    analyst: 'KTV An',
    effectiveDate: '2026-12-05',
    dateSource: 'analysisDate',
    ownerRequestId: requestId,
    isMasterPublication: false,
    seriesId: 'all',
    groupLabel: 'Phiếu toàn mẻ',
    version,
    publishedAt: '2026-12-05T10:00:00Z',
    pdfUrl: 'https://drive.google.com/file/d/abcdefghijk/view',
    stale: false,
    sampleCount: 3,
    sourceKind: 'pdf-only',
  });

  try {
    f.component.setMode('sample');
    assert.ok(f.component.sampleValidation());
    f.component.updateSampleQuery('L2207, L2208');
    assert.ok(f.component.sampleValidation());
    f.component.applySampleSearch();
    assert.equal(f.sampleCalls.length, 0);

    f.component.updateSampleQuery('  L2207  ');
    assert.equal(f.component.sampleValidation(), '');
    f.component.applySampleSearch();
    assert.equal(f.sampleCalls.length, 1);
    assert.equal(f.sampleCalls[0].filters.sample, 'L2207');
    assert.equal(f.sampleCalls[0].cursor, null);

    // Page 1: partial scan with first batch publication
    f.sampleCalls[0].resolve({
      sample: 'L2207',
      items: [sampleRow('req-1', 'B-01', 2)],
      nextCursor: 'cur-2',
      hasMore: true,
      completeness: 'partial',
      scan: { from: '2026-12-01', to: '2026-12-09', checkedFrom: '2026-12-05', remainingTo: '2026-12-04' },
      warnings: [{ code: 'READ_BUDGET', message: 'Lượt này đã chạm giới hạn đọc.' },
        { code: 'UNCOVERED_MATCHING_BATCH', message: 'Chưa có phiếu xác minh phạm vi.' }],
    });
    await Promise.resolve();
    assert.equal(f.component.samplePartial(), true);
    assert.equal(f.component.samplePublications().length, 1);

    // Load more appends rerun batch without losing batch 1
    void f.component.loadSamplePublications(true);
    assert.equal(f.sampleCalls.length, 2);
    assert.equal(f.sampleCalls[1].cursor, 'cur-2');
    f.sampleCalls[1].resolve({
      sample: 'L2207',
      items: [{ ...sampleRow('req-1', 'B-01', 2), requestId: 'another-child', batchCode: 'DUPLICATE' },
        sampleRow('req-2', 'B-02-RERUN', 1)],
      nextCursor: null,
      hasMore: false,
      completeness: 'complete',
      scan: { from: '2026-12-01', to: '2026-12-09', checkedFrom: '2026-12-01', remainingTo: null },
      warnings: [{ code: 'SCOPE_UNVERIFIED', message: 'Chưa xác minh phạm vi.' }],
    });
    await Promise.resolve();
    assert.deepEqual(f.component.samplePublications().map(r => r.batchCode), ['B-01', 'B-02-RERUN']);
    assert.equal(f.component.samplePartial(), false);
    assert.deepEqual(f.component.sampleWarnings().map(w => w.code), ['UNCOVERED_MATCHING_BATCH', 'SCOPE_UNVERIFIED']);

    // Opening source navigates to batch detail in completed scope
    f.component.openSampleSource(f.component.samplePublications()[1]);
    assert.deepEqual(f.navigated.at(-1), [['/result-explorer'], { queryParams: { batch: 'req-2', scope: 'completed' } }]);

    // Switching account aborts in-flight sample search and clears loaded rows immediately
    void f.component.loadSamplePublications(false);
    assert.deepEqual(f.component.sampleWarnings(), []);
    const inFlight = f.sampleCalls[2];
    f.uid.set('user-b');
    f.flush();
    assert.equal(inFlight.signal.aborted, true);
    assert.deepEqual(f.component.samplePublications(), []);
    assert.equal(f.component.sampleConfirmed(), false);
  } finally { f.destroy(); }
});
