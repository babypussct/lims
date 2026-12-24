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
  QC_SPIKE_DRIVE_SCOPES,
  type GoogleSession,
  type OAuthState,
} from './google-oauth.js';
import { createGoogleOAuthStartHandler } from '../oauth/google/start.js';
import { createGoogleOAuthCallbackHandler } from '../oauth/google/callback.js';
import { createGoogleOAuthLogoutHandler } from '../oauth/google/logout.js';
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

test('POST /api/oauth/google/logout clears all 3 cookies and reports revocation outcomes without logging tokens', async () => {
  await withOAuthEnv(async () => {
    const driveToken = 'secret-drive-refresh-token-123';
    const backupToken = 'secret-backup-refresh-token-456';
    const driveCookie = cookieHeader(GOOGLE_SESSION_COOKIE, encryptCookie({
      accessToken: 'drive-access',
      refreshToken: driveToken,
      expiresAt: Date.now() + 600_000,
      scope: DRIVE_SCOPES,
      mode: 'drive',
    }), 3600).split(';')[0];
    const backupCookie = cookieHeader(GOOGLE_BACKUP_SESSION_COOKIE, encryptCookie({
      accessToken: 'backup-access',
      refreshToken: backupToken,
      expiresAt: Date.now() + 600_000,
      scope: BACKUP_OAUTH_SCOPES,
      mode: 'backup',
      actorUid: 'admin-uid-1',
    }), 3600).split(';')[0];
    const dualReq = {
      method: 'POST',
      headers: { cookie: `${driveCookie}; ${backupCookie}` },
      query: {},
    } as VercelRequest;

    const assertClearedCookies = (headers: Map<string, string | string[]>) => {
      const setCookies = headers.get('set-cookie');
      assert.ok(Array.isArray(setCookies));
      assert.equal(setCookies.length, 3);
      for (const name of [GOOGLE_SESSION_COOKIE, GOOGLE_BACKUP_SESSION_COOKIE, GOOGLE_STATE_COOKIE]) {
        assert.ok(setCookies.some(cookie => cookie.startsWith(`${name}=;`) && cookie.includes('Max-Age=0')));
      }
      assert.equal(headers.get('cache-control'), 'no-store');
    };

    // 1. All tokens revoked cleanly (and token sent in POST body, not URL)
    const sentBodies: string[] = [];
    const okHandler = createGoogleOAuthLogoutHandler({
      fetchImpl: async (input, init) => {
        assert.equal(String(input), 'https://oauth2.googleapis.com/revoke');
        sentBodies.push(String(init?.body || ''));
        return new Response('', { status: 200 });
      },
    });
    const okRes = mockRes();
    await okHandler(dualReq, okRes.res);
    assert.equal(okRes.state.statusCode, 200);
    assert.deepEqual(okRes.state.body, { revoked: true, failedCount: 0 });
    assertClearedCookies(okRes.headers);
    assert.deepEqual(sentBodies, [`token=${driveToken}`, `token=${backupToken}`]);

    // 2. Expired / already-revoked token (400 invalid_token) is distinguished from failure
    const invalidHandler = createGoogleOAuthLogoutHandler({
      fetchImpl: async () => new Response(JSON.stringify({ error: 'invalid_token' }), { status: 400 }),
    });
    const invalidRes = mockRes();
    await invalidHandler({
      method: 'POST',
      headers: { cookie: driveCookie },
      query: {},
    } as VercelRequest, invalidRes.res);
    assert.equal(invalidRes.state.statusCode, 200);
    assert.deepEqual(invalidRes.state.body, { revoked: true, failedCount: 0, alreadyInvalidCount: 1 });
    assertClearedCookies(invalidRes.headers);

    const warnLogs: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnLogs.push(args.map(String).join(' '));
    };
    try {
      // 3. Partial failure: first succeeds, second fails with HTTP 503
      let callIndex = 0;
      const partialHandler = createGoogleOAuthLogoutHandler({
        fetchImpl: async () => (++callIndex === 1
          ? new Response('', { status: 200 })
          : new Response(JSON.stringify({ error: 'temporarily_unavailable' }), { status: 503 })),
      });
      const partialRes = mockRes();
      await partialHandler(dualReq, partialRes.res);
      assert.equal(partialRes.state.statusCode, 200);
      assert.deepEqual(partialRes.state.body, { revoked: false, failedCount: 1 });
      assertClearedCookies(partialRes.headers);

      // 4. Total failure + network error without leaking tokens into logs
      let totalIndex = 0;
      const totalFailHandler = createGoogleOAuthLogoutHandler({
        fetchImpl: async () => {
          totalIndex++;
          if (totalIndex === 1) return new Response('upstream error', { status: 500 });
          throw new Error(`connect ECONNRESET while revoking ${backupToken}`);
        },
      });
      const totalFailRes = mockRes();
      await totalFailHandler(dualReq, totalFailRes.res);
      assert.equal(totalFailRes.state.statusCode, 200);
      assert.deepEqual(totalFailRes.state.body, { revoked: false, failedCount: 2 });
      assertClearedCookies(totalFailRes.headers);
    } finally {
      console.warn = originalWarn;
    }

    assert.ok(warnLogs.length >= 3);
    for (const line of warnLogs) {
      assert.equal(line.includes(driveToken), false);
      assert.equal(line.includes(backupToken), false);
    }

    // 5. Client-only GIS access token passed via body (no OAuth cookies)
    const clientOnlyToken = 'gis-client-only-token-789';
    const clientBodies: string[] = [];
    const clientOnlyHandler = createGoogleOAuthLogoutHandler({
      fetchImpl: async (_input, init) => {
        clientBodies.push(String(init?.body || ''));
        return new Response('', { status: 200 });
      },
    });
    const clientOnlyRes = mockRes();
    await clientOnlyHandler({
      method: 'POST',
      headers: {},
      query: {},
      body: { clientTokens: [clientOnlyToken, clientOnlyToken] },
    } as VercelRequest, clientOnlyRes.res);
    assert.equal(clientOnlyRes.state.statusCode, 200);
    assert.deepEqual(clientOnlyRes.state.body, { revoked: true, failedCount: 0 });
    assert.deepEqual(clientBodies, [`token=${clientOnlyToken}`]);
    assertClearedCookies(clientOnlyRes.headers);

    const clientFailLogs: string[] = [];
    console.warn = (...args: unknown[]) => {
      clientFailLogs.push(args.map(String).join(' '));
    };
    try {
      const clientFailHandler = createGoogleOAuthLogoutHandler({
        fetchImpl: async () => new Response('upstream unavailable', { status: 503 }),
      });
      const clientFailRes = mockRes();
      await clientFailHandler({
        method: 'POST',
        headers: {},
        query: {},
        body: JSON.stringify({ clientTokens: [clientOnlyToken] }),
      } as VercelRequest, clientFailRes.res);
      assert.equal(clientFailRes.state.statusCode, 200);
      assert.deepEqual(clientFailRes.state.body, { revoked: false, failedCount: 1 });
      assertClearedCookies(clientFailRes.headers);
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(clientFailLogs.length, 1);
    assert.equal(clientFailLogs[0].includes(clientOnlyToken), false);
  });
});

test('POST /api/oauth/google/qc-spike-start and callback require manager auth, verify folder ACL, store encrypted token server-side, and set no session cookie', async () => {
  await withOAuthEnv(async () => {
    const startHandler = createGoogleOAuthStartHandler({
      authorizeBackup: async () => {
        throw new Error('authorizeBackup should not be called for qc-spike mode');
      },
      getSession: async () => null,
      authorizeQcSpike: async (req, res) => {
        if (req.headers?.authorization !== 'Bearer manager-token') {
          res.status(403).json({ error: 'Forbidden' });
          return null;
        }
        return {
          uid: 'mgr-1',
          appId: 'lims-cloud-fixed',
          permissionScope: 'sop_workspace',
          isManager: true,
          canAdminSync: true,
          isCron: false,
          db: {} as any,
        };
      },
    });

    // GET mode=qc-spike is blocked.
    const getBlocked = mockRes();
    await startHandler({
      method: 'GET',
      url: '/api/oauth/google/start?mode=qc-spike',
      headers: {},
      query: { mode: 'qc-spike' },
    } as VercelRequest, getBlocked.res);
    assert.equal(getBlocked.state.statusCode, 403);

    // Unauthorized POST is blocked.
    const postDenied = mockRes();
    await startHandler({
      method: 'POST',
      url: '/api/oauth/google/qc-spike-start',
      headers: {},
      query: { mode: 'qc-spike' },
      body: { returnTo: '/#/qc-spike' },
    } as VercelRequest, postDenied.res);
    assert.equal(postDenied.state.statusCode, 403);

    // Authorized manager POST returns Google authUrl with offline Drive scope and bound state cookie.
    const postOk = mockRes();
    await startHandler({
      method: 'POST',
      url: '/api/oauth/google/qc-spike-start',
      headers: { authorization: 'Bearer manager-token' },
      query: { mode: 'qc-spike' },
      body: { returnTo: '/#/qc-spike' },
    } as VercelRequest, postOk.res);
    assert.equal(postOk.state.statusCode, 200);
    const authUrl = new URL(postOk.state.body.authUrl);
    assert.equal(authUrl.searchParams.get('scope'), QC_SPIKE_DRIVE_SCOPES);
    assert.equal(authUrl.searchParams.get('access_type'), 'offline');
    const stateCookieHeader = String(postOk.headers.get('set-cookie') || '');
    const stateCookiePair = stateCookieHeader.split(';')[0];
    const stateVal = decryptCookie<OAuthState>(decodeURIComponent(stateCookiePair.split('=')[1]))!;
    assert.equal(stateVal.mode, 'qc-spike');
    assert.equal(stateVal.actorUid, 'mgr-1');
    assert.equal(stateVal.appId, 'lims-cloud-fixed');

    // Callback without refresh_token returns 400 and clears state cookie.
    const noRefreshCallback = createGoogleOAuthCallbackHandler({
      fetchImpl: async () => new Response(JSON.stringify({ access_token: 'acc-1', expires_in: 3600 }), { status: 200 }),
      getQcSpikeFolderId: () => 'qc_folder_real_123',
      verifyQcSpikeFolder: async () => ({ id: 'qc_folder_real_123', name: 'LIMS_QC_SPIKE_ARCHIVE' }),
      saveQcSpikeRefreshToken: async () => {
        throw new Error('should not save without refresh token');
      },
    });
    const noRefreshRes = mockRes();
    await noRefreshCallback({
      method: 'GET',
      url: '/api/oauth/google/callback',
      headers: { cookie: stateCookiePair },
      query: { state: stateVal.nonce, code: 'auth-code-1' },
    } as VercelRequest, noRefreshRes.res);
    assert.equal(noRefreshRes.state.statusCode, 400);

    // Successful callback verifies folder, stores token server-side, sets NO browser session cookie, and redirects with flag.
    let savedPayload: { appId: string; refreshToken: string; actorUid: string } | null = null;
    let verifiedFolder = '';
    const okCallback = createGoogleOAuthCallbackHandler({
      fetchImpl: async () => new Response(JSON.stringify({
        access_token: 'acc-2',
        refresh_token: 'ref-secret-xyz',
        expires_in: 3600,
        scope: QC_SPIKE_DRIVE_SCOPES,
      }), { status: 200 }),
      getDb: () => ({} as any),
      getQcSpikeFolderId: () => 'qc_folder_real_123',
      verifyQcSpikeFolder: async (_token, folderId) => {
        verifiedFolder = folderId;
        return { id: folderId, name: 'LIMS_QC_SPIKE_ARCHIVE' };
      },
      saveQcSpikeRefreshToken: async (_db, appId, params) => {
        savedPayload = { appId, refreshToken: params.refreshToken, actorUid: params.actorUid };
      },
    });
    const okRes = mockRes();
    await okCallback({
      method: 'GET',
      url: '/api/oauth/google/callback',
      headers: { cookie: stateCookiePair },
      query: { state: stateVal.nonce, code: 'auth-code-2' },
    } as VercelRequest, okRes.res);
    assert.equal(verifiedFolder, 'qc_folder_real_123');
    assert.deepEqual(savedPayload, { appId: 'lims-cloud-fixed', refreshToken: 'ref-secret-xyz', actorUid: 'mgr-1' });
    assert.equal(okRes.state.redirectStatus, 302);
    assert.equal(okRes.state.redirectLocation, 'https://nafiqpm6.vercel.app/#/qc-spike?qcSpikeDriveConnected=1');
    const callbackCookies = String(okRes.headers.get('set-cookie') || '');
    assert.ok(callbackCookies.includes(`${GOOGLE_STATE_COOKIE}=;`) && callbackCookies.includes('Max-Age=0'));
    assert.equal(callbackCookies.includes(`${GOOGLE_SESSION_COOKIE}=`), false);
    assert.equal(callbackCookies.includes(`${GOOGLE_BACKUP_SESSION_COOKIE}=`), false);
  });
});

test('Drive requires an approved LIMS actor and binds OAuth state and status to that UID', async () => {
  const { approvedDriveProfile } = await import('./drive-access.js');
  for (const profile of [undefined, {role: 'pending'}, {role: 'manager', accountAnonymizedAt: 1}]) {
    assert.equal(approvedDriveProfile(profile), false);
  }
  for (const role of ['manager', 'staff', 'viewer']) assert.equal(approvedDriveProfile({role}), true);
  await withOAuthEnv(async () => {
    const { default: download } = await import('../google/drive/download.js');
    const denied = mockRes();
    await download({method: 'GET', headers: {}, query: {fileId: 'demo'}}, denied.res);
    assert.equal(denied.state.statusCode, 401);
    let actor = 'demo-a';
    const handler = createGoogleOAuthStartHandler({
      authorizeBackup: async () => null,
      authorizeDrive: async () => actor,
      getSession: async () => ({accessToken: 'synthetic', actorUid: 'demo-a', expiresAt: 1}),
    });
    const start = mockRes();
    await handler({method: 'POST', headers: {}, query: {mode: 'drive'}}, start.res);
    const raw = String(start.headers.get('set-cookie')).split(';')[0].split('=')[1];
    assert.equal(decryptCookie<OAuthState>(decodeURIComponent(raw))?.actorUid, actor);
    for (actor of ['demo-a', 'demo-b']) {
      const status = mockRes();
      await handler({method: 'GET', headers: {}, query: {action: 'status'}}, status.res);
      assert.deepEqual(status.state.body, { authenticated: actor === 'demo-a' });
    }
  });
});
