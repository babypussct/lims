import { Injectable, inject } from '@angular/core';
import { Timestamp } from 'firebase/firestore';
import { AuthService } from './auth.service';
import { FirebaseService } from './firebase.service';
import { ReadPathFlagsService } from './read-path-flags.service';

/** Mirrors SNAPSHOT_DATASETS in api/_lib/read-snapshot.ts. */
export type SnapshotDataset = 'standards' | 'standard_requests' | 'print_jobs' | 'audit_logs' | 'requests'
  | 'standard_usages' | 'standard_code_registry' | 'standard_logs';

export interface ReadSnapshot<T> {
  items: T[];
  /** The same documents exactly as stored: some old rows hold an `id` field that differs from their document ID. */
  rows: { id: string; data: Record<string, unknown> }[];
  /** Everything changed after this moment still has to be read from Firestore. */
  cursorMillis: number;
}

/** Give up when nothing arrives for this long, not when a slow line needs longer. */
const STALL_TIMEOUT_MS = 25_000;
const TOTAL_TIMEOUT_MS = 120_000;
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
    const controller = new AbortController();
    const total = setTimeout(() => controller.abort(new Error('TIMEOUT')), TOTAL_TIMEOUT_MS);
    let stall: ReturnType<typeof setTimeout> | undefined;
    // Shared by all parts: they compete for one line, so any byte is progress.
    const progress = () => {
      clearTimeout(stall);
      stall = setTimeout(() => controller.abort(new Error('STALLED')), STALL_TIMEOUT_MS);
    };
    const request = async (query: string): Promise<Uint8Array> => {
      const response = await fetch(`/api/read-snapshot?dataset=${dataset}${query}`, {
        headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal
      });
      progress();
      if (!response.ok) throw new Error(`HTTP_${response.status}`);
      return this.readBody(response, progress);
    };

    progress();
    try {
      return await this.assemble(request);
    } catch (error) {
      // Stops the parts still downloading once one of them has failed.
      controller.abort();
      throw error;
    } finally {
      clearTimeout(total);
      clearTimeout(stall);
    }
  }

  private async readBody(response: Response, progress: () => void): Promise<Uint8Array> {
    const reader = response.body?.getReader();
    if (!reader) return new Uint8Array(await response.arrayBuffer());
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
      progress();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }

  private async assemble(request: (query: string) => Promise<Uint8Array>): Promise<ReadSnapshot<unknown>> {
    const info = JSON.parse(new TextDecoder().decode(await request(''))) as {
      generation: number; cursorMillis: number; count: number; parts: number;
    };
    if (!(info.cursorMillis > 0) || info.cursorMillis > Date.now() + MAX_CLOCK_SKEW_MS) throw new Error('BAD_CURSOR');
    const parts = await Promise.all(Array.from({ length: info.parts }, async (_, part) =>
      this.unpack(await request(`&generation=${info.generation}&part=${part}`))));
    const rows = parts.flat().map(([id, data]) => ({ id, data: reviveSnapshotValue(data) as Record<string, unknown> }));
    if (rows.length !== info.count) throw new Error('INCOMPLETE');
    return { items: rows.map(({ id, data }) => ({ ...data, id })), rows, cursorMillis: info.cursorMillis };
  }

  private async unpack(bytes: Uint8Array): Promise<[string, unknown][]> {
    const { gunzipSync, strFromU8 } = await import('fflate');
    return JSON.parse(strFromU8(gunzipSync(bytes))) as [string, unknown][];
  }
}
