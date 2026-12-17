import {
  QC_MIN_BASELINE_POINTS, QcBaselineInput, QcBaselinePreview, QcLimits, QcTrialConfiguration, isQcAnalysisDate,
} from '../models/qc.models';

// Lanczos approximation, followed by a continued fraction for the regularized beta.
function logGamma(z: number): number {
  const coefficients = [676.5203681218851, -1259.1392167224028, 771.3234287776531,
    -176.6150291621406, 12.507343278686905, -0.13857109526572012,
    9.984369578019572e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
  const x = z - 1;
  const sum = coefficients.reduce((acc, coefficient, index) => acc + coefficient / (x + index + 1), 0.9999999999998099);
  const t = x + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(sum);
}

function betaFraction(a: number, b: number, x: number): number {
  const tiny = 1e-300;
  const safe = (v: number) => Math.abs(v) < tiny ? tiny : v;
  let c = 1;
  let d = 1 / safe(1 - (a + b) * x / (a + 1));
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const twice = 2 * m;
    let term = m * (b - m) * x / ((a + twice - 1) * (a + twice));
    d = 1 / safe(1 + term * d);
    c = safe(1 + term / c);
    h *= d * c;
    term = -(a + m) * (a + b + m) * x / ((a + twice) * (a + twice + 1));
    d = 1 / safe(1 + term * d);
    c = safe(1 + term / c);
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 3e-14) return h;
  }
  return NaN;
}

function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const scale = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b)
    + a * Math.log(x) + b * Math.log1p(-x));
  return x < (a + 1) / (a + b + 2)
    ? scale * betaFraction(a, b, x) / a
    : 1 - scale * betaFraction(b, a, 1 - x) / b;
}

/** Positive Student t for an explicit two-sided central confidence interval. */
export function studentFactor(confidence: number, df: number): number {
  if (!Number.isFinite(confidence) || confidence <= 0 || confidence >= 1
    || !Number.isSafeInteger(df) || df < 1 || df > 100000) return NaN;
  const tail = (t: number) => regularizedBeta(df / (df + t * t), df / 2, 0.5);
  const target = 1 - confidence;
  let lo = 0;
  let hi = 1;
  while (tail(hi) > target && hi < 1e12) hi *= 2;
  if (!Number.isFinite(tail(hi)) || tail(hi) > target) return NaN;
  for (let i = 0; i < 80; i++) {
    const mid = lo + (hi - lo) / 2;
    const value = tail(mid);
    if (!Number.isFinite(value)) return NaN;
    if (value > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function validLimits(limits: QcLimits): boolean {
  const { cl, lcl, ucl, sigma } = limits;
  const upperDistance = ucl - cl;
  const lowerDistance = cl - lcl;
  const tolerance = Math.max(Math.abs(upperDistance), Math.abs(lowerDistance)) * 1e-10
    + 4 * Number.EPSILON * Math.abs(cl);
  return [cl, lcl, ucl, sigma].every(Number.isFinite)
    && Number.isFinite(upperDistance) && Number.isFinite(lowerDistance)
    && sigma > 0 && lcl < cl - 2 * sigma && ucl > cl + 2 * sigma
    && Math.abs(upperDistance - lowerDistance) <= tolerance;
}

export function validTrialConfiguration(config: QcTrialConfiguration): boolean {
  return config.mode === 'SIMULATION' && Boolean(config.version.trim())
    && Number.isFinite(config.confidence) && config.confidence > 0 && config.confidence < 1
    && Number.isSafeInteger(config.degreesOfFreedom) && config.degreesOfFreedom > 0 && config.degreesOfFreedom <= 100000
    && ['EXCLUSIVE', 'INCLUSIVE_FARTHER'].includes(config.zoneA)
    && ['EXCLUSIVE', 'INCLUSIVE_FARTHER'].includes(config.zoneB);
}

/** Simulation only. No default subgroup/df and no path to approve or mutate a baseline. */
export function previewBaseline(
  points: readonly QcBaselineInput[], config: QcTrialConfiguration,
): QcBaselinePreview {
  const valid = points.filter(p => p.validity === 'VALID').sort((a, b) =>
    (a.analysisDate < b.analysisDate ? -1 : a.analysisDate > b.analysisDate ? 1 : 0)
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const sourcePoints = Object.freeze(valid.map(p => Object.freeze({ id: p.id, sourceRevision: p.sourceRevision })));
  const base = { mode: 'SIMULATION' as const, count: valid.length, configVersion: config.version, sourcePoints };
  const invalid = (reason: string): QcBaselinePreview => Object.freeze({ ...base, status: 'INVALID_DATA', reason });
  if (!validTrialConfiguration(config)) return invalid('INVALID_CONFIG');
  if (new Set(valid.map(p => p.id)).size !== valid.length
    || new Set(valid.map(p => p.seriesId)).size > 1
    || valid.some(p => !p.id || !p.sourceRevision || !p.seriesId || !isQcAnalysisDate(p.analysisDate)
      || !Number.isFinite(p.value))) {
    return invalid('INVALID_OR_DUPLICATE_SOURCE');
  }
  if (valid.length < QC_MIN_BASELINE_POINTS) return Object.freeze({ ...base, status: 'COLLECTING' });
  if (valid.some(p => p.subgroupSd === null || !Number.isFinite(p.subgroupSd) || p.subgroupSd < 0)) {
    return invalid('MISSING_OR_INVALID_SUBGROUP_SD');
  }
  // Welford: avoids loss of precision when concentration is large relative to variation.
  let mean = 0;
  let m2 = 0;
  let sigma = 0;
  valid.forEach((p, i) => {
    const v = p.value as number;
    const delta = v - mean;
    mean += delta / (i + 1);
    m2 += delta * (v - mean);
    sigma += ((p.subgroupSd as number) - sigma) / (i + 1);
  });
  const sampleSd = Math.sqrt(m2 / (valid.length - 1));
  const t = studentFactor(config.confidence, config.degreesOfFreedom);
  const limits = Object.freeze({ cl: mean, lcl: mean - t * sigma, ucl: mean + t * sigma, sigma });
  if (!Number.isFinite(sampleSd) || sampleSd <= 0 || !validLimits(limits)) return invalid('INVALID_LIMITS');
  return Object.freeze({ ...base, status: 'PENDING_APPROVAL', sampleSd, studentFactor: t, limits });
}
