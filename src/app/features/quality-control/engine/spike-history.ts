import type { Request } from '../../../core/models/request.model';
import type { savedSpike } from '../adapters/results-spike';
import { isQcAnalysisDate, QC_MIN_BASELINE_POINTS, QcEvaluationObservation, QcTrialConfiguration } from '../models/qc.models';
import { compareQcPoints, evaluateShewhartPreview } from './shewhart-rules';
import { previewBaseline } from './shewhart-statistics';

export type BatchSpike = ReturnType<typeof savedSpike>;
export type HistoryRun = Pick<Request, 'id' | 'analysisDate' | 'status' | 'sopId' | 'sopName'
  | 'sopVersion' | '_isDeleted' | 'parentMasterId' | 'isVirtualMaster' | 'childRequestIds' | 'inputs'>;
export type Measurement = QcEvaluationObservation & { batch: string; reason?: string };
export interface SpikeSeries {
  id: string;
  method: string;
  label: string;
  analyte: string;
  points: Measurement[];
}

export function eligibleRun(run: HistoryRun): boolean {
  return run.status === 'completed' && !run._isDeleted && !run.isVirtualMaster && !run.parentMasterId
    && !run.childRequestIds?.length && isQcAnalysisDate(run.analysisDate ?? '');
}

// The latest snapshot replaces the whole run, including removed cells.
export function groupHistory(runs: readonly HistoryRun[], snapshots: ReadonlyMap<string, BatchSpike>) {
  const groups = new Map<string, SpikeSeries>();
  for (const run of new Map(runs.map(item => [item.id, item])).values()) {
    const data = snapshots.get(run.id);
    if (!eligibleRun(run) || data?.status !== 'completed') continue;
    const variant = data.key === 'chloroform-gcms' ? data.matrixVariant || run.inputs?.['loai_mau'] || '' : '';
    const method = JSON.stringify([run.sopId, run.sopVersion, data.key, data.form, data.name, variant, data.context]);
    const label = [run.sopName || run.sopId, run.sopId, run.sopVersion == null ? '' : 'v' + run.sopVersion,
      data.form === 'formRutGon' ? 'Rút gọn' : '', data.name, variant, ...data.context].filter(Boolean).join(' · ');
    for (const cell of data.cells) {
      const id = JSON.stringify([method, cell.id]);
      const group: SpikeSeries = groups.get(id) ?? { id, method, label, analyte: cell.id, points: [] };
      group.points.push({
        id: run.id, seriesId: id, sourceRevision: data.revision, analysisDate: run.analysisDate!,
        batch: String(run.inputs?.['batchCode'] || run.id), value: cell.value, reason: cell.reason,
        validity: cell.value === null ? 'INVALID_DATA' : 'VALID', baselineVersion: 'preview',
      });
      groups.set(id, group);
    }
  }
  for (const group of groups.values()) group.points.sort(compareQcPoints);
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi') || a.analyte.localeCompare(b.analyte));
}

export interface BaselineEdits {
  values: (number | null)[];
  sigma: number | null;
  df: number | null;
}

export function emptyEdits(): BaselineEdits {
  return { values: Array(QC_MIN_BASELINE_POINTS).fill(null), sigma: null, df: null };
}

export function validEdits(edit: BaselineEdits): boolean {
  return !!edit && Array.isArray(edit.values) && edit.values.length === QC_MIN_BASELINE_POINTS
    && edit.values.every(v => v === null || Number.isFinite(v))
    && (edit.sigma === null || (Number.isFinite(edit.sigma) && edit.sigma > 0))
    && (edit.df === null || (Number.isInteger(edit.df) && edit.df > 0 && edit.df <= 100000));
}

export function referencePoints(points: readonly Measurement[]) {
  return points.filter(p => p.validity === 'VALID' && Number.isFinite(p.value)).slice(0, QC_MIN_BASELINE_POINTS);
}

export function baselineKey(app: string, uid: string, series: SpikeSeries) {
  const refs = referencePoints(series.points).map(p => [p.id, p.analysisDate, p.sourceRevision]);
  return JSON.stringify(['qc-spike-05111-bh4-v1', app, uid, series.id, refs]);
}

// Embedded AMOZ workbook, sheet “solieu AMOZ”, G4, J5, G6:G9.
// TINV(2*alpha, df) takes a two-tail probability. studentFactor takes central mass.
export const AMOZ_CENTRAL_MASS = 1 - 2 * (1 - 0.997);

export function chartHistory(points: readonly Measurement[], edits = emptyEdits(), complete = true) {
  const valid = points.filter(p => p.validity === 'VALID' && Number.isFinite(p.value));
  const reference = referencePoints(points);
  const ready = complete && reference.length === QC_MIN_BASELINE_POINTS;
  const corrections = new Map(reference.map((p, i) => [p.id, edits.values[i] ?? p.value]));
  const effective = reference.map(p => ({ ...p, value: corrections.get(p.id)! }));
  let mean = 0;
  let m2 = 0;
  effective.forEach((p, i) => {
    const delta = p.value - mean;
    mean += delta / (i + 1);
    m2 += delta * (p.value - mean);
  });
  const sampleSd = ready ? Math.sqrt(m2 / (reference.length - 1)) : undefined;
  const sigma = edits.sigma ?? sampleSd ?? 0;
  const df = edits.df ?? (QC_MIN_BASELINE_POINTS - 2);
  const config: QcTrialConfiguration = { version: 'AMOZ-BH4-20', mode: 'SIMULATION',
    confidence: AMOZ_CENTRAL_MASS, degreesOfFreedom: df, zoneA: 'EXCLUSIVE', zoneB: 'EXCLUSIVE' };
  const baseline = previewBaseline(effective.map(p => ({ ...p, subgroupSd: sigma })), config);
  const referenceMean = ready && Number.isFinite(mean) ? mean : undefined;
  const end = points.indexOf(reference.at(-1)!);
  const limits = ready && validEdits(edits) ? baseline.limits : undefined;
  const rows = points.map((point, i) => {
    const hits = limits && i > end
      ? evaluateShewhartPreview(points.slice(Math.max(end + 1, i - 6), i + 1), limits, config).ruleHits : [];
    return { point, hits, reference: corrections.has(point.id), plotted: corrections.get(point.id) ?? point.value };
  });
  return { rows, limits, referenceMean, sampleSd, df, sigma, t: baseline.studentFactor,
    count: valid.length, reason: baseline.reason };
}
