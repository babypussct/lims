import { FieldPath, Timestamp, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import {
  QC_ARCHIVE_MAPPING,
  QC_ARCHIVE_SCHEMA,
  canonicalJson,
  claimWorker,
  outboxDelivery,
  parseQcSource,
  partitionForRecord,
  projectQcSpike,
  quotaPeriodForTimestamp,
  releaseWorker,
  renewWorker,
  requireWorkerLease,
  reserveWorkerBudget,
  sha256Bytes,
  sha256Canonical,
  verifyOutboxEvent,
  verifyQcRecord,
  type DailyBudget,
  type InventoryStatus,
  type OutboxEvent,
  type OutboxHead,
  type QcSpikeRecord,
  type RawQcPair,
  type WorkCost,
  type WorkerControl,
} from './contract.js';
import {
  applyDeltaEntries,
  computeInventorySummary,
  gunzipVerifiedJson,
  gzipCanonical,
  manifestReferencedFileIds,
  partitionRecordsForShards,
  verifyManifestBytes,
  type ArchiveManifestV2,
  type ArchivePointer,
  type DeltaChangeEntry,
  type DeltaSegmentDescriptor,
  type RevisionEntry,
  type RevisionShardDescriptor,
  type SnapshotManifest,
  type SnapshotShard,
} from './manifest.js';
import type { QcArchiveBlobStore } from './storage.js';
import { QC_SPIKE_PERMISSION_SCOPE } from './auth.js';

export const DEFAULT_SYNC_DAILY_CAP: WorkCost = { reads: 500, writes: 500 };
export const DEFAULT_BACKFILL_DAILY_CAP: WorkCost = { reads: 2000, writes: 500 };
export const DEFAULT_GLOBAL_HEADROOM: WorkCost = { reads: 5000, writes: 2000 };
export const DEFAULT_LEASE_MS = 60_000;

export type SyncFaultInjection =
  | 'BEFORE_UPLOAD'
  | 'AFTER_UPLOAD_BEFORE_PUBLISH'
  | 'AFTER_PUBLISH_BEFORE_ACK';

export interface WorkerRuntimeOptions {
  db: Firestore;
  blobStore: QcArchiveBlobStore;
  appId: string;
  environment?: string;
  permissionScope?: string;
  owner?: string;
  now?: () => number;
  leaseDurationMs?: number;
  dailyCap?: WorkCost;
  allowCapRaise?: boolean;
  globalHeadroom?: WorkCost;
  maxBatchSize?: number;
  reconcileOnConflict?: boolean;
  injectFault?: SyncFaultInjection;
}

export interface OutboxSyncResult {
  status: 'IDLE' | 'PUBLISHED' | 'RECOVERED_ACKS' | 'BUDGET_EXHAUSTED' | 'LEASE_BUSY';
  generation: number;
  processed: number;
  applied: number;
  acked: number;
  quarantined: number;
  skippedGap: number;
  orphans: string[];
  fence?: number;
}

export interface BackfillRunCheckpoint {
  runId: string;
  schemaVersion: typeof QC_ARCHIVE_SCHEMA;
  appId: string;
  permissionScope: string;
  dryRun: boolean;
  status: 'RUNNING' | 'PAUSED' | 'CANCELLED' | 'COMPLETED' | 'PARTIAL' | 'FAILED';
  startedAt: string;
  updatedAt: string;
  outboxCutoffIso: string;
  lastVerifiedDocId: string | null;
  scanned: number;
  detailReads: number;
  counters: Record<InventoryStatus, number>;
  stagedShards: SnapshotShard[];
  errors: Array<{ requestId: string; code: string; retryCount: number; nextAction: string }>;
  publishedGeneration: number | null;
}

export interface ReconcileResult {
  status: 'CLEAN' | 'CORRECTED' | 'BUDGET_EXHAUSTED';
  partition: string;
  scanned: number;
  driftCount: number;
  generation: number;
  corrections: Array<{ requestId: string; action: 'UPSERT' | 'DELETE'; reason: string }>;
}

export interface CompactionResult {
  status: 'COMPACTED' | 'NOOP';
  previousGeneration: number;
  generation: number;
  recordCount: number;
  retainedGenerations: number[];
  orphansIdentified: string[];
}

function controlRef(db: Firestore, appId: string) {
  return db.doc(`artifacts/${appId}/qc_spike_sync/control`);
}

function manifestPointerRef(db: Firestore, appId: string) {
  return db.doc(`artifacts/${appId}/qc_spike_sync/manifest`);
}

function budgetRef(db: Firestore, appId: string, period: string) {
  return db.doc(`artifacts/${appId}/qc_spike_sync/budget_${period}`);
}

function outboxCol(db: Firestore, appId: string) {
  return db.collection(`artifacts/${appId}/qc_spike_outbox`);
}

function ledgerDoc(db: Firestore, appId: string, eventId: string) {
  return db.doc(`artifacts/${appId}/qc_spike_ledger/${eventId}`);
}

function workerHeadDoc(db: Firestore, appId: string, requestId: string) {
  return db.doc(`artifacts/${appId}/qc_spike_sync_runs/head_${encodeURIComponent(requestId)}`);
}

function backfillRunDoc(db: Firestore, appId: string, runId: string) {
  return db.doc(`artifacts/${appId}/qc_spike_sync_runs/${runId}`);
}

function parseControlDoc(snap: DocumentSnapshot): WorkerControl {
  if (!snap.exists) return { lastFence: 0, lease: null };
  const data = snap.data() || {};
  return {
    lastFence: typeof data['lastFence'] === 'number' ? data['lastFence'] : 0,
    lease: data['lease'] && typeof data['lease'] === 'object' ? (data['lease'] as WorkerControl['lease']) : null,
  };
}

function toPlainFirestoreData(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(toPlainFirestoreData);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj['toDate'] === 'function') {
      try { return (obj['toDate'] as () => Date)().toISOString(); } catch { return null; }
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      const converted = toPlainFirestoreData(v);
      if (converted !== undefined) out[k] = converted;
    }
    return out;
  }
  return undefined;
}

export function pairFromAdminSnapshots(
  requestId: string,
  metaSnap: DocumentSnapshot,
  detailSnap: DocumentSnapshot | null,
): RawQcPair {
  return {
    consistent: true,
    metadata: {
      kind: 'VERIFIED',
      id: requestId,
      data: metaSnap.exists ? (toPlainFirestoreData(metaSnap.data()) as Record<string, unknown>) : null,
    },
    detail: {
      kind: 'VERIFIED',
      id: requestId,
      data: detailSnap && detailSnap.exists ? (toPlainFirestoreData(detailSnap.data()) as Record<string, unknown>) : null,
    },
  };
}

export async function acquireWorkerLeaseTx(
  db: Firestore,
  appId: string,
  owner: string,
  nowMs: number,
  durationMs: number,
): Promise<WorkerControl> {
  return db.runTransaction(async tx => {
    const ref = controlRef(db, appId);
    const snap = await tx.get(ref);
    const current = parseControlDoc(snap);
    const next = claimWorker(current, owner, nowMs, durationMs);
    tx.set(ref, next);
    return next;
  });
}

export async function renewWorkerLeaseTx(
  db: Firestore,
  appId: string,
  owner: string,
  fence: number,
  nowMs: number,
  durationMs: number,
): Promise<WorkerControl> {
  return db.runTransaction(async tx => {
    const ref = controlRef(db, appId);
    const current = parseControlDoc(await tx.get(ref));
    const next = renewWorker(current, owner, fence, nowMs, durationMs);
    tx.set(ref, next);
    return next;
  });
}

export async function releaseWorkerLeaseTx(
  db: Firestore,
  appId: string,
  owner: string,
  fence: number,
  nowMs: number,
): Promise<void> {
  await db.runTransaction(async tx => {
    const ref = controlRef(db, appId);
    const current = parseControlDoc(await tx.get(ref));
    const next = releaseWorker(current, owner, fence, nowMs);
    tx.set(ref, next);
  });
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (next < items.length) {
        const idx = next++;
        results[idx] = await fn(items[idx], idx);
      }
    }),
  );
  return results;
}

export async function reserveDailyBudgetTx(
  db: Firestore,
  appId: string,
  owner: string,
  fence: number,
  nowMs: number,
  cap: WorkCost,
  cost: WorkCost,
  globalHeadroom: WorkCost,
  allowCapRaise = false,
): Promise<DailyBudget> {
  const period = quotaPeriodForTimestamp(nowMs);
  return db.runTransaction(async tx => {
    const cSnap = await tx.get(controlRef(db, appId));
    const control = parseControlDoc(cSnap);
    const bRef = budgetRef(db, appId, period);
    const bSnap = await tx.get(bRef);
    const existing: DailyBudget = bSnap.exists
      ? (bSnap.data() as DailyBudget)
      : { period, cap, reserved: { reads: 0, writes: 0 } };
    const effectiveCap: WorkCost = allowCapRaise
      ? {
          reads: Math.max(existing.cap.reads, cap.reads),
          writes: Math.max(existing.cap.writes, cap.writes),
        }
      : {
          reads: Math.min(existing.cap.reads, cap.reads),
          writes: Math.min(existing.cap.writes, cap.writes),
        };
    if (existing.reserved.reads > effectiveCap.reads || existing.reserved.writes > effectiveCap.writes) {
      throw new Error('WORKER_BUDGET_EXHAUSTED');
    }
    const updated = reserveWorkerBudget(
      control,
      owner,
      fence,
      nowMs,
      { period: existing.period, cap: effectiveCap, reserved: existing.reserved },
      period,
      cost,
      globalHeadroom,
    );
    tx.set(bRef, { period: updated.period, cap: allowCapRaise ? effectiveCap : existing.cap, reserved: updated.reserved });
    return updated;
  });
}

export async function readCurrentPointer(db: Firestore, appId: string): Promise<ArchivePointer | null> {
  const snap = await manifestPointerRef(db, appId).get();
  if (!snap.exists) return null;
  return snap.data() as ArchivePointer;
}

export async function loadMaterializedArchive(
  blobStore: QcArchiveBlobStore,
  pointer: ArchivePointer | null,
  expectedAppId: string,
  expectedScope: string,
): Promise<{
  manifest: ArchiveManifestV2 | SnapshotManifest | null;
  records: Map<string, QcSpikeRecord>;
}> {
  if (!pointer) return { manifest: null, records: new Map() };
  const manifestBytes = await blobStore.downloadBytes(pointer.manifestFileId, 2 * 1024 * 1024);
  const manifest = verifyManifestBytes(manifestBytes, pointer.manifestHash, expectedAppId, expectedScope);
  const records = new Map<string, QcSpikeRecord>();
  const shardPayloads = await mapWithConcurrency(manifest.shards, 12, async shard => {
    const bytes = await blobStore.downloadBytes(shard.fileId, shard.compressedBytes);
    const payload = gunzipVerifiedJson<unknown[]>(bytes, shard.compressedBytes, shard.uncompressedBytes, shard.sha256);
    if (!Array.isArray(payload) || payload.length !== shard.count) throw new Error('ARCHIVE_SHARD_COUNT');
    return payload;
  });
  for (const payload of shardPayloads) {
    for (const item of payload) {
      const rec = verifyQcRecord(item, expectedAppId);
      records.set(rec.run.id, rec);
    }
  }
  if (manifest.format === 'archive-v2') {
    let active = records;
    for (const seg of manifest.deltaSegments) {
      const bytes = await blobStore.downloadBytes(seg.fileId, seg.compressedBytes);
      const entries = gunzipVerifiedJson<DeltaChangeEntry[]>(bytes, seg.compressedBytes, seg.uncompressedBytes, seg.sha256);
      if (!Array.isArray(entries) || entries.length !== seg.count) throw new Error('ARCHIVE_DELTA_COUNT');
      active = applyDeltaEntries(active, entries, expectedAppId);
    }
    return { manifest, records: active };
  }
  return { manifest, records };
}

/**
 * SPK-13 / SPK-15: Main worker cycle processing PENDING outbox events through:
 * PENDING -> CLAIMED -> STAGED -> VERIFIED -> PUBLISHED (CAS) -> ACKED / QUARANTINED.
 */
export async function runOutboxSyncCycle(options: WorkerRuntimeOptions): Promise<OutboxSyncResult> {
  const {
    db,
    blobStore,
    appId,
    environment = process.env['VERCEL_ENV'] || 'local',
    permissionScope = QC_SPIKE_PERMISSION_SCOPE,
    owner = `worker-${process.pid}-${Date.now()}`,
    now = () => Date.now(),
    leaseDurationMs = DEFAULT_LEASE_MS,
    dailyCap = DEFAULT_SYNC_DAILY_CAP,
    globalHeadroom = DEFAULT_GLOBAL_HEADROOM,
    maxBatchSize = 50,
    reconcileOnConflict = true,
    injectFault,
  } = options;

  let control: WorkerControl;
  try {
    control = await acquireWorkerLeaseTx(db, appId, owner, now(), leaseDurationMs);
  } catch (error) {
    if (error instanceof Error && error.message === 'WORKER_LEASE_HELD') {
      const pointer = await readCurrentPointer(db, appId);
      return {
        status: 'LEASE_BUSY',
        generation: pointer?.generation ?? 0,
        processed: 0,
        applied: 0,
        acked: 0,
        quarantined: 0,
        skippedGap: 0,
        orphans: [],
      };
    }
    throw error;
  }
  const fence = control.lease!.fence;
  const orphans: string[] = [];

  try {
    // Reserve conservative budget before reading outbox queue.
    try {
      await reserveDailyBudgetTx(
        db,
        appId,
        owner,
        fence,
        now(),
        dailyCap,
        { reads: maxBatchSize + 10, writes: maxBatchSize * 2 + 6 },
        globalHeadroom,
      );
    } catch (error) {
      if (error instanceof Error && error.message === 'WORKER_BUDGET_EXHAUSTED') {
        const pointer = await readCurrentPointer(db, appId);
        return {
          status: 'BUDGET_EXHAUSTED',
          generation: pointer?.generation ?? 0,
          processed: 0,
          applied: 0,
          acked: 0,
          quarantined: 0,
          skippedGap: 0,
          orphans,
          fence,
        };
      }
      throw error;
    }

    // Query pending outbox ordered by server timestamp + document ID (handles late arrivals & equal timestamps).
    const pendingSnap = await outboxCol(db, appId)
      .where('status', '==', 'PENDING')
      .orderBy('createdAt', 'asc')
      .orderBy(FieldPath.documentId(), 'asc')
      .limit(maxBatchSize)
      .get();

    const currentPointer = await readCurrentPointer(db, appId);
    if (pendingSnap.empty) {
      return {
        status: 'IDLE',
        generation: currentPointer?.generation ?? 0,
        processed: 0,
        applied: 0,
        acked: 0,
        quarantined: 0,
        skippedGap: 0,
        orphans,
        fence,
      };
    }

    const { manifest: currentManifest, records: currentRecords } = await loadMaterializedArchive(
      blobStore,
      currentPointer,
      appId,
      permissionScope,
    );
    const alreadyInManifest = new Set(
      currentManifest && currentManifest.format === 'archive-v2'
        ? currentManifest.outboxWatermark.ackedEventIds
        : [],
    );

    const toAckRecovered: string[] = [];
    const toQuarantine: Array<{ eventId: string; reason: string }> = [];
    const accepted: Array<{ event: OutboxEvent; occurredAt: string }> = [];
    let skippedGap = 0;

    // Track per-run heads in memory across this batch, seeded from durable worker heads.
    const runHeads = new Map<string, OutboxHead | null>();
    const loadHead = async (requestId: string): Promise<OutboxHead | null> => {
      if (runHeads.has(requestId)) return runHeads.get(requestId)!;
      const snap = await workerHeadDoc(db, appId, requestId).get();
      const head = snap.exists ? (snap.data() as OutboxHead) : null;
      runHeads.set(requestId, head);
      return head;
    };

    // Read the ledger and heads together: one round trip each instead of two per event.
    const ledgerRefs = pendingSnap.docs.filter(row => !alreadyInManifest.has(row.id)).map(row => ledgerDoc(db, appId, row.id));
    const requestIds = [...new Set(pendingSnap.docs.map(row => row.get('requestId')).filter((id): id is string => typeof id === 'string' && !!id))];
    const [ledgerSnaps, headSnaps] = await Promise.all([
      ledgerRefs.length ? db.getAll(...ledgerRefs) : [],
      requestIds.length ? db.getAll(...requestIds.map(id => workerHeadDoc(db, appId, id))) : [],
    ]);
    const ledgerStates = new Map(ledgerSnaps.map(snap => [snap.id, snap.data()?.['state'] as unknown]));
    headSnaps.forEach((snap, index) => runHeads.set(requestIds[index], snap.exists ? (snap.data() as OutboxHead) : null));

    for (const docSnap of pendingSnap.docs) {
      const data = docSnap.data();
      const eventId = docSnap.id;

      // 1. Crash recovery: already published in current manifest or durable ledger -> ack idempotently!
      if (alreadyInManifest.has(eventId)) {
        toAckRecovered.push(eventId);
        continue;
      }
      const ledgerState = ledgerStates.get(eventId);
      if (ledgerState === 'PUBLISHED' || ledgerState === 'ACKED') {
        toAckRecovered.push(eventId);
        continue;
      }

      // 2. Structural + hash verification of immutable payload.
      let event: OutboxEvent;
      try {
        const payload = JSON.parse(String(data['payloadJson'] ?? '')) as unknown;
        event = verifyOutboxEvent({ payload, payloadHash: data['payloadHash'] }, appId);
        if (event.payload.eventId !== eventId) throw new Error('EVENT_ID_DOC_MISMATCH');
      } catch (err) {
        toQuarantine.push({ eventId, reason: err instanceof Error ? err.message : 'INVALID_OUTBOX_EVENT' });
        continue;
      }

      const occurredAt = data['createdAt'] instanceof Timestamp
        ? data['createdAt'].toDate().toISOString()
        : new Date(now()).toISOString();

      const head = await loadHead(event.payload.requestId);
      const decision = outboxDelivery(head, event);

      if (decision === 'DUPLICATE') {
        toAckRecovered.push(eventId);
        continue;
      }
      if (decision === 'STALE') {
        toQuarantine.push({ eventId, reason: 'STALE_OUT_OF_ORDER_EVENT' });
        continue;
      }
      if (decision === 'GAP') {
        skippedGap++;
        continue;
      }
      if (decision === 'CONFLICT') {
        if (!reconcileOnConflict) {
          toQuarantine.push({ eventId, reason: 'OUTBOX_REVISION_CONFLICT' });
          continue;
        }
        // Reconcile against authoritative Firestore source inside budget.
        const [metaSnap, detailSnap] = await Promise.all([
          db.doc(`artifacts/${appId}/requests/${event.payload.requestId}`).get(),
          db.doc(`artifacts/${appId}/results_details/${event.payload.requestId}`).get(),
        ]);
        const parsed = parseQcSource(event.payload.requestId, pairFromAdminSnapshots(event.payload.requestId, metaSnap, detailSnap));
        if (parsed.kind === 'UNKNOWN') {
          toQuarantine.push({ eventId, reason: `CONFLICT_SOURCE_UNKNOWN:${parsed.diagnostic}` });
          continue;
        }
        if (parsed.kind === 'RUN' && parsed.source.kind === 'UNKNOWN') {
          toQuarantine.push({ eventId, reason: `CONFLICT_DETAIL_UNKNOWN:${parsed.source.reason ?? 'UNKNOWN'}` });
          continue;
        }
        // Accept event if it matches authoritative source or replace with authoritative projection.
        if (parsed.kind === 'RUN') {
          const authRecord = projectQcSpike(appId, parsed.run, parsed.source, occurredAt);
          if (event.payload.operation === 'REPLACE' && authRecord.qcRevision === event.payload.qcRevision) {
            accepted.push({ event, occurredAt });
            runHeads.set(event.payload.requestId, {
              ordinal: event.payload.ordinal,
              revision: event.payload.qcRevision,
              eventId: event.payload.eventId,
              payloadHash: event.payloadHash,
            });
          } else {
            // Build reconciled event keeping original eventId & ordinal so delivery chain stays linear.
            const reconciledPayload = {
              ...event.payload,
              operation: 'REPLACE' as const,
              qcRevision: authRecord.qcRevision,
              newPartition: partitionForRecord(authRecord),
              record: authRecord,
            };
            const clean = JSON.parse(canonicalJson(reconciledPayload)) as OutboxEvent['payload'];
            const reconciledEvent: OutboxEvent = { payload: clean, payloadHash: sha256Canonical(clean) };
            accepted.push({ event: reconciledEvent, occurredAt });
            runHeads.set(event.payload.requestId, {
              ordinal: reconciledEvent.payload.ordinal,
              revision: reconciledEvent.payload.qcRevision,
              eventId: reconciledEvent.payload.eventId,
              payloadHash: reconciledEvent.payloadHash,
            });
          }
        } else {
          // Authoritative source is MISSING -> accept DELETE if event is DELETE; otherwise quarantine.
          if (event.payload.operation === 'DELETE') {
            accepted.push({ event, occurredAt });
            runHeads.set(event.payload.requestId, {
              ordinal: event.payload.ordinal,
              revision: null,
              eventId: event.payload.eventId,
              payloadHash: event.payloadHash,
            });
          } else {
            toQuarantine.push({ eventId, reason: 'CONFLICT_SOURCE_MISSING' });
          }
        }
        continue;
      }

      // APPLY
      accepted.push({ event, occurredAt });
      runHeads.set(event.payload.requestId, {
        ordinal: event.payload.ordinal,
        revision: event.payload.qcRevision,
        eventId: event.payload.eventId,
        payloadHash: event.payloadHash,
      });
    }

    // If only crash-recovered acks or quarantines exist (nothing new to publish), apply acks/quarantines under lease.
    if (!accepted.length) {
      await applyAckAndQuarantine(db, appId, owner, fence, now(), currentPointer?.generation ?? 0, toAckRecovered, toQuarantine);
      return {
        status: toAckRecovered.length ? 'RECOVERED_ACKS' : 'IDLE',
        generation: currentPointer?.generation ?? 0,
        processed: pendingSnap.size,
        applied: 0,
        acked: toAckRecovered.length,
        quarantined: toQuarantine.length,
        skippedGap,
        orphans,
        fence,
      };
    }

    if (injectFault === 'BEFORE_UPLOAD') {
      throw new Error('INJECTED_FAULT_BEFORE_UPLOAD');
    }

    const nextGeneration = (currentPointer?.generation ?? 0) + 1;
    const nowIso = new Date(now()).toISOString();
    const namespace = { environment, appId, permissionScope };

    // Build delta entries & revision entries.
    const deltaEntries: DeltaChangeEntry[] = accepted.map(({ event, occurredAt }) => ({
      eventId: event.payload.eventId,
      requestId: event.payload.requestId,
      ordinal: event.payload.ordinal,
      operation: event.payload.operation,
      previousRevision: event.payload.previousRevision,
      qcRevision: event.payload.qcRevision,
      oldPartition: event.payload.oldPartition,
      newPartition: event.payload.newPartition,
      occurredAt,
      record: event.payload.record,
    }));

    const revisionEntries: RevisionEntry[] = accepted.map(({ event, occurredAt }) => ({
      eventId: event.payload.eventId,
      requestId: event.payload.requestId,
      ordinal: event.payload.ordinal,
      operation: event.payload.operation,
      previousRevision: event.payload.previousRevision,
      qcRevision: event.payload.qcRevision,
      occurredAt,
      sourceRevision: event.payload.record.sourceRevision,
      inventory: event.payload.record.inventory,
      record: event.payload.record,
    }));

    const nextRecordsMap = applyDeltaEntries(currentRecords, deltaEntries, appId);
    const nextRecords = [...nextRecordsMap.values()];
    const { inventoryCounters, unresolvedErrors, coverage } = computeInventorySummary(nextRecords);

    // Upload immutable delta segment + revision shard (verified by readback hash check!).
    const segmentId = `seg-g${String(nextGeneration).padStart(8, '0')}-${sha256Canonical(deltaEntries.map(d => d.eventId)).slice(0, 12)}`;
    const deltaPack = gzipCanonical(deltaEntries);
    const deltaUpload = await blobStore.uploadBytes(namespace, 'changes', `${segmentId}.json.gz`, deltaPack.compressed, 'application/gzip');
    orphans.push(deltaUpload.fileId);
    const deltaVerifyBytes = await blobStore.downloadBytes(deltaUpload.fileId, deltaPack.compressed.byteLength);
    if (sha256Bytes(deltaVerifyBytes) !== deltaPack.sha256) throw new Error('ARCHIVE_UPLOAD_VERIFY_FAILED');

    const revPartition = partitionForRecord(accepted[0].event.payload.record) ?? 'undated';
    const revPack = gzipCanonical(revisionEntries);
    const revUpload = await blobStore.uploadBytes(namespace, 'revisions', `rev-g${String(nextGeneration).padStart(8, '0')}-${revPartition}.json.gz`, revPack.compressed, 'application/gzip');
    orphans.push(revUpload.fileId);
    const revVerifyBytes = await blobStore.downloadBytes(revUpload.fileId, revPack.compressed.byteLength);
    if (sha256Bytes(revVerifyBytes) !== revPack.sha256) throw new Error('ARCHIVE_UPLOAD_VERIFY_FAILED');

    const deltaDescriptor: DeltaSegmentDescriptor = {
      fileId: deltaUpload.fileId,
      segmentId,
      baseGeneration: currentPointer?.generation ?? 0,
      targetGeneration: nextGeneration,
      compressedBytes: deltaPack.compressed.byteLength,
      uncompressedBytes: deltaPack.uncompressedBytes,
      count: deltaEntries.length,
      sha256: deltaPack.sha256,
      eventIds: deltaEntries.map(d => d.eventId),
    };
    const revDescriptor: RevisionShardDescriptor = {
      fileId: revUpload.fileId,
      partition: revPartition,
      compressedBytes: revPack.compressed.byteLength,
      uncompressedBytes: revPack.uncompressedBytes,
      count: revisionEntries.length,
      sha256: revPack.sha256,
    };

    const prevRetained = currentManifest && currentManifest.format === 'archive-v2'
      ? currentManifest.retainedManifests
      : [];
    const retainedManifests = currentPointer
      ? [...prevRetained, { generation: currentPointer.generation, fileId: currentPointer.manifestFileId, sha256: currentPointer.manifestHash }].slice(-10)
      : [];

    const existingShards = currentManifest ? currentManifest.shards : [];
    const existingDeltas = currentManifest && currentManifest.format === 'archive-v2' ? currentManifest.deltaSegments : [];
    const existingRevs = currentManifest && currentManifest.format === 'archive-v2' ? currentManifest.revisionShards : [];

    const newManifest: ArchiveManifestV2 = {
      schemaVersion: QC_ARCHIVE_SCHEMA,
      mappingVersion: QC_ARCHIVE_MAPPING,
      format: 'archive-v2',
      appId,
      permissionScope,
      generation: nextGeneration,
      previousGeneration: currentPointer?.generation ?? null,
      previousManifestFileId: currentPointer?.manifestFileId ?? null,
      createdAt: nowIso,
      complete: (currentManifest ? currentManifest.complete : true) && unresolvedErrors === 0,
      count: nextRecords.length,
      coverage,
      inventoryCounters,
      unresolvedErrors,
      outboxWatermark: {
        lastEventId: deltaEntries[deltaEntries.length - 1].eventId,
        ackedEventIds: [...new Set([...deltaEntries.map(d => d.eventId), ...toAckRecovered])].slice(-200),
      },
      shards: existingShards,
      deltaSegments: [...existingDeltas, deltaDescriptor],
      revisionShards: [...existingRevs, revDescriptor],
      retainedManifests,
    };

    const manifestBytes = Buffer.from(canonicalJson(newManifest), 'utf8');
    const manifestHash = sha256Bytes(manifestBytes);
    // Validate manifest locally before upload.
    verifyManifestBytes(manifestBytes, manifestHash, appId, permissionScope);

    const manifestUpload = await blobStore.uploadBytes(
      namespace,
      'manifests',
      `g${String(nextGeneration).padStart(8, '0')}.json`,
      manifestBytes,
      'application/json',
    );
    orphans.push(manifestUpload.fileId);
    const manifestVerifyBytes = await blobStore.downloadBytes(manifestUpload.fileId, manifestBytes.byteLength);
    if (sha256Bytes(manifestVerifyBytes) !== manifestHash) throw new Error('ARCHIVE_MANIFEST_UPLOAD_VERIFY_FAILED');

    if (injectFault === 'AFTER_UPLOAD_BEFORE_PUBLISH') {
      throw new Error('INJECTED_FAULT_AFTER_UPLOAD_BEFORE_PUBLISH');
    }

    // Atomic CAS publish on Firestore manifest pointer + durable ledger + worker heads (fenced by lease!).
    const nextPointer: ArchivePointer = {
      appId,
      permissionScope,
      generation: nextGeneration,
      manifestFileId: manifestUpload.fileId,
      manifestHash,
      format: 'archive-v2',
      complete: newManifest.complete,
      publishedAt: nowIso,
      fence,
    };

    await db.runTransaction(async tx => {
      const cSnap = await tx.get(controlRef(db, appId));
      requireWorkerLease(parseControlDoc(cSnap), owner, fence, now());
      const pSnap = await tx.get(manifestPointerRef(db, appId));
      const liveGen = pSnap.exists ? Number(pSnap.data()?.['generation'] ?? 0) : 0;
      if (liveGen !== (currentPointer?.generation ?? 0)) {
        throw new Error('ARCHIVE_POINTER_CAS_CONFLICT');
      }
      tx.set(manifestPointerRef(db, appId), nextPointer);
      for (const { event } of accepted) {
        tx.set(ledgerDoc(db, appId, event.payload.eventId), {
          eventId: event.payload.eventId,
          requestId: event.payload.requestId,
          ordinal: event.payload.ordinal,
          payloadHash: event.payloadHash,
          generation: nextGeneration,
          state: 'PUBLISHED',
          publishedAt: nowIso,
        });
      }
      for (const [requestId, head] of runHeads.entries()) {
        if (head) tx.set(workerHeadDoc(db, appId, requestId), head);
      }
    });

    // Blobs are now referenced by published generation -> clear orphan tracking!
    orphans.length = 0;

    if (injectFault === 'AFTER_PUBLISH_BEFORE_ACK') {
      throw new Error('INJECTED_FAULT_AFTER_PUBLISH_BEFORE_ACK');
    }

    const allAckIds = [...new Set([...accepted.map(a => a.event.payload.eventId), ...toAckRecovered])];
    await applyAckAndQuarantine(db, appId, owner, fence, now(), nextGeneration, allAckIds, toQuarantine);

    return {
      status: 'PUBLISHED',
      generation: nextGeneration,
      processed: pendingSnap.size,
      applied: accepted.length,
      acked: allAckIds.length,
      quarantined: toQuarantine.length,
      skippedGap,
      orphans: [],
      fence,
    };
  } finally {
    await releaseWorkerLeaseTx(db, appId, owner, fence, now()).catch(() => undefined);
  }
}

async function applyAckAndQuarantine(
  db: Firestore,
  appId: string,
  owner: string,
  fence: number,
  nowMs: number,
  generation: number,
  ackIds: readonly string[],
  quarantines: readonly { eventId: string; reason: string }[],
): Promise<void> {
  if (!ackIds.length && !quarantines.length) return;
  const nowIso = new Date(nowMs).toISOString();
  await db.runTransaction(async tx => {
    const cSnap = await tx.get(controlRef(db, appId));
    requireWorkerLease(parseControlDoc(cSnap), owner, fence, nowMs);
    for (const eventId of ackIds) {
      tx.update(outboxCol(db, appId).doc(eventId), {
        status: 'ACKED',
        ackedAt: nowIso,
        publishedGeneration: generation,
      });
      tx.set(ledgerDoc(db, appId, eventId), { state: 'ACKED', ackedAt: nowIso, generation }, { merge: true });
    }
    for (const item of quarantines) {
      tx.update(outboxCol(db, appId).doc(item.eventId), {
        status: 'QUARANTINED',
        quarantineReason: item.reason,
        quarantinedAt: nowIso,
      });
      tx.set(ledgerDoc(db, appId, item.eventId), {
        eventId: item.eventId,
        state: 'QUARANTINED',
        quarantineReason: item.reason,
        quarantinedAt: nowIso,
      }, { merge: true });
    }
  });
}

/**
 * SPK-17: Budgeted, resumable, dry-run-capable backfill over `requests` ordered
 * strictly by document ID (never date-filtered so undated runs are inventoried).
 */
export async function runBackfillStep(
  options: WorkerRuntimeOptions & {
    runId: string;
    dryRun?: boolean;
    pageSize?: number;
    maxPagesPerStep?: number;
  },
): Promise<BackfillRunCheckpoint> {
  const {
    db,
    blobStore,
    appId,
    runId,
    dryRun = false,
    pageSize = 100,
    maxPagesPerStep = 1,
    environment = process.env['VERCEL_ENV'] || 'local',
    permissionScope = QC_SPIKE_PERMISSION_SCOPE,
    owner = `backfill-${process.pid}-${Date.now()}`,
    now = () => Date.now(),
    leaseDurationMs = DEFAULT_LEASE_MS,
    dailyCap = DEFAULT_BACKFILL_DAILY_CAP,
    allowCapRaise = false,
    globalHeadroom = DEFAULT_GLOBAL_HEADROOM,
  } = options;

  const runRef = backfillRunDoc(db, appId, runId);
  const existingSnap = await runRef.get();
  const nowIso = new Date(now()).toISOString();
  let checkpoint: BackfillRunCheckpoint = existingSnap.exists
    ? (existingSnap.data() as BackfillRunCheckpoint)
    : {
        runId,
        schemaVersion: QC_ARCHIVE_SCHEMA,
        appId,
        permissionScope,
        dryRun,
        status: 'RUNNING',
        startedAt: nowIso,
        updatedAt: nowIso,
        outboxCutoffIso: nowIso,
        lastVerifiedDocId: null,
        scanned: 0,
        detailReads: 0,
        counters: { ELIGIBLE: 0, INELIGIBLE: 0, NO_SPIKE: 0, UNSUPPORTED_SOP: 0, MISSING_DETAIL: 0, ERROR: 0, DELETED: 0 },
        stagedShards: [],
        errors: [],
        publishedGeneration: null,
      };

  if (checkpoint.status === 'COMPLETED' || checkpoint.status === 'CANCELLED') {
    return checkpoint;
  }
  checkpoint.status = 'RUNNING';

  let control: WorkerControl | null = null;
  if (!dryRun) {
    control = await acquireWorkerLeaseTx(db, appId, owner, now(), leaseDurationMs);
  }
  const fence = control?.lease?.fence ?? 0;

  try {
    let exhausted = false;
    for (let page = 0; page < maxPagesPerStep; page++) {
      if (!dryRun && control) {
        try {
          await reserveDailyBudgetTx(
            db,
            appId,
            owner,
            fence,
            now(),
            dailyCap,
            { reads: pageSize * 2 + 4, writes: 4 },
            globalHeadroom,
            allowCapRaise,
          );
        } catch (error) {
          if (error instanceof Error && error.message === 'WORKER_BUDGET_EXHAUSTED') {
            checkpoint.status = 'PAUSED';
            checkpoint.updatedAt = new Date(now()).toISOString();
            await runRef.set(checkpoint);
            return checkpoint;
          }
          throw error;
        }
      }

      let q = db.collection(`artifacts/${appId}/requests`)
        .orderBy(FieldPath.documentId(), 'asc')
        .limit(pageSize);
      if (checkpoint.lastVerifiedDocId) {
        q = q.startAfter(checkpoint.lastVerifiedDocId);
      }
      const snap = await q.get();
      if (snap.empty) {
        exhausted = true;
        break;
      }

      const pageRecords: QcSpikeRecord[] = [];
      const pageCapturedAt = new Date(now()).toISOString();
      const detailTargets = snap.docs.filter(reqDoc => {
        const meta = reqDoc.data();
        return !meta['analysisResult'] && meta['_isDeleted'] !== true;
      });
      const detailMap = new Map<string, DocumentSnapshot>();
      if (detailTargets.length > 0) {
        const refs = detailTargets.map(reqDoc => db.doc(`artifacts/${appId}/results_details/${reqDoc.id}`));
        const fetched = await db.getAll(...refs);
        for (let i = 0; i < detailTargets.length; i++) {
          detailMap.set(detailTargets[i].id, fetched[i]);
        }
        checkpoint.detailReads += detailTargets.length;
      }
      for (const reqDoc of snap.docs) {
        const detailSnap = detailMap.get(reqDoc.id) ?? null;
        const pair = pairFromAdminSnapshots(reqDoc.id, reqDoc, detailSnap);
        const parsed = parseQcSource(reqDoc.id, pair);
        if (parsed.kind !== 'RUN') {
          checkpoint.counters.ERROR++;
          checkpoint.errors.push({
            requestId: reqDoc.id,
            code: parsed.diagnostic,
            retryCount: 0,
            nextAction: 'INSPECT_SOURCE_DOCUMENT',
          });
          continue;
        }
        const record = projectQcSpike(appId, parsed.run, parsed.source, pageCapturedAt);
        verifyQcRecord(record, appId);
        checkpoint.counters[record.inventory]++;
        if (['ERROR', 'MISSING_DETAIL', 'UNSUPPORTED_SOP'].includes(record.inventory)) {
          checkpoint.errors.push({
            requestId: reqDoc.id,
            code: record.reason ?? record.inventory,
            retryCount: 0,
            nextAction: 'RECONCILE_OR_MAP_SOP',
          });
        }
        pageRecords.push(record);
      }

      // Stage the entire page as 1 verified staging blob BEFORE advancing checkpoint
      // (finalization re-partitions all deduplicated records into clean monthly shards).
      if (!dryRun && pageRecords.length > 0) {
        const namespace = { environment, appId, permissionScope };
        const packed = gzipCanonical(pageRecords);
        const fileName = `backfill-${runId}-page${String(checkpoint.stagedShards.length + 1).padStart(4, '0')}-${Date.now()}.json.gz`;
        const uploaded = await blobStore.uploadBytes(namespace, 'snapshots', fileName, packed.compressed, 'application/gzip');
        const readBack = await blobStore.downloadBytes(uploaded.fileId, packed.compressed.byteLength);
        if (sha256Bytes(readBack) !== packed.sha256) throw new Error('BACKFILL_SHARD_VERIFY_FAILED');
        checkpoint.stagedShards.push({
          fileId: uploaded.fileId,
          partition: 'undated',
          compressedBytes: packed.compressed.byteLength,
          uncompressedBytes: packed.uncompressedBytes,
          count: pageRecords.length,
          sha256: packed.sha256,
        });
      }

      checkpoint.scanned += snap.size;
      checkpoint.lastVerifiedDocId = snap.docs[snap.docs.length - 1].id;
      checkpoint.updatedAt = new Date(now()).toISOString();
      if (!dryRun) {
        await runRef.set(checkpoint);
      }
      if (snap.size < pageSize) {
        exhausted = true;
        break;
      }
    }

    if (exhausted) {
      const unresolvedErrors = checkpoint.counters.ERROR + checkpoint.counters.MISSING_DETAIL + checkpoint.counters.UNSUPPORTED_SOP;
      if (!dryRun) {
        // Materialize staged shards in parallel batches into deduplicated monthly generation shards and publish via CAS.
        const allRecords = new Map<string, QcSpikeRecord>();
        const decodedLists = await mapWithConcurrency(checkpoint.stagedShards, 16, async shard => {
          const bytes = await blobStore.downloadBytes(shard.fileId, shard.compressedBytes);
          return gunzipVerifiedJson<QcSpikeRecord[]>(bytes, shard.compressedBytes, shard.uncompressedBytes, shard.sha256);
        });
        for (const list of decodedLists) {
          for (const rec of list) {
            verifyQcRecord(rec, appId);
            allRecords.set(rec.run.id, rec);
          }
        }
        const finalRecords = [...allRecords.values()];
        const chunks = partitionRecordsForShards(finalRecords);
        const namespace = { environment, appId, permissionScope };
        const finalShards = await mapWithConcurrency(chunks, 6, async chunk => {
          const packed = gzipCanonical(chunk.records);
          const uploaded = await blobStore.uploadBytes(
            namespace,
            'snapshots',
            `${chunk.partition}-part${String(chunk.part).padStart(4, '0')}.json.gz`,
            packed.compressed,
            'application/gzip',
          );
          return {
            fileId: uploaded.fileId,
            partition: chunk.partition,
            compressedBytes: packed.compressed.byteLength,
            uncompressedBytes: packed.uncompressedBytes,
            count: chunk.records.length,
            sha256: packed.sha256,
          } satisfies SnapshotShard;
        });
        const currentPointer = await readCurrentPointer(db, appId);
        const nextGen = (currentPointer?.generation ?? 0) + 1;
        const summary = computeInventorySummary(finalRecords);
        const manifest: ArchiveManifestV2 = {
          schemaVersion: QC_ARCHIVE_SCHEMA,
          mappingVersion: QC_ARCHIVE_MAPPING,
          format: 'archive-v2',
          appId,
          permissionScope,
          generation: nextGen,
          previousGeneration: currentPointer?.generation ?? null,
          previousManifestFileId: currentPointer?.manifestFileId ?? null,
          createdAt: new Date(now()).toISOString(),
          complete: unresolvedErrors === 0 && checkpoint.errors.length === 0,
          count: finalRecords.length,
          coverage: summary.coverage,
          inventoryCounters: summary.inventoryCounters,
          unresolvedErrors,
          outboxWatermark: { lastEventId: null, ackedEventIds: [] },
          shards: finalShards,
          deltaSegments: [],
          revisionShards: [],
          retainedManifests: currentPointer
            ? [{ generation: currentPointer.generation, fileId: currentPointer.manifestFileId, sha256: currentPointer.manifestHash }]
            : [],
        };
        const manifestBytes = Buffer.from(canonicalJson(manifest), 'utf8');
        const manifestHash = sha256Bytes(manifestBytes);
        const uploadedManifest = await blobStore.uploadBytes(
          namespace,
          'manifests',
          `g${String(nextGen).padStart(8, '0')}.json`,
          manifestBytes,
          'application/json',
        );
        const nextPointer: ArchivePointer = {
          appId,
          permissionScope,
          generation: nextGen,
          manifestFileId: uploadedManifest.fileId,
          manifestHash,
          format: 'archive-v2',
          complete: manifest.complete,
          publishedAt: manifest.createdAt,
          fence,
        };
        await db.runTransaction(async tx => {
          const cSnap = await tx.get(controlRef(db, appId));
          requireWorkerLease(parseControlDoc(cSnap), owner, fence, now());
          const pSnap = await tx.get(manifestPointerRef(db, appId));
          const liveGen = pSnap.exists ? Number(pSnap.data()?.['generation'] ?? 0) : 0;
          if (liveGen !== (currentPointer?.generation ?? 0)) throw new Error('ARCHIVE_POINTER_CAS_CONFLICT');
          tx.set(manifestPointerRef(db, appId), nextPointer);
        });
        checkpoint.publishedGeneration = nextGen;
        checkpoint.status = manifest.complete ? 'COMPLETED' : 'PARTIAL';
        checkpoint.updatedAt = new Date(now()).toISOString();
        await runRef.set(checkpoint);
      } else {
        checkpoint.status = unresolvedErrors === 0 && checkpoint.errors.length === 0 ? 'COMPLETED' : 'PARTIAL';
        checkpoint.updatedAt = new Date(now()).toISOString();
      }
    }

    return checkpoint;
  } finally {
    if (!dryRun && control) {
      await releaseWorkerLeaseTx(db, appId, owner, fence, now()).catch(() => undefined);
    }
  }
}

/**
 * SPK-18: Partition-scoped drift detection & audited reconciliation against
 * authoritative Firestore documents (catches out-of-band backup restore or
 * admin console edits with strict budget caps).
 */
export async function runPartitionReconcile(
  options: WorkerRuntimeOptions & { partition: string; maxDocs?: number; onlyErrors?: boolean },
): Promise<ReconcileResult> {
  const {
    db,
    blobStore,
    appId,
    partition,
    maxDocs = 200,
    onlyErrors = false,
    environment = process.env['VERCEL_ENV'] || 'local',
    permissionScope = QC_SPIKE_PERMISSION_SCOPE,
    owner = `reconcile-${process.pid}-${Date.now()}`,
    now = () => Date.now(),
    leaseDurationMs = DEFAULT_LEASE_MS,
    dailyCap = DEFAULT_BACKFILL_DAILY_CAP,
    allowCapRaise = false,
    globalHeadroom = DEFAULT_GLOBAL_HEADROOM,
  } = options;

  const control = await acquireWorkerLeaseTx(db, appId, owner, now(), leaseDurationMs);
  const fence = control.lease!.fence;

  try {
    const currentPointer = await readCurrentPointer(db, appId);
    const { manifest: currentManifest, records: archiveRecords } = await loadMaterializedArchive(
      blobStore,
      currentPointer,
      appId,
      permissionScope,
    );

    const errorTargetIds = onlyErrors
      ? [...archiveRecords.values()]
          .filter(r => ['ERROR', 'MISSING_DETAIL', 'UNSUPPORTED_SOP'].includes(r.inventory))
          .filter(r => partition === 'all' || (partitionForRecord(r) ?? 'undated') === partition)
          .map(r => r.run.id)
          .slice(0, maxDocs)
      : null;

    if (errorTargetIds && errorTargetIds.length === 0) {
      return { status: 'CLEAN', partition, scanned: 0, driftCount: 0, generation: currentPointer?.generation ?? 0, corrections: [] };
    }

    const plannedDocs = errorTargetIds ? errorTargetIds.length : maxDocs;
    try {
      await reserveDailyBudgetTx(
        db,
        appId,
        owner,
        fence,
        now(),
        dailyCap,
        { reads: plannedDocs * 2 + 4, writes: 6 },
        globalHeadroom,
        allowCapRaise,
      );
    } catch (error) {
      if (error instanceof Error && error.message === 'WORKER_BUDGET_EXHAUSTED') {
        return { status: 'BUDGET_EXHAUSTED', partition, scanned: 0, driftCount: 0, generation: currentPointer?.generation ?? 0, corrections: [] };
      }
      throw error;
    }

    let reqDocs: DocumentSnapshot[];
    let isFullPartitionScan = false;
    if (errorTargetIds) {
      const reqRefs = errorTargetIds.map(id => db.doc(`artifacts/${appId}/requests/${id}`));
      reqDocs = (await db.getAll(...reqRefs)).filter(snap => snap.exists);
    } else {
      const reqSnap = await db.collection(`artifacts/${appId}/requests`)
        .orderBy(FieldPath.documentId(), 'asc')
        .limit(maxDocs)
        .get();
      reqDocs = reqSnap.docs;
      isFullPartitionScan = reqSnap.size < maxDocs;
    }

    const nowIso = new Date(now()).toISOString();
    const seenLiveIds = new Set<string>();
    const deltaEntries: DeltaChangeEntry[] = [];
    const revisionEntries: RevisionEntry[] = [];
    const corrections: ReconcileResult['corrections'] = [];

    const filteredReqDocs = reqDocs.filter(reqDoc => {
      const meta = reqDoc.data() || {};
      const date = typeof meta['analysisDate'] === 'string' ? meta['analysisDate'] : '';
      const docPart = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(0, 7) : 'undated';
      return partition === 'all' || docPart === partition;
    });
    const detailTargets = filteredReqDocs.filter(reqDoc => !(reqDoc.data() || {})['analysisResult']);
    const detailMap = new Map<string, DocumentSnapshot>();
    if (detailTargets.length > 0) {
      const detRefs = detailTargets.map(reqDoc => db.doc(`artifacts/${appId}/results_details/${reqDoc.id}`));
      const detSnaps = await db.getAll(...detRefs);
      for (let i = 0; i < detailTargets.length; i++) detailMap.set(detailTargets[i].id, detSnaps[i]);
    }

    for (const reqDoc of filteredReqDocs) {
      seenLiveIds.add(reqDoc.id);
      const detailSnap = detailMap.get(reqDoc.id) ?? null;
      const parsed = parseQcSource(reqDoc.id, pairFromAdminSnapshots(reqDoc.id, reqDoc, detailSnap));
      if (parsed.kind !== 'RUN') continue;
      const liveRec = projectQcSpike(appId, parsed.run, parsed.source, nowIso);
      const archived = archiveRecords.get(reqDoc.id) ?? null;
      if (archived?.qcRevision === liveRec.qcRevision) continue;

      const eventId = sha256Canonical([appId, reqDoc.id, `reconcile-${nowIso}`]);
      deltaEntries.push({
        eventId,
        requestId: reqDoc.id,
        ordinal: 1,
        operation: 'REPLACE',
        previousRevision: archived?.qcRevision ?? null,
        qcRevision: liveRec.qcRevision,
        oldPartition: partitionForRecord(archived),
        newPartition: partitionForRecord(liveRec),
        occurredAt: nowIso,
        record: liveRec,
      });
      revisionEntries.push({
        eventId,
        requestId: reqDoc.id,
        ordinal: 1,
        operation: 'REPLACE',
        previousRevision: archived?.qcRevision ?? null,
        qcRevision: liveRec.qcRevision,
        occurredAt: nowIso,
        sourceRevision: liveRec.sourceRevision,
        inventory: liveRec.inventory,
        record: liveRec,
      });
      corrections.push({ requestId: reqDoc.id, action: 'UPSERT', reason: archived ? 'REVISION_DRIFT' : 'MISSING_IN_ARCHIVE' });
    }

    // Check archive records in this partition whose source doc no longer exists (only when full scan fit under maxDocs).
    if (isFullPartitionScan) {
      for (const [reqId, archived] of archiveRecords.entries()) {
        const part = partitionForRecord(archived) ?? 'undated';
        if (partition !== 'all' && part !== partition) continue;
        if (seenLiveIds.has(reqId)) continue;
        const verifySnap = await db.doc(`artifacts/${appId}/requests/${reqId}`).get();
        if (verifySnap.exists) continue;
        const eventId = sha256Canonical([appId, reqId, `reconcile-delete-${nowIso}`]);
        deltaEntries.push({
          eventId,
          requestId: reqId,
          ordinal: 1,
          operation: 'DELETE',
          previousRevision: archived.qcRevision,
          qcRevision: null,
          oldPartition: part,
          newPartition: null,
          occurredAt: nowIso,
          record: archived,
        });
        revisionEntries.push({
          eventId,
          requestId: reqId,
          ordinal: 1,
          operation: 'DELETE',
          previousRevision: archived.qcRevision,
          qcRevision: null,
          occurredAt: nowIso,
          sourceRevision: archived.sourceRevision,
          inventory: 'DELETED',
          record: archived,
        });
        corrections.push({ requestId: reqId, action: 'DELETE', reason: 'SOURCE_HARD_DELETED' });
      }
    }

    if (!deltaEntries.length) {
      return { status: 'CLEAN', partition, scanned: reqDocs.length, driftCount: 0, generation: currentPointer?.generation ?? 0, corrections: [] };
    }

    const nextGen = (currentPointer?.generation ?? 0) + 1;
    const namespace = { environment, appId, permissionScope };
    const nextMap = applyDeltaEntries(archiveRecords, deltaEntries, appId);
    const nextRecords = [...nextMap.values()];
    const summary = computeInventorySummary(nextRecords);

    const deltaPack = gzipCanonical(deltaEntries);
    const deltaUpload = await blobStore.uploadBytes(namespace, 'changes', `reconcile-g${String(nextGen).padStart(8, '0')}.json.gz`, deltaPack.compressed, 'application/gzip');
    const revPack = gzipCanonical(revisionEntries);
    const revUpload = await blobStore.uploadBytes(namespace, 'revisions', `reconcile-rev-g${String(nextGen).padStart(8, '0')}.json.gz`, revPack.compressed, 'application/gzip');

    const newManifest: ArchiveManifestV2 = {
      schemaVersion: QC_ARCHIVE_SCHEMA,
      mappingVersion: QC_ARCHIVE_MAPPING,
      format: 'archive-v2',
      appId,
      permissionScope,
      generation: nextGen,
      previousGeneration: currentPointer?.generation ?? null,
      previousManifestFileId: currentPointer?.manifestFileId ?? null,
      createdAt: nowIso,
      complete: summary.unresolvedErrors === 0,
      count: nextRecords.length,
      coverage: summary.coverage,
      inventoryCounters: summary.inventoryCounters,
      unresolvedErrors: summary.unresolvedErrors,
      outboxWatermark: currentManifest && currentManifest.format === 'archive-v2'
        ? currentManifest.outboxWatermark
        : { lastEventId: null, ackedEventIds: [] },
      shards: currentManifest ? currentManifest.shards : [],
      deltaSegments: [
        ...(currentManifest && currentManifest.format === 'archive-v2' ? currentManifest.deltaSegments : []),
        {
          fileId: deltaUpload.fileId,
          segmentId: `reconcile-${nextGen}`,
          baseGeneration: currentPointer?.generation ?? 0,
          targetGeneration: nextGen,
          compressedBytes: deltaPack.compressed.byteLength,
          uncompressedBytes: deltaPack.uncompressedBytes,
          count: deltaEntries.length,
          sha256: deltaPack.sha256,
          eventIds: deltaEntries.map(d => d.eventId),
        },
      ],
      revisionShards: [
        ...(currentManifest && currentManifest.format === 'archive-v2' ? currentManifest.revisionShards : []),
        {
          fileId: revUpload.fileId,
          partition: partition === 'all' ? 'undated' : partition,
          compressedBytes: revPack.compressed.byteLength,
          uncompressedBytes: revPack.uncompressedBytes,
          count: revisionEntries.length,
          sha256: revPack.sha256,
        },
      ],
      retainedManifests: currentPointer
        ? [...(currentManifest && currentManifest.format === 'archive-v2' ? currentManifest.retainedManifests : []),
           { generation: currentPointer.generation, fileId: currentPointer.manifestFileId, sha256: currentPointer.manifestHash }].slice(-10)
        : [],
    };
    const manifestBytes = Buffer.from(canonicalJson(newManifest), 'utf8');
    const manifestHash = sha256Bytes(manifestBytes);
    const manifestUpload = await blobStore.uploadBytes(namespace, 'manifests', `g${String(nextGen).padStart(8, '0')}.json`, manifestBytes, 'application/json');
    const nextPointer: ArchivePointer = {
      appId,
      permissionScope,
      generation: nextGen,
      manifestFileId: manifestUpload.fileId,
      manifestHash,
      format: 'archive-v2',
      complete: newManifest.complete,
      publishedAt: nowIso,
      fence,
    };

    await db.runTransaction(async tx => {
      const cSnap = await tx.get(controlRef(db, appId));
      requireWorkerLease(parseControlDoc(cSnap), owner, fence, now());
      const pSnap = await tx.get(manifestPointerRef(db, appId));
      const liveGen = pSnap.exists ? Number(pSnap.data()?.['generation'] ?? 0) : 0;
      if (liveGen !== (currentPointer?.generation ?? 0)) throw new Error('ARCHIVE_POINTER_CAS_CONFLICT');
      tx.set(manifestPointerRef(db, appId), nextPointer);
    });

    return { status: 'CORRECTED', partition, scanned: reqDocs.length, driftCount: corrections.length, generation: nextGen, corrections };
  } finally {
    await releaseWorkerLeaseTx(db, appId, owner, fence, now()).catch(() => undefined);
  }
}

/**
 * SPK-20: Compact snapshot + accumulated delta segments into a fresh compacted
 * generation while preserving ALL revision shards and retaining prior manifests
 * for point-in-time restoration. Never deletes any blob referenced by retained generations.
 */
export async function runArchiveCompaction(options: WorkerRuntimeOptions): Promise<CompactionResult> {
  const {
    db,
    blobStore,
    appId,
    environment = process.env['VERCEL_ENV'] || 'local',
    permissionScope = QC_SPIKE_PERMISSION_SCOPE,
    owner = `compact-${process.pid}-${Date.now()}`,
    now = () => Date.now(),
    leaseDurationMs = DEFAULT_LEASE_MS,
  } = options;

  const control = await acquireWorkerLeaseTx(db, appId, owner, now(), leaseDurationMs);
  const fence = control.lease!.fence;

  try {
    const currentPointer = await readCurrentPointer(db, appId);
    if (!currentPointer) {
      return { status: 'NOOP', previousGeneration: 0, generation: 0, recordCount: 0, retainedGenerations: [], orphansIdentified: [] };
    }
    const { manifest: currentManifest, records } = await loadMaterializedArchive(blobStore, currentPointer, appId, permissionScope);
    if (!currentManifest || currentManifest.format !== 'archive-v2' || currentManifest.deltaSegments.length === 0) {
      return {
        status: 'NOOP',
        previousGeneration: currentPointer.generation,
        generation: currentPointer.generation,
        recordCount: records.size,
        retainedGenerations: [currentPointer.generation],
        orphansIdentified: [],
      };
    }

    const nextGen = currentPointer.generation + 1;
    const nowIso = new Date(now()).toISOString();
    const namespace = { environment, appId, permissionScope };
    const recordList = [...records.values()];
    const chunks = partitionRecordsForShards(recordList);
    const compactedShards: SnapshotShard[] = [];
    for (const chunk of chunks) {
      const packed = gzipCanonical(chunk.records);
      const uploaded = await blobStore.uploadBytes(
        namespace,
        'snapshots',
        `compact-g${String(nextGen).padStart(8, '0')}-${chunk.partition}-p${chunk.part}.json.gz`,
        packed.compressed,
        'application/gzip',
      );
      const readBack = await blobStore.downloadBytes(uploaded.fileId, packed.compressed.byteLength);
      if (sha256Bytes(readBack) !== packed.sha256) throw new Error('COMPACT_SHARD_VERIFY_FAILED');
      compactedShards.push({
        fileId: uploaded.fileId,
        partition: chunk.partition,
        compressedBytes: packed.compressed.byteLength,
        uncompressedBytes: packed.uncompressedBytes,
        count: chunk.records.length,
        sha256: packed.sha256,
      });
    }

    const summary = computeInventorySummary(recordList);
    const retainedManifests = [
      ...currentManifest.retainedManifests,
      { generation: currentPointer.generation, fileId: currentPointer.manifestFileId, sha256: currentPointer.manifestHash },
    ].slice(-10);

    const compactedManifest: ArchiveManifestV2 = {
      schemaVersion: QC_ARCHIVE_SCHEMA,
      mappingVersion: QC_ARCHIVE_MAPPING,
      format: 'archive-v2',
      appId,
      permissionScope,
      generation: nextGen,
      previousGeneration: currentPointer.generation,
      previousManifestFileId: currentPointer.manifestFileId,
      createdAt: nowIso,
      complete: currentManifest.complete && summary.unresolvedErrors === 0,
      count: recordList.length,
      coverage: summary.coverage,
      inventoryCounters: summary.inventoryCounters,
      unresolvedErrors: summary.unresolvedErrors,
      outboxWatermark: currentManifest.outboxWatermark,
      shards: compactedShards,
      deltaSegments: [],
      // Keep 100% of immutable revision shards!
      revisionShards: [...currentManifest.revisionShards],
      retainedManifests,
    };

    const manifestBytes = Buffer.from(canonicalJson(compactedManifest), 'utf8');
    const manifestHash = sha256Bytes(manifestBytes);
    const uploadedManifest = await blobStore.uploadBytes(namespace, 'manifests', `g${String(nextGen).padStart(8, '0')}.json`, manifestBytes, 'application/json');
    const nextPointer: ArchivePointer = {
      appId,
      permissionScope,
      generation: nextGen,
      manifestFileId: uploadedManifest.fileId,
      manifestHash,
      format: 'archive-v2',
      complete: compactedManifest.complete,
      publishedAt: nowIso,
      fence,
    };

    await db.runTransaction(async tx => {
      const cSnap = await tx.get(controlRef(db, appId));
      requireWorkerLease(parseControlDoc(cSnap), owner, fence, now());
      const pSnap = await tx.get(manifestPointerRef(db, appId));
      const liveGen = pSnap.exists ? Number(pSnap.data()?.['generation'] ?? 0) : 0;
      if (liveGen !== currentPointer.generation) throw new Error('ARCHIVE_POINTER_CAS_CONFLICT');
      tx.set(manifestPointerRef(db, appId), nextPointer);
    });

    // Compute which old blob IDs are NOT referenced by the new manifest (still referenced by retained manifests, so NOT deleted!).
    const newRefs = manifestReferencedFileIds(compactedManifest);
    const oldRefs = manifestReferencedFileIds(currentManifest);
    const unreferencedInLatest = [...oldRefs].filter(id => !newRefs.has(id));

    return {
      status: 'COMPACTED',
      previousGeneration: currentPointer.generation,
      generation: nextGen,
      recordCount: recordList.length,
      retainedGenerations: [...retainedManifests.map(m => m.generation), nextGen],
      orphansIdentified: unreferencedInLatest,
    };
  } finally {
    await releaseWorkerLeaseTx(db, appId, owner, fence, now()).catch(() => undefined);
  }
}

export interface NightlySyncResult {
  cycles: OutboxSyncResult[];
  compaction: CompactionResult['status'] | 'NOT_DUE' | 'FAILED';
}

/**
 * Scheduled run: publishes what is waiting, a few batches at most so the daily
 * allowance still has room for the manual button, then merges the small change
 * files once enough of them exist. Every published batch adds a file that a new
 * device must download, and devices may fetch only 60 files a minute.
 */
export async function runNightlySync(
  options: WorkerRuntimeOptions & { maxCycles?: number; maxMs?: number; compactAfterSegments?: number },
): Promise<NightlySyncResult> {
  const { maxCycles = 3, maxMs = 120_000, compactAfterSegments = 20, ...runtime } = options;
  const now = runtime.now ?? (() => Date.now());
  const owner = runtime.owner ?? `nightly-${now()}`;
  const batchSize = runtime.maxBatchSize ?? 50;
  const startedAt = now();
  const cycles: OutboxSyncResult[] = [];
  while (cycles.length < maxCycles && now() - startedAt < maxMs) {
    const cycle = await runOutboxSyncCycle({ ...runtime, maxBatchSize: batchSize, owner: `${owner}-${cycles.length}` });
    cycles.push(cycle);
    // A short batch means the queue is empty; no progress means the rest waits for a missing event.
    if (cycle.processed < batchSize || cycle.acked + cycle.quarantined === 0) break;
  }

  if (!cycles.some(cycle => cycle.status === 'PUBLISHED')) return { cycles, compaction: 'NOT_DUE' };
  try {
    const pointer = await readCurrentPointer(runtime.db, runtime.appId);
    const manifest = pointer && verifyManifestBytes(
      await runtime.blobStore.downloadBytes(pointer.manifestFileId, 2 * 1024 * 1024),
      pointer.manifestHash, runtime.appId, runtime.permissionScope ?? QC_SPIKE_PERMISSION_SCOPE,
    );
    if (!manifest || manifest.format !== 'archive-v2' || manifest.deltaSegments.length < compactAfterSegments) {
      return { cycles, compaction: 'NOT_DUE' };
    }
    const compacted = await runArchiveCompaction({ ...runtime, owner: `${owner}-compact`, leaseDurationMs: 180_000 });
    return { cycles, compaction: compacted.status };
  } catch (error) {
    // The events above are already published; the merge is tried again another night.
    console.error('[QcSpike] Nightly compaction failed:', error instanceof Error ? error.message : error);
    return { cycles, compaction: 'FAILED' };
  }
}

/** Delete ONLY candidate orphan fileIds proven unreferenced by EVERY retained manifest. */
export async function safeCleanupOrphans(
  blobStore: QcArchiveBlobStore,
  candidateFileIds: readonly string[],
  activeAndRetainedManifests: readonly (SnapshotManifest | ArchiveManifestV2)[],
): Promise<{ deleted: string[]; protected: string[] }> {
  const referenced = new Set<string>();
  for (const manifest of activeAndRetainedManifests) {
    for (const id of manifestReferencedFileIds(manifest)) referenced.add(id);
  }
  const deleted: string[] = [];
  const protectedIds: string[] = [];
  for (const fileId of new Set(candidateFileIds)) {
    if (referenced.has(fileId)) {
      protectedIds.push(fileId);
      continue;
    }
    await blobStore.deleteUnreferenced(fileId);
    deleted.push(fileId);
  }
  return { deleted, protected: protectedIds };
}
