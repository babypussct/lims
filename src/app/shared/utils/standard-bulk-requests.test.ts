import assert from 'node:assert/strict';
import test from 'node:test';
import type { ReferenceStandard, StandardRequest } from '../../core/models/standard.model';
import {
  buildBulkRequestRows, bulkRequestRowError, findExpiredHeldRequests, groupBulkRequestRows,
  runBulkRequests, selectBulkRequestRows,
} from './standard-bulk-requests';

const now = new Date(2026, 11, 29, 10);
const standard = (id: string, extra: Partial<ReferenceStandard> = {}): ReferenceStandard => ({
  id, name: `Chuẩn ${id}`, internal_id: `A-${id}`, unit: 'mg', initial_amount: 100, current_amount: 50,
  status: 'AVAILABLE', expiry_date: '2027-06-30', has_pending_request: true, ...extra,
});
const request = (id: string, std: ReferenceStandard | undefined, extra: Partial<StandardRequest> = {}): StandardRequest => ({
  id, standardId: std?.id || 'missing', standardName: std?.name || 'Không rõ', requestedBy: 'u1', requestedByName: 'An',
  requestDate: 1, purpose: 'Phân tích', status: 'PENDING_APPROVAL', totalAmountUsed: 0, standardDetails: std, ...extra,
});
const held = (id: string, extra: Partial<ReferenceStandard> = {}) => standard(id, { status: 'IN_USE', current_request_id: `r${id}`, ...extra });

test('approval lists pending lots only and explains the ones that cannot be handed out', () => {
  const rows = buildBulkRequestRows('approve', [
    request('r1', standard('1'), { expectedAmount: 5 }),
    request('r2', standard('2', { expiry_date: '2026-12-28' })),
    request('r3', undefined),
    request('r4', standard('4'), { status: 'IN_PROGRESS' }),
    request('r5', standard('5', { expiry_date: '2026-12-29' })),
  ], now);
  assert.deepEqual(rows.map(row => [row.requestId, row.amount, row.blockedReason]), [
    ['r1', 5, null],
    ['r2', null, 'Hết hạn'],
    ['r3', null, 'Chưa tải được thông tin lọ chuẩn'],
    ['r5', null, null],
  ]);
  assert.equal(bulkRequestRowError('approve', rows[0]), null);
  assert.match(bulkRequestRowError('approve', { ...rows[0], amount: -1 })!, /không âm/);
  assert.match(bulkRequestRowError('approve', { ...rows[0], purpose: ' ' })!, /mục đích/);
});

test('a return keeps the reported amount and refuses totals that do not fit the bottle', () => {
  const [row] = buildBulkRequestRows('receive', [
    request('r1', held('1'), { status: 'PENDING_RETURN', totalAmountUsed: 10, reportedAmountUsed: 12 }),
  ], now);
  assert.equal(row.amount, 12);
  assert.equal(bulkRequestRowError('receive', row), null);
  assert.match(bulkRequestRowError('receive', { ...row, amount: null })!, /Nhập lượng/);
  assert.match(bulkRequestRowError('receive', { ...row, amount: 9 })!, /nhỏ hơn 10/);
  assert.equal(bulkRequestRowError('receive', { ...row, amount: 60 }), null);
  assert.match(bulkRequestRowError('receive', { ...row, amount: 61 })!, /Vượt quá tồn/);
  assert.match(bulkRequestRowError('receive', { ...row, isDepleted: true })!, /lý do/);
  assert.equal(bulkRequestRowError('receive', { ...row, isDepleted: true, amount: 60 }), null, 'an empty bottle needs no reason');
});

test('a return in another unit or for another loan must be handled on its own', () => {
  const rows = buildBulkRequestRows('receive', [
    request('r1', held('1'), { status: 'PENDING_RETURN', reportedAmountUsed: 1, reportedUnit: 'g' }),
    request('r2', held('2', { current_request_id: 'other' }), { status: 'PENDING_RETURN' }),
  ], now);
  assert.match(rows[0].blockedReason!, /Đơn vị/);
  assert.match(rows[1].blockedReason!, /không còn được giao/);
});

test('only one request per lot can be selected and blocked rows stay unselected', () => {
  const rows = buildBulkRequestRows('approve', [
    request('r1', standard('1')), request('r2', standard('1'), { requestedBy: 'u2', requestedByName: 'Bình' }),
    request('r3', standard('3', { current_amount: 0 })),
  ], now);
  const all = selectBulkRequestRows(rows, new Set(['r1', 'r2', 'r3']), true);
  assert.deepEqual(all.map(row => row.selected), [true, false, false]);
  const switched = selectBulkRequestRows(all, new Set(['r2']), true);
  assert.deepEqual(switched.map(row => row.selected), [false, true, false]);
  assert.deepEqual(groupBulkRequestRows(rows).map(group => [group.requesterName, group.rows.length]), [['An', 2], ['Bình', 1]]);
});

test('one refused lot does not stop the rest, and an account change does', async () => {
  const rows = buildBulkRequestRows('approve', ['1', '2', '3'].map(id => request(`r${id}`, standard(id))), now);
  const states: string[] = [];
  const result = await runBulkRequests(rows, async row => {
    if (row.requestId === 'r2') throw new Error('Chuẩn đang được sử dụng');
  }, (id, state, message) => states.push([id, state, message].filter(Boolean).join(':')));
  assert.deepEqual(result, { done: 2, failed: 1, stopped: false });
  assert.deepEqual(states, ['r1:running', 'r1:done', 'r2:running', 'r2:failed:Chuẩn đang được sử dụng', 'r3:running', 'r3:done']);

  let calls = 0;
  assert.deepEqual(await runBulkRequests(rows, async () => { calls++; }, () => {}, () => calls < 1), { done: 1, failed: 0, stopped: true });
});

test('a lot is overdue the day after its expiry date and only while it is borrowed', () => {
  const list = [
    request('r1', held('1', { expiry_date: '2026-12-28' }), { status: 'IN_PROGRESS' }),
    request('r2', held('2', { expiry_date: '2026-12-29' }), { status: 'IN_PROGRESS' }),
    request('r3', held('3', { expiry_date: '2026-12-01' }), { status: 'PENDING_RETURN' }),
    request('r4', held('4', { expiry_date: undefined }), { status: 'IN_PROGRESS' }),
  ];
  assert.deepEqual(findExpiredHeldRequests(list, now).map(item => item.id), ['r1']);
});
