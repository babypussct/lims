import test from 'node:test';
import assert from 'node:assert/strict';
import { claimWorker, renewWorker, releaseWorker, requireWorkerLease, reserveWorkerBudget,
  type WorkerControl, type DailyBudget } from './qc-spike-worker-control';

const empty: WorkerControl = { lastFence: 0, lease: null };
const period = '2026-12-17';
const ledger: DailyBudget = { period, cap: { reads: 100, writes: 20 }, reserved: { reads: 0, writes: 0 } };
const headroom = { reads: 1000, writes: 1000 };

test('exclusive lease, expiration boundary, monotonically increasing fencing', () => {
  const first = claimWorker(empty, 'a', 100, 50);
  assert.equal(first.lease?.fence, 1);
  assert.throws(() => claimWorker(first, 'b', 149, 50), /WORKER_LEASE_HELD/);
  assert.throws(() => requireWorkerLease(first, 'a', 1, 150), /WORKER_LEASE_LOST/);
  const second = claimWorker(first, 'b', 150, 50);
  assert.equal(second.lease?.fence, 2);
  assert.throws(() => requireWorkerLease(second, 'a', 1, 151), /WORKER_LEASE_LOST/);
  const released = releaseWorker(second, 'b', 2, 151);
  assert.equal(claimWorker(released, 'a', 152, 50).lease?.fence, 3);
});

test('renewal keeps fence; an old or expired lease cannot renew or release', () => {
  const first = claimWorker(empty, 'a', 100, 50);
  const renewed = renewWorker(first, 'a', 1, 140, 50);
  assert.equal(renewed.lease?.expiresAtMs, 190);
  assert.equal(renewed.lease?.fence, 1);
  assert.throws(() => renewWorker(renewed, 'a', 1, 190, 50), /WORKER_LEASE_LOST/);
  assert.throws(() => releaseWorker(renewed, 'b', 1, 141), /WORKER_LEASE_LOST/);
});

test('cumulative reservation enforces both caps and current global headroom', () => {
  const control = claimWorker(empty, 'a', 100, 50);
  const reserve = (l: DailyBudget, reads: number, writes: number, head = headroom) =>
    reserveWorkerBudget(control, 'a', 1, 110, l, period, { reads, writes }, head);
  const first = reserve(ledger, 60, 8);
  const second = reserve(first, 40, 12);
  assert.deepEqual(second.reserved, ledger.cap);
  assert.deepEqual(ledger.reserved, { reads: 0, writes: 0 });
  assert.throws(() => reserve(second, 1, 0), /WORKER_BUDGET_EXHAUSTED/);
  assert.throws(() => reserve(first, 1, 13), /WORKER_BUDGET_EXHAUSTED/);
  assert.throws(() => reserve(ledger, 5, 1, { reads: 4, writes: 10 }), /WORKER_BUDGET_EXHAUSTED/);
  assert.throws(() => reserve(ledger, -1, 1), /INVALID_WORKER_BUDGET/);
});

test('period rollover requires a separate verified ledger and stale workers cannot reserve', () => {
  const first = claimWorker(empty, 'a', 100, 50);
  const second = claimWorker(first, 'b', 150, 50);
  assert.throws(() => reserveWorkerBudget(second, 'a', 1, 151, ledger, period, { reads: 1, writes: 1 }, headroom),
    /WORKER_LEASE_LOST/);
  assert.throws(() => reserveWorkerBudget(second, 'b', 2, 151, ledger, '2026-12-18', { reads: 1, writes: 1 }, headroom),
    /WORKER_BUDGET_PERIOD_CHANGED/);
});
