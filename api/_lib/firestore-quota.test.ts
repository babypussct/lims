import test from 'node:test';
import assert from 'node:assert/strict';
import { FIRESTORE_QUOTA_CODE, firestoreQuotaMessage, isFirestoreQuotaError, sendFirestoreQuotaError } from './firestore-quota.js';
import { authorizeQcSpikeRequest } from './qc-spike/auth.js';
import { createQcSpikeRouter } from './qc-spike/http.js';
import { getQcSpikeDriveOAuthStatus, QcArchiveStorageError } from './qc-spike/storage.js';

const quotaError = () => Object.assign(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.'), { code: 8 });

function mockRes() {
  const state = { status: 0, body: undefined as any, headers: {} as Record<string, unknown> };
  const res: any = {
    status(code: number) { state.status = code; return res; },
    json(body: unknown) { state.body = body; return res; },
    send(body: unknown) { state.body = body; return res; },
    end() { return res; },
    setHeader(name: string, value: unknown) { state.headers[name.toLowerCase()] = value; return res; },
  };
  return Object.assign(state, { res });
}

test('recognizes only Firestore quota failures', () => {
  assert.equal(isFirestoreQuotaError(quotaError()), true);
  assert.equal(isFirestoreQuotaError({ code: 'resource-exhausted' }), true);
  assert.equal(isFirestoreQuotaError(new Error('8 RESOURCE_EXHAUSTED: Quota exceeded.')), true);
  for (const other of [null, undefined, 'RESOURCE_EXHAUSTED', new Error('Drive quota exceeded'), { code: 7 }, { code: 'auth/id-token-expired' }]) {
    assert.equal(isFirestoreQuotaError(other), false);
  }
});

test('names the reset time in Vietnam time, in winter and in summer', () => {
  assert.match(firestoreQuotaMessage(new Date('2026-12-24T18:17:00Z')), /15:00 ngày 25\/12\./);
  assert.match(firestoreQuotaMessage(new Date('2026-12-25T08:30:00Z')), /15:00 ngày 26\/12\./);
  assert.match(firestoreQuotaMessage(new Date('2026-07-01T12:00:00Z')), /14:00 ngày 02\/07\./);
});

test('answers a quota failure and leaves every other error to the caller', () => {
  const quota = mockRes();
  assert.equal(sendFirestoreQuotaError(quota.res, quotaError(), new Date('2026-12-25T07:59:00Z')), true);
  assert.equal(quota.status, 429);
  assert.equal(quota.body.code, FIRESTORE_QUOTA_CODE);
  assert.equal(quota.body.resetAt, '2026-12-25T08:00:00.000Z');
  assert.equal(quota.headers['retry-after'], '60');

  const other = mockRes();
  assert.equal(sendFirestoreQuotaError(other.res, new Error('boom')), false);
  assert.equal(other.status, 0);
});

function session(db: unknown) {
  return { uid: 'u1', appId: 'app-a', permissionScope: 'sop_workspace', isManager: true, canAdminSync: true, isCron: false, db } as any;
}

test('a signed-in QC request that hits the quota is not reported as a lost session', async () => {
  const out = mockRes();
  const result = await authorizeQcSpikeRequest(
    { method: 'GET', headers: { authorization: 'Bearer token' }, query: {} } as any, out.res, {},
    { appId: 'app-a', verifyIdToken: async () => ({ uid: 'u1' }), getDb: () => ({ doc: () => ({ get: async () => { throw quotaError(); } }) }) as any },
  );
  assert.equal(result, null);
  assert.equal(out.status, 429);
  assert.equal(out.body.code, FIRESTORE_QUOTA_CODE);
});

test('QC routes answer named failures instead of crashing', async () => {
  const cases: Array<[Error, number, string]> = [
    [quotaError(), 429, FIRESTORE_QUOTA_CODE],
    [new QcArchiveStorageError('invalid_grant secret detail', 'AUTH', 400), 503, 'QC_DRIVE_AUTH'],
    [new QcArchiveStorageError('missing', 'NOT_FOUND', 404), 503, 'QC_DRIVE_UNAVAILABLE'],
    [new Error('secret detail'), 500, 'QC_INTERNAL'],
  ];
  for (const [error, status, code] of cases) {
    for (const operation of ['status', 'manifest']) {
      const out = mockRes();
      const router = createQcSpikeRouter({ authorize: async () => session({ doc: () => ({ get: async () => { throw error; } }) }) });
      await router({ method: 'GET', headers: {}, query: { operation } } as any, out.res);
      assert.equal(out.status, status);
      assert.equal(out.body.code, code);
      assert.doesNotMatch(out.body.error, /secret detail/);
    }
  }
});

test('a failed read never reports Drive as disconnected or switches a live flag off', async () => {
  const saved = process.env['LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN'];
  delete process.env['LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN'];
  try {
    let writes = 0;
    const db = { doc: () => ({ get: async () => { throw quotaError(); }, set: async () => { writes++; } }) } as any;
    await assert.rejects(getQcSpikeDriveOAuthStatus(db, 'app-a'), isFirestoreQuotaError);

    const out = mockRes();
    await createQcSpikeRouter({ authorize: async () => session(db) })(
      { method: 'POST', headers: {}, query: { operation: 'config' }, body: { capture: false } } as any, out.res,
    );
    assert.equal(out.status, 429);
    assert.equal(writes, 0);
  } finally {
    if (saved !== undefined) process.env['LIMS_QC_SPIKE_DRIVE_REFRESH_TOKEN'] = saved;
  }
});
