/** Canonical account roles stored on `artifacts/{appId}/users/{uid}`. */
export type UserRole = 'manager' | 'staff' | 'viewer' | 'pending';

/**
 * Minimal profile shape needed for access-level checks.
 *
 * `protectedAdmin` is a trusted marker, not a fifth role. A Superadmin is
 * valid only when both invariants hold: `role === 'manager'` and
 * `protectedAdmin === true`.
 */
export interface AccessProfile {
  role?: UserRole | null;
  protectedAdmin?: boolean | null;
}

export function isManagerProfile(profile: AccessProfile | null | undefined): boolean {
  return profile?.role === 'manager';
}

export function isProtectedAdminProfile(profile: AccessProfile | null | undefined): boolean {
  return profile?.protectedAdmin === true;
}

export function isSuperAdminProfile(profile: AccessProfile | null | undefined): boolean {
  return isManagerProfile(profile) && isProtectedAdminProfile(profile);
}

export function hasInvalidProtectedAdminState(profile: AccessProfile | null | undefined): boolean {
  return isProtectedAdminProfile(profile) && !isManagerProfile(profile);
}

export interface EffectivePermissionProfile extends AccessProfile {
  roleId?: string | null;
  permissions?: readonly string[] | null;
  customPermissions?: readonly string[] | null;
}

export const DEFAULT_SYSTEM_ROLE_PERMISSIONS: Readonly<Record<string, readonly string[]>> = {
  role_staff_default: ['inventory_view', 'standard_view', 'sop_view', 'recipe_view', 'standard_request'],
  role_lab_technician: ['inventory_view', 'inventory_edit', 'standard_view', 'recipe_view', 'sop_view', 'batch_run', 'standard_request'],
  role_qc_lead: [
    'inventory_view', 'inventory_edit', 'standard_view', 'standard_edit', 'standard_approve',
    'standard_log_view', 'standard_log_delete', 'recipe_view', 'recipe_edit', 'sop_view',
    'sop_edit', 'sop_approve', 'batch_run', 'report_view',
  ],
};

export function fallbackSystemRolePermissions(roleId: string): readonly string[] {
  return Object.prototype.hasOwnProperty.call(DEFAULT_SYSTEM_ROLE_PERMISSIONS, roleId)
    ? DEFAULT_SYSTEM_ROLE_PERMISSIONS[roleId] : [];
}

/**
 * Authoritative staff permission resolution aligned with backend APIs and Firestore Rules.
 * - Staff WITH `roleId`: `roles_config[roleId]` (or system default fallback ONLY when the
 *   system role doc has not been seeded yet — NEVER when present as `[]`) union `customPermissions`.
 *   Legacy static `profile.permissions` is NEVER used when `roleId` is assigned.
 * - Legacy staff WITHOUT `roleId`: union of `customPermissions` and `profile.permissions`.
 */
export function resolveEffectiveUserPermissions(
  profile: EffectivePermissionProfile | null | undefined,
  rolesConfig: Readonly<Record<string, readonly string[] | undefined>>
): string[] {
  if (!profile) return [];
  if (isManagerProfile(profile)) return ['*'];
  if (profile.role !== 'staff') return [];

  const roleId = typeof profile.roleId === 'string' ? profile.roleId : '';
  const customPerms = Array.isArray(profile.customPermissions) ? profile.customPermissions : [];

  if (roleId) {
    const hasConfiguredRole = Object.prototype.hasOwnProperty.call(rolesConfig, roleId) && rolesConfig[roleId] !== undefined;
    const rolePerms = hasConfiguredRole
      ? (rolesConfig[roleId] ?? [])
      : fallbackSystemRolePermissions(roleId);
    return Array.from(new Set([...rolePerms, ...customPerms].filter(p => typeof p === 'string' && p !== '*')));
  }

  const legacyPerms = Array.isArray(profile.permissions) ? profile.permissions : [];
  return Array.from(new Set([...customPerms, ...legacyPerms].filter(p => typeof p === 'string' && p !== '*')));
}
