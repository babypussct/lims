import assert from 'node:assert/strict';
import test from 'node:test';
import { SharedRequests } from './shared-requests';

function deferred() {
  const calls: Array<{ signal: AbortSignal; resolve: (v: string) => void; reject: (e: Error) => void }> = [];
  const start = (signal: AbortSignal) => new Promise<string>((resolve, reject) => calls.push({ signal, resolve, reject }));
  return { calls, start };
}

test('concurrent callers share one request and nothing is kept afterwards', async () => {
  const shared = new SharedRequests(), { calls, start } = deferred();
  const both = [shared.run('a', undefined, start), shared.run('a', undefined, start)];
  assert.equal(calls.length, 1);
  calls[0].resolve('ok');
  assert.deepEqual(await Promise.all(both), ['ok', 'ok']);
  void shared.run('a', undefined, start);
  assert.equal(calls.length, 2, 'the next open is authorised again');
});

test('closing one viewer keeps the other download, closing the last one cancels it', async () => {
  const shared = new SharedRequests(), { calls, start } = deferred();
  const one = new AbortController(), two = new AbortController();
  const first = shared.run('a', one.signal, start), second = shared.run('a', two.signal, start);
  one.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal(calls[0].signal.aborted, false);
  two.abort();
  await assert.rejects(second, { name: 'AbortError' });
  assert.equal(calls[0].signal.aborted, true);
  const retry = shared.run('a', undefined, start);
  assert.equal(calls.length, 2, 'a cancelled request is never joined');
  calls[1].resolve('new');
  assert.equal(await retry, 'new');
});

test('an already closed viewer starts nothing, and failures reach every caller', async () => {
  const shared = new SharedRequests(), { calls, start } = deferred();
  await assert.rejects(shared.run('a', AbortSignal.abort(), start), { name: 'AbortError' });
  assert.equal(calls.length, 0);
  const both = [shared.run('a', undefined, start), shared.run('a', undefined, start)];
  calls[0].reject(new Error('denied'));
  assert.ok((await Promise.allSettled(both)).every(result => result.status === 'rejected'));
});

test('forgetting a request makes a refresh read again', () => {
  const shared = new SharedRequests(), { calls, start } = deferred();
  void shared.run('a', undefined, start);
  shared.forget('a');
  void shared.run('a', undefined, start);
  assert.equal(calls.length, 2);
});
