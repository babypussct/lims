import { QcEvaluationObservation, QcLimits, QcRuleHit, QcTrialConfiguration, isQcAnalysisDate } from '../models/qc.models';
import { validLimits, validTrialConfiguration } from './shewhart-statistics';

export type QcTrialEvaluation = Readonly<{
  mode: 'SIMULATION';
  status: 'INVALID_DATA' | 'INSUFFICIENT_HISTORY' | 'PREVIEW';
  ruleHits: readonly QcRuleHit[];
}>;

/** Date then ID provides a deterministic tie-breaker independent of input order. */
export function compareQcPoints(a: QcEvaluationObservation, b: QcEvaluationObservation): number {
  return (a.analysisDate < b.analysisDate ? -1 : a.analysisDate > b.analysisDate ? 1 : 0)
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function evaluateShewhartPreview(
  history: readonly QcEvaluationObservation[], limits: QcLimits, config: QcTrialConfiguration,
): QcTrialEvaluation {
  const result = (status: QcTrialEvaluation['status'], ruleHits: QcRuleHit[] = []): QcTrialEvaluation =>
    Object.freeze({ mode: 'SIMULATION', status, ruleHits: Object.freeze(ruleHits) });
  if (!validLimits(limits) || !validTrialConfiguration(config) || new Set(history.map(p => p.id)).size !== history.length
    || history.some(p => !p.id || !p.sourceRevision || !p.seriesId || !p.baselineVersion
      || !isQcAnalysisDate(p.analysisDate))) return result('INVALID_DATA');
  const ordered = [...history].sort(compareQcPoints);
  const latest = ordered.at(-1);
  if (!latest) return result('INSUFFICIENT_HISTORY');
  const usable = (p: QcEvaluationObservation) => p.validity === 'VALID' && Number.isFinite(p.value);
  if (!usable(latest)) return result('INVALID_DATA');
  if (ordered.some(p => p.seriesId !== latest.seriesId)) return result('INVALID_DATA');

  // Do not join across missing, invalid or different baseline points.
  const window: QcEvaluationObservation[] = [];
  for (let i = ordered.length - 1; i >= 0 && window.length < 7; i--) {
    const p = ordered[i];
    if (!usable(p) || p.baselineVersion !== latest.baselineVersion) break;
    window.unshift(p);
  }
  const hits: QcRuleHit[] = [];
  const add = (rule: QcRuleHit['rule'], direction: QcRuleHit['direction'], count: number) => {
    hits.push(Object.freeze({
      rule, direction,
      window: Object.freeze(window.slice(-count).map(p => Object.freeze({ id: p.id, sourceRevision: p.sourceRevision }))),
    }));
  };
  const value = latest.value as number;
  if (value > limits.ucl) add('R1', 'HIGH', 1);
  if (value < limits.lcl) add('R1', 'LOW', 1);
  for (const side of [1, -1] as const) {
    const direction = side === 1 ? 'HIGH' : 'LOW';
    const delta = (p: QcEvaluationObservation) => side * ((p.value as number) - limits.cl);
    const outer = side === 1 ? limits.ucl - limits.cl : limits.cl - limits.lcl;
    const inA = (p: QcEvaluationObservation) => delta(p) > 2 * limits.sigma
      && (config.zoneA === 'INCLUSIVE_FARTHER' || delta(p) <= outer);
    const inB = (p: QcEvaluationObservation) => delta(p) > limits.sigma
      && (config.zoneB === 'INCLUSIVE_FARTHER' || delta(p) <= 2 * limits.sigma);
    if (window.length >= 3 && window.slice(-3).filter(inA).length >= 2) add('R2', direction, 3);
    if (window.length >= 5 && window.slice(-5).filter(inB).length >= 4) add('R3', direction, 5);
    if (window.length >= 7 && window.slice(-7).every(p => delta(p) > 0)) add('R4', direction, 7);
  }
  if (window.length >= 6) {
    const values = window.slice(-6).map(p => p.value as number);
    if (values.slice(1).every((v, i) => v > values[i])) add('R5', 'INCREASING', 6);
    if (values.slice(1).every((v, i) => v < values[i])) add('R5', 'DECREASING', 6);
  }
  return result(hits.length || window.length >= 7 ? 'PREVIEW' : 'INSUFFICIENT_HISTORY', hits);
}
