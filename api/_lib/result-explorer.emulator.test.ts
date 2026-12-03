import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { batchDetail, historicalPublication, history, listBatches } from '../result-explorer.js';
import type { VercelRequest } from './vercel-types.js';
import { cursorBinding, encodeCursor } from './result-explorer.js';

test('Result Explorer reads paginated completed requests and scoped history without changing documents', async () => {
  assert.match(process.env['FIRESTORE_EMULATOR_HOST'] || '', /^(127\.0\.0\.1|localhost):\d+$/);
  const app = initializeApp({ projectId: 'demo-lims-result-explorer' }, 'result-explorer-fixture');
  const db = getFirestore(app);
  const namespace = 'fixture-' + Date.now();
  const session = { db, namespace, uid: 'fixture-user', secret: 'fixture-secret-32-characters-long' };
  const requests = db.collection(`artifacts/${namespace}/requests`);
  const req = (query: VercelRequest['query']): VercelRequest => ({ method: 'GET', headers: {}, query });
  const pdfUrl = 'https://drive.google.com/file/d/abcdefghijk/view';
  try {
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
      cursor = page.nextCursor;
      assert.ok(all.length <= expected.length);
    } while (cursor);
    assert.deepEqual(all, expected.sort().reverse());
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
      assert.ok(denseIds.length <= 313);
      cursor = page.nextCursor;
    } while (cursor);
    assert.deepEqual(denseIds, [...Array.from({ length: 310 }, (_, i) => `dense-${String(309 - i).padStart(3, '0')}`),
      'fallback-b', 'fallback-a', 'timestamp-only']);
    const rarePage = await listBatches(req({ from: denseDay, to: denseDay, search: 'rare-sample', limit: '1' }), session);
    assert.equal(rarePage.completeness, 'partial');
    assert.deepEqual(rarePage.items, []);
    assert.ok(rarePage.nextCursor);
    const found = await listBatches(req({ from: denseDay, to: denseDay, search: 'rare-sample', limit: '1', cursor: rarePage.nextCursor! }), session);
    assert.deepEqual(found.items.map(item => item.requestId), ['dense-000']);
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
    await requests.doc('b').update({ status: 'approved' });
    assert.deepEqual((await batchDetail(session, 'a')).publications, []);
    await assert.rejects(history(req({ owner: 'master' }), session, 'a'), { status: 404 });
    await assert.rejects(historicalPublication(req({ owner: 'master', historyId: 'v1_single' }), session, 'a'), { status: 404 });
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
});
