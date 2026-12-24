import { Injectable, inject, signal } from '@angular/core';
import { FirebaseService } from './firebase.service';
import { AuthService } from './auth.service';
import {
  doc,
  getDocFromServer,
  increment,
  runTransaction,
  collection,
  query,
  where,
  getDocsFromServer, documentId, type QueryDocumentSnapshot, type QuerySnapshot,
  orderBy,
  limit,
  startAfter,
  setDoc,
  writeBatch,
  deleteField,
  addDoc,
  serverTimestamp
} from 'firebase/firestore';
import { calendarDay, dayStart, requestDay, statsDay } from './stats-day';
import { createInclusiveDateRange, enumerateInclusiveDates, toLocalDateKey } from '../../shared/utils/date-range';

import {
  buildStatsProjectionForDays,
  collectReconciliationDays,
  type StatsProjectionRow,
} from './stats-reconciliation.utils';

export interface DailyStats {
  totalSamples: number;
  totalBatches: number;
  totalQcs: number;
  sops: Record<string, { samples: number; batches: number; qcs: number }>;
}

export type MonthlyStatsDoc = Record<string, DailyStats>; // '2026-07-31'

@Injectable({ providedIn: 'root' })
export class StatsService {
  private fb = inject(FirebaseService);
  private auth = inject(AuthService);
  private reconciliationPromise: Promise<void> | null = null;
  private lastReconciliationAttempt = 0;

  private getMonthKey(date: Date): string { return statsDay(date).slice(0,7); }
  private getDayKey(date: Date): string { return statsDay(date); }

  async incrementStats(
    date: Date,
    sopId: string,
    sopName: string,
    samples: number,
    batches = 1,
    qcs = 0,
    isDecrement = false
  ): Promise<void> {
    const monthKey = this.getMonthKey(date);
    const dayKey = this.getDayKey(date);
    const docRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/monthly_stats`, monthKey);

    const multiplier = isDecrement ? -1 : 1;
    const sDelta = samples * multiplier;
    const bDelta = batches * multiplier;
    const qDelta = qcs * multiplier;

    if (!isDecrement) {
      const sopKey = sopName || sopId || 'Unknown';
      await setDoc(docRef, {
        [dayKey]: {
          totalSamples: increment(sDelta),
          totalBatches: increment(bDelta),
          totalQcs: increment(qDelta),
          sops: {
            [sopKey]: {
              samples: increment(sDelta),
              batches: increment(bDelta),
              qcs: increment(qDelta)
            }
          }
        }
      }, { merge: true });
      this.invalidate([monthKey]);
      return;
    }

    try {
      await runTransaction(this.fb.db, async (transaction) => {
        const sfDoc = await transaction.get(docRef);
        let data: MonthlyStatsDoc = {};
        
        if (sfDoc.exists()) {
          data = sfDoc.data() as MonthlyStatsDoc;
        }

        if (!data[dayKey]) {
          data[dayKey] = { totalSamples: 0, totalBatches: 0, totalQcs: 0, sops: {} };
        }

        // Đảm bảo không bị âm nếu dữ liệu bị lệch
        data[dayKey].totalSamples = Math.max(0, data[dayKey].totalSamples + sDelta);
        data[dayKey].totalBatches = Math.max(0, data[dayKey].totalBatches + bDelta);
        data[dayKey].totalQcs = Math.max(0, (data[dayKey].totalQcs || 0) + qDelta);

        // Lưu tên SOP làm key để dễ nhóm trên biểu đồ (hoặc kết hợp id+name)
        const sopKey = sopName || sopId || 'Unknown';
        if (!data[dayKey].sops[sopKey]) {
          data[dayKey].sops[sopKey] = { samples: 0, batches: 0, qcs: 0 };
        }

        data[dayKey].sops[sopKey].samples = Math.max(0, data[dayKey].sops[sopKey].samples + sDelta);
        data[dayKey].sops[sopKey].batches = Math.max(0, data[dayKey].sops[sopKey].batches + bDelta);
        data[dayKey].sops[sopKey].qcs = Math.max(0, (data[dayKey].sops[sopKey].qcs || 0) + qDelta);

        // Dọn dẹp nếu bằng 0
        if (data[dayKey].sops[sopKey].samples === 0 && data[dayKey].sops[sopKey].batches === 0 && data[dayKey].sops[sopKey].qcs === 0) {
            delete data[dayKey].sops[sopKey];
        }

        transaction.set(docRef, data, { merge: true });
      });
      this.invalidate([monthKey]);
    } catch (e) {
      console.error('Failed to update stats: ', e);
      throw e;
    }
  }

  /**
   * Projection writes must never make the primary Request transaction fail.
   * Persist a replayable reconciliation item instead of swallowing failures.
   */
  async incrementStatsWithReconciliation(
    date: Date,
    sopId: string,
    sopName: string,
    samples: number,
    batches = 1,
    qcs = 0,
    isDecrement = false,
    context: { requestId?: string; operation?: string } = {}
  ): Promise<void> {
    try {
      await this.incrementStats(date, sopId, sopName, samples, batches, qcs, isDecrement);
      this.scheduleStatsReconciliation(false);
    } catch (error: any) {
      console.error('[Stats] Projection update failed; queuing reconciliation.', error);
      try {
        await addDoc(collection(this.fb.db, `artifacts/${this.fb.APP_ID}/stats_reconciliation`), {
          status: 'pending',
          statsDate: this.getDayKey(date),
          sopId,
          sopName,
          samples,
          batches,
          qcs,
          isDecrement,
          requestId: context.requestId || null,
          operation: context.operation || 'unknown',
          errorCode: typeof error?.code === 'string' ? error.code : null,
          createdAt: serverTimestamp(),
          createdByUid: this.auth.currentUser()?.uid || null,
        });
        this.scheduleStatsReconciliation(true);
      } catch (queueError) {
        console.error('[Stats] Failed to persist reconciliation item:', queueError);
      }
    }
  }

  private scheduleStatsReconciliation(force: boolean): void {
    if (!this.auth.canApprove() && !this.auth.canRunBatch()) return;
    if (this.reconciliationPromise) return;
    const now = Date.now();
    if (!force && now - this.lastReconciliationAttempt < 60_000) return;
    this.lastReconciliationAttempt = now;
    this.reconciliationPromise = this.reconcilePendingStats()
      .catch(error => console.warn('[Stats] Reconciliation retry deferred:', error))
      .finally(() => { this.reconciliationPromise = null; });
  }

  /**
   * Rebuild affected days from canonical Request documents, then resolve queue
   * entries only after the overwrite succeeds. Re-running after a crash is safe.
   */
  async reconcilePendingStats(maxItems = 200): Promise<void> {
    if (!this.auth.canApprove() && !this.auth.canRunBatch()) return;
    const queueRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/stats_reconciliation`);
    const pending = await getDocsFromServer(query(queueRef, where('status', '==', 'pending'), limit(Math.min(maxItems, 500))));
    if (pending.empty) return;

    const days = collectReconciliationDays(pending.docs.map(item => ({
      id: item.id,
      statsDate: item.data()['statsDate']
    }))).filter(calendarDay);
    if (days.length === 0) return;

    await this.rebuildStatsDays(days);

    const resolvedAt = serverTimestamp();
    const resolvedByUid = this.auth.currentUser()?.uid || '';
    const resolveBatch = writeBatch(this.fb.db);
    for (const item of pending.docs) {
      const statsDate = item.data()['statsDate'];
      if (typeof statsDate === 'string' && days.includes(statsDate)) {
        resolveBatch.update(item.ref, {
          status: 'resolved',
          resolvedAt,
          resolvedByUid,
        });
      }
    }
    await resolveBatch.commit();
  }

  private async rebuildStatsDays(dayKeys: readonly string[]): Promise<void> {
    const targets = new Set(dayKeys.filter(calendarDay));
    const scope = this.auth.getRequestScope();
    const reqCol = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests');
    const unique = new Map<string, StatsProjectionRow>();
    const ranges: {first:string; last:string}[] = [];
    for (const day of [...targets].sort()) {
      const prev = ranges.at(-1);
      if (prev && +dayStart(day) - +dayStart(prev.last) === 86400000) prev.last = day;
      else ranges.push({first:day,last:day});
    }
    for (const {first,last} of ranges) {
      const from = dayStart(first);
      const until = new Date(+dayStart(last) + 86400000);
      for (const field of ['analysisDate','approvedAt','timestamp']) {
        const bounds: [string|number|Date,string|number|Date][] = field === 'analysisDate'
          ? [[first,statsDay(until)]]
          : [[from,until],[+from,+until],[from.toISOString().slice(0,10),statsDay(until)]];
        for (const [lo,hi] of bounds) {
          let cursor: QueryDocumentSnapshot | undefined;
          for (;;) {
            const page: QuerySnapshot = await getDocsFromServer(query(reqCol,
              where(field,'>=',lo), where(field,'<',hi), orderBy(field), orderBy(documentId()),
              ...(cursor ? [startAfter(cursor)] : []), limit(500)));
            if (scope !== this.auth.getRequestScope()) throw new Error('STATS_SCOPE_CHANGED');
            for (const row of page.docs) {
              const data = row.data();
              const dateKey = requestDay(data);
              if (dateKey && targets.has(dateKey)) unique.set(row.id,{...data,dateKey});
            }
            if (page.size < 500) break;
            cursor = page.docs.at(-1);
          }
        }
      }
    }
    const rows = [...unique.values()];
    const projection = buildStatsProjectionForDays(rows, dayKeys);
    const daysByMonth = new Map<string, string[]>();
    for (const dayKey of dayKeys) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) continue;
      const monthKey = dayKey.slice(0, 7);
      const monthDays = daysByMonth.get(monthKey) || [];
      monthDays.push(dayKey);
      daysByMonth.set(monthKey, monthDays);
    }

    const batch = writeBatch(this.fb.db);
    for (const [monthKey, monthDays] of daysByMonth) {
      const monthlyRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/monthly_stats`, monthKey);
      const patch: Record<string, DailyStats | ReturnType<typeof deleteField>> = {};
      for (const dayKey of monthDays) {
        patch[dayKey] = projection[dayKey] || deleteField();
      }
      batch.set(monthlyRef, patch, { mergeFields: monthDays });
    }
    await batch.commit();
    this.invalidate([...daysByMonth.keys()]);
  }

  /**
   * Lấy dữ liệu thống kê của nhiều tháng liên tiếp (Ví dụ: để vẽ biểu đồ 60 ngày)
   */
  readonly revision = signal(0);
  private readonly months = new Map<string, { expires: number; read: Promise<MonthlyStatsDoc> }>();
  private scope = '';
  private allRead?: Promise<Record<string, MonthlyStatsDoc>>;

  private invalidate(keys: string[]): void {
    for (const key of keys) this.months.delete(key);
    this.allRead = undefined;
    this.revision.update(n => n + 1);
  }

  private prepareRead(): string {
    const scope = this.auth.getRequestScope();
    if (scope !== this.scope) {
      this.months.clear();
      this.allRead = undefined;
      this.scope = scope;
    }
    return scope;
  }

  async getStatsForMonths(monthKeys: string[]): Promise<Record<string, MonthlyStatsDoc>> {
    if (!this.auth.canViewReports() && !this.auth.canViewSop()) throw new Error('STATS_DENIED');
    const scope = this.prepareRead();
    const result: Record<string, MonthlyStatsDoc> = {};
    const reads = new Map<string, Promise<MonthlyStatsDoc>>();
    for (const key of new Set(monthKeys)) {
      let entry = this.months.get(key);
      if (!entry || entry.expires <= Date.now()) {
        const ref = doc(this.fb.db, 'artifacts',this.fb.APP_ID,'monthly_stats',key);
        const read = getDocFromServer(ref).then(snap => (snap.data() ?? {}) as MonthlyStatsDoc);
        entry = {expires:Date.now()+60000,read};
        this.months.set(key,entry);
      }
      reads.set(key,entry.read);
    }
    await Promise.all([...reads].map(async ([key, read]) => {
      try { result[key] = await read; }
      catch (e) {
        if (this.months.get(key)?.read === read) this.months.delete(key);
        throw e;
      }
    }));
    if (scope !== this.auth.getRequestScope() || [...reads].some(([key,r])=>this.months.get(key)?.read !== r))
      throw new Error('STATS_CHANGED');
    return result;
  }

  async getAllMonthlyStats(): Promise<Record<string, MonthlyStatsDoc>> {
    if (!this.auth.canViewReports() && !this.auth.canViewSop()) throw new Error('STATS_DENIED');
    const scope = this.prepareRead();
    if (this.allRead) return this.allRead;
    const read = getDocsFromServer(collection(this.fb.db,'artifacts',this.fb.APP_ID,'monthly_stats')).then(snapshot=>{
      if (scope !== this.auth.getRequestScope() || this.allRead !== read) throw new Error('STATS_CHANGED');
      const result: Record<string,MonthlyStatsDoc> = {};
      for (const row of snapshot.docs) {
        result[row.id] = row.data() as MonthlyStatsDoc;
        if (!this.months.has(row.id)) this.months.set(row.id,{expires:Date.now()+60000,read:Promise.resolve(result[row.id])});
      }
      return result;
    });
    this.allRead = read;
    try { return await read; }
    finally { if (this.allRead === read) this.allRead = undefined; }
  }

  /**
   * Script Backfill có thể gọi nhiều lần, phân trang theo thời gian để không làm treo UI.
   * Quét tất cả Requests từ startDate đến endDate và ghi đè vào bảng monthly_stats.
   */
  async runBackfill(startDateStr: string, endDateStr: string, onProgress: (msg: string) => void): Promise<void> {
    const range = createInclusiveDateRange(startDateStr, endDateStr);
    if (!range) throw new Error('Khoảng ngày backfill không hợp lệ.');
    const days = enumerateInclusiveDates(range).map(toLocalDateKey);
    for (let i=0; i<days.length; i+=365) {
      const group = days.slice(i,i+365);
      onProgress('Đang đối soát ' + group[0] + ' – ' + group.at(-1));
      await this.rebuildStatsDays(group);
    }
    onProgress('Đã đối soát ' + days.length + ' ngày.');
  }

  // Explicit audit only. Firestore date indexes omit missing fields.
  async auditUndatedPage(after?: string) {
    if (!this.auth.isManager()) throw new Error('STATS_AUDIT_DENIED');
    const page = await getDocsFromServer(query(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests'),
      orderBy(documentId()), ...(after ? [startAfter(after)] : []), limit(500)));
    return { ids: page.docs.filter(row=>!requestDay(row.data())).map(row=>row.id),
      next: page.size===500 ? page.docs.at(-1)?.id : undefined };
  }
}
