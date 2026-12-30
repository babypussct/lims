import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getSafeGoogleUrl } from './report-url.js';

export type RecordData = Record<string, unknown>;
export const MAX_CURSOR_LENGTH = 6144;
export type DateSource = 'analysisDate' | 'approvedAt' | 'timestamp';
export interface EffectiveDate { date: string; source: DateSource }
export interface ExplorerPublication {
  ownerRequestId: string;
  seriesId: string | null;
  version: number | null;
  groupLabel?: string;
  historyId: string | null;
  samples: string[];
  pdfUrl: string | null;
  publishedAt: string | null;
  stale: boolean;
  archived?: boolean;
  sourceKind: 'pdf-only' | 'published-values';
}

export interface ExplorerSamplePublication {
  rowKey: string;
  sampleCode: string;
  requestId: string;
  batchCode: string;
  sopId: string;
  sopName: string;
  analyst: string;
  effectiveDate: string | null;
  dateSource: DateSource | null;
  ownerRequestId: string;
  isMasterPublication: boolean;
  seriesId: string | null;
  groupLabel?: string;
  version: number | null;
  publishedAt: string | null;
  pdfUrl: string | null;
  stale: boolean;
  sampleCount: number;
  sourceKind: 'pdf-only' | 'published-values';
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

export function eligible(data: RecordData, status: 'completed' | 'approved' = 'completed'): boolean {
  return data['status'] === status && (data['_isDeleted'] === undefined || data['_isDeleted'] === false);
}

function resolvedStaffPermissions(profile: RecordData, rolePermissions: string[]): string[] {
  const roleId = string(profile['roleId']);
  const customPerms = strings(profile['customPermissions']);
  if (roleId) {
    // Dynamic RBAC profile: authoritative permissions come strictly from rolePermissions + customPermissions.
    // Never fall back to stale legacy profile.permissions when role is empty or deleted.
    return [...new Set([...rolePermissions, ...customPerms])];
  }
  // Legacy profile without roleId: union of customPermissions and static profile.permissions (aligned with Frontend & Rules).
  return [...new Set([...customPerms, ...strings(profile['permissions'])])];
}

export function canViewResults(profile: RecordData, rolePermissions: string[]): boolean {
  if (profile['accountAnonymizedAt'] != null || profile['disabled'] === true || profile['active'] === false || profile['isActive'] === false) return false;
  if (profile['role'] === 'manager') return true;
  if (profile['role'] !== 'staff' || profile['protectedAdmin'] === true) return false;
  return resolvedStaffPermissions(profile, rolePermissions).includes('result_view');
}

export function canViewUnfinishedBatches(profile: RecordData, rolePermissions: string[]): boolean {
  if (!canViewResults(profile, rolePermissions)) return false;
  if (profile['role'] === 'manager') return true;
  return resolvedStaffPermissions(profile, rolePermissions).includes('sop_view');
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

export function normalizeSampleCode(value: string): string {
  return value.trim().toLocaleLowerCase('vi');
}

export function hasExactSample(data: RecordData, normalizedSample: string): boolean {
  if (!normalizedSample) return false;
  return reportableSamples(data).some(sample => normalizeSampleCode(sample) === normalizedSample);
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
    completed: data['status'] === 'completed',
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

export const metadataGroups = ['samples', 'batches', 'sops', 'targets'] as const;
export type MetadataGroup = typeof metadataGroups[number];

export function matchesGroups(id: string, data: RecordData, groups: Record<MetadataGroup, string[]>): boolean {
  const batch = batchItem(id, data);
  const selectedTargetIds = strings(data['targetIds']).filter(value => value.trim());
  const selectedTargetKeys = new Set(selectedTargetIds.map(value => value.trim().toLocaleLowerCase('vi')));
  const targetSnapshot = Object.entries(object(data['targetNames']))
    .filter(([, name]) => typeof name === 'string' && name.trim());
  // The snapshot describes the SOP, so only use names of selected targets when IDs are available.
  const targets = selectedTargetIds.length
    ? [...selectedTargetIds, ...targetSnapshot.filter(([key]) => selectedTargetKeys.has(key.trim().toLocaleLowerCase('vi'))).map(([, name]) => string(name))]
    : targetSnapshot.flatMap(([key, name]) => [key, string(name)]);
  const values: Record<MetadataGroup, string[]> = {
    samples: reportableSamples(data),
    batches: [batch.batchCode],
    sops: [batch.sopId],
    targets,
  };
  return metadataGroups.every(group => !groups[group].length ||
    values[group].some(value => groups[group].includes(value.trim().toLocaleLowerCase('vi'))));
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
  const prefix = string(data['prefix']);
  const groupLabel = prefix === 'ALL' ? 'Phiếu toàn mẻ' : prefix === '_NO_PREFIX_' ? 'Mẫu không tiền tố'
    : /^[A-Z]$/.test(prefix) ? `Nhóm ${prefix}` : undefined;
  return {
    ownerRequestId: owner, seriesId: series, historyId,
    version: typeof version === 'number' && Number.isSafeInteger(version) && version > 0 ? version : null,
    ...(groupLabel ? { groupLabel } : {}),
    samples: [...new Set(rawSamples as string[])],
    pdfUrl: safePdf(data),
    publishedAt: publicationDate(data),
    stale: data['status'] === 'stale' || data['allReportStatus'] === 'stale',
    ...(data['status'] === 'archived' ? { archived: true } : {}),
    sourceKind: 'pdf-only',
  };
}

export function samplePublicationRow(
  batch: ReturnType<typeof batchItem>,
  pub: ExplorerPublication,
  normalizedSample: string,
  isMaster = false
): ExplorerSamplePublication | null {
  const matchedSample = pub.samples.find(sample => normalizeSampleCode(sample) === normalizedSample);
  if (!matchedSample) return null;
  return {
    rowKey: JSON.stringify([pub.ownerRequestId, pub.seriesId, pub.version, pub.pdfUrl]),
    sampleCode: matchedSample,
    requestId: batch.requestId,
    batchCode: batch.batchCode,
    sopId: batch.sopId,
    sopName: batch.sopName,
    analyst: batch.analyst,
    effectiveDate: batch.effectiveDate,
    dateSource: batch.dateSource,
    ownerRequestId: pub.ownerRequestId,
    isMasterPublication: isMaster || pub.ownerRequestId !== batch.requestId,
    seriesId: pub.seriesId,
    ...(pub.groupLabel ? { groupLabel: pub.groupLabel } : {}),
    version: pub.version,
    publishedAt: pub.publishedAt,
    pdfUrl: pub.pdfUrl,
    stale: pub.stale,
    sampleCount: pub.samples.length,
    sourceKind: pub.sourceKind,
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

function cursorKey(secret: string): Buffer {
  return createHash('sha256').update('lims-result-explorer-cursor\0').update(secret).digest();
}

export function encodeCursor(secret: string, binding: string, position: unknown): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', cursorKey(secret), nonce);
  cipher.setAAD(Buffer.from(binding));
  const payload = Buffer.concat([cipher.update(JSON.stringify({ position, expires: Date.now() + 15 * 60_000 }), 'utf8'), cipher.final()]);
  return 'v1.' + Buffer.concat([nonce, cipher.getAuthTag(), payload]).toString('base64url');
}

export function decodeCursor(secret: string, binding: string, cursor: string): unknown {
  if (cursor.length > MAX_CURSOR_LENGTH || !/^v1\.[A-Za-z0-9_-]+$/.test(cursor)) throw new Error('Invalid cursor');
  const encoded = cursor.slice(3);
  const packed = Buffer.from(encoded, 'base64url');
  if (packed.length <= 28 || packed.toString('base64url') !== encoded) throw new Error('Invalid cursor');
  const decipher = createDecipheriv('aes-256-gcm', cursorKey(secret), packed.subarray(0, 12));
  decipher.setAAD(Buffer.from(binding));
  decipher.setAuthTag(packed.subarray(12, 28));
  const json = Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
  const value = object(JSON.parse(json));
  if (typeof value['expires'] !== 'number' || value['expires'] <= Date.now()) throw new Error('Invalid cursor');
  return value['position'];
}
