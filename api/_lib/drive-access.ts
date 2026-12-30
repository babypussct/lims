import { configuredBackupAppId } from './backup-contract.js';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { initializeFirebaseAdminIfNeeded } from './firebase-admin.js';
import { sendFirestoreQuotaError } from './firestore-quota.js';
import { isStandardsAccount, userHasAnyPermission } from './activity-notification-dispatch.js';
import type { VercelRequest, VercelResponse } from './vercel-types.js';

// Same boundary as isApprovedUser in firestore.rules. Google enforces the file ACL.
export function approvedDriveProfile(profile?: Record<string, unknown>): boolean {
  return !!profile && profile['accountAnonymizedAt'] == null &&
    (profile['role'] === 'manager' || profile['role'] === 'staff' || profile['role'] === 'viewer');
}

/**
 * Connecting Google Drive is also how a certificate is uploaded, so a
 * standards-only account that edits standards may do it. Downloading through
 * LIMS stays on approvedDriveProfile.
 */
export function canConnectDrive(profile?: Record<string, unknown>): boolean {
  return approvedDriveProfile(profile) || (!!profile && profile['accountAnonymizedAt'] == null &&
    isStandardsAccount(profile) && userHasAnyPermission(profile, [], ['standard_edit']));
}

export function requireDriveConnection(req: VercelRequest, res: VercelResponse): Promise<string | null> {
  return requireDriveActor(req, res, canConnectDrive);
}

export async function requireDriveActor(
  req: VercelRequest, res: VercelResponse, allowed: typeof approvedDriveProfile = approvedDriveProfile,
): Promise<string | null> {
  const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
  if (token) {
    try {
      initializeFirebaseAdminIfNeeded();
      const { uid } = await getAuth().verifyIdToken(token, true);
      const appId = configuredBackupAppId();
      const profile = await getFirestore().doc(`artifacts/${appId}/users/${uid}`).get();
      if (allowed(profile.data())) return uid;
      res.status(403).json({ error: 'drive_access_denied' });
      return null;
    } catch (error) {
      // Do not send credentials, SDK errors or profile details to the client.
      if (sendFirestoreQuotaError(res, error)) return null;
    }
  }
  res.status(401).json({ error: 'lims_auth_required' });
  return null;
}
