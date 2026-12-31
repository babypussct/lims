import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { RulesTestEnvironment, assertFails, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, setLogLevel } from 'firebase/firestore';
import { signal } from '@angular/core';
import { ResultService } from '../../features/results/services/result.service';
import { StandardRequestService } from '../../features/standards/services/standard-request.service';
import { StandardUsageService } from '../../features/standards/services/standard-usage.service';
import { ActivityEventService } from './activity-event.service';
import { DailyChecklistMaterializerService } from './daily-checklist-materializer.service';
import { StateService } from './state.service';
import { Subject } from 'rxjs';

// Walks the two main workflows from start to end through the shipped services
// and the repository's real rules. Only the outside world (GAS, toasts) is fake.
setLogLevel('silent');

const APP_ID = 'lims-lifecycle-test-app';
const base = `artifacts/${APP_ID}`;
const approver = { uid: 'flow-qc', email: 'flow-qc@example.test', displayName: 'QC Lead', role: 'staff', roleId: 'role_qc_lead' };
const technician = { uid: 'flow-ktv', email: 'flow-ktv@example.test', displayName: 'KTV', role: 'staff', roleId: 'role_lab_technician' };
type User = typeof approver;
const sop: any = { id: 'S', name: 'SOP S', category: 'c', ref: 'R', version: 1, consumables: [], targets: [] };

let env: RulesTestEnvironment;
const dbFor = (user: User) => env.authenticatedContext(user.uid, { email: user.email }).firestore();
async function admin<T>(work: (db: any) => Promise<T>): Promise<T> {
  let result!: T;
  await env.withSecurityRulesDisabled(async context => { result = await work(context.firestore()); });
  return result;
}
const seed = (path: string, data: object) => admin(db => setDoc(doc(db, `${base}/${path}`), data));
const read = (path: string) => admin(async db => (await getDoc(doc(db, `${base}/${path}`))).data() as any);
const list = (path: string) => admin(async db =>
  (await getDocs(collection(db, `${base}/${path}`))).docs.map(row => ({ id: row.id, ...row.data() }) as any));
const publicStatus = async (id: string) =>
  (await getDoc(doc(env.unauthenticatedContext().firestore(), `${base}/public_traceability/${id}`))).data()?.['status'];

function session(user: User) {
  const qc = user.roleId === 'role_qc_lead';
  const fb = { db: dbFor(user), APP_ID };
  const permissions = ['batch_run', 'sop_view', 'standard_view', 'standard_request', ...(qc ? ['sop_approve', 'standard_approve', 'standard_edit'] : [])];
  const auth: any = {
    canApprove: () => qc, canRunBatch: () => true, isManager: () => false, getRequestScope: () => 'session',
    currentUser: () => user, currentUserUid: () => user.uid, userPermissions: () => permissions,
    hasPermission: (permission: string) => permissions.includes(permission),
    canAssignStandards: () => qc, canHandOverStandards: () => qc, canHandOverStandardTo: () => qc, isStandardsAccount: () => false, canEditStandards: () => qc, canViewReports: () => qc, getDeltaCacheScope: () => user.uid,
  };
  const toasts: string[] = [];
  const toast = { show: (message: string) => toasts.push(message) };
  const activityEvents = Object.assign(Object.create(ActivityEventService.prototype), { fb, auth });
  const quiet: any = new Proxy({}, { get: () => async () => undefined });
  const dailyChecklistMaterializer = Object.assign(Object.create(DailyChecklistMaterializerService.prototype), { fb, invalidatedDateSubject: new Subject() });
  const state: any = Object.assign(Object.create(StateService.prototype), {
    fb, auth, toast, activityEvents, dailyChecklistMaterializer,
    MAX_DIRECT_REQUEST_PAYLOAD_BYTES: 850_000,
    statsService: { incrementStatsWithReconciliation: async () => {}, reconcilePendingStats: async () => {} },
    sops: signal([sop]), inventoryMap: signal({}), safetyConfig: signal({ defaultMargin: 0, rules: {} }),
    injector: { get: () => ({ calculateSopNeeds: () => [] }) }, confirmationService: { confirm: async () => true },
    dispatchActivityNotificationIfEnabled: async () => {}, getAvailableTargetGroupsForTraceability: async () => [],
  });
  const sent: any[] = [];
  const gas = { fail: '' };
  const results: any = Object.assign(Object.create(ResultService.prototype), {
    fb, auth, toast, activityEvents, dailyChecklistMaterializer, notificationCenter: quiet, readMonitor: { record() {} },
    readPaths: { isEnabled: () => true },
    reportService: { archiveReports: async () => undefined, generateReport: async (payload: any) => {
      sent.push(payload);
      if (gas.fail) throw new Error(gas.fail);
      const id = payload.requestId.replace(/[^A-Za-z0-9]/g, '').slice(-40);
      return {
        success: true, createdAt: new Date().toISOString(), docId: 'doc' + id, pdfId: 'pdf' + id, fileName: 'KQ.pdf',
        pdfUrl: `https://drive.google.com/file/d/pdf${id}/view`, pdfViewUrl: `https://drive.google.com/file/d/pdf${id}/preview`,
        docsUrl: `https://docs.google.com/document/d/doc${id}/preview`,
      };
    } },
  });
  const shared = { fb, auth, activityEvents, notificationCenter: quiet, readMonitor: { record() {} }, tagCatalog: quiet,
    publishStandardCacheProjection() {}, publishRequestChanges() {} };
  return {
    fb, state, results, sent, gas, toasts,
    loans: Object.assign(Object.create(StandardRequestService.prototype), shared) as any,
    usage: Object.assign(Object.create(StandardUsageService.prototype), shared, { historyPages: new Map() }) as any,
  };
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-lims-lifecycle',
    firestore: { rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8') }
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  for (const user of [approver, technician]) await seed(`users/${user.uid}`, { ...user, permissions: [], customPermissions: [] });
  await seed('sops/S', sop);
  await seed('inventory/chem', { id: 'chem', name: 'chem', stock: 10, unit: 'ml', lastUpdated: serverTimestamp() });
});
after(() => env.cleanup());

test('batch: request, approval, checklist, results, publication, reprint, trace and revoke stay linked', async () => {
  const ktv = session(technician), qc = session(approver);
  const why = () => [...ktv.toasts, ...qc.toasts].join(' | ');
  const need = (amount: number): any => ({ name: 'chem', isComposite: false, stockNeed: amount, totalQty: amount, baseAmount: amount, unit: 'ml', stockUnit: 'ml', breakdown: [] });
  const inputs = (analysisDate: string) => ({ n_sample: 2, analysisDate, sampleList: ['A1', 'B1'], safetyMargin: 0 });
  const entries = async (date: string) => Object.keys((await read(`daily_checklists/${date}`))?.entries || {});

  await ktv.state.submitRequest(sop, [need(1)], inputs('2026-12-24'));
  const [pending] = await list('requests');
  assert.equal(pending?.status, 'pending', why());
  const id = pending.id;
  const row = async () => ({ id, ...(await read(`requests/${id}`)) });
  assert.deepEqual(await entries('2026-12-24'), [], 'a pending batch is not on the checklist');

  const approved = await qc.state.approveRequest(await row());
  assert.ok(approved, why());
  assert.equal((await read('inventory/chem')).stock, 9);
  assert.equal(await publicStatus(id), 'approved');
  assert.deepEqual(await entries('2026-12-24'), [id]);
  const firstJob = (await row()).currentPrintJobId;
  const firstWorksheet = await read(`print_jobs/${firstJob}`);
  assert.ok(firstWorksheet, 'the approved worksheet is stored');

  // Date and amount change: the checklist follows and the first worksheet stays as printed.
  assert.ok(await qc.state.updateApprovedRequest(await row(), sop, [need(2)], inputs('2026-12-25')), why());
  assert.deepEqual([await entries('2026-12-24'), await entries('2026-12-25')], [[], [id]]);
  assert.equal((await read('inventory/chem')).stock, 8);
  assert.notEqual((await row()).currentPrintJobId, firstJob);
  assert.deepEqual(await read(`print_jobs/${firstJob}`), firstWorksheet, 'reprinting the first worksheet gives the same content');

  assert.equal((await ktv.results.acquireLock(id, technician.email, technician.displayName)).acquired, true);
  const save = (who: typeof ktv, value: string) => who.results.saveDraft(id, { page1Data: { d: '1' }, resultData: { A1: { v: value }, B1: { v: 'ND' } } }, true, false);
  assert.equal(await save(ktv, '0'), true, why());
  await ktv.results.releaseLock(id);

  // GAS times out: no version is issued, and the retry asks for the same PDF again.
  const publish = () => qc.results.publishReport(id, {}, { action: 'generate_pdf', sopId: 'S', metadata: {}, samples: [] }, 'ALL', ['A1', 'B1']);
  qc.gas.fail = 'GAS timeout';
  assert.equal((await publish()).success, false);
  assert.deepEqual(await list(`requests/${id}/history`), []);
  qc.gas.fail = '';
  const first = await publish();
  assert.equal(first.success, true, `${first.error} | ${why()}`);
  assert.equal(first.version, 1);
  assert.equal(qc.sent[1].requestId, qc.sent[0].requestId, 'the retry does not create a second PDF request');
  assert.equal((await row()).status, 'completed');

  // A stale screen cannot revoke a published batch.
  await qc.state.revokeApproval({ ...(await row()), status: 'approved' }, 'pending');
  assert.equal((await row()).status, 'completed');
  assert.equal((await read('inventory/chem')).stock, 8);

  const issued = (await list(`requests/${id}/history`))[0];
  assert.ok(await qc.results.unlockToEdit(id), why());
  assert.equal(await save(qc, '5'), true, why());
  const second = await publish();
  assert.equal(second.version, 2, second.error);
  const history = await qc.results.getHistory(id);
  assert.deepEqual(history.map((item: any) => item.version).sort(), [1, 2]);
  const kept = (await list(`requests/${id}/history`)).find(item => item.version === 1);
  assert.equal(kept.pdfUrl, issued.pdfUrl);
  assert.deepEqual(kept.resultDataBackup, { A1: { v: '0' }, B1: { v: 'ND' } }, 'version 1 keeps its own numbers');

  const draft = await qc.results.getDraft(id);
  assert.ok(await qc.results.resetResults(id, draft), why());
  // Once results were entered the batch is a draft again and its chemicals stay used.
  assert.equal((await row()).status, 'draft', why());
  await qc.state.revokeApproval(await row(), 'rejected');
  assert.equal((await row()).status, 'draft');
  assert.equal((await read('inventory/chem')).stock, 8);
  const issuedVersions = (await list(`requests/${id}/history`)).map(item => item.version);
  assert.ok(issuedVersions.includes(1) && issuedVersions.includes(2), 'issued versions are never lost');
  assert.deepEqual(await read(`print_jobs/${firstJob}`), firstWorksheet);

  // A batch without results is revoked: stock, checklist and the public QR all follow.
  await ktv.state.submitRequest(sop, [need(3)], inputs('2026-12-26'));
  const other = (await list('requests')).find(item => item.id !== id);
  assert.ok(await qc.state.approveRequest(other), why());
  assert.deepEqual([(await read('inventory/chem')).stock, await publicStatus(other.id), await entries('2026-12-26')], [5, 'approved', [other.id]]);
  await qc.state.revokeApproval({ id: other.id, ...(await read(`requests/${other.id}`)) }, 'rejected');
  assert.deepEqual([(await read('inventory/chem')).stock, await publicStatus(other.id), await entries('2026-12-26')], [8, 'rejected', []], why());
  const card = await list('inventory/chem/history');
  assert.equal(card.reduce((sum, item) => sum + item.amountChange, 0), -2, 'the stock card explains the balance');
  assert.equal(await publicStatus(id), 'approved', 'the other batch keeps its own status');
  assert.ok(await read(`logs/${approved.logId}`), 'the approval log remains');
});

test('standard: request, handout, use, return, history and statistics agree on the amount', async () => {
  const ktv = session(technician), qc = session(approver);
  // An older record without CAS, manufacturer or lot number.
  await seed('reference_standards/std', {
    id: 'std', name: 'Chuẩn A', internal_id: 'A001', unit: 'mg', initial_amount: 100, current_amount: 100,
    status: 'AVAILABLE', lastUpdated: serverTimestamp()
  });
  const standard = () => read('reference_standards/std');
  const request: any = {
    standardId: 'std', standardName: 'Chuẩn A', lotNumber: undefined, internalId: 'A001', purpose: 'Phân tích', status: 'PENDING_APPROVAL',
    requestedBy: technician.uid, requestedByName: technician.displayName, requestDate: Date.now(), expectedAmount: 10, totalAmountUsed: 0,
  };
  await ktv.loans.createRequest(request);
  const loan = () => read(`standard_requests/${request.id}`);
  assert.equal((await loan()).status, 'PENDING_APPROVAL');

  await assert.rejects(ktv.loans.dispenseStandard(request.id, 'std', technician.uid, technician.displayName), /không có quyền/);
  await qc.loans.dispenseStandard(request.id, 'std', approver.uid, approver.displayName);
  assert.deepEqual([(await loan()).status, (await standard()).status, (await standard()).current_holder_uid], ['IN_PROGRESS', 'IN_USE', technician.uid]);

  const use = (amount: number) => ktv.usage.logUsageForRequest(request.id, 'std', amount, 'mg', 'Phân tích', technician.uid, technician.displayName);
  await use(10);
  await use(5);
  assert.equal((await standard()).current_amount, 85);
  assert.equal((await loan()).totalAmountUsed, 15);
  await assert.rejects(use(1000));
  assert.equal((await standard()).current_amount, 85, 'a refused use changes nothing');

  await qc.loans.returnStandard(request.id, 'std', approver.uid, approver.displayName, false, 20, 'mg');
  assert.deepEqual([(await loan()).status, (await standard()).status, (await standard()).current_amount], ['COMPLETED', 'AVAILABLE', 80]);
  await assert.rejects(use(1), /trạng thái/);

  const page = await qc.usage.getUsageHistoryPage('std');
  const range = await qc.usage.queryUsageLogsByDateRange(Date.now() - 86_400_000, Date.now() + 86_400_000);
  const total = (items: any[]) => items.reduce((sum, item) => sum + item.amount_used, 0);
  assert.deepEqual([total(page.items), total(range.items)], [20, 20], 'history and statistics add up to what left the bottle');
  assert.ok([...page.items, ...range.items].every(item => item.userId === technician.uid && item.requestId === request.id));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), `${base}/standard_requests/${request.id}`)));
});
