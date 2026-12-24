import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StockCardGapError, buildInventoryCountDocument, buildStockCardDocument } from './inventory-print-document';
import { StockHistoryItem } from '../../core/models/inventory.model';

const item = { id: 'HC01', name: 'Dung môi thử', stock: 7, unit: 'mL', lotNumber: 'LOT-A' };
const history: StockHistoryItem[] = [
  { id: 'first', timestamp: new Date('2026-09-01'), actionType: 'CREATE', amountChange: 10, stockAfter: 10, user: 'A', reference: 'Khởi tạo' },
  { id: 'last', timestamp: new Date('2026-10-01'), actionType: 'EXPORT', amountChange: -3, stockAfter: 7, user: 'B', reference: 'Dùng mẻ' },
];
test('stock card sorts all history and reconciles opening, changes and current balance without modifying input', () => {
  const snapshot = structuredClone(history);
  const doc = buildStockCardDocument(item, [...history].reverse());
  assert.deepEqual(doc.sections[1].rows.map(row => row.key), ['first', 'last']);
  assert.match(doc.sections[0].rows.at(-1)!.cells[1], /0 \/ 7 mL/);
  assert.deepEqual(history, snapshot);
});
test('stock cards block incomplete, inconsistent, missing-date and stale histories', () => {
  assert.throws(() => buildStockCardDocument(item, []), /Chưa có lịch sử/);
  assert.throws(() => buildStockCardDocument(item, [history[0], { ...history[1], amountChange: -2 }]), /liên tục/);
  assert.throws(() => buildStockCardDocument({ ...item, stock: 8 }, history), /chưa khớp/);
  assert.throws(() => buildStockCardDocument(item, [{ ...history[0], timestamp: null }, history[1]]), /liên tục/);
});
test('stock cards start at the latest checkpoint and still verify everything after it', () => {
  const gap: StockHistoryItem = { ...history[1], id: 'gap', stockAfter: 4 };
  const checkpoint: StockHistoryItem = { id: 'mark', timestamp: new Date('2026-11-01'), actionType: 'RECONCILE', amountChange: 0, stockAfter: 9, user: 'QL', reference: 'Mốc' };
  const use: StockHistoryItem = { id: 'use', timestamp: new Date('2026-11-02'), actionType: 'SOP_DEDUCT', amountChange: -2, stockAfter: 7, user: 'B', reference: 'Mẻ', requestId: 'R' };
  const doc = buildStockCardDocument(item, [use, gap, checkpoint, history[0]]);
  assert.deepEqual(doc.sections[1].rows.map(row => row.key), ['mark', 'use']);
  assert.match(doc.sections[1].rows[1].cells[1], /Dùng SOP/);
  assert.match(doc.sections[0].rows[1].cells[1], /mốc đối soát gần nhất/);
  assert.throws(() => buildStockCardDocument(item, [checkpoint, { ...use, stockAfter: 6 }]), StockCardGapError);
});
test('inventory count prints all filtered items, preserves zero balances and leaves actual counts blank', () => {
  const doc = buildInventoryCountDocument([item, { ...item, id: 'HC02', stock: 0 }], 'Phạm vi đang lọc');
  assert.equal(doc.orientation, 'landscape');
  assert.equal(doc.sections[0].rows.length, 2);
  assert.equal(doc.sections[0].rows[1].cells[3], '0');
  assert.equal(doc.sections[0].rows[1].cells[4], '________________');
  assert.match(doc.notice, /danh sách đang lọc/);
});
