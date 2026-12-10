import {
  NAVIGATION_GROUPS,
  NavigationAccessContext,
  NavigationItem,
  canAccessNavigationTarget
} from '../layout/navigation.config';

export interface VisitedPage {
  name: string;
  path: string;
  icon: string;
}

export interface StoredWorkspacePrefs {
  recent: VisitedPage[];
  pinnedIds: string[] | null;
}

export interface ResolvedShortcutCatalogItem extends NavigationItem {
  isLocked: boolean;
}

export interface ResolvedShortcutCatalogGroup {
  id: string;
  title: string;
  items: ResolvedShortcutCatalogItem[];
}

export const WORKSPACE_PREFS_STORAGE_PREFIX = 'lims_workspace_prefs_v1:';
export const MAX_RECENT_ITEMS = 6;
export const MAX_PINNED_ITEMS = 6;
/** Storage cap allows preserving temporarily hidden (permission-revoked) pins alongside up to 6 visible pins. */
export const MAX_STORED_PINNED_ITEMS = 24;

export const DEFAULT_PIN_PRIORITY: readonly string[] = [
  'smart-batch',
  'prep',
  'standards',
  'results',
  'inventory',
  'documents',
  'traceability',
  'overview',
  'result-explorer',
  'duty-stats'
];

export const AUDIT_DEFAULT_PIN_PRIORITY: readonly string[] = [
  'standards',
  'traceability',
  'documents',
  'result-explorer',
  'overview',
  'duty-stats'
];

export function isShortcutEligibleItem(item: NavigationItem): boolean {
  return item.id !== 'dashboard' && (!item.menuHidden || item.shortcutEligible === true);
}

export function getAllEligibleShortcutIds(): Set<string> {
  const ids = new Set<string>();
  for (const group of NAVIGATION_GROUPS) {
    for (const item of group.items) {
      if (isShortcutEligibleItem(item)) {
        ids.add(item.id);
      }
    }
  }
  return ids;
}

export function getAccessibleShortcutMap(context: NavigationAccessContext): Map<string, NavigationItem> {
  const accessibleById = new Map<string, NavigationItem>();
  for (const group of NAVIGATION_GROUPS) {
    for (const item of group.items) {
      if (!isShortcutEligibleItem(item)) continue;
      if (canAccessNavigationTarget(item.access, item.denyStandardAuditMode, context)) {
        accessibleById.set(item.id, item);
      }
    }
  }
  return accessibleById;
}

export function resolvePinnedShortcuts(
  customIds: readonly string[] | null,
  context: NavigationAccessContext
): NavigationItem[] {
  const accessibleById = getAccessibleShortcutMap(context);

  if (customIds !== null) {
    const seen = new Set<string>();
    const resolved: NavigationItem[] = [];
    for (const id of customIds) {
      if (seen.has(id)) continue;
      const item = accessibleById.get(id);
      if (!item) continue;
      seen.add(id);
      resolved.push(item);
      if (resolved.length >= MAX_PINNED_ITEMS) break;
    }
    return resolved;
  }

  const priorityList = context.isStandardAuditMode && !context.isAdmin
    ? AUDIT_DEFAULT_PIN_PRIORITY
    : DEFAULT_PIN_PRIORITY;

  const defaults: NavigationItem[] = [];
  for (const id of priorityList) {
    const item = accessibleById.get(id);
    if (item) defaults.push(item);
    if (defaults.length >= MAX_PINNED_ITEMS) break;
  }
  return defaults;
}

export function buildShortcutCustomizerGroups(
  context: NavigationAccessContext,
  showLockedFeatures: boolean
): ResolvedShortcutCatalogGroup[] {
  return NAVIGATION_GROUPS.map(group => ({
    id: group.id,
    title: group.title,
    items: group.items
      .filter(isShortcutEligibleItem)
      .filter(item => !context.isStandardAuditMode || context.isAdmin || !item.denyStandardAuditMode)
      .map(item => ({
        ...item,
        isLocked: !canAccessNavigationTarget(item.access, item.denyStandardAuditMode, context)
      }))
      .filter(item => !item.isLocked || showLockedFeatures)
  })).filter(group => group.items.length > 0);
}

function resolveWorkingPinIds(
  storedCustomIds: readonly string[] | null,
  visibleAccessibleIds: readonly string[],
  eligibleIds: ReadonlySet<string>
): string[] {
  if (storedCustomIds === null) {
    return [...visibleAccessibleIds];
  }
  const deduped: string[] = [];
  for (const id of storedCustomIds) {
    if (!eligibleIds.has(id) || deduped.includes(id)) continue;
    deduped.push(id);
    if (deduped.length >= MAX_STORED_PINNED_ITEMS) break;
  }
  return deduped;
}

/**
 * Toggles a shortcut pin while preserving any hidden (temporarily unauthorized) catalog pins
 * stored in `storedCustomIds`, so regaining permission later restores the user's prior pins.
 */
export function togglePinnedShortcutId(
  storedCustomIds: readonly string[] | null,
  visibleAccessibleIds: readonly string[],
  itemId: string,
  accessibleIds: ReadonlySet<string>,
  eligibleIds: ReadonlySet<string> = getAllEligibleShortcutIds(),
  maxPins: number = MAX_PINNED_ITEMS
): { changed: boolean; reason?: 'limit' | 'forbidden'; nextIds: string[] } {
  const workingIds = resolveWorkingPinIds(storedCustomIds, visibleAccessibleIds, eligibleIds);

  if (visibleAccessibleIds.includes(itemId)) {
    return {
      changed: true,
      nextIds: workingIds.filter(id => id !== itemId)
    };
  }
  if (!accessibleIds.has(itemId)) {
    return {
      changed: false,
      reason: 'forbidden',
      nextIds: workingIds
    };
  }
  if (visibleAccessibleIds.length >= maxPins) {
    return {
      changed: false,
      reason: 'limit',
      nextIds: workingIds
    };
  }

  const next = workingIds.filter(id => id !== itemId);
  next.push(itemId);
  return {
    changed: true,
    nextIds: next.slice(0, MAX_STORED_PINNED_ITEMS)
  };
}

/**
 * Reorders a visible shortcut pin by swapping it with its adjacent visible neighbor inside
 * the full stored pin list, leaving temporarily hidden pins untouched at their relative positions.
 */
export function movePinnedShortcutId(
  storedCustomIds: readonly string[] | null,
  visibleAccessibleIds: readonly string[],
  itemId: string,
  delta: -1 | 1,
  eligibleIds: ReadonlySet<string> = getAllEligibleShortcutIds()
): { changed: boolean; nextIds: string[] } {
  const workingIds = resolveWorkingPinIds(storedCustomIds, visibleAccessibleIds, eligibleIds);
  const visibleIndex = visibleAccessibleIds.indexOf(itemId);
  const targetVisibleIndex = visibleIndex + delta;
  if (visibleIndex < 0 || targetVisibleIndex < 0 || targetVisibleIndex >= visibleAccessibleIds.length) {
    return { changed: false, nextIds: workingIds };
  }

  const neighborId = visibleAccessibleIds[targetVisibleIndex];
  const rawIndex = workingIds.indexOf(itemId);
  const rawNeighborIndex = workingIds.indexOf(neighborId);
  if (rawIndex < 0 || rawNeighborIndex < 0) {
    return { changed: false, nextIds: workingIds };
  }

  const next = [...workingIds];
  [next[rawIndex], next[rawNeighborIndex]] = [next[rawNeighborIndex], next[rawIndex]];
  return { changed: true, nextIds: next };
}

export function parseStoredWorkspacePrefs(raw: string | null): StoredWorkspacePrefs {
  if (!raw) {
    return { recent: [], pinnedIds: null };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredWorkspacePrefs>;
    const validRecent = Array.isArray(parsed.recent)
      ? parsed.recent
          .filter((page): page is VisitedPage =>
            !!page &&
            typeof page.name === 'string' &&
            typeof page.path === 'string' &&
            typeof page.icon === 'string'
          )
          .slice(0, MAX_RECENT_ITEMS)
      : [];

    let validPins: string[] | null = null;
    if (Array.isArray(parsed.pinnedIds)) {
      const deduped: string[] = [];
      for (const id of parsed.pinnedIds) {
        if (typeof id === 'string' && id.trim() && !deduped.includes(id)) {
          deduped.push(id);
          if (deduped.length >= MAX_STORED_PINNED_ITEMS) break;
        }
      }
      validPins = deduped;
    }

    return { recent: validRecent, pinnedIds: validPins };
  } catch {
    return { recent: [], pinnedIds: null };
  }
}
