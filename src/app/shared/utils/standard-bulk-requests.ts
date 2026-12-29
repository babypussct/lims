import { StandardRequest } from '../../core/models/standard.model';
import { canAssign, getFefoUnavailableReason, isStandardExpired } from './standard-fefo';
import { normalizeStandardUnit } from './standard-amount';

export type BulkRequestMode = 'approve' | 'receive';
export type BulkRequestState = 'idle' | 'running' | 'done' | 'failed';

/** One lot in the bulk dialog. Values are a snapshot; the server transaction re-checks them. */
export interface BulkRequestRow {
  requestId: string;
  standardId: string;
  requesterUid: string;
  requesterName: string;
  standardName: string;
  code: string;
  lot: string;
  unit: string;
  stock: number;
  expiryDate: string;
  purpose: string;
  amount: number | null;
  /** Already deducted while the lot was borrowed; the confirmed total cannot be lower. */
  loggedAmount: number;
  isDepleted: boolean;
  disposalReason: string;
  sopTags: string[];
  selected: boolean;
  /** Set when the lot has to be handled on its own; such a row cannot be selected. */
  blockedReason: string | null;
  state: BulkRequestState;
  message: string;
}

export interface BulkRequestGroup {
  requesterUid: string;
  requesterName: string;
  rows: BulkRequestRow[];
}

const STATUS_BY_MODE = { approve: 'PENDING_APPROVAL', receive: 'PENDING_RETURN' } as const;

function blockedReason(mode: BulkRequestMode, request: StandardRequest, now: Date): string | null {
  const standard = request.standardDetails;
  if (!standard) return 'Chưa tải được thông tin lọ chuẩn';
  if (mode === 'approve') {
    if (canAssign(standard, now)) return null;
    return getFefoUnavailableReason({ ...standard, has_pending_request: false }, now) || 'Không sẵn sàng để giao';
  }
  if (standard.current_request_id !== request.id) return 'Lọ không còn được giao theo yêu cầu này';
  const unit = standard.unit || 'mg';
  if (request.reportedUnit && normalizeStandardUnit(request.reportedUnit) !== normalizeStandardUnit(unit)) {
    return 'Đơn vị báo cáo khác đơn vị tồn, hãy nhận riêng lọ này';
  }
  return null;
}

export function buildBulkRequestRows(
  mode: BulkRequestMode,
  requests: readonly StandardRequest[],
  now: Date = new Date()
): BulkRequestRow[] {
  return requests
    .filter(request => request.id && request.status === STATUS_BY_MODE[mode] && !request._isDeleted)
    .map(request => {
      const standard = request.standardDetails;
      const loggedAmount = Math.max(0, Number(request.totalAmountUsed || 0));
      return {
        requestId: request.id!,
        standardId: request.standardId,
        requesterUid: request.requestedBy,
        requesterName: request.requestedByName,
        standardName: request.standardName,
        code: standard?.internal_id || request.internalId || '',
        lot: request.lotNumber || standard?.lot_number || '',
        unit: standard?.unit || 'mg',
        stock: Number(standard?.current_amount || 0),
        expiryDate: standard?.expiry_date || '',
        purpose: request.purpose || '',
        amount: mode === 'approve' ? request.expectedAmount ?? null : request.reportedAmountUsed ?? loggedAmount,
        loggedAmount,
        isDepleted: mode === 'receive' && !!request.reportedDepleted,
        disposalReason: '',
        sopTags: request.sopTags || [],
        selected: false,
        blockedReason: blockedReason(mode, request, now),
        state: 'idle' as const,
        message: '',
      };
    });
}

export function groupBulkRequestRows(rows: readonly BulkRequestRow[]): BulkRequestGroup[] {
  const groups = new Map<string, BulkRequestGroup>();
  for (const row of rows) {
    const group = groups.get(row.requesterUid)
      ?? { requesterUid: row.requesterUid, requesterName: row.requesterName, rows: [] };
    group.rows.push(row);
    groups.set(row.requesterUid, group);
  }
  return [...groups.values()].sort((a, b) => a.requesterName.localeCompare(b.requesterName, 'vi'));
}

/** What is still left in the bottle once the entered total is confirmed. */
export function bulkRemainingAmount(row: BulkRequestRow): number {
  return Math.max(0, row.stock - Math.max(0, (row.amount ?? 0) - row.loggedAmount));
}

export function bulkRequestRowError(mode: BulkRequestMode, row: BulkRequestRow): string | null {
  if (row.blockedReason) return row.blockedReason;
  if (mode === 'approve') {
    if (!row.purpose.trim()) return 'Yêu cầu chưa ghi mục đích, hãy duyệt riêng';
    if (row.amount !== null && (!Number.isFinite(row.amount) || row.amount < 0)) return 'Lượng dự kiến phải là số không âm';
    return null;
  }
  if (row.amount === null || !Number.isFinite(row.amount)) return 'Nhập lượng đã dùng';
  if (row.amount < row.loggedAmount) return `Không được nhỏ hơn ${row.loggedAmount} ${row.unit} đã ghi nhận`;
  if (row.amount - row.loggedAmount > row.stock + 1e-9) return `Vượt quá tồn ${row.stock} ${row.unit}`;
  if (row.isDepleted && bulkRemainingAmount(row) > 1e-9 && !row.disposalReason.trim()) return 'Nhập lý do hủy phần còn lại';
  return null;
}

/** Selecting one request for a lot releases any other request for the same lot. */
export function selectBulkRequestRows(
  rows: readonly BulkRequestRow[],
  requestIds: ReadonlySet<string>,
  selected: boolean
): BulkRequestRow[] {
  const taken = new Set<string>();
  const next = rows.map(row => {
    if (!requestIds.has(row.requestId) || row.blockedReason || row.state === 'done') return row;
    if (!selected) return { ...row, selected: false };
    if (taken.has(row.standardId)) return { ...row, selected: false };
    taken.add(row.standardId);
    return { ...row, selected: true };
  });
  return next.map(row => row.selected && taken.has(row.standardId) && !requestIds.has(row.requestId)
    ? { ...row, selected: false }
    : row);
}

/**
 * Runs lots one after another. A refused lot is reported and does not stop the
 * others; `canContinue` stops the run when the signed-in account changes.
 */
export async function runBulkRequests(
  rows: readonly BulkRequestRow[],
  action: (row: BulkRequestRow) => Promise<string | void>,
  onUpdate: (requestId: string, state: BulkRequestState, message: string) => void,
  canContinue: () => boolean = () => true
): Promise<{ done: number; failed: number; stopped: boolean }> {
  let done = 0;
  let failed = 0;
  for (const row of rows) {
    if (!canContinue()) return { done, failed, stopped: true };
    onUpdate(row.requestId, 'running', '');
    try {
      const note = await action(row);
      done++;
      onUpdate(row.requestId, 'done', note || '');
    } catch (error) {
      failed++;
      onUpdate(row.requestId, 'failed', error instanceof Error ? error.message : String(error));
    }
  }
  return { done, failed, stopped: false };
}

/** Lots past their expiry date that somebody is still using. */
export function findExpiredHeldRequests<T extends StandardRequest>(requests: readonly T[], now: Date = new Date()): T[] {
  return requests.filter(request =>
    request.status === 'IN_PROGRESS' && !request._isDeleted &&
    isStandardExpired(request.standardDetails?.expiry_date, now));
}
