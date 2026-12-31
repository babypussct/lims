/** Canonical account roles stored on `artifacts/{appId}/users/{uid}`. */
export type UserRole = 'manager' | 'staff' | 'viewer' | 'pending' | 'standards';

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

/**
 * A standards-only account. It is a role of its own rather than a flag on
 * `staff`, so every check written for the other roles (Firestore Rules, API,
 * Apps Script, cached older clients) denies it unless it is opened on purpose.
 */
export function isStandardsAccountProfile(profile: AccessProfile | null | undefined): boolean {
  return profile?.role === 'standards';
}

/** Permission ceiling of a standards-only account. Anything else granted to it is ignored. */
export const STANDARDS_ACCOUNT_PERMISSIONS: readonly string[] = [
  'standard_view', 'standard_request', 'standard_edit', 'standard_approve', 'standard_log_view',
];

export interface StandardsAccountPreset {
  id: 'lookup' | 'requester' | 'storekeeper' | 'approver';
  label: string;
  description: string;
  permissions: readonly string[];
}

export const STANDARDS_ACCOUNT_PRESETS: readonly StandardsAccountPreset[] = [
  { id: 'lookup', label: 'Tra cứu', description: 'Chỉ xem danh mục chất chuẩn.', permissions: ['standard_view'] },
  { id: 'requester', label: 'Người dùng', description: 'Xem danh mục, đăng ký mượn và báo trả.', permissions: ['standard_view', 'standard_request'] },
  { id: 'storekeeper', label: 'Thủ kho', description: 'Nhập và sửa chuẩn, nhận trả, đếm kiểm kê. Không duyệt và giao chuẩn.', permissions: ['standard_view', 'standard_request', 'standard_edit', 'standard_log_view'] },
  { id: 'approver', label: 'Người duyệt', description: 'Duyệt và giao chuẩn, nhận trả, chốt kiểm kê. Không tự duyệt cho mình.', permissions: ['standard_view', 'standard_request', 'standard_approve', 'standard_log_view'] },
];

/** The preset matching exactly these permissions, or null for a hand-made combination. */
export function findStandardsAccountPreset(permissions: readonly string[] | null | undefined): StandardsAccountPreset | null {
  const granted = new Set(permissions ?? []);
  return STANDARDS_ACCOUNT_PRESETS.find(preset =>
    preset.permissions.length === granted.size && preset.permissions.every(permission => granted.has(permission))) ?? null;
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
 * - Standards-only account: `customPermissions` cut down to STANDARDS_ACCOUNT_PERMISSIONS.
 * - Legacy staff WITHOUT `roleId`: union of `customPermissions` and `profile.permissions`.
 */
export function resolveEffectiveUserPermissions(
  profile: EffectivePermissionProfile | null | undefined,
  rolesConfig: Readonly<Record<string, readonly string[] | undefined>>
): string[] {
  if (!profile) return [];
  if (isManagerProfile(profile)) return ['*'];
  if (isStandardsAccountProfile(profile)) {
    const granted = Array.isArray(profile.customPermissions) ? profile.customPermissions : [];
    return STANDARDS_ACCOUNT_PERMISSIONS.filter(permission => granted.includes(permission));
  }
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
