import { configuredBackupAppId } from './backup-contract.js';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { initializeFirebaseAdminIfNeeded } from './firebase-admin.js';
import { sendFirestoreQuotaError } from './firestore-quota.js';
import type { VercelRequest, VercelResponse } from './vercel-types.js';

// Same boundary as isApprovedUser in firestore.rules. Google enforces the file ACL.
export function approvedDriveProfile(profile?: Record<string, unknown>): boolean {
  return !!profile && profile['accountAnonymizedAt'] == null &&
    (profile['role'] === 'manager' || profile['role'] === 'staff' || profile['role'] === 'viewer');
}

export async function requireDriveActor(req: VercelRequest, res: VercelResponse): Promise<string | null> {
  const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
  if (token) {
    try {
      initializeFirebaseAdminIfNeeded();
      const { uid } = await getAuth().verifyIdToken(token, true);
      const appId = configuredBackupAppId();
      const profile = await getFirestore().doc(`artifacts/${appId}/users/${uid}`).get();
      if (approvedDriveProfile(profile.data())) return uid;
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
