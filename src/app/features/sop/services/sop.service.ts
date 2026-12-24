import { timestampToMillis } from '../../../shared/utils/timestamp';

import { Injectable, inject } from '@angular/core';
import { doc, runTransaction, serverTimestamp, collection, documentId, query, orderBy, startAfter, limit, type QueryDocumentSnapshot, getDocs, writeBatch, updateDoc } from 'firebase/firestore';
import { Sop, Consumable } from '../../../core/models/sop.model';
import { FirebaseService } from '../../../core/services/firebase.service';
import { generateSlug } from '../../../shared/utils/utils';
import { StateService } from '../../../core/services/state.service';

@Injectable({ providedIn: 'root' })
export class SopService {
  private firebaseService = inject(FirebaseService);
  private state = inject(StateService);

  async saveSop(sop: Sop, expected?: Sop | null): Promise<void> {
    const appId = this.firebaseService.APP_ID;
    const sopRef = doc(this.firebaseService.db, `artifacts/${appId}/sops/${sop.id}`);
    
    // Sub-collection for history inside the SOP document
    const historyCollectionRef = collection(this.firebaseService.db, `artifacts/${appId}/sops/${sop.id}/history`);
    
    // We use a new doc reference for the history item (auto-ID)
    const historyDocRef = doc(historyCollectionRef);

    try {
      await runTransaction(this.firebaseService.db, async (transaction) => {
        const sfDoc = await transaction.get(sopRef);
        
        if (expected !== undefined) {
          const current = sfDoc.data();
          if (expected ? (!current || expected.id !== sop.id ||
            (current['version'] ?? 1) !== (expected.version ?? 1) ||
            timestampToMillis(current['lastUpdated']) !== timestampToMillis(expected.lastUpdated))
            : sfDoc.exists()) {
            throw new Error('SOP đã thay đổi hoặc trùng mã. Hãy tải lại trước khi lưu.');
          }
        }
        if (sfDoc.exists()) {
          // UPDATE: Backup old version
          const currentData = sfDoc.data() as Sop;
          
          // 1. Archive current version to history
          transaction.set(historyDocRef, {
            ...currentData,
            archivedAt: serverTimestamp() // Mark when it was moved to history
          });

          // 2. Logic for Versioning
          // If sop.version is null/undefined (new doc), default to 1.
          if (!sop.version) {
             sop.version = (currentData.version || 0) + 1;
          }
        } else {
          // CREATE: Start at version 1 if not specified
          if (!sop.version) sop.version = 1;
        }

        // 3. Save new data as Active and un-archive if previously archived
        sop.lastModified = serverTimestamp();
        sop.lastUpdated = serverTimestamp(); // Required for DeltaSync cursor
        sop.isArchived = false; 
        transaction.set(sopRef, sop);
      });
    } catch (e) {
      console.warn("SOP Save Transaction Failed (handled in UI):", e);
      throw e;
    }
    this.state.publishSopChanges([{
      ...sop,
      isArchived: false,
      lastUpdated: Date.now()
    }]);
    await this.firebaseService.updateMetadata('sops');
  }

  // Soft Delete (Preferred)
  async archiveSop(id: string): Promise<void> {
      const appId = this.firebaseService.APP_ID;
      const ref = doc(this.firebaseService.db, `artifacts/${appId}/sops/${id}`);
      await updateDoc(ref, { 
          isArchived: true,
          archivedAt: serverTimestamp(),
          lastUpdated: serverTimestamp() // Required for DeltaSync cursor
      });
      this.state.publishSopChanges([], [id]);
      await this.firebaseService.updateMetadata('sops');
  }

  // DeltaSync-safe delete: retain a tombstone so every client can observe it.
  async deleteSop(id: string): Promise<void> {
    const appId = this.firebaseService.APP_ID;
    await updateDoc(doc(this.firebaseService.db, `artifacts/${appId}/sops/${id}`), {
      isArchived: true,
      archivedAt: serverTimestamp(),
      lastUpdated: serverTimestamp()
    });
    this.state.publishSopChanges([], [id]);
    await this.firebaseService.updateMetadata('sops');
  }

  async getSopHistory(id: string): Promise<Sop[]> {
    const appId = this.firebaseService.APP_ID;
    const historyRef = collection(this.firebaseService.db, `artifacts/${appId}/sops/${id}/history`);
    const items: Sop[] = [];
    let cursor: QueryDocumentSnapshot | undefined;
    for (;;) {
      // Document IDs also include legacy snapshots without version or archivedAt.
      const page = await getDocs(query(historyRef, orderBy(documentId()),
        ...(cursor ? [startAfter(cursor)] : []), limit(100)));
      items.push(...page.docs.map(d => ({ id: d.id, ...d.data() } as Sop)));
      if (page.size < 100) break;
      cursor = page.docs[page.size - 1];
    }
    // Sort in memory: Newest first
    return items.sort((a, b) => {
        const tA = (a.archivedAt?.seconds || 0);
        const tB = (b.archivedAt?.seconds || 0);
        return (b.version ?? 0) - (a.version ?? 0) || tB - tA;
    });
  }

  /**
   * MIGRATION UTILITY
   */
  async normalizeOldData(): Promise<number> {
      const appId = this.firebaseService.APP_ID;
      const colRef = collection(this.firebaseService.db, `artifacts/${appId}/sops`);
      const snapshot = await getDocs(colRef);
      
      const batch = writeBatch(this.firebaseService.db);
      let updatedCount = 0;
      const changedSops: Sop[] = [];

      snapshot.forEach(docSnap => {
          const sop = docSnap.data() as Sop;
          let changed = false;

          if (!sop.version) { sop.version = 1; changed = true; }
          if (!sop.variables) { sop.variables = {}; changed = true; }

          const newConsumables: Consumable[] = (sop.consumables || []).map(c => {
              let itemChanged = false;
              if (!c.type) {
                  if (c.ingredients && c.ingredients.length > 0) c.type = 'composite';
                  else c.type = 'simple';
                  itemChanged = true;
              }
              if (c.type === 'composite') {
                  const safeId = 'mix_' + generateSlug(c.name);
                  if (c.name !== safeId && (!c.name.startsWith('mix_') || c.name.match(/[\s\/]/))) {
                      c.name = safeId;
                      itemChanged = true;
                  }
              }
              if (itemChanged) changed = true;
              return c;
          });

          if (changed) {
              batch.update(docSnap.ref, { 
                  version: sop.version,
                  variables: sop.variables,
                  consumables: newConsumables,
                  lastUpdated: serverTimestamp()
              });
              changedSops.push({
                ...sop,
                consumables: newConsumables,
                lastUpdated: Date.now()
              });
              updatedCount++;
          }
      });

      if (updatedCount > 0) {
          await batch.commit();
          this.state.publishSopChanges(changedSops);
          await this.firebaseService.updateMetadata('sops');
      }
      return updatedCount;
  }

  async getAll(): Promise<Sop[]> {
    const appId = this.firebaseService.APP_ID;
    const colRef = collection(this.firebaseService.db, `artifacts/${appId}/sops`);
    const snapshot = await getDocs(colRef);
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Sop));
  }
}
