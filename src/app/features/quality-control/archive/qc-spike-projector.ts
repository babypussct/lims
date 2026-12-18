import type { AnalysisResultDraft } from '../../../core/models/analysis-result.model';
import { savedSpike, spikeColumns } from '../adapters/results-spike';
import { eligibleRun, type HistoryRun } from '../engine/spike-history';
import { QC_ARCHIVE_MAPPING, QC_ARCHIVE_SCHEMA, qcHash, rawScalar, validSourceRevision,
  type QcSpikeContent, type QcSpikeRecord, type RawScalar, type InventoryStatus } from './qc-spike-record';

export type QcSpikeSource =
  | { kind: 'PRESENT'; draft: AnalysisResultDraft; verifiedSourceRevision: string | null }
  | { kind: 'MISSING' }
  | { kind: 'UNKNOWN'; reason?: 'MALFORMED_DETAIL' | 'EMBEDDED_ID_MISMATCH' | 'SPLIT_ID_MISMATCH' };

const contextFields = ['qcMatrixId', 'spikeLevel', 'spikeUnit'];
const pageFields = ['printFormType', 'spikeName', 'loai_mau', ...contextFields];

function selectRaw(source: Record<string, unknown>, keys: readonly string[]): Record<string, RawScalar> {
  return Object.fromEntries([...new Set(keys)].filter(key => Object.hasOwn(source, key))
    .map(key => {
      const value = source[key];
      if (!rawScalar(value)) throw new Error('MALFORMED_QC_FIELD');
      return [key, value];
    }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

/** The caller must supply actual source availability and a revision from the source,
 * never the synthetic updatedAt fallback in ResultService.getDraft. No network or writes. */
export async function projectQcSpike(appId: string, run: HistoryRun, source: QcSpikeSource, capturedAt: string): Promise<QcSpikeRecord> {
  if (!appId.trim() || appId.includes('/') || !run.id.trim() || run.id.includes('/') || !validSourceRevision(capturedAt))
    throw new Error('INVALID_ARCHIVE_IDENTITY');
  const matrix: unknown = run.inputs?.['loai_mau'] || '';
  const content: QcSpikeContent = {
    appId, schemaVersion: QC_ARCHIVE_SCHEMA, mappingVersion: QC_ARCHIVE_MAPPING,
    run: {
      id: run.id, sopId: run.sopId, sopName: run.sopName, sopVersion: run.sopVersion ?? undefined,
      status: run.status, analysisDate: run.analysisDate ?? undefined, _isDeleted: !!run._isDeleted,
      parentMasterId: run.parentMasterId ?? undefined, isVirtualMaster: !!run.isVirtualMaster,
      childRequestIds: run.childRequestIds ? [...run.childRequestIds] : undefined,
      inputs: { batchCode: String(run.inputs?.['batchCode'] || run.id), loai_mau: rawScalar(matrix) ? matrix : '' },
    },
    inventory: 'ERROR', reason: null, sourceAvailability: source.kind,
    rawQc: {}, rawPage: {}, snapshot: null,
  };
  const eligible = eligibleRun(run);
  const classify = (status: InventoryStatus, reason: string | null) => {
    content.inventory = status;
    content.reason = reason;
  };
  let sourceRevision: string | null = null;
  if (!rawScalar(matrix)) {
    classify('ERROR', 'MALFORMED_RUN_MATRIX');
  } else if (source.kind === 'PRESENT') {
    const draft = source.draft;
    sourceRevision = validSourceRevision(source.verifiedSourceRevision) ? source.verifiedSourceRevision : null;
    try {
      if (draft.status !== 'draft' && draft.status !== 'completed') {
        classify(run._isDeleted ? 'DELETED' : eligible ? 'ERROR' : 'INELIGIBLE',
          run._isDeleted ? 'SOURCE_DELETED' : eligible ? 'STATUS_MISMATCH' : 'RUN_NOT_ELIGIBLE');
        return { ...content, sourceRevision, capturedAt, qcRevision: await qcHash(content) };
      }
      if (!isRecord(draft.resultData) || !isRecord(draft.page1Data)) throw new Error('MALFORMED_DETAIL');
      const row = draft.resultData['QC_SPIKE'];
      if (Object.hasOwn(draft.resultData, 'QC_SPIKE') && !isRecord(row)) throw new Error('MALFORMED_QC_ROW');
      const mapped = savedSpike(run, draft);
      const columns = spikeColumns(mapped.key, mapped.form === 'formRutGon');
      content.rawQc = selectRaw(row ?? {}, [...Object.keys(columns), ...Object.values(columns), ...contextFields]);
      content.rawPage = selectRaw(draft.page1Data, pageFields);
      const { revision: _revision, ...snapshot } = mapped;
      content.snapshot = snapshot;
      if (!eligible) classify(run._isDeleted ? 'DELETED' : 'INELIGIBLE', run._isDeleted ? 'SOURCE_DELETED' : 'RUN_NOT_ELIGIBLE');
      else if (mapped.status !== 'completed') classify('ERROR', 'STATUS_MISMATCH');
      else if (!mapped.cells.length) classify('NO_SPIKE', 'NO_MAPPED_QC_CELLS');
      else classify('ELIGIBLE', sourceRevision ? null : 'MISSING_SOURCE_REVISION');
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      content.rawQc = {};
      content.rawPage = {};
      content.snapshot = null;
      classify(reason === 'UNSUPPORTED_SOP' ? 'UNSUPPORTED_SOP' : 'ERROR',
        ['UNSUPPORTED_SOP', 'RUN_MISMATCH', 'MALFORMED_DETAIL', 'MALFORMED_QC_ROW', 'MALFORMED_QC_FIELD'].includes(reason)
          ? reason : 'PROJECTION_FAILED');
    }
  } else if (run._isDeleted) classify('DELETED', 'SOURCE_DELETED');
  else if (source.kind === 'UNKNOWN') classify('ERROR', source.reason ?? 'SOURCE_UNVERIFIED');
  else if (!eligible) classify('INELIGIBLE', 'RUN_NOT_ELIGIBLE');
  else classify('MISSING_DETAIL', 'DETAIL_NOT_FOUND');
  return { ...content, sourceRevision, capturedAt, qcRevision: await qcHash(content) };
}
