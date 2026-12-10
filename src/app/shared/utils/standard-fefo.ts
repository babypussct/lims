import { ReferenceStandard, StandardRequest, UsageLog } from '../../core/models/standard.model';
import { isActiveStandardStatus } from './standard-query';
import {
  isCurrentStandardLifecycle,
  isReleasedStandardLifecycle,
} from './standard-internal-id';

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parse a stored standard date without treating YYYY-MM-DD as UTC.
 * Returns local midnight for date-only values and null for invalid values.
 */
export function parseStandardDate(value: string | null | undefined): number | null {
  const raw = value?.trim();
  if (!raw) return null;

  const dateOnly = DATE_ONLY_PATTERN.exec(raw);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const parsed = new Date(year, month - 1, day);

    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      return null;
    }
    return parsed.getTime();
  }

  const parsed = new Date(raw);
  const timestamp = parsed.getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function startOfLocalDay(now: Date = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

export function isStandardExpired(
  expiryDate: string | null | undefined,
  now: Date = new Date()
): boolean {
  const expiry = parseStandardDate(expiryDate);
  return expiry !== null && expiry < startOfLocalDay(now);
}

/**
 * An expired physical record may release its reusable business code only when
 * no borrow/holder workflow is still open. The caller performs the actual
 * close + reassign atomically in the registry transaction.
 */
export function canAutoReleaseExpiredStandard(
  standard: ReferenceStandard | null | undefined,
  now: Date = new Date()
): boolean {
  return Boolean(
    standard &&
    isCurrentStandardLifecycle(standard) &&
    isStandardExpired(standard.expiry_date, now) &&
    !standard.current_holder &&
    !standard.current_holder_uid &&
    !standard.current_request_id &&
    !standard.has_pending_request
  );
}

/** Normalize user-entered names so FEFO groups are stable across case/spacing/accents. */
export function normalizeStandardName(name: string | null | undefined): string {
  return (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('vi');
}

/**
 * Whether the lot can enter the borrow/dispense workflow.
 * A pending request is handled separately so existing UIs can still show
 * the "Chờ duyệt" action state.
 */
export function canAssign(std: ReferenceStandard, now: Date = new Date()): boolean {
  if (!std || !isCurrentStandardLifecycle(std)) return false;
  if (std.status === 'IN_USE' || std.status === 'DEPLETED' || std.status === 'DELETED') return false;
  if (std.current_holder || std.current_request_id) return false;

  const currentAmount = Number(std.current_amount);
  if (!Number.isFinite(currentAmount) || currentAmount <= 0) return false;

  if (std.expiry_date) {
    const expiry = parseStandardDate(std.expiry_date);
    if (expiry === null || expiry < startOfLocalDay(now)) return false;
  }

  return true;
}

/** A FEFO candidate must also be unreserved by another pending request. */
export function isFefoCandidate(std: ReferenceStandard, now: Date = new Date()): boolean {
  return canAssign(std, now) && !std.has_pending_request;
}

export function getFefoUnavailableReason(
  std: ReferenceStandard,
  now: Date = new Date()
): string | null {
  if (std._isDeleted) return 'Đã xóa';
  if (isReleasedStandardLifecycle(std)) return 'Đã trả Mã quản lý nội bộ về sổ mã';
  if (std.status === 'IN_USE' || std.current_holder || std.current_request_id) return 'Đang sử dụng';
  if (std.status === 'DEPLETED' || !Number.isFinite(Number(std.current_amount)) || Number(std.current_amount) <= 0) {
    return 'Đã hết';
  }
  if (std.has_pending_request) return 'Chờ duyệt';
  if (std.expiry_date && parseStandardDate(std.expiry_date) === null) return 'Hạn dùng không hợp lệ';
  if (isStandardExpired(std.expiry_date, now)) return 'Hết hạn';
  return null;
}

function amountForSort(std: ReferenceStandard): number {
  const amount = Number(std.current_amount);
  return Number.isFinite(amount) ? amount : Number.POSITIVE_INFINITY;
}

function identityForSort(std: ReferenceStandard): string {
  return std.internal_id || std.lot_number || 'Chưa có mã quản lý';
}

/**
 * FEFO order used everywhere in the standards workflow:
 * available/unreserved -> nearest valid expiry -> least remaining amount ->
 * oldest receipt date -> stable natural identifier.
 * Lots without an expiry remain usable for backward compatibility, but rank
 * after lots with a known valid expiry.
 */
export function compareStandardsByFefo(
  a: ReferenceStandard,
  b: ReferenceStandard,
  now: Date = new Date()
): number {
  const aCandidate = isFefoCandidate(a, now);
  const bCandidate = isFefoCandidate(b, now);
  if (aCandidate !== bCandidate) return aCandidate ? -1 : 1;

  const aExpiry = parseStandardDate(a.expiry_date) ?? Number.POSITIVE_INFINITY;
  const bExpiry = parseStandardDate(b.expiry_date) ?? Number.POSITIVE_INFINITY;
  if (aExpiry !== bExpiry) return aExpiry - bExpiry;

  const aAmount = amountForSort(a);
  const bAmount = amountForSort(b);
  if (aAmount !== bAmount) return aAmount < bAmount ? -1 : 1;

  const aReceived = parseStandardDate(a.received_date) ?? Number.POSITIVE_INFINITY;
  const bReceived = parseStandardDate(b.received_date) ?? Number.POSITIVE_INFINITY;
  if (aReceived !== bReceived) return aReceived - bReceived;

  return identityForSort(a).localeCompare(identityForSort(b), undefined, {
    numeric: true,
    sensitivity: 'base'
  });
}

export function sortStandardsByFefo(
  standards: readonly ReferenceStandard[],
  now: Date = new Date()
): ReferenceStandard[] {
  return [...standards].sort((a, b) => compareStandardsByFefo(a, b, now));
}

export function getSameStandardLots(
  current: ReferenceStandard,
  standards: readonly ReferenceStandard[],
  includeCurrent = true
): ReferenceStandard[] {
  const groupName = normalizeStandardName(current.name);
  if (!groupName) return [];

  return standards.filter(std =>
    isCurrentStandardLifecycle(std) &&
    (includeCurrent || std.id !== current.id) &&
    normalizeStandardName(std.name) === groupName
  );
}

export function getFefoPriorityStandard(
  current: ReferenceStandard,
  standards: readonly ReferenceStandard[],
  now: Date = new Date()
): ReferenceStandard | null {
  // The detail page loads `current` separately from the delta-sync cache.
  // Always inject the fresh current record and replace any stale cached copy;
  // otherwise a cache miss can incorrectly promote the first sibling.
  const group = [
    current,
    ...getSameStandardLots(current, standards, true).filter(std => std.id !== current.id)
  ];
  return sortStandardsByFefo(group, now).find(std => isFefoCandidate(std, now)) ?? null;
}

export function getFefoPredecessor(
  current: ReferenceStandard,
  standards: readonly ReferenceStandard[],
  now: Date = new Date()
): ReferenceStandard | null {
  if (!isFefoCandidate(current, now)) return null;
  const priority = getFefoPriorityStandard(current, standards, now);
  return priority && priority.id !== current.id ? priority : null;
}

export function isFefoPriorityStandard(
  current: ReferenceStandard,
  standards: readonly ReferenceStandard[],
  now: Date = new Date()
): boolean {
  const priority = getFefoPriorityStandard(current, standards, now);
  return !!priority && priority.id === current.id;
}


export interface StandardExpiryAlertSummary {
  mostUrgent: ReferenceStandard | null;
  expiredCount: number;
  expiringSoonCount: number;
  totalCount: number;
  truncated: boolean;
}

/** Match physical lot IDs by stable employee UID, including completed loans. */
export function getPersonallyUsedStandardIds(
  uid: string,
  requests: readonly StandardRequest[],
  logs: readonly UsageLog[] = []
): string[] {
  const ids = new Set<string>();
  for (const request of requests) {
    if (request.requestedBy !== uid || request._isDeleted || request.rolledBackAt) continue;
    if (!['IN_PROGRESS', 'PENDING_RETURN', 'PENDING_DEPLETION', 'COMPLETED'].includes(request.status)) continue;
    if (request.standardId) ids.add(request.standardId);
  }
  for (const log of logs) {
    if (log.userId !== uid || log._isDeleted || log.rolledBackAt) continue;
    if (log.standardId) ids.add(log.standardId);
  }
  return [...ids];
}

/**
 * Summarizes monitored active lots that are already expired or expiring within `windowDays`.
 * Intentionally separate from FEFO dispensing (`isFefoCandidate`): includes expired,
 * in-use, and reserved operational lots while excluding deleted, depleted, disposed,
 * released, and closed lots.
 */
export function summarizeStandardExpiryAlerts(
  standards: readonly ReferenceStandard[],
  windowDays = 30,
  now: Date = new Date(),
  truncated = false
): StandardExpiryAlertSummary {
  const todayStart = startOfLocalDay(now);
  const cutoffMs = todayStart + windowDays * 24 * 60 * 60 * 1000;

  const matching: { standard: ReferenceStandard; expiryMs: number }[] = [];
  let expiredCount = 0;
  let expiringSoonCount = 0;

  for (const standard of standards) {
    if (!standard || standard._isDeleted || standard.status === 'DELETED' || standard.status === 'DEPLETED') continue;
    if (!isActiveStandardStatus(standard.status)) continue;
    if (!isCurrentStandardLifecycle(standard)) continue;

    const expiryMs = parseStandardDate(standard.expiry_date);
    if (expiryMs === null || expiryMs > cutoffMs) continue;

    if (expiryMs < todayStart) expiredCount++;
    else expiringSoonCount++;

    matching.push({ standard, expiryMs });
  }

  matching.sort((a, b) => a.expiryMs - b.expiryMs);

  return {
    mostUrgent: matching[0]?.standard ?? null,
    expiredCount,
    expiringSoonCount,
    totalCount: matching.length,
    truncated
  };
}
