import { readStandardPages } from './standard-pages';
import { Injectable, inject } from '@angular/core';
import { FirebaseService } from '../../../core/services/firebase.service';
import { AuthService } from '../../../core/services/auth.service';
import {
  doc, collection, getDocs, getDocFromServer,
  serverTimestamp, runTransaction, query, where
} from 'firebase/firestore';
import { ReferenceStandard, UsageLog, ImportPreviewItem, ImportUsageLogPreviewItem } from '../../../core/models/standard.model';
import { generateSlug } from '../../../shared/utils/utils';
import { parseStandardQuantity } from '../../../shared/utils/standard-amount';
import { canAutoReleaseExpiredStandard, parseStandardDate } from '../../../shared/utils/standard-fefo';
import { ProgressService } from '../../../core/services/progress.service';
import { StandardCacheService } from './standard-cache.service';
import { StandardCrudService } from './standard-crud.service';
import {
  buildStandardCodeEvent,
  normalizeStandardCodeOperationId,
  StandardCodeRegistryService,
} from './standard-code-registry.service';
import { StandardUsageService } from './standard-usage.service';
import { ActivityEventService } from '../../../core/services/activity-event.service';
import { hasUnreleasedCodeLifecycle, isSpecialInternalId, isValidInternalId, normalizeInternalId } from '../../../shared/utils/standard-internal-id';
import { buildStandardSearchIndexFields } from '../../../shared/utils/standard-query';
import { SAFE_XLSX_IMPORT_READ_OPTIONS } from '../../../shared/utils/spreadsheet-file-security';
import {
  STANDARD_IMPORT_MAX_ATOMIC_WRITES,
  STANDARD_IMPORT_MAX_LIFECYCLE_RULE_ACCESS_COST,
  buildSafeImportMetadata,
  computeImportChanges,
  countAtomicStandardImportWrites,
  isExpiredLotReplacement,
  parseExcelDateDetailed,
  parseStandardImportRows,
  validateStandardImportFile
} from './standard-import.utils';

export interface StandardImportSaveResult {
  created: number;
  updated: number;
  restored: number;
  skippedInvalid: number;
  skippedLogs: number;
}

export interface StandardImportWorkbookPreview {
  sheetNames: string[];
  selectedSheet: string;
  items: ImportPreviewItem[];
}

/**
 * StandardImportService — Import dữ liệu từ Excel.
 *
 * Bao gồm: parse tệp Excel chuẩn và nhật ký sử dụng,
 * preview trước khi lưu, batch-save vào Firestore.
 */
@Injectable({ providedIn: 'root' })
export class StandardImportService {
  private fb = inject(FirebaseService);
  private auth = inject(AuthService);
  private cache = inject(StandardCacheService);
  private crud = inject(StandardCrudService);
  private codeRegistry = inject(StandardCodeRegistryService);
  private usage = inject(StandardUsageService);
  private progressService = inject(ProgressService);
  private activityEvents = inject(ActivityEventService);

  // ─── Excel Date Parser ────────────────────────────────────────────────────────
  parseExcelDate(val: unknown): string {
    return parseExcelDateDetailed(val).value;
  }

  // ─── Parse Standards Excel ────────────────────────────────────────────────────
  async parseExcelWorkbook(file: File, sheetName?: string): Promise<StandardImportWorkbookPreview> {
    validateStandardImportFile(file);
    const buffer = await this.readFileAsArrayBuffer(file);
    const workbookData = await this.readWorkbookInWorker(buffer, sheetName);
    const existingStandards = await this.cache.getCompleteCatalogue();
    const items = parseStandardImportRows(workbookData.rows, {
      sourceSheet: workbookData.selectedSheet,
      existingStandards,
      generateSearchKey: standard => this.crud.generateSearchKey(standard)
    });
    return {
      sheetNames: workbookData.sheetNames,
      selectedSheet: workbookData.selectedSheet,
      items
    };
  }

  async parseExcelData(file: File, sheetName?: string): Promise<ImportPreviewItem[]> {
    return (await this.parseExcelWorkbook(file, sheetName)).items;
  }

  private readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(new Error('Không thể đọc tệp từ thiết bị.'));
      reader.onabort = () => reject(new Error('Việc đọc tệp đã bị hủy.'));
      reader.readAsArrayBuffer(file);
    });
  }

  private async readWorkbookInWorker(
    buffer: ArrayBuffer,
    sheetName?: string
  ): Promise<{ sheetNames: string[]; selectedSheet: string; rows: Record<string, unknown>[] }> {
    if (typeof Worker === 'undefined') {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(buffer, SAFE_XLSX_IMPORT_READ_OPTIONS);
      const sheetNames = workbook.SheetNames.filter(name => Boolean(workbook.Sheets[name]?.['!ref']));
      if (!sheetNames.length) throw new Error('Tệp Excel không có trang tính dữ liệu.');
      const selectedSheet = sheetName && sheetNames.includes(sheetName) ? sheetName : sheetNames[0];
      return {
        sheetNames,
        selectedSheet,
        rows: XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[selectedSheet], {
          defval: '',
          raw: false
        })
      };
    }

    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./standard-import.worker', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        worker.terminate();
        if (data?.error) reject(new Error(data.error));
        else resolve(data);
      };
      worker.onerror = event => {
        worker.terminate();
        reject(new Error(event.message || 'Không thể đọc tệp Excel bằng chế độ xử lý nhanh.'));
      };
      worker.postMessage({ buffer, sheetName }, [buffer]);
    });
  }

  async saveImportedData(data: ImportPreviewItem[]): Promise<StandardImportSaveResult> {
    if ((data || []).some(item => item.mode === 'CONFLICT')) {
      throw new Error('Còn dòng xung đột. Hãy xử lý các dòng màu đỏ trước khi nhập dữ liệu.');
    }
    const validItems = (data || []).filter(item => item.isValid);
    const skippedInvalid = (data || []).length - validItems.length;
    if (validItems.length === 0) {
      throw new Error('Không có dòng hợp lệ để nhập. Vui lòng kiểm tra lỗi trong bảng xem trước.');
    }
    if (!this.auth.canEditStandards()) throw new Error('Bạn không có quyền nhập danh mục chuẩn.');
    const importer = this.auth.currentUser();
    if (!importer?.uid) throw new Error('Phiên đăng nhập không hợp lệ; không thể ghi lịch sử cấp mã.');

    // Preflight strong internal identities first so the same fresh Firestore
    // documents can be reused for deterministic-id validation below.
    const existing = new Map<string, ReferenceStandard>();
    const standardsCollection = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards`);
    const internalIds = [...new Set(
      validItems
        .map(item => normalizeInternalId(item.parsed.internal_id))
        .filter((value): value is string => Boolean(value) && !isSpecialInternalId(value))
    )];
    const activeByInternalId = new Map<string, ReferenceStandard[]>();
    const freshExistingIds = new Set<string>();
    const scope = this.auth.getRequestScope();
    const certified = await this.codeRegistry.isNormalizationCertified();
    for (let offset = 0; offset < internalIds.length; offset += 30) {
      const snapshot = await readStandardPages(certified
        ? query(standardsCollection,where('internal_id','in',internalIds.slice(offset,offset+30)))
        : standardsCollection);
      snapshot.docs.forEach(document => {
        const standard = { id: document.id, ...document.data() } as ReferenceStandard;
        freshExistingIds.add(standard.id);
        existing.set(standard.id, standard);
        if (!hasUnreleasedCodeLifecycle(standard)) return;
        const key = normalizeInternalId(standard.internal_id);
        activeByInternalId.set(key, [...(activeByInternalId.get(key) || []), standard]);
      });
      if (!certified) break;
    }

    const identityConflicts: ImportPreviewItem[] = [];
    const replacedOwnerIds = new Map<string, string>();
    validItems.forEach(item => {
      const internalKey = normalizeInternalId(item.parsed.internal_id);
      const matches = internalKey ? activeByInternalId.get(internalKey) || [] : [];
      if (!isSpecialInternalId(internalKey) && matches.length > 1) {
        item.mode = 'CONFLICT';
        item.isValid = false;
        item.errorMessage = 'Có nhiều chuẩn đang hoạt động cùng Số nhận diện; cần xử lý các hồ sơ đang dùng chung mã trước khi nhập dữ liệu.';
        identityConflicts.push(item);
        return;
      }
      if (!isSpecialInternalId(internalKey) && matches.length === 1) {
        const matched = matches[0];
        if (matched._isDeleted === true || matched.status === 'DELETED') {
          item.mode = 'CONFLICT';
          item.isValid = false;
          item.errorMessage = `Mã ${internalKey} vẫn thuộc hồ sơ đã ẩn ${matched.id} nhưng chưa ghi nhận trả mã. Hãy mở Thu hồi mã chuẩn đã ẩn trước khi nhập dữ liệu.`;
          identityConflicts.push(item);
          return;
        }
        if (isExpiredLotReplacement(matched, item.parsed.lot_number)) {
          // The preview was built while the old lot was still valid, so the
          // row still points at the old record.
          if (item.parsed.id === matched.id) {
            throw new Error(`Lô cũ đang giữ mã ${internalKey} đã hết hạn sau khi xem trước. Hãy xem trước lại tệp; chưa có dữ liệu nào được ghi.`);
          }
          item.mode = 'CREATE';
          item.changes = [];
          replacedOwnerIds.set(internalKey, matched.id);
          return;
        }
        item.parsed.id = matched.id;
        item.mode = 'UPDATE_SAFE';
        item.changes = computeImportChanges(matched, item.parsed, item.presentFields || []);
        if (freshExistingIds.has(matched.id)) existing.set(matched.id, matched);
      }
    });
    if (identityConflicts.length) {
      throw new Error(`Có ${identityConflicts.length} dòng dùng mã đang được nhiều chuẩn hoạt động cùng sử dụng. Không có dữ liệu nào được ghi.`);
    }

    // Only fetch deterministic ids that were not already returned by the
    // fresh internal-id query. This keeps collision / legacy / special-code
    // checks fresh without paying for a second read of the same document.
    const unresolvedIds = [...new Set(
      validItems
        .map(item => String(item.parsed.id || '').trim())
        .filter(id => Boolean(id) && !freshExistingIds.has(id))
    )];
    for (let offset = 0; offset < unresolvedIds.length; offset += 20) {
      const chunk = unresolvedIds.slice(offset, offset + 20);
      const snapshots = await Promise.all(chunk.map(id => getDocFromServer(
        doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${id}`)
      )));
      snapshots.forEach(snapshot => {
        if (snapshot.exists()) existing.set(snapshot.id, { id: snapshot.id, ...snapshot.data() } as ReferenceStandard);
      });
    }

    // Import is not a code-reassignment tool. A valid existing physical
    // record keeps its current internal_id; missing/invalid legacy records
    // must be repaired through the audited sync tool first.
    const codeChanges = validItems.filter(item => {
      const current = existing.get(item.parsed.id);
      if (!current) return false;
      return normalizeInternalId(current.internal_id) !== normalizeInternalId(item.parsed.internal_id);
    });
    if (codeChanges.length) {
      codeChanges.forEach(item => {
        item.mode = 'CONFLICT';
        item.isValid = false;
        item.errorMessage = 'Mã trong hồ sơ đã tồn tại khác với tệp nhập. Hãy mở mục Đồng bộ mã quản lý để đối chiếu và sửa có lưu lịch sử trước khi nhập dữ liệu.';
      });
      throw new Error(`Có ${codeChanges.length} dòng đang cố đổi Mã quản lý nội bộ của hồ sơ vật lý đã tồn tại. Không có dữ liệu nào được ghi.`);
    }

    const conflicts = validItems.filter(item => {
      const current = existing.get(item.parsed.id);
      if (!current) return false;
      return current.status === 'IN_USE' || Boolean(
        current.current_holder || current.current_holder_uid ||
        current.current_request_id || current.has_pending_request
      );
    });
    if (conflicts.length) {
      conflicts.forEach(item => {
        item.mode = 'CONFLICT';
        item.isValid = false;
        item.errorMessage = 'Lô đang có quy trình mượn và trả nên không thể nhập dữ liệu, nhằm bảo toàn số lượng tồn.';
      });
      throw new Error(`Có ${conflicts.length} lô đang được mượn hoặc chờ duyệt. Không có dữ liệu nào được ghi.`);
    }

    const registrySnapshots = new Map<string, any>();
    const autoReleaseOwners = new Map<string, ReferenceStandard>();
    const registryCodes = [...new Set(
      validItems
        .filter(item => item.mode === 'CREATE')
        .map(item => normalizeInternalId(item.parsed.internal_id))
        .filter(code => isValidInternalId(code) && !isSpecialInternalId(code))
    )];
    for (const code of registryCodes) {
      const registrySnapshot = await getDocFromServer(this.codeRegistry.getRegistryRef(code));
      registrySnapshots.set(code, registrySnapshot.exists() ? registrySnapshot.data() : null);
      const registry = registrySnapshot.exists() ? registrySnapshot.data() : null;
      if (registry?.['status'] === 'CONFLICT') {
        throw new Error(`Mã ${code} đang ở trạng thái xung đột trong sổ mã. Hãy xử lý trước khi nhập dữ liệu.`);
      }
      if (registry?.['status'] === 'ASSIGNED') {
        const ownerId = String(registry['currentStandardId'] || '').trim();
        if (!ownerId) {
          throw new Error(`Mã ${code} đang ở trạng thái cấp không hợp lệ. Hãy mở mục Đồng bộ mã quản lý và xử lý trước khi nhập dữ liệu.`);
        }
        const ownerSnapshot = await getDocFromServer(doc(
          this.fb.db,
          `artifacts/${this.fb.APP_ID}/reference_standards/${ownerId}`
        ));
        if (!ownerSnapshot.exists()) {
          throw new Error(`Mã ${code} đang liên kết với hồ sơ ${ownerId} không còn tồn tại. Hãy mở mục Đồng bộ mã quản lý và xử lý trước khi nhập dữ liệu.`);
        }
        const owner = { id: ownerSnapshot.id, ...ownerSnapshot.data() } as ReferenceStandard;
        if (normalizeInternalId(owner.internal_id) !== code) {
          throw new Error(`Sổ mã ${code} không khớp với hồ sơ ${ownerId}. Hãy mở mục Đồng bộ mã quản lý và xử lý trước khi nhập dữ liệu.`);
        }
        if (!canAutoReleaseExpiredStandard(owner)) {
          throw new Error(
            `Mã ${code} đang được cấp cho chuẩn khác chưa đủ điều kiện tái cấp tự động ` +
            '(chưa hết HSD hoặc còn quy trình mở). Hãy đóng vòng đời cũ hoặc đồng bộ dữ liệu trước khi nhập dữ liệu.'
          );
        }
        autoReleaseOwners.set(code, owner);
      }
    }
    // Never issue the code while the expired record would stay unreleased.
    for (const [code, ownerId] of replacedOwnerIds) {
      if (autoReleaseOwners.get(code)?.id !== ownerId) {
        throw new Error(`Sổ mã ${code} chưa ghi nhận lô cũ ${ownerId} đang giữ mã. Hãy mở mục Đồng bộ mã quản lý và xử lý trước khi nhập dữ liệu.`);
      }
    }

    const registryItemsCount = validItems.filter(item =>
      item.mode === 'CREATE' && !isSpecialInternalId(item.parsed.internal_id)
    ).length;
    const newStandardItems = validItems.filter(item => item.mode === 'CREATE');
    const plannedWrites = countAtomicStandardImportWrites(validItems, new Set(existing.keys())) +
      registryItemsCount + autoReleaseOwners.size + newStandardItems.length + 1;
    const lifecycleRuleAccessCost = registryItemsCount + newStandardItems.length + autoReleaseOwners.size;
    if (lifecycleRuleAccessCost > STANDARD_IMPORT_MAX_LIFECYCLE_RULE_ACCESS_COST) {
      throw new Error(
        `Lần nhập này cần ${lifecycleRuleAccessCost} lượt kiểm tra an toàn cho vòng đời mã, vượt ngưỡng ` +
        `${STANDARD_IMPORT_MAX_LIFECYCLE_RULE_ACCESS_COST} của một batch Firestore. Vui lòng chia tệp thành các phần nhỏ hơn; chưa có dữ liệu nào được ghi.`
      );
    }
    if (plannedWrites > STANDARD_IMPORT_MAX_ATOMIC_WRITES) {
      throw new Error(
        `Lần nhập này cần ${plannedWrites} thao tác, vượt giới hạn an toàn ${STANDARD_IMPORT_MAX_ATOMIC_WRITES}. ` +
        'Vui lòng chia tệp thành các phần nhỏ hơn; chưa có dữ liệu nào được ghi.'
      );
    }

    this.progressService.start(
      'Đang lưu chất chuẩn đối chiếu',
      'Toàn bộ dữ liệu sẽ được lưu cùng lúc để bảo đảm nhất quán',
      validItems.length + 1
    );

    let processed = 0;
    let created = 0;
    let updated = 0;
    const restored = 0;
    let skippedLogs = 0;
    const optimisticChanges: ReferenceStandard[] = [];

    try {
      await runTransaction(this.fb.db, async batch => {
        if (scope !== this.auth.getRequestScope()) throw new Error('Phiên nhập đã thay đổi.');
        const changed = () => new Error('Hồ sơ hoặc mã chuẩn đã thay đổi. Hãy xem trước lại tệp.');
        const expected = new Map(validItems.map(item=>[item.parsed.id,existing.get(item.parsed.id)] as const));
        for (const owner of autoReleaseOwners.values()) expected.set(owner.id,owner);
        for (const [id,before] of expected) {
          const snap = await batch.get(doc(standardsCollection,id));
          const now = snap.data();
          if (Boolean(before) !== snap.exists()) throw changed();
          if (before && now) {
            for (const field of Object.keys({...before,...now})) {
              if (field !== 'id' && JSON.stringify(now[field]) !== JSON.stringify(Reflect.get(before,field))) throw changed();
            }
          }
        }
        for (const code of registryCodes) {
          const snap = await batch.get(this.codeRegistry.getRegistryRef(code));
          const prior = registrySnapshots.get(code);
          const now = snap.data();
          if (Boolean(prior) !== snap.exists() || ['assignmentCount','currentStandardId','status','lastUpdated']
            .some(field=>JSON.stringify(prior?.[field])!==JSON.stringify(now?.[field]))) throw changed();
        }
        for (const item of validItems) {
          processed++;
          this.progressService.update(processed, `Đang xử lý dòng ${processed}/${validItems.length}`);
          const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${item.parsed.id}`);
          const current = existing.get(item.parsed.id);

          if (current) {
            item.mode = 'UPDATE_SAFE';
            const safeMetadata = buildSafeImportMetadata(item.parsed, item.presentFields || []);
            const merged = { ...current, ...safeMetadata } as ReferenceStandard;
            safeMetadata.search_key = this.crud.generateSearchKey(merged);
            Object.assign(safeMetadata, buildStandardSearchIndexFields(merged));
            Object.assign(merged, {
              search_key: safeMetadata.search_key,
              search_tokens: safeMetadata.search_tokens,
              lot_number_norm: safeMetadata.lot_number_norm,
              product_code_norm: safeMetadata.product_code_norm,
              cas_number_norm: safeMetadata.cas_number_norm
            });
            batch.set(
              stdRef,
              { ...safeMetadata, lastUpdated: serverTimestamp() },
              { merge: true }
            );
            optimisticChanges.push(merged);
            updated++;
            skippedLogs += item.logs?.length || 0;
            continue;
          }

          item.mode = 'CREATE';
          const code = normalizeInternalId(item.parsed.internal_id);
          const registry = registrySnapshots.get(code);
          const expiredOwner = autoReleaseOwners.get(code);
          const assignmentSequence = Math.max(0, Number(registry?.assignmentCount || 0)) + 1;
          const lifecycleFields = {
            internal_id: code,
            lifecycle_status: 'ACTIVE' as const,
            internal_id_assigned_at: serverTimestamp(),
            internal_id_assignment_sequence: assignmentSequence,
          };
          const assignmentOperationId = normalizeStandardCodeOperationId(`import_${item.parsed.id}_${code}`);
          if (expiredOwner) {
            batch.update(
              doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${expiredOwner.id}`),
              {
                lifecycle_status: 'RELEASED',
                internal_id_released_at: serverTimestamp(),
                internal_id_release_reason: 'AUTO_EXPIRED_REUSE',
                lastUpdated: serverTimestamp(),
              }
            );
            optimisticChanges.push({
              ...expiredOwner,
              lifecycle_status: 'RELEASED',
              internal_id_release_reason: 'AUTO_EXPIRED_REUSE',
            });
            batch.set(
              this.codeRegistry.getCodeEventRef(`${assignmentOperationId}_release_${expiredOwner.id}`),
              buildStandardCodeEvent({
                operationId: `${assignmentOperationId}_release_${expiredOwner.id}`,
                internalId: code,
                standardId: expiredOwner.id,
                assignmentSequence: expiredOwner.internal_id_assignment_sequence ?? null,
                type: 'RELEASED',
                source: 'AUTO_REUSE',
                reason: 'AUTO_EXPIRED_REUSE',
                actorUid: importer.uid,
                actorName: importer.displayName || importer.email || importer.uid,
                before: { standardId: expiredOwner.id, internalId: code, lifecycleStatus: expiredOwner.lifecycle_status || 'ACTIVE', registryStatus: 'ASSIGNED', registryStandardId: expiredOwner.id },
                after: { standardId: expiredOwner.id, internalId: code, lifecycleStatus: 'RELEASED', registryStatus: 'ASSIGNED', registryStandardId: item.parsed.id },
              }),
            );
          }
          const createIndexFields = buildStandardSearchIndexFields(item.parsed);
          batch.set(stdRef, { ...item.parsed, ...createIndexFields, ...lifecycleFields, _isDeleted: false, lastUpdated: serverTimestamp() });
          if (!isSpecialInternalId(code)) {
            batch.set(this.codeRegistry.getRegistryRef(code), {
              id: code,
              internal_id: code,
              status: 'ASSIGNED',
              currentStandardId: item.parsed.id,
              assignmentCount: assignmentSequence,
              lastAssignedAt: serverTimestamp(),
              ...(expiredOwner ? {
                lastReleasedAt: serverTimestamp(),
                lastReleasedStandardId: expiredOwner.id,
              } : {}),
              lastUpdated: serverTimestamp(),
            }, { merge: true });
          }
          batch.set(
            this.codeRegistry.getCodeEventRef(assignmentOperationId),
            buildStandardCodeEvent({
              operationId: assignmentOperationId,
              internalId: code,
              standardId: item.parsed.id,
              assignmentSequence,
              type: expiredOwner ? 'REASSIGNED' : 'ASSIGNED',
              source: 'IMPORT',
              reason: 'Cấp Mã quản lý nội bộ từ dữ liệu nhập danh mục chuẩn.',
              actorUid: importer.uid,
              actorName: importer.displayName || importer.email || importer.uid,
              before: { standardId: expiredOwner?.id || null, internalId: code, lifecycleStatus: expiredOwner?.lifecycle_status || null, registryStatus: registry?.status || null, registryStandardId: registry?.currentStandardId || null },
              after: { standardId: item.parsed.id, internalId: code, lifecycleStatus: 'ACTIVE', registryStatus: isSpecialInternalId(code) ? null : 'ASSIGNED', registryStandardId: isSpecialInternalId(code) ? null : item.parsed.id },
            }),
          );
          optimisticChanges.push({ ...item.parsed, ...lifecycleFields, _isDeleted: false });
          created++;
          for (const [logIndex, rawLog] of (item.logs || []).entries()) {
            const amountToken = String(rawLog.normalized_amount ?? rawLog.amount_used)
              .replace('-', 'neg_')
              .replace('.', '_decimal_');
            const signature = generateSlug(
              `${item.parsed.id}_${rawLog.date}_${rawLog.user}_${amountToken}_${rawLog.normalized_unit || item.parsed.unit}_${logIndex}`
            ).slice(0, 180);
            const logId = `import_${signature}`;
            const logRef = doc(
              this.fb.db,
              `artifacts/${this.fb.APP_ID}/reference_standards/${item.parsed.id}/logs/${logId}`
            );
            const log: UsageLog = {
              ...rawLog,
              id: logId,
              unit: rawLog.unit || item.parsed.unit,
              normalized_amount: rawLog.normalized_amount ?? rawLog.amount_used,
              normalized_unit: rawLog.normalized_unit || item.parsed.unit,
              standardId: item.parsed.id,
              standardName: item.parsed.name,
              lotNumber: item.parsed.lot_number,
              cas_number: item.parsed.cas_number,
              internalId: item.parsed.internal_id,
              manufacturer: item.parsed.manufacturer,
              _isDeleted: false
            };
            batch.set(logRef, log);
            batch.set(
              doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages/${logId}`),
              { ...log, lastUpdated: serverTimestamp() }
            );
          }
        }
        const resultSummary = [
          created > 0 ? `${created} chuẩn mới` : '',
          updated > 0 ? `${updated} chuẩn cập nhật` : ''
        ].filter(Boolean).join(', ');
        const metadataUpdate = this.fb.getMetadataUpdateOp('standards', {
          action: 'IMPORT_STANDARDS',
          message: `📊 [${importer?.displayName || 'Người dùng'}] Nhập danh mục chuẩn: ${resultSummary}.`,
          actorUid: importer?.uid,
          actorName: importer?.displayName
        });
        batch.set(metadataUpdate.ref, metadataUpdate.data, { merge: true });
        const activityRef = this.activityEvents.createRef();
        const activityEvent = this.activityEvents.build({
          eventId: activityRef.id,
          action: 'IMPORT_STANDARDS',
          details: `Nhập danh mục chuẩn: ${resultSummary || 'không có thay đổi dữ liệu mới'}.`,
          targetType: 'STANDARD_IMPORT',
          targetName: 'Nhập chất chuẩn đối chiếu',
          metadata: {
            count: validItems.length,
            created,
            updated,
            skippedInvalid,
            skippedLogs
          }
        });
        this.activityEvents.setInTransaction(batch, activityRef, activityEvent);
        this.progressService.update(validItems.length, 'Đang lưu toàn bộ dữ liệu...');
      }, {maxAttempts:1});
      this.progressService.update(validItems.length + 1, 'Đã lưu dữ liệu thành công.');
      // Publish ngay vào singleton đang hoạt động. Không hủy listener DeltaSync:
      // hủy ở đây khiến subscription của màn hình hiện tại bị "mồ côi".
      this.cache._mergeAndSave(optimisticChanges, []);
      this.progressService.complete();
      return { created, updated, restored, skippedInvalid, skippedLogs };
    } catch (err) {
      this.progressService.stop();
      throw err;
    }
  }

  // ─── Parse Usage Log Excel ────────────────────────────────────────────────────
  async parseUsageLogExcelData(file: File): Promise<ImportUsageLogPreviewItem[]> {
    validateStandardImportFile(file);
    const XLSX = await import('xlsx');
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async (e: any) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, SAFE_XLSX_IMPORT_READ_OPTIONS);
          const worksheet = workbook.Sheets[workbook.SheetNames[0]];
          const rawRows: any[] = XLSX.utils.sheet_to_json(worksheet, { defval: '', raw: false });
          if (!rawRows || rawRows.length === 0) throw new Error('Tệp không có dữ liệu.');

          const normalizeKey = (key: string) => key.toString().replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
          const getVal = (row: any, aliases: string[]) => {
            const keys = Object.keys(row);
            const found = keys.find(k => aliases.some(a => k === a || k.includes(a)));
            return found ? row[found] : undefined;
          };

          const existingStandards = await this.cache.getCompleteCatalogue();
          // Duplicate detection only needs rows from the same standard and date.
          // Reading the whole nested history here made import preview scale with
          // the standard's lifetime log count instead of the size of the import.
          const logsCache = new Map<string, UsageLog[]>();
          const results: ImportUsageLogPreviewItem[] = [];

          for (const rawRow of rawRows) {
            const row: Record<string, any> = {};
            Object.keys(rawRow).forEach(k => row[normalizeKey(k)] = rawRow[k]);

            const rawName = getVal(row, ['tên chuẩn', 'tên chất', 'chuẩn']) || '';
            const nameParts = rawName.toString().split(/[\n\r]+/);
            const name = nameParts[0]?.trim();
            if (!name) continue;

            const lot = (getVal(row, ['lot', 'số lô lot', 'lô']) || '').toString().trim();
            const internalId = (getVal(row, ['số nhận diện', 'mã chuẩn', 'mã nhận diện']) || '').toString().trim();

            let matchedStandard: ReferenceStandard | null = null;
            if (internalId) matchedStandard = existingStandards.find(s => s.internal_id === internalId) || null;
            if (!matchedStandard && name && lot) {
              matchedStandard = existingStandards.find(s => s.name.toLowerCase() === name.toLowerCase() && s.lot_number === lot) || null;
            }

            const prepDateRaw = getVal(row, ['ngày pha chế', 'ngày sử dụng', 'ngày pha', 'date', 'ngày']);
            const preparer = (getVal(row, ['người pha chế', 'người sử dụng', 'người pha', 'nhân viên', 'user', 'người']) || '').toString().trim();
            const amountUsedRaw = getVal(row, ['lượng dùng', 'khối lượng dùng', 'lượng', 'khối lượng', 'kl dùng', 'lượng cân']);
            const unitRaw = getVal(row, ['đơn vị', 'unit']) || '';

            const prepDate = this.parseExcelDate(prepDateRaw);
            let amountUsed = 0;
            let usageUnit = matchedStandard ? matchedStandard.unit : 'mg';
            let normalizedAmount: number | null = null;

            if (amountUsedRaw !== undefined && amountUsedRaw !== null && amountUsedRaw !== '') {
              const targetUnit = matchedStandard ? matchedStandard.unit : 'mg';
              const rawText = amountUsedRaw.toString().trim();
              const hasInlineUnit = /[a-zA-ZµμÀ-ỹ]/u.test(rawText);
              const quantityText = hasInlineUnit ? rawText : `${rawText} ${unitRaw || targetUnit}`;
              const parsed = parseStandardQuantity(quantityText, targetUnit);
              if (parsed) {
                amountUsed = parsed.amount;
                usageUnit = parsed.unit;
                normalizedAmount = parsed.normalizedAmount;
              }
            }

            let isValid = true; let errorMessage = '';
            if (!matchedStandard) { isValid = false; errorMessage = 'Không tìm thấy chất chuẩn tương ứng trong hệ thống.'; }
            else if (!prepDate) { isValid = false; errorMessage = 'Ngày pha chế không hợp lệ.'; }
            else if (!preparer) { isValid = false; errorMessage = 'Thiếu người pha chế.'; }
            else if (amountUsed <= 0 || normalizedAmount === null) { isValid = false; errorMessage = 'Lượng dùng hoặc đơn vị không hợp lệ.'; }

            const log: UsageLog = {
              date: prepDate || new Date().toISOString().split('T')[0],
              user: preparer,
              amount_used: amountUsed,
              unit: usageUnit,
              normalized_amount: normalizedAmount ?? undefined,
              normalized_unit: matchedStandard?.unit,
              purpose: 'Nhật ký nhập từ tệp',
              timestamp: (parseStandardDate(prepDate) || Date.now()) + results.length,
              standardId: matchedStandard?.id, standardName: matchedStandard?.name,
              lotNumber: matchedStandard?.lot_number, cas_number: matchedStandard?.cas_number,
              internalId: matchedStandard?.internal_id, manufacturer: matchedStandard?.manufacturer
            };

            let isDuplicate = false;
            if (matchedStandard && isValid) {
              const logsCacheKey = `${matchedStandard.id}|${log.date}`;
              if (!logsCache.has(logsCacheKey)) {
                const logsRef = collection(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${matchedStandard.id}/logs`);
                const snap = await getDocs(query(logsRef, where('date', '==', log.date)));
                logsCache.set(
                  logsCacheKey,
                  snap.docs.map(d => d.data() as UsageLog).filter(existingLog => !existingLog._isDeleted)
                );
              }
              const existingLogs = logsCache.get(logsCacheKey) || [];
              const duplicate = existingLogs.find(existingLog => {
                const existingNormalized = existingLog.normalized_unit === matchedStandard!.unit && Number.isFinite(existingLog.normalized_amount)
                  ? Number(existingLog.normalized_amount)
                  : parseStandardQuantity(`${existingLog.amount_used} ${existingLog.unit || matchedStandard!.unit}`, matchedStandard!.unit)?.normalizedAmount;
                return existingLog.date === log.date &&
                  existingLog.user.trim().toLowerCase() === log.user.trim().toLowerCase() &&
                  existingNormalized !== undefined && normalizedAmount !== null &&
                  Math.abs(existingNormalized - normalizedAmount) < 1e-9;
              });
              if (duplicate) { isDuplicate = true; isValid = false; errorMessage = 'Nhật ký đã tồn tại.'; }
              else { existingLogs.push(log); logsCache.set(logsCacheKey, existingLogs); }
            }
            results.push({ raw: { 'Tên': name, 'Lô': lot }, standard: matchedStandard, log, isDuplicate, isValid, errorMessage });
          }
          resolve(results);
        } catch (err: any) { reject(err); }
      };
      reader.readAsArrayBuffer(file);
    });
  }

  async saveImportedUsageLogs(data: ImportUsageLogPreviewItem[]): Promise<void> {
    if (!data || data.length === 0) return;
    if (!this.auth.canEditStandards()) throw new Error('Bạn không có quyền nhập nhật ký sử dụng chuẩn.');
    const validItems = data.filter(item => item.isValid && !item.isDuplicate && item.standard);
    if (validItems.length === 0) return;

    const logsByStandard = new Map<string, { standard: ReferenceStandard; logs: UsageLog[] }>();
    for (const item of validItems) {
      const stdId = item.standard!.id;
      if (!logsByStandard.has(stdId)) logsByStandard.set(stdId, { standard: item.standard!, logs: [] });
      logsByStandard.get(stdId)!.logs.push(item.log);
    }
    
    this.progressService.start('Đang lưu Nhật Ký Sử Dụng', 'Vui lòng không đóng trình duyệt', logsByStandard.size);
    let processed = 0;

    try {
      for (const [stdId, { standard, logs }] of logsByStandard.entries()) {
        processed++;
        this.progressService.update(processed, `Đang xử lý ${logs.length} log của ${standard.name}`);
        const stdRef = doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}`);
        for (let offset = 0; offset < logs.length; offset += 100) {
          const activityRef = this.activityEvents.createRef();
          let committedProjection: ReferenceStandard | null = null;
          let committedUsageLogs: UsageLog[] = [];
          const chunk = logs.slice(offset, offset + 100).map(log => {
            const normalized = log.normalized_unit === standard.unit && Number.isFinite(log.normalized_amount)
              ? Number(log.normalized_amount)
              : parseStandardQuantity(`${log.amount_used} ${log.unit || standard.unit}`, standard.unit)?.normalizedAmount;
            if (normalized === undefined || normalized <= 0) {
              throw new Error(`Nhật ký ngày ${log.date} có lượng hoặc đơn vị không hợp lệ.`);
            }
            const amountToken = String(normalized).replace('-', 'neg_').replace('.', '_decimal_');
            const signature = generateSlug(`${log.date}_${log.user}_${amountToken}_${standard.unit}`).slice(0, 160);
            const id = `import_${signature}`;
            return {
              log: {
                ...log,
                id,
                standardId: stdId,
                standardName: standard.name,
                lotNumber: standard.lot_number,
                cas_number: standard.cas_number,
                internalId: standard.internal_id,
                manufacturer: standard.manufacturer,
                normalized_amount: normalized,
                normalized_unit: standard.unit,
                _isDeleted: false
              } as UsageLog,
              normalized,
              localRef: doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${stdId}/logs/${id}`)
            };
          });

          await runTransaction(this.fb.db, async transaction => {
            committedProjection = null;
            committedUsageLogs = [];
            const stdDoc = await transaction.get(stdRef);
            if (!stdDoc.exists()) throw new Error(`Chuẩn ${standard.name} không còn tồn tại.`);
            const freshStandard = { id: stdDoc.id, ...stdDoc.data() } as ReferenceStandard;
            if (
              freshStandard.status === 'IN_USE' || freshStandard.current_request_id ||
              freshStandard.current_holder || freshStandard.has_pending_request
            ) {
              throw new Error(`Chất chuẩn ${freshStandard.name} đang có quy trình mượn và trả nên không thể nhập nhật ký.`);
            }

            // Read all deterministic log ids before any write to make retries/re-imports idempotent.
            const existingLogDocs = await Promise.all(chunk.map(entry => transaction.get(entry.localRef)));
            const accepted = chunk.filter((_, index) => !existingLogDocs[index].exists());
            if (accepted.length === 0) return;

            const totalDeducted = accepted.reduce((sum, entry) => sum + entry.normalized, 0);
            const newAmount = (freshStandard.current_amount || 0) - totalDeducted;
            if (newAmount < -1e-9) {
              throw new Error(
                `Không đủ tồn kho cho ${freshStandard.name}: cần ${totalDeducted} ${freshStandard.unit}, ` +
                `chỉ còn ${freshStandard.current_amount || 0} ${freshStandard.unit}.`
              );
            }

            const earliestDate = accepted
              .map(entry => entry.log.date)
              .filter(Boolean)
              .sort()[0];
            const stdUpdates: Record<string, any> = {
              current_amount: Math.max(0, newAmount),
              status: newAmount <= 0 ? 'DEPLETED' : (freshStandard.status || 'AVAILABLE'),
              lastUpdated: serverTimestamp()
            };
            if (earliestDate && (!freshStandard.date_opened || earliestDate < freshStandard.date_opened)) {
              stdUpdates['date_opened'] = earliestDate;
            }
            transaction.update(stdRef, stdUpdates);
            committedProjection = {
              ...freshStandard,
              current_amount: Math.max(0, newAmount),
              status: newAmount <= 0 ? 'DEPLETED' : (freshStandard.status || 'AVAILABLE'),
              ...(stdUpdates['date_opened'] ? { date_opened: stdUpdates['date_opened'] } : {}),
              lastUpdated: Date.now()
            };
            committedUsageLogs = accepted.map(entry => ({
              ...entry.log,
              lastUpdated: Date.now()
            }));

            accepted.forEach(entry => {
              transaction.set(entry.localRef, entry.log);
              transaction.set(
                doc(this.fb.db, `artifacts/${this.fb.APP_ID}/standard_usages/${entry.log.id}`),
                { ...entry.log, lastUpdated: serverTimestamp() }
              );
            });

            const activityEvent = this.activityEvents.build({
              eventId: activityRef.id,
              action: 'IMPORT_STANDARD_USAGE_LOGS',
              details: `Nhập ${accepted.length} nhật ký sử dụng chuẩn: ${freshStandard.name}.`,
              targetType: 'STANDARD',
              targetId: stdId,
              targetName: freshStandard.name,
              metadata: {
                standardId: stdId,
                count: accepted.length,
                oldValue: freshStandard.current_amount || 0,
                newValue: Math.max(0, newAmount),
                unit: freshStandard.unit
              }
            });
            this.activityEvents.setInTransaction(transaction, activityRef, activityEvent);
          });
          if (committedProjection) this.cache._mergeAndSave([committedProjection], []);
          if (committedUsageLogs.length) this.usage.publishUsageChanges(committedUsageLogs);
        }
      }
      const importer = this.auth.currentUser();
      await this.fb.updateMetadata('standards', {
        action: 'IMPORT_STANDARD_USAGE_LOGS',
        message: `📊 [${importer?.displayName || 'Người dùng'}] Nhập ${validItems.length} nhật ký sử dụng chuẩn.`,
        actorUid: importer?.uid,
        actorName: importer?.displayName
      });
      this.progressService.complete();
    } catch (err) {
      this.progressService.stop();
      throw err;
    }
  }
}
