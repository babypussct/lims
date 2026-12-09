import '@angular/compiler';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { signal } from '@angular/core';
import {
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  setLogLevel,
  where
} from 'firebase/firestore';
import { StandardCacheService } from '../../features/standards/services/standard-cache.service';
import { StateService } from './state.service';
import { DeltaSyncService } from './delta-sync.service';
import {
  buildStandardSearchIndexFields,
  normalizeStandardSearchKeyTerm
} from '../../shared/utils/standard-query';
import { buildWorkspaceContinueItems } from '../../features/dashboard/workspace-home.utils';
import { PERMISSIONS } from '../auth/permission-catalog';
import type { ReferenceStandard } from '../models/standard.model';

setLogLevel('silent');

const PROJECT_ID = 'demo-lims-quota-hotfix-rules';
const APP_ID = 'lims-quota-hotfix-emulator';
const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

const ROLE_USERS = {
  admin: {
    uid: 'qh-admin',
    email: 'admin@lims.test',
    displayName: 'Admin User',
    role: 'manager',
    roleId: 'role_manager',
    permissions: [
      PERMISSIONS.SOP_VIEW,
      PERMISSIONS.BATCH_RUN,
      PERMISSIONS.STANDARD_VIEW,
      PERMISSIONS.STANDARD_LOG_VIEW
    ],
    customPermissions: [] as string[],
    isAuditMode: false
  },
  standardView: {
    uid: 'qh-std-view',
    email: 'std-view@lims.test',
    displayName: 'Standard Viewer',
    role: 'staff',
    roleId: 'role_qh_std_view',
    permissions: [] as string[],
    customPermissions: [PERMISSIONS.STANDARD_VIEW],
    isAuditMode: false
  },
  standardAuditView: {
    uid: 'qh-std-audit',
    email: 'std-audit@lims.test',
    displayName: 'Standard Auditor',
    role: 'staff',
    roleId: 'role_qh_std_audit',
    permissions: [] as string[],
    customPermissions: [PERMISSIONS.STANDARD_AUDIT_VIEW],
    isAuditMode: true
  },
  sopView: {
    uid: 'qh-sop-view',
    email: 'sop-view@lims.test',
    displayName: 'SOP Technician',
    role: 'staff',
    roleId: 'role_qh_sop_view',
    permissions: [] as string[],
    customPermissions: [PERMISSIONS.SOP_VIEW],
    isAuditMode: false
  },
  batchRunOnly: {
    uid: 'qh-batch-only',
    email: 'batch-only@lims.test',
    displayName: 'Batch Only',
    role: 'staff',
    roleId: 'role_qh_batch_only',
    permissions: [] as string[],
    customPermissions: [PERMISSIONS.BATCH_RUN],
    isAuditMode: false
  },
  revoked: {
    uid: 'qh-revoked',
    email: 'revoked@lims.test',
    displayName: 'Revoked User',
    role: 'pending',
    roleId: 'role_pending',
    permissions: [] as string[],
    customPermissions: [] as string[],
    isAuditMode: false
  }
} as const;

type RoleUser = (typeof ROLE_USERS)[keyof typeof ROLE_USERS];

let env: RulesTestEnvironment;

function dbFor(user: RoleUser): any {
  return env.authenticatedContext(user.uid, { email: user.email }).firestore();
}

function createReadMonitorRecorder() {
  const events: { op: string; path: string; count: number; fromCache: boolean }[] = [];
  return {
    events,
    totalDocs: () => events.reduce((sum, e) => sum + e.count, 0),
    record(op: string, path: string, count: number, meta?: { fromCache?: boolean }) {
      events.push({ op, path, count, fromCache: meta?.fromCache === true });
    }
  };
}

function createRealStandardCacheService(user: RoleUser, db: any) {
  const service = Object.create(StandardCacheService.prototype) as any;
  const readMonitor = createReadMonitorRecorder();
  const effectivePerms = new Set<string>([...user.permissions, ...user.customPermissions]);
  let activeUser: RoleUser = user;
  let activeScope = `${user.uid}|${user.roleId}`;
  let singletonStatus: 'idle' | 'starting' | 'listening' | 'failed' = 'idle';
  let deltaCacheItems: ReferenceStandard[] = [];

  service.EXPIRY_ALERT_LIMIT = 25;
  service.EXPIRY_ALERT_MAX_PAGES = 3;
  service.EXPIRY_ALERT_CACHE_TTL_MS = 5 * 60_000;
  service.SEARCH_QUERY_CACHE_TTL_MS = 60_000;
  service.SEARCH_QUERY_CACHE_MAX_ENTRIES = 40;
  service.CODE_LOOKUP_LIMIT = 25;
  service.searchCacheGeneration = 0;
  service.expiryAlertCacheGeneration = 0;
  service.cacheVersion = signal(0);
  service.syncDiagnosticError = signal(null);
  service.resourceLimitState = signal(null);
  service.isRetryingSync = signal(false);
  service.standardByIdInFlight = new Map();
  service.searchQueryCache = new Map();
  service.standardSearchInFlight = new Map();
  service.codeLookupCache = new Map();
  service.codeLookupInFlight = new Map();
  service.expiryAlertSummaryCache = new Map();
  service.expiryAlertInFlight = new Map();
  service.fb = { db, APP_ID };
  service.readMonitor = readMonitor;
  service.auth = {
    currentUser: () => activeUser,
    getDeltaCacheScope: () => activeScope,
    canViewStandards: () => effectivePerms.has(PERMISSIONS.STANDARD_VIEW) || activeUser.role === 'manager',
    canViewStandardAudit: () => effectivePerms.has(PERMISSIONS.STANDARD_AUDIT_VIEW)
  };
  service.deltaSync = {
    getCache: () => deltaCacheItems,
    getSingletonStatus: () => singletonStatus,
    getResourceLimitState: () => null,
    mergeSingletonCache: (_key: string, changed: ReferenceStandard[], removed: string[]) => {
      const removedSet = new Set(removed);
      deltaCacheItems = [
        ...changed,
        ...deltaCacheItems.filter(item => !removedSet.has(item.id) && !changed.some(c => c.id === item.id))
      ];
      return deltaCacheItems;
    },
    destroySingleton: () => {},
    clearCache: () => {}
  };

  return {
    service: service as StandardCacheService,
    readMonitor,
    setSingletonStatus: (status: 'idle' | 'starting' | 'listening' | 'failed') => { singletonStatus = status; },
    setDeltaCacheItems: (items: ReferenceStandard[]) => { deltaCacheItems = items; },
    switchAccount: (nextUser: RoleUser, nextDb: any) => {
      activeUser = nextUser;
      activeScope = `${nextUser.uid}|${nextUser.roleId}`;
      effectivePerms.clear();
      for (const p of [...nextUser.permissions, ...nextUser.customPermissions]) effectivePerms.add(p);
      service.fb.db = nextDb;
    }
  };
}

function createRealStateService(user: RoleUser, db: any) {
  const state = Object.create(StateService.prototype) as any;
  const readMonitor = createReadMonitorRecorder();
  const effectivePerms = new Set<string>([...user.permissions, ...user.customPermissions]);
  let activeUser: RoleUser = user;
  let activeScope = `${user.uid}|${user.roleId}`;

  state.initGeneration = 1;
  state.WORKSPACE_CONTINUE_BATCH_LIMIT = 25;
  state.WORKSPACE_CONTINUE_CACHE_TTL_MS = 3 * 60_000;
  state.workspaceContinueCacheGeneration = 0;
  state.requests = signal([]);
  state.approvedRequests = signal([]);
  state.approvedRequestsReady = signal(false);
  state.workspaceContinueRevision = signal(0);
  state.approvedRecentRequests = new Map();
  state.approvedHistoryRequests = new Map();
  state.approvedHistoryRangeCache = new Map();
  state.approvedHistoryCacheRevision = 0;
  state.fb = { db, APP_ID };
  state.readMonitor = readMonitor;
  state.auth = {
    currentUser: () => activeUser,
    hasPermission: (p: string) => activeUser.role === 'manager' || effectivePerms.has(p),
    isStandardAuditMode: () => activeUser.isAuditMode,
    getDeltaCacheScope: () => activeScope
  };
  state.deltaSync = {
    getSingletonStatus: () => null,
    mergeSingletonCache: () => {}
  };

  return {
    state: state as StateService,
    readMonitor,
    switchAccount: (nextUser: RoleUser, nextDb: any) => {
      activeUser = nextUser;
      activeScope = `${nextUser.uid}|${nextUser.roleId}`;
      effectivePerms.clear();
      for (const p of [...nextUser.permissions, ...nextUser.customPermissions]) effectivePerms.add(p);
      state.fb.db = nextDb;
    }
  };
}

function buildIndexedStandard(id: string, data: Partial<ReferenceStandard>): Record<string, unknown> {
  const base: Partial<ReferenceStandard> = {
    id,
    status: 'AVAILABLE',
    current_amount: 100,
    initial_amount: 100,
    unit: 'mg',
    ...data
  };
  const searchKey = normalizeStandardSearchKeyTerm(
    [
      base.name,
      base.canonical_name,
      base.chemical_name,
      base.cas_number,
      base.internal_id,
      base.lot_number,
      base.product_code,
      base.manufacturer
    ].filter(Boolean).join(' ')
  );
  return {
    ...base,
    search_key: searchKey,
    ...buildStandardSearchIndexFields(base)
  };
}

async function seedRoleUsers(): Promise<void> {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([
      ...Object.values(ROLE_USERS).map(u => setDoc(
        doc(db, `artifacts/${APP_ID}/users/${u.uid}`),
        {
          email: u.email,
          displayName: u.displayName,
          role: u.role,
          roleId: u.roleId,
          permissions: [...u.permissions],
          customPermissions: [...u.customPermissions]
        }
      )),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_qh_std_view`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_qh_std_audit`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_qh_sop_view`), { permissions: [] }),
      setDoc(doc(db, `artifacts/${APP_ID}/roles_config/role_qh_batch_only`), { permissions: [] })
    ]);
  });
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules }
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await seedRoleUsers();
});

after(async () => {
  await env.cleanup();
});

test('Real Firestore cold search finds mid-name, chemical name, manufacturer, partial lot, legacy docs without lastUpdated, and active docs behind 15 soft-deleted rows', async () => {
  const nowTs = Timestamp.fromMillis(1_765_200_000_000);
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const writes: Promise<void>[] = [
      setDoc(
        doc(db, `artifacts/${APP_ID}/reference_standards/std-24d`),
        buildIndexedStandard('std-24d', {
          name: '2,4-Dichlorophenoxyacetic acid',
          chemical_name: '2,4-Dichlorophenoxyacetic acid',
          manufacturer: 'Dr. Ehrenstorfer',
          cas_number: '94-75-7',
          internal_id: 'HB01',
          lot_number: 'G123456',
          product_code: 'DRE-C12520000',
          lastUpdated: nowTs
        })
      ),
      // Legacy doc: NO lastUpdated, NO search_tokens, NO *_norm
      setDoc(
        doc(db, `artifacts/${APP_ID}/reference_standards/std-legacy-no-lu`),
        {
          id: 'std-legacy-no-lu',
          name: 'Atrazine Legacy NoLU',
          internal_id: 'AT99',
          lot_number: 'LEG-LOT-9',
          search_key: 'atrazine legacy nolu at99 leg-lot-9',
          status: 'AVAILABLE',
          current_amount: 50,
          initial_amount: 50,
          unit: 'mg'
        }
      ),
      setDoc(
        doc(db, `artifacts/${APP_ID}/reference_standards/std-active-after-del`),
        buildIndexedStandard('std-active-after-del', {
          name: 'Atrazine Active Lot',
          internal_id: 'AT99',
          lot_number: 'DUP-LOT',
          lastUpdated: nowTs
        })
      )
    ];

    // 15 soft-deleted docs sharing internal_id='AT99' & lot_number='DUP-LOT' (would overflow old limit(10))
    for (let i = 0; i < 15; i++) {
      writes.push(
        setDoc(
          doc(db, `artifacts/${APP_ID}/reference_standards/std-del-${i}`),
          buildIndexedStandard(`std-del-${i}`, {
            name: `Deleted Copy ${i}`,
            internal_id: 'AT99',
            lot_number: 'DUP-LOT',
            status: 'DELETED',
            _isDeleted: true,
            lastUpdated: nowTs
          })
        )
      );
    }

    await Promise.all(writes);
  });

  const { service, setSingletonStatus, setDeltaCacheItems } = createRealStandardCacheService(
    ROLE_USERS.standardView,
    dbFor(ROLE_USERS.standardView)
  );

  // 1. Mid-name word in "2,4-Dichlorophenoxyacetic acid"
  const midName = await service.searchOperationalStandards('Dichlorophenoxyacetic', { limit: 10 });
  assert.equal(midName.items.some(s => s.id === 'std-24d'), true, 'must find mid-name word via search_tokens');

  // 2. Manufacturer & CAS & partial lot prefix
  const byMfg = await service.searchOperationalStandards('Ehrenstorfer', { limit: 10 });
  assert.equal(byMfg.items.some(s => s.id === 'std-24d'), true, 'must find by manufacturer token');

  const byCas = await service.searchOperationalStandards('94-75-7', { limit: 10 });
  assert.equal(byCas.items.some(s => s.id === 'std-24d'), true, 'must find by CAS number');

  const byPartialLot = await service.searchOperationalStandards('G123', { limit: 10 });
  assert.equal(byPartialLot.items.some(s => s.id === 'std-24d'), true, 'must find by partial lot prefix');

  // 3. Even while DeltaSync is 'listening' with only modern items, legacy doc missing lastUpdated is still found
  setSingletonStatus('listening');
  setDeltaCacheItems([{ id: 'std-24d', name: '2,4-Dichlorophenoxyacetic acid', status: 'AVAILABLE' } as ReferenceStandard]);
  const legacyHit = await service.searchOperationalStandards('Atrazine Legacy', { limit: 10 });
  assert.equal(legacyHit.items.some(s => s.id === 'std-legacy-no-lu'), true, 'must find legacy doc missing lastUpdated even when DeltaSync is listening');

  // 4. Active docs behind 15 soft-deleted rows with the same internal_id are returned and deleted rows excluded
  const afterDeleted = await service.searchOperationalStandards('AT99', { limit: 10, forceRefresh: true });
  const ids = afterDeleted.items.map(s => s.id).sort();
  assert.deepEqual(ids, ['std-active-after-del', 'std-legacy-no-lu']);
});

test('Real Firestore QR code lookup detects case-variant legacy duplicates, enforces uniqueness authority, and catches hidden legacy duplicates while DeltaSync is listening', async () => {
  const nowTs = Timestamp.fromMillis(1_765_200_000_000);
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const writes: Promise<void>[] = [
      // Legacy case-different duplicate lots (no lot_number_norm)
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/leg-upper`), {
        id: 'leg-upper',
        name: 'Benzene Lot Upper',
        lot_number: 'ABC123',
        status: 'AVAILABLE'
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/leg-lower`), {
        id: 'leg-lower',
        name: 'Benzene Lot Lower',
        lot_number: 'abc123',
        status: 'AVAILABLE'
      }),
      // Single unindexed legacy mixed-case lot
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/leg-single`), {
        id: 'leg-single',
        name: 'Toluene Legacy Mixed',
        lot_number: 'MixCase9',
        status: 'AVAILABLE'
      }),
      // Indexed standard with 15 soft-deleted siblings sharing lot_number_norm
      setDoc(
        doc(db, `artifacts/${APP_ID}/reference_standards/idx-single`),
        buildIndexedStandard('idx-single', {
          name: 'Indexed Standard',
          internal_id: 'ZX77',
          lot_number: 'IDX-LOT-1',
          lastUpdated: nowTs
        })
      ),
      // Duplicate internal_id where one doc is legacy without lastUpdated
      setDoc(
        doc(db, `artifacts/${APP_ID}/reference_standards/dup-id-live`),
        buildIndexedStandard('dup-id-live', {
          name: 'Live Copy',
          internal_id: 'DUP01',
          lot_number: 'LIVE-1',
          lastUpdated: nowTs
        })
      ),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/dup-id-legacy`), {
        id: 'dup-id-legacy',
        name: 'Legacy Copy',
        internal_id: 'DUP01',
        lot_number: 'LEG-2',
        status: 'AVAILABLE'
      })
    ];

    for (let i = 0; i < 15; i++) {
      writes.push(
        setDoc(
          doc(db, `artifacts/${APP_ID}/reference_standards/del-lot-${i}`),
          buildIndexedStandard(`del-lot-${i}`, {
            name: `Deleted Lot ${i}`,
            lot_number: 'IDX-LOT-1',
            status: 'DELETED',
            _isDeleted: true,
            lastUpdated: nowTs
          })
        )
      );
    }

    await Promise.all(writes);
  });

  const { service, setSingletonStatus, setDeltaCacheItems } = createRealStandardCacheService(
    ROLE_USERS.standardView,
    dbFor(ROLE_USERS.standardView)
  );

  // 1. Legacy "ABC123" vs "abc123" must BOTH be returned as ambiguous (never misclassified as unique!)
  const caseDup = await service.lookupStandardByCode('ABC123');
  assert.equal(caseDup.exactMatches.length, 2, 'must detect both ABC123 and abc123 legacy lots');
  assert.equal(caseDup.ambiguousExact, true);

  // 2. Single unindexed legacy mixed-case lot must be non-authoritative (no unsafe auto-select)
  const legacySingle = await service.lookupStandardByCode('MixCase9');
  assert.equal(legacySingle.exactMatches.length, 1);
  assert.equal(legacySingle.exactMatches[0].id, 'leg-single');
  assert.equal(legacySingle.authoritative, false, 'legacy unindexed alphabetic lot cannot prove uniqueness');
  assert.ok(legacySingle.uniquenessWarning);

  // 3. Indexed lot behind 15 soft-deleted siblings resolves uniquely & authoritatively
  const indexedUnique = await service.lookupStandardByCode('idx-lot-1');
  assert.equal(indexedUnique.exactMatches.length, 1);
  assert.equal(indexedUnique.exactMatches[0].id, 'idx-single');
  assert.equal(indexedUnique.authoritative, true);
  assert.equal(indexedUnique.truncated, false);

  // 4. Listening DeltaSync with only 1 live copy must STILL detect legacy duplicate on server
  setSingletonStatus('listening');
  setDeltaCacheItems([{ id: 'dup-id-live', name: 'Live Copy', internal_id: 'DUP01', status: 'AVAILABLE' } as ReferenceStandard]);
  const hiddenDup = await service.lookupStandardByCode('DUP01');
  assert.equal(hiddenDup.exactMatches.length, 2, 'listening DeltaSync must not hide legacy duplicate internal_id');
  assert.equal(hiddenDup.ambiguousExact, true);
});

test('Real Firestore expiry alert summary excludes empty expiry_date docs, includes IN_USE expired lots, works for audit role, and caches within TTL', async () => {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const writes: Promise<void>[] = [
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-exp-in-use`), {
        id: 'std-exp-in-use',
        name: 'Expired In Use Lot',
        status: 'IN_USE',
        expiry_date: '2026-12-05'
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-soon-avail`), {
        id: 'std-soon-avail',
        name: 'Expiring Soon Lot',
        status: 'AVAILABLE',
        expiry_date: '2026-12-20'
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-depleted`), {
        id: 'std-depleted',
        name: 'Depleted Expired',
        status: 'DEPLETED',
        expiry_date: '2026-11-01'
      }),
      setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-deleted`), {
        id: 'std-deleted',
        name: 'Deleted Expired',
        status: 'DELETED',
        _isDeleted: true,
        expiry_date: '2026-11-01'
      })
    ];
    for (let i = 0; i < 30; i++) {
      writes.push(
        setDoc(doc(db, `artifacts/${APP_ID}/reference_standards/std-no-expiry-${i}`), {
          id: `std-no-expiry-${i}`,
          name: `Undated Standard ${i}`,
          status: 'AVAILABLE',
          expiry_date: ''
        })
      );
    }
    await Promise.all(writes);
  });

  const dec8 = new Date(2026, 11, 8, 10, 0, 0);
  const auditHarness = createRealStandardCacheService(
    ROLE_USERS.standardAuditView,
    dbFor(ROLE_USERS.standardAuditView)
  );

  const summary = await auditHarness.service.getExpiryAlertSummary(30, dec8);
  assert.equal(summary?.expiredCount, 1);
  assert.equal(summary?.expiringSoonCount, 1);
  assert.equal(summary?.totalCount, 2);
  assert.equal(summary?.mostUrgent?.id, 'std-exp-in-use');
  assert.equal(summary?.truncated, false);
  assert.equal(auditHarness.readMonitor.totalDocs(), 2, '30 empty expiry_date docs must not be read by expiry query');

  // Warm revisit within TTL incurs 0 reads
  const warm = await auditHarness.service.getExpiryAlertSummary(30, new Date(2026, 11, 8, 10, 3, 0));
  assert.equal(warm?.totalCount, 2);
  assert.equal(auditHarness.readMonitor.totalDocs(), 2);
});

test('Real Firestore Home continue batches retains user batch behind 25 newer colleague batches, matches email lock, legacy displayName, and all 7 local drafts', async () => {
  const baseMs = 1_765_200_000_000;
  const tech = ROLE_USERS.sopView;

  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const writes: Promise<void>[] = [];

    // 25 newer colleague batches (would push user's batch completely out of old global top-20)
    for (let i = 1; i <= 25; i++) {
      const ts = Timestamp.fromMillis(baseMs + i * 10_000);
      writes.push(
        setDoc(doc(db, `artifacts/${APP_ID}/requests/colleague-${i}`), {
          id: `colleague-${i}`,
          sopId: 'sop-1',
          sopName: `Colleague Batch ${i}`,
          items: [],
          status: 'approved',
          createdByUid: 'other-colleague',
          user: 'Other Colleague',
          approvedAt: ts,
          lastUpdated: ts,
          timestamp: ts
        })
      );
    }

    // User's own older open batch
    const userOldTs = Timestamp.fromMillis(baseMs - 50_000);
    writes.push(
      setDoc(doc(db, `artifacts/${APP_ID}/requests/my-old-batch`), {
        id: 'my-old-batch',
        sopId: 'sop-1',
        sopName: 'My Older Open Batch',
        items: [],
        status: 'approved',
        createdByUid: tech.uid,
        user: tech.displayName,
        approvedAt: userOldTs,
        lastUpdated: userOldTs,
        timestamp: userOldTs
      })
    );

    // Batch locked by user's email (as written by result-entry)
    const lockTs = Timestamp.fromMillis(baseMs - 40_000);
    writes.push(
      setDoc(doc(db, `artifacts/${APP_ID}/requests/locked-by-email`), {
        id: 'locked-by-email',
        sopId: 'sop-2',
        sopName: 'Locked By Email Batch',
        items: [],
        status: 'draft',
        createdByUid: 'other-colleague',
        user: 'Other Colleague',
        lockedBy: tech.email,
        approvedAt: lockTs,
        lastUpdated: lockTs,
        timestamp: lockTs
      })
    );

    // Legacy batch without createdByUid (owned by displayName)
    const legacyTs = Timestamp.fromMillis(baseMs - 60_000);
    writes.push(
      setDoc(doc(db, `artifacts/${APP_ID}/requests/legacy-display-name`), {
        id: 'legacy-display-name',
        sopId: 'sop-3',
        sopName: 'Legacy Display Name Batch',
        items: [],
        status: 'approved',
        user: tech.displayName,
        approvedAt: legacyTs,
        lastUpdated: legacyTs,
        timestamp: legacyTs
      })
    );

    // 7 batches referenced by localDraftIds (old code truncated to 5 alphabetically)
    for (let i = 1; i <= 7; i++) {
      const draftTs = Timestamp.fromMillis(baseMs - (70 + i) * 1000);
      writes.push(
        setDoc(doc(db, `artifacts/${APP_ID}/requests/draft-batch-${i}`), {
          id: `draft-batch-${i}`,
          sopId: 'sop-draft',
          sopName: `Local Draft ${i}`,
          items: [],
          status: 'approved',
          createdByUid: 'other-colleague',
          user: 'Other Colleague',
          approvedAt: draftTs,
          lastUpdated: draftTs,
          timestamp: draftTs
        })
      );
    }

    await Promise.all(writes);
  });

  const { state } = createRealStateService(tech, dbFor(tech));
  const localDraftIds = new Set(['draft-batch-1', 'draft-batch-2', 'draft-batch-3', 'draft-batch-4', 'draft-batch-5', 'draft-batch-6', 'draft-batch-7']);

  const loaded = await state.loadWorkspaceContinueBatches(localDraftIds);
  const loadedIds = new Set(loaded.map(r => r.id));

  assert.equal(loadedIds.has('my-old-batch'), true, 'user batch must not disappear behind 25 newer colleague batches');
  assert.equal(loadedIds.has('locked-by-email'), true, 'batch locked by user email must be returned');
  assert.equal(loadedIds.has('legacy-display-name'), true, 'legacy batch without createdByUid must be returned');
  for (const draftId of localDraftIds) {
    assert.equal(loadedIds.has(draftId), true, `local draft ${draftId} must not be truncated`);
  }

  const continueItems = buildWorkspaceContinueItems({
    uid: tech.uid,
    displayName: tech.displayName,
    userEmail: tech.email,
    accessContext: {
      isAdmin: false,
      isStandardAuditMode: false,
      hasPermission: (p: string) => p === PERMISSIONS.SOP_VIEW
    },
    approvedRequests: loaded,
    localDraftIds
  });

  assert.equal(continueItems.length, 4, 'Home UI limits display to 4 only AFTER merging all user sources');
  assert.equal(continueItems[0].id, 'locked-by-email');
  assert.equal(continueItems[0].statusLabel, 'Bạn đang giữ khóa');
  assert.equal(continueItems[1].id, 'my-old-batch');
  assert.equal(continueItems[2].id, 'legacy-display-name');
});

test('Real Firestore DeltaSync persists positive cursor for server-confirmed empty seed and skips re-seeding on reload', async () => {
  const { DeltaIndexedDbStorage } = await import('./delta-indexeddb');
  const idb = DeltaIndexedDbStorage.getInstance();
  const idbRows = new Map<string, any>();
  const storage = new Map<string, string>();
  const origLocalStorage = (globalThis as any).localStorage;
  (globalThis as any).localStorage = {
    getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
    setItem: (k: string, v: string) => { storage.set(k, String(v)); },
    removeItem: (k: string) => { storage.delete(k); },
    get length() { return storage.size; },
    key: (i: number) => Array.from(storage.keys())[i] ?? null
  };

  idb.setMockForTest({
    transaction: () => {
      const tx: any = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: () => ({
          get: (key: string) => {
            const req: any = { result: idbRows.get(key) };
            setTimeout(() => req.onsuccess?.(), 0);
            return req;
          },
          put: (entry: any) => {
            idbRows.set(entry.key, entry);
            const req: any = {};
            setTimeout(() => {
              req.onsuccess?.();
              tx.oncomplete?.();
            }, 0);
            return req;
          },
          delete: (key: string) => {
            idbRows.delete(key);
            const req: any = {};
            setTimeout(() => {
              req.onsuccess?.();
              tx.oncomplete?.();
            }, 0);
            return req;
          }
        })
      };
      return tx;
    }
  });

  try {
    const db = dbFor(ROLE_USERS.admin);
    const createDeltaSync = () => {
      const ds = Object.create(DeltaSyncService.prototype) as any;
      ds.fb = db;
      ds.readMonitor = createReadMonitorRecorder();
      ds._singletons = new Map();
      ds._resourceLimitPauses = new Map();
      ds._diagnostics = [];
      ds._persistenceDisabledKeys = new Set();
      ds._volatileCursors = new Map();
      ds._idbStorage = idb;
      return ds as DeltaSyncService & { readMonitor: ReturnType<typeof createReadMonitorRecorder> };
    };

    const config = {
      cacheKey: 'emu_empty_cache',
      cursorKey: 'emu_empty_cursor',
      collectionPath: `artifacts/${APP_ID}/requests`,
      queryConstraints: [where('status', '==', 'pending')],
      orderByField: 'lastUpdated',
      orderDirection: 'desc' as const,
      initialCollectionScan: false,
      maxCacheSize: 500
    };

    // 1. First load on empty collection seeds from server and persists positive cursor + empty [] in IDB
    const ds1 = createDeltaSync();
    let ds2: (DeltaSyncService & { readMonitor: ReturnType<typeof createReadMonitorRecorder> }) | null = null;
    try {
      await new Promise<void>(resolveReady => {
        ds1.startSingletonListener({ ...config, onReady: () => resolveReady() }, () => {});
      });
      // Wait a tick for async IDB write
      await new Promise(resolveTick => setTimeout(resolveTick, 40));

      const idbEntry = idbRows.get(config.cacheKey);
      assert.ok(idbEntry && Number(idbEntry.cursorMillis) > 0, 'server-confirmed empty seed must persist a positive cursor in IDB');
      assert.deepEqual(idbEntry.items, []);
      ds1.destroySingleton(config.cacheKey);

      // 2. Simulated F5 reload restores empty cache [] + cursor from IDB and skips initial seed query
      ds2 = createDeltaSync();
      let initialSeedCalls = 0;
      const origFetchInitial = (ds2 as any)._fetchInitialBatch.bind(ds2);
      (ds2 as any)._fetchInitialBatch = async (...args: any[]) => {
        initialSeedCalls++;
        return origFetchInitial(...args);
      };

      const observedSnapshots: any[][] = [];
      await new Promise<void>(resolveReady => {
        ds2!.startSingletonListener(
          { ...config, onReady: () => resolveReady() },
          (items) => { observedSnapshots.push(items); }
        );
      });

      assert.equal(initialSeedCalls, 0, 'reload with persisted empty IDB cache + positive cursor must NOT re-seed');

      // 3. Real new doc written to Firestore is received by delta listener
      await env.withSecurityRulesDisabled(async context => {
        await setDoc(doc(context.firestore(), `artifacts/${APP_ID}/requests/new-pending-1`), {
          id: 'new-pending-1',
          sopId: 'sop-1',
          sopName: 'New Pending',
          items: [],
          status: 'pending',
          lastUpdated: serverTimestamp()
        });
      });

      await new Promise<void>((resolveWait, rejectWait) => {
        const deadline = Date.now() + 5000;
        const poll = () => {
          if (observedSnapshots.some(list => list.some(item => item.id === 'new-pending-1'))) {
            resolveWait();
            return;
          }
          if (Date.now() > deadline) {
            rejectWait(new Error('DeltaSync listener did not receive newly created pending request'));
            return;
          }
          setTimeout(poll, 40);
        };
        poll();
      });
    } finally {
      ds1.destroySingleton(config.cacheKey);
      ds2?.destroySingleton(config.cacheKey);
    }
  } finally {
    idb.setMockForTest(null);
    (globalThis as any).localStorage = origLocalStorage;
  }
});

test('Real Firestore Rules role matrix & shared-device switch enforce reference_standards and requests boundaries', async () => {
  const nowTs = Timestamp.fromMillis(1_765_200_000_000);
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([
      setDoc(
        doc(db, `artifacts/${APP_ID}/reference_standards/std-role-1`),
        buildIndexedStandard('std-role-1', {
          name: 'Role Test Standard',
          internal_id: 'RL01',
          lot_number: 'RL-LOT-1',
          expiry_date: '2026-12-10',
          lastUpdated: nowTs
        })
      ),
      setDoc(doc(db, `artifacts/${APP_ID}/requests/req-role-1`), {
        id: 'req-role-1',
        sopId: 'sop-1',
        sopName: 'Role Batch',
        items: [],
        status: 'approved',
        createdByUid: ROLE_USERS.sopView.uid,
        user: ROLE_USERS.sopView.displayName,
        approvedAt: nowTs,
        lastUpdated: nowTs,
        timestamp: nowTs
      })
    ]);
  });

  const stdCol = (db: any) => collection(db, `artifacts/${APP_ID}/reference_standards`);
  const reqCol = (db: any) => collection(db, `artifacts/${APP_ID}/requests`);

  // 1. admin -> reads BOTH reference_standards and requests
  await assertSucceeds(getDocs(query(stdCol(dbFor(ROLE_USERS.admin)), limit(5))));
  await assertSucceeds(getDocs(query(reqCol(dbFor(ROLE_USERS.admin)), limit(5))));

  // 2. standard_view -> reads reference_standards, DENIED requests
  await assertSucceeds(getDocs(query(stdCol(dbFor(ROLE_USERS.standardView)), limit(5))));
  await assertFails(getDocs(query(reqCol(dbFor(ROLE_USERS.standardView)), limit(5))));

  // 3. standard_audit_view -> reads reference_standards, DENIED requests, continue batches = 0 reads
  await assertSucceeds(getDocs(query(stdCol(dbFor(ROLE_USERS.standardAuditView)), limit(5))));
  await assertFails(getDocs(query(reqCol(dbFor(ROLE_USERS.standardAuditView)), limit(5))));
  const auditState = createRealStateService(ROLE_USERS.standardAuditView, dbFor(ROLE_USERS.standardAuditView));
  assert.deepEqual(await auditState.state.loadWorkspaceContinueBatches(new Set()), []);
  assert.equal(auditState.readMonitor.totalDocs(), 0);

  // 4. sop_view -> reads requests, DENIED reference_standards
  await assertSucceeds(getDocs(query(reqCol(dbFor(ROLE_USERS.sopView)), limit(5))));
  await assertFails(getDocs(query(stdCol(dbFor(ROLE_USERS.sopView)), limit(5))));

  // 5. batch_run-only (NO sop_view) -> DENIED requests by Rules AND StateService returns [] with 0 reads!
  await assertFails(getDocs(query(reqCol(dbFor(ROLE_USERS.batchRunOnly)), limit(5))));
  const batchOnlyState = createRealStateService(ROLE_USERS.batchRunOnly, dbFor(ROLE_USERS.batchRunOnly));
  assert.deepEqual(await batchOnlyState.state.loadWorkspaceContinueBatches(new Set()), []);
  assert.equal(batchOnlyState.readMonitor.totalDocs(), 0, 'batch_run-only must perform 0 Firestore reads');

  // 6. revoked / pending user -> DENIED both collections
  await assertFails(getDocs(query(stdCol(dbFor(ROLE_USERS.revoked)), limit(5))));
  await assertFails(getDocs(query(reqCol(dbFor(ROLE_USERS.revoked)), limit(5))));

  // 7. Shared-device account switch isolates caches across users (standard_view -> sop_view)
  const sharedStd = createRealStandardCacheService(ROLE_USERS.standardView, dbFor(ROLE_USERS.standardView));
  const hitAsStdViewer = await sharedStd.service.searchOperationalStandards('RL01', { limit: 5 });
  assert.equal(hitAsStdViewer.items.length, 1);

  sharedStd.switchAccount(ROLE_USERS.sopView, dbFor(ROLE_USERS.sopView));
  const hitAsSopViewer = await sharedStd.service.searchOperationalStandards('RL01', { limit: 5 });
  assert.deepEqual(hitAsSopViewer.items, [], 'switching to user without standard_view must never leak previous cached standards');

  const sharedState = createRealStateService(ROLE_USERS.sopView, dbFor(ROLE_USERS.sopView));
  const batchesAsSop = await sharedState.state.loadWorkspaceContinueBatches(new Set());
  assert.equal(batchesAsSop.some(r => r.id === 'req-role-1'), true);

  sharedState.switchAccount(ROLE_USERS.batchRunOnly, dbFor(ROLE_USERS.batchRunOnly));
  const batchesAsBatchOnly = await sharedState.state.loadWorkspaceContinueBatches(new Set());
  assert.deepEqual(batchesAsBatchOnly, [], 'switching to batch_run-only user must never return previous account cached batches');
});
