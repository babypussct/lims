import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { strFromU8, unzipSync } from 'fflate';
import { ReferenceStandard, StandardTagOption } from '../../../core/models/standard.model';
import { SAFE_XLSX_IMPORT_READ_OPTIONS } from '../../../shared/utils/spreadsheet-file-security';
import { parseStandardImportRows, STANDARD_IMPORT_CANONICAL_HEADERS } from '../services/standard-import.utils';
import { formatDisplayDateFromUtc, toExcelUtcDate } from './standard-export.columns';
import {
  allocateNextBlankColumnKey,
  createPresetConfig,
  normalizeExportConfig,
  parseStoredExportPrefs,
} from './standard-export.config';
import {
  buildDeduplicatedGroups,
  prepareStandardExportWorkbook,
  sortStandardsForExport,
} from './standard-export.rows';
import { exportWorkbookToBuffer } from './standard-export.writer';

const TODAY = new Date(2026, 6, 15, 10, 30, 0); // 2026-07-15 local

const TAG_MAP = new Map<string, StandardTagOption>([
  [
    'sop:h-1.2',
    {
      key: 'sop:h-1.2',
      label: 'NAFI6/H-1.2',
      methodCode: 'NAFI6/H-1.2',
      methodName: 'Xác định kháng sinh bằng LC-MS/MS',
      source: 'SOP',
      sourceLabCode: 'HH2',
      sourceDecision: 'VLAT 1.1669',
      deviceCodes: ['LCMSMS'],
      selectable: true,
    },
  ],
]);

const resolveTag = (key: string): StandardTagOption =>
  TAG_MAP.get(key) || { key, label: key, source: 'CUSTOM', selectable: true };

const deriveDeviceCodes = (keys: string[] | undefined) => {
  const set = new Set<'LCMSMS'>();
  for (const key of keys || []) {
    for (const code of resolveTag(key).deviceCodes || []) {
      if (code === 'LCMSMS') set.add(code);
    }
  }
  return [...set];
};

function makeStandard(overrides: Partial<ReferenceStandard>): ReferenceStandard {
  return {
    id: overrides.id || 'std-1',
    name: overrides.name || 'Chloramphenicol',
    chemical_name: overrides.chemical_name ?? 'D-(-)-threo-2,2-Dichloro-N-[beta-hydroxy-alpha-(hydroxymethyl)-p-nitrophenethyl]acetamide',
    internal_id: overrides.internal_id ?? 'AA01',
    cas_number: overrides.cas_number ?? '56-75-7',
    product_code: overrides.product_code ?? 'C0378',
    lot_number: overrides.lot_number ?? 'LOT-01',
    purity: overrides.purity ?? '99.2%',
    manufacturer: overrides.manufacturer ?? 'Sigma-Aldrich',
    pack_size: overrides.pack_size ?? '100 mg',
    initial_amount: overrides.initial_amount ?? 100,
    current_amount: overrides.current_amount ?? 60,
    unit: overrides.unit ?? 'mg',
    location: overrides.location ?? 'Tủ A1',
    storage_condition: overrides.storage_condition ?? 'FT (-20°C)',
    received_date: overrides.received_date ?? '2026-01-10',
    expiry_date: overrides.expiry_date ?? '2026-08-05',
    date_opened: overrides.date_opened ?? '2026-02-01',
    contract_ref: overrides.contract_ref ?? 'HD-2026-01',
    certificate_ref: overrides.certificate_ref ?? 'https://drive.google.com/file/d/abc/view',
    sop_tags: overrides.sop_tags ?? ['sop:h-1.2'],
    status: overrides.status ?? 'AVAILABLE',
    ...overrides,
  };
}

test('toExcelUtcDate preserves local calendar date without shifting backward in UTC+7', () => {
  const utc = toExcelUtcDate('2026-07-05');
  assert.ok(utc);
  assert.equal(utc.getUTCFullYear(), 2026);
  assert.equal(utc.getUTCMonth(), 6);
  assert.equal(utc.getUTCDate(), 5);
  assert.equal(formatDisplayDateFromUtc(utc), '05/07/2026');
  assert.equal(toExcelUtcDate('0202-01-01'), null);
});

test('buildDeduplicatedGroups avoids O(N^2) duplication when multiple lots of the same standard are exported', () => {
  const lot1 = makeStandard({ id: 's1', internal_id: 'AA01', name: 'Atrazine', expiry_date: '2026-08-01', current_amount: 10 });
  const lot2 = makeStandard({ id: 's2', internal_id: 'AA02', name: 'atrazine ', expiry_date: '2026-12-01', current_amount: 25 });
  const lot3 = makeStandard({ id: 's3', internal_id: 'AA03', name: 'Atrazine', expiry_date: '2027-03-01', current_amount: 50 });
  const extraCatalogLot = makeStandard({ id: 's4', internal_id: 'AA04', name: 'Atrazine', expiry_date: '2028-01-01', current_amount: 100 });
  const releasedOld = makeStandard({ id: 's5', internal_id: 'AA01', name: 'Atrazine', lifecycle_status: 'RELEASED' });

  const groups = buildDeduplicatedGroups([lot1, lot2, lot3], [lot1, lot2, lot3, extraCatalogLot, releasedOld], TODAY);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].primary.id, 's1');
  assert.deepEqual(groups[0].replacements.map(r => r.id), ['s2', 's3', 's4']);
});

test('summary metrics count only exported items, fix low-stock when initial_amount missing, and avoid double-counting expired into 3-month bucket', () => {
  const expiredThisMonth = makeStandard({
    id: 'e1',
    internal_id: 'AA01',
    expiry_date: '2026-07-05', // expired in same month as TODAY (2026-07-15)
    initial_amount: 0,
    current_amount: 10,
  });
  const soon = makeStandard({
    id: 's1',
    internal_id: 'AA02',
    expiry_date: '2026-07-25', // 10 days left
    initial_amount: 100,
    current_amount: 15, // 15% <= 20%
  });
  const unexportedExtra = makeStandard({
    id: 'u1',
    internal_id: 'AA99',
    expiry_date: '2025-01-01',
    initial_amount: 100,
    current_amount: 5,
  });

  const config = createPresetConfig('full', { hasSelection: true });
  config.dataSource = 'selected';

  const prepared = prepareStandardExportWorkbook({
    config,
    selectedItems: [expiredThisMonth, soon],
    filteredItems: [expiredThisMonth, soon, unexportedExtra],
    allStandards: [expiredThisMonth, soon, unexportedExtra],
    resolveTag,
    deriveDeviceCodes,
    today: TODAY,
  });

  assert.equal(prepared.summary.sourceCount, 2);
  assert.equal(prepared.summary.exportedPrimaryCount, 2);
  assert.equal(prepared.summary.expiredCount, 1);
  assert.equal(prepared.summary.expiringSoon30Count, 1);
  // Only the non-expired item (`soon`) is counted in upcoming 3 months.
  assert.equal(prepared.summary.expiring3MonthsCalendarCount, 1);
  // Missing/zero initial_amount must not produce false low-stock.
  assert.equal(prepared.summary.lowStockCount, 1);
});

test('grouped export summary includes additional replacement rows', () => {
  const selected = makeStandard({ id: 'selected', expiry_date: '2026-08-01' });
  const backup = makeStandard({ id: 'backup', expiry_date: '2025-01-01' });
  const config = createPresetConfig('full', { hasSelection: true });
  config.dataSource = 'selected';
  config.replacementMode = 'grouped';
  const prepared = prepareStandardExportWorkbook({
    config, selectedItems: [selected], filteredItems: [selected],
    allStandards: [selected, backup], resolveTag, deriveDeviceCodes, today: TODAY,
  });
  assert.equal(prepared.rows.length, 2);
  assert.equal(prepared.summary.exportedPrimaryCount, 2);
  assert.equal(prepared.summary.expiredCount, 1);
});

test('missing or invalid stock is not exported or counted as zero', async () => {
  const missing = makeStandard({ id: 'missing', initial_amount: null as unknown as number, current_amount: '' as unknown as number });
  const zero = makeStandard({ id: 'zero', initial_amount: 10, current_amount: 0 });
  const invalid = makeStandard({ id: 'invalid', initial_amount: 10, current_amount: -1 });
  const config = createPresetConfig('stocktake');
  config.filters.excludeDepleted = false;
  const prepared = prepareStandardExportWorkbook({
    config, selectedItems: [], filteredItems: [missing, zero, invalid],
    allStandards: [missing, zero, invalid], resolveTag, deriveDeviceCodes, today: TODAY,
  });
  const byId = new Map(prepared.rows.map(row => [row.standard.id, row]));
  assert.equal(byId.get('missing')?.cells['current_amount'].value, '');
  assert.equal(byId.get('invalid')?.cells['current_amount'].value, '');
  assert.equal(byId.get('zero')?.cells['current_amount'].value, 0);
  assert.equal(prepared.summary.depletedCount, 1);
  assert.equal(prepared.summary.unknownStockCount, 2);
  config.sortPrimary = { field: 'current_amount', direction: 'desc' };
  config.sortSecondary = { field: 'name', direction: 'asc' };
  assert.equal(sortStandardsForExport([missing, zero, invalid], config, TODAY)[0].id, 'zero');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await exportWorkbookToBuffer(prepared) as any);
  const diffIndex = prepared.columns.findIndex(col => col.key === 'stocktake_diff') + 1;
  const formula = workbook.worksheets[0].getRow(6).getCell(diffIndex).value as { formula: string };
  assert.match(formula.formula, /NOT\(ISNUMBER/);
});

test('Audit mode enforces the 11-field whitelist, swaps out current stock, and drops all-inventory source & reimport preset', () => {
  const std = makeStandard({
    id: 'audit-1',
    internal_id: 'AA10',
    initial_amount: 50,
    current_amount: 12,
    chemical_name: 'Secret synonym',
    current_holder: 'Nguyen Van A',
    location: 'Tủ A2',
  });

  const raw = createPresetConfig('reimport');
  raw.dataSource = 'all';
  raw.filters.lowStockOnly = true;

  const prepared = prepareStandardExportWorkbook({
    config: raw,
    selectedItems: [],
    filteredItems: [std],
    allStandards: [std],
    resolveTag,
    deriveDeviceCodes,
    auditMode: true,
    today: TODAY,
  });

  assert.equal(prepared.config.dataSource, 'filtered');
  assert.notEqual(prepared.config.presetId, 'reimport');
  assert.equal(prepared.config.filters.lowStockOnly, false);

  const keys = new Set(prepared.columns.map(c => c.key));
  assert.equal(keys.has('initial_amount'), true);
  assert.equal(keys.has('current_amount'), false);
  assert.equal(keys.has('chemical_name'), false);
  assert.equal(keys.has('current_holder'), false);
  assert.equal(keys.has('location'), false);
  assert.equal(keys.has('sop_methods'), false);
  assert.equal(prepared.rows[0].cells['initial_amount'].value, 50);
});

test('full preset retains all legacy full-export fields plus Vietnamese headers and live backup lots', () => {
  const primary = makeStandard({ id: 'p1', internal_id: 'AA01', name: 'Sudan I', expiry_date: '2026-07-20' });
  const backup = makeStandard({ id: 'b1', internal_id: 'AA02', name: 'Sudan I', lot_number: 'L-BACKUP', expiry_date: '2027-12-31', current_amount: 25, unit: 'mg' });

  const config = createPresetConfig('full');
  const prepared = prepareStandardExportWorkbook({
    config,
    selectedItems: [],
    filteredItems: [primary],
    allStandards: [primary, backup],
    resolveTag,
    deriveDeviceCodes,
    today: TODAY,
  });

  const headerKeys = prepared.columns.map(c => c.key);
  for (const required of [
    'stt', 'internal_id', 'name', 'sop_methods', 'devices', 'source_labs', 'source_decisions',
    'chemical_name', 'cas_number', 'product_code', 'lot_number', 'purity', 'manufacturer',
    'pack_size', 'initial_amount', 'current_amount', 'unit', 'received_date', 'expiry_date',
    'date_opened', 'location', 'storage_condition', 'stock_status', 'certificate_ref', 'contract_ref',
  ]) {
    assert.equal(headerKeys.includes(required), true, `Missing column ${required}`);
  }
  assert.match(String(prepared.rows[0].cells['backup_lots'].value), /AA02/);
  assert.equal(prepared.rows[0].cells['stock_status'].value, 'Sắp hết hạn');
});

test('normalizeExportConfig drops deleted keys, keeps valid blank columns, and upgrades old presets', () => {
  const blankKey = allocateNextBlankColumnKey([]);
  assert.equal(blankKey, 'blank_1');

  const normalized = normalizeExportConfig({
    presetId: 'custom',
    columns: [
      { key: 'non_existent_col', enabled: true },
      { key: 'internal_id', enabled: true, customHeader: 'Mã phòng' },
      { key: 'blank_1', enabled: true },
    ],
    blankColumns: [{ key: 'blank_1', header: 'Kiểm đếm' }],
  });

  assert.equal(normalized.columns.some(c => c.key === 'non_existent_col'), false);
  assert.equal(normalized.columns.some(c => c.key === 'blank_1' && c.enabled), true);
  assert.equal(normalized.columns.some(c => c.key === 'lims_link'), true);
});

test('parseStoredExportPrefs safely ignores malformed JSON and restores valid user presets', () => {
  assert.deepEqual(parseStoredExportPrefs('not-json'), { lastConfig: null, presets: [] });
  const stocktake = createPresetConfig('stocktake');
  const parsed = parseStoredExportPrefs(JSON.stringify({
    lastConfig: stocktake,
    presets: [{ id: 'p1', name: 'Kiểm kê cuối năm', updatedAt: 123, config: stocktake }],
  }));
  assert.equal(parsed.presets.length, 1);
  assert.equal(parsed.presets[0].name, 'Kiểm kê cuối năm');
  assert.ok(parsed.lastConfig);
});

test('writer produces valid ExcelJS workbook with UTC Date cells, live days_left formula, outline groups, and summary sheet', async () => {
  const p1 = makeStandard({ id: 'p1', internal_id: 'AA01', name: 'Malachite Green', expiry_date: '2026-07-25', current_amount: 10 });
  const p2 = makeStandard({ id: 'p2', internal_id: 'AA02', name: 'Malachite Green', expiry_date: '2027-05-01', current_amount: 50 });

  const config = createPresetConfig('expiry');
  config.replacementMode = 'grouped';
  config.layoutMode = 'form';
  config.includeSignatureBlock = true;

  const prepared = prepareStandardExportWorkbook({
    config,
    selectedItems: [],
    filteredItems: [p1, p2],
    allStandards: [p1, p2],
    resolveTag,
    deriveDeviceCodes,
    exportedBy: 'Kiểm nghiệm viên A',
    filterDescription: 'Đang lọc: LCMSMS',
    today: TODAY,
  });

  const buffer = await exportWorkbookToBuffer(prepared);
  const sheetXml = strFromU8(unzipSync(new Uint8Array(buffer))['xl/worksheets/sheet1.xml']);
  assert.match(sheetXml, /<outlinePr\b[^>]*\/><pageSetUpPr\b[^>]*\/>/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  assert.equal(wb.worksheets.length, 2);
  const main = wb.worksheets[0];
  const summary = wb.worksheets[1];
  assert.equal(summary.name, 'Tổng hợp');

  // Form layout places headers on row 5, first data on row 6, grouped replacement on row 7.
  assert.equal(main.getCell('A1').value, config.formTitle);
  assert.equal(main.getRow(5).getCell(1).value, 'STT');
  assert.equal(main.getRow(6).outlineLevel, 0);
  assert.equal(main.getRow(7).outlineLevel, 1);

  const expiryIdx = prepared.columns.findIndex(c => c.key === 'expiry_date') + 1;
  const daysIdx = prepared.columns.findIndex(c => c.key === 'days_left') + 1;
  const expiryCell = main.getRow(6).getCell(expiryIdx);
  assert.ok(expiryCell.value instanceof Date);
  assert.equal(expiryCell.value.getUTCFullYear(), 2026);
  assert.equal(expiryCell.value.getUTCMonth(), 6);
  assert.equal(expiryCell.value.getUTCDate(), 25);

  const daysCellValue = main.getRow(6).getCell(daysIdx).value as { formula?: string; result?: number };
  assert.match(daysCellValue.formula || '', /TODAY\(\)/);
  assert.equal(daysCellValue.result, 10);
});

test('round-trip: reimport preset workbook parses through SheetJS + parseStandardImportRows with 0 errors and 0 changes', async () => {
  const std1 = makeStandard({
    id: 'std-rt-1',
    internal_id: 'AB12',
    name: '(+)-Catechin hydrate',
    chemical_name: 'Catechin',
    cas_number: '225937-10-0',
    product_code: 'C1251',
    lot_number: '00451', // leading zeros must survive
    purity: '98%',
    manufacturer: 'Sigma',
    pack_size: '5 ml',
    initial_amount: 5,
    current_amount: 2.5,
    unit: 'ml',
    location: 'Tủ B',
    storage_condition: 'CT (2-8°C)',
    received_date: '2026-01-05',
    expiry_date: '2027-07-05',
    contract_ref: 'HD-99',
  });
  const released = makeStandard({
    id: 'std-released',
    internal_id: 'AB12',
    lifecycle_status: 'RELEASED',
  });

  const config = createPresetConfig('reimport');
  const prepared = prepareStandardExportWorkbook({
    config,
    selectedItems: [],
    filteredItems: [std1, released],
    allStandards: [std1, released],
    resolveTag,
    deriveDeviceCodes,
    today: TODAY,
  });

  assert.equal(prepared.columns.map(c => c.header).includes(STANDARD_IMPORT_CANONICAL_HEADERS.internal_id), true);
  assert.equal(prepared.preflight.sheetCount, 1);

  const buffer = await exportWorkbookToBuffer(prepared);
  const readWb = XLSX.read(buffer, SAFE_XLSX_IMPORT_READ_OPTIONS);
  assert.equal(readWb.SheetNames.length, 1);

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(readWb.Sheets[readWb.SheetNames[0]], {
    defval: '',
    raw: false,
  });

  assert.equal(rows.length, 1);
  const [imported] = parseStandardImportRows(rows, {
    sourceSheet: readWb.SheetNames[0],
    existingStandards: [std1, released],
    generateSearchKey: item => `${item.name} ${item.internal_id}`.toLowerCase(),
    today: '2026-07-15',
  });

  assert.equal(imported.isValid, true, imported.errorMessage);
  assert.equal(imported.mode, 'UPDATE_SAFE');
  assert.equal(imported.parsed.id, 'std-rt-1');
  assert.equal(imported.parsed.lot_number, '00451');
  assert.equal(imported.parsed.unit, 'ml');
  assert.equal(imported.parsed.initial_amount, 5);
  assert.equal(imported.parsed.current_amount, 2.5);
  assert.equal(imported.parsed.expiry_date, '2027-07-05');
  assert.deepEqual(imported.changes, []);
});

test('stocktake preset sorts by location then internal_id, injects live diff formula, dropdown validation, and signature block', async () => {
  const sB = makeStandard({ id: 'sB', internal_id: 'AB02', location: 'Tủ B', current_amount: 12.5 });
  const sA = makeStandard({ id: 'sA', internal_id: 'AA01', location: 'Tủ A', current_amount: 40, current_holder: 'KTV Lan' });

  const config = createPresetConfig('stocktake');
  const prepared = prepareStandardExportWorkbook({
    config,
    selectedItems: [],
    filteredItems: [sB, sA],
    allStandards: [sB, sA],
    resolveTag,
    deriveDeviceCodes,
    today: TODAY,
  });

  assert.deepEqual(prepared.rows.map(r => r.standard.internal_id), ['AA01', 'AB02']);
  assert.equal(prepared.rows[0].cells['current_holder'].value, 'KTV Lan');

  const buffer = await exportWorkbookToBuffer(prepared);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const main = wb.worksheets[0];

  const diffIdx = prepared.columns.findIndex(c => c.key === 'stocktake_diff') + 1;
  const concIdx = prepared.columns.findIndex(c => c.key === 'stocktake_conclusion') + 1;
  const diffVal = main.getRow(6).getCell(diffIdx).value as { formula?: string };
  assert.match(diffVal.formula || '', /IF\(OR\(NOT\(ISNUMBER/);
  assert.equal(main.getRow(6).getCell(concIdx).dataValidation?.type, 'list');
  // Signature block sits two rows after last data row (rows 6 and 7 -> row 9).
  assert.equal(main.getCell('A9').value, 'NGƯỜI LẬP / KIỂM KÊ');
});
