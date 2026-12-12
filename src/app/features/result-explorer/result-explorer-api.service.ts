import { inject, Injectable } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';
import type { PublishedValue } from '../../shared/utils/published-report-values';

export interface ExplorerWarning { code: string; message: string }
export interface ExplorerBatch {
  requestId: string;
  completed?: boolean;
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
  groupLabel?: string;
  samples: string[];
  pdfUrl: string | null;
  publishedAt: string | null;
  stale: boolean;
  archived?: boolean;
  sourceKind: 'pdf-only' | 'published-values';
}
export interface ExplorerSamplePublication {
  rowKey: string;
  sampleCode: string;
  requestId: string;
  batchCode: string;
  sopId: string;
  sopName: string;
  analyst: string;
  effectiveDate: string | null;
  dateSource: 'analysisDate' | 'approvedAt' | 'timestamp' | null;
  ownerRequestId: string;
  isMasterPublication: boolean;
  seriesId: string | null;
  groupLabel?: string;
  version: number | null;
  publishedAt: string | null;
  pdfUrl: string | null;
  stale: boolean;
  sampleCount: number;
  sourceKind: 'pdf-only' | 'published-values';
}
export interface ExplorerSampleFilters {
  sample: string;
  from: string;
  to: string;
}
export type ExplorerSamplePublicationPage = ExplorerPage<ExplorerSamplePublication> & {
  sample: string;
  scan?: ExplorerBatchScan;
};
export interface ExplorerPublicationDetail {
  publication: ExplorerPublication;
  results: PublishedValue[];
  qc: PublishedValue[];
  warnings: ExplorerWarning[];
}
export interface ExplorerPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  completeness: 'complete' | 'partial';
  warnings: ExplorerWarning[];
}
export interface ExplorerBatchScan {
  from: string;
  to: string;
  checkedFrom: string | null;
  remainingTo: string | null;
}

export interface ExplorerDetail {
  batch: ExplorerBatch;
  samples: string[];
  publications: ExplorerPublication[];
  historyOwners: { id: string; master: boolean }[];
  warnings: ExplorerWarning[];
}
export interface ExplorerCatalogSop {
  id: string;
  name: string;
}

export interface ExplorerCatalogResponse {
  sops: ExplorerCatalogSop[];
}

export type ExplorerScope = 'completed' | 'unfinished';
export interface ExplorerFilters { from: string; to: string; search: string; scope?: ExplorerScope; samples?: string; batches?: string; sops?: string; targets?: string }

export class ExplorerApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}

@Injectable({ providedIn: 'root' })
export class ResultExplorerApiService {
  private readonly auth = inject(AuthService);

  catalog(signal: AbortSignal) {
    return this.get<ExplorerCatalogResponse>({ op: 'catalog' }, signal);
  }

  batches(filters: ExplorerFilters, cursor: string | null, signal: AbortSignal) {
    return this.get<ExplorerPage<ExplorerBatch> & { scan?: ExplorerBatchScan }>({ op: 'batches', ...filters, ...(cursor ? { cursor } : {}) }, signal);
  }

  samplePublications(filters: ExplorerSampleFilters, cursor: string | null, signal: AbortSignal) {
    return this.get<ExplorerSamplePublicationPage>(
      { op: 'sample-publications', sample: filters.sample, from: filters.from, to: filters.to, ...(cursor ? { cursor } : {}) },
      signal
    );
  }

  batch(requestId: string, signal: AbortSignal, scope: ExplorerScope = 'completed') {
    return this.get<ExplorerDetail>({ op: 'batch', requestId, scope }, signal);
  }

  history(requestId: string, owner: string, cursor: string | null, signal: AbortSignal) {
    return this.get<ExplorerPage<ExplorerPublication>>({ op: 'history', requestId, owner, ...(cursor ? { cursor } : {}) }, signal);
  }

  publication(requestId: string, owner: string, historyId: string, signal: AbortSignal) {
    return this.get<ExplorerPublicationDetail>({ op: 'publication', requestId, owner, historyId }, signal);
  }

  currentPublication(requestId: string, owner: string, series: string, version: number, signal: AbortSignal) {
    return this.get<ExplorerPublicationDetail>({ op: 'publication', requestId, owner,
      currentSeries: series, currentVersion: String(version) }, signal);
  }

  private async get<T>(params: Record<string, string>, signal: AbortSignal): Promise<T> {
    signal.throwIfAborted();
    const uid = this.auth.currentUserUid();
    const token = await this.auth.getIdToken();
    signal.throwIfAborted();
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
      throw new ExplorerApiError(
        response.status,
        typeof body?.error === 'string' ? body.error : 'Không thể tra cứu lúc này.',
        typeof body?.code === 'string' ? body.code : undefined
      );
    }
    const data = await response.json() as T;
    if (uid !== this.auth.currentUserUid() || signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return data;
  }
}
