import { Injectable, inject } from '@angular/core';
import { Timestamp } from 'firebase/firestore';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';
import { ReadPathFlagsService } from './read-path-flags.service';

/** Mirrors SNAPSHOT_DATASETS in api/_lib/read-snapshot.ts. */
export type SnapshotDataset = 'standards' | 'standard_requests' | 'print_jobs' | 'audit_logs' | 'requests';

export interface ReadSnapshot<T> {
  items: T[];
  /** Everything changed after this moment still has to be read from Firestore. */
  cursorMillis: number;
}

const REQUEST_TIMEOUT_MS = 20_000;
const CONFIG_WAIT_MS = 5_000;
const MAX_CLOCK_SKEW_MS = 5 * 60_000;
/** After a failure, stop asking for a while instead of delaying every screen. */
const FAILURE_BACKOFF_MS = 10 * 60_000;

export function reviveSnapshotValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reviveSnapshotValue);
  if (!value || typeof value !== 'object') return value;
  const encoded = (value as { $ts?: unknown }).$ts;
  if (Array.isArray(encoded) && Object.keys(value).length === 1) {
    return new Timestamp(Number(encoded[0]), Number(encoded[1]));
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, reviveSnapshotValue(item)]));
}

/**
 * Bulk copies of slow-changing collections, served from the private Google
 * Drive archive instead of Firestore. Returns null whenever a copy cannot be
 * used, and every caller then reads Firestore exactly as before.
 */
@Injectable({ providedIn: 'root' })
export class ReadSnapshotService {
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FirebaseService);
  private readonly flags = inject(ReadPathFlagsService);
  private readonly inFlight = new Map<string, Promise<ReadSnapshot<unknown> | null>>();
  private readonly retryAfter = new Map<string, number>();

  async load<T extends { id?: string }>(dataset: SnapshotDataset): Promise<ReadSnapshot<T> | null> {
    const scope = this.auth.getRequestScope();
    // Listeners open before config/system has been read; wait for the switch briefly.
    if (this.fb.emulatorConfig || !await this.flags.whenConfigured(CONFIG_WAIT_MS)) return null;
    if (!this.flags.isEnabled('driveSnapshot') || scope !== this.auth.getRequestScope()) return null;
    const key = `${scope}|${dataset}`;
    if ((this.retryAfter.get(key) ?? 0) > Date.now()) return null;
    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = this.download(dataset).catch(error => {
        console.warn(`[ReadSnapshot] ${dataset}: dùng Firestore thay cho bản chụp Drive.`, error instanceof Error ? error.message : error);
        this.retryAfter.set(key, Date.now() + FAILURE_BACKOFF_MS);
        return null;
      }).finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, pending);
    }
    const snapshot = await pending;
    // Never hand rows to a session other than the one that was authorized.
    return snapshot && scope === this.auth.getRequestScope() ? snapshot as ReadSnapshot<T> : null;
  }

  private async download(dataset: SnapshotDataset): Promise<ReadSnapshot<unknown>> {
    const token = await this.auth.getIdToken();
    if (!token) throw new Error('NO_SESSION');
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const request = async (query: string) => {
      const response = await fetch(`/api/read-snapshot?dataset=${dataset}${query}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal
      });
      if (!response.ok) throw new Error(`HTTP_${response.status}`);
      return response;
    };

    const info = await (await request('')).json() as {
      generation: number; cursorMillis: number; count: number; parts: number;
    };
    if (!(info.cursorMillis > 0) || info.cursorMillis > Date.now() + MAX_CLOCK_SKEW_MS) throw new Error('BAD_CURSOR');
    const parts = await Promise.all(Array.from({ length: info.parts }, async (_, part) => {
      const response = await request(`&generation=${info.generation}&part=${part}`);
      return this.unpack(await response.arrayBuffer());
    }));
    const items = parts.flat().map(([id, data]) => ({ ...reviveSnapshotValue(data) as Record<string, unknown>, id }));
    if (items.length !== info.count) throw new Error('INCOMPLETE');
    return { items, cursorMillis: info.cursorMillis };
  }

  private async unpack(bytes: ArrayBuffer): Promise<[string, unknown][]> {
    const { gunzipSync, strFromU8 } = await import('fflate');
    return JSON.parse(strFromU8(gunzipSync(new Uint8Array(bytes)))) as [string, unknown][];
  }
}
