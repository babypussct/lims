import { getSafeGoogleUrl } from '../../shared/utils/report-url';

export interface ReportResult {
  success: boolean;
  requestId?: string;
  docId: string;
  pdfId: string;
  docsUrl: string;
  pdfUrl: string;
  pdfViewUrl: string;
  fileName: string;
  createdAt: string;
  error?: string;
}

/** Reject malformed or mismatched responses before saving any publication. */
export function validateReportResult(parsed: unknown, requestId: string): ReportResult {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Phản hồi GAS không đúng cấu trúc dữ liệu.');
  }
  const result = parsed as Record<string, unknown>;
  if (typeof result['success'] !== 'boolean') {
    throw new Error('Phản hồi GAS thiếu trạng thái success.');
  }
  if (result['requestId'] !== requestId) {
    throw new Error('Mã yêu cầu trong phản hồi GAS không khớp yêu cầu xuất phiếu.');
  }
  if (!result['success']) {
    throw new Error(typeof result['error'] === 'string' && result['error'].trim()
      ? result['error'] : 'GAS báo tạo PDF thất bại.');
  }
  const docId = result['docId'];
  const pdfId = result['pdfId'];
  if (typeof docId !== 'string' || typeof pdfId !== 'string'
    || !/^[A-Za-z0-9_-]{10,}$/.test(docId) || !/^[A-Za-z0-9_-]{10,}$/.test(pdfId)
    || docId === pdfId) {
    throw new Error('Phản hồi GAS thiếu hoặc sai mã tệp Docs/PDF.');
  }
  const expectedPdf = `https://drive.google.com/file/d/${pdfId}/view`;
  const expectedDoc = `https://docs.google.com/document/d/${docId}/preview`;
  const docsUrl = getSafeGoogleUrl(typeof result['docsUrl'] === 'string' ? result['docsUrl'] : '', 'doc');
  const links = [result['pdfUrl'], result['pdfViewUrl']].filter(value => value !== undefined && value !== null && value !== '');
  if (docsUrl !== expectedDoc || !links.length
    || links.some(value => typeof value !== 'string' || getSafeGoogleUrl(value, 'pdf') !== expectedPdf)) {
    throw new Error('Liên kết tệp trong phản hồi GAS không khớp mã Docs/PDF.');
  }
  const fileName = result['fileName'];
  const createdAt = result['createdAt'];
  if (typeof fileName !== 'string' || !fileName.trim()
    || typeof createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(createdAt)
    || !Number.isFinite(Date.parse(createdAt))) {
    throw new Error('Phản hồi GAS thiếu tên tệp hoặc thời điểm tạo hợp lệ.');
  }
  return {
    success: true, requestId, docId, pdfId, docsUrl,
    pdfUrl: expectedPdf, pdfViewUrl: expectedPdf, fileName, createdAt,
  };
}
