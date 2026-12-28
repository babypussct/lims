
import { Injectable, inject } from '@angular/core';
import { FirebaseService } from '../../core/services/firebase.service';
import { StateService } from '../../core/services/state.service';
import { 
  doc, setDoc, updateDoc, deleteDoc, getDoc,
  collection, addDoc, serverTimestamp, writeBatch,
  query, where, orderBy, limit, startAfter, getDocs, getDocsFromServer,
  QueryConstraint, QueryDocumentSnapshot, QuerySnapshot, DocumentData, runTransaction, getCountFromServer, deleteField, documentId
} from 'firebase/firestore';
import { InventoryItem, StockHistoryItem } from '../../core/models/inventory.model';
import { ToastService } from '../../core/services/toast.service';
import { normalizeInventoryItem } from '../../shared/utils/utils';
import { FirestoreReadMonitor } from '../../core/services/firestore-read-monitor.service';
import { ActivityEventService } from '../../core/services/activity-event.service';
import { NotificationCenterService } from '../../core/services/notification-center.service';
import { crossedInventoryLowStockThreshold, resolveInventoryLowStockThreshold } from './inventory-low-stock';
import { AuthService } from '../../core/services/auth.service';


export interface InventoryPage {
  items: InventoryItem[];
  lastDoc: QueryDocumentSnapshot | null;
  hasMore: boolean;
}

/** The balance changed after the edit form was opened; saving it would overwrite that change. */
export const INVENTORY_STOCK_CHANGED = 'INVENTORY_STOCK_CHANGED';
export const INVENTORY_ITEM_EXISTS = 'INVENTORY_ITEM_EXISTS';

@Injectable({ providedIn: 'root' })
export class InventoryService {
  private fb = inject(FirebaseService);
  private state = inject(StateService);
  private toast = inject(ToastService);
  private auth = inject(AuthService);
  private readMonitor = inject(FirestoreReadMonitor);
  private activityEvents = inject(ActivityEventService);
  private notificationCenter = inject(NotificationCenterService);
  private inFlightItemReads = new Map<string, Promise<InventoryItem[]>>();

  // ─── SINGLE SOURCE OF TRUTH ────────────────────────────────────────────────
  // getAllInventory() đọc từ state.inventory() signal (được cập nhật bởi DeltaSync
  // singleton trong state.service.ts). Không còn manual cache riêng.

  constructor() {}

  // ─── BACKWARD-COMPATIBLE STUB ─────────────────────────────────────────────
  // Xóa localStorage keys cũ nếu còn tồn tại từ version trước
  invalidateLocalInventoryCache(): void {
    localStorage.removeItem('lims_inv_list_cache_' + this.fb.APP_ID);
    localStorage.removeItem('lims_inv_sync_seconds_' + this.fb.APP_ID);
  }

  // ─── OPTIMIZED READ Operations ──────────────────────────────────────────────

  async getInventoryCount(): Promise<number> {
      try {
          const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory');
          const snapshot = await getCountFromServer(colRef);
          return snapshot.data().count;
      } catch (e) {
          console.error("Count error:", e);
          return 0;
      }
  }

  async getItemsByIds(ids: string[]): Promise<InventoryItem[]> {
    const validIds = this.normalizeInventoryIds(ids);
    if (validIds.length === 0) return [];

    const inventoryMap = this.state.inventoryMap();
    const missingIds = validIds.filter(id => !inventoryMap[id]);
    if (missingIds.length === 0) {
      return validIds.map(id => inventoryMap[id]);
    }

    const fetched = await this.getItemsByIdsFresh(missingIds);
    const resolved = new Map<string, InventoryItem>();
    validIds.forEach(id => {
      const cached = inventoryMap[id];
      if (cached) resolved.set(id, cached);
    });
    fetched.forEach(item => resolved.set(item.id, item));
    return validIds.map(id => resolved.get(id)).filter((item): item is InventoryItem => !!item);
  }

  /**
   * Explicit server-authoritative inventory lookup. Use this only when the
   * caller must verify Firestore immediately before a correctness-sensitive
   * action. Normal display/calculation paths should use getItemsByIds().
   */
  async getItemsByIdsFresh(ids: string[]): Promise<InventoryItem[]> {
    const validIds = this.normalizeInventoryIds(ids);
    if (validIds.length === 0) return [];

    const scope = this.auth.getRequestScope();
    const requestKey = JSON.stringify([scope, validIds.slice().sort()]);
    const existingRequest = this.inFlightItemReads.get(requestKey);
    if (existingRequest) return existingRequest;

    const request = this.fetchItemsByIds(validIds).then(items => {
      if (scope !== this.auth.getRequestScope()) throw new Error('INVENTORY_SCOPE_CHANGED');
      return items;
    });
    this.inFlightItemReads.set(requestKey, request);
    void request.finally(() => {
      if (this.inFlightItemReads.get(requestKey) === request) {
        this.inFlightItemReads.delete(requestKey);
      }
    }).catch(() => {
      // The original caller receives the Firestore error; this cleanup branch
      // must not create a second unhandled rejection.
    });
    return request;
  }

  private normalizeInventoryIds(ids: string[] | null | undefined): string[] {
    if (!ids || ids.length === 0) return [];
    return [...new Set(ids
      .filter((id): id is string => typeof id === 'string')
      .map(id => id.trim())
      .filter(id => id.length > 0 && !id.includes('/'))
    )];
  }

  private async fetchItemsByIds(validIds: string[]): Promise<InventoryItem[]> {

    const chunks = [];
    const chunkSize = 30; 

    for (let i = 0; i < validIds.length; i += chunkSize) {
        chunks.push(validIds.slice(i, i + chunkSize));
    }

    const results: InventoryItem[] = [];
    const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory');

    const fetchChunk = async (chunk: string[]) => {
        const q = query(colRef, where('__name__', 'in', chunk));
        // Do not race a local timeout against Firestore: Promise.race would
        // release callers while the underlying read continued in the SDK,
        // allowing repeated clicks to create overlapping requests.
        const snapshot = await getDocsFromServer(q);
        this.readMonitor.record('getDocs', `artifacts/${this.fb.APP_ID}/inventory`, snapshot.size);
        snapshot.forEach(doc => results.push({ id: doc.id, ...doc.data() } as InventoryItem));
    };

    await Promise.all(chunks.map(chunk => fetchChunk(chunk)));
    return results;
  }

  async getLowStockItems(limitCount = 5): Promise<InventoryItem[]> {
      if (this.state.hasFullInventory()) {
        return this.state.inventory().filter(i => i.stock <= resolveInventoryLowStockThreshold(i.threshold))
          .sort((a,b) => a.stock - b.stock || a.id.localeCompare(b.id)).slice(0, limitCount);
      }
      const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory');
      const q = query(colRef, orderBy('stock', 'asc'), limit(limitCount * 4)); 
      
      const snapshot = await getDocs(q);
      this.readMonitor.record('getDocs', `artifacts/${this.fb.APP_ID}/inventory`, snapshot.size);
      const items = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as InventoryItem));
      const lowItems = items.filter(i => !i._isDeleted && i.stock <= resolveInventoryLowStockThreshold(i.threshold));
      
      return lowItems.slice(0, limitCount);
  }

  async getItemByGtin(gtin: string): Promise<InventoryItem | null> {
      const lookup = gtin?.trim();
      if (!lookup) return null;

      const cachedMatch = this.state.inventory().find(item =>
        item.gtin === lookup || item.ref_code === lookup
      );
      if (cachedMatch) return cachedMatch;

      const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory');
      
      // Try querying by GTIN field
      const qGtin = query(colRef, where('gtin', '==', lookup), limit(1));
      const snapGtin = await getDocs(qGtin);
      this.readMonitor.record('getDocs', `artifacts/${this.fb.APP_ID}/inventory`, snapGtin.size);
      if (!snapGtin.empty && !snapGtin.docs[0].get('_isDeleted')) {
          return { id: snapGtin.docs[0].id, ...snapGtin.docs[0].data() } as InventoryItem;
      }

      // Fallback: try querying by ref_code (some systems store GTIN there)
      const qRef = query(colRef, where('ref_code', '==', lookup), limit(1));
      const snapRef = await getDocs(qRef);
      this.readMonitor.record('getDocs', `artifacts/${this.fb.APP_ID}/inventory`, snapRef.size);
      if (!snapRef.empty && !snapRef.docs[0].get('_isDeleted')) {
          return { id: snapRef.docs[0].id, ...snapRef.docs[0].data() } as InventoryItem;
      }

      return null;
  }

  // Đọc từ state.inventory() signal (single source of truth — DeltaSync managed)
  async getAllInventory(): Promise<InventoryItem[]> {
    return this.state.completeInventory();
  }

  /**
   * Reporting needs the persisted inventory snapshot, including soft-deleted
   * items that are intentionally filtered out of the operational state cache.
   * Keeping those rows is required to reconstruct historical N-X-T balances.
   */
  async getAllInventoryForReports(): Promise<InventoryItem[]> {
    if (!this.auth.canViewReports()) throw new Error('Bạn không có quyền xem dữ liệu kho của Báo Cáo.');

    const path = `artifacts/${this.fb.APP_ID}/inventory`;
    const colRef = collection(this.fb.db, path);
    const pageSize = 500;
    const items: InventoryItem[] = [];
    let cursor: QueryDocumentSnapshot | null = null;

    while (true) {
      const snapshot: QuerySnapshot<DocumentData> = await getDocs(query(
        colRef,
        orderBy(documentId()),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(pageSize)
      ));
      this.readMonitor.record('getDocs', path, snapshot.size, {
        phase: 'report-inventory',
        fromCache: snapshot.metadata.fromCache
      });
      snapshot.forEach(document => items.push({ id: document.id, ...document.data() } as InventoryItem));
      if (snapshot.size < pageSize) break;
      cursor = snapshot.docs[snapshot.docs.length - 1];
    }

    return items;
  }

  private readonly pageLoads = new Map<string, Promise<InventoryPage>>();

  async getInventoryPage(
    pageSize: number, lastDoc: QueryDocumentSnapshot | null, filterType: string, searchTerm: string
  ): Promise<InventoryPage> {
    const scope = this.auth.getRequestScope();
    const term = searchTerm.trim();
    const order = term ? 'id' : 'lastUpdated';
    const key = JSON.stringify([scope, filterType, term, order, pageSize, lastDoc?.ref.path, lastDoc?.get(order)]);
    const existing = this.pageLoads.get(key);
    if (existing) return existing;
    const load = this.readInventoryPage(pageSize, lastDoc, filterType, term).then(result => {
      if (this.auth.getRequestScope() !== scope) throw new Error('INVENTORY_SCOPE_CHANGED');
      return result;
    });
    this.pageLoads.set(key, load);
    try { return await load; }
    finally { this.pageLoads.delete(key); }
  }

  private async readInventoryPage(
    pageSize: number, 
    lastDoc: QueryDocumentSnapshot | null, 
    filterType: string, 
    searchTerm: string
  ): Promise<InventoryPage> {
    const colRef = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory');
    const constraints: QueryConstraint[] = [];

    if (searchTerm) {
      const term = searchTerm.trim();
      constraints.push(where('id', '>=', term));
      constraints.push(where('id', '<=', term + '\uf8ff'));
      constraints.push(orderBy('id'));
    } else {
      if (filterType !== 'all' && filterType !== 'low') {
        constraints.push(where('category', '==', filterType));
      }
      constraints.push(orderBy('lastUpdated', 'desc'), orderBy(documentId(), 'desc'));
    }

    if (lastDoc) {
      constraints.push(startAfter(lastDoc));
    }
    
    constraints.push(limit(pageSize));

    const q = query(colRef, ...constraints);
    const snapshot = await getDocs(q);
    this.readMonitor.record('getDocs', `artifacts/${this.fb.APP_ID}/inventory`, snapshot.size);
    
    const items = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as InventoryItem));
    
    let finalItems = items.filter(item => !item._isDeleted);
    if (!searchTerm && filterType === 'low') {
        finalItems = items.filter(i => !i._isDeleted && i.stock <= resolveInventoryLowStockThreshold(i.threshold));
    }

    return {
      items: finalItems,
      lastDoc: snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null,
      hasMore: snapshot.docs.length === pageSize
    };
  }

  async getStockCard(itemId: string): Promise<StockHistoryItem[]> {
      const ref = collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', itemId, 'history');
      const rows: StockHistoryItem[] = [];
      let cursor: QueryDocumentSnapshot | null = null;
      while (true) {
        const snapshot: QuerySnapshot<DocumentData> = await getDocs(query(ref, orderBy(documentId()), ...(cursor ? [startAfter(cursor)] : []), limit(500)));
        this.readMonitor.record('getDocs', `artifacts/${this.fb.APP_ID}/inventory/${itemId}/history`, snapshot.size);
        rows.push(...snapshot.docs.map(d => ({ id: d.id, ...d.data() } as StockHistoryItem)));
        if (snapshot.size < 500) return rows;
        if (rows.length >= 10000) throw new Error('Lịch sử vượt giới hạn đọc của lần xuất. Cần chia phạm vi thẻ kho trước khi in.');
        cursor = snapshot.docs.at(-1)!;
      }
  }

  // --- TRANSACTIONAL WRITE Operations ---

  async upsertItem(itemData: InventoryItem, isNew = false, reason = '', oldStock = 0) {
    // 1. NORMALIZE: Ensure Base Unit (ml, g)
    const item = normalizeInventoryItem(itemData);
    const currentUser = this.state.getCurrentUserName();

    const invRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', item.id);
    const globalLogRef = this.activityEvents.createRef();
    const lowStockActivityRef = this.activityEvents.createRef();
    const lowStockThreshold = resolveInventoryLowStockThreshold(item.threshold);
    let crossedLowStockThreshold = false;
    let previousStock = oldStock;
    let committedStock: number = item.stock;
    // Normalizing the unit (L -> ml) rescales the balance even when nobody typed a new one.
    const changesStock = isNew || itemData.stock !== oldStock || item.stock !== itemData.stock;
    
    await runTransaction(this.fb.db, async (transaction) => {
        // A. Inventory Write
        if (isNew) {
            // Creating over an existing item would replace its balance without a trace.
            const existing = await transaction.get(invRef);
            if (existing.exists()) {
                throw new Error(INVENTORY_ITEM_EXISTS);
            }
            transaction.set(invRef, { ...item, lastUpdated: serverTimestamp() }, { merge: true });
        } else {
            const snapshot = await transaction.get(invRef);
            if (!snapshot.exists()) throw new Error(`Không tìm thấy vật tư "${item.id}".`);
            previousStock = Number(snapshot.data()['stock'] || 0);
            if (changesStock && Math.abs(previousStock - Number(oldStock || 0)) > 1e-6) {
                throw new Error(INVENTORY_STOCK_CHANGED);
            }
            // The form holds the balance from when it was opened. Unless the user
            // changed it, leave the stored value alone: a batch may have been
            // approved in the meantime.
            const { stock, ...info } = item;
            committedStock = changesStock ? stock : previousStock;
            transaction.set(invRef, {
                ...info, ...(changesStock ? { stock } : {}), lastUpdated: serverTimestamp()
            }, { merge: true });
        }
        crossedLowStockThreshold = !isNew
          && crossedInventoryLowStockThreshold(previousStock, committedStock, lowStockThreshold);
        
        // B. Item History
        if (isNew) {
            const historyRef = doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', item.id, 'history'));
            const historyEntry: StockHistoryItem = {
                timestamp: serverTimestamp(),
                lastUpdated: serverTimestamp(),
                actionType: 'CREATE',
                amountChange: item.stock,
                stockAfter: item.stock,
                reference: reason || 'Khởi tạo',
                user: currentUser
            };
            transaction.set(historyRef, historyEntry);
        } else if (committedStock !== previousStock) {
            const historyRef = doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', item.id, 'history'));
            const historyEntry: StockHistoryItem = {
                timestamp: serverTimestamp(),
                lastUpdated: serverTimestamp(),
                actionType: committedStock > previousStock ? 'IMPORT' : 'EXPORT',
                amountChange: committedStock - previousStock,
                stockAfter: committedStock,
                reference: reason || 'Cập nhật thông tin & tồn kho',
                user: currentUser
            };
            transaction.set(historyRef, historyEntry);
        }

        // C. Global Log (Atomic)
        const action = isNew ? 'CREATE_ITEM' : 'UPDATE_INFO';
        const details = isNew 
            ? `Tạo mới: ${item.id} (${item.stock}${item.unit})`
            : (committedStock !== previousStock ? `Cập nhật: ${item.id} (Tồn kho: ${previousStock} -> ${committedStock})` : `Cập nhật: ${item.id}`);
            
        const activityEvent = this.activityEvents.build({
            eventId: globalLogRef.id,
            action,
            details,
            targetType: 'INVENTORY_ITEM',
            targetId: item.id,
            targetName: item.id,
            metadata: {
              oldValue: isNew ? undefined : previousStock,
              newValue: committedStock,
              unit: item.unit,
              reason
            },
            legacyFields: {
              reason,
              ...((isNew || committedStock !== previousStock) ? {
                inventoryDeltas: { [item.id]: isNew ? item.stock : committedStock - previousStock }
              } : {})
            }
        });
        this.activityEvents.setInTransaction(transaction, globalLogRef, activityEvent);

        if (crossedLowStockThreshold) {
            const lowStockEvent = this.activityEvents.build({
              eventId: lowStockActivityRef.id,
              action: 'INVENTORY_LOW_STOCK',
              details: `Tồn kho xuống ngưỡng thấp: ${item.id} còn ${committedStock} ${item.unit}`,
              targetType: 'INVENTORY_ITEM',
              targetId: item.id,
              targetName: item.id,
              metadata: {
                threshold: lowStockThreshold,
                oldValue: previousStock,
                newValue: committedStock,
                unit: item.unit,
                sourceAction: action
              }
            });
            this.activityEvents.setInTransaction(transaction, lowStockActivityRef, lowStockEvent);
        }
    });
    if (crossedLowStockThreshold) {
      await this.notificationCenter.dispatchActivityProjectionIfEnabled(lowStockActivityRef.id);
    }
    this.state.publishInventoryChanges([{
      ...item,
      stock: committedStock,
      _isDeleted: false,
      lastUpdated: Date.now()
    }]);
    this.invalidateLocalInventoryCache();
    await this.fb.updateMetadata('inventory');
  }

  async deleteItem(id: string, reason = '') {
    const currentUser = this.state.getCurrentUserName();
    const invRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', id);
    const globalLogRef = this.activityEvents.createRef();
    
    let finalStock = 0;
    try {
        const docSnap = await getDoc(invRef);
        if (docSnap.exists()) {
            finalStock = docSnap.data()['stock'] || 0;
        }
    } catch (e) { console.warn("Failed to get stock before delete", e); }

    // SOFT DELETE: We do not touch history sub-collections, just update the document
    const finalBatch = writeBatch(this.fb.db);
    finalBatch.update(invRef, {
        _isDeleted: true,
        status: 'DELETED',
        lastUpdated: serverTimestamp()
    });
    
    const activityEvent = this.activityEvents.build({
        eventId: globalLogRef.id,
        action: 'SOFT_DELETE_ITEM',
        details: `Đưa vào Thùng rác: ${id} (Tồn cuối: ${finalStock})`,
        targetType: 'INVENTORY_ITEM',
        targetId: id,
        targetName: id,
        metadata: { oldValue: finalStock, reason },
        legacyFields: { reason }
    });
    this.activityEvents.setInBatch(finalBatch, globalLogRef, activityEvent);

    await finalBatch.commit();
    this.state.publishInventoryChanges([], [id]);
    this.invalidateLocalInventoryCache();
    // Delta Sync doesn't require updateMetadata if we listen to onSnapshot, but keeping it for legacy components
    await this.fb.updateMetadata('inventory');
  }

  async restoreItem(id: string) {
      const currentUser = this.state.getCurrentUserName();
      const invRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', id);
      const globalLogRef = this.activityEvents.createRef();
      const currentSnapshot = await getDoc(invRef);
      if (!currentSnapshot.exists()) throw new Error(`Không tìm thấy vật tư "${id}" để khôi phục.`);
      const currentItem = { id: currentSnapshot.id, ...currentSnapshot.data() } as InventoryItem;
      
      const finalBatch = writeBatch(this.fb.db);
      finalBatch.update(invRef, {
          _isDeleted: deleteField(),
          status: 'ACTIVE',
          lastUpdated: serverTimestamp()
      });
      
      const activityEvent = this.activityEvents.build({
          eventId: globalLogRef.id,
          action: 'RESTORE_ITEM',
          details: `Khôi phục từ Thùng rác: ${id}`,
          targetType: 'INVENTORY_ITEM',
          targetId: id
      });
      this.activityEvents.setInBatch(finalBatch, globalLogRef, activityEvent);
  
      await finalBatch.commit();
      this.state.publishInventoryChanges([{
        ...currentItem,
        _isDeleted: false,
        status: 'ACTIVE',
        lastUpdated: Date.now()
      }]);
      this.invalidateLocalInventoryCache();
  }

  async updateStock(id: string, _currentStock: number, adjustment: number, reason = '') {
    if (!Number.isFinite(adjustment)) throw new Error('Lượng điều chỉnh kho không hợp lệ.');
    const currentUser = this.state.getCurrentUserName();
    
    const invRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', id);
    const historyRef = doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', id, 'history'));
    const globalLogRef = this.activityEvents.createRef();
    const lowStockActivityRef = this.activityEvents.createRef();
    let crossedLowStockThreshold = false;
    let committedItem: InventoryItem | null = null;

    await runTransaction(this.fb.db, async (transaction) => {
        const snapshot = await transaction.get(invRef);
        if (!snapshot.exists()) throw new Error(`Không tìm thấy vật tư "${id}".`);
        const freshStock = Number(snapshot.data()['stock'] || 0);
        const newStock = freshStock + adjustment;
        const threshold = resolveInventoryLowStockThreshold(snapshot.data()['threshold']);
        if (!Number.isFinite(newStock) || newStock < 0) {
            throw new Error(`Tồn kho "${id}" không đủ hoặc kết quả điều chỉnh không hợp lệ.`);
        }
        crossedLowStockThreshold = crossedInventoryLowStockThreshold(freshStock, newStock, threshold);
        committedItem = {
          id: snapshot.id,
          ...snapshot.data(),
          stock: newStock,
          lastUpdated: Date.now()
        } as InventoryItem;

        // A. Update Stock
        transaction.update(invRef, { stock: newStock, lastUpdated: serverTimestamp() });
        
        // B. Write History
        const historyEntry: StockHistoryItem = {
            timestamp: serverTimestamp(),
            lastUpdated: serverTimestamp(),
            actionType: adjustment > 0 ? 'IMPORT' : 'EXPORT',
            amountChange: adjustment,
            stockAfter: newStock,
            reference: reason || 'Cập nhật nhanh',
            user: currentUser
        };
        transaction.set(historyRef, historyEntry);

        // C. Write Global Log
        const actionType = adjustment > 0 ? 'STOCK_IN' : 'STOCK_OUT';
        const activityEvent = this.activityEvents.build({
            eventId: globalLogRef.id,
            action: actionType,
            details: `Điều chỉnh kho ${id}: ${adjustment > 0 ? '+' : ''}${adjustment}`,
            targetType: 'INVENTORY_ITEM',
            targetId: id,
            targetName: id,
            metadata: {
              oldValue: freshStock,
              newValue: newStock,
              reason
            },
            legacyFields: {
              reason,
              inventoryDeltas: { [id]: adjustment }
            }
        });
        this.activityEvents.setInTransaction(transaction, globalLogRef, activityEvent);

        if (crossedLowStockThreshold) {
          const lowStockEvent = this.activityEvents.build({
            eventId: lowStockActivityRef.id,
            action: 'INVENTORY_LOW_STOCK',
            details: `Tồn kho xuống ngưỡng thấp: ${id} còn ${newStock}`,
            targetType: 'INVENTORY_ITEM',
            targetId: id,
            targetName: id,
            metadata: {
              threshold,
              oldValue: freshStock,
              newValue: newStock,
              reason,
              sourceAction: actionType
            }
          });
          this.activityEvents.setInTransaction(transaction, lowStockActivityRef, lowStockEvent);
        }
    });
    if (crossedLowStockThreshold) {
      await this.notificationCenter.dispatchActivityProjectionIfEnabled(lowStockActivityRef.id);
    }
    if (committedItem) this.state.publishInventoryChanges([committedItem]);
    this.invalidateLocalInventoryCache();
    await this.fb.updateMetadata('inventory');
  }

  /**
   * Starts a new verifiable period on the stock card without changing the
   * balance. Earlier entries stay in place; the printed card begins here.
   */
  async createStockCheckpoint(id: string) {
    const invRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', id);
    const activityRef = this.activityEvents.createRef();
    await runTransaction(this.fb.db, async transaction => {
      const snapshot = await transaction.get(invRef);
      if (!snapshot.exists()) throw new Error(`Không tìm thấy vật tư "${id}".`);
      const stock = Number(snapshot.data()['stock'] || 0);
      transaction.update(invRef, { stock, lastUpdated: serverTimestamp() });
      const entry: StockHistoryItem = {
        timestamp: serverTimestamp(),
        lastUpdated: serverTimestamp(),
        actionType: 'RECONCILE',
        amountChange: 0,
        stockAfter: stock,
        reference: 'Mốc đối soát thẻ kho',
        user: this.state.getCurrentUserName()
      };
      transaction.set(doc(collection(invRef, 'history')), entry);
      this.activityEvents.setInTransaction(transaction, activityRef, this.activityEvents.build({
        eventId: activityRef.id,
        action: 'UPDATE_INFO',
        details: `Tạo mốc đối soát thẻ kho: ${id} (Tồn: ${stock})`,
        targetType: 'INVENTORY_ITEM',
        targetId: id,
        targetName: id
      }));
    });
    this.invalidateLocalInventoryCache();
    await this.fb.updateMetadata('inventory');
  }

  async bulkZeroStock(ids: string[], reason = '') {
    if (!ids || ids.length === 0) return;
    const currentUser = this.state.getCurrentUserName();
    const globalLogRef = this.activityEvents.createRef();
    const uniqueIds = [...new Set(ids)];
    let committedItems: InventoryItem[] = [];

    await runTransaction(this.fb.db, async transaction => {
      const rows: {
        id: string;
        invRef: ReturnType<typeof doc>;
        stock: number;
        item: InventoryItem;
        historyRef: ReturnType<typeof doc>;
      }[] = [];
      for (const id of uniqueIds) {
        const invRef = doc(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', id);
        const snapshot = await transaction.get(invRef);
        if (!snapshot.exists()) throw new Error(`Không tìm thấy vật tư "${id}".`);
        rows.push({
          id,
          invRef,
          stock: Number(snapshot.data()['stock'] || 0),
          item: { id: snapshot.id, ...snapshot.data() } as InventoryItem,
          historyRef: doc(collection(this.fb.db, 'artifacts', this.fb.APP_ID, 'inventory', id, 'history'))
        });
      }

      const inventoryDeltas: Record<string, number> = {};
      rows.forEach(row => {
        transaction.update(row.invRef, { stock: 0, lastUpdated: serverTimestamp() });
        transaction.set(row.historyRef, {
          timestamp: serverTimestamp(),
          lastUpdated: serverTimestamp(),
          actionType: 'ADJUST',
          amountChange: -row.stock,
          stockAfter: 0,
          reference: reason || 'Bulk Zero Out',
          user: currentUser
        } as StockHistoryItem);
        if (row.stock !== 0) inventoryDeltas[row.id] = -row.stock;
      });

      const activityEvent = this.activityEvents.build({
        eventId: globalLogRef.id,
        action: 'BULK_ZERO',
        details: `Đặt tồn kho về 0 cho ${uniqueIds.length} mục.`,
        targetType: 'INVENTORY_BATCH',
        targetId: 'BATCH',
        metadata: { count: uniqueIds.length, reason },
        legacyFields: { reason, inventoryDeltas }
      });
      this.activityEvents.setInTransaction(transaction, globalLogRef, activityEvent);
      committedItems = rows.map(row => ({
        ...row.item,
        stock: 0,
        lastUpdated: Date.now()
      }));
    });
    await this.notificationCenter.dispatchActivityProjectionIfEnabled(globalLogRef.id);
    if (committedItems.length) this.state.publishInventoryChanges(committedItems);
    this.invalidateLocalInventoryCache();
    await this.fb.updateMetadata('inventory');
  }
}
