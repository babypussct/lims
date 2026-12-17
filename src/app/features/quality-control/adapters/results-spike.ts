import type { Request } from '../../../core/models/request.model';
import type { AnalysisResultDraft } from '../../../core/models/analysis-result.model';
import { ANGULAR_SOP_CONFIG, SOP_ID_MAP, resolveConfigKey } from '../../results/config/sop-configs';
import { spikeCell, previewSpike, SpikeConfig, SpikeSource } from './spike.adapter';

export type SpikeContext = Pick<SpikeConfig, 'qcMatrixId' | 'level' | 'unit'>;
export type SpikeRun = Pick<Request, 'id' | 'analysisDate' | 'sopId' | 'sopVersion' |
  'parentMasterId' | 'childRequestIds' | 'isVirtualMaster'>;

const aliases: Record<string, string> = {
  kqFip: 'fipronil', kqFipDesl: 'fipronil_desulfinyl', kqFipSulf: 'fipronil_sulfide',
  kqFipSulf2: 'fipronil_sulfone', kqClp: 'chlorpyrifos', kqClpMe: 'chlorpyrifos_methyl',
  kqTrifluralin: 'trifluralin', kqDichlorvos: 'dichlorvos', kqChloroform: 'chloroform',
};

export function spikeColumns(sopId: string, shortForm = false): Record<string, string> {
  let key = Object.hasOwn(SOP_ID_MAP, sopId) ? SOP_ID_MAP[sopId] : sopId;
  if (key === 'tbvtv-thuc-pham-gcmsms' && shortForm) key += '-rut-gon';
  if (!Object.hasOwn(ANGULAR_SOP_CONFIG, key)) throw new Error('UNSUPPORTED_SOP');
  const form = ANGULAR_SOP_CONFIG[key];
  const fields = form.compounds ?? Object.keys(form.columns).filter(k => k.startsWith('kq'));
  const columns = Object.fromEntries(fields.map(field => [aliases[field] ?? field, field]));
  return columns;
}

export function spikeMapping(sopId: string, context: SpikeContext, shortForm = false): SpikeConfig {
  const columns = spikeColumns(sopId, shortForm);
  return { ...context, sopId, mode: 'SIMULATION', version: 'spike-1', columns, analytes: Object.keys(columns) };
}

export function readSpike(run: SpikeRun, draft: AnalysisResultDraft, context: SpikeContext) {
  if (run.id !== draft.requestId || run.id !== draft.id || draft.sopId !== run.sopId)
    throw new Error('RUN_MISMATCH');
  const mapping = spikeMapping(run.sopId, context, draft.page1Data?.['printFormType'] === 'formRutGon');
  const row = draft.resultData?.['QC_SPIKE'];
  const source: SpikeSource = {
    requestId: run.id, sopId: run.sopId, draftSopId: draft.sopId, sopVersion: run.sopVersion,
    analysisDate: run.analysisDate ?? '', sourceRevision: typeof draft.updatedAt === 'string' ? draft.updatedAt : '',
    isVirtualMaster: run.isVirtualMaster, childRequestIds: run.childRequestIds, parentMasterId: run.parentMasterId,
    resultData: row ? { QC_SPIKE: row } : {},
  };
  return { status: draft.status, ...previewSpike(source, mapping) };
}

// Display saved measurements without assuming a matrix, unit or spike level.
export function savedSpike(run: SpikeRun, draft: AnalysisResultDraft) {
  if (run.id !== draft.requestId || run.id !== draft.id || draft.sopId !== run.sopId)
    throw new Error('RUN_MISMATCH');
  const key = resolveConfigKey(run.sopId, draft.sopName) ?? run.sopId;
  const columns = spikeColumns(key, draft.page1Data?.['printFormType'] === 'formRutGon');
  const row = draft.resultData?.['QC_SPIKE'];
  const cells = row ? Object.entries(columns)
    .filter(([id, column]) => Object.hasOwn(row, column) || Object.hasOwn(row, id))
    .map(([id, column]) => ({ id, ...spikeCell(row, column, id) })) : [];
  const page = draft.page1Data;
  const form = page?.['printFormType'] === 'formRutGon' ? 'formRutGon' : 'standard';
  const name = String(page?.['spikeName'] ?? '').trim();
  const context = ['qcMatrixId', 'spikeLevel', 'spikeUnit'].map(field =>
    String(row?.[field] ?? page?.[field] ?? '').trim());
  return { status: draft.status, cells, key, form, name, context,
    matrixVariant: key === 'chloroform-gcms' ? String(page?.['loai_mau'] || '') : '',
    revision: typeof draft.updatedAt === 'string' ? draft.updatedAt : '' };
}

