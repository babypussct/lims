import { previewSpike, SpikeSource } from './spike.adapter';
export { qcSeriesKeyId } from './spike.adapter';
export type { SpikeSource as Sop914PreviewSource, SpikePoint as Sop914PreviewPoint } from './spike.adapter';

// Verified against migrateLegacyShortFormColumns / shortFormRecoveryEntries.
// The compact form only; the full form requires its own mapping.
const COMPACT_COLUMNS = {
  fipronil: 'kqFip',
  fipronil_desulfinyl: 'kqFipDesl',
  fipronil_sulfide: 'kqFipSulf',
  fipronil_sulfone: 'kqFipSulf2',
  chlorpyrifos: 'kqClp',
  chlorpyrifos_methyl: 'kqClpMe',
} as const;

type CompactAnalyte = keyof typeof COMPACT_COLUMNS;

export interface Sop914PreviewConfig {
  readonly mode: 'SIMULATION';
  readonly version: string;
  readonly sopId: string;
  readonly form: 'COMPACT';
  /** Explicit QC material matrix, never inferred from a customer sample. */
  readonly qcMatrixId: string;
  readonly analytes: readonly CompactAnalyte[];
}


export function previewSop914(source: SpikeSource, config: Sop914PreviewConfig) {
  return previewSpike(source, { ...config, columns: config.form === 'COMPACT' ? COMPACT_COLUMNS : {},
    level: 5, unit: 'µg/kg' });
}
