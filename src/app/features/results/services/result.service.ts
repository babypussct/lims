import { Injectable, inject } from '@angular/core';
import { FirebaseService as CoreFirebaseService } from '../../../core/services/firebase.service';
import { AuthService } from '../../../core/services/auth.service';
import { FirestoreReadMonitor } from '../../../core/services/firestore-read-monitor.service';
import { doc, getDoc, getDocFromServer, updateDoc, collection, query, orderBy, limit, getDocs, getDocsFromServer, setDoc, deleteDoc, deleteField, onSnapshot, serverTimestamp, writeBatch, runTransaction, DocumentSnapshot, DocumentReference, DocumentData, SetOptions, Transaction } from 'firebase/firestore';
import { AnalysisResultDraft } from '../../../core/models/analysis-result.model';
import { ReportService, GenerateReportPayload } from '../../../core/services/report.service';
import { ToastService } from '../../../core/services/toast.service';
import { DailyChecklistMaterializerService } from '../../../core/services/daily-checklist-materializer.service';
import { ActivityEventService } from '../../../core/services/activity-event.service';
import { NotificationCenterService } from '../../../core/services/notification-center.service';
import { Request } from '../../../core/models/request.model';
import { DailyChecklistEntry } from '../../../core/models/daily-checklist.model';
import { buildDailyChecklistEntry } from '../../../core/utils/daily-checklist-projection';
import { buildGeneratePdfRequestId, publicationInputSignature, publicationRevision, stableStringify } from './report-request-id';
import { ReportPublicationJob, publicationJobDigest, publicationJobPayload, assertPublicationJobSize } from './report-publication-job';
import { capturePublishedValues } from '../../../shared/utils/published-report-values';
import { getSafeGoogleUrl, sanitizeReportMapUrls } from '../../../shared/utils/report-url';
import {
  buildReportCoverage,
  haveReportInputsChanged,
  invalidatePublishedReports,
  isBatchReportComplete
} from '../report-completion.utils';
import {
  canUserEditResults,
  evaluateResultWriteGuard,
  isRunActivelyLockedByOthers,
  ResultEditCapability,
  ResultWriteOperation
} from './result-write-guard';
import { QcSpikeArchiveFlagsService } from '../../quality-control/archive/qc-spike-archive-flags.service';
import { ReadPathFlagsService } from '../../../core/services/read-path-flags.service';
import { nextFreeVersion, scannedHistory, targetedHistory, type PublicationHistoryReader } from './publication-history';
import {
  applyDocMutation,
  applyQcSpikeCaptureInTransaction,
  createMutationId,
  pairFromTransactionSnapshots,
  pairFromVerifiedData,
  prepareQcSpikeCaptureInTransaction,
  type TransactionCaptureInput,
} from '../../quality-control/archive/qc-spike-capture';

export interface AcquireLockResult {
  acquired: boolean;
  reason?: 'no_permission' | 'not_found' | 'completed' | 'locked_by_others' | 'conflict' | 'error';
  lockedByName?: string;
}

@Injectable({
  providedIn: 'root'
})
export class ResultService {
  private fb = inject(CoreFirebaseService);
  private auth = inject(AuthService);
  private reportService = inject(ReportService);
  private toast = inject(ToastService);
  private dailyChecklistMaterializer = inject(DailyChecklistMaterializerService);
  private activityEvents = inject(ActivityEventService);
  private notificationCenter = inject(NotificationCenterService);
  private readMonitor = inject(FirestoreReadMonitor);
  private qcArchiveFlags = inject(QcSpikeArchiveFlagsService);
  private readPaths = inject(ReadPathFlagsService);

  private getDocRef(requestId: string) {
    // Tái sử dụng collection 'requests' để có đầy đủ quyền đọc/ghi trên Production
    return doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', requestId);
  }

  private getPublicationJobRef(requestId: string) {
    return doc(this.getDocRef(requestId), 'publication_jobs', 'active');
  }

  async getPendingPublication(requestId: string): Promise<ReportPublicationJob | null> {
    const snap = await getDocFromServer(this.getPublicationJobRef(requestId));
    const job = snap.data() as ReportPublicationJob | undefined;
    return job?.state === 'pending' ? job : null;
  }

  /** Retain the complete expired job as an immutable audit record before releasing the active slot. */
  async abandonExpiredPublication(requestId: string, expectedJobId: string): Promise<void> {
    const uid = this.auth.currentUserUid();
    if (!uid) throw new Error('Phiên đăng nhập không hợp lệ.');
    const activeRef = this.getPublicationJobRef(requestId);
    await runTransaction(this.fb.db, async transaction => {
      const job = (await transaction.get(activeRef)).data() as ReportPublicationJob | undefined;
      if (!job || job.state !== 'pending' || job.requestId !== expectedJobId || Date.now() - job.createdAt.toMillis() <= 86_400_000) {
        throw new Error('Giao dịch đã thay đổi hoặc chưa quá 24 giờ.');
      }
      if (job.ownerUid !== uid && !this.auth.isManager()) throw new Error('Chỉ người tạo giao dịch hoặc quản lý mới có thể kết thúc giao dịch này.');
      const archiveRef = doc(this.getDocRef(requestId), 'publication_jobs', job.requestId);
      if ((await transaction.get(archiveRef)).exists()) throw new Error('Giao dịch đã có bản ghi lưu trữ.');
      const abandoned = { ...job, state: 'abandoned', abandonedAt: serverTimestamp(), abandonedBy: uid };
      transaction.set(archiveRef, abandoned);
      transaction.update(activeRef, { state: 'abandoned', abandonedAt: serverTimestamp(), abandonedBy: uid });
    });
  }

  private getEditCapability(): ResultEditCapability {
    return {
      isManager: this.auth.isManager(),
      canRunBatch: this.auth.canRunBatch(),
      canApprove: this.auth.canApprove(),
      permissions: this.auth.userPermissions()
    };
  }

  private assertWriteAllowed(
    run: any,
    operation: ResultWriteOperation,
    draftStatus?: string | null,
    showToast = true
  ): boolean {
    const guard = evaluateResultWriteGuard({
      capability: this.getEditCapability(),
      userEmail: this.auth.currentUser()?.email,
      run,
      draftStatus,
      operation
    });
    if (!guard.allowed && showToast && guard.reason) {
      this.toast.show(guard.reason, 'error');
    }
    return guard.allowed;
  }

  async deleteVirtualMaster(masterId: string): Promise<boolean> {
    try {
      const metaRef = this.getDocRef(masterId);
      const detailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', masterId);
      
      const metaSnap = await getDoc(metaRef);
      if (!metaSnap.exists()) {
        throw new Error('Mẻ gộp không tồn tại');
      }
      const data = metaSnap.data();
      if (!this.assertWriteAllowed({ id: masterId, ...data }, 'delete_master', data['status'])) {
        return false;
      }

      const childIds: string[] = data['childRequestIds'] || [];
      const childUnlinkPatch = {
        parentMasterId: deleteField(),
        lastUpdated: serverTimestamp()
      };
      const masterDeletePatch = {
        _isDeleted: true,
        status: 'REJECTED',
        lastUpdated: serverTimestamp()
      };
      if (this.qcArchiveFlags?.captureEnabled?.() === true) {
        const mutationId = createMutationId('delete-master');
        const capturedAt = new Date().toISOString();
        const actorUid = this.auth.currentUser()?.uid || '';
        await runTransaction(this.fb.db, async transaction => {
          const [freshMasterSnap, freshMasterDetailSnap] = await Promise.all([
            transaction.get(metaRef),
            transaction.get(detailRef),
          ]);
          if (!freshMasterSnap.exists()) throw new Error('Mẻ gộp không tồn tại');
          const freshMaster = freshMasterSnap.data();
          if (!this.assertWriteAllowed({ id: masterId, ...freshMaster }, 'delete_master', freshMaster['status'])) {
            throw new Error('Không đủ quyền xóa mẻ gộp.');
          }
          const freshChildIds: string[] = freshMaster['childRequestIds'] || [];
          const childEntries = await Promise.all(freshChildIds.map(async childId => {
            const cRef = this.getDocRef(childId);
            const cDetailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', childId);
            const [cMetaSnap, cDetailSnap] = await Promise.all([transaction.get(cRef), transaction.get(cDetailRef)]);
            return { childId, cRef, cMetaSnap, cDetailSnap };
          }));
          const changes: TransactionCaptureInput[] = [{
            requestId: masterId,
            before: pairFromTransactionSnapshots(masterId, freshMasterSnap, freshMasterDetailSnap),
            after: pairFromVerifiedData(
              masterId,
              applyDocMutation(freshMaster, masterDeletePatch, 'update'),
              null,
            ),
          }];
          for (const child of childEntries) {
            if (!child.cMetaSnap.exists()) continue;
            changes.push({
              requestId: child.childId,
              before: pairFromTransactionSnapshots(child.childId, child.cMetaSnap, child.cDetailSnap),
              after: pairFromVerifiedData(
                child.childId,
                applyDocMutation(child.cMetaSnap.data(), childUnlinkPatch, 'update'),
                child.cDetailSnap.exists() ? child.cDetailSnap.data() : null,
              ),
            });
          }
          const stagedCapture = await prepareQcSpikeCaptureInTransaction(this.fb.db, transaction, {
            appId: this.fb.APP_ID,
            actorUid,
            mutationId,
            capturedAt,
            changes,
          });
          for (const child of childEntries) {
            if (child.cMetaSnap.exists()) transaction.update(child.cRef, childUnlinkPatch);
          }
          transaction.update(metaRef, masterDeletePatch);
          transaction.delete(detailRef);
          applyQcSpikeCaptureInTransaction(this.fb.db, transaction, this.fb.APP_ID, stagedCapture);
        });
      } else {
        const batch = writeBatch(this.fb.db);

        // Xóa reference parentMasterId trên các mẻ con
        for (const childId of childIds) {
          const childRef = this.getDocRef(childId);
          batch.update(childRef, childUnlinkPatch);
        }

        // Xóa document của mẻ gộp (dùng soft-delete để tương thích với DeltaSync)
        batch.update(metaRef, masterDeletePatch);
        batch.delete(detailRef);

        await batch.commit();
      }

      await this.logActivity(
        'DELETE_VIRTUAL_MASTER',
        `Đã gỡ gộp và xóa mẻ ảo: ${masterId}`,
        masterId,
        data['sopId'] || '',
        data['sopName'] || ''
      );

      this.toast.show('Đã gỡ gộp và xóa mẻ ảo thành công!', 'success');
      return true;
    } catch (e: any) {
      console.error(e);
      console.error('[ResultService] Không thể xóa mẻ gộp:', e);
      this.toast.show('Không thể xóa dữ liệu. Vui lòng thử lại.', 'error');
      return false;
    }
  }

  private async logActivity(
    action: string,
    details: string,
    requestId: string,
    sopId: string,
    sopName: string,
    metadata: Record<string, unknown> = {}
  ): Promise<string | null> {
    try {
      const event = this.activityEvents.build({
        action,
        details,
        targetType: 'REQUEST',
        targetId: requestId,
        targetName: sopName,
        requestId,
        printable: false,
        metadata: { sopId, ...metadata },
        legacyFields: {
          sopId,
          printData: {
            sop: {
              id: sopId,
              name: sopName
            }
          }
        }
      });
      await this.activityEvents.write(event);
      return event.eventId;
    } catch (e) {
      console.error('Lỗi khi ghi nhật ký hoạt động kết quả:', e);
      return null;
    }
  }

  private async autoHealVirtualMaster(masterId: string, masterData: any): Promise<void> {
    if (!masterData.childRequestIds || masterData.childRequestIds.length === 0) return;
    
    console.log(`[AutoHeal] Bắt đầu vá dữ liệu targetIds cho mẻ gộp ảo: ${masterId}`);
    try {
      const allTargetIds = new Set<string>();
      const combinedSampleTargetMap: Record<string, string[]> = {};
      const combinedTargetNames: Record<string, string> = {};
      
      const childPromises = masterData.childRequestIds.map((id: string) => getDoc(this.getDocRef(id)));
      const childSnaps = await Promise.all(childPromises);
      
      childSnaps.forEach(snap => {
        if (snap.exists()) {
          const r = snap.data() as any;
          if (r['targetIds']) {
            r['targetIds'].forEach((t: string) => allTargetIds.add(t));
          }
          const rTargetNames = r['targetNames'] || r['inputs']?.['targetNames'];
          if (rTargetNames) {
            Object.entries(rTargetNames).forEach(([targetId, targetName]) => {
              if (targetName !== null && targetName !== undefined) {
                combinedTargetNames[targetId] = String(targetName);
              }
            });
          }
          const rMap = r['sampleTargetMap'] || r['inputs']?.['sampleTargetMap'];
          if (rMap) {
            Object.keys(rMap).forEach(sampleId => {
              if (!combinedSampleTargetMap[sampleId]) {
                combinedSampleTargetMap[sampleId] = [];
              }
              const existingTargets = new Set(combinedSampleTargetMap[sampleId]);
              rMap[sampleId].forEach((t: string) => existingTargets.add(t));
              combinedSampleTargetMap[sampleId] = Array.from(existingTargets);
            });
          }
        }
      });
      
      await updateDoc(this.getDocRef(masterId), {
        targetIds: Array.from(allTargetIds),
        targetNames: combinedTargetNames,
        sampleTargetMap: combinedSampleTargetMap,
        lastUpdated: serverTimestamp()
      });
      console.log(`[AutoHeal] Vá dữ liệu thành công cho ${masterId}`);
    } catch (e) {
      console.error(`[AutoHeal] Lỗi vá dữ liệu ${masterId}:`, e);
    }
  }

  /**
   * Đăng ký lắng nghe thay đổi thời gian thực của mẻ chạy (Request document)
   */
  subscribeToDraft(requestId: string, callback: (draft: AnalysisResultDraft | null, run: any | null) => void) {
    const metaRef = this.getDocRef(requestId);
    const detailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', requestId);
    
    let lastMeta: any = null;
    let lastDetail: any = null;
    let metaLoaded = false;
    let detailLoaded = false;
    
    const emitMerged = () => {
      if (!metaLoaded || !detailLoaded) {
        return;
      }
      if (!lastMeta) {
        callback(null, null);
        return;
      }
      
      const needsHealing = !lastMeta.targetIds || 
                           lastMeta.targetIds.length === 0 || 
                           !lastMeta.sampleTargetMap || 
                           Object.keys(lastMeta.sampleTargetMap).length === 0 ||
                           (lastMeta.sampleList && Object.keys(lastMeta.sampleTargetMap).length < lastMeta.sampleList.length) ||
                           lastMeta.targetNames === undefined ||
                           lastMeta.targetNames === null;
      
      if (lastMeta.isVirtualMaster && needsHealing && lastMeta.childRequestIds && !lastMeta._isHealing) {
        lastMeta._isHealing = true; // prevent infinite loop before db updates
        this.autoHealVirtualMaster(requestId, lastMeta).then(() => {
          // Khi updateDoc xong, onSnapshot sẽ tự động kích hoạt lại emitMerged với dữ liệu mới
        }).catch(err => console.error('Failed to auto-heal master:', err));
      }
      
      // Hỗ trợ tương thích ngược cho tài liệu cũ chưa thực hiện di chuyển
      if (lastMeta['analysisResult']) {
        callback({
          ...lastMeta['analysisResult'],
          status: lastMeta['status'] || lastMeta['analysisResult']['status'] || 'draft'
        }, { id: requestId, ...lastMeta });
        return;
      }
      
      const hasDetail = !!lastDetail;
      const hasSummary = !!lastMeta['analysisResultSummary'];
      if (!hasDetail && !hasSummary) {
        callback(null, { id: requestId, ...lastMeta });
        return;
      }
      
      const mergedDraft: AnalysisResultDraft = {
        id: requestId,
        requestId: requestId,
        sopId: lastMeta['sopId'],
        sopName: lastMeta['sopName'],
        status: lastMeta['status'] || 'draft',
        page1Data: lastDetail?.['page1Data'] || {},
        resultData: lastDetail?.['resultData'] || {},
        publishedBackup: lastDetail?.['publishedBackup'],
        updatedAt: lastDetail?.['updatedAt'] || new Date().toISOString(),
        updatedBy: lastDetail?.['updatedBy'] || 'System',
        version: lastMeta['analysisResultSummary']?.['version'] || 0,
        pdfUrl: lastMeta['analysisResultSummary']?.['pdfUrl'] || '',
        pdfViewUrl: lastMeta['analysisResultSummary']?.['pdfViewUrl'] || '',
        docsUrl: lastMeta['analysisResultSummary']?.['docsUrl'] || '',
        pdfFileName: lastMeta['analysisResultSummary']?.['pdfFileName'] || '',
        pdfCreatedAt: lastMeta['analysisResultSummary']?.['pdfCreatedAt'] || '',
        reports: lastMeta['analysisResultSummary']?.['reports'],
        includedSamples: lastMeta['analysisResultSummary']?.['includedSamples'] || [],
        allReportStatus: lastMeta['analysisResultSummary']?.['allReportStatus']
      };
      
      callback(mergedDraft, { id: requestId, ...lastMeta });
    };
    
    const unsubMeta = onSnapshot(metaRef, (docSnap) => {
      metaLoaded = true;
      if (docSnap.exists()) {
        lastMeta = docSnap.data();
      } else {
        lastMeta = null;
      }
      emitMerged();
    }, (error) => {
      console.error('Error listening to metadata changes:', error);
    });
    
    const unsubDetail = onSnapshot(detailRef, (docSnap) => {
      detailLoaded = true;
      if (docSnap.exists()) {
        lastDetail = docSnap.data();
      } else {
        lastDetail = null;
      }
      emitMerged();
    }, (error) => {
      console.error('Error listening to details changes:', error);
    });
    
    return () => {
      unsubMeta();
      unsubDetail();
    };
  }

  /**
   * Tải bản ghi nháp bằng cách gộp song song tài liệu metadata và dữ liệu lưới nặng
   */
  async getDraft(requestId: string, source?: { meta: DocumentSnapshot; detail: DocumentSnapshot },
    readPhase?: 'qc-history' | 'qc-source'): Promise<AnalysisResultDraft | null> {
    try {
      const metaRef = this.getDocRef(requestId);
      const detailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', requestId);
      
      const [metaSnap, detailSnap] = source ? [source.meta, source.detail] : await Promise.all([
        getDoc(metaRef),
        getDoc(detailRef)
      ]);
      if (!source && readPhase) {
        this.readMonitor.record('getDoc', metaRef.parent.path, Number(metaSnap.exists()), { phase: readPhase, fromCache: metaSnap.metadata.fromCache });
        this.readMonitor.record('getDoc', detailRef.parent.path, Number(detailSnap.exists()), { phase: readPhase, fromCache: detailSnap.metadata.fromCache });
      }
      
      if (!metaSnap.exists()) return null;
      const metaData = metaSnap.data();
      
      // Hỗ trợ tương thích ngược cho dữ liệu cũ chưa tách biệt
      if (metaData['analysisResult']) {
        return {
          ...metaData['analysisResult'],
          status: metaData['status'] || metaData['analysisResult']['status'] || 'draft'
        };
      }
      
      const detailData = detailSnap.exists() ? detailSnap.data() : null;
      
      return {
        id: requestId,
        requestId: requestId,
        sopId: metaData['sopId'],
        sopName: metaData['sopName'],
        status: metaData['status'] || 'draft',
        page1Data: detailData?.['page1Data'] || {},
        resultData: detailData?.['resultData'] || {},
        publishedBackup: detailData?.['publishedBackup'],
        updatedAt: detailData?.['updatedAt'] || new Date().toISOString(),
        updatedBy: detailData?.['updatedBy'] || 'Unknown',
        version: metaData['analysisResultSummary']?.['version'] || 0,
        pdfUrl: metaData['analysisResultSummary']?.['pdfUrl'] || '',
        pdfViewUrl: metaData['analysisResultSummary']?.['pdfViewUrl'] || '',
        docsUrl: metaData['analysisResultSummary']?.['docsUrl'] || '',
        pdfFileName: metaData['analysisResultSummary']?.['pdfFileName'] || '',
        pdfCreatedAt: metaData['analysisResultSummary']?.['pdfCreatedAt'] || '',
        reports: metaData['analysisResultSummary']?.['reports'],
        includedSamples: metaData['analysisResultSummary']?.['includedSamples'] || [],
        allReportStatus: metaData['analysisResultSummary']?.['allReportStatus']
      } as any;
    } catch (e: any) {
      console.error('Error fetching split draft:', e);
      console.error('[ResultService] Không thể tải dữ liệu nháp:', e);
      this.toast.show('Không thể tải dữ liệu. Vui lòng thử lại.', 'error');
      return null;
    }
  }

  /**
   * Lưu nháp kết quả phân tích: Tách dữ liệu lưới và metadata bằng cách thực hiện nguyên tử qua writeBatch
   */
  async saveDraft(
    requestId: string,
    draft: Partial<AnalysisResultDraft>,
    isManualSave = false,
    updateStatus = true,
    statusReason?: string,
    operation: ResultWriteOperation = isManualSave ? 'manual_save' : 'autosave',
    publicationHistory?: { id: string; data: Record<string, unknown>; expectedRevision: string; job: ReportPublicationJob; legacy?: { id: string; data: Record<string, unknown> }; onCommitted?: (revision: string, inputSignature: string) => void }
  ): Promise<boolean> {
    try {
      const metaRef = this.getDocRef(requestId);
      const detailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', requestId);
      
      const metaSnap = await (publicationHistory ? getDocFromServer(metaRef) : getDoc(metaRef));
      if (!metaSnap.exists()) {
        throw new Error('Mẻ chạy không tồn tại trên hệ thống!');
      }
      
      const metaData = metaSnap.data();
      if (!this.assertWriteAllowed({ id: requestId, ...metaData }, operation, metaData['status'], operation !== 'autosave')) {
        return false;
      }
      if (!publicationHistory && await this.getPendingPublication(requestId)) {
        throw new Error('Mẻ đang có giao dịch xuất phiếu chưa hoàn tất. Hãy khôi phục giao dịch trước khi lưu hoặc sửa dữ liệu.');
      }
      const userName = this.auth.currentUser()?.displayName || 'Unknown';
      const timestampStr = new Date().toISOString();
      
      // Nạp dữ liệu lưới chi tiết hiện tại để merge an toàn
      const detailSnap = await (publicationHistory ? getDocFromServer(detailRef) : getDoc(detailRef));
      if (publicationHistory && publicationRevision(metaData, detailSnap.data()) !== publicationHistory.expectedRevision) {
        throw new Error('Dữ liệu hoặc phiên bản báo cáo trên máy chủ đã thay đổi.');
      }
      const publicationReads: DocumentSnapshot[] = [metaSnap, detailSnap];
      const currentDetail = detailSnap.exists() ? detailSnap.data() : {};
      
      // Hỗ trợ di trú tự động: Đọc phân tách dữ liệu cũ nếu có
      const legacyResult = metaData['analysisResult'] || {};
      
      const mergedPage1Data = JSON.parse(JSON.stringify({
        ...(legacyResult['page1Data'] || {}),
        ...(currentDetail['page1Data'] || {}),
        ...(draft.page1Data || {})
      }));
      
      const mergedResultData = JSON.parse(JSON.stringify({
        ...(legacyResult['resultData'] || {}),
        ...(currentDetail['resultData'] || {}),
        ...(draft.resultData || {})
      }));

      const previousPage1Data = JSON.parse(JSON.stringify({
        ...(legacyResult['page1Data'] || {}),
        ...(currentDetail['page1Data'] || {})
      }));
      const previousResultData = JSON.parse(JSON.stringify({
        ...(legacyResult['resultData'] || {}),
        ...(currentDetail['resultData'] || {})
      }));
      const isManualEditSession = metaData['resultStatusReason'] === 'manual_edit';
      const manualEditChanged = isManualEditSession && haveReportInputsChanged(
        previousPage1Data,
        previousResultData,
        mergedPage1Data,
        mergedResultData
      );
      
      const captureEnabled = this.qcArchiveFlags?.captureEnabled?.() === true;
      const captureMutationId = captureEnabled ? createMutationId(`save-${operation}`) : '';
      const captureActorUid = this.auth.currentUser()?.uid || '';
      const childCaptureSpecs: {
        childId: string;
        metaReadIndex: number;
        detailReadIndex: number;
        metaUpdate: Record<string, unknown>;
        detailMerge: Record<string, unknown> | null;
      }[] = [];
      const batch = writeBatch(this.fb.db);
      const txWrites: ((transaction: Transaction) => void)[] = [];
      const useTx = Boolean(publicationHistory) || captureEnabled;
      const queueUpdate = (ref: DocumentReference, data: DocumentData) => {
        if (useTx) txWrites.push(transaction => { transaction.update(ref, data); });
        else batch.update(ref, data);
      };
      const queueSet = (ref: DocumentReference, data: DocumentData, options?: SetOptions) => {
        if (useTx) txWrites.push(transaction => {
          if (options) transaction.set(ref, data, options);
          else transaction.set(ref, data);
        });
        else if (options) batch.set(ref, data, options);
        else batch.set(ref, data);
      };
      const dailyEntriesByDate = new Map<string, DailyChecklistEntry[]>();
      const queueDailyEntry = (request: Request): void => {
        const entry = buildDailyChecklistEntry(request);
        if (!entry || !request.analysisDate) return;
        const entries = dailyEntriesByDate.get(request.analysisDate) || [];
        entries.push(entry);
        dailyEntriesByDate.set(request.analysisDate, entries);
      };
      
      // 1. Cập nhật tài liệu metadata ( requests )
      const summaryPayload: any = {
        version: draft.version !== undefined ? draft.version : (metaData['analysisResultSummary']?.['version'] || legacyResult['version'] || 0),
        updatedAt: timestampStr,
        updatedBy: userName
      };
      
      const resolveReportUrl = (
        incoming: string | null | undefined,
        current: string | null | undefined,
        legacy: string | null | undefined,
        type: 'pdf' | 'doc'
      ): string | undefined => {
        const raw = incoming !== undefined ? incoming : (current !== undefined ? current : legacy);
        return raw === undefined ? undefined : getSafeGoogleUrl(raw, type);
      };

      const pdfUrl = resolveReportUrl(draft.pdfUrl, metaData['analysisResultSummary']?.['pdfUrl'], legacyResult['pdfUrl'], 'pdf');
      const pdfViewUrl = resolveReportUrl(draft.pdfViewUrl, metaData['analysisResultSummary']?.['pdfViewUrl'], legacyResult['pdfViewUrl'], 'pdf');
      const docsUrl = resolveReportUrl(draft.docsUrl, metaData['analysisResultSummary']?.['docsUrl'], legacyResult['docsUrl'], 'doc');
      if (pdfUrl !== undefined) summaryPayload.pdfUrl = pdfUrl;
      if (pdfViewUrl !== undefined) summaryPayload.pdfViewUrl = pdfViewUrl;
      if (docsUrl !== undefined) summaryPayload.docsUrl = docsUrl;

      if (draft.pdfFileName !== undefined) summaryPayload.pdfFileName = draft.pdfFileName;
      else if (metaData['analysisResultSummary']?.['pdfFileName'] !== undefined) summaryPayload.pdfFileName = metaData['analysisResultSummary']['pdfFileName'];
      else if (legacyResult['pdfFileName'] !== undefined) summaryPayload.pdfFileName = legacyResult['pdfFileName'];

      if (draft.pdfCreatedAt !== undefined) summaryPayload.pdfCreatedAt = draft.pdfCreatedAt;
      else if (metaData['analysisResultSummary']?.['pdfCreatedAt'] !== undefined) summaryPayload.pdfCreatedAt = metaData['analysisResultSummary']['pdfCreatedAt'];
      else if (legacyResult['pdfCreatedAt'] !== undefined) summaryPayload.pdfCreatedAt = legacyResult['pdfCreatedAt'];

      if ((draft as any).includedSamples !== undefined) summaryPayload.includedSamples = (draft as any).includedSamples;
      else if (metaData['analysisResultSummary']?.['includedSamples'] !== undefined) summaryPayload.includedSamples = metaData['analysisResultSummary']['includedSamples'];
      else if (legacyResult['includedSamples'] !== undefined) summaryPayload.includedSamples = legacyResult['includedSamples'];

      if (draft.allReportStatus !== undefined) summaryPayload.allReportStatus = draft.allReportStatus;
      else if (metaData['analysisResultSummary']?.['allReportStatus'] !== undefined) summaryPayload.allReportStatus = metaData['analysisResultSummary']['allReportStatus'];
      else if (legacyResult['allReportStatus'] !== undefined) summaryPayload.allReportStatus = legacyResult['allReportStatus'];
      
      if (draft.reports !== undefined) summaryPayload.reports = sanitizeReportMapUrls(draft.reports);
      else if (metaData['analysisResultSummary']?.['reports'] !== undefined) summaryPayload.reports = sanitizeReportMapUrls(metaData['analysisResultSummary']['reports']);
      else if (legacyResult['reports'] !== undefined) summaryPayload.reports = sanitizeReportMapUrls(legacyResult['reports']);

      // Mở khóa chỉ tạo một phiên chỉnh sửa. Báo cáo cũ vẫn còn hiệu lực cho tới
      // khi có thay đổi dữ liệu thật sự được lưu.
      if (manualEditChanged) {
        if (summaryPayload.reports !== undefined) {
          summaryPayload.reports = invalidatePublishedReports(summaryPayload.reports);
        }
        summaryPayload.includedSamples = [];
        if (summaryPayload.pdfUrl) {
          summaryPayload.allReportStatus = 'stale';
        }
      }
      
      const metaUpdatePayload: any = {
        lastUpdated: serverTimestamp(),
        analysisResultSummary: summaryPayload,
        // Dọn dẹp trường dữ liệu nặng nguyên khối cũ để giảm tải băng thông
        analysisResult: deleteField()
      };
      // Autosave chỉ lưu nội dung. Trạng thái vòng đời chỉ được đổi bởi các
      // nghiệp vụ explicit: publish, mở khóa, phục hồi hoặc reset.
      if (updateStatus) {
        metaUpdatePayload.status = draft.status || metaData['status'] || 'draft';
        metaUpdatePayload.resultStatusReason = statusReason
          || (draft.status === 'completed' ? 'published' : 'explicit_draft');
        if (statusReason === 'manual_edit') {
          metaUpdatePayload.manualEditStartedAt = serverTimestamp();
          metaUpdatePayload.manualEditChangedAt = deleteField();
        } else {
          metaUpdatePayload.manualEditStartedAt = deleteField();
          metaUpdatePayload.manualEditChangedAt = deleteField();
        }
      } else if (manualEditChanged) {
        metaUpdatePayload.status = 'draft';
        metaUpdatePayload.resultStatusReason = 'manual_edit_changed';
        metaUpdatePayload.manualEditChangedAt = serverTimestamp();
      } else if (!metaData['status'] || metaData['status'] === 'approved') {
        // Lần lưu nội dung đầu tiên là lúc mẻ chính thức chuyển từ Chờ nhập sang Nháp.
        metaUpdatePayload.status = 'draft';
        metaUpdatePayload.resultStatusReason = 'data_entry_started';
      }
      queueUpdate(metaRef, metaUpdatePayload);
      queueDailyEntry({
        id: requestId,
        ...metaData,
        status: metaUpdatePayload.status || metaData['status'],
        analysisResultSummary: summaryPayload
      } as Request);
      
      // 2. Lưu trữ dữ liệu lưới kết quả chi tiết ( results_details )
      //    KHÔNG lưu publishedBackup vào đây để tránh vượt giới hạn 40.000 index entries
      //    Dữ liệu backup đã được lưu an toàn trong sub-collection history khi xuất bản.
      //    Dùng set() KHÔNG merge để thay thế hoàn toàn document, tự động xóa publishedBackup cũ.
      const detailPayload: any = {
        requestId,
        sopId: metaData['sopId'],
        page1Data: mergedPage1Data,
        resultData: mergedResultData,
        updatedAt: timestampStr,
        updatedBy: userName
      };
      
      queueSet(detailRef, detailPayload);

      // Publication metadata, result contents and the immutable snapshot must
      // succeed together. A duplicate history ID rejects the entire transaction.
      if (publicationHistory) {
        queueSet(doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', requestId,
          'history', publicationHistory.id), publicationHistory.data);
      }
      
      // 3. Tự động đồng bộ Dữ liệu từ Master -> Child (nếu mẻ chạy này là Master Ảo)
      if (metaData['isVirtualMaster'] && Array.isArray(metaData['childRequestIds']) && metaData['childRequestIds'].length > 0) {
        const childIds: string[] = metaData['childRequestIds'];
        for (const childId of childIds) {
          const childMetaSnap = await (publicationHistory ? getDocFromServer(this.getDocRef(childId)) : getDoc(this.getDocRef(childId)));
          const childMetaReadIndex = publicationReads.length;
          if (useTx) publicationReads.push(childMetaSnap);
          if (childMetaSnap.exists()) {
            const childMeta = childMetaSnap.data();
            const childSamples: string[] = childMeta['sampleList'] || [];
            
            const childDetailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', childId);
            const childDetailSnap = await (publicationHistory ? getDocFromServer(childDetailRef) : getDoc(childDetailRef));
            const childDetailReadIndex = publicationReads.length;
            if (useTx) publicationReads.push(childDetailSnap);
            const childResultData = childDetailSnap.exists() ? (childDetailSnap.data()['resultData'] || {}) : {};
            
            let childUpdated = false;
            childSamples.forEach(sampleCode => {
              if (mergedResultData[sampleCode]) {
                childResultData[sampleCode] = { ...mergedResultData[sampleCode] };
                childUpdated = true;
              } else {
                // Support pooled samples in master batch (e.g., "M1; M2")
                const pooledKey = Object.keys(mergedResultData).find(k => 
                  k.split(';').map(s => s.trim()).includes(sampleCode)
                );
                if (pooledKey) {
                  childResultData[sampleCode] = { ...mergedResultData[pooledKey] };
                  childUpdated = true;
                }
              }
            });
            
            const childDetailMergePayload = childUpdated ? {
              requestId: childId,
              sopId: childMeta['sopId'],
              resultData: childResultData,
              updatedAt: timestampStr,
              updatedBy: userName + ' (đồng bộ từ mẻ tổng hợp)'
            } : null;
            if (childDetailMergePayload) {
              queueSet(childDetailRef, childDetailMergePayload, { merge: true });
            }
            
            // Đồng bộ trạng thái, báo cáo (analysisResultSummary) và liên kết cha-con xuống mẻ con
            const childReqRef = this.getDocRef(childId);
            const childMetaUpdatePayload: any = {
              parentMasterId: requestId, // Tự động phục hồi liên kết cho các mẻ cũ
              lastUpdated: serverTimestamp(),
              analysisResultSummary: summaryPayload
            };
            if (updateStatus) {
              childMetaUpdatePayload.status = draft.status || metaData['status'] || 'draft';
              childMetaUpdatePayload.resultStatusReason = statusReason
                || (draft.status === 'completed' ? 'published' : 'explicit_draft');
              if (statusReason === 'manual_edit') {
                childMetaUpdatePayload.manualEditStartedAt = serverTimestamp();
                childMetaUpdatePayload.manualEditChangedAt = deleteField();
              } else {
                childMetaUpdatePayload.manualEditStartedAt = deleteField();
                childMetaUpdatePayload.manualEditChangedAt = deleteField();
              }
            } else if (manualEditChanged || (childUpdated && childMeta['status'] === 'completed')) {
              childMetaUpdatePayload.status = 'draft';
              childMetaUpdatePayload.resultStatusReason = 'manual_edit_changed';
              childMetaUpdatePayload.manualEditChangedAt = serverTimestamp();
            } else if (!childMeta['status'] || childMeta['status'] === 'approved') {
              childMetaUpdatePayload.status = 'draft';
              childMetaUpdatePayload.resultStatusReason = 'data_entry_started';
            }
            queueUpdate(childReqRef, childMetaUpdatePayload);
            childCaptureSpecs.push({
              childId,
              metaReadIndex: childMetaReadIndex,
              detailReadIndex: childDetailReadIndex,
              metaUpdate: childMetaUpdatePayload,
              detailMerge: childDetailMergePayload,
            });
            queueDailyEntry({
              id: childId,
              ...childMeta,
              status: childMetaUpdatePayload.status || childMeta['status'],
              analysisResultSummary: summaryPayload
            } as Request);
          }
        }
      }
      
      if (publicationHistory) {
        await runTransaction(this.fb.db, async transaction => {
          const snapshots = await Promise.all(publicationReads.map(before => transaction.get(before.ref)));
          const [latestMeta, latestDetail] = snapshots;
          if (publicationRevision(latestMeta.data(), latestDetail.data()) !== publicationHistory.expectedRevision
            || !this.assertWriteAllowed({ id: requestId, ...latestMeta.data() }, 'publish', latestMeta.data()?.['status'])
            || snapshots.slice(2).some((after, index) =>
              stableStringify(after.data()) !== stableStringify(publicationReads[index + 2].data()))) {
            throw new Error('Dữ liệu đã thay đổi trong lúc xuất báo cáo. Hãy kiểm tra lịch sử trước khi thử lại.');
          }
          const historyRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', requestId, 'history', publicationHistory.id);
          if ((await transaction.get(historyRef)).exists()) {
            throw new Error('Phiên bản báo cáo này đã tồn tại. Hãy kiểm tra lịch sử trước khi thử lại.');
          }
          const jobRef = this.getPublicationJobRef(requestId);
          const jobSnap = await transaction.get(jobRef);
          if (stableStringify(jobSnap.data()) !== stableStringify(publicationHistory.job)) {
            throw new Error('Giao dịch xuất phiếu đã thay đổi.');
          }
          const legacy = publicationHistory.legacy;
          let writeLegacy = false;
          const legacyRef = legacy
            ? doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', requestId, 'history', legacy.id)
            : null;
          if (legacyRef && !(await transaction.get(legacyRef)).exists()) {
            writeLegacy = true;
          }
          const stagedCapture = captureEnabled ? await (async () => {
            const changes: TransactionCaptureInput[] = [{
              requestId,
              before: pairFromTransactionSnapshots(requestId, latestMeta, latestDetail),
              after: pairFromVerifiedData(
                requestId,
                applyDocMutation(latestMeta.data() ?? null, metaUpdatePayload, 'update'),
                applyDocMutation(null, detailPayload, 'set'),
              ),
            }];
            for (const spec of childCaptureSpecs) {
              const cMeta = snapshots[spec.metaReadIndex];
              const cDetail = snapshots[spec.detailReadIndex];
              if (!cMeta?.exists()) continue;
              changes.push({
                requestId: spec.childId,
                before: pairFromTransactionSnapshots(spec.childId, cMeta, cDetail),
                after: pairFromVerifiedData(
                  spec.childId,
                  applyDocMutation(cMeta.data(), spec.metaUpdate, 'update'),
                  spec.detailMerge
                    ? applyDocMutation(cDetail.exists() ? cDetail.data() : null, spec.detailMerge, 'merge')
                    : (cDetail.exists() ? cDetail.data() : null),
                ),
              });
            }
            return prepareQcSpikeCaptureInTransaction(this.fb.db, transaction, {
              appId: this.fb.APP_ID,
              actorUid: captureActorUid,
              mutationId: captureMutationId,
              capturedAt: timestampStr,
              changes,
            });
          })() : [];
          if (writeLegacy && legacyRef && legacy) transaction.set(legacyRef, legacy.data);
          txWrites.forEach(write => write(transaction));
          transaction.update(jobRef, {
            state: 'committed', historyId: publicationHistory.id,
            committedAt: serverTimestamp(),
            docId: publicationHistory.data['docId'], pdfId: publicationHistory.data['pdfId'],
          });
          applyQcSpikeCaptureInTransaction(this.fb.db, transaction, this.fb.APP_ID, stagedCapture);
        });
        // Derive the next expected revision from the committed values, not a subsequent read that could see another writer.
        const committedMeta: Record<string, unknown> = { ...metaData, analysisResultSummary: summaryPayload, status: metaUpdatePayload.status, resultStatusReason: metaUpdatePayload.resultStatusReason };
        delete committedMeta['analysisResult'];
        delete committedMeta['manualEditStartedAt'];
        delete committedMeta['manualEditChangedAt'];
        try {
          publicationHistory.onCommitted?.(publicationRevision(committedMeta, detailPayload), publicationInputSignature(metaData["sampleList"], metaData["sopId"], mergedPage1Data, mergedResultData));
        } catch (error) {
          console.error('Publication committed; local progress callback failed:', error);
        }
      } else if (captureEnabled) {
        await runTransaction(this.fb.db, async transaction => {
          const snapshots = await Promise.all(publicationReads.map(before => transaction.get(before.ref)));
          const [latestMeta, latestDetail] = snapshots;
          if (!latestMeta.exists()) {
            throw new Error('Mẻ chạy không tồn tại trên hệ thống!');
          }
          if (!this.assertWriteAllowed({ id: requestId, ...latestMeta.data() }, operation, latestMeta.data()?.['status'], operation !== 'autosave')) {
            throw new Error('Không đủ quyền lưu dữ liệu.');
          }
          if (stableStringify(latestMeta.data()) !== stableStringify(metaSnap.data())
            || stableStringify(latestDetail.data()) !== stableStringify(detailSnap.data())
            || snapshots.slice(2).some((after, index) =>
              stableStringify(after.data()) !== stableStringify(publicationReads[index + 2].data()))) {
            throw new Error('Dữ liệu mẻ đã thay đổi trong lúc lưu. Vui lòng thử lại.');
          }
          const changes: TransactionCaptureInput[] = [{
            requestId,
            before: pairFromTransactionSnapshots(requestId, latestMeta, latestDetail),
            after: pairFromVerifiedData(
              requestId,
              applyDocMutation(latestMeta.data() ?? null, metaUpdatePayload, 'update'),
              applyDocMutation(null, detailPayload, 'set'),
            ),
          }];
          for (const spec of childCaptureSpecs) {
            const cMeta = snapshots[spec.metaReadIndex];
            const cDetail = snapshots[spec.detailReadIndex];
            if (!cMeta?.exists()) continue;
            changes.push({
              requestId: spec.childId,
              before: pairFromTransactionSnapshots(spec.childId, cMeta, cDetail),
              after: pairFromVerifiedData(
                spec.childId,
                applyDocMutation(cMeta.data(), spec.metaUpdate, 'update'),
                spec.detailMerge
                  ? applyDocMutation(cDetail.exists() ? cDetail.data() : null, spec.detailMerge, 'merge')
                  : (cDetail.exists() ? cDetail.data() : null),
              ),
            });
          }
          const stagedCapture = await prepareQcSpikeCaptureInTransaction(this.fb.db, transaction, {
            appId: this.fb.APP_ID,
            actorUid: captureActorUid,
            mutationId: captureMutationId,
            capturedAt: timestampStr,
            changes,
          });
          txWrites.forEach(write => write(transaction));
          applyQcSpikeCaptureInTransaction(this.fb.db, transaction, this.fb.APP_ID, stagedCapture);
        });
      } else {
        await batch.commit();
      }
      try {
        await this.dailyChecklistMaterializer.materializeEntryGroupsBestEffort(
          dailyEntriesByDate,
          'ResultService.saveDraft'
        );
      } catch (error) {
        console.error('Result committed; checklist projection failed:', error);
      }

      if (isManualSave) {
        const sopId = metaData['sopId'] || legacyResult['sopId'] || '';
        const sopName = metaData['sopName'] || legacyResult['sopName'] || '';
        await this.logActivity(
          'SAVE_RESULT_DRAFT',
          `Lưu nháp kết quả phân tích mẻ chạy: ${sopName} (Mã yêu cầu: ${requestId})`,
          requestId,
          sopId,
          sopName,
          { version: summaryPayload.version ?? 0 }
        );
      }

      return true;
    } catch (e: any) {
      console.error('Error saving result draft:', e);
      console.error('[ResultService] Không thể lưu dữ liệu nháp:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
      return false;
    }
  }

  /**
   * Khôi phục kết quả từ bản xuất bản gần nhất.
   * Đọc từ sub-collection history thay vì publishedBackup (đã bị xóa để tránh index overflow).
   */
  async restoreFromBackup(requestId: string): Promise<AnalysisResultDraft | null> {
    try {
      const metaSnap = await getDoc(this.getDocRef(requestId));
      if (!metaSnap.exists()) {
        this.toast.show('Không tìm thấy dữ liệu mẻ chạy!', 'error');
        return null;
      }
      const metaData = metaSnap.data();
      if (!this.assertWriteAllowed({ id: requestId, ...metaData }, 'restore', metaData['status'])) {
        return null;
      }

      const draft = await this.getDraft(requestId);
      if (!draft) {
        this.toast.show('Không tìm thấy dữ liệu mẻ chạy!', 'error');
        return null;
      }

      // Ưu tiên 1: Đọc publishedBackup cũ nếu vẫn còn tồn tại (tương thích ngược)
      if (draft.publishedBackup?.page1Data && draft.publishedBackup?.resultData) {
        const restoredData: Partial<AnalysisResultDraft> = {
          page1Data: draft.publishedBackup.page1Data,
          resultData: draft.publishedBackup.resultData,
          status: 'draft'
        };
        const saved = await this.saveDraft(requestId, restoredData, false, true, 'restore', 'restore');
        if (!saved) return null;
        this.toast.show('Đã khôi phục dữ liệu từ bản xuất bản gần nhất!', 'success');

        await this.logActivity(
          'RESTORE_RESULT_BACKUP',
          `Khôi phục kết quả từ bản sao lưu gần nhất: ${draft.sopName} (Mã yêu cầu: ${requestId})`,
          requestId,
          draft.sopId || '',
          draft.sopName || '',
          { version: draft.version ?? 0 }
        );

        return { ...draft, ...restoredData, updatedAt: new Date().toISOString() } as any;
      }

      // Ưu tiên 2: Đọc từ sub-collection history (bản mới nhất)
      const historyList = await this.getHistory(requestId);
      const latestHistory = historyList.find(h => h.page1DataBackup && h.resultDataBackup);
      if (latestHistory) {
        const restoredData: Partial<AnalysisResultDraft> = {
          page1Data: latestHistory.page1DataBackup,
          resultData: latestHistory.resultDataBackup,
          status: 'draft'
        };
        const saved = await this.saveDraft(requestId, restoredData, false, true, 'restore', 'restore');
        if (!saved) return null;
        this.toast.show(`Đã khôi phục dữ liệu từ bản v${latestHistory.version}!`, 'success');

        await this.logActivity(
          'RESTORE_RESULT_BACKUP',
          `Khôi phục kết quả từ lịch sử v${latestHistory.version}: ${draft.sopName} (Mã yêu cầu: ${requestId})`,
          requestId,
          draft.sopId || '',
          draft.sopName || '',
          { version: latestHistory.version }
        );

        return { ...draft, ...restoredData, updatedAt: new Date().toISOString() } as any;
      }

      this.toast.show('Không tìm thấy bản xuất bản trước đó để khôi phục!', 'info');
      return null;
    } catch (e: any) {
      console.error('Error restoring backup:', e);
      console.error('[ResultService] Không thể khôi phục dữ liệu:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
      return null;
    }
  }

  /**
   * Lấy danh sách lịch sử in của mẻ chạy từ Sub-collection history
   */
  async getHistory(requestId: string): Promise<any[]> {
    try {
      const historyColRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', requestId, 'history');
      const q = query(historyColRef, orderBy('version', 'desc'));
      const querySnap = await getDocs(q);
      const historyList: any[] = [];
      querySnap.forEach(docSnap => {
        historyList.push({ _id: docSnap.id, ...docSnap.data() });
      });
      
      // Lấy thêm lịch sử báo cáo từ Master Ảo (nếu có)
      const reqRef = this.getDocRef(requestId);
      const reqSnap = await getDoc(reqRef);
      if (reqSnap.exists()) {
        const reqData = reqSnap.data();
        if (reqData['parentMasterId']) {
          const parentHistoryColRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', reqData['parentMasterId'], 'history');
          const parentQ = query(parentHistoryColRef, orderBy('version', 'desc'));
          const parentQuerySnap = await getDocs(parentQ);
          parentQuerySnap.forEach(docSnap => {
            const data: any = { _id: docSnap.id, ...docSnap.data() };
            data['isFromMaster'] = true;
            data['masterId'] = reqData['parentMasterId'];
            historyList.push(data);
          });
        }
      }
      
      // Sắp xếp lại danh sách theo thời gian mới nhất (vì có thể có cả bản của con và của cha)
      historyList.sort((a, b) => {
        const dateA = new Date(a.publishedAt || 0).getTime();
        const dateB = new Date(b.publishedAt || 0).getTime();
        return dateB - dateA;
      });
      
      return historyList;
    } catch (e) {
      console.error('Error getting history:', e);
      return [];
    }
  }

  /**
   * Khôi phục số liệu từ một phiên bản in cụ thể (Rollback)
   */
  async restoreFromVersion(requestId: string, versionNumber: number, prefix?: string, reportId?: string): Promise<AnalysisResultDraft | null> {
    try {
      const metaSnap = await getDoc(this.getDocRef(requestId));
      if (!metaSnap.exists()) return null;
      const metaData = metaSnap.data();
      if (!this.assertWriteAllowed({ id: requestId, ...metaData }, 'restore', metaData['status'])) {
        return null;
      }

      const draft = await this.getDraft(requestId);
      if (!draft) return null;

      let page1DataBackup = null;
      let resultDataBackup = null;

      if (draft.version === versionNumber && !prefix) {
        page1DataBackup = draft.publishedBackup?.page1Data || draft.page1Data;
        resultDataBackup = draft.publishedBackup?.resultData || draft.resultData;
      } else {
        const candidateDocIds = Array.from(new Set([
          reportId,
          prefix ? `v${versionNumber}_${reportId || prefix}` : undefined,
          prefix ? `v${versionNumber}_${prefix}` : undefined,
          `v${versionNumber}`
        ].filter(Boolean) as string[]));

        for (const docId of candidateDocIds) {
          const historyDocRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', requestId, 'history', docId);
          const historySnap = await getDoc(historyDocRef);
          if (historySnap.exists()) {
            const histData = historySnap.data();
            page1DataBackup = histData['page1DataBackup'];
            resultDataBackup = histData['resultDataBackup'];
            if (page1DataBackup && resultDataBackup) break;
          }
        }
      }

      if (page1DataBackup && resultDataBackup) {
        const restoredData: Partial<AnalysisResultDraft> = {
          page1Data: page1DataBackup,
          resultData: resultDataBackup,
          status: 'draft'
        };
        const saved = await this.saveDraft(requestId, restoredData, false, true, 'restore', 'restore');
        if (!saved) return null;
        const displayName = prefix && prefix !== 'ALL' ? (prefix === '_NO_PREFIX_' ? ' (Không tiền tố)' : ` (${prefix})`) : '';
        this.toast.show(`Đã khôi phục dữ liệu từ bản v${versionNumber}${displayName}!`, 'success');

        await this.logActivity(
          'RESTORE_RESULT_VERSION',
          `Khôi phục kết quả về bản v${versionNumber}${displayName}: ${draft.sopName} (Mã yêu cầu: ${requestId})`,
          requestId,
          draft.sopId || '',
          draft.sopName || '',
          { version: versionNumber, reportId, prefix }
        );

        return {
          ...draft,
          ...restoredData,
          updatedAt: new Date().toISOString()
        } as any;
      }
      
      const displayName = prefix && prefix !== 'ALL' ? (prefix === '_NO_PREFIX_' ? ' (Không tiền tố)' : ` (${prefix})`) : '';
      this.toast.show(`Không tìm thấy dữ liệu sao lưu cho bản v${versionNumber}${displayName}!`, 'info');
      return null;
    } catch (e: any) {
      console.error('Error restoring version:', e);
      console.error('[ResultService] Không thể khôi phục dữ liệu:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
      return null;
    }
  }

  private publicationHistoryReader(requestId: string): PublicationHistoryReader {
    const rows = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', requestId, 'history');
    return {
      get: async id => (await getDocFromServer(doc(rows, id))).data(),
      latest: async () => (await getDocsFromServer(query(rows, orderBy('version', 'desc'), limit(1)))).docs[0]?.data(),
      all: async () => (await getDocsFromServer(rows)).docs.map(row => ({ id: row.id, data: row.data() })),
    };
  }

  /**
   * Xuất bản PDF báo cáo và lưu backup trực tiếp vào Sub-collection history
   */
  async publishReport(
    requestId: string,
    draftData: Partial<AnalysisResultDraft>,
    payload: GenerateReportPayload,
    prefix?: string,
    includedSamples?: string[],
    onProgress?: (phase: 'sending' | 'waiting' | 'received') => void,
    expectedRevision?: string,
    onRevision?: (revision: string) => void,
    expectedInputSignature?: string,
    onCommitted?: (revision: string, inputSignature: string) => void
  ): Promise<{
    success: boolean;
    error?: string;
    pdfUrl?: string;
    pdfViewUrl?: string;
    docsUrl?: string;
    newStatus?: string;
    version?: number;
    publishedAt?: string;
    publishedBy?: string;
    prefix?: string;
    publicationId?: string;
  }> {
    try {
      const ref = this.getDocRef(requestId);
      const detailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', requestId);
      const [docSnap, detailSnap] = await Promise.all([getDocFromServer(ref), getDocFromServer(detailRef)]);
      if (!docSnap.exists()) {
        throw new Error('Mẻ chạy không tồn tại!');
      }
      const metaData = docSnap.data();
      if (!detailSnap.exists() || !['approved', 'draft'].includes(metaData['status']) || metaData['_isDeleted'] === true) {
        throw new Error('Mẻ chạy không có dữ liệu nháp hợp lệ để xuất phiếu.');
      }
      const revision = publicationRevision(metaData, detailSnap.data());
      if (expectedRevision !== undefined && expectedRevision !== revision) {
        throw new Error('Dữ liệu hoặc phiên bản báo cáo trên máy chủ đã thay đổi. Hãy kiểm tra lịch sử và tạo lượt xuất mới.');
      }
      const publishGuard = evaluateResultWriteGuard({
        capability: this.getEditCapability(),
        userEmail: this.auth.currentUser()?.email,
        run: { id: requestId, ...metaData },
        draftStatus: metaData['status'],
        operation: 'publish'
      });
      if (!publishGuard.allowed) {
        throw new Error(publishGuard.reason || 'Không đủ điều kiện xuất bản báo cáo.');
      }

      const currentDraft = await this.getDraft(requestId, { meta: docSnap, detail: detailSnap });
      if (!currentDraft) {
        throw new Error('Không thể nạp dữ liệu nháp của mẻ chạy!');
      }
      
      if (expectedRevision === undefined && expectedInputSignature !== undefined && publicationInputSignature(metaData['sampleList'], currentDraft.sopId, currentDraft.page1Data, currentDraft.resultData) !== expectedInputSignature) {
        throw new Error('Dữ liệu trên máy chủ không khớp snapshot đã chuẩn bị. Hãy tải lại mẻ trước khi xuất.');
      }
      onRevision?.(revision);

      let nextVersion = 1;
      const reports = currentDraft.reports || {};
      const effectiveReports = reports;
      const effectiveAllReportStatus = currentDraft.allReportStatus;
      const effectiveAllIncludedSamples = currentDraft.includedSamples || [];
      const currentVersion = currentDraft.version || 0;

      // Xác định version cao nhất đã ghi nhận trong lịch sử append-only (tránh trùng ID sau reset)
      const historyReader = this.publicationHistoryReader(requestId);
      const history = this.readPaths.isEnabled('reportVersion')
        ? targetedHistory(historyReader) : scannedHistory(historyReader);

      // Xác định xem đây là báo cáo theo nhóm tiền tố hay báo cáo chung (Tất cả mẫu)
      const isPrefixReport = prefix !== undefined && prefix !== null && prefix !== 'ALL';
      let targetReportId = '';

      if (isPrefixReport) {
        const prefixKey = prefix === '' ? '_NO_PREFIX_' : prefix!;
        const sortedIncluded = [...(includedSamples || [])].sort().join(',');
        
        let matchedId = '';
        let matchedReport: any = null;
        
        for (const [key, rep] of Object.entries(effectiveReports)) {
          const repPrefix = (rep as any).prefix || key;
          if (repPrefix === prefixKey) {
            const repSamples = [...((rep as any).includedSamples || [])].sort().join(',');
            if (repSamples === sortedIncluded) {
              matchedId = key;
              matchedReport = rep;
              break;
            }
          }
        }
        
        if (matchedId) {
          targetReportId = matchedId;
          nextVersion = (matchedReport.version || 0) + 1;
        } else {
          targetReportId = `${prefixKey}_${Date.now()}`;
          nextVersion = 1;
        }
        nextVersion = await nextFreeVersion(history, targetReportId, nextVersion);
      } else {
        nextVersion = Math.max(currentVersion, await history.maxVersion()) + 1;
        const scope = JSON.stringify([...(includedSamples || [])].sort());
        targetReportId = Object.entries(effectiveReports).find(([key, report]) =>
          (report.prefix || key) === 'ALL'
          && JSON.stringify([...(report.includedSamples || [])].sort()) === scope
        )?.[0] || `ALL_${nextVersion}`;
      }

      // Read the previous publication now, so a read failure stops here and not after the PDF exists.
      const previousReport = isPrefixReport ? reports[targetReportId] : undefined;
      if (previousReport?.pdfUrl) await history.data(`v${previousReport.version}_${targetReportId}`);
      if (!isPrefixReport && currentDraft.pdfUrl) await history.data(`v${currentVersion}`);

      // Gán version vào payload gửi sang Google Apps Script
      const ownerUid = this.auth.currentUserUid();
      if (!ownerUid) throw new Error('Phiên đăng nhập không hợp lệ.');
      const sourceDigest = await publicationJobDigest(metaData, detailSnap.data());
      payload.batchRequestId = requestId;
      payload.version = nextVersion;
      payload.requestId = buildGeneratePdfRequestId({
        batchRequestId: requestId,
        version: nextVersion,
        prefix,
        includedSamples,
        sopId: payload.sopId,
        metadata: payload.metadata,
        samples: payload.samples,
        sourceDigest,
        attemptNonce: crypto.randomUUID(),
      });

      const jobRef = this.getPublicationJobRef(requestId);
      const page1Json = JSON.stringify(draftData.page1Data || currentDraft.page1Data);
      const proposedJob: Omit<ReportPublicationJob, 'createdAt'> = {
        requestId: payload.requestId, batchRequestId: requestId, ownerUid, sourceDigest,
        sourceSopId: String(metaData['sopId']), payloadJson: JSON.stringify(payload), page1Json,
        prefix: prefix ?? 'ALL', includedSamples: includedSamples || [],
        reportId: targetReportId, version: nextVersion, state: 'pending',
      };
      assertPublicationJobSize(proposedJob.payloadJson, page1Json);
      const jobId = await runTransaction(this.fb.db, async transaction => {
        const [latestMeta, latestDetail, previousJob] = await Promise.all([
          transaction.get(ref), transaction.get(detailRef), transaction.get(jobRef),
        ]);
        if (publicationRevision(latestMeta.data(), latestDetail.data()) !== revision) {
          throw new Error('Dữ liệu mẻ đã thay đổi trước khi gửi GAS.');
        }
        const pending = previousJob.data() as ReportPublicationJob | undefined;
        if (pending?.state === 'pending') {
          if (pending.ownerUid !== ownerUid || pending.sourceDigest !== sourceDigest
            || pending.prefix !== proposedJob.prefix
            || stableStringify(pending.includedSamples) !== stableStringify(proposedJob.includedSamples)) {
            throw new Error('Mẻ có giao dịch xuất phiếu chưa hoàn tất. Cần khôi phục đúng giao dịch trước.');
          }
          return pending.requestId;
        }
        transaction.set(jobRef, { ...proposedJob, createdAt: serverTimestamp() });
        return proposedJob.requestId;
      });
      const job = (await getDocFromServer(jobRef)).data() as ReportPublicationJob | undefined;
      if (!job || job.requestId !== jobId || job.state !== 'pending') {
        throw new Error('Không xác định được giao dịch xuất phiếu đang chờ.');
      }
      payload = publicationJobPayload(job);
      nextVersion = job.version;
      targetReportId = job.reportId;
      draftData = { ...draftData, page1Data: JSON.parse(job.page1Json), resultData: currentDraft.resultData };
      // 2. Gọi API GAS tạo báo cáo PDF
      this.toast.show(`Đang gửi lệnh tạo báo cáo PDF bản v${nextVersion}${isPrefixReport ? ' (nhóm ' + (prefix === '' ? 'Không tiền tố' : prefix) + ')' : ''} sang Google Docs...`, 'info');
      onProgress?.('sending');
      const response = await this.reportService.generateReport(payload, () => onProgress?.('waiting'));
      
      if (!response.success) {
        throw new Error(response.error || 'GAS Web App returned success = false');
      }
      if (!response.pdfUrl && !response.pdfViewUrl) {
        throw new Error('GAS báo tạo PDF thành công nhưng không trả về đường dẫn PDF. Hãy kiểm tra Drive trước khi thử lại.');
      }
      onProgress?.('received');

      // 3. Đóng gói và chỉ tạo bản ghi lịch sử nếu bản cũ chưa có trong history (append-only, không ghi đè bản đã xuất bản)
      let legacyHistory: { id: string; data: Record<string, unknown> } | undefined;
      if (isPrefixReport) {
        const prefixKey = prefix === '' ? '_NO_PREFIX_' : prefix!;
        const existingReport = targetReportId ? reports[targetReportId] : null;
        if (existingReport && existingReport.pdfUrl) {
          const legacyHistoryId = `v${existingReport.version}_${targetReportId}`;
          if (!await history.data(legacyHistoryId)) {
            legacyHistory = { id: legacyHistoryId, data: {
              version: existingReport.version || 1,
              prefix: prefixKey,
              reportId: targetReportId,
              pdfUrl: existingReport.pdfUrl,
              pdfViewUrl: existingReport.pdfViewUrl || '',
              docsUrl: existingReport.docsUrl || '',
              pdfFileName: existingReport.pdfFileName || `KQ_Nhóm_${prefix === '' ? 'Không_tiền_tố' : prefix}_Bản_v${existingReport.version}`,
              publishedAt: existingReport.pdfCreatedAt || currentDraft.updatedAt || new Date().toISOString(),
              publishedBy: currentDraft.updatedBy || 'Unknown',
              includedSamples: existingReport.includedSamples || [],
              page1DataBackup: existingReport.publishedBackup?.page1Data || {},
              resultDataBackup: existingReport.publishedBackup?.resultData || {},
              status: 'published'
            } };
          }
        }
      } else if (currentDraft.pdfUrl && !Object.values(effectiveReports).some(report =>
        report.prefix === 'ALL' && getSafeGoogleUrl(report.pdfUrl, 'pdf') === getSafeGoogleUrl(currentDraft.pdfUrl, 'pdf')
      )) {
        const legacyHistoryId = `v${currentVersion}`;
        if (!await history.data(legacyHistoryId)) {
          legacyHistory = { id: legacyHistoryId, data: {
            version: currentVersion || 1,
            pdfUrl: currentDraft.pdfUrl,
            pdfViewUrl: currentDraft.pdfViewUrl || '',
            docsUrl: currentDraft.docsUrl || '',
            pdfFileName: currentDraft.pdfFileName || `KQ_Bản_v${currentVersion}`,
            publishedAt: currentDraft.pdfCreatedAt || currentDraft.updatedAt || new Date().toISOString(),
            publishedBy: currentDraft.updatedBy || 'Unknown',
            page1DataBackup: currentDraft.publishedBackup?.page1Data || currentDraft.page1Data || {},
            resultDataBackup: currentDraft.publishedBackup?.resultData || currentDraft.resultData || {},
            status: 'published'
          } };
        }
      }

      // 4. Lưu trạng thái completed + phiên bản mới nhất và dữ liệu backup chi tiết
      const publishedAt = response.createdAt;
      const publishedBy = this.auth.currentUser()?.displayName || 'Unknown';
      const inputPage1Data = draftData.page1Data || currentDraft.page1Data;
      const inputResultData = draftData.resultData || currentDraft.resultData;
      const backup = {
        page1Data: inputPage1Data,
        resultData: inputResultData,
        publishedAt,
        publishedBy
      };

      let updatePayload: Partial<AnalysisResultDraft>;
      let newStatus: 'completed' | 'draft' = 'completed';

      if (isPrefixReport) {
        const prefixKey = prefix === '' ? '_NO_PREFIX_' : prefix!;
        const updatedReports = {
          ...effectiveReports,
          [targetReportId]: {
            id: targetReportId,
            prefix: prefixKey,
            pdfUrl: response.pdfUrl || null,
            pdfViewUrl: response.pdfViewUrl || null,
            docsUrl: response.docsUrl || null,
            gasRequestId: job.requestId, docId: response.docId, pdfId: response.pdfId,
            pdfFileName: response.fileName || null,
            pdfCreatedAt: publishedAt,
            version: nextVersion,
            status: 'completed',
            includedSamples: includedSamples || []
          }
        } as AnalysisResultDraft['reports'];

        const allSamples = docSnap.data()?.['sampleList'] || [];
        const coverage = buildReportCoverage({
          sampleList: allSamples,
          reports: updatedReports,
          allReportPdfUrl: currentDraft.pdfUrl,
          allReportStatus: effectiveAllReportStatus,
          allReportIncludedSamples: effectiveAllIncludedSamples
        });

        newStatus = isBatchReportComplete(coverage, backup.resultData) ? 'completed' : 'draft';

        updatePayload = {
          // Chỉ mang dữ liệu nhập từ snapshot UI vào lần lưu này. Các trường
          // metadata báo cáo phải lấy từ currentDraft vừa đọc từ Firestore ở
          // đầu publishReport để retry chunk không ghi đè báo cáo đã thành công.
          page1Data: inputPage1Data,
          resultData: inputResultData,
          status: newStatus,
          reports: updatedReports,
          includedSamples: effectiveAllIncludedSamples,
          allReportStatus: effectiveAllReportStatus
        };
      } else {
        const allSamplesForAll = docSnap.data()?.['sampleList'] || [];
        const nextAllIncluded = Array.from(new Set(includedSamples || []));
        const updatedReports: NonNullable<AnalysisResultDraft['reports']> = { ...effectiveReports };
        // The old root may contain the union of several PDFs. Only migrate the
        // exact scope of a matching history entry, never assign that union to a file.
        const previousPdf = getSafeGoogleUrl(currentDraft.pdfUrl, 'pdf');
        const currentAllHistory = previousPdf ? await history.data(`v${currentVersion}`) : undefined;
        const historyPdf = getSafeGoogleUrl(currentAllHistory?.['pdfUrl'] as string | undefined, 'pdf');
        const historySamples = currentAllHistory?.['includedSamples'];
        if (previousPdf && historyPdf === previousPdf && Array.isArray(historySamples)
          && historySamples.length > 0 && historySamples.every(sample => typeof sample === 'string')
          && !Object.values(updatedReports).some(report => getSafeGoogleUrl(report.pdfUrl, 'pdf') === previousPdf)) {
          const legacyId = `ALL_LEGACY_${currentVersion}`;
          updatedReports[legacyId] = {
            id: legacyId, prefix: 'ALL', version: currentVersion,
            pdfUrl: previousPdf, pdfViewUrl: currentDraft.pdfViewUrl || null,
            docsUrl: currentDraft.docsUrl || null, pdfFileName: currentDraft.pdfFileName || null,
            pdfCreatedAt: currentDraft.pdfCreatedAt || currentDraft.updatedAt || publishedAt,
            status: effectiveAllReportStatus === 'stale' ? 'stale' : 'completed',
            includedSamples: historySamples,
          };
        }
        const scope = JSON.stringify([...nextAllIncluded].sort());
        for (const [key, report] of Object.entries(updatedReports)) {
          if (key !== targetReportId && report.prefix === 'ALL'
            && JSON.stringify([...(report.includedSamples || [])].sort()) === scope) {
            delete updatedReports[key];
          }
        }
        updatedReports[targetReportId] = {
          id: targetReportId, prefix: 'ALL', version: nextVersion,
          pdfUrl: response.pdfUrl, pdfViewUrl: response.pdfViewUrl, docsUrl: response.docsUrl,
          gasRequestId: job.requestId, docId: response.docId, pdfId: response.pdfId,
          pdfFileName: response.fileName, pdfCreatedAt: publishedAt, publishedBy,
          status: 'completed', includedSamples: nextAllIncluded,
        };
        const coverage = buildReportCoverage({
          sampleList: allSamplesForAll,
          reports: updatedReports,
          allReportPdfUrl: response.pdfUrl || currentDraft.pdfUrl,
          allReportStatus: 'completed',
          allReportIncludedSamples: nextAllIncluded
        });

        newStatus = isBatchReportComplete(coverage, backup.resultData) ? 'completed' : 'draft';

        updatePayload = {
          page1Data: inputPage1Data,
          resultData: inputResultData,
          status: newStatus,
          version: nextVersion,
          pdfUrl: response.pdfUrl || undefined,
          pdfViewUrl: response.pdfViewUrl || undefined,
          docsUrl: response.docsUrl || undefined,
          pdfFileName: response.fileName || undefined,
          pdfCreatedAt: publishedAt,
          includedSamples: nextAllIncluded,
          reports: updatedReports,
          allReportStatus: 'completed'
        };
      }

      const historyDocId = `v${nextVersion}_${targetReportId}`;
      const historyData = {
        version: nextVersion,
        prefix: isPrefixReport ? (prefix === '' ? '_NO_PREFIX_' : prefix) : 'ALL',
        reportId: targetReportId,
        pdfUrl: response.pdfUrl || '',
        pdfViewUrl: response.pdfViewUrl || '',
        docsUrl: response.docsUrl || '',
        gasRequestId: job.requestId, docId: response.docId, pdfId: response.pdfId,
        pdfFileName: response.fileName || (isPrefixReport ? `KQ_Nhóm_${prefix || 'Không_tiền_tố'}_Bản_v${nextVersion}` : `KQ_Bản_v${nextVersion}`),
        publishedAt,
        publishedBy,
        includedSamples: includedSamples || [],
        page1DataBackup: JSON.parse(JSON.stringify(backup.page1Data || {})),
        resultDataBackup: JSON.parse(JSON.stringify(backup.resultData || {})),
        status: 'published'
      };
      const publishedValues = ['SOP-03', 'trifluralin-gcms'].includes(job.sourceSopId)
        ? capturePublishedValues(payload, job.includedSamples) : undefined;
      const historyWithValues = publishedValues ? { ...historyData, publishedValues } : historyData;
      const saved = await this.saveDraft(
        requestId,
        updatePayload,
        false,
        true,
        newStatus === 'completed' ? 'published' : 'publish_partial',
        'publish',
        { id: historyDocId, data: publishedValues && new TextEncoder().encode(JSON.stringify(historyWithValues)).length <= 900 * 1024
          ? historyWithValues : historyData, expectedRevision: revision, job, legacy: legacyHistory, onCommitted }
      );
      if (!saved) {
        // A transaction may have committed even if the client lost its acknowledgement.
        const historyRef = doc(ref, 'history', historyDocId);
        const committed = (await getDocFromServer(historyRef)).data();
        if (committed?.['gasRequestId'] !== job.requestId || committed?.['docId'] !== response.docId
          || committed?.['pdfId'] !== response.pdfId) {
          throw new Error('Không thể lưu đồng thời kết quả xuất bản và lịch sử báo cáo!');
        }
        const [committedMeta, committedDetail] = await Promise.all([getDocFromServer(ref), getDocFromServer(detailRef)]);
        const detail = committedDetail.data();
        onCommitted?.(publicationRevision(committedMeta.data(), detail),
          publicationInputSignature(committedMeta.data()?.['sampleList'], committedMeta.data()?.['sopId'], detail?.['page1Data'], detail?.['resultData']));
      }

      const displayName = prefix !== undefined && prefix !== null && prefix !== 'ALL'
        ? (prefix === '' ? ' (Không tiền tố)' : ` (nhóm ${prefix})`)
        : ' (Tất cả mẫu)';

      try {
        const publishEventId = await this.logActivity(
        'PUBLISH_RESULT_REPORT',
        `Xuất bản báo cáo kết quả bản v${nextVersion}${displayName}: ${currentDraft.sopName} (Mã yêu cầu: ${requestId})`,
        requestId,
        currentDraft.sopId || '',
        currentDraft.sopName || '',
        { version: nextVersion, reportId: targetReportId, prefix: prefix ?? 'ALL' }
        );
        if (publishEventId) {
          await this.notificationCenter.dispatchActivityProjectionIfEnabled(publishEventId);
        }
      } catch (error) {
        console.error('Publication committed; activity notification failed:', error);
      }

      this.toast.show(`Báo cáo PDF ${isPrefixReport ? (prefix === '' ? 'Không tiền tố' : 'nhóm ' + prefix) : 'chung'} bản v${nextVersion} đã được tạo và lưu thành công!`, 'success');
      return {
        success: true,
        pdfUrl: response.pdfUrl,
        pdfViewUrl: response.pdfViewUrl,
        docsUrl: response.docsUrl,
        newStatus,
        version: nextVersion,
        publishedAt,
        publishedBy,
        prefix,
        publicationId: historyDocId
      };
    } catch (e: any) {
      console.error('Error publishing report:', e);
      const rawError = e?.message || 'Không xác định được nguyên nhân lỗi.';
      const error = /resource.exhausted|quota exceeded|HTTP 429/i.test(rawError)
        ? 'Chưa thể phát hành báo cáo vì Firestore đang giới hạn tài nguyên. Vui lòng thử lại khi hạn mức khả dụng; không cần tạo lại báo cáo.'
        : rawError;
      return { success: false, error };
    }
  }



  /**
   * Tự chữa dữ liệu cũ đã phủ đủ báo cáo nhưng status bị autosave kéo về draft.
   */
  async reconcileCompletionStatus(
    requestId: string,
    draft: AnalysisResultDraft,
    sampleList: string[],
    statusReason?: string
  ): Promise<boolean> {
    if (draft.status === 'completed') return false;
    if (statusReason && ['manual_edit', 'manual_edit_changed', 'reset', 'restore', 'explicit_draft'].includes(statusReason)) {
      return false;
    }

    const coverage = buildReportCoverage({
      sampleList,
      reports: draft.reports,
      allReportPdfUrl: draft.pdfUrl,
      allReportStatus: draft.allReportStatus,
      allReportIncludedSamples: draft.includedSamples
    });
    if (!isBatchReportComplete(coverage, draft.resultData)) return false;

    try {
      const metaRef = this.getDocRef(requestId);
      const metaSnap = await getDoc(metaRef);
      if (!metaSnap.exists()) return false;
      const reconcilePatch = {
        status: 'completed',
        resultStatusReason: 'reconciled',
        lastUpdated: serverTimestamp()
      };
      const completedProjection = {
        id: requestId,
        ...metaSnap.data(),
        status: 'completed'
      } as Request;
      if (this.qcArchiveFlags?.captureEnabled?.() === true) {
        const detailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', requestId);
        const mutationId = createMutationId('reconcile-status');
        const capturedAt = new Date().toISOString();
        const actorUid = this.auth.currentUser()?.uid || '';
        await runTransaction(this.fb.db, async transaction => {
          const [freshMeta, freshDetail] = await Promise.all([transaction.get(metaRef), transaction.get(detailRef)]);
          if (!freshMeta.exists() || freshMeta.data()['status'] === 'completed') return;
          const staged = await prepareQcSpikeCaptureInTransaction(this.fb.db, transaction, {
            appId: this.fb.APP_ID,
            actorUid,
            mutationId,
            capturedAt,
            changes: [{
              requestId,
              before: pairFromTransactionSnapshots(requestId, freshMeta, freshDetail),
              after: pairFromVerifiedData(
                requestId,
                applyDocMutation(freshMeta.data(), reconcilePatch, 'update'),
                freshDetail.exists() ? freshDetail.data() : null,
              ),
            }],
          });
          transaction.update(metaRef, reconcilePatch);
          applyQcSpikeCaptureInTransaction(this.fb.db, transaction, this.fb.APP_ID, staged);
        });
      } else {
        const batch = writeBatch(this.fb.db);
        batch.update(metaRef, reconcilePatch);
        await batch.commit();
      }
      await this.dailyChecklistMaterializer.materializeRequestBestEffort(
        completedProjection,
        'ResultService.reconcileCompletionStatus'
      );
      await this.logActivity(
        'RECONCILE_RESULT_STATUS',
        `Tự động sửa trạng thái mẻ đã có đủ báo cáo từ nháp sang hoàn tất (Mã yêu cầu: ${requestId})`,
        requestId,
        draft.sopId || '',
        draft.sopName || '',
        { version: draft.version ?? 0 }
      );
      return true;
    } catch (error) {
      console.error('[ResultService] Failed to reconcile completion status:', error);
      return false;
    }
  }

  private timestampToMillis(value: any): number | null {
    if (!value) return null;
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (value instanceof Date) return value.getTime();
    if (typeof value === 'string' || typeof value === 'number') {
      const parsed = new Date(value).getTime();
      return Number.isFinite(parsed) ? parsed : null;
    }
    if (typeof value.seconds === 'number') return value.seconds * 1000;
    return null;
  }

  /**
   * Tự khóa lại một phiên "Mở khóa & chỉnh sửa" nếu người dùng chưa thay đổi
   * dữ liệu báo cáo. Mặc định chờ 3 phút để tránh vừa mở khóa đã bị đóng ngay.
   */
  async relockUnchangedManualEdit(
    requestId: string,
    minAgeMs = 3 * 60 * 1000,
    force = false
  ): Promise<boolean> {
    try {
      const metaRef = this.getDocRef(requestId);
      const metaSnap = await getDoc(metaRef);
      if (!metaSnap.exists()) return false;

      const metaData = metaSnap.data();
      if (metaData['status'] !== 'draft' || metaData['resultStatusReason'] !== 'manual_edit') {
        return false;
      }

      const startedAtMs = this.timestampToMillis(
        metaData['manualEditStartedAt'] || metaData['lastUpdated']
      );
      if (!force) {
        if (!startedAtMs || Date.now() - startedAtMs < minAgeMs) return false;
      }

      const currentDraft = await this.getDraft(requestId);
      if (!currentDraft) return false;

      const coverage = buildReportCoverage({
        sampleList: metaData['sampleList'] || [],
        reports: currentDraft.reports,
        allReportPdfUrl: currentDraft.pdfUrl,
        allReportStatus: currentDraft.allReportStatus,
        allReportIncludedSamples: currentDraft.includedSamples
      });
      if (!isBatchReportComplete(coverage, currentDraft.resultData)) return false;

      const relockPatch = {
        status: 'completed',
        resultStatusReason: 'manual_edit_unchanged',
        manualEditStartedAt: deleteField(),
        manualEditChangedAt: deleteField(),
        lastUpdated: serverTimestamp()
      };
      if (this.qcArchiveFlags?.captureEnabled?.() === true) {
        const detailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', requestId);
        const mutationId = createMutationId('relock');
        const capturedAt = new Date().toISOString();
        const actorUid = this.auth.currentUser()?.uid || '';
        await runTransaction(this.fb.db, async transaction => {
          const [freshMeta, freshDetail] = await Promise.all([transaction.get(metaRef), transaction.get(detailRef)]);
          if (!freshMeta.exists() || freshMeta.data()['status'] !== 'draft'
            || freshMeta.data()['resultStatusReason'] !== 'manual_edit') {
            return;
          }
          const staged = await prepareQcSpikeCaptureInTransaction(this.fb.db, transaction, {
            appId: this.fb.APP_ID,
            actorUid,
            mutationId,
            capturedAt,
            changes: [{
              requestId,
              before: pairFromTransactionSnapshots(requestId, freshMeta, freshDetail),
              after: pairFromVerifiedData(
                requestId,
                applyDocMutation(freshMeta.data(), relockPatch, 'update'),
                freshDetail.exists() ? freshDetail.data() : null,
              ),
            }],
          });
          transaction.update(metaRef, relockPatch);
          applyQcSpikeCaptureInTransaction(this.fb.db, transaction, this.fb.APP_ID, staged);
        });
      } else {
        const batch = writeBatch(this.fb.db);
        batch.update(metaRef, relockPatch);
        await batch.commit();
      }

      await this.dailyChecklistMaterializer.materializeRequestBestEffort({
        id: requestId,
        ...metaData,
        status: 'completed'
      } as Request, 'ResultService.relockUnchangedManualEdit');

      await this.logActivity(
        'RELOCK_UNCHANGED_RESULT_EDIT',
        `Tự động khóa lại mẻ do mở khóa nhưng không thay đổi dữ liệu (Mã yêu cầu: ${requestId})`,
        requestId,
        currentDraft.sopId || '',
        currentDraft.sopName || '',
        { version: currentDraft.version ?? 0 }
      );
      return true;
    } catch (error) {
      console.error('[ResultService] Failed to relock unchanged manual edit:', error);
      return false;
    }
  }

  /**
   * Mở khóa và chỉnh sửa (Chỉ chuyển status về draft, giữ nguyên các trường khác để tăng ver khi xuất bản lại)
   */
  async unlockToEdit(requestId: string): Promise<AnalysisResultDraft | null> {
    try {
      const metaSnap = await getDoc(this.getDocRef(requestId));
      if (!metaSnap.exists()) {
        throw new Error('Mẻ chạy không tồn tại!');
      }
      const metaData = metaSnap.data();
      if (!this.assertWriteAllowed({ id: requestId, ...metaData }, 'unlock', metaData['status'])) {
        return null;
      }

      const currentDraft = await this.getDraft(requestId);
      if (!currentDraft) {
        throw new Error('Mẻ chạy không tồn tại!');
      }

      if (currentDraft.status !== 'completed') {
        this.toast.show('Mẻ chạy không ở trạng thái hoàn thành!', 'info');
        return null;
      }

      const updatedResult: Partial<AnalysisResultDraft> = {
        status: 'draft'
      };

      const saved = await this.saveDraft(requestId, updatedResult, false, true, 'manual_edit', 'unlock');
      if (!saved) {
        throw new Error('Không thể cập nhật trạng thái nháp của mẻ chạy!');
      }

      await this.logActivity(
        'UNLOCK_RESULT_EDIT',
        `Mở khóa chỉnh sửa mẻ chạy (chuẩn bị tăng phiên bản): ${currentDraft.sopName} (Mã yêu cầu: ${requestId})`,
        requestId,
        currentDraft.sopId || '',
        currentDraft.sopName || '',
        { version: currentDraft.version ?? 0 }
      );

      this.toast.show('Đã mở khóa kết quả mẻ chạy để chỉnh sửa!', 'success');
      return await this.getDraft(requestId);
    } catch (e: any) {
      console.error('Error unlocking to edit:', e);
      console.error('[ResultService] Không thể mở khóa kết quả:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
      return null;
    }
  }

  /**
   * Xóa sạch kết quả nhập liệu và dọn dẹp toàn bộ file báo cáo cũ trên Drive
   */
  async resetResults(
    requestId: string,
    initialDraft: AnalysisResultDraft
  ): Promise<AnalysisResultDraft | null> {
    try {
      if (await this.getPendingPublication(requestId)) {
        this.toast.show('Mẻ còn giao dịch xuất phiếu đang chờ. Hãy khôi phục giao dịch trước khi đặt lại kết quả.', 'error');
        return null;
      }
      const ref = this.getDocRef(requestId);
      const docSnap = await getDoc(ref);
      if (!docSnap.exists()) {
        throw new Error('Mẻ chạy không tồn tại!');
      }
      const reqData = docSnap.data();
      if (!this.assertWriteAllowed({ id: requestId, ...reqData }, 'reset', reqData['status'])) {
        return null;
      }
      const currentDraft = await this.getDraft(requestId);
      if (!currentDraft) {
        throw new Error('Không thể nạp dữ liệu nháp của mẻ chạy!');
      }

      // 1. Thu thập tất cả tệp in của bản hiện tại + các bản in trong lịch sử
      const filesToArchive: { pdfUrl?: string; docsUrl?: string }[] = [];
      if (currentDraft.pdfUrl || currentDraft.docsUrl) {
        filesToArchive.push({ pdfUrl: currentDraft.pdfUrl, docsUrl: currentDraft.docsUrl });
      }
      if (currentDraft.reports) {
        Object.keys(currentDraft.reports).forEach(prefix => {
          const rep = currentDraft.reports![prefix];
          if (rep.pdfUrl || rep.docsUrl) {
            filesToArchive.push({ pdfUrl: rep.pdfUrl || undefined, docsUrl: rep.docsUrl || undefined });
          }
        });
      }

      const historyList = await this.getHistory(requestId);
      historyList.forEach(hist => {
        if (hist.pdfUrl || hist.docsUrl) {
          filesToArchive.push({ pdfUrl: hist.pdfUrl, docsUrl: hist.docsUrl });
        }
      });

      // 2. Gọi sang GAS để dọn dẹp lưu trữ toàn bộ các file này
      if (filesToArchive.length > 0) {
        this.toast.show('Đang di chuyển toàn bộ tệp báo cáo liên quan vào thư mục “Archived”...', 'info');
        await this.reportService.archiveReports(filesToArchive, requestId);
      }

      // 3. Lưu bản sao lưu lưu trữ (append-only): không ghi đè bản đã xuất bản trước đó
      if (currentDraft.pdfUrl || currentDraft.docsUrl || Object.keys(currentDraft.reports || {}).length > 0) {
        const archivedAt = new Date().toISOString();
        const writeArchivalHistory = async (baseId: string, payload: Record<string, any>) => {
          const baseRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'requests', requestId, 'history', baseId);
          const existingSnap = await getDoc(baseRef);
          if (!existingSnap.exists()) {
            await setDoc(baseRef, payload);
            return;
          }
          const archiveRef = doc(
            this.fb.db,
            'artifacts',
            this.fb.APP_ID,
            'requests',
            requestId,
            'history',
            `${baseId}_archived_${Date.now()}`
          );
          await setDoc(archiveRef, { ...payload, archivedAt });
        };

        const currentReports2 = currentDraft.reports || {};
        if (Object.keys(currentReports2).length > 0) {
          for (const reportId of Object.keys(currentReports2)) {
            const rep = currentReports2[reportId];
            const repPrefix = rep.prefix || reportId; // backward compatibility
            await writeArchivalHistory(`v${rep.version}_${reportId}`, {
              version: rep.version || 1,
              prefix: repPrefix,
              reportId: reportId,
              pdfUrl: rep.pdfUrl || '',
              pdfViewUrl: rep.pdfViewUrl || '',
              docsUrl: rep.docsUrl || '',
              pdfFileName: rep.pdfFileName || `[HUY]_KQ_Nhóm_${repPrefix}_Bản_v${rep.version}`,
              publishedAt: rep.pdfCreatedAt || currentDraft.updatedAt || archivedAt,
              publishedBy: currentDraft.updatedBy || 'Unknown',
              page1DataBackup: rep.publishedBackup?.page1Data || currentDraft.page1Data || {},
              resultDataBackup: rep.publishedBackup?.resultData || currentDraft.resultData || {},
              ...(rep.gasRequestId && rep.docId && rep.pdfId ? { gasRequestId: rep.gasRequestId, docId: rep.docId, pdfId: rep.pdfId } : {}),
              includedSamples: rep.includedSamples || [],
              status: 'archived'
            });
          }
        }
        if ((currentDraft.pdfUrl || currentDraft.docsUrl) && !Object.values(currentReports2).some(rep =>
          (currentDraft.pdfUrl && getSafeGoogleUrl(rep.pdfUrl, 'pdf') === getSafeGoogleUrl(currentDraft.pdfUrl, 'pdf')) ||
          (currentDraft.docsUrl && getSafeGoogleUrl(rep.docsUrl, 'doc') === getSafeGoogleUrl(currentDraft.docsUrl, 'doc'))
        )) {
          const currentVersion = currentDraft.version || 1;
          await writeArchivalHistory(`v${currentVersion}`, {
            version: currentVersion,
            pdfUrl: currentDraft.pdfUrl || '',
            pdfViewUrl: currentDraft.pdfViewUrl || '',
            docsUrl: currentDraft.docsUrl || '',
            pdfFileName: currentDraft.pdfFileName || `[HUY]_KQ_Bản_v${currentVersion}`,
            publishedAt: currentDraft.pdfCreatedAt || currentDraft.updatedAt || archivedAt,
            publishedBy: currentDraft.updatedBy || 'Unknown',
            page1DataBackup: currentDraft.publishedBackup?.page1Data || currentDraft.page1Data || {},
            resultDataBackup: currentDraft.publishedBackup?.resultData || currentDraft.resultData || {},
            status: 'archived'
          });
        }
      }

      // 4. Dùng đúng nguồn mặc định SOP như lần mở đầu tiên; không suy đoán
      // giá trị dựa trên dữ liệu cũ vì sẽ làm sai checkbox/QC/vial/khối lượng.
      const resetResult: AnalysisResultDraft = {
        ...JSON.parse(JSON.stringify(initialDraft)),
        id: requestId,
        requestId,
        sopId: initialDraft.sopId || currentDraft.sopId || reqData['sopId'] || '',
        sopName: initialDraft.sopName || currentDraft.sopName || reqData['sopName'] || '',
        status: 'draft',
        version: 0,
        pdfUrl: '',
        pdfViewUrl: '',
        docsUrl: '',
        pdfFileName: '',
        pdfCreatedAt: '',
        reports: {},
        updatedAt: new Date().toISOString(),
        updatedBy: this.auth.currentUser()?.displayName || 'Unknown'
      };

      const resetPage1Data = JSON.parse(JSON.stringify(resetResult.page1Data || {}));
      const resetResultData = JSON.parse(JSON.stringify(resetResult.resultData || {}));

      const detailRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'results_details', requestId);
      const resetMetaPatch = {
        status: 'draft',
        resultStatusReason: 'reset',
        lastUpdated: serverTimestamp(),
        analysisResultSummary: {
          version: 0,
          updatedAt: resetResult.updatedAt,
          updatedBy: resetResult.updatedBy
        },
        analysisResult: deleteField()
      };
      const resetDetailPayload = {
        requestId,
        sopId: resetResult.sopId,
        page1Data: resetPage1Data,
        resultData: resetResultData,
        updatedAt: resetResult.updatedAt,
        updatedBy: resetResult.updatedBy
      };

      if (this.qcArchiveFlags?.captureEnabled?.() === true) {
        const mutationId = createMutationId('reset');
        const capturedAt = resetResult.updatedAt || new Date().toISOString();
        const actorUid = this.auth.currentUser()?.uid || '';
        await runTransaction(this.fb.db, async transaction => {
          const [freshMeta, freshDetail] = await Promise.all([transaction.get(ref), transaction.get(detailRef)]);
          if (!freshMeta.exists()) throw new Error('Mẻ chạy không tồn tại!');
          const staged = await prepareQcSpikeCaptureInTransaction(this.fb.db, transaction, {
            appId: this.fb.APP_ID,
            actorUid,
            mutationId,
            capturedAt,
            changes: [{
              requestId,
              before: pairFromTransactionSnapshots(requestId, freshMeta, freshDetail),
              after: pairFromVerifiedData(
                requestId,
                applyDocMutation(freshMeta.data(), resetMetaPatch, 'update'),
                applyDocMutation(null, resetDetailPayload, 'set'),
              ),
            }],
          });
          transaction.update(ref, resetMetaPatch);
          transaction.set(detailRef, resetDetailPayload);
          applyQcSpikeCaptureInTransaction(this.fb.db, transaction, this.fb.APP_ID, staged);
        });
      } else {
        const batch = writeBatch(this.fb.db);
        batch.update(ref, resetMetaPatch);
        batch.set(detailRef, resetDetailPayload);
        await batch.commit();
      }

      const resetEventId = await this.logActivity(
        'RESET_RESULT_DATA',
        `Đặt lại toàn bộ dữ liệu kết quả mẻ chạy: ${currentDraft.sopName || reqData['sopName']} (Mã yêu cầu: ${requestId})`,
        requestId,
        currentDraft.sopId || reqData['sopId'] || '',
        currentDraft.sopName || reqData['sopName'] || '',
        { version: currentDraft.version ?? 0 }
      );
      if (resetEventId) {
        await this.notificationCenter.dispatchActivityProjectionIfEnabled(resetEventId);
      }

      this.toast.show('Đã reset và xóa toàn bộ số liệu của mẻ chạy thành công!', 'success');
      return resetResult;
    } catch (e: any) {
      console.error('Error resetting results:', e);
      console.error('[ResultService] Không thể đặt lại kết quả:', e);
      this.toast.show('Không thể lưu thay đổi. Vui lòng thử lại.', 'error');
      return null;
    }
  }

  /**
   * Giành/Thiết lập khóa chỉnh sửa mẻ chạy theo giao thức transaction nguyên tử
   */
  async acquireLock(
    requestId: string,
    email: string,
    displayName: string,
    options: { mode?: 'acquire' | 'takeover'; expectedLockerEmail?: string } = {}
  ): Promise<AcquireLockResult> {
    if (!canUserEditResults(this.getEditCapability())) {
      return { acquired: false, reason: 'no_permission' };
    }
    const mode = options.mode ?? 'acquire';
    try {
      const ref = this.getDocRef(requestId);
      const outcome = await runTransaction(this.fb.db, async (transaction): Promise<AcquireLockResult> => {
        const snap = await transaction.get(ref);
        if (!snap.exists()) {
          return { acquired: false, reason: 'not_found' };
        }
        const data = snap.data();
        if (data['status'] === 'completed') {
          return { acquired: false, reason: 'completed' };
        }
        const currentLocker = typeof data['lockedBy'] === 'string' ? data['lockedBy'].trim() : '';
        const normalizedCurrent = currentLocker.toLowerCase();
        const normalizedCaller = email.trim().toLowerCase();
        const activeLockedByOthers = isRunActivelyLockedByOthers({ id: requestId, ...data }, email);

        if (mode !== 'takeover') {
          if (activeLockedByOthers) {
            return {
              acquired: false,
              reason: 'locked_by_others',
              lockedByName: data['lockedByName'] || currentLocker
            };
          }
          transaction.update(ref, {
            lockedBy: email,
            lockedByName: displayName,
            lockedAt: normalizedCurrent === normalizedCaller && data['lockedAt'] ? data['lockedAt'] : serverTimestamp(),
            lastActiveAt: serverTimestamp(),
            lastUpdated: serverTimestamp()
          });
          return { acquired: true };
        }

        // Takeover có kiểm soát
        if (!currentLocker || normalizedCurrent === normalizedCaller || !activeLockedByOthers) {
          transaction.update(ref, {
            lockedBy: email,
            lockedByName: displayName,
            lockedAt: normalizedCurrent === normalizedCaller && data['lockedAt'] ? data['lockedAt'] : serverTimestamp(),
            lastActiveAt: serverTimestamp(),
            lastUpdated: serverTimestamp()
          });
          return { acquired: true };
        }

        if (options.expectedLockerEmail && normalizedCurrent !== options.expectedLockerEmail.trim().toLowerCase()) {
          return {
            acquired: false,
            reason: 'conflict',
            lockedByName: data['lockedByName'] || currentLocker
          };
        }

        transaction.update(ref, {
          lockedBy: email,
          lockedByName: displayName,
          lockedAt: serverTimestamp(),
          lastActiveAt: serverTimestamp(),
          lastUpdated: serverTimestamp(),
          lockTakeoverFrom: currentLocker,
          lockTakeoverByUid: this.auth.currentUser()?.uid || '',
          lockTakeoverAt: serverTimestamp()
        });
        return { acquired: true };
      });
      return outcome;
    } catch (e: any) {
      console.warn('[ResultService] Failed to acquire lock:', e?.message || e);
      return { acquired: false, reason: 'error' };
    }
  }

  /**
   * Cập nhật thời điểm hoạt động cuối cùng chỉ khi caller hiện đang giữ khóa (Heartbeat)
   */
  async updateHeartbeat(requestId: string): Promise<boolean> {
    if (!canUserEditResults(this.getEditCapability())) return false;
    const callerEmail = (this.auth.currentUser()?.email || '').trim().toLowerCase();
    if (!callerEmail) return false;
    try {
      const ref = this.getDocRef(requestId);
      return await runTransaction(this.fb.db, async (transaction) => {
        const snap = await transaction.get(ref);
        if (!snap.exists()) return false;
        const data = snap.data();
        const locker = typeof data['lockedBy'] === 'string' ? data['lockedBy'].trim().toLowerCase() : '';
        if (!locker || locker !== callerEmail || data['status'] === 'completed') {
          return false;
        }
        transaction.update(ref, {
          lastActiveAt: serverTimestamp(),
          lastUpdated: serverTimestamp()
        });
        return true;
      });
    } catch (e: any) {
      console.warn('[ResultService] Failed to update heartbeat:', e?.message || e);
      return false;
    }
  }

  /**
   * Giải phóng khóa chỉnh sửa chỉ khi caller hiện đang giữ khóa
   */
  async releaseLock(requestId: string): Promise<boolean> {
    if (!canUserEditResults(this.getEditCapability())) return false;
    const callerEmail = (this.auth.currentUser()?.email || '').trim().toLowerCase();
    if (!callerEmail) return false;
    try {
      const ref = this.getDocRef(requestId);
      return await runTransaction(this.fb.db, async (transaction) => {
        const snap = await transaction.get(ref);
        if (!snap.exists()) return false;
        const data = snap.data();
        const locker = typeof data['lockedBy'] === 'string' ? data['lockedBy'].trim().toLowerCase() : '';
        if (!locker || locker !== callerEmail) {
          return false;
        }
        transaction.update(ref, {
          lockedBy: deleteField(),
          lockedByName: deleteField(),
          lockedAt: deleteField(),
          lastActiveAt: deleteField(),
          lockTakeoverFrom: deleteField(),
          lockTakeoverByUid: deleteField(),
          lockTakeoverAt: deleteField(),
          lastUpdated: serverTimestamp()
        });
        return true;
      });
    } catch (e: any) {
      console.warn('[ResultService] Failed to release lock:', e?.message || e);
      return false;
    }
  }
}
