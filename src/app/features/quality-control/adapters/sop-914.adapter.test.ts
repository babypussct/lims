import assert from 'node:assert/strict';
import test from 'node:test';
import { previewSop914, Sop914PreviewConfig, Sop914PreviewSource } from './sop-914.adapter';

// Synthetic fixture built from documented compact-form fields; not production data.
const config: Sop914PreviewConfig = {
  mode: 'SIMULATION', version: 'compact-trial-1', sopId: 'fixture-sop-914',
  form: 'COMPACT', qcMatrixId: 'fixture-qc-matrix', analytes: ['fipronil', 'chlorpyrifos'],
};
const source: Sop914PreviewSource = {
  requestId: 'run-1', sopId: config.sopId, draftSopId: config.sopId, sourceRevision: 'r1',
  analysisDate: '2026-12-01', sopVersion: 1,
  resultData: {
    QC_BLANK: { loSo: '1.7', kqFip: '0', kqClp: 'ND' },
    QC_SPIKE: { loSo: '1.8', kqFip: '4.2', kqClp: '<LOQ' },
    QC_FINAL: { loSo: '1.8', kqFip: 99 },
    QC_SPIKE_1: { loSo: '1.8', kqFip: 88 },
    A001: { kqFip: 100, kqClp: 100 },
  },
};

test('Spike-only mapping preserves concentrations, censored values and stable source identifiers', () => {
  const before = JSON.stringify(source);
  const result = previewSop914(source, config);
  assert.equal(result.mode, 'SIMULATION');
  assert.equal(result.points.length, 2);
  assert.deepEqual(result.points.map(p => p.value), [4.2, null]);
  assert.deepEqual(result.points.map(p => p.validity), ['VALID', 'INVALID_DATA']);
  assert.equal(new Set(result.points.map(p => p.id)).size, 2);
  assert.equal(new Set(result.points.map(p => p.seriesId)).size, 2);
  assert.deepEqual(previewSop914({ ...source, sourceRevision: 'r2' }, config).points.map(p => p.id), result.points.map(p => p.id));
  assert.notEqual(previewSop914(source, { ...config, qcMatrixId: 'other' }).points[0].seriesId, result.points[0].seriesId);
  assert.equal(JSON.stringify(source), before);
});

test('missing provenance or merged-run ownership fails closed', () => {
  assert.equal(previewSop914(source, { ...config, qcMatrixId: '' }).points.length, 0);
  assert.equal(previewSop914({ ...source, analysisDate: '2026-02-31' }, config).points.length, 0);
  assert.equal(previewSop914({ ...source, parentMasterId: 'master' }, config).reason, 'MERGED_RUN_UNCONFIRMED');
  assert.equal(previewSop914({ ...source, isVirtualMaster: true }, config).reason, 'MERGED_RUN_UNCONFIRMED');
});

test('legacy columns are explicit and conflicting values cannot produce a valid observation', () => {
  const result = previewSop914({ ...source, resultData: {
    QC_SPIKE: { fipronil: '5.1', chlorpyrifos: '4.8', kqClp: '4.6' },
  } }, config);
  assert.equal(result.points[0].value, 5.1);
  assert.equal(result.points[0].sourceColumn, 'fipronil');
  assert.equal(result.points[1].reason, 'CONFLICTING_LEGACY_VALUE');
});

test('only the exact QC_SPIKE row is tracked, including measured zero', () => {
  const other: Record<string, Readonly<Record<string, unknown>>> = { ...source.resultData, QC_CHECK_SAMPLE: { kqFip: 7 } };
  delete other['QC_SPIKE'];
  const missing = previewSop914({ ...source, resultData: other }, config);
  assert.deepEqual(missing.points, []);
  assert.equal(missing.reason, 'MISSING_QC_SPIKE');
  const { points } = previewSop914({ ...source, resultData: { ...other, QC_SPIKE: { kqFip: '0' } } }, config);
  assert.ok(points.every(p => p.sourceQcId === 'QC_SPIKE' && p.key.qcType === 'QC_SPIKE'));
  assert.equal(points[0].value, 0);
  assert.equal(points[1].reason, 'MISSING');
});