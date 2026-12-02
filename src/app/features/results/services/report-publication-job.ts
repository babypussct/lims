import type { GenerateReportPayload } from '../../../core/services/report.service';
import type { Timestamp } from 'firebase/firestore';
import { stableStringify } from './report-request-id';

/** A durable outbox record. It never contains a Firebase token. */
export interface ReportPublicationJob {
  requestId: string;
  batchRequestId: string;
  ownerUid: string;
  sourceDigest: string;
  sourceSopId: string;
  payloadJson: string;
  page1Json: string;
  prefix: string;
  includedSamples: string[];
  reportId: string;
  version: number;
  state: 'pending' | 'committed' | 'abandoned';
  createdAt: Timestamp;
}

const SOURCE_FIELDS = [
  'sopId', 'sopName', 'sampleList', 'sampleTargetMap', 'inputs', 'status',
  'analysisDate', 'targetIds', 'targetNames', 'targetScopeSnapshots',
  'isVirtualMaster', 'childRequestIds', 'parentMasterId',
] as const;

function normalizeSourceValue(value: any): any {
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value.toMillis === 'function') return new Date(value.toMillis()).toISOString();
  if (Array.isArray(value)) return value.map(normalizeSourceValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, normalizeSourceValue(child)]));
  }
  return value;
}

/** Match GAS's Firestore REST decoding. Ignore only volatile save/lock timestamps. */
export function publicationJobSource(meta: Record<string, any>, detail: Record<string, any>): string {
  const summary = { ...(meta['analysisResultSummary'] || {}) };
  delete summary.updatedAt;
  delete summary.updatedBy;
  const batch = Object.fromEntries(SOURCE_FIELDS.map(field => [field, meta[field] ?? null]));
  return stableStringify(normalizeSourceValue({
    batch, summary, page1Data: detail['page1Data'] || {}, resultData: detail['resultData'] || {},
  }));
}

export async function publicationJobDigest(meta: Record<string, any>, detail: Record<string, any>): Promise<string> {
  const bytes = new TextEncoder().encode(publicationJobSource(meta, detail));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function publicationJobPayload(job: ReportPublicationJob): GenerateReportPayload {
  const payload = JSON.parse(job.payloadJson) as GenerateReportPayload;
  if (payload.requestId !== job.requestId || payload.batchRequestId !== job.batchRequestId || payload.version !== job.version) {
    throw new Error('Snapshot giao dịch xuất phiếu không hợp lệ.');
  }
  return payload;
}

export function assertPublicationJobSize(payloadJson: string, page1Json: string): void {
  const bytes = new TextEncoder().encode(payloadJson).length + new TextEncoder().encode(page1Json).length;
  if (bytes > 700 * 1024) throw new Error('Dữ liệu phiếu quá lớn. Hãy giảm số mẫu trên mỗi phiếu.');
}
