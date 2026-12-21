import { uniqueSheetName } from '../../../shared/utils/excel-export';
import { formatStockSummary } from '../services/standard-tag.utils';
import { STOCKTAKE_CONCLUSION_OPTIONS } from './standard-export.columns';
import {
  ResolvedExportColumn,
  StandardExportCellData,
  StandardExportPreparedWorkbook,
  StandardExportRow,
} from './standard-export.types';

const PALETTE = {
  headerBg: 'FF3730A3',
  headerFg: 'FFFFFFFF',
  headerBorderBottom: 'FF1E1B4B',
  headerBorderRight: 'FF4338CA',
  reimportHeaderBg: 'FF1E293B',
  primaryBg: 'FFFFFFFF',
  primaryAltBg: 'FFF8FAFC',
  primaryGroupBg: 'FFEEF2FF',
  primaryFg: 'FF1E1B4B',
  primaryBorder: 'FF4F46E5',
  replaceBg: 'FFFEFCE8',
  replaceFg: 'FF92400E',
  replaceBorder: 'FFF59E0B',
  depletedBg: 'FFF3F4F6',
  depletedFg: 'FF9CA3AF',
  depletedBorder: 'FF9CA3AF',
  expiredBg: 'FFFEE2E2',
  expiredFg: 'FFB91C1C',
  soonBg: 'FFFFF7ED',
  soonFg: 'FFC2410C',
  m3Bg: 'FFFEFCE8',
  m3Fg: 'FFA16207',
  border: 'FFE2E8F0',
  groupDividerBorder: 'FF94A3B8',
  formTitleFg: 'FF1E1B4B',
  formMetaFg: 'FF475569',
  summaryHeaderBg: 'FF1D4ED8',
  linkFg: 'FF2563EB',
} as const;

export function columnIndexToExcelLetter(index1Based: number): string {
  let n = index1Based;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result || 'A';
}

function formatDateTimeVn(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function buildExportFileName(prepared: StandardExportPreparedWorkbook): string {
  const d = prepared.exportedAt;
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `${prepared.fileNamePrefix}_${stamp}.xlsx`;
}

function rowColors(row: StandardExportRow, rowIndex: number, grouped: boolean): {
  bg: string;
  fg: string;
  leftBorder: string;
} {
  if (row.kind === 'depleted') {
    return { bg: PALETTE.depletedBg, fg: PALETTE.depletedFg, leftBorder: PALETTE.depletedBorder };
  }
  if (row.kind === 'replacement') {
    return { bg: PALETTE.replaceBg, fg: PALETTE.replaceFg, leftBorder: PALETTE.replaceBorder };
  }
  if (row.expiryCategory === 'expired') {
    return { bg: PALETTE.expiredBg, fg: PALETTE.expiredFg, leftBorder: PALETTE.expiredFg };
  }
  if (row.expiryCategory === 'soon') {
    return { bg: PALETTE.soonBg, fg: PALETTE.soonFg, leftBorder: PALETTE.soonFg };
  }
  if (row.expiryCategory === 'm3') {
    return { bg: PALETTE.m3Bg, fg: PALETTE.m3Fg, leftBorder: PALETTE.m3Fg };
  }
  if (grouped) {
    return { bg: PALETTE.primaryGroupBg, fg: PALETTE.primaryFg, leftBorder: PALETTE.primaryBorder };
  }
  return {
    bg: rowIndex % 2 === 1 ? PALETTE.primaryAltBg : PALETTE.primaryBg,
    fg: PALETTE.primaryFg,
    leftBorder: PALETTE.border,
  };
}

function assignCellValue(
  excelCell: any,
  cellData: StandardExportCellData,
  col: ResolvedExportColumn,
  excelRowNumber: number,
  colLetterByKey: ReadonlyMap<string, string>,
  reimportMode: boolean
): void {
  if (cellData.type === 'formula') {
    if (cellData.formulaKind === 'days_left') {
      const expiryCol = colLetterByKey.get('expiry_date');
      if (expiryCol && typeof cellData.value === 'number') {
        excelCell.value = {
          formula: `IF(ISBLANK(${expiryCol}${excelRowNumber}),"",${expiryCol}${excelRowNumber}-TODAY())`,
          result: cellData.value,
        };
      } else {
        excelCell.value = typeof cellData.value === 'number' ? cellData.value : '';
      }
      if (cellData.numFmt) excelCell.numFmt = cellData.numFmt;
      return;
    }

    if (cellData.formulaKind === 'stocktake_diff') {
      const actualCol = colLetterByKey.get('stocktake_actual');
      const systemCol = colLetterByKey.get('current_amount');
      if (actualCol && systemCol) {
        excelCell.value = {
          formula: `IF(OR(NOT(ISNUMBER(${actualCol}${excelRowNumber})),NOT(ISNUMBER(${systemCol}${excelRowNumber}))),"",${actualCol}${excelRowNumber}-${systemCol}${excelRowNumber})`,
        };
        if (cellData.numFmt) excelCell.numFmt = cellData.numFmt;
      } else {
        excelCell.value = '';
      }
      return;
    }
  }

  if (cellData.type === 'link' && cellData.linkUrl) {
    excelCell.value = { text: cellData.displayText, hyperlink: cellData.linkUrl };
    return;
  }

  if (cellData.type === 'date' && cellData.value instanceof Date) {
    excelCell.value = cellData.value;
    excelCell.numFmt = cellData.numFmt || 'dd/mm/yyyy';
    return;
  }

  if ((cellData.type === 'number' || cellData.type === 'percent') && typeof cellData.value === 'number') {
    excelCell.value = cellData.value;
    if (cellData.numFmt) excelCell.numFmt = cellData.numFmt;
    return;
  }

  if (cellData.type === 'blank') {
    excelCell.value = null;
    if (cellData.numFmt) excelCell.numFmt = cellData.numFmt;
    if (cellData.validationList?.length) {
      excelCell.dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`"${cellData.validationList.join(',')}"`],
      };
    }
    return;
  }

  excelCell.value = cellData.value ?? '';
  if (reimportMode && !col.headerLocked) {
    excelCell.protection = { locked: false };
  }
}

export async function buildExcelWorkbook(prepared: StandardExportPreparedWorkbook): Promise<any> {
  if (prepared.columns.length === 0) {
    throw new Error('Không có cột nào được chọn để xuất.');
  }

  const ExcelJSModule = await import('exceljs');
  const Workbook = ExcelJSModule.Workbook || (ExcelJSModule as any).default.Workbook;
  const wb = new Workbook();
  wb.creator = 'LIMS System';
  wb.created = prepared.exportedAt;

  const { config, columns, rows } = prepared;
  const reimportMode = config.presetId === 'reimport' && !prepared.auditMode;
  const grouped = config.replacementMode === 'grouped';

  const usedNames: string[] = [];
  const mainSheetName = uniqueSheetName(prepared.sheetTitle, usedNames);
  usedNames.push(mainSheetName);

  const isFormLayout = config.layoutMode === 'form' && !reimportMode;
  const headerRowNumber = isFormLayout ? 5 : 1;

  const ws = wb.addWorksheet(mainSheetName, {
    views: config.freezeHeader ? [{ state: 'frozen', ySplit: headerRowNumber }] : [],
    properties: {
      outlineProperties: { summaryBelow: false, summaryRight: false },
    },
  });

  if (config.landscapeA4Fit) {
    ws.pageSetup = {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      ...(config.repeatHeaderOnPrint ? { printTitlesRow: `${headerRowNumber}:${headerRowNumber}` } : {}),
    };
  }

  // Assign column widths and keys without auto-emitting row 1 headers when in form mode.
  columns.forEach((col, index) => {
    const wsCol = ws.getColumn(index + 1);
    wsCol.width = col.width;
  });

  const lastColLetter = columnIndexToExcelLetter(columns.length);

  if (isFormLayout) {
    ws.mergeCells(`A1:${lastColLetter}1`);
    const titleCell = ws.getCell('A1');
    titleCell.value = config.formTitle;
    titleCell.font = { bold: true, size: 14, color: { argb: PALETTE.formTitleFg } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(1).height = 28;

    ws.mergeCells(`A2:${lastColLetter}2`);
    const metaParts = [
      config.formCode ? `Mã biểu mẫu: ${config.formCode}` : '',
      `Ngày xuất: ${formatDateTimeVn(prepared.exportedAt)}`,
      `Người xuất: ${prepared.exportedBy}`,
    ].filter(Boolean);
    const metaCell = ws.getCell('A2');
    metaCell.value = metaParts.join('   ·   ');
    metaCell.font = { italic: true, size: 9.5, color: { argb: PALETTE.formMetaFg } };
    metaCell.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(2).height = 18;

    ws.mergeCells(`A3:${lastColLetter}3`);
    const filterCell = ws.getCell('A3');
    filterCell.value = `Phạm vi: ${prepared.filterDescription} (${rows.length} dòng)`;
    filterCell.font = { size: 9.5, color: { argb: PALETTE.formMetaFg } };
    filterCell.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(3).height = 18;

    ws.getRow(4).height = 8;
  }

  const headerRow = ws.getRow(headerRowNumber);
  headerRow.height = 30;
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: reimportMode ? PALETTE.reimportHeaderBg : PALETTE.headerBg },
    };
    cell.font = { color: { argb: PALETTE.headerFg }, bold: true, size: 10.5 };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: PALETTE.headerBorderBottom } },
      bottom: { style: 'medium', color: { argb: PALETTE.headerBorderBottom } },
      right: { style: 'thin', color: { argb: PALETTE.headerBorderRight } },
    };
    if (reimportMode) {
      cell.protection = { locked: true };
    }
  });

  const colLetterByKey = new Map<string, string>();
  columns.forEach((col, idx) => {
    colLetterByKey.set(col.key, columnIndexToExcelLetter(idx + 1));
  });

  const firstDataRowNumber = headerRowNumber + 1;
  rows.forEach((rowItem, rowIndex) => {
    const excelRowNumber = firstDataRowNumber + rowIndex;
    const excelRow = ws.getRow(excelRowNumber);
    excelRow.height = rowItem.kind === 'primary' ? 21 : 19;

    if (grouped && rowItem.kind !== 'primary' && !rowItem.isGroupStart) {
      excelRow.outlineLevel = 1;
    }

    const colors = rowColors(rowItem, rowIndex, grouped);
    const topBorderStyle = grouped && rowItem.isGroupStart && rowIndex > 0 ? 'medium' : 'thin';
    const topBorderColor = grouped && rowItem.isGroupStart && rowIndex > 0 ? PALETTE.groupDividerBorder : PALETTE.border;

    columns.forEach((col, colIdx) => {
      const excelCell = excelRow.getCell(colIdx + 1);
      const cellData = rowItem.cells[col.key] || { type: 'text', value: '', displayText: '' };
      assignCellValue(excelCell, cellData, col, excelRowNumber, colLetterByKey, reimportMode);

      if (!reimportMode) {
        excelCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.bg } };
      }

      const isLink = cellData.type === 'link' && Boolean(cellData.linkUrl);
      const isDepletedAmount = rowItem.kind === 'depleted' && (col.key === 'current_amount' || col.key === 'stock_percent');
      const isBold =
        (rowItem.kind === 'primary' && (grouped || col.key === 'name' || col.key === 'internal_id')) ||
        (col.key === 'expiry_date' && rowItem.expiryCategory !== null);

      excelCell.font = {
        color: { argb: isLink ? PALETTE.linkFg : colors.fg },
        bold: isBold,
        italic: rowItem.kind === 'depleted',
        strike: isDepletedAmount,
        underline: isLink,
        size: 10,
      };
      excelCell.alignment = { vertical: 'middle', horizontal: col.align, wrapText: false };
      excelCell.border = {
        top: { style: topBorderStyle, color: { argb: topBorderColor } },
        left: colIdx === 0 && !reimportMode
          ? { style: grouped ? 'thick' : 'thin', color: { argb: colors.leftBorder } }
          : { style: 'thin', color: { argb: PALETTE.border } },
        right: { style: 'thin', color: { argb: PALETTE.border } },
        bottom: { style: 'thin', color: { argb: PALETTE.border } },
      };

      if (reimportMode) {
        excelCell.protection = { locked: false };
      }
    });
  });

  const lastDataRowNumber = rows.length > 0 ? firstDataRowNumber + rows.length - 1 : headerRowNumber;

  if (config.autoFilter && rows.length > 0) {
    ws.autoFilter = {
      from: `A${headerRowNumber}`,
      to: `${lastColLetter}${lastDataRowNumber}`,
    };
  }

  // Conditional formatting for live days_left and stocktake conclusions.
  if (!reimportMode && rows.length > 0) {
    const daysCol = colLetterByKey.get('days_left');
    if (daysCol) {
      ws.addConditionalFormatting({
        ref: `${daysCol}${firstDataRowNumber}:${daysCol}${lastDataRowNumber}`,
        rules: [
          {
            type: 'cellIs',
            operator: 'lessThan',
            formulae: [0],
            priority: 1,
            style: {
              fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: PALETTE.expiredBg } },
              font: { color: { argb: PALETTE.expiredFg }, bold: true },
            },
          },
          {
            type: 'cellIs',
            operator: 'between',
            formulae: [0, 30],
            priority: 2,
            style: {
              fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: PALETTE.soonBg } },
              font: { color: { argb: PALETTE.soonFg }, bold: true },
            },
          },
          {
            type: 'cellIs',
            operator: 'between',
            formulae: [31, 90],
            priority: 3,
            style: {
              fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: PALETTE.m3Bg } },
              font: { color: { argb: PALETTE.m3Fg }, bold: true },
            },
          },
        ],
      });
    }

    const conclusionCol = colLetterByKey.get('stocktake_conclusion');
    if (conclusionCol) {
      ws.addConditionalFormatting({
        ref: `${conclusionCol}${firstDataRowNumber}:${conclusionCol}${lastDataRowNumber}`,
        rules: [
          {
            type: 'cellIs',
            operator: 'equal',
            formulae: [`"${STOCKTAKE_CONCLUSION_OPTIONS[1]}"`],
            priority: 1,
            style: {
              fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: PALETTE.soonBg } },
              font: { color: { argb: PALETTE.soonFg }, bold: true },
            },
          },
          {
            type: 'cellIs',
            operator: 'equal',
            formulae: [`"${STOCKTAKE_CONCLUSION_OPTIONS[2]}"`],
            priority: 2,
            style: {
              fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: PALETTE.expiredBg } },
              font: { color: { argb: PALETTE.expiredFg }, bold: true },
            },
          },
          {
            type: 'cellIs',
            operator: 'equal',
            formulae: [`"${STOCKTAKE_CONCLUSION_OPTIONS[0]}"`],
            priority: 3,
            style: {
              fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFECFDF5' } },
              font: { color: { argb: 'FF047857' }, bold: true },
            },
          },
        ],
      });
    }
  }

  // Signature block below table (outside autoFilter range).
  if (config.includeSignatureBlock && !reimportMode) {
    const startSigRow = lastDataRowNumber + 2;
    const totalCols = columns.length;
    const leftEnd = Math.max(1, Math.floor(totalCols / 3));
    const midStart = Math.min(totalCols, leftEnd + 1);
    const midEnd = Math.min(totalCols, Math.max(midStart, Math.floor((totalCols * 2) / 3)));
    const rightStart = Math.min(totalCols, midEnd + 1);

    const blocks: { from: number; to: number; title: string; subtitle: string }[] = totalCols >= 3
      ? [
          { from: 1, to: leftEnd, title: 'NGƯỜI LẬP / KIỂM KÊ', subtitle: '(Ký và ghi rõ họ tên)' },
          { from: midStart, to: midEnd, title: 'KIỂM SOÁT / TRƯỞNG NHÓM', subtitle: '(Ký và ghi rõ họ tên)' },
          { from: rightStart, to: totalCols, title: 'PHÊ DUYỆT', subtitle: '(Ký và ghi rõ họ tên)' },
        ]
      : [{ from: 1, to: totalCols, title: 'NGƯỜI LẬP BÁO CÁO', subtitle: '(Ký và ghi rõ họ tên)' }];

    ws.getRow(startSigRow).height = 20;
    ws.getRow(startSigRow + 1).height = 18;
    ws.getRow(startSigRow + 4).height = 20;

    for (const block of blocks) {
      if (block.from > block.to) continue;
      const fromCol = columnIndexToExcelLetter(block.from);
      const toCol = columnIndexToExcelLetter(block.to);
      if (block.from < block.to) {
        ws.mergeCells(`${fromCol}${startSigRow}:${toCol}${startSigRow}`);
        ws.mergeCells(`${fromCol}${startSigRow + 1}:${toCol}${startSigRow + 1}`);
      }
      const labelCell = ws.getCell(`${fromCol}${startSigRow}`);
      labelCell.value = block.title;
      labelCell.font = { bold: true, size: 10, color: { argb: PALETTE.primaryFg } };
      labelCell.alignment = { vertical: 'middle', horizontal: 'center' };

      const subCell = ws.getCell(`${fromCol}${startSigRow + 1}`);
      subCell.value = block.subtitle;
      subCell.font = { italic: true, size: 9, color: { argb: PALETTE.formMetaFg } };
      subCell.alignment = { vertical: 'middle', horizontal: 'center' };
    }
  }

  // Re-import header protection without password.
  if (reimportMode && config.lockHeadersForReimport) {
    await ws.protect('', {
      selectLockedCells: true,
      selectUnlockedCells: true,
      formatCells: true,
      formatColumns: true,
      formatRows: true,
      insertRows: true,
      deleteRows: true,
      sort: true,
      autoFilter: true,
    });
  }

  if (config.includeSummarySheet && !reimportMode) {
    const sumSheetName = uniqueSheetName('Tổng hợp', usedNames);
    usedNames.push(sumSheetName);
    const ws2 = wb.addWorksheet(sumSheetName);
    ws2.columns = [
      { header: 'Chỉ tiêu', key: 'chi', width: 46 },
      { header: 'Giá trị', key: 'gia', width: 32 },
    ];
    const h2 = ws2.getRow(1);
    h2.height = 30;
    for (let ci = 1; ci <= 2; ci++) {
      const cell = h2.getCell(ci);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.summaryHeaderBg } };
      cell.font = { color: { argb: 'FFFFFFFF' }, bold: true, size: 11 };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    }

    const s = prepared.summary;
    const summaryRows: { chi: string; gia: string | number | Date; bg?: string; fg?: string; bold?: boolean; numFmt?: string }[] = [
      { chi: 'Số chuẩn trong tập nguồn trước lọc nhanh', gia: s.sourceCount },
      { chi: 'Số chuẩn thực xuất trong báo cáo này', gia: s.exportedPrimaryCount, bold: true },
      { chi: 'Tổng số dòng dữ liệu trên trang chính', gia: s.exportedTotalRows },
      { chi: 'Số chuẩn/nhóm có lô dự phòng trong kho', gia: s.groupsWithReplacements, bg: PALETTE.primaryGroupBg, fg: PALETTE.headerBg, bold: true },
      { chi: '', gia: '' },
      { chi: 'Đã hết hạn', gia: s.expiredCount, ...(s.expiredCount > 0 ? { bg: PALETTE.expiredBg, fg: PALETTE.expiredFg, bold: true } : {}) },
      { chi: 'Sắp hết hạn (≤30 ngày tới)', gia: s.expiringSoon30Count, ...(s.expiringSoon30Count > 0 ? { bg: PALETTE.soonBg, fg: PALETTE.soonFg, bold: true } : {}) },
      { chi: 'Sắp hết hạn (31–90 ngày tới)', gia: s.expiring31To90Count, ...(s.expiring31To90Count > 0 ? { bg: PALETTE.m3Bg, fg: PALETTE.m3Fg, bold: true } : {}) },
      { chi: 'Chưa ghi nhận hạn sử dụng', gia: s.missingExpiryCount },
      ...(!prepared.auditMode
        ? [
            { chi: 'Tồn kho thấp (≤20%)', gia: s.lowStockCount, ...(s.lowStockCount > 0 ? { bg: 'FFEFF6FF', fg: PALETTE.summaryHeaderBg, bold: true } : {}) },
            { chi: 'Đã hết lượng sử dụng', gia: s.depletedCount },
            { chi: 'Lượng tồn chưa ghi nhận hoặc không hợp lệ', gia: s.unknownStockCount },
            { chi: 'Thiếu liên kết CoA', gia: s.missingCoaCount },
            { chi: 'Tổng tồn theo từng đơn vị (dữ liệu hợp lệ)', gia: s.unknownStockCount === s.exportedPrimaryCount && s.exportedPrimaryCount > 0 ? 'Chưa ghi nhận' : formatStockSummary(s.stockByUnit) },
          ]
        : []),
      { chi: '', gia: '' },
      { chi: 'Thời điểm xuất báo cáo', gia: prepared.exportedAt, numFmt: 'dd/mm/yyyy hh:mm' },
      { chi: 'Người xuất', gia: prepared.exportedBy },
      { chi: 'Bộ lọc / Ghi chú', gia: prepared.filterDescription },
    ];

    summaryRows.forEach((item, idx) => {
      const row = ws2.addRow({ chi: item.chi, gia: item.gia });
      row.height = item.chi === '' ? 8 : 22;
      const bg = item.bg || (idx % 2 === 0 ? PALETTE.primaryAltBg : PALETTE.primaryBg);
      for (let ci = 1; ci <= 2; ci++) {
        const cell = row.getCell(ci);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.font = { bold: item.bold || false, color: { argb: item.fg || 'FF1E293B' }, size: 10.5 };
        cell.border = { bottom: { style: 'thin', color: { argb: PALETTE.border } } };
        cell.alignment = { vertical: 'middle', horizontal: ci === 1 ? 'left' : 'center', indent: ci === 1 ? 1 : 0 };
        if (ci === 2 && item.numFmt) {
          cell.numFmt = item.numFmt;
        }
      }
    });
  }

  return wb;
}

export async function exportWorkbookToBuffer(prepared: StandardExportPreparedWorkbook): Promise<ArrayBuffer> {
  const wb = await buildExcelWorkbook(prepared);
  const buffer = await wb.xlsx.writeBuffer();
  // ExcelJS 4 writes pageSetUpPr before outlinePr, contrary to the OOXML
  // worksheet schema. Excel otherwise discards the entire affected worksheet.
  const { unzipSync, zipSync, strFromU8, strToU8 } = await import('fflate');
  const entries = unzipSync(new Uint8Array(buffer));
  for (const name of Object.keys(entries)) {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) continue;
    const xml = strFromU8(entries[name]);
    const corrected = xml.replace(
      /(<pageSetUpPr\b[^>]*\/>)(<outlinePr\b[^>]*\/>)/g,
      '$2$1'
    );
    if (corrected !== xml) entries[name] = strToU8(corrected);
  }
  const zip = zipSync(entries, { level: 6 });
  return zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
}

export async function downloadPreparedStandardExport(prepared: StandardExportPreparedWorkbook): Promise<string> {
  const buffer = await exportWorkbookToBuffer(prepared);
  const fileName = buildExportFileName(prepared);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return fileName;
}
