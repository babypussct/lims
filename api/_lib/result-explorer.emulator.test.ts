import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { batchDetail, historicalPublication, history, listBatches, listSamplePublications } from '../result-explorer.js';
import type { VercelRequest } from './vercel-types.js';
import { cursorBinding, decodeCursor, encodeCursor } from './result-explorer.js';
import { capturePublishedValues } from './published-report-values.js';

test('Result Explorer reads paginated completed requests and scoped history without changing documents', async t => {
  assert.match(process.env['FIRESTORE_EMULATOR_HOST'] || '', /^(127\.0\.0\.1|localhost):\d+$/);
  const app = initializeApp({ projectId: 'demo-lims-result-explorer' }, 'result-explorer-fixture');
  const db = getFirestore(app);
  const namespace = 'fixture-' + Date.now();
  const session = { db, namespace, uid: 'fixture-user', secret: 'fixture-secret-32-characters-long' };
  const requests = db.collection(`artifacts/${namespace}/requests`);
  const req = (query: VercelRequest['query']): VercelRequest => ({ method: 'GET', headers: {}, query });
  const assertAdvanced = (next: string | null, previous: string | null, binding: string) => {
    if (next && previous) assert.notDeepEqual(decodeCursor(session.secret, binding, next), decodeCursor(session.secret, binding, previous));
  };
  const pdfUrl = 'https://drive.google.com/file/d/abcdefghijk/view';
  try {
    const usage = { queries: 0, emptyQueries: 0, returned: 0, documents: 0, permission: 0, revalidation: 0 };
    const empty = await listBatches(req({ from: '2026-11-01', to: '2026-11-30' }), { ...session, usage });
    assert.equal(empty.nextCursor, null);
    assert.equal(usage.queries, 3);
    assert.equal(usage.emptyQueries, 3);
    const write = db.batch();
    const expected: string[] = [];
    for (let day = 1; day <= 3; day++) {
      const date = `2026-10-0${day}`;
      for (let i = 0; i < 40; i++) {
        const id = `${date}-${String(i).padStart(2, '0')}`;
        expected.push(id);
        write.set(requests.doc(id), { status: 'completed', analysisDate: date,
          approvedAt: new Date(date + 'T01:00:00Z'), timestamp: new Date(date + 'T02:00:00Z'), sampleList: ['S1'] });
      }
    }
    write.set(requests.doc('deleted'), { status: 'completed', _isDeleted: true, analysisDate: '2026-10-03' });
    write.set(requests.doc('reopened'), { status: 'approved', analysisDate: '2026-10-03' });
    const analysisResultSummary = { reports: { single: { status: 'completed', version: 1, includedSamples: ['S1'], pdfUrl },
      all: { status: 'completed', version: 1, includedSamples: ['S1', 'S2'], pdfUrl } } };
    write.set(requests.doc('master'), { status: 'completed', isVirtualMaster: true, childRequestIds: ['a', 'b'], sampleList: ['S1', 'S2'], analysisResultSummary });
    write.set(requests.doc('a'), { status: 'completed', parentMasterId: 'master', sampleList: ['S1'], analysisResultSummary });
    write.set(requests.doc('b'), { status: 'completed', parentMasterId: 'master', sampleList: ['S2'] });
    for (let version = 1; version <= 105; version++) {
      write.set(requests.doc('master').collection('history').doc(`v${version}_single`),
        { status: 'published', version, reportId: 'single', includedSamples: ['S1'], pdfUrl, resultDataBackup: { private: true } });
    }
    write.set(requests.doc('master').collection('history').doc('legacy-missing-version'),
      { status: 'published', reportId: 'single', includedSamples: ['S1'], pdfUrl });
    write.set(requests.doc('master').collection('history').doc('legacy-string-version'),
      { status: 'published', version: '2', reportId: 'single', includedSamples: ['S1'], pdfUrl });
    write.set(requests.doc('master').collection('history').doc('legacy-outside-scope'),
      { status: 'published', includedSamples: ['S2'], pdfUrl });
    await write.commit();
    const before = await requests.doc('master').get();
    const oldestRef = requests.doc('master').collection('history').doc('v1_single');
    const oldestBefore = await oldestRef.get();
    const all: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await listBatches(req({ from: '2026-10-01', to: '2026-10-03', limit: '25', ...(cursor ? { cursor } : {}) }), session);
      all.push(...page.items.map(item => item.requestId));
      assertAdvanced(page.nextCursor, cursor, cursorBinding(session.uid, namespace, ['batches-v4', '2026-10-01', '2026-10-03', '', 25, { samples: [], batches: [], sops: [], targets: [] }]));
      cursor = page.nextCursor;
      assert.ok(all.length <= expected.length);
    } while (cursor);
    assert.deepEqual(all, expected.sort().reverse());

    // Withdrawn between two pages: page 2 leaves it out, and the already listed row can no longer be opened.
    const paging = (next?: string) => listBatches(req({ from: '2026-10-01', to: '2026-10-03', limit: '25', ...(next ? { cursor: next } : {}) }), session);
    const pageOne = await paging();
    const [listed, upcoming] = [expected[0], expected[30]];
    assert.equal(pageOne.items[0].requestId, listed);
    await Promise.all([listed, upcoming].map(id => requests.doc(id).update({ status: 'approved' })));
    const pageTwo = await paging(pageOne.nextCursor!);
    assert.deepEqual(pageTwo.items.map(item => item.requestId), expected.filter(id => id !== upcoming).slice(25, 25 + pageTwo.items.length));
    await assert.rejects(batchDetail(session, listed), { status: 404 });
    await Promise.all([listed, upcoming].map(id => requests.doc(id).update({ status: 'completed' })));

    // result_view-only session (canViewUnfinished unset/false) is denied for unfinished scope
    await assert.rejects(listBatches(req({ from: '2026-10-01', to: '2026-10-03', scope: 'unfinished' }), session), { status: 403 });
    await assert.rejects(batchDetail(session, 'reopened', 'approved'), { status: 403 });

    // Manager or staff with result_view + sop_view can view approved metadata
    const privilegedSession = { ...session, canViewUnfinished: true };
    const unfinished = await listBatches(req({ from: '2026-10-01', to: '2026-10-03', scope: 'unfinished' }), privilegedSession);
    assert.deepEqual(unfinished.items.map(item => [item.requestId, item.completed]), [['reopened', false]]);
    assert.equal((await batchDetail(privilegedSession, 'reopened', 'approved')).batch.completed, false);
    await assert.rejects(batchDetail(privilegedSession, 'reopened'), { status: 404 });
    await assert.rejects(listBatches(req({ from: '2099-01-01', to: '2099-01-02' }), session), { status: 400 });

    const gap = db.batch();
    gap.set(requests.doc('gap-08'), { status: 'completed', analysisDate: '2026-10-08' });
    gap.set(requests.doc('gap-09-fallback'), { status: 'completed', analysisDate: '2026-10-09?', approvedAt: new Date('2026-10-08T17:00:00Z') });
    gap.set(requests.doc('gap-09-primary'), { status: 'completed', analysisDate: '2026-10-09', timestamp: new Date('2026-10-12T01:00:00Z') });
    gap.set(requests.doc('gap-10-fallback'), { status: 'completed', timestamp: new Date('2026-10-10T16:59:59Z') });
    gap.set(requests.doc('gap-11-fallback'), { status: 'completed', approvedAt: new Date('2026-10-10T17:00:00Z') });
    await gap.commit();
    const gapFirst = await listBatches(req({ from: '2026-10-08', to: '2026-10-11', limit: '4' }), session);
    assert.deepEqual(gapFirst.scan, { from: '2026-10-08', to: '2026-10-11', checkedFrom: '2026-10-10', remainingTo: '2026-10-09' });
    const gapPage = await listBatches(req({ from: '2026-10-08', to: '2026-10-11' }), session);
    assert.deepEqual(gapPage.scan, { from: '2026-10-08', to: '2026-10-11', checkedFrom: '2026-10-08', remainingTo: null });
    assert.deepEqual(gapPage.items.map(item => item.requestId), ['gap-11-fallback', 'gap-10-fallback', 'gap-09-primary', 'gap-09-fallback', 'gap-08']);

    const dense = db.batch();
    const denseDay = '2026-10-04';
    const sameTime = new Date(denseDay + 'T01:00:00Z');
    for (let i = 0; i < 310; i++) {
      const id = `dense-${String(i).padStart(3, '0')}`;
      dense.set(requests.doc(id), { status: 'completed', analysisDate: denseDay,
        approvedAt: sameTime, timestamp: sameTime, sampleList: [i === 0 ? 'rare-sample' : 'common'] });
    }
    dense.set(requests.doc('fallback-a'), { status: 'completed', approvedAt: sameTime, timestamp: sameTime });
    dense.set(requests.doc('fallback-b'), { status: 'completed', approvedAt: sameTime, timestamp: sameTime });
    dense.set(requests.doc('timestamp-only'), { status: 'completed', timestamp: sameTime });
    dense.set(requests.doc('outside-precedence'), { status: 'completed', analysisDate: '2026-09-30', approvedAt: sameTime });
    await dense.commit();
    const denseIds: string[] = [];
    cursor = null;
    do {
      const page = await listBatches(req({ from: denseDay, to: denseDay, limit: '50', ...(cursor ? { cursor } : {}) }), session);
      denseIds.push(...page.items.map(item => item.requestId));
      assertAdvanced(page.nextCursor, cursor, cursorBinding(session.uid, namespace, ['batches-v4', denseDay, denseDay, '', 50, { samples: [], batches: [], sops: [], targets: [] }]));
      assert.ok(denseIds.length <= 313);
      cursor = page.nextCursor;
    } while (cursor);
    assert.deepEqual(denseIds, [...Array.from({ length: 310 }, (_, i) => `dense-${String(309 - i).padStart(3, '0')}`),
      'fallback-b', 'fallback-a', 'timestamp-only']);
    const rareFilters = { from: denseDay, to: denseDay, samples: 'rare-sample, UNMATCHED', limit: '1' };
    const rarePage = await listBatches(req(rareFilters), session);
    assert.equal(rarePage.completeness, 'partial');
    assert.deepEqual(rarePage.scan, { from: denseDay, to: denseDay, checkedFrom: null, remainingTo: denseDay });
    assert.deepEqual(rarePage.items, []);
    assert.ok(rarePage.nextCursor);
    const rareIds: string[] = [];
    cursor = rarePage.nextCursor;
    await assert.rejects(listBatches(req({ ...rareFilters, samples: 'different', cursor: cursor! }), session), { status: 400 });
    for (let attempt = 0; cursor && !rareIds.length && attempt < 15; attempt++) {
      const usage = { queries: 0, emptyQueries: 0, returned: 0, documents: 0, permission: 0, revalidation: 0 };
      const found = await listBatches(req({ ...rareFilters, cursor }), { ...session, usage });
      assert.ok(usage.returned + usage.emptyQueries <= 48);
      rareIds.push(...found.items.map(item => item.requestId));
      assertAdvanced(found.nextCursor, cursor, cursorBinding(session.uid, namespace, ['batches-v4', denseDay, denseDay, '', 1, { samples: ['rare-sample', 'unmatched'], batches: [], sops: [], targets: [] }]));
      cursor = found.nextCursor;
    }
    assert.deepEqual(rareIds, ['dense-000']);
    const detail = await batchDetail(session, 'a');
    assert.deepEqual(detail.publications.map(p => p.seriesId), ['single']);
    assert.equal(detail.publications[0].ownerRequestId, 'master');
    assert.equal(detail.historyOwners[0].id, 'master');
    assert.deepEqual(detail.results, []);
    assert.deepEqual(detail.qc, []);
    const versions: (number | null)[] = [];
    const legacyIds: string[] = [];
    cursor = null;
    do {
      const page = await history(req({ owner: 'master', limit: '20', ...(cursor ? { cursor } : {}) }), session, 'a');
      assert.equal(JSON.stringify(page).includes('resultDataBackup'), false);
      versions.push(...page.items.map(item => item.version));
      legacyIds.push(...page.items.filter(item => item.version === null).map(item => item.historyId!));
      if (page.items.some(item => item.version === null)) assert.ok(page.warnings.some(w => w.code === 'HISTORY_LEGACY_VERSION'));
      assertAdvanced(page.nextCursor, cursor, cursorBinding(session.uid, namespace, ['history-v3', 'a', 'master', 20]));
      cursor = page.nextCursor;
      assert.ok(versions.length <= 107);
    } while (cursor);
    assert.deepEqual(versions, [...Array.from({ length: 105 }, (_, i) => 105 - i), null, null]);
    assert.deepEqual(legacyIds, ['legacy-missing-version', 'legacy-string-version']);
    assert.equal((await historicalPublication(req({ owner: 'master', historyId: 'legacy-missing-version' }), session, 'a')).publication.version, null);
    await assert.rejects(historicalPublication(req({ owner: 'master', historyId: 'legacy-outside-scope' }), session, 'a'), { status: 404 });
    const oldest = await historicalPublication(req({ owner: 'master', historyId: 'v1_single' }), session, 'a');
    assert.equal(oldest.publication.version, 1);
    assert.equal(oldest.publication.ownerRequestId, 'master');
    assert.equal(oldest.publication.pdfUrl, pdfUrl);
    assert.equal(JSON.stringify(oldest).includes('resultDataBackup'), false);
    assert.equal(oldest.publication.sourceKind, 'pdf-only');
    const currentRequest = req({ owner: 'master', currentSeries: 'single', currentVersion: '1' });
    const matchedCurrent = await historicalPublication(currentRequest, session, 'a');
    assert.deepEqual(matchedCurrent.publication, oldest.publication);
    assert.deepEqual(matchedCurrent.results, oldest.results);
    assert.deepEqual(matchedCurrent.qc, oldest.qc);
    assert.ok(matchedCurrent.warnings.some(w => w.code === 'SNAPSHOT_UNVERIFIED'));
    assert.deepEqual(oldest.results, []);
    assert.deepEqual(oldest.qc, []);
    await assert.rejects(historicalPublication(req({ owner: 'master', currentSeries: 'single', currentVersion: '2' }), session, 'a'), { status: 409 });
    await assert.rejects(historicalPublication(req({ owner: 'master', currentSeries: 'single', currentVersion: '1', historyId: 'v2_single' }), session, 'a'), { status: 400 });
    await assert.rejects(historicalPublication(currentRequest, session, 'b'), { status: 409 });
    // A previous cursor protocol must not silently continue with a different ordering.
    const obsoleteCursor = encodeCursor(session.secret,
      cursorBinding(session.uid, session.namespace, ['history-v2', 'a', 'master', 20]),
      { stream: 'version', id: 'v105_single', version: 105 });
    await assert.rejects(history(req({ owner: 'master', limit: '20', cursor: obsoleteCursor }), session, 'a'), { status: 400 });
    await assert.rejects(historicalPublication(req({ owner: 'master', historyId: 'v1_single' }), session, 'b'), { status: 404 });
    await assert.rejects(historicalPublication(req({ owner: 'b', historyId: 'v1_single' }), session, 'a'), { status: 404 });
    await assert.rejects(historicalPublication(req({ owner: 'master', historyId: 'missing' }), session, 'a'), { status: 404 });
    await assert.rejects(history(req({ owner: 'b' }), session, 'a'), { status: 404 });
    await assert.rejects(batchDetail(session, 'reopened'), { status: 404 });
    await assert.rejects(batchDetail(session, 'deleted'), { status: 404 });
    assert.ok(before.updateTime!.isEqual((await requests.doc('master').get()).updateTime!));
    assert.ok(oldestBefore.updateTime!.isEqual((await oldestRef.get()).updateTime!));
    // Simulate a later result revision without modifying the historical publication.
    await db.collection(`artifacts/${namespace}/results_details`).doc('master').set({
      requestId: 'master', resultData: { S1: { value: '999' } },
    });
    await requests.doc('master').update({
      'analysisResultSummary.reports.single.version': 106,
      'analysisResultSummary.reports.single.pdfUrl': 'https://drive.google.com/file/d/newversion106/view',
    });
    assert.deepEqual(await historicalPublication(req({ owner: 'master', historyId: 'v1_single' }), session, 'a'), oldest);
    assert.deepEqual((await oldestRef.get()).data(), oldestBefore.data());
    assert.ok(oldestBefore.updateTime!.isEqual((await oldestRef.get()).updateTime!));
    await assert.rejects(historicalPublication(currentRequest, session, 'a'), { status: 409 });
    await assert.rejects(historicalPublication(req({ owner: 'master', currentSeries: 'single', currentVersion: '106' }), session, 'a'), { status: 422 });
    await requests.doc('master').collection('history').doc('v106_single').set({ status: 'published', version: 106,
      reportId: 'single', includedSamples: ['S1'], pdfUrl: 'https://drive.google.com/file/d/mismatchedpdf/view' });
    await assert.rejects(historicalPublication(req({ owner: 'master', currentSeries: 'single', currentVersion: '106' }), session, 'a'), { status: 422 });
    const revisedDetail = await batchDetail(session, 'a');
    assert.deepEqual(revisedDetail.results, []);
    assert.deepEqual(revisedDetail.qc, []);
    assert.equal(JSON.stringify(revisedDetail).includes('999'), false);

    const pdfForVersion = (version: number) => `https://drive.google.com/file/d/trifluralinPdf${version}/view`;
    const valueReport = { status: 'completed', version: 2, includedSamples: ['M01', 'M02', 'M03'], prefix: 'ALL', pdfUrl: pdfForVersion(2) };
    const numericRequest = requests.doc('numeric');
    await numericRequest.set({ status: 'completed', sopId: 'SOP-03', sampleList: valueReport.includedSamples,
      analysisResultSummary: { reports: { all: valueReport } } });
    await db.collection(`artifacts/${namespace}/results_details`).doc('numeric').set({ resultData: { M01: { kqTrifluralin: '999' } } });
    for (const version of [1, 2]) {
      const publishedValues = capturePublishedValues({ sopId: 'trifluralin-gcms', samples: [
        { maSoMau: 'Blank', kqTrifluralin: '' }, { maSoMau: 'Spike', kqTrifluralin: '4.30' },
        { maSoMau: 'M01', kqTrifluralin: version === 1 ? 0 : 'ND' }, { maSoMau: 'M02', kqTrifluralin: '<0.50' },
        { maSoMau: 'M03', kqTrifluralin: '' }, { maSoMau: 'FINAL', kqTrifluralin: '3.20' },
      ] }, valueReport.includedSamples);
      assert.ok(publishedValues);
      await numericRequest.collection('history').doc(`v${version}_all`).set({ ...valueReport, status: version === 1 ? 'archived' : 'published', version,
        reportId: 'all', gasRequestId: `numeric-${version}`, pdfUrl: pdfForVersion(version), pdfId: `trifluralinPdf${version}`, publishedValues });
    }
    const valuesSession = { ...session, showPublishedValues: true };
    const version1 = await historicalPublication(req({ historyId: 'v1_all' }), valuesSession, 'numeric');
    const version2 = await historicalPublication(req({ currentSeries: 'all', currentVersion: '2' }), valuesSession, 'numeric');
    assert.deepEqual(version1.results.map(row => row.value), ['0', '<0.50', '']);
    assert.equal(version1.publication.archived, true);
    assert.equal(version1.publication.pdfUrl, pdfForVersion(1));
    assert.deepEqual(version2.results.map(row => row.value), ['ND', '<0.50', '']);
    assert.equal(version2.publication.pdfUrl, pdfForVersion(2));
    assert.equal(version2.qc.find(row => row.label === 'FINAL')?.value, '3.20');
    assert.equal(version2.publication.sourceKind, 'published-values');
    assert.equal(JSON.stringify(version2).includes('publishedValues'), false);
    assert.equal((await historicalPublication(req({ historyId: 'v1_all' }), session, 'numeric')).publication.sourceKind, 'pdf-only');
    const v1Ref = numericRequest.collection('history').doc('v1_all');
    await v1Ref.update({ pdfId: 'mismatchedPdfId' });
    assert.deepEqual((await historicalPublication(req({ historyId: 'v1_all' }), valuesSession, 'numeric')).results, []);
    await requests.doc('b').update({ status: 'approved' });
    assert.deepEqual((await batchDetail(session, 'a')).publications, []);
    await assert.rejects(history(req({ owner: 'master' }), session, 'a'), { status: 404 });
    await assert.rejects(historicalPublication(req({ owner: 'master', historyId: 'v1_single' }), session, 'a'), { status: 404 });

    // Phase 4A: listSamplePublications across multiple batches, reruns, group scoping, merged master deduplication, and partial pagination
    const spWrite = db.batch();
    const pdfMulti1 = 'https://drive.google.com/file/d/samplePubPdf01/view';
    const pdfMulti2 = 'https://drive.google.com/file/d/samplePubPdf02/view';
    const pdfOtherGroup = 'https://drive.google.com/file/d/samplePubOther/view';
    const pdfMaster = 'https://drive.google.com/file/d/samplePubMst01/view';
    const pdfOutsideMaster = 'https://drive.google.com/file/d/samplePubOut01/view';

    // Batch 1 (SOP-01): has Group A (includes M-99) and Group B (excludes M-99)
    spWrite.set(requests.doc('sp-b1'), {
      status: 'completed', analysisDate: '2026-09-02', sopId: 'SOP-01', sopName: 'Kháng sinh',
      inputs: { batchCode: 'B-01' }, user: 'KTV An', sampleList: ['M-99', 'M-100'],
      analysisResultSummary: {
        reports: {
          grpA: { status: 'completed', version: 2, prefix: 'A', includedSamples: ['M-99'], pdfUrl: pdfMulti1, publishedAt: '2026-09-02T10:00:00Z' },
          grpB: { status: 'completed', version: 1, prefix: 'B', includedSamples: ['M-100'], pdfUrl: pdfOtherGroup, publishedAt: '2026-09-02T10:05:00Z' },
        },
      },
    });
    // Batch 2 (SOP-01 rerun): same sample M-99, separate batch & publication
    spWrite.set(requests.doc('sp-b2-rerun'), {
      status: 'completed', analysisDate: '2026-09-05', sopId: 'SOP-01', sopName: 'Kháng sinh',
      inputs: { batchCode: 'B-02-RERUN' }, user: 'KTV Binh', sampleList: ['M-99'],
      analysisResultSummary: {
        reports: {
          all: { status: 'completed', version: 1, prefix: 'ALL', includedSamples: ['M-99'], pdfUrl: pdfMulti2, publishedAt: '2026-09-05T11:00:00Z' },
        },
      },
    });
    // Merged master + child BOTH inside 2026-09-01..2026-09-10 -> master emits ONCE (no duplicate from child)
    const masterSummary = {
      reports: {
        all: { status: 'completed', version: 3, prefix: 'ALL', includedSamples: ['M-99', 'M-101'], pdfUrl: pdfMaster, publishedAt: '2026-09-06T08:00:00Z' },
      },
    };
    spWrite.set(requests.doc('sp-master'), {
      status: 'completed', analysisDate: '2026-09-06', sopId: 'SOP-02', sopName: 'BVTV',
      inputs: { batchCode: 'B-MASTER' }, isVirtualMaster: true, childRequestIds: ['sp-child-1', 'sp-child-2'],
      sampleList: ['M-99', 'M-101'], analysisResultSummary: masterSummary,
    });
    spWrite.set(requests.doc('sp-child-1'), {
      status: 'completed', analysisDate: '2026-09-04', parentMasterId: 'sp-master',
      sampleList: ['M-99'], analysisResultSummary: masterSummary,
    });
    spWrite.set(requests.doc('sp-child-2'), {
      status: 'completed', analysisDate: '2026-09-04', parentMasterId: 'sp-master',
      sampleList: ['M-101'],
    });
    // Child inside 2026-09-01..2026-09-03 whose master is OUTSIDE that window (2026-09-20) -> child resolves master publication!
    const outsideSummary = {
      reports: {
        all: { status: 'completed', version: 1, prefix: 'ALL', includedSamples: ['M-OUT'], pdfUrl: pdfOutsideMaster, publishedAt: '2026-09-20T09:00:00Z' },
      },
    };
    spWrite.set(requests.doc('sp-master-out'), {
      status: 'completed', analysisDate: '2026-09-20', sopId: 'SOP-03', sopName: 'Trifluralin',
      inputs: { batchCode: 'B-OUT-MASTER' }, isVirtualMaster: true, childRequestIds: ['sp-child-out'],
      sampleList: ['M-OUT'], analysisResultSummary: outsideSummary,
    });
    spWrite.set(requests.doc('sp-child-out'), {
      status: 'completed', analysisDate: '2026-09-03', sopId: 'SOP-03', sopName: 'Trifluralin',
      inputs: { batchCode: 'B-OUT-CHILD' }, parentMasterId: 'sp-master-out',
      sampleList: ['M-OUT'], analysisResultSummary: outsideSummary,
    });
    // Uncovered completed batch (no reports) -> warns UNCOVERED_MATCHING_BATCH without emitting fake row
    spWrite.set(requests.doc('sp-uncovered'), {
      status: 'completed', analysisDate: '2026-09-01', sopId: 'SOP-04', sampleList: ['M-99'],
    });
    // Draft / deleted batches with M-99 must never appear
    spWrite.set(requests.doc('sp-draft'), {
      status: 'approved', analysisDate: '2026-09-07', sampleList: ['M-99'], analysisResultSummary: masterSummary,
    });
    spWrite.set(requests.doc('sp-deleted'), {
      status: 'completed', _isDeleted: true, analysisDate: '2026-09-07', sampleList: ['M-99'], analysisResultSummary: masterSummary,
    });
    await spWrite.commit();

    const spUsage = { queries: 0, emptyQueries: 0, returned: 0, documents: 0, permission: 0, revalidation: 0 };
    const spPage = await listSamplePublications(
      req({ sample: 'm-99', from: '2026-09-01', to: '2026-09-10' }),
      { ...session, usage: spUsage }
    );
    assert.equal(spPage.completeness, 'complete');
    assert.equal(spPage.nextCursor, null);
    // Exact 3 verified publications: sp-master (once, deduped from sp-child-1), sp-b2-rerun, sp-b1 (grpA only, grpB excluded)
    assert.deepEqual(
      spPage.items.map(r => [r.requestId, r.seriesId, r.version, r.isMasterPublication]),
      [
        ['sp-master', 'all', 3, true],
        ['sp-b2-rerun', 'all', 1, false],
        ['sp-b1', 'grpA', 2, false],
      ]
    );
    assert.ok(spPage.warnings.some(w => w.code === 'UNCOVERED_MATCHING_BATCH'));
    assert.ok(spUsage.revalidation > 0);

    // Child whose master falls outside [from, to] still emits verified master publication
    const outPage = await listSamplePublications(
      req({ sample: 'M-OUT', from: '2026-09-01', to: '2026-09-05' }),
      session
    );
    assert.deepEqual(
      outPage.items.map(r => [r.requestId, r.ownerRequestId, r.isMasterPublication, r.pdfUrl]),
      [['sp-child-out', 'sp-master-out', true, pdfOutsideMaster]]
    );

    // Invalid params rejected with 400
    await assert.rejects(listSamplePublications(req({ sample: '', from: '2026-09-01', to: '2026-09-10' }), session), { status: 400 });
    await assert.rejects(listSamplePublications(req({ sample: 'M-99, M-100', from: '2026-09-01', to: '2026-09-10' }), session), { status: 400 });

    // Pagination + cursor binding check
    const paged1 = await listSamplePublications(req({ sample: 'M-99', from: '2026-09-01', to: '2026-09-10', limit: '1' }), session);
    assert.equal(paged1.items.length, 1);
    assert.ok(paged1.nextCursor);
    await assert.rejects(
      listSamplePublications(req({ sample: 'M-100', from: '2026-09-01', to: '2026-09-10', limit: '1', cursor: paged1.nextCursor! }), session),
      { status: 400 }
    );
    const pagedAll = [...paged1.items.map(r => r.requestId)];
    let spCursor: string | null = paged1.nextCursor;
    while (spCursor) {
      const next = await listSamplePublications(req({ sample: 'M-99', from: '2026-09-01', to: '2026-09-10', limit: '1', cursor: spCursor }), session);
      pagedAll.push(...next.items.map(r => r.requestId));
      spCursor = next.nextCursor;
    }
    assert.deepEqual(pagedAll, ['sp-master', 'sp-b2-rerun', 'sp-b1']);

    // The same outside-window master is reachable through two matching children.
    // Both a full response and a cursor scan must expose each publication once.
    const duplicateFixture = db.batch();
    const duplicateSummary = { reports: { all: { status: 'completed', version: 1,
      includedSamples: ['DUP-SAMPLE'], pdfUrl } } };
    duplicateFixture.set(requests.doc('dup-master'), { status: 'completed', analysisDate: '2026-08-20',
      isVirtualMaster: true, childRequestIds: ['dup-child-a', 'dup-child-b'],
      sampleList: ['DUP-SAMPLE'], analysisResultSummary: duplicateSummary });
    for (const [id, day] of [['dup-child-a', '2026-08-02'], ['dup-child-b', '2026-08-03']]) {
      duplicateFixture.set(requests.doc(id), { status: 'completed', analysisDate: day,
        parentMasterId: 'dup-master', sampleList: ['DUP-SAMPLE'] });
    }
    duplicateFixture.set(requests.doc('dup-rerun'), { status: 'completed', analysisDate: '2026-08-01',
      sampleList: ['DUP-SAMPLE'], analysisResultSummary: duplicateSummary });
    await duplicateFixture.commit();
    const dupFilters = { sample: 'DUP-SAMPLE', from: '2026-08-01', to: '2026-08-03' };
    const dupPage = await listSamplePublications(req(dupFilters), session);
    assert.deepEqual(dupPage.items.map(row => row.ownerRequestId), ['dup-master', 'dup-rerun']);
    assert.equal(dupPage.nextCursor, null);
    assert.equal(dupPage.warnings.some(w => w.code === 'UNCOVERED_MATCHING_BATCH'), false);
    const dupRows: string[] = [];
    let dupPages = 0;
    cursor = null;
    do {
      const page = await listSamplePublications(req({ ...dupFilters, limit: '1', ...(cursor ? { cursor } : {}) }), session);
      dupRows.push(...page.items.map(row => row.rowKey));
      assertAdvanced(page.nextCursor, cursor, cursorBinding(session.uid, namespace,
        ['sample-publications-v2', 'dup-sample', dupFilters.from, dupFilters.to, 1]));
      cursor = page.nextCursor;
      assert.ok(++dupPages <= 5, 'The cursor must progress and terminate');
    } while (cursor);
    assert.deepEqual(dupRows, dupPage.items.map(row => row.rowKey));

    // A 20-child master needs 20 related reads and 21 revalidations.
    // Place the matching child after 35 non-matches so an empty partial page
    // must defer it, then resume with enough room to verify the publication.
    const largeFixture = db.batch();
    const largeDay = '2026-07-01';
    const members = Array.from({ length: 20 }, (_, index) => `large-child-${index}`);
    largeFixture.set(requests.doc('large-master'), { status: 'completed', analysisDate: '2026-07-20',
      isVirtualMaster: true, childRequestIds: members, sampleList: ['LARGE-SAMPLE'],
      analysisResultSummary: { reports: { all: { status: 'completed', version: 1,
        includedSamples: ['LARGE-SAMPLE'], pdfUrl } } } });
    for (const [index, id] of members.entries()) {
      largeFixture.set(requests.doc(id), { status: 'completed', analysisDate: index === 0 ? largeDay : '2026-07-20',
        parentMasterId: 'large-master', sampleList: index === 0 ? ['LARGE-SAMPLE'] : ['OTHER'] });
    }
    for (let i = 0; i < 35; i++) {
      largeFixture.set(requests.doc(`z-large-scan-${i}`), { status: 'completed', analysisDate: largeDay, sampleList: ['OTHER'] });
    }
    for (let i = 0; i < 6; i++) {
      largeFixture.set(requests.doc(`a-large-scan-${i}`), { status: 'completed', analysisDate: largeDay, sampleList: ['OTHER'] });
    }
    await largeFixture.commit();
    const largeFilters = { sample: 'LARGE-SAMPLE', from: largeDay, to: largeDay };
    const largeBinding = cursorBinding(session.uid, namespace, ['sample-publications-v2', 'large-sample', largeDay, largeDay, 25]);
    const largeRows: string[] = [];
    cursor = null;
    let pages = 0;
    do {
      const usage = { queries: 0, emptyQueries: 0, returned: 0, documents: 0, permission: 0, revalidation: 0 };
      const page = await listSamplePublications(req({ ...largeFilters, ...(cursor ? { cursor } : {}) }), { ...session, usage });
      const reads = usage.returned + usage.emptyQueries + usage.documents + usage.revalidation;
      t.diagnostic(`Large master page ${pages + 1}: ${reads} reads (${usage.returned} query documents, ${usage.emptyQueries} empty queries, ${usage.documents} related reads, ${usage.revalidation} revalidations)`);
      assert.ok(reads <= 48, JSON.stringify(usage));
      if (pages === 0) {
        assert.equal(page.items.length, 0);
        assert.equal(page.completeness, 'partial');
        assert.ok(page.nextCursor);
        assert.ok(page.warnings.some(w => w.code === 'READ_BUDGET'));
      }
      largeRows.push(...page.items.map(row => row.ownerRequestId));
      assertAdvanced(page.nextCursor, cursor, largeBinding);
      cursor = page.nextCursor;
      assert.ok(++pages <= 5, 'The cursor must progress and terminate');
    } while (cursor);
    assert.deepEqual(largeRows, ['large-master']);

    // A maximum-size master must fit even when the scan has to fetch heads
    // from several date streams before it can consume its first document.
    for (const [month, field] of [['05', 'approvedAt'], ['06', 'timestamp']] as const) {
      const prefix = `multi-${month}`;
      const from = `2026-${month}-01`;
      const to = `2026-${month}-06`;
      const newer = new Date(`2026-${month}-05T01:00:00Z`);
      const older = new Date(`${from}T01:00:00Z`);
      const outside = `2026-${month}-20`;
      const masterId = `${prefix}-master`;
      const childIds = Array.from({ length: 20 }, (_, index) => `${prefix}-child-${index}`);
      const sample = `MULTI-${month}`;
      const summary = { reports: { all: { status: 'completed', version: 1, includedSamples: [sample], pdfUrl } } };
      const fixture = db.batch();
      fixture.set(requests.doc(masterId), { status: 'completed', isVirtualMaster: true,
        childRequestIds: childIds, sampleList: [sample], analysisResultSummary: summary,
        ...(field === 'timestamp' ? { timestamp: newer } : { analysisDate: outside }) });
      for (const [index, id] of childIds.entries()) {
        fixture.set(requests.doc(id), { status: 'completed', parentMasterId: masterId,
          sampleList: [index === 0 ? sample : 'OTHER'],
          ...(field === 'approvedAt' && index === 0 ? { approvedAt: newer } : { analysisDate: outside }) });
      }
      for (let i = 0; i < 8; i++) {
        fixture.set(requests.doc(`${prefix}-analysis-${i}`), { status: 'completed', analysisDate: from, sampleList: ['OTHER'] });
        fixture.set(requests.doc(`${prefix}-approved-${i}`), { status: 'completed', approvedAt: older, sampleList: ['OTHER'] });
        if (field === 'timestamp') {
          fixture.set(requests.doc(`${prefix}-timestamp-${i}`), { status: 'completed', timestamp: older, sampleList: ['OTHER'] });
        }
      }
      const rerunId = `${prefix}-rerun`;
      fixture.set(requests.doc(rerunId), { status: 'completed', analysisDate: from,
        sampleList: [sample], analysisResultSummary: summary });
      await fixture.commit();

      const binding = cursorBinding(session.uid, namespace, ['sample-publications-v2', sample.toLowerCase(), from, to, 25]);
      const rows: string[] = [];
      cursor = null;
      let pageCount = 0;
      do {
        const usage = { queries: 0, emptyQueries: 0, returned: 0, documents: 0, permission: 0, revalidation: 0 };
        const page = await listSamplePublications(req({ sample, from, to, ...(cursor ? { cursor } : {}) }), { ...session, usage });
        const reads = usage.returned + usage.emptyQueries + usage.documents + usage.revalidation;
        t.diagnostic(`Multi-stream ${field} page ${pageCount + 1}: ${reads} reads`);
        assert.ok(reads <= 48, JSON.stringify(usage));
        if (pageCount === 0) {
          assert.equal(page.items[0]?.ownerRequestId, masterId, `${field} must emit the latest master on the first page`);
          assert.ok(page.nextCursor);
        }
        rows.push(...page.items.map(row => row.ownerRequestId));
        assertAdvanced(page.nextCursor, cursor, binding);
        cursor = page.nextCursor;
        assert.ok(++pageCount <= 5, `${field} cursor must progress and terminate`);
      } while (cursor);
      assert.deepEqual(rows, [masterId, rerunId]);
    }

    // limit counts matched batches while keeping all current matching reports per batch (excluding history)
    const multiLimitBatch = db.batch();
    const pdfGrpA = 'https://drive.google.com/file/d/limitGrpA01/view';
    const pdfGrpM = 'https://drive.google.com/file/d/limitGrpM01/view';
    const pdfBatch2 = 'https://drive.google.com/file/d/limitBatch2/view';
    const pdfHistOld = 'https://drive.google.com/file/d/limitHistOld/view';
    multiLimitBatch.set(requests.doc('limit-batch-1'), {
      status: 'completed',
      analysisDate: '2026-04-02',
      sopId: 'SOP-10',
      inputs: { batchCode: 'LMT-01' },
      sampleList: ['LIMIT-PER-BATCH'],
      analysisResultSummary: {
        reports: {
          grpA: { status: 'completed', version: 2, prefix: 'A', includedSamples: ['LIMIT-PER-BATCH'], pdfUrl: pdfGrpA },
          grpM: { status: 'completed', version: 1, prefix: 'L', includedSamples: ['LIMIT-PER-BATCH'], pdfUrl: pdfGrpM },
        },
      },
    });
    multiLimitBatch.set(requests.doc('limit-batch-1').collection('history').doc('v1_grpA'), {
      status: 'published',
      version: 1,
      reportId: 'grpA',
      prefix: 'A',
      includedSamples: ['LIMIT-PER-BATCH'],
      pdfUrl: pdfHistOld,
    });
    multiLimitBatch.set(requests.doc('limit-batch-2'), {
      status: 'completed',
      analysisDate: '2026-04-01',
      sopId: 'SOP-10',
      inputs: { batchCode: 'LMT-02' },
      sampleList: ['LIMIT-PER-BATCH'],
      analysisResultSummary: {
        reports: {
          all: { status: 'completed', version: 1, prefix: 'ALL', includedSamples: ['LIMIT-PER-BATCH'], pdfUrl: pdfBatch2 },
        },
      },
    });
    await multiLimitBatch.commit();

    const limitTwoPage = await listSamplePublications(
      req({ sample: 'LIMIT-PER-BATCH', from: '2026-04-01', to: '2026-04-02', limit: '2' }),
      session,
    );
    assert.deepEqual(
      limitTwoPage.items.map(item => [item.requestId, item.seriesId, item.version]),
      [
        ['limit-batch-1', 'grpA', 2],
        ['limit-batch-1', 'grpM', 1],
        ['limit-batch-2', 'all', 1],
      ],
    );
    if (limitTwoPage.nextCursor) {
      const limitTwoTail = await listSamplePublications(
        req({ sample: 'LIMIT-PER-BATCH', from: '2026-04-01', to: '2026-04-02', limit: '2', cursor: limitTwoPage.nextCursor }),
        session,
      );
      assert.deepEqual(limitTwoTail.items, []);
      assert.equal(limitTwoTail.nextCursor, null);
    }

    const limitOnePage1 = await listSamplePublications(
      req({ sample: 'LIMIT-PER-BATCH', from: '2026-04-01', to: '2026-04-02', limit: '1' }),
      session,
    );
    assert.deepEqual(
      limitOnePage1.items.map(item => [item.requestId, item.seriesId, item.version]),
      [
        ['limit-batch-1', 'grpA', 2],
        ['limit-batch-1', 'grpM', 1],
      ],
    );
    assert.ok(limitOnePage1.nextCursor);
    const limitOnePage2 = await listSamplePublications(
      req({ sample: 'LIMIT-PER-BATCH', from: '2026-04-01', to: '2026-04-02', limit: '1', cursor: limitOnePage1.nextCursor! }),
      session,
    );
    assert.deepEqual(
      limitOnePage2.items.map(item => [item.requestId, item.seriesId, item.version]),
      [['limit-batch-2', 'all', 1]],
    );
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
});
