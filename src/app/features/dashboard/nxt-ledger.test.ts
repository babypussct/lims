import assert from 'node:assert/strict';
import test from 'node:test';
import type { Log, PrintData } from '../../core/models/log.model';
import type { Request } from '../../core/models/request.model';
import { NxtSource, buildNxtLedger, findNxtDrift, loadNxtLedger, needsNxtPrintData } from './nxt-ledger';
import { aggregateNxtMovements } from './statistics-report.utils';

const at = (value: string) => new Date(`${value}:00+07:00`);
let sequence = 0;
const log = (action: string, time: string, extra: Record<string, unknown> = {}): Log =>
  ({ id: `log-${sequence++}`, action, details: '', user: 'x', timestamp: at(time), ...extra }) as unknown as Log;
const job = (amounts: Record<string, number>, requestId?: string) => ({
  requestId, items: Object.entries(amounts).map(([name, stockNeed]) => ({ name, stockNeed }))
}) as unknown as PrintData;
const request = (id: string, items: [string, number][], extra: object = {}) =>
  ({ id, items: items.map(([name, amount]) => ({ name, amount })), ...extra }) as unknown as Request;
const inventoryDiff = (oldValue: Record<string, number>, newValue: Record<string, number>) => {
  const summary = (value: Record<string, number>) => Object.fromEntries(Object.entries(value).map(([id, amount]) => [id, { amount }]));
  return [{ field: 'inventoryItems', oldValue: summary(oldValue), newValue: summary(newValue) }];
};
const net = (movements: Log[], id: string) => movements.reduce((sum, row) => sum + (row.inventoryDeltas?.[id] || 0), 0);
const deltasOf = (movements: Log[], row: Log) => movements.find(item => item.id === row.id)?.inventoryDeltas;

test('a withdrawn approval returns what the request held after its last edit', () => {
  const approve = log('DIRECT_APPROVE', '2026-06-16T08:00', { requestId: 'r' });
  const edit = log('EDIT_REQUEST', '2026-06-17T08:00', { requestId: 'r' });
  const withdraw = log('REVOKE_AND_REJECT', '2026-06-18T08:00', { requestId: 'r' });
  const { movements, unresolved } = buildNxtLedger([withdraw, edit, approve],
    new Map([[approve.id, job({ a: 100, b: 2 })], [edit.id, job({ a: 120, c: 1 })]]));

  assert.deepEqual(unresolved, []);
  assert.deepEqual(deltasOf(movements, approve), { a: -100, b: -2 });
  assert.deepEqual(deltasOf(movements, edit), { a: -20, b: 2, c: -1 });
  assert.deepEqual(deltasOf(movements, withdraw), { a: 120, c: 1 });
  assert.equal(approve.inventoryDeltas, undefined, 'stored rows are left as they are');
});

test('a repeated withdrawal returned the stock again in the old app, and one that states its amounts is taken as is', () => {
  const approve = log('DIRECT_APPROVE', '2026-06-02T08:00', { requestId: 'r' });
  const again = ['08:10', '08:20', '08:30'].map(time => log('REVOKE_APPROVE', `2026-06-02T${time}`, { requestId: 'r' }));
  const old = buildNxtLedger([approve, ...again], new Map([[approve.id, job({ a: 11 })]]));
  assert.equal(net(old.movements, 'a'), 22);

  const current = buildNxtLedger([
    log('DIRECT_APPROVE_PLAN', '2026-10-01T08:00', { requestId: 'r', inventoryDeltas: { a: -11 } }),
    log('REVOKE_APPROVE', '2026-10-01T09:00', { requestId: 'r', inventoryDeltas: { a: 11 } })
  ], new Map());
  assert.equal(net(current.movements, 'a'), 0);
});

test('amounts of a withdrawal come from the request when its approval is out of reach', () => {
  const withdraw = log('REVOKE_AND_REJECT', '2026-06-18T08:00', { requestId: 'r' });
  assert.deepEqual(buildNxtLedger([withdraw], new Map()).unresolved, [withdraw]);
  const { movements, unresolved } = buildNxtLedger([withdraw], new Map(), new Map([['r', request('r', [['a', 3], ['a', 4]])]]));
  assert.deepEqual([unresolved, deltasOf(movements, withdraw)], [[], { a: 7 }]);
});

test('an approval without its print job is worked out from the first edit that shows amounts', () => {
  const approve = log('DIRECT_APPROVE', '2026-07-23T08:00', { requestId: 'r' });
  const edit = log('EDIT_REQUEST', '2026-07-23T09:00', { requestId: 'r', diff: inventoryDiff({ a: 3, b: 1 }, { a: 2, b: 2 }) });
  const { movements, combined } = buildNxtLedger([approve, edit], new Map());
  assert.deepEqual(deltasOf(movements, approve), { a: -3, b: -1 });
  assert.deepEqual(deltasOf(movements, edit), { a: 1, b: -1 });
  assert.deepEqual(combined, []);

  // The summary keeps one amount for an item listed twice; the print job has both.
  const printed = { items: [{ name: 'a', stockNeed: 2 }, { name: 'a', stockNeed: 50 }, { name: 'b', stockNeed: 2 }] } as unknown as PrintData;
  assert.equal(net(buildNxtLedger([approve, edit], new Map([[edit.id, printed]])).movements, 'a'), -52);

  // Unchanged request: its items are the approved amounts.
  const alone = buildNxtLedger([approve], new Map(), new Map([['r', request('r', [['a', 1.25], ['a', 0.75]])]]));
  assert.deepEqual(deltasOf(alone.movements, approve), { a: -2 });
});

test('an edit that recorded no amounts is counted together with the approval and reported', () => {
  const rows = [
    log('DIRECT_APPROVE_PLAN', '2026-07-23T10:57', { requestId: 'r', printJobId: 'gone' }),
    log('EDIT_REQUEST', '2026-07-23T15:25', { requestId: 'r', printJobId: 'gone' }),
    log('EDIT_REQUEST', '2026-07-23T16:01', { requestId: 'r', diff: [{ field: 'sampleTargetMap', oldValue: {}, newValue: { a: 1 } }] })
  ];
  assert.deepEqual(rows.map(needsNxtPrintData), [true, true, true]);
  assert.deepEqual(buildNxtLedger(rows, new Map()).unresolved, [rows[0]], 'nothing is guessed without amounts');

  for (const [printed, requests] of [
    [new Map([[rows[2].id, job({ a: 6.5 })]]), new Map()],
    [new Map(), new Map([['r', request('r', [['a', 6.5]])]])]
  ] as const) {
    const { movements, unresolved, combined } = buildNxtLedger(rows, printed, requests);
    assert.deepEqual([unresolved, combined], [[], [rows[0]]]);
    assert.equal(net(movements, 'a'), -6.5);
  }

  // A later edit that states its own effect is not counted twice.
  const later = log('EDIT_REQUEST', '2026-09-01T08:00', { requestId: 'r', inventoryDeltas: { a: -1.5 } });
  const total = buildNxtLedger([...rows, later], new Map(), new Map([['r', request('r', [['a', 6.5]])]]));
  assert.equal(net(total.movements, 'a'), -6.5);
});

test('an old approval that did not name its request is found by the moment it was stamped', () => {
  const approve = log('DIRECT_APPROVE', '2026-03-04T09:08');
  const edit = log('EDIT_REQUEST', '2026-03-06T10:34', { requestId: 'r' });
  const printed = new Map([[approve.id, job({ a: 100 })], [edit.id, job({ a: 130 })]]);
  assert.deepEqual(buildNxtLedger([approve, edit], printed).unresolved, [edit]);
  const { movements, unresolved } = buildNxtLedger([approve, edit], printed, new Map([
    ['r', request('r', [['a', 130]], { approvedAt: at('2026-03-04T09:08') })]
  ]));
  assert.deepEqual([unresolved, deltasOf(movements, edit)], [[], { a: -30 }]);
});

test('creating an existing item replaced its balance, and a mistyped import is corrected in place', () => {
  const create = [
    log('CREATE_ITEM', '2026-01-27T11:00', { targetId: 'c', details: 'Tạo mới: c (1000ml)' }),
    log('DIRECT_APPROVE', '2026-05-01T08:00', { requestId: 'r', inventoryDeltas: { c: -150 } }),
    log('CREATE_ITEM', '2026-06-17T16:00', { targetId: 'c', details: 'Tạo mới: c (2500ml)' })
  ];
  assert.equal(net(buildNxtLedger(create, new Map()).movements, 'c'), 2500);

  const typed = log('STOCK_IN', '2026-04-11T10:41', { targetId: 'f', details: 'Điều chỉnh kho f: +30000' });
  const fix = (time: string) => log('UPDATE_INFO', time, { targetId: 'f', details: 'Cập nhật: f (Tồn kho: 30000.5 -> 30.5)' });
  const { movements } = buildNxtLedger([typed, fix('2026-04-11T10:42')], new Map());
  assert.deepEqual(movements.map(row => row.inventoryDeltas), [{ f: 30 }]);
  assert.equal(buildNxtLedger([typed, fix('2026-04-12T10:42')], new Map()).movements.length, 2, 'a later stock count is its own change');
});

test('reference standards are not chemicals of this store', () => {
  const rows = [
    log('RETURN_STANDARD', '2026-09-08T08:00', { targetId: 'std-1', metadata: { oldValue: 28.88, newValue: 0 } }),
    log('STOCK_IN', '2026-09-08T08:00', { targetId: 'a', metadata: { oldValue: 1, newValue: 5 }, inventoryDeltas: { a: 4 } })
  ];
  assert.deepEqual(buildNxtLedger(rows, new Map()).movements.map(row => row.inventoryDeltas), [{ a: 4 }]);
});

test('walking back from today must pass through every recorded balance', () => {
  const rows = [
    log('STOCK_IN', '2026-09-01T08:00', { targetId: 'a', metadata: { oldValue: 10, newValue: 110 }, inventoryDeltas: { a: 100 } }),
    log('DIRECT_APPROVE', '2026-09-02T08:00', { inventoryDeltas: { a: -30 } }),
    log('STOCK_IN', '2026-09-03T08:00', { targetId: 'a', metadata: { oldValue: 80, newValue: 180 }, inventoryDeltas: { a: 100 } }),
    log('DIRECT_APPROVE', '2026-09-04T08:00', { inventoryDeltas: { a: -5 } })
  ];
  assert.deepEqual(findNxtDrift(rows, [{ id: 'a', stock: 175 }]), []);
  assert.deepEqual(findNxtDrift(rows, [{ id: 'a', stock: 170 }]), [{ id: 'a', since: at('2026-09-03T08:00'), difference: -5 }]);
});

function source(logs: Log[], stocks: number[], calls: string[] = [], requests = new Map<string, Request>()): NxtSource<{ id: string; stock: number; name: string; unit: string }> {
  return {
    inventory: async () => {
      calls.push('inventory');
      return [{ id: 'a', name: 'Chất A', unit: 'ml', stock: stocks.length > 1 ? stocks.shift()! : stocks[0] }];
    },
    logs: async (from, to) => {
      calls.push(`logs ${from.getFullYear()}-${from.getMonth() + 1}-${from.getDate()}`);
      return logs.filter(row => (row.timestamp as Date) >= from && (row.timestamp as Date) <= to);
    },
    printData: async () => new Map(),
    requests: async rows => { calls.push(`requests ${rows.length}`); return requests; }
  };
}
const range = (start: Date, end: Date) => ({ start, end }) as Parameters<typeof loadNxtLedger>[1];

test('the table reads whole history only for periods that need it, and starts at the baseline', async () => {
  const lost = log('REVOKE_APPROVE', '2026-01-14T10:12');
  const rows = [lost,
    log('STOCK_IN', '2026-02-10T08:00', { targetId: 'a', inventoryDeltas: { a: 7 } }),
    log('STOCK_IN', '2026-09-10T08:00', { targetId: 'a', metadata: { newValue: 20 }, inventoryDeltas: { a: 5 } })];

  const recent: string[] = [];
  const autumn = await loadNxtLedger(source(rows, [20], recent), range(new Date(2026, 8, 1), new Date(2026, 8, 30)), () => {});
  assert.deepEqual([recent, autumn.note, autumn.movements.length], [['inventory', 'logs 2026-9-1'], '', 1]);

  const whole: string[] = [];
  const year = await loadNxtLedger(source(rows, [20], whole), range(new Date(2026, 0, 1), new Date(2026, 11, 31)), () => {});
  assert.deepEqual(whole, ['inventory', 'logs 2026-1-1'], 'the trial run does not block the report');
  assert.match(year.note, /Tính từ 01\/03\/2026/);

  const trial = await loadNxtLedger(source(rows, [20]), range(new Date(2026, 0, 1), new Date(2026, 1, 28, 23, 59, 59)), () => {});
  assert.deepEqual([trial.covered, trial.movements], [false, []]);
  assert.match(trial.note, /01\/03\/2026/);
});

test('a missing amount after the baseline still blocks the table and names the request', async () => {
  const withdraw = log('REVOKE_AND_REJECT', '2026-06-18T08:00', { requestId: 'REQ-9' });
  const period = range(new Date(2026, 5, 1), new Date(2026, 5, 30));
  await assert.rejects(loadNxtLedger(source([withdraw], [1]), period, () => {}), /REQ-9/);
  const found = await loadNxtLedger(source([withdraw], [1], [], new Map([['REQ-9', request('REQ-9', [['a', 1]])]])), period, () => {});
  assert.equal(net(found.movements, 'a'), 1);
});

test('an approval saved while loading is read again; a lasting difference is shown', async () => {
  const rows = [log('STOCK_IN', '2026-09-10T08:00', { targetId: 'a', metadata: { newValue: 20 }, inventoryDeltas: { a: 5 } })];
  const period = range(new Date(2026, 8, 1), new Date(2026, 8, 30));
  const calls: string[] = [];
  const settled = await loadNxtLedger(source(rows, [23, 20], calls), period, () => {});
  assert.deepEqual([settled.note, settled.inventory[0].stock, calls.filter(call => call === 'inventory').length], ['', 20, 2]);
  const lasting = await loadNxtLedger(source(rows, [23]), period, () => {});
  assert.match(lasting.note, /Cần kiểm tra thẻ kho: Chất A lệch 3 ml sau 10\/09\/2026\./);
});

test('the procedure view finds an approval that only names its procedure', () => {
  const { movements } = buildNxtLedger([
    log('DIRECT_APPROVE', '2026-07-23T08:00', { inventoryDeltas: { a: -5 }, sopBasicInfo: { name: 'SOP A', category: 'c' } }),
    log('DIRECT_APPROVE', '2026-07-24T08:00', { inventoryDeltas: { a: -3 }, sopBasicInfo: { name: 'SOP B', category: 'c' } })
  ], new Map());
  const july = [+at('2026-07-01T00:00'), +at('2026-07-31T23:59')] as const;
  assert.equal(aggregateNxtMovements(movements, new Map(), ...july, 'sop-a', 'SOP A').get('a')?.inPeriodExport, 5);
});

test('period totals start from the ledger rows', () => {
  const { movements } = buildNxtLedger([
    log('STOCK_IN', '2026-09-01T08:00', { targetId: 'a', inventoryDeltas: { a: 5 } }),
    log('DIRECT_APPROVE', '2026-10-01T08:00', { inventoryDeltas: { a: -2 } })
  ], new Map());
  assert.deepEqual(aggregateNxtMovements(movements, new Map(), +at('2026-09-01T00:00'), +at('2026-09-30T23:59')).get('a'),
    { inPeriodImport: 5, inPeriodExport: 0, futureNetChange: -2 });
});
