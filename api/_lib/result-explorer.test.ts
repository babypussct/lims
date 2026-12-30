import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batchItem, canViewResults, canViewUnfinishedBatches, cursorBinding, decodeCursor, effectiveDate, eligible, encodeCursor, hasExactSample, masterMembers, matchesGroups, matchesMetadata, normalizeSampleCode, publication, samePublication, samplePublicationRow, validDate, validId, verifiedMasterScope } from './result-explorer.js';
import { batchDetail, listBatches, listCatalog } from '../result-explorer.js';

test('only completed and nondeleted requests are eligible', () => {
  assert.equal(eligible({ status: 'completed' }), true);
  assert.equal(eligible({ status: 'completed', _isDeleted: false }), true);
  for (const data of [
    { status: 'completed', _isDeleted: true },
    { status: 'completed', _isDeleted: 'false' },
    { status: 'approved' }, { status: 'draft' }, { status: 'pending' }, { status: 'rejected' }, {},
  ]) assert.equal(eligible(data), false);
});

test('permission is independent from existing operating permissions and denies inactive users', () => {
  const staffWithRole = { role: 'staff', roleId: 'role_custom_test' };
  const legacyStaff = { role: 'staff' };
  assert.equal(canViewResults(staffWithRole, ['result_view']), true);
  assert.equal(canViewResults({ ...staffWithRole, customPermissions: ['result_view'] }, []), true);
  assert.equal(canViewResults({ ...legacyStaff, permissions: ['result_view'] }, []), true);
  assert.equal(canViewResults({ ...staffWithRole, permissions: ['result_view'] }, ['sop_view']), false);
  assert.equal(canViewResults(staffWithRole, ['sop_view', 'report_view', 'batch_run']), false);
  assert.equal(canViewResults({ role: 'manager' }, []), true);
  assert.equal(canViewResults({ role: 'manager', accountAnonymizedAt: '2026-12-08T00:00:00.000Z' }, []), false);
  assert.equal(canViewResults({ ...staffWithRole, accountAnonymizedAt: '2026-12-08T00:00:00.000Z' }, ['result_view']), false);
  assert.equal(canViewResults({ role: 'manager', protectedAdmin: true }, []), true);
  for (const profile of [{ role: 'viewer' }, { role: 'pending' }, { ...staffWithRole, active: false }, { ...staffWithRole, disabled: true }, { ...staffWithRole, protectedAdmin: true }]) {
    assert.equal(canViewResults(profile, ['result_view']), false);
  }
});

test('unfinished approved batches require manager or sop_view in addition to result_view and fail closed before reading Firestore', async () => {
  const staff = { role: 'staff', roleId: 'role_custom_test' };
  const legacyStaff = { role: 'staff' };
  assert.equal(canViewUnfinishedBatches({ role: 'manager' }, []), true);
  assert.equal(canViewUnfinishedBatches({ role: 'manager', protectedAdmin: true }, []), true);
  assert.equal(canViewUnfinishedBatches(staff, ['result_view', 'sop_view']), true);
  assert.equal(canViewUnfinishedBatches({ ...staff, customPermissions: ['sop_view'] }, ['result_view']), true);
  assert.equal(canViewUnfinishedBatches({ ...legacyStaff, permissions: ['result_view', 'sop_view'] }, []), true);
  // Legacy profile without roleId unions static permissions and customPermissions (aligned with Frontend & Rules)
  assert.equal(canViewResults({ ...legacyStaff, permissions: ['result_view'], customPermissions: ['sop_view'] }, []), true);
  assert.equal(canViewUnfinishedBatches({ ...legacyStaff, permissions: ['result_view'], customPermissions: ['sop_view'] }, []), true);
  assert.equal(canViewUnfinishedBatches({ ...legacyStaff, permissions: ['result_view'] }, []), false);

  // result_view-only or sop_view-only or inactive/disabled must be denied
  assert.equal(canViewUnfinishedBatches(staff, ['result_view']), false);
  assert.equal(canViewUnfinishedBatches(staff, ['sop_view']), false);
  assert.equal(canViewUnfinishedBatches({ ...staff, active: false }, ['result_view', 'sop_view']), false);
  assert.equal(canViewUnfinishedBatches({ ...staff, disabled: true }, ['result_view', 'sop_view']), false);
  assert.equal(canViewUnfinishedBatches({ ...staff, protectedAdmin: true }, ['result_view', 'sop_view']), false);

  // Dynamic RBAC profile with roleId MUST NOT revive stale profile.permissions when role is empty or deleted
  const migratedWithStalePerms = {
    role: 'staff',
    roleId: 'role_custom_revoked',
    permissions: ['result_view', 'sop_view'],
    customPermissions: [] as string[],
  };
  assert.equal(canViewResults(migratedWithStalePerms, []), false);
  assert.equal(canViewUnfinishedBatches(migratedWithStalePerms, []), false);
  assert.equal(canViewResults(migratedWithStalePerms, ['result_view']), true);
  assert.equal(canViewUnfinishedBatches(migratedWithStalePerms, ['result_view']), false);
  assert.equal(
    canViewResults({ ...migratedWithStalePerms, customPermissions: ['result_view'] }, []),
    true
  );
  assert.equal(
    canViewUnfinishedBatches({ ...migratedWithStalePerms, customPermissions: ['result_view'] }, []),
    false
  );

  // Verify server endpoints fail closed with 403 SCOPE_FORBIDDEN before touching Firestore
  let touchedDb = false;
  const fakeDb = new Proxy({}, { get() { touchedDb = true; throw new Error('Firestore should not be read'); } }) as never;
  const restrictedSession = { db: fakeDb, namespace: 'ns', uid: 'u1', secret: 's'.repeat(32), canViewUnfinished: false };
  const defaultSession = { db: fakeDb, namespace: 'ns', uid: 'u1', secret: 's'.repeat(32) };

  await assert.rejects(
    listBatches({ method: 'GET', headers: {}, query: { from: '2026-12-01', to: '2026-12-05', scope: 'unfinished' } }, restrictedSession),
    { status: 403, code: 'SCOPE_FORBIDDEN' }
  );
  await assert.rejects(
    listBatches({ method: 'GET', headers: {}, query: { from: '2026-12-01', to: '2026-12-05', scope: 'unfinished' } }, defaultSession),
    { status: 403, code: 'SCOPE_FORBIDDEN' }
  );
  await assert.rejects(batchDetail(restrictedSession, 'req-1', 'approved'), { status: 403, code: 'SCOPE_FORBIDDEN' });
  await assert.rejects(batchDetail(defaultSession, 'req-1', 'approved'), { status: 403, code: 'SCOPE_FORBIDDEN' });
  assert.equal(touchedDb, false);
});

test('SOP catalog returns allowlisted id/name pairs only and excludes soft-deleted SOPs', async () => {
  const docs = [
    { id: 'SOP-03', data: () => ({ name: 'Trifluralin GC-MS', formulas: 'secret' }) },
    { id: 'SOP-01', data: () => ({ name: 'Fipronil', _isDeleted: false }) },
    { id: 'SOP-DEL', data: () => ({ name: 'Deleted SOP', _isDeleted: true }) },
  ];
  const fakeDb = {
    collection: (path: string) => {
      assert.equal(path, 'artifacts/ns/sops');
      return {
        select: (...fields: string[]) => {
          assert.deepEqual(fields, ['name', '_isDeleted']);
          return { limit: () => ({ get: async () => ({ size: docs.length, docs }) }) };
        },
      };
    },
  } as never;
  const result = await listCatalog({ db: fakeDb, namespace: 'ns', uid: 'u1', secret: 's'.repeat(32) });
  assert.deepEqual(result.sops, [
    { id: 'SOP-01', name: 'Fipronil' },
    { id: 'SOP-03', name: 'Trifluralin GC-MS' },
  ]);
  assert.equal(JSON.stringify(result).includes('secret'), false);
});

test('effective date uses precedence and Vietnam midnight', () => {
  assert.equal(validDate('2026-02-29'), false);
  assert.equal(validDate('2024-02-29'), true);
  const instant = new Date('2026-12-02T17:00:00Z');
  assert.deepEqual(effectiveDate({ analysisDate: '2026-12-01', approvedAt: instant }), { date: '2026-12-01', source: 'analysisDate' });
  assert.deepEqual(effectiveDate({ approvedAt: { toDate: () => instant } }), { date: '2026-12-03', source: 'approvedAt' });
  assert.deepEqual(effectiveDate({ approvedAt: new Date(instant.getTime() - 1) }), { date: '2026-12-02', source: 'approvedAt' });
  assert.deepEqual(effectiveDate({ analysisDate: 'invalid', timestamp: instant }), { date: '2026-12-03', source: 'timestamp' });
  assert.equal(effectiveDate({}), null);
});

test('list DTO excludes raw grid, inputs, locks and QC metadata', () => {
  const data = { inputs: { batchCode: 'B1', secret: 'hidden' }, sampleList: ['S1', 'S1', 'QC_1'], analysisResult: { secret: 'hidden' },
    lockedBy: 'hidden', sopName: 'SOP A', targetNames: { id: 'Chỉ tiêu A' } };
  const dto = batchItem('r1', data);
  assert.equal(dto.sampleCount, 1);
  assert.equal(dto.batchCode, 'B1');
  assert.equal(JSON.stringify(dto).includes('hidden'), false);
  assert.equal(matchesMetadata('r1', data, 's1'), true);
  assert.equal(matchesMetadata('r1', data, 'chỉ tiêu a'), true);
  assert.equal(matchesMetadata('r1', data, 'qc_1'), false);
});

test('structured metadata uses exact values, OR within groups and AND across groups', () => {
  const groups = { samples: ['s1', 's2'], batches: ['b-10'], sops: ['sop-03'], targets: ['chỉ tiêu a'] };
  const matching = { sampleList: ['S2'], inputs: { batchCode: 'B-10' }, sopId: 'SOP-03', targetNames: { a: 'Chỉ tiêu A' } };
  assert.equal(matchesGroups('first', matching, groups), true);
  assert.equal(matchesGroups('second', { ...matching, sampleList: ['S1'] }, groups), true);
  assert.equal(matchesGroups('first', { ...matching, sampleList: ['S20'] }, groups), false);
  assert.equal(matchesGroups('first', { ...matching, sopId: 'SOP-04' }, groups), false);
  assert.equal(matchesGroups('first', { ...matching, targetNames: {} }, groups), false);
});

test('catalog target IDs match legacy snapshots and exclude unselected SOP targets', () => {
  const groups = { samples: [], batches: [], sops: [], targets: ['chloramphenicol'] };
  const targetNames = { chloramphenicol: 'Chloramphenicol (CAP)', florfenicol: 'Florfenicol' };
  assert.equal(matchesGroups('legacy', { targetNames }, groups), true);
  assert.equal(matchesGroups('selected', { targetIds: ['chloramphenicol'], targetNames }, groups), true);
  assert.equal(matchesGroups('other', { targetIds: ['florfenicol'], targetNames }, groups), false);
  assert.equal(matchesGroups('other', { targetIds: ['florfenicol'], targetNames }, { ...groups, targets: ['chloramphenicol (cap)'] }), false);
  assert.equal(matchesGroups('selected', { targetIds: ['chloramphenicol'], targetNames }, { ...groups, targets: ['chloramphenicol (cap)'] }), true);
});

test('publication requires explicit scope and rejects PDF conflicts and raw backups', () => {
  const pdf = 'https://drive.google.com/file/d/abcdefghijk/view';
  const report = { version: 2, status: 'completed', includedSamples: ['S1'], pdfUrl: pdf, resultDataBackup: { secret: true } };
  const allowed = new Set(['S1']);
  const dto = publication('master', 'group', 'v2_group', report, allowed);
  assert.deepEqual(dto, { ownerRequestId: 'master', seriesId: 'group', historyId: 'v2_group', version: 2, samples: ['S1'],
    pdfUrl: pdf, publishedAt: null, stale: false, sourceKind: 'pdf-only' });
  assert.equal(publication('master', 'group', null, { ...report, includedSamples: ['S1', 'S2'] }, allowed), null);
  assert.equal(publication('master', 'group', null, { ...report, includedSamples: [] }, allowed), null);
  assert.equal(publication('master', 'group', null, { ...report, pdfViewUrl: 'https://drive.google.com/file/d/differentid/view' }, allowed)?.pdfUrl, null);
  assert.equal(publication('master', 'group', null, { ...report, pdfUrl: 'javascript:alert(1)' }, allowed)?.pdfUrl, null);
  assert.equal(publication('master', 'group', null, { ...report, status: 'stale' }, allowed)?.stale, true);
});

test('cursor is bound to identity, namespace, filters and cannot be modified', () => {
  const secret = 'fixture-secret-32-characters-long';
  const binding = cursorBinding('uid', 'namespace', ['batches', '2026-12-01']);
  const position = { date: '2026-12-01', id: 'filtered-record' };
  const cursor = encodeCursor(secret, binding, position);
  assert.deepEqual(decodeCursor(secret, binding, cursor), position);
  assert.equal(Buffer.from(cursor.slice(3), 'base64url').includes('filtered-record'), false);
  assert.throws(() => decodeCursor(secret, cursorBinding('other', 'namespace', ['batches', '2026-12-01']), cursor));
  assert.throws(() => decodeCursor(secret, cursorBinding('uid', 'other', ['batches', '2026-12-01']), cursor));
  assert.throws(() => decodeCursor(secret, cursorBinding('uid', 'namespace', ['batches', '2026-12-02']), cursor));
  assert.throws(() => decodeCursor(secret, binding, 'x' + cursor));
  assert.throws(() => decodeCursor(secret, binding, cursor.slice(0, 60) + (cursor[60] === 'A' ? 'B' : 'A') + cursor.slice(61)));
  for (const id of ['../other', 'a/b', 'a\\b', '.', '..', '']) assert.equal(validId(id), false);
});

test('current publication links only to history with matching owner, series, version, PDF and sample scope', () => {
  const current = publication('owner', 'group', null, { version: 2, includedSamples: ['S1', 'S2'],
    pdfUrl: 'https://drive.google.com/file/d/abcdefghijk/view', publishedAt: '2026-12-01T00:00:00Z' }, new Set(['S1', 'S2']))!;
  const historical = { ...current, historyId: 'v2_group', samples: ['S2', 'S1'] };
  assert.equal(samePublication(current, historical), true);
  for (const mismatch of [{ ownerRequestId: 'other' }, { seriesId: 'other' }, { version: 1 }, { pdfUrl: null },
    { samples: ['S1'] }, { samples: ['S1', 'S3'] }, { stale: true }, { publishedAt: '2026-12-02T00:00:00Z' }]) {
    assert.equal(samePublication(current, { ...historical, ...mismatch }), false);
  }
});

test('master publication scope requires every child to be eligible, reciprocal and non-nested', () => {
  const master = { status: 'completed', isVirtualMaster: true, childRequestIds: ['a', 'b'], sampleList: ['S1', 'S2'] };
  const a = { status: 'completed', parentMasterId: 'm', sampleList: ['S1'] };
  const b = { status: 'completed', parentMasterId: 'm', sampleList: ['S2'] };
  const members = masterMembers('m', master, 20)!;
  assert.deepEqual(members, ['a', 'b']);
  assert.deepEqual(verifiedMasterScope('m', master, members, new Map([['a', a], ['b', b]])), new Set(['S1', 'S2']));
  assert.equal(verifiedMasterScope('m', master, members, new Map([['a', a]])), null);
  for (const invalid of [{ ...b, status: 'draft' }, { ...b, _isDeleted: true }, { ...b, parentMasterId: 'other' },
    { ...b, isVirtualMaster: true }, { ...b, childRequestIds: ['nested'] }, { ...b, sampleList: ['S3'] }]) {
    assert.equal(verifiedMasterScope('m', master, members, new Map([['a', a], ['b', invalid]])), null);
  }
  for (const childRequestIds of [['a', 'a'], ['a', 2], ['m'], ['a/b'], []]) {
    assert.equal(masterMembers('m', { ...master, childRequestIds }, 20), null);
  }
  assert.equal(masterMembers('m', master, 1), null);
});

test('sample publications match exact sample codes, keep reruns separate, exclude uncovered group reports, and preserve allowlist', () => {
  assert.equal(normalizeSampleCode('  L2207  '), 'l2207');
  assert.equal(hasExactSample({ sampleList: ['L2207', 'QC_Blank'] }, 'l2207'), true);
  assert.equal(hasExactSample({ sampleList: ['L22070'] }, 'l2207'), false);
  assert.equal(hasExactSample({ sampleList: ['QC_Blank'] }, 'qc_blank'), false);

  const pdfA = 'https://drive.google.com/file/d/pdfGroupA0001/view';
  const pdfB = 'https://drive.google.com/file/d/pdfGroupB0001/view';
  const pdfRerun = 'https://drive.google.com/file/d/pdfRerun00001/view';

  const batch1 = batchItem('req-1', {
    status: 'completed',
    analysisDate: '2026-12-01',
    sopId: 'SOP-03',
    sopName: 'Trifluralin GC-MS',
    user: 'KTV An',
    inputs: { batchCode: 'M-01', secret: 'hidden' },
    sampleList: ['L2207', 'L2208'],
  });
  const batch2Rerun = batchItem('req-2', {
    status: 'completed',
    analysisDate: '2026-12-04',
    sopId: 'SOP-03',
    sopName: 'Trifluralin GC-MS',
    user: 'KTV Binh',
    inputs: { batchCode: 'M-02-RERUN' },
    sampleList: ['L2207'],
  });

  const groupA = publication('req-1', 'groupA', null, {
    version: 2,
    prefix: 'A',
    includedSamples: ['L2207'],
    pdfUrl: pdfA,
    publishedAt: '2026-12-02T09:00:00Z',
    resultDataBackup: { secret: 'do-not-leak' },
  }, new Set(['L2207', 'L2208']))!;
  const groupB = publication('req-1', 'groupB', null, {
    version: 1,
    prefix: 'B',
    includedSamples: ['L2208'],
    pdfUrl: pdfB,
    publishedAt: '2026-12-02T09:05:00Z',
  }, new Set(['L2207', 'L2208']))!;
  const rerunPub = publication('req-2', 'all', null, {
    version: 1,
    prefix: 'ALL',
    includedSamples: ['L2207'],
    pdfUrl: pdfRerun,
    publishedAt: '2026-12-05T10:00:00Z',
  }, new Set(['L2207']))!;

  const row1 = samplePublicationRow(batch1, groupA, 'l2207');
  assert.ok(row1);
  assert.equal(row1.requestId, 'req-1');
  assert.equal(row1.batchCode, 'M-01');
  assert.equal(row1.version, 2);
  assert.equal(row1.groupLabel, 'Nhóm A');
  assert.equal(row1.pdfUrl, pdfA);
  assert.equal(row1.isMasterPublication, false);
  assert.equal(JSON.stringify(row1).includes('hidden'), false);
  assert.equal(JSON.stringify(row1).includes('do-not-leak'), false);

  // Group B does not include L2207 -> excluded!
  assert.equal(samplePublicationRow(batch1, groupB, 'l2207'), null);

  // Rerun in another batch produces a separate rowKey!
  const row2 = samplePublicationRow(batch2Rerun, rerunPub, 'l2207');
  assert.ok(row2);
  assert.notEqual(row2.rowKey, row1.rowKey);
  assert.equal(row2.batchCode, 'M-02-RERUN');
  assert.equal(row2.version, 1);

  // Master publication flag
  const masterRow = samplePublicationRow(batch1, { ...groupA, ownerRequestId: 'master-1' }, 'l2207');
  assert.equal(masterRow?.isMasterPublication, true);
  const sameMasterRow = samplePublicationRow(batch2Rerun, { ...groupA, ownerRequestId: 'master-1' }, 'l2207');
  assert.equal(sameMasterRow?.rowKey, masterRow?.rowKey);
  assert.notEqual(samplePublicationRow(batch1, { ...groupA, version: 3 }, 'l2207')?.rowKey, row1.rowKey);
  assert.notEqual(samplePublicationRow(batch1, { ...groupA, seriesId: 'other' }, 'l2207')?.rowKey, row1.rowKey);
  assert.notEqual(samplePublicationRow(batch1, { ...groupA, ownerRequestId: 'req-2' }, 'l2207')?.rowKey, row1.rowKey);
  assert.equal(samplePublicationRow(batch1, groupA, 'l2207', true)?.isMasterPublication, true);
});
