import {
  buildAllColumnEntriesForConfig,
  isBlankExportColumnKey,
  STANDARD_EXPORT_COLUMN_MAP,
} from './standard-export.columns';
import {
  SavedUserExportPreset,
  StandardExportBlankColumn,
  StandardExportColumnConfig,
  StandardExportConfig,
  StandardExportPresetId,
  StandardExportPresetMeta,
} from './standard-export.types';

export const STANDARD_EXPORT_PREFS_PREFIX = 'lims_std_export_prefs_v1:';
export const MAX_SAVED_EXPORT_PRESETS = 15;

export interface StoredStandardExportPrefs {
  lastConfig: StandardExportConfig | null;
  presets: SavedUserExportPreset[];
}

export const MAX_CUSTOM_BLANK_COLUMNS = 5;

export const EXPORT_PRESET_CATALOG: readonly StandardExportPresetMeta[] = [
  {
    id: 'full',
    name: 'Danh sách đầy đủ',
    shortDesc: '1 lọ 1 dòng, đầy đủ cột có dấu, AutoFilter, kèm lô dự phòng',
    icon: 'fa-solid fa-table',
    accentClass: 'fuchsia',
  },
  {
    id: 'expiry',
    name: 'Hạn dùng & Dự trù',
    shortDesc: 'Sắp xếp FEFO, công thức sống đếm ngày & cột lô dự phòng',
    icon: 'fa-solid fa-calendar-xmark',
    accentClass: 'rose',
  },
  {
    id: 'stocktake',
    name: 'Phiếu kiểm kê kho',
    shortDesc: 'Biểu mẫu A4 ngang, ô Thực tế/Chênh lệch, khung chữ ký',
    icon: 'fa-solid fa-clipboard-check',
    accentClass: 'indigo',
  },
  {
    id: 'audit_iso',
    name: 'Hồ sơ ISO 17025',
    shortDesc: 'Chuẩn bị thanh tra: mã, lô, VLAT, CoA và liên kết LIMS',
    icon: 'fa-solid fa-award',
    accentClass: 'emerald',
  },
  {
    id: 'reimport',
    name: 'Xuất để sửa & nhập lại',
    shortDesc: '1 sheet phẳng, khóa tiêu đề khớp bộ nhập LIMS (0 lỗi round-trip)',
    icon: 'fa-solid fa-file-import',
    accentClass: 'amber',
  },
];

const FULL_DEFAULT_KEYS = [
  'stt',
  'row_kind',
  'internal_id',
  'name',
  'sop_methods',
  'devices',
  'source_labs',
  'source_decisions',
  'chemical_name',
  'cas_number',
  'product_code',
  'lot_number',
  'purity',
  'manufacturer',
  'pack_size',
  'initial_amount',
  'current_amount',
  'unit',
  'received_date',
  'expiry_date',
  'date_opened',
  'location',
  'storage_condition',
  'stock_status',
  'backup_lots',
  'certificate_ref',
  'contract_ref',
];

const EXPIRY_DEFAULT_KEYS = [
  'stt',
  'row_kind',
  'internal_id',
  'name',
  'sop_methods',
  'devices',
  'source_labs',
  'source_decisions',
  'lot_number',
  'manufacturer',
  'product_code',
  'current_amount',
  'unit',
  'expiry_date',
  'days_left',
  'expiry_status',
  'backup_lots',
  'location',
  'storage_condition',
];

const STOCKTAKE_DEFAULT_KEYS = [
  'stt',
  'internal_id',
  'name',
  'lot_number',
  'location',
  'storage_condition',
  'current_holder',
  'current_amount',
  'unit',
  'expiry_date',
  'stocktake_actual',
  'stocktake_diff',
  'stocktake_conclusion',
];

const AUDIT_ISO_DEFAULT_KEYS = [
  'stt',
  'internal_id',
  'name',
  'cas_number',
  'manufacturer',
  'product_code',
  'lot_number',
  'purity',
  'expiry_date',
  'storage_condition',
  'sop_methods',
  'devices',
  'source_decisions',
  'certificate_ref',
  'lims_link',
];

const AUDIT_MODE_WHITELIST_KEYS = [
  'stt',
  'internal_id',
  'name',
  'manufacturer',
  'product_code',
  'lot_number',
  'cas_number',
  'initial_amount',
  'unit',
  'expiry_date',
  'days_left',
  'expiry_status',
  'storage_condition',
  'certificate_ref',
];

const REIMPORT_DEFAULT_KEYS = [
  'internal_id',
  'name',
  'chemical_name',
  'cas_number',
  'product_code',
  'lot_number',
  'purity',
  'manufacturer',
  'pack_size',
  'initial_amount',
  'current_amount',
  'location',
  'storage_condition',
  'received_date',
  'expiry_date',
  'contract_ref',
];

function buildColumnsFromEnabledKeys(
  enabledKeys: readonly string[],
  blankColumns: readonly StandardExportBlankColumn[] = []
): StandardExportColumnConfig[] {
  const orderedEnabled: StandardExportColumnConfig[] = enabledKeys.map(key => ({
    key,
    enabled: true,
  }));
  return buildAllColumnEntriesForConfig(orderedEnabled, blankColumns);
}

function baseConfig(): StandardExportConfig {
  return {
    schemaVersion: 1,
    presetId: 'full',
    dataSource: 'filtered',
    filters: {
      excludeDepleted: false,
      excludeReleased: true,
      expiryFilter: 'all',
      missingCoaOnly: false,
      lowStockOnly: false,
    },
    replacementMode: 'flat_with_backups',
    sortPrimary: { field: 'none', direction: 'asc' },
    sortSecondary: { field: 'none', direction: 'asc' },
    columns: buildColumnsFromEnabledKeys(FULL_DEFAULT_KEYS),
    blankColumns: [],
    layoutMode: 'table',
    formTitle: 'DANH MỤC CHẤT CHUẨN ĐỐI CHIẾU',
    formCode: 'DM-QC-CC',
    includeSignatureBlock: false,
    includeSummarySheet: true,
    freezeHeader: true,
    autoFilter: true,
    landscapeA4Fit: true,
    repeatHeaderOnPrint: true,
    lockHeadersForReimport: false,
  };
}

export function createPresetConfig(
  presetId: Exclude<StandardExportPresetId, 'custom'>,
  options: { hasSelection?: boolean; auditMode?: boolean } = {}
): StandardExportConfig {
  const config = baseConfig();
  config.presetId = presetId;
  config.dataSource = options.hasSelection ? 'selected' : 'filtered';

  switch (presetId) {
    case 'full':
      config.columns = buildColumnsFromEnabledKeys(FULL_DEFAULT_KEYS);
      break;

    case 'expiry':
      config.filters.excludeDepleted = true;
      config.filters.expiryFilter = 'has_expiry';
      config.replacementMode = 'flat_with_backups';
      config.sortPrimary = { field: 'fefo', direction: 'asc' };
      config.sortSecondary = { field: 'name', direction: 'asc' };
      config.columns = buildColumnsFromEnabledKeys(EXPIRY_DEFAULT_KEYS);
      break;

    case 'stocktake': {
      const blanks: StandardExportBlankColumn[] = [{ key: 'blank_1', header: 'Ghi chú', width: 22 }];
      config.filters.excludeDepleted = true;
      config.replacementMode = 'flat';
      config.sortPrimary = { field: 'location', direction: 'asc' };
      config.sortSecondary = { field: 'internal_id', direction: 'asc' };
      config.blankColumns = blanks;
      config.columns = buildColumnsFromEnabledKeys([...STOCKTAKE_DEFAULT_KEYS, 'blank_1'], blanks);
      config.layoutMode = 'form';
      config.formTitle = 'PHIẾU KIỂM KÊ CHẤT CHUẨN ĐỐI CHIẾU';
      config.formCode = 'BM-QC-KKC';
      config.includeSignatureBlock = true;
      config.includeSummarySheet = true;
      break;
    }

    case 'audit_iso':
      config.filters.excludeDepleted = true;
      config.replacementMode = 'flat';
      config.sortPrimary = { field: 'internal_id', direction: 'asc' };
      config.sortSecondary = { field: 'name', direction: 'asc' };
      config.columns = buildColumnsFromEnabledKeys(AUDIT_ISO_DEFAULT_KEYS);
      config.layoutMode = 'form';
      config.formTitle = 'DANH MỤC CHẤT CHUẨN ĐỐI CHIẾU (ISO 17025)';
      config.formCode = 'DM-ISO17025';
      config.includeSignatureBlock = true;
      config.includeSummarySheet = true;
      break;

    case 'reimport':
      config.filters.excludeDepleted = false;
      config.filters.excludeReleased = true;
      config.replacementMode = 'flat';
      config.sortPrimary = { field: 'internal_id', direction: 'asc' };
      config.sortSecondary = { field: 'name', direction: 'asc' };
      config.columns = buildColumnsFromEnabledKeys(REIMPORT_DEFAULT_KEYS);
      config.layoutMode = 'table';
      config.includeSignatureBlock = false;
      config.includeSummarySheet = false;
      config.lockHeadersForReimport = true;
      break;
  }

  return normalizeExportConfig(config, options);
}

export function normalizeExportConfig(
  raw: Partial<StandardExportConfig> | null | undefined,
  options: { hasSelection?: boolean; auditMode?: boolean } = {}
): StandardExportConfig {
  const auditMode = options.auditMode === true;
  const fallback = baseConfig();
  const rawPreset = raw?.presetId;
  let presetId: StandardExportPresetId =
    rawPreset && ['full', 'expiry', 'stocktake', 'audit_iso', 'reimport', 'custom'].includes(rawPreset)
      ? rawPreset
      : 'full';

  if (auditMode && presetId === 'reimport') {
    presetId = 'audit_iso';
  }

  let dataSource = raw?.dataSource === 'selected' || raw?.dataSource === 'filtered' || raw?.dataSource === 'all'
    ? raw.dataSource
    : fallback.dataSource;
  if (dataSource === 'selected' && !options.hasSelection) {
    dataSource = 'filtered';
  }
  if (auditMode && dataSource === 'all') {
    dataSource = 'filtered';
  }

  const blankColumns: StandardExportBlankColumn[] = [];
  const seenBlankKeys = new Set<string>();
  for (const item of raw?.blankColumns || []) {
    if (!item || typeof item.key !== 'string' || !isBlankExportColumnKey(item.key)) continue;
    if (seenBlankKeys.has(item.key)) continue;
    seenBlankKeys.add(item.key);
    blankColumns.push({
      key: item.key,
      header: typeof item.header === 'string' && item.header.trim() ? item.header.trim() : 'Ghi chú',
      width: typeof item.width === 'number' && Number.isFinite(item.width) ? Math.min(60, Math.max(8, item.width)) : 22,
    });
    if (blankColumns.length >= MAX_CUSTOM_BLANK_COLUMNS) break;
  }

  const validRawCols = Array.isArray(raw?.columns)
    ? raw.columns.filter(
        (col): col is StandardExportColumnConfig =>
          Boolean(col) &&
          typeof col.key === 'string' &&
          (STANDARD_EXPORT_COLUMN_MAP.has(col.key) || seenBlankKeys.has(col.key))
      )
    : fallback.columns;

  let columns = buildAllColumnEntriesForConfig(validRawCols, blankColumns);

  const filters = {
    excludeDepleted: Boolean(raw?.filters?.excludeDepleted),
    excludeReleased: raw?.filters?.excludeReleased !== false,
    expiryFilter: raw?.filters?.expiryFilter || 'all',
    missingCoaOnly: auditMode ? false : Boolean(raw?.filters?.missingCoaOnly),
    lowStockOnly: auditMode ? false : Boolean(raw?.filters?.lowStockOnly),
  };

  let replacementMode = raw?.replacementMode || fallback.replacementMode;
  let layoutMode = raw?.layoutMode || fallback.layoutMode;
  let includeSignatureBlock = Boolean(raw?.includeSignatureBlock);
  let includeSummarySheet = raw?.includeSummarySheet !== false;
  let lockHeadersForReimport = Boolean(raw?.lockHeadersForReimport);

  if (presetId === 'reimport') {
    replacementMode = 'flat';
    layoutMode = 'table';
    includeSignatureBlock = false;
    includeSummarySheet = false;
    filters.excludeReleased = true;
    lockHeadersForReimport = true;
    const enabledByKey = new Map(columns.map(col => [col.key, col.enabled]));
    const reimportOrder = REIMPORT_DEFAULT_KEYS.map(key => ({
      key,
      // Mandatory import columns must stay enabled for valid round-trip import.
      enabled: key === 'internal_id' || key === 'name' || key === 'initial_amount'
        ? true
        : (enabledByKey.get(key) ?? true),
    }));
    columns = buildAllColumnEntriesForConfig(reimportOrder, []);
  }

  if (auditMode) {
    replacementMode = 'flat';
    const auditWhitelist = new Set(AUDIT_MODE_WHITELIST_KEYS);
    columns = columns.map(col => {
      const def = STANDARD_EXPORT_COLUMN_MAP.get(col.key);
      if (def && !def.auditSafe) {
        return { ...col, enabled: false };
      }
      if (def && !auditWhitelist.has(col.key) && !isBlankExportColumnKey(col.key)) {
        return { ...col, enabled: false };
      }
      return col;
    });
  }

  return {
    schemaVersion: 1,
    presetId,
    dataSource,
    filters,
    replacementMode,
    sortPrimary: raw?.sortPrimary?.field ? { ...raw.sortPrimary } : { ...fallback.sortPrimary },
    sortSecondary: raw?.sortSecondary?.field ? { ...raw.sortSecondary } : { ...fallback.sortSecondary },
    columns,
    blankColumns,
    layoutMode,
    formTitle: typeof raw?.formTitle === 'string' && raw.formTitle.trim() ? raw.formTitle.trim() : fallback.formTitle,
    formCode: typeof raw?.formCode === 'string' ? raw.formCode.trim() : fallback.formCode,
    includeSignatureBlock,
    includeSummarySheet,
    freezeHeader: raw?.freezeHeader !== false,
    autoFilter: raw?.autoFilter !== false,
    landscapeA4Fit: raw?.landscapeA4Fit !== false,
    repeatHeaderOnPrint: raw?.repeatHeaderOnPrint !== false,
    lockHeadersForReimport,
  };
}

export function allocateNextBlankColumnKey(existing: readonly StandardExportBlankColumn[]): string | null {
  if (existing.length >= MAX_CUSTOM_BLANK_COLUMNS) return null;
  const used = new Set(existing.map(b => b.key));
  for (let i = 1; i <= MAX_CUSTOM_BLANK_COLUMNS; i++) {
    const candidate = `blank_${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return null;
}

export function parseStoredExportPrefs(raw: string | null): StoredStandardExportPrefs {
  if (!raw) return { lastConfig: null, presets: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<StoredStandardExportPrefs>;
    const lastConfig = parsed.lastConfig && typeof parsed.lastConfig === 'object'
      ? normalizeExportConfig(parsed.lastConfig, { hasSelection: true })
      : null;

    const presets: SavedUserExportPreset[] = Array.isArray(parsed.presets)
      ? parsed.presets
          .filter(
            (item): item is SavedUserExportPreset =>
              Boolean(item) &&
              typeof item.id === 'string' &&
              typeof item.name === 'string' &&
              item.name.trim().length > 0 &&
              Boolean(item.config)
          )
          .slice(0, MAX_SAVED_EXPORT_PRESETS)
          .map(item => ({
            id: item.id,
            name: item.name.trim(),
            updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
            config: normalizeExportConfig(item.config, { hasSelection: true }),
          }))
      : [];

    return { lastConfig, presets };
  } catch {
    return { lastConfig: null, presets: [] };
  }
}
