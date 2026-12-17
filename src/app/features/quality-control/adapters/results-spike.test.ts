import assert from 'node:assert/strict';
import test from 'node:test';
import { ANGULAR_SOP_CONFIG, SOP_ID_MAP } from '../../results/config/sop-configs';
import { readSpike, savedSpike } from './results-spike';

for (const [sopId, key] of [...Object.entries(SOP_ID_MAP),
  ...Object.keys(ANGULAR_SOP_CONFIG).map(k => [k, k]), ['9.14-tbvtv-gcmsms', 'tbvtv-thuc-pham-gcmsms-rut-gon']]) {
  test('Spike from analysis results ' + sopId + ' / ' + key, () => {
    const form = ANGULAR_SOP_CONFIG[key];
    const fields = form.compounds ?? Object.keys(form.columns).filter(k => k.startsWith('kq'));
    const row = Object.fromEntries(fields.map((field, i) => [field, i]));
    const run = { id: 'run', sopId, analysisDate: '2026-12-17' };
    const draft = { ...run, requestId: run.id, sopName: key, status: 'completed' as const,
      updatedAt: '2026-12-17T10:00:00Z', updatedBy: 'fixture',
      page1Data: { printFormType: key.endsWith('rut-gon') ? 'formRutGon' : 'formDayDu' },
      resultData: { QC_SPIKE: { ...row, loSo: 1111 }, QC_FINAL: { ...row }, sample: row } };
    const context = { level: 2, unit: 'fixture-unit', qcMatrixId: 'fixture' };
    const result = readSpike(run, draft, context);
    assert.ok(fields.length);
    assert.deepEqual(savedSpike(run, draft).cells.map(c => c.value), fields.map((_, i) => i));
    assert.deepEqual(result.points.map(p => p.value), fields.map((_, i) => i));
    assert.ok(result.points.every(p => p.key.sopId === sopId && p.sourceQcId === 'QC_SPIKE'
      && p.key.level === '2 fixture-unit' && p.key.unit === context.unit));
    assert.throws(() => readSpike(run, { ...draft, requestId: 'other' }, context), /RUN_MISMATCH/);
    assert.equal(readSpike(run, { ...draft, resultData: { QC_FINAL: row } }, context).points.length, 0);
  });
}

