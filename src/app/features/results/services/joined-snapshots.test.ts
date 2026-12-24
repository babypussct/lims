import assert from 'node:assert/strict';
import test from 'node:test';
import { joinSnapshots, type Listen } from './joined-snapshots';

function source() {
  let next!: (value: string | null) => void, fail!: (error: Error) => void;
  const state = { stopped: 0, listen: ((n, f) => { next = n; fail = f; return () => { state.stopped++; }; }) as Listen<string>,
    next: (value: string | null) => next(value), fail: (message: string) => fail(new Error(message)) };
  return state;
}
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

test('a commit that updates both documents is delivered once, never as a mixed pair', async () => {
  const meta = source(), detail = source(), pairs: unknown[] = [];
  joinSnapshots(meta.listen, detail.listen, (a, b) => pairs.push([a, b]), assert.fail);
  meta.next('m1');
  await tick();
  assert.deepEqual(pairs, [], 'half a batch is not shown');
  detail.next('d1');
  await tick();
  // Firestore calls each listener in its own timer.
  setTimeout(() => meta.next('m2'), 0);
  setTimeout(() => detail.next('d2'), 0);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(pairs, [['m1', 'd1'], ['m2', 'd2']]);
});

test('a batch without a detail document is a valid pair', async () => {
  const meta = source(), detail = source(), pairs: unknown[] = [];
  joinSnapshots(meta.listen, detail.listen, (a, b) => pairs.push([a, b]), assert.fail);
  detail.next(null);
  meta.next('m1');
  await tick();
  assert.deepEqual(pairs, [['m1', null]]);
});

test('one failing half stops both and is reported once', async () => {
  const meta = source(), detail = source(), pairs: unknown[] = [], errors: string[] = [];
  joinSnapshots(meta.listen, detail.listen, (a, b) => pairs.push([a, b]), error => errors.push(error.message));
  meta.next('m1');
  detail.fail('denied');
  meta.fail('denied too');
  meta.next('m2');
  await tick();
  assert.deepEqual([pairs, errors, meta.stopped, detail.stopped], [[], ['denied'], 1, 1]);
});

test('nothing arrives after leaving the batch, even when already scheduled', async () => {
  const meta = source(), detail = source(), pairs: unknown[] = [];
  const stop = joinSnapshots(meta.listen, detail.listen, (a, b) => pairs.push([a, b]), assert.fail);
  meta.next('m1');
  detail.next('d1');
  stop();
  stop();
  await tick();
  assert.deepEqual([pairs, meta.stopped, detail.stopped], [[], 1, 1]);
});
