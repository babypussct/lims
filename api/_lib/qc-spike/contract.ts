import { createHash } from 'node:crypto';

export const QC_ARCHIVE_SCHEMA = 1 as const;
export const QC_ARCHIVE_MAPPING = 'saved-spike-1' as const;
export const MAX_OUTBOX_PAYLOAD_BYTES = 500 * 1024;
export const MAX_RECORD_BYTES = 512 * 1024;

export type InventoryStatus =
  | 'ELIGIBLE'
  | 'INELIGIBLE'
  | 'NO_SPIKE'
  | 'UNSUPPORTED_SOP'
  | 'MISSING_DETAIL'
  | 'ERROR'
  | 'DELETED';

export type RawScalar = string | number | boolean | null;
export type SpikeCellReason = 'MISSING' | 'CENSORED' | 'NON_NUMERIC' | 'CONFLICTING_LEGACY_VALUE';

export interface ArchiveRun {
  id: string;
  sopId: string;
  sopName: string;
  sopVersion?: number;
  status: 'pending' | 'approved' | 'rejected' | 'draft' | 'completed';
  analysisDate?: string;
  _isDeleted?: boolean;
  parentMasterId?: string;
  isVirtualMaster?: boolean;
  childRequestIds?: string[];
  inputs: { batchCode: string; loai_mau: RawScalar };
}

export interface BatchSpikeCell {
  id: string;
  value: number | null;
  reason?: SpikeCellReason;
  sourceColumn: string;
}

export interface BatchSpikeSnapshot {
  status: 'draft' | 'completed';
  cells: BatchSpikeCell[];
  key: string;
  form: 'standard' | 'formRutGon';
  name: string;
  context: string[];
  matrixVariant: string;
}

export interface QcSpikeContent {
  appId: string;
  schemaVersion: typeof QC_ARCHIVE_SCHEMA;
  mappingVersion: typeof QC_ARCHIVE_MAPPING;
  run: ArchiveRun;
  inventory: InventoryStatus;
  reason: string | null;
  sourceAvailability: 'PRESENT' | 'MISSING' | 'UNKNOWN';
  rawQc: Record<string, RawScalar>;
  rawPage: Record<string, RawScalar>;
  snapshot: BatchSpikeSnapshot | null;
}

export interface QcSpikeRecord extends QcSpikeContent {
  sourceRevision: string | null;
  capturedAt: string;
  qcRevision: string;
}

export interface OutboxPayload {
  schemaVersion: typeof QC_ARCHIVE_SCHEMA;
  eventId: string;
  appId: string;
  requestId: string;
  mutationId: string;
  ordinal: number;
  operation: 'REPLACE' | 'DELETE';
  previousRevision: string | null;
  qcRevision: string | null;
  oldPartition: string | null;
  newPartition: string | null;
  record: QcSpikeRecord;
}

export interface OutboxEvent {
  payload: OutboxPayload;
  payloadHash: string;
}

export interface OutboxHead {
  ordinal: number;
  revision: string | null;
  eventId: string;
  payloadHash: string;
}

export type RawQcDocument =
  | { kind: 'VERIFIED'; id: string; data: unknown | null }
  | { kind: 'UNKNOWN' };

export type RawQcPair = {
  consistent: boolean;
  metadata: RawQcDocument;
  detail: RawQcDocument;
};

export type QcSpikeSource =
  | { kind: 'PRESENT'; draft: Record<string, unknown>; verifiedSourceRevision: string | null }
  | { kind: 'MISSING' }
  | { kind: 'UNKNOWN'; reason?: 'MALFORMED_DETAIL' | 'EMBEDDED_ID_MISMATCH' | 'SPLIT_ID_MISMATCH' };

export type ParsedQcSource =
  | { kind: 'RUN'; run: ArchiveRun; source: QcSpikeSource; diagnostic: string | null }
  | { kind: 'MISSING' | 'UNKNOWN'; diagnostic: string };

export interface WorkerLease {
  owner: string;
  fence: number;
  expiresAtMs: number;
}

export interface WorkerControl {
  lastFence: number;
  lease: WorkerLease | null;
}

export interface WorkCost {
  reads: number;
  writes: number;
}

export interface DailyBudget {
  period: string;
  cap: WorkCost;
  reserved: WorkCost;
}

// ── Parity-tested SOP mapping table (mirrors src/app/features/results/config/sop-configs.ts) ──

export const SOP_ID_MAP: Record<string, string> = {
  '9.23-fip-tacn': '9.23-fip-tacn',
  'SOP-01': 'fipronil-chlorpyrifos',
  'SOP-03': 'trifluralin-gcms',
  'sop_1767857760184': 'dichlorvos-gcms',
  '9.20-chloroform': 'chloroform-gcms',
  'nhom_lan_huu_co_gc-msms_copy_1768036876719': 'chlor-huu-co',
  'SOP-02': 'lan-huu-co',
  'sop_1767856825928': 'nhom-cuc',
  'sop_1767857642144': 'nhom-i',
  'tbvtv_trong_nuoc_-_gc-msms_1781345295676': 'tbvtv-trong-nuoc-gcmsms',
  '9.16-tbvtv-water': 'tbvtv-trong-nuoc-gcmsms',
  '9.14-tbvtv-gcmsms': 'tbvtv-thuc-pham-gcmsms',
};

export const SOP_NAME_MAP: ReadonlyArray<{ keywords: readonly string[]; configKey: string }> = [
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

const COLUMN_ALIASES: Record<string, string> = {
  kqFip: 'fipronil',
  kqFipDesl: 'fipronil_desulfinyl',
  kqFipSulf: 'fipronil_sulfide',
  kqFipSulf2: 'fipronil_sulfone',
  kqClp: 'chlorpyrifos',
  kqClpMe: 'chlorpyrifos_methyl',
  kqTrifluralin: 'trifluralin',
  kqDichlorvos: 'dichlorvos',
  kqChloroform: 'chloroform',
};

export const SOP_FIELDS_BY_CONFIG: Record<string, readonly string[]> = {
  'chloroform-gcms': ['kqChloroform'],
  'trifluralin-gcms': ['kqTrifluralin'],
  'fipronil-chlorpyrifos': ['kqFip', 'kqFipDesl', 'kqFipSulf', 'kqFipSulf2', 'kqClp', 'kqClpMe', 'kqClpMeDes'],
  'tbvtv-thuc-pham-gcmsms-rut-gon': ['kqFip', 'kqFipDesl', 'kqFipSulf', 'kqFipSulf2', 'kqClp', 'kqClpMe', 'kqClpMeDes'],
  'dichlorvos-gcms': ['kqDichlorvos'],
  'chlor-huu-co': [
    'aldrin', 'bhc_alpha_benzene_hexachloride', 'bhc_beta', 'bhc_delta', 'bhc_epsilon',
    'bhc_gamma_lindane_gamma_hch', 'chlordane_cis_alpha', 'chlordane_oxy', 'chlordane_trans_gamma',
    'ddd_op', 'ddd_pp', 'dde_op', 'dde_pp', 'ddt_op', 'ddt_pp', 'dieldrin',
    'endosulfan_i_alpha_isomer', 'endosulfan_ii_beta_isomer', 'endosulfan_sulfate', 'endrin',
    'heptachlor', 'heptachlor_endo_epoxide_isomer_a', 'heptachlor_exo_epoxide_isomer_b',
    'hexachlorobenzene', 'isodrin', 'methoxychlor_pp_', 'mirex', 'pendimethalin',
  ],
  '9.23-fip-tacn': [
    'fipronil', 'fipronil_desulfinyl', 'fipronil_sulfide', 'fipronil_sulfone',
    'chlorpyrifos', 'chlorpyrifos_methyl',
  ],
  'lan-huu-co': [
    'acephate', 'azinphos_methyl', 'cadusafos', 'chlorpyrifos', 'chlorpyrifos_methyl',
    'diazinon', 'dimethoate', 'edifenphos', 'ethion', 'ethoprophos_ethoprop',
    'fenitrothion', 'fenthion', 'fipronil', 'fipronil_sulfone', 'fipronil_sulfide',
    'fipronil_desulfinyl', 'iprobenfos', 'malathion', 'mefenoxam', 'metalaxyl',
    'methacrifos', 'methidathion', 'monocrotophos', 'omethoate', 'parathion',
    'parathion_methyl', 'phenthoate', 'phorate', 'phosmet', 'phosphamidon',
    'pirimiphos_methyl', 'profenofos', 'quinalphos', 'ronnel_fenchlorphos',
    'triazophos', 'vamidothion', 'chlorfenvinphos', 'isofenphos_methyl',
  ],
  'nhom-cuc': [
    'bifenthrin', 'cyfluthrin_baythroid', 'lamda_cyhalothrin', 'deltamethrin', 'tralomethrin',
    'ethofenprox', 'permethrin_cis', 'permethrin_trans', 'fenpropathrin', 'silafluofen',
    'flucythrinate', 'fenvalerate', 'cypermethrins', 'tefluthrin',
  ],
  'nhom-i': [
    'phosmet', 'phosphamidon', 'pirimiphos_methyl', 'profenofos', 'triazophos', 'vamidothion',
    'difenoconazole', 'propiconazole', 'tetraconazole', 'hexaconazole', 'triadimenol',
    'paclobutrazol', 'flutriafol', 'imazalil', 'uniconazole', 'tricyclazole', 'flusilazole',
    'cyproconazole', 'azoxystrobin', 'fenbuconazole', 'tebuconazole', 'fipronil', 'bitertanol',
    'boscalid', 'buprofezin', 'butachlor', 'cyprodinil', 'dicloran', 'fenoxanil', 'fluazifop',
    'fludioxonil', 'flufenacet', 'kresoxim_methyl', 'mecarbam', 'mefenacet', 'molinate',
    'nitrothal_isopropyl', 'alachlor', 'piperonyl_butoxide', 'propanil', 'propoxur',
    'silafluofen', 'simazine', 'tebufenpyrad', 'atrazine', 'tebuthiuron', 'thiabendazole',
    'chlorfenapyr', 'vinclozolin', 'trifluralin', 'chlorothalonil',
  ],
  'tbvtv-thuc-pham-gcmsms': [
    '1_naphthol', 'acetamiprid', 'aldrin', 'azinphos_methyl', 'azoxystrobin',
    'bhc_alpha_benzene_hexachloride', 'bhc_beta', 'bhc_delta', 'bhc_epsilon',
    'bhc_gamma_lindane_gamma_hch', 'bifenthrin', 'chlordane_cis_alpha', 'chlordane_oxy',
    'chlordane_trans_gamma', 'chloroneb', 'chlorothalonil', 'chlorpropham', 'chlorpyrifos',
    'chlorpyrifos_methyl', 'ddd_op', 'ddd_pp', 'dde_op', 'dde_pp', 'ddt_op', 'ddt_pp',
    'diazinon', 'dichlorvos', 'dieldrin', 'difenoconazole', 'dimethoate',
    'endosulfan_i_alpha_isomer', 'endosulfan_ii_beta_isomer', 'endosulfan_sulfate', 'endrin',
    'ethion', 'fenpropathrin', 'fipronil', 'fipronil_desulfinyl', 'fipronil_sulfide',
    'fipronil_sulfone', 'heptachlor', 'heptachlor_endo_epoxide_isomer_a',
    'heptachlor_exo_epoxide_isomer_b', 'hexachlorobenzene', 'imazalil', 'isodrin',
    'malathion', 'metalaxyl', 'methoxychlor_pp_', 'mirex', 'mgk_264', 'metolachlor',
    'nonachlor_cis', 'nonachlor_trans', 'pentachloroaniline', 'pentachlorobenzene',
    'permethrins', 'pronamide', 'omethoate', 'piperonyl_butoxide', 'pirimiphos_methyl',
    'profenofos', 'propanil', 'propiconazole', 'simazine', 'tefluthrin', 'tetraconazole',
  ],
  'tbvtv-trong-nuoc-gcmsms': [
    'alachlor', 'atrazine', 'azoxystrobin', 'bitertanol', 'boscalid', 'buprofezin', 'butachlor',
    'chlorfenapyr', 'chlorothalonil', 'cyproconazole', 'cyprodinil', 'dicloran', 'difenoconazole',
    'fenbuconazole', 'fenoxanil', 'fipronil', 'fluazifop', 'fludioxonil', 'flufenacet',
    'flusilazole', 'flutriafol', 'hexaconazole', 'imazalil', 'kresoxim_methyl', 'mecarbam',
    'mefenacet', 'molinate', 'nitrothal_isopropyl', 'paclobutrazol', 'phosmet', 'phosphamidon',
    'piperonyl_butoxide', 'pirimiphos_methyl', 'profenofos', 'propanil', 'propiconazole',
    'propoxur', 'silafluofen', 'simazine', 'tebuconazole', 'tebufenpyrad', 'tebuthiuron',
    'tetraconazole', 'thiabendazole', 'triadimenol', 'triazophos', 'tricyclazole', 'trifluralin',
    'uniconazole', 'vamidothion', 'vinclozolin', 'bifenthrin', 'cyfluthrin_baythroid',
    'lamda_cyhalothrin', 'deltamethrin', 'tralomethrin', 'ethofenprox', 'permethrin_cis',
    'permethrin_trans', 'fenpropathrin', 'flucythrinate', 'fenvalerate', 'cypermethrins',
    'tefluthrin', 'acephate', 'azinphos_methyl', 'cadusafos', 'chlorpyrifos',
    'chlorpyrifos_methyl', 'diazinon', 'dimethoate', 'edifenphos', 'ethion',
    'ethoprophos_ethoprop', 'fenitrothion', 'fenthion', 'fipronil_sulfide', 'fipronil_sulfone',
    'fipronil_desulfinyl', 'iprobenfos', 'malathion', 'mefenoxam', 'metalaxyl', 'methacrifos',
    'methidathion', 'monocrotophos', 'omethoate', 'parathion', 'parathion_methyl', 'phenthoate',
    'phorate', 'quinalphos', 'ronnel_fenchlorphos', 'aldrin', 'bhc_alpha_benzene_hexachloride',
    'bhc_beta', 'bhc_delta', 'bhc_epsilon', 'bhc_gamma_lindane_gamma_hch', 'chlordane_cis_alpha',
    'chlordane_oxy', 'chlordane_trans_gamma', 'ddd_op', 'ddd_pp', 'dde_op', 'dde_pp', 'ddt_op',
    'ddt_pp', 'dieldrin', 'endosulfan_i_alpha_isomer', 'endosulfan_ii_beta_isomer',
    'endosulfan_sulfate', 'endrin', 'heptachlor', 'heptachlor_endo_epoxide_isomer_a',
    'heptachlor_exo_epoxide_isomer_b', 'hexachlorobenzene', 'isodrin', 'methoxychlor_pp_',
    'mirex', 'pendimethalin',
  ],
};

export function isQcAnalysisDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

export function resolveConfigKey(sopId: string, sopName: string): string | null {
  if (Object.hasOwn(SOP_FIELDS_BY_CONFIG, sopId)) return sopId;
  if (Object.hasOwn(SOP_ID_MAP, sopId)) return SOP_ID_MAP[sopId];
  const lower = (sopName || '').toLowerCase();
  const isTbvtv = lower.includes('tbvtv') || lower.includes('thuốc bảo vệ thực vật') || lower.includes('thuoc bao ve thuc vat');
  const isWater = lower.includes('trong nước') || lower.includes('trong nuoc') || lower.includes('9.16') || lower.includes('water');
  const isFoodUsda = lower.includes('usda') || lower.includes('9.14') || lower.includes('thực phẩm') || lower.includes('thuc pham') || lower.includes('gc-ms/ms');
  if (isTbvtv && isWater) return 'tbvtv-trong-nuoc-gcmsms';
  if (isTbvtv && isFoodUsda) return 'tbvtv-thuc-pham-gcmsms';
  for (const entry of SOP_NAME_MAP) {
    if (entry.keywords.some(kw => lower.includes(kw.toLowerCase()))) return entry.configKey;
  }
  return null;
}

export function spikeColumns(sopId: string, shortForm = false): Record<string, string> {
  let key = Object.hasOwn(SOP_ID_MAP, sopId) ? SOP_ID_MAP[sopId] : sopId;
  if (key === 'tbvtv-thuc-pham-gcmsms' && shortForm) key += '-rut-gon';
  if (!Object.hasOwn(SOP_FIELDS_BY_CONFIG, key)) throw new Error('UNSUPPORTED_SOP');
  return Object.fromEntries(SOP_FIELDS_BY_CONFIG[key].map(field => [COLUMN_ALIASES[field] ?? field, field]));
}

function parseConcentration(raw: unknown): { value: number | null; reason?: SpikeCellReason } {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) return { value: null, reason: 'MISSING' };
  if (typeof raw === 'string' && /^(?:ND|KPH|N\/A|<.*)$/i.test(raw.trim())) return { value: null, reason: 'CENSORED' };
  const num = typeof raw === 'number'
    ? raw
    : typeof raw === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw.trim())
      ? Number(raw)
      : NaN;
  return Number.isFinite(num) ? { value: num } : { value: null, reason: 'NON_NUMERIC' };
}

export function spikeCell(row: Readonly<Record<string, unknown>>, column: string, analyte: string) {
  const raw = row[column];
  const legacy = column === analyte ? undefined : row[analyte];
  const compactPresent = raw !== undefined && raw !== null && raw !== '';
  const legacyPresent = legacy !== undefined && legacy !== null && legacy !== '';
  let parsed = parseConcentration(compactPresent ? raw : legacy);
  if (compactPresent && legacyPresent) {
    const old = parseConcentration(legacy);
    if (parsed.value !== old.value || parsed.reason !== old.reason) {
      parsed = { value: null, reason: 'CONFLICTING_LEGACY_VALUE' };
    }
  }
  return { ...parsed, sourceColumn: compactPresent || !legacyPresent ? column : analyte };
}

export function eligibleRun(run: Pick<ArchiveRun, 'status' | '_isDeleted' | 'isVirtualMaster' | 'parentMasterId' | 'childRequestIds' | 'analysisDate'>): boolean {
  return run.status === 'completed'
    && !run._isDeleted
    && !run.isVirtualMaster
    && !run.parentMasterId
    && !run.childRequestIds?.length
    && isQcAnalysisDate(run.analysisDate ?? '');
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + Array.from(value, canonicalJson).join(',') + ']';
  if (value && typeof value === 'object'
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    const obj = value as Record<string, unknown>;
    return '{' + Object.keys(obj).filter(k => obj[k] !== undefined).sort()
      .map(k => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
  }
  throw new Error('INVALID_CANONICAL_VALUE');
}

export function sha256Bytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function sha256Canonical(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

export function validSourceRevision(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value));
}

export function rawScalar(value: unknown): value is RawScalar {
  return value === null || typeof value === 'string' || typeof value === 'boolean'
    || (typeof value === 'number' && Number.isFinite(value));
}

export function partitionForRecord(record: Pick<QcSpikeRecord, 'run'> | null): string | null {
  if (!record) return null;
  const date = record.run.analysisDate;
  return date && isQcAnalysisDate(date) ? date.slice(0, 7) : 'undated';
}

const HASH_RE = /^[a-f0-9]{64}$/;
const PARTITION_RE = /^(?:undated|\d{4}-(?:0[1-9]|1[0-2]))$/;
const INVENTORY_VALUES = new Set<InventoryStatus>(['ELIGIBLE', 'INELIGIBLE', 'NO_SPIKE', 'UNSUPPORTED_SOP', 'MISSING_DETAIL', 'ERROR', 'DELETED']);
const REASONS = new Set<SpikeCellReason>(['MISSING', 'CENSORED', 'NON_NUMERIC', 'CONFLICTING_LEGACY_VALUE']);
const RUN_STATUSES = ['pending', 'approved', 'rejected', 'draft', 'completed'];
const CONTEXT_FIELDS = ['qcMatrixId', 'spikeLevel', 'spikeUnit'] as const;
const PAGE_FIELDS = ['printFormType', 'spikeName', 'loai_mau', ...CONTEXT_FIELDS] as const;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const isId = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && !v.includes('/') && v.length <= 200;
const onlyKeys = (v: Record<string, unknown>, allowed: string): boolean => {
  const keys = new Set(allowed.split(' '));
  return Object.keys(v).every(k => keys.has(k));
};
const exactKeys = (v: Record<string, unknown>, allowed: string): boolean => {
  const list = allowed.split(' ');
  return Object.keys(v).length === list.length && list.every(k => Object.hasOwn(v, k));
};
const optional = (v: unknown, check: (x: unknown) => boolean) => v === undefined || check(v);

export function parseQcSource(id: string, pair: RawQcPair): ParsedQcSource {
  const unknown = (diagnostic: string): ParsedQcSource => ({ kind: 'UNKNOWN', diagnostic });
  if (!isId(id)) return unknown('INVALID_RUN_ID');
  const { metadata, detail } = pair;
  if (!pair.consistent || metadata.kind !== 'VERIFIED' || detail.kind !== 'VERIFIED') return unknown('SOURCE_READ_UNVERIFIED');
  if (metadata.id !== id || detail.id !== id) return unknown('SOURCE_ID_MISMATCH');
  const m = metadata.data;
  if (m === null) return detail.data === null ? { kind: 'MISSING', diagnostic: 'REQUEST_NOT_FOUND' } : unknown('ORPHAN_DETAIL');
  if (!isPlainObject(m)) return unknown('MALFORMED_REQUEST');
  const status = m['status'] === 'REJECTED' && m['_isDeleted'] === true ? 'rejected' : m['status'];
  if (!isId(m['sopId']) || typeof m['sopName'] !== 'string'
    || typeof status !== 'string' || !RUN_STATUSES.includes(status)
    || !(m['analysisDate'] == null || typeof m['analysisDate'] === 'string')
    || !(m['parentMasterId'] == null || isId(m['parentMasterId']))
    || !(m['sopVersion'] == null || (typeof m['sopVersion'] === 'number' && Number.isFinite(m['sopVersion'])))
    || !(m['_isDeleted'] == null || typeof m['_isDeleted'] === 'boolean')
    || !(m['isVirtualMaster'] == null || typeof m['isVirtualMaster'] === 'boolean')
    || !(m['childRequestIds'] == null || (Array.isArray(m['childRequestIds']) && m['childRequestIds'].every(isId)))
    || !(m['inputs'] == null || isPlainObject(m['inputs']))) return unknown('MALFORMED_REQUEST');

  const inputs = m['inputs'] as Record<string, unknown> | null | undefined;
  const rawMatrix = inputs?.['loai_mau'];
  const run: ArchiveRun = {
    id,
    sopId: m['sopId'],
    sopName: m['sopName'],
    status: status as ArchiveRun['status'],
    analysisDate: (m['analysisDate'] ?? undefined) as string | undefined,
    sopVersion: (m['sopVersion'] ?? undefined) as number | undefined,
    parentMasterId: (m['parentMasterId'] ?? undefined) as string | undefined,
    childRequestIds: (m['childRequestIds'] ?? undefined) as string[] | undefined,
    _isDeleted: m['_isDeleted'] === true,
    isVirtualMaster: m['isVirtualMaster'] === true,
    inputs: {
      batchCode: String(inputs?.['batchCode'] || id),
      loai_mau: rawScalar(rawMatrix) ? rawMatrix : (rawMatrix === undefined ? '' : (rawMatrix as unknown as RawScalar)),
    },
  };
  const result = (source: QcSpikeSource, diagnostic: string | null): ParsedQcSource => ({ kind: 'RUN', run, source, diagnostic });
  const embedded = m['analysisResult'];
  const legacy = !!embedded;
  const data = legacy ? embedded : detail.data;
  if (data === null) return result({ kind: 'MISSING' }, 'DETAIL_NOT_FOUND');
  if (!isPlainObject(data)) return result({ kind: 'UNKNOWN', reason: 'MALFORMED_DETAIL' }, 'MALFORMED_DETAIL');
  if (legacy && (data['id'] !== id || data['requestId'] !== id || data['sopId'] !== run.sopId)) {
    return result({ kind: 'UNKNOWN', reason: 'EMBEDDED_ID_MISMATCH' }, 'EMBEDDED_ID_MISMATCH');
  }
  if (!legacy && ((Object.hasOwn(data, 'requestId') && data['requestId'] !== id)
    || (Object.hasOwn(data, 'sopId') && data['sopId'] !== run.sopId))) {
    return result({ kind: 'UNKNOWN', reason: 'SPLIT_ID_MISMATCH' }, 'SPLIT_ID_MISMATCH');
  }
  const page1Data = !legacy && data['page1Data'] === undefined ? {} : data['page1Data'];
  if (!isPlainObject(page1Data) || !isPlainObject(data['resultData']) || (legacy && typeof data['sopName'] !== 'string')) {
    return result({ kind: 'UNKNOWN', reason: 'MALFORMED_DETAIL' }, 'MALFORMED_DETAIL');
  }
  const revision = validSourceRevision(data['updatedAt']) ? data['updatedAt'] : null;
  const draft: Record<string, unknown> = {
    id,
    requestId: id,
    sopId: run.sopId,
    sopName: legacy && typeof data['sopName'] === 'string' ? data['sopName'] : run.sopName,
    status: run.status,
    page1Data,
    resultData: data['resultData'],
    updatedAt: revision,
    updatedBy: '',
  };
  return result({ kind: 'PRESENT', draft, verifiedSourceRevision: revision }, revision ? null : 'MISSING_SOURCE_REVISION');
}

function selectRaw(source: Record<string, unknown>, keys: readonly string[]): Record<string, RawScalar> {
  return Object.fromEntries([...new Set(keys)].filter(key => Object.hasOwn(source, key)).map(key => {
    const value = source[key];
    if (!rawScalar(value)) throw new Error('MALFORMED_QC_FIELD');
    return [key, value];
  }));
}

export function projectQcSpike(appId: string, run: ArchiveRun, source: QcSpikeSource, capturedAt: string): QcSpikeRecord {
  if (!isId(appId) || !isId(run.id) || !validSourceRevision(capturedAt)) throw new Error('INVALID_ARCHIVE_IDENTITY');
  const matrix: unknown = run.inputs?.loai_mau || '';
  const content: QcSpikeContent = {
    appId,
    schemaVersion: QC_ARCHIVE_SCHEMA,
    mappingVersion: QC_ARCHIVE_MAPPING,
    run: {
      id: run.id,
      sopId: run.sopId,
      sopName: run.sopName,
      sopVersion: run.sopVersion ?? undefined,
      status: run.status,
      analysisDate: run.analysisDate ?? undefined,
      _isDeleted: !!run._isDeleted,
      parentMasterId: run.parentMasterId ?? undefined,
      isVirtualMaster: !!run.isVirtualMaster,
      childRequestIds: run.childRequestIds ? [...run.childRequestIds] : undefined,
      inputs: {
        batchCode: String(run.inputs?.batchCode || run.id),
        loai_mau: rawScalar(matrix) ? matrix : '',
      },
    },
    inventory: 'ERROR',
    reason: null,
    sourceAvailability: source.kind,
    rawQc: {},
    rawPage: {},
    snapshot: null,
  };
  const eligible = eligibleRun(run);
  const classify = (status: InventoryStatus, reason: string | null) => {
    content.inventory = status;
    content.reason = reason;
  };
  let sourceRevision: string | null = null;
  if (!rawScalar(matrix)) {
    classify('ERROR', 'MALFORMED_RUN_MATRIX');
  } else if (source.kind === 'PRESENT') {
    const draft = source.draft;
    sourceRevision = validSourceRevision(source.verifiedSourceRevision) ? source.verifiedSourceRevision : null;
    try {
      if (draft['status'] !== 'draft' && draft['status'] !== 'completed') {
        classify(run._isDeleted ? 'DELETED' : eligible ? 'ERROR' : 'INELIGIBLE',
          run._isDeleted ? 'SOURCE_DELETED' : eligible ? 'STATUS_MISMATCH' : 'RUN_NOT_ELIGIBLE');
        return { ...content, sourceRevision, capturedAt, qcRevision: sha256Canonical(content) };
      }
      if (!isPlainObject(draft['resultData']) || !isPlainObject(draft['page1Data'])) throw new Error('MALFORMED_DETAIL');
      if (run.id !== draft['requestId'] || run.id !== draft['id'] || draft['sopId'] !== run.sopId) throw new Error('RUN_MISMATCH');
      const resultData = draft['resultData'];
      const page = draft['page1Data'];
      let row: Record<string, unknown> | undefined;
      if (Object.hasOwn(resultData, 'QC_SPIKE')) {
        const candidate = resultData['QC_SPIKE'];
        if (!isPlainObject(candidate)) throw new Error('MALFORMED_QC_ROW');
        row = candidate;
      }
      const key = resolveConfigKey(run.sopId, String(draft['sopName'] ?? run.sopName)) ?? run.sopId;
      const form: 'standard' | 'formRutGon' = page['printFormType'] === 'formRutGon' ? 'formRutGon' : 'standard';
      const columns = spikeColumns(key, form === 'formRutGon');
      const cells: BatchSpikeCell[] = row
        ? Object.entries(columns)
          .filter(([id, column]) => Object.hasOwn(row, column) || Object.hasOwn(row, id))
          .map(([id, column]) => ({ id, ...spikeCell(row, column, id) }))
        : [];
      const name = String(page['spikeName'] ?? '').trim();
      const context = CONTEXT_FIELDS.map(f => String(row?.[f] ?? page[f] ?? '').trim());
      const matrixVariant = key === 'chloroform-gcms' ? String(page['loai_mau'] || '') : '';
      content.rawQc = selectRaw(row ?? {}, [...Object.keys(columns), ...Object.values(columns), ...CONTEXT_FIELDS]);
      content.rawPage = selectRaw(page, PAGE_FIELDS);
      content.snapshot = {
        status: draft['status'] as 'draft' | 'completed',
        cells,
        key,
        form,
        name,
        context,
        matrixVariant,
      };
      if (!eligible) classify(run._isDeleted ? 'DELETED' : 'INELIGIBLE', run._isDeleted ? 'SOURCE_DELETED' : 'RUN_NOT_ELIGIBLE');
      else if (content.snapshot.status !== 'completed') classify('ERROR', 'STATUS_MISMATCH');
      else if (!cells.length) classify('NO_SPIKE', 'NO_MAPPED_QC_CELLS');
      else classify('ELIGIBLE', sourceRevision ? null : 'MISSING_SOURCE_REVISION');
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      content.rawQc = {};
      content.rawPage = {};
      content.snapshot = null;
      classify(reason === 'UNSUPPORTED_SOP' ? 'UNSUPPORTED_SOP' : 'ERROR',
        ['UNSUPPORTED_SOP', 'RUN_MISMATCH', 'MALFORMED_DETAIL', 'MALFORMED_QC_ROW', 'MALFORMED_QC_FIELD'].includes(reason)
          ? reason : 'PROJECTION_FAILED');
    }
  } else if (run._isDeleted) classify('DELETED', 'SOURCE_DELETED');
  else if (source.kind === 'UNKNOWN') classify('ERROR', source.reason ?? 'SOURCE_UNVERIFIED');
  else if (!eligible) classify('INELIGIBLE', 'RUN_NOT_ELIGIBLE');
  else classify('MISSING_DETAIL', 'DETAIL_NOT_FOUND');
  return { ...content, sourceRevision, capturedAt, qcRevision: sha256Canonical(content) };
}

export function verifyQcRecord(value: unknown, expectedAppId: string): QcSpikeRecord {
  const fail = (): never => { throw new Error('INVALID_QC_RECORD'); };
  if (!isPlainObject(value) || !onlyKeys(value, 'appId schemaVersion mappingVersion run inventory reason sourceAvailability rawQc rawPage snapshot sourceRevision capturedAt qcRevision')) return fail();
  const run = value['run'];
  const rawMap = (v: unknown) => isPlainObject(v) && Object.values(v).every(rawScalar);
  if (value['appId'] !== expectedAppId || !isId(value['appId']) || value['schemaVersion'] !== QC_ARCHIVE_SCHEMA
    || value['mappingVersion'] !== QC_ARCHIVE_MAPPING || typeof value['inventory'] !== 'string' || !INVENTORY_VALUES.has(value['inventory'] as InventoryStatus)
    || !(value['reason'] === null || typeof value['reason'] === 'string')
    || typeof value['sourceAvailability'] !== 'string' || !['PRESENT', 'MISSING', 'UNKNOWN'].includes(value['sourceAvailability'])
    || !rawMap(value['rawQc']) || !rawMap(value['rawPage'])
    || !(value['sourceRevision'] === null || validSourceRevision(value['sourceRevision']))
    || !validSourceRevision(value['capturedAt']) || typeof value['qcRevision'] !== 'string' || !HASH_RE.test(value['qcRevision'])
    || !isPlainObject(run) || !onlyKeys(run, 'id sopId sopName sopVersion status analysisDate _isDeleted parentMasterId isVirtualMaster childRequestIds inputs')
    || !isId(run['id']) || typeof run['sopId'] !== 'string' || typeof run['sopName'] !== 'string'
    || typeof run['status'] !== 'string' || !RUN_STATUSES.includes(run['status'])
    || !optional(run['analysisDate'], v => typeof v === 'string')
    || !optional(run['parentMasterId'], v => typeof v === 'string')
    || !optional(run['sopVersion'], v => typeof v === 'number' && Number.isFinite(v))
    || !optional(run['_isDeleted'], v => typeof v === 'boolean')
    || !optional(run['isVirtualMaster'], v => typeof v === 'boolean')
    || !optional(run['childRequestIds'], v => Array.isArray(v) && v.every(isId))
    || !isPlainObject(run['inputs']) || !onlyKeys(run['inputs'], 'batchCode loai_mau')
    || typeof run['inputs']['batchCode'] !== 'string' || !rawScalar(run['inputs']['loai_mau'])) return fail();

  const snapshot = value['snapshot'];
  if (snapshot !== null) {
    if (!isPlainObject(snapshot) || !onlyKeys(snapshot, 'status cells key form name context matrixVariant')
      || typeof snapshot['status'] !== 'string' || !['draft', 'completed'].includes(snapshot['status'])
      || typeof snapshot['key'] !== 'string' || typeof snapshot['form'] !== 'string' || !['standard', 'formRutGon'].includes(snapshot['form'])
      || typeof snapshot['name'] !== 'string' || typeof snapshot['matrixVariant'] !== 'string'
      || !Array.isArray(snapshot['context']) || snapshot['context'].length !== 3 || !snapshot['context'].every(x => typeof x === 'string')
      || !Array.isArray(snapshot['cells'])) return fail();
    const seen = new Set<string>();
    for (const cell of snapshot['cells']) {
      if (!isPlainObject(cell) || !onlyKeys(cell, 'id value reason sourceColumn')
        || typeof cell['id'] !== 'string' || seen.has(cell['id'])
        || typeof cell['sourceColumn'] !== 'string'
        || !(cell['value'] === null || (typeof cell['value'] === 'number' && Number.isFinite(cell['value'])))
        || (cell['value'] === null ? typeof cell['reason'] !== 'string' || !REASONS.has(cell['reason'] as SpikeCellReason) : cell['reason'] !== undefined)) return fail();
      seen.add(cell['id']);
    }
    if (value['inventory'] === 'ELIGIBLE' && (snapshot['status'] !== 'completed' || !snapshot['cells'].length)) return fail();
  } else if (value['inventory'] === 'ELIGIBLE') return fail();

  const record = value as unknown as QcSpikeRecord;
  if (record.inventory === 'ELIGIBLE' && (!eligibleRun(record.run) || record.sourceAvailability !== 'PRESENT')) return fail();
  if (record.snapshot) {
    const mapped = record.snapshot;
    let columns: Record<string, string>;
    try { columns = spikeColumns(mapped.key, mapped.form === 'formRutGon'); } catch { return fail(); }
    const qcKeys = new Set([...Object.keys(columns), ...Object.values(columns), ...CONTEXT_FIELDS]);
    if (Object.keys(record.rawQc).some(k => !qcKeys.has(k))
      || Object.keys(record.rawPage).some(k => !(PAGE_FIELDS as readonly string[]).includes(k))) return fail();
    const cells = Object.entries(columns)
      .filter(([id, column]) => Object.hasOwn(record.rawQc, column) || Object.hasOwn(record.rawQc, id))
      .map(([id, column]) => ({ id, ...spikeCell(record.rawQc, column, id) }));
    if (canonicalJson(cells) !== canonicalJson(mapped.cells)
      || canonicalJson(CONTEXT_FIELDS.map(k => String(record.rawQc[k] ?? record.rawPage[k] ?? '').trim())) !== canonicalJson(mapped.context)
      || mapped.name !== String(record.rawPage['spikeName'] ?? '').trim()
      || mapped.form !== (record.rawPage['printFormType'] === 'formRutGon' ? 'formRutGon' : 'standard')
      || mapped.matrixVariant !== (mapped.key === 'chloroform-gcms' ? String(record.rawPage['loai_mau'] || '') : '')) return fail();
  } else if (Object.keys(record.rawQc).length || Object.keys(record.rawPage).length) return fail();

  const { sourceRevision: _s, capturedAt: _c, qcRevision, ...content } = record;
  if (Buffer.byteLength(canonicalJson(record), 'utf8') > MAX_RECORD_BYTES) throw new Error('QC_RECORD_TOO_LARGE');
  if (sha256Canonical(content) !== qcRevision) throw new Error('QC_RECORD_HASH_MISMATCH');
  return record;
}

export function verifyOutboxEvent(value: unknown, expectedAppId: string): OutboxEvent {
  const fail = (): never => { throw new Error('INVALID_OUTBOX_EVENT'); };
  if (!isPlainObject(value) || !exactKeys(value, 'payload payloadHash')
    || typeof value['payloadHash'] !== 'string' || !HASH_RE.test(value['payloadHash'])
    || !isPlainObject(value['payload'])) return fail();
  const p = value['payload'];
  if (!exactKeys(p, 'schemaVersion eventId appId requestId mutationId ordinal operation previousRevision qcRevision oldPartition newPartition record')
    || p['schemaVersion'] !== QC_ARCHIVE_SCHEMA || p['appId'] !== expectedAppId
    || !isId(p['appId']) || !isId(p['requestId']) || !isId(p['mutationId'])
    || typeof p['ordinal'] !== 'number' || !Number.isSafeInteger(p['ordinal']) || p['ordinal'] < 1
    || !(p['oldPartition'] === null || (typeof p['oldPartition'] === 'string' && PARTITION_RE.test(p['oldPartition'])))
    || !(p['newPartition'] === null || (typeof p['newPartition'] === 'string' && PARTITION_RE.test(p['newPartition'])))
    || ![p['previousRevision'], p['qcRevision']].every(v => v === null || (typeof v === 'string' && HASH_RE.test(v)))
    || p['previousRevision'] === p['qcRevision']
    || (p['previousRevision'] === null) !== (p['oldPartition'] === null)
    || p['eventId'] !== sha256Canonical([p['appId'], p['requestId'], p['mutationId']])) return fail();
  if (Buffer.byteLength(canonicalJson(value), 'utf8') > MAX_OUTBOX_PAYLOAD_BYTES) throw new Error('OUTBOX_PAYLOAD_TOO_LARGE');
  const record = verifyQcRecord(p['record'], expectedAppId);
  if (record.run.id !== p['requestId']) return fail();
  if (p['operation'] === 'REPLACE') {
    if (p['qcRevision'] !== record.qcRevision || p['newPartition'] !== partitionForRecord(record)) return fail();
  } else if (p['operation'] === 'DELETE') {
    if (p['previousRevision'] !== record.qcRevision || p['oldPartition'] !== partitionForRecord(record)
      || p['qcRevision'] !== null || p['newPartition'] !== null) return fail();
  } else return fail();
  if (sha256Canonical(p) !== value['payloadHash']) throw new Error('OUTBOX_HASH_MISMATCH');
  return value as unknown as OutboxEvent;
}

export function outboxDelivery(
  head: OutboxHead | null,
  event: OutboxEvent,
): 'APPLY' | 'DUPLICATE' | 'STALE' | 'GAP' | 'CONFLICT' {
  const p = event.payload;
  if (head && p.ordinal === head.ordinal) {
    return p.eventId === head.eventId && event.payloadHash === head.payloadHash ? 'DUPLICATE' : 'CONFLICT';
  }
  if (head && p.ordinal < head.ordinal) return 'STALE';
  if (p.ordinal !== (head?.ordinal ?? 0) + 1) return 'GAP';
  if (p.previousRevision !== (head?.revision ?? null)) return 'CONFLICT';
  return 'APPLY';
}

// ── Worker control & budget (mirrors src/app/features/quality-control/archive/qc-spike-worker-control.ts) ──

const nonnegative = (n: number) => Number.isSafeInteger(n) && n >= 0;
const positive = (n: number) => nonnegative(n) && n > 0;
const validOwner = (s: string) => typeof s === 'string' && !!s.trim() && s.length <= 200;

function validateControl(c: WorkerControl): void {
  if (!nonnegative(c.lastFence) || (c.lease && (!validOwner(c.lease.owner)
    || !positive(c.lease.fence) || c.lease.fence !== c.lastFence || !positive(c.lease.expiresAtMs)))) {
    throw new Error('INVALID_WORKER_CONTROL');
  }
}

function leaseExpiry(nowMs: number, durationMs: number): number {
  if (!nonnegative(nowMs) || !positive(durationMs) || !positive(nowMs + durationMs)) {
    throw new Error('INVALID_LEASE_TIME');
  }
  return nowMs + durationMs;
}

export function claimWorker(control: WorkerControl, owner: string, nowMs: number, durationMs: number): WorkerControl {
  validateControl(control);
  if (!validOwner(owner)) throw new Error('INVALID_WORKER_OWNER');
  const expiresAtMs = leaseExpiry(nowMs, durationMs);
  if (control.lease && control.lease.expiresAtMs > nowMs) throw new Error('WORKER_LEASE_HELD');
  const fence = control.lastFence + 1;
  if (!positive(fence)) throw new Error('WORKER_FENCE_EXHAUSTED');
  return { lastFence: fence, lease: { owner, fence, expiresAtMs } };
}

export function requireWorkerLease(control: WorkerControl, owner: string, fence: number, nowMs: number): WorkerLease {
  validateControl(control);
  if (!nonnegative(nowMs)) throw new Error('INVALID_LEASE_TIME');
  const lease = control.lease;
  if (!lease || lease.owner !== owner || lease.fence !== fence || lease.expiresAtMs <= nowMs) {
    throw new Error('WORKER_LEASE_LOST');
  }
  return { ...lease };
}

export function renewWorker(control: WorkerControl, owner: string, fence: number, nowMs: number, durationMs: number): WorkerControl {
  const lease = requireWorkerLease(control, owner, fence, nowMs);
  return { lastFence: control.lastFence, lease: { ...lease, expiresAtMs: leaseExpiry(nowMs, durationMs) } };
}

export function releaseWorker(control: WorkerControl, owner: string, fence: number, nowMs: number): WorkerControl {
  requireWorkerLease(control, owner, fence, nowMs);
  return { lastFence: control.lastFence, lease: null };
}

function validCost(cost: WorkCost): boolean {
  return !!cost && nonnegative(cost.reads) && nonnegative(cost.writes);
}

export function reserveWorkerBudget(
  control: WorkerControl,
  owner: string,
  fence: number,
  nowMs: number,
  ledger: DailyBudget,
  currentPeriod: string,
  cost: WorkCost,
  globalHeadroom: WorkCost,
): DailyBudget {
  requireWorkerLease(control, owner, fence, nowMs);
  if (typeof currentPeriod !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(currentPeriod) || ledger.period !== currentPeriod) {
    throw new Error('WORKER_BUDGET_PERIOD_CHANGED');
  }
  if (![ledger.cap, ledger.reserved, cost, globalHeadroom].every(validCost)
    || ledger.reserved.reads > ledger.cap.reads || ledger.reserved.writes > ledger.cap.writes
    || (cost.reads === 0 && cost.writes === 0)) {
    throw new Error('INVALID_WORKER_BUDGET');
  }
  const reserved = { reads: ledger.reserved.reads + cost.reads, writes: ledger.reserved.writes + cost.writes };
  if (!validCost(reserved) || reserved.reads > ledger.cap.reads || reserved.writes > ledger.cap.writes
    || cost.reads > globalHeadroom.reads || cost.writes > globalHeadroom.writes) {
    throw new Error('WORKER_BUDGET_EXHAUSTED');
  }
  return { period: ledger.period, cap: { ...ledger.cap }, reserved };
}

/** Firestore Spark daily quotas reset around midnight Pacific Time (America/Los_Angeles). */
export function quotaPeriodForTimestamp(nowMs: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(nowMs));
  const y = parts.find(p => p.type === 'year')?.value ?? '1970';
  const m = parts.find(p => p.type === 'month')?.value ?? '01';
  const d = parts.find(p => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}
