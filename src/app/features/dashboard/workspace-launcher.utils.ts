import { NavigationAccessContext, canAccessRouteSegment, normalizeVietnameseSearchText } from '../../core/layout/navigation.config';
import { PERMISSIONS } from '../../core/auth/permission-catalog';
import { Request } from '../../core/models/request.model';
import { Sop } from '../../core/models/sop.model';
import { ReferenceStandard, StandardRequest } from '../../core/models/standard.model';
import { getFefoUnavailableReason, isFefoCandidate } from '../../shared/utils/standard-fefo';
import { matchesOperationalStandardQuery } from '../../shared/utils/standard-query';
import { timestampToDate, timestampToMillis } from '../../shared/utils/timestamp';
import { getTraceabilitySearchCandidate } from '../../shared/utils/traceability-lookup';
import type { PrepMode } from '../preparation/prep-domain.types';

export type WorkspaceLauncherKind = 'smart-batch' | 'prep' | 'standards' | 'traceability';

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

export interface TraceabilityInputAnalysis {
  recordCode: string | null;
  preferredRecord: boolean;
  normalizedQuery: string;
}

export function analyzeTraceabilityLauncherInput(rawValue: string): TraceabilityInputAnalysis {
  const trimmed = String(rawValue || '').trim();
  const normalizedQuery = normalizeVietnameseSearchText(trimmed);
  if (!trimmed) {
    return { recordCode: null, preferredRecord: false, normalizedQuery: '' };
  }

  const candidate = getTraceabilitySearchCandidate(trimmed);
  if (candidate?.preferred) {
    return {
      recordCode: candidate.code,
      preferredRecord: true,
      normalizedQuery
    };
  }

  return {
    recordCode: null,
    preferredRecord: false,
    normalizedQuery
  };
}

export type TraceabilityQrParseResult =
  | { kind: 'record'; code: string }
  | { kind: 'sample_or_text'; value: string }
  | { kind: 'invalid' };

export function parseTraceabilityQrCapture(rawValue: string): TraceabilityQrParseResult {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return { kind: 'invalid' };
  const candidate = getTraceabilitySearchCandidate(trimmed);
  if (candidate?.preferred) {
    return { kind: 'record', code: candidate.code };
  }
  return { kind: 'sample_or_text', value: trimmed };
}

export interface LauncherTraceBatchMatch {
  id: string;
  sopName: string;
  matchedSamples: string[];
  totalSamples: number;
  subtitle: string;
  traceRoute: string[];
  viewResultRoute: string[] | null;
}

export function matchSampleBatchesForTraceability(
  approvedRequests: readonly Request[],
  rawQuery: string,
  accessContext: NavigationAccessContext,
  limit = 10
): LauncherTraceBatchMatch[] {
  if (accessContext.isStandardAuditMode || !canAccessRouteSegment('results', accessContext)) {
    return [];
  }

  const q = normalizeVietnameseSearchText(rawQuery);
  if (q.length < 2) return [];

  const canViewResults = canAccessRouteSegment('results-view', accessContext);

  const matched: { req: Request; matchedSamples: string[]; hasExact: boolean; ts: number }[] = [];
  for (const req of approvedRequests) {
    if (!req?.id || !Array.isArray(req.sampleList) || req.sampleList.length === 0) continue;
    const hits: string[] = [];
    let hasExact = false;
    for (const sample of req.sampleList) {
      const sampleNorm = normalizeVietnameseSearchText(String(sample || ''));
      if (!sampleNorm) continue;
      if (sampleNorm === q) {
        hasExact = true;
        hits.push(String(sample));
      } else if (sampleNorm.includes(q)) {
        hits.push(String(sample));
      }
    }
    if (hits.length > 0) {
      matched.push({
        req,
        matchedSamples: hits,
        hasExact,
        ts: timestampToMillis(req.lastUpdated || req.approvedAt || req.timestamp) ?? 0
      });
    }
  }

  matched.sort((a, b) => {
    if (a.hasExact !== b.hasExact) return a.hasExact ? -1 : 1;
    return b.ts - a.ts;
  });

  return matched.slice(0, limit).map(({ req, matchedSamples }) => {
    const sampleCount = req.sampleList?.length || 0;
    const dateObj = timestampToDate(req.lastUpdated || req.approvedAt || req.timestamp);
    const dateText = dateObj
      ? dateObj.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
      : '';
    const subtitle = [
      req.user || '',
      sampleCount > 0 ? `${sampleCount} mẫu` : '',
      dateText
    ].filter(Boolean).join(' · ') || `Mẻ ${req.id.slice(0, 8)}`;

    return {
      id: req.id,
      sopName: req.sopName || `Mẻ ${req.id.slice(0, 8)}`,
      matchedSamples,
      totalSamples: sampleCount,
      subtitle,
      traceRoute: ['/traceability', req.id],
      viewResultRoute: canViewResults ? ['/results-view', req.id] : null
    };
  });
}
