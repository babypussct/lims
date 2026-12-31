/** Names shown around the pages. A standards-only account sees its own application name. */
export interface AppBrand {
  name: string;
  tagline: string;
  documentTitle: string;
  home: string;
  homeLabel: string;
  searchHint: string;
  searchPlaceholder: string;
}

const LIMS_BRAND: AppBrand = {
  name: 'LIMS',
  tagline: 'Hệ thống quản lý thông tin phòng thí nghiệm',
  documentTitle: 'NAFIQPM6 | LIMS Cloud | Hệ thống quản lý phòng thí nghiệm',
  home: '/dashboard',
  homeLabel: 'Về Trang Chủ',
  searchHint: 'Tìm chức năng, mã truy xuất...',
  searchPlaceholder: 'Tìm chức năng, SOP, hóa chất, chuẩn hoặc mã truy xuất...'
};

const STANDARDS_BRAND: AppBrand = {
  name: 'Chất Chuẩn',
  tagline: 'Quản lý chất chuẩn đối chiếu',
  documentTitle: 'Chất Chuẩn NAFIQPM6 | Quản lý chất chuẩn đối chiếu',
  home: '/standards',
  homeLabel: 'Về danh mục chất chuẩn',
  searchHint: 'Tìm chất chuẩn, mã, số lô...',
  searchPlaceholder: 'Tìm tên chuẩn, mã nội bộ, số lô hoặc chức năng...'
};

export function appBrandFor(isStandardsAccount: boolean): AppBrand {
  return isStandardsAccount ? STANDARDS_BRAND : LIMS_BRAND;
}
