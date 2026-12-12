import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  hasInvalidProtectedAdminState,
  isManagerProfile,
  isProtectedAdminProfile,
  isSuperAdminProfile,
  resolveEffectiveUserPermissions,
} from './access-control';

describe('access control profile invariants', () => {
  it('treats Manager as the canonical administrative role', () => {
    assert.equal(isManagerProfile({ role: 'manager' }), true);
    assert.equal(isManagerProfile({ role: 'staff' }), false);
    assert.equal(isManagerProfile(null), false);
  });

  it('requires both Manager role and protected marker for Superadmin', () => {
    assert.equal(isSuperAdminProfile({ role: 'manager', protectedAdmin: true }), true);
    assert.equal(isSuperAdminProfile({ role: 'manager', protectedAdmin: false }), false);
    assert.equal(isSuperAdminProfile({ role: 'staff', protectedAdmin: true }), false);
  });

  it('keeps the raw protection marker distinguishable from valid Superadmin state', () => {
    const malformed = { role: 'staff' as const, protectedAdmin: true };
    assert.equal(isProtectedAdminProfile(malformed), true);
    assert.equal(hasInvalidProtectedAdminState(malformed), true);
    assert.equal(hasInvalidProtectedAdminState({ role: 'manager', protectedAdmin: true }), false);
  });

  it('does not revive stale static profile.permissions when staff has an assigned roleId whose role is empty or deleted', () => {
    const staleStaff = {
      role: 'staff' as const,
      roleId: 'role_result_only',
      permissions: ['result_view', 'sop_view'],
      customPermissions: [] as string[],
    };
    // Empty role permissions must NOT revive stale static permissions
    assert.deepEqual(resolveEffectiveUserPermissions(staleStaff, { role_result_only: [] }), []);
    // Deleted / missing role config doc must NOT revive stale static permissions
    assert.deepEqual(resolveEffectiveUserPermissions(staleStaff, {}), []);
    // Updated role with only result_view must drop stale sop_view
    assert.deepEqual(resolveEffectiveUserPermissions(staleStaff, { role_result_only: ['result_view'] }), ['result_view']);
    // Custom permissions still apply alongside dynamic role
    assert.deepEqual(
      resolveEffectiveUserPermissions({ ...staleStaff, customPermissions: ['inventory_view'] }, { role_result_only: [] }),
      ['inventory_view']
    );
    // True legacy staff without roleId retains union of static permissions and customPermissions
    assert.deepEqual(
      resolveEffectiveUserPermissions(
        { role: 'staff', permissions: ['result_view'], customPermissions: ['sop_view'] },
        {}
      ),
      ['sop_view', 'result_view']
    );
    // System role uses default fallback ONLY when unseeded (key absent), NEVER when explicitly emptied to []
    const unseededDefault = resolveEffectiveUserPermissions(
      { role: 'staff', roleId: 'role_staff_default', permissions: ['result_view'], customPermissions: ['result_view'] },
      {}
    );
    assert.equal(unseededDefault.includes('sop_view'), true);
    assert.equal(unseededDefault.includes('result_view'), true);
    const emptiedDefault = resolveEffectiveUserPermissions(
      { role: 'staff', roleId: 'role_staff_default', permissions: ['result_view', 'sop_view'], customPermissions: ['result_view'] },
      { role_staff_default: [] }
    );
    assert.deepEqual(emptiedDefault, ['result_view']);
    assert.deepEqual(resolveEffectiveUserPermissions({ role: 'staff', roleId: 'constructor', permissions: ['result_view'] }, {}), []);
    assert.deepEqual(resolveEffectiveUserPermissions({ role: 'staff', roleId: ' ', permissions: ['result_view'] }, {}), []);
    assert.deepEqual(resolveEffectiveUserPermissions({ role: 'staff', customPermissions: ['*', 'result_view'] }, {}), ['result_view']);
  });
});
