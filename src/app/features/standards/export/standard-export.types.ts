import {
  ReferenceStandard,
  StandardDeviceCode,
  StandardTagOption,
} from '../../../core/models/standard.model';
import { StockSummaryResult } from '../services/standard-tag.utils';
import { StandardImportField } from '../services/standard-import.utils';

export type StandardExportPresetId =
  | 'full'
  | 'expiry'
  | 'stocktake'
  | 'audit_iso'
  | 'reimport'
  | 'custom';

export type StandardExportDataSource = 'selected' | 'filtered' | 'all';
export type StandardExportReplacementMode = 'flat' | 'flat_with_backups' | 'grouped';
export type StandardExportLayoutMode = 'table' | 'form';
export type StandardExportExpiryFilter =
  | 'all'
  | 'has_expiry'
  | 'expired'
  | 'expiring_30'
  | 'expiring_90'
  | 'expired_or_30';

export type StandardExportSortField =
  | 'none'
  | 'fefo'
  | 'name'
  | 'internal_id'
  | 'expiry_date'
  | 'received_date'
  | 'current_amount'
  | 'location'
  | 'storage_condition'
  | 'manufacturer';

export interface StandardExportSortRule {
  field: StandardExportSortField;
  direction: 'asc' | 'desc';
}

export type StandardExportColumnGroup =
  | 'identity'
  | 'product'
  | 'stock'
  | 'dates'
  | 'method'
  | 'audit_check'
  | 'blank';

export type StandardExportCellType =
  | 'text'
  | 'number'
  | 'percent'
  | 'date'
  | 'link'
  | 'formula'
  | 'blank';

export interface StandardExportFilters {
  excludeDepleted: boolean;
  excludeReleased: boolean;
  expiryFilter: StandardExportExpiryFilter;
  missingCoaOnly: boolean;
  lowStockOnly: boolean;
}

export interface StandardExportColumnConfig {
  key: string;
  enabled: boolean;
  customHeader?: string;
}

export interface StandardExportBlankColumn {
  key: string;
  header: string;
  width?: number;
}

export interface StandardExportConfig {
  schemaVersion: 1;
  presetId: StandardExportPresetId;
  dataSource: StandardExportDataSource;
  filters: StandardExportFilters;
  replacementMode: StandardExportReplacementMode;
  sortPrimary: StandardExportSortRule;
  sortSecondary: StandardExportSortRule;
  columns: StandardExportColumnConfig[];
  blankColumns: StandardExportBlankColumn[];
  layoutMode: StandardExportLayoutMode;
  formTitle: string;
  formCode: string;
  includeSignatureBlock: boolean;
  includeSummarySheet: boolean;
  freezeHeader: boolean;
  autoFilter: boolean;
  landscapeA4Fit: boolean;
  repeatHeaderOnPrint: boolean;
  lockHeadersForReimport: boolean;
}

export interface StandardExportCellData {
  type: StandardExportCellType;
  value: string | number | Date | null;
  displayText: string;
  linkUrl?: string;
  formulaKind?: 'days_left' | 'stocktake_diff';
  numFmt?: string;
  validationList?: readonly string[];
}

export interface StandardExportColumnContext {
  allStandards: readonly ReferenceStandard[];
  resolveTag: (key: string) => StandardTagOption;
  deriveDeviceCodes: (keys: string[] | undefined) => StandardDeviceCode[];
  appOrigin: string;
  today: Date;
  auditMode: boolean;
  reimportMode: boolean;
  backupLabelsByStandardId: ReadonlyMap<string, string>;
}

export interface StandardExportColumnDef {
  key: string;
  group: StandardExportColumnGroup;
  defaultHeader: string;
  width: number;
  align: 'left' | 'center' | 'right';
  auditSafe: boolean;
  importField?: StandardImportField;
  /** True when the column only makes sense inside grouped replacement rows. */
  groupedOnly?: boolean;
  resolveCell: (
    item: ReferenceStandard,
    meta: { stt: number | ''; rowKindLabel: string },
    ctx: StandardExportColumnContext
  ) => StandardExportCellData;
}

export interface ResolvedExportColumn {
  key: string;
  group: StandardExportColumnGroup;
  header: string;
  defaultHeader: string;
  width: number;
  align: 'left' | 'center' | 'right';
  auditSafe: boolean;
  importField?: StandardImportField;
  headerLocked: boolean;
  isBlank: boolean;
  resolveCell: StandardExportColumnDef['resolveCell'];
}

export type StandardExportRowKind = 'primary' | 'replacement' | 'depleted';

export interface StandardExportRow {
  kind: StandardExportRowKind;
  standard: ReferenceStandard;
  stt: number | '';
  groupIndex: number;
  isGroupStart: boolean;
  expiryCategory: 'expired' | 'soon' | 'm3' | null;
  cells: Record<string, StandardExportCellData>;
}

export interface StandardExportSummaryMetrics {
  sourceCount: number;
  exportedPrimaryCount: number;
  exportedTotalRows: number;
  groupsWithReplacements: number;
  expiredCount: number;
  expiringSoon30Count: number;
  expiring31To90Count: number;
  expiring3MonthsCalendarCount: number;
  lowStockCount: number;
  depletedCount: number;
  unknownStockCount: number;
  missingExpiryCount: number;
  missingCoaCount: number;
  stockByUnit: StockSummaryResult;
}

export interface StandardExportPreflight {
  sourceCount: number;
  primaryRowCount: number;
  totalRowCount: number;
  enabledColumnCount: number;
  sheetCount: number;
  missingExpiryCount: number;
  missingCoaCount: number;
  missingInternalIdCount: number;
  incompatibleUnitCount: number;
  lowStockCount: number;
  expiredCount: number;
  warnings: string[];
}

export interface StandardExportPreparedWorkbook {
  config: StandardExportConfig;
  columns: ResolvedExportColumn[];
  rows: StandardExportRow[];
  summary: StandardExportSummaryMetrics;
  preflight: StandardExportPreflight;
  sheetTitle: string;
  fileNamePrefix: string;
  exportedBy: string;
  exportedAt: Date;
  filterDescription: string;
  auditMode: boolean;
}

export interface StandardExportPresetMeta {
  id: Exclude<StandardExportPresetId, 'custom'>;
  name: string;
  shortDesc: string;
  icon: string;
  accentClass: string;
}

export interface SavedUserExportPreset {
  id: string;
  name: string;
  updatedAt: number;
  config: StandardExportConfig;
}
