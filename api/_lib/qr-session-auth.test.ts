import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import handleQr from '../qr.js';
import type { VercelResponse } from './vercel-types.js';
import {
  createQrPollToken,
  hashQrPollToken,
  isValidQrPollToken,
  verifyQrPollTokenHash,
} from './qr-session-auth.js';

test('QR poll token validation rejects missing and malformed capabilities', () => {
  assert.equal(verifyQrPollTokenHash(undefined, undefined), false);
  assert.equal(verifyQrPollTokenHash('', ''), false);
  assert.equal(isValidQrPollToken('not-a-real-token'), false);
});

test('QR poll token verification rejects the wrong desktop capability', () => {
  const expected = createQrPollToken();
  const wrong = createQrPollToken();
  assert.equal(verifyQrPollTokenHash(wrong, hashQrPollToken(expected)), false);
});

test('QR poll token verification accepts the exact desktop capability', () => {
  const token = createQrPollToken();
  assert.equal(isValidQrPollToken(token), true);
  assert.equal(verifyQrPollTokenHash(token, hashQrPollToken(token)), true);
});

test('desktop-only poll token never enters the scannable QR payload', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/app/features/auth/login.component.ts'), 'utf8');
  assert.match(source, /const qrData = \`LIMS_QR\|\$\{sessionId\}\|\$\{nonce\}\`/);
  const qrDataLine = source.split(/\r?\n/).find(line => line.includes('const qrData =')) || '';
  assert.doesNotMatch(qrDataLine, /pollToken/);
  assert.match(source, /'X-QR-Poll-Token': this\.currentPollToken/);
});

test('QR routes retain their method checks through the Vercel router', async () => {
  const cases = [
    ['/api/qr/create', undefined, 'GET', 405],
    ['/api/qr/approve', undefined, 'GET', 405],
    ['/api/qr/cancel?sessionId=bad', 'create', 'DELETE', 400],
    ['/api/qr/status?sessionId=bad', undefined, 'GET', 400],
    ['/api/qr?operation=status', 'status', 'OPTIONS', 204],
    ['/api/qr?operation=constructor', 'constructor', 'GET', 404],
  ] as const;
  for (const [url, operation, method, expected] of cases) {
    let statusCode: number | undefined;
    const response = {
      status(code: number) { statusCode = code; return this; },
      json() { return this; },
      end() { return this; },
      setHeader() { return this; },
    } as unknown as VercelResponse;
    await handleQr({ url, method, headers: {}, query: { operation } }, response);
    assert.equal(statusCode, expected, url);
  }
});

test('QR expiry boundary, cancellation and reuse are terminal', async () => {
  const { qrSessionEnded } = await import('./qr-session-auth.js');
  for (const status of ['cancelled', 'expired', 'used', 'invalid']) {
    assert.equal(qrSessionEnded({ status, expiresAt: 11 }, 10), true);
  }
  for (const status of ['approved', 'waiting']) {
    assert.equal(qrSessionEnded({ status, expiresAt: 11 }, 10), false);
    assert.equal(qrSessionEnded({ status, expiresAt: 10 }, 10), true);
    assert.equal(qrSessionEnded({ status }, 10), true);
  }
});
