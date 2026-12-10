import { InventoryItem } from '../../core/models/inventory.model';
import { Request } from '../../core/models/request.model';
import { StandardRequest } from '../../core/models/standard.model';
import {
  NavigationAccessContext,
  NavigationItem,
  canAccessNavigationTarget,
  canAccessRouteSegment
} from '../../core/layout/navigation.config';
import { PERMISSIONS } from '../../core/auth/permission-catalog';
import {
  StandardExpiryAlertSummary,
  parseStandardDate,
  startOfLocalDay
} from '../../shared/utils/standard-fefo';
import { timestampToDate, timestampToMillis } from '../../shared/utils/timestamp';
import type { WorkspaceLauncherKind } from './workspace-launcher.utils';

export const WORKSPACE_SHORTCUT_LAUNCHER_MAP: Readonly<Record<string, WorkspaceLauncherKind>> = {
  'smart-batch': 'smart-batch',
  'prep': 'prep',
  'standards': 'standards',
  'traceability': 'traceability'
};

export type WorkspaceShortcutAction =
  | { allowed: false; kind: 'denied' }
  | { allowed: true; kind: 'launcher'; launcherKind: WorkspaceLauncherKind }
  | { allowed: true; kind: 'route'; path: string };

export interface WorkspaceShortcutMeta {
  description: string;
  accentClass: string;
  usesLauncher: boolean;
}

const SHORTCUT_META_MAP: Readonly<Record<string, { description: string; accentClass: string }>> = {
  'smart-batch': {
    description: 'Chọn SOP và lập mẻ mới',
    accentClass: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
  },
  'prep': {
    description: 'Chọn chế độ tính pha chế',
    accentClass: 'bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-300'
  },
  'standards': {
    description: 'Tìm hoặc quét QR lô chuẩn',
    accentClass: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300'
  },
  'traceability': {
    description: 'Quét QR hoặc tra mã hồ sơ',
    accentClass: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300'
  },
  'results': {
    description: 'Mở danh sách mẻ & nhập kết quả',
    accentClass: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300'
  },
  'inventory': {
    description: 'Tồn kho & định mức hóa chất',
    accentClass: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
  },
  'documents': {
    description: 'Mở phiếu giao nhận trên Drive',
    accentClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
  },
  'standard-requests': {
    description: 'Quản lý yêu cầu mượn & trả chuẩn',
    accentClass: 'bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-300'
  },
  'requests': {
    description: 'Duyệt và theo dõi yêu cầu SOP',
    accentClass: 'bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-300'
  },
  'result-explorer': {
    description: 'Tra cứu kết quả đã công bố',
    accentClass: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
  },
  'overview': {
    description: 'KPI, biểu đồ & tình trạng phòng',
    accentClass: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
  },
  'stats': {
    description: 'Báo cáo tổng hợp & xuất dữ liệu',
    accentClass: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-300'
  },
  'duty-stats': {
    description: 'Theo dõi lịch trực phòng lab',
    accentClass: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300'
  },
  'standard-usage': {
    description: 'Lịch sử sử dụng chất chuẩn',
    accentClass: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300'
  },
  'editor': {
    description: 'Soạn thảo & cập nhật SOP',
    accentClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
  }
};

export function getWorkspaceShortcutMeta(itemId: string): WorkspaceShortcutMeta {
  const entry = SHORTCUT_META_MAP[itemId];
  return {
    description: entry?.description || 'Mở nhanh chức năng',
    accentClass: entry?.accentClass || 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    usesLauncher: Object.prototype.hasOwnProperty.call(WORKSPACE_SHORTCUT_LAUNCHER_MAP, itemId)
  };
}

export function resolveWorkspaceShortcutAction(
  item: Pick<NavigationItem, 'id' | 'path' | 'access' | 'denyStandardAuditMode'>,
  context: NavigationAccessContext
): WorkspaceShortcutAction {
  const allowedByItem = canAccessNavigationTarget(item.access, item.denyStandardAuditMode, context);
  const allowedByRoute = canAccessRouteSegment(item.path, context);
  if (!allowedByItem || !allowedByRoute) {
    return { allowed: false, kind: 'denied' };
  }

  const launcherKind = WORKSPACE_SHORTCUT_LAUNCHER_MAP[item.id];
  if (launcherKind) {
    return { allowed: true, kind: 'launcher', launcherKind };
  }

  return {
    allowed: true,
    kind: 'route',
    path: item.path.startsWith('/') ? item.path : `/${item.path}`
  };
}

export interface WorkspaceActionItem {
  id: string;
  title: string;
  subtitle: string;
  countLabel: string;
  icon: string;
  tone: 'indigo' | 'amber' | 'rose' | 'slate';
  kind: 'action' | 'waiting';
  path: string;
  queryParams?: Record<string, string>;
}

export interface WorkspaceContinueItem {
  id: string;
  title: string;
  subtitle: string;
  statusLabel: string;
  hasLocalDraft: boolean;
  isLockedByMe: boolean;
  primaryPath: string[];
  secondaryLinks: { label: string; path: string[]; icon: string }[];
}

export interface WorkspaceActionInput {
  uid: string | undefined;
  displayName: string | undefined;
  canApproveSop: boolean;
  canApproveStandards: boolean;
  accessContext: NavigationAccessContext;
  requests: readonly Request[];
  standardRequests: readonly StandardRequest[];
  inventory: readonly InventoryItem[];
  expiryAlertSummary: StandardExpiryAlertSummary | null;
  now?: Date;
}

export interface WorkspaceContinueInput {
  uid: string | undefined;
  displayName: string | undefined;
  userEmail?: string | null;
  accessContext: NavigationAccessContext;
  approvedRequests: readonly Request[];
  localDraftIds: ReadonlySet<string>;
}

export function isRequestLockedByUser(
  lockedBy: string | null | undefined,
  uid: string | undefined,
  userEmail?: string | null
): boolean {
  if (!lockedBy) return false;
  if (uid && lockedBy === uid) return true;
  const normalizedEmail = (userEmail || '').trim().toLowerCase();
  return !!normalizedEmail && lockedBy.trim().toLowerCase() === normalizedEmail;
}

export function isRequestOwnedByUser(
  request: Pick<Request, 'createdByUid' | 'user'>,
  uid: string | undefined,
  displayName: string | undefined
): boolean {
  if (!uid) return false;
  if (request.createdByUid) return request.createdByUid === uid;
  return !!displayName && request.user === displayName;
}

export function evaluateStandardExpirySummaryAlert(
  summary: StandardExpiryAlertSummary | null,
  now: Date = new Date()
): WorkspaceActionItem | null {
  if (!summary) return null;
  if (summary.totalCount === 0 || !summary.mostUrgent) {
    if (!summary.truncated) return null;
    return {
      id: 'expiring-standards',
      title: 'Chưa thể kiểm tra đầy đủ hạn dùng chất chuẩn',
      subtitle: 'Dữ liệu chưa đầy đủ. Mở danh mục chất chuẩn để kiểm tra thêm.',
      countLabel: '?',
      icon: 'fa-vial-circle-check',
      tone: 'amber',
      kind: 'action',
      path: '/standards'
    };
  }

  const urgent = summary.mostUrgent;
  const expiryMs = parseStandardDate(urgent.expiry_date);
  const todayStart = startOfLocalDay(now);
  const diffDays = expiryMs !== null
    ? Math.round((expiryMs - todayStart) / (24 * 60 * 60 * 1000))
    : 0;

  const hasExpired = summary.expiredCount > 0;
  const countSuffix = summary.truncated ? '+' : '';
  const countLabel = `${summary.totalCount}${countSuffix}`;

  const title = hasExpired
    ? 'Chất chuẩn đã hết hạn cần xử lý'
    : 'Chất chuẩn sắp hết hạn trong 30 ngày';

  const parts: string[] = [];
  if (summary.expiredCount > 0) parts.push(`${summary.expiredCount} đã hết hạn`);
  if (summary.expiringSoonCount > 0) parts.push(`${summary.expiringSoonCount} sắp hết hạn`);
  const urgentText = diffDays < 0
    ? `Gần nhất: ${urgent.name} (quá hạn ${Math.abs(diffDays)} ngày)`
    : diffDays === 0
      ? `Gần nhất: ${urgent.name} (hết hạn hôm nay)`
      : `Gần nhất: ${urgent.name} (còn ${diffDays} ngày)`;

  const incompleteNote = summary.truncated ? ' · Số lượng tối thiểu, dữ liệu chưa đầy đủ' : '';
  const subtitle = `${parts.join(' · ')} · ${urgentText}${incompleteNote}`;

  return {
    id: 'expiring-standards',
    title,
    subtitle,
    countLabel,
    icon: 'fa-vial-circle-check',
    tone: hasExpired ? 'rose' : 'amber',
    kind: 'action',
    path: !summary.truncated && summary.totalCount === 1 && urgent.id ? `/standards/${urgent.id}` : '/standards'
  };
}

export function buildWorkspaceActionItems(input: WorkspaceActionInput): WorkspaceActionItem[] {
  const {
    uid,
    displayName,
    canApproveSop,
    canApproveStandards,
    accessContext,
    requests,
    standardRequests,
    inventory,
    expiryAlertSummary,
    now = new Date()
  } = input;

  const items: WorkspaceActionItem[] = [];

  // 1. SOP Requests
  if (canAccessRouteSegment('requests', accessContext)) {
    if (canApproveSop) {
      if (requests.length > 0) {
        items.push({
          id: 'approve-sop',
          title: 'Yêu cầu SOP chờ phê duyệt',
          subtitle: 'Cần bạn kiểm tra và duyệt xuất kho / chạy mẻ',
          countLabel: `${requests.length}`,
          icon: 'fa-clipboard-list',
          tone: 'indigo',
          kind: 'action',
          path: '/requests'
        });
      }
    } else if (uid) {
      const myPending = requests.filter(r => isRequestOwnedByUser(r, uid, displayName));
      if (myPending.length > 0) {
        items.push({
          id: 'waiting-sop',
          title: 'Yêu cầu SOP của tôi đang chờ duyệt',
          subtitle: 'Đang chờ quản lý phê duyệt',
          countLabel: `${myPending.length}`,
          icon: 'fa-hourglass-half',
          tone: 'slate',
          kind: 'waiting',
          path: '/requests'
        });
      }
    }
  }

  // 2. Standard Requests (hidden in Standard Audit Mode)
  if (canAccessRouteSegment('standard-requests', accessContext)) {
    if (canApproveStandards) {
      const toApprove = standardRequests.filter(
        r => r.status === 'PENDING_APPROVAL' || r.status === 'PENDING_RETURN'
      );
      if (toApprove.length > 0) {
        items.push({
          id: 'approve-std',
          title: 'Yêu cầu chất chuẩn cần duyệt / nhận trả',
          subtitle: 'Yêu cầu mượn hoặc báo trả chuẩn đang chờ xử lý',
          countLabel: `${toApprove.length}`,
          icon: 'fa-clipboard-check',
          tone: 'amber',
          kind: 'action',
          path: '/standard-requests'
        });
      }
    } else if (uid) {
      const myStdWaiting = standardRequests.filter(
        r => r.requestedBy === uid && (r.status === 'PENDING_APPROVAL' || r.status === 'PENDING_RETURN')
      );
      if (myStdWaiting.length > 0) {
        const returnCount = myStdWaiting.filter(r => r.status === 'PENDING_RETURN').length;
        const borrowCount = myStdWaiting.length - returnCount;
        const subtitle = returnCount > 0 && borrowCount > 0
          ? `${borrowCount} chờ duyệt mượn · ${returnCount} chờ xác nhận trả`
          : returnCount > 0
            ? 'Đang chờ quản lý xác nhận trả chuẩn'
            : 'Đang chờ phê duyệt cấp phát chất chuẩn';
        items.push({
          id: 'waiting-std',
          title: 'Yêu cầu chất chuẩn của tôi đang chờ xử lý',
          subtitle,
          countLabel: `${myStdWaiting.length}`,
          icon: 'fa-hourglass-half',
          tone: 'slate',
          kind: 'waiting',
          path: '/standard-requests'
        });
      }
    }
  }

  // 3. Low Stock Inventory alert (uses threshold ?? 5 so threshold 0 is respected)
  if (canAccessRouteSegment('inventory', accessContext)) {
    const lowStock = inventory.filter(i => i.stock <= (i.threshold ?? 5));
    if (lowStock.length > 0) {
      items.push({
        id: 'low-stock',
        title: 'Hóa chất dưới định mức tồn kho',
        subtitle: 'Kiểm tra danh sách hóa chất cần bổ sung',
        countLabel: `${lowStock.length}`,
        icon: 'fa-box-open',
        tone: 'rose',
        kind: 'action',
        path: '/inventory'
      });
    }
  }

  // 4. Expiring / expired reference standards from dedicated bounded expiry-alert query
  if (canAccessRouteSegment('standards', accessContext)) {
    const stdAlert = evaluateStandardExpirySummaryAlert(expiryAlertSummary, now);
    if (stdAlert) {
      const managesStandards = canApproveStandards || accessContext.hasPermission(PERMISSIONS.STANDARD_EDIT);
      if (managesStandards) {
        items.push(stdAlert);
      } else if (expiryAlertSummary?.totalCount) {
        items.push({ ...stdAlert, title: expiryAlertSummary.expiredCount > 0
          ? 'Chất chuẩn bạn từng sử dụng đã hết hạn'
          : 'Chất chuẩn bạn từng sử dụng sắp hết hạn trong 30 ngày' });
      }
    }
  }

  return items.slice(0, 5);
}

export function buildWorkspaceContinueItems(input: WorkspaceContinueInput): WorkspaceContinueItem[] {
  const { uid, displayName, userEmail, accessContext, approvedRequests, localDraftIds } = input;
  if (!uid || !canAccessRouteSegment('results', accessContext)) {
    return [];
  }

  const canTrace = canAccessRouteSegment('traceability', accessContext);
  const canViewBatch = canAccessRouteSegment('results-view', accessContext);

  const candidates = approvedRequests
    .filter(req => {
      if (!req.id) return false;
      if (req.status === 'completed' || req.analysisResultSummary?.status === 'completed') return false;
      const isCreator = isRequestOwnedByUser(req, uid, displayName);
      const isLocker = isRequestLockedByUser(req.lockedBy, uid, userEmail);
      const hasDraft = localDraftIds.has(req.id);
      return isCreator || isLocker || hasDraft;
    })
    .slice()
    .sort((a, b) => {
      const aTime = timestampToMillis(a.lastUpdated || a.approvedAt || a.timestamp) ?? 0;
      const bTime = timestampToMillis(b.lastUpdated || b.approvedAt || b.timestamp) ?? 0;
      return bTime - aTime;
    })
    .slice(0, 4);

  return candidates.map(req => {
    const hasLocalDraft = localDraftIds.has(req.id);
    const isLockedByMe = isRequestLockedByUser(req.lockedBy, uid, userEmail);
    const isServerDraft = req.analysisResultSummary?.status === 'draft';
    const sampleCount = req.sampleList?.length || 0;
    const dateObj = timestampToDate(req.lastUpdated || req.approvedAt || req.timestamp);
    const dateText = dateObj
      ? dateObj.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
      : '';

    const subtitleParts = [
      sampleCount > 0 ? `${sampleCount} mẫu` : '',
      dateText ? `Cập nhật ${dateText}` : ''
    ].filter(Boolean);

    const secondaryLinks: { label: string; path: string[]; icon: string }[] = [];
    if (canViewBatch) {
      secondaryLinks.push({ label: 'Xem mẻ', path: ['/results-view', req.id], icon: 'fa-eye' });
    }
    if (canTrace) {
      secondaryLinks.push({ label: 'Truy xuất', path: ['/traceability', req.id], icon: 'fa-route' });
    }

    return {
      id: req.id,
      title: req.sopName || `Mẻ ${req.id.slice(0, 8)}`,
      subtitle: subtitleParts.join(' · ') || 'Mẻ đang thực hiện',
      statusLabel: hasLocalDraft
        ? 'Có bản nháp trên máy'
        : isLockedByMe
          ? 'Bạn đang giữ khóa'
          : isServerDraft
            ? 'Đang nhập nháp'
            : 'Chờ nhập kết quả',
      hasLocalDraft,
      isLockedByMe,
      primaryPath: ['/results', req.id],
      secondaryLinks
    };
  });
}
