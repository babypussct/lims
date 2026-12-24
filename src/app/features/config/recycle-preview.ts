import {
  collection, documentId, getDocsFromServer, limit, orderBy, query, startAfter, where,
  type Firestore, type QueryConstraint,
} from 'firebase/firestore';

export interface RecycleCandidate {
  id: string;
  type: 'inventory' | 'standard';
  data: Record<string, unknown>;
}

const sources = [
  ['inventory', '_isDeleted', true],
  ['reference_standards', '_isDeleted', true],
  ['reference_standards', 'status', 'DELETED'],
] as const;

// A failed page can be retried in the same view and access scope. Never use
// this checkpoint as authorization for a destructive operation.
export class RecyclePreview {
  private source = 0;
  private cursor = '';
  private readonly rows = new Map<string, RecycleCandidate>();

  constructor(readonly scope: string) {}

  async load(
    page: (name: string, field: string, value: true | 'DELETED', after: string) =>
      Promise<{ id: string; data: Record<string, unknown> }[]>,
    current: () => boolean,
  ): Promise<RecycleCandidate[]> {
    while (this.source < sources.length) {
      const [name, field, value] = sources[this.source];
      const data = await page(name, field, value, this.cursor);
      if (!current()) throw new Error('RECYCLE_SCOPE_CHANGED');
      const type = name === 'inventory' ? 'inventory' : 'standard';
      for (const row of data) this.rows.set(type + ':' + row.id, { ...row, type });
      if (data.length < 100) {
        this.source++;
        this.cursor = '';
      } else {
        this.cursor = data[data.length - 1].id;
      }
    }
    return [...this.rows.values()];
  }
}

export function referencesInventory(data: Record<string, unknown>, ids: ReadonlySet<string>): boolean {
  return ['items', 'ingredients', 'consumables'].some(field => {
    const rows = data[field];
    if (!Array.isArray(rows)) return false;
    return rows.some(row => ids.has(row?.name) || (Array.isArray(row?.ingredients) &&
      row.ingredients.some((ingredient: {name: string}) => ids.has(ingredient?.name))));
  });
}

// Read-only preflight for the existing confirmation flow. A missing permission,
// offline response or incomplete page must not count as absence of references.
export async function canProceedWithRecycle(
  db: Firestore, base: string, items: readonly RecycleCandidate[], current: () => boolean,
): Promise<boolean> {
  if (!items.length || !current()) return false;
  const inventory = new Set<string>();
  const standards: string[] = [];
  for (const item of items) {
    if (item.type === 'inventory') inventory.add(item.id);
    else standards.push(item.id);
  }

  async function read(path: string, ...filters: QueryConstraint[]) {
    if (!current()) throw new Error('RECYCLE_SCOPE_CHANGED');
    return getDocsFromServer(query(collection(db, base + '/' + path), ...filters));
  }

  for (let i = 0; i < standards.length; i += 30) {
    const ids = standards.slice(i, i + 30);
    for (const name of ['standard_requests', 'standard_usages', 'purchase_requests', 'standard_code_registry']) {
      const field = name === 'standard_code_registry' ? 'currentStandardId' : 'standardId';
      if (!(await read(name, where(field, 'in', ids), limit(1))).empty) return false;
    }
  }
  for (const item of items) {
    const path = item.type === 'inventory' ? 'inventory/' + item.id + '/history'
      : 'reference_standards/' + item.id + '/logs';
    if (!(await read(path, limit(1))).empty) return false;
  }
  // Embedded inventory IDs in arrays of maps cannot be queried as a scalar.
  // Only inspect them on an explicit, confirmed action, once per group.
  if (inventory.size) {
    for (const name of ['sops', 'recipes', 'requests']) {
      let after = '';
      for (;;) {
        const page = await read(name, orderBy(documentId()), ...(after ? [startAfter(after)] : []), limit(100));
        if (page.docs.some(row => referencesInventory(row.data(), inventory))) return false;
        if (page.size < 100) break;
        after = page.docs[page.size - 1].id;
      }
    }
  }
  // Refresh the previewed documents last, including lifecycle and soft-delete state.
  for (const type of ['inventory', 'standard'] as const) {
    const group = items.filter(item => item.type === type);
    for (let i = 0; i < group.length; i += 30) {
      const chunk = group.slice(i, i + 30);
      const rows = await read(type === 'inventory' ? 'inventory' : 'reference_standards',
        where(documentId(), 'in', chunk.map(item => item.id)));
      if (rows.size !== chunk.length || rows.docs.some(row => {
        const data = row.data();
        const before = chunk.find(item => item.id === row.id)?.data;
        return !before || (data['_isDeleted'] !== true && !(type === 'standard' && data['status'] === 'DELETED'))
          || ['status', '_isDeleted', 'internal_id', 'lifecycle_status', 'lastUpdated', 'current_request_id']
            .some(key => JSON.stringify(before[key]) !== JSON.stringify(data[key]))
          || (type === 'standard' && (data['current_request_id'] || data['has_pending_request']));
      })) return false;
    }
  }
  return current();
}
