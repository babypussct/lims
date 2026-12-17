import { QcObservation, QcSeriesKey, isQcAnalysisDate } from '../models/qc.models';

export interface SpikeConfig {
  readonly mode: 'SIMULATION';
  readonly version: string;
  readonly sopId: string;
  readonly qcMatrixId: string;
  readonly level: number;
  readonly unit: string;
  readonly columns: Readonly<Record<string, string>>;
  readonly analytes: readonly string[];
}

export interface SpikeSource {
  readonly requestId: string;
  readonly sopId: string;
  readonly draftSopId: string;
  readonly analysisDate: string;
  readonly sourceRevision: string;
  readonly sopVersion?: number;
  readonly parentMasterId?: string;
  readonly isVirtualMaster?: boolean;
  readonly childRequestIds?: readonly string[];
  readonly resultData: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

export interface SpikePoint extends QcObservation {
  readonly mode: 'SIMULATION';
  readonly configVersion: string;
  readonly key: QcSeriesKey;
  readonly sourceRunId: string;
  readonly sourceQcId: 'QC_SPIKE';
  readonly sourceColumn: string;
  readonly reason?: 'MISSING' | 'CENSORED' | 'NON_NUMERIC' | 'CONFLICTING_LEGACY_VALUE';
  readonly sopVersion?: number;
}

/** Tuple serialization is collision-free even when component values contain separators. */
export function qcSeriesKeyId(key: QcSeriesKey): string {
  return JSON.stringify([key.sopId, key.analyteId, key.qcMatrixId, key.qcType, key.level, key.unit, key.metric]);
}

function parseConcentration(raw: unknown): { value: number | null; reason?: SpikePoint['reason'] } {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) return { value: null, reason: 'MISSING' };
  if (typeof raw === 'string' && /^(?:ND|KPH|N\/A|<.*)$/i.test(raw.trim())) return { value: null, reason: 'CENSORED' };
  const number = typeof raw === 'number' ? raw
    : typeof raw === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw.trim())
      ? Number(raw) : NaN;
  return Number.isFinite(number) ? { value: number } : { value: null, reason: 'NON_NUMERIC' };
}

/** Read-only Spike mapping. No writes, no official points, no inferred QC metadata. */
export function previewSpike(
  source: SpikeSource, config: SpikeConfig,
): Readonly<{ mode: 'SIMULATION'; points: readonly SpikePoint[]; reason?: string }> {
  const empty = (reason: string) => ({ mode: 'SIMULATION' as const, points: [], reason });
  if (config.mode !== 'SIMULATION' || !config.unit?.trim() || !Number.isFinite(config.level) || config.level <= 0
    || !config.version.trim() || !config.sopId.trim() || !config.qcMatrixId.trim()
    || config.sopId !== source.sopId || source.sopId !== source.draftSopId
    || !source.requestId.trim() || !source.sourceRevision.trim()
    || !isQcAnalysisDate(source.analysisDate)) {
    return empty('MISSING_OR_INVALID_PROVENANCE');
  }
  // Ownership and chronology of merged runs must be decided before mapping.
  if (source.isVirtualMaster || source.parentMasterId || source.childRequestIds?.length) return empty('MERGED_RUN_UNCONFIRMED');
  if (!config.analytes.length || new Set(config.analytes).size !== config.analytes.length
    || config.analytes.some(analyte => !Object.hasOwn(config.columns, analyte))) return empty('UNCONFIRMED_ANALYTE');

  const points: SpikePoint[] = [];
  const qcId = 'QC_SPIKE';
  const row = source.resultData[qcId];
  if (!row) return empty('MISSING_QC_SPIKE');
  for (const analyte of config.analytes) {
    const column = config.columns[analyte];
    const parsed = spikeCell(row, column, analyte);
    const key: QcSeriesKey = {
      sopId: config.sopId, analyteId: analyte, qcMatrixId: config.qcMatrixId,
      qcType: qcId, level: String(config.level) + ' ' + config.unit,
      unit: config.unit, metric: 'CONCENTRATION',
    };
    points.push({
      mode: 'SIMULATION', configVersion: config.version, key,
      id: JSON.stringify([source.requestId, qcId, analyte, 'CONCENTRATION']),
      seriesId: qcSeriesKeyId(key), sourceRevision: source.sourceRevision,
      analysisDate: source.analysisDate, value: parsed.value, validity: parsed.reason ? 'INVALID_DATA' : 'VALID',
      sourceRunId: source.requestId, sourceQcId: qcId, sourceColumn: parsed.sourceColumn,
      reason: parsed.reason, sopVersion: source.sopVersion,
    });
  }
  return { mode: 'SIMULATION', points };
}

export function spikeCell(row: Readonly<Record<string, unknown>>, column: string, analyte: string) {
  const raw = row[column];
  const legacy = column === analyte ? undefined : row[analyte];
  const compactPresent = raw !== undefined && raw !== null && raw !== '';
  const legacyPresent = legacy !== undefined && legacy !== null && legacy !== '';
  let parsed = parseConcentration(compactPresent ? raw : legacy);
  if (compactPresent && legacyPresent) {
    const old = parseConcentration(legacy);
    if (parsed.value !== old.value || parsed.reason !== old.reason) parsed = { value: null, reason: 'CONFLICTING_LEGACY_VALUE' };
  }
  return { ...parsed, sourceColumn: compactPresent || !legacyPresent ? column : analyte };
}

