import assert from 'node:assert/strict';
import test from 'node:test';
import type { VercelRequest, VercelResponse } from './vercel-types.js';
import {
  BACKUP_OAUTH_SCOPES,
  cookieHeader,
  decryptCookie,
  DRIVE_SCOPES,
  encryptCookie,
  GOOGLE_SESSION_COOKIE,
  GOOGLE_BACKUP_SESSION_COOKIE,
  getValidGoogleSession,
  GOOGLE_STATE_COOKIE,
  type GoogleSession,
  type OAuthState,
} from './google-oauth.js';
import { createGoogleOAuthStartHandler } from '../oauth/google/start.js';
import { getBackupDriveAccess } from './backup-drive.js';

function withOAuthEnv<T>(fn: () => Promise<T>): Promise<T> {
  const previous = {
    GOOGLE_OAUTH_CLIENT_ID: process.env['GOOGLE_OAUTH_CLIENT_ID'],
    GOOGLE_OAUTH_CLIENT_SECRET: process.env['GOOGLE_OAUTH_CLIENT_SECRET'],
    OAUTH_COOKIE_SECRET: process.env['OAUTH_COOKIE_SECRET'],
    APP_ORIGIN: process.env['APP_ORIGIN'],
    LIMS_BACKUP_DRIVE_REFRESH_TOKEN: process.env['LIMS_BACKUP_DRIVE_REFRESH_TOKEN'],
    GOOGLE_DRIVE_BACKUP_REFRESH_TOKEN: process.env['GOOGLE_DRIVE_BACKUP_REFRESH_TOKEN'],
  };
  process.env['GOOGLE_OAUTH_CLIENT_ID'] = '498845778988-testclient.apps.googleusercontent.com';
  process.env['GOOGLE_OAUTH_CLIENT_SECRET'] = 'test-secret';
  process.env['OAUTH_COOKIE_SECRET'] = '0123456789abcdef0123456789abcdef';
  process.env['APP_ORIGIN'] = 'https://nafiqpm6.vercel.app';
  delete process.env['LIMS_BACKUP_DRIVE_REFRESH_TOKEN'];
  delete process.env['GOOGLE_DRIVE_BACKUP_REFRESH_TOKEN'];

  return fn().finally(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function mockRes() {
  const headers = new Map<string, string | string[]>();
  const state = {
    statusCode: 200,
    body: undefined as any,
    redirectStatus: undefined as number | undefined,
    redirectLocation: undefined as string | undefined,
  };
  const res: VercelResponse = {
    setHeader(name: string, value: string | string[]) {
      headers.set(name.toLowerCase(), value);
      return res;
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
    send(payload: unknown) {
      state.body = payload;
      return res;
    },
    redirect(statusOrUrl: number | string, maybeUrl?: string) {
      if (typeof statusOrUrl === 'number') {
        state.redirectStatus = statusOrUrl;
        state.redirectLocation = maybeUrl;
      } else {
        state.redirectStatus = 302;
        state.redirectLocation = statusOrUrl;
      }
      return res;
    },
    end() {
      return res;
    },
  };
  return { res, headers, state };
}

test('GET /api/oauth/google/start rejects mode=backup and restricts GET to drive.file', async () => {
  await withOAuthEnv(async () => {
    const handler = createGoogleOAuthStartHandler({
      authorizeBackup: async () => {
        throw new Error('authorizeBackup should not be called for GET');
      },
      getSession: async () => null,
    });

    const backupGet = mockRes();
    await handler({
      method: 'GET',
      url: '/api/oauth/google/start?mode=backup&returnTo=/settings/data/backups',
      headers: {},
      query: { mode: 'backup', returnTo: '/settings/data/backups' },
    } as VercelRequest, backupGet.res);
    assert.equal(backupGet.state.statusCode, 403);
    assert.equal(backupGet.headers.has('set-cookie'), false);

    const driveGet = mockRes();
    await handler({
      method: 'GET',
      url: '/api/oauth/google/start?returnTo=%2F%23%2Fresults',
      headers: {},
      query: { returnTo: '/#/results' },
    } as VercelRequest, driveGet.res);
    assert.equal(driveGet.state.redirectStatus, 302);
    const redirectUrl = new URL(driveGet.state.redirectLocation!);
    assert.equal(redirectUrl.searchParams.get('scope'), DRIVE_SCOPES);
    const stateCookieRaw = String(driveGet.headers.get('set-cookie') || '');
    const cookieVal = decodeURIComponent(stateCookieRaw.split(';')[0].split('=')[1]);
    const state = decryptCookie<OAuthState>(cookieVal);
    assert.equal(state?.mode, 'drive');
    assert.equal(state?.actorUid, undefined);
  });
});

test('POST /api/oauth/google/backup-start requires backup authorization and binds state to actorUid', async () => {
  await withOAuthEnv(async () => {
    const unauthorizedHandler = createGoogleOAuthStartHandler({
      authorizeBackup: async (_req, res) => {
        res.status(403).json({ error: 'Forbidden' });
        return null;
      },
      getSession: async () => null,
    });

    const denied = mockRes();
    await unauthorizedHandler({
      method: 'POST',
      url: '/api/oauth/google/start?mode=backup',
      headers: {},
      query: { mode: 'backup' },
      body: { returnTo: '/#/settings/data/backups' },
    } as VercelRequest, denied.res);
    assert.equal(denied.state.statusCode, 403);
    assert.equal(denied.headers.has('set-cookie'), false);

    const authorizedHandler = createGoogleOAuthStartHandler({
      authorizeBackup: async () => ({
        actor: { uid: 'admin-uid-1', email: 'admin@example.test', appId: 'lims-cloud-fixed' },
        decoded: {} as any,
        profile: { role: 'manager' },
        db: {} as any,
      }),
      getSession: async () => null,
    });

    const allowed = mockRes();
    await authorizedHandler({
      method: 'POST',
      url: '/api/oauth/google/start?mode=backup',
      headers: { authorization: 'Bearer valid-token' },
      query: { mode: 'backup' },
      body: { returnTo: '/#/settings/data/backups' },
    } as VercelRequest, allowed.res);
    assert.equal(allowed.state.statusCode, 200);
    assert.ok(allowed.state.body?.authUrl);
    const authUrl = new URL(allowed.state.body.authUrl);
    assert.equal(authUrl.searchParams.get('scope'), BACKUP_OAUTH_SCOPES);

    const stateCookieRaw = String(allowed.headers.get('set-cookie') || '');
    const cookieVal = decodeURIComponent(stateCookieRaw.split(';')[0].split('=')[1]);
    const state = decryptCookie<OAuthState>(cookieVal);
    assert.equal(state?.mode, 'backup');
    assert.equal(state?.actorUid, 'admin-uid-1');
    assert.equal(state?.returnTo, '/#/settings/data/backups');
  });
});

test('getBackupDriveAccess binds browser backup OAuth session to the authorizing admin UID', async () => {
  await withOAuthEnv(async () => {
    const session: GoogleSession = {
      accessToken: 'drive-access-token',
      expiresAt: Date.now() + 600_000,
      scope: BACKUP_OAUTH_SCOPES,
      mode: 'backup',
      actorUid: 'admin-uid-1',
    };
    const cookie = cookieHeader(GOOGLE_BACKUP_SESSION_COOKIE, encryptCookie(session), 3600).split(';')[0];

    const matching = mockRes();
    const matchedAccess = await getBackupDriveAccess(
      { headers: { cookie }, query: {} } as VercelRequest,
      matching.res,
      'admin-uid-1',
    );
    assert.equal(matchedAccess?.accessToken, 'drive-access-token');
    assert.equal(matchedAccess?.source, 'browser-session');

    const mismatched = mockRes();
    const mismatchedAccess = await getBackupDriveAccess(
      { headers: { cookie }, query: {} } as VercelRequest,
      mismatched.res,
      'other-admin-uid',
    );
    assert.equal(mismatchedAccess, null);

    const driveOnlySession: GoogleSession = {
      accessToken: 'drive-only-token',
      expiresAt: Date.now() + 600_000,
      scope: BACKUP_OAUTH_SCOPES,
      mode: 'drive',
      actorUid: 'admin-uid-1',
    };
    const driveOnlyCookie = cookieHeader(GOOGLE_BACKUP_SESSION_COOKIE, encryptCookie(driveOnlySession), 3600).split(';')[0];
    const rejectedMode = mockRes();
    const driveOnlyAccess = await getBackupDriveAccess(
      { headers: { cookie: driveOnlyCookie }, query: {} } as VercelRequest,
      rejectedMode.res,
      'admin-uid-1',
    );
    assert.equal(driveOnlyAccess, null);

    for (const unboundSession of [
      { ...session, actorUid: undefined },
      { ...session, mode: undefined },
      { ...session, actorUid: undefined, mode: undefined },
    ]) {
      const unboundCookie = cookieHeader(GOOGLE_BACKUP_SESSION_COOKIE, encryptCookie(unboundSession), 3600).split(';')[0];
      const result = await getBackupDriveAccess(
        { headers: { cookie: unboundCookie }, query: {} } as VercelRequest,
        mockRes().res,
        'admin-uid-1',
      );
      assert.equal(result, null);
    }

    const legacyCookie = cookieHeader(GOOGLE_SESSION_COOKIE, encryptCookie(session), 3600).split(';')[0];
    const legacyReq = { headers: { cookie: legacyCookie }, query: {} } as VercelRequest;
    assert.equal(await getBackupDriveAccess(legacyReq, mockRes().res, 'admin-uid-1'), null);
    assert.equal(await getValidGoogleSession(legacyReq, mockRes().res), null);
  });
});
