import { Injectable, inject } from '@angular/core';
import {
  FieldPath, collection, deleteField, doc, getDocs, limit, onSnapshot, orderBy, query, runTransaction,
  serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore';
import {
  StandardStocktake, StocktakeCount, StocktakeLine, StocktakeOutcome,
} from '../../../core/models/standard-stocktake.model';
import { ReferenceStandard } from '../../../core/models/standard.model';
import { ActivityEventService } from '../../../core/services/activity-event.service';
import { AuthService } from '../../../core/services/auth.service';
import { FirebaseService } from '../../../core/services/firebase.service';
import { PERMISSIONS } from '../../../core/auth/permission-catalog';
import { isCurrentStandardLifecycle } from '../../../shared/utils/standard-internal-id';
import {
  MAX_STOCKTAKE_LOTS, MAX_STOCKTAKE_NOTE, buildStocktakeLines, isBorrowedLot, sameStocktakeAmount,
  sameStocktakeCounts, stocktakeAmount, stocktakeSkipReason,
} from '../../../shared/utils/standard-stocktake';
import { StandardCacheService } from './standard-cache.service';

const RECENT_SESSIONS = 10;
const MAX_RECORD_CHARS = 700_000;

/** Physical stock count: count lots, approve differences, then write each lot once. */
@Injectable({ providedIn: 'root' })
export class StandardStocktakeService {
  private readonly fb = inject(FirebaseService);
  private readonly auth = inject(AuthService);
  private readonly cache = inject(StandardCacheService);
  private readonly activityEvents = inject(ActivityEventService);

  private get path(): string { return `artifacts/${this.fb.APP_ID}/standard_stocktakes`; }
  private sessionRef(id: string) { return doc(this.fb.db, `${this.path}/${id}`); }
  private lotRef(id: string) { return doc(this.fb.db, `artifacts/${this.fb.APP_ID}/reference_standards/${id}`); }

  private actor(approving = false): { uid: string; name: string } {
    const user = this.auth.currentUser();
    if (!user || !this.auth.canAssignStandards()) throw new Error('Bạn không có quyền kiểm kê chất chuẩn.');
    if (approving && !this.canApprove()) throw new Error('Bạn không có quyền duyệt kiểm kê chất chuẩn.');
    return { uid: user.uid, name: user.displayName || user.email || user.uid };
  }

  canApprove(): boolean {
    return this.auth.hasPermission(PERMISSIONS.STANDARD_APPROVE);
  }

  async listRecent(): Promise<StandardStocktake[]> {
    this.actor();
    const snapshot = await getDocs(query(collection(this.fb.db, this.path), orderBy('createdAt', 'desc'), limit(RECENT_SESSIONS)));
    return snapshot.docs.map(item => ({ ...item.data(), id: item.id }) as StandardStocktake);
  }

  watch(id: string, next: (session: StandardStocktake | null) => void, fail: (error: Error) => void): () => void {
    return onSnapshot(this.sessionRef(id),
      snapshot => next(snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } as StandardStocktake : null), fail);
  }

  async create(title: string, locations: string[], lotCount: number): Promise<string> {
    const actor = this.actor();
    const name = title.trim().slice(0, 120);
    if (!name) throw new Error('Nhập tên phiên kiểm kê.');
    if (!lotCount) throw new Error('Phạm vi đã chọn không có lọ nào.');
    if (lotCount > MAX_STOCKTAKE_LOTS) {
      throw new Error(`Mỗi phiên tối đa ${MAX_STOCKTAKE_LOTS} lọ. Hãy chia theo vị trí.`);
    }
    const ref = doc(collection(this.fb.db, this.path));
    await setDoc(ref, {
      id: ref.id, title: name, status: 'COUNTING', locations, createdBy: actor.uid, createdByName: actor.name,
      createdAt: Date.now(), counts: {}, lastUpdated: serverTimestamp(),
    });
    return ref.id;
  }

  /** `shownBook` is the amount the user compared the bottle with. */
  async recordCount(sessionId: string, lotId: string, actual: number, shownBook: number, note = ''): Promise<void> {
    const actor = this.actor();
    if (!Number.isFinite(actual) || actual < 0) throw new Error('Số đếm phải là số không âm.');
    await runTransaction(this.fb.db, async transaction => {
      const snapshot = await transaction.get(this.lotRef(lotId));
      if (!snapshot.exists()) throw new Error('Không tìm thấy lọ chuẩn.');
      const lot = { ...snapshot.data(), id: snapshot.id } as ReferenceStandard;
      if (!isCurrentStandardLifecycle(lot)) throw new Error('Lọ không còn trong danh mục đang dùng.');
      if (isBorrowedLot(lot)) throw new Error('Lọ đang được mượn, chỉ kiểm sau khi trả.');
      const book = Number(lot.current_amount || 0);
      if (!sameStocktakeAmount(book, shownBook)) {
        throw new Error(`Tồn trên sổ vừa đổi thành ${stocktakeAmount(book)} ${lot.unit || 'mg'}. Hãy kiểm lại lọ này.`);
      }
      const count: StocktakeCount = {
        actual, book, unit: lot.unit || 'mg', name: lot.name || '', code: lot.internal_id || '',
        note: note.trim().slice(0, MAX_STOCKTAKE_NOTE), by: actor.uid, byName: actor.name, at: Date.now(),
      };
      transaction.update(this.sessionRef(sessionId), new FieldPath('counts', lotId), count, 'lastUpdated', serverTimestamp());
    });
  }

  async removeCount(sessionId: string, lotId: string): Promise<void> {
    this.actor();
    await updateDoc(this.sessionRef(sessionId), new FieldPath('counts', lotId), deleteField(), 'lastUpdated', serverTimestamp());
  }

  async cancel(sessionId: string): Promise<void> {
    const actor = this.actor();
    await updateDoc(this.sessionRef(sessionId), {
      status: 'CANCELLED', cancelledBy: actor.uid, cancelledByName: actor.name, cancelledAt: Date.now(), lastUpdated: serverTimestamp(),
    });
  }

  /**
   * Freezes the record. `reviewed` is what the approver saw: a count that
   * arrived since then sends the approver back to the list.
   */
  async approve(reviewed: StandardStocktake, lots: readonly ReferenceStandard[], declined: ReadonlySet<string>): Promise<void> {
    const actor = this.actor(true);
    const ref = this.sessionRef(reviewed.id);
    await runTransaction(this.fb.db, async transaction => {
      const snapshot = await transaction.get(ref);
      const session = snapshot.data() as StandardStocktake | undefined;
      if (session?.status !== 'COUNTING') throw new Error('Phiên kiểm kê không còn ở bước đếm.');
      if (!Object.keys(session.counts).length) throw new Error('Phiên chưa có lọ nào được đếm.');
      if (!sameStocktakeCounts(session.counts, reviewed.counts)) throw new Error('Có số đếm mới. Hãy xem lại danh sách trước khi duyệt.');
      const lines = buildStocktakeLines(session.counts, lots, session.locations, declined);
      if (JSON.stringify([lines, session.counts]).length > MAX_RECORD_CHARS) {
        throw new Error('Biên bản quá lớn. Hãy chia phiên kiểm kê theo vị trí.');
      }
      transaction.update(ref, {
        status: 'APPLYING', lines, outcomes: {}, approvedBy: actor.uid, approvedByName: actor.name,
        approvedAt: Date.now(), lastUpdated: serverTimestamp(),
      });
    });
  }

  /** Safe to run again after an interruption: a lot with an outcome is never written twice. */
  async applyApproved(session: StandardStocktake, onProgress: (done: number, total: number) => void = () => {}): Promise<void> {
    const { uid } = this.actor(true);
    const lines = (session.lines || []).filter(line => line.adjust);
    let written = false;
    try {
      for (const [index, line] of lines.entries()) {
        onProgress(index, lines.length);
        if (this.auth.currentUser()?.uid !== uid) throw new Error('Tài khoản đã thay đổi, việc điều chỉnh tạm dừng.');
        if (session.outcomes?.[line.id]) continue;
        const lot = await this.applyLine(session, line);
        if (lot) {
          written = true;
          this.cache._mergeAndSave([lot], []);
        }
      }
      onProgress(lines.length, lines.length);
      const ref = this.sessionRef(session.id);
      await runTransaction(this.fb.db, async transaction => {
        const current = (await transaction.get(ref)).data() as StandardStocktake | undefined;
        if (current?.status === 'COMPLETED') return;
        if (current?.status !== 'APPLYING') throw new Error('Phiên kiểm kê không ở bước điều chỉnh.');
        if ((current.lines || []).some(line => line.adjust && !current.outcomes?.[line.id])) {
          throw new Error('Còn lọ chưa điều chỉnh xong. Hãy bấm Tiếp tục.');
        }
        transaction.update(ref, { status: 'COMPLETED', completedAt: Date.now(), lastUpdated: serverTimestamp() });
      });
    } finally {
      if (written) await this.fb.updateMetadata('standards');
    }
  }

  private async applyLine(session: StandardStocktake, line: StocktakeLine): Promise<ReferenceStandard | null> {
    const sessionRef = this.sessionRef(session.id);
    const lotRef = this.lotRef(line.id);
    const activityRef = this.activityEvents.createRef();
    return runTransaction(this.fb.db, async transaction => {
      const current = (await transaction.get(sessionRef)).data() as StandardStocktake | undefined;
      if (current?.outcomes?.[line.id]) return null;
      if (current?.status !== 'APPLYING') throw new Error('Phiên kiểm kê không ở bước điều chỉnh.');
      const snapshot = await transaction.get(lotRef);
      const lot = snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } as ReferenceStandard : null;
      const reason = stocktakeSkipReason(line, lot);
      const outcome: StocktakeOutcome = { result: reason ? 'SKIPPED' : 'APPLIED', reason: reason || '', at: Date.now() };
      transaction.update(sessionRef, new FieldPath('outcomes', line.id), outcome, 'lastUpdated', serverTimestamp());
      if (reason || !lot) return null;

      const current_amount = line.actual!;
      const status = current_amount <= 0 ? 'DEPLETED' as const : 'AVAILABLE' as const;
      transaction.update(lotRef, { current_amount, status, lastUpdated: serverTimestamp() });
      this.activityEvents.setInTransaction(transaction, activityRef, this.activityEvents.build({
        eventId: activityRef.id,
        action: 'UPDATE_STOCK',
        details: `Điều chỉnh theo kiểm kê "${session.title}": ${stocktakeAmount(line.book)} → ${stocktakeAmount(current_amount)} ${line.unit}`,
        targetType: 'STANDARD',
        targetId: line.id,
        targetName: lot.name,
        metadata: {
          oldValue: line.book, newValue: current_amount, unit: line.unit, stocktakeId: session.id,
          reason: line.note || 'Kiểm kê',
        },
      }));
      return { ...lot, current_amount, status, lastUpdated: Date.now() };
    });
  }
}
