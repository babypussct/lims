import assert from 'node:assert/strict';
import test from 'node:test';
import { QcBaselineInput, QcTrialConfiguration } from '../models/qc.models';
import { previewBaseline, studentFactor } from './shewhart-statistics';

const config: QcTrialConfiguration = {
  version: 'trial-1', mode: 'SIMULATION', confidence: 0.997, degreesOfFreedom: 19,
  zoneA: 'EXCLUSIVE', zoneB: 'EXCLUSIVE',
};
const points: QcBaselineInput[] = Array.from({ length: 20 }, (_, i) => ({
  id: String(i), sourceRevision: '1', seriesId: 'series',
  analysisDate: '2026-12-01', value: i, validity: 'VALID', subgroupSd: 2,
}));

test('Student quantile agrees with reference values at 95% central confidence', () => {
  for (const [df, expected] of [[1, 12.706204736], [5, 2.570581836], [19, 2.093024054], [30, 2.042272456]]) {
    assert.ok(Math.abs(studentFactor(0.95, df) - expected) < 1e-8);
  }
  // df=1 is exactly Cauchy: t = tan(pi * confidence / 2).
  assert.ok(Math.abs(studentFactor(0.997, 1) - Math.tan(Math.PI * 0.997 / 2)) < 1e-8);
  assert.ok(Number.isNaN(studentFactor(1, 19)));
  assert.ok(Number.isNaN(studentFactor(0.997, 0)));
});

test('19 points collect, 20 points produce immutable simulation limits', () => {
  assert.equal(previewBaseline(points.slice(1), config).status, 'COLLECTING');
  const preview = previewBaseline(points, config);
  assert.equal(preview.status, 'PENDING_APPROVAL');
  assert.equal(preview.mode, 'SIMULATION');
  assert.equal(preview.count, 20);
  assert.ok(Math.abs((preview.limits?.cl ?? NaN) - 9.5) < 1e-12);
  assert.equal(preview.limits?.sigma, 2);
  assert.ok(Math.abs((preview.sampleSd ?? 0) - Math.sqrt(35)) < 1e-12);
  assert.equal(preview.sourcePoints[0].id, '0');
  assert.ok(Object.isFrozen(preview.limits));
  assert.ok(Object.isFrozen(preview.sourcePoints[0]));
  assert.deepEqual(previewBaseline([...points].reverse(), config), preview);
  const before = JSON.stringify(preview);
  previewBaseline([...points, { ...points[0], id: '20', value: 99 }], config);
  assert.equal(JSON.stringify(preview), before);
});

test('missing subgroup SD, zero SD, nonfinite values, duplicate or mixed series fail closed', () => {
  const replaceFirst = (changes: Partial<QcBaselineInput>) => [{ ...points[0], ...changes }, ...points.slice(1)];
  for (const changes of [
    { value: null }, { value: NaN }, { value: Infinity }, { subgroupSd: null },
    { subgroupSd: -1 }, { seriesId: 'other' }, { id: '1' }, { analysisDate: '2026-02-31' },
  ]) {
    assert.equal(previewBaseline(replaceFirst(changes), config).status, 'INVALID_DATA');
  }
  assert.equal(previewBaseline(points.map(p => ({ ...p, subgroupSd: 0 })), config).status, 'INVALID_DATA');
  assert.equal(previewBaseline(points.map(p => ({ ...p, value: 1 })), config).status, 'INVALID_DATA');
  assert.equal(previewBaseline(replaceFirst({ validity: 'EXCLUDED' }), config).count, 19);
});

test('99.7% two-sided reference, df=19, with unequal subgroup SDs (simulation)', () => {
  // Independent integral: x = sqrt(19) tan(theta), density proportional to cos(theta)^18.
  const preview = previewBaseline(points.map((p, i) => ({ ...p, subgroupSd: 1 + i % 3 })), config);
  assert.ok(preview.limits);
  const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-10);
  close(preview.studentFactor!, 3.400657786284374);
  close(preview.limits.sigma, 1.95);
  close(preview.limits.lcl, 2.86871731674547);
  close(preview.limits.ucl, 16.13128268325453);
});
