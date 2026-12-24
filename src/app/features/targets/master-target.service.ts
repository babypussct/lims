
import { Injectable, inject, signal, effect } from '@angular/core';
import { FirebaseService } from '../../core/services/firebase.service';
import { buildScopedDeltaKey, DeltaSyncService, DeltaSyncConfig } from '../../core/services/delta-sync.service';
import { AuthService } from '../../core/services/auth.service';
import { 
  collection, doc, setDoc, updateDoc,
  serverTimestamp, getDoc, writeBatch
} from 'firebase/firestore';
import { MasterAnalyte } from '../../core/models/sop.model';

@Injectable({ providedIn: 'root' })
export class MasterTargetService {
  private fb = inject(FirebaseService);
  private deltaSync = inject(DeltaSyncService);
  private auth = inject(AuthService);

  /** Reactive signal cho components subscribe trực tiếp */
  readonly analytes = signal<MasterAnalyte[]>([]);

  private singletonStarted = false;
  private activeDeltaCacheKey: string | null = null;

  private get collectionPath() {
    return `artifacts/${this.fb.APP_ID}/master_analytes`;
  }

  private get collectionRef() {
    return collection(this.fb.db, this.collectionPath);
  }

  private get _deltaCacheKey() {
    return buildScopedDeltaKey(
      `delta_master_analytes_${this.fb.APP_ID}`,
      this.auth.getDeltaCacheScope()
    );
  }

  private get _deltaCursorKey() {
    return buildScopedDeltaKey(
      `delta_master_analytes_cursor_${this.fb.APP_ID}`,
      this.auth.getDeltaCacheScope()
    );
  }

  constructor() {
    effect(() => {
      const user = this.auth.currentUser();
      const nextCacheKey = user ? this._deltaCacheKey : null;
      if (this.activeDeltaCacheKey && this.activeDeltaCacheKey !== nextCacheKey) {
        const shouldRestart = this.singletonStarted && !!user;
        this.deltaSync.destroySingleton(this.activeDeltaCacheKey);
        this.singletonStarted = false;
        this.activeDeltaCacheKey = null;
        this.analytes.set([]);
        if (shouldRestart) queueMicrotask(() => this.ensureSingleton());
      }
      if (!user) {
        this.singletonStarted = false;
        this.activeDeltaCacheKey = null;
        this.analytes.set([]);
      }
    });
  }

  /**
   * Khởi tạo singleton DeltaSync listener (chỉ gọi 1 lần).
   * Tất cả SOP components chỉ cần gọi getAll() — nếu singleton chưa chạy sẽ tự start.
   */
  private ensureSingleton(): void {
    const cacheKey = this._deltaCacheKey;
    if (this.activeDeltaCacheKey && this.activeDeltaCacheKey !== cacheKey) {
      this.deltaSync.destroySingleton(this.activeDeltaCacheKey);
      this.singletonStarted = false;
      this.activeDeltaCacheKey = null;
      this.analytes.set([]);
    }
    if (this.singletonStarted) return;
    this.singletonStarted = true;
    this.activeDeltaCacheKey = cacheKey;

    const config: DeltaSyncConfig = {
      cacheKey,
      cursorKey: this._deltaCursorKey,
      collectionPath: this.collectionPath,
      orderByField: 'lastUpdated',
      orderDirection: 'desc',
      initialCollectionScan: true,
      maxCacheSize: 500
    };

    this.deltaSync.startSingletonListener<MasterAnalyte>(config, (data) => {
      if (this.activeDeltaCacheKey !== cacheKey || this._deltaCacheKey !== cacheKey) return;
      // Sort by name cho hiển thị
      const sorted = [...data].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      this.analytes.set(sorted);
    });
  }

  /**
   * Trả về danh sách master analytes.
   * - Lần đầu: start singleton listener, trả cache hoặc đợi fetch
   * - Lần sau: trả từ memCache (0 reads)
   */
  async getAll(): Promise<MasterAnalyte[]> {
    const cacheKey = this._deltaCacheKey;
    this.ensureSingleton();

    if (!this.auth.currentUser()) return [];
    const rows = await this.deltaSync.completeCatalogue<MasterAnalyte>(cacheKey);
    return [...rows].sort((a,b) => (a.name || '').localeCompare(b.name || ''));
  }

  async getById(id: string): Promise<MasterAnalyte | undefined> {
    // Thử từ cache trước
    const cached = this.analytes();
    const found = cached.find(a => a.id === id);
    if (found) return found;

    // Fallback: đọc trực tiếp từ Firestore
    const ref = doc(this.fb.db, `${this.collectionPath}/${id}`);
    const snap = await getDoc(ref);
    if (!snap.exists() || snap.data()['_isDeleted'] === true) return undefined;
    return { id: snap.id, ...snap.data() } as MasterAnalyte;
  }

  async save(item: MasterAnalyte): Promise<void> {
    const ref = doc(this.fb.db, `${this.collectionPath}/${item.id}`);
    await setDoc(ref, { ...item, _isDeleted: false, lastUpdated: serverTimestamp() });
    this.deltaSync.mergeSingletonCache<MasterAnalyte>(
      this._deltaCacheKey,
      [{ ...item, _isDeleted: false, lastUpdated: Date.now() }],
      []
    );
    await this.fb.updateMetadata('master_analytes');
  }

  async saveBatch(items: MasterAnalyte[]): Promise<void> {
    const MAX_BATCH_SIZE = 450;
    let opCount = 0;
    let currentBatch = writeBatch(this.fb.db);

    for (const item of items) {
        const ref = doc(this.fb.db, `${this.collectionPath}/${item.id}`);
        currentBatch.set(ref, { ...item, _isDeleted: false, lastUpdated: serverTimestamp() });
        opCount++;

        if (opCount >= MAX_BATCH_SIZE) {
            await currentBatch.commit();
            currentBatch = writeBatch(this.fb.db);
            opCount = 0;
        }
    }

    if (opCount > 0) {
        await currentBatch.commit();
    }
    this.deltaSync.mergeSingletonCache<MasterAnalyte>(
      this._deltaCacheKey,
      items.map(item => ({ ...item, _isDeleted: false, lastUpdated: Date.now() })),
      []
    );
    await this.fb.updateMetadata('master_analytes');
  }

  async delete(id: string): Promise<void> {
    const ref = doc(this.fb.db, `${this.collectionPath}/${id}`);
    await updateDoc(ref, { _isDeleted: true, lastUpdated: serverTimestamp() });
    this.deltaSync.mergeSingletonCache<MasterAnalyte>(this._deltaCacheKey, [], [id]);
    await this.fb.updateMetadata('master_analytes');
  }
}
