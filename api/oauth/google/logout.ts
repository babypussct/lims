import type { VercelRequest, VercelResponse } from '../../_lib/vercel-types.js';
import {
  clearCookieHeader, GOOGLE_SESSION_COOKIE, GOOGLE_BACKUP_SESSION_COOKIE, GOOGLE_STATE_COOKIE, readGoogleSession
} from '../../_lib/google-oauth.js';

export interface GoogleOAuthLogoutDeps {
  fetchImpl: typeof fetch;
}

const DEFAULT_DEPS: GoogleOAuthLogoutDeps = {
  fetchImpl: globalThis.fetch,
};

async function isGoogleInvalidTokenResponse(response: Response): Promise<boolean> {
  if (response.status !== 400) return false;
  try {
    const payload = await response.json() as { error?: unknown };
    return payload?.error === 'invalid_token';
  } catch {
    return false;
  }
}

function readClientTokens(req: VercelRequest): string[] {
  let body: unknown = req.body;
  if (typeof body === 'string') {
    const trimmed = body.trim();
    if (!trimmed) return [];
    try {
      body = JSON.parse(trimmed) as unknown;
    } catch {
      return [];
    }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  const raw = (body as Record<string, unknown>)['clientTokens'];
  if (!Array.isArray(raw)) return [];
  return [...new Set(
    raw
      .filter((item): item is string => typeof item === 'string')
      .map(token => token.trim())
      .filter(token => token.length > 0 && token.length <= 4096)
  )].slice(0, 4);
}

/** Revoke Google OAuth tokens for drive/backup sessions while always clearing local OAuth cookies. */
export function createGoogleOAuthLogoutHandler(deps: GoogleOAuthLogoutDeps = DEFAULT_DEPS) {
  return async function handler(req: VercelRequest, res: VercelResponse) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

    const sessions = [readGoogleSession(req), readGoogleSession(req, 'backup')];
    const cookieTokens = sessions
      .map(session => session?.refreshToken || session?.accessToken)
      .filter((token): token is string => Boolean(token));
    const tokens = [...new Set([...cookieTokens, ...readClientTokens(req)])];

    let failedCount = 0;
    let alreadyInvalidCount = 0;

    for (const token of tokens) {
      try {
        const response = await deps.fetchImpl('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token }).toString(),
        });
        if (response.ok) continue;

        if (await isGoogleInvalidTokenResponse(response)) {
          alreadyInvalidCount++;
          continue;
        }

        failedCount++;
        console.warn(`[OAuth] Google token revocation failed with HTTP ${response.status}.`);
      } catch (error) {
        failedCount++;
        const errorName = error instanceof Error ? error.name : 'UnknownError';
        console.warn(`[OAuth] Google token revocation failed due to network error (${errorName}).`);
      }
    }

    res.setHeader('Set-Cookie', [
      clearCookieHeader(GOOGLE_SESSION_COOKIE),
      clearCookieHeader(GOOGLE_BACKUP_SESSION_COOKIE),
      clearCookieHeader(GOOGLE_STATE_COOKIE),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      revoked: failedCount === 0,
      failedCount,
      ...(alreadyInvalidCount > 0 ? { alreadyInvalidCount } : {}),
    });
  };
}

export default createGoogleOAuthLogoutHandler();
