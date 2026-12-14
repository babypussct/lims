import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  areBatchFiltersEqual,
  areSampleFiltersEqual,
  computeScanProgress,
  countUniqueSampleBatches,
  createDefaultBatchDraft,
  createDefaultSampleDraft,
  detectSingleSampleHint,
  filterPublishedValues,
  groupHistoryBySeries,
  inclusiveDaySpan,
  isHighlightedSample,
  matchSampleSourcePublication,
  mergeTokenLists,
  parseTokenInput,
  presetDateRange,
  publicationRenderKey,
  resolveAutoSelectPublication,
  splitExplorerWarnings,
  splitPublicationWarnings,
  toExplorerBatchFilters,
  validateBatchDraft,
  validateDateRange,
  validateSampleDraft,
} from './result-explorer.utils';
import type { ExplorerPublication, ExplorerSamplePublication } from './result-explorer-api.service';

test('date validation accepts 90 inclusive days and rejects 91 days and future dates in UTC+7', () => {
  const today = '2026-12-11';
  assert.equal(inclusiveDaySpan('2026-12-11', '2026-12-11'), 1);
  assert.equal(inclusiveDaySpan('2026-09-13', '2026-12-11'), 90);
  assert.equal(inclusiveDaySpan('2026-09-12', '2026-12-11'), 91);

  assert.equal(validateDateRange('2026-09-13', '2026-12-11', today), '');
  assert.ok(validateDateRange('2026-09-12', '2026-12-11', today).includes('91'));
  assert.ok(validateDateRange('2026-12-12', '2026-12-12', today));
  assert.ok(validateDateRange('2026-12-11', '2026-12-10', today));

  // Verify preset 90d is exactly 90 inclusive days and valid
  const nowUtc = Date.parse('2026-12-11T05:00:00Z'); // 12:00 UTC+7
  const range90 = presetDateRange('90d', nowUtc);
  assert.equal(inclusiveDaySpan(range90.from, range90.to), 90);
  assert.equal(validateDateRange(range90.from, range90.to, '2026-12-11'), '');
});

test('Excel paste parser handles CRLF, tabs, commas, blanks, case-insensitive dedup and never silently truncates', () => {
  const parsed = parseTokenInput('  L2207\r\nL2208\t l2207 , , L2209\n');
  assert.deepEqual(parsed.tokens, ['L2207', 'L2208', 'L2209']);
  assert.equal(parsed.duplicateCount, 1);

  const many = Array.from({ length: 22 }, (_, i) => `S-${String(i + 1).padStart(2, '0')}`).join('\r\n');
  const merged = mergeTokenLists([], many);
  assert.equal(merged.tokens.length, 22);

  const draft = { ...createDefaultBatchDraft(Date.parse('2026-12-11T05:00:00Z')), samples: merged.tokens };
  const validation = validateBatchDraft(draft, '2026-12-11');
  assert.equal(validation.valid, false);
  assert.ok(validation.fieldErrors.samples?.includes('22/20'));
});

test('batch draft validation enforces 360-char group limit and 120-char search limit', () => {
  const base = createDefaultBatchDraft(Date.parse('2026-12-11T05:00:00Z'));
  const longGroup = { ...base, targets: Array.from({ length: 10 }, (_, i) => 'T'.repeat(38) + i) };
  const res1 = validateBatchDraft(longGroup, '2026-12-11');
  assert.equal(res1.valid, false);
  assert.ok(res1.fieldErrors.targets?.includes('360'));

  const longSearch = { ...base, search: 'a'.repeat(121) };
  const res2 = validateBatchDraft(longSearch, '2026-12-11');
  assert.equal(res2.valid, false);
  assert.ok(res2.fieldErrors.search?.includes('120'));
});

test('sample draft validation detects multi-sample paste and offers non-destructive transfer suggestion', () => {
  const draft = { ...createDefaultSampleDraft(Date.parse('2026-12-11T05:00:00Z')), sample: 'L2207\r\nL2208\tL2209' };
  const validation = validateSampleDraft(draft, '2026-12-11');
  assert.equal(validation.valid, false);
  assert.deepEqual(validation.multiSampleSuggestion, ['L2207', 'L2208', 'L2209']);
});

test('draft vs applied comparison detects dirty changes without sharing references', () => {
  const draft = {
    ...createDefaultBatchDraft(Date.parse('2026-12-11T05:00:00Z')),
    samples: ['L2207', 'L2208'],
    sops: ['SOP-03'],
  };
  const applied = toExplorerBatchFilters(draft);
  assert.equal(areBatchFiltersEqual(draft, applied), true);

  const edited = { ...draft, samples: ['L2207', 'L2208', 'L2209'] };
  assert.equal(areBatchFiltersEqual(edited, applied), false);
  assert.equal(applied.samples, 'L2207, L2208');

  const sampleDraft = { from: '2026-12-01', to: '2026-12-11', sample: ' L2207 ' };
  assert.equal(areSampleFiltersEqual(sampleDraft, { from: '2026-12-01', to: '2026-12-11', sample: 'l2207' }), true);
  assert.equal(areSampleFiltersEqual({ ...sampleDraft, to: '2026-12-10' }, { from: '2026-12-01', to: '2026-12-11', sample: 'L2207' }), false);
});

test('single sample hint triggers only for single candidate code in completed scope', () => {
  const base = createDefaultBatchDraft(Date.parse('2026-12-11T05:00:00Z'));
  assert.equal(detectSingleSampleHint({ ...base, search: '26-0451' }), '26-0451');
  assert.equal(detectSingleSampleHint({ ...base, search: 'Trifluralin' }), null);
  assert.equal(detectSingleSampleHint({ ...base, samples: ['L2207'] }), 'L2207');
  assert.equal(detectSingleSampleHint({ ...base, samples: ['L2207', 'L2208'] }), null);
  assert.equal(detectSingleSampleHint({ ...base, scope: 'unfinished', search: '26-0451' }), null);
});

test('scan progress computes checked days strictly and returns indeterminate when scan metadata is missing', () => {
  const missing = computeScanProgress(null, false);
  assert.equal(missing.determinate, false);
  assert.equal(missing.percent, 0);

  const partial = computeScanProgress(
    { from: '2026-12-01', to: '2026-12-10', checkedFrom: '2026-12-07', remainingTo: '2026-12-06' },
    true
  );
  assert.equal(partial.determinate, true);
  assert.equal(partial.totalDays, 10);
  assert.equal(partial.checkedDays, 4);
  assert.equal(partial.remainingDays, 6);
  assert.equal(partial.percent, 40);
  assert.equal(partial.isExhausted, false);

  const zeroChecked = computeScanProgress(
    { from: '2026-12-01', to: '2026-12-10', checkedFrom: null, remainingTo: '2026-12-10' },
    true
  );
  assert.equal(zeroChecked.checkedDays, 0);
  assert.equal(zeroChecked.percent, 0);

  const done = computeScanProgress(
    { from: '2026-12-01', to: '2026-12-10', checkedFrom: '2026-12-01', remainingTo: null },
    false
  );
  assert.equal(done.checkedDays, 10);
  assert.equal(done.percent, 100);
  assert.equal(done.isExhausted, true);
  assert.equal(done.summaryLabel, 'Đã kiểm tra hết 10/10 ngày');
});

test('a partial 30-day scan reports progress without claiming completion', () => {
  const progress = computeScanProgress(
    { from: '2026-11-13', to: '2026-12-12', checkedFrom: '2026-12-10', remainingTo: '2026-12-09' },
    true
  );
  assert.equal(progress.summaryLabel, 'Đã kiểm tra 3/30 ngày');
  assert.equal(progress.remainingDays, 27);
  assert.equal(progress.percent, 10);
  assert.equal(progress.isExhausted, false);
});

test('warnings split keeps READ_BUDGET separate from integrity warnings and QC_UNVERIFIED separate from results', () => {
  const { budgetWarnings, integrityWarnings } = splitExplorerWarnings([
    { code: 'READ_BUDGET', message: 'budget' },
    { code: 'SCOPE_UNVERIFIED', message: 'scope' },
    { code: 'UNCOVERED_MATCHING_BATCH', message: 'uncovered' },
  ]);
  assert.deepEqual(budgetWarnings.map(w => w.code), ['READ_BUDGET']);
  assert.deepEqual(integrityWarnings.map(w => w.code), ['SCOPE_UNVERIFIED', 'UNCOVERED_MATCHING_BATCH']);

  const { qcWarnings, generalWarnings } = splitPublicationWarnings([
    { code: 'QC_UNVERIFIED', message: 'no qc' },
    { code: 'SNAPSHOT_UNVERIFIED', message: 'pdf only' },
  ]);
  assert.deepEqual(qcWarnings.map(w => w.code), ['QC_UNVERIFIED']);
  assert.deepEqual(generalWarnings.map(w => w.code), ['SNAPSHOT_UNVERIFIED']);
});

test('publication auto-selection strictly checks identity and sample scope and does not pick among multiple reports', () => {
  const pubA: ExplorerPublication = {
    ownerRequestId: 'owner-1',
    seriesId: 'series-a',
    historyId: null,
    version: 2,
    groupLabel: 'Nhóm A',
    samples: ['26-0451', '26-0452'],
    pdfUrl: 'https://drive.google.com/file/d/aaaa1111/view',
    publishedAt: '2026-12-05T10:00:00Z',
    stale: false,
    sourceKind: 'pdf-only',
  };
  const pubB: ExplorerPublication = {
    ...pubA,
    seriesId: 'series-b',
    groupLabel: 'Nhóm B',
    samples: ['26-0453'],
    pdfUrl: 'https://drive.google.com/file/d/bbbb2222/view',
  };
  const legacyPdfOnly: ExplorerPublication = {
    ...pubA,
    seriesId: null,
    version: null,
    groupLabel: 'Phiếu toàn mẻ',
  };

  // Single current publication -> auto-select & fetch
  const single = resolveAutoSelectPublication([pubA], null);
  assert.equal(single?.publication, pubA);
  assert.equal(single?.shouldFetch, true);

  // Single legacy PDF-only -> select directly without fetch
  const legacy = resolveAutoSelectPublication([legacyPdfOnly], null);
  assert.equal(legacy?.publication, legacyPdfOnly);
  assert.equal(legacy?.shouldFetch, false);

  // Multiple publications without context -> do NOT auto-pick
  assert.equal(resolveAutoSelectPublication([pubA, pubB], null), null);

  // Sample context matches exact owner/series/version + contains sample
  const matched = matchSampleSourcePublication([pubA, pubB], {
    requestId: 'req-1',
    ownerRequestId: 'owner-1',
    seriesId: 'series-a',
    version: 2,
    pdfUrl: pubA.pdfUrl,
    sampleCode: '26-0451',
  });
  assert.equal(matched, pubA);

  // Version mismatch -> must NOT fallback to another version
  const mismatched = matchSampleSourcePublication([pubA, pubB], {
    requestId: 'req-1',
    ownerRequestId: 'owner-1',
    seriesId: 'series-a',
    version: 1,
    pdfUrl: pubA.pdfUrl,
    sampleCode: '26-0451',
  });
  assert.equal(mismatched, null);

  // Sample not in scope -> must NOT match
  const outOfScope = matchSampleSourcePublication([pubA, pubB], {
    requestId: 'req-1',
    ownerRequestId: 'owner-1',
    seriesId: 'series-b',
    version: 2,
    pdfUrl: pubB.pdfUrl,
    sampleCode: '26-0451',
  });
  assert.equal(outOfScope, null);
});

test('history grouping separates distinct series even when groupLabel and version match', () => {
  const items: ExplorerPublication[] = [
    {
      ownerRequestId: 'req-1', seriesId: 's-1', historyId: 'v2_s-1', version: 2, groupLabel: 'Phiếu kết quả',
      samples: ['S1'], pdfUrl: null, publishedAt: '2026-12-05T10:00:00Z', stale: false, sourceKind: 'pdf-only',
    },
    {
      ownerRequestId: 'req-1', seriesId: 's-2', historyId: 'v2_s-2', version: 2, groupLabel: 'Phiếu kết quả',
      samples: ['S2'], pdfUrl: null, publishedAt: '2026-12-06T10:00:00Z', stale: false, sourceKind: 'pdf-only',
    },
    {
      ownerRequestId: 'req-1', seriesId: 's-1', historyId: 'v1_s-1', version: 1, groupLabel: 'Phiếu kết quả',
      samples: ['S1'], pdfUrl: null, publishedAt: '2026-12-04T10:00:00Z', stale: false, archived: true, sourceKind: 'pdf-only',
    },
  ];
  const groups = groupHistoryBySeries(items);
  assert.equal(groups.length, 2);
  assert.notEqual(groups[0].title, groups[1].title);
  assert.deepEqual(groups[0].items.map(i => i.historyId), ['v2_s-1', 'v1_s-1']);
  assert.deepEqual(groups[1].items.map(i => i.historyId), ['v2_s-2']);
  assert.notEqual(publicationRenderKey(items[0]), publicationRenderKey(items[1]));
});

test('local filter preserves ND, <LOQ, 0 values and highlights only exact normalized sample code', () => {
  const rows = [
    { label: '26-0451', analyte: 'Trifluralin', value: '0', unit: 'µg/kg' },
    { label: '26-0451', analyte: 'Chlorpyrifos', value: 'ND', unit: 'µg/kg' },
    { label: '26-0452', analyte: 'Cypermethrin', value: '<LOQ', unit: 'µg/kg' },
  ];
  assert.equal(filterPublishedValues(rows, 'nd').length, 1);
  assert.equal(filterPublishedValues(rows, '0').length, 3); // matches '26-0451'/'26-0452' and '0'
  assert.equal(filterPublishedValues(rows, '<loq')[0].value, '<LOQ');
  assert.equal(isHighlightedSample('26-0451', ' 26-0451 '), true);
  assert.equal(isHighlightedSample('26-04510', '26-0451'), false);

  const sampleRows = [
    { requestId: 'req-1' },
    { requestId: 'req-1' },
    { requestId: 'req-2' },
  ] as ExplorerSamplePublication[];
  assert.equal(countUniqueSampleBatches(sampleRows), 2);
});
