import type { VercelRequest, VercelResponse } from '../../_lib/vercel-types.js';
import {
  clearCookieHeader, GOOGLE_SESSION_COOKIE, GOOGLE_BACKUP_SESSION_COOKIE, GOOGLE_STATE_COOKIE, readGoogleSession
} from '../../_lib/google-oauth.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const sessions = [readGoogleSession(req), readGoogleSession(req, 'backup')];
  const tokens = new Set(sessions.map(session => session?.refreshToken || session?.accessToken).filter(Boolean));
  for (const token of tokens) {
    if (!token) continue;
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      });
    } catch (error) {
      console.warn('[OAuth] Google token revocation failed:', error);
    }
  }
  res.setHeader('Set-Cookie', [clearCookieHeader(GOOGLE_SESSION_COOKIE), clearCookieHeader(GOOGLE_BACKUP_SESSION_COOKIE), clearCookieHeader(GOOGLE_STATE_COOKIE)]);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(204).end();
}
