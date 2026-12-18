import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { projectQcSpike } from './qc-spike-projector';
import type { ArchiveGeneration } from './qc-spike-repository';
import {
  exportQcSpikeCsv,
  exportQcSpikeXlsx,
  sanitizeCsvCell,
  sanitizeSpreadsheetText,
} from './qc-spike-export';

const STAMP = '2026-12-17T10:00:00Z';

test('ST15 spreadsheet sanitizer neutralizes CSV/Excel formula injection while preserving numbers and Unicode', () => {
  assert.equal(sanitizeSpreadsheetText('=CMD|" /C calc"!A0'), "'=CMD|\" /C calc\"!A0");
  assert.equal(sanitizeSpreadsheetText('+1+2'), "'+1+2");
  assert.equal(sanitizeSpreadsheetText('-SUM(A1:A5)'), "'-SUM(A1:A5)");
  assert.equal(sanitizeSpreadsheetText('@HYPERLINK("http://evil")'), "'@HYPERLINK(\"http://evil\")");
  assert.equal(sanitizeSpreadsheetText('  =1+1'), "'  =1+1");
  assert.equal(sanitizeSpreadsheetText('\t=1'), "'\t=1");
  assert.equal(sanitizeSpreadsheetText('Mẫu kiểm nghiệm Tiếng Việt µg/kg'), 'Mẫu kiểm nghiệm Tiếng Việt µg/kg');
  assert.equal(sanitizeCsvCell(0), '0');
  assert.equal(sanitizeCsvCell(-1.5), '-1.5');
  assert.equal(sanitizeCsvCell('a, "b"'), '"a, ""b"""');
});

test('ST15 full and range CSV/XLSX exports include provenance metadata, Unicode, zero values and formula protection', async () => {
  const rec1 = await projectQcSpike('app', {
    id: 'run-1', sopId: 'SOP-01', sopName: 'SOP-01 Fipronil Tiếng Việt', status: 'completed',
    analysisDate: '2026-12-10', inputs: { batchCode: '=EVIL_BATCH', loai_mau: '' },
  }, {
    kind: 'PRESENT',
    draft: {
      id: 'run-1', requestId: 'run-1', sopId: 'SOP-01', sopName: 'SOP-01 Fipronil Tiếng Việt',
      status: 'completed', page1Data: { spikeName: '+Spike 5µg/kg' },
      resultData: { QC_SPIKE: { kqFip: 0, kqClp: 'KPH' } }, updatedAt: STAMP, updatedBy: 'u',
    },
    verifiedSourceRevision: STAMP,
  }, STAMP);

  const rec2 = await projectQcSpike('app', {
    id: 'run-2', sopId: 'SOP-03', sopName: 'Trifluralin', status: 'completed',
    analysisDate: '2026-12-18', inputs: { batchCode: 'B-2', loai_mau: '' },
  }, {
    kind: 'PRESENT',
    draft: {
      id: 'run-2', requestId: 'run-2', sopId: 'SOP-03', sopName: 'Trifluralin',
      status: 'completed', page1Data: { spikeName: 'Spike T' },
      resultData: { QC_SPIKE: { kqTrifluralin: 4.25 } }, updatedAt: STAMP, updatedBy: 'u',
    },
    verifiedSourceRevision: STAMP,
  }, STAMP);

  const gen: ArchiveGeneration = {
    generation: 7,
    manifestHash: 'a'.repeat(64),
    complete: true,
    count: 2,
    records: [rec1, rec2],
  };

  // Full CSV export
  const fullCsv = exportQcSpikeCsv(gen, {}, STAMP);
  assert.equal(fullCsv.csv.startsWith('\uFEFF# QC_SPIKE_ARCHIVE_EXPORT generation=7'), true);
  assert.equal(fullCsv.provenance.matchedRecords, 2);
  assert.equal(fullCsv.rowCount, 3); // 2 cells in rec1 + 1 cell in rec2
  assert.match(fullCsv.csv, /'=EVIL_BATCH/);
  assert.match(fullCsv.csv, /'\+Spike 5µg\/kg/);
  assert.match(fullCsv.csv, /CENSORED/);

  // Range-filtered CSV export
  const rangedCsv = exportQcSpikeCsv(gen, { start: '2026-12-15', end: '2026-12-20' }, STAMP);
  assert.equal(rangedCsv.provenance.matchedRecords, 1);
  assert.equal(rangedCsv.rowCount, 1);
  assert.doesNotMatch(rangedCsv.csv, /EVIL_BATCH/);

  // Full XLSX export with 2 sheets (QC_Spike_Data + Metadata_Provenance)
  const fullXlsx = exportQcSpikeXlsx(gen, {}, STAMP);
  assert.equal(fullXlsx.rowCount, 3);
  const wb = XLSX.read(fullXlsx.bytes, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['QC_Spike_Data', 'Metadata_Provenance']);
  const dataRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['QC_Spike_Data']);
  assert.equal(dataRows.length, 3);
  assert.equal(dataRows[0]['batchCode'], "'=EVIL_BATCH");
  assert.equal(dataRows[0]['spikeName'], "'+Spike 5µg/kg");
  assert.equal(dataRows[0]['normalizedValue'], 0);
  const metaRows = XLSX.utils.sheet_to_json<{ field: string; value: unknown }>(wb.Sheets['Metadata_Provenance']);
  assert.equal(metaRows.find(r => r.field === 'generation')?.value, 7);
  assert.equal(metaRows.find(r => r.field === 'manifestHash')?.value, 'a'.repeat(64));
  assert.equal(metaRows.find(r => r.field === 'complete')?.value, true);
});
