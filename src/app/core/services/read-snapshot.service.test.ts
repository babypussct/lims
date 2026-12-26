import '@angular/compiler';
import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { Injector, runInInjectionContext } from '@angular/core';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';
import { ReadPathFlagsService } from './read-path-flags.service';
import { ReadSnapshotService } from './read-snapshot.service';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  mock.timers.reset();
  mock.restoreAll();
});

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise<void>(resolve => setImmediate(resolve)); };

/** Two parts whose bytes arrive only when the test sends them. */
function slowLine() {
  const payloads = [[['a', { name: 'A' }]], [['b', { name: 'B' }]]].map(rows => new Uint8Array(gzipSync(JSON.stringify(rows))));
  const lines: ReadableStreamDefaultController<Uint8Array>[] = [];
  const signals: AbortSignal[] = [];
  globalThis.fetch = (async (input: unknown, init: { signal: AbortSignal }) => {
    signals.push(init.signal);
    const part = new URL(String(input), 'http://lims.test').searchParams.get('part');
    if (part === null) return new Response(JSON.stringify({ generation: 1, cursorMillis: 1, count: 2, parts: 2 }));
    return new Response(new ReadableStream<Uint8Array>({
      start(line) {
        lines[Number(part)] = line;
        init.signal.addEventListener('abort', () => { try { line.error(init.signal.reason); } catch { /* already finished */ } });
      }
    }));
  }) as typeof fetch;
  const injector = Injector.create({ providers: [
    { provide: AuthService, useValue: { getRequestScope: () => 'user', getIdToken: async () => 'token' } },
    { provide: FirebaseService, useValue: { emulatorConfig: null } },
    { provide: ReadPathFlagsService, useValue: { whenConfigured: async () => true, isEnabled: () => true } }
  ] });
  const service = runInInjectionContext(injector, () => new ReadSnapshotService());
  mock.timers.enable({ apis: ['setTimeout'] });
  return { payloads, lines, signals, service };
}

test('a slow line that keeps sending is waited for instead of falling back to Firestore', async () => {
  const { payloads, lines, service } = slowLine();
  const pending = service.load<{ id: string; name: string }>('audit_logs');
  await settle();
  const half = Math.floor(payloads[0].length / 2);
  // Part 0 trickles for a minute while part 1 waits for its turn.
  lines[0].enqueue(payloads[0].slice(0, half));
  await settle();
  for (let i = 0; i < 3; i++) {
    mock.timers.tick(20_000);
    lines[0].enqueue(payloads[0].slice(half + i, half + i + 1));
    await settle();
  }
  lines[0].enqueue(payloads[0].slice(half + 3));
  lines[0].close();
  await settle();
  mock.timers.tick(20_000);
  lines[1].enqueue(payloads[1]);
  lines[1].close();

  assert.deepEqual((await pending)?.items, [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
});

test('a line that stops sending is given up and not asked again for a while', async () => {
  mock.method(console, 'warn', () => undefined);
  const { payloads, lines, signals, service } = slowLine();
  const pending = service.load('audit_logs');
  await settle();
  lines[0].enqueue(payloads[0].slice(0, 5));
  await settle();
  mock.timers.tick(25_000);
  assert.equal(await pending, null);
  assert.ok(signals.every(signal => signal.aborted), 'every part is stopped');
  const asked = signals.length;
  assert.equal(await service.load('audit_logs'), null);
  assert.equal(signals.length, asked);
});

test('one refused part stops the others', async () => {
  mock.method(console, 'warn', () => undefined);
  const { signals, service } = slowLine();
  const slow = globalThis.fetch;
  globalThis.fetch = (async (input: string, init: RequestInit) =>
    input.includes('part=1') ? new Response('{}', { status: 409 }) : slow(input, init)) as typeof fetch;
  assert.equal(await service.load('audit_logs'), null);
  assert.ok(signals.at(-1)?.aborted);
});
