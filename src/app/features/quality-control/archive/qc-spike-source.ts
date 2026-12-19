import type { AnalysisResultDraft } from '../../../core/models/analysis-result.model';
import type { HistoryRun } from '../engine/spike-history';
import type { QcSpikeSource } from './qc-spike-projector';
import { validSourceRevision } from './qc-spike-record';

/** Adapter contract: VERIFIED requires a successful authoritative read from one
 * consistent snapshot/transaction. Cached, pending or failed reads are UNKNOWN.
 * A transport adapter must establish this evidence; this parser cannot do so. */
export type RawQcDocument =
  | { kind: 'VERIFIED'; id: string; data: unknown | null }
  | { kind: 'UNKNOWN' };
export interface RawQcPair { consistent: boolean; metadata: RawQcDocument; detail: RawQcDocument }
export type ParsedQcSource =
  | { kind: 'RUN'; run: HistoryRun; source: QcSpikeSource; diagnostic: string | null }
  | { kind: 'MISSING' | 'UNKNOWN'; diagnostic: string };

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object'
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const str = (v: unknown): v is string => typeof v === 'string';
const statuses = ['pending', 'approved', 'rejected', 'draft', 'completed'];
const optional = (v: unknown, check: (value: unknown) => boolean) => v == null || check(v);
const identifier = (v: unknown): v is string => str(v) && !!v.trim() && !v.includes('/');

/** Legacy embedded data has the same precedence as getDraft. Never fabricate
 * timestamps, fall back to a different detail on malformed legacy data, or
 * turn an unknown read into absence. Missing metadata needs separate inventory. */
export function parseQcSource(id: string, pair: RawQcPair): ParsedQcSource {
  const unknown = (diagnostic: string): ParsedQcSource => ({ kind: 'UNKNOWN', diagnostic });
  if (!identifier(id)) return unknown('INVALID_RUN_ID');
  const { metadata, detail } = pair;
  if (!pair.consistent || metadata.kind !== 'VERIFIED' || detail.kind !== 'VERIFIED')
    return unknown('SOURCE_READ_UNVERIFIED');
  if (metadata.id !== id || detail.id !== id) return unknown('SOURCE_ID_MISMATCH');
  const m = metadata.data;
  if (m === null) return detail.data === null
    ? { kind: 'MISSING', diagnostic: 'REQUEST_NOT_FOUND' } : unknown('ORPHAN_DETAIL');
  if (!obj(m)) return unknown('MALFORMED_REQUEST');
  const status = m['status'] === 'REJECTED' && m['_isDeleted'] === true ? 'rejected' : m['status'];
  if (!identifier(m['sopId']) || !str(m['sopName'])
    || !str(status) || !statuses.includes(status)
    || !optional(m['analysisDate'], str) || !optional(m['parentMasterId'], identifier)
    || !optional(m['sopVersion'], v => typeof v === 'number' && Number.isFinite(v))
    || !optional(m['_isDeleted'], v => typeof v === 'boolean')
    || !optional(m['isVirtualMaster'], v => typeof v === 'boolean')
    || !optional(m['childRequestIds'], v => Array.isArray(v) && v.every(identifier))
    || !optional(m['inputs'], obj)) return unknown('MALFORMED_REQUEST');
  const inputs = m['inputs'] as Record<string, unknown> | null | undefined;
  const run: HistoryRun = {
    id, sopId: m['sopId'], sopName: m['sopName'], status: status as HistoryRun['status'],
    analysisDate: (m['analysisDate'] ?? undefined) as HistoryRun['analysisDate'],
    sopVersion: (m['sopVersion'] ?? undefined) as HistoryRun['sopVersion'],
    parentMasterId: (m['parentMasterId'] ?? undefined) as HistoryRun['parentMasterId'],
    childRequestIds: (m['childRequestIds'] ?? undefined) as HistoryRun['childRequestIds'],
    _isDeleted: m['_isDeleted'] === true, isVirtualMaster: m['isVirtualMaster'] === true,
    inputs: { batchCode: inputs?.['batchCode'], loai_mau: inputs?.['loai_mau'] },
  };
  const result = (source: QcSpikeSource, diagnostic: string | null): ParsedQcSource =>
    ({ kind: 'RUN', run, source, diagnostic });
  const embedded = m['analysisResult'];
  const legacy = !!embedded;
  const data = legacy ? embedded : detail.data;
  if (data === null) return result({ kind: 'MISSING' }, 'DETAIL_NOT_FOUND');
  if (!obj(data)) return result({ kind: 'UNKNOWN', reason: 'MALFORMED_DETAIL' }, 'MALFORMED_DETAIL');
  if (legacy && (data['id'] !== id || data['requestId'] !== id || data['sopId'] !== run.sopId))
    return result({ kind: 'UNKNOWN', reason: 'EMBEDDED_ID_MISMATCH' }, 'EMBEDDED_ID_MISMATCH');
  // Modern split writers include requestId and sopId. Allow older split docs
  // without these fields, but never ignore contradictory explicit identities.
  if (!legacy && ((Object.hasOwn(data, 'requestId') && data['requestId'] !== id)
    || (Object.hasOwn(data, 'sopId') && data['sopId'] !== run.sopId)))
    return result({ kind: 'UNKNOWN', reason: 'SPLIT_ID_MISMATCH' }, 'SPLIT_ID_MISMATCH');
  // Older split writers omitted page1Data when page 1 had no fields, which
  // ResultService.getDraft() defaults to {}. Still reject malformed/non-object
  // page1Data, absent resultData, or incomplete legacy embedded records.
  const page1Data = !legacy && data['page1Data'] === undefined ? {} : data['page1Data'];
  if (!obj(page1Data) || !obj(data['resultData']) || (legacy && !str(data['sopName'])))
    return result({ kind: 'UNKNOWN', reason: 'MALFORMED_DETAIL' }, 'MALFORMED_DETAIL');
  // Preserve the exact legacy string when valid so existing baseline keys remain stable.
  // Timestamp objects and absent/invalid revisions require an explicit migration decision.
  const revision = validSourceRevision(data['updatedAt']) ? data['updatedAt'] : null;
  const draft: AnalysisResultDraft = {
    id, requestId: id, sopId: run.sopId,
    sopName: legacy && str(data['sopName']) ? data['sopName'] : run.sopName,
    // The legacy adapter exposes request statuses beyond the draft interface.
    // The projector classifies these without producing a completed snapshot.
    status: run.status as AnalysisResultDraft['status'],
    page1Data: page1Data as AnalysisResultDraft['page1Data'],
    resultData: data['resultData'] as AnalysisResultDraft['resultData'],
    updatedAt: revision, updatedBy: '',
  };
  return result({ kind: 'PRESENT', draft, verifiedSourceRevision: revision },
    revision ? null : 'MISSING_SOURCE_REVISION');
}
