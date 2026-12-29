import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  canonicalJson,
  projectQcSpike,
  sha256Canonical,
  type OutboxPayload,
} from './contract.js';
import { InMemoryQcArchiveBlobStore, verifyAndRestoreArchive } from './storage.js';
import {
  acquireWorkerLeaseTx,
  loadMaterializedArchive,
  readCurrentPointer,
  runArchiveCompaction,
  runBackfillStep,
  runNightlySync,
  runOutboxSyncCycle,
  runPartitionReconcile,
} from './worker.js';
import { QC_SPIKE_PERMISSION_SCOPE } from './auth.js';

const STAMP = '2026-12-17T10:00:00Z';

function makeOutboxDoc(appId: string, requestId: string, mutationId: string, ordinal: number, value: number, prevRev: string | null, createdAtMs: number) {
  const run = {
    id: requestId, sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed' as const,
    analysisDate: '2026-12-17', inputs: { batchCode: `B-${requestId}`, loai_mau: '' },
  };
  const draft = {
    id: requestId, requestId, sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed' as const,
    page1Data: {}, resultData: { QC_SPIKE: { kqFip: value } }, updatedAt: STAMP, updatedBy: 'u',
  };
  const record = projectQcSpike(appId, run, { kind: 'PRESENT', draft, verifiedSourceRevision: STAMP }, STAMP);
  const eventId = sha256Canonical([appId, requestId, mutationId]);
  const payload: OutboxPayload = {
    schemaVersion: 1,
    eventId,
    appId,
    requestId,
    mutationId,
    ordinal,
    operation: 'REPLACE',
    previousRevision: prevRev,
    qcRevision: record.qcRevision,
    oldPartition: prevRev ? '2026-12' : null,
    newPartition: '2026-12',
    record,
  };
  const clean = JSON.parse(canonicalJson(payload)) as OutboxPayload;
  const payloadJson = canonicalJson(clean);
  const payloadHash = sha256Canonical(clean);
  return {
    eventId,
    record,
    doc: {
      schemaVersion: 1,
      eventId,
      appId,
      requestId,
      mutationId,
      ordinal,
      operation: 'REPLACE',
      previousRevision: prevRev,
      qcRevision: record.qcRevision,
      oldPartition: prevRev ? '2026-12' : null,
      newPartition: '2026-12',
      payloadJson,
      payloadHash,
      status: 'PENDING',
      actorUid: 'u1',
      createdAt: Timestamp.fromMillis(createdAtMs),
    },
  };
}

test('SPK-13/15/17/18/20/25 worker end-to-end on Firestore Emulator: sync, crash recovery, fencing, budget, backfill, reconcile, compaction and restore', async () => {
  assert.match(process.env['FIRESTORE_EMULATOR_HOST'] || '', /^(127\.0\.0\.1|localhost):\d+$/);
  const app = initializeApp({ projectId: 'demo-lims-qc-spike-worker' }, `qc-worker-emu-${Date.now()}`);
  const db = getFirestore(app);
  const appId = `qc-worker-${Date.now()}`;
  const store = new InMemoryQcArchiveBlobStore();
  let clock = Date.parse('2026-12-17T12:00:00Z');
  const now = () => clock;

  try {
    // 1. Seed two runs (one valid, one missing detail for PARTIAL backfill test) and run dry-run + multi-page resumable backfill (ST06, ST17).
    await db.doc(`artifacts/${appId}/requests/bf-1`).set({
      sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed', analysisDate: '2026-12-10', inputs: { batchCode: 'BF-1' },
    });
    await db.doc(`artifacts/${appId}/results_details/bf-1`).set({
      requestId: 'bf-1', sopId: 'SOP-01', page1Data: {}, resultData: { QC_SPIKE: { kqFip: 4.5 } }, updatedAt: STAMP, updatedBy: 'seed',
    });
    await db.doc(`artifacts/${appId}/requests/bf-2`).set({
      sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed', analysisDate: '2026-12-11', inputs: { batchCode: 'BF-2' },
    });
    // bf-2 intentionally has NO detail -> MISSING_DETAIL -> forces PARTIAL coverage!

    const dryRun = await runBackfillStep({ db, blobStore: store, appId, runId: 'dry-1', dryRun: true, pageSize: 10, maxPagesPerStep: 5, now });
    assert.equal(dryRun.scanned, 2);
    assert.equal(dryRun.counters.ELIGIBLE, 1);
    assert.equal(dryRun.counters.MISSING_DETAIL, 1);
    assert.equal(dryRun.status, 'PARTIAL');
    assert.equal(await readCurrentPointer(db, appId), null); // Dry run writes nothing!

    // Resumable live backfill 1 doc per page (ST06).
    const step1 = await runBackfillStep({ db, blobStore: store, appId, runId: 'live-1', dryRun: false, pageSize: 1, maxPagesPerStep: 1, now });
    assert.equal(step1.status, 'RUNNING');
    assert.equal(step1.lastVerifiedDocId, 'bf-1');
    const step2 = await runBackfillStep({ db, blobStore: store, appId, runId: 'live-1', dryRun: false, pageSize: 1, maxPagesPerStep: 1, now });
    const step3 = await runBackfillStep({ db, blobStore: store, appId, runId: 'live-1', dryRun: false, pageSize: 1, maxPagesPerStep: 1, now });
    assert.equal(step3.status, 'PARTIAL'); // bf-2 missing detail -> PARTIAL!
    assert.equal(step3.publishedGeneration, 1);
    const p1 = await readCurrentPointer(db, appId);
    assert.equal(p1?.generation, 1);
    assert.equal(p1?.complete, false);

    // 2. Outbox sync with ST09 crash AFTER_PUBLISH_BEFORE_ACK, then idempotent recovery!
    const ev1 = makeOutboxDoc(appId, 'run-live-1', 'm1', 1, 5.2, null, clock);
    await db.doc(`artifacts/${appId}/qc_spike_outbox/${ev1.eventId}`).set(ev1.doc);

    await assert.rejects(
      runOutboxSyncCycle({ db, blobStore: store, appId, now, injectFault: 'AFTER_PUBLISH_BEFORE_ACK' }),
      /INJECTED_FAULT_AFTER_PUBLISH_BEFORE_ACK/,
    );
    // Pointer advanced to generation 2, outbox doc is STILL PENDING!
    assert.equal((await readCurrentPointer(db, appId))?.generation, 2);
    assert.equal((await db.doc(`artifacts/${appId}/qc_spike_outbox/${ev1.eventId}`).get()).data()?.['status'], 'PENDING');

    // Retry cycle recovers ack idempotently WITHOUT creating generation 3 or duplicate revision!
    const recovered = await runOutboxSyncCycle({ db, blobStore: store, appId, now });
    assert.equal(recovered.status, 'RECOVERED_ACKS');
    assert.equal(recovered.generation, 2);
    assert.equal(recovered.acked, 1);
    assert.equal((await db.doc(`artifacts/${appId}/qc_spike_outbox/${ev1.eventId}`).get()).data()?.['status'], 'ACKED');

    // 3. ST10 lease contention: second worker sees LEASE_BUSY while first holds active lease, and takes over after expiry!
    await acquireWorkerLeaseTx(db, appId, 'holder-1', clock, 30_000);
    const busy = await runOutboxSyncCycle({ db, blobStore: store, appId, owner: 'contender-2', now });
    assert.equal(busy.status, 'LEASE_BUSY');
    clock += 31_000; // Lease expires!

    // 4. Add second revision + poisoned event + gap event (ST08).
    const ev2 = makeOutboxDoc(appId, 'run-live-1', 'm2', 2, 6.4, ev1.record.qcRevision, clock);
    const evGap = makeOutboxDoc(appId, 'run-gap', 'g1', 3, 7.0, null, clock + 1); // ordinal 3 without 1..2 -> GAP!
    await db.doc(`artifacts/${appId}/qc_spike_outbox/${ev2.eventId}`).set(ev2.doc);
    await db.doc(`artifacts/${appId}/qc_spike_outbox/${evGap.eventId}`).set(evGap.doc);
    await db.doc(`artifacts/${appId}/qc_spike_outbox/${'f'.repeat(64)}`).set({
      ...ev2.doc, eventId: 'f'.repeat(64), payloadHash: '0'.repeat(64), createdAt: Timestamp.fromMillis(clock + 2),
    });

    const synced = await runOutboxSyncCycle({ db, blobStore: store, appId, owner: 'contender-2', now });
    assert.equal(synced.status, 'PUBLISHED');
    assert.equal(synced.generation, 3);
    assert.equal(synced.applied, 1);
    assert.equal(synced.quarantined, 1);
    assert.equal(synced.skippedGap, 1);
    assert.equal((await db.doc(`artifacts/${appId}/qc_spike_outbox/${'f'.repeat(64)}`).get()).data()?.['status'], 'QUARANTINED');
    assert.equal((await db.doc(`artifacts/${appId}/qc_spike_outbox/${evGap.eventId}`).get()).data()?.['status'], 'PENDING');

    // 5. ST12 budget exhaustion stops worker cleanly without processing.
    const exhausted = await runOutboxSyncCycle({
      db, blobStore: store, appId, now,
      dailyCap: { reads: 10, writes: 10 }, // Already exceeded by prior syncs!
    });
    assert.equal(exhausted.status, 'BUDGET_EXHAUSTED');

    // 6. SPK-18 Partition reconciliation repairs out-of-band edit (fixing bf-2 missing detail!)
    // and keeps run-live-1 whose authoritative Firestore source matches ev2, while deleting an orphaned archive record.
    await db.doc(`artifacts/${appId}/requests/run-live-1`).set({
      sopId: 'SOP-01', sopName: 'SOP-01', status: 'completed', analysisDate: '2026-12-17', inputs: { batchCode: 'B-run-live-1', loai_mau: '' },
    });
    await db.doc(`artifacts/${appId}/results_details/run-live-1`).set({
      requestId: 'run-live-1', sopId: 'SOP-01', page1Data: {}, resultData: { QC_SPIKE: { kqFip: 6.4 } }, updatedAt: STAMP, updatedBy: 'u',
    });
    await db.doc(`artifacts/${appId}/results_details/bf-2`).set({
      requestId: 'bf-2', sopId: 'SOP-01', page1Data: {}, resultData: { QC_SPIKE: { kqFip: 8.8 } }, updatedAt: STAMP, updatedBy: 'admin-fix',
    });
    const recRes = await runPartitionReconcile({ db, blobStore: store, appId, partition: '2026-12', now });
    assert.equal(recRes.status, 'CORRECTED');
    assert.equal(recRes.generation, 4);
    assert.ok(recRes.corrections.some(c => c.requestId === 'bf-2' && c.action === 'UPSERT'));

    // 7. SPK-20 Compaction collapses deltaSegments into fresh snapshot shards while preserving revisionShards & retainedManifests!
    const pointerBeforeCompact = await readCurrentPointer(db, appId);
    assert.ok(pointerBeforeCompact);
    const compacted = await runArchiveCompaction({ db, blobStore: store, appId, now });
    assert.equal(compacted.status, 'COMPACTED');
    assert.equal(compacted.generation, 5);
    assert.ok(compacted.retainedGenerations.includes(4));
    assert.ok(compacted.retainedGenerations.includes(5));

    const pointerAfterCompact = await readCurrentPointer(db, appId);
    assert.ok(pointerAfterCompact);
    const loadedLatest = await loadMaterializedArchive(store, pointerAfterCompact, appId, QC_SPIKE_PERMISSION_SCOPE);
    assert.equal(loadedLatest.manifest?.format, 'archive-v2');
    assert.equal(loadedLatest.manifest?.format === 'archive-v2' ? loadedLatest.manifest.deltaSegments.length : -1, 0);
    assert.ok((loadedLatest.manifest?.format === 'archive-v2' ? loadedLatest.manifest.revisionShards.length : 0) >= 2);
    assert.equal(loadedLatest.records.get('bf-2')?.rawQc['kqFip'], 8.8);
    assert.equal(loadedLatest.records.get('run-live-1')?.rawQc['kqFip'], 6.4);

    // 8. SPK-25 / ST14 Restore BOTH compacted generation 5 AND retained previous generation 4 into independent store!
    const backupStore = new InMemoryQcArchiveBlobStore();
    const restoreLatest = await verifyAndRestoreArchive({
      sourceStore: store,
      targetStore: backupStore,
      namespace: { environment: 'local', appId, permissionScope: QC_SPIKE_PERMISSION_SCOPE },
      manifestFileId: pointerAfterCompact.manifestFileId,
      manifestHash: pointerAfterCompact.manifestHash,
    });
    assert.equal(restoreLatest.verified, true);
    assert.equal(restoreLatest.generation, 5);
    assert.ok(restoreLatest.revisionCount >= 2);

    const restorePrev = await verifyAndRestoreArchive({
      sourceStore: store,
      namespace: { environment: 'local', appId, permissionScope: QC_SPIKE_PERMISSION_SCOPE },
      manifestFileId: pointerBeforeCompact.manifestFileId,
      manifestHash: pointerBeforeCompact.manifestHash,
    });
    assert.equal(restorePrev.verified, true);
    assert.equal(restorePrev.generation, 4);
  } finally {
    await deleteApp(app);
  }
});

test('the nightly run empties the queue in batches, stops when nothing moves, and merges small files', async () => {
  const app = initializeApp({ projectId: 'demo-lims-qc-spike-worker' }, `qc-nightly-emu-${Date.now()}`);
  const db = getFirestore(app);
  const appId = `qc-nightly-${Date.now()}`;
  const blobStore = new InMemoryQcArchiveBlobStore();
  let clock = Date.parse('2026-12-28T19:30:00Z');
  const base = { db, blobStore, appId, now: () => clock, maxBatchSize: 10 };
  const add = async (requestId: string, mutationId: string, ordinal: number, prev: string | null = null, value = 5) => {
    const event = makeOutboxDoc(appId, requestId, mutationId, ordinal, value, prev, clock++);
    await db.doc(`artifacts/${appId}/qc_spike_outbox/${event.eventId}`).set(event.doc);
    return event.record.qcRevision;
  };
  const pending = async () => (await db.collection(`artifacts/${appId}/qc_spike_outbox`).where('status', '==', 'PENDING').get()).size;
  try {
    assert.deepEqual((await runNightlySync(base)).cycles.map(cycle => cycle.status), ['IDLE']);

    // Two changes of one run in the same batch, and a run that changed again in a later batch.
    const first = await add('run-a', 'm1', 1);
    await add('run-a', 'm2', 2, first, 6);
    const early = await add('run-b', 'm1', 1);
    for (let i = 0; i < 20; i++) await add(`run-${i}`, 'm1', 1);
    await add('run-b', 'm2', 2, early, 7);
    const night = await runNightlySync(base);
    assert.deepEqual(night.cycles.map(cycle => cycle.applied), [10, 10, 4]);
    assert.equal(night.compaction, 'NOT_DUE');
    assert.equal(await pending(), 0);

    // More than one night can carry: the rest stays queued for the next one.
    for (let i = 0; i < 35; i++) await add(`late-${i}`, 'm1', 1);
    assert.equal((await runNightlySync({ ...base, dailyCap: { reads: 5000, writes: 5000 } })).cycles.length, 3);
    assert.equal(await pending(), 5);
    clock += 24 * 3600_000;
    const merged = await runNightlySync({ ...base, compactAfterSegments: 5 });
    assert.deepEqual([merged.cycles.length, merged.compaction], [1, 'COMPACTED']);
    const pointer = (await readCurrentPointer(db, appId))!;
    const archive = await loadMaterializedArchive(blobStore, pointer, appId, QC_SPIKE_PERMISSION_SCOPE);
    assert.equal(archive.manifest?.format === 'archive-v2' ? archive.manifest.deltaSegments.length : -1, 0);
    assert.deepEqual([archive.records.size, archive.records.get('run-a')?.rawQc['kqFip'], archive.records.get('run-b')?.rawQc['kqFip']], [57, 6, 7]);

    // Events that wait for a missing earlier one must not keep the run going.
    for (let i = 0; i < 10; i++) await add(`gap-${i}`, 'm3', 3);
    assert.deepEqual((await runNightlySync(base)).cycles.map(cycle => [cycle.processed, cycle.skippedGap]), [[10, 10]]);
  } finally {
    await deleteApp(app);
  }
});
