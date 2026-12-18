import { groupHistory } from '../engine/spike-history';
import { archivedSnapshot, verifyQcRecord, type QcSpikeRecord } from './qc-spike-record';

export interface ArchiveScope {
  appId: string;
  uid: string;
  permissionScope: string;
}

export interface ArchiveGeneration {
  generation: number;
  manifestHash: string;
  complete: boolean;
  count: number;
  records: readonly QcSpikeRecord[];
}

export interface ArchiveFilter {
  start?: string;
  end?: string;
  sopId?: string;
}

export function scopeKey(scope: ArchiveScope): string {
  if (![scope.appId, scope.uid, scope.permissionScope].every(v => typeof v === 'string' && !!v.trim()))
    throw new Error('INVALID_ARCHIVE_SCOPE');
  return JSON.stringify([scope.appId, scope.uid, scope.permissionScope]);
}

/** A complete generation is supplied only by a verified manifest reader.
 * This checks records and counts; it does not authenticate the manifest itself. */
export async function verifyGeneration(scope: ArchiveScope, generation: ArchiveGeneration): Promise<ArchiveGeneration> {
  scopeKey(scope);
  if (!Number.isSafeInteger(generation.generation) || generation.generation < 1
    || !/^[a-f0-9]{64}$/.test(generation.manifestHash) || typeof generation.complete !== 'boolean'
    || !Array.isArray(generation.records) || generation.count !== generation.records.length)
    throw new Error('INVALID_ARCHIVE_GENERATION');
  const records: QcSpikeRecord[] = [];
  const ids = new Set<string>();
  for (const input of generation.records) {
    const record = await verifyQcRecord(input, scope.appId);
    if (ids.has(record.run.id)) throw new Error('DUPLICATE_ARCHIVE_RUN');
    ids.add(record.run.id);
    records.push(record);
  }
  return { ...generation, records };
}

/** All filters and grouping are local. Missing source identity blocks baseline readiness. */
export function queryArchive(generation: ArchiveGeneration, filter: ArchiveFilter = {}) {
  if (filter.start && filter.end && filter.start > filter.end) throw new Error('INVALID_ARCHIVE_RANGE');
  const records = generation.records.filter(({ run }) =>
    (!filter.start || (!!run.analysisDate && run.analysisDate >= filter.start))
    && (!filter.end || (!!run.analysisDate && run.analysisDate <= filter.end))
    && (!filter.sopId || run.sopId === filter.sopId));
  const eligible = records.filter(record => record.inventory === 'ELIGIBLE');
  const snapshots = new Map(eligible.flatMap(record => {
    const snapshot = archivedSnapshot(record);
    return snapshot ? [[record.run.id, snapshot] as const] : [];
  }));
  const unresolved = generation.records.some(record =>
    ['ERROR', 'MISSING_DETAIL', 'UNSUPPORTED_SOP'].includes(record.inventory));
  return {
    records,
    groups: groupHistory(eligible.map(record => record.run), snapshots),
    complete: generation.complete && !unresolved,
    baselineReady: generation.complete && !unresolved && eligible.every(record => !!record.sourceRevision),
  };
}

/** The integration layer must confirm the authenticated session and permission scope
 * before constructing an access object. The guard is rechecked across async boundaries. */
export interface ArchiveAccess {
  scope: ArchiveScope;
  isCurrent(): boolean;
}

export function requireCurrent(access: ArchiveAccess): string {
  if (!access.isCurrent()) throw new Error('ARCHIVE_ACCESS_CHANGED');
  return scopeKey(access.scope);
}
