import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { getSafeGoogleUrl } from '../../src/app/shared/utils/report-url.js';

export type RecordData = Record<string, unknown>;
export type DateSource = 'analysisDate' | 'approvedAt' | 'timestamp';
export interface EffectiveDate { date: string; source: DateSource }
export interface ExplorerPublication {
  ownerRequestId: string;
  seriesId: string | null;
  version: number | null;
  historyId: string | null;
  samples: string[];
  pdfUrl: string | null;
  publishedAt: string | null;
  stale: boolean;
  sourceKind: 'pdf-only';
}

export function object(value: unknown): RecordData {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordData : {};
}

export function string(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function validId(value: string): boolean {
  return !!value && value.length <= 256 && value !== '.' && value !== '..' && !/[\/\\\u0000-\u001f]/.test(value);
}

export function eligible(data: RecordData): boolean {
  return data['status'] === 'completed' && (data['_isDeleted'] === undefined || data['_isDeleted'] === false);
}

export function canViewResults(profile: RecordData, rolePermissions: string[]): boolean {
  if (profile['disabled'] === true || profile['active'] === false || profile['isActive'] === false) return false;
  if (profile['role'] === 'manager') return true;
  if (profile['role'] !== 'staff' || profile['protectedAdmin'] === true) return false;
  const combined = [...rolePermissions, ...strings(profile['customPermissions'])];
  return (combined.length ? combined : strings(profile['permissions'])).includes('result_view');
}

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    const date = value.toDate();
    return date instanceof Date && Number.isFinite(date.getTime()) ? date : null;
  }
  return null;
}

export function effectiveDate(data: RecordData): EffectiveDate | null {
  const analysis = string(data['analysisDate']);
  if (validDate(analysis)) return { date: analysis, source: 'analysisDate' };
  for (const source of ['approvedAt', 'timestamp'] as const) {
    const date = asDate(data[source]);
    if (date) return { date: new Date(date.getTime() + 7 * 3600_000).toISOString().slice(0, 10), source };
  }
  return null;
}

export function reportableSamples(data: RecordData): string[] {
  return [...new Set(strings(data['sampleList']).filter(s => s.length > 0 && !s.startsWith('QC_')))];
}

export function masterMembers(id: string, data: RecordData, maxChildren: number): string[] | null {
  const raw = data['childRequestIds'];
  if (data['isVirtualMaster'] !== true || data['parentMasterId'] || !Array.isArray(raw) ||
      !raw.length || raw.length > maxChildren || raw.some(child => typeof child !== 'string' || !validId(child) || child === id) ||
      new Set(raw).size !== raw.length) return null;
  return raw as string[];
}

export function verifiedMasterScope(id: string, data: RecordData, members: readonly string[],
  children: ReadonlyMap<string, RecordData>): Set<string> | null {
  const union = new Set<string>();
  for (const member of members) {
    const child = children.get(member);
    if (!child || !eligible(child) || child['parentMasterId'] !== id || child['isVirtualMaster'] === true ||
        (child['childRequestIds'] !== undefined && (!Array.isArray(child['childRequestIds']) || child['childRequestIds'].length))) return null;
    for (const sample of reportableSamples(child)) union.add(sample);
  }
  const scope = reportableSamples(data);
  return scope.every(sample => union.has(sample)) ? new Set(scope) : null;
}

export function batchItem(id: string, data: RecordData) {
  const date = effectiveDate(data);
  return {
    requestId: id,
    batchCode: string(object(data['inputs'])['batchCode']) || id,
    sopId: string(data['sopId']),
    sopName: string(data['sopName']),
    analyst: string(data['user']),
    effectiveDate: date?.date ?? null,
    dateSource: date?.source ?? null,
    sampleCount: reportableSamples(data).length,
  };
}

export function matchesMetadata(id: string, data: RecordData, search: string): boolean {
  if (!search) return true;
  const item = batchItem(id, data);
  return [item.batchCode, item.sopId, item.sopName, item.analyst, ...reportableSamples(data),
    ...strings(data['targetIds']), ...Object.values(object(data['targetNames'])).map(string)]
    .some(value => value.toLocaleLowerCase('vi').includes(search));
}

function safePdf(data: RecordData): string | null {
  const view = getSafeGoogleUrl(string(data['pdfViewUrl']), 'pdf');
  const download = getSafeGoogleUrl(string(data['pdfUrl']), 'pdf');
  return view && download && view !== download ? null : view || download || null;
}

function publicationDate(data: RecordData): string | null {
  const raw = data['publishedAt'] ?? data['pdfCreatedAt'];
  const date = asDate(raw);
  if (date) return date.toISOString();
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(raw) && Number.isFinite(Date.parse(raw))) return raw;
  return null;
}

/** The PDF can cover only explicitly recorded samples in the allowed scope. */
export function publication(owner: string, series: string | null, historyId: string | null,
  data: RecordData, allowed: ReadonlySet<string>): ExplorerPublication | null {
  const rawSamples = data['includedSamples'];
  if (!Array.isArray(rawSamples) || !rawSamples.length || rawSamples.some(s => typeof s !== 'string' || !allowed.has(s))) return null;
  const version = data['version'];
  return {
    ownerRequestId: owner, seriesId: series, historyId,
    version: typeof version === 'number' && Number.isSafeInteger(version) && version > 0 ? version : null,
    samples: [...new Set(rawSamples as string[])],
    pdfUrl: safePdf(data),
    publishedAt: publicationDate(data),
    stale: data['status'] === 'stale' || data['allReportStatus'] === 'stale',
    sourceKind: 'pdf-only',
  };
}

/** Current metadata and history must identify the same immutable publication. */
export function samePublication(current: ExplorerPublication, historical: ExplorerPublication): boolean {
  return current.ownerRequestId === historical.ownerRequestId && current.seriesId !== null &&
    current.seriesId === historical.seriesId && current.version !== null && current.version === historical.version &&
    current.pdfUrl !== null && current.pdfUrl === historical.pdfUrl && current.stale === historical.stale &&
    current.samples.length === historical.samples.length && current.samples.every(sample => historical.samples.includes(sample)) &&
    (!current.publishedAt || !historical.publishedAt || Date.parse(current.publishedAt) === Date.parse(historical.publishedAt));
}

export function cursorBinding(uid: string, namespace: string, input: unknown): string {
  return createHash('sha256').update(JSON.stringify([uid, namespace, input])).digest('hex');
}

export function encodeCursor(secret: string, binding: string, position: unknown): string {
  const payload = Buffer.from(JSON.stringify({ binding, position, expires: Date.now() + 15 * 60_000 })).toString('base64url');
  return payload + '.' + createHmac('sha256', secret).update(payload).digest('base64url');
}

export function decodeCursor(secret: string, binding: string, cursor: string): unknown {
  if (cursor.length > 2048) throw new Error('Invalid cursor');
  const [payload, signature, extra] = cursor.split('.');
  if (!payload || !signature || extra !== undefined) throw new Error('Invalid cursor');
  const expected = createHmac('sha256', secret).update(payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error('Invalid cursor');
  const value = object(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
  if (value['binding'] !== binding || typeof value['expires'] !== 'number' || value['expires'] <= Date.now()) throw new Error('Invalid cursor');
  return value['position'];
}
