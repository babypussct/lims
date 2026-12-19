import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { VercelRequest, VercelResponse } from '../../_lib/vercel-types.js';
import { initializeFirebaseAdminIfNeeded } from '../../_lib/firebase-admin.js';
import {
  callbackUrl, clearCookieHeader, decryptCookie, GOOGLE_STATE_COOKIE,
  OAuthState, oauthClientId, oauthClientSecret, readCookie, requestOrigin,
  safeReturnTo, setGoogleSession
} from '../../_lib/google-oauth.js';
import {
  qcSpikeDriveFolderId,
  saveEncryptedQcSpikeRefreshToken,
  verifyDriveFolderWritableAccess,
} from '../../_lib/qc-spike/storage.js';

export interface GoogleOAuthCallbackDeps {
  fetchImpl?: typeof fetch;
  getDb?: () => Firestore;
  getQcSpikeFolderId?: () => string;
  verifyQcSpikeFolder?: typeof verifyDriveFolderWritableAccess;
  saveQcSpikeRefreshToken?: typeof saveEncryptedQcSpikeRefreshToken;
}

function appendReturnQuery(returnTo: string, key: string, value: string): string {
  const sep = returnTo.includes('?') ? '&' : '?';
  return `${returnTo}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

export function createGoogleOAuthCallbackHandler(deps: GoogleOAuthCallbackDeps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const getFolderId = deps.getQcSpikeFolderId ?? qcSpikeDriveFolderId;
  const verifyFolder = deps.verifyQcSpikeFolder ?? verifyDriveFolderWritableAccess;
  const saveRefreshToken = deps.saveQcSpikeRefreshToken ?? saveEncryptedQcSpikeRefreshToken;

  return async function handler(req: VercelRequest, res: VercelResponse) {
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method Not Allowed' });
    res.setHeader('Cache-Control', 'no-store');
    const state = decryptCookie<OAuthState>(readCookie(req, GOOGLE_STATE_COOKIE));
    const returnedState = typeof req.query['state'] === 'string' ? req.query['state'] : '';
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : '';
    if (
      !state ||
      Date.now() - state.createdAt > 10 * 60 * 1000 ||
      state.nonce !== returnedState ||
      !code ||
      ((state.mode === 'backup' || state.mode === 'qc-spike') && !state.actorUid) ||
      (state.mode === 'qc-spike' && !state.appId)
    ) {
      return res.status(400).send('Invalid or expired OAuth state. Please return to LIMS and try again.');
    }

    try {
      const body = new URLSearchParams({
        code,
        client_id: oauthClientId(),
        client_secret: oauthClientSecret(),
        redirect_uri: callbackUrl(req),
        grant_type: 'authorization_code',
        code_verifier: state.verifier
      });
      const response = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
      });
      const token = await response.json() as {
        access_token?: string; refresh_token?: string; expires_in?: number;
        scope?: string; error_description?: string;
      };
      if (!response.ok || !token.access_token) {
        throw new Error(token.error_description || 'Google token exchange failed');
      }

      if (state.mode === 'qc-spike') {
        if (!token.refresh_token) {
          res.setHeader('Set-Cookie', clearCookieHeader(GOOGLE_STATE_COOKIE));
          return res.status(400).send('Google không trả về refresh token. Vui lòng quay lại LIMS và kết nối lại để chấp thuận quyền truy cập ngoại tuyến.');
        }
        const folderId = getFolderId();
        await verifyFolder(token.access_token, folderId, fetchImpl);
        const db = deps.getDb ? deps.getDb() : (initializeFirebaseAdminIfNeeded(), getFirestore());
        await saveRefreshToken(db, state.appId!, {
          refreshToken: token.refresh_token,
          scope: token.scope,
          actorUid: state.actorUid!,
        });
        res.setHeader('Set-Cookie', clearCookieHeader(GOOGLE_STATE_COOKIE));
        return res.redirect(302, `${requestOrigin(req)}${appendReturnQuery(safeReturnTo(state.returnTo), 'qcSpikeDriveConnected', '1')}`);
      }

      setGoogleSession(res, {
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        expiresAt: Date.now() + (token.expires_in || 3600) * 1000,
        scope: token.scope,
        mode: state.mode === 'backup' ? 'backup' : 'drive',
        ...(state.actorUid ? { actorUid: state.actorUid } : {}),
      });
      const existing = res.getHeader('Set-Cookie');
      const cookies = Array.isArray(existing) ? existing : existing ? [String(existing)] : [];
      res.setHeader('Set-Cookie', [...cookies, clearCookieHeader(GOOGLE_STATE_COOKIE)]);
      return res.redirect(302, `${requestOrigin(req)}${safeReturnTo(state.returnTo)}`);
    } catch (error) {
      console.error('[OAuth] Google callback failed:', error instanceof Error ? error.message : 'unknown');
      res.setHeader('Set-Cookie', clearCookieHeader(GOOGLE_STATE_COOKIE));
      return res.status(502).send(error instanceof Error ? error.message : 'Google authorization failed. Please return to LIMS and try again.');
    }
  };
}

export default createGoogleOAuthCallbackHandler();
