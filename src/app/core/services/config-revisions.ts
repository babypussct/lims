export const CONFIG_GROUPS = ['print', 'safety', 'categories'] as const;
export type ConfigGroup = typeof CONFIG_GROUPS[number];
export type ConfigRevision = Partial<Record<ConfigGroup, string>>;

// Legacy writers only set lastUpdated. Never trust stale per-group counters after
// an old client updates the document. The first modern write also refreshes all.
export function configRevisions(meta: Record<string, unknown>): ConfigRevision {
  const stamp = meta['lastUpdated'];
  if (typeof stamp !== 'number' || !Number.isSafeInteger(stamp) || stamp <= 0) return {};
  const modern = meta['groupStamp'] === stamp;
  const result: ConfigRevision = {};
  for (const key of CONFIG_GROUPS) {
    const value = meta[key];
    if (!modern) result[key] = 'legacy-' + stamp;
    else if (value === undefined || (typeof value === 'number' && Number.isSafeInteger(value))) {
      result[key] = 'revision-' + (value ?? 0);
    }
  }
  return result;
}

export function changedConfigGroups(previous: ConfigRevision, next: ConfigRevision): ConfigGroup[] {
  return CONFIG_GROUPS.filter(key => !next[key] || previous[key] !== next[key]);
}
