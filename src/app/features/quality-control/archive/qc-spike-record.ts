import { eligibleRun, type BatchSpike, type HistoryRun } from '../engine/spike-history';
import { spikeColumns } from '../adapters/results-spike';
import { spikeCell } from '../adapters/spike.adapter';

export const QC_ARCHIVE_SCHEMA = 1;
export const QC_ARCHIVE_MAPPING = 'saved-spike-1';
export type InventoryStatus = 'ELIGIBLE' | 'INELIGIBLE' | 'NO_SPIKE' | 'UNSUPPORTED_SOP' | 'MISSING_DETAIL' | 'ERROR' | 'DELETED';
export type RawScalar = string | number | boolean | null;
export type ArchiveRun = Omit<HistoryRun, 'inputs' | 'childRequestIds'> & {
  inputs: { batchCode: string; loai_mau: RawScalar };
  childRequestIds?: string[];
};

export interface QcSpikeContent {
  appId: string;
  schemaVersion: typeof QC_ARCHIVE_SCHEMA;
  mappingVersion: typeof QC_ARCHIVE_MAPPING;
  run: ArchiveRun;
  inventory: InventoryStatus;
  reason: string | null;
  sourceAvailability: 'PRESENT' | 'MISSING' | 'UNKNOWN';
  rawQc: Record<string, RawScalar>;
  rawPage: Record<string, RawScalar>;
  snapshot: Omit<BatchSpike, 'revision'> | null;
}

export interface QcSpikeRecord extends QcSpikeContent {
  sourceRevision: string | null;
  capturedAt: string;
  qcRevision: string;
}

/** Only JSON values are accepted. Undefined object members are omitted; array holes are rejected. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + Array.from(value, canonicalJson).join(',') + ']';
  }
  if (value && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    const obj = value as Record<string, unknown>;
    return '{' + Object.keys(obj).filter(k => obj[k] !== undefined).sort()
      .map(k => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
  }
  throw new Error('INVALID_CANONICAL_VALUE');
}

export async function qcHash(content: QcSpikeContent): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(content));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export function stableRunKey(record: Pick<QcSpikeRecord, 'appId' | 'run'>): string {
  return JSON.stringify([record.appId, record.run.id]);
}

export function archivedSnapshot(record: QcSpikeRecord): BatchSpike | null {
  return record.snapshot ? { ...record.snapshot, revision: record.sourceRevision ?? '' } : null;
}

export function validSourceRevision(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}

export function rawScalar(value: unknown): value is RawScalar {
  return value === null || typeof value === 'string' || typeof value === 'boolean'
    || (typeof value === 'number' && Number.isFinite(value));
}

const inventoryValues = new Set(['ELIGIBLE', 'INELIGIBLE', 'NO_SPIKE', 'UNSUPPORTED_SOP', 'MISSING_DETAIL', 'ERROR', 'DELETED']);
const reasons = new Set(['MISSING', 'CENSORED', 'NON_NUMERIC', 'CONFLICTING_LEGACY_VALUE']);
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function only(value: Record<string, unknown>, allowed: string): boolean {
  const keys = new Set(allowed.split(' '));
  return Object.keys(value).every(k => keys.has(k));
}
function optional(value: unknown, check: (v: unknown) => boolean): boolean {
  return value === undefined || check(value);
}
const string = (value: unknown): value is string => typeof value === 'string';
const id = (value: unknown): value is string => string(value) && !!value.trim() && !value.includes('/');
const rawMap = (value: unknown): boolean => object(value) && Object.values(value).every(rawScalar);

/** Structural and content-integrity checks, not proof of source authenticity or authorization. */
export async function verifyQcRecord(value: unknown, expectedAppId: string): Promise<QcSpikeRecord> {
  const fail = (): never => { throw new Error('INVALID_QC_RECORD'); };
  if (!object(value) || !only(value, 'appId schemaVersion mappingVersion run inventory reason sourceAvailability rawQc rawPage snapshot sourceRevision capturedAt qcRevision')) return fail();
  const run = value['run'];
  if (value['appId'] !== expectedAppId || !id(value['appId']) || value['schemaVersion'] !== QC_ARCHIVE_SCHEMA
    || value['mappingVersion'] !== QC_ARCHIVE_MAPPING || !string(value['inventory']) || !inventoryValues.has(value['inventory'])
    || !(value['reason'] === null || string(value['reason']))
    || !string(value['sourceAvailability']) || !['PRESENT', 'MISSING', 'UNKNOWN'].includes(value['sourceAvailability'])
    || !rawMap(value['rawQc']) || !rawMap(value['rawPage'])
    || !(value['sourceRevision'] === null || validSourceRevision(value['sourceRevision']))
    || !validSourceRevision(value['capturedAt']) || !string(value['qcRevision']) || !/^[a-f0-9]{64}$/.test(value['qcRevision'])
    || !object(run) || !only(run, 'id sopId sopName sopVersion status analysisDate _isDeleted parentMasterId isVirtualMaster childRequestIds inputs')
    || !id(run['id']) || !string(run['sopId']) || !string(run['sopName'])
    || !string(run['status']) || !['pending', 'approved', 'rejected', 'draft', 'completed'].includes(run['status'])
    || !optional(run['analysisDate'], string) || !optional(run['parentMasterId'], string)
    || !optional(run['sopVersion'], v => typeof v === 'number' && Number.isFinite(v))
    || !optional(run['_isDeleted'], v => typeof v === 'boolean') || !optional(run['isVirtualMaster'], v => typeof v === 'boolean')
    || !optional(run['childRequestIds'], v => Array.isArray(v) && v.every(id))
    || !object(run['inputs']) || !only(run['inputs'], 'batchCode loai_mau') || !string(run['inputs']['batchCode']) || !rawScalar(run['inputs']['loai_mau'])) return fail();
  const snapshot = value['snapshot'];
  if (snapshot !== null) {
    if (!object(snapshot) || !only(snapshot, 'status cells key form name context matrixVariant')
      || !string(snapshot['status']) || !['draft', 'completed'].includes(snapshot['status']) || !string(snapshot['key'])
      || !string(snapshot['form']) || !['standard', 'formRutGon'].includes(snapshot['form']) || !string(snapshot['name']) || !string(snapshot['matrixVariant'])
      || !Array.isArray(snapshot['context']) || snapshot['context'].length !== 3 || !snapshot['context'].every(string)
      || !Array.isArray(snapshot['cells'])) return fail();
    const seen = new Set<string>();
    for (const cell of snapshot['cells']) {
      if (!object(cell) || !only(cell, 'id value reason sourceColumn') || !string(cell['id']) || seen.has(cell['id'])
        || !string(cell['sourceColumn']) || !(cell['value'] === null || (typeof cell['value'] === 'number' && Number.isFinite(cell['value'])))
        || (cell['value'] === null ? !string(cell['reason']) || !reasons.has(cell['reason']) : cell['reason'] !== undefined)) return fail();
      seen.add(cell['id']);
    }
    if (value['inventory'] === 'ELIGIBLE' && (snapshot['status'] !== 'completed' || !snapshot['cells'].length)) return fail();
  } else if (value['inventory'] === 'ELIGIBLE') return fail();
  const record = value as unknown as QcSpikeRecord;
  if (record.inventory === 'ELIGIBLE' && (!eligibleRun(record.run) || record.sourceAvailability !== 'PRESENT')) return fail();
  if (record.snapshot) {
    const mapped = record.snapshot;
    const context = ['qcMatrixId', 'spikeLevel', 'spikeUnit'];
    const pageKeys = ['printFormType', 'spikeName', 'loai_mau', ...context];
    let columns: Record<string, string>;
    try { columns = spikeColumns(mapped.key, mapped.form === 'formRutGon'); }
    catch { return fail(); }
    const qcKeys = new Set([...Object.keys(columns), ...Object.values(columns), ...context]);
    if (Object.keys(record.rawQc).some(k => !qcKeys.has(k)) || Object.keys(record.rawPage).some(k => !pageKeys.includes(k))) return fail();
    const cells = Object.entries(columns)
      .filter(([id, column]) => Object.hasOwn(record.rawQc, column) || Object.hasOwn(record.rawQc, id))
      .map(([id, column]) => ({ id, ...spikeCell(record.rawQc, column, id) }));
    if (canonicalJson(cells) !== canonicalJson(mapped.cells)
      || canonicalJson(context.map(k => String(record.rawQc[k] ?? record.rawPage[k] ?? '').trim())) !== canonicalJson(mapped.context)
      || mapped.name !== String(record.rawPage['spikeName'] ?? '').trim()
      || mapped.form !== (record.rawPage['printFormType'] === 'formRutGon' ? 'formRutGon' : 'standard')
      || mapped.matrixVariant !== (mapped.key === 'chloroform-gcms' ? String(record.rawPage['loai_mau'] || '') : '')) return fail();
  } else if (Object.keys(record.rawQc).length || Object.keys(record.rawPage).length) return fail();
  const { sourceRevision: _source, capturedAt: _captured, qcRevision, ...content } = record;
  if (new TextEncoder().encode(canonicalJson(record)).byteLength > 512 * 1024) throw new Error('QC_RECORD_TOO_LARGE');
  if (await qcHash(content) !== qcRevision) throw new Error('QC_RECORD_HASH_MISMATCH');
  return record;
}
