import { Injectable, inject, signal } from '@angular/core';
import {
  collection,
  Timestamp,
  documentId,
  getCountFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe
} from 'firebase/firestore';
import type { Log, PrintData } from '../models/log.model';
import type { Request } from '../models/request.model';
import { timestampToMillis } from '../../shared/utils/timestamp';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';
import { FirestoreReadMonitor } from './firestore-read-monitor.service';
import { ReadSnapshotService } from './read-snapshot.service';

const AUDIT_LISTENER_LIMIT = 200;
/** Re-read a little before the newest known row so late commits are not missed. */
const HISTORY_TAIL_OVERLAP_MS = 5 * 60_000;
/** Longer periods always try the snapshot; shorter ones only when they hold many rows. */
const SNAPSHOT_MIN_RANGE_MS = 45 * 24 * 60 * 60_000;
const SNAPSHOT_MIN_ROWS = 100;
const SNAPSHOT_MIN_PRINT_JOBS = 90;

/** One contiguous, fully loaded stretch of the BUSINESS audit history. */
interface LogHistoryCache {
  scope: string;
  start: number;
  end: number;
  rows: Map<string, Log>;
}

/**
 * Read model for audit/reporting. This service intentionally owns an
 * independent `/logs` query so Statistics never depends on Activity Feed
 * listener scope or cache semantics.
 */
@Injectable({ providedIn: 'root' })
export class AuditLogService {
  private readonly fb = inject(FirebaseService);
  private readonly auth = inject(AuthService);
  private readonly readMonitor = inject(FirestoreReadMonitor);
  private readonly readSnapshots = inject(ReadSnapshotService, { optional: true });

  readonly logs = signal<Log[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  private unsubscribe?: Unsubscribe;
  private scopeKey = '';
  private historyCache: LogHistoryCache | null = null;
  private historyQueue: Promise<unknown> = Promise.resolve();
  private printDataCache: { scope: string; byJobId: Map<string, PrintData> } | null = null;

  ensureListener(): void {
    const user = this.auth.currentUser();
    const nextScope = user && this.auth.canViewReports() ? `${user.uid}:business-audit` : '';
    if (nextScope === this.scopeKey && this.unsubscribe) return;

    this.stopListener();
    this.logs.set([]);
    this.error.set(null);
    this.scopeKey = nextScope;
    if (!nextScope) return;

    const path = `artifacts/${this.fb.APP_ID}/logs`;
    const auditQuery = query(
      collection(this.fb.db, path),
      where('auditClass', '==', 'BUSINESS'),
      orderBy('timestamp', 'desc'),
      limit(AUDIT_LISTENER_LIMIT)
    );
    this.loading.set(true);
    let firstSnapshot = true;
    this.unsubscribe = onSnapshot(auditQuery, snapshot => {
      this.readMonitor.record(
        'onSnapshot',
        path,
        firstSnapshot
          ? snapshot.size
          : snapshot.docChanges().filter(change => change.type !== 'removed').length,
        { phase: firstSnapshot ? 'initial' : 'delta', fromCache: snapshot.metadata.fromCache }
      );
      firstSnapshot = false;
      this.logs.set(snapshot.docs.map(document => ({ id: document.id, ...document.data() } as Log)));
      this.loading.set(false);
      this.error.set(null);
    }, error => {
      // Firestore ends a failed listener, so the next visit must start a new one.
      this.unsubscribe = undefined;
      this.loading.set(false);
      this.error.set(error.message || 'Không thể tải nhật ký audit.');
      console.warn('[AuditLogService] listener failed:', error.message);
    });
  }

  stopListener(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.scopeKey = '';
    this.loading.set(false);
  }

  /**
   * Report screens and the Excel export ask for the same (often year-long)
   * history several times. Rows already loaded in this session are reused and
   * only the missing stretch plus newly written rows are read from Firestore.
   */
  async getLogsByDateRange(startDate: Date, endDate: Date): Promise<Log[]> {
    if (!this.auth.canViewReports()) throw new Error('Bạn không có quyền xem báo cáo audit.');
    const start = new Date(startDate);
    start.setHours(0, 0, 0, 0);
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);

    // Run one load at a time so overlapping requests share the same rows.
    const load = this.historyQueue.then(() => this.loadHistory(start.getTime(), end.getTime()));
    this.historyQueue = load.catch(() => undefined);
    const rows = await load;

    return rows
      .filter(log => {
        const time = timestampToMillis(log.timestamp);
        return time !== null && time >= start.getTime() && time <= end.getTime();
      })
      .sort((a, b) => (timestampToMillis(a.timestamp) ?? 0) - (timestampToMillis(b.timestamp) ?? 0));
  }

  private async loadHistory(start: number, end: number): Promise<Log[]> {
    const scope = this.auth.getRequestScope();
    const cached = this.historyCache?.scope === scope ? this.historyCache : null;
    if (!cached) this.historyCache = null;

    const overlaps = cached && start <= cached.end + 1 && end >= cached.start - 1;
    if (!cached || !overlaps) {
      const archived = await this.loadHistoryFromSnapshot(start, end);
      if (archived) {
        this.keepHistory({ scope, start, end, rows: archived }, false);
        return [...archived.values()];
      }
      const page = await this.fetchHistory(new Date(start), new Date(end));
      const rows = new Map(page.logs.map(log => [log.id, log]));
      this.keepHistory({ scope, start, end, rows }, page.fromCache);
      return [...rows.values()];
    }

    // Reports open on the current month. Widening that to a year must not read
    // every older month directly when the snapshot already holds them.
    if (start < cached.start) {
      const wideEnd = Math.max(end, cached.end);
      const archived = await this.loadHistoryFromSnapshot(start, wideEnd);
      if (archived) {
        this.keepHistory({ scope, start, end: wideEnd, rows: archived }, false);
        return [...archived.values()];
      }
    }

    const rows = new Map(cached.rows);
    let fromCache = false;
    const merge = async (from: number, to: number) => {
      const page = await this.fetchHistory(new Date(from), new Date(to));
      page.logs.forEach(log => rows.set(log.id, log));
      fromCache ||= page.fromCache;
    };

    if (start < cached.start) await merge(start, cached.start);
    let newest: number | null = null;
    for (const log of cached.rows.values()) {
      const time = timestampToMillis(log.timestamp);
      if (time !== null && (newest === null || time > newest)) newest = time;
    }
    // Server timestamps decide what is new; the workstation clock may be wrong.
    const tailStart = newest === null
      ? cached.start
      : Math.max(cached.start, newest - HISTORY_TAIL_OVERLAP_MS);
    const nextEnd = Math.max(end, cached.end);
    if (end >= tailStart) await merge(tailStart, nextEnd);

    this.keepHistory({ scope, start: Math.min(start, cached.start), end: nextEnd, rows }, fromCache);
    return [...rows.values()];
  }

  /**
   * Long or busy periods come from the Drive snapshot plus the rows changed since. The
   * report is only built from them when Firestore confirms the same number of
   * rows in the period; anything else falls back to the complete read.
   */
  private async loadHistoryFromSnapshot(start: number, end: number): Promise<Map<string, Log> | null> {
    if (!this.readSnapshots) return null;
    const path = `artifacts/${this.fb.APP_ID}/logs`;
    const business = [collection(this.fb.db, path), where('auditClass', '==', 'BUSINESS')] as const;
    const countPeriod = async () => {
      const total = (await getCountFromServer(this.businessHistory(new Date(start), new Date(end)))).data().count;
      this.readMonitor.record('aggregate', path, Math.max(1, Math.ceil(total / 1000)));
      return total;
    };
    try {
      if (end - start < SNAPSHOT_MIN_RANGE_MS) {
        // Offline, the direct read still answers from the local cache at once.
        if (globalThis.navigator?.onLine === false || await countPeriod() < SNAPSHOT_MIN_ROWS) return null;
      }
      const snapshot = await this.readSnapshots.load<Log & { id: string }>('audit_logs');
      if (!snapshot) return null;
      const changed = await getDocs(query(...business,
        where('lastUpdated', '>', Timestamp.fromMillis(snapshot.cursorMillis - HISTORY_TAIL_OVERLAP_MS)),
        orderBy('lastUpdated', 'asc')));
      this.readMonitor.record('getDocs', path, changed.size, { phase: 'delta', fromCache: changed.metadata.fromCache });
      if (changed.metadata.fromCache) return null;
      const all = new Map<string, Log>(snapshot.items.map(log => [log.id, log]));
      changed.forEach(row => all.set(row.id, { id: row.id, ...row.data() } as Log));

      const rows = new Map<string, Log>();
      for (const [id, log] of all) {
        const time = timestampToMillis(log.timestamp);
        if (time !== null && time >= start && time <= end) rows.set(id, log);
      }
      const expected = await countPeriod();
      if (expected === rows.size) return rows;
      console.warn(`[AuditLogService] Bản chụp có ${rows.size} dòng, Firestore có ${expected}; đọc lại đầy đủ.`);
    } catch (error) {
      // Includes an index that is still being built. The full read decides.
      console.warn('[AuditLogService] Không dùng được bản chụp nhật ký:', error instanceof Error ? error.message : error);
    }
    return null;
  }

  /** Never retain rows that may be partial (offline) or belong to another session. */
  private keepHistory(next: LogHistoryCache, fromCache: boolean): void {
    if (!fromCache && this.auth.getRequestScope() === next.scope) this.historyCache = next;
  }

  /**
   * One query for reading and for counting a period. The order is part of it:
   * without it Firestore asks for an ascending index that does not exist, and
   * the emulator does not report missing indexes.
   */
  private businessHistory(start: Date, end: Date) {
    return query(
      collection(this.fb.db, `artifacts/${this.fb.APP_ID}/logs`),
      where('auditClass', '==', 'BUSINESS'),
      where('timestamp', '>=', start),
      where('timestamp', '<=', end),
      orderBy('timestamp', 'desc')
    );
  }

  private async fetchHistory(start: Date, end: Date): Promise<{ logs: Log[]; fromCache: boolean }> {
    const path = `artifacts/${this.fb.APP_ID}/logs`;
    const logs: Log[] = [];
    const pageSize = 500;
    let cursor: QueryDocumentSnapshot | null = null;
    let fromCache = false;

    while (true) {
      const snapshot: QuerySnapshot<DocumentData> = await getDocs(query(
        this.businessHistory(start, end),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(pageSize)
      ));
      this.readMonitor.record('getDocs', path, snapshot.size, {
        phase: 'report-page',
        fromCache: snapshot.metadata.fromCache
      });
      fromCache ||= snapshot.metadata.fromCache;
      snapshot.forEach(document => logs.push({ id: document.id, ...document.data() } as Log));
      if (snapshot.size < pageSize) break;
      cursor = snapshot.docs[snapshot.docs.length - 1];
    }

    return { logs, fromCache };
  }

  /**
   * Resolve immutable print snapshots referenced by audit logs.
   * Legacy logs may embed printData directly; V2 logs reference print_jobs.
   * Results are keyed by log id so callers cannot accidentally double-count
   * a shared or repeated print-job id.
   */
  async getPrintDataForLogs(logs: readonly Log[]): Promise<Map<string, PrintData>> {
    if (!this.auth.canViewReports()) throw new Error('Bạn không có quyền xem dữ liệu báo cáo.');

    // print_jobs are immutable (Security Rules deny update and delete), so a
    // snapshot loaded once stays valid for the whole session.
    const scope = this.auth.getRequestScope();
    if (this.printDataCache?.scope !== scope) this.printDataCache = { scope, byJobId: new Map() };
    const knownJobs = this.printDataCache.byJobId;

    const resolved = new Map<string, PrintData>();
    const logIdsByJobId = new Map<string, string[]>();

    for (const log of logs) {
      if (log.printData) {
        resolved.set(log.id, log.printData);
        continue;
      }
      if (!log.printJobId) continue;
      const known = knownJobs.get(log.printJobId);
      if (known) {
        resolved.set(log.id, known);
        continue;
      }
      const related = logIdsByJobId.get(log.printJobId) || [];
      related.push(log.id);
      logIdsByJobId.set(log.printJobId, related);
    }

    if (logIdsByJobId.size >= SNAPSHOT_MIN_PRINT_JOBS) {
      // Immutable records, so an archived copy is as good as the original.
      const snapshot = await this.readSnapshots?.load<PrintData & { id: string }>('print_jobs') ?? null;
      for (const { id, ...printData } of snapshot?.items ?? []) {
        knownJobs.set(id, printData as PrintData);
        for (const logId of logIdsByJobId.get(id) || []) resolved.set(logId, printData as PrintData);
        logIdsByJobId.delete(id);
      }
    }

    const jobIds = [...logIdsByJobId.keys()];
    if (jobIds.length === 0) return resolved;

    const path = `artifacts/${this.fb.APP_ID}/print_jobs`;
    const chunkSize = 30;
    for (let i = 0; i < jobIds.length; i += chunkSize) {
      const chunk = jobIds.slice(i, i + chunkSize);
      const snapshot = await getDocs(query(
        collection(this.fb.db, path),
        where(documentId(), 'in', chunk)
      ));
      this.readMonitor.record('getDocs', path, snapshot.size, {
        phase: 'report-print-data',
        fromCache: snapshot.metadata.fromCache
      });

      snapshot.forEach(document => {
        const printData = document.data() as PrintData;
        knownJobs.set(document.id, printData);
        for (const logId of logIdsByJobId.get(document.id) || []) {
          resolved.set(logId, printData);
        }
      });
    }

    return resolved;
  }

  /**
   * Load request projections only for legacy audit rows whose immutable print
   * snapshot is no longer available. The caller decides whether a projection
   * is safe to use as an N-X-T compatibility fallback.
   */
  async getRequestsForLogs(logs: readonly Log[]): Promise<Map<string, Request>> {
    if (!this.auth.canViewReports()) throw new Error('Bạn không có quyền xem dữ liệu báo cáo.');

    const requestIds = Array.from(new Set(
      logs
        .map(log => log.requestId)
        .filter((requestId): requestId is string => typeof requestId === 'string' && requestId.length > 0)
    ));
    const resolved = new Map<string, Request>();
    if (requestIds.length === 0) return resolved;

    const path = `artifacts/${this.fb.APP_ID}/requests`;
    const chunkSize = 30;
    for (let i = 0; i < requestIds.length; i += chunkSize) {
      const chunk = requestIds.slice(i, i + chunkSize);
      const snapshot = await getDocs(query(
        collection(this.fb.db, path),
        where(documentId(), 'in', chunk)
      ));
      this.readMonitor.record('getDocs', path, snapshot.size, {
        phase: 'report-legacy-request-fallback',
        fromCache: snapshot.metadata.fromCache
      });
      snapshot.forEach(document => {
        resolved.set(document.id, { id: document.id, ...document.data() } as Request);
      });
    }

    return resolved;
  }
}
