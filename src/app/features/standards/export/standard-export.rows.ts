import {
  ReferenceStandard,
  StandardDeviceCode,
  StandardTagOption,
} from '../../../core/models/standard.model';
import { calendarDaysLeft } from '../../../shared/utils/excel-export';
import { parseStandardQuantity } from '../../../shared/utils/standard-amount';
import {
  compareStandardsByFefo,
  isFefoCandidate,
  normalizeStandardName,
  parseStandardDate,
  sortStandardsByFefo,
} from '../../../shared/utils/standard-fefo';
import {
  assessInternalId,
  isCurrentStandardLifecycle,
  isStandardVisibleInCatalogue,
} from '../../../shared/utils/standard-internal-id';
import { formatNum } from '../../../shared/utils/utils';
import { parseStandardAmount, readStandardText, standardStockPercentage } from '../standard-detail.utils';
import { summarizeStockByUnit } from '../services/standard-tag.utils';
import {
  getStandardExpiryCategory,
  resolveExportColumns,
} from './standard-export.columns';
import { EXPORT_PRESET_CATALOG, normalizeExportConfig } from './standard-export.config';
import {
  StandardExportCellData,
  StandardExportColumnContext,
  StandardExportConfig,
  StandardExportPreflight,
  StandardExportPreparedWorkbook,
  StandardExportRow,
  StandardExportSortField,
  StandardExportSortRule,
  StandardExportSummaryMetrics,
} from './standard-export.types';

export interface BuildStandardExportWorkbookInput {
  config: StandardExportConfig;
  selectedItems: readonly ReferenceStandard[];
  filteredItems: readonly ReferenceStandard[];
  allStandards: readonly ReferenceStandard[];
  resolveTag: (key: string) => StandardTagOption;
  deriveDeviceCodes: (keys: string[] | undefined) => StandardDeviceCode[];
  appOrigin?: string;
  exportedBy?: string;
  filterDescription?: string;
  auditMode?: boolean;
  today?: Date;
}

function isStandardDepleted(std: ReferenceStandard): boolean {
  const amount = parseStandardAmount(std.current_amount);
  return std.status === 'DEPLETED' || amount === 0;
}

export function applyExportQuickFilters(
  items: readonly ReferenceStandard[],
  config: StandardExportConfig,
  today: Date
): ReferenceStandard[] {
  const { filters } = config;
  return items.filter(std => {
    if (!isStandardVisibleInCatalogue(std)) return false;
    if (filters.excludeReleased && !isCurrentStandardLifecycle(std)) return false;
    if (filters.excludeDepleted && isStandardDepleted(std)) return false;

    if (filters.missingCoaOnly && readStandardText(std.certificate_ref)) return false;
    if (filters.lowStockOnly) {
      const pct = standardStockPercentage(std);
      if (pct === null || pct > 20) return false;
    }

    if (filters.expiryFilter !== 'all') {
      const daysLeft = calendarDaysLeft(std.expiry_date, today);
      if (daysLeft === null) return false;
      if (filters.expiryFilter === 'expired' && daysLeft >= 0) return false;
      if (filters.expiryFilter === 'expiring_30' && (daysLeft < 0 || daysLeft > 30)) return false;
      if (filters.expiryFilter === 'expiring_90' && (daysLeft < 0 || daysLeft > 90)) return false;
      if (filters.expiryFilter === 'expired_or_30' && daysLeft > 30) return false;
    }

    return true;
  });
}

function compareNullableText(a: string | undefined, b: string | undefined): number {
  const left = (a || '').trim();
  const right = (b || '').trim();
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' });
}

function compareNullableDate(a: string | undefined, b: string | undefined, direction: 'asc' | 'desc'): number {
  const left = parseStandardDate(a);
  const right = parseStandardDate(b);
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return direction === 'asc' ? left - right : right - left;
}

function compareSingleField(
  a: ReferenceStandard,
  b: ReferenceStandard,
  rule: StandardExportSortRule,
  today: Date
): number {
  if (rule.field === 'none') return 0;
  const dir = rule.direction === 'desc' ? -1 : 1;

  switch (rule.field as Exclude<StandardExportSortField, 'none'>) {
    case 'fefo':
      return compareStandardsByFefo(a, b, today) * dir;
    case 'name':
      return compareNullableText(a.name, b.name) * dir;
    case 'internal_id':
      return compareNullableText(a.internal_id, b.internal_id) * dir;
    case 'expiry_date':
      return compareNullableDate(a.expiry_date, b.expiry_date, rule.direction);
    case 'received_date':
      return compareNullableDate(a.received_date, b.received_date, rule.direction);
    case 'current_amount': {
      const la = parseStandardAmount(a.current_amount);
      const lb = parseStandardAmount(b.current_amount);
      const va = la !== null && la >= 0 ? la : null;
      const vb = lb !== null && lb >= 0 ? lb : null;
      if (va === null) return vb === null ? 0 : 1;
      if (vb === null) return -1;
      return (va - vb) * dir;
    }
    case 'location':
      return compareNullableText(a.location, b.location) * dir;
    case 'storage_condition':
      return compareNullableText(a.storage_condition, b.storage_condition) * dir;
    case 'manufacturer':
      return compareNullableText(a.manufacturer, b.manufacturer) * dir;
  }
}

export function sortStandardsForExport(
  items: readonly ReferenceStandard[],
  config: StandardExportConfig,
  today: Date
): ReferenceStandard[] {
  if (config.sortPrimary.field === 'none' && config.sortSecondary.field === 'none') {
    return [...items];
  }
  return [...items].sort((a, b) => {
    const first = compareSingleField(a, b, config.sortPrimary, today);
    if (first !== 0) return first;
    const second = compareSingleField(a, b, config.sortSecondary, today);
    if (second !== 0) return second;
    return compareNullableText(a.internal_id || a.id, b.internal_id || b.id);
  });
}

function formatBackupLotBrief(std: ReferenceStandard): string {
  const code = std.internal_id || std.lot_number || 'Lô dự phòng';
  const details: string[] = [];
  if (std.lot_number && std.internal_id) details.push(`Lô ${std.lot_number}`);
  if (std.expiry_date) {
    const ts = parseStandardDate(std.expiry_date);
    if (ts !== null) {
      const d = new Date(ts);
      details.push(`HSD ${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`);
    }
  }
  const amount = parseStandardAmount(std.current_amount);
  if (amount !== null && amount >= 0) {
    details.push(`${formatNum(amount, Number.isInteger(amount) ? 0 : 2)} ${readStandardText(std.unit)}`.trim());
  }
  return details.length ? `${code} (${details.join(' · ')})` : code;
}

/**
 * Precomputes FEFO-ordered available backup lots once for all items to avoid O(N^2) work per cell.
 */
export function buildBackupLotsSummaryMap(
  items: readonly ReferenceStandard[],
  allStandards: readonly ReferenceStandard[],
  today: Date
): Map<string, string> {
  const byName = new Map<string, ReferenceStandard[]>();
  for (const std of allStandards) {
    if (!isCurrentStandardLifecycle(std)) continue;
    const key = normalizeStandardName(std.name);
    if (!key) continue;
    const list = byName.get(key);
    if (list) list.push(std);
    else byName.set(key, [std]);
  }
  for (const [key, group] of byName.entries()) {
    byName.set(key, sortStandardsByFefo(group, today));
  }

  const result = new Map<string, string>();
  for (const item of items) {
    const key = normalizeStandardName(item.name);
    if (!key) continue;
    const backups = (byName.get(key) || []).filter(
      candidate => candidate.id !== item.id && isFefoCandidate(candidate, today)
    );
    if (backups.length === 0) continue;
    const top = backups.slice(0, 2).map(formatBackupLotBrief).join('; ');
    const suffix = backups.length > 2 ? `; +${backups.length - 2} lô khác` : '';
    result.set(item.id, top + suffix);
  }
  return result;
}

interface GroupedStandards {
  primary: ReferenceStandard;
  replacements: ReferenceStandard[];
}

/**
 * Deduplicates same-name standards present in the export set so 3 matching lots
 * produce 1 group (1 primary + 2 replacements) instead of 3x3 duplicated rows.
 */
export function buildDeduplicatedGroups(
  sortedExportItems: readonly ReferenceStandard[],
  allStandards: readonly ReferenceStandard[],
  today: Date
): GroupedStandards[] {
  const allByName = new Map<string, ReferenceStandard[]>();
  for (const std of allStandards) {
    if (!isCurrentStandardLifecycle(std)) continue;
    const key = normalizeStandardName(std.name);
    if (!key) continue;
    const list = allByName.get(key);
    if (list) list.push(std);
    else allByName.set(key, [std]);
  }

  const orderedBuckets: { key: string; items: ReferenceStandard[] }[] = [];
  const bucketByKey = new Map<string, ReferenceStandard[]>();

  sortedExportItems.forEach((item, index) => {
    const nameKey = normalizeStandardName(item.name) || `__unnamed_${item.id || index}`;
    const existing = bucketByKey.get(nameKey);
    if (existing) {
      existing.push(item);
    } else {
      const list = [item];
      bucketByKey.set(nameKey, list);
      orderedBuckets.push({ key: nameKey, items: list });
    }
  });

  return orderedBuckets.map(bucket => {
    const primarySorted = sortStandardsByFefo(bucket.items, today);
    const primary = primarySorted[0];
    const inGroupIds = new Set<string>([primary.id]);
    const replacementsPool: ReferenceStandard[] = [];

    for (const item of primarySorted.slice(1)) {
      if (!inGroupIds.has(item.id)) {
        inGroupIds.add(item.id);
        replacementsPool.push(item);
      }
    }

    const catalogSiblings = getSameNameOperationalSiblings(bucket.key, allByName);
    for (const sibling of catalogSiblings) {
      if (!inGroupIds.has(sibling.id)) {
        inGroupIds.add(sibling.id);
        replacementsPool.push(sibling);
      }
    }

    replacementsPool.sort((a, b) => {
      const aDepleted = isStandardDepleted(a) ? 1 : 0;
      const bDepleted = isStandardDepleted(b) ? 1 : 0;
      if (aDepleted !== bDepleted) return aDepleted - bDepleted;
      return compareStandardsByFefo(a, b, today);
    });

    return { primary, replacements: replacementsPool };
  });
}

function getSameNameOperationalSiblings(
  nameKey: string,
  allByName: ReadonlyMap<string, ReferenceStandard[]>
): ReferenceStandard[] {
  return allByName.get(nameKey) || [];
}

export function computeExportSummaryMetrics(
  sourceCount: number,
  exportedItems: readonly ReferenceStandard[],
  groupsWithReplacements: number,
  totalRows: number,
  today: Date
): StandardExportSummaryMetrics {
  let expiredCount = 0;
  let expiringSoon30Count = 0;
  let expiring31To90Count = 0;
  let expiring3MonthsCalendarCount = 0;
  let lowStockCount = 0;
  let depletedCount = 0;
  let unknownStockCount = 0;
  let missingExpiryCount = 0;
  let missingCoaCount = 0;

  const todayMs = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const threeMonthsEnd = new Date(today.getFullYear(), today.getMonth() + 4, 1).getTime();

  for (const item of exportedItems) {
    const amount = parseStandardAmount(item.current_amount);
    if (amount === null || amount < 0) unknownStockCount++;
    if (isStandardDepleted(item)) depletedCount++;
    const stockPct = standardStockPercentage(item);
    if (stockPct !== null && stockPct <= 20) lowStockCount++;
    if (!readStandardText(item.certificate_ref)) missingCoaCount++;

    const daysLeft = calendarDaysLeft(item.expiry_date, today);
    if (daysLeft === null) {
      missingExpiryCount++;
      continue;
    }

    if (daysLeft < 0) {
      expiredCount++;
    } else if (daysLeft <= 30) {
      expiringSoon30Count++;
    } else if (daysLeft <= 90) {
      expiring31To90Count++;
    }

    const expTs = parseStandardDate(item.expiry_date);
    if (expTs !== null && expTs >= todayMs && expTs < threeMonthsEnd) {
      expiring3MonthsCalendarCount++;
    }
  }

  return {
    sourceCount,
    exportedPrimaryCount: exportedItems.length,
    exportedTotalRows: totalRows,
    groupsWithReplacements,
    expiredCount,
    expiringSoon30Count,
    expiring31To90Count,
    expiring3MonthsCalendarCount,
    lowStockCount,
    depletedCount,
    unknownStockCount,
    missingExpiryCount,
    missingCoaCount,
    stockByUnit: summarizeStockByUnit(exportedItems),
  };
}

function buildPreflightReport(
  config: StandardExportConfig,
  exportedItems: readonly ReferenceStandard[],
  summary: StandardExportSummaryMetrics,
  enabledColumnCount: number,
  auditMode: boolean
): StandardExportPreflight {
  let missingInternalIdCount = 0;
  let incompatibleUnitCount = 0;

  for (const item of exportedItems) {
    const idAssessment = assessInternalId(item.internal_id);
    if (idAssessment.kind === 'MISSING' || idAssessment.kind === 'INVALID_FORMAT') {
      missingInternalIdCount++;
    }
    const unit = readStandardText(item.unit);
    if (!parseStandardQuantity(item.initial_amount, unit)) {
      incompatibleUnitCount++;
    }
  }

  const warnings: string[] = [];
  if (exportedItems.length === 0) {
    warnings.push('Không có chất chuẩn nào phù hợp với nguồn và bộ lọc hiện tại.');
  }
  if (enabledColumnCount === 0) {
    warnings.push('Hãy bật ít nhất 1 cột để xuất tệp Excel.');
  }
  if (summary.missingExpiryCount > 0) {
    warnings.push(`${summary.missingExpiryCount} chuẩn thiếu hạn sử dụng hoặc có ngày không hợp lệ; ô ngày sẽ để trống.`);
  }
  if (!auditMode && summary.missingCoaCount > 0 && config.columns.some(c => c.enabled && c.key === 'certificate_ref')) {
    warnings.push(`${summary.missingCoaCount} chuẩn chưa gắn liên kết CoA.`);
  }
  if (config.presetId === 'reimport' && !auditMode) {
    if (missingInternalIdCount > 0) {
      warnings.push(
        `${missingInternalIdCount} chuẩn chưa có Mã quản lý hợp lệ (4 ký tự A/B/C... hoặc SDHET); khi nhập lại cần điền mã trước.`
      );
    }
    if (incompatibleUnitCount > 0) {
      warnings.push(
        `${incompatibleUnitCount} chuẩn thiếu khối lượng ban đầu hoặc có khối lượng/đơn vị không hợp lệ; cần kiểm tra trước khi nhập lại.`
      );
    }
  }

  const sheetCount = config.includeSummarySheet && config.presetId !== 'reimport' ? 2 : 1;

  return {
    sourceCount: summary.sourceCount,
    primaryRowCount: summary.exportedPrimaryCount,
    totalRowCount: summary.exportedTotalRows,
    enabledColumnCount,
    sheetCount,
    missingExpiryCount: summary.missingExpiryCount,
    missingCoaCount: summary.missingCoaCount,
    missingInternalIdCount,
    incompatibleUnitCount,
    lowStockCount: auditMode ? 0 : summary.lowStockCount,
    expiredCount: summary.expiredCount,
    warnings,
  };
}

export function prepareStandardExportWorkbook(
  input: BuildStandardExportWorkbookInput
): StandardExportPreparedWorkbook {
  const today = input.today || new Date();
  const auditMode = input.auditMode === true;
  const hasSelection = input.selectedItems.length > 0;
  const config = normalizeExportConfig(input.config, { hasSelection, auditMode });
  const reimportMode = config.presetId === 'reimport' && !auditMode;

  const baseSource = config.dataSource === 'selected' && hasSelection
    ? input.selectedItems
    : config.dataSource === 'all' && !auditMode
      ? input.allStandards
      : input.filteredItems;

  const filtered = applyExportQuickFilters(baseSource, config, today);
  const sorted = sortStandardsForExport(filtered, config, today);
  const resolvedColumns = resolveExportColumns(config, { auditMode });
  const backupMap = buildBackupLotsSummaryMap(sorted, input.allStandards, today);

  const ctx: StandardExportColumnContext = {
    allStandards: input.allStandards,
    resolveTag: input.resolveTag,
    deriveDeviceCodes: input.deriveDeviceCodes,
    appOrigin: input.appOrigin || '',
    today,
    auditMode,
    reimportMode,
    backupLabelsByStandardId: backupMap,
  };

  const buildCells = (
    standard: ReferenceStandard,
    stt: number | '',
    rowKindLabel: string
  ): Record<string, StandardExportCellData> => {
    const cells: Record<string, StandardExportCellData> = {};
    for (const col of resolvedColumns) {
      cells[col.key] = col.resolveCell(standard, { stt, rowKindLabel }, ctx);
    }
    return cells;
  };

  const rows: StandardExportRow[] = [];
  let groupsWithReplacements = 0;

  if (config.replacementMode === 'grouped') {
    const groups = buildDeduplicatedGroups(sorted, input.allStandards, today);
    let stt = 1;
    groups.forEach((group, groupIndex) => {
      if (group.replacements.length > 0) groupsWithReplacements++;
      const p = group.primary;
      const pDepleted = !auditMode && isStandardDepleted(p);
      rows.push({
        kind: pDepleted ? 'depleted' : 'primary',
        standard: p,
        stt,
        groupIndex,
        isGroupStart: true,
        expiryCategory: pDepleted ? null : getStandardExpiryCategory(p.expiry_date, today),
        cells: buildCells(p, stt, group.replacements.length > 0 ? 'Chính (FEFO)' : 'Đang dùng / Kho'),
      });
      stt++;

      for (const rep of group.replacements) {
        const repDepleted = !auditMode && isStandardDepleted(rep);
        rows.push({
          kind: repDepleted ? 'depleted' : 'replacement',
          standard: rep,
          stt: '',
          groupIndex,
          isGroupStart: false,
          expiryCategory: repDepleted ? null : getStandardExpiryCategory(rep.expiry_date, today),
          cells: buildCells(rep, '', repDepleted ? '  Hết hàng' : '  Dự phòng / Thay thế'),
        });
      }
    });
  } else {
    sorted.forEach((item, index) => {
      const depleted = !auditMode && isStandardDepleted(item);
      if (backupMap.has(item.id)) groupsWithReplacements++;
      const stt = index + 1;
      rows.push({
        kind: depleted ? 'depleted' : 'primary',
        standard: item,
        stt,
        groupIndex: index,
        isGroupStart: true,
        expiryCategory: depleted ? null : getStandardExpiryCategory(item.expiry_date, today),
        cells: buildCells(item, stt, ''),
      });
    });
  }

  const exportedItems = rows.map(row => row.standard);
  const summary = computeExportSummaryMetrics(
    baseSource.length,
    exportedItems,
    groupsWithReplacements,
    rows.length,
    today
  );
  const preflight = buildPreflightReport(config, exportedItems, summary, resolvedColumns.length, auditMode);

  const presetMeta = EXPORT_PRESET_CATALOG.find(item => item.id === config.presetId);
  const sheetTitle = config.presetId === 'expiry'
    ? 'Báo cáo hạn dùng'
    : config.presetId === 'stocktake'
      ? 'Phiếu kiểm kê'
      : config.presetId === 'reimport'
        ? 'DuLieuNhapLIMS'
        : 'Danh sách chất chuẩn';

  const fileNamePrefix = config.presetId === 'expiry'
    ? 'ChuanDoiChieu_HanDung'
    : config.presetId === 'stocktake'
      ? 'ChuanDoiChieu_PhieuKiemKe'
      : config.presetId === 'audit_iso'
        ? 'ChuanDoiChieu_HoSoISO'
        : config.presetId === 'reimport'
          ? 'ChuanDoiChieu_NhapLaiLIMS'
          : presetMeta
            ? 'ChuanDoiChieu_DanhSach'
            : 'ChuanDoiChieu_TuyChinh';

  return {
    config,
    columns: resolvedColumns,
    rows,
    summary,
    preflight,
    sheetTitle,
    fileNamePrefix,
    exportedBy: input.exportedBy?.trim() || 'Người dùng LIMS',
    exportedAt: today,
    filterDescription: input.filterDescription?.trim() || 'Toàn bộ dữ liệu nguồn',
    auditMode,
  };
}
