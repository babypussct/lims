import * as XLSX from 'xlsx';
import type { ArchiveFilter, ArchiveGeneration } from './qc-spike-repository';
import { queryArchive } from './qc-spike-repository';
import type { QcSpikeRecord } from './qc-spike-record';

export interface QcSpikeExportRow {
  requestId: string;
  batchCode: string;
  analysisDate: string;
  sopId: string;
  sopName: string;
  sopVersion: string;
  form: string;
  spikeName: string;
  matrixVariant: string;
  qcMatrixId: string;
  spikeLevel: string;
  spikeUnit: string;
  analyteId: string;
  sourceColumn: string;
  rawValue: string;
  normalizedValue: number | null;
  invalidReason: string;
  inventory: string;
  inventoryReason: string;
  sourceRevision: string;
  qcRevision: string;
  capturedAt: string;
}

export interface QcSpikeExportProvenance {
  generation: number;
  manifestHash: string;
  complete: boolean;
  baselineReady: boolean;
  exportedAt: string;
  filterStart: string;
  filterEnd: string;
  filterSopId: string;
  totalArchiveRecords: number;
  matchedRecords: number;
  exportedRows: number;
}

const FORMULA_TRIGGER_RE = /^[\s]*[=+\-@\t\r]/;

/**
 * Neutralize CSV/Excel formula injection (DDE / =CMD / + / - / @ / tab / CR)
 * while keeping real finite numbers untouched as numeric values when appropriate.
 */
export function sanitizeSpreadsheetText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (!text) return '';
  return FORMULA_TRIGGER_RE.test(text) ? `'${text}` : text;
}

export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const safe = sanitizeSpreadsheetText(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildQcSpikeExportData(
  generation: ArchiveGeneration,
  filter: ArchiveFilter = {},
  exportedAt = new Date().toISOString(),
): { rows: QcSpikeExportRow[]; provenance: QcSpikeExportProvenance } {
  const result = queryArchive(generation, filter);
  const sorted = [...result.records].sort((a, b) =>
    (a.run.analysisDate ?? '').localeCompare(b.run.analysisDate ?? '') || a.run.id.localeCompare(b.run.id));

  const rows: QcSpikeExportRow[] = [];
  for (const record of sorted) {
    rows.push(...rowsForRecord(record));
  }

  return {
    rows,
    provenance: {
      generation: generation.generation,
      manifestHash: generation.manifestHash,
      complete: result.complete,
      baselineReady: result.baselineReady,
      exportedAt,
      filterStart: filter.start ?? '',
      filterEnd: filter.end ?? '',
      filterSopId: filter.sopId ?? '',
      totalArchiveRecords: generation.count,
      matchedRecords: result.records.length,
      exportedRows: rows.length,
    },
  };
}

function rowsForRecord(record: QcSpikeRecord): QcSpikeExportRow[] {
  const base = {
    requestId: record.run.id,
    batchCode: record.run.inputs.batchCode || record.run.id,
    analysisDate: record.run.analysisDate ?? '',
    sopId: record.run.sopId,
    sopName: record.run.sopName,
    sopVersion: record.run.sopVersion == null ? '' : String(record.run.sopVersion),
    form: record.snapshot?.form ?? '',
    spikeName: record.snapshot?.name ?? '',
    matrixVariant: record.snapshot?.matrixVariant ?? '',
    qcMatrixId: record.snapshot?.context[0] ?? '',
    spikeLevel: record.snapshot?.context[1] ?? '',
    spikeUnit: record.snapshot?.context[2] ?? '',
    inventory: record.inventory,
    inventoryReason: record.reason ?? '',
    sourceRevision: record.sourceRevision ?? '',
    qcRevision: record.qcRevision,
    capturedAt: record.capturedAt,
  };

  if (!record.snapshot || record.snapshot.cells.length === 0) {
    return [{
      ...base,
      analyteId: '',
      sourceColumn: '',
      rawValue: '',
      normalizedValue: null,
      invalidReason: record.reason ?? '',
    }];
  }

  return record.snapshot.cells.map(cell => {
    const rawVal = Object.hasOwn(record.rawQc, cell.sourceColumn)
      ? record.rawQc[cell.sourceColumn]
      : record.rawQc[cell.id];
    return {
      ...base,
      analyteId: cell.id,
      sourceColumn: cell.sourceColumn,
      rawValue: rawVal === null || rawVal === undefined ? '' : String(rawVal),
      normalizedValue: cell.value,
      invalidReason: cell.reason ?? '',
    };
  });
}

const CSV_HEADERS: readonly (keyof QcSpikeExportRow)[] = [
  'analysisDate', 'batchCode', 'requestId', 'sopId', 'sopName', 'sopVersion', 'form',
  'spikeName', 'matrixVariant', 'qcMatrixId', 'spikeLevel', 'spikeUnit',
  'analyteId', 'sourceColumn', 'rawValue', 'normalizedValue', 'invalidReason',
  'inventory', 'inventoryReason', 'sourceRevision', 'qcRevision', 'capturedAt',
];

/** Export verified archive records + provenance header to UTF-8 BOM RFC-4180 CSV. */
export function exportQcSpikeCsv(
  generation: ArchiveGeneration,
  filter: ArchiveFilter = {},
  exportedAt = new Date().toISOString(),
): { csv: string; provenance: QcSpikeExportProvenance; rowCount: number } {
  const { rows, provenance } = buildQcSpikeExportData(generation, filter, exportedAt);
  const lines: string[] = [
    `# QC_SPIKE_ARCHIVE_EXPORT generation=${provenance.generation} manifestHash=${provenance.manifestHash} complete=${provenance.complete} baselineReady=${provenance.baselineReady} exportedAt=${provenance.exportedAt} range=${provenance.filterStart}..${provenance.filterEnd} sop=${sanitizeSpreadsheetText(provenance.filterSopId)} matchedRuns=${provenance.matchedRecords} rows=${provenance.exportedRows}`,
    CSV_HEADERS.join(','),
  ];
  for (const row of rows) {
    lines.push(CSV_HEADERS.map(col => sanitizeCsvCell(row[col])).join(','));
  }
  return {
    csv: '\uFEFF' + lines.join('\r\n'),
    provenance,
    rowCount: rows.length,
  };
}

/** Export verified archive records + separate Metadata_Provenance sheet to XLSX bytes. */
export function exportQcSpikeXlsx(
  generation: ArchiveGeneration,
  filter: ArchiveFilter = {},
  exportedAt = new Date().toISOString(),
): { bytes: Uint8Array; provenance: QcSpikeExportProvenance; rowCount: number } {
  const { rows, provenance } = buildQcSpikeExportData(generation, filter, exportedAt);
  const safeRows = rows.map(row => ({
    analysisDate: sanitizeSpreadsheetText(row.analysisDate),
    batchCode: sanitizeSpreadsheetText(row.batchCode),
    requestId: sanitizeSpreadsheetText(row.requestId),
    sopId: sanitizeSpreadsheetText(row.sopId),
    sopName: sanitizeSpreadsheetText(row.sopName),
    sopVersion: sanitizeSpreadsheetText(row.sopVersion),
    form: sanitizeSpreadsheetText(row.form),
    spikeName: sanitizeSpreadsheetText(row.spikeName),
    matrixVariant: sanitizeSpreadsheetText(row.matrixVariant),
    qcMatrixId: sanitizeSpreadsheetText(row.qcMatrixId),
    spikeLevel: sanitizeSpreadsheetText(row.spikeLevel),
    spikeUnit: sanitizeSpreadsheetText(row.spikeUnit),
    analyteId: sanitizeSpreadsheetText(row.analyteId),
    sourceColumn: sanitizeSpreadsheetText(row.sourceColumn),
    rawValue: sanitizeSpreadsheetText(row.rawValue),
    normalizedValue: row.normalizedValue,
    invalidReason: sanitizeSpreadsheetText(row.invalidReason),
    inventory: sanitizeSpreadsheetText(row.inventory),
    inventoryReason: sanitizeSpreadsheetText(row.inventoryReason),
    sourceRevision: sanitizeSpreadsheetText(row.sourceRevision),
    qcRevision: sanitizeSpreadsheetText(row.qcRevision),
    capturedAt: sanitizeSpreadsheetText(row.capturedAt),
  }));

  const wb = XLSX.utils.book_new();
  const dataSheet = XLSX.utils.json_to_sheet(safeRows, { header: [...CSV_HEADERS] });
  const metaRows = Object.entries(provenance).map(([key, value]) => ({
    field: key,
    value: typeof value === 'number' || typeof value === 'boolean' ? value : sanitizeSpreadsheetText(value),
  }));
  const metaSheet = XLSX.utils.json_to_sheet(metaRows);
  XLSX.utils.book_append_sheet(wb, dataSheet, 'QC_Spike_Data');
  XLSX.utils.book_append_sheet(wb, metaSheet, 'Metadata_Provenance');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return {
    bytes: new Uint8Array(out),
    provenance,
    rowCount: rows.length,
  };
}
