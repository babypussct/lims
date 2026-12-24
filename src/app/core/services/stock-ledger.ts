import {
  DocumentSnapshot, Firestore, Transaction, collection, doc, serverTimestamp
} from 'firebase/firestore';
import type { StockHistoryItem } from '../models/inventory.model';

/** Largest rounding error accepted between a requested change and the stored balance. */
const STOCK_TOLERANCE = 1e-6;

/** A batch refers to a chemical whose inventory record is gone; its stock cannot be accounted for. */
export class StockItemMissingError extends Error {}

export type StockSnapshots = Map<string, DocumentSnapshot>;

/** One signed amount per item. A batch may list the same item several times. */
export function sumStockDeltas(
  items: readonly { name: string; amount: number }[],
  sign: 1 | -1
): Record<string, number> {
  const deltas: Record<string, number> = {};
  items.forEach(item => {
    deltas[item.name] = (deltas[item.name] || 0) + item.amount * sign;
  });
  return deltas;
}

/** Firestore requires every read to happen before the first write of a transaction. */
export async function readStockSnapshots(
  transaction: Transaction,
  db: Firestore,
  appId: string,
  names: readonly string[]
): Promise<StockSnapshots> {
  const snapshots = await Promise.all(names.map(name =>
    transaction.get(doc(db, 'artifacts', appId, 'inventory', name))
  ));
  return new Map(names.map((name, index) => [name, snapshots[index]]));
}

/**
 * Changes stock for a batch workflow and records each change on the item's
 * stock card in the same transaction, so the two can never drift apart.
 *
 * Throws, and so aborts the whole transaction, when any item is missing or
 * short. Returns the committed balances.
 */
export function stageWorkflowStockChanges(
  transaction: Transaction,
  snapshots: StockSnapshots,
  deltas: Record<string, number>,
  context: { requestId: string; reference: string; user: string; marker?: Record<string, unknown> }
): Record<string, number> {
  const stocks: Record<string, number> = {};

  for (const [name, delta] of Object.entries(deltas)) {
    if (!Number.isFinite(delta)) throw new Error(`Lượng thay đổi kho của "${name}" không hợp lệ.`);
    const snapshot = snapshots.get(name);
    if (!snapshot?.exists()) {
      throw new StockItemMissingError(`Hóa chất "${name}" không còn trong kho nên chưa thay đổi gì. Hãy kiểm tra Kho hóa chất trước.`);
    }

    const before = Number(snapshot.data()['stock'] || 0);
    const after = before + delta;
    if (!Number.isFinite(after) || (delta < 0 && after < -STOCK_TOLERANCE)) {
      throw new Error(`Kho không đủ "${name}". Tồn: ${before}, Cần: ${Math.abs(delta)}`);
    }
    const stock = Math.max(0, after);
    stocks[name] = stock;
    if (stock === before) continue;

    transaction.update(snapshot.ref, { stock, ...context.marker, lastUpdated: serverTimestamp() });
    const entry: StockHistoryItem = {
      timestamp: serverTimestamp(),
      lastUpdated: serverTimestamp(),
      actionType: stock < before ? 'SOP_DEDUCT' : 'SOP_RETURN',
      amountChange: stock - before,
      stockAfter: stock,
      reference: context.reference.slice(0, 5000),
      user: context.user,
      requestId: context.requestId
    };
    transaction.set(doc(collection(snapshot.ref, 'history')), entry);
  }

  return stocks;
}
