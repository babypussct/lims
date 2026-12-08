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

export function isValidDriveFolderId(value: string | null | undefined): boolean {
  const id = String(value || '').trim();
  return /^[a-zA-Z0-9_-]{8,128}$/.test(id);
}
