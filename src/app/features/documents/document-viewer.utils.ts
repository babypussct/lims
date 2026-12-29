import {
  DOCUMENTS_ROOT_FOLDER_ID,
  DOCUMENTS_ROOT_FOLDER_NAME,
  DRIVE_FOLDER_MIME_TYPE,
  isPdfDriveItem,
  DocumentBreadcrumb,
  DocumentPreviewKind,
  DriveItem,
  ExcelViewerRow,
  isDriveFolder,
  isValidDriveFolderId,
  isValidDriveItemId
} from './document-viewer.models';

export type PendingDocumentPreviewResolution =
  | { status: 'open'; item: DriveItem }
  | { status: 'missing'; message: string }
  | { status: 'unsupported'; message: string };

export function resolvePendingPdfPreview(
  items: readonly DriveItem[],
  fileId: string
): PendingDocumentPreviewResolution {
  const targetId = String(fileId || '').trim();
  const match = items.find(item => item?.id === targetId);
  if (!match || match.mimeType === DRIVE_FOLDER_MIME_TYPE) {
    return {
      status: 'missing',
      message: 'Không tìm thấy tệp PDF trong thư mục này. Tệp có thể đã bị di chuyển hoặc xóa.'
    };
  }
  if (!isPdfDriveItem(match)) {
    return {
      status: 'unsupported',
      message: 'Tệp đã chọn không phải định dạng PDF để mở xem trước tự động.'
    };
  }
  return { status: 'open', item: match };
}

export function parseDocumentsFolderPath(rawPath: string | null, folderId: string): DocumentBreadcrumb[] | null {
  if (!rawPath) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawPath);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.at(-1)?.id !== folderId) return null;

  const path = [{ id: DOCUMENTS_ROOT_FOLDER_ID, name: DOCUMENTS_ROOT_FOLDER_NAME }];
  const seenIds = new Set([DOCUMENTS_ROOT_FOLDER_ID]);
  for (const folder of parsed) {
    if (typeof folder?.id !== 'string' || typeof folder.name !== 'string') return null;
    const id = folder.id.trim();
    const name = folder.name.trim().slice(0, 120);
    if (!isValidDriveFolderId(id) || !name || seenIds.has(id)) return null;
    path.push({ id, name });
    seenIds.add(id);
  }
  return path;
}

/**
 * Normalizes Vietnamese diacritics and special characters for search and matching.
 */
export function removeDiacritics(str: string): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/**
 * Detects the preview kind for a Google Drive item based on filename and MIME type.
 */
export function detectDocumentKind(item: { name?: string; mimeType?: string } | null | undefined): DocumentPreviewKind {
  if (!item) return 'drive';
  const name = (item.name || '').toLowerCase();
  const mime = (item.mimeType || '').toLowerCase();

  if (name.endsWith('.pdf') || mime === 'application/pdf') {
    return 'pdf';
  }

  if (
    mime === 'application/vnd.google-apps.document' ||
    mime === 'application/vnd.google-apps.presentation'
  ) {
    return 'pdf';
  }

  if (
    /\.(xlsx|xls|xlsm|csv)$/.test(name) ||
    mime === 'application/vnd.google-apps.spreadsheet' ||
    mime.includes('spreadsheet') ||
    mime.includes('excel') ||
    mime === 'text/csv'
  ) {
    return 'excel';
  }

  if (
    mime.startsWith('image/') ||
    /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(name)
  ) {
    return 'image';
  }

  if (mime.startsWith('video/')) {
    return 'video';
  }

  if (mime.startsWith('audio/')) {
    return 'audio';
  }

  if (
    mime.startsWith('text/') ||
    /\.(txt|log|md|json|xml|csv)$/.test(name)
  ) {
    return 'text';
  }

  return 'drive';
}

export interface ExcelLimitsConfig {
  maxColumns?: number;
  maxCells?: number;
  maxRows?: number;
}

export interface ExcelLimitsResult {
  visibleColumns: number[];
  visibleRows: number[];
  rowLimit: number;
  isTruncated: boolean;
}

/**
 * Computes Excel sheet viewport slice and truncation state based on budget constraints.
 */
export function computeExcelLimits(
  unhiddenColumns: number[],
  unhiddenRows: number[],
  config: ExcelLimitsConfig = {}
): ExcelLimitsResult {
  const maxColumns = config.maxColumns ?? 200;
  const maxCells = config.maxCells ?? 500_000;
  const maxRows = config.maxRows ?? 50_000;

  const totalUnhiddenColumns = unhiddenColumns.length;
  const totalUnhiddenRows = unhiddenRows.length;

  const visibleColumns = unhiddenColumns.slice(0, maxColumns);
  const columnCount = Math.max(1, visibleColumns.length);

  const rowLimit = Math.min(maxRows, Math.max(1, Math.floor(maxCells / columnCount)));
  const visibleRows = unhiddenRows.slice(0, rowLimit);

  const isTruncated =
    visibleColumns.length < totalUnhiddenColumns ||
    visibleRows.length < totalUnhiddenRows;

  return {
    visibleColumns,
    visibleRows,
    rowLimit,
    isTruncated,
  };
}

const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Google Workspace files have no bytes of their own and must be exported. */
export function driveExportFormat(item: { mimeType?: string }): { mimeType: string; extension: string } | null {
  switch (item.mimeType) {
    case 'application/vnd.google-apps.spreadsheet':
      return { mimeType: XLSX_MIME_TYPE, extension: '.xlsx' };
    case 'application/vnd.google-apps.document':
    case 'application/vnd.google-apps.presentation':
      return { mimeType: 'application/pdf', extension: '.pdf' };
    default:
      return null;
  }
}

/**
 * Generates an export filename for Drive downloads.
 */
export function getExportFileName(item: { name?: string; mimeType?: string }): string {
  const name = item.name || 'tai-lieu';
  const extension = driveExportFormat(item)?.extension;
  return extension && !name.toLowerCase().endsWith(extension) ? name + extension : name;
}

/** Google's embeddable viewer for a publicly shared file, or null for an unsafe id. */
export function googlePreviewUrl(fileId: string): string | null {
  return isValidDriveItemId(fileId) ? `https://drive.google.com/file/d/${fileId}/preview` : null;
}

/** Kinds LIMS cannot draw (Word, PowerPoint...) or that Google streams better (video). */
export function needsGoogleViewer(kind: DocumentPreviewKind): boolean {
  return kind === 'drive' || kind === 'video';
}

export function documentTypeLabel(item: { name?: string } | null | undefined, kind: DocumentPreviewKind): string {
  const name = (item?.name || '').toLowerCase();
  switch (kind) {
    case 'pdf': return 'PDF';
    case 'excel': return name.endsWith('.csv') ? 'CSV' : 'Excel';
    case 'image': return 'Hình ảnh';
    case 'video': return 'Video';
    case 'audio': return 'Âm thanh';
    case 'text': return 'Văn bản';
    default:
      if (/\.docx?$/.test(name)) return 'Word';
      if (/\.pptx?$/.test(name)) return 'PowerPoint';
      return 'Google Drive';
  }
}

/** Font Awesome classes for a row or card in the document browser. */
export function documentIcon(item: { name?: string; mimeType?: string }): string {
  if (isDriveFolder(item)) return 'fa-folder text-yellow-400';
  const name = (item.name || '').toLowerCase();
  if (name.endsWith('.pdf')) return 'fa-file-pdf text-red-500';
  if (/\.(xlsx|xls|csv)$/.test(name) || item.mimeType === 'application/vnd.google-apps.spreadsheet') {
    return 'fa-file-excel text-emerald-600';
  }
  if (/\.docx?$/.test(name) || item.mimeType === 'application/vnd.google-apps.document') {
    return 'fa-file-word text-blue-500';
  }
  if (/\.(zip|rar|7z)$/.test(name)) return 'fa-file-zipper text-amber-600';
  if (/\.(png|jpe?g|gif)$/.test(name)) return 'fa-file-image text-teal-500';
  return 'fa-file text-slate-400';
}

/** Vietnamese date for lists; `short` leaves out the time. */
export function formatDocumentDate(value?: string, short = false): string {
  if (!value) return '--';
  const day = { day: '2-digit', month: '2-digit', year: 'numeric' } as const;
  return new Date(value).toLocaleDateString('vi-VN', short ? day : { ...day, hour: '2-digit', minute: '2-digit' });
}

/**
 * Formats file size in bytes to a human-readable string.
 */
export function formatDocumentSize(bytes?: string | number, isFolder = false): string {
  if (isFolder) return 'Thư mục';
  if (bytes === undefined || bytes === null || bytes === '') return '--';
  const b = typeof bytes === 'number' ? bytes : parseInt(bytes, 10);
  if (isNaN(b) || !Number.isFinite(b) || b < 0) return '--';
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
  return (b / 1048576).toFixed(1) + ' MB';
}

/**
 * Builds TSV string from an Excel selection rectangle.
 */
export function buildExcelSelectionTSV(
  rowData: ExcelViewerRow[],
  rect: { top: number; bottom: number; left: number; right: number } | null
): string {
  if (!rect || !rowData.length) return '';
  const lines: string[] = [];
  const top = Math.max(0, rect.top);
  const bottom = Math.min(rowData.length - 1, rect.bottom);
  const left = Math.max(0, rect.left);
  const right = Math.max(left, rect.right);

  for (let row = top; row <= bottom; row++) {
    const values: string[] = [];
    for (let col = left; col <= right; col++) {
      values.push(String(rowData[row]?.[`c${col}`] ?? ''));
    }
    lines.push(values.join('\t'));
  }
  return lines.join('\r\n');
}

/**
 * Compares two Excel cell values for sorting (numeric aware, Vietnamese locale fallback).
 */
export function compareExcelValues(left: unknown, right: unknown): number {
  const leftText = String(left ?? '').trim();
  const rightText = String(right ?? '').trim();
  if (!leftText && !rightText) return 0;
  if (!leftText) return 1;
  if (!rightText) return -1;
  const leftNumber = Number(leftText.replace(/\s/g, '').replace(',', '.'));
  const rightNumber = Number(rightText.replace(/\s/g, '').replace(',', '.'));
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return leftNumber - rightNumber;
  }
  return leftText.localeCompare(rightText, 'vi', { numeric: true, sensitivity: 'base' });
}
