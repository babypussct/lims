import { requireDriveConnection } from '../../_lib/drive-access.js';
import { randomBytes } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../../_lib/vercel-types.js';
import { requireBackupAuthorization, type BackupAuthorization } from '../../_lib/backup-auth.js';
import { authorizeQcSpikeRequest } from '../../_lib/qc-spike/auth.js';
import {
  BACKUP_OAUTH_SCOPES, buildGoogleAuthorizeUrl, cookieHeader, DRIVE_SCOPES, encryptCookie,
  getValidGoogleSession, GOOGLE_STATE_COOKIE, OAuthState, QC_SPIKE_DRIVE_SCOPES, safeReturnTo
} from '../../_lib/google-oauth.js';

export interface GoogleOAuthStartDeps {
  authorizeDrive?: typeof requireDriveConnection;
  authorizeBackup: typeof requireBackupAuthorization;
  getSession: typeof getValidGoogleSession;
  authorizeQcSpike?: typeof authorizeQcSpikeRequest;
}

const DEFAULT_DEPS: GoogleOAuthStartDeps = {
  authorizeBackup: requireBackupAuthorization,
  getSession: getValidGoogleSession,
  authorizeQcSpike: authorizeQcSpikeRequest,
};

function readReturnTo(req: VercelRequest): unknown {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    const bodyReturnTo = (req.body as Record<string, unknown>)['returnTo'];
    if (bodyReturnTo !== undefined) return bodyReturnTo;
  } else if (typeof req.body === 'string' && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const bodyReturnTo = (parsed as Record<string, unknown>)['returnTo'];
        if (bodyReturnTo !== undefined) return bodyReturnTo;
      }
    } catch {
      // Fall back to query param.
    }
  }
  return req.query['returnTo'];
}

function isBackupStartRequest(req: VercelRequest): boolean {
  if (req.query['mode'] === 'backup') return true;
  const path = String(req.url || '').split('?')[0];
  return /\/backup-start\/?$/i.test(path);
}

function isQcSpikeStartRequest(req: VercelRequest): boolean {
  if (req.query['mode'] === 'qc-spike') return true;
  const path = String(req.url || '').split('?')[0];
  return /\/qc-spike-start\/?$/i.test(path);
}

export function createGoogleOAuthStartHandler(deps: GoogleOAuthStartDeps = DEFAULT_DEPS) {
  return async function handler(req: VercelRequest, res: VercelResponse) {
    res.setHeader('Allow', 'GET,POST,OPTIONS');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'OPTIONS') return res.status(204).end();

    const backupMode = isBackupStartRequest(req);
    const qcSpikeMode = isQcSpikeStartRequest(req);

    if (req.method === 'GET') {
      if (req.query['action'] === 'status') {
        try {
          const uid = await (deps.authorizeDrive ?? requireDriveConnection)(req, res);
          if (!uid) return;
          const session = await deps.getSession(req, res);
          return res.status(200).json({ authenticated: session?.actorUid === uid });
        } catch (error) {
          console.error('[OAuth] Status check failed:', error);
          return res.status(200).json({ authenticated: false });
        }
      }

      if (backupMode) {
        return res.status(403).json({
          error: 'Luồng OAuth sao lưu yêu cầu xác thực quản trị qua POST.'
        });
      }

      if (qcSpikeMode) {
        return res.status(403).json({
          error: 'Luồng OAuth kho QC Spike yêu cầu xác thực quản trị qua POST.'
        });
      }

      try {
        const state: OAuthState = {
          nonce: randomBytes(24).toString('base64url'),
          verifier: randomBytes(48).toString('base64url'),
          returnTo: safeReturnTo(req.query['returnTo']),
          createdAt: Date.now(),
          mode: 'drive',
        };
        res.setHeader('Set-Cookie', cookieHeader(GOOGLE_STATE_COOKIE, encryptCookie(state), 10 * 60));
        return res.redirect(302, buildGoogleAuthorizeUrl(req, state, DRIVE_SCOPES));
      } catch (error) {
        console.error('[OAuth] Cannot start Google authorization:', error);
        return res.status(500).json({ error: 'Google OAuth is not configured on the server.' });
      }
    }

    if (req.method === 'POST') {
      if (!backupMode && !qcSpikeMode && req.query['mode'] === 'drive') {
        const actorUid = await (deps.authorizeDrive ?? requireDriveConnection)(req, res);
        if (!actorUid) return;
        try {
          const state: OAuthState = {
            nonce: randomBytes(24).toString('base64url'), verifier: randomBytes(48).toString('base64url'),
            returnTo: safeReturnTo(readReturnTo(req)), createdAt: Date.now(), mode: 'drive', actorUid,
          };
          res.setHeader('Set-Cookie', cookieHeader(GOOGLE_STATE_COOKIE, encryptCookie(state), 10 * 60));
          return res.status(200).json({ authUrl: buildGoogleAuthorizeUrl(req, state, DRIVE_SCOPES) });
        } catch {
          return res.status(500).json({ error: 'drive_oauth_unavailable' });
        }
      }
      if (qcSpikeMode) {
        const authQc = deps.authorizeQcSpike ?? authorizeQcSpikeRequest;
        const session = await authQc(req, res, { requireAdmin: true });
        if (!session) return;

        try {
          const requestedReturnTo = readReturnTo(req);
          const state: OAuthState = {
            nonce: randomBytes(24).toString('base64url'),
            verifier: randomBytes(48).toString('base64url'),
            returnTo: safeReturnTo(requestedReturnTo ?? '/#/qc-spike'),
            createdAt: Date.now(),
            mode: 'qc-spike',
            actorUid: session.uid,
            appId: session.appId,
          };
          res.setHeader('Set-Cookie', cookieHeader(GOOGLE_STATE_COOKIE, encryptCookie(state), 10 * 60));
          return res.status(200).json({ authUrl: buildGoogleAuthorizeUrl(req, state, QC_SPIKE_DRIVE_SCOPES) });
        } catch (error) {
          console.error('[OAuth] Cannot start QC Spike Google authorization:', error);
          return res.status(500).json({ error: 'Google OAuth is not configured on the server.' });
        }
      }

      if (!backupMode) {
        return res.status(405).json({ error: 'Method Not Allowed' });
      }

      const authorization: BackupAuthorization | null = await deps.authorizeBackup(
        req,
        res,
        ['backup_create', 'backup_verify', 'backup_restore'],
      );
      if (!authorization) return;

      try {
        const state: OAuthState = {
          nonce: randomBytes(24).toString('base64url'),
          verifier: randomBytes(48).toString('base64url'),
          returnTo: safeReturnTo(readReturnTo(req)),
          createdAt: Date.now(),
          mode: 'backup',
          actorUid: authorization.actor.uid,
        };
        res.setHeader('Set-Cookie', cookieHeader(GOOGLE_STATE_COOKIE, encryptCookie(state), 10 * 60));
        return res.status(200).json({ authUrl: buildGoogleAuthorizeUrl(req, state, BACKUP_OAUTH_SCOPES) });
      } catch (error) {
        console.error('[OAuth] Cannot start backup Google authorization:', error);
        return res.status(500).json({ error: 'Google OAuth is not configured on the server.' });
      }
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  };
}

export default createGoogleOAuthStartHandler();
