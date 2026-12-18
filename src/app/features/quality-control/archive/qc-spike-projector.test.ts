import assert from 'node:assert/strict';
import test from 'node:test';
import { ANGULAR_SOP_CONFIG, SOP_ID_MAP } from '../../results/config/sop-configs';
import { savedSpike } from '../adapters/results-spike';
import { chartHistory, groupHistory, type HistoryRun } from '../engine/spike-history';
import { sharedSource } from '../spike-baseline.store';
import type { AnalysisResultDraft } from '../../../core/models/analysis-result.model';
import { archivedSnapshot, canonicalJson, stableRunKey, verifyQcRecord } from './qc-spike-record';
import { projectQcSpike } from './qc-spike-projector';

const stamp = '2026-12-17T10:00:00Z';
const next = '2026-12-18T10:00:00Z';
function fixture(sopId = 'fipronil-gcmsms', key = sopId) {
  const run: HistoryRun = { id: 'run', sopId, sopName: key, status: 'completed', analysisDate: '2026-12-17',
    sopVersion: 1, inputs: { batchCode: 'B1', privateField: 'must not copy' } };
  const draft: AnalysisResultDraft = { id: run.id, requestId: run.id, sopId, sopName: key, status: 'completed',
    updatedAt: stamp, updatedBy: 'fixture', page1Data: { printFormType: key.endsWith('rut-gon') ? 'formRutGon' : 'standard',
      analyst: 'must not copy' }, resultData: {} };
  return { run, draft };
}
const project = (run: HistoryRun, draft: AnalysisResultDraft, revision: string | null = stamp, capturedAt = stamp) =>
  projectQcSpike('fixture', run, { kind: 'PRESENT', draft, verifiedSourceRevision: revision }, capturedAt);

for (const [sopId, key] of [...Object.entries(SOP_ID_MAP),
  ...Object.keys(ANGULAR_SOP_CONFIG).map(k => [k, k]), ['9.14-tbvtv-gcmsms', 'tbvtv-thuc-pham-gcmsms-rut-gon']]) {
  test('archive parity: ' + sopId + ' / ' + key, async () => {
    const { run, draft } = fixture(sopId, key);
    const form = ANGULAR_SOP_CONFIG[key];
    const fields = form.compounds ?? Object.keys(form.columns).filter(k => k.startsWith('kq'));
    draft.resultData = { QC_SPIKE: { ...Object.fromEntries(fields.map((field, i) => [field, i])), loSo: 123 },
      QC_FINAL: { confidential: true }, sample: { confidential: true } };
    const record = await project(run, draft);
    assert.equal(record.inventory, 'ELIGIBLE');
    await verifyQcRecord(JSON.parse(JSON.stringify(record)), 'fixture');
    const original = savedSpike(run, draft);
    assert.deepEqual(archivedSnapshot(record), original);
    assert.deepEqual(groupHistory([record.run], new Map([[run.id, archivedSnapshot(record)!]])),
      groupHistory([run], new Map([[run.id, original]])));
    assert.equal(Object.hasOwn(record.rawQc, 'loSo'), false);
    assert.equal(Object.hasOwn(record.rawPage, 'analyst'), false);
    assert.equal(Object.hasOwn(record.run.inputs, 'privateField'), false);
  });
}

test('canonical serialization, raw values, revision changes and baseline source identity', async () => {
  assert.equal(canonicalJson({ b: 0, a: null, c: undefined }), '{"a":null,"b":0}');
  assert.throws(() => canonicalJson([undefined]), /INVALID_CANONICAL_VALUE/);
  assert.throws(() => canonicalJson(Infinity), /INVALID_CANONICAL_VALUE/);
  const [sopId, key] = Object.entries(SOP_ID_MAP)[0];
  const { run, draft } = fixture(sopId, key);
  const form = ANGULAR_SOP_CONFIG[key];
  const fields = form.compounds ?? Object.keys(form.columns).filter(k => k.startsWith('kq'));
  const values = [0, 'ND', null, 'KPH'];
  draft.resultData.QC_SPIKE = Object.fromEntries(fields.map((field, i) => [field, values[i % values.length]]));
  const first = await project(run, draft);
  const second = await project(run, { ...draft, updatedBy: 'other', updatedAt: next }, next, next);
  assert.equal(first.qcRevision, second.qcRevision);
  assert.equal(archivedSnapshot(first)?.revision, stamp);
  assert.equal(archivedSnapshot(second)?.revision, next);
  assert.equal(first.rawQc[fields[0]], 0);
  assert.equal(first.snapshot?.cells[0].value, 0);
  assert.equal(stableRunKey(first), stableRunKey(second));
  assert.notEqual((await project({ ...run, analysisDate: '2026-12-18' }, draft)).qcRevision, first.qcRevision);
  assert.notEqual((await project(run, { ...draft, resultData: { QC_SPIKE: {} } })).qcRevision, first.qcRevision);
  const missing = await project(run, draft, null);
  assert.equal(missing.sourceRevision, null);
  assert.equal(missing.reason, 'MISSING_SOURCE_REVISION');
  assert.equal(archivedSnapshot(missing)?.revision, '');
});

test('rejects corrupted, malformed and cross-app archive records', async () => {
  const [sopId, key] = Object.entries(SOP_ID_MAP)[0];
  const { run, draft } = fixture(sopId, key);
  const record = await project(run, draft);
  await assert.rejects(verifyQcRecord(record, 'other'), /INVALID_QC_RECORD/);
  await assert.rejects(verifyQcRecord({ ...record, reason: 'tampered' }, 'fixture'), /QC_RECORD_HASH_MISMATCH/);
  await assert.rejects(verifyQcRecord({ ...record, rawPage: { x: {} } }, 'fixture'), /INVALID_QC_RECORD/);
  await assert.rejects(verifyQcRecord({ ...record, run: { ...record.run, inputs: { ...record.run.inputs, privateField: 1 } } }, 'fixture'), /INVALID_QC_RECORD/);
});

test('distinguishes missing, unknown, malformed, merged, deleted and absent Spike', async () => {
  const [sopId, key] = Object.entries(SOP_ID_MAP)[0];
  const { run, draft } = fixture(sopId, key);
  assert.equal((await project(run, draft)).inventory, 'NO_SPIKE');
  assert.equal((await projectQcSpike('fixture', run, { kind: 'MISSING' }, stamp)).inventory, 'MISSING_DETAIL');
  assert.equal((await projectQcSpike('fixture', run, { kind: 'UNKNOWN' }, stamp)).inventory, 'ERROR');
  assert.equal((await project(run, { ...draft, resultData: { QC_SPIKE: null! } })).inventory, 'ERROR');
  assert.equal((await project(run, { ...draft, requestId: 'wrong' })).reason, 'RUN_MISMATCH');
  assert.equal((await project({ ...run, parentMasterId: 'master' }, draft)).inventory, 'INELIGIBLE');
  assert.equal((await project({ ...run, _isDeleted: true }, draft)).inventory, 'DELETED');
});

test('saved baseline identity and chart are identical across 21 archived observations', async () => {
  const runs: HistoryRun[] = [];
  const snapshots = new Map<string, ReturnType<typeof savedSpike>>();
  const archived = [];
  for (let i = 0; i < 21; i++) {
    const { run, draft } = fixture('SOP-01', 'fipronil-gcmsms');
    run.id = draft.id = draft.requestId = `run-${String(i).padStart(2, '0')}`;
    run.analysisDate = `2026-12-${String(i + 1).padStart(2, '0')}`;
    draft.resultData.QC_SPIKE = { kqFip: 80 + i };
    runs.push(run);
    snapshots.set(run.id, savedSpike(run, draft));
    archived.push(await project(run, draft));
  }
  const before = groupHistory(runs, snapshots)[0];
  const after = groupHistory(archived.map(r => r.run), new Map(archived.map(r => [r.run.id, archivedSnapshot(r)!])))[0];
  assert.deepEqual(await sharedSource(after), await sharedSource(before));
  assert.deepEqual(chartHistory(after.points), chartHistory(before.points));
  assert.notEqual((await sharedSource({ ...after, points: after.points.map((p, i) => i === 0 ? { ...p, value: 81 } : p) })).id,
    (await sharedSource(after)).id);
});

test('explicit zero, censored, missing and legacy conflict cells match saved adapter', async () => {
  const { run, draft } = fixture('SOP-01', 'fipronil-gcmsms');
  draft.resultData.QC_SPIKE = { kqFip: 0, fipronil: 1, kqFipDesl: 'ND', kqFipSulf: null, kqFipSulf2: 'KPH' };
  const record = await project(run, draft);
  assert.deepEqual(archivedSnapshot(record), savedSpike(run, draft));
  assert.equal(record.snapshot?.cells.find(c => c.id === 'fipronil')?.reason, 'CONFLICTING_LEGACY_VALUE');
  assert.equal(record.snapshot?.cells.find(c => c.id === 'fipronil_desulfinyl')?.reason, 'CENSORED');
  assert.equal(record.snapshot?.cells.find(c => c.id === 'fipronil_sulfide')?.reason, 'MISSING');
  assert.equal(record.snapshot?.cells.find(c => c.id === 'fipronil_sulfone')?.reason, 'CENSORED');
  await verifyQcRecord(record, 'fixture');
});

test('legacy chloroform grouping keeps scalar matrix identity and refuses malformed matrix objects', async () => {
  const { run, draft } = fixture('chloroform-gcms');
  run.inputs = { loai_mau: 7 };
  draft.resultData.QC_SPIKE = { kqChloroform: 3 };
  const record = await project(run, draft);
  await verifyQcRecord(record, 'fixture');
  assert.deepEqual(groupHistory([record.run], new Map([[run.id, archivedSnapshot(record)!]])),
    groupHistory([run], new Map([[run.id, savedSpike(run, draft)]])));
  const malformed = await project({ ...run, inputs: { loai_mau: { secret: 'test' } } }, draft);
  assert.equal(malformed.inventory, 'ERROR');
  assert.equal(malformed.reason, 'MALFORMED_RUN_MATRIX');
  await verifyQcRecord(malformed, 'fixture');
});

test('legacy metadata status outside draft/completed cannot produce an invalid archive snapshot', async () => {
  const { run, draft } = fixture('SOP-01', 'fipronil-gcmsms');
  const legacy = { ...draft, status: 'approved' } as unknown as AnalysisResultDraft;
  const wrong = await project(run, legacy);
  assert.equal(wrong.inventory, 'ERROR');
  assert.equal(wrong.reason, 'STATUS_MISMATCH');
  await verifyQcRecord(wrong, 'fixture');
  const approved = await project({ ...run, status: 'approved' }, legacy);
  assert.equal(approved.inventory, 'INELIGIBLE');
  await verifyQcRecord(approved, 'fixture');
});
