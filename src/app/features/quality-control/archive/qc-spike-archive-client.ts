import type { ArchiveAccess } from './qc-spike-repository';
import type { ArchivePointer, IncrementalArchiveTransport } from './qc-spike-sync';
import type { RevisionEntry } from './qc-spike-manifest';

export interface QcSpikeApiStatus {
  appId: string;
  permissionScope: string;
  pointer: (ArchivePointer & { format?: string; complete?: boolean; publishedAt?: string }) | null;
  pendingSampleCount?: number;
  canAdminSync: boolean;
  driveOAuth?: {
    configured: boolean;
    source: 'env' | 'firestore-encrypted' | 'none';
    connectedAt?: string;
    connectedByUid?: string;
  };
  flags?: {
    capture: boolean;
    read: boolean;
    canaryUids: string[];
  };
}

export interface QcSpikeRevisionsResponse {
  requestId: string;
  generation: number;
  revisions: RevisionEntry[];
}

export class QcSpikeArchiveHttpError extends Error {
  /** `reason` is the server's explanation, set only for failures it could name. */
  constructor(message: string, readonly status: number, readonly reason = '') {
    super(message);
  }
}

async function httpError(res: Response, message: string): Promise<QcSpikeArchiveHttpError> {
  const body = await res.json().catch(() => null) as { error?: unknown; code?: unknown } | null;
  const named = typeof body?.code === 'string' && typeof body.error === 'string';
  return new QcSpikeArchiveHttpError(`${message} (${res.status})`, res.status, named ? body.error as string : '');
}

/**
 * Authenticated HTTP transport for `/api/qc-spike`.
 * - Sends Firebase ID token ONLY via Authorization Bearer header (never query string).
 * - Enforces `cache: 'no-store'` so browsers/Angular SW never cache sensitive QC payloads.
 * - Has zero Firestore fallback.
 */
export class QcSpikeArchiveClient implements IncrementalArchiveTransport {
  constructor(
    private readonly getIdToken: () => Promise<string>,
    private readonly baseUrl = '/api/qc-spike',
    private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  private async authHeaders(extra: Record<string, string> = {}): Promise<HeadersInit> {
    const token = await this.getIdToken();
    if (!token) throw new QcSpikeArchiveHttpError('Chưa đăng nhập.', 401);
    return {
      Authorization: `Bearer ${token}`,
      ...extra,
    };
  }

  async status(): Promise<QcSpikeApiStatus> {
    const res = await this.fetchFn(`${this.baseUrl}/status`, {
      method: 'GET',
      cache: 'no-store',
      headers: await this.authHeaders({ Accept: 'application/json' }),
    });
    if (!res.ok) throw await httpError(res, 'Không đọc được trạng thái kho QC');
    return (await res.json()) as QcSpikeApiStatus;
  }

  async pointer(
    _access: ArchiveAccess,
    etag?: string | null,
  ): Promise<{ notModified: true; etag?: string | null } | { notModified: false; pointer: ArchivePointer; etag?: string | null }> {
    const extra: Record<string, string> = { Accept: 'application/json' };
    if (etag) extra['If-None-Match'] = etag;
    const res = await this.fetchFn(`${this.baseUrl}/manifest`, {
      method: 'GET',
      cache: 'no-store',
      headers: await this.authHeaders(extra),
    });
    const nextEtag = res.headers.get('etag');
    if (res.status === 304) return { notModified: true, etag: nextEtag ?? etag ?? null };
    if (!res.ok) throw await httpError(res, 'Không đọc được manifest pointer');
    const data = (await res.json()) as { pointer: ArchivePointer };
    return { notModified: false, pointer: data.pointer, etag: nextEtag };
  }

  async manifest(_access: ArchiveAccess, pointer: Readonly<ArchivePointer>): Promise<Uint8Array<ArrayBuffer>> {
    return this.blob(_access, pointer, pointer.manifestFileId);
  }

  async blob(_access: ArchiveAccess, _pointer: Readonly<ArchivePointer>, fileId: string): Promise<Uint8Array<ArrayBuffer>> {
    const res = await this.fetchFn(`${this.baseUrl}/blob?fileId=${encodeURIComponent(fileId)}`, {
      method: 'GET',
      cache: 'no-store',
      headers: await this.authHeaders(),
    });
    if (!res.ok) throw await httpError(res, 'Không tải được tệp kho QC');
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  }

  async revisions(requestId: string): Promise<QcSpikeRevisionsResponse> {
    const res = await this.fetchFn(`${this.baseUrl}/revisions?requestId=${encodeURIComponent(requestId)}`, {
      method: 'GET',
      cache: 'no-store',
      headers: await this.authHeaders({ Accept: 'application/json' }),
    });
    if (!res.ok) throw await httpError(res, 'Không đọc được lịch sử phiên bản');
    return (await res.json()) as QcSpikeRevisionsResponse;
  }

  async triggerSync(maxBatchSize = 50): Promise<Record<string, unknown>> {
    const res = await this.fetchFn(`${this.baseUrl}/sync`, {
      method: 'POST',
      cache: 'no-store',
      headers: await this.authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
      body: JSON.stringify({ maxBatchSize }),
    });
    if (!res.ok) throw await httpError(res, 'Đồng bộ thất bại');
    return (await res.json()) as Record<string, unknown>;
  }

  async triggerReconcile(partition = 'all', maxDocs = 100): Promise<Record<string, unknown>> {
    const res = await this.fetchFn(`${this.baseUrl}/reconcile`, {
      method: 'POST',
      cache: 'no-store',
      headers: await this.authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
      body: JSON.stringify({ partition, maxDocs }),
    });
    if (!res.ok) throw await httpError(res, 'Đối chiếu nguồn thất bại');
    return (await res.json()) as Record<string, unknown>;
  }

  async startDriveOAuth(returnTo = '/#/qc-spike'): Promise<string> {
    const res = await this.fetchFn('/api/oauth/google/qc-spike-start', {
      method: 'POST',
      cache: 'no-store',
      headers: await this.authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
      body: JSON.stringify({ returnTo }),
    });
    const payload = await res.json().catch(() => ({})) as { authUrl?: string; error?: string };
    if (!res.ok || !payload.authUrl) {
      throw new QcSpikeArchiveHttpError(payload.error || `Không khởi tạo được đăng nhập Google Drive (${res.status})`, res.status);
    }
    return payload.authUrl;
  }
}
