import assert from 'node:assert/strict';
import test from 'node:test';
import type { StandardStocktake, StocktakeCount } from '../../core/models/standard-stocktake.model';
import type { ReferenceStandard } from '../../core/models/standard.model';
import { buildStandardQrPayload } from './standard-qr';
import {
  buildStocktakeDocument, buildStocktakeLines, findScannedLots, sameStocktakeCounts, stocktakeExportRows,
  stocktakeLocations, stocktakeScope, stocktakeSkipReason, summarizeStocktakeLines,
} from './standard-stocktake';

const lot = (id: string, extra: Partial<ReferenceStandard> = {}): ReferenceStandard => ({
  id, name: `Chuẩn ${id}`, internal_id: `A00${id}`, lot_number: `L${id}`, unit: 'mg', initial_amount: 100, current_amount: 50,
  status: 'AVAILABLE', location: 'Tủ 1', ...extra,
});
const count = (actual: number, book = 50, extra: Partial<StocktakeCount> = {}): StocktakeCount => ({
  actual, book, unit: 'mg', name: 'n', code: 'c', note: '', by: 'u', byName: 'An', at: 1, ...extra,
});

test('the scope is current lots in the chosen locations, without used-up or deleted ones', () => {
  const lots = [
    lot('1'), lot('2', { location: ' Tủ 2 ' }), lot('3', { location: '' }), lot('4', { status: 'DEPLETED', current_amount: 0 }),
    lot('5', { _isDeleted: true }), lot('6', { lifecycle_status: 'RELEASED' }), lot('7', { status: 'IN_USE', current_amount: 0 }),
  ];
  assert.deepEqual(stocktakeScope(lots, []).map(item => item.id), ['1', '2', '3', '7']);
  assert.deepEqual(stocktakeScope(lots, ['Tủ 2']).map(item => item.id), ['2']);
  assert.deepEqual(stocktakeLocations(lots).map(item => [item.name, item.count]), [['Chưa ghi vị trí', 1], ['Tủ 1', 2], ['Tủ 2', 1]]);
});

test('a printed label, a record id and a typed code all find the bottle', () => {
  const lots = [lot('std 1/a'), lot('2', { status: 'DEPLETED', current_amount: 0 }), lot('3', { internal_id: 'A002', lifecycle_status: 'RELEASED' })];
  assert.deepEqual(findScannedLots(buildStandardQrPayload('https://lab.example', 'std 1/a'), lots).map(item => item.id), ['std 1/a']);
  assert.deepEqual(findScannedLots('2', lots).map(item => item.id), ['2']);
  assert.deepEqual(findScannedLots(' a002 ', lots).map(item => item.id), ['2'], 'a released code no longer points to its old bottle');
  assert.deepEqual(findScannedLots('https://lab.example/#/standards/unknown', lots), []);
  assert.deepEqual(findScannedLots('https://lab.example/#/standards/%E0%A4%A', lots), []);
});

test('lines separate matches, differences, borrowed and uncounted lots', () => {
  const lots = [lot('1'), lot('2'), lot('3'), lot('4', { status: 'IN_USE', current_holder: 'Bình' }), lot('5', { location: 'Tủ 9' })];
  const counts = { '1': count(50), '2': count(42.5), '5': count(10) };
  const lines = buildStocktakeLines(counts, lots, ['Tủ 1']);
  assert.deepEqual(lines.map(line => [line.id, line.kind, line.adjust]), [
    ['1', 'MATCH', false], ['2', 'DIFF', true], ['3', 'UNCOUNTED', false], ['4', 'BORROWED', false], ['5', 'DIFF', true],
  ], 'a counted lot stays in the record even outside the chosen location');
  assert.deepEqual(summarizeStocktakeLines(lines), { total: 5, match: 1, diff: 2, uncounted: 1, borrowed: 1, adjust: 2 });
  assert.equal(buildStocktakeLines(counts, lots, [], new Set(['2'])).find(line => line.id === '2')?.adjust, false);
});

test('a count is not applied when the book moved, the lot is borrowed or it is gone', () => {
  const line = { book: 50, unit: 'mg', actual: 40 };
  assert.equal(stocktakeSkipReason(line, lot('1')), null);
  assert.match(stocktakeSkipReason(line, lot('1', { current_amount: 45 }))!, /đã đổi thành 45 mg/);
  assert.match(stocktakeSkipReason(line, lot('1', { unit: 'g' }))!, /đã đổi/);
  assert.match(stocktakeSkipReason(line, lot('1', { status: 'IN_USE' }))!, /đang được mượn/);
  assert.match(stocktakeSkipReason(line, null)!, /không còn/);
  assert.equal(buildStocktakeLines({ '1': count(40) }, [lot('1', { current_amount: 45 })], [])[0].adjust, true, 'the record must show it as skipped, not as declined');
  assert.equal(stocktakeSkipReason({ book: 0.3, unit: 'mg', actual: 0 }, lot('1', { current_amount: 0.1 + 0.2 })), null);
});

test('any new or corrected count is noticed before approval', () => {
  const counts = { '1': count(50), '2': count(42) };
  assert.equal(sameStocktakeCounts(counts, { '2': count(42), '1': count(50) }), true);
  assert.equal(sameStocktakeCounts(counts, { '1': count(50) }), false);
  assert.equal(sameStocktakeCounts(counts, { ...counts, '2': count(42, 50, { at: 2 }) }), false);
  assert.equal(sameStocktakeCounts(counts, { ...counts, '2': count(41) }), false);
});

test('the record prints and exports every line with what really happened', () => {
  const lots = [lot('1'), lot('2'), lot('3'), lot('4')];
  const lines = buildStocktakeLines({ '1': count(50), '2': count(42.5), '3': count(60) }, lots, []);
  const session: StandardStocktake = {
    id: 's', title: 'Tháng 12', status: 'COMPLETED', locations: [], createdBy: 'u', createdByName: 'An', createdAt: 1, counts: {}, lines,
    outcomes: { '2': { result: 'APPLIED', reason: '', at: 1 }, '3': { result: 'SKIPPED', reason: 'Lọ đang được mượn', at: 1 } },
    approvedByName: 'Chi', approvedAt: 2,
  };
  assert.deepEqual(stocktakeExportRows(session).map(row => [row['Chênh lệch'], row['Kết quả']]), [
    [0, 'Khớp sổ'], [-7.5, 'Đã điều chỉnh'], [10, 'Chưa điều chỉnh: Lọ đang được mượn'], ['', 'Chưa kiểm'],
  ]);
  const document = buildStocktakeDocument(session);
  assert.deepEqual(document.sections.map(section => section.title), [
    'Thông tin', 'Lọ có chênh lệch (2)', 'Lọ khớp sổ (1)', 'Lọ chưa kiểm (1)', 'Xác nhận',
  ]);
  assert.ok(document.sections.every(section => section.rows.every(row => row.cells.length === section.columns.length)));
});
