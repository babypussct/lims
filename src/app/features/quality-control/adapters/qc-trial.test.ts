import assert from 'node:assert/strict';
import test from 'node:test';
import { replayQcTrial, TrialBaseline, TrialEvent } from './qc-trial';
import { previewSpike } from './spike.adapter';
import { spikeMapping } from './results-spike';

const sopId = '9.14-tbvtv-gcmsms';
const context = { qcMatrixId: 'fixture', level: 5, unit: 'µg/kg' };
const mapping = { ...spikeMapping(sopId, context, true), analytes: ['fipronil'] };
function run(day: number, sequence = 1, value = day) {
  const requestId = String(day);
  return { requestId, sequence, state: 'FINAL' as const, baselineVersion: 'b1',
    source: { requestId, sopId, draftSopId: sopId, analysisDate: '2026-12-0' + day,
      sourceRevision: 'r' + sequence, resultData: { QC_SPIKE: { kqFip: value } } } };
}
const seriesId = previewSpike(run(1).source, mapping).points[0].seriesId;
const baseline: TrialBaseline = { seriesId, limits: { cl: 4, sigma: 2, lcl: -3, ucl: 11 },
  config: { version: 'trial', mode: 'SIMULATION', confidence: 0.997, degreesOfFreedom: 19,
    zoneA: 'EXCLUSIVE', zoneB: 'EXCLUSIVE' } };
const replay = (events: TrialEvent[]) => replayQcTrial(events, mapping, new Map([['b1', baseline]]));
const batch = [1, 2, 4, 5, 6].map(day => run(day));
const trend = (events: TrialEvent[]) => replay(events).rows.at(-1)?.evaluation?.ruleHits.some(h => h.rule === 'R5');

test('backfill, retry, draft and out-of-order replacement recompute downstream windows', () => {
  assert.equal(trend(batch), false);
  const all = [...batch, run(3)];
  assert.equal(trend(all), true);
  assert.deepEqual(replay([...all, run(3), { state: 'DRAFT', requestId: '3', sequence: 2 }]), replay(all));
  assert.equal(trend([run(3, 2, 5), ...all]), false);
  assert.equal(trend([...batch, { ...run(3), baselineVersion: 'other' }]), false);
  assert.equal(replay(all).rows.length, 6);
  assert.equal(replay(all).rows.filter(row => row.evaluation).length, 6);
});

test('tombstones, merged runs and conflicts cannot silently restore a previous point', () => {
  for (const state of ['DELETED', 'CANCELLED'] as const)
    assert.deepEqual(replay([{ state, requestId: '3', sequence: 2 }, run(3)]).rows, []);
  const merged = { ...run(3, 2), source: { ...run(3, 2).source, parentMasterId: 'master' } };
  assert.equal(replay([run(3), merged]).rejected[0].reason, 'MERGED_RUN_UNCONFIRMED');
  assert.throws(() => replay([run(3), run(3, 1, 99)]), /CONFLICTING_SEQUENCE/);
  assert.throws(() => spikeMapping('unknown', context), /UNSUPPORTED_SOP/);
});

