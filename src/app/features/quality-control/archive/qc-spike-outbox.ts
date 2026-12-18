import { canonicalJson, QC_ARCHIVE_SCHEMA, verifyQcRecord, validSourceRevision,
  type QcSpikeRecord } from './qc-spike-record';
import { parseQcSource, type RawQcPair } from './qc-spike-source';
import { projectQcSpike } from './qc-spike-projector';
import { isQcAnalysisDate } from '../models/qc.models';

// Prototype only. The adapter must derive before/after from the business
// transaction and allocate a per-run ordinal atomically with the source writes.
// Server timestamp and delivery state are stored outside the immutable payload.
export const MAX_OUTBOX_PAYLOAD_BYTES = 500 * 1024;
const hashPattern = /^[a-f0-9]{64}$/;
const identifier = (s: unknown): s is string => typeof s === 'string'
  && !!s.trim() && !s.includes('/') && s.length <= 200;
const ordinal = (v: unknown): v is number => typeof v === 'number'
  && Number.isSafeInteger(v) && v > 0;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object'
  && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const hasKeys = (v: Record<string, unknown>, keys: string) =>
  Object.keys(v).length === keys.split(' ').length && Object.keys(v).every(k => keys.split(' ').includes(k));

export interface OutboxPayload {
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
  // DELETE retains the last observed QC record for recovery; REPLACE contains
  // the whole new record, including an empty/INELIGIBLE inventory when needed.
  record: QcSpikeRecord;
}
export interface OutboxEvent { payload: OutboxPayload; payloadHash: string }

async function sha(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(value)));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
const eventIdFor = (appId: string, requestId: string, mutationId: string) =>
  sha([appId, requestId, mutationId]);
const partition = (r: QcSpikeRecord | null): string | null => {
  if (!r) return null;
  const date = r.run.analysisDate;
  return date && isQcAnalysisDate(date) ? date.slice(0, 7) : 'undated';
};
const validPartition = (v: unknown) => v === null || (typeof v === 'string'
  && /^(?:undated|\d{4}-(?:0[1-9]|1[0-2]))$/.test(v));

export interface CaptureChange {
  appId: string;
  requestId: string;
  mutationId: string;
  nextOrdinal: number;
  capturedAt: string; // fixed for this logical attempt; never used as a cursor
  before: RawQcPair;
  after: RawQcPair;
}

async function projected(appId: string, requestId: string, pair: RawQcPair, at: string): Promise<QcSpikeRecord | null> {
  const parsed = parseQcSource(requestId, pair);
  if (parsed.kind === 'MISSING') return null;
  if (parsed.kind !== 'RUN' || parsed.source.kind === 'UNKNOWN') throw new Error('OUTBOX_SOURCE_UNVERIFIED');
  const record = await projectQcSpike(appId, parsed.run, parsed.source, at);
  return verifyQcRecord(record, appId);
}

/** No new network reads. Unknown/orphan state requires explicit reconciliation;
 * do not silently emit a hard-delete event or treat an unknown read as empty. */
export async function planOutboxEvent(change: CaptureChange): Promise<OutboxEvent | null> {
  const { appId, requestId, mutationId, nextOrdinal, capturedAt } = change;
  if (![appId, requestId, mutationId].every(identifier) || !ordinal(nextOrdinal)
    || !validSourceRevision(capturedAt)) throw new Error('INVALID_OUTBOX_IDENTITY');
  const before = await projected(appId, requestId, change.before, capturedAt);
  const after = await projected(appId, requestId, change.after, capturedAt);
  if (before?.qcRevision === after?.qcRevision) return null;
  const record = after ?? before;
  if (!record) return null;
  const payload: OutboxPayload = {
    schemaVersion: QC_ARCHIVE_SCHEMA, eventId: await eventIdFor(appId, requestId, mutationId),
    appId, requestId, mutationId, ordinal: nextOrdinal, operation: after ? 'REPLACE' : 'DELETE',
    previousRevision: before?.qcRevision ?? null, qcRevision: after?.qcRevision ?? null,
    oldPartition: partition(before), newPartition: partition(after), record,
  };
  // Strip undefined members before passing to a storage adapter, so SDKs
  // need not enable ignoreUndefinedProperties.
  const clean = JSON.parse(canonicalJson(payload)) as OutboxPayload;
  const event = { payload: clean, payloadHash: await sha(clean) };
  return verifyOutboxEvent(event, appId);
}

/** Verify structure and content integrity. This does not authenticate a client
 * or prove that the payload matches Firestore; the server must verify source. */
export async function verifyOutboxEvent(value: unknown, expectedAppId: string): Promise<OutboxEvent> {
  const fail = (): never => { throw new Error('INVALID_OUTBOX_EVENT'); };
  if (!object(value) || !hasKeys(value, 'payload payloadHash') || typeof value['payloadHash'] !== 'string'
    || !hashPattern.test(value['payloadHash']) || !object(value['payload'])) return fail();
  const p = value['payload'];
  if (!hasKeys(p, 'schemaVersion eventId appId requestId mutationId ordinal operation previousRevision qcRevision oldPartition newPartition record')
    || p['schemaVersion'] !== QC_ARCHIVE_SCHEMA || p['appId'] !== expectedAppId
    || !identifier(p['appId']) || !identifier(p['requestId']) || !identifier(p['mutationId'])
    || !ordinal(p['ordinal']) || !validPartition(p['oldPartition']) || !validPartition(p['newPartition'])
    || ![p['previousRevision'], p['qcRevision']].every(v => v === null || typeof v === 'string' && hashPattern.test(v))
    || p['previousRevision'] === p['qcRevision']
    || (p['previousRevision'] === null) !== (p['oldPartition'] === null)
    || p['eventId'] !== await eventIdFor(p['appId'], p['requestId'], p['mutationId'])) return fail();
  if (new TextEncoder().encode(canonicalJson(value)).byteLength > MAX_OUTBOX_PAYLOAD_BYTES)
    throw new Error('OUTBOX_PAYLOAD_TOO_LARGE');
  const record = await verifyQcRecord(p['record'], expectedAppId);
  if (record.run.id !== p['requestId']) return fail();
  if (p['operation'] === 'REPLACE') {
    if (p['qcRevision'] !== record.qcRevision || p['newPartition'] !== partition(record)) return fail();
  } else if (p['operation'] === 'DELETE') {
    if (p['previousRevision'] !== record.qcRevision || p['oldPartition'] !== partition(record)
      || p['qcRevision'] !== null || p['newPartition'] !== null) return fail();
  } else return fail();
  if (await sha(p) !== value['payloadHash']) throw new Error('OUTBOX_HASH_MISMATCH');
  return value as unknown as OutboxEvent;
}

export interface OutboxHead {
  ordinal: number;
  revision: string | null;
  eventId: string;
  payloadHash: string;
}

/** Per-run delivery decision; the worker persists the head and durable event
 * ledger with the publication checkpoint. Older unknown events need historical
 * reconciliation before acknowledgement. A newer event cannot skip a gap. */
export function outboxDelivery(head: OutboxHead | null, event: OutboxEvent):
  'APPLY' | 'DUPLICATE' | 'STALE' | 'GAP' | 'CONFLICT' {
  const p = event.payload;
  if (head && p.ordinal === head.ordinal)
    return p.eventId === head.eventId && event.payloadHash === head.payloadHash ? 'DUPLICATE' : 'CONFLICT';
  if (head && p.ordinal < head.ordinal) return 'STALE';
  if (p.ordinal !== (head?.ordinal ?? 0) + 1) return 'GAP';
  if (p.previousRevision !== (head?.revision ?? null)) return 'CONFLICT';
  return 'APPLY';
}

/** Adapter boundary. stageCreate must be create-only, or verify an existing
 * identical event inside the same transaction. The caller must abort the
 * business transaction on failure and must not advance an ordinal for no-op. */
export interface OutboxTransaction {
  stageCreate(event: OutboxEvent): void;
}
export async function stageOutboxChanges(tx: OutboxTransaction, changes: readonly CaptureChange[]): Promise<OutboxEvent[]> {
  const events: OutboxEvent[] = [];
  const keys = new Set<string>();
  for (const change of changes) {
    const key = canonicalJson([change.appId, change.requestId]);
    if (keys.has(key)) throw new Error('OUTBOX_DUPLICATE_RUN');
    keys.add(key);
    const event = await planOutboxEvent(change);
    if (event) events.push(event);
  }
  for (const event of events) tx.stageCreate(event);
  return events;
}
