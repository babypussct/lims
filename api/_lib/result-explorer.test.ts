import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batchItem, canViewResults, cursorBinding, decodeCursor, effectiveDate, eligible, encodeCursor, masterMembers, matchesGroups, matchesMetadata, publication, samePublication, validDate, validId, verifiedMasterScope } from './result-explorer.js';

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
  const staff = { role: 'staff' };
  assert.equal(canViewResults(staff, ['result_view']), true);
  assert.equal(canViewResults({ ...staff, customPermissions: ['result_view'] }, []), true);
  assert.equal(canViewResults({ ...staff, permissions: ['result_view'] }, []), true);
  assert.equal(canViewResults({ ...staff, permissions: ['result_view'] }, ['sop_view']), false);
  assert.equal(canViewResults(staff, ['sop_view', 'report_view', 'batch_run']), false);
  assert.equal(canViewResults({ role: 'manager' }, []), true);
  assert.equal(canViewResults({ role: 'manager', protectedAdmin: true }, []), true);
  for (const profile of [{ role: 'viewer' }, { role: 'pending' }, { ...staff, active: false }, { ...staff, disabled: true }, { ...staff, protectedAdmin: true }]) {
    assert.equal(canViewResults(profile, ['result_view']), false);
  }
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
