import { inject, Injectable } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';

export interface ExplorerWarning { code: string; message: string }
export interface ExplorerBatch {
  requestId: string;
  batchCode: string;
  sopId: string;
  sopName: string;
  analyst: string;
  effectiveDate: string | null;
  dateSource: 'analysisDate' | 'approvedAt' | 'timestamp' | null;
  sampleCount: number;
}
export interface ExplorerPublication {
  ownerRequestId: string;
  seriesId: string | null;
  historyId: string | null;
  version: number | null;
  samples: string[];
  pdfUrl: string | null;
  publishedAt: string | null;
  stale: boolean;
  sourceKind: 'pdf-only';
}
export interface ExplorerPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  completeness: 'complete' | 'partial';
  warnings: ExplorerWarning[];
}
export interface ExplorerDetail {
  batch: ExplorerBatch;
  samples: string[];
  publications: ExplorerPublication[];
  historyOwners: { id: string; master: boolean }[];
  warnings: ExplorerWarning[];
}
export interface ExplorerFilters { from: string; to: string; search: string }

export class ExplorerApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

@Injectable({ providedIn: 'root' })
export class ResultExplorerApiService {
  private readonly auth = inject(AuthService);

  batches(filters: ExplorerFilters, cursor: string | null, signal: AbortSignal) {
    return this.get<ExplorerPage<ExplorerBatch>>({ op: 'batches', ...filters, ...(cursor ? { cursor } : {}) }, signal);
  }

  batch(requestId: string, signal: AbortSignal) {
    return this.get<ExplorerDetail>({ op: 'batch', requestId }, signal);
  }

  history(requestId: string, owner: string, cursor: string | null, signal: AbortSignal) {
    return this.get<ExplorerPage<ExplorerPublication>>({ op: 'history', requestId, owner, ...(cursor ? { cursor } : {}) }, signal);
  }

  publication(requestId: string, owner: string, historyId: string, signal: AbortSignal) {
    return this.get<{ publication: ExplorerPublication; warnings: ExplorerWarning[] }>({ op: 'publication', requestId, owner, historyId }, signal);
  }

  currentPublication(requestId: string, owner: string, series: string, version: number, signal: AbortSignal) {
    return this.get<{ publication: ExplorerPublication; warnings: ExplorerWarning[] }>({ op: 'publication', requestId, owner,
      currentSeries: series, currentVersion: String(version) }, signal);
  }

  private async get<T>(params: Record<string, string>, signal: AbortSignal): Promise<T> {
    const uid = this.auth.currentUserUid();
    const token = await this.auth.getIdToken();
    if (!uid || !token || uid !== this.auth.currentUserUid()) {
      throw new ExplorerApiError(401, 'Vui lòng đăng nhập lại.');
    }
    const response = await fetch('/api/result-explorer?' + new URLSearchParams(params), {
      method: 'GET', headers: { Authorization: 'Bearer ' + token, 'ngsw-bypass': 'true' },
      cache: 'no-store', signal,
    });
    if (uid !== this.auth.currentUserUid() || signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      if (uid !== this.auth.currentUserUid() || signal.aborted) throw new DOMException('Aborted', 'AbortError');
      throw new ExplorerApiError(response.status, typeof body?.error === 'string' ? body.error : 'Không thể tra cứu lúc này.');
    }
    const data = await response.json() as T;
    if (uid !== this.auth.currentUserUid() || signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return data;
  }
}
