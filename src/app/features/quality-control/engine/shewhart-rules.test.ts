import assert from 'node:assert/strict';
import test from 'node:test';
import { QcEvaluationObservation, QcTrialConfiguration } from '../models/qc.models';
import { evaluateShewhartPreview } from './shewhart-rules';

const config: QcTrialConfiguration = {
  version: 'trial-1', mode: 'SIMULATION', confidence: 0.997, degreesOfFreedom: 19,
  zoneA: 'EXCLUSIVE', zoneB: 'EXCLUSIVE',
};
const limits = { cl: 10, lcl: 7, ucl: 13, sigma: 1 };
const observations = (values: (number | null)[]): QcEvaluationObservation[] => values.map((value, i) => ({
  id: String(i).padStart(2, '0'), sourceRevision: 'rev-1', seriesId: 'series',
  baselineVersion: '1', analysisDate: '2026-12-01', value,
  validity: value === null ? 'INVALID_DATA' : 'VALID',
}));
const evaluate = (values: (number | null)[]) => evaluateShewhartPreview(observations(values), limits, config);
const rules = (values: (number | null)[]) => evaluate(values).ruleHits.map(hit => hit.rule);

test('R1 is strictly outside either control limit', () => {
  assert.deepEqual(rules([13.01]), ['R1']);
  assert.deepEqual(rules([6.99]), ['R1']);
  assert.deepEqual(rules([13]), []);
  assert.deepEqual(rules([7]), []);
});

test('R2 and R3 require the appropriate zone on the same side', () => {
  for (const side of [-1, 1]) {
    const transform = (offsets: number[]) => offsets.map(x => 10 + side * x);
    assert.ok(rules(transform([2.1, 0, 2.5])).includes('R2'));
    assert.ok(!rules(transform([2.1, 0, -2.5])).includes('R2'));
    assert.ok(rules(transform([1.5, 1.5, 0, 2, 1.1])).includes('R3'));
    assert.ok(!rules(transform([1.5, 1.5, 0, 2.1, 1.1])).includes('R3'));
    assert.ok(!rules(transform([2, 0, 2.1])).includes('R2'));
  }
  const inclusive = evaluateShewhartPreview(observations([12.5, 10, 14]), limits, { ...config, zoneA: 'INCLUSIVE_FARTHER' });
  assert.deepEqual(inclusive.ruleHits.map(hit => hit.rule), ['R1', 'R2']);
  const inclusiveB = evaluateShewhartPreview(observations([11.5, 11.5, 10, 12.1, 11.1]), limits,
    { ...config, zoneB: 'INCLUSIVE_FARTHER' });
  assert.ok(inclusiveB.ruleHits.some(hit => hit.rule === 'R3'));
});

test('R4 and R5 on both sides, strict equalities and no false hits', () => {
  assert.deepEqual(rules([10.5, 10.5, 10.5, 10.5, 10.5, 10.5, 10.5]), ['R4']);
  assert.deepEqual(rules([9.5, 9.5, 9.5, 9.5, 9.5, 9.5, 9.5]), ['R4']);
  assert.ok(!rules([10.5, 10.5, 10, 10.5, 10.5, 10.5, 10.5]).includes('R4'));
  assert.ok(rules([9, 9.2, 9.4, 9.6, 9.8, 10]).includes('R5'));
  assert.ok(rules([11, 10.8, 10.6, 10.4, 10.2, 10]).includes('R5'));
  assert.ok(!rules([9, 9.2, 9.2, 9.6, 9.8, 10]).includes('R5'));
  assert.deepEqual(rules([9.5, 10.5, 9.5, 10.5, 9.5, 10.5, 10]), []);
});

test('multiple hits retain rule windows and stable source order', () => {
  const input = observations([10.3, 10.6, 11, 11.5, 12.1, 12.6, 13.1]);
  const result = evaluateShewhartPreview([...input].reverse(), limits, config);
  assert.deepEqual(result.ruleHits.map(hit => hit.rule), ['R1', 'R2', 'R4', 'R5']);
  assert.deepEqual(result.ruleHits.find(hit => hit.rule === 'R2')?.window.map(p => p.id), ['04', '05', '06']);
  assert.ok(result.ruleHits.every(hit => hit.window.every(p => p.sourceRevision === 'rev-1')));
});

test('missing data and baseline changes break a rule window; mixed series fail closed', () => {
  assert.equal(evaluate([null]).status, 'INVALID_DATA');
  assert.equal(evaluate([]).status, 'INSUFFICIENT_HISTORY');
  assert.ok(!rules([10.5, 10.5, 10.5, null, 10.5, 10.5, 10.5]).includes('R4'));
  const input = observations([10.5, 10.5, 10.5, 10.5, 10.5, 10.5, 10.5]);
  assert.deepEqual(evaluateShewhartPreview([...input.slice(0, 6), { ...input[6], baselineVersion: '2' }], limits, config).ruleHits, []);
  assert.equal(evaluateShewhartPreview([...input.slice(0, 6), { ...input[6], seriesId: 'other' }], limits, config).status, 'INVALID_DATA');
  assert.equal(evaluateShewhartPreview(input, { ...limits, sigma: 0 }, config).status, 'INVALID_DATA');
  assert.equal(evaluateShewhartPreview(input, { ...limits, ucl: 14 }, config).status, 'INVALID_DATA');
  assert.equal(evaluateShewhartPreview([input[0], input[0]], limits, config).status, 'INVALID_DATA');
});
