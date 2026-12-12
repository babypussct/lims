import '@angular/compiler';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Injector,
  runInInjectionContext,
  signal,
  ɵChangeDetectionScheduler as ChangeDetectionScheduler,
  ɵEffectScheduler as EffectScheduler,
  ɵMicrotaskEffectScheduler as MicrotaskEffectScheduler,
  ɵPendingTasksInternal as PendingTasksInternal,
} from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { StateService } from '../../core/services/state.service';
import { AuthService } from '../../core/services/auth.service';
import { MasterTargetService } from '../targets/master-target.service';
import { ResultExplorerPageComponent } from './result-explorer-page.component';
import {
  ExplorerApiError,
  ResultExplorerApiService,
  type ExplorerBatch,
  type ExplorerDetail,
  type ExplorerFilters,
  type ExplorerPage,
  type ExplorerPublication,
  type ExplorerPublicationDetail,
  type ExplorerSampleFilters,
  type ExplorerSamplePublication,
  type ExplorerSamplePublicationPage,
  type ExplorerScope,
} from './result-explorer-api.service';

interface FixtureOptions {
  initialId?: string;
  initialScope?: ExplorerScope;
  canViewUnfinished?: boolean;
  stateSops?: { id: string; name: string }[];
  masterTargetFactory?: () => Promise<{ id: string; name: string }[]>;
  detailFactory?: (id: string, scope: ExplorerScope) => ExplorerDetail;
}

function makeBatchPage(id: string, completed = true): ExplorerPage<ExplorerBatch> {
  return {
    items: [{
      requestId: id,
      completed,
      batchCode: id,
      sopId: 'SOP-03',
      sopName: 'Trifluralin GC-MS',
      analyst: 'KTV An',
      effectiveDate: '2026-12-05',
      dateSource: 'analysisDate',
      sampleCount: 2,
    }],
    nextCursor: null,
    hasMore: false,
    completeness: 'complete',
    warnings: [],
  };
}

function makePub(overrides: Partial<ExplorerPublication> = {}): ExplorerPublication {
  return {
    ownerRequestId: 'owner-1',
    seriesId: 'group-a',
    historyId: null,
    version: 2,
    groupLabel: 'Nhóm A',
    samples: ['L2207', 'L2208'],
    pdfUrl: 'https://drive.google.com/file/d/abcdefghijk/view',
    publishedAt: '2026-12-05T10:00:00Z',
    stale: false,
    sourceKind: 'pdf-only',
    ...overrides,
  };
}

function makeSampleRow(
  requestId: string,
  batchCode: string,
  version: number | null,
  overrides: Partial<ExplorerSamplePublication> = {}
): ExplorerSamplePublication {
  return {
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
    ...overrides,
  };
}

function fixture(options: FixtureOptions = {}) {
  const uid = signal<string | null>('user-a');
  const permission = signal(true);
  const sopViewPermission = signal(options.canViewUnfinished ?? true);
  const queryParamMap = new BehaviorSubject(
    convertToParamMap({
      ...(options.initialScope ? { scope: options.initialScope } : {}),
    })
  );
  const paramMap = new BehaviorSubject(
    convertToParamMap(options.initialId ? { id: options.initialId } : {})
  );
  const calls: {
    filters: ExplorerFilters;
    cursor: string | null;
    signal: AbortSignal;
    resolve: (page: ExplorerPage<ExplorerBatch>) => void;
    reject: (error: Error) => void;
  }[] = [];
  const sampleCalls: {
    filters: ExplorerSampleFilters;
    cursor: string | null;
    signal: AbortSignal;
    resolve: (page: ExplorerSamplePublicationPage) => void;
    reject: (error: Error) => void;
  }[] = [];
  const detailCalls: { id: string; scope: ExplorerScope }[] = [];
  const historyCalls: string[] = [];
  const catalogCalls: AbortSignal[] = [];
  let masterTargetLoads = 0;
  const analytesSignal = signal<{ id: string; name: string; default_unit?: string; _isDeleted?: boolean }[]>([]);
  const navigated: unknown[] = [];
  const publicationCalls: {
    signal: AbortSignal;
    owner: string;
    series: string;
    version: number;
    resolve: (result: ExplorerPublicationDetail) => void;
    reject: (error: Error) => void;
  }[] = [];

  const injector = Injector.create({
    providers: [
      { provide: StateService, useValue: { sops: signal(options.stateSops ?? [{ id: 'SOP-03', name: 'Trifluralin GC-MS' }]) } },
      {
        provide: MasterTargetService,
        useValue: {
          analytes: analytesSignal,
          getAll: async () => {
            masterTargetLoads++;
            const items = options.masterTargetFactory ? await options.masterTargetFactory() : [
              { id: 'trifluralin', name: 'Trifluralin', default_unit: 'µg/kg' },
              { id: 'deleted-analyte', name: 'Deleted', _isDeleted: true },
            ];
            analytesSignal.set(items);
            return items;
          },
        },
      },
      {
        provide: AuthService,
        useValue: {
          currentUserUid: uid,
          hasPermission: (perm: string) => (perm === 'sop_view' ? sopViewPermission() : permission()),
        },
      },
      { provide: ActivatedRoute, useValue: { paramMap, queryParamMap } },
      {
        provide: Router,
        useValue: {
          navigate: async (...args: unknown[]) => {
            navigated.push(args);
            const extras = args[1] as { queryParams?: Record<string, string> } | undefined;
            queryParamMap.next(convertToParamMap(extras?.queryParams ?? {}));
            return true;
          },
        },
      },
      {
        provide: ResultExplorerApiService,
        useValue: {
          catalog: async (request: AbortSignal) => {
            catalogCalls.push(request);
            return { sops: [{ id: 'SOP-01', name: 'Fipronil' }, { id: 'SOP-03', name: 'Trifluralin GC-MS' }] };
          },
          batches: (filters: ExplorerFilters, cursor: string | null, request: AbortSignal) =>
            new Promise<ExplorerPage<ExplorerBatch>>((resolve, reject) =>
              calls.push({ filters, cursor, signal: request, resolve, reject })
            ),
          samplePublications: (filters: ExplorerSampleFilters, cursor: string | null, request: AbortSignal) =>
            new Promise<ExplorerSamplePublicationPage>((resolve, reject) =>
              sampleCalls.push({ filters, cursor, signal: request, resolve, reject })
            ),
          batch: async (id: string, _signal: AbortSignal, scope: ExplorerScope = 'completed'): Promise<ExplorerDetail> => {
            detailCalls.push({ id, scope });
            if (options.detailFactory) return options.detailFactory(id, scope);
            return {
              batch: makeBatchPage(id, scope !== 'unfinished').items[0],
              samples: scope === 'unfinished' ? [] : ['L2207'],
              publications: [],
              historyOwners: scope === 'unfinished' ? [] : [{ id, master: false }],
              warnings: [],
            };
          },
          history: async (_id: string, owner: string): Promise<ExplorerPage<ExplorerPublication>> => {
            historyCalls.push(owner);
            return { items: [], nextCursor: null, hasMore: false, completeness: 'complete', warnings: [] };
          },
          currentPublication: (
            _id: string,
            owner: string,
            series: string,
            version: number,
            request: AbortSignal
          ) =>
            new Promise<ExplorerPublicationDetail>((resolve, reject) =>
              publicationCalls.push({ signal: request, owner, series, version, resolve, reject })
            ),
          publication: (
            _id: string,
            owner: string,
            historyId: string,
            request: AbortSignal
          ) =>
            new Promise<ExplorerPublicationDetail>((resolve, reject) =>
              publicationCalls.push({ signal: request, owner, series: historyId, version: 0, resolve, reject })
            ),
        },
      },
      { provide: ChangeDetectionScheduler, useValue: { notify() {}, runningTick: false } },
      PendingTasksInternal,
      { provide: EffectScheduler, useClass: MicrotaskEffectScheduler },
    ],
  });

  const component = runInInjectionContext(injector, () => new ResultExplorerPageComponent());
  const facade = component.facade;
  const flush = () => injector.get(EffectScheduler).flush();
  facade.setOffline(false);
  flush();

  return {
    component,
    facade,
    uid,
    permission,
    sopViewPermission,
    paramMap,
    queryParamMap,
    calls,
    sampleCalls,
    detailCalls,
    historyCalls,
    catalogCalls,
    getMasterTargetLoads: () => masterTargetLoads,
    publicationCalls,
    navigated,
    flush,
    destroy: () => injector.destroy(),
  };
}

test('initial open triggers zero list reads; draft edits keep old results and load-more uses applied filters', async () => {
  const f = fixture();
  try {
    assert.equal(f.calls.length, 0);
    assert.equal(f.sampleCalls.length, 0);
    assert.equal(f.facade.batchConfirmed(), false);

    // Editing draft never calls API
    f.facade.updateBatchSearch('trifluralin');
    f.facade.addBatchTokens('sops', 'SOP-03');
    f.facade.applyBatchDatePreset('30d');
    assert.equal(f.calls.length, 0);

    // Explicit submit fires exactly 1 request
    f.facade.submitBatchSearch();
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].filters.search, 'trifluralin');
    assert.equal(f.calls[0].filters.sops, 'SOP-03');
    assert.equal(f.facade.batchDirty(), false);

    f.calls[0].resolve({
      ...makeBatchPage('batch-1'),
      nextCursor: 'cursor-1',
      hasMore: true,
    });
    await Promise.resolve();
    assert.equal(f.facade.batches().length, 1);

    // Editing draft marks dirty without clearing loaded list or firing API
    f.facade.updateBatchSearch('changed-draft');
    f.facade.addBatchTokens('samples', 'NEW-SAMPLE');
    assert.equal(f.facade.batchDirty(), true);
    assert.equal(f.facade.batches().length, 1);
    assert.equal(f.calls.length, 1);

    // Load-more MUST use applied filters (old), NOT edited draft, and block double clicks
    void f.facade.loadBatches(true);
    void f.facade.loadBatches(true); // double-click blocked
    assert.equal(f.calls.length, 2);
    assert.equal(f.calls[1].cursor, 'cursor-1');
    assert.equal(f.calls[1].filters.search, 'trifluralin');
    assert.equal(f.calls[1].filters.samples, undefined);

    // Failure on load-more preserves existing list & cursor so user can retry
    f.calls[1].reject(new ExplorerApiError(503, 'Tạm gián đoạn'));
    await Promise.resolve();
    assert.equal(f.facade.batchError(), 'Tạm gián đoạn');
    assert.equal(f.facade.batches().length, 1);
    assert.equal(f.facade.batchCursor(), 'cursor-1');

    // Retry succeeds and appends page 2
    void f.facade.loadBatches(true);
    assert.equal(f.calls.length, 3);
    f.calls[2].resolve({ ...makeBatchPage('batch-2'), nextCursor: null, hasMore: false });
    await Promise.resolve();
    assert.deepEqual(f.facade.batches().map(b => b.requestId), ['batch-1', 'batch-2']);
    assert.equal(f.facade.batchCursor(), null);
  } finally {
    f.destroy();
  }
});

test('consecutive empty pages with cursor continue to allow scanning', async () => {
  const f = fixture();
  try {
    f.facade.submitBatchSearch();
    f.calls[0].resolve({ items: [], nextCursor: 'cur-2', hasMore: true, completeness: 'partial', warnings: [] });
    await Promise.resolve();
    assert.equal(f.facade.batches().length, 0);
    assert.equal(f.facade.batchCursor(), 'cur-2');

    void f.facade.loadBatches(true);
    f.calls[1].resolve({ items: [], nextCursor: 'cur-3', hasMore: true, completeness: 'partial', warnings: [] });
    await Promise.resolve();
    assert.equal(f.facade.batches().length, 0);
    assert.equal(f.facade.batchCursor(), 'cur-3');

    void f.facade.loadBatches(true);
    f.calls[2].resolve({ ...makeBatchPage('found-on-p3'), nextCursor: null, hasMore: false });
    await Promise.resolve();
    assert.deepEqual(f.facade.batches().map(b => b.requestId), ['found-on-p3']);
  } finally {
    f.destroy();
  }
});

test('switching modes keeps independent date drafts and preserves in-flight searches without extra reads', async () => {
  const f = fixture();
  try {
    f.facade.applyBatchDatePreset('7d');
    f.facade.submitBatchSearch();
    const batchReq = f.calls[0];

    f.facade.setMode('sample');
    f.facade.applySampleDatePreset('90d');
    // Batch draft date must remain untouched (independent drafts)
    assert.notEqual(f.facade.batchDraft().from, f.facade.sampleDraft().from);

    f.facade.updateSampleQuery('L2207');
    f.facade.submitSampleSearch();
    const sampleReq = f.sampleCalls[0];

    f.facade.setMode('batches');
    assert.equal(f.facade.batchBusy(), true);
    assert.equal(f.facade.sampleBusy(), true);
    assert.equal(batchReq.signal.aborted, false);
    assert.equal(sampleReq.signal.aborted, false);

    batchReq.resolve(makeBatchPage('batch-1'));
    sampleReq.resolve({
      sample: 'L2207',
      items: [makeSampleRow('req-1', 'B-01', 2)],
      nextCursor: null,
      hasMore: false,
      completeness: 'complete',
      warnings: [],
      scan: { from: '2026-12-01', to: '2026-12-11', checkedFrom: '2026-12-01', remainingTo: null },
    });
    await Promise.resolve();

    assert.equal(f.facade.batchBusy(), false);
    assert.deepEqual(f.facade.batches().map(b => b.requestId), ['batch-1']);
    f.facade.setMode('sample');
    assert.equal(f.facade.sampleBusy(), false);
    assert.equal(f.facade.samplePublications().length, 1);
    assert.equal(f.calls.length, 1);
    assert.equal(f.sampleCalls.length, 1);
  } finally {
    f.destroy();
  }
});

test('switching Results to QC while publication is loading shares 1 request and keeps user on QC tab', async () => {
  const pub = makePub();
  const f = fixture({
    initialId: 'batch-1',
    detailFactory: id => ({
      batch: makeBatchPage(id).items[0],
      samples: ['L2207', 'L2208'],
      publications: [pub],
      historyOwners: [{ id, master: false }],
      warnings: [],
    }),
  });
  try {
    await Promise.resolve();
    // Single valid publication auto-loads on entering results tab
    f.facade.switchTab('results');
    assert.equal(f.facade.tab(), 'results');
    assert.equal(f.publicationCalls.length, 1);
    assert.equal(f.facade.publicationBusy(), true);

    // User switches to QC while still loading -> MUST NOT abort or fire a 2nd request
    f.facade.switchTab('qc');
    assert.equal(f.facade.tab(), 'qc');
    assert.equal(f.publicationCalls[0].signal.aborted, false);
    assert.equal(f.publicationCalls.length, 1);

    // Resolve -> user MUST remain on QC tab and see both result/QC data without refetching
    const resultRow = { label: 'L2207', analyte: 'Trifluralin', value: '0', unit: 'µg/kg' };
    f.publicationCalls[0].resolve({
      publication: { ...pub, historyId: 'v2_group-a', sourceKind: 'published-values' },
      results: [resultRow],
      qc: [],
      warnings: [{ code: 'QC_UNVERIFIED', message: 'Chưa thể hiển thị số liệu QC của phiên bản này.' }],
    });
    await Promise.resolve();

    assert.equal(f.facade.tab(), 'qc');
    assert.equal(f.facade.publicationBusy(), false);
    assert.deepEqual(f.facade.resultValues(), [resultRow]);
    // QC_UNVERIFIED stays isolated from generalWarnings so verified Results are untainted
    assert.equal(f.facade.publicationWarningBuckets().qcWarnings.length, 1);
    assert.equal(f.facade.publicationWarningBuckets().generalWarnings.length, 0);

    // Switching back to results reuses already-loaded publication (0 new requests)
    f.facade.switchTab('results');
    assert.equal(f.publicationCalls.length, 1);

    // Local filter does not trigger any API calls
    f.facade.detailLocalFilter.set('trifluralin');
    assert.equal(f.facade.filteredResultValues().length, 1);
    assert.equal(f.publicationCalls.length, 1);
  } finally {
    f.destroy();
  }
});

test('multiple publications do not auto-pick; sample source context selects exact matching publication without leaking to URL', async () => {
  const pubA = makePub({ ownerRequestId: 'req-1', seriesId: 'series-a', version: 2, samples: ['L2207'] });
  const pubB = makePub({ ownerRequestId: 'req-1', seriesId: 'series-b', version: 2, samples: ['L2209'], pdfUrl: 'https://drive.google.com/file/d/bbbbbb/view' });
  const f = fixture({
    detailFactory: id => ({
      batch: makeBatchPage(id).items[0],
      samples: ['L2207', 'L2209'],
      publications: [pubA, pubB],
      historyOwners: [{ id, master: false }],
      warnings: [],
    }),
  });
  try {
    // Open batch directly from batches mode -> 2 publications -> NO auto-select
    f.facade.selectBatch('req-1');
    await Promise.resolve();
    f.facade.switchTab('results');
    assert.equal(f.publicationCalls.length, 0);
    assert.equal(f.facade.selectedPublication(), null);

    // Open from sample publication row -> preserves context in RAM, NOT in URL queryParams
    f.facade.selectBatch('');
    await Promise.resolve();
    const row = makeSampleRow('req-1', 'B-01', 2, {
      ownerRequestId: 'req-1',
      seriesId: 'series-a',
      pdfUrl: pubA.pdfUrl,
      sampleCode: 'L2207',
    });
    f.facade.openSampleSource(row);
    const lastNav = f.navigated.at(-1) as [string[], { queryParams: Record<string, string> }];
    assert.deepEqual(lastNav[1].queryParams, { batch: 'req-1', scope: 'completed' });
    assert.equal('sample' in lastNav[1].queryParams, false);

    await Promise.resolve();
    assert.equal(f.facade.matchedSourcePublication()?.seriesId, 'series-a');

    // Entering Results now auto-loads ONLY the exact matched publication (series-a, v2)
    f.facade.switchTab('results');
    assert.equal(f.publicationCalls.length, 1);
    assert.equal(f.publicationCalls[0].series, 'series-a');
    assert.equal(f.publicationCalls[0].version, 2);
  } finally {
    f.destroy();
  }
});

test('approved unfinished batch shows metadata only and never calls publication or history APIs', async () => {
  const f = fixture({
    initialId: 'approved-1',
    initialScope: 'unfinished',
  });
  try {
    await Promise.resolve();
    assert.deepEqual(f.detailCalls, [{ id: 'approved-1', scope: 'unfinished' }]);
    assert.equal(f.facade.isApprovedUnfinished(), true);

    f.facade.switchTab('results');
    f.facade.switchTab('qc');
    f.facade.switchTab('history');
    assert.equal(f.facade.tab(), 'pdf');
    assert.equal(f.publicationCalls.length, 0);
    assert.equal(f.historyCalls.length, 0);
  } finally {
    f.destroy();
  }
});

test('legacy single PDF-only publication selects directly without API call; 422 falls back cleanly to PDF-only', async () => {
  const legacyPub = makePub({ seriesId: null, version: null, groupLabel: 'Phiếu toàn mẻ' });
  const f1 = fixture({
    initialId: 'legacy-1',
    detailFactory: id => ({
      batch: makeBatchPage(id).items[0],
      samples: ['L2207'],
      publications: [legacyPub],
      historyOwners: [],
      warnings: [],
    }),
  });
  try {
    await Promise.resolve();
    f1.facade.switchTab('results');
    assert.equal(f1.publicationCalls.length, 0);
    assert.equal(f1.facade.selectedPublication(), legacyPub);
    assert.equal(f1.facade.publicationWarningBuckets().generalWarnings[0]?.code, 'SNAPSHOT_UNVERIFIED');
  } finally {
    f1.destroy();
  }

  const currentPub = makePub();
  const f2 = fixture({
    initialId: 'batch-422',
    detailFactory: id => ({
      batch: makeBatchPage(id).items[0],
      samples: ['L2207'],
      publications: [currentPub],
      historyOwners: [],
      warnings: [],
    }),
  });
  try {
    await Promise.resolve();
    const pending = f2.facade.openPublication(currentPub, 'results');
    f2.publicationCalls[0].reject(new ExplorerApiError(422, 'Chưa tìm thấy lịch sử khớp.'));
    await pending;
    assert.equal(f2.facade.publicationError(), '');
    assert.equal(f2.facade.selectedPublication(), currentPub);
    assert.equal(f2.facade.publicationWarningBuckets().generalWarnings[0]?.code, 'SNAPSHOT_UNVERIFIED');
  } finally {
    f2.destroy();
  }
});

test('deep links read only detail and empty history caches per owner; mobile back preserves list and scroll', async () => {
  const f = fixture({ initialId: 'direct' });
  try {
    await Promise.resolve();
    assert.deepEqual(f.detailCalls, [{ id: 'direct', scope: 'completed' }]);
    assert.equal(f.calls.length, 0);

    f.facade.switchTab('history');
    await Promise.resolve();
    f.facade.switchTab('pdf');
    f.facade.switchTab('history');
    assert.deepEqual(f.historyCalls, ['direct']);

    // Save scroll, open batch, go back -> scroll preserved
    f.facade.saveListScroll(420, 'batches');
    f.facade.selectBatch('');
    await Promise.resolve();
    assert.equal(f.facade.getListScroll('batches'), 420);
  } finally {
    f.destroy();
  }
});

test('switching accounts, server 403, permission revocation, and offline clear sensitive data and discard late responses', async () => {
  const f = fixture();
  try {
    f.facade.updateBatchSearch('L2207');
    f.facade.submitBatchSearch();
    f.calls[0].resolve({ ...makeBatchPage('old-account'), nextCursor: 'next', hasMore: true });
    await Promise.resolve();

    void f.facade.loadBatches(true);
    const inFlight = f.calls[1];

    // Switch UID -> immediately aborts & clears everything including draft search
    f.uid.set('user-b');
    assert.equal(f.facade.allowed(), false);
    f.flush();
    assert.equal(inFlight.signal.aborted, true);
    assert.deepEqual(f.facade.batches(), []);
    assert.equal(f.facade.batchDraft().search, '');
    assert.equal(f.facade.allowed(), true);

    // Late response from old account is ignored
    inFlight.resolve(makeBatchPage('late-old-account'));
    await Promise.resolve();
    assert.deepEqual(f.facade.batches(), []);

    // Server 403 denies and wipes until retry
    f.facade.submitBatchSearch();
    f.calls[2].reject(new ExplorerApiError(403, 'denied'));
    await Promise.resolve();
    assert.equal(f.facade.denied(), true);
    assert.equal(f.facade.allowed(), false);
    f.flush();
    assert.deepEqual(f.facade.batches(), []);

    f.facade.retryAccess();
    f.flush();
    assert.equal(f.facade.allowed(), true);
    // Re-enabling access does NOT auto-query
    assert.equal(f.calls.length, 3);

    // Offline clears immediately and reconnect does NOT auto-query
    f.facade.submitBatchSearch();
    f.calls[3].resolve(makeBatchPage('online-batch'));
    await Promise.resolve();
    assert.equal(f.facade.batches().length, 1);
    f.facade.setOffline(true);
    assert.deepEqual(f.facade.batches(), []);
    f.facade.setOffline(false);
    f.flush();
    assert.equal(f.calls.length, 4);

    // Local permission revocation clears immediately
    f.permission.set(false);
    assert.equal(f.facade.allowed(), false);
    f.flush();
    assert.deepEqual(f.facade.batches(), []);
  } finally {
    f.destroy();
  }
});

test('sample mode preserves reruns/stale/missing-PDF, dedups by rowKey, and client transfer hints trigger zero reads', async () => {
  const f = fixture();
  try {
    f.facade.setMode('sample');
    f.facade.updateSampleQuery('L2207\r\nL2208');
    const suggestion = f.facade.sampleValidation().multiSampleSuggestion;
    assert.deepEqual(suggestion, ['L2207', 'L2208']);

    // Transfer multi-sample paste to batches mode -> 0 API calls
    f.facade.transferMultiSamplesToBatches(suggestion);
    assert.equal(f.facade.mode(), 'batches');
    assert.deepEqual(f.facade.batchDraft().samples, ['L2207', 'L2208']);
    assert.equal(f.calls.length, 0);
    assert.equal(f.sampleCalls.length, 0);

    // Switch back to sample mode and search exact single code
    f.facade.setMode('sample');
    f.facade.updateSampleQuery('  L2207  ');
    f.facade.submitSampleSearch();
    assert.equal(f.sampleCalls.length, 1);
    assert.equal(f.sampleCalls[0].filters.sample, 'L2207');

    const row1 = makeSampleRow('req-1', 'B-01', 2, { stale: true });
    const row2 = makeSampleRow('req-2', 'B-02-RERUN', 1, { pdfUrl: null });
    f.sampleCalls[0].resolve({
      sample: 'L2207',
      items: [row1],
      nextCursor: 'cur-2',
      hasMore: true,
      completeness: 'partial',
      scan: { from: '2026-12-01', to: '2026-12-11', checkedFrom: '2026-12-06', remainingTo: '2026-12-05' },
      warnings: [
        { code: 'READ_BUDGET', message: 'Chạm giới hạn đọc.' },
        { code: 'UNCOVERED_MATCHING_BATCH', message: 'Mẻ chưa có phiếu.' },
      ],
    });
    await Promise.resolve();

    void f.facade.loadSamplePublications(true);
    f.sampleCalls[1].resolve({
      sample: 'L2207',
      items: [
        // Duplicate rowKey from another child of same master publication -> MUST dedup
        { ...row1, requestId: 'another-child', batchCode: 'DUP-CHILD' },
        // Distinct rerun batch without valid PDF -> MUST preserve
        row2,
      ],
      nextCursor: null,
      hasMore: false,
      completeness: 'complete',
      scan: { from: '2026-12-01', to: '2026-12-11', checkedFrom: '2026-12-01', remainingTo: null },
      warnings: [{ code: 'SCOPE_UNVERIFIED', message: 'Chưa xác minh phạm vi.' }],
    });
    await Promise.resolve();

    assert.deepEqual(f.facade.samplePublications().map(r => r.batchCode), ['B-01', 'B-02-RERUN']);
    assert.equal(f.facade.sampleUniqueBatchCount(), 2);
    assert.equal(f.facade.samplePublications()[0].stale, true);
    assert.equal(f.facade.samplePublications()[1].pdfUrl, null);
    assert.deepEqual(
      f.facade.sampleWarningBuckets().integrityWarnings.map(w => w.code),
      ['UNCOVERED_MATCHING_BATCH', 'SCOPE_UNVERIFIED']
    );
    assert.equal(f.facade.sampleWarningBuckets().budgetWarnings.length, 0);
  } finally {
    f.destroy();
  }
});

test('API bypasses service worker, uses no-store, and discards error body resolved after account switch', async () => {
  const uid = signal<string | null>('user-a');
  const injector = Injector.create({
    providers: [{ provide: AuthService, useValue: { currentUserUid: uid, getIdToken: async () => 'fixture-token' } }],
  });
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

test('result_view-only accounts cannot access unfinished approved scope and dynamic sop_view revocation clears unfinished data', async () => {
  // 1. result_view-only account: cannot select unfinished or open unfinished deep link
  const restricted = fixture({ canViewUnfinished: false, initialId: 'approved-1', initialScope: 'unfinished' });
  try {
    await Promise.resolve();
    assert.equal(restricted.facade.canViewUnfinished(), false);
    assert.equal(restricted.detailCalls.length, 0);
    assert.ok(restricted.facade.detailError().includes('không có quyền'));

    restricted.facade.updateBatchScope('unfinished');
    assert.equal(restricted.facade.batchDraft().scope, 'completed');
    restricted.facade.submitBatchSearch();
    assert.equal(restricted.calls.length, 1);
    assert.equal(restricted.calls[0].filters.scope, 'completed');
  } finally {
    restricted.destroy();
  }

  // 2. User initially has sop_view, loads unfinished list, then sop_view is revoked while result_view stays active
  const dynamic = fixture({ canViewUnfinished: true });
  try {
    dynamic.facade.updateBatchScope('unfinished');
    dynamic.facade.submitBatchSearch();
    assert.equal(dynamic.calls[0].filters.scope, 'unfinished');
    dynamic.calls[0].resolve(makeBatchPage('approved-live', false));
    await Promise.resolve();
    assert.equal(dynamic.facade.batches().length, 1);

    // Revoke sop_view only -> unfinished list wiped & draft reset to completed, module stays allowed
    dynamic.sopViewPermission.set(false);
    dynamic.flush();
    assert.equal(dynamic.facade.allowed(), true);
    assert.equal(dynamic.facade.canViewUnfinished(), false);
    assert.equal(dynamic.facade.batchDraft().scope, 'completed');
    assert.deepEqual(dynamic.facade.batches(), []);
    assert.equal(dynamic.facade.batchApplied(), null);

    // Server 403 SCOPE_FORBIDDEN on page 2 (load-more) MUST wipe previously loaded unfinished rows, cursor & scan while keeping completed access
    dynamic.sopViewPermission.set(true);
    dynamic.flush();
    dynamic.facade.updateBatchScope('unfinished');
    dynamic.facade.submitBatchSearch();
    dynamic.calls[1].resolve({
      ...makeBatchPage('approved-p1', false),
      nextCursor: 'unfinished-cur-2',
      hasMore: true,
      scan: { from: '2026-12-01', to: '2026-12-11', checkedFrom: '2026-12-08', remainingTo: '2026-12-07' },
    });
    await Promise.resolve();
    assert.equal(dynamic.facade.batches().length, 1);
    assert.equal(dynamic.facade.batchCursor(), 'unfinished-cur-2');

    void dynamic.facade.loadBatches(true);
    dynamic.calls[2].reject(new ExplorerApiError(403, 'Bạn không có quyền xem mẻ đã duyệt (chưa hoàn thành).', 'SCOPE_FORBIDDEN'));
    await Promise.resolve();
    assert.equal(dynamic.facade.allowed(), true);
    assert.equal(dynamic.facade.denied(), false);
    assert.deepEqual(dynamic.facade.batches(), []);
    assert.equal(dynamic.facade.batchCursor(), null);
    assert.equal(dynamic.facade.batchScan(), null);
    assert.equal(dynamic.facade.batchApplied(), null);
    assert.equal(dynamic.facade.batchDraft().scope, 'completed');
    assert.ok(dynamic.facade.batchError().includes('không có quyền'));
  } finally {
    dynamic.destroy();
  }

  // 3. Re-granting sop_view in the same session auto-recovers an open unfinished deep link
  const recovery = fixture({ canViewUnfinished: false, initialId: 'approved-recover', initialScope: 'unfinished' });
  try {
    await Promise.resolve();
    assert.equal(recovery.detailCalls.length, 0);
    assert.equal(recovery.facade.detail(), null);
    assert.ok(recovery.facade.detailError().includes('không có quyền'));

    recovery.sopViewPermission.set(true);
    recovery.flush();
    await Promise.resolve();
    assert.deepEqual(recovery.detailCalls, [{ id: 'approved-recover', scope: 'unfinished' }]);
    assert.equal(recovery.facade.detailError(), '');
    assert.equal(recovery.facade.detail()?.batch.requestId, 'approved-recover');
    assert.equal(recovery.facade.isApprovedUnfinished(), true);
  } finally {
    recovery.destroy();
  }
});

test('SOP and Master Target pickers load lazily on opening Advanced Filters, toggle selections cleanly, and clear on UID switch', async () => {
  // 1. Account without StateService.sops (e.g. result_view-only): 0 catalog calls at initial open, lazy loads on toggleAdvanced()
  const restricted = fixture({ canViewUnfinished: false, stateSops: [] });
  try {
    assert.equal(restricted.catalogCalls.length, 0);
    assert.equal(restricted.getMasterTargetLoads(), 0);
    assert.equal(restricted.calls.length, 0);

    restricted.facade.toggleAdvanced();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(restricted.catalogCalls.length, 1);
    assert.equal(restricted.getMasterTargetLoads(), 1);
    assert.deepEqual(restricted.facade.sopCatalog().map(s => s.id), ['SOP-01', 'SOP-03']);
    assert.deepEqual(restricted.facade.analyteCatalog().map(a => a.id), ['trifluralin']);

    // Toggle selections without firing list queries
    restricted.facade.toggleBatchCatalogSelection('sops', 'SOP-03');
    restricted.facade.toggleBatchCatalogSelection('targets', 'trifluralin');
    assert.deepEqual(restricted.facade.batchDraft().sops, ['SOP-03']);
    assert.deepEqual(restricted.facade.batchDraft().targets, ['trifluralin']);
    assert.equal(restricted.calls.length, 0);

    // Toggle again removes selection
    restricted.facade.toggleBatchCatalogSelection('sops', 'SOP-03');
    assert.deepEqual(restricted.facade.batchDraft().sops, []);

    // Switching UID clears cached API SOP catalog
    restricted.uid.set('user-b');
    restricted.flush();
    assert.deepEqual(restricted.facade.sopCatalog(), []);
    assert.deepEqual(restricted.facade.analyteCatalog(), []);
    assert.equal(restricted.facade.advancedOpen(), false);
  } finally {
    restricted.destroy();
  }

  // 2. Account with StateService.sops already populated: 0 api.catalog() calls
  const operational = fixture({ canViewUnfinished: true });
  try {
    operational.facade.toggleAdvanced();
    await Promise.resolve();
    assert.equal(operational.catalogCalls.length, 0);
    assert.equal(operational.getMasterTargetLoads(), 1);
    assert.deepEqual(operational.facade.sopCatalog().map(s => s.id), ['SOP-03']);
  } finally {
    operational.destroy();
  }
});

test('pending analyte catalog cannot block SOP catalog or mark a new UID as loaded', async () => {
  const pending: ((items: { id: string; name: string }[]) => void)[] = [];
  const f = fixture({
    canViewUnfinished: false,
    stateSops: [{ id: 'old-sop', name: 'Old state' }],
    masterTargetFactory: () => new Promise(resolve => pending.push(resolve)),
  });
  try {
    const oldLoad = f.facade.ensureCatalogsLoaded();
    await Promise.resolve();
    assert.equal(f.catalogCalls.length, 1);
    assert.deepEqual(f.facade.sopCatalog().map(s => s.id), ['SOP-01', 'SOP-03']);
    f.uid.set('user-b');
    f.flush();
    const newLoad = f.facade.ensureCatalogsLoaded();
    pending[0]([{ id: 'old-target', name: 'Old target' }]);
    await oldLoad;
    assert.equal(f.facade.analyteCatalogLoading(), true);
    assert.deepEqual(f.facade.analyteCatalog(), []);
    pending[1]([{ id: 'new-target', name: 'New target' }]);
    await newLoad;
    assert.equal(f.facade.analyteCatalogLoading(), false);
    assert.deepEqual(f.facade.analyteCatalog().map(a => a.id), ['new-target']);
    assert.equal(f.catalogCalls.length, 2);
  } finally {
    f.destroy();
  }
});
