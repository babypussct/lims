import { studentFactor } from './shewhart-statistics';
import test from 'node:test';
import assert from 'node:assert/strict';
import { AMOZ_CENTRAL_MASS, baselineKey, emptyEdits, validEdits, BatchSpike, chartHistory, groupHistory, HistoryRun } from './spike-history';
import { savedSpike } from '../adapters/results-spike';
import { ANGULAR_SOP_CONFIG } from '../../results/config/sop-configs';

function fixture(sopId = 'trifluralin-gcms') {
  const form = ANGULAR_SOP_CONFIG[sopId];
  const fields = form.compounds ?? Object.keys(form.columns).filter(k => k.startsWith('kq'));
  const runs: HistoryRun[] = [];
  const data = new Map<string, BatchSpike>();
  for (let i = 1; i <= 23; i++) {
    const id = String(i);
    const run = { id, analysisDate: '2026-12-' + id.padStart(2, '0'), sopId, sopName: sopId, status: 'completed' as const };
    runs.push(run);
    const row = Object.fromEntries(fields.map(k => [k, i === 21 ? 99 : i === 22 ? 'ND' : i % 2]));
    data.set(id, savedSpike(run, { ...run, requestId: id, updatedAt: 'r1', updatedBy: 'test',
      resultData: { QC_SPIKE: row, QC_FINAL: { kqTrifluralin: 999 } }, page1Data: {} }));
  }
  return { runs, data, fields };
}

test('all configured SOP forms build one chronological chart per analyte, deduplicate and preserve gaps', () => {
  for (const key of Object.keys(ANGULAR_SOP_CONFIG)) {
    const { runs, data, fields } = fixture(key);
    const groups = groupHistory([...runs.reverse(), runs[0]], data);
    assert.equal(groups.length, fields.length);
    for (const group of groups) {
      const chart = chartHistory(group.points);
      assert.equal(chart.count, 22);
      assert.equal(chart.rows.length, 23);
      assert.equal(chart.rows[0].point.id, '1');
      assert.equal(chart.limits?.cl, 0.5);
      assert.equal(chart.rows[20].hits[0].rule, 'R1');
      assert.equal(chart.rows[21].point.value, null);
      assert.equal(chart.rows[22].hits.length, 0);
      assert.deepEqual(chart.limits, chartHistory(group.points.slice(0, 20)).limits);
      assert.equal(chartHistory(group.points.slice(0, 19)).limits, undefined);
    }
  }
});

test('split by SOP version, material and level, exclude drafts, deleted and merged runs', () => {
  const { runs, data } = fixture();
  runs[0].sopVersion = 2;
  data.get('2')!.name = 'other';
  data.get('3')!.context = ['water', '5', 'ppb'];
  runs[3].status = 'draft';
  runs[4]._isDeleted = true;
  runs[5].isVirtualMaster = true;
  runs[6].parentMasterId = 'master';
  data.get('8')!.status = 'draft';
  const groups = groupHistory(runs, data);
  assert.deepEqual(groups.map(s => s.points.length).sort((a,b) => a-b), [1, 1, 1, 15]);
});

test('invalid parameters and missing source revision suppress limits', () => {
  const { runs, data } = fixture();
  const points = groupHistory(runs, data)[0].points;
  assert.equal(chartHistory(points, { ...emptyEdits(), sigma: 0 }).limits, undefined);
  assert.ok(Math.abs(chartHistory(points).referenceMean! - 0.5) < 1e-10);
  assert.equal(chartHistory(points.slice(0, 19)).referenceMean, undefined);
  assert.equal(chartHistory(points, { ...emptyEdits(), df: 0 }).limits, undefined);
  data.get('1')!.revision = '';
  assert.equal(chartHistory(groupHistory(runs, data)[0].points).limits, undefined);
});


test('embedded AMOZ workbook uses TINV(2*0.003,83), distinct from a 99.7% central interval', () => {
  const t = studentFactor(AMOZ_CENTRAL_MASS, 83);
  assert.ok(Math.abs(t - 2.8202777555304945) < 1e-12);
  const cl = 0.10490909090909092;
  const s = 0.002948034784548698;
  assert.ok(Math.abs(cl + t * s - 0.11322336783448375) < 1e-12);
  assert.ok(Math.abs(cl - t * s - 0.0965948139836981) < 1e-12);
});

test('20 numeric points activate automatic limits, incomplete history and zero variance do not', () => {
  const { runs, data } = fixture();
  const points = groupHistory(runs, data)[0].points.slice(0, 20);
  const c = chartHistory(points);
  assert.equal(c.df, 18);
  assert.ok(Math.abs(c.sampleSd! - Math.sqrt(5/19)) < 1e-12);
  assert.ok(Math.abs(c.t! - 3.113457958242207) < 1e-10);
  assert.ok(Math.abs(c.limits!.ucl - (0.5 + c.t! * Math.sqrt(5/19))) < 1e-12);
  assert.equal(chartHistory(points, emptyEdits(), false).limits, undefined);
  assert.equal(chartHistory(points.map(p => ({ ...p, value: 2 }))).limits, undefined);
  assert.equal(chartHistory(points.map((p, i) => i ? p : { ...p, value: null })).limits, undefined);
});

test('manual edits are isolated from raw measurements, refresh and account scope', () => {
  const { runs, data } = fixture();
  const group = groupHistory(runs, data)[0];
  const key = baselineKey('app', 'user', group);
  const before = chartHistory(group.points);
  const edit = emptyEdits();
  edit.values[0] = 0;
  const corrected = chartHistory(group.points, edit);
  assert.ok(Math.abs(corrected.limits!.cl - 0.45) < 1e-12);
  assert.equal(corrected.rows[0].plotted, 0);
  assert.equal(corrected.rows[0].point.value, 1);
  assert.notEqual(corrected.sampleSd, before.sampleSd);
  edit.df = 83;
  edit.sigma = 2;
  assert.equal(chartHistory(group.points, edit).limits!.sigma, 2);
  assert.deepEqual(chartHistory(group.points), before);
  assert.equal(validEdits({ ...edit, df: 1.2 }), false);
  assert.equal(validEdits({ ...edit, values: [] }), false);
  assert.notEqual(baselineKey('app', 'other', group), key);
  assert.notEqual(baselineKey('app', 'user', { ...group, id: 'other' }), key);
  data.get('23')!.revision = 'r2';
  assert.equal(baselineKey('app', 'user', groupHistory(runs, data)[0]), key);
  data.get('1')!.revision = 'r2';
  assert.notEqual(baselineKey('app', 'user', groupHistory(runs, data)[0]), key);
});

