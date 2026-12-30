import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actorMayDispatchContract,
  getActivityDispatchContract,
  canonicalDispatchActionUrl,
  fallbackRolePermissions,
  resultStakeholderUids,
  standardCoaRequesterUids,
  standardRequesterUids,
  suppressActorUid,
  userHasAnyPermission,
  validateCanonicalDispatchEvent
} from './activity-notification-dispatch.js';
import { approvedDriveProfile, canConnectDrive } from './drive-access.js';

test('dispatch validation fails closed for unknown policy or forged classification', () => {
  const base = {
    eventId: 'evt-1', schemaVersion: 2, action: 'REQUEST_STANDARD',
    module: 'STANDARD', audience: 'STANDARD_VIEW', actorUid: 'user-a', actorName: 'Actor',
    activityVisible: true, details: 'request'
  };
  assert.equal(validateCanonicalDispatchEvent('evt-1', base).ok, true);
  assert.equal(validateCanonicalDispatchEvent('evt-1', { ...base, eventId: 'evt-2' }).ok, false);
  assert.equal(validateCanonicalDispatchEvent('evt-1', { ...base, audience: 'SYSTEM_ADMIN' }).ok, false);
  assert.equal(validateCanonicalDispatchEvent('evt-1', { ...base, action: 'UPDATE_STANDARD' }).ok, false);
  assert.equal(validateCanonicalDispatchEvent('evt-1', { ...base, actorName: '' }).ok, false);
  assert.equal(validateCanonicalDispatchEvent('evt-1', { ...base, activityVisible: false }).ok, false);
  assert.equal(validateCanonicalDispatchEvent('evt-1', { ...base, details: 'x'.repeat(2_001) }).ok, false);
});

test('recipient extraction uses UID fields only and never display names', () => {
  assert.deepEqual(resultStakeholderUids({
    createdByUid: 'user-a', assignedToUid: 'user-b', user: 'Display Name', requesterUid: 'user-a'
  }), ['user-a', 'user-b']);
  assert.deepEqual(standardRequesterUids({ requestedBy: 'user-c', requestedByName: 'Display Name' }), ['user-c']);
  assert.deepEqual(standardCoaRequesterUids([
    { lastCoaRequestedByUid: 'user-c', requestedByName: 'Display Name' },
    { lastCoaRequestedByUid: 'user-d' },
    { lastCoaRequestedByUid: 'user-c' }
  ]), ['user-c', 'user-d']);
});

test('permission resolution honors direct/custom/role permissions and manager override', () => {
  assert.equal(userHasAnyPermission({ role: 'staff', roleId: 'custom', permissions: ['inventory_view'] }, ['inventory_edit'], ['inventory_edit']), true);
  assert.equal(userHasAnyPermission({ role: 'staff', roleId: 'custom', permissions: ['inventory_edit'] }, [], ['inventory_edit']), false);
  assert.equal(userHasAnyPermission({ role: 'staff', permissions: ['inventory_view'] }, ['inventory_edit'], ['inventory_edit']), false);
  assert.equal(userHasAnyPermission({ role: 'staff', permissions: ['inventory_edit'], customPermissions: ['standard_view'] }, [], ['inventory_edit']), true);
  assert.equal(userHasAnyPermission({ role: 'viewer', permissions: ['standard_approve'] }, [], ['standard_approve']), false);
  assert.equal(userHasAnyPermission({ role: 'staff', customPermissions: ['user_manage'] }, [], ['user_manage']), true);
  assert.equal(userHasAnyPermission({ role: 'manager' }, [], ['anything']), true);
  assert.equal(userHasAnyPermission({ role: 'viewer', permissions: ['standard_view'] }, [], ['standard_approve']), false);
  assert.equal(fallbackRolePermissions('role_lab_technician').includes('inventory_edit'), true);
  const systemContract = getActivityDispatchContract('POST_SYSTEM_UPDATE');
  assert.ok(systemContract);
  assert.equal(actorMayDispatchContract({ role: 'staff', customPermissions: ['user_manage'] }, [], systemContract), false);
  assert.equal(actorMayDispatchContract({ role: 'staff', customPermissions: ['system_manage'] }, [], systemContract), true);
  assert.equal(actorMayDispatchContract({ role: 'manager' }, [], systemContract), true);
  const standardContract = getActivityDispatchContract('REQUEST_STANDARD');
  assert.ok(standardContract);
  assert.equal(actorMayDispatchContract({ role: 'staff', permissions: ['standard_view'] }, [], standardContract), false);
});

test('actor suppression and policy lookup are deterministic', () => {
  assert.deepEqual(suppressActorUid(['actor', 'user-b', 'user-b'], 'actor', true), ['user-b']);
  assert.equal(getActivityDispatchContract('PUBLISH_RESULT_REPORT')?.type, 'RESULT_PUBLISHED');
  assert.equal(getActivityDispatchContract('SAVE_RESULT_DRAFT'), null);
  assert.equal(canonicalDispatchActionUrl('PUBLISH_RESULT_REPORT', { requestId: 'REQ/1' }), '/results/REQ%2F1');
  assert.equal(canonicalDispatchActionUrl('APPROVE_REQUEST', { requestId: 'REQ/1' }), '/requests');
});

test('a standards-only account holds only what its own list grants inside the standards ceiling', () => {
  const profile = { role: 'standards', roleId: 'role_qc_lead', permissions: ['standard_edit'], customPermissions: ['standard_view', 'inventory_edit', 'user_manage'] };
  assert.equal(userHasAnyPermission(profile, [], ['standard_view']), true);
  for (const permission of ['standard_edit', 'standard_approve', 'inventory_edit', 'user_manage']) {
    assert.equal(userHasAnyPermission(profile, ['standard_approve'], [permission]), false, permission);
  }
  const systemContract = getActivityDispatchContract('POST_SYSTEM_UPDATE');
  assert.ok(systemContract);
  assert.equal(actorMayDispatchContract({ role: 'standards', customPermissions: ['system_manage'] }, [], systemContract), false);
});

test('Google Drive: only a storekeeper account may connect to upload a certificate, never download through LIMS', () => {
  const keeper = { role: 'standards', customPermissions: ['standard_view', 'standard_edit'] };
  assert.equal(canConnectDrive(keeper), true);
  assert.equal(approvedDriveProfile(keeper), false);
  assert.equal(canConnectDrive({ ...keeper, accountAnonymizedAt: '2026-12-08T00:00:00.000Z' }), false);
  assert.equal(canConnectDrive({ role: 'standards', customPermissions: ['standard_view', 'standard_approve'] }), false);
  assert.equal(canConnectDrive({ role: 'pending', customPermissions: ['standard_edit'] }), false);
  assert.equal(canConnectDrive(undefined), false);
  assert.equal(canConnectDrive({ role: 'staff' }), approvedDriveProfile({ role: 'staff' }));
});
