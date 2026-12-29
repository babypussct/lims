export type StocktakeStatus = 'COUNTING' | 'APPLYING' | 'COMPLETED' | 'CANCELLED';

export interface StocktakeCount {
  /** Amount found in the bottle, in `unit`. */
  actual: number;
  /** Book amount at the moment of counting. */
  book: number;
  unit: string;
  name: string;
  code: string;
  note: string;
  by: string;
  byName: string;
  at: number;
}

export type StocktakeLineKind = 'MATCH' | 'DIFF' | 'UNCOUNTED' | 'BORROWED';

/** One lot of the approved record. Frozen at approval. */
export interface StocktakeLine {
  id: string;
  name: string;
  code: string;
  lot: string;
  location: string;
  unit: string;
  kind: StocktakeLineKind;
  book: number;
  actual: number | null;
  /** The approver decided to set the book amount to `actual`. */
  adjust: boolean;
  note: string;
  holder: string;
  countedByName: string;
  countedAt: number | null;
}

export interface StocktakeOutcome {
  result: 'APPLIED' | 'SKIPPED';
  reason: string;
  at: number;
}

export interface StandardStocktake {
  id: string;
  title: string;
  status: StocktakeStatus;
  /** Empty means every location. */
  locations: string[];
  createdBy: string;
  createdByName: string;
  createdAt: number;
  counts: Record<string, StocktakeCount>;
  lines?: StocktakeLine[];
  outcomes?: Record<string, StocktakeOutcome>;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: number;
  completedAt?: number;
  cancelledBy?: string;
  cancelledByName?: string;
  cancelledAt?: number;
  lastUpdated?: unknown;
}
