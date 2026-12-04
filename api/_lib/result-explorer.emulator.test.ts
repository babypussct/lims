import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { batchDetail, historicalPublication, history, listBatches } from '../result-explorer.js';
import type { VercelRequest } from './vercel-types.js';
import { cursorBinding, decodeCursor, encodeCursor } from './result-explorer.js';
import { capturePublishedValues } from './published-report-values.js';

test('Result Explorer reads paginated completed requests and scoped history without changing documents', async () => {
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

    const unfinished = await listBatches(req({ from: '2026-10-01', to: '2026-10-03', scope: 'unfinished' }), session);
    assert.deepEqual(unfinished.items.map(item => [item.requestId, item.completed]), [['reopened', false]]);
    assert.equal((await batchDetail(session, 'reopened', 'approved')).batch.completed, false);
    await assert.rejects(batchDetail(session, 'reopened'), { status: 404 });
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
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
});
