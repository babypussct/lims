import '@angular/compiler';
import assert from 'node:assert/strict';
import test from 'node:test';
import { signal } from '@angular/core';
import { QrGlobalService } from './qr-global.service';
import { buildStandardQrPayload, readStandardQrId } from '../../shared/utils/standard-qr';

function harness(isStandardsAccount = false) {
  const service = Object.create(QrGlobalService.prototype) as QrGlobalService;
  const routes: any[] = [];
  const toasts: string[] = [];
  Object.assign(service, {
    isScanning: signal(true),
    scannedGs1Data: signal(null),
    activeCaptureSession: null,
    nextCaptureSessionId: 1,
    router: { navigate: (...args: any[]) => routes.push(args) },
    toast: { show: (message: string) => toasts.push(message) },
    auth: { isStandardsAccount: () => isStandardsAccount }
  });
  return { service, routes, toasts };
}

test('printed traceability links always open Traceability and retain case, including Firestore snapshot IDs', () => {
  for (const raw of ['https://lab.test/#/traceability/aBcDeFgHiJkLmNoPqRsT',
    'https://lab.test/traceability/aBcDeFgHiJkLmNoPqRsT', '/#/traceability/aBcDeFgHiJkLmNoPqRsT']) {
    const { service, routes } = harness(); service.handleResult(raw);
    assert.deepEqual(routes, [[['/traceability', 'aBcDeFgHiJkLmNoPqRsT']]]);
    assert.equal(service.isScanning(), false);
  }
});

test('a historical worksheet audit code from a URL routes locally without following the supplied host', () => {
  const { service, routes } = harness(); service.handleResult('https://external.test/#/traceability/TRC-2026-aB');
  assert.deepEqual(routes, [[['/traceability', 'TRC-2026-aB']]]);
});

test('raw batch IDs keep the existing results route and authentication QR keeps its original payload', () => {
  const { service, routes } = harness(); service.handleResult('aBcDeFgHiJkLmNoPqRsT');
  assert.deepEqual(routes[0], [['/results-view', 'aBcDeFgHiJkLmNoPqRsT']]);
  service.handleResult('LIMS_QR|Session|Nonce');
  assert.deepEqual(routes[1], [['/mobile-login'], { queryParams: { qr: 'LIMS_QR|Session|Nonce' } }]);
});

test('startScanForCapture delivers a single result without global routing and leaves subsequent scans unaffected', () => {
  const { service, routes } = harness();
  const captured: string[] = [];
  let cancelled = 0;

  service.startScanForCapture(raw => captured.push(raw), () => { cancelled++; });
  assert.equal(service.isScanning(), true);

  service.handleResult('STD-2026-001');
  assert.deepEqual(captured, ['STD-2026-001']);
  assert.equal(cancelled, 0);
  assert.equal(service.isScanning(), false);
  assert.deepEqual(routes, []);

  // Subsequent normal scan must route normally.
  service.handleResult('STD-2026-002');
  assert.deepEqual(routes, [[['/standards'], { queryParams: { search: 'STD-2026-002' } }]]);
});

test('startScanForCapture handles stopScan cancel, session replacement, and dispose safely', () => {
  const { service, routes } = harness();
  const events: string[] = [];

  const disposeFirst = service.startScanForCapture(
    raw => events.push(`first:${raw}`),
    () => events.push('first:cancel')
  );

  // Starting a second capture session cancels the first cleanly.
  const disposeSecond = service.startScanForCapture(
    raw => events.push(`second:${raw}`),
    () => events.push('second:cancel')
  );
  assert.deepEqual(events, ['first:cancel']);

  // Calling stale disposeFirst must NOT cancel the active second session.
  disposeFirst();
  assert.equal(service.isScanning(), true);

  // Disposing the active session prevents late callbacks from invoking it.
  disposeSecond();
  assert.equal(service.isScanning(), false);
  service.handleResult('INV-001');
  assert.deepEqual(events, ['first:cancel']);
  assert.deepEqual(routes, [[['/inventory'], { queryParams: { search: 'INV-001' } }]]);

  // Explicit stopScan triggers onCancel once.
  service.startScanForCapture(
    raw => events.push(`third:${raw}`),
    () => events.push('third:cancel')
  );
  service.stopScan();
  service.stopScan();
  assert.deepEqual(events, ['first:cancel', 'third:cancel']);
});

test('the QR on a printed standard label opens that vial for every account', () => {
  const raw = buildStandardQrPayload('https://lab.test/', 'Std aB/1');
  for (const account of [false, true]) {
    const { service, routes } = harness(account); service.handleResult(raw);
    assert.deepEqual(routes, [[['/standards', 'Std aB/1']]]);
  }
  assert.equal(readStandardQrId('https://lab.test/#/standard-requests/x'), null);
  assert.equal(readStandardQrId('https://lab.test/#/standards'), null);
});

test('a standards-only account never lands on a laboratory page after a scan', () => {
  const search = (value: string) => [['/standards'], { queryParams: { search: value } }];
  const cases: [string, unknown[] | null][] = [
    ['AA01', search('AA01')],
    ['STD-2026-1', search('STD-2026-1')],
    ['REQ-7', [['/traceability', 'REQ-7']]],
    ['aBcDeFgHiJkLmNoPqRsT', [['/traceability', 'aBcDeFgHiJkLmNoPqRsT']]],
    ['INV-001', null], ['SOP-3', null], ['RCP-1', null],
    ['010400638133393110LOT77', search('LOT77')]
  ];
  for (const [raw, expected] of cases) {
    const { service, routes, toasts } = harness(true); service.handleResult(raw);
    assert.deepEqual(routes, expected ? [expected] : [], raw);
    if (!expected) assert.match(toasts.at(-1) || '', /không phải mã chất chuẩn/);
    assert.equal(service.scannedGs1Data(), null, raw);
  }
});
