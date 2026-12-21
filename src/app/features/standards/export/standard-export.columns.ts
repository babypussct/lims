import { ReferenceStandard, StandardTagOption } from '../../../core/models/standard.model';
import { calendarDaysLeft } from '../../../shared/utils/excel-export';
import { parseIsoDateParts } from '../../../shared/utils/date-only';
import { parseStandardDate } from '../../../shared/utils/standard-fefo';
import { buildStandardQrPayload } from '../../../shared/utils/standard-qr';
import { formatNum } from '../../../shared/utils/utils';
import { detailStandardStatus, parseStandardAmount, readStandardText, standardStockPercentage, standardTextList } from '../standard-detail.utils';
import { STANDARD_IMPORT_CANONICAL_HEADERS } from '../services/standard-import.utils';
import { formatMethodOptionLabel } from '../services/standard-tag.utils';
import {
  ResolvedExportColumn,
  StandardExportBlankColumn,
  StandardExportCellData,
  StandardExportColumnConfig,
  StandardExportColumnContext,
  StandardExportColumnDef,
  StandardExportColumnGroup,
  StandardExportConfig,
} from './standard-export.types';

export const EXPORT_COLUMN_GROUP_LABELS: Readonly<Record<StandardExportColumnGroup, string>> = {
  identity: 'Nhận diện & Hóa chất',
  product: 'Sản phẩm & Lô',
  stock: 'Tồn kho & Bảo quản',
  dates: 'Thời hạn & Hồ sơ',
  method: 'Phương pháp & Công nhận',
  audit_check: 'Kiểm kê kho',
  blank: 'Cột trống tùy chỉnh',
};

const STANDARD_FORM_LABELS: Readonly<Record<NonNullable<ReferenceStandard['standard_form']>, string>> = {
  neat: 'Chất tinh khiết',
  solution: 'Dung dịch chuẩn',
  mixture: 'Hỗn hợp nhiều chất',
  isotope: 'Chất đánh dấu đồng vị',
  salt_or_hydrate: 'Dạng muối / Hydrate',
};

export const STOCKTAKE_CONCLUSION_OPTIONS = [
  'Khớp',
  'Lệch',
  'Không thấy lọ',
  'Hư hỏng',
] as const;

export function toExcelUtcDate(isoOrDate: string | undefined | null): Date | null {
  const raw = readStandardText(isoOrDate);
  if (!raw) return null;
  const isoParts = parseIsoDateParts(raw.slice(0, 10));
  if (isoParts) {
    if (isoParts.year < 1900 || isoParts.year > 9999) return null;
    return new Date(Date.UTC(isoParts.year, isoParts.month - 1, isoParts.day));
  }
  const ts = parseStandardDate(raw);
  if (ts === null) return null;
  const d = new Date(ts);
  if (d.getFullYear() < 1900 || d.getFullYear() > 9999) return null;
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

export function formatDisplayDateFromUtc(date: Date | null): string {
  if (!date) return '';
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  return `${day}/${month}/${year}`;
}

export function isSafeHttpUrl(raw: string | undefined | null): string {
  const trimmed = readStandardText(raw);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? trimmed : '';
  } catch {
    return '';
  }
}

export function getStandardExpiryCategory(
  expiryDate: string | undefined,
  today: Date
): 'expired' | 'soon' | 'm3' | null {
  const daysLeft = calendarDaysLeft(expiryDate, today);
  if (daysLeft === null) return null;
  if (daysLeft < 0) return 'expired';
  if (daysLeft <= 30) return 'soon';
  if (daysLeft <= 90) return 'm3';
  return null;
}

export function getStandardExpiryLabel(expiryDate: string | undefined, today: Date): string {
  const daysLeft = calendarDaysLeft(expiryDate, today);
  if (daysLeft === null) return 'Chưa ghi nhận';
  if (daysLeft < 0) return 'Đã hết hạn';
  if (daysLeft <= 30) return 'Sắp hết hạn (≤30 ngày)';
  if (daysLeft <= 90) return 'Sắp hết hạn (31–90 ngày)';
  return 'Còn hạn';
}

function textCell(value: unknown): StandardExportCellData {
  const text = readStandardText(value);
  return { type: 'text', value: text, displayText: text };
}

function numberCell(value: unknown, numFmt = '#,##0.###'): StandardExportCellData {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { type: 'number', value, displayText: formatNum(value, Number.isInteger(value) ? 0 : 2), numFmt };
  }
  const parsed = Number(value);
  if (value !== '' && value !== null && value !== undefined && Number.isFinite(parsed)) {
    return { type: 'number', value: parsed, displayText: formatNum(parsed, Number.isInteger(parsed) ? 0 : 2), numFmt };
  }
  return { type: 'text', value: '', displayText: '' };
}

function amountForExport(
  amount: unknown,
  unit: string | undefined,
  reimportMode: boolean
): StandardExportCellData {
  const num = parseStandardAmount(amount);
  if (num === null || num < 0) return { type: 'text', value: '', displayText: '' };
  const cleanUnit = readStandardText(unit);
  if (reimportMode && cleanUnit) {
    const combined = `${num} ${cleanUnit}`;
    return { type: 'text', value: combined, displayText: combined };
  }
  return numberCell(num);
}

function dateCell(iso: string | undefined): StandardExportCellData {
  const utcDate = toExcelUtcDate(iso);
  if (!utcDate) return { type: 'text', value: '', displayText: '' };
  return {
    type: 'date',
    value: utcDate,
    displayText: formatDisplayDateFromUtc(utcDate),
    numFmt: 'dd/mm/yyyy',
  };
}

function resolveTagOptions(item: ReferenceStandard, ctx: StandardExportColumnContext): StandardTagOption[] {
  return standardTextList(item.sop_tags).map(key => ctx.resolveTag(key));
}

export const STANDARD_EXPORT_COLUMNS: readonly StandardExportColumnDef[] = [
  {
    key: 'stt',
    group: 'identity',
    defaultHeader: 'STT',
    width: 6,
    align: 'center',
    auditSafe: true,
    resolveCell: (_item, meta) => (
      typeof meta.stt === 'number'
        ? { type: 'number', value: meta.stt, displayText: String(meta.stt), numFmt: '0' }
        : { type: 'text', value: '', displayText: '' }
    ),
  },
  {
    key: 'row_kind',
    group: 'identity',
    defaultHeader: 'Phân loại',
    width: 15,
    align: 'left',
    auditSafe: true,
    groupedOnly: true,
    resolveCell: (_item, meta) => textCell(meta.rowKindLabel),
  },
  {
    key: 'internal_id',
    group: 'identity',
    defaultHeader: 'Mã quản lý',
    width: 14,
    align: 'center',
    auditSafe: true,
    importField: 'internal_id',
    resolveCell: item => textCell(item.internal_id),
  },
  {
    key: 'name',
    group: 'identity',
    defaultHeader: 'Tên chất chuẩn',
    width: 34,
    align: 'left',
    auditSafe: true,
    importField: 'name',
    resolveCell: item => textCell(item.name),
  },
  {
    key: 'chemical_name',
    group: 'identity',
    defaultHeader: 'Tên hóa học',
    width: 28,
    align: 'left',
    auditSafe: false,
    importField: 'chemical_name',
    resolveCell: item => textCell(item.chemical_name),
  },
  {
    key: 'canonical_name',
    group: 'identity',
    defaultHeader: 'Tên chuẩn hóa',
    width: 28,
    align: 'left',
    auditSafe: false,
    resolveCell: item => textCell(item.canonical_name),
  },
  {
    key: 'cas_number',
    group: 'identity',
    defaultHeader: 'Số CAS',
    width: 15,
    align: 'center',
    auditSafe: true,
    importField: 'cas_number',
    resolveCell: item => textCell(item.cas_number),
  },
  {
    key: 'standard_form',
    group: 'identity',
    defaultHeader: 'Dạng chuẩn',
    width: 18,
    align: 'left',
    auditSafe: false,
    resolveCell: item => textCell(item.standard_form ? STANDARD_FORM_LABELS[item.standard_form] : ''),
  },
  {
    key: 'purity',
    group: 'identity',
    defaultHeader: 'Độ tinh khiết',
    width: 15,
    align: 'center',
    auditSafe: false,
    importField: 'purity',
    resolveCell: item => textCell(item.purity),
  },
  {
    key: 'manufacturer',
    group: 'product',
    defaultHeader: 'Nhà sản xuất',
    width: 22,
    align: 'left',
    auditSafe: true,
    importField: 'manufacturer',
    resolveCell: item => textCell(item.manufacturer),
  },
  {
    key: 'product_code',
    group: 'product',
    defaultHeader: 'Mã số sản phẩm',
    width: 17,
    align: 'left',
    auditSafe: true,
    importField: 'product_code',
    resolveCell: item => textCell(item.product_code),
  },
  {
    key: 'lot_number',
    group: 'product',
    defaultHeader: 'Số lô',
    width: 15,
    align: 'left',
    auditSafe: true,
    importField: 'lot_number',
    resolveCell: item => textCell(item.lot_number),
  },
  {
    key: 'pack_size',
    group: 'product',
    defaultHeader: 'Quy cách',
    width: 14,
    align: 'center',
    auditSafe: false,
    importField: 'pack_size',
    resolveCell: item => textCell(item.pack_size),
  },
  {
    key: 'initial_amount',
    group: 'stock',
    defaultHeader: 'Lượng ban đầu',
    width: 15,
    align: 'right',
    auditSafe: true,
    importField: 'initial_amount',
    resolveCell: (item, _meta, ctx) => amountForExport(item.initial_amount, item.unit, ctx.reimportMode),
  },
  {
    key: 'current_amount',
    group: 'stock',
    defaultHeader: 'Lượng còn lại',
    width: 15,
    align: 'right',
    auditSafe: false,
    importField: 'current_amount',
    resolveCell: (item, _meta, ctx) => amountForExport(item.current_amount, item.unit, ctx.reimportMode),
  },
  {
    key: 'unit',
    group: 'stock',
    defaultHeader: 'Đơn vị',
    width: 9,
    align: 'center',
    auditSafe: true,
    resolveCell: item => textCell(item.unit),
  },
  {
    key: 'stock_percent',
    group: 'stock',
    defaultHeader: '% còn lại',
    width: 11,
    align: 'right',
    auditSafe: false,
    resolveCell: item => {
      const pct = standardStockPercentage(item);
      if (pct === null) return { type: 'text', value: '', displayText: '' };
      const ratio = pct / 100;
      return {
        type: 'percent',
        value: ratio,
        displayText: `${Math.round(pct)}%`,
        numFmt: '0%',
      };
    },
  },
  {
    key: 'stock_status',
    group: 'stock',
    defaultHeader: 'Trạng thái kho',
    width: 16,
    align: 'center',
    auditSafe: false,
    resolveCell: (item, _meta, ctx) => textCell(detailStandardStatus(item, ctx.today).label),
  },
  {
    key: 'current_holder',
    group: 'stock',
    defaultHeader: 'Người đang mượn',
    width: 20,
    align: 'left',
    auditSafe: false,
    resolveCell: item => textCell(item.current_holder),
  },
  {
    key: 'location',
    group: 'stock',
    defaultHeader: 'Vị trí lưu trữ',
    width: 16,
    align: 'center',
    auditSafe: false,
    importField: 'location',
    resolveCell: item => textCell(item.location),
  },
  {
    key: 'storage_condition',
    group: 'stock',
    defaultHeader: 'Điều kiện bảo quản',
    width: 20,
    align: 'center',
    auditSafe: true,
    importField: 'storage_condition',
    resolveCell: item => textCell(item.storage_condition),
  },
  {
    key: 'backup_lots',
    group: 'stock',
    defaultHeader: 'Lô dự phòng khả dụng',
    width: 34,
    align: 'left',
    auditSafe: false,
    resolveCell: (item, _meta, ctx) => textCell(ctx.backupLabelsByStandardId.get(item.id) || ''),
  },
  {
    key: 'received_date',
    group: 'dates',
    defaultHeader: 'Ngày nhận',
    width: 13,
    align: 'center',
    auditSafe: false,
    importField: 'received_date',
    resolveCell: item => dateCell(item.received_date),
  },
  {
    key: 'date_opened',
    group: 'dates',
    defaultHeader: 'Ngày mở nắp',
    width: 13,
    align: 'center',
    auditSafe: false,
    resolveCell: item => dateCell(item.date_opened),
  },
  {
    key: 'expiry_date',
    group: 'dates',
    defaultHeader: 'Hạn sử dụng',
    width: 14,
    align: 'center',
    auditSafe: true,
    importField: 'expiry_date',
    resolveCell: item => dateCell(item.expiry_date),
  },
  {
    key: 'days_left',
    group: 'dates',
    defaultHeader: 'Còn lại (ngày)',
    width: 15,
    align: 'right',
    auditSafe: true,
    resolveCell: (item, _meta, ctx) => {
      const days = calendarDaysLeft(item.expiry_date, ctx.today);
      if (days === null) return { type: 'text', value: '', displayText: '' };
      return {
        type: 'formula',
        value: days,
        displayText: String(days),
        formulaKind: 'days_left',
        numFmt: '0',
      };
    },
  },
  {
    key: 'expiry_status',
    group: 'dates',
    defaultHeader: 'Trạng thái hạn',
    width: 24,
    align: 'center',
    auditSafe: true,
    resolveCell: (item, _meta, ctx) => textCell(getStandardExpiryLabel(item.expiry_date, ctx.today)),
  },
  {
    key: 'certificate_ref',
    group: 'dates',
    defaultHeader: 'Link CoA',
    width: 24,
    align: 'left',
    auditSafe: true,
    resolveCell: item => {
      const url = isSafeHttpUrl(item.certificate_ref);
      if (!url) return textCell(item.certificate_ref);
      return {
        type: 'link',
        value: url,
        displayText: 'Mở CoA',
        linkUrl: url,
      };
    },
  },
  {
    key: 'contract_ref',
    group: 'dates',
    defaultHeader: 'Số hợp đồng',
    width: 16,
    align: 'left',
    auditSafe: false,
    importField: 'contract_ref',
    resolveCell: item => textCell(item.contract_ref),
  },
  {
    key: 'lims_link',
    group: 'dates',
    defaultHeader: 'Mở trong LIMS',
    width: 18,
    align: 'center',
    auditSafe: false,
    resolveCell: (item, _meta, ctx) => {
      if (!ctx.appOrigin || !item.id) return { type: 'text', value: '', displayText: '' };
      const url = buildStandardQrPayload(ctx.appOrigin, item.id);
      return {
        type: 'link',
        value: url,
        displayText: item.internal_id ? `Hồ sơ ${item.internal_id}` : 'Mở hồ sơ',
        linkUrl: url,
      };
    },
  },
  {
    key: 'sop_methods',
    group: 'method',
    defaultHeader: 'Phương pháp phân tích',
    width: 30,
    align: 'left',
    auditSafe: false,
    resolveCell: (item, _meta, ctx) => {
      const labels = resolveTagOptions(item, ctx)
        .map(option => formatMethodOptionLabel(option))
        .filter(Boolean);
      return textCell(labels.join(', '));
    },
  },
  {
    key: 'devices',
    group: 'method',
    defaultHeader: 'Thiết bị theo phương pháp',
    width: 20,
    align: 'left',
    auditSafe: false,
    resolveCell: (item, _meta, ctx) => textCell(ctx.deriveDeviceCodes(item.sop_tags).join(', ')),
  },
  {
    key: 'source_labs',
    group: 'method',
    defaultHeader: 'Phòng PTN theo phương pháp',
    width: 18,
    align: 'left',
    auditSafe: false,
    resolveCell: (item, _meta, ctx) => {
      const labs = [...new Set(resolveTagOptions(item, ctx).map(opt => opt.sourceLabCode).filter(Boolean))];
      return textCell(labs.join(', '));
    },
  },
  {
    key: 'source_decisions',
    group: 'method',
    defaultHeader: 'Quyết định theo phương pháp',
    width: 24,
    align: 'left',
    auditSafe: false,
    resolveCell: (item, _meta, ctx) => {
      const decisions = [...new Set(resolveTagOptions(item, ctx).map(opt => opt.sourceDecision).filter(Boolean))];
      return textCell(decisions.join(', '));
    },
  },
  {
    key: 'stocktake_actual',
    group: 'audit_check',
    defaultHeader: 'Thực tế kiểm kê',
    width: 16,
    align: 'right',
    auditSafe: false,
    resolveCell: () => ({ type: 'blank', value: null, displayText: '', numFmt: '#,##0.###' }),
  },
  {
    key: 'stocktake_diff',
    group: 'audit_check',
    defaultHeader: 'Chênh lệch',
    width: 14,
    align: 'right',
    auditSafe: false,
    resolveCell: () => ({
      type: 'formula',
      value: null,
      displayText: 'Tự tính',
      formulaKind: 'stocktake_diff',
      numFmt: '#,##0.###',
    }),
  },
  {
    key: 'stocktake_conclusion',
    group: 'audit_check',
    defaultHeader: 'Kết luận kiểm kê',
    width: 18,
    align: 'center',
    auditSafe: false,
    resolveCell: () => ({
      type: 'blank',
      value: null,
      displayText: '',
      validationList: STOCKTAKE_CONCLUSION_OPTIONS,
    }),
  },
];

export const STANDARD_EXPORT_COLUMN_MAP: ReadonlyMap<string, StandardExportColumnDef> = new Map(
  STANDARD_EXPORT_COLUMNS.map(col => [col.key, col])
);

export function isBlankExportColumnKey(key: string): boolean {
  return /^blank_\d+$/.test(key);
}

export function resolveExportColumns(
  config: StandardExportConfig,
  options: { auditMode?: boolean } = {}
): ResolvedExportColumn[] {
  const auditMode = options.auditMode === true;
  const reimportMode = config.presetId === 'reimport' && !auditMode;
  const blankMap = new Map<string, StandardExportBlankColumn>(
    config.blankColumns.map(blank => [blank.key, blank])
  );
  const resolved: ResolvedExportColumn[] = [];

  for (const colCfg of config.columns) {
    if (!colCfg.enabled) continue;

    if (isBlankExportColumnKey(colCfg.key)) {
      if (reimportMode) continue;
      const blankDef = blankMap.get(colCfg.key);
      if (!blankDef) continue;
      const header = readStandardText(colCfg.customHeader) || readStandardText(blankDef.header) || 'Ghi chú';
      resolved.push({
        key: blankDef.key,
        group: 'blank',
        header,
        defaultHeader: blankDef.header,
        width: blankDef.width ?? 22,
        align: 'left',
        auditSafe: true,
        headerLocked: false,
        isBlank: true,
        resolveCell: () => ({ type: 'blank', value: null, displayText: '' }),
      });
      continue;
    }

    const def = STANDARD_EXPORT_COLUMN_MAP.get(colCfg.key);
    if (!def) continue;
    if (auditMode && !def.auditSafe) continue;
    if (reimportMode && !def.importField) continue;
    if (def.groupedOnly && config.replacementMode !== 'grouped') continue;

    const canonicalHeader = def.importField ? STANDARD_IMPORT_CANONICAL_HEADERS[def.importField] : def.defaultHeader;
    const header = reimportMode
      ? canonicalHeader
      : (readStandardText(colCfg.customHeader) || def.defaultHeader);

    resolved.push({
      key: def.key,
      group: def.group,
      header,
      defaultHeader: def.defaultHeader,
      width: def.width,
      align: def.align,
      auditSafe: def.auditSafe,
      importField: def.importField,
      headerLocked: reimportMode && Boolean(def.importField),
      isBlank: false,
      resolveCell: def.resolveCell,
    });
  }

  return resolved;
}

export function buildAllColumnEntriesForConfig(
  columns: readonly StandardExportColumnConfig[],
  blankColumns: readonly StandardExportBlankColumn[]
): StandardExportColumnConfig[] {
  const existing = new Map(columns.map(c => [c.key, c]));
  const result: StandardExportColumnConfig[] = [];
  const seen = new Set<string>();

  for (const col of columns) {
    if (seen.has(col.key)) continue;
    if (STANDARD_EXPORT_COLUMN_MAP.has(col.key) || blankColumns.some(b => b.key === col.key)) {
      seen.add(col.key);
      result.push({ ...col });
    }
  }

  for (const def of STANDARD_EXPORT_COLUMNS) {
    if (!seen.has(def.key)) {
      seen.add(def.key);
      const prev = existing.get(def.key);
      result.push({ key: def.key, enabled: prev?.enabled ?? false, customHeader: prev?.customHeader });
    }
  }

  for (const blank of blankColumns) {
    if (!seen.has(blank.key)) {
      seen.add(blank.key);
      result.push({ key: blank.key, enabled: true, customHeader: blank.header });
    }
  }

  return result;
}
