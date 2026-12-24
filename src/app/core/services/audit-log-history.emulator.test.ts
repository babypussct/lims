import '@angular/compiler';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { Injector, runInInjectionContext } from '@angular/core';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getFirestore, setDoc, terminate } from 'firebase/firestore';
import { AuditLogService } from './audit-log.service';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';
import { FirestoreReadMonitor } from './firestore-read-monitor.service';

// Runs only against a loopback emulator with synthetic data.
const host = process.env['FIRESTORE_EMULATOR_HOST'];
assert.ok(host && /^(127\.0\.0\.1|localhost):\d+$/.test(host), 'FIRESTORE_EMULATOR_HOST must be a loopback emulator');
const [hostname, port] = host.split(':');

const app = initializeApp({ projectId: process.env['GCLOUD_PROJECT'] || 'demo-lims-regression' }, 'audit-log-history');
const db = getFirestore(app);
connectFirestoreEmulator(db, hostname, Number(port), { mockUserToken: 'owner' });
after(async () => {
  await terminate(db);
  await deleteApp(app);
});

let sequence = 0;
function harness() {
  const APP_ID = `audit-history-${Date.now()}-${sequence++}`;
  const session = { scope: 'A' };
  let reads = 0;
  const injector = Injector.create({ providers: [
    { provide: FirebaseService, useValue: { db, APP_ID } },
    { provide: AuthService, useValue: { canViewReports: () => true, getRequestScope: () => session.scope } },
    { provide: FirestoreReadMonitor, useValue: { record: (_operation: string, _path: string, count: number) => { reads += count; } } },
  ] });
  const service = runInInjectionContext(injector, () => new AuditLogService());
  return {
    service,
    session,
    reads: async (run: () => Promise<unknown>) => {
      reads = 0;
      await run();
      return reads;
    },
    write: (id: string, timestamp: Date, extra: Record<string, unknown> = {}) =>
      setDoc(doc(db, `artifacts/${APP_ID}/logs/${id}`), { auditClass: 'BUSINESS', action: 'STOCK_OUT', timestamp, ...extra }),
    writeJob: (id: string) => setDoc(doc(db, `artifacts/${APP_ID}/print_jobs/${id}`), { items: [] }),
  };
}

const at = (month: number, day = 10) => new Date(2026, month - 1, day, 9);
const from = (month: number) => new Date(2026, month - 1, 1);
const to = (month: number) => new Date(2026, month, 0);
const ids = (logs: { id: string }[]) => logs.map(log => log.id);

test('a repeated year-long report reads only the newest rows again', async () => {
  const { service, reads, write } = harness();
  for (let month = 1; month <= 10; month++) await write(`m${month}`, at(month));

  assert.equal(await reads(() => service.getLogsByDateRange(from(1), to(12))), 10);
  assert.equal(await reads(() => service.getLogsByDateRange(from(1), to(12))), 1);
  assert.equal((await service.getLogsByDateRange(from(1), to(12))).length, 10);
});

test('rows written after the first load are still picked up', async () => {
  const { service, write } = harness();
  await write('old', at(3));
  assert.deepEqual(ids(await service.getLogsByDateRange(from(1), to(12))), ['old']);

  await write('new', at(4));
  assert.deepEqual(ids(await service.getLogsByDateRange(from(1), to(12))), ['old', 'new']);
});

test('a shorter period is answered from the loaded year without mixing months', async () => {
  const { service, reads, write } = harness();
  for (let month = 1; month <= 6; month++) await write(`m${month}`, at(month));
  await service.getLogsByDateRange(from(1), to(12));

  assert.equal(await reads(async () => {
    assert.deepEqual(ids(await service.getLogsByDateRange(from(2), to(3))), ['m2', 'm3']);
  }), 0);
});

test('extending a loaded period reads only the missing months', async () => {
  const { service, reads, write } = harness();
  for (let month = 1; month <= 9; month++) await write(`m${month}`, at(month));
  await service.getLogsByDateRange(from(5), to(6));

  const count = await reads(async () => {
    assert.deepEqual(
      ids(await service.getLogsByDateRange(from(1), to(9))),
      ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9']
    );
  });
  assert.equal(count, 8); // m1-m4, then m6 (overlap) and m7-m9
});

test('separate periods never leave an unread gap behind', async () => {
  const { service, write } = harness();
  for (let month = 1; month <= 9; month++) await write(`m${month}`, at(month));
  await service.getLogsByDateRange(from(1), to(2));
  await service.getLogsByDateRange(from(8), to(9));

  assert.deepEqual(ids(await service.getLogsByDateRange(from(1), to(9))).length, 9);
});

test('parallel report sections share one load', async () => {
  const { service, reads, write } = harness();
  for (let month = 1; month <= 8; month++) await write(`m${month}`, at(month));

  const count = await reads(async () => {
    const [nxt, logs] = await Promise.all([
      service.getLogsByDateRange(from(1), to(12)),
      service.getLogsByDateRange(from(1), to(12)),
    ]);
    assert.deepEqual(ids(nxt), ids(logs));
  });
  assert.equal(count, 9);
});

test('another session never sees rows or snapshots loaded by the previous one', async () => {
  const { service, session, reads, write, writeJob } = harness();
  await writeJob('job');
  await write('one', at(1), { printJobId: 'job' });
  const load = async () => service.getPrintDataForLogs(await service.getLogsByDateRange(from(1), to(12)));

  assert.equal(await reads(load), 2);
  assert.equal(await reads(load), 1); // the log tail; the immutable print job is reused
  session.scope = 'B';
  assert.equal(await reads(load), 2);
});
