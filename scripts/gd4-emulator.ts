import '@angular/compiler';
import assert from 'node:assert/strict';
import { signal } from '@angular/core';
import { deleteApp, initializeApp } from 'firebase/app';
import { collection, connectFirestoreEmulator, doc, type Firestore, getDoc, getDocs, getFirestore, setDoc, terminate, Timestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { ResultService } from '../src/app/features/results/services/result.service';
import { StandardCacheService } from '../src/app/features/standards/services/standard-cache.service';

/** M18: publish through the real ResultService with a fake GAS, with the switch off and on. */
async function publications(db: Firestore, APP_ID: string) {
  const at = (path: string) => doc(db, `artifacts/${APP_ID}/${path}`);
  const service = (uid: string, targeted: boolean, sent: any[]) => Object.assign(Object.create(ResultService.prototype), {
    fb: { db, APP_ID }, readPaths: { isEnabled: () => targeted }, readMonitor: { record() {} },
    auth: {
      isManager: () => true, canRunBatch: () => true, canApprove: () => true, userPermissions: () => ['*'],
      currentUserUid: () => uid, currentUser: () => ({ uid, email: uid + '@test.invalid', displayName: uid }),
    },
    toast: { show() {} }, dailyChecklistMaterializer: { materializeEntryGroupsBestEffort: async () => undefined },
    logActivity: async () => null, notificationCenter: { dispatchActivityProjectionIfEnabled: async () => undefined },
    reportService: { generateReport: async (payload: any) => {
      sent.push(payload);
      const id = payload.requestId.replace(/[^A-Za-z0-9]/g, '').slice(-40);
      return {
        success: true, createdAt: new Date().toISOString(), docId: 'doc' + id, pdfId: 'pdf' + id, fileName: 'KQ.pdf',
        pdfUrl: `https://drive.google.com/file/d/pdf${id}/view`, pdfViewUrl: `https://drive.google.com/file/d/pdf${id}/preview`,
        docsUrl: `https://docs.google.com/document/d/doc${id}/preview`,
      };
    } },
  }) as any;
  const publish = (target: any, id: string, prefix = 'ALL', samples = ['A1', 'B1']) =>
    target.publishReport(id, {}, { action: 'generate_pdf', sopId: 'x', metadata: {}, samples: [] }, prefix, samples);
  const reopen = (id: string) => updateDoc(at('requests/' + id), { status: 'draft' });
  const outcomes: unknown[] = [];

  for (const targeted of [false, true]) {
    const id = targeted ? 'publish-targeted' : 'publish-scan', sent: any[] = [];
    await setDoc(at('requests/' + id), { sopId: 'SOP-X', sopName: 'X', status: 'draft', sampleList: ['A1', 'B1'] });
    await setDoc(at('results_details/' + id), { requestId: id, sopId: 'SOP-X', page1Data: {}, resultData: { A1: { v: '0' }, B1: { v: 'ND' } } });
    // Old publications: a gap at v2 to v4, and one row that never had a version.
    await setDoc(at(`requests/${id}/history/v1`), { version: 1, resultDataBackup: { A1: { v: '1' } } });
    await setDoc(at(`requests/${id}/history/v5_ALL_5`), { version: 5 });
    await setDoc(at(`requests/${id}/history/old`), { pdfUrl: 'x' });
    const user = service('one', targeted, sent), versions: number[] = [];
    const step = async (prefix?: string, samples?: string[]) => {
      const result = await publish(user, id, prefix, samples);
      assert.equal(result.success, true, result.error);
      versions.push(result.version);
      await reopen(id);
    };
    await step();
    await step();
    await step('A', ['A1']);
    await step('A', ['A1']);
    // After a reset the batch forgets its versions, but issued numbers are never reused.
    await updateDoc(at('requests/' + id), { analysisResultSummary: {} });
    await step();

    // Two people publish at once: one version is committed and the other person is refused.
    const both = await Promise.all([publish(user, id), publish(service('two', targeted, sent), id)]);
    assert.equal(both.filter(result => result.success).length, 1);
    versions.push(both.find(result => result.success).version);

    // GAS answered but saving failed: the retry resumes the same job and the same PDF request.
    await reopen(id);
    const save = user.saveDraft;
    user.saveDraft = async () => false;
    assert.equal((await publish(user, id)).success, false);
    user.saveDraft = save;
    const interrupted = sent.at(-1).requestId;
    await step();
    assert.equal(sent.at(-1).requestId, interrupted);

    const history = await getDocs(collection(db, `artifacts/${APP_ID}/requests/${id}/history`));
    assert.deepEqual(history.docs.find(row => row.id === 'v1')!.data(), { version: 1, resultDataBackup: { A1: { v: '1' } } });
    assert.deepEqual((await getDoc(at(`requests/${id}/history/v6_ALL_6`))).data()?.['resultDataBackup'], { A1: { v: '0' }, B1: { v: 'ND' } });
    outcomes.push({ versions, rows: history.size });
  }
  assert.deepEqual(outcomes[1], outcomes[0], 'both paths issue the same versions');
  console.log(JSON.stringify(outcomes[1]));
}

// Local emulator only, with generated data. See docs/LIMS-Checklist-v3.md (GĐ4).
async function run() {
  const app = initializeApp({ projectId: 'demo-lims-gd4' });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 18876);
  const APP_ID = 'gd4-' + Date.now();
  const ref = (path: string) => doc(db, `artifacts/${APP_ID}/${path}`);
  try {
    // M06: 503 active rows over two pages, one without lastUpdated, plus rows that must stay hidden.
    for (let start = 0; start < 503; start += 400) {
      const batch = writeBatch(db);
      for (let i = start; i < Math.min(503, start + 400); i++) {
        batch.set(ref('reference_standards/s' + String(i).padStart(4, '0')), {
          name: 'S' + i, status: i % 2 ? 'IN_USE' : 'AVAILABLE', cas_number: '0050-00-0',
          ...(i === 502 ? {} : { lastUpdated: Timestamp.fromMillis(1_700_000_000_000 + i) }),
        });
      }
      await batch.commit();
    }
    const hidden = writeBatch(db);
    hidden.set(ref('reference_standards/x-hidden'), { status: 'AVAILABLE', _isDeleted: true });
    hidden.set(ref('reference_standards/x-deleted'), { status: 'DELETED' });
    await hidden.commit();
    const cache = Object.assign(Object.create(StandardCacheService.prototype), {
      cacheVersion: signal(0), fb: { db, APP_ID }, auth: { getDeltaCacheScope: () => 'a' }, readMonitor: { record() {} },
    }) as any;
    const first = await cache.loadCompleteActiveCatalogue();
    assert.equal(first.items.length, 503);
    assert.equal(new Set(first.items.map((item: any) => item.id)).size, 503);
    assert.ok(first.items.some((item: any) => item.id === 's0502' && !item.lastUpdated), 'rows without lastUpdated are exported');
    assert.ok(first.items.every((item: any) => item.cas_number === '0050-00-0'));
    assert.equal((await cache.loadCompleteActiveCatalogue(60_000)).reads, 0, 'filtering a verified list reads nothing');
    console.log('M06 passed');
    await publications(db, APP_ID);
    console.log('M18 passed');
  } finally {
    await terminate(db);
    await deleteApp(app);
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
