import type { ReferenceStandard } from '../../core/models/standard.model';

/**
 * Status values that represent a standard available to operational screens.
 *
 * Historical/admin flows must deliberately omit this constraint when they
 * need to inspect, restore, audit, or reconcile soft-deleted standards.
 */
export const ACTIVE_STANDARD_STATUSES = [
  'AVAILABLE',
  'IN_USE',
  'DEPLETED',
  'ACTIVE'
] as const;

export type ActiveStandardStatus = typeof ACTIVE_STANDARD_STATUSES[number];

export function isActiveStandardStatus(value: unknown): value is ActiveStandardStatus {
  return typeof value === 'string'
    && (ACTIVE_STANDARD_STATUSES as readonly string[]).includes(value);
}

/** Matches StandardCrudService.generateSearchKey() normalization for Firestore `search_key` prefix queries. */
export function normalizeStandardSearchKeyTerm(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Diacritic- and đ/Đ-insensitive normalization for client-side matching. */
export function normalizeStandardMatchText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export const MAX_STANDARD_SEARCH_TOKENS = 60;
const TOKEN_PREFIX_MIN_LEN = 3;
const TOKEN_PREFIX_MAX_LEN = 10;

export function isLikelyInternalIdToken(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  return /^(?:SDHET|[A-Za-z]{1,2}\d[A-Za-z0-9]{1,5})$/i.test(trimmed);
}

export function isLikelyCasToken(raw: string): boolean {
  return /^\d{2,7}-\d{2}-\d$/.test(String(raw || '').trim());
}

export function isLikelyStandardCodeToken(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (trimmed.length < 2 || trimmed.length > 48 || /\s/.test(trimmed)) return false;
  if (isLikelyInternalIdToken(trimmed) || isLikelyCasToken(trimmed)) return true;
  return /[0-9]/.test(trimmed) && /^[A-Za-z0-9._-]+$/.test(trimmed);
}

/**
 * Generates deduplicated case variants for legacy Firestore equality (`in`)
 * queries on fields that predate `*_norm` normalization (lot_number, product_code).
 */
export function buildLegacyCaseVariants(rawCode: string): string[] {
  const trimmed = String(rawCode || '').trim();
  if (!trimmed) return [];
  const variants = new Set<string>([trimmed, trimmed.toUpperCase(), trimmed.toLowerCase()]);
  return [...variants];
}

/**
 * Extracts normalized word and code tokens from a user query or standard text.
 * Preserves compound hyphenated codes (e.g. `1912-24-9`, `lot-2026a`) AND splits
 * punctuation/hyphens so mid-name words (e.g. `dichlorophenoxyacetic` inside
 * `2,4-Dichlorophenoxyacetic acid`) are individually indexed and searchable.
 */
export function extractStandardQueryTokens(raw: string): string[] {
  const normalized = normalizeStandardMatchText(raw);
  if (!normalized) return [];

  const tokens = new Set<string>();
  // 1. Compound tokens separated by whitespace / major delimiters (keeps hyphens like CAS or LOT-A)
  for (const part of normalized.split(/[\s,;/()[\]{}:]+/)) {
    const cleaned = part.replace(/^[-_.]+|[-_.]+$/g, '');
    if (cleaned.length >= 2) tokens.add(cleaned);
  }
  // 2. Sub-word tokens split on hyphens/underscores/dots (e.g. 2,4-Dichlorophenoxyacetic -> dichlorophenoxyacetic)
  for (const part of normalized.split(/[\s,;/()[\]{}:._-]+/)) {
    if (part.length >= 2) tokens.add(part);
  }
  return [...tokens];
}

/**
 * Picks the most discriminative token from a query for Firestore `array-contains` lookup.
 */
export function selectPrimaryStandardQueryToken(rawQuery: string): string | null {
  const tokens = extractStandardQueryTokens(rawQuery);
  if (tokens.length === 0) return null;
  // Prefer the longest token (most selective for Firestore array-contains).
  return tokens.reduce((best, token) => (token.length > best.length ? token : best), tokens[0]);
}

/**
 * Builds bounded, normalized `search_tokens` for a ReferenceStandard document.
 * Prioritizes exact normalized identifiers first (internal_id, lot_number,
 * product_code, cas_number, id), then full word tokens, then short prefixes
 * (lengths 3..10) so cold prefix and mid-name token queries execute in 1 bounded
 * Firestore `array-contains` query without scanning the collection.
 */
export function generateStandardSearchTokens(std: Partial<ReferenceStandard>): string[] {
  const tokens = new Set<string>();
  const add = (value: string) => {
    if (!value || value.length < 2 || tokens.size >= MAX_STANDARD_SEARCH_TOKENS) return;
    tokens.add(value);
  };

  // Priority 1: exact normalized business codes
  for (const codeField of [std.internal_id, std.lot_number, std.product_code, std.cas_number, std.id]) {
    const norm = normalizeStandardMatchText(codeField || '');
    if (norm.length >= 2) add(norm);
  }

  // Priority 2: full word/sub-word tokens across all searchable fields
  const textParts = [
    std.name,
    std.canonical_name,
    std.original_name,
    std.chemical_name,
    std.internal_id,
    std.cas_number,
    std.product_code,
    std.lot_number,
    std.manufacturer,
    std.id
  ].filter(Boolean) as string[];

  const fullTokens: string[] = [];
  for (const part of textParts) {
    for (const token of extractStandardQueryTokens(part)) {
      if (!tokens.has(token)) {
        add(token);
      }
      fullTokens.push(token);
    }
  }

  // Priority 3: prefixes (3..10 chars) of unique full tokens so mid-word prefix typing works
  const seenBase = new Set<string>();
  for (const token of fullTokens) {
    if (tokens.size >= MAX_STANDARD_SEARCH_TOKENS) break;
    if (seenBase.has(token) || token.length < TOKEN_PREFIX_MIN_LEN) continue;
    seenBase.add(token);
    const maxLen = Math.min(TOKEN_PREFIX_MAX_LEN, token.length - 1);
    for (let len = TOKEN_PREFIX_MIN_LEN; len <= maxLen; len++) {
      add(token.slice(0, len));
      if (tokens.size >= MAX_STANDARD_SEARCH_TOKENS) break;
    }
  }

  return [...tokens];
}

export interface StandardSearchIndexFields {
  search_tokens: string[];
  lot_number_norm: string;
  product_code_norm: string;
  cas_number_norm: string;
}

export function buildStandardSearchIndexFields(std: Partial<ReferenceStandard>): StandardSearchIndexFields {
  return {
    search_tokens: generateStandardSearchTokens(std),
    lot_number_norm: normalizeStandardMatchText(std.lot_number || ''),
    product_code_norm: normalizeStandardMatchText(std.product_code || ''),
    cas_number_norm: normalizeStandardMatchText(std.cas_number || '')
  };
}

export function matchesOperationalStandardQuery(std: ReferenceStandard, rawQuery: string): boolean {
  if (!std || std._isDeleted === true || std.status === 'DELETED') return false;
  const q = normalizeStandardMatchText(rawQuery);
  if (!q) return true;
  const haystack = normalizeStandardMatchText(
    `${std.name || ''} ${std.canonical_name || ''} ${std.original_name || ''} ${std.chemical_name || ''} ${std.internal_id || ''} ${std.lot_number || ''} ${std.cas_number || ''} ${std.product_code || ''} ${std.manufacturer || ''} ${std.id || ''}`
  );
  if (haystack.includes(q)) return true;
  const words = q.split(/\s+/).filter(Boolean);
  return words.length > 1 && words.every(word => haystack.includes(word));
}

export interface StandardCodeMatchClassification {
  matches: ReferenceStandard[];
  exactMatches: ReferenceStandard[];
  ambiguousExact: boolean;
}

export function classifyStandardCodeMatches(
  standards: readonly ReferenceStandard[],
  rawQuery: string,
  limit = 12
): StandardCodeMatchClassification {
  const q = normalizeStandardMatchText(rawQuery);
  const active = standards.filter(std => std && std._isDeleted !== true && std.status !== 'DELETED');

  if (!q) {
    return {
      matches: active.slice(0, limit),
      exactMatches: [],
      ambiguousExact: false
    };
  }

  const exactMatches: ReferenceStandard[] = [];
  const partialMatches: ReferenceStandard[] = [];

  for (const std of active) {
    const idNorm = normalizeStandardMatchText(std.id || '');
    const internalNorm = normalizeStandardMatchText(std.internal_id || '');
    const lotNorm = normalizeStandardMatchText(std.lot_number || '');
    const productNorm = normalizeStandardMatchText(std.product_code || '');

    if (
      idNorm === q ||
      (internalNorm && internalNorm === q) ||
      (lotNorm && lotNorm === q) ||
      (productNorm && productNorm === q)
    ) {
      exactMatches.push(std);
      continue;
    }

    if (matchesOperationalStandardQuery(std, q)) {
      partialMatches.push(std);
    }
  }

  return {
    matches: [...exactMatches, ...partialMatches].slice(0, limit),
    exactMatches,
    ambiguousExact: exactMatches.length > 1
  };
}
