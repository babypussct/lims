import { StandardStocktake, StocktakeCount, StocktakeLine } from '../../core/models/standard-stocktake.model';
import { ReferenceStandard } from '../../core/models/standard.model';
import { A4Document } from './a4-document';
import { isCurrentStandardLifecycle, normalizeInternalId } from './standard-internal-id';

/** Keeps one session, its counts and its record inside a single Firestore document. */
export const MAX_STOCKTAKE_LOTS = 1000;
export const MAX_STOCKTAKE_NOTE = 300;
const NO_LOCATION = 'Chưa ghi vị trí';

export function stocktakeAmount(value: number): string {
  return String(Number(value.toFixed(6)));
}

export function sameStocktakeAmount(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-9;
}

export function stocktakeLocation(lot: ReferenceStandard): string {
  return lot.location?.trim() || NO_LOCATION;
}

export function isBorrowedLot(lot: ReferenceStandard): boolean {
  return lot.status === 'IN_USE' || !!lot.current_holder || !!lot.current_holder_uid || !!lot.current_request_id;
}

/** Lots expected on the shelf or with a borrower: current, not used up, in the chosen locations. */
export function stocktakeScope(lots: readonly ReferenceStandard[], locations: readonly string[]): ReferenceStandard[] {
  const chosen = new Set(locations);
  return lots.filter(lot => isCurrentStandardLifecycle(lot) &&
    (isBorrowedLot(lot) || (lot.status !== 'DEPLETED' && Number(lot.current_amount) > 0)) &&
    (!chosen.size || chosen.has(stocktakeLocation(lot))));
}

export function stocktakeLocations(lots: readonly ReferenceStandard[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const lot of stocktakeScope(lots, [])) {
    const name = stocktakeLocation(lot);
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }));
}

/** Resolve a label scan or a typed code to current lots. */
export function findScannedLots(text: string, lots: readonly ReferenceStandard[]): ReferenceStandard[] {
  const raw = text.trim();
  if (!raw) return [];
  const current = lots.filter(isCurrentStandardLifecycle);
  const link = /\/standards\/([^/?#\s]+)/i.exec(raw);
  let id = link ? link[1] : raw;
  if (link) {
    try { id = decodeURIComponent(id); } catch { return []; }
  }
  const byId = current.find(lot => lot.id === id);
  if (byId) return [byId];
  if (link) return [];
  const code = normalizeInternalId(raw);
  return code ? current.filter(lot => normalizeInternalId(lot.internal_id) === code) : [];
}

/**
 * The book amount moved after the lot was counted, so the count no longer tells
 * whether the bottle is right. Such a lot must be counted again.
 */
export function isCountOutdated(count: Pick<StocktakeCount, 'book' | 'unit'>, lot: ReferenceStandard): boolean {
  return (lot.unit || 'mg') !== count.unit || !sameStocktakeAmount(Number(lot.current_amount || 0), count.book);
}

/** Why an approved difference cannot be written to this lot now; null means it can. */
export function stocktakeSkipReason(
  line: Pick<StocktakeLine, 'book' | 'unit' | 'actual'>,
  lot: ReferenceStandard | null
): string | null {
  if (!lot || !isCurrentStandardLifecycle(lot)) return 'Lọ không còn trong danh mục đang dùng';
  if (line.actual === null || !Number.isFinite(line.actual) || line.actual < 0) return 'Số đếm không hợp lệ';
  if (isBorrowedLot(lot)) return 'Lọ đang được mượn';
  if (isCountOutdated(line, lot)) {
    return `Tồn trên sổ đã đổi thành ${stocktakeAmount(Number(lot.current_amount || 0))} ${lot.unit || 'mg'} sau khi đếm`;
  }
  return null;
}

export function buildStocktakeLines(
  counts: Readonly<Record<string, StocktakeCount>>,
  lots: readonly ReferenceStandard[],
  locations: readonly string[],
  declined: ReadonlySet<string> = new Set()
): StocktakeLine[] {
  const byId = new Map(lots.map(lot => [lot.id, lot]));
  const ids = new Set([...stocktakeScope(lots, locations).map(lot => lot.id), ...Object.keys(counts)]);
  const lines = [...ids].map((id): StocktakeLine => {
    const lot = byId.get(id);
    const count = counts[id];
    const borrowed = !!lot && isBorrowedLot(lot);
    const differs = !!count && !sameStocktakeAmount(count.actual, count.book);
    const line: StocktakeLine = {
      id,
      name: lot?.name || count?.name || '',
      code: lot?.internal_id || count?.code || '',
      lot: lot?.lot_number || '',
      location: lot ? stocktakeLocation(lot) : '',
      unit: count?.unit || lot?.unit || 'mg',
      kind: count ? (differs ? 'DIFF' : 'MATCH') : borrowed ? 'BORROWED' : 'UNCOUNTED',
      book: count ? count.book : Number(lot?.current_amount || 0),
      actual: count ? count.actual : null,
      adjust: false,
      note: count?.note || '',
      holder: borrowed ? lot?.current_holder || '' : '',
      countedByName: count?.byName || '',
      countedAt: count?.at ?? null,
    };
    // A lot that cannot be written any more keeps its tick, so the record states the real reason.
    line.adjust = differs && !declined.has(id);
    return line;
  });
  return lines.sort((a, b) => (a.code || '~').localeCompare(b.code || '~', 'vi', { numeric: true }) || a.name.localeCompare(b.name, 'vi'));
}

export function summarizeStocktakeLines(lines: readonly StocktakeLine[]) {
  const count = (kind: StocktakeLine['kind']) => lines.filter(line => line.kind === kind).length;
  return {
    total: lines.length, match: count('MATCH'), diff: count('DIFF'), uncounted: count('UNCOUNTED'), borrowed: count('BORROWED'),
    adjust: lines.filter(line => line.adjust).length,
  };
}

/** True when nobody counted or corrected a lot after the approver looked at the list. */
export function sameStocktakeCounts(
  a: Readonly<Record<string, StocktakeCount>>,
  b: Readonly<Record<string, StocktakeCount>>
): boolean {
  const ids = Object.keys(a);
  return ids.length === Object.keys(b).length && ids.every(id => {
    const x = a[id];
    const y = b[id];
    return !!y && x.actual === y.actual && x.book === y.book && x.unit === y.unit &&
      x.at === y.at && x.by === y.by && x.note === y.note;
  });
}

export function stocktakeLineResult(line: StocktakeLine, session: Pick<StandardStocktake, 'outcomes'>): string {
  if (line.kind === 'MATCH') return 'Khớp sổ';
  if (line.kind === 'UNCOUNTED') return 'Chưa kiểm';
  if (line.kind === 'BORROWED') return `Đang mượn${line.holder ? `: ${line.holder}` : ''}`;
  if (!line.adjust) return 'Giữ tồn sổ';
  const outcome = session.outcomes?.[line.id];
  if (!outcome) return 'Chờ điều chỉnh';
  return outcome.result === 'APPLIED' ? 'Đã điều chỉnh' : `Chưa điều chỉnh: ${outcome.reason}`;
}

const time = (value: number | null | undefined) => value ? new Date(value).toLocaleString('vi-VN') : '';

function difference(line: StocktakeLine): string {
  if (line.actual === null) return '';
  const diff = line.actual - line.book;
  return sameStocktakeAmount(diff, 0) ? '0' : `${diff > 0 ? '+' : ''}${stocktakeAmount(diff)}`;
}

export function stocktakeExportRows(session: StandardStocktake): Record<string, string | number>[] {
  return (session.lines || []).map((line, index) => ({
    'STT': index + 1,
    'Mã quản lý': line.code,
    'Tên chuẩn': line.name,
    'Số lô': line.lot,
    'Vị trí': line.location,
    'Tồn sổ': line.book,
    'Thực tế': line.actual ?? '',
    'Chênh lệch': line.actual === null ? '' : Number((line.actual - line.book).toFixed(9)),
    'Đơn vị': line.unit,
    'Kết quả': stocktakeLineResult(line, session),
    'Ghi chú': line.note,
    'Người đếm': line.countedByName,
    'Thời điểm đếm': time(line.countedAt),
  }));
}

export function buildStocktakeDocument(session: StandardStocktake): A4Document {
  const lines = session.lines || [];
  const summary = summarizeStocktakeLines(lines);
  const columns = ['Mã / Tên chuẩn', 'Lô / Vị trí', 'Tồn sổ', 'Thực tế', 'Chênh lệch', 'Kết quả / Ghi chú'];
  const row = (line: StocktakeLine) => ({
    key: line.id,
    cells: [
      `${line.code || 'Chưa có mã'}\n${line.name}`, `${line.lot || 'N/A'}\n${line.location}`,
      `${stocktakeAmount(line.book)} ${line.unit}`, line.actual === null ? '' : `${stocktakeAmount(line.actual)} ${line.unit}`,
      difference(line), [stocktakeLineResult(line, session), line.note].filter(Boolean).join('\n'),
    ],
  });
  const section = (title: string, items: StocktakeLine[]) => items.length ? [{ title: `${title} (${items.length})`, columns, rows: items.map(row) }] : [];
  const blank = '________________';
  return {
    title: 'Biên bản kiểm kê chất chuẩn',
    subtitle: `${session.title} · ${session.locations.length ? session.locations.join(', ') : 'Toàn bộ vị trí'}`,
    notice: 'Tồn sổ là số trên hệ thống tại thời điểm đếm từng lọ. Lọ đang mượn và lọ chưa kiểm không được điều chỉnh.',
    preparedAt: new Date().toLocaleString('vi-VN'),
    brand: 'LIMS · HỒ SƠ',
    fileName: 'LIMS_Bien_ban_kiem_ke.pdf',
    orientation: 'landscape',
    sections: [
      {
        title: 'Thông tin', columns: ['Nội dung', 'Giá trị'], rows: [
          { cells: ['Người mở phiên', `${session.createdByName} · ${time(session.createdAt)}`] },
          { cells: ['Người duyệt', `${session.approvedByName || ''} · ${time(session.approvedAt)}`] },
          { cells: ['Kết quả', `Khớp ${summary.match} · Lệch ${summary.diff} · Chưa kiểm ${summary.uncounted} · Đang mượn ${summary.borrowed}`] },
        ],
      },
      ...section('Lọ có chênh lệch', lines.filter(line => line.kind === 'DIFF')),
      ...section('Lọ khớp sổ', lines.filter(line => line.kind === 'MATCH')),
      ...section('Lọ đang mượn', lines.filter(line => line.kind === 'BORROWED')),
      ...section('Lọ chưa kiểm', lines.filter(line => line.kind === 'UNCOUNTED')),
      {
        title: 'Xác nhận', columns: ['Người kiểm kê', 'Người duyệt'],
        rows: [{ cells: [`Họ tên: ${blank}\nNgày/ký: ${blank}`, `Họ tên: ${blank}\nNgày/ký: ${blank}`] }],
      },
    ],
  };
}
