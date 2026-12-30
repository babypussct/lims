import { Injectable, inject } from '@angular/core';
import { FirebaseService } from '../../../core/services/firebase.service';
import { AuthService } from '../../../core/services/auth.service';
import {
  doc, collection, getDocsFromServer, documentId, getDocs, getDoc, setDoc, updateDoc,
  serverTimestamp, runTransaction, query, orderBy, limit,
  startAfter, where, QueryDocumentSnapshot, QueryConstraint,
  Unsubscribe
} from 'firebase/firestore';
import { ReferenceStandard, UsageLog, StandardRequest } from '../../../core/models/standard.model';
import { NotificationCenterService } from '../../../core/services/notification-center.service';
import { getStandardizedAmount, formatNum, sanitizeForFirebase } from '../../../shared/utils/utils';
import { normalizePositiveStandardAmount } from '../../../shared/utils/standard-amount';
import { isValidInternalId } from '../../../shared/utils/standard-internal-id';
import { buildScopedDeltaKey, DeltaSyncService } from '../../../core/services/delta-sync.service';
import { FirestoreReadMonitor } from '../../../core/services/firestore-read-monitor.service';
import { ActivityEventService } from '../../../core/services/activity-event.service';
import { ReadSnapshotService } from '../../../core/services/read-snapshot.service';
import { readStandardRows } from './standard-snapshot-rows';
import { StandardCrudService } from './standard-crud.service';
import { StandardCacheService } from './standard-cache.service';
import { buildStandardBackfillRecords } from '../../../shared/utils/standard-backfill';

const STANDARD_USAGE_HISTORY_PAGE_SIZE = 100;

/** v2: lists stored by earlier versions lack the logs that have no `lastUpdated`. */
export function standardUsageCacheKey(appId: string, scope: string): string {
  return buildScopedDeltaKey(`lims_usage_cache_v2_${appId}`, scope);
}

/**
 * StandardUsageService — Quản lý toàn bộ vòng đời nhật ký sử dụng chuẩn.
 *
 * Bao gồm: ghi nhận sử dụng trực tiếp, ghi nhận theo yêu cầu,
 * xóa log, truy vấn lịch sử, cảnh báo tồn kho thấp.
 */
@Injectable({ providedIn: 'root' })
export class StandardUsageService {
  private fb = inject(FirebaseService);
  private auth = inject(AuthService);
  private crud = inject(StandardCrudService);
  private cache = inject(StandardCacheService);
  private deltaSync = inject(DeltaSyncService);
  private notificationCenter = inject(NotificationCenterService);
  private readMonitor = inject(FirestoreReadMonitor);
  private activityEvents = inject(ActivityEventService);
  private readSnapshots = inject(ReadSnapshotService, { optional: true });

  private get usageCacheKey(): string {
    return standardUsageCacheKey(this.fb.APP_ID, this.auth.getDeltaCacheScope());
  }

  private get usageCursorKey(): string {
    return buildScopedDeltaKey(
      'lims_usage_sync_seconds_v2_' + this.fb.APP_ID,
      this.auth.getDeltaCacheScope()
    );
  }

  publishUsageChanges(changed: UsageLog[], deletedIds: string[] = []): void {
    this.invalidateUsageHistory();
    if (this.deltaSync.getSingletonStatus(this.usageCacheKey)) {
      this.deltaSync.mergeSingletonCache<UsageLog>(this.usageCacheKey, changed, deletedIds);
    }
    this.cache.invalidateExpiryAlertCache();
  }

  // ─── Listen to Global Usage Logs ─────────────────────────────────────────────
  listenToGlobalUsageLogs(callback: (logs: UsageLog[]) => void): Unsubscribe {
    return this.deltaSync.startSingletonListener<UsageLog>({
      cacheKey: this.usageCacheKey,
      cursorKey: this.usageCursorKey,
      collectionPath: `artifacts/${this.fb.APP_ID}/standard_usages`,
      maxCacheSize: 1000,
      orderByField: 'timestamp',
      orderDirection: 'desc',
      // Logs from before May 2026 have no lastUpdated and would be left out of the default order.
      initialOrderByField: 'timestamp',
      loadSeed: async () => await this.readSnapshots?.load<UsageLog>('standard_usages') ?? null
    }, logs => {
      this.invalidateUsageHistory();
      callback(logs.filter(log => !log._isDeleted));
    });
  }

  async getUsageLogsForExport(): Promise<UsageLog[]> {
    const uid = this.auth.currentUser()?.uid;
    if (!uid) throw new Error('Phiên đăng nhập không còn hợp lệ.');
    const { rows } = await readStandardRows({
      db: this.fb.db, base: `artifacts/${this.fb.APP_ID}`, snapshots: this.readSnapshots,
      record: (path, reads) => this.readMonitor.record('getDocs', path, reads),
    }, 'standard_usages');
    if (this.auth.currentUser()?.uid !== uid) throw new Error('Phiên đăng nhập đã thay đổi.');
    return rows.map(row => ({ ...row.data, id: row.id } as UsageLog)).filter(log => !log._isDeleted);
  }

  // ─── Paginated Queries ────────────────────────────────────────────────────────
  private readonly historyPages = new Map<string, {
    expires: number;
    page: ReturnType<StandardUsageService['readHistoryPage']>;
  }>();

  invalidateUsageHistory(): void {
    this.historyPages.clear();
  }

  async getUsageHistoryPage(stdId: string, pageSize = STANDARD_USAGE_HISTORY_PAGE_SIZE,
    lastDoc: QueryDocumentSnapshot | null = null) {
    const scope = this.auth.getRequestScope();
    const key = JSON.stringify([scope, stdId, pageSize, lastDoc?.ref.path, lastDoc?.get('timestamp')]);
    let entry = this.historyPages.get(key);
    if (!entry || entry.expires <= Date.now()) {
      if (this.historyPages.size >= 32) this.historyPages.clear();
      entry = { expires: Date.now() + 30000, page: this.readHistoryPage(stdId, pageSize, lastDoc) };
      this.historyPages.set(key, entry);
    }
    try {
      const result = await entry.page;
      if (scope !== this.auth.getRequestScope()) throw new Error('Phiên đăng nhập đã thay đổi.');
      return { ...result, items: result.items.map(log => ({ ...log })) };
    } catch (error) {
      if (this.historyPages.get(key) === entry) this.historyPages.delete(key);
      throw error;
    }
  }

  private async readHistoryPage(
    stdId: string,
    pageSize = STANDARD_USAGE_HISTORY_PAGE_SIZE,
    lastDoc: QueryDocumentSnapshot | null = null
  ): Promise<{ items: UsageLog[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
    const logsRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}/logs`);
    const constraints: QueryConstraint[] = [
      orderBy('timestamp', 'desc'), orderBy(documentId(), 'desc'),
      limit(Math.max(1, Math.min(pageSize, 500)))
    ];
    if (lastDoc) constraints.push(startAfter(lastDoc));

    const snapshot = await getDocsFromServer(query(logsRef, ...constraints));
    this.readMonitor.record(
      'getDocs',
      `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}/logs`,
      snapshot.size,
      { phase: lastDoc ? 'page' : 'initial' }
    );
    return {
      items: snapshot.docs
      .map(d => ({ id: d.id, ...d.data() } as UsageLog))
      .filter(log => !log._isDeleted),
      lastDoc: snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null,
      hasMore: snapshot.docs.length === Math.max(1, Math.min(pageSize, 500))
    };
  }

  /**
   * Backward-compatible bounded read for callers that only need the first page.
   * New UI code should use getUsageHistoryPage() to expose load-more behaviour.
   */
  async getUsageHistory(stdId: string, pageSize = STANDARD_USAGE_HISTORY_PAGE_SIZE): Promise<UsageLog[]> {
    const page = await this.getUsageHistoryPage(stdId, pageSize);
    return page.items;
  }

  async getEarliestUsageLog(stdId: string): Promise<UsageLog | null> {
    const logsRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}/logs`);
    const snapshot = await getDocsFromServer(query(logsRef, orderBy('timestamp', 'asc'), limit(1)));
    this.readMonitor.record(
      'getDocs',
      `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}/logs`,
      snapshot.size,
      { phase: 'earliest' }
    );
    const first = snapshot.docs[0];
    if (!first) return null;
    const log = { id: first.id, ...first.data() } as UsageLog;
    return log._isDeleted ? null : log;
  }

  async queryUsageLogsByDateRange(
    fromTimestamp: number,
    toTimestamp: number,
    pageSize = 500,
    lastDoc: QueryDocumentSnapshot | null = null
  ): Promise<{ items: UsageLog[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
    const colRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages`);
    const constraints: QueryConstraint[] = [
      where('timestamp', '>=', fromTimestamp),
      where('timestamp', '<=', toTimestamp),
      orderBy('timestamp', 'desc'), orderBy(documentId(), 'desc'),
      limit(pageSize)
    ];
    if (lastDoc) constraints.push(startAfter(lastDoc));
    const snapshot = await getDocsFromServer(query(colRef, ...constraints));
    return {
      items: snapshot.docs.map(d => ({ id: d.id, ...d.data() } as UsageLog)).filter(log => !log._isDeleted),
      lastDoc: snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null,
      hasMore: snapshot.docs.length === pageSize
    };
  }

  async queryUsageLogsPage(
    pageSize = 50,
    lastDoc: QueryDocumentSnapshot | null = null
  ): Promise<{ items: UsageLog[]; lastDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
    const colRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages`);
    const constraints: QueryConstraint[] = [orderBy('timestamp', 'desc'), orderBy(documentId(), 'desc'), limit(pageSize)];
    if (lastDoc) constraints.push(startAfter(lastDoc));
    const snapshot = await getDocsFromServer(query(colRef, ...constraints));
    return {
      items: snapshot.docs.map(d => ({ id: d.id, ...d.data() } as UsageLog)).filter(log => !log._isDeleted),
      lastDoc: snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null,
      hasMore: snapshot.docs.length === pageSize
    };
  }

  // ─── Record Usage (Direct — không qua request) ───────────────────────────────
  async recordUsage(stdId: string, log: UsageLog): Promise<void> {
    const currentUser = this.auth.currentUser();
    if (!currentUser || !this.auth.canEditStandards()) {
      throw new Error('Bạn không có quyền ghi nhận sử dụng trực tiếp.');
    }
    const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}`);
    const logsRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}/logs`);
    const newLogRef = doc(logsRef);
    const activityRef = this.activityEvents.createRef();

    await runTransaction(this.fb.db, async (transaction) => {
      const stdDoc = await transaction.get(stdRef);
      if (!stdDoc.exists()) throw new Error('Hồ sơ chất chuẩn không còn tồn tại.');
      const stdData = stdDoc.data() as ReferenceStandard;
      if (!isValidInternalId(stdData.internal_id)) {
        throw new Error('Hồ sơ chuẩn chưa có Mã quản lý nội bộ hợp lệ. Hãy chạy công cụ Đồng bộ trước khi ghi nhật ký.');
      }

      if (stdData.status === 'IN_USE') {
        throw new Error(
          `Chuẩn "${stdData.name}" đang được ${stdData.current_holder || 'nhân viên khác'} mượn theo yêu cầu. ` +
          `Vui lòng ghi nhận sử dụng qua màn hình Quản lý yêu cầu.`
        );
      }

      const currentAmount = stdData.current_amount || 0;
      const stockUnit = stdData.unit || 'mg';
      const usageUnit = log.unit || stockUnit;
      const amountToDeduct = normalizePositiveStandardAmount(log.amount_used, usageUnit, stockUnit, 'Lượng sử dụng');

      const newAmount = currentAmount - amountToDeduct;
      if (newAmount < 0) throw new Error(`Không đủ lượng tồn kho!`);

      const updateData: Record<string, any> = { current_amount: newAmount, lastUpdated: serverTimestamp() };
      if (newAmount <= 0) updateData['status'] = 'DEPLETED';

      log.id = newLogRef.id;
      if (!log.timestamp) log.timestamp = Date.now();
      if (!log.date) log.date = new Date().toISOString();
      log.standardId = stdData.id;
      log.standardName = stdData.name;
      log.lotNumber = stdData.lot_number;
      log.cas_number = stdData.cas_number;
      log.internalId = stdData.internal_id;
      log.manufacturer = stdData.manufacturer;
      log.user = currentUser.displayName || currentUser.email || log.user || 'Người dùng';
      log.normalized_amount = amountToDeduct;
      log.normalized_unit = stockUnit;

      const newLogDate = log.date.split('T')[0];
      const existingDateOpened = stdData.date_opened || '';
      if (!existingDateOpened || newLogDate < existingDateOpened) {
        updateData['date_opened'] = newLogDate;
      }

      transaction.update(stdRef, updateData);
      // Older standards may lack a lot, CAS or manufacturer; Firestore refuses undefined fields.
      transaction.set(newLogRef, sanitizeForFirebase(log));
      const globalLogRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages/${log.id}`);
      transaction.set(globalLogRef, sanitizeForFirebase({ ...log, lastUpdated: serverTimestamp() }));

      const activityEvent = this.activityEvents.build({
        eventId: activityRef.id,
        action: 'LOG_USAGE_STANDARD',
        details: `Khai báo sử dụng ${log.amount_used}${usageUnit} chuẩn: ${stdData.name || stdId}`,
        targetType: 'STANDARD',
        targetId: stdId,
        targetName: stdData.name,
        metadata: {
          usageLogId: newLogRef.id,
          amount: amountToDeduct,
          unit: stockUnit,
          oldValue: currentAmount,
          newValue: newAmount
        }
      });
      this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
    });
    this.invalidateUsageHistory();
  }

  // ─── Backfill Usage Log (Manager — nhập bù lịch sử, ngày tùy chỉnh) ──────────
  async recordBackfillUsage(
    stdId: string,
    log: UsageLog,
    actorUserId: string,
    actorUserName: string
  ): Promise<void> {
    const currentUser = this.auth.currentUser();
    if (!currentUser || !this.auth.canEditStandards() || this.auth.isStandardsAccount()) {
      throw new Error('Bạn không có quyền nhập bù nhật ký sử dụng chuẩn.');
    }
    const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}`);
    const logsRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}/logs`);
    const newLogRef = doc(logsRef);
    const requestRef = doc(collection(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_requests`));
    const activityRef = this.activityEvents.createRef();
    const backfilledAt = Date.now();
    const enteredByName = currentUser.displayName || currentUser.email || currentUser.uid;

    await runTransaction(this.fb.db, async (transaction) => {
      const stdDoc = await transaction.get(stdRef);
      if (!stdDoc.exists()) throw new Error('Chuẩn không tồn tại!');
      const stdData = { ...stdDoc.data(), id: stdDoc.id } as ReferenceStandard;
      if (!isValidInternalId(stdData.internal_id)) {
        throw new Error('Hồ sơ chuẩn chưa có Mã quản lý nội bộ hợp lệ. Hãy chạy công cụ Đồng bộ trước khi nhập bù nhật ký.');
      }

      // Không chặn IN_USE — đây là nhập bù hồi ký
      const currentAmount = stdData.current_amount ?? 0;
      const stockUnit = stdData.unit || 'mg';
      const usageUnit = log.unit || stockUnit;
      const amountToDeduct = normalizePositiveStandardAmount(log.amount_used, usageUnit, stockUnit, 'Lượng sử dụng');
      const eventTimestamp = Number(log.timestamp || new Date(log.date).getTime());

      const newAmount = currentAmount - amountToDeduct;
      if (newAmount < 0) throw new Error(`Không đủ lượng tồn kho! Hiện còn ${formatNum(currentAmount)} ${stockUnit}.`);

      const updateData: Record<string, any> = { current_amount: newAmount, lastUpdated: serverTimestamp() };
      if (newAmount <= 0 || log.isDepleted) updateData['status'] = 'DEPLETED';

      const { usageLog, request } = buildStandardBackfillRecords({
        requestId: requestRef.id,
        logId: newLogRef.id,
        standard: stdData,
        employeeUid: actorUserId,
        employeeName: actorUserName,
        enteredByUid: currentUser.uid,
        enteredByName,
        eventTimestamp,
        backfilledAt,
        amountUsed: log.amount_used,
        usageUnit,
        normalizedAmount: amountToDeduct,
        stockUnit,
        purpose: log.purpose || '',
        isDepleted: Boolean(log.isDepleted)
      });

      const newLogDate = usageLog.date.split('T')[0];
      const existingDateOpened = stdData.date_opened || '';
      if (!existingDateOpened || newLogDate < existingDateOpened) {
        updateData['date_opened'] = newLogDate;
      }

      transaction.update(stdRef, updateData);
      transaction.set(newLogRef, sanitizeForFirebase(usageLog));
      transaction.set(
        doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages/${usageLog.id}`),
        sanitizeForFirebase({ ...usageLog, lastUpdated: serverTimestamp() })
      );
      transaction.set(requestRef, sanitizeForFirebase({ ...request, lastUpdated: serverTimestamp() }));
      const activityEvent = this.activityEvents.build({
        eventId: activityRef.id,
        action: 'BACKFILL_USAGE_LOG',
        details:
          `Nhập bù hồ sơ mượn đã hoàn thành: ${stdData.name} ` +
          `(Mã: ${stdData.internal_id || stdId}, Lô: ${stdData.lot_number || 'N/A'}) — ` +
          `${usageLog.amount_used}${usageLog.unit || ''} cho ${usageLog.user} ngày ${newLogDate}`,
        actorUid: currentUser.uid,
        actorName: enteredByName,
        targetType: 'STANDARD_REQUEST',
        targetId: requestRef.id,
        targetName: stdData.name,
        requestId: requestRef.id,
        metadata: {
          standardId: stdId,
          analysisDate: newLogDate,
          usageLogId: newLogRef.id,
          amount: usageLog.amount_used,
          unit: usageLog.unit || '',
          internalId: stdData.internal_id || undefined
        },
        legacyFields: { status: 'COMPLETED' }
      });
      this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
    });
    this.invalidateUsageHistory();
  }

  // ─── Log Usage For Request ────────────────────────────────────────────────────
  async logUsageForRequest(
    requestId: string, standardId: string, amount: number,
    unit: string, purpose: string, userId: string, userName: string
  ): Promise<void> {
    const currentUser = this.auth.currentUser();
    if (!currentUser) throw new Error('Phiên đăng nhập không còn hợp lệ.');
    const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${standardId}`);
    const reqRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_requests/${requestId}`);
    const logsRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${standardId}/logs`);
    const newLogRef = doc(logsRef);
    const activityRef = this.activityEvents.createRef();
    const lowStockActivityRef = this.activityEvents.createRef();

    const lowStockContext = await runTransaction(this.fb.db, async (transaction) => {
      const stdDoc = await transaction.get(stdRef);
      const reqDoc = await transaction.get(reqRef);
      if (!stdDoc.exists()) throw new Error('Chuẩn không tồn tại!');
      if (!reqDoc.exists()) throw new Error('Yêu cầu không tồn tại!');

      const stdData = stdDoc.data() as ReferenceStandard;
      const reqData = reqDoc.data() as StandardRequest;
      if (!isValidInternalId(stdData.internal_id)) {
        throw new Error('Hồ sơ chuẩn chưa có Mã quản lý nội bộ hợp lệ. Hãy chạy công cụ Đồng bộ trước khi ghi nhật ký.');
      }

      if (reqData.status !== 'IN_PROGRESS') {
        throw new Error(`Không thể ghi nhận: yêu cầu đang ở trạng thái "${reqData.status}". Chỉ được ghi khi đang sử dụng.`);
      }
      if (reqData.requestedBy !== currentUser.uid) {
        throw new Error('Bạn không có quyền ghi nhận sử dụng cho yêu cầu của người khác.');
      }
      if (
        reqData.standardId !== standardId ||
        stdData.current_request_id !== requestId ||
        stdData.current_holder_uid !== currentUser.uid
      ) {
        throw new Error('Chuẩn không còn được cấp cho tài khoản hiện tại theo yêu cầu này.');
      }

      const stockUnit = stdData.unit || 'mg';
      const amountToDeduct = normalizePositiveStandardAmount(amount, unit, stockUnit, 'Lượng sử dụng');

      const newAmount = (stdData.current_amount || 0) - amountToDeduct;
      if (newAmount < 0) throw new Error(`Không đủ lượng tồn kho!`);

      const log: UsageLog = {
        id: newLogRef.id, timestamp: Date.now(), date: new Date().toISOString(),
        user: reqData.requestedByName || currentUser.displayName || currentUser.email || userName || userId,
        userId: currentUser.uid,
        amount_used: amount,
        unit,
        normalized_amount: amountToDeduct,
        normalized_unit: stockUnit,
        purpose: purpose || 'Báo cáo sử dụng',
        standardId, standardName: stdData.name, lotNumber: stdData.lot_number,
        cas_number: stdData.cas_number, internalId: stdData.internal_id,
        manufacturer: stdData.manufacturer, requestId
      };

      transaction.set(newLogRef, sanitizeForFirebase({ ...log, lastUpdated: serverTimestamp() }));
      const globalLogRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages/${log.id}`);
      transaction.set(globalLogRef, sanitizeForFirebase({ ...log, lastUpdated: serverTimestamp() }));

      const logDateStr = new Date().toISOString().split('T')[0];
      const stdUpdates: Record<string, any> = {
        current_amount: newAmount,
        status: newAmount <= 0 ? 'DEPLETED' : stdData.status,
        lastUpdated: serverTimestamp()
      };
      if (!stdData.date_opened || logDateStr < stdData.date_opened) stdUpdates['date_opened'] = logDateStr;
      transaction.update(stdRef, stdUpdates);

      transaction.update(reqRef, {
        totalAmountUsed: (reqData.totalAmountUsed || 0) + amountToDeduct,
        lastUsageLogId: newLogRef.id,
        updatedAt: Date.now(), lastUpdated: serverTimestamp()
      });

      const activityEvent = this.activityEvents.build({
        eventId: activityRef.id,
        action: 'LOG_USAGE_STANDARD',
        details: `Khai báo sử dụng ${amount}${unit} chuẩn: ${stdData.name || standardId}`,
        targetType: 'STANDARD',
        targetId: standardId,
        targetName: stdData.name,
        requestId,
        metadata: {
          usageLogId: newLogRef.id,
          amount: amountToDeduct,
          unit: stockUnit,
          oldValue: stdData.current_amount || 0,
          newValue: newAmount
        }
      });
      this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);

      const initialAmount = Number(stdData.initial_amount || 0);
      const previousAmount = Number(stdData.current_amount || 0);
      const threshold = initialAmount * 0.2;
      const crossedLowStockThreshold = initialAmount > 0
        && previousAmount > threshold
        && newAmount > 0
        && newAmount <= threshold;
      if (crossedLowStockThreshold) {
        const context = {
          name: stdData.name || standardId,
          current: newAmount,
          unit: stockUnit
        };
        const lowStockEvent = this.activityEvents.build({
          eventId: lowStockActivityRef.id,
          action: 'STANDARD_LOW_STOCK',
          details: `Tồn chất chuẩn xuống dưới 20%: ${stdData.name || standardId} còn ${formatNum(newAmount)} ${stockUnit}`,
          targetType: 'STANDARD',
          targetId: standardId,
          targetName: stdData.name,
          requestId,
          metadata: {
            thresholdPercent: 20,
            thresholdAmount: threshold,
            oldValue: previousAmount,
            newValue: newAmount,
            unit: stockUnit,
            usageLogId: newLogRef.id
          }
        });
        this.activityEvents.setInTransaction(transaction, lowStockActivityRef, lowStockEvent);
        return context;
      }
      return null;
    });
    this.invalidateUsageHistory();

    if (lowStockContext) {
      await this.notificationCenter.publishActivityProjection(lowStockActivityRef.id, {
        recipientUid: 'role:admin',
        senderUid: currentUser.uid,
        senderName: currentUser.displayName || currentUser.email || 'Người dùng',
        type: 'STOCK_LOW_ALERT',
        title: 'Cảnh báo tồn kho thấp',
        message: `Lô chuẩn ${lowStockContext.name} chỉ còn ${formatNum(lowStockContext.current)} ${lowStockContext.unit} (dưới 20%). Vui lòng cân nhắc đặt mua thêm.`,
        targetId: standardId,
        actionUrl: `/standards/${standardId}`,
        channels: ['inbox', 'push']
      });
    }
  }

  // ─── Delete Usage Log ────────────────────────────────────────────────────────
  async deleteUsageLog(stdId: string, logId: string, requestId?: string): Promise<void> {
    const currentUser = this.auth.currentUser();
    if (!currentUser || !this.auth.canDeleteStandardLogs()) {
      throw new Error('Bạn không có quyền hoàn tác nhật ký sử dụng chuẩn.');
    }
    const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}`);
    const logRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}/logs/${logId}`);
    const globalLogRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages/${logId}`);
    const activityRef = this.activityEvents.createRef();

    let didRollback = false;
    await runTransaction(this.fb.db, async (transaction) => {
      const stdDoc = await transaction.get(stdRef);
      const logDoc = await transaction.get(logRef);
      const globalLogDoc = await transaction.get(globalLogRef);

      if (!logDoc.exists() && !globalLogDoc.exists()) {
        throw new Error('Không tìm thấy dữ liệu nhật ký trên hệ thống.');
      }

      const logData = (logDoc.exists() ? logDoc.data() : globalLogDoc.data()) as UsageLog;
      if (logData._isDeleted || logData.rolledBackAt) return;

      const stdData = stdDoc.exists() ? stdDoc.data() as ReferenceStandard : null;
      const effectiveRequestId = requestId || logData.requestId || stdData?.current_request_id;
      const reqRef = effectiveRequestId
        ? doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_requests/${effectiveRequestId}`)
        : null;
      // Firestore transactions require every read to happen before the first write.
      const reqDoc = reqRef ? await transaction.get(reqRef) : null;

      if (stdData) {
        const stockUnit = stdData.unit || 'mg';
        const amountUsed = logData.amount_used || 0;
        const unitUsed = logData.unit || stockUnit;
        const currentStock = stdData.current_amount || 0;

        const amountToRestore = logData.normalized_unit === stockUnit && Number.isFinite(logData.normalized_amount)
          ? Number(logData.normalized_amount)
          : getStandardizedAmount(amountUsed, unitUsed, stockUnit);
        if (amountToRestore !== null && Number.isFinite(amountToRestore) && amountToRestore >= 0) {
          const newStock = currentStock + amountToRestore;
          const updateData: Record<string, any> = { current_amount: newStock, lastUpdated: serverTimestamp() };
          if (stdData.status === 'DEPLETED' && newStock > 0) {
            updateData['status'] = stdData.current_request_id ? 'IN_USE' : 'AVAILABLE';
          }
          transaction.update(stdRef, updateData);
          if (reqRef && reqDoc?.exists()) {
            const reqData = reqDoc.data() as StandardRequest;
            const remainingLogs = (reqData.usageLogs || []).filter(item => item.id !== logId);
            const requestUpdates: Record<string, any> = {
              usageLogs: remainingLogs,
              totalAmountUsed: Math.max(0, (reqData.totalAmountUsed || 0) - amountToRestore),
              updatedAt: Date.now(),
              lastUpdated: serverTimestamp()
            };
            if (reqData.isBackfill && remainingLogs.length === 0) {
              requestUpdates['_isDeleted'] = true;
              requestUpdates['rolledBackAt'] = Date.now();
              requestUpdates['rolledBackBy'] = currentUser.uid;
            }
            transaction.update(reqRef, requestUpdates);
          }
        }
      }

      const rollbackFields = {
        _isDeleted: true,
        rolledBackAt: Date.now(),
        rolledBackBy: currentUser.uid,
        lastUpdated: serverTimestamp()
      };
      if (logDoc.exists()) transaction.update(logRef, rollbackFields);
      if (globalLogDoc.exists()) {
        transaction.update(globalLogRef, rollbackFields);
      } else {
        transaction.set(globalLogRef, { ...logData, ...rollbackFields });
      }

      const activityEvent = this.activityEvents.build({
        eventId: activityRef.id,
        action: 'DELETE_USAGE_LOG',
        details: `Hoàn tác nhật ký và hoàn trả tồn kho chuẩn: ${stdId}`,
        targetType: 'STANDARD',
        targetId: stdId,
        targetName: stdData?.name || logData.standardName,
        requestId: effectiveRequestId,
        metadata: {
          usageLogId: logId,
          amount: logData.normalized_amount ?? logData.amount_used,
          unit: logData.normalized_unit || logData.unit
        }
      });
      this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
      didRollback = true;
    });
    this.invalidateUsageHistory();
  }

  async queryUsageLogsBeforeTimestamp(
    beforeTimestamp: number,
    pageSize = 100, beforeId?: string
  ): Promise<{ items: UsageLog[]; hasMore: boolean }> {
    const colRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages`);
    let cursor = beforeId ? startAfter(beforeTimestamp, beforeId) : startAfter(beforeTimestamp);
    const size = Math.max(1, Math.min(pageSize, 500));
    while (true) {
      const snapshot = await getDocsFromServer(query(
        colRef, orderBy('timestamp', 'desc'), orderBy(documentId(), 'desc'), cursor, limit(size)
      ));
      const items = snapshot.docs.map(d => ({ ...d.data(), id: d.id } as UsageLog))
        .filter(log => !log._isDeleted);
      if (items.length || snapshot.size < size) return { items, hasMore: snapshot.size === size };
      cursor = startAfter(snapshot.docs[snapshot.size - 1]);
    }
  }

  // ─── Admin Utilities ─────────────────────────────────────────────────────────
  async fixHistoricalUsageLogsUsers(): Promise<void> {
    const q = query(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'standard_requests'));
    const snapshot = await getDocs(q);
    let count = 0;
    for (const d of snapshot.docs) {
      const reqData = d.data() as StandardRequest;
      if (!reqData.usageLogs || reqData.usageLogs.length === 0) continue;
      let changed = false;
      const updatedLogs = reqData.usageLogs.map(log => {
        if (log.user !== reqData.requestedByName && reqData.requestedByName) {
          log.user = reqData.requestedByName;
          changed = true;
          if (log.id && reqData.standardId) {
            const logRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${reqData.standardId}/logs/${log.id}`);
            updateDoc(logRef, { user: reqData.requestedByName }).catch(() => {});
            const globalLogRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages/${log.id}`);
            updateDoc(globalLogRef, { user: reqData.requestedByName, lastUpdated: serverTimestamp() }).catch(() => {});
          }
        }
        return log;
      });
      if (changed) {
        const reqRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_requests/${d.id}`);
        await updateDoc(reqRef, { usageLogs: updatedLogs, lastUpdated: serverTimestamp() });
        count++;
      }
    }
    console.log(`[StandardUsageService] Cập nhật tên cho ${count} yêu cầu.`);
  }

}
