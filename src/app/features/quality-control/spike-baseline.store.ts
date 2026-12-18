import { doc, Firestore, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import { BaselineEdits, chartHistory, referencePoints, SpikeSeries, validEdits } from './engine/spike-history';

export interface SharedBaseline {
  source: string;
  version: number;
  updatedBy: string;
  edits: BaselineEdits | null;
}

// Identity includes the actual measurements. Never trust cached or remote source values for plotting.
export async function sharedSource(series: SpikeSeries) {
  const points = referencePoints(series.points);
  if (points.length !== 20 || points.some(p => !p.sourceRevision) || new Set(points.map(p => p.id)).size !== 20)
    throw new Error('INVALID_SOURCE');
  const source = JSON.stringify(['AMOZ-BH4-20', series.id,
    points.map(p => [p.id, p.analysisDate, p.sourceRevision, p.value])]);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  const id = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  return { id, source };
}

export function baselineStore(db: Firestore, app: string, series: SpikeSeries, key: Awaited<ReturnType<typeof sharedSource>>,
  observeRead?: (operation: 'onSnapshot' | 'getDoc', documents: number, fromCache: boolean) => void) {
  const ref = doc(db, 'artifacts', app, 'qc_spike_baselines', key.id);
  function validate(data: SharedBaseline) {
    if (data.source !== key.source || !Number.isSafeInteger(data.version) || data.version < 1 ||
      (data.edits !== null && (!validEdits(data.edits) || !chartHistory(series.points, data.edits).limits)))
      throw new Error('INVALID_BASELINE');
    return data;
  }
  return {
    listen(receive: (value: SharedBaseline | null, cached: boolean) => void, error: (e: unknown) => void) {
      return onSnapshot(ref, { includeMetadataChanges: true }, snap => {
        if (snap.metadata.hasPendingWrites) return;
        observeRead?.('onSnapshot', Number(snap.exists()), snap.metadata.fromCache);
        try {
          receive(snap.exists() ? validate(snap.data() as SharedBaseline) : null, snap.metadata.fromCache);
        } catch (e) { error(e); }
      }, error);
    },
    // Expected version zero means create-if-absent; a concurrent creator always wins.
    async save(uid: string, expected: number, edits: BaselineEdits | null) {
      const next = validate({ source: key.source, version: expected + 1, updatedBy: uid, edits });
      return runTransaction(db, async tx => {
        const snap = await tx.get(ref);
        observeRead?.('getDoc', Number(snap.exists()), snap.metadata.fromCache);
        const current = snap.exists() ? validate(snap.data() as SharedBaseline) : null;
        if (expected === 0 && current) return;
        if ((current?.version ?? 0) !== expected) throw new Error('VERSION_CONFLICT');
        tx.set(ref, { ...next, updatedAt: serverTimestamp() });
      });
    },
  };
}
