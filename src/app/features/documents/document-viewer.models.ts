export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  webContentLink?: string;
  iconLink?: string;
  modifiedTime?: string;
  size?: string;
  thumbnailLink?: string;
}

export type DocumentPreviewKind =
  | 'pdf'
  | 'excel'
  | 'image'
  | 'video'
  | 'audio'
  | 'text'
  | 'drive';

export interface ExcelViewerRow {
  __rowNumber: number;
  [key: string]: string | number;
}

export interface DocumentBreadcrumb {
  id: string;
  name: string;
}

export const DOCUMENTS_ROOT_FOLDER_ID = '19N6TRGCUuWX9N7ZaB1H5P3hygeeCUJUN';
export const DOCUMENTS_ROOT_FOLDER_NAME = 'Phiếu giao nhận mẫu';
export const DRIVE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';

export function isValidDriveItemId(value: string | null | undefined): boolean {
  const id = String(value || '').trim();
  return /^[a-zA-Z0-9_-]{8,128}$/.test(id);
}

export function isValidDriveFolderId(value: string | null | undefined): boolean {
  return isValidDriveItemId(value);
}

export function isPdfDriveItem(item: { name?: string; mimeType?: string } | null | undefined): boolean {
  if (!item) return false;
  const mime = (item.mimeType || '').trim().toLowerCase();
  if (mime === DRIVE_FOLDER_MIME_TYPE) return false;
  const name = (item.name || '').trim().toLowerCase();
  return mime === 'application/pdf' || name.endsWith('.pdf');
}
