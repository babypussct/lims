import {
  CollectionReference, Query, QueryDocumentSnapshot, QuerySnapshot,
  getCountFromServer, getDocs, limit, orderBy, query, startAfter, where
} from 'firebase/firestore';
import { Request } from '../models/request.model';
import { timestampToMillis } from '../../shared/utils/timestamp';
import { FirestoreReadOperation } from './firestore-read-monitor.service';

/**
 * Every request saved today carries analysisDate, approvedAt and timestamp, so
 * querying the three fields separately bills the same document three times.
 * The analysisDate query alone covers dated requests. Firestore cannot filter on
 * a missing field, but it can count: comparing "all" with "dated" over a window
 * locates the older requests that still need the approvedAt/timestamp query.
 */
const FIRST_ANALYSIS_DATE = '2000-01-01';
const LAST_ANALYSIS_DATE = '2099-12-31';
/** Stop narrowing once a window would re-read at most this many requests. */
const MAX_REREAD_PER_WINDOW = 20;
const MIN_WINDOW_MS = 24 * 60 * 60_000;
const COUNTED_ENTRIES_PER_READ = 1000;

type InstantField = 'approvedAt' | 'timestamp';
interface Window { from: number; until: number }

export interface ApprovedRequestRangeOptions {
  source: CollectionReference;
  /** Inclusive local calendar days, YYYY-MM-DD. */
  startDate: string;
  endDate: string;
  pageSize: number;
  maxPages: number;
  isCurrent: () => boolean;
  /** Replaceable so tests can reproduce an index that is still building. */
  countMatches?: (counted: Query) => Promise<number>;
  onRead: (operation: FirestoreReadOperation, documents: number, fromCache: boolean) => void;
}

export interface ApprovedRequestRangeResult {
  items: Request[];
  complete: boolean;
  reads: number;
}

function hasAnalysisDate(request: Request): boolean {
  const value: unknown = request.analysisDate;
  return typeof value === 'string' && value >= FIRST_ANALYSIS_DATE && value <= LAST_ANALYSIS_DATE;
}

function isMissingIndex(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'failed-precondition';
}

export async function loadRequestsInDateRange(options: ApprovedRequestRangeOptions): Promise<ApprovedRequestRangeResult> {
  const { source, startDate, endDate, pageSize, maxPages, isCurrent, onRead } = options;
  const countMatches = options.countMatches
    ?? (async (counted: Query) => (await getCountFromServer(counted)).data().count);
  const items = new Map<string, Request>();
  let complete = true;
  let reads = 0;

  const readPages = async (ordered: Query): Promise<void> => {
    let cursor: QueryDocumentSnapshot | null = null;
    for (let page = 0; page < maxPages; page++) {
      if (!isCurrent()) break;
      const snapshot: QuerySnapshot = await getDocs(
        query(ordered, ...(cursor ? [startAfter(cursor)] : []), limit(pageSize)));
      reads += snapshot.size;
      onRead('getDocs', snapshot.size, snapshot.metadata.fromCache);
      snapshot.forEach(row => items.set(row.id, { id: row.id, ...row.data() } as Request));
      if (snapshot.size < pageSize) return;
      cursor = snapshot.docs[snapshot.docs.length - 1];
    }
    complete = false;
  };

  const count = async (counted: Query): Promise<number> => {
    const total = await countMatches(counted);
    const billed = Math.max(1, Math.ceil(total / COUNTED_ENTRIES_PER_READ));
    reads += billed;
    onRead('aggregate', billed, false);
    return total;
  };

  const inWindow = (field: InstantField, { from, until }: Window) =>
    query(source, where(field, '>=', new Date(from)), where(field, '<', new Date(until)));

  /** Undated requests of this window that an earlier query already returned. */
  const loadedUndated = (field: InstantField, { from, until }: Window): number => {
    let found = 0;
    for (const request of items.values()) {
      const time = hasAnalysisDate(request) ? null : timestampToMillis(request[field]);
      if (time !== null && time >= from && time < until) found++;
    }
    return found;
  };

  const windowsWithUndated = async (field: InstantField, window: Window): Promise<Window[]> => {
    if (!isCurrent()) return [];
    // Count dated first: a request saved between the two counts then looks
    // undated, which costs a few extra reads instead of hiding a request.
    const dated = await count(query(inWindow(field, window),
      where('analysisDate', '>=', FIRST_ANALYSIS_DATE), where('analysisDate', '<=', LAST_ANALYSIS_DATE),
      // Explicit order: it must match the (field, analysisDate) composite index.
      orderBy(field), orderBy('analysisDate')));
    const total = await count(inWindow(field, window));
    const loaded = loadedUndated(field, window);
    if (total - dated - loaded <= 0) return [];
    if (dated + loaded <= MAX_REREAD_PER_WINDOW || window.until - window.from <= MIN_WINDOW_MS) return [window];
    const middle = Math.floor((window.from + window.until) / 2);
    const halves = await Promise.all([
      windowsWithUndated(field, { from: window.from, until: middle }),
      windowsWithUndated(field, { from: middle, until: window.until })
    ]);
    return halves.flat();
  };

  const readUndated = async (field: InstantField, range: Window): Promise<void> => {
    let windows: Window[];
    try {
      windows = await windowsWithUndated(field, range);
    } catch (error) {
      if (!isMissingIndex(error)) throw error;
      // The composite index is not ready yet: read the whole range as before.
      windows = [range];
    }
    await Promise.all(windows.map(window => readPages(query(inWindow(field, window), orderBy(field, 'desc')))));
  };

  const lastDay = new Date(`${endDate}T00:00:00`);
  const range: Window = {
    from: new Date(`${startDate}T00:00:00`).getTime(),
    until: new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() + 1).getTime()
  };
  await Promise.all([
    readPages(query(source,
      where('analysisDate', '>=', startDate), where('analysisDate', '<=', endDate), orderBy('analysisDate', 'desc'))),
    readUndated('approvedAt', range)
  ]);
  // Runs last so requests already found through approvedAt are not read again.
  await readUndated('timestamp', range);

  return { items: [...items.values()], complete: complete && isCurrent(), reads };
}
