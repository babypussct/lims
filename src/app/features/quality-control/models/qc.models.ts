export const QC_MIN_BASELINE_POINTS = 20;

export function isQcAnalysisDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

export type QcRuleId = 'R1' | 'R2' | 'R3' | 'R4' | 'R5';
export type QcBaselineStatus = 'COLLECTING' | 'PENDING_APPROVAL' | 'ACTIVE' | 'RETIRED';
export type QcMetric = 'CONCENTRATION' | 'RECOVERY';

export interface QcSeriesKey {
  readonly sopId: string;
  readonly analyteId: string;
  readonly qcMatrixId: string;
  readonly qcType: string;
  readonly level: string;
  readonly unit: string;
  readonly metric: QcMetric;
}

export interface QcObservation {
  readonly id: string;
  readonly sourceRevision: string;
  readonly seriesId: string;
  /** ISO date of analysis, not the time at which the record was saved. */
  readonly analysisDate: string;
  readonly value: number | null;
  readonly validity: 'VALID' | 'INVALID_DATA' | 'EXCLUDED';
}

export interface QcBaselineInput extends QcObservation {
  /** Explicit subgroup SD from the source; never derived from the series SD. */
  readonly subgroupSd: number | null;
}

export interface QcTrialConfiguration {
  readonly version: string;
  readonly mode: 'SIMULATION';
  readonly confidence: number;
  readonly degreesOfFreedom: number;
  readonly zoneA: 'EXCLUSIVE' | 'INCLUSIVE_FARTHER';
  readonly zoneB: 'EXCLUSIVE' | 'INCLUSIVE_FARTHER';
}

export interface QcLimits {
  readonly cl: number;
  readonly lcl: number;
  readonly ucl: number;
  readonly sigma: number;
}

export interface QcBaselinePreview {
  readonly status: 'COLLECTING' | 'PENDING_APPROVAL' | 'INVALID_DATA';
  readonly mode: 'SIMULATION';
  readonly count: number;
  readonly configVersion: string;
  readonly sourcePoints: readonly Readonly<{ id: string; sourceRevision: string }>[];
  readonly reason?: string;
  readonly sampleSd?: number;
  readonly studentFactor?: number;
  readonly limits?: QcLimits;
}

export interface QcEvaluationObservation extends QcObservation {
  readonly baselineVersion: string;
}

export interface QcRuleHit {
  readonly rule: QcRuleId;
  readonly direction: 'HIGH' | 'LOW' | 'INCREASING' | 'DECREASING';
  readonly window: readonly Readonly<{ id: string; sourceRevision: string }>[];
}
