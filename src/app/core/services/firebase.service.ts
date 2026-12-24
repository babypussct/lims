import { collectExportPages } from './export-history';
import { getDocsFromServer, startAfter, QueryDocumentSnapshot } from 'firebase/firestore';
import { Injectable, inject } from '@angular/core';
import { initializeApp, FirebaseApp } from 'firebase/app';
import {
  getFirestore, Firestore, collection, getDocs, query, limit,
  doc, writeBatch, deleteDoc, setDoc, initializeFirestore,
  memoryLocalCache, updateDoc, connectFirestoreEmulator,
  getCountFromServer, where, orderBy, writeBatch as batchWrite,
  Timestamp, serverTimestamp, clearIndexedDbPersistence, terminate
} from 'firebase/firestore';
import type { Messaging } from 'firebase/messaging';
import { Observable, forkJoin, from, of } from 'rxjs';
import { map, catchError } from 'rxjs/operators';
import { HealthCheckItem } from '../models/config.model';
import type { UserProfile } from './auth.service';
import { environment } from '../../../environments/environment';
import { getAuth } from 'firebase/auth';
import { FirestoreReadMonitor } from './firestore-read-monitor.service';
import {
  FirebaseBackendRuntimeInfo,
  LoopbackFirebaseEmulatorConfig,
  resolveLoopbackEmulatorConfig
} from './firebase-emulator.utils';

export interface MetadataSyncEventInput {
  action?: string;
  message?: string;
  targetId?: string;
  actorUid?: string;
  actorName?: string;
}

@Injectable({ providedIn: 'root' })
export class FirebaseService {
  private catalogueVersions = new Map<string, number>();

  observeCatalogueVersions(data: Record<string, unknown>): void {
    for (const key of ['matrix_types', 'master_devices', 'sample_description_master', 'recipes']) {
      const version = data[key];
      if (typeof version === 'number') this.catalogueVersions.set(key, version);
    }
  }

  catalogueVersion(key: string): number {
    return this.catalogueVersions.get(key) ?? 0;
  }

  private countResourceLimitUntil = 0;

  async getCollectionDocumentCount(collectionName: string): Promise<number> {
    if (Date.now() < this.countResourceLimitUntil) {
      throw Object.assign(new Error('Firestore đang tạm giới hạn tài nguyên. Vui lòng thử lại sau.'), { code: 'resource-exhausted' });
    }
    try {
      return await this.readCollectionDocumentCount(collectionName);
    } catch (error: any) {
      if (error?.code === 'resource-exhausted' || error?.code === 'firestore/resource-exhausted' || error?.status === 429) {
        this.countResourceLimitUntil = Date.now() + 60_000;
      }
      throw error;
    }
  }

  protected async readCollectionDocumentCount(collectionName: string): Promise<number> {
    const path = `artifacts/${this.APP_ID}/${collectionName}`;
    const result = await getCountFromServer(collection(this.db, path));
    this.readMonitor.record('aggregate', path, 1);
    return result.data().count;
  }
  public app: FirebaseApp;
  public db: Firestore;
  public messaging: Messaging | null = null;
  public APP_ID: string;
  public readonly emulatorConfig: LoopbackFirebaseEmulatorConfig | null;
  public readonly backendInfo: FirebaseBackendRuntimeInfo;
  private readMonitor = inject(FirestoreReadMonitor);

  private readonly APP_ID_KEY = 'lims_app_id';

  constructor() {
    this.emulatorConfig = resolveLoopbackEmulatorConfig();
    const firebaseConfig = this.emulatorConfig
      ? { ...environment.firebase, projectId: this.emulatorConfig.projectId }
      : environment.firebase;

    this.app = initializeApp(firebaseConfig);

    this.db = initializeFirestore(this.app, {
      // Laboratory documents are never persisted in browser IndexedDB. Auth
      // persistence remains configurable, while Firestore data dies with the tab.
      localCache: memoryLocalCache(),
      // Firebase 10.14 already auto-detects when long-polling is required.
      // Forcing it for every browser can leave Chromium/Edge sessions behind
      // certain Windows network stacks waiting on a realtime WebChannel even
      // though normal Firestore reads still work.
      experimentalAutoDetectLongPolling: true
    });

    if (this.emulatorConfig) {
      connectFirestoreEmulator(this.db, this.emulatorConfig.firestoreHost, this.emulatorConfig.firestorePort);
    }

    this.backendInfo = {
      projectId: firebaseConfig.projectId,
      emulator: !!this.emulatorConfig,
      firestoreHost: this.emulatorConfig
        ? `${this.emulatorConfig.firestoreHost}:${this.emulatorConfig.firestorePort}`
        : null,
      authUrl: this.emulatorConfig?.authUrl ?? null
    };
    if (typeof window !== 'undefined') {
      (window as Window & { __limsFirebaseBackend?: FirebaseBackendRuntimeInfo }).__limsFirebaseBackend =
        Object.freeze({ ...this.backendInfo });
    }

    this.APP_ID = localStorage.getItem(this.APP_ID_KEY) || 'lims-cloud-fixed';
  }

  async getMessagingInstance(): Promise<Messaging | null> {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
        return null;
    }

    if (this.messaging) return this.messaging;

    try {
        const { getMessaging } = await import('firebase/messaging');
        this.messaging = getMessaging(this.app);
        return this.messaging;
    } catch (e) {
        console.warn('Firebase Messaging not supported:', e);
        return null;
    }
  }

  async requestPushToken(): Promise<string | null> {
    if (!('Notification' in window)) {
        throw new Error('Trình duyệt không hỗ trợ thông báo đẩy. Trên iOS, hãy thêm ứng dụng vào Màn hình chính trước.');
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
        throw new Error(`Quyền bị từ chối (trạng thái: ${permission}). Hãy kiểm tra Cài đặt thiết bị.`);
    }

    const messaging = await this.getMessagingInstance();
    if (!messaging) {
        throw new Error('Thiết bị không hỗ trợ thông báo đẩy.');
    }

    try {
        const { getToken } = await import('firebase/messaging');
        let swReg = await navigator.serviceWorker.getRegistration();
        if (!swReg) {
            console.log('[FirebaseService] Service Worker chưa được đăng ký (có thể do Angular đang đợi app stable). Đăng ký thủ công...');
            swReg = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
        }
        if (!swReg) {
            throw new Error('Thành phần thông báo chưa sẵn sàng. Hãy tải lại trang web.');
        }

        const token = await getToken(messaging, {
            vapidKey: environment.firebase.vapidKey,
            serviceWorkerRegistration: swReg
        });
        return token;
    } catch (error: any) {
        console.error('Lỗi lấy FCM token:', error);
        throw new Error(error?.message || 'Không thể đăng ký nhận thông báo trên thiết bị này.');
    }
  }

  setAppId(id: string) {
    localStorage.setItem(this.APP_ID_KEY, id);
    window.location.reload();
  }

  // --- System Health ---
  checkSystemHealth(): Observable<HealthCheckItem[]> {
    const collections = [
        'inventory',
        'sops',
        'requests',
        'logs',
        'monthly_stats',
        'users',
        'config',
        'recipes',
        'reference_standards'
    ];

    const checks$ = collections.map(colName => {
      const path = `artifacts/${this.APP_ID}/${colName}`;
      const colRef = collection(this.db, path);

      return from(getDocs(query(colRef, limit(1)))).pipe(
        map(() => ({
          collection: colName,
          path: path,
          status: 'Online' as const,
          actionUrl: `https://console.firebase.google.com/project/${environment.firebase.projectId}/firestore/data/${path}`
        })),
        catchError(err => of({
          collection: colName,
          path: path,
          status: 'Error' as const,
          errorMessage: err.message
        }))
      );
    });
    return forkJoin(checks$);
  }

  // --- User Management (New) ---
  private readonly usersCacheTtlMs = 5 * 60 * 1000;
  private usersCache: UserProfile[] | null = null;
  private usersCacheAt = 0;
  private directoryGeneration = 0;
  private usersLoad?: Promise<UserProfile[]>;

  async getAllUsers(forceRefresh = false): Promise<UserProfile[]> {
    if (!forceRefresh && this.usersCache && Date.now() - this.usersCacheAt < this.usersCacheTtlMs) {
        return this.usersCache;
    }
    if (this.usersLoad) return this.usersLoad;
    const generation = this.directoryGeneration;

    const load = (async () => {
    try {
        const colRef = collection(this.db, `artifacts/${this.APP_ID}/users`);
        const snapshot = await getDocs(colRef);
        this.readMonitor.record('getDocs', `artifacts/${this.APP_ID}/users`, snapshot.size);
        const users = snapshot.docs.map(d => {
            const data = d.data();
            return {
                uid: d.id,
                email: data['email'] || '',
                displayName: data['displayName'] || 'User',
                role: data['role'] || 'staff',
                roleId: data['roleId'] || '',
                permissions: data['permissions'] || [],
                customPermissions: data['customPermissions'] || []
            };
        });
        if (generation !== this.directoryGeneration) throw new Error('USER_SCOPE_CHANGED');
        this.usersCache = users;
        this.usersCacheAt = Date.now();
        return users;
    } catch (e: any) {
        console.warn("Could not fetch users (likely permission issue):", e.code);
        throw e;
    }
    })();
    this.usersLoad = load;
    try {
        return await load;
    } finally {
        if (this.usersLoad === load) this.usersLoad = undefined;
    }
  }

  invalidateUsersCache() {
      this.directoryGeneration++;
      this.usersLoad = undefined;
      this.usersCache = null;
      this.usersCacheAt = 0;
  }

  async updateUserPermissions(uid: string, role: string, permissions: string[], roleId?: string, customPermissions?: string[]) {
      const ref = doc(this.db, `artifacts/${this.APP_ID}/users`, uid);
      const updateData: any = { role, permissions };
      if (roleId !== undefined) {
          updateData.roleId = roleId;
      }
      if (customPermissions !== undefined) {
          updateData.customPermissions = customPermissions;
      }
      await updateDoc(ref, updateData);
      this.invalidateUsersCache();
  }

  async getRolesConfig(throwOnError = false): Promise<any[]> {
      try {
          const colRef = collection(this.db, `artifacts/${this.APP_ID}/roles_config`);
          const snapshot = await getDocs(colRef);
          this.readMonitor.record('getDocs', `artifacts/${this.APP_ID}/roles_config`, snapshot.size);
          return snapshot.docs.map(d => ({
              id: d.id,
              ...d.data()
          }));
      } catch (e) {
          console.warn("Could not fetch roles_config:", e);
          if (throwOnError) throw e;
          return [];
      }
  }

  async saveRoleConfig(roleId: string, roleData: any) {
      const ref = doc(this.db, `artifacts/${this.APP_ID}/roles_config`, roleId);
      await setDoc(ref, roleData, { merge: true });
  }

  async deleteRoleConfig(roleId: string) {
      const ref = doc(this.db, `artifacts/${this.APP_ID}/roles_config`, roleId);
      await deleteDoc(ref);
  }

  // --- Firestore data estimation --- uses getCountFromServer (1 read/collection)
  // This is document-count telemetry, not Firebase Cloud Storage access.
  async getFirestoreDataEstimate(): Promise<{ totalDocs: number, estimatedSizeKB: number, details: any }> {
    const collections = [
        'inventory',
        'sops',
        'requests',
        'logs',
        'monthly_stats',
        'users',
        'config',
        'recipes',
        'reference_standards'
    ];

    let totalDocs = 0;
    const details: any = {};

    for (const col of collections) {
      try {
        const count = await this.getCollectionDocumentCount(col);
        details[col] = { count, sizeKB: parseFloat((count * 1.2).toFixed(2)) }; // ~1.2KB/doc estimate
        totalDocs += count;
      } catch(e: any) {
        details[col] = {
          count: null,
          sizeKB: null,
          error: typeof e?.code === 'string' ? e.code : 'unavailable'
        };
      }
    }

    return {
      totalDocs,
      estimatedSizeKB: parseFloat((totalDocs * 1.2).toFixed(2)),
      details
    };
  }

  // --- Data Archiver (Logs & Requests) ---
  async fetchOldData(collectionName: 'logs' | 'requests', daysOld: number): Promise<any[]> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);
    const cutoff = Timestamp.fromDate(cutoffDate);

    const colRef = collection(this.db, `artifacts/${this.APP_ID}/${collectionName}`);
    return collectExportPages<any, QueryDocumentSnapshot>(async cursor => {
      const snap = await getDocsFromServer(query(colRef, where('timestamp', '<', cutoff),
        orderBy('timestamp'), limit(500), ...(cursor ? [startAfter(cursor)] : [])));
      this.readMonitor.record('getDocs', `artifacts/${this.APP_ID}/${collectionName}`, snap.size);
      return { items: snap.docs.map(d => ({ ...d.data(), id: d.id })),
        cursor: snap.docs[snap.docs.length - 1] ?? null, hasMore: snap.size === 500 };
    });
  }

  // --- Sample Data Loader (GC-NAFIQPM 6) ---
  async loadSampleData() {
    const inventory = [
      { id: "acetonitrile", name: "Acetonitrile (HPLC)", stock: 20000, unit: "ml", category: "reagent", threshold: 1000 },
      { id: "methanol", name: "Methanol (HPLC)", stock: 15000, unit: "ml", category: "reagent", threshold: 1000 },
      { id: "formic_acid", name: "Formic Acid 98%", stock: 500, unit: "ml", category: "reagent", threshold: 50 }
    ];

    const batch = writeBatch(this.db);

    for(const item of inventory) {
        const ref = doc(this.db, `artifacts/${this.APP_ID}/inventory`, item.id);
        batch.set(ref, { ...item, lastUpdated: new Date() });
    }


    await batch.commit();
  }

  // --- Metadata Caching Strategy ---
  async updateMetadata(moduleKey: string, event?: MetadataSyncEventInput) {
    const metaRef = doc(this.db, `artifacts/${this.APP_ID}/system/metadata`);
    try {
        await setDoc(metaRef, this.buildMetadataUpdate(moduleKey, event), { merge: true });
    } catch (e) {
        console.warn(`Failed to update metadata for ${moduleKey}`, e);
    }
  }

  // Use this for batch operations so they can be merged into a single atomic commit
  getMetadataUpdateOp(moduleKey: string, event?: MetadataSyncEventInput) {
    return {
        ref: doc(this.db, `artifacts/${this.APP_ID}/system/metadata`),
        data: this.buildMetadataUpdate(moduleKey, event)
    };
  }

  private buildMetadataUpdate(moduleKey: string, event?: MetadataSyncEventInput): Record<string, unknown> {
    const version = Date.now();
    const firebaseUser = getAuth(this.app).currentUser;
    const actorUid = event?.actorUid || firebaseUser?.uid || '';
    const actorName = event?.actorName || firebaseUser?.displayName || firebaseUser?.email || 'Hệ thống';
    const syncEvent: Record<string, unknown> = {
      id: `${moduleKey}-${version}-${Math.random().toString(36).slice(2, 9)}`,
      version,
      actorUid,
      actorName
    };
    if (event?.action) syncEvent['action'] = event.action;
    if (event?.message) syncEvent['message'] = event.message;
    if (event?.targetId) syncEvent['targetId'] = event.targetId;
    return {
      [moduleKey]: version,
      [`${moduleKey}_event`]: syncEvent
    };
  }

  // --- ADMIN CACHE PURGING ---
  async adminForceSyncCache() {
      const metaRef = doc(this.db, `artifacts/${this.APP_ID}/system/metadata`);
      try {
          await setDoc(metaRef, { force_clear_cache_time: Date.now() }, { merge: true });
      } catch (e) {
          console.error("Failed to broadcast force sync", e);
      }
  }

  async purgeSystemCache() {
      try {
          if (this.db) {
              await terminate(this.db);
              await clearIndexedDbPersistence(this.db);
          }
          window.location.reload();
      } catch (e) {
          console.error("Failed to purge system cache", e);
          window.location.reload();
      }
  }

  /**
   * Remove any historical persistent Firestore cache before a shared-device
   * session hands the browser to the next user. The caller must reload/leave
   * the app afterwards because terminating Firestore is irreversible in-page.
   */
  async clearPersistentCacheForSharedDevice(): Promise<void> {
      await terminate(this.db);
      await clearIndexedDbPersistence(this.db);
  }
}
