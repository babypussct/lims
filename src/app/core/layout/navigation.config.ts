import { PERMISSIONS } from '../auth/permission-catalog';
import { isStandardsAccountUrl } from '../auth/standards-account-routes';

export type NavigationAccess = string | readonly string[] | 'role:manager';

/** Routes that remain operational and must stay hidden from Audit-only UI mode. */
export const STANDARD_AUDIT_RESTRICTED_ROUTES = ['standard-requests', 'standard-stocktake', 'standard-usage'] as const;

export interface NavigationAccessContext {
  isAdmin: boolean;
  isStandardAuditMode: boolean;
  /** Standards-only account: a target without a permission requirement is closed, not open. */
  isStandardsAccount?: boolean;
  hasPermission: (permission: string) => boolean;
}

export interface NavigationItem {
  id: string;
  name: string;
  icon: string;
  path: string;
  activeMatch: string[];
  access?: NavigationAccess;
  lockPermission?: NavigationAccess;
  denyStandardAuditMode?: boolean;
  badgeKey?: 'requests';
  menuHidden?: boolean;
  /** Allows hidden navigation entries (e.g. traceability) to appear in the Workspace Shortcuts customizer without adding them to the Sidebar. */
  shortcutEligible?: boolean;
}

export interface NavigationGroup {
  id: string;
  title: string;
  icon: string;
  items: NavigationItem[];
}

/** Shared page-title map — single source of truth for Header breadcrumbs, Bottom Nav label, etc. */
export const ROUTE_TITLES: Record<string, string> = {
  'dashboard': 'Trang Chủ',
  'overview': 'Tổng Quan',
  'inventory': 'Kho Hóa Chất',
  'calculator': 'Vận Hành SOP',
  'requests': 'Quản Lý Yêu Cầu',
  'stats': 'Báo Cáo',
  'duty-stats': 'Lịch Trực',
  'settings': 'Cài Đặt',
  'standards': 'Chất Chuẩn Đối Chiếu',
  'recipes': 'Thư Viện Công Thức',
  'prep': 'Chuẩn bị dung dịch',
  'daily-checklist': 'Theo Dõi Mẫu Ngày',
  'smart-batch': 'Lập Mẻ Phân Tích',
  'traceability': 'Truy Xuất Nguồn Gốc',
  'documents': 'Giao Nhận Mẫu',
  'qc-spike': 'Theo Dõi QC Spike',
  'results': 'Kết Quả Phân Tích',
  'labels': 'In Tem Nhãn',
  'standard-requests': 'Yêu Cầu Chất Chuẩn',
  'standard-stocktake': 'Kiểm Kê Chất Chuẩn',
  'standard-usage': 'Nhật Ký Chất Chuẩn',
  'editor': 'Trình Soạn SOP',
  'target-groups': 'Nhóm Chỉ Tiêu',
  'master-targets': 'Master Chỉ Tiêu',
  'matrix-types': 'Loại Nền Mẫu',
  'master-devices': 'Thiết Bị Phân Tích',
  'sample-description-master': 'Mô Tả Mẫu',
  'results-view': 'Xem Kết Quả',
  'result-explorer': 'Tra cứu kết quả',
  'help': 'Trung tâm hướng dẫn',
};

/** Shared page-icon map — FA icon class for each route segment */
export const ROUTE_ICONS: Record<string, string> = {
  'dashboard': 'fa-house',
  'overview': 'fa-gauge-high',
  'inventory': 'fa-boxes-stacked',
  'calculator': 'fa-calculator',
  'requests': 'fa-clipboard-list',
  'stats': 'fa-chart-pie',
  'duty-stats': 'fa-user-clock',
  'settings': 'fa-sliders',
  'standards': 'fa-vial-circle-check',
  'recipes': 'fa-book-bookmark',
  'prep': 'fa-flask-vial',
  'daily-checklist': 'fa-calendar-check',
  'smart-batch': 'fa-layer-group',
  'traceability': 'fa-route',
  'documents': 'fa-file-signature',
  'qc-spike': 'fa-chart-line',
  'results': 'fa-square-poll-vertical',
  'labels': 'fa-barcode',
  'standard-requests': 'fa-clipboard-check',
  'standard-stocktake': 'fa-clipboard-list',
  'standard-usage': 'fa-clock-rotate-left',
  'editor': 'fa-pen-ruler',
  'target-groups': 'fa-bullseye',
  'master-targets': 'fa-crosshairs',
  'matrix-types': 'fa-table-cells',
  'master-devices': 'fa-microscope',
  'sample-description-master': 'fa-tags',
  'results-view': 'fa-square-poll-vertical',
  'result-explorer': 'fa-magnifying-glass',
  'help': 'fa-circle-question',
};

/** Quyền truy cập route dùng chung cho guard-aware navigation/search. */
export const ROUTE_ACCESS: Partial<Record<string, NavigationAccess>> = {
  'calculator': PERMISSIONS.SOP_VIEW,
  'smart-batch': PERMISSIONS.BATCH_RUN,
  'inventory': PERMISSIONS.INVENTORY_VIEW,
  'standards': [PERMISSIONS.STANDARD_VIEW, PERMISSIONS.STANDARD_AUDIT_VIEW],
  'daily-checklist': PERMISSIONS.SOP_VIEW,
  'standard-requests': [PERMISSIONS.STANDARD_REQUEST, PERMISSIONS.STANDARD_EDIT, PERMISSIONS.STANDARD_APPROVE],
  'standard-stocktake': [PERMISSIONS.STANDARD_EDIT, PERMISSIONS.STANDARD_APPROVE],
  'standard-usage': PERMISSIONS.STANDARD_LOG_VIEW,
  'recipes': PERMISSIONS.RECIPE_VIEW,
  'target-groups': PERMISSIONS.MASTER_DATA_MANAGE,
  'master-targets': PERMISSIONS.MASTER_DATA_MANAGE,
  'matrix-types': PERMISSIONS.MASTER_DATA_MANAGE,
  'master-devices': PERMISSIONS.MASTER_DATA_MANAGE,
  'sample-description-master': PERMISSIONS.MASTER_DATA_MANAGE,
  'requests': PERMISSIONS.SOP_VIEW,
  'qc-spike': PERMISSIONS.SOP_VIEW,
  'results': PERMISSIONS.SOP_VIEW,
  'results-view': PERMISSIONS.SOP_VIEW,
  'result-explorer': PERMISSIONS.RESULT_VIEW,
  'stats': PERMISSIONS.REPORT_VIEW,
  'labels': PERMISSIONS.INVENTORY_VIEW,
  'editor': PERMISSIONS.SOP_EDIT
};

export function canAccessNavigationTarget(
  access: NavigationAccess | undefined,
  denyStandardAuditMode: boolean | undefined,
  context: NavigationAccessContext
): boolean {
  if (context.isAdmin) return true;
  if (denyStandardAuditMode && context.isStandardAuditMode) return false;
  if (!access) return !context.isStandardsAccount;
  if (access === 'role:manager') return context.isAdmin;
  if (typeof access !== 'string') {
    return access.some(permission => context.hasPermission(permission));
  }
  return context.hasPermission(access);
}

export function canAccessRouteSegment(
  pathOrSegment: string,
  context: NavigationAccessContext
): boolean {
  const segment = pathOrSegment.replace(/^\//, '').split(/[/?#]/)[0];
  const denyStandardAuditMode = STANDARD_AUDIT_RESTRICTED_ROUTES.some(route => route === segment);
  if (context.isStandardsAccount && !ROUTE_ACCESS[segment]) return isStandardsAccountUrl(pathOrSegment);
  return canAccessNavigationTarget(ROUTE_ACCESS[segment], denyStandardAuditMode, context);
}

export function getNavigationPermissionLabel(
  permission: NavigationAccess | undefined,
  getPermissionName: (permission: string) => string | undefined
): string {
  if (!permission) return 'đặc biệt';
  if (permission === 'role:manager') return 'Quản trị viên';
  if (typeof permission !== 'string') {
    return permission.map(item => getPermissionName(item) || item).join(' / ');
  }
  return getPermissionName(permission) || permission;
}

export function normalizeVietnameseSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export const NAVIGATION_GROUPS: NavigationGroup[] = [
  {
    id: 'overview',
    title: 'Tổng quan',
    icon: 'fa-chart-pie',
    items: [
      { id: 'dashboard', name: 'Trang Chủ', icon: 'fa-house', path: 'dashboard', activeMatch: ['/dashboard'] },
      { id: 'overview', name: 'Tổng Quan', icon: 'fa-gauge-high', path: 'overview', activeMatch: ['/overview'] },
      { id: 'stats', name: 'Báo Cáo', icon: 'fa-chart-pie', path: 'stats', activeMatch: ['/stats'], access: PERMISSIONS.REPORT_VIEW, lockPermission: PERMISSIONS.REPORT_VIEW },
      { id: 'result-explorer', name: 'Tra cứu kết quả', icon: 'fa-magnifying-glass', path: 'result-explorer', activeMatch: ['/result-explorer'], access: PERMISSIONS.RESULT_VIEW, lockPermission: PERMISSIONS.RESULT_VIEW },
      { id: 'traceability', name: 'Truy Xuất Nguồn Gốc', icon: 'fa-route', path: 'traceability', activeMatch: ['/traceability'], menuHidden: true, shortcutEligible: true },
      { id: 'duty-stats', name: 'Lịch Trực', icon: 'fa-user-clock', path: 'duty-stats', activeMatch: ['/duty-stats'] },
      { id: 'documents', name: 'Phiếu Giao Nhận Mẫu', icon: 'fa-file-signature', path: 'documents', activeMatch: ['/documents'] }
    ]
  },
  {
    id: 'operation',
    title: 'Vận hành',
    icon: 'fa-layer-group',
    items: [
      { id: 'calculator', name: 'Vận Hành SOP', icon: 'fa-calculator', path: 'calculator', activeMatch: ['/calculator'], access: PERMISSIONS.SOP_VIEW, lockPermission: PERMISSIONS.SOP_VIEW, menuHidden: true },
      { id: 'smart-batch', name: 'Lập Mẻ Phân Tích', icon: 'fa-layer-group', path: 'smart-batch', activeMatch: ['/smart-batch'], access: PERMISSIONS.BATCH_RUN, lockPermission: PERMISSIONS.BATCH_RUN },
      { id: 'prep', name: 'Chuẩn bị dung dịch', icon: 'fa-flask-vial', path: 'prep', activeMatch: ['/prep'] },
      { id: 'daily-checklist', name: 'Theo Dõi Mẫu Ngày', icon: 'fa-calendar-check', path: 'daily-checklist', activeMatch: ['/daily-checklist'], access: PERMISSIONS.SOP_VIEW, lockPermission: PERMISSIONS.SOP_VIEW, menuHidden: true },
      {
        id: 'qc-spike', name: 'Theo Dõi QC Spike', icon: 'fa-chart-line', path: 'qc-spike',
        activeMatch: ['/qc-spike'], access: PERMISSIONS.SOP_VIEW, lockPermission: PERMISSIONS.SOP_VIEW
      },
      { id: 'results', name: 'Kết Quả Phân Tích', icon: 'fa-square-poll-vertical', path: 'results', activeMatch: ['/results', '/results-view'], access: PERMISSIONS.SOP_VIEW, lockPermission: PERMISSIONS.SOP_VIEW }
    ]
  },
  {
    id: 'storage',
    title: 'Lưu trữ',
    icon: 'fa-boxes-stacked',
    items: [
      { id: 'inventory', name: 'Kho Hóa Chất', icon: 'fa-boxes-stacked', path: 'inventory', activeMatch: ['/inventory', '/labels'], access: PERMISSIONS.INVENTORY_VIEW, lockPermission: PERMISSIONS.INVENTORY_VIEW },
      { id: 'standards', name: 'Chất Chuẩn Đối Chiếu', icon: 'fa-vial-circle-check', path: 'standards', activeMatch: ['/standards', '/standard-stocktake'], access: [PERMISSIONS.STANDARD_VIEW, PERMISSIONS.STANDARD_AUDIT_VIEW], lockPermission: [PERMISSIONS.STANDARD_VIEW, PERMISSIONS.STANDARD_AUDIT_VIEW] },
      { id: 'standard-requests', name: 'Yêu Cầu Chất Chuẩn', icon: 'fa-clipboard-check', path: 'standard-requests', activeMatch: ['/standard-requests'], access: [PERMISSIONS.STANDARD_REQUEST, PERMISSIONS.STANDARD_EDIT, PERMISSIONS.STANDARD_APPROVE], lockPermission: [PERMISSIONS.STANDARD_REQUEST, PERMISSIONS.STANDARD_EDIT, PERMISSIONS.STANDARD_APPROVE], denyStandardAuditMode: true },
      { id: 'standard-usage', name: 'Nhật ký dùng chuẩn', icon: 'fa-clock-rotate-left', path: 'standard-usage', activeMatch: ['/standard-usage'], access: PERMISSIONS.STANDARD_LOG_VIEW, lockPermission: PERMISSIONS.STANDARD_LOG_VIEW, denyStandardAuditMode: true },
      { id: 'recipes', name: 'Thư Viện Công Thức', icon: 'fa-book-bookmark', path: 'settings/recipes', activeMatch: ['/settings/recipes'], access: PERMISSIONS.RECIPE_VIEW, lockPermission: PERMISSIONS.RECIPE_VIEW, menuHidden: true }
    ]
  },
  {
    id: 'administration',
    title: 'Quản trị',
    icon: 'fa-screwdriver-wrench',
    items: [
      { id: 'requests', name: 'Quản Lý Yêu Cầu', icon: 'fa-clipboard-list', path: 'requests', activeMatch: ['/requests'], access: PERMISSIONS.SOP_VIEW, lockPermission: PERMISSIONS.SOP_VIEW, badgeKey: 'requests' },
      { id: 'editor', name: 'Trình Soạn SOP', icon: 'fa-pen-ruler', path: 'editor', activeMatch: ['/editor'], access: PERMISSIONS.SOP_EDIT, lockPermission: PERMISSIONS.SOP_EDIT }
    ]
  }
];

/** The standards pages as one menu, in working order, for an account that has nothing else. */
const STANDARDS_ACCOUNT_NAVIGATION: NavigationGroup[] = [
  {
    id: 'storage',
    title: 'Chất chuẩn',
    icon: 'fa-vial-circle-check',
    items: [
      { id: 'standards', name: 'Chất Chuẩn Đối Chiếu', icon: ROUTE_ICONS['standards'], path: 'standards', activeMatch: ['/standards'], access: ROUTE_ACCESS['standards'] },
      { id: 'standard-requests', name: 'Yêu Cầu Chất Chuẩn', icon: ROUTE_ICONS['standard-requests'], path: 'standard-requests', activeMatch: ['/standard-requests'], access: ROUTE_ACCESS['standard-requests'] },
      { id: 'standard-stocktake', name: 'Kiểm Kê Chất Chuẩn', icon: ROUTE_ICONS['standard-stocktake'], path: 'standard-stocktake', activeMatch: ['/standard-stocktake'], access: ROUTE_ACCESS['standard-stocktake'] },
      { id: 'standard-usage', name: 'Nhật ký dùng chuẩn', icon: ROUTE_ICONS['standard-usage'], path: 'standard-usage', activeMatch: ['/standard-usage'], access: ROUTE_ACCESS['standard-usage'] }
    ]
  }
];

export function navigationGroupsFor(isStandardsAccount: boolean | undefined): NavigationGroup[] {
  return isStandardsAccount ? STANDARDS_ACCOUNT_NAVIGATION : NAVIGATION_GROUPS;
}
