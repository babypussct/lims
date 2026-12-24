import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { FirebaseService } from '../../../core/services/firebase.service';
import { FirestoreReadMonitor } from '../../../core/services/firestore-read-monitor.service';
import { PERMISSIONS } from '../../../core/auth/permission-catalog';
import {
  queryArchive,
  scopeKey,
  verifyGeneration,
  type ArchiveAccess,
  type ArchiveFilter,
  type ArchiveGeneration,
  type ArchiveScope,
} from './qc-spike-repository';
import { QcSpikeIndexedDb } from './qc-spike-indexeddb';
import { QcSpikeArchiveClient, QcSpikeArchiveHttpError, type QcSpikeApiStatus } from './qc-spike-archive-client';
import { DEFAULT_ARCHIVE_TTL_MS, syncQcArchiveIncremental, type ArchiveCache } from './qc-spike-sync';
import type { InventoryStatus, QcSpikeRecord } from './qc-spike-record';
import type { RevisionEntry } from './qc-spike-manifest';

export type ArchiveUiStatus = 'EMPTY' | 'LOADING' | 'PARTIAL' | 'READY' | 'STALE' | 'OFFLINE' | 'ERROR';

export interface ArchiveCoverageInfo {
  earliestDate: string | null;
  latestDate: string | null;
  totalRuns: number;
  eligibleRuns: number;
  unresolvedErrors: number;
  counters: Record<InventoryStatus, number>;
}

/** Session-only RAM cache used automatically on shared devices so no QC archive
 * records are ever persisted to IndexedDB on shared lab computers (SPK-24). */
class MemoryArchiveCache implements ArchiveCache {
  private readonly store = new Map<string, ArchiveGeneration>();

  async read(access: ArchiveAccess): Promise<ArchiveGeneration | null> {
    const key = scopeKey(access.scope);
    if (!access.isCurrent()) throw new Error('ARCHIVE_ACCESS_CHANGED');
    return this.store.get(key) ?? null;
  }

  async activate(access: ArchiveAccess, candidate: ArchiveGeneration, expectedGeneration: number | null): Promise<void> {
    const key = scopeKey(access.scope);
    if (!access.isCurrent()) throw new Error('ARCHIVE_ACCESS_CHANGED');
    const verified = await verifyGeneration(access.scope, structuredClone(candidate));
    const current = this.store.get(key)?.generation ?? null;
    if (current !== expectedGeneration || (current !== null && verified.generation <= current)) {
      throw new Error('ARCHIVE_GENERATION_CONFLICT');
    }
    this.store.set(key, verified);
  }

  clear(): void {
    this.store.clear();
  }
}

const MANUAL_SYNC_COOLDOWN_MS = 15_000;
const WORKER_MESSAGES: Record<string, string> = {
  IDLE: 'Máy chủ không có thay đổi chờ đồng bộ.',
  PUBLISHED: 'Máy chủ đã đồng bộ các thay đổi đang chờ.',
  RECOVERED_ACKS: 'Máy chủ đã hoàn tất lần đồng bộ trước.',
  LEASE_BUSY: 'Máy chủ đang đồng bộ ở một lượt khác.',
  BUDGET_EXHAUSTED: 'Máy chủ đã hết hạn mức đồng bộ hôm nay, dữ liệu chờ vẫn được giữ lại.',
};
const PERMISSION_SCOPE = 'sop_workspace';

export function serverReason(error: unknown): string {
  return error instanceof QcSpikeArchiveHttpError ? error.reason : '';
}

@Injectable({ providedIn: 'root' })
export class QcSpikeSyncService {
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FirebaseService);
  private readonly readMonitor = inject(FirestoreReadMonitor);

  private readonly idb = typeof indexedDB !== 'undefined' ? new QcSpikeIndexedDb(indexedDB) : null;
  private readonly memoryCache = new MemoryArchiveCache();
  private readonly client = new QcSpikeArchiveClient(async () => {
    return (await this.auth.getIdToken(false)) ?? '';
  });

  private inFlight: Promise<void> | null = null;
  private lastScopeKey = '';
  private lastManualSyncMs = 0;

  readonly status = signal<ArchiveUiStatus>('EMPTY');
  readonly generation = signal<ArchiveGeneration | null>(null);
  readonly lastSyncedAt = signal<string | null>(null);
  readonly errorMessage = signal<string>('');
  readonly syncBusy = signal<boolean>(false);
  readonly driveOAuthStatus = signal<QcSpikeApiStatus['driveOAuth'] | null>(null);
  readonly remoteFlags = signal<QcSpikeApiStatus['flags'] | null>(null);
  readonly canAdminSync = computed(() => this.auth.isManager());
  readonly isSharedDeviceMode = computed(() => this.auth.isSharedDevice());

  readonly coverage = computed<ArchiveCoverageInfo>(() => {
    const gen = this.generation();
    const counters: Record<InventoryStatus, number> = {
      ELIGIBLE: 0, INELIGIBLE: 0, NO_SPIKE: 0, UNSUPPORTED_SOP: 0, MISSING_DETAIL: 0, ERROR: 0, DELETED: 0,
    };
    if (!gen) {
      return { earliestDate: null, latestDate: null, totalRuns: 0, eligibleRuns: 0, unresolvedErrors: 0, counters };
    }
    let earliest: string | null = null;
    let latest: string | null = null;
    for (const r of gen.records) {
      counters[r.inventory]++;
      const d = r.run.analysisDate;
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
        if (!earliest || d < earliest) earliest = d;
        if (!latest || d > latest) latest = d;
      }
    }
    return {
      earliestDate: earliest,
      latestDate: latest,
      totalRuns: gen.count,
      eligibleRuns: counters.ELIGIBLE,
      unresolvedErrors: counters.ERROR + counters.MISSING_DETAIL + counters.UNSUPPORTED_SOP,
      counters,
    };
  });

  constructor() {
    // React immediately to UID, app, permission, or shared-device changes (SPK-24 / ST18).
    effect(() => {
      const uid = this.auth.currentUserUid() || '';
      const allowed = this.canAccessWorkspace();
      const shared = this.auth.isSharedDevice();
      const nextKey = uid && allowed ? `${this.fb.APP_ID}|${uid}|${PERMISSION_SCOPE}|${shared ? 'shared' : 'personal'}` : '';
      if (this.lastScopeKey && this.lastScopeKey !== nextKey) {
        this.memoryCache.clear();
        this.generation.set(null);
        this.lastSyncedAt.set(null);
        this.status.set('EMPTY');
        this.errorMessage.set('');
        if (!uid || !allowed || shared) {
          void this.idb?.purgeAll().catch(() => undefined);
        }
      }
      this.lastScopeKey = nextKey;
    });

    // Multi-tab notification: if another tab activated a newer generation or purged, refresh local view.
    this.idb?.onTabEvent(event => {
      if (event.type === 'PURGED') {
        this.memoryCache.clear();
        this.generation.set(null);
        this.status.set('EMPTY');
      } else if (event.type === 'ACTIVATED') {
        void this.loadLocalOnly();
      }
    });
  }

  private canAccessWorkspace(): boolean {
    const profile = this.auth.currentUser();
    if (!profile) return false;
    if (profile.role === 'manager') return true;
    return profile.role === 'staff' && this.auth.hasPermission(PERMISSIONS.SOP_VIEW);
  }

  private currentAccess(): ArchiveAccess | null {
    const uid = this.auth.currentUserUid();
    if (!uid || !this.fb.APP_ID || !this.canAccessWorkspace()) return null;
    const scope: ArchiveScope = { appId: this.fb.APP_ID, uid, permissionScope: PERMISSION_SCOPE };
    const expectedKey = scopeKey(scope);
    const sharedSnapshot = this.auth.isSharedDevice();
    return {
      scope,
      isCurrent: () => {
        const liveUid = this.auth.currentUserUid();
        if (!liveUid || !this.canAccessWorkspace() || this.auth.isSharedDevice() !== sharedSnapshot) return false;
        return scopeKey({ appId: this.fb.APP_ID, uid: liveUid, permissionScope: PERMISSION_SCOPE }) === expectedKey;
      },
    };
  }

  private activeCache(): ArchiveCache {
    if (this.auth.isSharedDevice() || !this.idb) return this.memoryCache;
    return this.idb;
  }

  private async loadLocalOnly(): Promise<ArchiveGeneration | null> {
    const access = this.currentAccess();
    if (!access) return null;
    const cache = this.activeCache();
    const loaded = cache === this.idb && this.idb
      ? (await this.idb.readOrRebuild(access)).generation
      : await cache.read(access);
    if (loaded && access.isCurrent()) {
      this.generation.set(loaded);
      this.status.set(loaded.complete ? 'READY' : 'PARTIAL');
    }
    return loaded;
  }

  /**
   * Cache-first bootstrap + background TTL sync (0 Firestore history reads).
   * Deduplicates concurrent in-flight sync calls.
   */
  async loadAndRefresh(force = false): Promise<void> {
    if (this.inFlight && !force) return this.inFlight;
    // A forced refresh follows the running one, otherwise both would try to activate.
    const running = this.inFlight;
    const task = (running ? running.then(() => this.runLoadAndRefresh(force)) : this.runLoadAndRefresh(force)).finally(() => {
      if (this.inFlight === task) this.inFlight = null;
    });
    this.inFlight = task;
    return task;
  }

  private async runLoadAndRefresh(force: boolean): Promise<void> {
    const access = this.currentAccess();
    if (!access) {
      this.generation.set(null);
      this.status.set('ERROR');
      this.errorMessage.set('Tài khoản hiện tại không có quyền xem kho lịch sử QC Spike.');
      return;
    }

    this.errorMessage.set('');
    const cache = this.activeCache();
    let local: ArchiveGeneration | null = null;
    try {
      local = await this.loadLocalOnly();
    } catch (error) {
      if (error instanceof Error && error.message === 'ARCHIVE_ACCESS_CHANGED') return;
      local = null;
    }

    if (!local) this.status.set('LOADING');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (local && !this.auth.isSharedDevice()) {
        this.status.set('OFFLINE');
        this.errorMessage.set('Đang ngoại tuyến — hiển thị bản cache cục bộ chưa xác minh mới nhất.');
      } else {
        this.generation.set(null);
        this.status.set('OFFLINE');
        this.errorMessage.set('Đang ngoại tuyến và thiết bị không cho phép giữ cache ngoại tuyến.');
      }
      return;
    }

    this.syncBusy.set(true);
    try {
      const syncMeta = cache === this.idb && this.idb ? await this.idb.readSyncState(access).catch(() => null) : null;
      const result = await syncQcArchiveIncremental(access, cache, this.client, {
        etag: syncMeta?.etag ?? null,
        lastCheckedAtMs: syncMeta?.lastCheckedAtMs,
        ttlMs: DEFAULT_ARCHIVE_TTL_MS,
        force,
      });
      this.readMonitor.record('getDoc', 'api/qc-spike/manifest', 0, { phase: 'qc-archive', fromCache: result.mode === 'CACHE' });
      const fresh = await cache.read(access);
      if (!access.isCurrent()) return;
      const nowIso = new Date().toISOString();
      if (fresh) {
        this.generation.set(fresh);
        this.lastSyncedAt.set(nowIso);
        this.status.set(fresh.complete ? 'READY' : 'PARTIAL');
        if (cache === this.idb && this.idb) {
          await this.idb.writeSyncState(access, {
            generation: fresh.generation,
            etag: result.etag ?? syncMeta?.etag ?? null,
            lastCheckedAtMs: Date.now(),
            lastSyncedAtIso: nowIso,
            complete: fresh.complete,
          }).catch(() => undefined);
        }
      } else {
        this.status.set('EMPTY');
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'ARCHIVE_ACCESS_CHANGED') return;
      if (error instanceof QcSpikeArchiveHttpError && error.status === 404) {
        this.status.set(local ? 'STALE' : 'EMPTY');
        this.errorMessage.set('Kho lịch sử QC Spike chưa có dữ liệu đồng bộ.');
        return;
      }
      if (error instanceof QcSpikeArchiveHttpError && (error.status === 401 || error.status === 403)) {
        this.memoryCache.clear();
        void this.idb?.purge(access.scope).catch(() => undefined);
        this.generation.set(null);
        this.status.set('ERROR');
        this.errorMessage.set('Phiên đăng nhập hoặc quyền truy cập QC Spike không còn hợp lệ.');
        return;
      }
      // Keep last valid local generation intact (never silently fallback to Firestore full scan!).
      this.status.set(local ? 'STALE' : 'ERROR');
      this.errorMessage.set(
        error instanceof Error && error.message === 'ARCHIVE_STORAGE_QUOTA'
          ? 'Bộ nhớ trình duyệt đầy. Đã giữ nguyên kho chung trên máy chủ.'
          : (local
            ? `${serverReason(error) || 'Không kết nối được kho chung.'} Đang hiển thị phiên bản cục bộ gần nhất.`
            : serverReason(error) || 'Không tải được kho lịch sử QC Spike. Vui lòng thử lại sau.'),
      );
    } finally {
      this.syncBusy.set(false);
    }
  }

  /** Local-only filter query (0 Firestore reads, never clears cache). */
  queryLocal(filter: ArchiveFilter = {}) {
    const gen = this.generation();
    if (!gen) return null;
    return queryArchive(gen, filter);
  }

  async loadRevisions(requestId: string): Promise<RevisionEntry[]> {
    const access = this.currentAccess();
    if (!access) throw new Error('ARCHIVE_ACCESS_CHANGED');
    const res = await this.client.revisions(requestId);
    if (!access.isCurrent()) throw new Error('ARCHIVE_ACCESS_CHANGED');
    return res.revisions;
  }

  async triggerManualSync(): Promise<string> {
    const now = Date.now();
    if (now - this.lastManualSyncMs < MANUAL_SYNC_COOLDOWN_MS) {
      return 'Vui lòng chờ vài giây trước khi đồng bộ tiếp.';
    }
    this.lastManualSyncMs = now;
    // Two separate steps: the server worker (managers only) and this screen's copy.
    // A failed worker leaves its events queued, so the screen can still refresh.
    let worker = '';
    if (this.canAdminSync()) {
      try {
        worker = WORKER_MESSAGES[String((await this.client.triggerSync(50))['status'])] ?? '';
      } catch (error) {
        worker = `${serverReason(error) || 'Máy chủ chưa đồng bộ được kho.'} Dữ liệu chờ vẫn được giữ lại.`;
      }
    }
    await this.loadAndRefresh(true);
    const view = this.status() === 'READY' ? 'Màn hình đang hiển thị bản mới nhất của kho.'
      : this.status() === 'PARTIAL' ? 'Màn hình đang hiển thị bản mới nhất, nhưng kho còn thiếu nguồn.'
        : 'Chưa làm mới được dữ liệu trên màn hình.';
    return worker ? `${worker} ${view}` : view;
  }

  async triggerAdminReconcile(partition = 'all'): Promise<Record<string, unknown>> {
    if (!this.canAdminSync()) throw new Error('Chỉ quản trị viên được phép đối chiếu nguồn.');
    const res = await this.client.triggerReconcile(partition, 100);
    await this.loadAndRefresh(true);
    return res;
  }

  async checkAdminStatus(): Promise<QcSpikeApiStatus | null> {
    if (!this.canAdminSync()) return null;
    try {
      const status = await this.client.status();
      this.driveOAuthStatus.set(status.driveOAuth ?? null);
      this.remoteFlags.set(status.flags ?? null);
      return status;
    } catch {
      return null;
    }
  }

  async connectDriveArchive(returnTo = '/#/qc-spike'): Promise<string> {
    if (!this.canAdminSync()) throw new Error('Chỉ quản trị viên được phép kết nối Google Drive kho QC Spike.');
    return this.client.startDriveOAuth(returnTo);
  }

  getRecordById(requestId: string): QcSpikeRecord | null {
    return this.generation()?.records.find(r => r.run.id === requestId) ?? null;
  }
}
