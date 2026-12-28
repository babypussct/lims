import type { Log, PrintData } from '../../core/models/log.model';
import type { Request } from '../../core/models/request.model';
import type { InclusiveDateRange } from '../../shared/utils/date-range';
import { timestampToDate, timestampToMillis } from '../../shared/utils/timestamp';
import {
  describeFinalAmountNxtApprovals, describeUnresolvedNxtApprovals, needsLegacyNxtPrintData,
  resolveNxtInventoryDeltas
} from './statistics-report.utils';

/**
 * First day whose balances can be checked against the stock cards. January and
 * February 2026 were the trial run: balances were reset by hand and approvals
 * were withdrawn without naming the request. The lab accepted this new start.
 */
export const NXT_BASELINE = new Date(2026, 2, 1);
/**
 * Since this day every row states its own stock effect. Earlier rows have to be
 * read together, from the first one, to work out what they did to the stock.
 */
const SELF_CONTAINED_SINCE = new Date(2026, 7, 28);
const FIRST_LOG = new Date(2026, 0, 1);

/** Stock deltas are sums of decimals; anything below this is rounding. */
const NOISE = 1e-9;
const DRIFT_TOLERANCE = 1e-3;
/** A balance typed again this soon after an import corrects that import. */
const CORRECTION_WINDOW_MS = 15 * 60_000;

const APPROVALS = new Set(['DIRECT_APPROVE', 'DIRECT_APPROVE_PLAN', 'APPROVE_REQUEST']);
const REVOCATIONS = new Set(['REVOKE_APPROVE', 'REVOKE_AND_REJECT']);
/** Rows about one chemical. Reference standards also log old/new amounts but are not in this store. */
const MANUAL = new Set(['STOCK_IN', 'STOCK_OUT', 'CREATE_ITEM', 'UPDATE_INFO', 'DELETE_ITEM', 'BULK_ZERO']);

type Amounts = Record<string, number>;

export interface NxtLedger {
  /** Every row that moved stock, oldest first, each with its own inventoryDeltas. */
  movements: Log[];
  /** Rows whose stock effect cannot be worked out from what was supplied. */
  unresolved: Log[];
  /** Approvals counted together with a later edit that recorded no amounts. */
  combined: Log[];
}

/** a + factor * b, without items that cancel out. */
function combine(a: Amounts, b: Amounts, factor: 1 | -1): Amounts {
  const result = { ...a };
  for (const [id, value] of Object.entries(b)) {
    const total = (result[id] || 0) + factor * value;
    if (Math.abs(total) < NOISE) delete result[id];
    else result[id] = total;
  }
  return result;
}

const negate = (amounts: Amounts) => combine({}, amounts, -1);

function amountsInPrintJob(printData: PrintData | undefined): Amounts | null {
  return printData?.items?.length
    ? negate(resolveNxtInventoryDeltas({ action: 'DIRECT_APPROVE' } as Log, printData))
    : null;
}

function amountsInRequest(request: Request | undefined): Amounts | null {
  if (!request || !Array.isArray(request.items) || request.items.length === 0) return null;
  let amounts: Amounts = {};
  for (const { name, amount } of request.items) {
    if (typeof name !== 'string' || !name || typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return null;
    amounts = combine(amounts, { [name]: amount }, 1);
  }
  return amounts;
}

function amountsInSummary(value: unknown): Amounts | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const amounts: Amounts = {};
  for (const [id, item] of Object.entries(value)) {
    const amount: unknown = (item as { amount?: unknown } | null)?.amount;
    if (!id || typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return null;
    if (amount) amounts[id] = amount;
  }
  return amounts;
}

function recordsDeltas(log: Log): boolean {
  const deltas: unknown = log.inventoryDeltas;
  return !!deltas && typeof deltas === 'object' && !Array.isArray(deltas)
    && Object.values(deltas).every(value => typeof value === 'number' && Number.isFinite(value));
}

/** Rows whose print job is needed to work out their stock effect. */
export function needsNxtPrintData(log: Log): boolean {
  return needsLegacyNxtPrintData(log) || (log.action === 'EDIT_REQUEST' && !recordsDeltas(log));
}

/**
 * Work out what every audit row did to the stock.
 *
 * Rows written since SELF_CONTAINED_SINCE say so themselves. Before that,
 * withdrawing an approval returned its chemicals without recording amounts, and
 * most edits recorded none either. Following each request from approval to
 * withdrawal gives those amounts back: what an edit changed is the difference
 * between the print jobs around it, and a withdrawal returned what was held.
 *
 * Nothing is guessed. A row that still cannot be explained is `unresolved`, and
 * the caller must not present a balance built without it.
 */
export function buildNxtLedger(
  logs: readonly Log[],
  printDataByLog: ReadonlyMap<string, PrintData>,
  requestsById: ReadonlyMap<string, Request> = new Map()
): NxtLedger {
  const rows = logs
    .map(log => ({ log, time: timestampToMillis(log.timestamp), deltas: {} as Amounts }))
    .filter((row): row is { log: Log; time: number; deltas: Amounts } => row.time !== null)
    .sort((a, b) => a.time - b.time);

  /** Last known amounts of each request; kept after a withdrawal on purpose, see below. */
  const held = new Map<string, Amounts>();
  /** Old approvals did not name their request; it was stamped in the same commit. */
  const approvedAt = new Map<number, Amounts>();
  /**
   * A row whose effect becomes known only once later amounts of the request are
   * known; `since` sums the edits after it that stated their own effect.
   */
  const waiting = new Map<string, { row: typeof rows[number]; before: Amounts; merged: boolean; since: Amounts }>();
  const unresolved: Log[] = [];
  const combined: Log[] = [];
  /** Balance since the item was created, where the log shows it. */
  const balances = new Map<string, number>();
  const lastImport = new Map<string, typeof rows[number]>();

  const settle = (requestId: string, amounts: Amounts) => {
    const open = waiting.get(requestId);
    if (!open) return;
    waiting.delete(requestId);
    open.row.deltas = combine(open.before, combine(amounts, open.since, 1), -1);
    if (open.merged) combined.push(open.row.log);
  };

  for (const row of rows) {
    const { log } = row;
    const printData = printDataByLog.get(log.id) || log.printData;
    const requestId = log.requestId || (printData as { requestId?: string } | undefined)?.requestId || '';
    const own = recordsDeltas(log) ? combine({}, log.inventoryDeltas!, 1) : null;

    if (APPROVALS.has(log.action)) {
      const amounts = own ? negate(own) : amountsInPrintJob(printData);
      if (amounts) {
        row.deltas = negate(amounts);
        if (requestId) held.set(requestId, amounts);
      } else if (requestId) {
        held.delete(requestId);
        waiting.set(requestId, { row, before: {}, merged: false, since: {} });
      } else {
        unresolved.push(log);
      }
      if (amounts && !requestId) approvedAt.set(row.time, amounts);
    } else if (log.action === 'EDIT_REQUEST') {
      const change = Array.isArray(log.diff) ? log.diff.find(entry => entry.field === 'inventoryItems') : undefined;
      const [before, after] = change ? [amountsInSummary(change.oldValue), amountsInSummary(change.newValue)] : [null, null];
      const printed = amountsInPrintJob(printData);
      const known = held.get(requestId) ?? approvedAt.get(timestampToMillis(requestsById.get(requestId)?.approvedAt) ?? NaN) ?? null;
      let next: Amounts | null = null;
      if (own) {
        row.deltas = own;
        next = known ? combine(known, own, -1) : printed;
        const open = waiting.get(requestId);
        if (next) settle(requestId, combine(next, own, 1));
        else if (open) open.since = combine(open.since, own, 1);
      } else if (known && printed && (change || !Array.isArray(log.diff))) {
        // Preferred over the summary, which keeps one amount for an item listed twice.
        row.deltas = combine(known, printed, -1);
        next = printed;
      } else if (before && after) {
        row.deltas = combine(before, after, -1);
        next = printed ?? after;
        settle(requestId, combine(next, row.deltas, 1));
      } else if (Array.isArray(log.diff) && !change) {
        // The edit listed what it changed, and stock was not among it.
        next = known ?? printed;
        if (next) settle(requestId, next);
      } else if (printed) {
        const open = waiting.get(requestId);
        if (open) open.merged = true;
        else unresolved.push(log);
        settle(requestId, printed);
        next = printed;
      } else {
        const open = waiting.get(requestId);
        if (open) open.merged = true;
        else if (known) waiting.set(requestId, { row, before: known, merged: false, since: {} });
        else unresolved.push(log);
        held.delete(requestId);
      }
      if (next) held.set(requestId, next);
    } else if (REVOCATIONS.has(log.action)) {
      // The old app returned the amounts again when a withdrawal was repeated,
      // so they stay on record after the first one.
      const amounts = own ?? held.get(requestId) ?? amountsInRequest(requestsById.get(requestId));
      if (amounts) {
        row.deltas = amounts;
        settle(requestId, amounts);
        held.set(requestId, amounts);
      } else {
        unresolved.push(log);
      }
    } else if (own || MANUAL.has(log.action)) {
      row.deltas = own ?? combine({}, resolveNxtInventoryDeltas(log), 1);
      if (own && requestId && held.has(requestId)) held.set(requestId, combine(held.get(requestId)!, own, -1));

      const itemId = log.targetId || '';
      if (log.action === 'CREATE_ITEM' && balances.has(itemId)) {
        // Creating an existing item replaced its balance.
        row.deltas = combine(row.deltas, { [itemId]: balances.get(itemId)! }, -1);
      } else if (log.action === 'CREATE_ITEM') {
        balances.set(itemId, 0);
      }
      const typed = row.deltas[itemId] || 0;
      const imported = lastImport.get(itemId);
      if (log.action === 'UPDATE_INFO' && typed < 0 && imported
        && row.time - imported.time <= CORRECTION_WINDOW_MS && imported.deltas[itemId] + typed >= 0) {
        imported.deltas = combine(imported.deltas, { [itemId]: typed }, 1);
        if (balances.has(itemId)) balances.set(itemId, balances.get(itemId)! + typed);
        row.deltas = {};
      } else if (typed > 0) {
        lastImport.set(itemId, row);
      }
    }

    for (const [id, delta] of Object.entries(row.deltas)) {
      if (balances.has(id)) balances.set(id, balances.get(id)! + delta);
    }
    if (log.action === 'DELETE_ITEM') balances.delete(log.targetId || '');
  }

  // The stored request holds the amounts after its last edit.
  for (const [requestId, open] of [...waiting]) {
    const amounts = amountsInRequest(requestsById.get(requestId));
    if (amounts) settle(requestId, amounts);
    else unresolved.push(open.row.log);
  }

  return {
    movements: rows
      .filter(row => Object.keys(row.deltas).length > 0)
      .map(row => ({ ...row.log, inventoryDeltas: row.deltas })),
    unresolved,
    combined
  };
}

export interface NxtDrift { id: string; since: Date; difference: number }

/**
 * Every manual stock change records the balance it left behind. Walking back
 * from today's stock must pass through each of those balances; where it does
 * not, some change was never logged. Returns the newest mismatch per item.
 */
export function findNxtDrift(
  movements: readonly Log[],
  inventory: readonly { id: string; stock: number }[]
): NxtDrift[] {
  const balances = new Map(inventory.map(item => [item.id, Number(item.stock) || 0]));
  const drift = new Map<string, NxtDrift>();
  for (let index = movements.length - 1; index >= 0; index--) {
    const log = movements[index];
    const id = log.targetId || '';
    const recorded = log.metadata?.['newValue'];
    if (MANUAL.has(log.action) && typeof recorded === 'number' && balances.has(id) && !drift.has(id)) {
      const difference = balances.get(id)! - recorded;
      if (Math.abs(difference) > DRIFT_TOLERANCE) drift.set(id, { id, since: timestampToDate(log.timestamp)!, difference });
    }
    for (const [item, delta] of Object.entries(log.inventoryDeltas ?? {})) {
      if (balances.has(item)) balances.set(item, balances.get(item)! - delta);
    }
  }
  return [...drift.values()];
}

export interface NxtSource<Item> {
  /** Today's stock, read again on every call. */
  inventory: () => Promise<Item[]>;
  logs: (from: Date, to: Date) => Promise<Log[]>;
  printData: (logs: readonly Log[]) => Promise<Map<string, PrintData>>;
  requests: (logs: readonly Log[]) => Promise<Map<string, Request>>;
}

const formatDay = (date: Date) => date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
const formatAmount = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 3 });

/** Everything the N-X-T table needs, checked against the balances recorded on the way. */
export async function loadNxtLedger<Item extends { id: string; stock: number; name?: string; unit?: string }>(
  source: NxtSource<Item>,
  range: InclusiveDateRange,
  assertCurrent: () => void
): Promise<{ inventory: Item[]; movements: Log[]; printData: Map<string, PrintData>; note: string; covered: boolean }> {
  if (range.end < NXT_BASELINE) {
    return {
      inventory: [], movements: [], printData: new Map(), covered: false,
      note: `Kho được theo dõi chính thức từ ${formatDay(NXT_BASELINE)}, nên khoảng thời gian này chưa có nhập - xuất - tồn.`
    };
  }

  // Rows after the period are needed too: they lead back from today's stock.
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const from = range.start < SELF_CONTAINED_SINCE ? FIRST_LOG : range.start;
  const load = async () => {
    const inventory = await source.inventory();
    assertCurrent();
    const logs = await source.logs(from, today);
    assertCurrent();
    const printData = await source.printData(logs.filter(needsNxtPrintData));
    assertCurrent();
    // What happened before the baseline does not enter any balance shown here.
    const counted = (rows: readonly Log[]) => rows.filter(log => (timestampToMillis(log.timestamp) ?? 0) >= NXT_BASELINE.getTime());
    let ledger = buildNxtLedger(logs, printData);
    const open = counted(ledger.unresolved);
    if (open.length > 0) {
      const requests = await source.requests(open);
      assertCurrent();
      ledger = buildNxtLedger(logs, printData, requests);
    }
    const unresolved = counted(ledger.unresolved);
    if (unresolved.length > 0) throw new Error(describeUnresolvedNxtApprovals(unresolved));
    return { inventory, printData, ledger, combined: counted(ledger.combined), drift: findNxtDrift(ledger.movements, inventory) };
  };

  let result = await load();
  // An approval saved between the two reads looks like drift; read once more.
  if (result.drift.length > 0) result = await load();

  const names = new Map(result.inventory.map(item => [item.id, item]));
  const notes = [
    range.start < NXT_BASELINE ? `Tính từ ${formatDay(NXT_BASELINE)}, ngày kho được theo dõi chính thức.` : '',
    describeFinalAmountNxtApprovals(result.combined),
    result.drift.length > 0
      ? `Cần kiểm tra thẻ kho: ${result.drift.map(({ id, since, difference }) =>
          `${names.get(id)?.name || id} lệch ${formatAmount(difference)} ${names.get(id)?.unit || ''} sau ${formatDay(since)}`).join('; ')}.`
      : ''
  ];
  return {
    inventory: result.inventory, movements: result.ledger.movements, printData: result.printData,
    note: notes.filter(Boolean).join(' '), covered: true
  };
}
