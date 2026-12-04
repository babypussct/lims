const TRIFLURALIN_FORM = 'trifluralin-gcms';
const TRIFLURALIN_SCHEMA = 'trifluralin-gcms-v1';
export const PUBLISHED_VALUES_MAX_BYTES = 16 * 1024;

export interface PublishedValue {
  label: string;
  analyte: string;
  value: string;
  unit: string;
}

interface TrifluralinValues {
  schema: typeof TRIFLURALIN_SCHEMA;
  results: { label: string; value: string }[];
  qc: { label: string; value: string }[];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function sameSampleScope(rows: { label: string }[], includedSamples: readonly string[]): boolean {
  const expected = new Set(includedSamples);
  return rows.length > 0 && rows.length === includedSamples.length && expected.size === rows.length &&
    new Set(rows.map(row => row.label)).size === rows.length && rows.every(row => expected.has(row.label));
}

/** Capture the actual rows sent to the Trifluralin PDF renderer in publication order. */
export function capturePublishedValues(payload: { sopId: string; samples: unknown[] }, includedSamples: readonly string[]): string | undefined {
  if (payload.sopId !== TRIFLURALIN_FORM || !includedSamples.length || payload.samples.length > 300) return;
  const rows: TrifluralinValues = { schema: TRIFLURALIN_SCHEMA, results: [], qc: [] };
  let position = 0;
  const take = (destination: TrifluralinValues['results'], requiredLabel?: string): boolean => {
    const row = record(payload.samples[position++]);
    const label = row['maSoMau'];
    const value = row['kqTrifluralin'];
    if (typeof label !== 'string' || !label || label.length > 180 || (requiredLabel && label !== requiredLabel) ||
      (typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value)))) return false;
    const text = String(value);
    if (text.length > 100) return false;
    destination.push({ label, value: text });
    return true;
  };
  if (!take(rows.qc) || !take(rows.qc)) return;
  for (let i = 0; i < includedSamples.length; i++) {
    if (!take(rows.results)) return;
    const count = i + 1;
    if (count % 10 === 0 && count < includedSamples.length && !take(rows.qc, `SPIKE_${count / 10}`)) return;
  }
  if (!take(rows.qc, 'FINAL') || position !== payload.samples.length || !sameSampleScope(rows.results, includedSamples)) return;
  const snapshot = JSON.stringify(rows);
  return new TextEncoder().encode(snapshot).length <= PUBLISHED_VALUES_MAX_BYTES ? snapshot : undefined;
}

export function readPublishedValues(snapshot: string, includedSamples: readonly string[]): { results: PublishedValue[]; qc: PublishedValue[] } | null {
  if (new TextEncoder().encode(snapshot).length > PUBLISHED_VALUES_MAX_BYTES) return null;
  let stored: Record<string, unknown>;
  try { stored = record(JSON.parse(snapshot)); }
  catch { return null; }
  if (stored['schema'] !== TRIFLURALIN_SCHEMA) return null;
  const readRows = (value: unknown): PublishedValue[] | null => {
    if (!Array.isArray(value) || value.length > 300) return null;
    const rows: PublishedValue[] = [];
    for (const raw of value) {
      const { label, value: text } = record(raw);
      if (typeof label !== 'string' || !label || label.length > 180 || typeof text !== 'string' || text.length > 100) return null;
      rows.push({ label, value: text, analyte: 'Trifluralin', unit: 'µg/kg' });
    }
    return rows;
  };
  const results = readRows(stored['results']);
  const qc = readRows(stored['qc']);
  if (!results || !qc || !sameSampleScope(results, includedSamples)) return null;
  const spikeCount = Math.floor((results.length - 1) / 10);
  const validQc = qc.length === spikeCount + 3 && qc.at(-1)?.label === 'FINAL' &&
    qc.slice(2, -1).every((row, index) => row.label === `SPIKE_${index + 1}`);
  return { results, qc: validQc ? qc : [] };
}
