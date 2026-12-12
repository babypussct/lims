import type { PublishedValue } from '../../shared/utils/published-report-values';
import type {
  ExplorerBatchScan,
  ExplorerFilters,
  ExplorerPublication,
  ExplorerSampleFilters,
  ExplorerSamplePublication,
  ExplorerScope,
  ExplorerWarning,
} from './result-explorer-api.service';

export type ExplorerMode = 'batches' | 'sample';
export type ExplorerDetailTab = 'pdf' | 'results' | 'qc' | 'history';
export type DatePresetKey = 'today' | '7d' | 'this_month' | '30d' | '90d' | 'custom';
export type TokenGroupKey = 'samples' | 'batches' | 'sops' | 'targets';

export const MAX_DATE_RANGE_DAYS = 90;
export const MAX_GROUP_VALUES = 20;
export const MAX_GROUP_LENGTH = 360;
export const MAX_SEARCH_LENGTH = 120;
export const MAX_SAMPLE_QUERY_LENGTH = 120;

export const TOKEN_GROUP_LABELS: Record<TokenGroupKey, string> = {
  samples: 'Mã số mẫu',
  batches: 'Mã mẻ',
  sops: 'SOP',
  targets: 'Chỉ tiêu',
};

export interface BatchDraftFilters {
  from: string;
  to: string;
  scope: ExplorerScope;
  search: string;
  samples: string[];
  batches: string[];
  sops: string[];
  targets: string[];
}

export interface SampleDraftFilters {
  from: string;
  to: string;
  sample: string;
}

export interface SampleSourceContext {
  requestId: string;
  ownerRequestId: string;
  seriesId: string | null;
  version: number | null;
  pdfUrl: string | null;
  sampleCode: string;
}

export interface BatchDraftValidation {
  valid: boolean;
  firstError: string;
  fieldErrors: Partial<Record<'dates' | 'search' | TokenGroupKey, string>>;
}

export interface SampleDraftValidation {
  valid: boolean;
  firstError: string;
  fieldErrors: Partial<Record<'dates' | 'sample', string>>;
  multiSampleSuggestion: string[];
}

export interface ScanProgressInfo {
  determinate: boolean;
  totalDays: number;
  checkedDays: number;
  remainingDays: number;
  percent: number;
  isExhausted: boolean;
  summaryLabel: string;
  detailLabel: string;
}

export interface HistorySeriesGroup {
  groupKey: string;
  ownerRequestId: string;
  seriesId: string | null;
  title: string;
  isLegacyNoSeries: boolean;
  items: ExplorerPublication[];
}

const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;
const BUDGET_WARNING_CODES = new Set(['READ_BUDGET', 'HISTORY_READ_BUDGET']);
const QC_WARNING_CODES = new Set(['QC_UNVERIFIED']);
const SINGLE_SAMPLE_HINT_PATTERN = /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9._/-]{1,39}$/;

export function vnDate(offsetDays = 0, nowMs = Date.now()): string {
  return new Date(nowMs + VN_OFFSET_MS + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

export function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export function inclusiveDaySpan(from: string, to: string): number | null {
  if (!isValidCalendarDate(from) || !isValidCalendarDate(to) || from > to) return null;
  const fromMs = Date.parse(from + 'T00:00:00Z');
  const toMs = Date.parse(to + 'T00:00:00Z');
  return Math.round((toMs - fromMs) / DAY_MS) + 1;
}

export function defaultDateRange(nowMs = Date.now()): { from: string; to: string } {
  const today = vnDate(0, nowMs);
  return { from: today.slice(0, 7) + '-01', to: today };
}

export function presetDateRange(
  preset: Exclude<DatePresetKey, 'custom'>,
  nowMs = Date.now()
): { from: string; to: string } {
  const today = vnDate(0, nowMs);
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: vnDate(-6, nowMs), to: today };
    case 'this_month':
      return defaultDateRange(nowMs);
    case '30d':
      return { from: vnDate(-29, nowMs), to: today };
    case '90d':
      return { from: vnDate(-(MAX_DATE_RANGE_DAYS - 1), nowMs), to: today };
  }
}

export function detectDatePreset(from: string, to: string, nowMs = Date.now()): DatePresetKey {
  const presets: Exclude<DatePresetKey, 'custom'>[] = ['today', '7d', 'this_month', '30d', '90d'];
  for (const preset of presets) {
    const range = presetDateRange(preset, nowMs);
    if (range.from === from && range.to === to) return preset;
  }
  return 'custom';
}

export function validateDateRange(from: string, to: string, today = vnDate()): string {
  if (!isValidCalendarDate(from) || !isValidCalendarDate(to)) {
    return 'Chọn khoảng ngày hiệu lực hợp lệ (tối đa 90 ngày, không sau hôm nay).';
  }
  if (from > to) {
    return 'Ngày bắt đầu không được sau ngày kết thúc.';
  }
  if (to > today) {
    return 'Ngày kết thúc không được sau hôm nay.';
  }
  const days = inclusiveDaySpan(from, to);
  if (days === null || days > MAX_DATE_RANGE_DAYS) {
    return `Khoảng ngày đang là ${days ?? 0} ngày (tối đa ${MAX_DATE_RANGE_DAYS} ngày, tính cả ngày đầu và ngày cuối).`;
  }
  return '';
}

export function createDefaultBatchDraft(nowMs = Date.now()): BatchDraftFilters {
  const { from, to } = defaultDateRange(nowMs);
  return {
    from,
    to,
    scope: 'completed',
    search: '',
    samples: [],
    batches: [],
    sops: [],
    targets: [],
  };
}

export function createDefaultSampleDraft(nowMs = Date.now()): SampleDraftFilters {
  const { from, to } = defaultDateRange(nowMs);
  return { from, to, sample: '' };
}

export function cloneBatchDraft(draft: BatchDraftFilters): BatchDraftFilters {
  return {
    from: draft.from,
    to: draft.to,
    scope: draft.scope,
    search: draft.search,
    samples: [...draft.samples],
    batches: [...draft.batches],
    sops: [...draft.sops],
    targets: [...draft.targets],
  };
}

export function cloneSampleDraft(draft: SampleDraftFilters): SampleDraftFilters {
  return {
    from: draft.from,
    to: draft.to,
    sample: draft.sample,
  };
}

export function normalizeTokenKey(value: string): string {
  return value.trim().toLocaleLowerCase('vi');
}

export function parseTokenInput(raw: string): { tokens: string[]; duplicateCount: number } {
  const parts = raw
    .split(/[\r\n\t,]+/)
    .map(part => part.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const tokens: string[] = [];
  let duplicateCount = 0;
  for (const part of parts) {
    const key = normalizeTokenKey(part);
    if (seen.has(key)) {
      duplicateCount++;
      continue;
    }
    seen.add(key);
    tokens.push(part);
  }
  return { tokens, duplicateCount };
}

export function mergeTokenLists(
  existing: readonly string[],
  incomingRaw: string
): { tokens: string[]; addedCount: number; duplicateCount: number } {
  const seen = new Set(existing.map(normalizeTokenKey));
  const tokens = [...existing];
  const parsed = parseTokenInput(incomingRaw);
  let addedCount = 0;
  let duplicateCount = parsed.duplicateCount;
  for (const item of parsed.tokens) {
    const key = normalizeTokenKey(item);
    if (seen.has(key)) {
      duplicateCount++;
      continue;
    }
    seen.add(key);
    tokens.push(item);
    addedCount++;
  }
  return { tokens, addedCount, duplicateCount };
}

export function serializeTokenGroup(tokens: readonly string[]): string {
  return tokens.map(item => item.trim()).filter(Boolean).join(', ');
}

export function validateBatchDraft(draft: BatchDraftFilters, today = vnDate()): BatchDraftValidation {
  const fieldErrors: Partial<Record<'dates' | 'search' | TokenGroupKey, string>> = {};
  const dateError = validateDateRange(draft.from, draft.to, today);
  if (dateError) fieldErrors.dates = dateError;

  const trimmedSearch = draft.search.trim();
  if (trimmedSearch.length > MAX_SEARCH_LENGTH) {
    fieldErrors.search = `Từ khóa chung dài ${trimmedSearch.length}/${MAX_SEARCH_LENGTH} ký tự. Hãy rút ngắn.`;
  }

  for (const group of ['samples', 'batches', 'sops', 'targets'] as const) {
    const tokens = draft[group];
    const invalidToken = tokens.find(token => /[\r\n,]/.test(token));
    if (invalidToken) {
      fieldErrors[group] = `${TOKEN_GROUP_LABELS[group]} chứa ký tự phân cách không hợp lệ.`;
      continue;
    }
    if (tokens.length > MAX_GROUP_VALUES) {
      fieldErrors[group] = `${TOKEN_GROUP_LABELS[group]} đang có ${tokens.length}/${MAX_GROUP_VALUES} giá trị. Hãy bớt ${tokens.length - MAX_GROUP_VALUES} mục (không tự cắt).`;
      continue;
    }
    const serialized = serializeTokenGroup(tokens);
    if (serialized.length > MAX_GROUP_LENGTH) {
      fieldErrors[group] = `${TOKEN_GROUP_LABELS[group]} dài ${serialized.length}/${MAX_GROUP_LENGTH} ký tự. Hãy rút ngắn danh sách.`;
    }
  }

  const firstError = fieldErrors.dates
    || fieldErrors.search
    || fieldErrors.samples
    || fieldErrors.batches
    || fieldErrors.sops
    || fieldErrors.targets
    || '';

  return { valid: !firstError, firstError, fieldErrors };
}

export function validateSampleDraft(draft: SampleDraftFilters, today = vnDate()): SampleDraftValidation {
  const fieldErrors: Partial<Record<'dates' | 'sample', string>> = {};
  let multiSampleSuggestion: string[] = [];

  const raw = draft.sample;
  const trimmed = raw.trim();
  if (!trimmed) {
    fieldErrors.sample = 'Nhập một mã số mẫu chính xác.';
  } else if (/[\r\n\t,]/.test(raw)) {
    const parsed = parseTokenInput(raw);
    if (parsed.tokens.length > 1) {
      multiSampleSuggestion = parsed.tokens;
      fieldErrors.sample = `Phát hiện ${parsed.tokens.length} mã mẫu. Chế độ này chỉ nhận 1 mã mẫu chính xác; bạn có thể chuyển danh sách sang “Theo mẻ phân tích”.`;
    } else {
      fieldErrors.sample = 'Mã số mẫu không được chứa dấu phẩy, tab hoặc xuống dòng.';
    }
  } else if (trimmed.length > MAX_SAMPLE_QUERY_LENGTH) {
    fieldErrors.sample = `Mã số mẫu dài ${trimmed.length}/${MAX_SAMPLE_QUERY_LENGTH} ký tự.`;
  }

  const dateError = validateDateRange(draft.from, draft.to, today);
  if (dateError) fieldErrors.dates = dateError;

  const firstError = fieldErrors.sample || fieldErrors.dates || '';
  return { valid: !firstError, firstError, fieldErrors, multiSampleSuggestion };
}

export function toExplorerBatchFilters(draft: BatchDraftFilters): ExplorerFilters {
  const filters: ExplorerFilters = {
    from: draft.from,
    to: draft.to,
    search: draft.search.trim(),
    scope: draft.scope,
  };
  for (const group of ['samples', 'batches', 'sops', 'targets'] as const) {
    const serialized = serializeTokenGroup(draft[group]);
    if (serialized) filters[group] = serialized;
  }
  return filters;
}

export function toExplorerSampleFilters(draft: SampleDraftFilters): ExplorerSampleFilters {
  return {
    sample: draft.sample.trim(),
    from: draft.from,
    to: draft.to,
  };
}

function normalizedGroupList(raw: string | undefined): string[] {
  if (!raw) return [];
  return [...new Set(parseTokenInput(raw).tokens.map(normalizeTokenKey))].sort();
}

export function areBatchFiltersEqual(draft: BatchDraftFilters, applied: ExplorerFilters | null): boolean {
  if (!applied) return false;
  if (draft.from !== applied.from || draft.to !== applied.to) return false;
  if ((draft.scope || 'completed') !== (applied.scope || 'completed')) return false;
  if (draft.search.trim().toLocaleLowerCase('vi') !== (applied.search || '').trim().toLocaleLowerCase('vi')) {
    return false;
  }
  for (const group of ['samples', 'batches', 'sops', 'targets'] as const) {
    const draftNorm = [...new Set(draft[group].map(normalizeTokenKey))].sort();
    const appliedNorm = normalizedGroupList(applied[group]);
    if (draftNorm.length !== appliedNorm.length) return false;
    for (let i = 0; i < draftNorm.length; i++) {
      if (draftNorm[i] !== appliedNorm[i]) return false;
    }
  }
  return true;
}

export function areSampleFiltersEqual(draft: SampleDraftFilters, applied: ExplorerSampleFilters | null): boolean {
  if (!applied) return false;
  return (
    draft.from === applied.from &&
    draft.to === applied.to &&
    normalizeTokenKey(draft.sample) === normalizeTokenKey(applied.sample)
  );
}

export function countActiveBatchAdvancedFilters(draft: BatchDraftFilters): number {
  let count = 0;
  if (draft.scope === 'unfinished') count++;
  count += draft.samples.length + draft.batches.length + draft.sops.length + draft.targets.length;
  return count;
}

export function detectSingleSampleHint(draft: BatchDraftFilters): string | null {
  if (draft.scope !== 'completed') return null;
  if (draft.batches.length || draft.sops.length || draft.targets.length) return null;
  if (draft.samples.length === 1 && !draft.search.trim()) {
    return draft.samples[0].trim() || null;
  }
  if (!draft.samples.length) {
    const trimmed = draft.search.trim();
    if (SINGLE_SAMPLE_HINT_PATTERN.test(trimmed)) return trimmed;
  }
  return null;
}

export function formatVnDateDisplay(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function computeScanProgress(
  scan: ExplorerBatchScan | null,
  hasMore: boolean
): ScanProgressInfo {
  if (!scan) {
    return {
      determinate: false,
      totalDays: 0,
      checkedDays: 0,
      remainingDays: 0,
      percent: 0,
      isExhausted: !hasMore,
      summaryLabel: hasMore ? 'Còn dữ liệu chưa quét hết' : 'Chưa có thông tin phạm vi quét',
      detailLabel: hasMore ? 'Bấm Quét tiếp để tiếp tục.' : 'Không xác định được số ngày đã quét từ máy chủ.',
    };
  }

  const totalDays = inclusiveDaySpan(scan.from, scan.to);
  if (totalDays === null) {
    return {
      determinate: false,
      totalDays: 0,
      checkedDays: 0,
      remainingDays: 0,
      percent: 0,
      isExhausted: !hasMore && scan.remainingTo === null,
      summaryLabel: hasMore ? 'Còn phạm vi chưa quét' : 'Đã hoàn tất lượt quét',
      detailLabel: 'Thông tin phạm vi ngày trả về chưa đủ để tính tiến độ theo ngày.',
    };
  }

  if (scan.remainingTo === null && !hasMore) {
    return {
      determinate: true,
      totalDays,
      checkedDays: totalDays,
      remainingDays: 0,
      percent: 100,
      isExhausted: true,
      summaryLabel: `Đã kiểm tra hết ${totalDays}/${totalDays} ngày`,
      detailLabel: `${formatVnDateDisplay(scan.from)} – ${formatVnDateDisplay(scan.to)}`,
    };
  }

  let checkedDays = 0;
  if (scan.checkedFrom && isValidCalendarDate(scan.checkedFrom)) {
    const span = inclusiveDaySpan(scan.checkedFrom, scan.to);
    checkedDays = span !== null ? Math.min(totalDays, Math.max(0, span)) : 0;
  }
  const remainingDays = Math.max(0, totalDays - checkedDays);
  const percent = Math.min(100, Math.max(0, Math.round((checkedDays / totalDays) * 100)));
  const remainingTarget = scan.remainingTo ? formatVnDateDisplay(scan.remainingTo) : formatVnDateDisplay(scan.to);

  return {
    determinate: true,
    totalDays,
    checkedDays,
    remainingDays,
    percent,
    isExhausted: false,
    summaryLabel: `Đã kiểm tra hết ${checkedDays}/${totalDays} ngày`,
    detailLabel: checkedDays > 0
      ? `Xong ${formatVnDateDisplay(scan.checkedFrom)} – ${formatVnDateDisplay(scan.to)} · Còn ${formatVnDateDisplay(scan.from)} – ${remainingTarget}`
      : `Đang quét từ ${remainingTarget} về ${formatVnDateDisplay(scan.from)} (ngày có nhiều mẻ có thể cần nhiều lượt quét)`,
  };
}

export function splitExplorerWarnings(warnings: readonly ExplorerWarning[]): {
  budgetWarnings: ExplorerWarning[];
  integrityWarnings: ExplorerWarning[];
} {
  const budgetWarnings: ExplorerWarning[] = [];
  const integrityWarnings: ExplorerWarning[] = [];
  for (const warning of warnings) {
    if (BUDGET_WARNING_CODES.has(warning.code)) budgetWarnings.push(warning);
    else integrityWarnings.push(warning);
  }
  return { budgetWarnings, integrityWarnings };
}

export function splitPublicationWarnings(warnings: readonly ExplorerWarning[]): {
  qcWarnings: ExplorerWarning[];
  generalWarnings: ExplorerWarning[];
} {
  const qcWarnings: ExplorerWarning[] = [];
  const generalWarnings: ExplorerWarning[] = [];
  for (const warning of warnings) {
    if (QC_WARNING_CODES.has(warning.code)) qcWarnings.push(warning);
    else generalWarnings.push(warning);
  }
  return { qcWarnings, generalWarnings };
}

export function publicationRenderKey(
  pub: Pick<ExplorerPublication, 'ownerRequestId' | 'seriesId' | 'version' | 'historyId' | 'pdfUrl'>
): string {
  return JSON.stringify([pub.ownerRequestId, pub.seriesId, pub.version, pub.historyId, pub.pdfUrl]);
}

export function publicationRequestKey(
  requestId: string,
  pub: Pick<ExplorerPublication, 'ownerRequestId' | 'seriesId' | 'version' | 'historyId'>
): string {
  return JSON.stringify([requestId, pub.ownerRequestId, pub.seriesId, pub.version, pub.historyId]);
}

export function canFetchPublicationDetail(pub: ExplorerPublication): boolean {
  return !!pub.historyId || (pub.seriesId !== null && pub.version !== null && !!pub.pdfUrl);
}

export function matchSampleSourcePublication(
  publications: readonly ExplorerPublication[],
  context: SampleSourceContext | null
): ExplorerPublication | null {
  if (!context) return null;
  const normalizedSample = normalizeTokenKey(context.sampleCode);
  return (
    publications.find(pub => {
      if (pub.ownerRequestId !== context.ownerRequestId) return false;
      if (pub.seriesId !== context.seriesId) return false;
      if (pub.version !== context.version) return false;
      if (context.pdfUrl !== null && pub.pdfUrl !== context.pdfUrl) return false;
      return pub.samples.some(sample => normalizeTokenKey(sample) === normalizedSample);
    }) ?? null
  );
}

export function resolveAutoSelectPublication(
  publications: readonly ExplorerPublication[],
  context: SampleSourceContext | null
): { publication: ExplorerPublication; shouldFetch: boolean } | null {
  if (context) {
    const matched = matchSampleSourcePublication(publications, context);
    if (!matched) return null;
    return { publication: matched, shouldFetch: canFetchPublicationDetail(matched) };
  }
  if (publications.length !== 1) return null;
  const single = publications[0];
  return { publication: single, shouldFetch: canFetchPublicationDetail(single) };
}

export function groupHistoryBySeries(items: readonly ExplorerPublication[]): HistorySeriesGroup[] {
  const groups = new Map<string, HistorySeriesGroup>();

  for (const item of items) {
    const isLegacyNoSeries = item.seriesId === null;
    const groupKey = JSON.stringify([item.ownerRequestId, item.seriesId ?? null]);
    let group = groups.get(groupKey);
    if (!group) {
      const baseTitle = item.groupLabel
        || (item.seriesId ? `Nhóm phiếu (${item.seriesId})` : 'Phiếu toàn mẻ / Legacy');
      group = {
        groupKey,
        ownerRequestId: item.ownerRequestId,
        seriesId: item.seriesId,
        title: baseTitle,
        isLegacyNoSeries,
        items: [],
      };
      groups.set(groupKey, group);
    }
    group.items.push(item);
  }

  // Disambiguate distinct series that happen to share the same human-readable title.
  const titleCounts = new Map<string, number>();
  for (const group of groups.values()) {
    titleCounts.set(group.title, (titleCounts.get(group.title) ?? 0) + 1);
  }
  for (const group of groups.values()) {
    if ((titleCounts.get(group.title) ?? 0) > 1 && group.seriesId) {
      group.title = `${group.title} · ${group.seriesId}`;
    }
    group.items.sort((a, b) => {
      const timeA = a.publishedAt ? Date.parse(a.publishedAt) : Number.NaN;
      const timeB = b.publishedAt ? Date.parse(b.publishedAt) : Number.NaN;
      const validA = Number.isFinite(timeA);
      const validB = Number.isFinite(timeB);
      if (validA && validB && timeA !== timeB) return timeB - timeA;
      if (validA !== validB) return validA ? -1 : 1;
      const verA = a.version ?? -1;
      const verB = b.version ?? -1;
      if (verA !== verB) return verB - verA;
      return (b.historyId || '').localeCompare(a.historyId || '');
    });
  }

  return [...groups.values()];
}

export function filterPublishedValues(rows: readonly PublishedValue[], query: string): PublishedValue[] {
  const needle = normalizeTokenKey(query);
  if (!needle) return [...rows];
  return rows.filter(row =>
    normalizeTokenKey(row.label).includes(needle)
    || normalizeTokenKey(row.analyte).includes(needle)
    || normalizeTokenKey(row.value).includes(needle)
    || normalizeTokenKey(row.unit).includes(needle)
  );
}

export function isHighlightedSample(label: string, sampleCode: string | null): boolean {
  if (!sampleCode) return false;
  return normalizeTokenKey(label) === normalizeTokenKey(sampleCode);
}

export function countUniqueSampleBatches(rows: readonly ExplorerSamplePublication[]): number {
  return new Set(rows.map(row => row.requestId)).size;
}
