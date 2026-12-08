import { NavigationAccessContext, canAccessRouteSegment, normalizeVietnameseSearchText } from '../../core/layout/navigation.config';
import { PERMISSIONS } from '../../core/auth/permission-catalog';
import { Request } from '../../core/models/request.model';
import { Sop } from '../../core/models/sop.model';
import { ReferenceStandard, StandardRequest } from '../../core/models/standard.model';
import { getFefoUnavailableReason, isFefoCandidate } from '../../shared/utils/standard-fefo';
import { timestampToDate, timestampToMillis } from '../../shared/utils/timestamp';
import { canUserEditResults, isRunActivelyLockedByOthers, ResultEditCapability } from '../results/services/result-write-guard';
import { isRequestOwnedByUser } from './workspace-home.utils';
import type { PrepMode } from '../preparation/prep-domain.types';

export type WorkspaceLauncherKind = 'smart-batch' | 'prep' | 'standards' | 'results';

export interface PrepLauncherModeOption {
  id: PrepMode;
  label: string;
  description: string;
  icon: string;
}

export const PREP_LAUNCHER_MODES: readonly PrepLauncherModeOption[] = [
  {
    id: 'target',
    label: 'Pha nồng độ đích',
    description: 'Tính lượng chất rắn, dung dịch nguồn hoặc hóa chất đậm đặc cần cân/hút.',
    icon: 'fa-bullseye'
  },
  {
    id: 'concentration',
    label: 'Tính nồng độ thực tế',
    description: 'Tính nồng độ từ lượng thực tế đã cân/hút, độ tinh khiết và thể tích định mức.',
    icon: 'fa-flask-vial'
  },
  {
    id: 'series',
    label: 'Dãy chuẩn & QC',
    description: 'Lập trình tự pha dung dịch nguồn, các điểm chuẩn, QC và nội chuẩn.',
    icon: 'fa-diagram-project'
  },
  {
    id: 'spike',
    label: 'Thêm chuẩn (Spike)',
    description: 'Tính lượng dung dịch chuẩn cần thêm vào mẫu ban đầu hoặc dịch chiết.',
    icon: 'fa-vial'
  },
  {
    id: 'result_conversion',
    label: 'Quy đổi kết quả',
    description: 'Quy đổi kết quả đo về mẫu ban đầu theo hệ số pha loãng và độ thu hồi.',
    icon: 'fa-route'
  }
];

export interface LauncherSopOption {
  id: string;
  name: string;
  ref: string;
  category: string;
  isManualOnly: boolean;
  targetCount: number;
}

export function filterLauncherSops(sops: readonly Sop[], rawQuery: string, limit = 16): LauncherSopOption[] {
  const q = normalizeVietnameseSearchText(rawQuery);
  return sops
    .filter(sop => !sop.isArchived)
    .filter(sop => {
      if (!q) return true;
      const haystack = normalizeVietnameseSearchText(
        `${sop.name || ''} ${sop.ref || ''} ${sop.category || ''} ${sop.id || ''}`
      );
      return haystack.includes(q);
    })
    .slice()
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'vi'))
    .slice(0, limit)
    .map(sop => ({
      id: sop.id,
      name: sop.name,
      ref: sop.ref || '',
      category: sop.category || '',
      isManualOnly: !!sop.isManualOnly,
      targetCount: sop.targets?.length || 0
    }));
}

export function parseStandardQrCapture(rawValue: string): string {
  const code = String(rawValue || '').trim();
  if (!code) return '';

  if (code.includes('http') || code.includes('://')) {
    try {
      const stdMatch = code.match(/(?:#\/|\/)standards\/([^/?#]+)/i);
      if (stdMatch?.[1]) {
        return decodeURIComponent(stdMatch[1]).trim();
      }
      const parsed = new URL(code);
      const paramCode = parsed.searchParams.get('search') || parsed.searchParams.get('id');
      if (paramCode) return paramCode.trim();
    } catch {
      // Fall through to raw trimmed code.
    }
  }

  return code;
}

export interface StandardMatchResult {
  matches: ReferenceStandard[];
  exactMatches: ReferenceStandard[];
  ambiguousExact: boolean;
}

export function matchStandardsForLauncher(
  standards: readonly ReferenceStandard[],
  rawQuery: string,
  limit = 12
): StandardMatchResult {
  const q = normalizeVietnameseSearchText(rawQuery);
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
    const idNorm = normalizeVietnameseSearchText(std.id || '');
    const internalNorm = normalizeVietnameseSearchText(std.internal_id || '');
    const lotNorm = normalizeVietnameseSearchText(std.lot_number || '');
    const productNorm = normalizeVietnameseSearchText(std.product_code || '');

    if (idNorm === q || (internalNorm && internalNorm === q) || (lotNorm && lotNorm === q) || (productNorm && productNorm === q)) {
      exactMatches.push(std);
      continue;
    }

    const haystack = normalizeVietnameseSearchText(
      `${std.name || ''} ${std.internal_id || ''} ${std.lot_number || ''} ${std.cas_number || ''} ${std.product_code || ''} ${std.id || ''}`
    );
    if (haystack.includes(q)) {
      partialMatches.push(std);
    }
  }

  return {
    matches: [...exactMatches, ...partialMatches].slice(0, limit),
    exactMatches,
    ambiguousExact: exactMatches.length > 1
  };
}

export interface StandardActionEvaluation {
  canBorrow: boolean;
  borrowDisabledReason: string | null;
  showBorrow: boolean;
  canViewDetail: boolean;
  showUsageLog: boolean;
  borrowRoute: { commands: string[]; queryParams: Record<string, string> };
  detailRoute: { commands: string[] };
  usageRoute: { commands: string[]; queryParams: Record<string, string> };
}

export function evaluateStandardLauncherActions(
  standard: ReferenceStandard,
  activeRequests: readonly StandardRequest[],
  accessContext: NavigationAccessContext
): StandardActionEvaluation {
  const canCreateRequest = !accessContext.isStandardAuditMode && (
    accessContext.isAdmin || accessContext.hasPermission(PERMISSIONS.STANDARD_REQUEST)
  );
  const showUsageLog = canAccessRouteSegment('standard-usage', accessContext);
  const canViewDetail = canAccessRouteSegment('standards', accessContext);

  const hasActiveRequest = activeRequests.some(
    r => r.standardId === standard.id &&
      ['PENDING_APPROVAL', 'IN_PROGRESS', 'PENDING_RETURN'].includes(r.status)
  );

  let borrowDisabledReason: string | null = null;
  if (!canCreateRequest) {
    borrowDisabledReason = accessContext.isStandardAuditMode
      ? 'Chế độ Standard Audit chỉ cho phép tra cứu'
      : 'Tài khoản không có quyền tạo yêu cầu mượn chuẩn';
  } else if (standard.status === 'IN_USE' || standard.has_pending_request || hasActiveRequest) {
    borrowDisabledReason = 'Lô đang được sử dụng hoặc đã có yêu cầu đang chờ';
  } else if (!isFefoCandidate(standard)) {
    borrowDisabledReason = getFefoUnavailableReason(standard) || 'Lô không còn sẵn sàng để mượn';
  }

  return {
    canBorrow: canCreateRequest && borrowDisabledReason === null,
    borrowDisabledReason,
    showBorrow: !accessContext.isStandardAuditMode && canCreateRequest,
    canViewDetail,
    showUsageLog,
    borrowRoute: {
      commands: ['/standard-requests'],
      queryParams: { action: 'request', standardId: standard.id }
    },
    detailRoute: {
      commands: ['/standards', standard.id]
    },
    usageRoute: {
      commands: ['/standard-usage'],
      queryParams: { q: standard.internal_id || standard.name }
    }
  };
}

export interface LauncherResultBatchOption {
  id: string;
  sopId: string;
  sopName: string;
  subtitle: string;
  statusLabel: string;
  actionLabel: string;
  mode: 'edit' | 'view';
  lockedByOther: boolean;
  lockedByName: string;
  hasLocalDraft: boolean;
  commands: string[];
}

export interface BuildLauncherResultBatchesInput {
  approvedRequests: readonly Request[];
  rawQuery: string;
  uid: string | undefined;
  displayName: string | undefined;
  userEmail: string | null | undefined;
  editCapability: ResultEditCapability;
  localDraftIds: ReadonlySet<string>;
  limit?: number;
  nowMs?: number;
}

export function buildLauncherResultBatches(input: BuildLauncherResultBatchesInput): LauncherResultBatchOption[] {
  const {
    approvedRequests,
    rawQuery,
    uid,
    displayName,
    userEmail,
    editCapability,
    localDraftIds,
    limit = 12,
    nowMs = Date.now()
  } = input;

  const q = normalizeVietnameseSearchText(rawQuery);
  const canEdit = canUserEditResults(editCapability);

  const filtered = approvedRequests
    .filter(req => {
      if (!req?.id) return false;
      const status = resolveBatchResultStatus(req);
      // Without a search query, prioritize open batches (pending/draft).
      if (!q && status === 'completed') return false;
      if (!q) return true;

      const sampleText = Array.isArray(req.sampleList) ? req.sampleList.join(' ') : '';
      const haystack = normalizeVietnameseSearchText(
        `${req.sopName || ''} ${req.sopId || ''} ${req.id} ${req.user || ''} ${sampleText}`
      );
      return haystack.includes(q);
    })
    .slice()
    .sort((a, b) => {
      // Rank: local draft -> mine -> most recent
      const aDraft = localDraftIds.has(a.id) ? 1 : 0;
      const bDraft = localDraftIds.has(b.id) ? 1 : 0;
      if (aDraft !== bDraft) return bDraft - aDraft;

      const aMine = isRequestOwnedByUser(a, uid, displayName) ? 1 : 0;
      const bMine = isRequestOwnedByUser(b, uid, displayName) ? 1 : 0;
      if (aMine !== bMine) return bMine - aMine;

      const aTime = timestampToMillis(a.lastUpdated || a.approvedAt || a.timestamp) ?? 0;
      const bTime = timestampToMillis(b.lastUpdated || b.approvedAt || b.timestamp) ?? 0;
      return bTime - aTime;
    })
    .slice(0, limit);

  return filtered.map(req => {
    const status = resolveBatchResultStatus(req);
    const lockedByOther = isRunActivelyLockedByOthers(req, userEmail, nowMs);
    const hasLocalDraft = localDraftIds.has(req.id);
    const isEditable = canEdit && !lockedByOther && status !== 'completed';
    const mode: 'edit' | 'view' = isEditable ? 'edit' : 'view';

    const sampleCount = req.sampleList?.length || 0;
    const dateObj = timestampToDate(req.lastUpdated || req.approvedAt || req.timestamp);
    const dateText = dateObj
      ? dateObj.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
      : '';
    const subtitle = [
      sampleCount > 0 ? `${sampleCount} mẫu` : '',
      req.user ? req.user : '',
      dateText ? `Cập nhật ${dateText}` : ''
    ].filter(Boolean).join(' · ') || `Mẻ ${req.id.slice(0, 8)}`;

    let statusLabel = 'Chờ nhập kết quả';
    if (status === 'completed') {
      statusLabel = 'Hoàn tất';
    } else if (lockedByOther) {
      statusLabel = `Đang khóa bởi ${req.lockedByName || 'KTV khác'}`;
    } else if (hasLocalDraft) {
      statusLabel = 'Có bản nháp trên máy';
    } else if (status === 'draft') {
      statusLabel = 'Đang nhập nháp';
    } else if (!canEdit) {
      statusLabel = 'Chỉ xem';
    }

    return {
      id: req.id,
      sopId: req.sopId,
      sopName: req.sopName || `Mẻ ${req.id.slice(0, 8)}`,
      subtitle,
      statusLabel,
      actionLabel: mode === 'edit' ? 'Nhập kết quả' : 'Xem kết quả',
      mode,
      lockedByOther,
      lockedByName: req.lockedByName || '',
      hasLocalDraft,
      commands: [mode === 'edit' ? '/results' : '/results-view', req.id]
    };
  });
}

function resolveBatchResultStatus(req: Request): 'pending' | 'draft' | 'completed' {
  if (req.status === 'completed' || req.analysisResultSummary?.status === 'completed') {
    return 'completed';
  }
  if (req.status === 'draft' || req.analysisResultSummary?.status === 'draft') {
    return 'draft';
  }
  return 'pending';
}
