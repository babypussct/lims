import {
  Timestamp, collection, getCountFromServer, getDocsFromServer, orderBy, query, where, type Firestore, type Query,
} from 'firebase/firestore';
import type { ReadSnapshotService, SnapshotDataset } from '../../../core/services/read-snapshot.service';
import { readStandardPages } from './standard-pages';

/** A stored document, before anything is merged into its fields. */
export interface StoredRow { id: string; data: Record<string, any> }

export interface StandardRowSource {
  db: Firestore;
  /** `artifacts/{appId}` */
  base: string;
  snapshots?: Pick<ReadSnapshotService, 'load'> | null;
  record?: (path: string, reads: number) => void;
}

export interface StandardRows {
  rows: StoredRow[];
  /** False when every row was read from Firestore just now. */
  fromCopy: boolean;
}

const DATASETS = {
  reference_standards: 'standards',
  standard_requests: 'standard_requests',
  standard_usages: 'standard_usages',
  standard_code_registry: 'standard_code_registry',
} as const satisfies Record<string, SnapshotDataset>;
export type CopiedStandardCollection = keyof typeof DATASETS;

/** Re-read a little before the snapshot cursor so late commits are not missed. */
const OVERLAP_MS = 5 * 60_000;

/** The order Firestore returns when it walks a collection by document ID. */
const byId = (a: StoredRow, b: StoredRow) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * Every document of a standards collection: the Drive copy plus everything
 * changed since, accepted only when Firestore confirms the number of rows.
 * Otherwise, or with `fresh`, the collection is read in full.
 */
export async function readStandardRows(
  source: StandardRowSource, name: CopiedStandardCollection, fresh = false,
): Promise<StandardRows> {
  const path = `${source.base}/${name}`;
  const target = collection(source.db, path);
  const snapshot = fresh ? null : await source.snapshots?.load(DATASETS[name]) ?? null;
  if (snapshot) {
    try {
      const changed = await getDocsFromServer(query(target,
        where('lastUpdated', '>', Timestamp.fromMillis(snapshot.cursorMillis - OVERLAP_MS)), orderBy('lastUpdated', 'asc')));
      source.record?.(path, changed.size);
      const rows = new Map(snapshot.rows.map(row => [row.id, row]));
      changed.forEach(row => rows.set(row.id, { id: row.id, data: row.data() }));
      const expected = (await getCountFromServer(target)).data().count;
      source.record?.(path, Math.max(1, Math.ceil(expected / 1000)));
      if (expected === rows.size) return { rows: [...rows.values()].sort(byId), fromCopy: true };
      console.warn(`[StandardRows] ${name}: bản chụp có ${rows.size} dòng, Firestore có ${expected}; đọc lại đầy đủ.`);
    } catch (error) {
      console.warn(`[StandardRows] ${name}: không dùng được bản chụp.`, error instanceof Error ? error.message : error);
    }
  }
  const pages = await readStandardPages(target);
  source.record?.(path, pages.size);
  return { rows: pages.docs.map(row => ({ id: row.id, data: row.data() })), fromCopy: false };
}

/**
 * Usage logs kept under each standard, by standard ID. Those logs often carry no
 * change date, but every write to one also dates its standard, its entry in
 * `standard_usages`, or an audited sync batch; those are read again directly.
 * Returns null when there is no usable copy. Logs are never hard-deleted.
 */
export async function readCopiedStandardLogs(
  source: StandardRowSource,
): Promise<{ logs: Map<string, StoredRow[]>; changed: Set<string> } | null> {
  const snapshot = await source.snapshots?.load('standard_logs') ?? null;
  if (!snapshot) return null;
  const since = Timestamp.fromMillis(snapshot.cursorMillis - OVERLAP_MS);
  const read = async (name: string, field: string) => {
    const path = `${source.base}/${name}`;
    const target: Query = collection(source.db, path);
    const result = await getDocsFromServer(query(target, where(field, '>', since), orderBy(field, 'asc')));
    source.record?.(path, result.size);
    return result.docs;
  };
  try {
    const [standards, usages, batches] = await Promise.all([
      read('reference_standards', 'lastUpdated'),
      read('standard_usages', 'lastUpdated'),
      read('standard_code_sync_batches', 'createdAt'),
    ]);
    const changed = new Set(standards.map(row => row.id));
    for (const row of usages) changed.add(String(row.get('standardId') ?? ''));
    for (const row of batches) {
      for (const change of (row.get('changes') ?? []) as { collection?: string; documentId?: string }[]) {
        if (change.collection === 'reference_standard_logs') changed.add(String(change.documentId ?? '').split('::')[0]);
      }
    }
    const logs = new Map<string, StoredRow[]>();
    for (const row of snapshot.rows) {
      const split = row.id.indexOf('/');
      const standardId = row.id.slice(0, split);
      const list = logs.get(standardId) ?? [];
      list.push({ id: row.id.slice(split + 1), data: row.data });
      logs.set(standardId, list);
    }
    logs.forEach(list => list.sort(byId));
    return { logs, changed };
  } catch (error) {
    console.warn('[StandardRows] standard_logs: không dùng được bản chụp.', error instanceof Error ? error.message : error);
    return null;
  }
}
