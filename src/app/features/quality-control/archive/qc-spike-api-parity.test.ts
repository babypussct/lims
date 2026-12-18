import assert from 'node:assert/strict';
import test from 'node:test';
import { ANGULAR_SOP_CONFIG, SOP_ID_MAP as SRC_SOP_ID_MAP, SOP_NAME_MAP as SRC_SOP_NAME_MAP } from '../../results/config/sop-configs';
import { spikeColumns as srcSpikeColumns } from '../adapters/results-spike';
import { projectQcSpike as srcProjectQcSpike } from './qc-spike-projector';
import { canonicalJson } from './qc-spike-record';
import {
  SOP_FIELDS_BY_CONFIG,
  SOP_ID_MAP as API_SOP_ID_MAP,
  SOP_NAME_MAP as API_SOP_NAME_MAP,
  projectQcSpike as apiProjectQcSpike,
  spikeColumns as apiSpikeColumns,
} from '../../../../../api/_lib/qc-spike/contract';

const STAMP = '2026-12-17T10:00:00Z';

test('Server api/_lib/qc-spike maintains 100% SOP mapping and projection parity with Angular archive', async () => {
  assert.deepEqual(API_SOP_ID_MAP, SRC_SOP_ID_MAP);
  assert.deepEqual(API_SOP_NAME_MAP, SRC_SOP_NAME_MAP);
  assert.deepEqual(Object.keys(SOP_FIELDS_BY_CONFIG).sort(), Object.keys(ANGULAR_SOP_CONFIG).sort());

  for (const sopKey of Object.keys(ANGULAR_SOP_CONFIG)) {
    assert.deepEqual(apiSpikeColumns(sopKey, false), srcSpikeColumns(sopKey, false), `parity mismatch for ${sopKey}`);
    const cols = apiSpikeColumns(sopKey, false);
    const firstCol = Object.values(cols)[0];
    const run = {
      id: `run-${sopKey}`,
      sopId: sopKey,
      sopName: sopKey,
      status: 'completed' as const,
      analysisDate: '2026-12-17',
      inputs: { batchCode: 'B1', loai_mau: 'Thủy sản' },
    };
    const draft = {
      id: run.id,
      requestId: run.id,
      sopId: sopKey,
      sopName: sopKey,
      status: 'completed' as const,
      page1Data: { spikeName: 'Spike Parity', loai_mau: 'Thủy sản' },
      resultData: { QC_SPIKE: { [firstCol]: 0 } },
      updatedAt: STAMP,
      updatedBy: 'tester',
    };
    const apiRec = apiProjectQcSpike('app-p', run, { kind: 'PRESENT', draft, verifiedSourceRevision: STAMP }, STAMP);
    const srcRec = await srcProjectQcSpike('app-p', run, { kind: 'PRESENT', draft, verifiedSourceRevision: STAMP }, STAMP);
    assert.equal(canonicalJson(apiRec), canonicalJson(srcRec), `record mismatch for ${sopKey}`);
  }
  assert.deepEqual(apiSpikeColumns('tbvtv-thuc-pham-gcmsms', true), srcSpikeColumns('tbvtv-thuc-pham-gcmsms', true));
});
