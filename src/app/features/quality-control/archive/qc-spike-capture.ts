import {
  doc,
  serverTimestamp,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase/firestore';
import { isFeatureEnabledForUser, normalizeFeatureCanaryUids } from '../../../core/services/feature-rollout';
import { canonicalJson, QC_ARCHIVE_SCHEMA } from './qc-spike-record';
import { parseQcSource, type RawQcPair } from './qc-spike-source';
import { projectQcSpike } from './qc-spike-projector';
import {
  planOutboxEvent,
  verifyOutboxEvent,
  type OutboxEvent,
  type OutboxHead,
} from './qc-spike-outbox';

export const QC_SPIKE_OUTBOX_COLLECTION = 'qc_spike_outbox';
export const QC_SPIKE_OUTBOX_HEADS_COLLECTION = 'qc_spike_outbox_heads';
export const QC_SPIKE_SYNC_COLLECTION = 'qc_spike_sync';
export const QC_SPIKE_SYNC_RUNS_COLLECTION = 'qc_spike_sync_runs';
export const QC_SPIKE_LEDGER_COLLECTION = 'qc_spike_ledger';
export const QC_SPIKE_BLOCKS_COLLECTION = 'qc_spike_blocks';

export interface QcSpikeArchiveFlags {
  capture: boolean;
  read: boolean;
  canaryUids: string[];
}

export function resolveQcSpikeArchiveFlags(config: Record<string, unknown> | null | undefined): QcSpikeArchiveFlags {
  return {
    capture: config?.['qcSpikeArchiveCapture'] === true,
    read: config?.['qcSpikeArchiveRead'] === true,
    canaryUids: normalizeFeatureCanaryUids(config?.['qcSpikeArchiveCanaryUids']),
  };
}

export function isQcSpikeCaptureEnabled(
  config: Record<string, unknown> | null | undefined,
  uid: string | null | undefined,
): boolean {
  const flags = resolveQcSpikeArchiveFlags(config);
  return isFeatureEnabledForUser(flags.capture, flags.canaryUids, uid);
}

export function isQcSpikeArchiveReadEnabled(
  config: Record<string, unknown> | null | undefined,
  uid: string | null | undefined,
): boolean {
  const flags = resolveQcSpikeArchiveFlags(config);
  return isFeatureEnabledForUser(flags.read, flags.canaryUids, uid);
}

export interface QcSpikeOutboxEnvelope {
  schemaVersion: typeof QC_ARCHIVE_SCHEMA;
  eventId: string;
  appId: string;
  requestId: string;
  mutationId: string;
  ordinal: number;
  operation: 'REPLACE' | 'DELETE';
  previousRevision: string | null;
  qcRevision: string | null;
  oldPartition: string | null;
  newPartition: string | null;
  payloadJson: string;
  payloadHash: string;
  status: 'PENDING';
  actorUid: string;
  createdAt: ReturnType<typeof serverTimestamp>;
}

export interface QcSpikeOutboxHeadDoc {
  schemaVersion: typeof QC_ARCHIVE_SCHEMA;
  appId: string;
  requestId: string;
  ordinal: number;
  revision: string | null;
  eventId: string;
  payloadHash: string;
  updatedAt: ReturnType<typeof serverTimestamp>;
}

export interface TransactionCaptureInput {
  requestId: string;
  before: RawQcPair;
  after: RawQcPair;
}

export interface StagedTransactionEvent {
  event: OutboxEvent;
  envelope: QcSpikeOutboxEnvelope;
  head: QcSpikeOutboxHeadDoc;
  alreadyCommitted: boolean;
}

function isFieldValueSentinel(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record['_methodName'] === 'string';
}

function isDeleteFieldSentinel(value: unknown): boolean {
  if (!isFieldValueSentinel(value)) return false;
  return (value as Record<string, unknown>)['_methodName'] === 'deleteField';
}

function clonePlainValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map(clonePlainValue);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj['toDate'] === 'function') {
      try {
        return (obj['toDate'] as () => Date)().toISOString();
      } catch {
        return null;
      }
    }
    if (isFieldValueSentinel(value)) return undefined;
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        const cloned = clonePlainValue(v);
        if (cloned !== undefined) out[k] = cloned;
      }
      return out;
    }
  }
  return undefined;
}

/**
 * Derive a deterministic plain post-mutation document snapshot from a prior
 * Firestore document and an update/set payload (handling deleteField() and
 * stripping FieldValue sentinels such as serverTimestamp()).
 */
export function applyDocMutation(
  before: Record<string, unknown> | null,
  patch: Record<string, unknown> | null,
  mode: 'update' | 'set' | 'merge' | 'delete',
): Record<string, unknown> | null {
  if (mode === 'delete') return null;
  if (mode === 'set') {
    if (!patch) return null;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (isDeleteFieldSentinel(v)) continue;
      const cloned = clonePlainValue(v);
      if (cloned !== undefined) out[k] = cloned;
    }
    return out;
  }
  const base = before ? (clonePlainValue(before) as Record<string, unknown>) : {};
  if (!patch) return base;
  for (const [k, v] of Object.entries(patch)) {
    if (isDeleteFieldSentinel(v)) {
      delete base[k];
      continue;
    }
    if (v === undefined) continue;
    if (mode === 'merge' && v && typeof v === 'object' && !Array.isArray(v) && !isFieldValueSentinel(v)
      && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      base[k] = applyDocMutation(base[k] as Record<string, unknown>, v as Record<string, unknown>, 'merge');
      continue;
    }
    const cloned = clonePlainValue(v);
    if (cloned !== undefined) base[k] = cloned;
  }
  return base;
}

/**
 * Build a verified RawQcPair from authoritative Firestore transaction snapshots.
 * Cached snapshots or snapshots with pending writes are treated as inconsistent/UNKNOWN.
 */
export function pairFromTransactionSnapshots(
  requestId: string,
  metaSnap: DocumentSnapshot | null,
  detailSnap: DocumentSnapshot | null,
): RawQcPair {
  const isConsistent = (snap: DocumentSnapshot | null): boolean =>
    !snap || (!snap.metadata?.fromCache && !snap.metadata?.hasPendingWrites);
  if (!isConsistent(metaSnap) || !isConsistent(detailSnap)) {
    return {
      consistent: false,
      metadata: { kind: 'UNKNOWN' },
      detail: { kind: 'UNKNOWN' },
    };
  }
  return {
    consistent: true,
    metadata: {
      kind: 'VERIFIED',
      id: requestId,
      data: metaSnap && metaSnap.exists() ? (clonePlainValue(metaSnap.data()) as Record<string, unknown>) : null,
    },
    detail: {
      kind: 'VERIFIED',
      id: requestId,
      data: detailSnap && detailSnap.exists() ? (clonePlainValue(detailSnap.data()) as Record<string, unknown>) : null,
    },
  };
}

export function pairFromVerifiedData(
  requestId: string,
  metaData: Record<string, unknown> | null,
  detailData: Record<string, unknown> | null,
): RawQcPair {
  return {
    consistent: true,
    metadata: {
      kind: 'VERIFIED',
      id: requestId,
      data: metaData ? (clonePlainValue(metaData) as Record<string, unknown>) : null,
    },
    detail: {
      kind: 'VERIFIED',
      id: requestId,
      data: detailData ? (clonePlainValue(detailData) as Record<string, unknown>) : null,
    },
  };
}

async function computeEventId(appId: string, requestId: string, mutationId: string): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson([appId, requestId, mutationId]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function quickQcRevision(appId: string, requestId: string, pair: RawQcPair, at: string): Promise<string | null> {
  const parsed = parseQcSource(requestId, pair);
  if (parsed.kind === 'MISSING') return null;
  if (parsed.kind !== 'RUN' || parsed.source.kind === 'UNKNOWN') throw new Error('OUTBOX_SOURCE_UNVERIFIED');
  const record = await projectQcSpike(appId, parsed.run, parsed.source, at);
  return record.qcRevision;
}

export function buildOutboxEnvelope(
  event: OutboxEvent,
  actorUid: string,
  createdAt: ReturnType<typeof serverTimestamp> = serverTimestamp(),
): QcSpikeOutboxEnvelope {
  const p = event.payload;
  return {
    schemaVersion: p.schemaVersion,
    eventId: p.eventId,
    appId: p.appId,
    requestId: p.requestId,
    mutationId: p.mutationId,
    ordinal: p.ordinal,
    operation: p.operation,
    previousRevision: p.previousRevision,
    qcRevision: p.qcRevision,
    oldPartition: p.oldPartition,
    newPartition: p.newPartition,
    payloadJson: canonicalJson(p),
    payloadHash: event.payloadHash,
    status: 'PENDING',
    actorUid,
    createdAt,
  };
}

export function buildOutboxHeadDocument(
  event: OutboxEvent,
  updatedAt: ReturnType<typeof serverTimestamp> = serverTimestamp(),
): QcSpikeOutboxHeadDoc {
  const p = event.payload;
  return {
    schemaVersion: p.schemaVersion,
    appId: p.appId,
    requestId: p.requestId,
    ordinal: p.ordinal,
    revision: p.qcRevision,
    eventId: p.eventId,
    payloadHash: event.payloadHash,
    updatedAt,
  };
}

export function parseHeadSnapshot(data: DocumentData | undefined): OutboxHead | null {
  if (!data || typeof data !== 'object') return null;
  const ordinal = data['ordinal'];
  const eventId = data['eventId'];
  const payloadHash = data['payloadHash'];
  const revision = data['revision'] ?? null;
  if (typeof ordinal !== 'number' || !Number.isSafeInteger(ordinal) || ordinal < 1
    || typeof eventId !== 'string' || !/^[a-f0-9]{64}$/.test(eventId)
    || typeof payloadHash !== 'string' || !/^[a-f0-9]{64}$/.test(payloadHash)
    || !(revision === null || (typeof revision === 'string' && /^[a-f0-9]{64}$/.test(revision)))) {
    throw new Error('INVALID_OUTBOX_HEAD');
  }
  return { ordinal, revision, eventId, payloadHash };
}

/**
 * Prepare QC Spike outbox events inside the READ phase of a Firestore transaction.
 *
 * - For no-op mutations (autosave with identical QC content, lock/heartbeat,
 *   Report-only changes), performs ZERO additional Firestore reads and returns
 *   an empty staged list.
 * - For real QC mutations, reads per-run head + target outbox document BEFORE
 *   any transaction writes, enforces create-only idempotency, allocates monotonic
 *   per-run ordinals, and verifies every event before returning staged writes.
 */
export async function prepareQcSpikeCaptureInTransaction(
  db: Firestore,
  tx: Transaction,
  params: {
    appId: string;
    actorUid: string;
    mutationId: string;
    capturedAt: string;
    changes: readonly TransactionCaptureInput[];
  },
): Promise<StagedTransactionEvent[]> {
  const { appId, actorUid, mutationId, capturedAt, changes } = params;
  if (!actorUid.trim()) throw new Error('INVALID_OUTBOX_ACTOR');
  const seen = new Set<string>();
  const active: TransactionCaptureInput[] = [];

  // Phase 1: Pure local QC diff check — no-op mutations cost 0 extra reads/writes.
  for (const item of changes) {
    if (seen.has(item.requestId)) throw new Error('OUTBOX_DUPLICATE_RUN');
    seen.add(item.requestId);
    const beforeRev = await quickQcRevision(appId, item.requestId, item.before, capturedAt);
    const afterRev = await quickQcRevision(appId, item.requestId, item.after, capturedAt);
    if (beforeRev !== afterRev) {
      active.push(item);
    }
  }
  if (!active.length) return [];

  // Phase 2: Read per-run head + target outbox doc inside transaction (still before any writes).
  const staged: StagedTransactionEvent[] = [];
  for (const item of active) {
    const eventId = await computeEventId(appId, item.requestId, mutationId);
    const headRef = doc(db, 'artifacts', appId, QC_SPIKE_OUTBOX_HEADS_COLLECTION, item.requestId);
    const outboxRef = doc(db, 'artifacts', appId, QC_SPIKE_OUTBOX_COLLECTION, eventId);
    const [headSnap, outboxSnap] = await Promise.all([tx.get(headRef), tx.get(outboxRef)]);
    const existingHead = headSnap.exists() ? parseHeadSnapshot(headSnap.data()) : null;
    const existingOutbox = outboxSnap.exists() ? outboxSnap.data() : null;

    const nextOrdinal = existingOutbox
      ? Number(existingOutbox['ordinal'])
      : (existingHead?.ordinal ?? 0) + 1;

    const planned = await planOutboxEvent({
      appId,
      requestId: item.requestId,
      mutationId,
      nextOrdinal,
      capturedAt,
      before: item.before,
      after: item.after,
    });
    if (!planned) continue;
    await verifyOutboxEvent(planned, appId);

    if (existingOutbox) {
      if (existingOutbox['payloadHash'] !== planned.payloadHash) {
        throw new Error('OUTBOX_ID_CONFLICT');
      }
      staged.push({
        event: planned,
        envelope: buildOutboxEnvelope(planned, actorUid),
        head: buildOutboxHeadDocument(planned),
        alreadyCommitted: true,
      });
      continue;
    }

    staged.push({
      event: planned,
      envelope: buildOutboxEnvelope(planned, actorUid),
      head: buildOutboxHeadDocument(planned),
      alreadyCommitted: false,
    });
  }

  return staged;
}

/**
 * Stage the verified outbox and per-run head writes in the WRITE phase of the
 * same Firestore transaction that commits the business source mutation.
 */
export function applyQcSpikeCaptureInTransaction(
  db: Firestore,
  tx: Transaction,
  appId: string,
  staged: readonly StagedTransactionEvent[],
): void {
  for (const item of staged) {
    if (item.alreadyCommitted) continue;
    const outboxRef = doc(db, 'artifacts', appId, QC_SPIKE_OUTBOX_COLLECTION, item.event.payload.eventId);
    const headRef = doc(db, 'artifacts', appId, QC_SPIKE_OUTBOX_HEADS_COLLECTION, item.event.payload.requestId);
    tx.set(outboxRef, item.envelope);
    tx.set(headRef, item.head);
  }
}

export function createMutationId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${Date.now()}-${hex}`;
}
