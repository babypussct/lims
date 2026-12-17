import { compareQcPoints, evaluateShewhartPreview } from '../engine/shewhart-rules';
import { QcLimits, QcTrialConfiguration } from '../models/qc.models';
import { previewSpike, SpikeConfig, SpikeSource } from './spike.adapter';

// Normalize key order for retries of JSON fixtures.
function fingerprint(event: TrialEvent): string {
  return JSON.stringify(event, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
}

// Sequence is supplied by a simulation fixture. Revision strings are opaque.
export type TrialEvent = { sequence: number; requestId: string } & (
  | { state: 'DRAFT' | 'CANCELLED' | 'DELETED' }
  | { state: 'FINAL'; source: SpikeSource; baselineVersion: string }
);

export interface TrialBaseline {
  seriesId: string;
  limits: QcLimits;
  config: QcTrialConfiguration;
}

/** Replay a complete fixture, including tombstones. Never writes or approves data. */
export function replayQcTrial(events: readonly TrialEvent[], mapping: SpikeConfig,
  baselines: ReadonlyMap<string, TrialBaseline>) {
  const adapter = previewSpike;

  const runs = new Map<string, TrialEvent>();
  for (const event of [...events].sort((a, b) => b.sequence - a.sequence)) {
    if (!event.requestId.trim() || !Number.isSafeInteger(event.sequence) || event.sequence < 0)
      throw new Error('INVALID_EVENT');
    if (event.state === 'DRAFT') continue;
    const previous = runs.get(event.requestId);
    if (!previous) runs.set(event.requestId, event);
    else if (previous.sequence === event.sequence && fingerprint(previous) !== fingerprint(event))
      throw new Error('CONFLICTING_SEQUENCE');
  }

  const rejected: { requestId: string; reason: string }[] = [];
  const points = [...runs.values()].flatMap(event => {
    if (event.state !== 'FINAL') return [];
    if (event.source.requestId !== event.requestId) throw new Error('RUN_MISMATCH');
    const result = adapter(event.source, mapping);
    if (result.reason) rejected.push({ requestId: event.requestId, reason: result.reason });
    return result.points.map(point => ({ ...point, baselineVersion: event.baselineVersion }));
  }).sort(compareQcPoints);

  const windows = new Map<string, typeof points>();
  const rows = points.map(point => {
    const window = windows.get(point.seriesId) ?? [];
    window.push(point);
    if (window.length > 7) window.shift();
    windows.set(point.seriesId, window);
    const baseline = baselines.get(point.baselineVersion);
    const evaluation = baseline?.seriesId === point.seriesId
      ? evaluateShewhartPreview(window, baseline.limits, baseline.config) : null;
    return { point, evaluation };
  });
  return { mode: 'SIMULATION' as const, rows, rejected };
}


