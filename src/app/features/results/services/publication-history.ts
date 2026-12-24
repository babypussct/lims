export type HistoryRecord = Record<string, unknown>;

export interface PublicationHistoryReader {
  /** One history document, read from the server. */
  get(id: string): Promise<HistoryRecord | undefined>;
  /** The document with the highest `version`, or undefined when none has one. */
  latest(): Promise<HistoryRecord | undefined>;
  /** The whole append-only history of the batch. */
  all(): Promise<ReadonlyArray<{ id: string; data: HistoryRecord }>>;
}

export interface PublicationHistory {
  maxVersion(): Promise<number>;
  data(id: string): Promise<HistoryRecord | undefined>;
}

/** Previous behaviour: read every published snapshot of the batch once. */
export function scannedHistory(reader: PublicationHistoryReader): PublicationHistory {
  let load: Promise<Map<string, HistoryRecord>> | undefined;
  const rows = () => load ??= reader.all().then(items => new Map(items.map(item => [item.id, item.data])));
  return {
    maxVersion: async () => {
      let max = 0;
      for (const row of (await rows()).values()) {
        const version = Number(row['version'] || 0);
        if (Number.isFinite(version) && version > max) max = version;
      }
      return max;
    },
    data: async id => (await rows()).get(id),
  };
}

/**
 * Reads only the documents that decide the next version. The number found here
 * is a proposal: the publication job transaction still rejects it when the batch
 * changed, and history documents can only ever be created, never overwritten.
 */
export function targetedHistory(reader: PublicationHistoryReader): PublicationHistory {
  const scan = scannedHistory(reader);
  const loaded = new Map<string, Promise<HistoryRecord | undefined>>();
  return {
    maxVersion: async () => {
      const latest = await reader.latest();
      if (!latest) {
        // Empty history, or old rows without a version: only a scan can tell.
        return scan.maxVersion();
      }
      const version = latest['version'];
      // Text versions sort after numbers and would hide the real maximum.
      return typeof version === 'number' && Number.isFinite(version) ? Math.max(0, version) : scan.maxVersion();
    },
    data: id => {
      let row = loaded.get(id);
      if (!row) loaded.set(id, row = reader.get(id));
      return row;
    },
  };
}

/** First free version of one report series, starting from the proposed one. */
export async function nextFreeVersion(
  history: PublicationHistory, reportId: string, proposed: number,
): Promise<number> {
  let version = proposed;
  while (await history.data(`v${version}_${reportId}`)) version++;
  return version;
}
