import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import { signal } from '@angular/core';
import { QcSpikeArchiveClient } from './qc-spike-archive-client';
import { QcSpikeSyncService } from './qc-spike-sync.service';

function service(manager: boolean, worker: () => Promise<Record<string, unknown>>, view = 'READY') {
  const calls = { worker: 0, refresh: 0 };
  const target = Object.assign(Object.create(QcSpikeSyncService.prototype), {
    lastManualSyncMs: 0, inFlight: null, canAdminSync: () => manager, status: signal('LOADING'),
    client: { triggerSync: () => { calls.worker++; return worker(); } },
    runLoadAndRefresh: async () => { calls.refresh++; target.status.set(view); },
  }) as any;
  return { target: target as QcSpikeSyncService, calls };
}

test('staff only refresh the screen and never start the worker', async () => {
  const { target, calls } = service(false, async () => ({ status: 'PUBLISHED' }));
  assert.doesNotMatch(await target.triggerManualSync(), /Máy chủ/);
  assert.deepEqual(calls, { worker: 0, refresh: 1 });
});

test('a second call inside the waiting time starts nothing', async () => {
  const { target, calls } = service(true, async () => ({ status: 'IDLE' }));
  await target.triggerManualSync();
  assert.match(await target.triggerManualSync(), /chờ vài giây/);
  assert.deepEqual(calls, { worker: 1, refresh: 1 });
});

test('a failed worker is reported, keeps queued events and still refreshes the screen', async () => {
  const { target, calls } = service(true, async () => { throw new Error('Drive'); });
  const message = await target.triggerManualSync();
  assert.match(message, /chưa đồng bộ được kho/);
  assert.match(message, /bản mới nhất/);
  assert.equal(calls.refresh, 1);
});

test('an unavailable or incomplete archive is never reported as up to date and complete', async () => {
  assert.match(await service(true, async () => ({ status: 'BUDGET_EXHAUSTED' }), 'PARTIAL').target.triggerManualSync(), /hết hạn mức.*thiếu nguồn/);
  for (const state of ['STALE', 'OFFLINE', 'ERROR', 'EMPTY']) {
    const message = await service(false, async () => ({}), state).target.triggerManualSync();
    assert.equal(message, 'Chưa làm mới được dữ liệu trên màn hình.');
  }
});

test('a forced refresh waits for the running one instead of racing its activation', async () => {
  const { target } = service(false, async () => ({}));
  let running = 0, most = 0;
  (target as any).runLoadAndRefresh = async () => {
    most = Math.max(most, ++running);
    await new Promise(resolve => setTimeout(resolve, 5));
    running--;
  };
  await Promise.all([target.loadAndRefresh(), target.loadAndRefresh(), target.loadAndRefresh(true)]);
  assert.equal(most, 1);
});

test('a failure the server can name is shown with its reason', async () => {
  const reason = 'Firestore đã hết hạn mức sử dụng nên máy chủ chưa đọc được dữ liệu.';
  const client = new QcSpikeArchiveClient(async () => 'token', '/api/qc-spike', async () => new Response(
    JSON.stringify({ error: reason, code: 'FIRESTORE_QUOTA_EXHAUSTED' }), { status: 429 },
  ));
  const { target } = service(true, () => client.triggerSync(50), 'STALE');
  const message = await target.triggerManualSync();
  assert.ok(message.startsWith(`${reason} Dữ liệu chờ vẫn được giữ lại.`));

  const unnamed = new QcSpikeArchiveClient(async () => 'token', '/api/qc-spike', async () => new Response('<html>', { status: 502 }));
  await assert.rejects(unnamed.status(), { status: 502, reason: '' });
});
