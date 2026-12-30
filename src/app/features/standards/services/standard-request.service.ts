import { readExportHistory } from '../../../core/services/export-history';
import { standardUsageCacheKey } from './standard-usage.service';
import { ReadSnapshotService } from '../../../core/services/read-snapshot.service';
import { Injectable, inject, effect } from '@angular/core';
import { FirebaseService } from '../../../core/services/firebase.service';
import { AuthService } from '../../../core/services/auth.service';
import {
  doc, collection,
  serverTimestamp, runTransaction, deleteField, query,
  where, limit, Unsubscribe, onSnapshot, getDocs, documentId, orderBy, startAfter
} from 'firebase/firestore';
import { ReferenceStandard, UsageLog, StandardRequest, StandardRequestStatus, PurchaseRequest, PurchaseRequestStatus, ReturnStandardResult } from '../../../core/models/standard.model';
import { NotificationCenterService } from '../../../core/services/notification-center.service';
import { getStandardizedAmount, sanitizeForFirebase } from '../../../shared/utils/utils';
import { canAssign } from '../../../shared/utils/standard-fefo';
import { isValidInternalId } from '../../../shared/utils/standard-internal-id';
import {
  normalizeNonNegativeStandardAmount,
  reconcileStandardReturn
} from '../../../shared/utils/standard-amount';
import {
  assertPurchaseRequestTransition,
  assertStandardRequestTransition,
  canCompleteStandardReturn,
  normalizeLegacyStandardRequestStatus
} from '../../../shared/utils/standard-workflow';
import { buildScopedDeltaKey, DeltaSyncService } from '../../../core/services/delta-sync.service';
import { StandardCrudService } from './standard-crud.service';
import { StandardCacheService } from './standard-cache.service';
import { FirestoreReadMonitor } from '../../../core/services/firestore-read-monitor.service';
import { StandardTagCatalogService } from './standard-tag-catalog.service';
import { ActivityEventService } from '../../../core/services/activity-event.service';
import {
  assertTagLimit,
  MAX_RETURN_TAGS,
  normalizeTagKeysStrict,
  resolveReturnTagMerge,
  sanitizeLegacyTagKeys,
} from './standard-tag.utils';

/**
 * StandardRequestService — Vòng đời đầy đủ của StandardRequest.
 *
 * Bao gồm: tạo, duyệt, cấp, trả, hủy, xóa cứng request.
 * Cũng bao gồm PurchaseRequest (đặt mua chuẩn khi tồn kho thấp).
 *
 * v2: Dùng DeltaSyncService singleton mode thay vì tự quản lý listener.
 */
@Injectable({ providedIn: 'root' })
export class StandardRequestService {
  private fb = inject(FirebaseService);
  private auth = inject(AuthService);
  private crud = inject(StandardCrudService);
  private cache = inject(StandardCacheService);
  private deltaSync = inject(DeltaSyncService);
  private readSnapshots = inject(ReadSnapshotService, { optional: true });
  private notificationCenter = inject(NotificationCenterService);
  private readMonitor = inject(FirestoreReadMonitor);
  private tagCatalog = inject(StandardTagCatalogService);
  private activityEvents = inject(ActivityEventService);

  constructor() {
    // Cleanup singleton khi user logout hoặc đổi account
    effect(() => {
      const user = this.auth.currentUser();
      const scope = this.auth.getRequestScope();
      for (const [key,stream] of this.purchaseStreams) {
        if (!user || key !== scope || !this.auth.canAssignStandards()) {
          stream.stop();
          this.purchaseStreams.delete(key);
          stream.callbacks.forEach(cb=>cb([]));
        }
      }
      if (!user) {
        this.deltaSync.destroySingleton(this._getCacheKey('admin'));
      }
    });
  }

  // Cache key phân biệt theo role để tránh data leak giữa admin/user
  private _getCacheKey(roleKey: string): string {
    return buildScopedDeltaKey(
      `lims_std_req_cache_${roleKey}_${this.fb.APP_ID}`,
      this.auth.getDeltaCacheScope()
    );
  }
  private _getCursorKey(roleKey: string): string {
    return buildScopedDeltaKey(
      `lims_std_req_cursor_${roleKey}_${this.fb.APP_ID}`,
      this.auth.getDeltaCacheScope()
    );
  }
  private _getRoleKey(): string {
    const isApprover = this.auth.canAssignStandards();
    return isApprover ? 'admin' : 'user';
  }

  private publishRequestChanges(changed: StandardRequest[], deletedIds: string[] = []): void {
    const roleKey = this._getRoleKey();
    const uid = this.auth.currentUser()?.uid;
    const visibleChanges = roleKey === 'admin'
      ? changed
      : changed.filter(request => request.requestedBy === uid);
    this.deltaSync.mergeSingletonCache<StandardRequest>(
      this._getCacheKey(roleKey),
      visibleChanges,
      deletedIds
    );
    this.cache.invalidateExpiryAlertCache();
  }

  private publishUsageChanges(changed: UsageLog[], deletedIds: string[] = []): void {
    const cacheKey = standardUsageCacheKey(this.fb.APP_ID, this.auth.getDeltaCacheScope());
    if (this.deltaSync.getSingletonStatus(cacheKey)) {
      this.deltaSync.mergeSingletonCache<UsageLog>(cacheKey, changed, deletedIds);
    }
    this.cache.invalidateExpiryAlertCache();
  }

  private buildStandardCacheProjection(
    base: ReferenceStandard,
    updates: Partial<ReferenceStandard>,
    removedFields: (keyof ReferenceStandard)[] = []
  ): ReferenceStandard {
    const projected: ReferenceStandard = { ...base, ...updates };
    for (const field of removedFields) {
      delete (projected as Partial<ReferenceStandard>)[field];
    }
    return projected;
  }

  private publishStandardCacheProjection(projection: ReferenceStandard | null): void {
    if (!projection) return;
    this.cache._mergeAndSave([projection], []);
  }

  // ─── Singleton Listener via DeltaSync v2 ───────────────────────────────────

  /**
   * Subscribe vào singleton listener cho standard_requests.
   * Delegates to DeltaSyncService.startSingletonListener().
   * @returns Hàm unregister callback (KHÔNG hủy listener singleton)
   */
  startRequestsListener(callback: (requests: StandardRequest[]) => void): () => void {
    const isApprover = this.auth.canAssignStandards();
    const uid = this.auth.currentUser()?.uid;
    const roleKey = this._getRoleKey();
    if (!uid) { callback([]); return () => {}; }
    const scope = this.auth.getRequestScope();
    let prevPersonalSignature: string | null = null;

    return this.deltaSync.startSingletonListener<StandardRequest>({
      cacheKey: this._getCacheKey(roleKey),
      cursorKey: this._getCursorKey(roleKey),
      collectionPath: `artifacts/${this.fb.APP_ID}/standard_requests`,
      maxCacheSize: 1000,
      orderByField: 'createdAt',
      orderDirection: 'desc',
      queryConstraints: (!isApprover && uid) ? [where('requestedBy', '==', uid)] : [],
      // Only the all-requests view: a borrower reads just their own few rows.
      ...(isApprover ? { loadSeed: async () => await this.readSnapshots?.load<StandardRequest>('standard_requests') ?? null } : {})
    }, data => {
      if (scope !== this.auth.getRequestScope()) return;
      const normalized = data
        .filter(request => !request._isDeleted && (isApprover || request.requestedBy === uid))
        .map(request => ({ ...request, status: normalizeLegacyStandardRequestStatus(request.status) }));
      if (!isApprover && uid) {
        const nextSignature = normalized
          .filter(request => request.requestedBy === uid && !request.rolledBackAt)
          .map(request => `${request.id}:${request.standardId}:${request.status}`)
          .sort()
          .join('|');
        if (prevPersonalSignature !== null && prevPersonalSignature !== nextSignature) {
          this.cache.invalidateExpiryAlertCache();
        }
        prevPersonalSignature = nextSignature;
      }
      callback(normalized);
    });
  }

  /**
   * Đọc requests từ cache (0 Firestore reads).
   * Ưu tiên in-memory (singleton đang chạy) → fallback localStorage.
   */
  getRequestsFromCache(): StandardRequest[] {
    const roleKey = this._getRoleKey();
    const cacheKey = this._getCacheKey(roleKey);
    return (this.deltaSync.getMemCache<StandardRequest>(cacheKey)
      ?? this.deltaSync.getCache<StandardRequest>(cacheKey))
      .filter(request => !request._isDeleted)
      .map(request => ({ ...request, status: normalizeLegacyStandardRequestStatus(request.status) }));
  }

  /**
   * Reuse the singleton listener's initial read when a caller needs the full
   * request history for statistics. Returning null means that the listener is
   * not available/ready and the caller may fall back to a direct query.
   */
  async getRequestsFromListenerCache(): Promise<StandardRequest[] | null> {
    const cacheKey = this._getCacheKey(this._getRoleKey());
    if (!this.deltaSync.getSingletonStatus(cacheKey)) return null;
    if (!await this.deltaSync.waitForSingletonReady(cacheKey)) return null;
    if (cacheKey !== this._getCacheKey(this._getRoleKey()) || this.deltaSync.getCoverage(cacheKey) !== 'complete') return null;
    return this.getRequestsFromCache();
  }

  /**
   * @deprecated Dùng startRequestsListener() thay thế.
   */
  listenToRequests(callback: (requests: StandardRequest[]) => void): Unsubscribe {
    const unregister = this.startRequestsListener(callback);
    return unregister as unknown as Unsubscribe;
  }


  private readonly purchaseStreams = new Map<string,{
    callbacks: Set<(rows: PurchaseRequest[])=>void>;
    rows?: PurchaseRequest[];
    stop: Unsubscribe;
  }>();

  listenToPendingPurchaseRequests(callback: (reqs: PurchaseRequest[]) => void): Unsubscribe {
    if (!this.auth.currentUser() || !this.auth.canAssignStandards()) {
      callback([]);
      return () => {};
    }
    const scope = this.auth.getRequestScope();
    const subscriber = (rows: PurchaseRequest[]) => callback([...rows]);
    if (!this.purchaseStreams.has(scope)) {
      const path = 'artifacts/'+this.fb.APP_ID+'/purchase_requests';
      const pages = new Map<number,PurchaseRequest[]>();
      const stops = new Map<number,Unsubscribe>();
      const stream = {
        callbacks:new Set<(rows: PurchaseRequest[])=>void>(),
        rows:undefined as PurchaseRequest[]|undefined,
        stop:()=>{stops.forEach(stop=>stop());stops.clear();}
      };
      this.purchaseStreams.set(scope,stream);
      const listen = (index:number,after?:string) => {
        // Invalidate only pages whose lower boundary actually changed.
        const q=query(collection(this.fb.db,path),where('status','in',['PENDING','ORDERED']),
          orderBy(documentId()), ...(after ? [startAfter(after)] : []),limit(100));
        const stop=onSnapshot(q,{includeMetadataChanges:true},snap=>{
          if (stops.get(index)!==stop || scope!==this.auth.getRequestScope() ||
              !this.auth.canAssignStandards() || snap.metadata.fromCache) return;
          this.readMonitor.record('onSnapshot',path,snap.docChanges().length,{phase:'delta'});
          const previous=pages.get(index);
          const rows=snap.docs.map(row=>({...row.data(),id:row.id} as PurchaseRequest));
          pages.set(index,rows);
          if (rows.length<100 || previous?.at(-1)?.id!==rows.at(-1)?.id) {
            for(const [n,unsub] of stops) if(n>index){unsub();stops.delete(n);pages.delete(n);}
          }
          if(rows.length===100 && !stops.has(index+1)){
            stream.rows=undefined;
            listen(index+1,rows.at(-1)!.id);
            return;
          }
          if (pages.size!==stops.size) return;
          stream.rows=[...pages.values()].flat();
          stream.callbacks.forEach(fn=>fn(stream.rows!));
        }, error=>{
          if (stops.get(index)!==stop) return;
          stream.stop();
          this.purchaseStreams.delete(scope);
          stream.callbacks.forEach(fn=>fn([]));
          console.warn('Purchase requests listener stopped',error.code);
        });
        stops.set(index,stop);
      };
      listen(0);
    }
    const stream=this.purchaseStreams.get(scope)!;
    stream.callbacks.add(subscriber);
    if (stream.rows) subscriber(stream.rows);
    return ()=>{
      stream.callbacks.delete(subscriber);
      if (!stream.callbacks.size && this.purchaseStreams.get(scope)===stream) {
        stream.stop();
        this.purchaseStreams.delete(scope);
      }
    };
  }

  async getRequestsForExport(): Promise<StandardRequest[]> {
    const uid = this.auth.currentUser()?.uid;
    const isApprover = this.auth.canAssignStandards();
    if (!uid) throw new Error('Phiên đăng nhập không còn hợp lệ.');
    const path = `artifacts/${this.fb.APP_ID}/standard_requests`;
    const requests = await readExportHistory<StandardRequest>(this.fb.db, path,
      isApprover ? [] : [where('requestedBy', '==', uid)],
      size => this.readMonitor.record('getDocs', path, size));
    if (this.auth.currentUser()?.uid !== uid || this.auth.canAssignStandards() !== isApprover) {
      throw new Error('Phiên đăng nhập đã thay đổi. Vui lòng xuất lại.');
    }
    return requests.filter(r => !r._isDeleted)
      .map(r => ({ ...r, status: normalizeLegacyStandardRequestStatus(r.status) }));
  }

  async createRequest(request: StandardRequest, isAssign = false): Promise<void> {
    const currentUser = this.auth.currentUser();
    if (!currentUser) throw new Error('Phiên đăng nhập không còn hợp lệ.');
    if (isAssign && !this.auth.canHandOverStandards()) {
      throw new Error('Bạn không có quyền gán chuẩn trực tiếp.');
    }
    if (isAssign && !this.auth.canHandOverStandardTo(request.requestedBy)) {
      throw new Error('Bạn không thể tự gán chuẩn cho mình. Hãy nhờ người duyệt khác.');
    }
    if (!isAssign && !this.auth.hasPermission('standard_request')) {
      throw new Error('Bạn không có quyền đăng ký mượn chuẩn.');
    }
    if (!request.purpose?.trim()) throw new Error('Mục đích sử dụng là bắt buộc.');
    if (request.expectedAmount !== undefined && (
      !Number.isFinite(request.expectedAmount) || request.expectedAmount < 0
    )) {
      throw new Error('Lượng dự kiến phải là số không âm.');
    }
    if (isAssign && (!request.requestedBy || !request.requestedByName?.trim())) {
      throw new Error('Thiếu người được gán chuẩn.');
    }
    if (request.finalSopTags !== undefined) {
      throw new Error('Không được gửi finalSopTags khi tạo yêu cầu; Admin chỉ quyết định ở bước nhận trả.');
    }
    if (request.sopTags !== undefined) {
      await this.tagCatalog.refresh();
      request.sopTags = this.tagCatalog.assertSelectableKeys(request.sopTags, 'Nhãn yêu cầu');
      assertTagLimit(request.sopTags, MAX_RETURN_TAGS, 'Nhãn yêu cầu');
    }

    const reqRef = doc(collection(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_requests`));
    const activityRef = this.activityEvents.createRef();
    request.id = reqRef.id;
    request.createdAt = Date.now();
    request.updatedAt = Date.now();
    const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${request.standardId}`);
    let standardCacheProjection: ReferenceStandard | null = null;
    await runTransaction(this.fb.db, async transaction => {
      const stdDoc = await transaction.get(stdRef);
      if (!stdDoc.exists()) throw new Error('Chuẩn không tồn tại!');

      const standard = { ...stdDoc.data(), id: stdDoc.id } as ReferenceStandard;
      if (!isValidInternalId(standard.internal_id)) {
        throw new Error('Hồ sơ chuẩn chưa có Mã quản lý nội bộ hợp lệ. Hãy chạy công cụ Đồng bộ trước khi mượn/cấp.');
      }
      if (!canAssign(standard)) {
        throw new Error('Lô chuẩn không còn sẵn sàng để cấp (đang dùng, đã hết hoặc hết hạn).');
      }
      if (standard.has_pending_request) {
        throw new Error('Lô chuẩn đã có yêu cầu đang chờ duyệt.');
      }
      // FEFO là gợi ý (soft recommendation): UI đã hiển thị cảnh báo thứ tự ưu tiên,
      // nhưng không khóa cứng — người dùng được phép chọn lô bất kỳ còn sẵn sàng.

      const {
        finalSopTags: _finalSopTags,
        tagMergeStatus: _tagMergeStatus,
        tagMergeWarning: _tagMergeWarning,
        ...requestWithoutAdminDecision
      } = request;
      const trustedRequest: StandardRequest = {
        ...requestWithoutAdminDecision,
        standardId: standard.id,
        internalId: standard.internal_id,
        standardName: standard.name,
        lotNumber: standard.lot_number,
        requestedBy: isAssign ? request.requestedBy : currentUser.uid,
        requestedByName: isAssign
          ? request.requestedByName
          : (currentUser.displayName || currentUser.email || 'Người dùng'),
        status: isAssign ? 'IN_PROGRESS' : 'PENDING_APPROVAL',
        ...(isAssign ? {
          approvedBy: currentUser.uid,
          approvedByName: currentUser.displayName || currentUser.email || 'Quản trị viên',
          approvalDate: Date.now()
        } : {}),
        totalAmountUsed: 0,
        usageLogs: [],
        _isDeleted: false
      };
      // Older standards may lack a lot, CAS or manufacturer; Firestore refuses undefined fields.
      transaction.set(reqRef, sanitizeForFirebase({ ...trustedRequest, lastUpdated: serverTimestamp() }));
      transaction.update(stdRef, isAssign ? {
        status: 'IN_USE',
        current_holder: trustedRequest.requestedByName,
        current_holder_uid: trustedRequest.requestedBy,
        current_request_id: reqRef.id,
        has_pending_request: deleteField(),
        lastUpdated: serverTimestamp()
      } : {
        has_pending_request: true,
        lastUpdated: serverTimestamp()
      });
      if (isAssign) {
        standardCacheProjection = this.buildStandardCacheProjection(
          standard,
          {
            status: 'IN_USE',
            current_holder: trustedRequest.requestedByName,
            current_holder_uid: trustedRequest.requestedBy,
            current_request_id: reqRef.id,
          },
          ['has_pending_request']
        );
      } else {
        standardCacheProjection = this.buildStandardCacheProjection(standard, { has_pending_request: true });
      }

      const activityEvent = this.activityEvents.build({
        eventId: activityRef.id,
        action: isAssign ? 'ASSIGN_STANDARD' : 'REQUEST_STANDARD',
        details: isAssign
          ? `Gán chuẩn: ${trustedRequest.standardName} cho ${trustedRequest.requestedByName}`
          : `Yêu cầu chuẩn: ${trustedRequest.standardName}`,
        targetType: 'STANDARD',
        targetId: trustedRequest.standardId,
        targetName: trustedRequest.standardName,
        requestId: reqRef.id,
        metadata: {
          internalId: trustedRequest.internalId,
          requestedBy: trustedRequest.requestedBy,
          expectedAmount: trustedRequest.expectedAmount
        }
      });
      this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
    });

    this.publishStandardCacheProjection(standardCacheProjection);

    if (!isAssign) {
      await this.notificationCenter.publishActivityProjection(activityRef.id, {
        recipientUid: 'role:admin', senderUid: currentUser?.uid,
        senderName: currentUser?.displayName || 'Người dùng',
        type: 'BORROW_REQUEST', title: 'Yêu cầu mượn chuẩn',
        message: `${currentUser?.displayName || 'Ai đó'} vừa đăng ký mượn lô chuẩn ${request.standardName}.`,
        targetId: request.standardId, actionUrl: `/standards/${request.standardId}`,
        channels: ['inbox', 'push']
      });
    } else {
      if (currentUser.uid !== request.requestedBy) {
        await this.notificationCenter.publishActivityProjection(activityRef.id, {
          recipientUid: request.requestedBy,
          senderUid: currentUser.uid,
          senderName: currentUser.displayName || 'Quản trị viên',
          type: 'REQUEST_APPROVED', title: 'Được cấp chuẩn',
          message: `Quản trị viên đã trực tiếp cấp cho bạn lô chuẩn ${request.standardName}. Xin hãy bảo quản cẩn thận!`,
          targetId: request.standardId, actionUrl: `/standards/${request.standardId}`,
          channels: ['inbox', 'push']
        });
      } else {
        await this.notificationCenter.dispatchActivityProjectionIfEnabled(activityRef.id);
      }

      await this.notificationCenter.publishLegacyIfActivityProjectionDisabled({
        eventId: `standard-request:${request.id}:direct-assignment:admins`,
        recipientUid: 'role:admin', senderUid: currentUser.uid,
        senderName: currentUser.displayName || 'Quản trị viên',
        type: 'SYSTEM_INFO', title: 'Gán chuẩn trực tiếp',
        message: `Quản trị viên ${currentUser.displayName || currentUser.email || ''} vừa gán trực tiếp lô chuẩn ${request.standardName} cho ${request.requestedByName}.`,
        targetId: request.standardId, actionUrl: `/standards/${request.standardId}`,
        channels: ['inbox', 'push']
      });

    }
  }

  async updateRequestStatus(
    requestId: string,
    status: StandardRequestStatus,
    updates: Partial<StandardRequest> = {}
  ): Promise<void> {
    const currentUser = this.auth.currentUser();
    if (!currentUser) throw new Error('Phiên đăng nhập không còn hợp lệ.');
    if (updates.sopTags !== undefined) {
      await this.tagCatalog.refresh();
      const normalized = this.tagCatalog.assertSelectableKeys(updates.sopTags, 'Nhãn khi báo trả');
      assertTagLimit(normalized, MAX_RETURN_TAGS, 'Nhãn khi báo trả');
      // Normalize before entering the transaction so every write uses the
      // exact same canonical casing (e.g. SOP-9.16 is never lowercased).
      updates = { ...updates, sopTags: normalized };
    }
    const reqRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_requests/${requestId}`);
    const activityRef = this.activityEvents.createRef();
    let reqData: StandardRequest | null = null;

    await runTransaction(this.fb.db, async transaction => {
      const reqDoc = await transaction.get(reqRef);
      if (!reqDoc.exists()) throw new Error('Yêu cầu không tồn tại.');
      const freshRequest = { ...reqDoc.data(), id: reqDoc.id } as StandardRequest;
      if (freshRequest._isDeleted) throw new Error('Yêu cầu đã bị xóa.');

      const isOwner = freshRequest.requestedBy === currentUser.uid;
      const isApprover = this.auth.canAssignStandards();
      if (!isOwner && !isApprover) throw new Error('Bạn không có quyền cập nhật yêu cầu này.');
      if (status === 'REJECTED' && !this.auth.canHandOverStandards()) throw new Error('Chỉ người duyệt mới có thể từ chối yêu cầu.');
      assertStandardRequestTransition(freshRequest.status, status);

      const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${freshRequest.standardId}`);
      const stdDoc = await transaction.get(stdRef);
      const stockUnit = stdDoc.exists() ? ((stdDoc.data() as ReferenceStandard).unit || 'mg') : 'mg';
      const safeUpdates: Record<string, unknown> = {};

      if (isApprover) {
        for (const key of ['purpose', 'expectedAmount', 'rejectionReason'] as const) {
          if (updates[key] !== undefined) safeUpdates[key] = updates[key];
        }
      }
      if (status === 'PENDING_RETURN') {
        const reportedAmount = Number(updates.reportedAmountUsed ?? freshRequest.totalAmountUsed ?? 0);
        const reportedUnit = String(updates.reportedUnit || stockUnit);
        const reportedNormalized = normalizeNonNegativeStandardAmount(
          reportedAmount,
          reportedUnit,
          stockUnit,
          'Tổng lượng đã dùng'
        );
        const previouslyAccounted = Number(freshRequest.totalAmountUsed || 0);
        if (reportedNormalized + 1e-9 < previouslyAccounted) {
          throw new Error(`Tổng lượng báo trả không thể nhỏ hơn ${previouslyAccounted} ${stockUnit} đã ghi nhận trước đó.`);
        }
        safeUpdates['reportedAmountUsed'] = reportedAmount;
        safeUpdates['reportedUnit'] = reportedUnit;
        safeUpdates['reportedDepleted'] = Boolean(updates.reportedDepleted);
      } else if (status === 'IN_PROGRESS' &&
        (freshRequest.status === 'PENDING_RETURN' || freshRequest.status === 'PENDING_DEPLETION')) {
        safeUpdates['reportedAmountUsed'] = deleteField();
        safeUpdates['reportedUnit'] = deleteField();
        safeUpdates['reportedDepleted'] = deleteField();
      }

      // A normal staff return is allowed to carry an optional, catalog-backed
      // proposal. [] is intentional and means the staff member reset tags
      // before resubmitting the return.
      if (updates.sopTags !== undefined && (status === 'PENDING_RETURN' || status === 'IN_PROGRESS')) {
        safeUpdates['sopTags'] = updates.sopTags;
      }

      transaction.update(reqRef, {
        status,
        ...safeUpdates,
        updatedAt: Date.now(),
        lastUpdated: serverTimestamp()
      });
      if (status === 'REJECTED' && stdDoc.exists()) {
        transaction.update(stdRef, { has_pending_request: deleteField(), lastUpdated: serverTimestamp() });
      }
      reqData = { ...freshRequest, status, ...safeUpdates } as StandardRequest;

      const action = status === 'REJECTED'
        ? 'REJECT_STANDARD_REQUEST'
        : status === 'PENDING_RETURN'
          ? 'REPORT_RETURN_STANDARD'
          : 'UPDATE_STANDARD_REQUEST';
      const details = status === 'REJECTED'
        ? `Từ chối yêu cầu: ${freshRequest.standardName}`
        : status === 'PENDING_RETURN'
          ? `Báo cáo trả chuẩn: ${freshRequest.standardName}`
          : `Cập nhật yêu cầu: ${freshRequest.standardName} -> ${status}`;
      const activityEvent = this.activityEvents.build({
        eventId: activityRef.id,
        action,
        details,
        targetType: 'STANDARD',
        targetId: freshRequest.standardId,
        targetName: freshRequest.standardName,
        requestId,
        metadata: { oldStatus: freshRequest.status, newStatus: status }
      });
      this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
    });

    if (reqData) {
      if (status === 'REJECTED') {
        await this.notificationCenter.publishActivityProjection(activityRef.id, {
          recipientUid: (reqData as StandardRequest).requestedBy, senderUid: currentUser.uid,
          senderName: currentUser.displayName || 'Hệ thống',
          type: 'REQUEST_REJECTED', title: 'Yêu cầu bị từ chối',
          message: `Yêu cầu mượn lô chuẩn ${(reqData as StandardRequest).standardName} của bạn không được phê duyệt.`,
          targetId: (reqData as StandardRequest).standardId, actionUrl: `/standards/${(reqData as StandardRequest).standardId}`,
          channels: ['inbox', 'push']
        });
      } else if (status === 'PENDING_RETURN') {
        await this.notificationCenter.publishActivityProjection(activityRef.id, {
          recipientUid: 'role:admin', senderUid: currentUser.uid,
          senderName: currentUser.displayName || 'Người dùng',
          type: 'STANDARD_RETURN_PENDING', title: 'Chuẩn đang chờ nhận trả',
          message: `${(reqData as StandardRequest).requestedByName} đã báo trả lô chuẩn ${(reqData as StandardRequest).standardName}.`,
          targetId: (reqData as StandardRequest).standardId,
          actionUrl: `/standards/${(reqData as StandardRequest).standardId}`,
          channels: ['inbox', 'push']
        });
      }
    }
  }

  // ─── Dispense Standard ────────────────────────────────────────────────────────
  async dispenseStandard(
    requestId: string, standardId: string,
    approverId: string, approverName: string, isAssign = false,
    requestUpdates: Partial<Pick<StandardRequest, 'purpose' | 'expectedAmount'>> = {}
  ): Promise<void> {
    const currentUser = this.auth.currentUser();
    if (!currentUser || !this.auth.canHandOverStandards()) {
      throw new Error('Bạn không có quyền duyệt hoặc cấp chuẩn.');
    }
    const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${standardId}`);
    const reqRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_requests/${requestId}`);
    const activityRef = this.activityEvents.createRef();
    let reqData: StandardRequest | null = null;
    let standardCacheProjection: ReferenceStandard | null = null;
    await runTransaction(this.fb.db, async (transaction) => {
      const stdDoc = await transaction.get(stdRef);
      const reqDoc = await transaction.get(reqRef);
      if (!stdDoc.exists()) throw new Error('Chuẩn không tồn tại!');
      if (!reqDoc.exists()) throw new Error('Yêu cầu không tồn tại!');

      const stdData = stdDoc.data();
      const standard = { ...stdData, id: stdDoc.id } as ReferenceStandard;
      if (!canAssign(standard)) {
        throw new Error('Chuẩn đang được sử dụng, đã hết hoặc hết hạn!');
      }
      // FEFO là gợi ý (soft recommendation): bỏ qua kiểm tra thứ tự ưu tiên tại đây.
      // UI đã hiển thị cảnh báo và badge gợi ý — người dùng có quyền chọn lô bất kỳ còn sẵn sàng.

      reqData = reqDoc.data() as StandardRequest;
      if (reqData._isDeleted || reqData.standardId !== standardId || reqData.status !== 'PENDING_APPROVAL') {
        throw new Error('Yêu cầu không còn hợp lệ để cấp chuẩn!');
      }
      if (!this.auth.canHandOverStandardTo(reqData.requestedBy)) {
        throw new Error('Bạn không thể tự duyệt yêu cầu của mình. Hãy nhờ người duyệt khác.');
      }
      const approvedPurpose = requestUpdates.purpose === undefined
        ? reqData.purpose
        : requestUpdates.purpose.trim();
      if (!approvedPurpose) throw new Error('Mục đích sử dụng là bắt buộc.');
      const approvedExpectedAmount = requestUpdates.expectedAmount === undefined
        ? reqData.expectedAmount
        : requestUpdates.expectedAmount;
      if (approvedExpectedAmount !== undefined && approvedExpectedAmount !== null &&
        (!Number.isFinite(approvedExpectedAmount) || approvedExpectedAmount < 0)) {
        throw new Error('Lượng dự kiến phải là số không âm.');
      }
      assertStandardRequestTransition(reqData.status, 'IN_PROGRESS');
      transaction.update(stdRef, {
        status: 'IN_USE', current_holder: reqData.requestedByName,
        current_holder_uid: reqData.requestedBy, current_request_id: requestId,
        has_pending_request: deleteField(),
        lastUpdated: serverTimestamp()
      });
      standardCacheProjection = this.buildStandardCacheProjection(
        standard,
        {
          status: 'IN_USE',
          current_holder: reqData.requestedByName,
          current_holder_uid: reqData.requestedBy,
          current_request_id: requestId,
        },
        ['has_pending_request']
      );
      transaction.update(reqRef, {
        status: 'IN_PROGRESS', approvedBy: currentUser.uid,
        approvedByName: currentUser.displayName || currentUser.email || approverName || approverId,
        approvalDate: Date.now(),
        purpose: approvedPurpose,
        ...(approvedExpectedAmount === undefined ? {} : { expectedAmount: approvedExpectedAmount }),
        updatedAt: Date.now(), lastUpdated: serverTimestamp()
      });

      const activityEvent = this.activityEvents.build({
        eventId: activityRef.id,
        action: isAssign ? 'ASSIGN_STANDARD' : 'APPROVE_STANDARD_REQUEST',
        details: isAssign
          ? `Gán chuẩn: ${reqData.standardName} cho ${reqData.requestedByName}`
          : `Duyệt cấp chuẩn: ${reqData.standardName}`,
        targetType: 'STANDARD',
        targetId: standardId,
        targetName: reqData.standardName,
        requestId,
        metadata: { requestedBy: reqData.requestedBy }
      });
      this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
    });

    if (reqData) {
      if (!isAssign) {
        await this.notificationCenter.publishActivityProjection(activityRef.id, {
          recipientUid: (reqData as StandardRequest).requestedBy, senderUid: currentUser.uid,
          senderName: currentUser.displayName || 'Quản trị viên',
          type: 'REQUEST_APPROVED', title: 'Yêu cầu được duyệt',
          message: `Yêu cầu mượn lô chuẩn ${(reqData as StandardRequest).standardName} đã được phê duyệt. Xin hãy bảo quản cẩn thận!`,
          targetId: standardId, actionUrl: `/standards/${standardId}`,
          channels: ['inbox', 'push']
        });
      } else {
        // Send to the person who received it
        if (currentUser.uid !== (reqData as StandardRequest).requestedBy) {
          await this.notificationCenter.publishActivityProjection(activityRef.id, {
            recipientUid: (reqData as StandardRequest).requestedBy, senderUid: currentUser.uid,
            senderName: currentUser.displayName || 'Quản trị viên',
            type: 'REQUEST_APPROVED', title: 'Được cấp chuẩn',
            message: `Quản trị viên đã trực tiếp cấp cho bạn lô chuẩn ${(reqData as StandardRequest).standardName}. Xin hãy bảo quản cẩn thận!`,
            targetId: standardId, actionUrl: `/standards/${standardId}`,
            channels: ['inbox', 'push']
          });
        } else {
          await this.notificationCenter.dispatchActivityProjectionIfEnabled(activityRef.id);
        }
        
        // Also send to all admins (manager) so they know a standard was assigned, 
        // and so the person testing can see the notification themselves.
        await this.notificationCenter.publishLegacyIfActivityProjectionDisabled({
          eventId: `standard-request:${requestId}:direct-assignment:admins`,
          recipientUid: 'role:admin', senderUid: currentUser.uid,
          senderName: currentUser.displayName || 'Quản trị viên',
          type: 'SYSTEM_INFO', title: 'Gán chuẩn trực tiếp',
          message: `Quản trị viên ${currentUser.displayName} vừa gán trực tiếp lô chuẩn ${(reqData as StandardRequest).standardName} cho ${(reqData as StandardRequest).requestedByName}.`,
          targetId: standardId, actionUrl: `/standards/${standardId}`,
          channels: ['inbox', 'push']
        });
      }
    }

    // Tự động từ chối các request PENDING_APPROVAL còn sót cho cùng chuẩn
    // (ngăn UI hiển thị cùng 1 chuẩn vừa "Chờ duyệt" vừa "Đang dùng")
    try {
      const staleQuery = query(
        collection(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_requests`),
        where('standardId', '==', standardId),
        where('status', '==', 'PENDING_APPROVAL')
      );
      const staleSnap = await getDocs(staleQuery);
      if (!staleSnap.empty) {
        for (const candidate of staleSnap.docs) {
          if (candidate.id === requestId) continue;
          await runTransaction(this.fb.db, async tx => {
            const owner = await tx.get(stdRef);
            const row = await tx.get(candidate.ref);
            if (owner.get('current_request_id') !== requestId || !row.exists()
              || row.get('standardId') !== standardId || row.get('status') !== 'PENDING_APPROVAL'
              || row.get('_isDeleted')) return;
            tx.update(candidate.ref, {
              status:'REJECTED', rejectionReason:'Chuẩn đã được cấp cho người khác.',
              updatedAt:Date.now(), lastUpdated:serverTimestamp()
            });
          });
        }
      }
    } catch (e) { console.warn('[StandardRequestService] cleanup stale requests failed:', e); }

    // Transaction đã đọc document chuẩn mới nhất; dùng projection vừa commit để
    // cập nhật cache ngay, tránh thêm 1 getDoc chỉ để đọc lại chính document đó.
    this.publishStandardCacheProjection(standardCacheProjection);
  }

  // ─── Return Standard ──────────────────────────────────────────────────────────
  async returnStandard(
    requestId: string, standardId: string,
    receiverId: string, receiverName: string,
    isDepleted = false, amountUsed?: number, unit?: string, disposalReason?: string,
    finalSopTags?: string[]
  ): Promise<ReturnStandardResult> {
    const currentUser = this.auth.currentUser();
    if (!currentUser || !this.auth.canAssignStandards()) {
      throw new Error('Bạn không có quyền xác nhận nhận lại chuẩn.');
    }
    if (finalSopTags !== undefined) {
      await this.tagCatalog.refresh();
      // A proposal can remain valid even if its source SOP/group was archived
      // while the request was waiting for Admin. The request-specific
      // existing-key exception is applied after reading the request below.
      finalSopTags = normalizeTagKeysStrict(finalSopTags, 'Nhãn Admin xác nhận');
      assertTagLimit(finalSopTags, MAX_RETURN_TAGS, 'Nhãn Admin xác nhận');
    }
    const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${standardId}`);
    const reqRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_requests/${requestId}`);
    const activityRef = this.activityEvents.createRef();
    let reqData: StandardRequest | null = null;
    let returnResult: ReturnStandardResult = { tagMergeStatus: 'NOT_REQUESTED' };
    let standardCacheProjection: ReferenceStandard | null = null;

    await runTransaction(this.fb.db, async (transaction) => {
      const stdDoc = await transaction.get(stdRef);
      const reqDoc = await transaction.get(reqRef);
      if (!stdDoc.exists()) throw new Error('Chuẩn không tồn tại!');
      if (!reqDoc.exists()) throw new Error('Yêu cầu không tồn tại!');

      const stdData = stdDoc.data() as ReferenceStandard;
      reqData = reqDoc.data() as StandardRequest;

      if (reqData.standardId !== standardId || !canCompleteStandardReturn(reqData.status)) {
        throw new Error('Yêu cầu không còn hợp lệ để nhận lại chuẩn.');
      }
      if (stdData.current_request_id !== requestId || stdData.current_holder_uid !== reqData.requestedBy) {
        throw new Error('Chuẩn không còn được cấp theo yêu cầu này.');
      }

      if (finalSopTags !== undefined) {
        finalSopTags = this.tagCatalog.assertKnownOrExistingKeys(
          finalSopTags,
          reqData.sopTags || [],
          'Nhãn Admin xác nhận'
        );
      }

      let tagMerge: ReturnType<typeof resolveReturnTagMerge> = {
        standardTags: sanitizeLegacyTagKeys(stdData.sop_tags),
        status: 'NOT_REQUESTED',
      };
      if (finalSopTags !== undefined) {
        tagMerge = resolveReturnTagMerge(stdData.sop_tags, finalSopTags);
      }
      returnResult = {
        tagMergeStatus: tagMerge.status,
        ...(tagMerge.warning ? { tagMergeWarning: tagMerge.warning } : {}),
      };

      const stockUnit = stdData.unit || 'mg';
      const currentLogs = (reqData.usageLogs || []).filter(log => !log._isDeleted);
      const previouslyAccounted = Number(reqData.totalAmountUsed || 0);
      const enteredTotal = amountUsed ?? reqData.reportedAmountUsed ?? previouslyAccounted;
      const finalUnit = amountUsed !== undefined
        ? (unit || stockUnit)
        : (reqData.reportedAmountUsed !== undefined ? (reqData.reportedUnit || stockUnit) : stockUnit);
      const confirmedTotal = normalizeNonNegativeStandardAmount(
        enteredTotal,
        finalUnit,
        stockUnit,
        'Tổng lượng đã dùng'
      );
      const reconciliation = reconcileStandardReturn(
        stdData.current_amount || 0,
        previouslyAccounted,
        confirmedTotal,
        isDepleted
      );
      const { adjustmentAmount, disposalAmount, remainingAmount: newAmount } = reconciliation;

      const standardUpdate: Record<string, any> = {
        status: isDepleted || newAmount <= 0 ? 'DEPLETED' : 'AVAILABLE',
        current_amount: newAmount,
        current_holder: deleteField(), current_holder_uid: deleteField(),
        current_request_id: deleteField(), lastUpdated: serverTimestamp()
      };
      if (tagMerge.status === 'MERGED') standardUpdate['sop_tags'] = tagMerge.standardTags;
      transaction.update(stdRef, standardUpdate);
      standardCacheProjection = this.buildStandardCacheProjection(
        { ...stdData, id: stdDoc.id } as ReferenceStandard,
        {
          status: isDepleted || newAmount <= 0 ? 'DEPLETED' : 'AVAILABLE',
          current_amount: newAmount,
          ...(tagMerge.status === 'MERGED' ? { sop_tags: tagMerge.standardTags } : {}),
        },
        ['current_holder', 'current_holder_uid', 'current_request_id']
      );

      const reqUpdateData: Record<string, any> = {
        status: 'COMPLETED', returnDate: Date.now(),
        receivedBy: currentUser.uid,
        receivedByName: currentUser.displayName || currentUser.email || receiverName || receiverId,
        updatedAt: Date.now()
      };
      if (finalSopTags !== undefined) {
        reqUpdateData['finalSopTags'] = finalSopTags;
        reqUpdateData['tagMergeStatus'] = tagMerge.status;
        if (tagMerge.warning) reqUpdateData['tagMergeWarning'] = tagMerge.warning;
        else reqUpdateData['tagMergeWarning'] = deleteField();
      }
      if (disposalReason) reqUpdateData['disposalReason'] = disposalReason;

      const appendedLogs: UsageLog[] = [];
      const appendLog = (normalizedAmount: number, purpose: string) => {
        if (normalizedAmount <= 1e-9) return;
        const newLogRef = doc(collection(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${standardId}/logs`));
        const log: UsageLog = sanitizeForFirebase({
          id: newLogRef.id,
          timestamp: Date.now(),
          date: new Date().toISOString(),
          user: reqData!.requestedByName || receiverName,
          userId: reqData!.requestedBy,
          amount_used: normalizedAmount,
          unit: stockUnit,
          normalized_amount: normalizedAmount,
          normalized_unit: stockUnit,
          purpose,
          standardId,
          standardName: stdData.name,
          lotNumber: stdData.lot_number,
          cas_number: stdData.cas_number,
          internalId: stdData.internal_id,
          manufacturer: stdData.manufacturer,
          requestId
        });
        appendedLogs.push(log);
        transaction.set(newLogRef, log);
        transaction.set(
          doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages/${log.id}`),
          { ...log, lastUpdated: serverTimestamp() }
        );
      };
      appendLog(adjustmentAmount, reqData.purpose || 'Điều chỉnh lượng dùng khi hoàn trả');
      appendLog(disposalAmount, disposalReason || reqData.disposalReason || 'Xác nhận sử dụng hết / tiêu hủy phần còn lại');
      if (appendedLogs.length) reqUpdateData['usageLogs'] = [...currentLogs, ...appendedLogs];

      reqUpdateData['totalAmountUsed'] = reconciliation.accountedTotal;
      reqUpdateData['confirmedAmountUsed'] = confirmedTotal;
      reqUpdateData['confirmedUnit'] = stockUnit;
      reqUpdateData['lastUpdated'] = serverTimestamp();
      transaction.update(reqRef, reqUpdateData);

      const activityEvent = this.activityEvents.build({
        eventId: activityRef.id,
        action: 'RETURN_STANDARD',
        details: `Nhận lại chuẩn: ${reqData.standardName}`,
        targetType: 'STANDARD',
        targetId: standardId,
        targetName: reqData.standardName,
        requestId,
        metadata: {
          oldValue: stdData.current_amount || 0,
          newValue: newAmount,
          unit: stockUnit,
          isDepleted,
          adjustmentAmount,
          disposalAmount
        }
      });
      this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
    });
    await this.notificationCenter.dispatchActivityProjectionIfEnabled(activityRef.id);
    this.publishStandardCacheProjection(standardCacheProjection);
    return returnResult;
  }

  // ─── Hard Delete Request ──────────────────────────────────────────────────────
  async hardDeleteRequest(request: StandardRequest): Promise<void> {
    const currentUser = this.auth.currentUser();
    if (!currentUser || !this.auth.canDeleteStandardLogs()) {
      throw new Error('Bạn không có quyền xóa lịch sử yêu cầu chuẩn.');
    }
    if (!request.id) throw new Error('Yêu cầu không có mã định danh.');
    const reqRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_requests/${request.id}`);
    const activityRef = this.activityEvents.createRef();
    let didRollback = false;
    let freshRequest: StandardRequest | null = null;

    await runTransaction(this.fb.db, async (transaction) => {
      const reqDoc = await transaction.get(reqRef);
      if (!reqDoc.exists()) return;
      freshRequest = { ...reqDoc.data(), id: reqDoc.id } as StandardRequest;
      if (freshRequest._isDeleted || freshRequest.rolledBackAt) return;
      if ((freshRequest.usageLogs || []).length > 200) {
        throw new Error('Yêu cầu có quá nhiều nhật ký để hoàn tác an toàn trong một giao dịch.');
      }

      const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${freshRequest.standardId}`);
      const stdDoc = await transaction.get(stdRef);

      if (stdDoc.exists()) {
        const stdData = stdDoc.data() as ReferenceStandard;
        const stockUnit = stdData.unit || 'mg';
        let newAmount = stdData.current_amount || 0;
        const updates: Record<string, any> = { lastUpdated: serverTimestamp() };

        if (freshRequest.totalAmountUsed > 0) {
          let amountToRestore = 0;
          (freshRequest.usageLogs || []).filter(log => !log._isDeleted).forEach(log => {
            const standardized = log.normalized_unit === stockUnit && Number.isFinite(log.normalized_amount)
              ? Number(log.normalized_amount)
              : getStandardizedAmount(log.amount_used, log.unit || stockUnit, stockUnit);
            if (standardized !== null && Number.isFinite(standardized) && standardized > 0) {
              amountToRestore += standardized;
            }
          });
          if (amountToRestore > 0) {
            newAmount += amountToRestore;
            updates['current_amount'] = newAmount;
            if (stdData.status === 'DEPLETED' && newAmount > 0) updates['status'] = 'AVAILABLE';
          }
        }

        if (stdData.current_request_id === freshRequest.id) {
          updates['status'] = 'AVAILABLE';
          updates['current_holder'] = deleteField();
          updates['current_holder_uid'] = deleteField();
          updates['current_request_id'] = deleteField();
        }
        if (freshRequest.status === 'PENDING_APPROVAL') {
          updates['has_pending_request'] = deleteField();
        }
        transaction.update(stdRef, updates);

        (freshRequest.usageLogs || []).filter(log => !log._isDeleted).forEach(log => {
          if (log.id) {
            const logRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${freshRequest!.standardId}/logs/${log.id}`);
            transaction.set(logRef, {
              _isDeleted: true,
              rolledBackAt: Date.now(),
              rolledBackBy: currentUser.uid,
              lastUpdated: serverTimestamp()
            }, { merge: true });
            const globalLogRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages/${log.id}`);
            transaction.set(globalLogRef, {
              _isDeleted: true,
              rolledBackAt: Date.now(),
              rolledBackBy: currentUser.uid,
              lastUpdated: serverTimestamp()
            }, { merge: true });
          }
        });
      }

      const deletedStatus = freshRequest.status === 'PENDING_APPROVAL' ? 'REJECTED' : freshRequest.status;
      transaction.update(reqRef, {
        _isDeleted: true,
        status: deletedStatus,
        rolledBackAt: Date.now(),
        rolledBackBy: currentUser.uid,
        lastUpdated: serverTimestamp()
      });
      const activityEvent = this.activityEvents.build({
        eventId: activityRef.id,
        action: 'HARD_DELETE_REQUEST',
        details: `Hoàn tác lịch sử yêu cầu: ${freshRequest.standardName} (Người yêu cầu: ${freshRequest.requestedByName})`,
        targetType: 'STANDARD',
        targetId: freshRequest.standardId,
        targetName: freshRequest.standardName,
        requestId: request.id,
        metadata: {
          oldStatus: freshRequest.status,
          requestedBy: freshRequest.requestedBy,
          usageCount: (freshRequest.usageLogs || []).filter(log => !log._isDeleted).length
        }
      });
      this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
      didRollback = true;
    });

    this.deltaSync.mergeSingletonCache<StandardRequest>(
      this._getCacheKey(this._getRoleKey()),
      [],
      [request.id]
    );
  }

  // ─── Purchase Requests ────────────────────────────────────────────────────────
  async createPurchaseRequest(req: Partial<PurchaseRequest>): Promise<string> {
    const currentUser = this.auth.currentUser();
    if (!currentUser) throw new Error('Phiên đăng nhập không còn hợp lệ.');
    if (!this.auth.hasPermission('standard_request') && !this.auth.canAssignStandards()) {
      throw new Error('Bạn không có quyền tạo yêu cầu mua chuẩn.');
    }
    if (!req.standardId) throw new Error('Thiếu mã chuẩn cần mua.');
    if (!req.expectedAmount?.trim()) throw new Error('Số lượng cần mua là bắt buộc.');
    if (req.priority && !['NORMAL', 'HIGH'].includes(req.priority)) throw new Error('Mức ưu tiên không hợp lệ.');
    const id = doc(collection(this.fb.db, 'artifacts')).id;
    const reqRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/purchase_requests/${id}`);
    const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${req.standardId}`);
    await runTransaction(this.fb.db, async (transaction) => {
      const stdDoc = await transaction.get(stdRef);
      if (!stdDoc.exists()) throw new Error('Chuẩn không tồn tại.');
      const standard = { ...stdDoc.data(), id: stdDoc.id } as ReferenceStandard;
      if (!isValidInternalId(standard.internal_id)) {
        throw new Error('Hồ sơ chuẩn chưa có Mã quản lý nội bộ hợp lệ. Hãy chạy công cụ Đồng bộ trước khi tạo yêu cầu mua.');
      }
      if (standard.restock_requested) throw new Error('Chuẩn này đã có yêu cầu mua đang xử lý.');
      const newReq: PurchaseRequest = {
        ...req,
        id,
        standardId: standard.id,
        internalId: standard.internal_id,
        standardName: standard.name,
        manufacturer: standard.manufacturer,
        product_code: standard.product_code,
        lot_number: standard.lot_number,
        requestedBy: currentUser.uid,
        requestedByName: currentUser.displayName || currentUser.email || 'Người dùng',
        requestDate: Date.now(),
        status: 'PENDING'
      } as PurchaseRequest;
      transaction.set(reqRef, { ...newReq, lastUpdated: serverTimestamp() });
      transaction.update(stdRef, { restock_requested: true, lastUpdated: serverTimestamp() });
    });
    return id;
  }

  async completePurchaseRequest(reqId: string, stdId: string, processedBy: string, processedByName: string): Promise<void> {
    const currentUser = this.auth.currentUser();
    if (!currentUser || !this.auth.canAssignStandards()) {
      throw new Error('Bạn không có quyền hoàn tất yêu cầu mua chuẩn.');
    }
    const reqRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/purchase_requests/${reqId}`);
    const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}`);
    await runTransaction(this.fb.db, async transaction => {
      const reqDoc = await transaction.get(reqRef);
      const stdDoc = await transaction.get(stdRef);
      if (!reqDoc.exists() || !stdDoc.exists()) throw new Error('Yêu cầu mua hoặc chuẩn không tồn tại.');
      const freshRequest = reqDoc.data() as PurchaseRequest;
      if (freshRequest.standardId !== stdId) throw new Error('Yêu cầu mua không thuộc chuẩn đã chọn.');
      assertPurchaseRequestTransition(freshRequest.status, 'COMPLETED');
      transaction.update(reqRef, {
        status: 'COMPLETED',
        processedDate: Date.now(),
        processedBy: currentUser.uid,
        processedByName: currentUser.displayName || currentUser.email || processedByName || processedBy,
        lastUpdated: serverTimestamp()
      });
      transaction.update(stdRef, { restock_requested: false, lastUpdated: serverTimestamp() });
    });
  }

  async updatePurchaseRequestStatus(
    reqId: string,
    stdId: string,
    status: Extract<PurchaseRequestStatus, 'ORDERED' | 'REJECTED'>
  ): Promise<void> {
    const currentUser = this.auth.currentUser();
    if (!currentUser || !this.auth.canAssignStandards()) {
      throw new Error('Bạn không có quyền xử lý yêu cầu mua chuẩn.');
    }
    const reqRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/purchase_requests/${reqId}`);
    const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}`);
    await runTransaction(this.fb.db, async transaction => {
      const reqDoc = await transaction.get(reqRef);
      const stdDoc = await transaction.get(stdRef);
      if (!reqDoc.exists() || !stdDoc.exists()) throw new Error('Yêu cầu mua hoặc chuẩn không tồn tại.');
      const request = reqDoc.data() as PurchaseRequest;
      if (request.standardId !== stdId) throw new Error('Yêu cầu mua không thuộc chuẩn đã chọn.');
      assertPurchaseRequestTransition(request.status, status);
      transaction.update(reqRef, {
        status,
        processedBy: currentUser.uid,
        processedByName: currentUser.displayName || currentUser.email || 'Người xử lý',
        processedDate: Date.now(),
        lastUpdated: serverTimestamp()
      });
      transaction.update(stdRef, {
        restock_requested: status === 'ORDERED',
        lastUpdated: serverTimestamp()
      });
    });
  }
}
