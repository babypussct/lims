/** Pure control transitions. In production the caller must evaluate these
 * against authoritative server time and atomically persist the resulting
 * control/ledger state in a transaction. This module performs no I/O. */
export interface WorkerLease {
  owner: string;
  fence: number;
  expiresAtMs: number;
}

export interface WorkerControl {
  lastFence: number;
  lease: WorkerLease | null;
}

export interface WorkCost { reads: number; writes: number; }
export interface DailyBudget {
  period: string; // Resolved by a trusted service using the verified quota timezone.
  cap: WorkCost;
  reserved: WorkCost;
}

const nonnegative = (n: number) => Number.isSafeInteger(n) && n >= 0;
const positive = (n: number) => nonnegative(n) && n > 0;
const validOwner = (s: string) => typeof s === 'string' && !!s.trim() && s.length <= 200;

function validateControl(c: WorkerControl): void {
  if (!nonnegative(c.lastFence) || (c.lease && (!validOwner(c.lease.owner)
    || !positive(c.lease.fence) || c.lease.fence !== c.lastFence || !positive(c.lease.expiresAtMs))))
    throw new Error('INVALID_WORKER_CONTROL');
}

function expiry(nowMs: number, durationMs: number): number {
  if (!nonnegative(nowMs) || !positive(durationMs) || !positive(nowMs + durationMs))
    throw new Error('INVALID_LEASE_TIME');
  return nowMs + durationMs;
}

export function claimWorker(control: WorkerControl, owner: string, nowMs: number, durationMs: number): WorkerControl {
  validateControl(control);
  if (!validOwner(owner)) throw new Error('INVALID_WORKER_OWNER');
  const expiresAtMs = expiry(nowMs, durationMs);
  if (control.lease && control.lease.expiresAtMs > nowMs) throw new Error('WORKER_LEASE_HELD');
  const fence = control.lastFence + 1;
  if (!positive(fence)) throw new Error('WORKER_FENCE_EXHAUSTED');
  return { lastFence: fence, lease: { owner, fence, expiresAtMs } };
}

/** Check this inside every transaction that publishes, checkpoints or acknowledges. */
export function requireWorkerLease(control: WorkerControl, owner: string, fence: number, nowMs: number): WorkerLease {
  validateControl(control);
  if (!nonnegative(nowMs)) throw new Error('INVALID_LEASE_TIME');
  const lease = control.lease;
  if (!lease || lease.owner !== owner || lease.fence !== fence || lease.expiresAtMs <= nowMs)
    throw new Error('WORKER_LEASE_LOST');
  return { ...lease };
}

export function renewWorker(control: WorkerControl, owner: string, fence: number, nowMs: number, durationMs: number): WorkerControl {
  const lease = requireWorkerLease(control, owner, fence, nowMs);
  return { lastFence: control.lastFence, lease: { ...lease, expiresAtMs: expiry(nowMs, durationMs) } };
}

export function releaseWorker(control: WorkerControl, owner: string, fence: number, nowMs: number): WorkerControl {
  requireWorkerLease(control, owner, fence, nowMs);
  return { lastFence: control.lastFence, lease: null };
}

function validCost(cost: WorkCost): boolean {
  return !!cost && nonnegative(cost.reads) && nonnegative(cost.writes);
}

/** Reserve the conservative upper bound before any billable work. A crash or
 * uncertain charge does not refund the reservation. The external adapter must
 * account for transaction/rule/index/retry overhead and actual global usage. */
export function reserveWorkerBudget(control: WorkerControl, owner: string, fence: number, nowMs: number,
  ledger: DailyBudget, currentPeriod: string, cost: WorkCost, globalHeadroom: WorkCost): DailyBudget {
  requireWorkerLease(control, owner, fence, nowMs);
  if (typeof currentPeriod !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(currentPeriod)
    || ledger.period !== currentPeriod) throw new Error('WORKER_BUDGET_PERIOD_CHANGED');
  if (![ledger.cap, ledger.reserved, cost, globalHeadroom].every(validCost)
    || ledger.reserved.reads > ledger.cap.reads || ledger.reserved.writes > ledger.cap.writes
    || (cost.reads === 0 && cost.writes === 0)) throw new Error('INVALID_WORKER_BUDGET');
  const reserved = { reads: ledger.reserved.reads + cost.reads, writes: ledger.reserved.writes + cost.writes };
  if (!validCost(reserved) || reserved.reads > ledger.cap.reads || reserved.writes > ledger.cap.writes
    || cost.reads > globalHeadroom.reads || cost.writes > globalHeadroom.writes)
    throw new Error('WORKER_BUDGET_EXHAUSTED');
  return { period: ledger.period, cap: { ...ledger.cap }, reserved };
}
