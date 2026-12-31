import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import {
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  deleteField,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setLogLevel,
  setDoc,
  updateDoc,
  writeBatch,
  where,
  runTransaction,
  type DocumentReference,
  type Transaction
} from 'firebase/firestore';
import { Injector, runInInjectionContext } from '@angular/core';
import { FirebaseService } from './firebase.service';
import { AuthService } from './auth.service';
import { StatsService } from './stats.service';
import { SopReassignmentService } from '../../features/results/services/sop-reassignment.service';
import { CalculatorService } from './calculator.service';
import { ActivityEventService } from './activity-event.service';
import type { Sop } from '../models/sop.model';
import { persistDutyMonthImport } from '../../features/duty-stats/duty-tsv-import.persistence';
import { DUTY_TSV_HEADER, parseDutyTsv } from '../../features/duty-stats/duty-tsv-import';
import type { DutyScheduleEntry } from '../../features/duty-stats/duty-schedule.model';
import { ResultService } from '../../features/results/services/result.service';
import { publicationRevision } from '../../features/results/services/report-request-id';
import { StandardCodeRegistryService } from '../../features/standards/services/standard-code-registry.service';
import { StandardCodeRecallService } from '../../features/standards/services/standard-code-recall.service';
import { StandardInternalIdSyncService } from '../../features/standards/services/standard-internal-id-sync.service';

// These tests intentionally exercise denied reads/writes. Keep expected Rules
// denials out of the test output so real warnings remain visible.
setLogLevel('silent');

const PROJECT_ID = 'demo-lims-smart-batch-rules';
const APP_ID = 'lims-rules-test-app';
test('monthly TSV import commits 31 dates, keeps existing, replaces selected and rejects stale or unauthorized writes atomically', async () => {
  const people = Array.from({ length: 21 }, (_, i) => ({ id: `tsv-person-${i}`, displayName: `Người ${i}`, active: true }));
  await env.withSecurityRulesDisabled(async context => {
    const seedDb = context.firestore();
    await Promise.all(people.map(person => setDoc(doc(seedDb, `artifacts/${APP_ID}/duty_staff/${person.id}`), person)));
  });
  const month = '2027-01';
  const tsv = [DUTY_TSV_HEADER, ...Array.from({ length: 31 }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}\tNgười ${i % 21}\t18:00\t`)].join('\n');
  const plan = parseDutyTsv(tsv, month, people).rows.map(row => ({ ...row, previous: null as DutyScheduleEntry | null, replace: false }));
  const db = dbFor(users.customDutyManage);
  const save = (text = tsv, rows = plan, uid: string = users.customDutyManage.uid, database = db, verificationText = text) => persistDutyMonthImport(database as never, APP_ID, uid, people, text, month, rows, verificationText);
  const mismatchedVerification = tsv.replace('Người 0\t18:00', 'Người 1\t18:00');
  await assert.rejects(() => save(tsv, plan, users.customDutyManage.uid, db, mismatchedVerification), /xác minh lần 2.*khớp/i);
  assert.deepEqual(await save(), { created: 31, replaced: 0, kept: 0 });
  const current = await Promise.all(plan.map(async row => {
    const snapshot = await getDoc(doc(db, `artifacts/${APP_ID}/duty_schedules/${row.date}`));
    return { ...row, previous: { id: snapshot.id, ...snapshot.data() } as DutyScheduleEntry };
  }));
  assert.equal(current[0].previous.updatedByUid, users.customDutyManage.uid);
  await assert.rejects(() => save(tsv, current), /Không có ngày/);
  const editedTsv = tsv.replace('Người 0\t18:00', 'Người 1\t19:00');
  const editedRows = parseDutyTsv(editedTsv, month, people).rows.map((row, i) => ({ ...row, previous: current[i].previous, replace: i === 0 }));
  assert.deepEqual(await save(editedTsv, editedRows), { created: 0, replaced: 1, kept: 30 });
  const changed = await getDoc(doc(db, `artifacts/${APP_ID}/duty_schedules/2027-01-01`));
  assert.equal(changed.data()?.startTime, '19:00');
  assert.deepEqual(changed.data()?.createdAt, current[0].previous.createdAt);
  // The second selected day must remain untouched when the first review is stale.
  const beforeSecond = current[1].previous;
  await assert.rejects(() => save(tsv, current.map((row, i) => ({ ...row, replace: i < 2 }))), /vừa thay đổi/);
  assert.deepEqual((await getDoc(doc(db, `artifacts/${APP_ID}/duty_schedules/2027-01-02`))).data()?.updatedAt, beforeSecond.updatedAt);
  const denied = dbFor(users.staffDefault);
  await assert.rejects(() => save(tsv, current.map((row, i) => ({ ...row, replace: i === 1 })), users.staffDefault.uid, denied), /permission|PERMISSION/i);
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), `artifacts/${APP_ID}/duty_staff/tsv-person-1`), { active: false });
  });
  await assert.rejects(() => save(tsv, current.map((row, i) => ({ ...row, replace: i === 1 }))), /nhân sự vừa thay đổi/);
});

test('monthly TSV import stores unresolved duty positions for later verification without creating fake staff', async () => {
  const person = { id: 'tsv-known-person', displayName: 'Phương', active: true };
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/duty_staff/${person.id}`), person);
  });

  const month = '2026-09';
  const tsv = `${DUTY_TSV_HEADER}\n2026-09-16\tPhương | ?\t18:00\tCHƯA RÕ`;
  const parsed = parseDutyTsv(tsv, month, [person]);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.rows[0].errors, []);
  assert.deepEqual(parsed.rows[0].staffIds, [person.id]);
  assert.deepEqual(parsed.rows[0].unresolvedAssignees, ['?']);

  const reviewed = parsed.rows.map(row => ({ ...row, previous: null as DutyScheduleEntry | null, replace: false }));
  const db = dbFor(users.customDutyManage);
  assert.deepEqual(
    await persistDutyMonthImport(db as never, APP_ID, users.customDutyManage.uid, [person], tsv, month, reviewed, tsv),
    { created: 1, replaced: 0, kept: 0 },
  );

  const stored = (await getDoc(doc(db, `artifacts/${APP_ID}/duty_schedules/2026-09-16`))).data();
  assert.deepEqual(stored?.staffIds, [person.id]);
  assert.deepEqual(stored?.unresolvedAssignees, ['?']);
  assert.equal(stored?.needsVerification, true);
  assert.equal(stored?.sourceAssignees, 'Phương | ?');
  assert.equal(stored?.note, 'CHƯA RÕ');

  await assertFails(setDoc(doc(db, `artifacts/${APP_ID}/duty_schedules/2026-09-17`), {
    date: '2026-09-17',
    staffIds: [person.id],
    unresolvedAssignees: '?',
    needsVerification: true,
    sourceAssignees: 'Phương | ?',
    startTime: '18:00',
    status: 'planned',
    note: 'CHƯA RÕ',
    source: 'import',
    createdAt: serverTimestamp(),
    createdByUid: users.customDutyManage.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.customDutyManage.uid,
  }));
});
const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

const users = {
  viewer: { uid: 'viewer', email: 'viewer@example.test', displayName: 'Viewer', role: 'viewer', roleId: 'role_viewer', permissions: [], customPermissions: [] },
  pending: { uid: 'pending', email: 'pending@example.test', displayName: 'Pending', role: 'pending', roleId: 'role_pending', permissions: [], customPermissions: [] },
  batchA: { uid: 'batch-a', email: 'batch-a@example.test', displayName: 'Batch A', role: 'staff', roleId: 'role_lab_technician', permissions: [], customPermissions: [] },
  batchB: { uid: 'batch-b', email: 'batch-b@example.test', displayName: 'Batch B', role: 'staff', roleId: 'role_lab_technician', permissions: [], customPermissions: [] },
  approver: { uid: 'approver', email: 'approver@example.test', displayName: 'Approver', role: 'staff', roleId: 'role_qc_lead', permissions: [], customPermissions: [] },
  staffDefault: { uid: 'staff-default', email: 'staff-default@example.test', displayName: 'Staff Default', role: 'staff', roleId: 'role_staff_default', permissions: [], customPermissions: [] },
  customReportOnly: { uid: 'report-only', email: 'report-only@example.test', displayName: 'Report Only', role: 'staff', roleId: 'role_custom_report_only', permissions: [], customPermissions: ['report_view'] },
  customUserManage: { uid: 'user-manage', email: 'user-manage@example.test', displayName: 'User Manage', role: 'staff', roleId: 'role_custom_user_manage', permissions: [], customPermissions: ['user_manage'] },
  customSystemManage: { uid: 'system-manage', email: 'system-manage@example.test', displayName: 'System Manage', role: 'staff', roleId: 'role_custom_system_manage', permissions: [], customPermissions: ['system_manage'] },
  customMasterDataManage: { uid: 'master-data-manage', email: 'master-data-manage@example.test', displayName: 'Master Data Manage', role: 'staff', roleId: 'role_custom_master_data_manage', permissions: [], customPermissions: ['master_data_manage'] },
  customPolicyManage: { uid: 'policy-manage', email: 'policy-manage@example.test', displayName: 'Policy Manage', role: 'staff', roleId: 'role_custom_policy_manage', permissions: [], customPermissions: ['policy_manage'] },
  customDutyManage: { uid: 'duty-manage', email: 'duty-manage@example.test', displayName: 'Duty Manager', role: 'staff', roleId: 'role_custom_duty_manage', permissions: [], customPermissions: ['duty_manage'] },
  inventoryViewer: { uid: 'inventory-viewer', email: 'inventory-viewer@example.test', displayName: 'Inventory Viewer', role: 'staff', roleId: 'role_custom_inventory_viewer', permissions: [], customPermissions: ['inventory_view'] },
  standardViewer: { uid: 'standard-viewer', email: 'standard-viewer@example.test', displayName: 'Standard Viewer', role: 'staff', roleId: 'role_custom_standard_viewer', permissions: [], customPermissions: ['standard_view'] },
  manager: { uid: 'manager', email: 'manager@example.test', displayName: 'Manager', role: 'manager', roleId: 'role_manager', permissions: [], customPermissions: [] }
} as const;

type TestUser = (typeof users)[keyof typeof users];

let env: RulesTestEnvironment;

function dbFor(user: TestUser) {
  return env.authenticatedContext(user.uid, { email: user.email }).firestore();
}

async function seedBaseData(): Promise<void> {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all(Object.values(users).map(user => setDoc(
      doc(db, `artifacts/${APP_ID}/users/${user.uid}`),
      {
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        roleId: user.roleId,
        permissions: [...user.permissions],
        customPermissions: [...user.customPermissions]
      }
    )));

    const seedTime = Timestamp.fromMillis(1_700_000_000_000);
    const activityEvent = (
      id: string,
      actor: TestUser,
      action: string,
      module: 'RESULT' | 'INVENTORY' | 'STANDARD' | 'SYSTEM',
      audience: 'RESULT_VIEW' | 'RESULT_OPERATOR' | 'INVENTORY_VIEW' | 'INVENTORY_OPERATOR' | 'STANDARD_VIEW' | 'STANDARD_OPERATOR' | 'SYSTEM_ADMIN',
      importance: 'NORMAL' | 'IMPORTANT' | 'WARNING',
      auditClass: 'BUSINESS' | 'SYSTEM',
      activityVisible = true,
      publicTraceable = false,
      extra: Record<string, unknown> = {}
    ) => ({
      id,
      eventId: id,
      schemaVersion: 2,
      action,
      module,
      audience,
      importance,
      auditClass,
      activityVisible,
      actorUid: actor.uid,
      actorName: actor.displayName,
      user: actor.displayName,
      details: `${action} test event`,
      timestamp: seedTime,
      lastUpdated: seedTime,
      publicTraceable,
      ...extra
    });
    await Promise.all([
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_custom_report_only`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_custom_user_manage`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_custom_system_manage`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_custom_master_data_manage`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_custom_policy_manage`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_custom_duty_manage`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_custom_inventory_viewer`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_custom_standard_viewer`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_downgraded`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/print_jobs/owned-by-a`), {
        requestId: 'request-a',
        createdByUid: users.batchA.uid,
        createdBy: users.batchA.displayName,
        createdAt: seedTime,
        lastUpdated: seedTime
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/print_jobs/owned-by-b`), {
        requestId: 'request-b',
        createdByUid: users.batchB.uid,
        createdBy: users.batchB.displayName,
        createdAt: seedTime,
        lastUpdated: seedTime
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/requests/pending-request`), {
        sopId: 'sop-1',
        sopName: 'SOP 1',
        items: [],
        status: 'pending',
        user: users.batchA.displayName,
        timestamp: seedTime,
        lastUpdated: seedTime
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/requests/pending-manager-request`), {
        sopId: 'sop-1',
        sopName: 'SOP 1',
        items: [],
        status: 'pending',
        user: users.batchA.displayName,
        timestamp: seedTime,
        lastUpdated: seedTime
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/result-op-manager`), activityEvent(
        'result-op-manager', users.manager, 'SAVE_RESULT_DRAFT', 'RESULT', 'RESULT_OPERATOR', 'NORMAL', 'BUSINESS'
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/result-op-qc`), activityEvent(
        'result-op-qc', users.approver, 'SAVE_RESULT_DRAFT', 'RESULT', 'RESULT_OPERATOR', 'NORMAL', 'BUSINESS'
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/result-op-lab-b`), activityEvent(
        'result-op-lab-b', users.batchB, 'SAVE_RESULT_DRAFT', 'RESULT', 'RESULT_OPERATOR', 'NORMAL', 'BUSINESS'
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/result-view-manager`), activityEvent(
        'result-view-manager', users.manager, 'PUBLISH_RESULT_REPORT', 'RESULT', 'RESULT_VIEW', 'IMPORTANT', 'BUSINESS'
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/inventory-view-manager`), activityEvent(
        'inventory-view-manager', users.manager, 'UPDATE_INFO', 'INVENTORY', 'INVENTORY_VIEW', 'NORMAL', 'BUSINESS'
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/inventory-operator-manager`), activityEvent(
        'inventory-operator-manager', users.manager, 'SOFT_DELETE_ITEM', 'INVENTORY', 'INVENTORY_OPERATOR', 'WARNING', 'BUSINESS'
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/standard-view-manager`), activityEvent(
        'standard-view-manager', users.manager, 'UPDATE_STANDARD', 'STANDARD', 'STANDARD_VIEW', 'NORMAL', 'BUSINESS'
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/standard-operator-manager`), activityEvent(
        'standard-operator-manager', users.manager, 'NORMALIZE_STANDARD_NAMES', 'STANDARD', 'STANDARD_OPERATOR', 'IMPORTANT', 'BUSINESS'
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/system-maintenance`), activityEvent(
        'system-maintenance', users.manager, 'MAINTENANCE_ON', 'SYSTEM', 'SYSTEM_ADMIN', 'WARNING', 'SYSTEM'
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/public-trace`), activityEvent(
        'public-trace', users.manager, 'DIRECT_APPROVE', 'RESULT', 'RESULT_VIEW', 'IMPORTANT', 'BUSINESS', true, true,
        { targetType: 'REQUEST', requestId: 'public-request', printable: true }
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/logs/private-business`), activityEvent(
        'private-business', users.manager, 'APPROVE_REQUEST', 'RESULT', 'RESULT_VIEW', 'IMPORTANT', 'BUSINESS'
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-requester`), {
        id: 'std-requester',
        name: 'Requester Standard',
        internal_id: 'AA01',
        lot_number: 'LOT-SECURE-1',
        initial_amount: 100,
        current_amount: 100,
        unit: 'mg',
        status: 'IN_USE',
        current_holder: users.batchA.displayName,
        current_holder_uid: users.batchA.uid,
        current_request_id: 'requester-lifecycle',
        has_pending_request: false,
        restock_requested: false,
        lastUpdated: seedTime
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-create`), {
        id: 'std-create',
        name: 'Create Standard',
        internal_id: 'AA02',
        lot_number: 'LOT-CREATE-1',
        initial_amount: 50,
        current_amount: 50,
        unit: 'mg',
        status: 'AVAILABLE',
        has_pending_request: false,
        lastUpdated: seedTime
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/standard_requests/requester-lifecycle`), {
        id: 'requester-lifecycle',
        requestedBy: users.batchA.uid,
        requestedByName: users.batchA.displayName,
        standardId: 'std-requester',
        standardName: 'Requester Standard',
        lotNumber: 'LOT-SECURE-1',
        requestDate: 1_700_000_000_000,
        purpose: 'Secure usage test',
        status: 'IN_PROGRESS',
        totalAmountUsed: 0,
        sopTags: [],
        usageLogs: [],
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
        _isDeleted: false,
        lastUpdated: seedTime
      }),
      setDoc(doc(db, 'releases/v26.08.11-b03'), {
        version: 'v26.08.11-b03',
        date: '11/08/2026',
        title: 'Release test',
        releaseOrder: 26081100003
      })
    ]);
  });
}

function requesterCreatePayload(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    standardId: 'std-create',
    standardName: 'Create Standard',
    lotNumber: 'LOT-CREATE-1',
    requestedBy: users.batchA.uid,
    requestedByName: users.batchA.displayName,
    requestDate: 1_786_182_400_000,
    purpose: 'Requester create test',
    status: 'PENDING_APPROVAL',
    totalAmountUsed: 0,
    usageLogs: [],
    createdAt: 1_786_182_400_000,
    updatedAt: 1_786_182_400_000,
    _isDeleted: false,
    lastUpdated: serverTimestamp(),
    ...overrides
  };
}

function secureUsageJournal(logId: string, amount = 10, overrides: Record<string, unknown> = {}) {
  return {
    id: logId,
    date: '2026-08-08T10:00:00.000Z',
    timestamp: 1_786_182_400_000,
    user: users.batchA.displayName,
    userId: users.batchA.uid,
    amount_used: amount,
    unit: 'mg',
    normalized_amount: amount,
    normalized_unit: 'mg',
    purpose: 'Secure usage event',
    standardId: 'std-requester',
    standardName: 'Requester Standard',
    lotNumber: 'LOT-SECURE-1',
    requestId: 'requester-lifecycle',
    lastUpdated: serverTimestamp(),
    ...overrides
  };
}

function buildSecureUsageBatch(logId: string, amount = 10) {
  const batchDb = dbFor(users.batchA);
  const batch = writeBatch(batchDb);
  const journal = secureUsageJournal(logId, amount);
  batch.update(doc(batchDb, `artifacts/${APP_ID}/reference_standards/std-requester`), {
    current_amount: 100 - amount,
    status: amount === 100 ? 'DEPLETED' : 'IN_USE',
    lastUpdated: serverTimestamp()
  });
  batch.update(doc(batchDb, `artifacts/${APP_ID}/standard_requests/requester-lifecycle`), {
    totalAmountUsed: amount,
    lastUsageLogId: logId,
    updatedAt: 1_786_182_400_001,
    lastUpdated: serverTimestamp()
  });
  batch.set(
    doc(batchDb, `artifacts/${APP_ID}/reference_standards/std-requester/logs/${logId}`),
    journal
  );
  batch.set(doc(batchDb, `artifacts/${APP_ID}/standard_usages/${logId}`), journal);
  return batch;
}

function canonicalActivityCreatePayload(
  id: string,
  user: TestUser,
  overrides: Record<string, unknown> = {}
) {
  return {
    id,
    eventId: id,
    schemaVersion: 2,
    action: 'SAVE_RESULT_DRAFT',
    module: 'RESULT',
    audience: 'RESULT_OPERATOR',
    importance: 'NORMAL',
    auditClass: 'BUSINESS',
    activityVisible: true,
    actorUid: user.uid,
    actorName: user.displayName,
    user: user.displayName,
    details: 'Canonical activity create test',
    metadata: { source: 'rules-emulator' },
    timestamp: serverTimestamp(),
    lastUpdated: serverTimestamp(),
    publicTraceable: false,
    ...overrides
  };
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules }
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await seedBaseData();
});

after(async () => {
  await env.cleanup();
});

test('viewer and pending profiles cannot use SmartBatch operational collections', async () => {
  for (const user of [users.viewer, users.pending]) {
    const db = dbFor(user);
    await assertFails(getDocs(collection(db, `artifacts/${APP_ID}/print_jobs`)));
    await assertFails(getDocs(collection(db, `artifacts/${APP_ID}/requests`)));
    await assertFails(setDoc(doc(db, `artifacts/${APP_ID}/requests/new-${user.uid}`), {
      sopId: 'sop-1',
      sopName: 'SOP 1',
      items: [],
      status: 'pending',
      user: user.displayName,
      timestamp: serverTimestamp(),
      lastUpdated: serverTimestamp()
    }));
  }
});

test('self-registration cannot inject permissions or protected-admin state', async () => {
  const elevatedDb = env.authenticatedContext('register-elevated', { email: 'register-elevated@example.test' }).firestore();
  await assertFails(setDoc(doc(elevatedDb, `artifacts/${APP_ID}/users/register-elevated`), {
    email: 'register-elevated@example.test',
    displayName: 'Register Elevated',
    role: 'pending',
    permissions: [],
    customPermissions: ['system_manage']
  }));

  const protectedDb = env.authenticatedContext('register-protected', { email: 'register-protected@example.test' }).firestore();
  await assertFails(setDoc(doc(protectedDb, `artifacts/${APP_ID}/users/register-protected`), {
    email: 'register-protected@example.test',
    displayName: 'Register Protected',
    role: 'pending',
    permissions: [],
    customPermissions: [],
    protectedAdmin: true
  }));

  const cleanDb = env.authenticatedContext('register-clean', { email: 'register-clean@example.test' }).firestore();
  await assertSucceeds(setDoc(doc(cleanDb, `artifacts/${APP_ID}/users/register-clean`), {
    email: 'register-clean@example.test',
    displayName: 'Register Clean',
    role: 'pending',
    permissions: [],
    customPermissions: []
  }));
});

test('pending and viewer profiles ignore forged custom administrative permissions', async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await updateDoc(doc(db, `artifacts/${APP_ID}/users/${users.pending.uid}`), {
      customPermissions: ['system_manage']
    });
    await updateDoc(doc(db, `artifacts/${APP_ID}/users/${users.viewer.uid}`), {
      customPermissions: ['system_manage']
    });
  });

  await assertFails(setDoc(doc(dbFor(users.pending), `artifacts/${APP_ID}/config/system`), { maintenanceMode: false }));
  await assertFails(setDoc(doc(dbFor(users.viewer), `artifacts/${APP_ID}/config/system`), { maintenanceMode: false }));
});

test('delegated Settings permissions write only their intended configuration domains', async () => {
  await assertSucceeds(setDoc(doc(dbFor(users.customSystemManage), `artifacts/${APP_ID}/config/system`), { maintenanceMode: false }));
  await assertFails(setDoc(doc(dbFor(users.customSystemManage), `artifacts/${APP_ID}/config/safety`), { rules: [] }));
  await assertFails(setDoc(doc(dbFor(users.customSystemManage), `artifacts/${APP_ID}/master_analytes/system-nope`), { id: 'system-nope' }));

  await assertSucceeds(setDoc(doc(dbFor(users.customMasterDataManage), `artifacts/${APP_ID}/master_analytes/master-ok`), { id: 'master-ok' }));
  await assertFails(setDoc(doc(dbFor(users.customMasterDataManage), `artifacts/${APP_ID}/config/system`), { maintenanceMode: false }));

  await assertSucceeds(setDoc(doc(dbFor(users.customPolicyManage), `artifacts/${APP_ID}/config/safety`), { rules: [] }));
  await assertFails(setDoc(doc(dbFor(users.customPolicyManage), `artifacts/${APP_ID}/master_analytes/policy-nope`), { id: 'policy-nope' }));
});

test('avatar global is protected-admin-only while staff avatar overrides remain self-scoped', async () => {
  const protectedAdmin = {
    uid: 'protected-avatar-admin',
    email: 'protected-avatar-admin@example.test',
    displayName: 'Protected Avatar Admin',
  };
  const systemPath = `artifacts/${APP_ID}/config/system`;

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, `artifacts/${APP_ID}/users/${protectedAdmin.uid}`), {
      email: protectedAdmin.email,
      displayName: protectedAdmin.displayName,
      role: 'manager',
      roleId: 'role_manager',
      permissions: [],
      customPermissions: [],
      protectedAdmin: true,
      avatarStyle: 'fun-emoji',
    });
    await setDoc(doc(db, systemPath), {
      maintenanceMode: false,
      avatarStyle: 'bottts-neutral',
    });
  });

  const protectedDb = env.authenticatedContext(protectedAdmin.uid, { email: protectedAdmin.email }).firestore();
  const managerDb = dbFor(users.manager);
  const delegatedDb = dbFor(users.customSystemManage);
  const staffDb = dbFor(users.staffDefault);

  await assertFails(updateDoc(doc(managerDb, systemPath), { avatarStyle: 'micah' }));
  await assertFails(updateDoc(doc(delegatedDb, systemPath), { avatarStyle: 'micah' }));
  await assertFails(deleteDoc(doc(managerDb, systemPath)));
  await assertSucceeds(updateDoc(doc(managerDb, systemPath), { maintenanceMode: true }));
  await assertSucceeds(updateDoc(doc(protectedDb, systemPath), { avatarStyle: 'micah' }));

  const protectedProfileRef = doc(protectedDb, `artifacts/${APP_ID}/users/${protectedAdmin.uid}`);
  await assertFails(updateDoc(protectedProfileRef, { avatarStyle: 'initials' }));
  await assertSucceeds(updateDoc(protectedProfileRef, { avatarStyle: deleteField() }));

  const staffProfileRef = doc(staffDb, `artifacts/${APP_ID}/users/${users.staffDefault.uid}`);
  await assertSucceeds(updateDoc(staffProfileRef, { avatarStyle: 'notionists' }));
  await assertSucceeds(updateDoc(staffProfileRef, { avatarStyle: deleteField() }));
  await assertFails(updateDoc(doc(staffDb, `artifacts/${APP_ID}/users/${users.manager.uid}`), { avatarStyle: 'initials' }));
});

test('user_manage cannot grant, demote, or delete Manager accounts while Manager retains non-protected control', async () => {
  const userManagerDb = dbFor(users.customUserManage);
  const managerPath = `artifacts/${APP_ID}/users/${users.manager.uid}`;
  const staffPath = `artifacts/${APP_ID}/users/${users.staffDefault.uid}`;

  await assertFails(updateDoc(doc(userManagerDb, managerPath), { role: 'staff', roleId: 'role_staff_default' }));
  await assertFails(updateDoc(doc(userManagerDb, staffPath), { role: 'manager', roleId: '' }));
  await assertFails(deleteDoc(doc(userManagerDb, managerPath)));

  await assertSucceeds(updateDoc(doc(dbFor(users.manager), staffPath), { role: 'manager', roleId: '' }));
});

test('protectedAdmin cannot be changed or deleted through client rules, including by Manager', async () => {
  const protectedUid = 'protected-manager';
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/users/${protectedUid}`), {
      email: 'protected-manager@example.test',
      displayName: 'Protected Manager',
      role: 'manager',
      roleId: 'role_manager',
      permissions: [],
      customPermissions: [],
      protectedAdmin: true
    });
  });

  const managerDb = dbFor(users.manager);
  await assertFails(updateDoc(doc(managerDb, `artifacts/${APP_ID}/users/${protectedUid}`), { role: 'staff', roleId: 'role_staff_default' }));
  await assertFails(deleteDoc(doc(managerDb, `artifacts/${APP_ID}/users/${protectedUid}`)));
});

test('protectedAdmin marker alone never grants Superadmin operations without Manager role', async () => {
  const uid = 'protected-staff';
  const systemPath = `artifacts/${APP_ID}/config/system`;
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, `artifacts/${APP_ID}/users/${uid}`), {
      email: 'protected-staff@example.test',
      displayName: 'Protected Staff',
      role: 'staff',
      roleId: 'role_staff_default',
      permissions: [],
      customPermissions: [],
      protectedAdmin: true
    });
    await setDoc(doc(db, systemPath), { maintenanceMode: false, avatarStyle: 'bottts-neutral' });
  });
  const malformedDb = env.authenticatedContext(uid, { email: 'protected-staff@example.test' }).firestore();
  await assertFails(updateDoc(doc(malformedDb, systemPath), { avatarStyle: 'micah' }));
  await assertFails(deleteDoc(doc(malformedDb, systemPath)));
});

test('release history is readable before authentication for the public changelog route', async () => {
  const publicDb = env.unauthenticatedContext().firestore();
  const snapshot = await assertSucceeds(getDocs(collection(publicDb, 'releases')));
  assert.equal(snapshot.size, 1);
  assert.equal(snapshot.docs[0].data()['version'], 'v26.08.11-b03');
});

test('Activity RESULT_OPERATOR is actor-independent and viewer/pending fail closed', async () => {
  const resultOperatorQuery = (user: TestUser) => query(
    collection(dbFor(user), `artifacts/${APP_ID}/logs`),
    where('audience', '==', 'RESULT_OPERATOR'),
    where('activityVisible', '==', true)
  );

  const labSnapshot = await assertSucceeds(getDocs(resultOperatorQuery(users.batchA)));
  assert.deepEqual(
    new Set(labSnapshot.docs.map(document => document.data()['actorUid'])),
    new Set([users.manager.uid, users.approver.uid, users.batchB.uid])
  );

  await assertFails(getDocs(resultOperatorQuery(users.staffDefault)));
  await assertFails(getDocs(resultOperatorQuery(users.viewer)));
  await assertFails(getDocs(resultOperatorQuery(users.pending)));

  const managerSnapshot = await assertSucceeds(
    getDocs(collection(dbFor(users.manager), `artifacts/${APP_ID}/logs`))
  );
  assert.equal(managerSnapshot.size, 11);
});

test('SYSTEM Activity is visible to user_manage, system_manage or Manager', async () => {
  const systemQuery = (user: TestUser) => query(
    collection(dbFor(user), `artifacts/${APP_ID}/logs`),
    where('audience', '==', 'SYSTEM_ADMIN'),
    where('activityVisible', '==', true)
  );

  await assertFails(getDocs(systemQuery(users.batchA)));
  await assertFails(getDocs(systemQuery(users.approver)));
  await assertFails(getDocs(systemQuery(users.customReportOnly)));

  const userManageSnapshot = await assertSucceeds(getDocs(systemQuery(users.customUserManage)));
  assert.equal(userManageSnapshot.size, 1);
  assert.equal(userManageSnapshot.docs[0]?.id, 'system-maintenance');

  const systemManageSnapshot = await assertSucceeds(getDocs(systemQuery(users.customSystemManage)));
  assert.equal(systemManageSnapshot.size, 1);
  assert.equal(systemManageSnapshot.docs[0]?.id, 'system-maintenance');

  const managerSnapshot = await assertSucceeds(getDocs(systemQuery(users.manager)));
  assert.equal(managerSnapshot.size, 1);
});

test('inventory and standard Activity audiences follow view/operator permissions', async () => {
  const audienceQuery = (user: TestUser, audience: string) => query(
    collection(dbFor(user), `artifacts/${APP_ID}/logs`),
    where('audience', '==', audience),
    where('activityVisible', '==', true)
  );

  const inventoryView = await assertSucceeds(getDocs(audienceQuery(users.inventoryViewer, 'INVENTORY_VIEW')));
  assert.equal(inventoryView.size, 1);
  await assertFails(getDocs(audienceQuery(users.inventoryViewer, 'INVENTORY_OPERATOR')));

  const standardView = await assertSucceeds(getDocs(audienceQuery(users.standardViewer, 'STANDARD_VIEW')));
  assert.equal(standardView.size, 1);
  await assertFails(getDocs(audienceQuery(users.standardViewer, 'STANDARD_OPERATOR')));
});

test('BUSINESS and SYSTEM audit classes are independently authorized', async () => {
  const auditQuery = (user: TestUser, auditClass: 'BUSINESS' | 'SYSTEM') => query(
    collection(dbFor(user), `artifacts/${APP_ID}/logs`),
    where('auditClass', '==', auditClass)
  );

  const businessSnapshot = await assertSucceeds(getDocs(auditQuery(users.customReportOnly, 'BUSINESS')));
  assert.equal(businessSnapshot.size, 10);
  await assertFails(getDocs(auditQuery(users.customReportOnly, 'SYSTEM')));

  const systemSnapshot = await assertSucceeds(getDocs(auditQuery(users.customUserManage, 'SYSTEM')));
  assert.equal(systemSnapshot.size, 1);
  const delegatedSystemSnapshot = await assertSucceeds(getDocs(auditQuery(users.customSystemManage, 'SYSTEM')));
  assert.equal(delegatedSystemSnapshot.size, 1);
  await assertFails(getDocs(auditQuery(users.customUserManage, 'BUSINESS')));

  const managerSnapshot = await assertSucceeds(
    getDocs(collection(dbFor(users.manager), `artifacts/${APP_ID}/logs`))
  );
  assert.equal(managerSnapshot.size, 11);
});

test('permission downgrade immediately removes Activity audience access', async () => {
  const batchDb = dbFor(users.batchA);
  const resultOperatorQuery = query(
    collection(batchDb, `artifacts/${APP_ID}/logs`),
    where('audience', '==', 'RESULT_OPERATOR'),
    where('activityVisible', '==', true)
  );
  await assertSucceeds(getDocs(resultOperatorQuery));

  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), `artifacts/${APP_ID}/users/${users.batchA.uid}`), {
      roleId: 'role_downgraded',
      permissions: [],
      customPermissions: []
    });
  });

  await assertFails(getDocs(resultOperatorQuery));
});

test('public traceability is get-only and requires publicTraceable BUSINESS data', async () => {
  const publicDb = env.unauthenticatedContext().firestore();

  const traceSnapshot = await assertSucceeds(
    getDoc(doc(publicDb, `artifacts/${APP_ID}/logs/public-trace`))
  );
  assert.equal(traceSnapshot.data()?.['publicTraceable'], true);

  await assertFails(getDoc(doc(publicDb, `artifacts/${APP_ID}/logs/private-business`)));
  await assertFails(getDoc(doc(publicDb, `artifacts/${APP_ID}/logs/system-maintenance`)));
  await assertFails(getDocs(collection(publicDb, `artifacts/${APP_ID}/logs`)));
});

test('request-id public traceability projection is exact-get only and bound to a public log plus canonical request status', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/requests/public-request`), {
      sopId: 'sop-a',
      sopName: 'SOP A',
      items: [],
      status: 'approved',
      user: users.manager.displayName,
      timestamp: Timestamp.fromMillis(1_700_000_000_000),
      lastUpdated: Timestamp.fromMillis(1_700_000_000_000),
      approvedAt: Timestamp.fromMillis(1_700_000_000_000),
    });
  });

  const managerDb = dbFor(users.manager);
  const projectionRef = doc(managerDb, `artifacts/${APP_ID}/public_traceability/public-request`);
  await assertSucceeds(setDoc(projectionRef, {
    requestId: 'public-request',
    logId: 'public-trace',
    status: 'approved',
    updatedAt: serverTimestamp(),
  }));

  const publicDb = env.unauthenticatedContext().firestore();
  const projection = await assertSucceeds(getDoc(doc(publicDb, `artifacts/${APP_ID}/public_traceability/public-request`)));
  assert.equal(projection.data()?.['logId'], 'public-trace');
  await assertFails(getDocs(collection(publicDb, `artifacts/${APP_ID}/public_traceability`)));

  await assertFails(setDoc(doc(managerDb, `artifacts/${APP_ID}/public_traceability/forged-private`), {
    requestId: 'forged-private',
    logId: 'private-business',
    status: 'approved',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(projectionRef, {
    status: 'pending',
    updatedAt: serverTimestamp(),
  }));

  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), `artifacts/${APP_ID}/requests/public-request`), {
      status: 'rejected',
    });
  });
  await assertSucceeds(updateDoc(projectionRef, {
    status: 'rejected',
    updatedAt: serverTimestamp(),
  }));
});

test('personal printable logs require canonical UID ownership after display-name changes', async () => {
  const renamedDisplayName = 'Batch A Renamed';
  const seedTime = Timestamp.fromMillis(1_700_000_000_000);
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, `artifacts/${APP_ID}/logs/printable-v2-owned`), {
      id: 'printable-v2-owned',
      eventId: 'printable-v2-owned',
      schemaVersion: 2,
      action: 'DIRECT_APPROVE',
      module: 'RESULT',
      audience: 'RESULT_VIEW',
      importance: 'IMPORTANT',
      auditClass: 'BUSINESS',
      activityVisible: true,
      actorUid: users.batchA.uid,
      actorName: users.batchA.displayName,
      user: users.batchA.displayName,
      details: 'Printable event created before profile rename',
      timestamp: seedTime,
      lastUpdated: seedTime,
      publicTraceable: false,
      printable: true
    });
    await setDoc(doc(db, `artifacts/${APP_ID}/logs/printable-legacy-renamed`), {
      action: 'PRINT',
      user: renamedDisplayName,
      details: 'Legacy printable event',
      timestamp: seedTime,
      printable: true
    });
    await updateDoc(doc(db, `artifacts/${APP_ID}/users/${users.batchA.uid}`), {
      displayName: renamedDisplayName
    });
  });

  const db = dbFor(users.batchA);
  const v2Snapshot = await assertSucceeds(getDocs(query(
    collection(db, `artifacts/${APP_ID}/logs`),
    where('printable', '==', true),
    where('actorUid', '==', users.batchA.uid)
  )));
  assert.deepEqual(v2Snapshot.docs.map(item => item.id), ['printable-v2-owned']);

  await assertFails(getDocs(query(
    collection(db, `artifacts/${APP_ID}/logs`),
    where('printable', '==', true),
    where('user', '==', renamedDisplayName)
  )));
});

test('lastActivitySeenAt preference is private to its owner and server-timestamped', async () => {
  const batchDb = dbFor(users.batchA);
  const preferencePath = `artifacts/${APP_ID}/user_preferences/${users.batchA.uid}`;
  const preferenceRef = doc(batchDb, preferencePath);

  await assertSucceeds(setDoc(preferenceRef, { lastActivitySeenAt: serverTimestamp() }));
  const ownPreference = await assertSucceeds(getDoc(preferenceRef));
  assert.ok(ownPreference.data()?.['lastActivitySeenAt']);

  await assertFails(getDoc(doc(dbFor(users.batchB), preferencePath)));
  await assertFails(getDoc(doc(dbFor(users.manager), preferencePath)));
  await assertFails(setDoc(preferenceRef, {
    lastActivitySeenAt: Timestamp.fromMillis(1_786_182_400_000)
  }, { merge: true }));
  await assertFails(setDoc(preferenceRef, {
    lastActivitySeenAt: serverTimestamp(),
    notificationReadState: true
  }, { merge: true }));
});

test('canonical Activity create rejects forged identity, classification and unsafe payloads', async () => {
  const db = dbFor(users.batchA);
  const validId = 'create-valid-result';
  await assertSucceeds(setDoc(
    doc(db, `artifacts/${APP_ID}/logs/${validId}`),
    canonicalActivityCreatePayload(validId, users.batchA)
  ));

  const assertCreateDenied = async (id: string, overrides: Record<string, unknown>) => {
    await assertFails(setDoc(
      doc(db, `artifacts/${APP_ID}/logs/${id}`),
      canonicalActivityCreatePayload(id, users.batchA, overrides)
    ));
  };

  await assertCreateDenied('create-forged-uid', { actorUid: users.batchB.uid });
  await assertCreateDenied('create-forged-name', { actorName: 'Forged Actor', user: 'Forged Actor' });
  await assertCreateDenied('create-forged-user', { user: users.batchB.displayName });
  await assertCreateDenied('create-forged-audience', { audience: 'RESULT_VIEW' });
  await assertCreateDenied('create-forged-module', { module: 'SYSTEM' });
  await assertCreateDenied('create-forged-audit', { auditClass: 'SYSTEM' });
  await assertCreateDenied('create-forged-importance', { importance: 'WARNING' });
  await assertCreateDenied('create-forged-visibility', { activityVisible: false });
  await assertCreateDenied('create-unknown-action', { action: 'UNKNOWN_ACTION' });
  await assertCreateDenied('create-wrong-event-id', { eventId: 'different-id' });
  await assertCreateDenied('create-client-time', {
    timestamp: Timestamp.fromMillis(1_786_182_400_000),
    lastUpdated: Timestamp.fromMillis(1_786_182_400_000)
  });
  await assertCreateDenied('create-oversized-details', { details: 'x'.repeat(2001) });
  await assertCreateDenied('create-oversized-metadata', {
    metadata: Object.fromEntries(Array.from({ length: 41 }, (_, index) => [`key${index}`, index]))
  });
  await assertCreateDenied('create-illegal-public', { publicTraceable: true });

  const systemPayload = {
    action: 'MAINTENANCE_ON',
    module: 'SYSTEM',
    audience: 'SYSTEM_ADMIN',
    importance: 'WARNING',
    auditClass: 'SYSTEM',
    activityVisible: true,
    publicTraceable: false
  };
  await assertCreateDenied('create-system-as-lab', systemPayload);

  const managerDb = dbFor(users.manager);
  const managerSystemId = 'create-system-manager';
  await assertSucceeds(setDoc(
    doc(managerDb, `artifacts/${APP_ID}/logs/${managerSystemId}`),
    canonicalActivityCreatePayload(managerSystemId, users.manager, systemPayload)
  ));
});

test('audit log authorization does not revive revoked static permissions or deleted custom roles', async () => {
  const actor = { ...users.batchA, uid: 'audit-rbac-staff', email: 'audit-rbac@example.test', roleId: 'role_audit_custom', permissions: ['batch_run'], customPermissions: [] };
  const rolePath = `artifacts/${APP_ID}/roles_config/${actor.roleId}`;
  const profilePath = `artifacts/${APP_ID}/users/${actor.uid}`;
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, profilePath), actor);
    await setDoc(doc(db, rolePath), { permissions: [] });
  });
  const db = dbFor(actor);
  const write = (id: string) => setDoc(doc(db, `artifacts/${APP_ID}/logs/${id}`), canonicalActivityCreatePayload(id, actor));
  await assertFails(write('audit-rbac-empty'));
  await env.withSecurityRulesDisabled(async context => {
    await deleteDoc(doc(context.firestore(), rolePath));
  });
  await assertFails(write('audit-rbac-deleted'));
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), rolePath), { permissions: ['batch_run'] });
  });
  await assertSucceeds(write('audit-rbac-restored'));
});

test('batch_run, sop_approve, manager and report_view can read print jobs but viewer cannot', async () => {
  const printJobPath = `artifacts/${APP_ID}/print_jobs/owned-by-a`;
  for (const user of [users.batchA, users.approver, users.manager, users.customReportOnly]) {
    await assertSucceeds(getDoc(doc(dbFor(user), printJobPath)));
  }
  await assertFails(getDoc(doc(dbFor(users.viewer), printJobPath)));
});

test('report_view can read inventory for NXT reporting without inventory write access', async () => {
  const inventoryPath = `artifacts/${APP_ID}/inventory/inventory-1`;
  await assertSucceeds(getDoc(doc(dbFor(users.customReportOnly), inventoryPath)));
  await assertFails(updateDoc(doc(dbFor(users.customReportOnly), inventoryPath), {
    stock: 999,
    lastUpdated: serverTimestamp()
  }));
  await assertFails(getDoc(doc(dbFor(users.pending), inventoryPath)));
});

test('report_view can read reporting dependencies without receiving operational write access', async () => {
  const reportDb = dbFor(users.customReportOnly);
  const pendingDb = dbFor(users.pending);
  const publicDb = env.unauthenticatedContext().firestore();
  const requestPath = `artifacts/${APP_ID}/requests/pending-request`;
  const standardPath = `artifacts/${APP_ID}/reference_standards/std-requester`;
  const standardRequestPath = `artifacts/${APP_ID}/standard_requests/requester-lifecycle`;

  await assertSucceeds(getDoc(doc(reportDb, requestPath)));
  await assertSucceeds(getDocs(collection(reportDb, `artifacts/${APP_ID}/requests`)));
  await assertSucceeds(getDoc(doc(reportDb, standardPath)));
  await assertSucceeds(getDocs(collection(reportDb, `artifacts/${APP_ID}/reference_standards`)));
  await assertSucceeds(getDoc(doc(reportDb, standardRequestPath)));
  await assertSucceeds(getDocs(collection(reportDb, `artifacts/${APP_ID}/standard_requests`)));

  await assertFails(getDoc(doc(publicDb, requestPath)));
  await assertFails(getDoc(doc(pendingDb, requestPath)));
  await assertFails(getDocs(collection(pendingDb, `artifacts/${APP_ID}/requests`)));
  await assertFails(getDoc(doc(pendingDb, standardPath)));
  await assertFails(getDoc(doc(pendingDb, standardRequestPath)));

  await assertFails(updateDoc(doc(reportDb, requestPath), { status: 'approved', lastUpdated: serverTimestamp() }));
  await assertFails(updateDoc(doc(reportDb, standardPath), { current_amount: 99, lastUpdated: serverTimestamp() }));
  await assertFails(updateDoc(doc(reportDb, standardRequestPath), { status: 'APPROVED', lastUpdated: serverTimestamp() }));
});

test('stats writes require batch_run, sop_approve or manager privileges', async () => {
  const statsPaths = [
    `artifacts/${APP_ID}/stats/master`,
    `artifacts/${APP_ID}/monthly_stats/2026-08`
  ];

  for (const statsPath of statsPaths) {
    await assertFails(setDoc(doc(dbFor(users.viewer), statsPath), {
      '2026-08-08': { totalSamples: 1, totalBatches: 1, totalQcs: 0, sops: {} }
    }));

    for (const user of [users.batchA, users.approver, users.manager]) {
      await assertSucceeds(setDoc(doc(dbFor(user), statsPath), {
        '2026-08-08': { totalSamples: 1, totalBatches: 1, totalQcs: 0, sops: {} }
      }));
    }
  }
});

test('stats reconciliation queue is readable and resolvable only by stats operators', async () => {
  const batchDb = dbFor(users.batchA);
  const managerDb = dbFor(users.manager);
  const viewerDb = dbFor(users.viewer);
  const queuePath = `artifacts/${APP_ID}/stats_reconciliation/reconcile-1`;

  await assertFails(setDoc(doc(viewerDb, queuePath), {
    status: 'pending',
    statsDate: '2026-09-26',
    sopId: 'sop-1',
    sopName: 'SOP 1',
    samples: 2,
    batches: 1,
    qcs: 0,
    isDecrement: false,
    createdByUid: users.viewer.uid,
    createdAt: serverTimestamp(),
  }));

  await assertSucceeds(setDoc(doc(batchDb, queuePath), {
    status: 'pending',
    statsDate: '2026-09-26',
    sopId: 'sop-1',
    sopName: 'SOP 1',
    samples: 2,
    batches: 1,
    qcs: 0,
    isDecrement: false,
    createdByUid: users.batchA.uid,
    createdAt: serverTimestamp(),
  }));

  await assertSucceeds(getDoc(doc(batchDb, queuePath)));
  await assertSucceeds(getDoc(doc(managerDb, queuePath)));
  await assertFails(getDoc(doc(viewerDb, queuePath)));
  await assertSucceeds(updateDoc(doc(batchDb, queuePath), {
    status: 'resolved',
    resolvedAt: serverTimestamp(),
    resolvedByUid: users.batchA.uid,
  }));
});

test('sop_view can read monthly dashboard stats without report_view', async () => {
  const monthlyStatsPath = `artifacts/${APP_ID}/monthly_stats/2026-08`;

  await assertSucceeds(getDoc(doc(dbFor(users.viewer), monthlyStatsPath)));
  await assertSucceeds(getDoc(doc(dbFor(users.customReportOnly), monthlyStatsPath)));
  await assertFails(getDoc(doc(dbFor(users.pending), monthlyStatsPath)));
});

test('duty schedule is readable by approved users but writable only with duty_manage or Manager', async () => {
  const dutyDb = dbFor(users.customDutyManage);
  const managerDb = dbFor(users.manager);
  const staffDb = dbFor(users.staffDefault);
  const viewerDb = dbFor(users.viewer);
  const anonymousDb = env.unauthenticatedContext().firestore();

  const staffRef = doc(dutyDb, `artifacts/${APP_ID}/duty_staff/staff-huynh`);
  await assertSucceeds(setDoc(staffRef, {
    displayName: 'Huỳnh',
    employeeCode: '',
    linkedUserUid: null,
    active: true,
    note: '',
    createdAt: serverTimestamp(),
    createdByUid: users.customDutyManage.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.customDutyManage.uid
  }));

  await assertSucceeds(getDoc(doc(viewerDb, `artifacts/${APP_ID}/duty_staff/staff-huynh`)));
  await assertFails(getDoc(doc(anonymousDb, `artifacts/${APP_ID}/duty_staff/staff-huynh`)));

  await assertFails(setDoc(doc(staffDb, `artifacts/${APP_ID}/duty_staff/staff-denied`), {
    displayName: 'Không có quyền',
    employeeCode: '',
    linkedUserUid: null,
    active: true,
    note: '',
    createdAt: serverTimestamp(),
    createdByUid: users.staffDefault.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.staffDefault.uid
  }));

  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_staff/staff-manager`), {
    displayName: 'Nhân sự do Manager tạo',
    employeeCode: '',
    linkedUserUid: users.viewer.uid,
    active: true,
    note: '',
    createdAt: serverTimestamp(),
    createdByUid: users.manager.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  }));

  await assertFails(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_staff/staff-bad-link`), {
    displayName: 'Liên kết sai',
    employeeCode: '',
    linkedUserUid: 'missing-user',
    active: true,
    note: '',
    createdAt: serverTimestamp(),
    createdByUid: users.manager.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  }));

  const scheduleRef = doc(dutyDb, `artifacts/${APP_ID}/duty_schedules/2026-09-04`);
  await assertSucceeds(setDoc(scheduleRef, {
    date: '2026-09-04',
    staffIds: ['staff-huynh'],
    startTime: '18:00',
    status: 'planned',
    note: '',
    source: 'manual',
    createdAt: serverTimestamp(),
    createdByUid: users.customDutyManage.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.customDutyManage.uid
  }));

  await assertFails(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/2026-09-06`), {
    date: '2026-09-06',
    staffIds: [],
    startTime: '18:00',
    status: 'planned',
    note: '',
    source: 'manual',
    createdAt: serverTimestamp(),
    createdByUid: users.manager.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  }));

  await assertSucceeds(getDoc(doc(viewerDb, `artifacts/${APP_ID}/duty_schedules/2026-09-04`)));

  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/2026-09-05`), {
    date: '2026-09-05',
    staffIds: [],
    startTime: '18:00',
    status: 'planned',
    note: '',
    source: 'batch',
    createdAt: serverTimestamp(),
    createdByUid: users.manager.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  }));

  const fullMonthBatch = writeBatch(managerDb);
  for (let day = 1; day <= 31; day += 1) {
    const date = `2026-10-${String(day).padStart(2, '0')}`;
    fullMonthBatch.set(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/${date}`), {
      date,
      staffIds: [],
      startTime: '18:00',
      status: 'planned',
      note: '',
      source: 'batch',
      createdAt: serverTimestamp(),
      createdByUid: users.manager.uid,
      updatedAt: serverTimestamp(),
      updatedByUid: users.manager.uid
    });
  }
  await assertSucceeds(fullMonthBatch.commit());

  await assertFails(updateDoc(doc(staffDb, `artifacts/${APP_ID}/duty_schedules/2026-09-04`), {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
    updatedByUid: users.staffDefault.uid
  }));
  await assertSucceeds(updateDoc(scheduleRef, {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
    updatedByUid: users.customDutyManage.uid
  }));

  await assertFails(deleteDoc(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/2026-09-04`)));
  await assertFails(deleteDoc(doc(managerDb, `artifacts/${APP_ID}/duty_staff/staff-huynh`)));
});

test('published duty AI reviews are readable across staff but append-only and writable only by duty managers', async () => {
  const managerDb = dbFor(users.manager);
  const dutyDb = dbFor(users.customDutyManage);
  const memberDb = dbFor(users.staffDefault);
  const viewerDb = dbFor(users.viewer);
  const anonymousDb = env.unauthenticatedContext().firestore();
  const staffId = 'ai-reviewed-staff';
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/duty_staff/${staffId}`), {
      displayName: 'Nhân sự cần đánh giá', active: true,
    });
  });
  const base = {
    staffId,
    periodStart: '2026-08-01',
    periodEnd: '2026-10-31',
    window: '3',
    analysisText: 'Tổng lượt trực của nhân sự được so sánh với bình quân phòng trong cùng kỳ.',
    dataFingerprint: 'deadbeef',
    createdByUid: users.manager.uid,
    createdAt: serverTimestamp(),
  };
  const path = `artifacts/${APP_ID}/duty_ai_profiles/${staffId}/reviews`;
  await assertSucceeds(setDoc(doc(managerDb, path, 'review-v1'), base));
  await assertSucceeds(getDoc(doc(memberDb, path, 'review-v1')));
  await assertSucceeds(getDocs(collection(viewerDb, path)));
  await assertFails(getDoc(doc(anonymousDb, path, 'review-v1')));
  await assertFails(setDoc(doc(memberDb, path, 'forbidden'), { ...base, createdByUid: users.staffDefault.uid }));
  await assertFails(setDoc(doc(viewerDb, path, 'forbidden-viewer'), { ...base, createdByUid: users.viewer.uid }));
  await assertFails(setDoc(doc(dutyDb, path, 'wrong-person'), { ...base, staffId: 'somebody-else', createdByUid: users.customDutyManage.uid }));
  await assertFails(setDoc(doc(dutyDb, path, 'wrong-author'), { ...base }));
  await assertFails(setDoc(doc(dutyDb, path, 'invalid-body'), { ...base, analysisText: '<b>tiny</b>', createdByUid: users.customDutyManage.uid }));
  await assertFails(setDoc(doc(dutyDb, `artifacts/${APP_ID}/duty_ai_profiles/missing-staff/reviews/a`), { ...base, staffId: 'missing-staff', createdByUid: users.customDutyManage.uid }));
  await assertSucceeds(setDoc(doc(dutyDb, path, 'review-v2'), { ...base, createdByUid: users.customDutyManage.uid }));
  await assertFails(updateDoc(doc(managerDb, path, 'review-v1'), { analysisText: 'Thay đổi nội dung đã công bố' }));
  await assertFails(deleteDoc(doc(managerDb, path, 'review-v1')));
});

test('duty swap requests enforce participant transitions and atomic manager approval', async () => {
  const managerDb = dbFor(users.manager);
  const requesterDb = dbFor(users.staffDefault);
  const targetDb = dbFor(users.batchA);
  const outsiderDb = dbFor(users.viewer);
  const requesterStaffId = 'swap-requester';
  const targetStaffId = 'swap-target';
  const sourceDate = '2026-09-21';
  const targetDate = '2026-09-22';

  const staffPayload = (displayName: string, linkedUserUid: string) => ({
    displayName,
    employeeCode: '',
    linkedUserUid,
    active: true,
    note: '',
    createdAt: serverTimestamp(),
    createdByUid: users.manager.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  });
  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_staff/${requesterStaffId}`), staffPayload('Người xin đổi', users.staffDefault.uid)));
  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_staff/${targetStaffId}`), staffPayload('Người nhận đổi', users.batchA.uid)));

  const schedulePayload = (date: string, staffIds: string[]) => ({
    date,
    staffIds,
    unresolvedAssignees: [] as string[],
    needsVerification: false,
    sourceAssignees: '',
    startTime: '18:00',
    status: 'planned',
    note: '',
    source: 'manual',
    createdAt: serverTimestamp(),
    createdByUid: users.manager.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  });
  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/${sourceDate}`), schedulePayload(sourceDate, [requesterStaffId])));
  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/${targetDate}`), schedulePayload(targetDate, [targetStaffId])));

  const snapshot = (date: string, staffIds: string[]) => ({
    date,
    staffIds,
    unresolvedAssignees: [] as string[],
    needsVerification: false,
    sourceAssignees: '',
    startTime: '18:00',
    status: 'planned',
    note: '',
    source: 'manual'
  });
  const requestId = 'swap-request-1';
  const requestRef = doc(requesterDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`);
  const createBatch = writeBatch(requesterDb);
  createBatch.set(requestRef, {
    type: 'SWAP',
    status: 'PENDING_TARGET',
    requesterUid: users.staffDefault.uid,
    requesterStaffId,
    requesterName: 'Người xin đổi',
    targetUid: users.batchA.uid,
    targetStaffId,
    targetName: 'Người nhận đổi',
    participantUids: [users.staffDefault.uid, users.batchA.uid],
    sourceDate,
    targetDate,
    reason: 'Bận việc gia đình',
    sourceSnapshot: snapshot(sourceDate, [requesterStaffId]),
    targetSnapshot: snapshot(targetDate, [targetStaffId]),
    expiresAt: Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000),
    createdAt: serverTimestamp(),
    createdByUid: users.staffDefault.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.staffDefault.uid,
    targetRespondedAt: null,
    targetResponseByUid: '',
    managerReviewedAt: null,
    managerUid: '',
    decisionNote: ''
  });
  createBatch.set(doc(requesterDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}/audit/created`), {
    requestId,
    action: 'CREATED',
    actorUid: users.staffDefault.uid,
    actorName: users.staffDefault.displayName,
    fromStatus: '',
    toStatus: 'PENDING_TARGET',
    details: 'Bận việc gia đình',
    createdAt: serverTimestamp()
  });
  await assertSucceeds(createBatch.commit());

  await assertSucceeds(getDoc(doc(targetDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`)));
  await assertSucceeds(getDoc(doc(managerDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`)));
  await assertFails(getDoc(doc(outsiderDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`)));
  await assertFails(updateDoc(doc(requesterDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`), {
    status: 'PENDING_MANAGER',
    targetRespondedAt: serverTimestamp(),
    targetResponseByUid: users.staffDefault.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.staffDefault.uid
  }));

  const targetBatch = writeBatch(targetDb);
  targetBatch.update(doc(targetDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`), {
    status: 'PENDING_MANAGER',
    targetRespondedAt: serverTimestamp(),
    targetResponseByUid: users.batchA.uid,
    decisionNote: '',
    updatedAt: serverTimestamp(),
    updatedByUid: users.batchA.uid
  });
  targetBatch.set(doc(targetDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}/audit/target-accepted`), {
    requestId,
    action: 'TARGET_ACCEPTED',
    actorUid: users.batchA.uid,
    actorName: users.batchA.displayName,
    fromStatus: 'PENDING_TARGET',
    toStatus: 'PENDING_MANAGER',
    details: '',
    createdAt: serverTimestamp()
  });
  await assertSucceeds(targetBatch.commit());

  await assertFails(updateDoc(doc(managerDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`), {
    status: 'APPROVED',
    managerReviewedAt: serverTimestamp(),
    managerUid: users.manager.uid,
    decisionNote: '',
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  }));

  const approvalBatch = writeBatch(managerDb);
  approvalBatch.update(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/${sourceDate}`), {
    staffIds: [targetStaffId],
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  });
  approvalBatch.update(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/${targetDate}`), {
    staffIds: [requesterStaffId],
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  });
  approvalBatch.update(doc(managerDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`), {
    status: 'APPROVED',
    managerReviewedAt: serverTimestamp(),
    managerUid: users.manager.uid,
    decisionNote: '',
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  });
  approvalBatch.set(doc(managerDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}/audit/approved`), {
    requestId,
    action: 'MANAGER_APPROVED',
    actorUid: users.manager.uid,
    actorName: users.manager.displayName,
    fromStatus: 'PENDING_MANAGER',
    toStatus: 'APPROVED',
    details: '',
    createdAt: serverTimestamp()
  });
  await assertSucceeds(approvalBatch.commit());
  assert.deepEqual((await getDoc(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/${sourceDate}`))).data()?.staffIds, [targetStaffId]);
  assert.deepEqual((await getDoc(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/${targetDate}`))).data()?.staffIds, [requesterStaffId]);
});

test('duty cover requests approve atomically with only the source schedule write', async () => {
  const managerDb = dbFor(users.manager);
  const requesterDb = dbFor(users.staffDefault);
  const targetDb = dbFor(users.batchA);
  const requesterStaffId = 'cover-requester';
  const targetStaffId = 'cover-target';
  const sourceDate = '2026-09-23';

  const staffPayload = (displayName: string, linkedUserUid: string) => ({
    displayName,
    employeeCode: '',
    linkedUserUid,
    active: true,
    note: '',
    createdAt: serverTimestamp(),
    createdByUid: users.manager.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  });
  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_staff/${requesterStaffId}`), staffPayload('Người nhờ trực', users.staffDefault.uid)));
  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_staff/${targetStaffId}`), staffPayload('Người trực hộ', users.batchA.uid)));

  const schedule = {
    date: sourceDate,
    staffIds: [requesterStaffId],
    unresolvedAssignees: [] as string[],
    needsVerification: false,
    sourceAssignees: '',
    startTime: '18:00',
    status: 'planned',
    note: '',
    source: 'manual',
    createdAt: serverTimestamp(),
    createdByUid: users.manager.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  };
  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/${sourceDate}`), schedule));

  const requestId = 'cover-request-1';
  const requestRef = doc(requesterDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`);
  const createBatch = writeBatch(requesterDb);
  createBatch.set(requestRef, {
    type: 'COVER',
    status: 'PENDING_TARGET',
    requesterUid: users.staffDefault.uid,
    requesterStaffId,
    requesterName: 'Người nhờ trực',
    targetUid: users.batchA.uid,
    targetStaffId,
    targetName: 'Người trực hộ',
    participantUids: [users.staffDefault.uid, users.batchA.uid],
    sourceDate,
    targetDate: '',
    reason: 'Bận việc gia đình',
    sourceSnapshot: {
      date: sourceDate,
      staffIds: [requesterStaffId],
      unresolvedAssignees: [],
      needsVerification: false,
      sourceAssignees: '',
      startTime: '18:00',
      status: 'planned',
      note: '',
      source: 'manual'
    },
    targetSnapshot: null,
    expiresAt: Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000),
    createdAt: serverTimestamp(),
    createdByUid: users.staffDefault.uid,
    updatedAt: serverTimestamp(),
    updatedByUid: users.staffDefault.uid,
    targetRespondedAt: null,
    targetResponseByUid: '',
    managerReviewedAt: null,
    managerUid: '',
    decisionNote: ''
  });
  createBatch.set(doc(requesterDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}/audit/created`), {
    requestId,
    action: 'CREATED',
    actorUid: users.staffDefault.uid,
    actorName: users.staffDefault.displayName,
    fromStatus: '',
    toStatus: 'PENDING_TARGET',
    details: 'Bận việc gia đình',
    createdAt: serverTimestamp()
  });
  await assertSucceeds(createBatch.commit());

  const targetBatch = writeBatch(targetDb);
  targetBatch.update(doc(targetDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`), {
    status: 'PENDING_MANAGER',
    targetRespondedAt: serverTimestamp(),
    targetResponseByUid: users.batchA.uid,
    decisionNote: '',
    updatedAt: serverTimestamp(),
    updatedByUid: users.batchA.uid
  });
  targetBatch.set(doc(targetDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}/audit/target-accepted`), {
    requestId,
    action: 'TARGET_ACCEPTED',
    actorUid: users.batchA.uid,
    actorName: users.batchA.displayName,
    fromStatus: 'PENDING_TARGET',
    toStatus: 'PENDING_MANAGER',
    details: '',
    createdAt: serverTimestamp()
  });
  await assertSucceeds(targetBatch.commit());

  await assertFails(updateDoc(doc(managerDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`), {
    status: 'APPROVED',
    managerReviewedAt: serverTimestamp(),
    managerUid: users.manager.uid,
    decisionNote: '',
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  }));

  const approvalBatch = writeBatch(managerDb);
  approvalBatch.update(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/${sourceDate}`), {
    staffIds: [targetStaffId],
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  });
  approvalBatch.update(doc(managerDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}`), {
    status: 'APPROVED',
    managerReviewedAt: serverTimestamp(),
    managerUid: users.manager.uid,
    decisionNote: '',
    updatedAt: serverTimestamp(),
    updatedByUid: users.manager.uid
  });
  approvalBatch.set(doc(managerDb, `artifacts/${APP_ID}/duty_swap_requests/${requestId}/audit/approved`), {
    requestId,
    action: 'MANAGER_APPROVED',
    actorUid: users.manager.uid,
    actorName: users.manager.displayName,
    fromStatus: 'PENDING_MANAGER',
    toStatus: 'APPROVED',
    details: '',
    createdAt: serverTimestamp()
  });
  await assertSucceeds(approvalBatch.commit());
  assert.deepEqual((await getDoc(doc(managerDb, `artifacts/${APP_ID}/duty_schedules/${sourceDate}`))).data()?.staffIds, [targetStaffId]);
});

test('monthly stats atomic increments tolerate concurrent writers on the same month document', async () => {
  const db = dbFor(users.batchA);
  const statsRef = doc(db, `artifacts/${APP_ID}/monthly_stats/2026-08`);
  const statsService = runInInjectionContext(Injector.create({ providers: [
    { provide: FirebaseService, useValue: { db, APP_ID } },
    { provide: AuthService, useValue: {} }
  ] }), () => new StatsService());
  const writerCount = 24;
  const sopKey = 'SOP.01 GC-MS/MS';
  const statsDate = new Date(2026, 7, 13, 12, 0, 0);

  await Promise.all(Array.from(
    { length: writerCount },
    () => statsService.incrementStats(statsDate, 'sop-01', sopKey, 1, 1, 2)
  ));

  assert.equal(statsService.revision(), writerCount);
  const snapshot = await assertSucceeds(getDoc(statsRef));
  const day = snapshot.data()?.['2026-08-13'];
  assert.equal(day?.totalSamples, writerCount);
  assert.equal(day?.totalBatches, writerCount);
  assert.equal(day?.totalQcs, writerCount * 2);
  assert.equal(day?.sops?.[sopKey]?.samples, writerCount);
  assert.equal(day?.sops?.[sopKey]?.batches, writerCount);
  assert.equal(day?.sops?.[sopKey]?.qcs, writerCount * 2);
});

test('monthly stats increment surfaces Firestore write failures to the caller', async () => {
  const db = dbFor(users.viewer);
  const statsService = runInInjectionContext(Injector.create({ providers: [
    { provide: FirebaseService, useValue: { db, APP_ID } },
    { provide: AuthService, useValue: {} }
  ] }), () => new StatsService());

  await assert.rejects(
    statsService.incrementStats(new Date(2026, 7, 13, 12, 0, 0), 'sop-01', 'SOP 01', 1)
  );
});

test('requester usage succeeds only as one correlated atomic accounting transaction', async () => {
  const batchDb = dbFor(users.batchA);
  const standardRef = doc(batchDb, `artifacts/${APP_ID}/reference_standards/std-requester`);
  const requestRef = doc(batchDb, `artifacts/${APP_ID}/standard_requests/requester-lifecycle`);
  const subLogRef = doc(batchDb, `artifacts/${APP_ID}/reference_standards/std-requester/logs/usage-good`);
  const globalLogRef = doc(batchDb, `artifacts/${APP_ID}/standard_usages/usage-good`);
  const journal = secureUsageJournal('usage-good', 10);
  const batch = writeBatch(batchDb);

  batch.update(standardRef, {
    current_amount: 90,
    status: 'IN_USE',
    lastUpdated: serverTimestamp()
  });
  batch.update(requestRef, {
    totalAmountUsed: 10,
    lastUsageLogId: 'usage-good',
    updatedAt: 1_786_182_400_001,
    lastUpdated: serverTimestamp()
  });
  batch.set(subLogRef, journal);
  batch.set(globalLogRef, journal);

  await assertSucceeds(batch.commit());

  const [standardSnap, requestSnap, subLogSnap, globalLogSnap] = await Promise.all([
    getDoc(standardRef),
    getDoc(requestRef),
    getDoc(subLogRef),
    getDoc(doc(dbFor(users.manager), `artifacts/${APP_ID}/standard_usages/usage-good`))
  ]);
  assert.equal(standardSnap.data()?.['current_amount'], 90);
  assert.equal(requestSnap.data()?.['totalAmountUsed'], 10);
  assert.equal(requestSnap.data()?.['lastUsageLogId'], 'usage-good');
  assert.equal(subLogSnap.data()?.['normalized_amount'], 10);
  assert.equal(globalLogSnap.data()?.['requestId'], 'requester-lifecycle');
});

test('requester cannot mutate stock or accounting aggregate without the complete journal protocol', async () => {
  const batchDb = dbFor(users.batchA);
  const standardRef = doc(batchDb, `artifacts/${APP_ID}/reference_standards/std-requester`);
  const requestRef = doc(batchDb, `artifacts/${APP_ID}/standard_requests/requester-lifecycle`);

  await assertFails(updateDoc(standardRef, {
    current_amount: 90,
    status: 'IN_USE',
    lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(requestRef, {
    totalAmountUsed: 10,
    lastUsageLogId: 'aggregate-only',
    updatedAt: 1_786_182_400_002,
    lastUpdated: serverTimestamp()
  }));

  const missingJournals = writeBatch(batchDb);
  missingJournals.update(standardRef, {
    current_amount: 90,
    status: 'IN_USE',
    lastUpdated: serverTimestamp()
  });
  missingJournals.update(requestRef, {
    totalAmountUsed: 10,
    lastUsageLogId: 'missing-journals',
    updatedAt: 1_786_182_400_003,
    lastUpdated: serverTimestamp()
  });
  await assertFails(missingJournals.commit());
});

test('requester journal creation is denied without matching stock and request writes', async () => {
  const batchDb = dbFor(users.batchA);
  await assertFails(setDoc(
    doc(batchDb, `artifacts/${APP_ID}/reference_standards/std-requester/logs/journal-only`),
    secureUsageJournal('journal-only', 10)
  ));
  await assertFails(setDoc(
    doc(batchDb, `artifacts/${APP_ID}/standard_usages/journal-only`),
    secureUsageJournal('journal-only', 10)
  ));
});

test('requester secure usage rejects mismatched journal amount, identity and ownership', async () => {
  const batchDb = dbFor(users.batchA);
  const cases = [
    { logId: 'bad-amount', journal: secureUsageJournal('bad-amount', 9) },
    { logId: 'bad-user', journal: secureUsageJournal('bad-user', 10, { userId: users.batchB.uid }) },
    { logId: 'bad-request', journal: secureUsageJournal('bad-request', 10, { requestId: 'other-request' }) }
  ];

  for (const item of cases) {
    const batch = writeBatch(batchDb);
    batch.update(doc(batchDb, `artifacts/${APP_ID}/reference_standards/std-requester`), {
      current_amount: 90,
      status: 'IN_USE',
      lastUpdated: serverTimestamp()
    });
    batch.update(doc(batchDb, `artifacts/${APP_ID}/standard_requests/requester-lifecycle`), {
      totalAmountUsed: 10,
      lastUsageLogId: item.logId,
      updatedAt: 1_786_182_400_004,
      lastUpdated: serverTimestamp()
    });
    batch.set(doc(batchDb, `artifacts/${APP_ID}/reference_standards/std-requester/logs/${item.logId}`), item.journal);
    batch.set(doc(batchDb, `artifacts/${APP_ID}/standard_usages/${item.logId}`), item.journal);
    await assertFails(batch.commit());
  }
});

test('requester secure usage rejects another user request, wrong holder and wrong current request', async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await updateDoc(doc(db, `artifacts/${APP_ID}/standard_requests/requester-lifecycle`), {
      requestedBy: users.batchB.uid,
      requestedByName: users.batchB.displayName
    });
  });
  await assertFails(buildSecureUsageBatch('wrong-request-owner').commit());

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await updateDoc(doc(db, `artifacts/${APP_ID}/standard_requests/requester-lifecycle`), {
      requestedBy: users.batchA.uid,
      requestedByName: users.batchA.displayName
    });
    await updateDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-requester`), {
      current_holder_uid: users.batchB.uid,
      current_holder: users.batchB.displayName
    });
  });
  await assertFails(buildSecureUsageBatch('wrong-holder').commit());

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await updateDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-requester`), {
      current_holder_uid: users.batchA.uid,
      current_holder: users.batchA.displayName,
      current_request_id: 'other-request'
    });
    await setDoc(doc(db, `artifacts/${APP_ID}/standard_requests/other-request`), {
      id: 'other-request',
      requestedBy: users.batchA.uid,
      requestedByName: users.batchA.displayName,
      standardId: 'std-requester',
      standardName: 'Requester Standard',
      requestDate: 1_700_000_000_000,
      purpose: 'Other secure request',
      status: 'IN_PROGRESS',
      totalAmountUsed: 0,
      usageLogs: [],
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      _isDeleted: false,
      lastUpdated: Timestamp.fromMillis(1_700_000_000_000)
    });
  });
  await assertFails(buildSecureUsageBatch('wrong-current-request').commit());
});

test('requester secure usage requires an IN_PROGRESS request', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(
      doc(context.firestore(), `artifacts/${APP_ID}/standard_requests/requester-lifecycle`),
      { status: 'PENDING_RETURN' }
    );
  });
  await assertFails(buildSecureUsageBatch('wrong-request-status').commit());
});

test('requester cannot edit or delete historical usage journals', async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const seedTime = Timestamp.fromMillis(1_700_000_000_000);
    const journal = {
      ...secureUsageJournal('historic-log', 10),
      lastUpdated: seedTime
    };
    await Promise.all([
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-requester/logs/historic-log`), journal),
      setDoc(doc(db, `artifacts/${APP_ID}/standard_usages/historic-log`), journal)
    ]);
  });

  const batchDb = dbFor(users.batchA);
  for (const path of [
    `artifacts/${APP_ID}/reference_standards/std-requester/logs/historic-log`,
    `artifacts/${APP_ID}/standard_usages/historic-log`
  ]) {
    const ref = doc(batchDb, path);
    await assertFails(updateDoc(ref, { purpose: 'tampered', lastUpdated: serverTimestamp() }));
    await assertFails(deleteDoc(ref));
  }
});

test('requester create enforces the trusted request schema and canonical identities', async () => {
  const batchDb = dbFor(users.batchA);
  const goodId = 'requester-create-good';
  const goodBatch = writeBatch(batchDb);
  goodBatch.update(doc(batchDb, `artifacts/${APP_ID}/reference_standards/std-create`), {
    has_pending_request: true,
    lastUpdated: serverTimestamp()
  });
  goodBatch.set(doc(batchDb, `artifacts/${APP_ID}/standard_requests/${goodId}`), requesterCreatePayload(goodId));
  await assertSucceeds(goodBatch.commit());

  const invalidCases: [string, Record<string, unknown>][] = [
    ['spoof-user', { requestedBy: users.batchB.uid }],
    ['spoof-user-name', { requestedByName: users.batchB.displayName }],
    ['spoof-standard-name', { standardName: 'Forged Standard' }],
    ['spoof-lot', { lotNumber: 'FORGED-LOT' }],
    ['empty-purpose', { purpose: '' }],
    ['admin-final-tags', { finalSopTags: [] }],
    ['admin-confirmed', { confirmedAmountUsed: 0 }],
    ['admin-received', { receivedBy: users.batchA.uid, receivedByName: users.batchA.displayName }],
    ['deleted-on-create', { _isDeleted: true }],
    ['unknown-field', { attackerControlled: true }],
    ['nonzero-total', { totalAmountUsed: 1 }],
    ['seeded-usage-logs', { usageLogs: [{ id: 'fake' }] }]
  ];

  for (const [suffix, overrides] of invalidCases) {
    const id = `requester-create-${suffix}`;
    await assertFails(setDoc(
      doc(batchDb, `artifacts/${APP_ID}/standard_requests/${id}`),
      requesterCreatePayload(id, overrides)
    ));
  }

  for (const field of ['standardName', 'requestedByName', 'purpose'] as const) {
    const id = `requester-create-missing-${field}`;
    const payload = requesterCreatePayload(id) as Record<string, unknown>;
    delete payload[field];
    await assertFails(setDoc(
      doc(batchDb, `artifacts/${APP_ID}/standard_requests/${id}`),
      payload
    ));
  }
});

test('requester cannot create a pending request without reserving the eligible standard atomically', async () => {
  const db = dbFor(users.batchA);
  const requestId = 'requester-no-reservation';
  const requestRef = doc(db, `artifacts/${APP_ID}/standard_requests/${requestId}`);
  const standardRef = doc(db, `artifacts/${APP_ID}/reference_standards/std-create`);

  await assertFails(setDoc(requestRef, requesterCreatePayload(requestId)));

  const batch = writeBatch(db);
  batch.update(standardRef, { has_pending_request: true, lastUpdated: serverTimestamp() });
  batch.set(requestRef, requesterCreatePayload(requestId));
  await assertSucceeds(batch.commit());

  await assertFails(setDoc(
    doc(db, `artifacts/${APP_ID}/standard_requests/requester-double-reservation`),
    requesterCreatePayload('requester-double-reservation')
  ));
});

test('requester cannot reserve or request a hidden, released, or depleted reference standard', async () => {
  const cases = [
    ['hidden', { _isDeleted: true, status: 'DELETED' }],
    ['released', { lifecycle_status: 'RELEASED' }],
    ['depleted', { status: 'DEPLETED' }],
    ['in-use', { status: 'IN_USE', current_holder_uid: users.batchB.uid }]
  ] as const;
  await env.withSecurityRulesDisabled(async context => {
    const seedDb = context.firestore();
    await Promise.all(cases.map(([key, fields]) => setDoc(
      doc(seedDb, `artifacts/${APP_ID}/reference_standards/std-${key}`),
      {
        id: `std-${key}`, name: `Standard ${key}`, internal_id: 'AA02',
        lot_number: `LOT-${key}`, current_amount: 20, status: 'AVAILABLE',
        has_pending_request: false, ...fields
      }
    )));
  });

  const db = dbFor(users.batchA);
  for (const [key] of cases) {
    const standardRef = doc(db, `artifacts/${APP_ID}/reference_standards/std-${key}`);
    const requestId = `requester-${key}-invalid`;
    const requestRef = doc(db, `artifacts/${APP_ID}/standard_requests/${requestId}`);
    const payload = requesterCreatePayload(requestId, {
      standardId: `std-${key}`, standardName: `Standard ${key}`, lotNumber: `LOT-${key}`
    });

    const batch = writeBatch(db);
    batch.update(standardRef, { has_pending_request: true, lastUpdated: serverTimestamp() });
    batch.set(requestRef, payload);
    await assertFails(batch.commit());
    await assertFails(updateDoc(standardRef, { has_pending_request: true, lastUpdated: serverTimestamp() }));
  }
});

test('requester lifecycle can report and resume but cannot rewrite accounting or admin fields', async () => {
  const batchDb = dbFor(users.batchA);
  const lifecycleRef = doc(batchDb, `artifacts/${APP_ID}/standard_requests/requester-lifecycle`);

  await assertFails(updateDoc(lifecycleRef, {
    status: 'PENDING_RETURN',
    reportedAmountUsed: 10,
    reportedUnit: 'mg',
    reportedDepleted: false,
    sopTags: [],
    usageLogs: [{ id: 'fake', amount_used: 10 }],
    updatedAt: 1_786_182_400_009,
    lastUpdated: serverTimestamp()
  }));

  await assertSucceeds(updateDoc(lifecycleRef, {
    status: 'PENDING_RETURN',
    reportedAmountUsed: 10,
    reportedUnit: 'mg',
    reportedDepleted: false,
    sopTags: [],
    updatedAt: 1_786_182_400_010,
    lastUpdated: serverTimestamp()
  }));

  await assertFails(updateDoc(lifecycleRef, {
    totalAmountUsed: 10,
    lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(lifecycleRef, {
    usageLogs: [{ id: 'fake', amount_used: 10 }],
    lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(lifecycleRef, {
    finalSopTags: [],
    lastUpdated: serverTimestamp()
  }));

  await assertSucceeds(updateDoc(lifecycleRef, {
    status: 'IN_PROGRESS',
    reportedAmountUsed: deleteField(),
    reportedUnit: deleteField(),
    reportedDepleted: deleteField(),
    updatedAt: 1_786_182_400_011,
    lastUpdated: serverTimestamp()
  }));
});

test('approver cannot patch admin-only fields outside an explicit request transition', async () => {
  const approverRef = doc(dbFor(users.approver), `artifacts/${APP_ID}/standard_requests/requester-lifecycle`);
  await assertFails(updateDoc(approverRef, {
    finalSopTags: [],
    confirmedAmountUsed: 0,
    confirmedUnit: 'mg',
    receivedBy: users.approver.uid,
    receivedByName: users.approver.displayName,
    lastUpdated: serverTimestamp()
  }));
});

test('approver approval is allowed only with the correlated standard handoff', async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await updateDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-create`), {
      has_pending_request: true
    });
    await setDoc(doc(db, `artifacts/${APP_ID}/standard_requests/approval-atomic`), {
      id: 'approval-atomic',
      standardId: 'std-create',
      standardName: 'Create Standard',
      lotNumber: 'LOT-CREATE-1',
      internalId: 'AA02',
      requestedBy: users.batchA.uid,
      requestedByName: users.batchA.displayName,
      requestDate: 1_786_182_400_100,
      purpose: 'Approval atomic test',
      expectedAmount: 5,
      status: 'PENDING_APPROVAL',
      totalAmountUsed: 0,
      usageLogs: [],
      createdAt: 1_786_182_400_100,
      updatedAt: 1_786_182_400_100,
      _isDeleted: false,
      lastUpdated: Timestamp.fromMillis(1_786_182_400_100)
    });
  });

  const db = dbFor(users.approver);
  const requestRef = doc(db, `artifacts/${APP_ID}/standard_requests/approval-atomic`);
  await assertFails(updateDoc(requestRef, {
    status: 'IN_PROGRESS',
    approvedBy: users.approver.uid,
    approvedByName: users.approver.displayName,
    approvalDate: 1_786_182_400_101,
    updatedAt: 1_786_182_400_101,
    lastUpdated: serverTimestamp()
  }));

  const batch = writeBatch(db);
  batch.update(doc(db, `artifacts/${APP_ID}/reference_standards/std-create`), {
    status: 'IN_USE',
    current_holder: users.batchA.displayName,
    current_holder_uid: users.batchA.uid,
    current_request_id: 'approval-atomic',
    has_pending_request: deleteField(),
    lastUpdated: serverTimestamp()
  });
  batch.update(requestRef, {
    status: 'IN_PROGRESS',
    approvedBy: users.approver.uid,
    approvedByName: users.approver.displayName,
    approvalDate: 1_786_182_400_101,
    updatedAt: 1_786_182_400_101,
    lastUpdated: serverTimestamp()
  });
  await assertSucceeds(batch.commit());
});

test('direct standard assignment create is allowed only in the same atomic handoff', async () => {
  const db = dbFor(users.approver);
  const requestId = 'direct-assignment-atomic';
  const requestRef = doc(db, `artifacts/${APP_ID}/standard_requests/${requestId}`);
  const payload = {
    id: requestId,
    standardId: 'std-create',
    standardName: 'Create Standard',
    lotNumber: 'LOT-CREATE-1',
    internalId: 'AA02',
    requestedBy: users.batchA.uid,
    requestedByName: users.batchA.displayName,
    requestDate: 1_786_182_400_200,
    purpose: 'Direct assignment atomic test',
    expectedAmount: 4,
    status: 'IN_PROGRESS',
    approvedBy: users.approver.uid,
    approvedByName: users.approver.displayName,
    approvalDate: 1_786_182_400_200,
    totalAmountUsed: 0,
    usageLogs: [],
    createdAt: 1_786_182_400_200,
    updatedAt: 1_786_182_400_200,
    _isDeleted: false,
    lastUpdated: serverTimestamp()
  };

  await assertFails(setDoc(requestRef, payload));

  const batch = writeBatch(db);
  batch.update(doc(db, `artifacts/${APP_ID}/reference_standards/std-create`), {
    status: 'IN_USE',
    current_holder: users.batchA.displayName,
    current_holder_uid: users.batchA.uid,
    current_request_id: requestId,
    has_pending_request: deleteField(),
    lastUpdated: serverTimestamp()
  });
  batch.set(requestRef, payload);
  await assertSucceeds(batch.commit());
});

test('internal-id ownership cannot be rewritten without the lifecycle transaction', async () => {
  const managerDb = dbFor(users.manager);
  const oldStandardPath = `artifacts/${APP_ID}/reference_standards/registry-old`;
  const newStandardPath = `artifacts/${APP_ID}/reference_standards/registry-new`;
  const registryPath = `artifacts/${APP_ID}/standard_code_registry/AC01`;

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, oldStandardPath), {
      id: 'registry-old', name: 'Registry old', internal_id: 'AC01',
      initial_amount: 10, current_amount: 10, unit: 'mg', status: 'AVAILABLE',
      lifecycle_status: 'ACTIVE', lastUpdated: Timestamp.now()
    });
    await setDoc(doc(db, newStandardPath), {
      id: 'registry-new', name: 'Registry new', internal_id: 'AC01',
      initial_amount: 10, current_amount: 10, unit: 'mg', status: 'AVAILABLE',
      lifecycle_status: 'ACTIVE', lastUpdated: Timestamp.now()
    });
    await setDoc(doc(db, registryPath), {
      id: 'AC01', internal_id: 'AC01', status: 'ASSIGNED',
      currentStandardId: 'registry-old', assignmentCount: 1,
      lastUpdated: Timestamp.now()
    });
  });

  await assertFails(updateDoc(doc(managerDb, oldStandardPath), {
    internal_id: 'AB01',
    lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(managerDb, registryPath), {
    currentStandardId: 'registry-new',
    lastUpdated: serverTimestamp()
  }));

  const batch = writeBatch(managerDb);
  batch.update(doc(managerDb, oldStandardPath), {
    lifecycle_status: 'RELEASED',
    internal_id_released_at: serverTimestamp(),
    internal_id_release_reason: 'expired',
    lastUpdated: serverTimestamp()
  });
  batch.set(doc(managerDb, registryPath), {
    id: 'AC01', internal_id: 'AC01', status: 'ASSIGNED',
    currentStandardId: 'registry-new', assignmentCount: 2,
    lastReleasedAt: serverTimestamp(), lastReleasedStandardId: 'registry-old',
    lastUpdated: serverTimestamp()
  }, { merge: true });
  await assertSucceeds(batch.commit());
});

test('hidden-duplicate reconciliation releases only the old lifecycle with a valid atomic audit event', async () => {
  const managerDb = dbFor(users.manager);
  const registryService = Object.create(StandardCodeRegistryService.prototype) as any;
  registryService.fb = { APP_ID, db: managerDb };
  registryService.auth = {
    canEditStandards: () => true,
    currentUser: () => ({ uid: users.manager.uid, displayName: users.manager.displayName }),
  };

  const candidates = [
    { code: 'AA71', holder: 'old' },
    { code: 'AB71', holder: 'new' },
  ];
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, `artifacts/${APP_ID}/config/standard_code_migration`), {
      normalizedInvariantsVerified: true, schemaVersion: 1, verifiedAt: Timestamp.now(),
    });
    for (const { code, holder } of candidates) {
      await Promise.all([
        setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/old-${code}`), {
          id: `old-${code}`, name: `Hidden ${code}`, internal_id: code,
          initial_amount: 10, current_amount: 0, unit: 'mg',
          _isDeleted: true, status: 'DELETED', lifecycle_status: 'ACTIVE', lastUpdated: Timestamp.now(),
        }),
        setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/new-${code}`), {
          id: `new-${code}`, name: `Visible ${code}`, internal_id: code,
          initial_amount: 10, current_amount: 10, unit: 'mg',
          _isDeleted: false, status: 'AVAILABLE', lifecycle_status: 'ACTIVE', lastUpdated: Timestamp.now(),
        }),
        setDoc(doc(db, `artifacts/${APP_ID}/standard_code_registry/${code}`), {
          id: code, internal_id: code, status: 'ASSIGNED',
          currentStandardId: `${holder}-${code}`, assignmentCount: 2, lastUpdated: Timestamp.now(),
        }),
      ]);
    }
  });

  for (const { code, holder } of candidates) {
    const operationId = `emulator_reconcile_${code}`;
    const response = await registryService.reconcileHiddenDuplicateCode(
      `old-${code}`, `new-${code}`, code, 'Đã xác minh hồ sơ thay thế và lô chất chuẩn', operationId,
    );
    assert.equal(response.status, 'RECONCILED');
    const [oldSnapshot, newSnapshot, registrySnapshot, eventSnapshot] = await Promise.all([
      getDoc(doc(managerDb, `artifacts/${APP_ID}/reference_standards/old-${code}`)),
      getDoc(doc(managerDb, `artifacts/${APP_ID}/reference_standards/new-${code}`)),
      getDoc(doc(managerDb, `artifacts/${APP_ID}/standard_code_registry/${code}`)),
      getDoc(doc(managerDb, `artifacts/${APP_ID}/standard_code_events/${operationId}`)),
    ]);
    assert.equal(oldSnapshot.data()?.lifecycle_status, 'RELEASED');
    assert.equal(oldSnapshot.data()?._isDeleted, true);
    assert.equal(newSnapshot.data()?.lifecycle_status, 'ACTIVE');
    assert.equal(registrySnapshot.data()?.status, 'ASSIGNED');
    assert.equal(registrySnapshot.data()?.currentStandardId, `new-${code}`);
    assert.equal(registrySnapshot.data()?.assignmentCount, 2);
    assert.equal(registrySnapshot.data()?.lastReleasedStandardId, `old-${code}`);
    assert.equal(eventSnapshot.data()?.source, 'RECONCILIATION');
    assert.equal(eventSnapshot.data()?.type, 'RECONCILED');
    assert.equal(eventSnapshot.data()?.before.registryStandardId, `${holder}-${code}`);
    assert.equal(eventSnapshot.data()?.after.registryStandardId, `new-${code}`);
    const replay = await registryService.reconcileHiddenDuplicateCode(
      `old-${code}`, `new-${code}`, code, 'Đã xác minh hồ sơ thay thế và lô chất chuẩn', operationId,
    );
    assert.equal(replay.status, 'RECONCILED');
  }
});

test('standard-code events and recall projections require the atomic lifecycle shape and remain append-only', async () => {
  const managerDb = dbFor(users.manager);
  const restoreStandardPath = `artifacts/${APP_ID}/reference_standards/event-restore`;
  const restoreRegistryPath = `artifacts/${APP_ID}/standard_code_registry/AB11`;
  const releaseStandardPath = `artifacts/${APP_ID}/reference_standards/event-release`;
  const releaseRegistryPath = `artifacts/${APP_ID}/standard_code_registry/AC11`;
  const softDeleteStandardPath = `artifacts/${APP_ID}/reference_standards/event-soft-delete`;
  const restoreEventPath = `artifacts/${APP_ID}/standard_code_events/event-restore-assignment`;
  const releaseEventPath = `artifacts/${APP_ID}/standard_code_events/event-release`;

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, restoreStandardPath), {
        id: 'event-restore', name: 'Restore event standard', internal_id: 'AB11',
        initial_amount: 10, current_amount: 10, unit: 'mg', status: 'DELETED',
        _isDeleted: true, lifecycle_status: 'RELEASED', internal_id_assignment_sequence: 1,
        lastUpdated: Timestamp.fromMillis(1_700_000_000_000)
      }),
      setDoc(doc(db, restoreRegistryPath), {
        id: 'AB11', internal_id: 'AB11', status: 'AVAILABLE', assignmentCount: 1,
        lastUpdated: Timestamp.fromMillis(1_700_000_000_000)
      }),
      setDoc(doc(db, releaseStandardPath), {
        id: 'event-release', name: 'Release event standard', internal_id: 'AC11',
        initial_amount: 10, current_amount: 10, unit: 'mg', status: 'AVAILABLE',
        _isDeleted: false, lifecycle_status: 'ACTIVE', internal_id_assignment_sequence: 1,
        lastUpdated: Timestamp.fromMillis(1_700_000_000_000)
      }),
      setDoc(doc(db, releaseRegistryPath), {
        id: 'AC11', internal_id: 'AC11', status: 'ASSIGNED',
        currentStandardId: 'event-release', assignmentCount: 1,
        lastUpdated: Timestamp.fromMillis(1_700_000_000_000)
      }),
      setDoc(doc(db, softDeleteStandardPath), {
        id: 'event-soft-delete', name: 'Soft-delete event standard', internal_id: 'AA12',
        initial_amount: 10, current_amount: 10, unit: 'mg', status: 'AVAILABLE',
        _isDeleted: false, lifecycle_status: 'ACTIVE', lastUpdated: Timestamp.fromMillis(1_700_000_000_000)
      })
    ]);
  });

  await assertSucceeds(updateDoc(doc(managerDb, softDeleteStandardPath), {
    _isDeleted: true, status: 'DELETED', lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(managerDb, softDeleteStandardPath), {
    _isDeleted: false, status: 'AVAILABLE', lifecycle_status: 'ACTIVE', lastUpdated: serverTimestamp()
  }));

  const restoreBatch = writeBatch(managerDb);
  restoreBatch.update(doc(managerDb, restoreStandardPath), {
    _isDeleted: false,
    status: 'AVAILABLE',
    lifecycle_status: 'ACTIVE',
    internal_id_assigned_at: serverTimestamp(),
    internal_id_assignment_sequence: 2,
    internal_id_released_at: deleteField(),
    internal_id_release_reason: deleteField(),
    lastUpdated: serverTimestamp()
  });
  restoreBatch.set(doc(managerDb, restoreRegistryPath), {
    id: 'AB11', internal_id: 'AB11', status: 'ASSIGNED',
    currentStandardId: 'event-restore', assignmentCount: 2,
    lastAssignedAt: serverTimestamp(), lastUpdated: serverTimestamp()
  }, { merge: true });
  restoreBatch.set(doc(managerDb, restoreEventPath), {
    id: 'event-restore-assignment',
    eventId: 'event-restore-assignment',
    operationId: 'event-restore-assignment',
    internalId: 'AB11',
    standardId: 'event-restore',
    assignmentSequence: 2,
    type: 'ASSIGNED',
    source: 'RESTORE',
    reason: 'Khôi phục hồ sơ và cấp lại mã.',
    actorUid: users.manager.uid,
    actorName: users.manager.displayName,
    createdAt: serverTimestamp(),
    before: { standardId: 'event-restore', internalId: 'AB11', lifecycleStatus: 'RELEASED', registryStatus: 'AVAILABLE', registryStandardId: null },
    after: { standardId: 'event-restore', internalId: 'AB11', lifecycleStatus: 'ACTIVE', registryStatus: 'ASSIGNED', registryStandardId: 'event-restore' }
  });
  await assertSucceeds(restoreBatch.commit());
  assert.equal((await getDoc(doc(managerDb, restoreEventPath))).data()?.source, 'RESTORE');

  await assertFails(updateDoc(doc(managerDb, restoreEventPath), { reason: 'tampered' }));
  await assertFails(deleteDoc(doc(managerDb, restoreEventPath)));

  const forgedEvent = doc(managerDb, `artifacts/${APP_ID}/standard_code_events/event-forged`);
  await assertFails(setDoc(forgedEvent, {
    id: 'event-forged', eventId: 'event-forged', operationId: 'event-forged',
    internalId: 'AB11', standardId: 'event-restore', assignmentSequence: 2,
    type: 'ASSIGNED', source: 'CREATE', reason: 'Không có giao dịch cấp mã.',
    actorUid: users.manager.uid, actorName: users.manager.displayName,
    createdAt: serverTimestamp(),
    before: {}, after: { standardId: 'event-restore', internalId: 'AB11' }
  }));

  const releaseBatch = writeBatch(managerDb);
  releaseBatch.update(doc(managerDb, releaseStandardPath), {
    lifecycle_status: 'RELEASED',
    internal_id_released_at: serverTimestamp(),
    internal_id_release_reason: 'Thu hồi kiểm thử.',
    lastUpdated: serverTimestamp()
  });
  releaseBatch.set(doc(managerDb, releaseRegistryPath), {
    id: 'AC11', internal_id: 'AC11', status: 'AVAILABLE',
    currentStandardId: deleteField(), lastReleasedAt: serverTimestamp(),
    lastReleasedStandardId: 'event-release', lastUpdated: serverTimestamp()
  }, { merge: true });
  releaseBatch.set(doc(managerDb, releaseEventPath), {
    id: 'event-release', eventId: 'event-release', operationId: 'event-release',
    internalId: 'AC11', standardId: 'event-release', assignmentSequence: 1,
    type: 'RELEASED', source: 'RECALL', reason: 'Thu hồi mã chuẩn đã ẩn.',
    actorUid: users.manager.uid, actorName: users.manager.displayName,
    createdAt: serverTimestamp(),
    before: { standardId: 'event-release', internalId: 'AC11', lifecycleStatus: 'ACTIVE', registryStatus: 'ASSIGNED', registryStandardId: 'event-release' },
    after: { standardId: 'event-release', internalId: 'AC11', lifecycleStatus: 'RELEASED', registryStatus: 'AVAILABLE', registryStandardId: null }
  });
  await assertSucceeds(releaseBatch.commit());

  const runPath = `artifacts/${APP_ID}/standard_code_recall_runs/recall-rules-test`;
  const runItemPath = `${runPath}/items/recall-rules-test-item`;
  const runBatch = writeBatch(managerDb);
  runBatch.set(doc(managerDb, runPath), {
    id: 'recall-rules-test', status: 'READY', reason: 'Mã chuẩn đã ẩn', totalCount: 1,
    createdBy: users.manager.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  runBatch.set(doc(managerDb, runItemPath), {
    operationId: 'recall-rules-test-item', runId: 'recall-rules-test', status: 'RELEASED', updatedAt: serverTimestamp()
  });
  await assertSucceeds(runBatch.commit());

  const completeRun = writeBatch(managerDb);
  completeRun.update(doc(managerDb, runPath), {
    status: 'COMPLETED_WITH_BLOCKS', releasedCount: 1, blockedCount: 0,
    reconciledCount: 0, failedCount: 0, updatedAt: serverTimestamp()
  });
  await assertSucceeds(completeRun.commit());
  await assertSucceeds(getDoc(doc(managerDb, runPath)));
  await assertFails(deleteDoc(doc(managerDb, runPath)));
  await assertFails(getDoc(doc(dbFor(users.viewer), runPath)));
});

test('a reusable-code standard cannot be created without an atomic canonical registry assignment', async () => {
  const managerDb = dbFor(users.manager);
  const standardPath = `artifacts/${APP_ID}/reference_standards`;
  const registryPath = `artifacts/${APP_ID}/standard_code_registry`;

  await assertFails(setDoc(doc(managerDb, `${standardPath}/unreserved-AC81`), {
    id: 'unreserved-AC81', name: 'Unreserved code', internal_id: 'AC81',
    status: 'AVAILABLE', lifecycle_status: 'ACTIVE', _isDeleted: false,
    lastUpdated: serverTimestamp(),
  }));

  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `${registryPath}/AC82`), {
      id: 'AC82', internal_id: 'AC82', status: 'ASSIGNED',
      currentStandardId: 'stale-AC82', assignmentCount: 1,
      lastUpdated: Timestamp.fromMillis(1_700_000_000_000),
    });
  });
  await assertFails(setDoc(doc(managerDb, `${standardPath}/stale-AC82`), {
    id: 'stale-AC82', name: 'Stale ledger', internal_id: 'AC82',
    status: 'AVAILABLE', lifecycle_status: 'ACTIVE', _isDeleted: false,
    lastUpdated: serverTimestamp(),
  }));

  const standardId = 'reserved-AC83';
  const eventId = 'atomic-assignment-AC83';
  const batch = writeBatch(managerDb);
  batch.set(doc(managerDb, `${standardPath}/${standardId}`), {
    id: standardId, name: 'Assigned code', internal_id: 'AC83',
    status: 'AVAILABLE', lifecycle_status: 'ACTIVE', _isDeleted: false,
    lastUpdated: serverTimestamp(),
  });
  batch.set(doc(managerDb, `${registryPath}/AC83`), {
    id: 'AC83', internal_id: 'AC83', status: 'ASSIGNED',
    currentStandardId: standardId, assignmentCount: 1,
    lastAssignedAt: serverTimestamp(), lastUpdated: serverTimestamp(),
  });
  batch.set(doc(managerDb, `artifacts/${APP_ID}/standard_code_events/${eventId}`), {
    id: eventId, eventId, operationId: eventId, internalId: 'AC83', standardId,
    assignmentSequence: 1, type: 'ASSIGNED', source: 'CREATE',
    reason: 'Cấp mã trong một giao dịch.', actorUid: users.manager.uid,
    actorName: users.manager.displayName, createdAt: serverTimestamp(),
    before: { standardId: null, internalId: 'AC83', lifecycleStatus: null, registryStatus: null, registryStandardId: null },
    after: { standardId, internalId: 'AC83', lifecycleStatus: 'ACTIVE', registryStatus: 'ASSIGNED', registryStandardId: standardId },
  });
  await assertSucceeds(batch.commit());

  await assertFails(setDoc(doc(managerDb, `${standardPath}/duplicate-AC83`), {
    id: 'duplicate-AC83', name: 'Duplicate code', internal_id: 'AC83',
    status: 'AVAILABLE', lifecycle_status: 'ACTIVE', _isDeleted: false,
    lastUpdated: serverTimestamp(),
  }));
});

test('an assigned registry cannot be freed while its physical standard still owns the code', async () => {
  const managerDb = dbFor(users.manager);
  const standardPath = `artifacts/${APP_ID}/reference_standards/active-AE91`;
  const registryPath = `artifacts/${APP_ID}/standard_code_registry/AE91`;
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const seedTime = Timestamp.fromMillis(1_700_000_000_000);
    await setDoc(doc(db, standardPath), {
      id: 'active-AE91', name: 'Active code', internal_id: 'AE91',
      status: 'AVAILABLE', lifecycle_status: 'ACTIVE', _isDeleted: false,
      lastUpdated: seedTime,
    });
    await setDoc(doc(db, registryPath), {
      id: 'AE91', internal_id: 'AE91', status: 'ASSIGNED',
      currentStandardId: 'active-AE91', assignmentCount: 1,
      lastUpdated: seedTime,
    });
  });
  await assertFails(updateDoc(doc(managerDb, registryPath), {
    status: 'AVAILABLE', currentStandardId: deleteField(),
    lastUpdated: serverTimestamp(),
  }));
});

test('permanent deletion requires a reusable internal code to be released first', async () => {
  const managerDb = dbFor(users.manager);
  const activePath = `artifacts/${APP_ID}/reference_standards/hidden-AE92`;
  const releasedPath = `artifacts/${APP_ID}/reference_standards/released-AE93`;
  const legacyPath = `artifacts/${APP_ID}/reference_standards/legacy-ae94`;
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const seedTime = Timestamp.fromMillis(1_700_000_000_000);
    await Promise.all([
      setDoc(doc(db, activePath), {
        id: 'hidden-AE92', name: 'Hidden but assigned', internal_id: 'AE92',
        status: 'DELETED', _isDeleted: true, lifecycle_status: 'ACTIVE',
        lastUpdated: seedTime,
      }),
      setDoc(doc(db, releasedPath), {
        id: 'released-AE93', name: 'Released code', internal_id: 'AE93',
        status: 'DELETED', _isDeleted: true, lifecycle_status: 'RELEASED',
        lastUpdated: seedTime,
      }),
      setDoc(doc(db, legacyPath), {
        id: 'legacy-ae94', name: 'Unnormalized code', internal_id: ' ae94 ',
        status: 'DELETED', _isDeleted: true, lifecycle_status: 'ACTIVE',
        lastUpdated: seedTime,
      }),
    ]);
  });
  await assertFails(deleteDoc(doc(managerDb, activePath)));
  await assertFails(deleteDoc(doc(managerDb, legacyPath)));
  await assertSucceeds(deleteDoc(doc(managerDb, releasedPath)));
});

test('a normal multi-code assignment batch stays within the Firestore rules access budget', async () => {
  const managerDb = dbFor(users.manager);
  const codes = Array.from({ length: 10 }, (_, index) => `AB${String(index + 21).padStart(2, '0')}`);
  const batch = writeBatch(managerDb);
  codes.forEach(code => {
    const standardId = `bulk-event-${code}`;
    const standardPath = `artifacts/${APP_ID}/reference_standards/${standardId}`;
    const registryPath = `artifacts/${APP_ID}/standard_code_registry/${code}`;
    const eventId = `bulk-event-assignment-${code}`;
    batch.set(doc(managerDb, standardPath), {
      id: standardId, name: `Bulk event ${code}`, internal_id: code,
      status: 'AVAILABLE', lifecycle_status: 'ACTIVE', _isDeleted: false,
      lastUpdated: serverTimestamp()
    });
    batch.set(doc(managerDb, registryPath), {
      id: code, internal_id: code, status: 'ASSIGNED',
      currentStandardId: standardId, assignmentCount: 1,
      lastAssignedAt: serverTimestamp(), lastUpdated: serverTimestamp()
    });
    batch.set(doc(managerDb, `artifacts/${APP_ID}/standard_code_events/${eventId}`), {
      id: eventId, eventId, operationId: eventId, internalId: code, standardId,
      assignmentSequence: 1, type: 'ASSIGNED', source: 'IMPORT',
      reason: 'Cấp mã từ đợt nhập kiểm thử.', actorUid: users.manager.uid,
      actorName: users.manager.displayName, createdAt: serverTimestamp(),
      before: { standardId: null, internalId: code, lifecycleStatus: null, registryStatus: null, registryStandardId: null },
      after: { standardId, internalId: code, lifecycleStatus: 'ACTIVE', registryStatus: 'ASSIGNED', registryStandardId: standardId }
    });
  });
  await assertSucceeds(batch.commit());
});

test('legacy registry aliases can migrate only to a canonical target without deleting history', async () => {
  const managerDb = dbFor(users.manager);
  const legacyAcPath = `artifacts/${APP_ID}/standard_code_registry/ac01`;
  const legacyAbPath = `artifacts/${APP_ID}/standard_code_registry/ab01`;
  const legacyAdPath = `artifacts/${APP_ID}/standard_code_registry/ad01`;
  const canonicalAcPath = `artifacts/${APP_ID}/standard_code_registry/AC01`;
  const canonicalAdPath = `artifacts/${APP_ID}/standard_code_registry/AD01`;

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const seedTime = Timestamp.fromMillis(1_700_000_000_000);
    const legacyRow = (internalId: string) => ({
      id: internalId,
      internal_id: internalId,
      status: 'AVAILABLE',
      assignmentCount: 0,
      lastUpdated: seedTime
    });
    await Promise.all([
      setDoc(doc(db, legacyAcPath), legacyRow('ac01')),
      setDoc(doc(db, legacyAbPath), legacyRow('ab01')),
      setDoc(doc(db, legacyAdPath), legacyRow('ad01')),
      setDoc(doc(db, canonicalAdPath), {
        id: 'AD01',
        internal_id: 'AD01',
        status: 'AVAILABLE',
        assignmentCount: 0,
        lastUpdated: seedTime
      })
    ]);
  });

  const migrationBatch = writeBatch(managerDb);
  migrationBatch.set(doc(managerDb, canonicalAcPath), {
    id: 'AC01',
    internal_id: 'AC01',
    status: 'AVAILABLE',
    assignmentCount: 0,
    lastUpdated: serverTimestamp()
  });
  migrationBatch.update(doc(managerDb, legacyAcPath), {
    migrationStatus: 'MIGRATED',
    migratedTo: 'AC01',
    migratedAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  });
  await assertSucceeds(migrationBatch.commit());

  const migratedAlias = await assertSucceeds(getDoc(doc(managerDb, legacyAcPath)));
  assert.equal(migratedAlias.exists(), true);
  assert.equal(migratedAlias.data()?.['migrationStatus'], 'MIGRATED');
  assert.equal(migratedAlias.data()?.['migratedTo'], 'AC01');

  await assertFails(updateDoc(doc(managerDb, legacyAbPath), {
    migrationStatus: 'MIGRATED',
    migratedTo: 'AB01',
    migratedAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));

  await assertFails(updateDoc(doc(managerDb, legacyAdPath), {
    migrationStatus: 'MIGRATED',
    migratedTo: 'AD01',
    migratedAt: serverTimestamp(),
    status: 'CONFLICT',
    lastUpdated: serverTimestamp()
  }));

  await assertFails(updateDoc(doc(managerDb, canonicalAdPath), {
    migrationStatus: 'MIGRATED',
    migratedTo: 'AC01',
    migratedAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));

  await assertFails(deleteDoc(doc(managerDb, legacyAdPath)));
});

test('legacy registry alias migration is denied when split before its canonical target and succeeds atomically', async () => {
  const managerDb = dbFor(users.manager);
  const legacyPath = `artifacts/${APP_ID}/standard_code_registry/ba01`;
  const canonicalPath = `artifacts/${APP_ID}/standard_code_registry/BA01`;

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const seedTime = Timestamp.fromMillis(1_700_000_000_000);
    await setDoc(doc(db, legacyPath), {
      id: 'ba01',
      internal_id: 'ba01',
      status: 'AVAILABLE',
      assignmentCount: 0,
      lastUpdated: seedTime,
    });
  });

  // This is exactly the unsafe state produced when the planner puts the alias
  // in an earlier Firestore batch than the canonical target.
  await assertFails(updateDoc(doc(managerDb, legacyPath), {
    migrationStatus: 'MIGRATED',
    migratedTo: 'BA01',
    migratedAt: serverTimestamp(),
    lastUpdated: serverTimestamp(),
  }));

  const atomicBatch = writeBatch(managerDb);
  atomicBatch.set(doc(managerDb, canonicalPath), {
    id: 'BA01',
    internal_id: 'BA01',
    status: 'AVAILABLE',
    assignmentCount: 0,
    lastUpdated: serverTimestamp(),
  });
  atomicBatch.update(doc(managerDb, legacyPath), {
    migrationStatus: 'MIGRATED',
    migratedTo: 'BA01',
    migratedAt: serverTimestamp(),
    lastUpdated: serverTimestamp(),
  });
  await assertSucceeds(atomicBatch.commit());
});

test('internal-id snapshot repair batches are constrained by Firestore rule document-access limits', async () => {
  const managerDb = dbFor(users.manager);
  const seedTime = Timestamp.fromMillis(1_700_000_000_000);

  const seedRepairSet = async (prefix: string, count: number) => {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      const writes: Promise<unknown>[] = [];
      for (let i = 0; i < count; i++) {
        const suffix = i.toString(36).toUpperCase().padStart(3, '0');
        const code = `A${suffix}`;
        const standardId = `${prefix}-std-${i}`;
        const logId = `${prefix}-log-${i}`;
        writes.push(setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/${standardId}`), {
          id: standardId,
          name: `Rule budget ${i}`,
          internal_id: code,
          initial_amount: 10,
          current_amount: 10,
          unit: 'mg',
          status: 'AVAILABLE',
          lifecycle_status: 'ACTIVE',
          lastUpdated: seedTime,
        }));
        writes.push(setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/${standardId}/logs/${logId}`), {
          id: logId,
          standardId,
          internalId: code.toLowerCase(),
          lastUpdated: seedTime,
        }));
      }
      await Promise.all(writes);
    });
  };

  const buildRepairBatch = (prefix: string, count: number) => {
    const batch = writeBatch(managerDb);
    for (let i = 0; i < count; i++) {
      const suffix = i.toString(36).toUpperCase().padStart(3, '0');
      const code = `A${suffix}`;
      const standardId = `${prefix}-std-${i}`;
      const logId = `${prefix}-log-${i}`;
      batch.update(doc(managerDb, `artifacts/${APP_ID}/reference_standards/${standardId}/logs/${logId}`), {
        internalId: code,
        lastUpdated: serverTimestamp(),
      });
    }
    batch.set(doc(managerDb, `artifacts/${APP_ID}/standard_code_sync_batches/${prefix}-audit`), {
      status: 'APPLIED',
      generatedAt: 1_700_000_000_000,
      recordCount: count,
      changes: [{ kind: 'rule-budget-regression' }],
      createdAt: serverTimestamp(),
      createdBy: users.manager.uid,
    });
    return batch;
  };

  await seedRepairSet('within-budget', 7);
  await assertSucceeds(buildRepairBatch('within-budget', 7).commit());

  await seedRepairSet('over-budget', 20);
  await assertFails(buildRepairBatch('over-budget', 20).commit());
});

test('nested log normalization can read a parent normalized in the same atomic batch', async () => {
  const managerDb = dbFor(users.manager);
  const standardPath = `artifacts/${APP_ID}/reference_standards/std-parent-normalize`;
  const logPath = `${standardPath}/logs/log-parent-normalize`;

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const seedTime = Timestamp.fromMillis(1_700_000_000_000);
    await setDoc(doc(db, standardPath), {
      id: 'std-parent-normalize',
      name: 'Parent normalization regression',
      internal_id: ' ba01 ',
      initial_amount: 10,
      current_amount: 10,
      unit: 'mg',
      status: 'AVAILABLE',
      lifecycle_status: 'RELEASED',
      lastUpdated: seedTime,
    });
    await setDoc(doc(db, logPath), {
      id: 'log-parent-normalize',
      standardId: 'std-parent-normalize',
      internalId: ' ba01 ',
      lastUpdated: seedTime,
    });
  });

  const splitChild = updateDoc(doc(managerDb, logPath), {
    internalId: 'BA01',
    lastUpdated: serverTimestamp(),
  });
  await assertFails(splitChild);

  const atomicBatch = writeBatch(managerDb);
  atomicBatch.update(doc(managerDb, standardPath), {
    internal_id: 'BA01',
    search_key: 'parent normalization regression ba01',
    lastUpdated: serverTimestamp(),
  });
  atomicBatch.update(doc(managerDb, logPath), {
    internalId: 'BA01',
    lastUpdated: serverTimestamp(),
  });
  await assertSucceeds(atomicBatch.commit());
});

test('the SDHET business code is accepted while unrelated malformed codes remain denied', async () => {
  const managerDb = dbFor(users.manager);
  const sdhetStandard = {
    id: 'std-sdhet',
    name: 'SDHET business standard',
    internal_id: 'SDHET',
    initial_amount: 10,
    current_amount: 10,
    unit: 'mg',
    status: 'AVAILABLE',
    lastUpdated: serverTimestamp(),
  };
  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/reference_standards/std-sdhet`), sdhetStandard));
  await assertSucceeds(setDoc(doc(managerDb, `artifacts/${APP_ID}/reference_standards/std-sdhet-second`), {
    ...sdhetStandard,
    id: 'std-sdhet-second',
    name: 'Second SDHET business standard',
  }));
  await assertSucceeds(updateDoc(doc(managerDb, `artifacts/${APP_ID}/reference_standards/std-sdhet`), {
    lifecycle_status: 'RELEASED',
    internal_id_released_at: serverTimestamp(),
    internal_id_release_reason: 'business marker release',
    lastUpdated: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(managerDb, `artifacts/${APP_ID}/reference_standards/std-malformed-special`), {
    id: 'std-malformed-special',
    name: 'Malformed special code',
    internal_id: 'SDHET1',
    initial_amount: 10,
    current_amount: 10,
    unit: 'mg',
    status: 'AVAILABLE',
    lastUpdated: serverTimestamp(),
  }));
});

test('print job creation binds ownership to the authenticated creator', async () => {
  const batchDb = dbFor(users.batchA);
  await assertSucceeds(setDoc(doc(batchDb, `artifacts/${APP_ID}/print_jobs/new-owned`), {
    requestId: 'request-new',
    createdByUid: users.batchA.uid,
    createdBy: users.batchA.displayName,
    createdAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));

  await assertFails(setDoc(doc(batchDb, `artifacts/${APP_ID}/print_jobs/spoofed-owner`), {
    requestId: 'request-new',
    createdByUid: users.batchB.uid,
    createdBy: users.batchB.displayName,
    createdAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));
});

test('print jobs are immutable historical snapshots and cannot be deleted by clients', async () => {
  await assertFails(deleteDoc(doc(dbFor(users.batchA), `artifacts/${APP_ID}/print_jobs/owned-by-a`)));
  await assertFails(deleteDoc(doc(dbFor(users.batchA), `artifacts/${APP_ID}/print_jobs/owned-by-b`)));

  await assertFails(deleteDoc(doc(dbFor(users.approver), `artifacts/${APP_ID}/print_jobs/owned-by-b`)));

  await env.withSecurityRulesDisabled(async context => {
    const seedTime = Timestamp.fromMillis(1_700_000_000_000);
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/print_jobs/manager-delete`), {
      requestId: 'request-manager-delete',
      createdByUid: users.batchB.uid,
      createdBy: users.batchB.displayName,
      createdAt: seedTime,
      lastUpdated: seedTime
    });
  });
  await assertFails(deleteDoc(doc(dbFor(users.manager), `artifacts/${APP_ID}/print_jobs/manager-delete`)));
});

test('worksheet parameters and current snapshot cannot change after results, completion or another actor lock', async () => {
  const db = dbFor(users.manager);
  const base = { sopId: 'worksheet-sop', sopName: 'Worksheet', status: 'approved', inputs: { n: 1 }, currentPrintJobId: 'old' };
  await env.withSecurityRulesDisabled(async context => {
    const seedDb = context.firestore();
    for (const [id, change] of Object.entries({ available: {}, completed: { status: 'completed' },
      draft: { status: 'draft' }, locked: { lockedBy: users.batchA.email }, result: { analysisResultSummary: { total: 1 } }, details: {} })) {
      await setDoc(doc(seedDb, `artifacts/${APP_ID}/requests/worksheet-${id}`), { ...base, ...change });
    }
    await setDoc(doc(seedDb, `artifacts/${APP_ID}/results_details/worksheet-details`), { values: [1] });
  });
  const update = { inputs: { n: 2 }, currentPrintJobId: 'new', lastUpdated: serverTimestamp() };
  await assertSucceeds(updateDoc(doc(db, `artifacts/${APP_ID}/requests/worksheet-available`), update));
  for (const id of ['completed', 'draft', 'locked', 'result', 'details']) {
    await assertFails(updateDoc(doc(db, `artifacts/${APP_ID}/requests/worksheet-${id}`), update));
  }
  // Ordinary result lifecycle writes remain available; the guard applies to worksheet parameters.
  await assertSucceeds(updateDoc(doc(db, `artifacts/${APP_ID}/requests/worksheet-completed`), {
    status: 'draft', resultStatusReason: 'reopened', lastUpdated: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(db, `artifacts/${APP_ID}/requests/worksheet-available`), {
    status: 'rejected', currentPrintJobId: deleteField(), approvedAt: deleteField(), rejectedAt: serverTimestamp(), lastUpdated: serverTimestamp(),
  }));
});

test('approval can atomically store a worksheet pointer while snapshot content remains immutable', async () => {
  const db = dbFor(users.approver);
  const jobRef = doc(db, `artifacts/${APP_ID}/print_jobs/approval-worksheet`);
  const requestRef = doc(db, `artifacts/${APP_ID}/requests/pending-request`);
  const batch = writeBatch(db);
  batch.update(requestRef, { status: 'approved', currentPrintJobId: jobRef.id, approvedAt: serverTimestamp(), lastUpdated: serverTimestamp() });
  batch.set(jobRef, { requestId: requestRef.id, sop: { name: 'Worksheet' }, inputs: {}, items: [], margin: 0,
    createdByUid: users.approver.uid, createdBy: users.approver.displayName, createdAt: serverTimestamp(), lastUpdated: serverTimestamp() });
  await assertSucceeds(batch.commit());
  assert.equal((await getDoc(requestRef)).data()?.currentPrintJobId, jobRef.id);
  await assertFails(updateDoc(jobRef, { inputs: { modified: true } }));
});

async function seedSopSplit(id: string, sourceChanges = {}, detailChanges = {}) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, `artifacts/${APP_ID}/requests/${id}`), {
      sopId: 'old-sop', sopName: 'Old SOP', status: 'draft', analysisDate: '2026-10-04',
      sampleList: ['M1', 'M2', 'M3'], inputs: { n_sample: 3, sampleList: ['M1', 'M2', 'M3'], n_qc: 2 },
      items: [], currentPrintJobId: 'original-print', ...sourceChanges
    });
    await setDoc(doc(db, `artifacts/${APP_ID}/results_details/${id}`), {
      requestId: id, sopId: 'old-sop', page1Data: { analyst: 'An', recovery: 95 },
      resultData: { M1: { value: 1 }, M2: { value: 2 }, M3: { value: 3 }, QC_blank: { value: 0 } }, ...detailChanges
    });
    await setDoc(doc(db, `artifacts/${APP_ID}/inventory/split-solvent`), { name: 'Solvent', stock: 10 });
  });
}

function sopSplitBatch(user: TestUser, id: string, sourceChanges = {}, targetChanges = {}, resultChanges = {}) {
  const db = dbFor(user);
  const batch = writeBatch(db);
  batch.update(doc(db, `artifacts/${APP_ID}/requests/${id}`), {
    sampleList: ['M2', 'M3'], inputs: { n_sample: 2, sampleList: ['M2', 'M3'], n_qc: 2 },
    lastSopSplitRequestId: `${id}-new`, resultStatusReason: 'sop_split_source',
    currentPrintJobId: `${id}-source-print`, lastUpdated: serverTimestamp(), ...sourceChanges
  });
  batch.set(doc(db, `artifacts/${APP_ID}/requests/${id}-new`), {
    sopId: 'new-sop', sopName: 'New SOP', status: 'approved', analysisDate: '2026-10-04',
    sampleList: ['M1'], inputs: { n_sample: 1, sampleList: ['M1'], n_qc: 2 }, items: [],
    sopSplitSourceRequestId: id, resultStatusReason: 'sop_split_created', currentPrintJobId: `${id}-target-print`,
    user: user.displayName, createdByUid: user.uid,
    timestamp: serverTimestamp(), approvedAt: serverTimestamp(), lastUpdated: serverTimestamp(), ...targetChanges
  });
  batch.set(doc(db, `artifacts/${APP_ID}/results_details/${id}`), {
    requestId: id, sopId: 'old-sop', page1Data: { analyst: 'An', recovery: 95 },
    resultData: { M2: { value: 2 }, M3: { value: 3 }, QC_blank: { value: 0 } }, ...resultChanges
  });
  return { db, batch };
}

test('SOP approval atomically splits selected samples, preserves source results and updates both worksheets/checklist', async () => {
  await seedSopSplit('partial-basic', { analysisResult: null, analysisResultSummary: null });
  await assertSucceeds(sopSplitBatch(users.approver, 'partial-basic').batch.commit());
  const id = 'partial-sop-transfer';
  await seedSopSplit(id);
  const { db, batch } = sopSplitBatch(users.approver, id);
  batch.update(doc(db, `artifacts/${APP_ID}/inventory/split-solvent`), {
    stock: 8, lastSopReassignmentRequestId: id, lastUpdated: serverTimestamp()
  });
  batch.set(doc(db, `artifacts/${APP_ID}/daily_checklists/2026-10-04`), {
    schemaVersion: 1, analysisDate: '2026-10-04', updatedAt: serverTimestamp(), lastSopReassignmentRequestId: id,
    entries: {
      [id]: { requestId: id, sopId: 'old-sop', sopName: 'Old SOP', status: 'draft' },
      [`${id}-new`]: { requestId: `${id}-new`, sopId: 'new-sop', sopName: 'New SOP', status: 'approved' }
    }
  });
  for (const [jobId, requestId] of [[`${id}-source-print`, id], [`${id}-target-print`, `${id}-new`]]) {
    batch.set(doc(db, `artifacts/${APP_ID}/print_jobs/${jobId}`), {
      requestId, createdByUid: users.approver.uid, createdBy: users.approver.displayName,
      createdAt: serverTimestamp(), lastUpdated: serverTimestamp()
    });
  }
  await assertSucceeds(batch.commit());
  assert.deepEqual((await getDoc(doc(db, `artifacts/${APP_ID}/requests/${id}`))).data()?.sampleList, ['M2', 'M3']);
  assert.deepEqual((await getDoc(doc(db, `artifacts/${APP_ID}/requests/${id}-new`))).data()?.sampleList, ['M1']);
  const results = (await getDoc(doc(db, `artifacts/${APP_ID}/results_details/${id}`))).data();
  assert.deepEqual(results?.resultData, { M2: { value: 2 }, M3: { value: 3 }, QC_blank: { value: 0 } });
  assert.equal((await getDoc(doc(db, `artifacts/${APP_ID}/results_details/${id}-new`))).exists(), false);
});

test('the real SOP reassignment service recalculates both batches and atomically stores results, stats and traceability', async () => {
  const id = 'service-sop-split';
  const sop: Sop = {
    id: 'old-sop', name: 'Old SOP', category: 'test', version: 1,
    inputs: [{ var: 'n_sample', label: 'Mẫu', type: 'number', default: 1 }, { var: 'n_qc', label: 'QC', type: 'number', default: 2 }],
    variables: {}, consumables: [{ name: 'split-solvent', type: 'simple', formula: '(n_sample + n_qc) * 2', unit: 'mL' }],
    targets: [{ id: 'legacy-trif', name: 'Trifluralin' }, { id: 'legacy-clp', name: 'Chlorpyrifos' }]
  };
  const targetSop: Sop = { ...sop, id: 'SOP-03', name: 'Trifluralin', isManualOnly: true, targets: [{ id: 'trif', name: 'Trifluralin' }] };
  const oldItem = { name: 'split-solvent', amount: 10, displayAmount: 10, unit: 'mL', stockUnit: 'mL' };
  await seedSopSplit(id, { sampleTargetMap: { M1: ['legacy-trif'], M2: ['legacy-clp'], M3: ['legacy-clp'] },
    targetIds: ['legacy-trif', 'legacy-clp'], targetNames: { 'legacy-trif': 'Trifluralin', 'legacy-clp': 'Chlorpyrifos' },
    items: [oldItem], margin: 0,
    inputs: { n_sample: 3, n_qc: 2, sampleList: ['M1', 'M2', 'M3'], safetyMargin: 0 } });
  const db = dbFor(users.approver);
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), `artifacts/${APP_ID}/inventory/split-solvent`), { stock: 100, unit: 'mL' });
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/monthly_stats/2026-10`), {
      '2026-10-04': { totalSamples: 3, totalBatches: 1, totalQcs: 2, sops: { 'Old SOP': { samples: 3, batches: 1, qcs: 2 } } }
    });
  });
  const fb = { db, APP_ID };
  const auth = { canApprove: () => true, currentUser: () => users.approver };
  const inventory = { 'split-solvent': { id: 'split-solvent', name: 'Solvent', stock: 100, unit: 'mL' } };
  const activityEvents = Object.assign(Object.create(ActivityEventService.prototype), { fb, auth });
  const changes: any[] = [];
  const service = Object.assign(Object.create(SopReassignmentService.prototype), {
    fb, auth, activityEvents, calculator: new CalculatorService(), recipes: { getAllRecipes: async () => [] },
    targetService: { getAllGroups: async () => [] },
    state: { sops: () => [sop, targetSop], inventoryMap: () => inventory, safetyConfig: () => undefined,
      getCurrentUserName: () => users.approver.displayName,
      publishInventoryChanges: (rows: any[]) => changes.push(...rows), publishRequestChanges: (rows: any[]) => changes.push(...rows) }
  }) as SopReassignmentService;
  const preview = await service.preview(id, targetSop.id, ['M1']);
  assert.deepEqual(preview.inventoryDelta, { 'split-solvent': -4 });
  assert.deepEqual(preview.remainingRequest?.sampleList, ['M2', 'M3']);
  await assert.rejects(service.reassign(id, sop.id, targetSop.id, '', ['M1'], 'outdated-signature'), /đã thay đổi/);
  // Cached preview stock is insufficient evidence: the transaction must read current stock.
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), `artifacts/${APP_ID}/inventory/split-solvent`), { stock: 0 });
  });
  await assert.rejects(service.reassign(id, sop.id, targetSop.id, '', ['M1']), /Kho không đủ/);
  assert.deepEqual((await getDoc(doc(db, `artifacts/${APP_ID}/requests/${id}`))).data()?.sampleList, ['M1', 'M2', 'M3']);
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), `artifacts/${APP_ID}/inventory/split-solvent`), { stock: 100 });
  });
  const result = await assertSucceeds(service.reassign(id, sop.id, targetSop.id, 'Khách hàng chỉ định', ['M1']));
  assert.equal(result.isPartial, true);
  assert.deepEqual(result.sourceDraft?.resultData, { M2: { value: 2 }, M3: { value: 3 }, QC_blank: { value: 0 } });
  const source = (await getDoc(doc(db, `artifacts/${APP_ID}/requests/${id}`))).data()!;
  const target = (await getDoc(doc(db, `artifacts/${APP_ID}/requests/${result.targetRequest.id}`))).data()!;
  assert.equal(source.sopId, sop.id);
  assert.equal(target.sopId, targetSop.id);
  assert.equal(source.items[0].amount, 8);
  assert.equal(target.items[0].amount, 6);
  assert.equal((await getDoc(doc(db, `artifacts/${APP_ID}/inventory/split-solvent`))).data()?.stock, 96);
  const stockCard = (await getDocs(collection(db, `artifacts/${APP_ID}/inventory/split-solvent/history`))).docs.map(row => row.data());
  assert.deepEqual(stockCard.map(row => [row.actionType, row.amountChange, row.stockAfter, row.requestId]), [['SOP_DEDUCT', -4, 96, id]]);
  const stats = (await getDoc(doc(db, `artifacts/${APP_ID}/monthly_stats/2026-10`))).data()!['2026-10-04'];
  assert.equal(stats.totalSamples, 3);
  assert.equal(stats.totalBatches, 2);
  assert.equal(stats.totalQcs, 4);
  assert.deepEqual(stats.sops['Old SOP'], { samples: 2, batches: 1, qcs: 2 });
  assert.deepEqual(stats.sops.Trifluralin, { samples: 1, batches: 1, qcs: 2 });
  assert.equal((await getDoc(doc(db, `artifacts/${APP_ID}/print_jobs/${source.currentPrintJobId}`))).data()?.inputs.n_sample, 2);
  const targetPrint = (await getDoc(doc(db, `artifacts/${APP_ID}/print_jobs/${target.currentPrintJobId}`))).data()!;
  assert.equal(targetPrint.inputs.n_sample, 1);
  const event = (await getDoc(doc(db, `artifacts/${APP_ID}/logs/${targetPrint.traceLogId}`))).data()!;
  assert.equal(event.metadata.sourceRequestId, id);
  assert.equal(event.metadata.targetRequestId, target.id);
  assert.deepEqual(event.metadata.movedSamples, ['M1']);
  assert.equal((await getDoc(doc(db, `artifacts/${APP_ID}/public_traceability/${target.id}`))).data()?.logId, targetPrint.traceLogId);
  assert.equal(changes.length, 3);
  // Selecting every remaining sample keeps the original whole-batch workflow.
  targetSop.targets.push({ id: 'clp', name: 'Chlorpyrifos' });
  const whole = await assertSucceeds(service.reassign(id, sop.id, targetSop.id, '', ['M2', 'M3']));
  assert.equal(whole.isPartial, false);
  assert.equal(whole.targetRequest.id, id);
  assert.deepEqual(whole.targetRequest.sampleList, ['M2', 'M3']);
  assert.equal((await getDoc(doc(db, `artifacts/${APP_ID}/results_details/${id}`))).exists(), false);
});

test('partial SOP transfer cannot lose/duplicate samples, change retained results, reuse a batch or bypass approval', async () => {
  const cases = [
    { label: 'overlap', target: { sampleList: ['M1', 'M2'], inputs: { n_sample: 2, sampleList: ['M1', 'M2'] } } },
    { label: 'missing', source: { sampleList: ['M2'], inputs: { n_sample: 1, sampleList: ['M2'] } } },
    { label: 'unknown', target: { sampleList: ['M4'], inputs: { n_sample: 1, sampleList: ['M4'] } } },
    { label: 'empty', target: { sampleList: [], inputs: { n_sample: 0, sampleList: [] } } },
    { label: 'source-sop', source: { sopId: 'also-new-sop' } },
    { label: 'results', result: { resultData: { M2: { value: 99 }, M3: { value: 3 }, QC_blank: { value: 0 } } } },
    { label: 'lost-result', result: { resultData: { M3: { value: 3 }, QC_blank: { value: 0 } } } },
    { label: 'published', seed: { analysisResultSummary: { pdfUrl: 'https://example.test/report.pdf' } } },
    { label: 'detail-published', detail: { reports: { ALL: { pdfUrl: 'https://example.test/report.pdf' } } } },
    { label: 'locked', seed: { lockedBy: users.batchB.email, lastActiveAt: Timestamp.now() } },
    { label: 'unapproved', user: users.batchA },
    { label: 'deleted', seed: { _isDeleted: true } },
    { label: 'master', seed: { isVirtualMaster: true } }
  ];
  for (const row of cases) {
    const id = `split-denied-${row.label}`;
    await seedSopSplit(id, row.seed, row.detail);
    const { batch } = sopSplitBatch(row.user || users.approver, id, row.source, row.target, row.result);
    await assertFails(batch.commit());
  }
  const id = 'split-unpaired';
  await seedSopSplit(id);
  const db = dbFor(users.manager);
  await assertFails(updateDoc(doc(db, `artifacts/${APP_ID}/requests/${id}`), {
    sampleList: ['M2', 'M3'], inputs: { n_sample: 2, sampleList: ['M2', 'M3'] },
    lastSopSplitRequestId: `${id}-new`, resultStatusReason: 'sop_split_source', lastUpdated: serverTimestamp()
  }));
  await seedSopSplit('split-reused');
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/requests/split-reused-new`), { sopId: 'existing', status: 'approved' });
  });
  await assertFails(sopSplitBatch(users.approver, 'split-reused').batch.commit());
});

test('SOP reassignment can atomically switch the current worksheet while retaining the previous snapshot', async () => {
  const db = dbFor(users.manager);
  const requestRef = doc(db, `artifacts/${APP_ID}/requests/worksheet-reassign`);
  const oldRef = doc(db, `artifacts/${APP_ID}/print_jobs/worksheet-before-reassign`);
  const detailRef = doc(db, `artifacts/${APP_ID}/results_details/worksheet-reassign`);
  await env.withSecurityRulesDisabled(async context => {
    const seedDb = context.firestore();
    await setDoc(doc(seedDb, requestRef.path), { status: 'draft', sopId: 'old-sop', sopName: 'Old SOP', analysisDate: '2026-10-02',
      sampleList: ['sample'], inputs: { n: 1 }, items: [], currentPrintJobId: oldRef.id, analysisResultSummary: { total: 1 } });
    await setDoc(doc(seedDb, oldRef.path), { sop: { name: 'Old SOP' }, requestId: requestRef.id });
    await setDoc(doc(seedDb, detailRef.path), { values: [1] });
  });
  const newRef = doc(db, `artifacts/${APP_ID}/print_jobs/worksheet-after-reassign`);
  const batch = writeBatch(db);
  batch.update(requestRef, { sopId: 'new-sop', sopName: 'New SOP', currentPrintJobId: newRef.id, status: 'approved',
    resultStatusReason: 'sop_reassigned', analysisResultSummary: deleteField(), lastUpdated: serverTimestamp() });
  batch.delete(detailRef);
  batch.set(newRef, { sop: { name: 'New SOP' }, requestId: requestRef.id, createdByUid: users.manager.uid,
    createdBy: users.manager.displayName, createdAt: serverTimestamp(), lastUpdated: serverTimestamp() });
  await assertSucceeds(batch.commit());
  assert.equal((await getDoc(requestRef)).data()?.currentPrintJobId, newRef.id);
  assert.equal((await getDoc(oldRef)).data()?.sop.name, 'Old SOP');
});

test('batch_run cannot promote pending to approved, while sop_approve and manager can', async () => {
  const pendingPath = `artifacts/${APP_ID}/requests/pending-request`;
  await assertFails(updateDoc(doc(dbFor(users.batchA), pendingPath), {
    status: 'approved',
    resultStatusReason: 'approved by technician',
    approvedAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));

  await assertSucceeds(updateDoc(doc(dbFor(users.approver), pendingPath), {
    status: 'approved',
    approvedAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));

  await assertSucceeds(updateDoc(doc(dbFor(users.manager), `artifacts/${APP_ID}/requests/pending-manager-request`), {
    status: 'approved',
    approvedAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));
});

test('interleaved recall, import and idempotent retry preserve single-owner registry invariants in the emulator', async () => {
  const managerDb = dbFor(users.manager);
  const fb = { db: managerDb, APP_ID };
  const auth = {
    canEditStandards: () => true,
    currentUser: () => ({ uid: users.manager.uid, displayName: users.manager.displayName, email: users.manager.email }),
  };
  const registryService = Object.assign(Object.create(StandardCodeRegistryService.prototype), {
    fb,
    auth,
    readMonitor: { recordRead: () => {} },
  }) as StandardCodeRegistryService;
  const recallService = Object.assign(Object.create(StandardCodeRecallService.prototype), {
    fb,
    auth,
    registry: registryService,
  }) as StandardCodeRecallService;

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const seedTime = Timestamp.fromMillis(1_700_000_000_000);
    await Promise.all([
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/interleaved-hidden-ad21`), {
        id: 'interleaved-hidden-ad21',
        name: 'Hidden AD21',
        internal_id: 'AD21',
        initial_amount: 10,
        current_amount: 10,
        unit: 'mg',
        status: 'DELETED',
        _isDeleted: true,
        lifecycle_status: 'ACTIVE',
        internal_id_assignment_sequence: 1,
        lastUpdated: seedTime,
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/standard_code_registry/AD21`), {
        id: 'AD21',
        internal_id: 'AD21',
        status: 'ASSIGNED',
        currentStandardId: 'interleaved-hidden-ad21',
        assignmentCount: 1,
        lastUpdated: seedTime,
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/interleaved-idem-ad22`), {
        id: 'interleaved-idem-ad22',
        name: 'Idempotent AD22',
        internal_id: 'AD22',
        initial_amount: 10,
        current_amount: 10,
        unit: 'mg',
        status: 'DELETED',
        _isDeleted: true,
        lifecycle_status: 'ACTIVE',
        internal_id_assignment_sequence: 1,
        lastUpdated: seedTime,
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/standard_code_registry/AD22`), {
        id: 'AD22',
        internal_id: 'AD22',
        status: 'ASSIGNED',
        currentStandardId: 'interleaved-idem-ad22',
        assignmentCount: 1,
        lastUpdated: seedTime,
      }),
    ]);
  });

  // 1. Scan captures AD21 with affectedStandardIds = [] and AD22 as eligible
  const scanReport = await recallService.scanHiddenStandardCodes();
  const itemAd21 = scanReport.items.find(item => item.standardId === 'interleaved-hidden-ad21');
  const itemAd22 = scanReport.items.find(item => item.standardId === 'interleaved-idem-ad22');
  assert.ok(itemAd21);
  assert.ok(itemAd22);
  assert.deepEqual(itemAd21.affectedStandardIds, []);

  // 2. Interleaved Import/Assignment after scan assigns AD21 to a new active standard (`interleaved-import-new-ad21`)
  // while leaving `interleaved-hidden-ad21` un-released (simulating an ownership conflict or concurrent assignment)
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/interleaved-import-new-ad21`), {
      id: 'interleaved-import-new-ad21',
      name: 'New Import AD21',
      internal_id: 'AD21',
      initial_amount: 25,
      current_amount: 25,
      unit: 'mg',
      status: 'AVAILABLE',
      _isDeleted: false,
      lifecycle_status: 'ACTIVE',
      internal_id_assignment_sequence: 2,
      lastUpdated: Timestamp.now(),
    });
    await setDoc(doc(db, `artifacts/${APP_ID}/standard_code_registry/AD21`), {
      id: 'AD21',
      internal_id: 'AD21',
      status: 'ASSIGNED',
      currentStandardId: 'interleaved-import-new-ad21',
      assignmentCount: 2,
      lastUpdated: Timestamp.now(),
    });
  });

  // 3. Running recall with the stale scan report must detect `interleaved-import-new-ad21` via registry/point-query,
  // block AD21 without touching the new owner, and release AD22 cleanly
  const scopedReport = {
    ...scanReport,
    items: [itemAd21, itemAd22],
  };
  const outcome = await recallService.recallEligibleCodesWithOutcome(scopedReport, 'Kiểm thử xen kẽ import và recall');
  const resAd21 = outcome.results.find(r => r.standardId === 'interleaved-hidden-ad21');
  const resAd22 = outcome.results.find(r => r.standardId === 'interleaved-idem-ad22');
  assert.ok(resAd21);
  assert.ok(resAd22);
  assert.equal(resAd21.status, 'BLOCKED', 'stale recall must block when code was assigned to a new standard after scan');
  assert.equal(resAd21.outcomeState, 'CONFIRMED');
  assert.equal(resAd22.status, 'RELEASED');
  assert.equal(resAd22.outcomeState, 'CONFIRMED');

  // Verify AD21 registry still belongs to `interleaved-import-new-ad21`
  const regAd21Snap = await getDoc(doc(managerDb, `artifacts/${APP_ID}/standard_code_registry/AD21`));
  assert.equal(regAd21Snap.data()?.currentStandardId, 'interleaved-import-new-ad21');
  assert.equal(regAd21Snap.data()?.status, 'ASSIGNED');

  // 4. Stale import batch attempting to overwrite an active assigned registry without releasing its owner is denied by Rules
  const staleImportBatch = writeBatch(managerDb);
  staleImportBatch.set(doc(managerDb, `artifacts/${APP_ID}/reference_standards/stale-import-ad21`), {
    id: 'stale-import-ad21',
    name: 'Stale Import AD21',
    internal_id: 'AD21',
    status: 'AVAILABLE',
    lifecycle_status: 'ACTIVE',
    _isDeleted: false,
    lastUpdated: serverTimestamp(),
  });
  staleImportBatch.set(doc(managerDb, `artifacts/${APP_ID}/standard_code_registry/AD21`), {
    id: 'AD21',
    internal_id: 'AD21',
    status: 'ASSIGNED',
    currentStandardId: 'stale-import-ad21',
    assignmentCount: 3,
    lastAssignedAt: serverTimestamp(),
    lastUpdated: serverTimestamp(),
  });
  await assertFails(staleImportBatch.commit());

  // 5. Retrying releaseStandardCode with the exact same operationId for AD22 returns idempotently without duplicate events
  const retryRelease = await registryService.releaseStandardCode('interleaved-idem-ad22', 'Kiểm thử xen kẽ import và recall', {
    operationId: itemAd22.operationId,
    source: 'RECALL',
    runId: scanReport.runId,
    scannedCandidates: { expectedInternalId: 'AD22', standardIds: [] },
  });
  assert.equal(retryRelease.status, 'RELEASED');
  assert.equal(retryRelease.operationId, itemAd22.operationId);

  // Repeat the assertion at the end of the original test block:
  await assertSucceeds(updateDoc(doc(dbFor(users.manager), `artifacts/${APP_ID}/requests/pending-manager-request`), {
    status: 'approved',
    approvedAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));
});


test('real concurrent StandardCodeRegistryService transactions (Promise.all) preserve registry invariants under Firestore Rules', async () => {
  const { StandardCodeRegistryService } = await import('../../features/standards/services/standard-code-registry.service');

  const managerDb = dbFor(users.manager);
  const registryService = Object.create(StandardCodeRegistryService.prototype) as any;
  registryService.fb = {
    APP_ID,
    db: managerDb,
    updateMetadata: async () => {},
  };
  registryService.auth = {
    canEditStandards: () => true,
    currentUser: () => ({ uid: users.manager.uid, displayName: users.manager.displayName }),
  };

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const seedTime = Timestamp.fromMillis(1_700_000_050_000);
    await Promise.all([
      setDoc(doc(db, `artifacts/${APP_ID}/config/standard_code_migration`), {
        normalizedInvariantsVerified: true,
        verifiedAt: seedTime,
        schemaVersion: 1,
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/concurrent-std-ad23`), {
        id: 'concurrent-std-ad23',
        name: 'Concurrent Same OpId AD23',
        internal_id: 'AD23',
        initial_amount: 10,
        current_amount: 10,
        unit: 'mg',
        status: 'DELETED',
        _isDeleted: true,
        lifecycle_status: 'ACTIVE',
        internal_id_assignment_sequence: 1,
        lastUpdated: seedTime,
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/standard_code_registry/AD23`), {
        id: 'AD23',
        internal_id: 'AD23',
        status: 'ASSIGNED',
        currentStandardId: 'concurrent-std-ad23',
        assignmentCount: 1,
        lastUpdated: seedTime,
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/concurrent-std-ad24`), {
        id: 'concurrent-std-ad24',
        name: 'Concurrent Different OpId AD24',
        internal_id: 'AD24',
        initial_amount: 10,
        current_amount: 10,
        unit: 'mg',
        status: 'DELETED',
        _isDeleted: true,
        lifecycle_status: 'ACTIVE',
        internal_id_assignment_sequence: 1,
        lastUpdated: seedTime,
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/standard_code_registry/AD24`), {
        id: 'AD24',
        internal_id: 'AD24',
        status: 'ASSIGNED',
        currentStandardId: 'concurrent-std-ad24',
        assignmentCount: 1,
        lastUpdated: seedTime,
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/concurrent-hidden-ad25`), {
        id: 'concurrent-hidden-ad25',
        name: 'Concurrent Release vs Restore AD25',
        internal_id: 'AD25',
        initial_amount: 10,
        current_amount: 10,
        unit: 'mg',
        status: 'DELETED',
        _isDeleted: true,
        lifecycle_status: 'ACTIVE',
        internal_id_assignment_sequence: 1,
        lastUpdated: seedTime,
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/standard_code_registry/AD25`), {
        id: 'AD25',
        internal_id: 'AD25',
        status: 'ASSIGNED',
        currentStandardId: 'concurrent-hidden-ad25',
        assignmentCount: 1,
        lastUpdated: seedTime,
      }),
    ]);
  });

  // 1. Concurrent releaseStandardCode with the SAME operationId via Promise.all
  const [sameOp1, sameOp2] = await Promise.all([
    registryService.releaseStandardCode('concurrent-std-ad23', 'Concurrent same opId', {
      source: 'RECALL',
      operationId: 'concurrent_op_ad23_same',
      scannedCandidates: { expectedInternalId: 'AD23', standardIds: [] },
    }),
    registryService.releaseStandardCode('concurrent-std-ad23', 'Concurrent same opId', {
      source: 'RECALL',
      operationId: 'concurrent_op_ad23_same',
      scannedCandidates: { expectedInternalId: 'AD23', standardIds: [] },
    }),
  ]);
  assert.equal(sameOp1.status, 'RELEASED');
  assert.equal(sameOp2.status, 'RELEASED');
  const regAd23 = await getDoc(doc(managerDb, `artifacts/${APP_ID}/standard_code_registry/AD23`));
  assert.equal(regAd23.data()?.status, 'AVAILABLE');
  assert.equal(regAd23.data()?.currentStandardId ?? null, null);

  // 2. Concurrent releaseStandardCode with DIFFERENT operationIds via Promise.all
  const [diffOp1, diffOp2] = await Promise.all([
    registryService.releaseStandardCode('concurrent-std-ad24', 'Concurrent diff opId A', {
      source: 'RECALL',
      operationId: 'concurrent_op_ad24_a',
      scannedCandidates: { expectedInternalId: 'AD24', standardIds: [] },
    }),
    registryService.releaseStandardCode('concurrent-std-ad24', 'Concurrent diff opId B', {
      source: 'RECALL',
      operationId: 'concurrent_op_ad24_b',
      scannedCandidates: { expectedInternalId: 'AD24', standardIds: [] },
    }),
  ]);
  const statuses24 = [diffOp1.status, diffOp2.status].sort();
  assert.deepEqual(
    statuses24,
    ['ALREADY_RELEASED', 'RELEASED'],
    'exactly one concurrent transaction releases and the other observes ALREADY_RELEASED',
  );
  const [ev24A, ev24B] = await Promise.all([
    getDoc(doc(managerDb, `artifacts/${APP_ID}/standard_code_events/concurrent_op_ad24_a`)),
    getDoc(doc(managerDb, `artifacts/${APP_ID}/standard_code_events/concurrent_op_ad24_b`)),
  ]);
  assert.equal(
    Number(ev24A.exists()) + Number(ev24B.exists()),
    1,
    'must create only a single RELEASED code event across concurrent transactions',
  );

  // 3. Concurrent releaseStandardCode (recall) racing with restoreStandard via Promise.allSettled under normal Firestore Rules
  const [releaseRace, restoreRace] = await Promise.allSettled([
    registryService.releaseStandardCode('concurrent-hidden-ad25', 'Concurrent recall AD25', {
      source: 'RECALL',
      operationId: 'concurrent_op_ad25_recall',
      scannedCandidates: { expectedInternalId: 'AD25', standardIds: [] },
    }),
    registryService.restoreStandard('concurrent-hidden-ad25', 'Concurrent restore AD25'),
  ]);

  assert.equal(restoreRace.status, 'fulfilled', `restoreStandard must succeed in both race orderings: ${restoreRace.status === 'rejected' ? String(restoreRace.reason?.message || restoreRace.reason) : ''}`);
  if (releaseRace.status === 'rejected') {
    assert.match(
      String(releaseRace.reason?.message || releaseRace.reason),
      /đã thay đổi trạng thái ẩn sau lần quét/,
    );
  }

  const [stdAd25Snap, regAd25Snap] = await Promise.all([
    getDoc(doc(managerDb, `artifacts/${APP_ID}/reference_standards/concurrent-hidden-ad25`)),
    getDoc(doc(managerDb, `artifacts/${APP_ID}/standard_code_registry/AD25`)),
  ]);
  assert.equal(Boolean(stdAd25Snap.data()?._isDeleted), false);
  assert.equal(stdAd25Snap.data()?.lifecycle_status, 'ACTIVE');
  assert.equal(regAd25Snap.data()?.status, 'ASSIGNED');
  assert.equal(regAd25Snap.data()?.currentStandardId, 'concurrent-hidden-ad25');
});

test('release and restore preserve ownership in both deterministic commit orders', async () => {
  const db = dbFor(users.manager);
  const service = Object.assign(Object.create(StandardCodeRegistryService.prototype), {
    fb: { db, APP_ID },
    auth: { canEditStandards: () => true, currentUser: () => users.manager },
  }) as StandardCodeRegistryService;
  for (const [code, releaseFirst] of [['AD26', true], ['AD27', false]] as const) {
    const id = `ordered-${code}`;
    await env.withSecurityRulesDisabled(async context => {
      const seed = context.firestore();
      await setDoc(doc(seed, `artifacts/${APP_ID}/reference_standards/${id}`), {
        id, name: id, internal_id: code, status: 'DELETED', _isDeleted: true,
        lifecycle_status: 'ACTIVE', initial_amount: 10, current_amount: 10,
        unit: 'mg', internal_id_assignment_sequence: 1, lastUpdated: Timestamp.now(),
      });
      await setDoc(doc(seed, `artifacts/${APP_ID}/standard_code_registry/${code}`), {
        id: code, internal_id: code, status: 'ASSIGNED', currentStandardId: id,
        assignmentCount: 1, lastUpdated: Timestamp.now(),
      });
    });
    const release = () => service.releaseStandardCode(id, 'Ordered recall', {
      source: 'RECALL', operationId: `ordered-release-${code}`,
      scannedCandidates: { expectedInternalId: code, standardIds: [] },
    });
    if (releaseFirst) {
      assert.equal((await release()).status, 'RELEASED');
      await service.restoreStandard(id, `ordered-restore-${code}`);
    } else {
      await service.restoreStandard(id, `ordered-restore-${code}`);
      await assert.rejects(release, /đã thay đổi trạng thái ẩn/);
    }
    const standard = (await getDoc(doc(db, `artifacts/${APP_ID}/reference_standards/${id}`))).data()!;
    const registry = (await getDoc(doc(db, `artifacts/${APP_ID}/standard_code_registry/${code}`))).data()!;
    assert.equal(standard.lifecycle_status, 'ACTIVE');
    assert.equal(standard._isDeleted ?? false, false);
    assert.equal(registry.currentStandardId, id);
    assert.equal(registry.status, 'ASSIGNED');
    assert.equal(registry.assignmentCount, releaseFirst ? 2 : 1);
  }
});

test('a release committed between the reads of a restore is retried, while a real registry mismatch is still refused', async () => {
  const db = dbFor(users.manager);
  const serviceFor = (overrides: object = {}) => Object.assign(Object.create(StandardCodeRegistryService.prototype), {
    fb: { db, APP_ID },
    auth: { canEditStandards: () => true, currentUser: () => users.manager },
  }, overrides) as StandardCodeRegistryService;
  const seedHidden = (id: string, code: string, registry: object) => env.withSecurityRulesDisabled(async context => {
    const seed = context.firestore();
    await setDoc(doc(seed, `artifacts/${APP_ID}/reference_standards/${id}`), {
      id, name: id, internal_id: code, status: 'DELETED', _isDeleted: true,
      lifecycle_status: 'ACTIVE', initial_amount: 10, current_amount: 10,
      unit: 'mg', internal_id_assignment_sequence: 1, lastUpdated: Timestamp.now(),
    });
    await setDoc(doc(seed, `artifacts/${APP_ID}/standard_code_registry/${code}`), {
      id: code, internal_id: code, assignmentCount: 1, lastUpdated: Timestamp.now(), ...registry,
    });
  });

  await seedHidden('torn-ad28', 'AD28', { status: 'ASSIGNED', currentStandardId: 'torn-ad28' });
  const registryPath = `artifacts/${APP_ID}/standard_code_registry/AD28`;
  let attempts = 0;
  const torn = serviceFor({
    runInTransaction: (update: (transaction: Transaction) => Promise<unknown>) => runTransaction(db, transaction => {
      attempts++;
      return update(new Proxy(transaction, {
        get(target, key) {
          if (key === 'get') return async (ref: DocumentReference) => {
            if (attempts === 1 && ref.path === registryPath) {
              await serviceFor().releaseStandardCode('torn-ad28', 'Release between reads', {
                source: 'RECALL', operationId: 'torn-release-ad28',
                scannedCandidates: { expectedInternalId: 'AD28', standardIds: [] },
              });
            }
            return target.get(ref);
          };
          const value = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      }));
    }),
  });
  await torn.restoreStandard('torn-ad28', 'torn-restore-ad28');
  assert.equal(attempts, 2);
  const standard = (await getDoc(doc(db, `artifacts/${APP_ID}/reference_standards/torn-ad28`))).data()!;
  const registry = (await getDoc(doc(db, registryPath))).data()!;
  assert.equal(standard.lifecycle_status, 'ACTIVE');
  assert.equal(standard._isDeleted ?? false, false);
  assert.deepEqual([registry.status, registry.currentStandardId, registry.assignmentCount], ['ASSIGNED', 'torn-ad28', 2]);

  await seedHidden('mismatch-ad29', 'AD29', { status: 'AVAILABLE', currentStandardId: null });
  await assert.rejects(serviceFor().restoreStandard('mismatch-ad29', 'mismatch-restore-ad29'), /cần đối soát/);
  assert.equal((await getDoc(doc(db, `artifacts/${APP_ID}/reference_standards/mismatch-ad29`))).data()?.['_isDeleted'], true);
});

test('real normalization scan/apply issues and revokes certificates, and event queries return the newest window', async () => {
  const appId = 'normalization-certification-test';
  const db = dbFor(users.manager);
  const auth = { canEditStandards: () => true, currentUser: () => users.manager };
  const sync = Object.assign(Object.create(StandardInternalIdSyncService.prototype), {
    fb: { db, APP_ID: appId }, auth, NESTED_LOG_READ_CONCURRENCY: 8,
    MAX_APPLY_CHANGES: 249, MAX_RULE_ACCESS_COST: 6, PRE_APPLY_SCAN_TIMEOUT_MS: 120000,
  }) as StandardInternalIdSyncService;
  await env.withSecurityRulesDisabled(async context => {
    const seed = context.firestore();
    await setDoc(doc(seed, `artifacts/${appId}/users/${users.manager.uid}`), users.manager);
    await setDoc(doc(seed, `artifacts/${appId}/reference_standards/cert-standard`), {
      id: 'cert-standard', name: 'Certificate test', internal_id: 'AA01', status: 'AVAILABLE',
      lifecycle_status: 'ACTIVE', current_amount: 10, lastUpdated: Timestamp.now(),
    });
  });
  const before = await sync.scan();
  const configRef = doc(db, `artifacts/${appId}/config/standard_code_migration`);
  assert.equal((await getDoc(configRef)).data()?.normalizedInvariantsVerified, false);
  assert.ok(before.safeChanges.length > 0);
  await sync.apply(before);
  assert.equal((await getDoc(configRef)).data()?.normalizedInvariantsVerified, true);
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), `artifacts/${appId}/reference_standards/cert-standard`), { internal_id: ' aa01 ' });
    await Promise.all(Array.from({ length: 105 }, (_, i) => setDoc(
      doc(context.firestore(), `artifacts/${appId}/standard_code_events/event-${String(104 - i).padStart(3, '0')}`),
      { internalId: 'AA01', createdAt: Timestamp.fromMillis(1700000000000 + i), type: 'RELEASED' },
    )));
  });
  await sync.scan();
  assert.equal((await getDoc(configRef)).data()?.normalizedInvariantsVerified, false);
  const registry = Object.assign(Object.create(StandardCodeRegistryService.prototype), {
    fb: { db, APP_ID: appId }, auth,
  }) as StandardCodeRegistryService;
  const events = await registry.listCodeEvents({ internalId: 'AA01', limitCount: 100 });
  assert.equal(events.length, 100);
  assert.equal(events[0].createdAt.toMillis(), 1700000000104);
  assert.equal(events[99].createdAt.toMillis(), 1700000000005);
});


test('publication commits results and immutable history atomically and rolls back duplicate versions', async () => {
  const db = dbFor(users.batchA);
  const requestId = 'atomic-publication';
  const requestRef = doc(db, `artifacts/${APP_ID}/requests/${requestId}`);
  const detailRef = doc(db, `artifacts/${APP_ID}/results_details/${requestId}`);
  const historyRef = doc(db, `artifacts/${APP_ID}/requests/${requestId}/history/v1_ALL_M01`);
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), requestRef.path), {
      sopId: 'SOP-03', sopName: 'SOP-03', status: 'draft', sampleList: ['M01'],
      lastUpdated: Timestamp.now()
    });
  });
  const service = Object.assign(Object.create(ResultService.prototype), {
    fb: { db, APP_ID },
    auth: {
      isManager: () => false, canRunBatch: () => true, canApprove: () => false,
      userPermissions: () => ['batch_run'], currentUser: () => users.batchA
    },
    toast: { show: () => undefined },
    dailyChecklistMaterializer: { materializeEntryGroupsBestEffort: async () => undefined }
  }) as ResultService;
  const revision = async () => publicationRevision((await getDoc(requestRef)).data(), (await getDoc(detailRef)).data());
  const jobRef = doc(db, requestRef.path, 'publication_jobs', 'active');
  const reserve = async (version: number) => {
    const job = {
      requestId: `pdf:v3:atomic-publication:v${version}:test`, batchRequestId: requestId,
      ownerUid: users.batchA.uid, sourceDigest: 'a'.repeat(64), sourceSopId: 'SOP-03',
      payloadJson: '{}', page1Json: '{}', prefix: 'ALL', includedSamples: ['M01'],
      reportId: 'ALL_M01', version, state: 'pending' as const,
    };
    await assertSucceeds(setDoc(jobRef, { ...job, createdAt: serverTimestamp() }));
    const createdAt = (await getDoc(jobRef)).data()?.createdAt as Timestamp;
    return { ...job, createdAt };
  };
  const job = await reserve(1);
  assert.equal(await service.saveDraft(requestId, { resultData: { M01: { value: 'unexpected edit' } } }), false);
  assert.equal((await getDoc(detailRef)).exists(), false);
  const reportFields = {
    reportId: job.reportId, prefix: 'ALL', includedSamples: ['M01'],
    gasRequestId: job.requestId, docId: 'testDocument123', pdfId: 'testPdfFile123',
    docsUrl: 'https://docs.google.com/document/d/testDocument123/preview',
    pdfUrl: 'https://drive.google.com/file/d/testPdfFile123/view',
  };
  const reports = { [job.reportId]: { ...reportFields, version: 1, pdfFileName: 'report.pdf', status: 'completed' } };
  await assertFails(updateDoc(jobRef, { state: 'committed' }));
  await assertFails(updateDoc(doc(dbFor(users.batchB), jobRef.path), { state: 'committed' }));
  await assertFails(updateDoc(jobRef, { state: 'abandoned', abandonedBy: users.batchA.uid, abandonedAt: serverTimestamp() }));
  let committedRevision: string | undefined;
  const history = {
    id: 'v1_ALL_M01',
    job,
    expectedRevision: await revision(),
    onCommitted: (value: string) => { committedRevision = value; },
    data: { ...reportFields, version: 1, publishedAt: new Date().toISOString(),
      publishedBy: users.batchA.displayName, status: 'published',
      resultDataBackup: { M01: { value: '1' } }, publishedValues: '{"schema":"trifluralin-gcms-v1"}' }
  };
  await assertFails(setDoc(historyRef, history.data));
  assert.equal(await service.saveDraft(requestId, {
    status: 'completed', version: 1, reports, resultData: { M01: { value: '1' } }
  }, false, true, 'published', 'publish', history), true);
  assert.equal((await getDoc(requestRef)).data()?.status, 'completed');
  assert.equal((await getDoc(jobRef)).data()?.state, 'committed');
  assert.equal(committedRevision, await revision());
  assert.deepEqual((await getDoc(detailRef)).data()?.resultData, history.data.resultDataBackup);
  assert.deepEqual((await getDoc(historyRef)).data()?.resultDataBackup, history.data.resultDataBackup);
  assert.equal((await getDoc(historyRef)).data()?.publishedValues, history.data.publishedValues);
  await assertFails(updateDoc(historyRef, { publishedValues: 'changed' }));

  await updateDoc(requestRef, {
    status: 'draft', resultStatusReason: 'manual_edit', lastUpdated: serverTimestamp()
  });
  const before = (await getDoc(requestRef)).data();
  assert.equal(await service.saveDraft(requestId, {
    status: 'completed', version: 2, resultData: { M01: { value: '999' } }
  }, false, true, 'published', 'publish', { ...history, expectedRevision: await revision() }), false);
  assert.deepEqual((await getDoc(requestRef)).data(), before);
  assert.deepEqual((await getDoc(detailRef)).data()?.resultData, history.data.resultDataBackup);
  assert.deepEqual((await getDoc(historyRef)).data()?.resultDataBackup, history.data.resultDataBackup);

  // A different publication from the old server revision must fail even when its history ID is unused.
  const stale = { ...history, id: 'v2' };
  assert.equal(await service.saveDraft(requestId, {
    status: 'completed', version: 2, resultData: { M01: { value: '999' } }
  }, false, true, 'published', 'publish', stale), false);
  assert.equal((await getDoc(doc(db, requestRef.path, 'history', 'v2'))).exists(), false);
  assert.deepEqual((await getDoc(detailRef)).data()?.resultData, history.data.resultDataBackup);

  // Two concurrent retries of one reserved job cannot both commit.
  const secondJob = await reserve(2);
  const secondFields = { ...reportFields, gasRequestId: secondJob.requestId };
  const baseline = await revision();
  const outcomes = await Promise.all(['2', '3'].map(value => service.saveDraft(requestId, {
    status: 'draft', version: 2, reports: { [job.reportId]: { ...reports[job.reportId], ...secondFields, version: 2 } },
    resultData: { M01: { value } }
  }, false, true, 'publish_partial', 'publish', {
    id: 'v2', job: secondJob,
    expectedRevision: baseline,
    data: { ...history.data, ...secondFields, version: 2, resultDataBackup: { M01: { value } } }
  })));
  assert.equal(outcomes.filter(Boolean).length, 1);
  const winner = outcomes[0] ? 2 : 3;
  assert.deepEqual((await getDoc(detailRef)).data()?.resultData, { M01: { value: String(winner) } });
  assert.deepEqual((await getDoc(doc(db, requestRef.path, 'history', 'v2'))).data()?.resultDataBackup,
    { M01: { value: String(winner) } });
  assert.equal((await getDoc(jobRef)).data()?.state, 'committed');
  assert.equal((await getDoc(jobRef)).data()?.historyId, 'v2');
});

test('expired publication is archived atomically and only an authorized owner or manager can abandon it', async () => {
  const requestId = 'expired-publication';
  const requestPath = `artifacts/${APP_ID}/requests/${requestId}`;
  const activePath = `${requestPath}/publication_jobs/active`;
  const job = {
    requestId: 'pdf:v3:expired-publication:v1:test', batchRequestId: requestId,
    ownerUid: users.batchA.uid, sourceDigest: 'a'.repeat(64), sourceSopId: 'SOP-01',
    payloadJson: '{}', page1Json: '{}', prefix: 'ALL', includedSamples: ['M01'],
    reportId: 'ALL_1', version: 1, state: 'pending', createdAt: Timestamp.fromMillis(Date.now() - 25 * 3600_000),
  };
  const archivePath = `${requestPath}/publication_jobs/${job.requestId}`;
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, requestPath), { sopId: 'SOP-01', status: 'draft', sampleList: ['M01'] });
    await setDoc(doc(db, activePath), job);
  });
  const abandon = async (user: TestUser) => {
    const db = dbFor(user);
    const batch = writeBatch(db);
    const fields = { state: 'abandoned', abandonedAt: serverTimestamp(), abandonedBy: user.uid };
    batch.update(doc(db, activePath), fields);
    batch.set(doc(db, archivePath), { ...job, ...fields });
    return batch.commit();
  };
  const db = dbFor(users.batchA);
  await assertFails(updateDoc(doc(db, activePath), { state: 'abandoned', abandonedAt: serverTimestamp(), abandonedBy: users.batchA.uid }));
  await assertFails(abandon(users.batchB));
  await assertSucceeds(abandon(users.manager));
  const archived = (await getDoc(doc(db, archivePath))).data();
  assert.equal(archived?.state, 'abandoned');
  assert.equal(archived?.abandonedBy, users.manager.uid);
  assert.equal(archived?.requestId, job.requestId);
  assert.deepEqual((await getDoc(doc(db, activePath))).data(), archived);
  await assertFails(deleteDoc(doc(db, archivePath)));
  await assertFails(updateDoc(doc(db, archivePath), { payloadJson: 'tampered' }));
});

test('results integrity: privilege separation blocks worksheet bypass, enforces lock/completed on results_details, and keeps history immutable', async () => {
  const sopApproveOnly = {
    uid: 'sop-approve-only',
    email: 'sop-approve-only@example.test',
    displayName: 'SOP Approver Only',
    role: 'staff',
    roleId: 'role_custom_sop_approve_only',
    permissions: [],
    customPermissions: ['sop_approve']
  } as const;

  const sopApproveDb = env.authenticatedContext(sopApproveOnly.uid, { email: sopApproveOnly.email }).firestore();
  const batchADb = dbFor(users.batchA);
  const batchBDb = dbFor(users.batchB);
  const managerDb = dbFor(users.manager);
  const approverDb = dbFor(users.approver);

  const reqApprovedId = 'sec-req-approved';
  const reqLockedId = 'sec-req-locked';
  const reqExpiredLockId = 'sec-req-expired-lock';
  const reqCompletedId = 'sec-req-completed';

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const now = Timestamp.now();
    const expired = Timestamp.fromMillis(Date.now() - 5 * 60 * 1000);
    await Promise.all([
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_custom_sop_approve_only`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/users/${sopApproveOnly.uid}`), {
        email: sopApproveOnly.email,
        displayName: sopApproveOnly.displayName,
        role: sopApproveOnly.role,
        roleId: sopApproveOnly.roleId,
        permissions: [...sopApproveOnly.permissions],
        customPermissions: [...sopApproveOnly.customPermissions]
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/requests/${reqApprovedId}`), {
        sopId: 'SOP-01',
        sopName: 'SOP-01',
        status: 'pending',
        items: [],
        inputs: { n_sample: 2 },
        timestamp: now,
        lastUpdated: now
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/requests/${reqLockedId}`), {
        sopId: 'SOP-01',
        sopName: 'SOP-01',
        status: 'draft',
        items: [],
        lockedBy: users.batchA.email,
        lockedByName: users.batchA.displayName,
        lockedAt: now,
        lastActiveAt: now,
        lastUpdated: now
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/results_details/${reqLockedId}`), {
        requestId: reqLockedId,
        sopId: 'SOP-01',
        resultData: { M01: { val: '1.2' } }
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/requests/${reqExpiredLockId}`), {
        sopId: 'SOP-01',
        sopName: 'SOP-01',
        status: 'draft',
        items: [],
        lockedBy: users.batchA.email,
        lockedByName: users.batchA.displayName,
        lockedAt: expired,
        lastActiveAt: expired,
        lastUpdated: expired
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/requests/${reqCompletedId}`), {
        sopId: 'SOP-01',
        sopName: 'SOP-01',
        status: 'completed',
        items: [],
        analysisResultSummary: { version: 1, pdfUrl: 'https://example.test/v1.pdf' },
        lastUpdated: now
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/results_details/${reqCompletedId}`), {
        requestId: reqCompletedId,
        sopId: 'SOP-01',
        resultData: { M01: { val: '5.0' } }
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/requests/${reqCompletedId}/history/v1`), {
        version: 1,
        pdfUrl: 'https://example.test/v1.pdf',
        publishedAt: '2026-11-16T08:00:00.000Z',
        publishedBy: users.batchA.displayName,
        page1DataBackup: {},
        resultDataBackup: { M01: { val: '5.0' } },
        status: 'published'
      }),
    ]);
  });

  // 1. P1 Separation: sop_approve-only CAN approve & edit pre-entry worksheet parameters,
  //    but CANNOT steal locks, alter results, or change completed status.
  await assertSucceeds(updateDoc(doc(sopApproveDb, `artifacts/${APP_ID}/requests/${reqApprovedId}`), {
    status: 'approved',
    approvedAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(doc(sopApproveDb, `artifacts/${APP_ID}/requests/${reqApprovedId}`), {
    inputs: { n_sample: 3 },
    lastUpdated: serverTimestamp()
  }));
  await assertFails(setDoc(doc(sopApproveDb, `artifacts/${APP_ID}/results_details/${reqApprovedId}`), {
    requestId: reqApprovedId, resultData: { M01: { val: '999' } }
  }));
  await assertFails(setDoc(doc(sopApproveDb, `artifacts/${APP_ID}/requests/${reqApprovedId}/history/forged`), {
    version: 1, publishedAt: new Date().toISOString(),
    publishedBy: sopApproveOnly.displayName, status: 'published'
  }));
  await assertFails(updateDoc(doc(sopApproveDb, `artifacts/${APP_ID}/requests/${reqApprovedId}`), {
    lockedBy: sopApproveOnly.email,
    lockedByName: sopApproveOnly.displayName,
    lockedAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(sopApproveDb, `artifacts/${APP_ID}/requests/${reqCompletedId}`), {
    status: 'pending',
    lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(managerDb, `artifacts/${APP_ID}/requests/${reqCompletedId}`), {
    status: 'pending',
    lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(managerDb, `artifacts/${APP_ID}/requests/${reqCompletedId}`), {
    analysisResultSummary: { version: 99, pdfUrl: 'https://example.test/tampered.pdf' },
    lastUpdated: serverTimestamp()
  }));

  // 2. P1 Active Lock protection: batchB, approver, and manager CANNOT silently overwrite batchA's active lock
  await assertFails(updateDoc(doc(batchBDb, `artifacts/${APP_ID}/requests/${reqLockedId}`), {
    lockedBy: users.batchB.email,
    lockedByName: users.batchB.displayName,
    lockedAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(managerDb, `artifacts/${APP_ID}/requests/${reqLockedId}`), {
    lockedBy: users.manager.email,
    lockedByName: users.manager.displayName,
    lockedAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(batchBDb, `artifacts/${APP_ID}/requests/${reqLockedId}`), {
    lastActiveAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(batchBDb, `artifacts/${APP_ID}/requests/${reqLockedId}`), {
    lockedBy: deleteField(),
    lockedByName: deleteField(),
    lockedAt: deleteField(),
    lastActiveAt: deleteField(),
    lastUpdated: serverTimestamp()
  }));
  // Stale (>3m) expired lock CAN be acquired normally by batchB
  await assertSucceeds(updateDoc(doc(batchBDb, `artifacts/${APP_ID}/requests/${reqExpiredLockId}`), {
    lockedBy: users.batchB.email,
    lockedByName: users.batchB.displayName,
    lockedAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  }));

  // 3. P1 results_details protection: locked by other, completed without unlock, or standalone writes FAIL
  await assertFails(setDoc(doc(batchBDb, `artifacts/${APP_ID}/results_details/${reqLockedId}`), {
    requestId: reqLockedId,
    sopId: 'SOP-01',
    resultData: { M01: { val: '999' } }
  }));
  await assertFails(setDoc(doc(approverDb, `artifacts/${APP_ID}/results_details/${reqLockedId}`), {
    requestId: reqLockedId,
    sopId: 'SOP-01',
    resultData: { M01: { val: '999' } }
  }));
  await assertFails(setDoc(doc(batchADb, `artifacts/${APP_ID}/results_details/${reqCompletedId}`), {
    requestId: reqCompletedId,
    sopId: 'SOP-01',
    resultData: { M01: { val: '999' } }
  }));
  const bypassCompletedBatch = writeBatch(managerDb);
  bypassCompletedBatch.update(doc(managerDb, `artifacts/${APP_ID}/requests/${reqCompletedId}`), {
    analysisResultSummary: { version: 2, pdfUrl: 'https://example.test/v2.pdf' },
    lastUpdated: serverTimestamp()
  });
  bypassCompletedBatch.set(doc(managerDb, `artifacts/${APP_ID}/results_details/${reqCompletedId}`), {
    requestId: reqCompletedId,
    sopId: 'SOP-01',
    resultData: { M01: { val: '999' } }
  });
  await assertFails(bypassCompletedBatch.commit());

  // Proper atomic unlock (completed -> draft) alongside results_details succeeds for authorized user
  const unlockBatch = writeBatch(batchADb);
  unlockBatch.update(doc(batchADb, `artifacts/${APP_ID}/requests/${reqCompletedId}`), {
    status: 'draft',
    resultStatusReason: 'manual_edit',
    manualEditStartedAt: serverTimestamp(),
    lastUpdated: serverTimestamp()
  });
  unlockBatch.set(doc(batchADb, `artifacts/${APP_ID}/results_details/${reqCompletedId}`), {
    requestId: reqCompletedId,
    sopId: 'SOP-01',
    resultData: { M01: { val: '5.5' } }
  });
  await assertSucceeds(unlockBatch.commit());

  // 4. P1 History append-only immutability & lock protection
  await assertFails(setDoc(doc(batchBDb, `artifacts/${APP_ID}/requests/${reqLockedId}/history/v1`), {
    version: 1,
    pdfUrl: 'https://example.test/hijack.pdf',
    publishedAt: '2026-11-16T08:10:00.000Z',
    publishedBy: users.batchB.displayName,
    status: 'published'
  }));
  await assertSucceeds(setDoc(doc(batchADb, `artifacts/${APP_ID}/requests/${reqCompletedId}/history/v2`), {
    version: 2,
    pdfUrl: 'https://example.test/v2.pdf',
    publishedAt: '2026-11-16T08:15:00.000Z',
    publishedBy: users.batchA.displayName,
    page1DataBackup: {},
    resultDataBackup: { M01: { val: '5.5' } },
    status: 'published'
  }));
  await assertFails(updateDoc(doc(batchADb, `artifacts/${APP_ID}/requests/${reqCompletedId}/history/v1`), {
    status: 'archived'
  }));
  await assertFails(updateDoc(doc(managerDb, `artifacts/${APP_ID}/requests/${reqCompletedId}/history/v1`), {
    pdfUrl: 'https://example.test/forged.pdf'
  }));
  await assertFails(deleteDoc(doc(batchADb, `artifacts/${APP_ID}/requests/${reqCompletedId}/history/v1`)));
  await assertFails(deleteDoc(doc(managerDb, `artifacts/${APP_ID}/requests/${reqCompletedId}/history/v1`)));
  const originalHistory = (await getDoc(doc(batchADb, `artifacts/${APP_ID}/requests/${reqCompletedId}/history/v1`))).data();
  assert.equal(originalHistory?.['version'], 1);
  assert.equal(originalHistory?.['pdfUrl'], 'https://example.test/v1.pdf');
  assert.deepEqual(originalHistory?.['resultDataBackup'], { M01: { val: '5.0' } });

  // A result_view-only account must use the restricted API, not raw collections.
  const explorerUid = 'result-explorer-only';
  const explorerEmail = 'result-explorer-only@example.test';
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_custom_result_explorer_only`), { permissions: [] });
    await setDoc(doc(db, `artifacts/${APP_ID}/users/${explorerUid}`), {
      email: explorerEmail, displayName: 'Explorer Only', role: 'staff', roleId: 'role_custom_result_explorer_only',
      permissions: [], customPermissions: ['result_view']
    });
  });
  const explorerDb = env.authenticatedContext(explorerUid, { email: explorerEmail }).firestore();
  for (const path of [
    `artifacts/${APP_ID}/requests/${reqCompletedId}`,
    `artifacts/${APP_ID}/results_details/${reqCompletedId}`,
    `artifacts/${APP_ID}/requests/${reqCompletedId}/history/v1`,
  ]) {
    await assertFails(getDoc(doc(explorerDb, path)));
    await assertFails(updateDoc(doc(explorerDb, path), { status: 'tampered' }));
  }

  // 5. P1 ResultService real transaction acquire/takeover/heartbeat/release with two competing accounts
  const makeResultService = (user: TestUser, db: any) => Object.assign(Object.create(ResultService.prototype), {
    fb: { db, APP_ID },
    auth: {
      isManager: () => user.role === 'manager',
      canRunBatch: () => user.role === 'manager' || ['role_lab_technician', 'role_qc_lead'].includes(user.roleId),
      canApprove: () => user.role === 'manager' || user.roleId === 'role_qc_lead',
      userPermissions: () => [...user.permissions, ...user.customPermissions],
      currentUser: () => user
    }
  }) as ResultService;

  const svcA = makeResultService(users.batchA, batchADb);
  const svcB = makeResultService(users.batchB, batchBDb);
  const raceId = 'sec-req-lock-race';
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/requests/${raceId}`), {
      sopId: 'SOP-01',
      sopName: 'SOP-01',
      status: 'draft',
      items: [],
      lastUpdated: Timestamp.now()
    });
  });

  // Only one concurrent caller acquires the unlocked run; the other observes conflict/locked_by_others
  const [raceA, raceB] = await Promise.all([
    svcA.acquireLock(raceId, users.batchA.email, users.batchA.displayName, { mode: 'acquire' }),
    svcB.acquireLock(raceId, users.batchB.email, users.batchB.displayName, { mode: 'acquire' })
  ]);
  const winners = [raceA, raceB].filter(r => r.acquired);
  const losers = [raceA, raceB].filter(r => !r.acquired);
  assert.equal(winners.length, 1);
  assert.equal(losers.length, 1);

  const raceSnap1 = (await getDoc(doc(batchADb, `artifacts/${APP_ID}/requests/${raceId}`))).data()!;
  const winnerUser = raceSnap1['lockedBy'] === users.batchA.email ? users.batchA : users.batchB;
  const loserUser = winnerUser === users.batchA ? users.batchB : users.batchA;
  const winnerSvc = winnerUser === users.batchA ? svcA : svcB;
  const loserSvc = winnerUser === users.batchA ? svcB : svcA;

  // Non-owner heartbeat & release MUST return false without touching lock
  assert.equal(await loserSvc.updateHeartbeat(raceId), false);
  assert.equal(await loserSvc.releaseLock(raceId), false);
  assert.equal((await getDoc(doc(batchADb, `artifacts/${APP_ID}/requests/${raceId}`))).data()?.['lockedBy'], winnerUser.email);

  // Stale expectedLockerEmail takeover returns false without overwriting active lock
  assert.deepEqual(
    await loserSvc.acquireLock(raceId, loserUser.email, loserUser.displayName, {
      mode: 'takeover',
      expectedLockerEmail: 'wrong-user@example.test'
    }),
    { acquired: false, reason: 'conflict', lockedByName: winnerUser.displayName }
  );

  // Controlled takeover with matching expectedLockerEmail succeeds cleanly and records audit fields
  assert.deepEqual(
    await loserSvc.acquireLock(raceId, loserUser.email, loserUser.displayName, {
      mode: 'takeover',
      expectedLockerEmail: winnerUser.email
    }),
    { acquired: true }
  );
  const takenSnap = (await getDoc(doc(batchBDb, `artifacts/${APP_ID}/requests/${raceId}`))).data()!;
  assert.equal(takenSnap['lockedBy'], loserUser.email);
  assert.equal(takenSnap['lockTakeoverFrom'], winnerUser.email);
  assert.equal(takenSnap['lockTakeoverByUid'], loserUser.uid);

  // Previous owner heartbeat & release return false; current lock owner (loserSvc) succeeds
  assert.equal(await winnerSvc.updateHeartbeat(raceId), false);
  assert.equal(await loserSvc.updateHeartbeat(raceId), true);
  assert.equal(await loserSvc.releaseLock(raceId), true);
  assert.equal((await getDoc(doc(batchBDb, `artifacts/${APP_ID}/requests/${raceId}`))).data()?.['lockedBy'], undefined);

  // Display names are not unique identities: two accounts sharing a name can
  // still transfer ownership, while email/UID and server audit time change.
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), `artifacts/${APP_ID}/users/${users.batchB.uid}`), {
      displayName: users.batchA.displayName
    });
  });
  assert.equal((await svcA.acquireLock(raceId, users.batchA.email, users.batchA.displayName)).acquired, true);
  assert.equal((await svcB.acquireLock(raceId, users.batchB.email, users.batchA.displayName, {
    mode: 'takeover', expectedLockerEmail: users.batchA.email
  })).acquired, true);
  assert.equal(await svcB.releaseLock(raceId), true);
});

test('pending and unapproved users cannot read other user profiles while approved directory readers can, and anonymized profiles block self-updates', async () => {
  const orphanDb = env.authenticatedContext('orphan-auth-uid', { email: 'orphan@example.test' }).firestore();
  const pendingDb = dbFor(users.pending);
  const viewerDb = dbFor(users.viewer);
  const staffDb = dbFor(users.staffDefault);

  // Pending and unprovisioned accounts can only check their own profile document.
  await assertSucceeds(getDoc(doc(pendingDb, `artifacts/${APP_ID}/users/${users.pending.uid}`)));
  await assertSucceeds(getDoc(doc(orphanDb, `artifacts/${APP_ID}/users/orphan-auth-uid`)));

  // Pending and unprovisioned accounts must not read other users or enumerate the directory.
  await assertFails(getDoc(doc(pendingDb, `artifacts/${APP_ID}/users/${users.staffDefault.uid}`)));
  await assertFails(getDocs(collection(pendingDb, `artifacts/${APP_ID}/users`)));
  await assertFails(getDoc(doc(orphanDb, `artifacts/${APP_ID}/users/${users.staffDefault.uid}`)));
  await assertFails(getDocs(collection(orphanDb, `artifacts/${APP_ID}/users`)));

  // Approved accounts (viewer, staff, manager) retain directory read access.
  await assertSucceeds(getDoc(doc(viewerDb, `artifacts/${APP_ID}/users/${users.staffDefault.uid}`)));
  await assertSucceeds(getDocs(collection(staffDb, `artifacts/${APP_ID}/users`)));

  // An anonymized profile cannot be mutated by client self-update even if a cached token exists.
  const anonUid = 'anonymized-user-1';
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/users/${anonUid}`), {
      email: `deleted_${anonUid}@anonymized.lims`,
      displayName: 'Anonymized User',
      role: 'pending',
      accountAnonymizedAt: '2026-12-08T00:00:00.000Z',
    });
  });
  const anonDb = env.authenticatedContext(anonUid, { email: `deleted_${anonUid}@anonymized.lims` }).firestore();
  await assertFails(getDocs(collection(anonDb, `artifacts/${APP_ID}/users`)));
  await assertFails(getDoc(doc(anonDb, `artifacts/${APP_ID}/reference_standards/std-requester`)));
  await assertFails(updateDoc(doc(anonDb, `artifacts/${APP_ID}/users/${anonUid}`), {
    photoURL: 'https://example.test/restored.png',
  }));
});

test('shared laboratory data is closed to pending, unprovisioned and anonymized accounts but stays open to approved ones', async () => {
  const sharedPaths = [
    'sample_description_master/item', 'system_updates/item', 'duty_staff/item', 'duty_schedules/2026-12-30',
    'duty_ai_profiles/item/reviews/item', 'target_groups/item', 'master_targets/item', 'master_analytes/item',
    'matrix_types/item', 'master_devices/item'
  ];
  const checklistPath = 'daily_checklists/2026-12-30';
  // The app reads these before an account is approved.
  const startupPaths = ['config/system', 'config/_metadata', 'system/metadata', 'roles_config/role_staff_default'];
  const anonUid = 'anonymized-shared-reader';
  const batchOnly = { uid: 'batch-only', role: 'staff', roleId: 'role_batch_only' };
  const approveOnly = { uid: 'approve-only', role: 'staff', roleId: 'role_approve_only' };
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([...sharedPaths, checklistPath, ...startupPaths].map(path =>
      setDoc(doc(db, `artifacts/${APP_ID}/${path}`), { name: 'seed', permissions: ['standard_view'] })));
    await setDoc(doc(db, `artifacts/${APP_ID}/users/${anonUid}`), {
      role: 'staff', roleId: 'role_lab_technician', accountAnonymizedAt: '2026-12-08T00:00:00.000Z'
    });
    await setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_batch_only`), { permissions: ['batch_run'] });
    await setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_approve_only`), { permissions: ['sop_approve'] });
    await setDoc(doc(db, `artifacts/${APP_ID}/users/${batchOnly.uid}`), batchOnly);
    await setDoc(doc(db, `artifacts/${APP_ID}/users/${approveOnly.uid}`), approveOnly);
  });
  const read = (db: ReturnType<typeof dbFor>, path: string) => getDoc(doc(db, `artifacts/${APP_ID}/${path}`));
  const list = (db: ReturnType<typeof dbFor>, path: string) =>
    getDocs(collection(db, `artifacts/${APP_ID}/${path.slice(0, path.lastIndexOf('/'))}`));

  const orphanDb = env.authenticatedContext('orphan-shared-reader').firestore();
  const pendingDb = dbFor(users.pending);
  const anonDb = env.authenticatedContext(anonUid).firestore();
  for (const db of [pendingDb, orphanDb, anonDb]) {
    for (const path of [...sharedPaths, checklistPath]) {
      await assertFails(read(db, path));
      await assertFails(list(db, path));
    }
  }
  for (const db of [pendingDb, orphanDb]) {
    for (const path of startupPaths) await assertSucceeds(read(db, path));
  }

  for (const user of [users.viewer, users.standardViewer, users.batchA, users.manager]) {
    for (const path of sharedPaths) {
      await assertSucceeds(read(dbFor(user), path));
      await assertSucceeds(list(dbFor(user), path));
    }
  }

  // The checklist follows its screen and the batch/approval transactions, not mere approval of the account.
  for (const user of [users.batchA, users.approver, users.manager]) await assertSucceeds(read(dbFor(user), checklistPath));
  for (const uid of [batchOnly.uid, approveOnly.uid]) {
    await assertSucceeds(read(env.authenticatedContext(uid).firestore(), checklistPath));
  }
  for (const user of [users.viewer, users.standardViewer, users.inventoryViewer, users.customReportOnly]) {
    await assertFails(read(dbFor(user), checklistPath));
    await assertFails(list(dbFor(user), checklistPath));
  }
});

test('an anonymized account holds no permission even when its document still carries a role', async () => {
  const anonymized = { accountAnonymizedAt: '2026-12-08T00:00:00.000Z' };
  const profiles = [
    { uid: 'anon-manager', role: 'manager', protectedAdmin: true },
    { uid: 'anon-lead', role: 'staff', roleId: 'role_qc_lead' },
    { uid: 'anon-custom', role: 'staff', roleId: '', customPermissions: ['user_manage', 'inventory_view', 'standard_view', 'sop_view'] },
    { uid: 'anon-viewer', role: 'viewer' },
  ];
  const paths = [
    'inventory/anon-item', 'reference_standards/anon-item', 'sops/anon-item', 'requests/anon-item', 'results_details/anon-item',
    'standard_requests/anon-item', 'standard_stocktakes/anon-item', 'recipes/anon-item', 'daily_checklists/2026-12-31',
  ];
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all(paths.map(path => setDoc(doc(db, `artifacts/${APP_ID}/${path}`), { name: 'seed', status: 'pending', requestedBy: 'someone' })));
    for (const profile of profiles) {
      await setDoc(doc(db, `artifacts/${APP_ID}/users/live-${profile.uid}`), { ...profile, uid: `live-${profile.uid}` });
      await setDoc(doc(db, `artifacts/${APP_ID}/users/${profile.uid}`), { ...profile, ...anonymized });
    }
  });
  for (const profile of profiles) {
    const db = env.authenticatedContext(profile.uid).firestore();
    for (const path of paths) await assertFails(getDoc(doc(db, `artifacts/${APP_ID}/${path}`)));
    await assertFails(setDoc(doc(db, `artifacts/${APP_ID}/config/system`), { maintenance: true }));
    await assertFails(updateDoc(doc(db, `artifacts/${APP_ID}/users/${users.staffDefault.uid}`), { role: 'viewer' }));
  }
  // Same profiles without the marker keep their access, so the marker is what blocks them.
  for (const path of paths) {
    await assertSucceeds(getDoc(doc(env.authenticatedContext('live-anon-manager').firestore(), `artifacts/${APP_ID}/${path}`)));
    await assertSucceeds(getDoc(doc(env.authenticatedContext('live-anon-lead').firestore(), `artifacts/${APP_ID}/${path}`)));
  }
});

test('staff with assigned roleId cannot read requests via stale profile.permissions when role drops sop_view, becomes empty, or is deleted', async () => {
  const revokedUid = 'result-only-stale-perms';
  const roleId = 'role_result_only_revoked';
  const reqId = 'approved-unfinished-batch';

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, `artifacts/${APP_ID}/requests/${reqId}`), {
      sopId: 'SOP-03',
      sopName: 'Trifluralin',
      status: 'approved',
      sampleList: ['26-0451'],
      timestamp: Timestamp.fromMillis(1_700_000_000_000),
    });
    await setDoc(doc(db, `artifacts/${APP_ID}/users/${revokedUid}`), {
      email: 'result-only@example.test',
      displayName: 'Result Only Staff',
      role: 'staff',
      roleId,
      // Stale static permissions left over from before role downgrade
      permissions: ['result_view', 'sop_view'],
      customPermissions: [],
    });
    // Case A: Role downgraded from result_view + sop_view to result_view only
    await setDoc(doc(db, `artifacts/${APP_ID}/roles_config/${roleId}`), {
      permissions: ['result_view'],
    });
  });

  const userDb = env.authenticatedContext(revokedUid, { email: 'result-only@example.test' }).firestore();
  await assertFails(getDoc(doc(userDb, `artifacts/${APP_ID}/requests/${reqId}`)));
  await assertFails(getDocs(collection(userDb, `artifacts/${APP_ID}/requests`)));

  // Case B: Role permissions emptied completely
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/roles_config/${roleId}`), {
      permissions: [],
    });
  });
  await assertFails(getDoc(doc(userDb, `artifacts/${APP_ID}/requests/${reqId}`)));

  // Case C: Custom role document deleted
  await env.withSecurityRulesDisabled(async context => {
    await deleteDoc(doc(context.firestore(), `artifacts/${APP_ID}/roles_config/${roleId}`));
  });
  await assertFails(getDoc(doc(userDb, `artifacts/${APP_ID}/requests/${reqId}`)));

  // Case D: Role explicitly grants sop_view again -> allowed
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/roles_config/${roleId}`), {
      permissions: ['result_view', 'sop_view'],
    });
  });
  await assertSucceeds(getDoc(doc(userDb, `artifacts/${APP_ID}/requests/${reqId}`)));

  // Case E: System roles cannot be deleted via Rules even by Manager, while updating (including emptying) and deleting custom roles remain allowed
  const managerDb = dbFor(users.manager);
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/roles_config/role_staff_default`), {
      permissions: ['inventory_view', 'sop_view'],
    });
  });
  await assertFails(deleteDoc(doc(managerDb, `artifacts/${APP_ID}/roles_config/role_staff_default`)));
  await assertFails(deleteDoc(doc(managerDb, `artifacts/${APP_ID}/roles_config/role_lab_technician`)));
  await assertFails(deleteDoc(doc(managerDb, `artifacts/${APP_ID}/roles_config/role_qc_lead`)));
  await assertSucceeds(updateDoc(doc(managerDb, `artifacts/${APP_ID}/roles_config/role_staff_default`), { permissions: [] }));
  await assertSucceeds(deleteDoc(doc(managerDb, `artifacts/${APP_ID}/roles_config/${roleId}`)));

  // Case F: Legacy staff WITHOUT roleId gets exact union of profile.permissions + customPermissions (no silent role_staff_default sop_view fallback)
  const legacyResultOnlyUid = 'legacy-no-role-result-only';
  const legacyUnionUid = 'legacy-no-role-union';
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, `artifacts/${APP_ID}/users/${legacyResultOnlyUid}`), {
      email: 'legacy-result-only@example.test',
      displayName: 'Legacy Result Only',
      role: 'staff',
      permissions: ['result_view'],
      customPermissions: [],
    });
    await setDoc(doc(db, `artifacts/${APP_ID}/users/${legacyUnionUid}`), {
      email: 'legacy-union@example.test',
      displayName: 'Legacy Union',
      role: 'staff',
      permissions: ['result_view'],
      customPermissions: ['sop_view'],
    });
  });
  const legacyResultOnlyDb = env.authenticatedContext(legacyResultOnlyUid, { email: 'legacy-result-only@example.test' }).firestore();
  const legacyUnionDb = env.authenticatedContext(legacyUnionUid, { email: 'legacy-union@example.test' }).firestore();
  await assertFails(getDoc(doc(legacyResultOnlyDb, `artifacts/${APP_ID}/requests/${reqId}`)));
  await assertSucceeds(getDoc(doc(legacyUnionDb, `artifacts/${APP_ID}/requests/${reqId}`)));
});

import { baselineStore, sharedSource } from '../../features/quality-control/spike-baseline.store';
import { emptyEdits, SpikeSeries } from '../../features/quality-control/engine/spike-history';

test('shared Spike baseline synchronizes two writers, rejects stale edits and protects sources', async () => {
  const series: SpikeSeries = { id: 'qc-µg', method: 'm', label: 'test', analyte: 'a',
    points: Array.from({ length: 20 }, (_, i) => ({ id: String(i), batch: String(i), analysisDate: '2026-01-01',
      value: i, sourceRevision: 'r1', seriesId: 'qc-µg', baselineVersion: 'preview', validity: 'VALID' })) };
  const key = await sharedSource(series);
  const path = 'artifacts/' + APP_ID + '/qc_spike_baselines/' + key.id;
  const a = dbFor(users.batchA);
  const b = dbFor(users.batchB);
  const viewer = dbFor(users.viewer);
  const readOnly = dbFor(users.staffDefault);
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), 'artifacts/' + APP_ID + '/users/' + users.staffDefault.uid),
      { customPermissions: ['sop_view'] });
  });
  const storeA = baselineStore(a as never, APP_ID, series, key);
  const storeB = baselineStore(b as never, APP_ID, series, key);
  await storeA.save(users.batchA.uid, 0, null);
  await storeB.save(users.batchB.uid, 0, null);
  await assertFails(getDoc(doc(viewer, path)));
  assert.equal((await getDoc(doc(readOnly, path))).data()?.version, 1);
  await assertFails(updateDoc(doc(readOnly, path), { version: 2, updatedAt: serverTimestamp(), updatedBy: users.staffDefault.uid }));
  assert.equal((await getDoc(doc(b, path))).data()?.version, 1);
  const edit = emptyEdits();
  edit.values[0] = 4;
  let stop = () => {};
  let timeout: ReturnType<typeof setTimeout>;
  const received = new Promise<void>((resolve, reject) => {
    timeout = setTimeout(() => reject(new Error('listener timeout')), 10000);
    stop = storeA.listen((value, cached) => {
      if (!cached && value?.version === 2 && value.edits?.values[0] === 4) resolve();
    }, reject);
  });
  try {
    await storeB.save(users.batchB.uid, 1, edit);
    await received;
  } finally {
    clearTimeout(timeout!);
    stop();
  }
  await assert.rejects(storeA.save(users.batchA.uid, 1, null), /VERSION_CONFLICT/);
  assert.equal((await getDoc(doc(a, path))).data()?.edits.values[0], 4);
  const patch = { version: 3, updatedAt: serverTimestamp(), updatedBy: users.batchA.uid };
  await assertFails(updateDoc(doc(viewer, path), { ...patch, updatedBy: users.viewer.uid }));
  await assertFails(updateDoc(doc(a, path), { ...patch, source: 'fake' }));
  await assertFails(updateDoc(doc(a, path), { ...patch, updatedBy: users.batchB.uid }));
  await assertFails(updateDoc(doc(a, path), { ...patch, edits: { ...edit, df: -1 } }));
  await assertFails(deleteDoc(doc(a, path)));
  await storeA.save(users.batchA.uid, 2, null);
  assert.equal((await getDoc(doc(b, path))).data()?.edits, null);
});
