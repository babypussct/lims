// Bảng alias: Firestore SOP document ID → config key nội bộ
// File form gốc tương ứng ghi chú để tham chiếu khi upload lên Google Drive
export const SOP_ID_MAP: Record<string, string> = {
  '9.23-fip-tacn': '9.23-fip-tacn',
  'SOP-01': 'fipronil-chlorpyrifos',  // FORM_GOC_FIP_CHLORFOS_9_21.docx
  'SOP-03': 'trifluralin-gcms',       // FORM_GOC_TRIFLURALIN_9_3.docx
  'sop_1767857760184': 'dichlorvos-gcms', // Dichlorvos/Dipterex(Trichlorfon) (GC-MS & GC-MS/MS)
  '9.20-chloroform': 'chloroform-gcms', // Chloroform (GC-MS/MS)
  'nhom_lan_huu_co_gc-msms_copy_1768036876719': 'chlor-huu-co', // Nhóm Chlor hữu cơ (GC-MS/MS) (filebieumau_FORM_TRANG4.docx)
  'SOP-02': 'lan-huu-co',             // Nhóm Lân hữu cơ (GC-MS/MS)
  'sop_1767856825928': 'nhom-cuc',    // Nhóm Cúc (GC-MS/MS)
  'sop_1767857642144': 'nhom-i',      // Nhóm I (GC-MS/MS)
  'tbvtv_trong_nuoc_-_gc-msms_1781345295676': 'tbvtv-trong-nuoc-gcmsms',
  '9.16-tbvtv-water': 'tbvtv-trong-nuoc-gcmsms',
  '9.14-tbvtv-gcmsms': 'tbvtv-thuc-pham-gcmsms',
};

// ── Bảng fuzzy match: từ khóa trong sopName → config key ────────────────────
export const SOP_NAME_MAP: { keywords: string[]; configKey: string }[] = [
  { keywords: ['9.23', 'fipronil tacn', 'chlorpyrifos tacn'], configKey: '9.23-fip-tacn' },
  { keywords: ['trifluralin'], configKey: 'trifluralin-gcms' },
  { keywords: ['chloroform'], configKey: 'chloroform-gcms' },
  { keywords: ['tbvtv trong nước', 'tbvtv_trong_nuoc', 'tbvtv trong nuoc', '9.16-tbvtv-water'], configKey: 'tbvtv-trong-nuoc-gcmsms' },
  { keywords: ['9.14', 'usda', 'thực phẩm', 'thuc pham', 'tbvtv thực phẩm', 'tbvtv thuc pham', 'xác định dư lượng tbvtv', 'xac dinh du luong tbvtv'], configKey: 'tbvtv-thuc-pham-gcmsms' },
  { keywords: ['fipronil', 'chlorpyrifos'], configKey: 'fipronil-chlorpyrifos' },
  { keywords: ['dichlorvos'], configKey: 'dichlorvos-gcms' },
  { keywords: ['chlor hữu cơ', 'clo hữu cơ', 'chlor hc'], configKey: 'chlor-huu-co' },
  { keywords: ['lân hữu cơ', 'lan hữu cơ', 'lan hc'], configKey: 'lan-huu-co' },
  { keywords: ['nhóm cúc', 'cuc', 'pyrethroid'], configKey: 'nhom-cuc' },
  { keywords: ['nhóm i', 'nhom i'], configKey: 'nhom-i' },
];

export const SOP914_TBVTV_THUC_PHAM_TEMPLATE_DOC_IDS = {
  formDayDu: '1a-6dDufswdWaOJ2oqtzZD4j6ncj5EEvtbi8xo3019K4',
  formRutGon: '1b-bv_9mAxnTNWz2ve0n0OeBj4UrhCB5X3DHXsG5EOc4'
} as const;

export const SOP914_TBVTV_THUC_PHAM_TEMPLATE_URLS = {
  formDayDu: `https://docs.google.com/document/d/${SOP914_TBVTV_THUC_PHAM_TEMPLATE_DOC_IDS.formDayDu}/edit`,
  formRutGon: `https://docs.google.com/document/d/${SOP914_TBVTV_THUC_PHAM_TEMPLATE_DOC_IDS.formRutGon}/edit`
} as const;

export const ANGULAR_SOP_CONFIG: Record<string, {
  formType: 'type2' | 'type3a' | 'type3b';
  columns: Record<string, number>;
  checkboxLines?: Record<string, string>;
  signaturePlaceholders: Record<string, string>;
  maSoMauChunkSize?: number;
  compounds?: string[]; // Dành riêng cho Dạng 3B
}> = {
  'chloroform-gcms': {
    formType: 'type3a',
    columns: { maSoMau: 0, khoiLuong: 1, heSoPhaLoang: 2, loSo: 3, kqChloroform: 4 },
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' }
  },
  'trifluralin-gcms': {
    formType: 'type2',
    columns: { loSo: 0, maSoMau: 1, kqTrifluralin: 2, ghiChu: 3 },
    maSoMauChunkSize: 9,
    checkboxLines: {
      'Các mẫu thử không phát hiện Trifluralin': 'checkTatCaND',
      'Có mẫu thử phát hiện Trifluralin': 'checkCoMauPhatHien'
    },
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' }
  },
  'fipronil-chlorpyrifos': {
    formType: 'type2',
    columns: {
      maSoMau: 0, loSo: 1, kqFip: 2, kqFipDesl: 3, kqFipSulf: 4,
      kqFipSulf2: 5, kqClp: 6, kqClpMe: 7, kqClpMeDes: 8
    },
    checkboxLines: {
      'Tất cả mẫu thử đều không phát hiện': 'checkTatCaND',
      'Có mẫu thử phát hiện': 'checkCoMauPhatHien',
      'Mẫu kiểm tra nội bộ': 'qcKiemTraNoiBo',
      'Hệ số hồi quy tuyến tính': 'qcR2',
      'Độ lệch thời gian lưu': 'qcThoiGianLuu',
      'Các yêu cầu về nhận dạng khi phát hiện mẫu nhiễm': 'qcNhanDang',
      'Các yêu cầu về nhận dạng của mẫu thêm chuẩn tại 5ppb': 'qcThemChuan',
      'Độ thu hồi IS': 'qcThuHoi',
      'Đánh giá chung': 'qcDanhGiaChung'
    },
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' }
  },
  'tbvtv-thuc-pham-gcmsms-rut-gon': {
    formType: 'type2',
    columns: {
      maSoMau: 0, loSo: 1, kqFip: 2, kqFipDesl: 3, kqFipSulf: 4,
      kqFipSulf2: 5, kqClp: 6, kqClpMe: 7, kqClpMeDes: 8
    },
    checkboxLines: {
      'Tất cả mẫu thử đều không phát hiện': 'checkTatCaND',
      'Có mẫu thử phát hiện': 'checkCoMauPhatHien',
      'Mẫu kiểm tra nội bộ': 'qcKiemTraNoiBo',
      'Độ lệch thời gian lưu': 'qcThoiGianLuu',
      'Các yêu cầu về nhận dạng khi phát hiện mẫu nhiễm': 'qcNhanDang',
      'Các yêu cầu về nhận dạng của mẫu thêm chuẩn tại 5ppb': 'qcThemChuan',
      'Độ thu hồi IS': 'qcThuHoi',
      'Đánh giá chung': 'qcDanhGiaChung'
    },
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' }
  },
  'dichlorvos-gcms': {
    formType: 'type3a',
    columns: { maSoMau: 0, khoiLuong: 1, heSoPhaLoang: 2, loSo: 3, kqDichlorvos: 4 },
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' }
  },
  // ── DATA_VERSION: 2 (compounds[] = canonical master_analyte.id) ──────────────
  // Trước đây: display strings như 'BHC-alpha (benzene hexachloride)'
  // Hiện tại: canonical id như 'bhc-alpha_benzene_hexachloride'
  // Migration: AbstractSopEntry.migrateResultDataKeys() sẽ tự động chuyển key cũ → mới
  // ─────────────────────────────────────────────────────────────────────────────

  'chlor-huu-co': {
    formType: 'type3b',
    columns: {},
    checkboxLines: {
      'Các mẫu thử không phát hiện': 'checkTatCaND',
      'Có mẫu thử phát hiện': 'checkCoMauPhatHien',
      'Các yêu cầu về nhận dạng khi phát hiện mẫu nhiễm': 'qcNhanDang',
      'Độ thu hồi mẫu kiểm soát': 'qcThuHoiMauKiemSoat',
      'Độ thu hồi IS': 'qcThuHoiIS',
      'Độ lệch thời gian lưu': 'qcThoiGianLuu',
      'Đánh giá xu hướng mẫu kiểm soát': 'qcDanhGiaXuHuong',
      'Đánh giá chung': 'qcDanhGiaChung'
    },
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' },
    compounds: [
      // Canonical master_analyte.id — lấy trực tiếp từ Firestore, không qua COMPOUND_TO_FIRESTORE_ID
      'aldrin',
      'bhc_alpha_benzene_hexachloride',
      'bhc_beta',
      'bhc_delta',
      'bhc_epsilon',
      'bhc_gamma_lindane_gamma_hch',
      'chlordane_cis_alpha',
      'chlordane_oxy',
      'chlordane_trans_gamma',
      'ddd_op',
      'ddd_pp',
      'dde_op',
      'dde_pp',
      'ddt_op',
      'ddt_pp',
      'dieldrin',
      'endosulfan_i_alpha_isomer',
      'endosulfan_ii_beta_isomer',
      'endosulfan_sulfate',
      'endrin',
      'heptachlor',
      'heptachlor_endo_epoxide_isomer_a',
      'heptachlor_exo_epoxide_isomer_b',
      'hexachlorobenzene',
      'isodrin',
      'methoxychlor_pp_',
      'mirex',
      'pendimethalin'
    ]
  },
  '9.23-fip-tacn': {
    "formType": "type3b",
    "columns": {},
    "checkboxLines": {},
    "signaturePlaceholders": {
      "date1": "ngayNguoiPhanTich",
      "date2": "ngayNguoiThamTra"
    },
    "compounds": [
      "fipronil",
      "fipronil_desulfinyl",
      "fipronil_sulfide",
      "fipronil_sulfone",
      "chlorpyrifos",
      "chlorpyrifos_methyl"
    ]
  },
  'lan-huu-co': {
    formType: 'type3b',
    columns: {},
    checkboxLines: {},
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' },
    compounds: [
      // Canonical master_analyte.id
      'acephate',
      'azinphos_methyl',
      'cadusafos',
      'chlorpyrifos',
      'chlorpyrifos_methyl',
      'diazinon',
      'dimethoate',
      'edifenphos',
      'ethion',
      'ethoprophos_ethoprop',
      'fenitrothion',
      'fenthion',
      'fipronil',
      'fipronil_sulfone',
      'fipronil_sulfide',
      'fipronil_desulfinyl',
      'iprobenfos',
      'malathion',
      'mefenoxam',
      'metalaxyl',
      'methacrifos',
      'methidathion',
      'monocrotophos',
      'omethoate',
      'parathion',
      'parathion_methyl',
      'phenthoate',
      'phorate',
      'phosmet',
      'phosphamidon',
      'pirimiphos_methyl',
      'profenofos',
      'quinalphos',
      'ronnel_fenchlorphos',
      'triazophos',
      'vamidothion',
      'chlorfenvinphos',
      'isofenphos_methyl'
    ]
  },
  'nhom-cuc': {
    formType: 'type3b',
    columns: {},
    checkboxLines: {},
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' },
    compounds: [
      // Canonical master_analyte.id
      'bifenthrin',
      'cyfluthrin_baythroid',
      'lamda_cyhalothrin',
      'deltamethrin',
      'tralomethrin',
      'ethofenprox',
      'permethrin_cis',
      'permethrin_trans',
      'fenpropathrin',
      'silafluofen',
      'flucythrinate',
      'fenvalerate',
      'cypermethrins',
      'tefluthrin'
    ]
  },
  'nhom-i': {
    formType: 'type3b',
    columns: {},
    checkboxLines: {},
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' },
    compounds: [
      // Canonical master_analyte.id
      'phosmet',
      'phosphamidon',
      'pirimiphos_methyl',
      'profenofos',
      'triazophos',
      'vamidothion',
      'difenoconazole',
      'propiconazole',
      'tetraconazole',
      'hexaconazole',
      'triadimenol',
      'paclobutrazol',
      'flutriafol',
      'imazalil',
      'uniconazole',
      'tricyclazole',
      'flusilazole',
      'cyproconazole',
      'azoxystrobin',
      'fenbuconazole',
      'tebuconazole',
      'fipronil',
      'bitertanol',
      'boscalid',
      'buprofezin',
      'butachlor',
      'cyprodinil',
      'dicloran',
      'fenoxanil',
      'fluazifop',
      'fludioxonil',
      'flufenacet',
      'kresoxim_methyl',
      'mecarbam',
      'mefenacet',
      'molinate',
      'nitrothal_isopropyl',
      'alachlor',
      'piperonyl_butoxide',
      'propanil',
      'propoxur',
      'silafluofen',
      'simazine',
      'tebufenpyrad',
      'atrazine',
      'tebuthiuron',
      'thiabendazole',
      'chlorfenapyr',
      'vinclozolin',
      'trifluralin',
      'chlorothalonil'
    ]
  },
  'tbvtv-thuc-pham-gcmsms': {
    formType: 'type3b',
    columns: {},
    checkboxLines: {},
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' },
    compounds: [
      '1_naphthol',
      'acetamiprid',
      'aldrin',
      'azinphos_methyl',
      'azoxystrobin',
      'bhc_alpha_benzene_hexachloride',
      'bhc_beta',
      'bhc_delta',
      'bhc_epsilon',
      'bhc_gamma_lindane_gamma_hch',
      'bifenthrin',
      'chlordane_cis_alpha',
      'chlordane_oxy',
      'chlordane_trans_gamma',
      'chloroneb',
      'chlorothalonil',
      'chlorpropham',
      'chlorpyrifos',
      'chlorpyrifos_methyl',
      'ddd_op',
      'ddd_pp',
      'dde_op',
      'dde_pp',
      'ddt_op',
      'ddt_pp',
      'diazinon',
      'dichlorvos',
      'dieldrin',
      'difenoconazole',
      'dimethoate',
      'endosulfan_i_alpha_isomer',
      'endosulfan_ii_beta_isomer',
      'endosulfan_sulfate',
      'endrin',
      'ethion',
      'fenpropathrin',
      'fipronil',
      'fipronil_desulfinyl',
      'fipronil_sulfide',
      'fipronil_sulfone',
      'heptachlor',
      'heptachlor_endo_epoxide_isomer_a',
      'heptachlor_exo_epoxide_isomer_b',
      'hexachlorobenzene',
      'imazalil',
      'isodrin',
      'malathion',
      'metalaxyl',
      'methoxychlor_pp_',
      'mirex',
      'mgk_264',
      'metolachlor',
      'nonachlor_cis',
      'nonachlor_trans',
      'pentachloroaniline',
      'pentachlorobenzene',
      'permethrins',
      'pronamide',
      'omethoate',
      'piperonyl_butoxide',
      'pirimiphos_methyl',
      'profenofos',
      'propanil',
      'propiconazole',
      'simazine',
      'tefluthrin',
      'tetraconazole'
    ]
  },
  'tbvtv-trong-nuoc-gcmsms': {
    formType: 'type3b',
    columns: {},
    checkboxLines: {},
    signaturePlaceholders: { 'date1': 'ngayNguoiPhanTich', 'date2': 'ngayNguoiThamTra' },
    compounds: [
      'alachlor', 'atrazine', 'azoxystrobin', 'bitertanol',
      'boscalid', 'buprofezin', 'butachlor', 'chlorfenapyr',
      'chlorothalonil', 'cyproconazole', 'cyprodinil', 'dicloran',
      'difenoconazole', 'fenbuconazole', 'fenoxanil', 'fipronil',
      'fluazifop', 'fludioxonil', 'flufenacet', 'flusilazole',
      'flutriafol', 'hexaconazole', 'imazalil', 'kresoxim_methyl',
      'mecarbam', 'mefenacet', 'molinate', 'nitrothal_isopropyl',
      'paclobutrazol', 'phosmet', 'phosphamidon', 'piperonyl_butoxide',
      'pirimiphos_methyl', 'profenofos', 'propanil', 'propiconazole',
      'propoxur', 'silafluofen', 'simazine', 'tebuconazole',
      'tebufenpyrad', 'tebuthiuron', 'tetraconazole', 'thiabendazole',
      'triadimenol', 'triazophos', 'tricyclazole', 'trifluralin',
      'uniconazole', 'vamidothion', 'vinclozolin', 'bifenthrin',
      'cyfluthrin_baythroid', 'lamda_cyhalothrin', 'deltamethrin', 'tralomethrin',
      'ethofenprox', 'permethrin_cis', 'permethrin_trans', 'fenpropathrin',
      'flucythrinate', 'fenvalerate', 'cypermethrins', 'tefluthrin',
      'acephate', 'azinphos_methyl', 'cadusafos', 'chlorpyrifos',
      'chlorpyrifos_methyl', 'diazinon', 'dimethoate', 'edifenphos',
      'ethion', 'ethoprophos_ethoprop', 'fenitrothion', 'fenthion',
      'fipronil_sulfide', 'fipronil_sulfone', 'fipronil_desulfinyl', 'iprobenfos',
      'malathion', 'mefenoxam', 'metalaxyl', 'methacrifos',
      'methidathion', 'monocrotophos', 'omethoate', 'parathion',
      'parathion_methyl', 'phenthoate', 'phorate', 'quinalphos',
      'ronnel_fenchlorphos', 'aldrin', 'bhc_alpha_benzene_hexachloride', 'bhc_beta',
      'bhc_delta', 'bhc_epsilon', 'bhc_gamma_lindane_gamma_hch', 'chlordane_cis_alpha',
      'chlordane_oxy', 'chlordane_trans_gamma', 'ddd_op', 'ddd_pp',
      'dde_op', 'dde_pp', 'ddt_op', 'ddt_pp',
      'dieldrin', 'endosulfan_i_alpha_isomer', 'endosulfan_ii_beta_isomer', 'endosulfan_sulfate',
      'endrin', 'heptachlor', 'heptachlor_endo_epoxide_isomer_a', 'heptachlor_exo_epoxide_isomer_b',
      'hexachlorobenzene', 'isodrin', 'methoxychlor_pp_', 'mirex',
      'pendimethalin'
    ]
  }
};

/**
 * Tra cứu config key theo 4 ưu tiên:
 * 1. Khớp trực tiếp sopId với ANGULAR_SOP_CONFIG (nếu SOP được đặt tên theo slug)
 * 2. Khớp qua bảng SOP_ID_MAP (alias Firestore document ID → config key)
 * 3. Fuzzy match theo từ khóa trong sopName / sop.category / targets
 * 4. Dùng SOP object thực tế (tên, category, targets) từ StateService — chính xác nhất
 */
export function resolveConfigKey(
  sopId: string,
  sopName: string,
  sopObj?: { name?: string; category?: string; targets?: { name: string }[] } | null
): string | null {
  // 1. Khớp trực tiếp sopId với ANGULAR_SOP_CONFIG
  if (ANGULAR_SOP_CONFIG[sopId]) return sopId;

  // 2. Khớp qua bảng alias
  if (SOP_ID_MAP[sopId]) return SOP_ID_MAP[sopId];

  // Xây dựng chuỗi tìm kiếm kết hợp từ tất cả nguồn thông tin
  const searchTexts = [
    sopName,
    sopObj?.name,
    sopObj?.category,
    ...(sopObj?.targets || []).map(t => t.name)
  ].filter(Boolean).map(s => s!.toLowerCase());

  const combinedText = searchTexts.join(' ');

  // Ưu tiên SOP TBVTV theo chính tên/category của SOP trước khi xét danh sách targets.
  // SOP 9.14 USDA có thể chứa Fipronil/Chlorpyrifos nên nếu chỉ fuzzy theo targets sẽ bị nhận nhầm là SOP-01.
  const sopIdentityText = [
    sopName,
    sopObj?.name,
    sopObj?.category
  ].filter(Boolean).map(s => s!.toLowerCase()).join(' ');

  const isTbvtvIdentity = sopIdentityText.includes('tbvtv') ||
    sopIdentityText.includes('thuốc bảo vệ thực vật') ||
    sopIdentityText.includes('thuoc bao ve thuc vat');
  const isWaterIdentity = sopIdentityText.includes('trong nước') ||
    sopIdentityText.includes('trong nuoc') ||
    sopIdentityText.includes('9.16') ||
    sopIdentityText.includes('water');
  const isFoodUsdaIdentity = sopIdentityText.includes('usda') ||
    sopIdentityText.includes('9.14') ||
    sopIdentityText.includes('thực phẩm') ||
    sopIdentityText.includes('thuc pham') ||
    sopIdentityText.includes('gc-ms/ms');

  if (isTbvtvIdentity && isWaterIdentity) {
    return 'tbvtv-trong-nuoc-gcmsms';
  }
  if (isTbvtvIdentity && isFoodUsdaIdentity) {
    return 'tbvtv-thuc-pham-gcmsms';
  }

  // 3+4. Fuzzy match theo từ khóa trong tất cả nguồn
  for (const entry of SOP_NAME_MAP) {
    if (entry.keywords.some(kw => combinedText.includes(kw.toLowerCase()))) {
      return entry.configKey;
    }
  }

  return null;
}


export const SOP923_MASS_MIN = 5.0;
export const SOP923_MASS_MAX = 5.1;

// Auto-fill sample/QC mass uniformly in [5.00, 5.10] g with 2 decimal places.
export function randomMass923(rng: () => number = Math.random): string {
  const step = Math.min(10, Math.max(0, Math.floor(rng() * 11)));
  return (SOP923_MASS_MIN + step / 100).toFixed(2);
}

// Empty or unrandomized legacy placeholder masses (excluding explicit 5.00 edits).
export function isLegacyDefaultMass923(value: unknown): boolean {
  const text = String(value ?? '').trim();
  return !text || text === '5' || text === '5.0' || text === '5,0' || text === '10.0';
}

// Legacy drafts locked at nominal 5.00 g before auto-fill randomization.
export function isLegacyNominalMass923(value: unknown): boolean {
  const text = String(value ?? '').trim();
  return isLegacyDefaultMass923(text) || /^5[.,]0+$/.test(text);
}

export const SOP923_NAMES: Record<string, string> = {
  "fipronil": "Fipronil",
  "fipronil_desulfinyl": "Fipronil-desulfinyl",
  "fipronil_sulfide": "Fipronil-sulfide",
  "fipronil_sulfone": "Fipronil-sulfone",
  "chlorpyrifos": "Chlorpyrifos",
  "chlorpyrifos_methyl": "Chlorpyrifos-methyl"
};

export function calibration923() {
  return [0, 10, 20, 40, 100, 200].map((value, i) => ({
    loSo: 'C' + i, vialNo: String(i + 1), hamLuong: String(value)
  }));
}
