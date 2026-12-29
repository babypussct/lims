import { timingSafeEqual } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentData, type Firestore } from 'firebase-admin/firestore';
import { initializeFirebaseAdminIfNeeded } from '../firebase-admin.js';
import { configuredBackupAppId } from '../backup-contract.js';
import { sendFirestoreQuotaError } from '../firestore-quota.js';
import { fallbackRolePermissions } from '../activity-notification-dispatch.js';
import type { VercelRequest, VercelResponse } from '../vercel-types.js';

export const QC_SPIKE_PERMISSION_SCOPE = 'sop_workspace';

export interface QcSpikeAuthSession {
  uid: string;
  email?: string;
  appId: string;
  permissionScope: string;
  isManager: boolean;
  canAdminSync: boolean;
  isCron: boolean;
  db: Firestore;
  profile?: DocumentData;
}

export function resolveStaffPermissions(
  profile: Record<string, unknown>,
  rolePermissions: readonly string[] = [],
): string[] {
  const custom = Array.isArray(profile['customPermissions'])
    ? profile['customPermissions'].filter((v): v is string => typeof v === 'string')
    : [];
  const roleId = typeof profile['roleId'] === 'string' ? profile['roleId'] : '';
  if (roleId) {
    return [...new Set([...rolePermissions, ...custom])];
  }
  const legacy = Array.isArray(profile['permissions'])
    ? profile['permissions'].filter((v): v is string => typeof v === 'string')
    : [];
  return [...new Set([...custom, ...legacy])];
}

/**
 * Mirrors Firestore Rules `canUseSopWorkspace(appId)`:
 * active `manager`, or active `staff` with `sop_view` permission; non-anonymized.
 * Viewers, pending users, missing profiles, and anonymized accounts are denied.
 */
export function canAccessQcSpikeArchive(
  profile: Record<string, unknown> | null | undefined,
  rolePermissions: readonly string[] = [],
): { allowed: boolean; isManager: boolean; canAdminSync: boolean } {
  if (!profile || profile['accountAnonymizedAt'] != null) {
    return { allowed: false, isManager: false, canAdminSync: false };
  }
  const role = profile['role'];
  if (role === 'manager') {
    return { allowed: true, isManager: true, canAdminSync: true };
  }
  if (role === 'staff') {
    const perms = resolveStaffPermissions(profile, rolePermissions);
    return {
      allowed: perms.includes('sop_view'),
      isManager: false,
      canAdminSync: perms.includes('system_manage'),
    };
  }
  return { allowed: false, isManager: false, canAdminSync: false };
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.byteLength === bufB.byteLength && timingSafeEqual(bufA, bufB);
}

export async function authorizeQcSpikeRequest(
  req: VercelRequest,
  res: VercelResponse,
  options: { requireAdmin?: boolean; allowCron?: boolean; cronOnly?: boolean } = {},
  deps?: {
    verifyIdToken?: (token: string) => Promise<{ uid: string; email?: string }>;
    getDb?: () => Firestore;
    appId?: string;
    cronSecret?: string;
    vercelCronSecret?: string;
  },
): Promise<QcSpikeAuthSession | null> {
  const appId = deps?.appId ?? configuredBackupAppId();
  const requestedApp = typeof req.query['appId'] === 'string' ? req.query['appId'].trim() : '';
  if (requestedApp && requestedApp !== appId) {
    res.status(403).json({ error: 'Không được phép truy cập phạm vi ứng dụng khác.' });
    return null;
  }

  // Optional cron secret strictly for scheduled sync operations (never for read endpoints).
  const cronSecret = deps?.cronSecret ?? process.env['LIMS_QC_SPIKE_CRON_SECRET']?.trim() ?? '';
  const cronHeader = typeof req.headers?.['x-qc-spike-cron-secret'] === 'string'
    ? req.headers['x-qc-spike-cron-secret'].trim()
    : '';
  // Vercel Cron signs its own calls with CRON_SECRET; only the scheduled endpoint accepts it.
  const vercelSecret = deps?.vercelCronSecret ?? process.env['CRON_SECRET']?.trim() ?? '';
  const scheduled = options.cronOnly === true && !!vercelSecret
    && timingSafeMatch(req.headers?.authorization || '', `Bearer ${vercelSecret}`);
  if (options.cronOnly && !scheduled) {
    res.status(401).json({ error: 'Unauthorized' });
    return null;
  }
  if (scheduled || (options.allowCron && cronSecret && cronHeader && timingSafeMatch(cronHeader, cronSecret))) {
    if (!deps?.getDb) initializeFirebaseAdminIfNeeded();
    return {
      uid: 'system-cron',
      appId,
      permissionScope: QC_SPIKE_PERMISSION_SCOPE,
      isManager: true,
      canAdminSync: true,
      isCron: true,
      db: deps?.getDb ? deps.getDb() : getFirestore(),
    };
  }

  const header = req.headers?.authorization || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!idToken) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để truy cập kho lịch sử QC Spike.' });
    return null;
  }

  let decoded: { uid: string; email?: string };
  try {
    if (deps?.verifyIdToken) {
      decoded = await deps.verifyIdToken(idToken);
    } else {
      initializeFirebaseAdminIfNeeded();
      // checkRevoked = true so revoked sessions are immediately blocked (ST13).
      decoded = await getAuth().verifyIdToken(idToken, true);
    }
  } catch {
    res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ, đã hết hạn hoặc đã bị thu hồi.' });
    return null;
  }

  try {
    return await authorizeQcSpikeProfile(decoded, res, options, appId, deps?.getDb ? deps.getDb() : getFirestore());
  } catch (error) {
    if (sendFirestoreQuotaError(res, error)) return null;
    throw error;
  }
}

async function authorizeQcSpikeProfile(
  decoded: { uid: string; email?: string },
  res: VercelResponse,
  options: { requireAdmin?: boolean },
  appId: string,
  db: Firestore,
): Promise<QcSpikeAuthSession | null> {
  const profileSnap = await db.doc(`artifacts/${appId}/users/${decoded.uid}`).get();
  if (!profileSnap.exists) {
    res.status(403).json({ error: 'Tài khoản không thuộc namespace LIMS này.' });
    return null;
  }
  const profile = (profileSnap.data() || {}) as Record<string, unknown>;
  let rolePermissions: string[] = [];
  if (profile['role'] === 'staff') {
    const roleId = typeof profile['roleId'] === 'string' ? profile['roleId'] : '';
    if (roleId) {
      const roleDoc = await db.doc(`artifacts/${appId}/roles_config/${roleId}`).get();
      const configured = roleDoc.data()?.['permissions'];
      rolePermissions = roleDoc.exists
        ? (Array.isArray(configured) ? configured.filter((v): v is string => typeof v === 'string') : [])
        : fallbackRolePermissions(roleId);
    }
  }

  const access = canAccessQcSpikeArchive(profile, rolePermissions);
  if (!access.allowed) {
    res.status(403).json({ error: 'Tài khoản không có quyền xem dữ liệu QC Spike.' });
    return null;
  }
  if (options.requireAdmin && !access.canAdminSync) {
    res.status(403).json({ error: 'Chỉ quản trị viên được phép thực hiện thao tác đồng bộ/đối chiếu QC Spike.' });
    return null;
  }

  return {
    uid: decoded.uid,
    email: decoded.email,
    appId,
    permissionScope: QC_SPIKE_PERMISSION_SCOPE,
    isManager: access.isManager,
    canAdminSync: access.canAdminSync,
    isCron: false,
    db,
    profile,
  };
}
