import { getAuth } from 'firebase-admin/auth';
import { FieldPath, getFirestore, Timestamp, type DocumentSnapshot, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { initializeFirebaseAdminIfNeeded } from './_lib/firebase-admin.js';
import { configuredBackupAppId } from './_lib/backup-contract.js';
import type { VercelRequest, VercelResponse } from './_lib/vercel-types.js';
import { batchItem, canViewResults, cursorBinding, decodeCursor, effectiveDate, eligible, encodeCursor,
  masterMembers, matchesMetadata, object, publication, reportableSamples, samePublication, string, strings, validDate, validId, verifiedMasterScope,
  type ExplorerPublication, type RecordData } from './_lib/result-explorer.js';
import { getSafeGoogleUrl } from '../src/app/shared/utils/report-url.js';

class ExplorerError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const READ_BUDGET = 285;
const MAX_CHILDREN = 20;
const SNAPSHOT_WARNING = { code: 'SNAPSHOT_UNVERIFIED', message: 'Chưa có mapping SOP và dữ liệu số được xác minh theo phiên bản này. Vui lòng đối chiếu PDF đã phát hành.' };
const SCOPE_WARNING = { code: 'SCOPE_UNVERIFIED', message: 'Một số phiếu hoặc liên hệ mẻ tổng hợp chưa có đủ bằng chứng phạm vi. Liên kết liên quan đã được ẩn.' };
type Warning = { code: string; message: string };
type Session = { db: Firestore; namespace: string; uid: string; secret: string };
type CursorPosition = RecordData;

function param(req: VercelRequest, key: string, max = 256): string {
  const value = req.query[key];
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > max) throw new ExplorerError(400, 'Tham số tra cứu không hợp lệ.');
  return value;
}

function pageLimit(req: VercelRequest, fallback: number): number {
  const raw = param(req, 'limit', 2);
  const limit = raw ? Number(raw) : fallback;
  if (raw && !/^\d+$/.test(raw) || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new ExplorerError(400, 'Số lượng mỗi trang phải từ 1 đến 50.');
  }
  return limit;
}

function cursorPosition(req: VercelRequest, session: Session, binding: string): CursorPosition | null {
  const raw = param(req, 'cursor', 2048);
  if (!raw) return null;
  try {
    const value = decodeCursor(session.secret, binding, raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid position');
    return object(value);
  } catch {
    throw new ExplorerError(400, 'Trang tra cứu đã hết hạn hoặc không hợp lệ. Hãy tải lại.');
  }
}

async function authorize(req: VercelRequest, secret: string): Promise<Session> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ') || !header.slice(7).trim()) throw new ExplorerError(401, 'Vui lòng đăng nhập.');
  initializeFirebaseAdminIfNeeded();
  let uid: string;
  try {
    uid = (await getAuth().verifyIdToken(header.slice(7).trim(), true)).uid;
  } catch {
    throw new ExplorerError(401, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
  }
  const namespace = configuredBackupAppId();
  const db = getFirestore();
  const profileDoc = await db.doc(`artifacts/${namespace}/users/${uid}`).get();
  if (!profileDoc.exists) throw new ExplorerError(403, 'Bạn không có quyền tra cứu kết quả.');
  const profile = object(profileDoc.data());
  let permissions: string[] = [];
  const roleId = string(profile['roleId']);
  if (profile['role'] === 'staff' && roleId) {
    if (!validId(roleId)) throw new ExplorerError(403, 'Bạn không có quyền tra cứu kết quả.');
    const role = await db.doc(`artifacts/${namespace}/roles_config/${roleId}`).get();
    permissions = strings(role.data()?.['permissions']);
  }
  if (!canViewResults(profile, permissions)) throw new ExplorerError(403, 'Bạn không có quyền tra cứu kết quả.');
  return { db, namespace, uid, secret };
}

function requests(session: Session) {
  return session.db.collection(`artifacts/${session.namespace}/requests`);
}

export async function listBatches(req: VercelRequest, session: Session) {
  const from = param(req, 'from', 10);
  const to = param(req, 'to', 10);
  const search = param(req, 'search', 120).trim().toLocaleLowerCase('vi');
  const limit = pageLimit(req, 25);
  if (!validDate(from) || !validDate(to) || from > to || Date.parse(to) - Date.parse(from) > 89 * 86400_000) {
    throw new ExplorerError(400, 'Chọn khoảng ngày hợp lệ, tối đa 90 ngày.');
  }
  const binding = cursorBinding(session.uid, session.namespace, ['batches-v2', from, to, search, limit]);
  const position = cursorPosition(req, session, binding);
  const streams = ['analysisDate', 'approvedAt', 'timestamp'] as const;
  const streamIndex = position ? position['stream'] : 0;
  const startId = position ? position['id'] : null;
  const time = object(position?.['time']);
  if (position && (!validDate(string(position['date'])) || string(position['date']) < from || string(position['date']) > to ||
      typeof streamIndex !== 'number' || !Number.isInteger(streamIndex) || streamIndex < 0 || streamIndex >= streams.length ||
      (startId !== null && !validId(string(startId))) ||
      (streamIndex !== 0 && startId !== null &&
        (typeof time['seconds'] !== 'number' || !Number.isInteger(time['seconds']) ||
         typeof time['nanoseconds'] !== 'number' || !Number.isInteger(time['nanoseconds']) ||
         time['nanoseconds'] < 0 || time['nanoseconds'] >= 1e9)))) {
    throw new ExplorerError(400, 'Trang tra cứu không hợp lệ.');
  }
  const startDay = position ? string(position['date']) : to;
  // Each request belongs to exactly one effective-date stream. Scan in a stable
  // order within each day, retaining the last scanned key even for sparse searches.
  return session.db.runTransaction(async transaction => {
    let remaining = READ_BUDGET;
    const items: ReturnType<typeof batchItem>[] = [];
    let day = startDay;
    let stream = Number(streamIndex);
    let afterId = string(startId);
    let afterTime = afterId && stream !== 0 ? new Timestamp(Number(time['seconds']), Number(time['nanoseconds'])) : null;
    while (day >= from && remaining > 0 && items.length < limit) {
      const start = new Date(day + 'T00:00:00+07:00');
      const end = new Date(start.getTime() + 86400_000);
      const field = streams[stream];
      let query = requests(session).where('status', '==', 'completed');
      query = (field === 'analysisDate'
        ? query.where(field, '==', day)
        : query.where(field, '>=', start).where(field, '<', end).orderBy(field, 'desc'))
        .orderBy(FieldPath.documentId(), 'desc');
      if (afterId) query = field === 'analysisDate' ? query.startAfter(afterId) : query.startAfter(afterTime, afterId);
      const scanSize = Math.min(remaining, Math.max(25, limit - items.length));
      const result = await transaction.get(query.limit(scanSize)
        .select('status', '_isDeleted', 'analysisDate', 'approvedAt', 'timestamp',
          'inputs.batchCode', 'sopId', 'sopName', 'user', 'sampleList', 'targetIds', 'targetNames'));
      remaining -= Math.max(1, result.size);
      let scanned = 0;
      for (const doc of result.docs) {
        scanned++;
        const data = object(doc.data());
        const effective = effectiveDate(data);
        if (eligible(data) && effective?.date === day && effective.source === field && matchesMetadata(doc.id, data, search)) {
          items.push(batchItem(doc.id, data));
          if (items.length === limit) break;
        }
      }
      if (scanned < result.size || result.size === scanSize) {
        const last = result.docs[scanned - 1];
        afterId = last.id;
        afterTime = field === 'analysisDate' ? null : last.get(field) as Timestamp;
        continue;
      }
      afterId = '';
      afterTime = null;
      stream++;
      if (stream === streams.length) {
        stream = 0;
        day = new Date(Date.parse(day + 'T00:00:00Z') - 86400_000).toISOString().slice(0, 10);
      }
    }
    const hasMore = day >= from;
    const partial = hasMore && remaining <= 0 && items.length < limit;
    return { items, hasMore, completeness: partial ? 'partial' : 'complete',
      nextCursor: hasMore ? encodeCursor(session.secret, binding, { date: day, stream, id: afterId || null,
        time: afterTime ? { seconds: afterTime.seconds, nanoseconds: afterTime.nanoseconds } : null }) : null,
      warnings: partial ? [{ code: 'READ_BUDGET', message: 'Chưa quét hết khoảng ngày trong lượt đọc này. Tải thêm để tiếp tục.' }] : [] };
  }, { readOnly: true });
}

interface Owner {
  doc: DocumentSnapshot;
  allowed: Set<string>;
}

interface BatchContext {
  root: DocumentSnapshot;
  owners: Owner[];
  watched: DocumentSnapshot[];
  warnings: Warning[];
}

async function readContext(session: Session, tx: Transaction, id: string): Promise<BatchContext> {
  const root = await tx.get(requests(session).doc(id));
  const data = object(root.data());
  if (!root.exists || !eligible(data)) throw new ExplorerError(404, 'Mẻ không còn khả dụng.');
  const warnings: Warning[] = [SNAPSHOT_WARNING];
  const watched = [root];
  let ownScope = new Set(reportableSamples(data));
  const parentId = string(data['parentMasterId']);
  const hasChildren = data['childRequestIds'] !== undefined &&
    (!Array.isArray(data['childRequestIds']) || data['childRequestIds'].length > 0);
  if (data['isVirtualMaster'] === true || hasChildren) {
    const members = masterMembers(id, data, MAX_CHILDREN);
    if (!members) {
      ownScope = new Set();
      warnings.push(SCOPE_WARNING);
    } else {
      const childDocs = await tx.getAll(...members.map(child => requests(session).doc(child)));
      watched.push(...childDocs);
      const scope = verifiedMasterScope(id, data, members, new Map(childDocs.filter(child => child.exists)
        .map(child => [child.id, object(child.data())])));
      ownScope = scope ?? new Set();
      if (!scope) warnings.push(SCOPE_WARNING);
    }
  }
  const owners: Owner[] = [{ doc: root, allowed: ownScope }];
  if (parentId) {
    if (!validId(parentId) || parentId === id || data['isVirtualMaster'] === true || hasChildren) {
      warnings.push(SCOPE_WARNING);
    } else {
      const parent = await tx.get(requests(session).doc(parentId));
      watched.push(parent);
      const parentData = object(parent.data());
      const members = masterMembers(parentId, parentData, MAX_CHILDREN);
      if (!parent.exists || !eligible(parentData) || !members?.includes(id)) {
        warnings.push(SCOPE_WARNING);
      } else {
        const siblingIds = members.filter(member => member !== id);
        const siblings = siblingIds.length ? await tx.getAll(...siblingIds.map(member => requests(session).doc(member))) : [];
        watched.push(...siblings);
        const childData = new Map([root, ...siblings].filter(child => child.exists)
          .map(child => [child.id, object(child.data())]));
        const parentScope = verifiedMasterScope(parentId, parentData, members, childData);
        if (parentScope) owners.push({ doc: parent, allowed: new Set([...ownScope].filter(sample => parentScope.has(sample))) });
        else warnings.push(SCOPE_WARNING);
      }
    }
  }
  return { root, owners, watched, warnings };
}

/** Check that the eligibility and publication metadata did not change during the read. */
async function revalidate(session: Session, context: BatchContext): Promise<void> {
  const current = await session.db.getAll(...context.watched.map(doc => doc.ref));
  for (let i = 0; i < current.length; i++) {
    const before = context.watched[i];
    const after = current[i];
    if (i === 0 && (!after.exists || !eligible(object(after.data())))) throw new ExplorerError(404, 'Mẻ không còn khả dụng.');
    if (before.exists !== after.exists ||
      (before.updateTime && (!after.updateTime || !before.updateTime.isEqual(after.updateTime)))) {
      throw new ExplorerError(409, 'Dữ liệu mẻ đã thay đổi. Hãy tải lại.');
    }
  }
}

function currentPublications(context: BatchContext): ExplorerPublication[] {
  const items: ExplorerPublication[] = [];
  for (const owner of context.owners) {
    const data = object(owner.doc.data());
    // The publish flow copies the master's summary to each child. A copied
    // summary cannot establish a separate publication owned by that child.
    if (data['parentMasterId']) continue;
    // Use one metadata source at a time. Never combine a legacy scope with a newer URL.
    const summary = object(data['analysisResultSummary'] ?? data['analysisResult']);
    const reports = Object.entries(object(summary['reports']));
    if (reports.length > 100) context.warnings.push({ code: 'PUBLICATION_LIMIT', message: 'Danh sách phiếu quá lớn; chỉ hiển thị tối đa 100 phiếu mỗi nguồn.' });
    for (const [key, value] of reports.slice(0, 100)) {
      const report = object(value);
      if (report['status'] !== 'completed' && report['status'] !== 'stale' && report['status'] !== undefined) continue;
      if (!validId(key)) { context.warnings.push(SCOPE_WARNING); continue; }
      const item = publication(owner.doc.id, key, null, report, owner.allowed);
      if (item) items.push(item);
      else context.warnings.push(SCOPE_WARNING);
    }
    const rootUrl = getSafeGoogleUrl(string(summary['pdfUrl'] || summary['pdfViewUrl']), 'pdf');
    const represented = rootUrl && reports.some(([, raw]) => {
      const report = object(raw);
      return [report['pdfUrl'], report['pdfViewUrl']].some(url => getSafeGoogleUrl(string(url), 'pdf') === rootUrl);
    });
    if (rootUrl && !represented) {
      const item = publication(owner.doc.id, null, null, summary, owner.allowed);
      if (item) items.push(item);
      else context.warnings.push(SCOPE_WARNING);
    }
  }
  return items;
}

function distinctWarnings(warnings: Warning[]): Warning[] {
  return [...new Map(warnings.map(warning => [warning.code, warning])).values()];
}

export async function batchDetail(session: Session, id: string) {
  const { context, items } = await session.db.runTransaction(async tx => {
    const context = await readContext(session, tx, id);
    return { context, items: currentPublications(context) };
  }, { readOnly: true });
  await revalidate(session, context);
  const samples = [...context.owners[0].allowed];
  const covered = new Set(items.filter(item => !item.stale && item.pdfUrl && item.version !== null).flatMap(item => item.samples));
  if (!samples.length || samples.some(sample => !covered.has(sample))) {
    context.warnings.push({ code: 'COVERAGE_UNVERIFIED', message: 'Chưa xác minh được đầy đủ phạm vi phiếu của mẻ.' });
  }
  return {
    batch: batchItem(id, object(context.root.data())), samples, publications: items,
    historyOwners: context.owners.filter(owner => owner.allowed.size > 0)
      .map(owner => ({ id: owner.doc.id, master: owner.doc.id !== id })).sort((a, b) => Number(b.master) - Number(a.master)),
    results: [], qc: [], warnings: distinctWarnings(context.warnings),
  };
}

export async function history(req: VercelRequest, session: Session, id: string) {
  const ownerId = param(req, 'owner') || id;
  if (!validId(ownerId)) throw new ExplorerError(400, 'Nguồn lịch sử không hợp lệ.');
  const limit = pageLimit(req, 20);
  const binding = cursorBinding(session.uid, session.namespace, ['history-v3', id, ownerId, limit]);
  const position = cursorPosition(req, session, binding);
  if (position && ((position['stream'] !== 'version' && position['stream'] !== 'legacy') ||
      (position['id'] !== null && !validId(string(position['id']))) ||
      (position['stream'] === 'version' && (typeof position['version'] !== 'number' ||
        !Number.isFinite(position['version']) || !validId(string(position['id'])))))) {
    throw new ExplorerError(400, 'Trang lịch sử không hợp lệ.');
  }
  const { context, page, nextCursor, hasMore, partial } = await session.db.runTransaction(async tx => {
    const context = await readContext(session, tx, id);
    const owner = context.owners.find(candidate => candidate.doc.id === ownerId && candidate.allowed.size > 0);
    if (!owner) throw new ExplorerError(404, 'Lịch sử không còn khả dụng.');
    const collection = owner.doc.ref.collection('history');
    const fields = ['version', 'reportId', 'includedSamples', 'pdfUrl', 'pdfViewUrl', 'publishedAt', 'pdfCreatedAt', 'status'];
    const page: ExplorerPublication[] = [];
    const append = (doc: DocumentSnapshot) => {
      const data = object(doc.data());
      if (data['status'] !== undefined && data['status'] !== 'published' && data['status'] !== 'stale') return;
      const series = string(data['reportId']);
      const item = publication(ownerId, validId(series) ? series : null, doc.id, data, owner.allowed);
      if (item) page.push(item);
      else context.warnings.push(SCOPE_WARNING);
    };
    // Firestore orderBy(version) omits documents with no version. Scan them
    // separately by ascending document ID after the normal version-ordered stream.
    let remaining = READ_BUDGET - context.watched.length * 2;
    let stream = position?.['stream'] === 'legacy' ? 'legacy' : 'version';
    let afterId = string(position?.['id']);
    let afterVersion = Number(position?.['version']);
    let exhausted = false;
    while (remaining > 0 && page.length < limit && !exhausted) {
      let query = stream === 'version'
        ? collection.where('version', '>=', 1).where('version', '<=', Number.MAX_SAFE_INTEGER)
          .orderBy('version', 'desc').orderBy(FieldPath.documentId(), 'desc')
        : collection.orderBy(FieldPath.documentId(), 'asc');
      if (afterId) query = stream === 'version' ? query.startAfter(afterVersion, afterId) : query.startAfter(afterId);
      const scanSize = Math.min(remaining, Math.max(25, limit - page.length));
      const docs = (await tx.get(query.select(...fields).limit(scanSize))).docs;
      remaining -= Math.max(1, docs.length);
      let scanned = 0;
      for (const doc of docs) {
        scanned++;
        const version = doc.get('version');
        const inVersionStream = typeof version === 'number' && version >= 1 && version <= Number.MAX_SAFE_INTEGER;
        if (stream === 'version' || !inVersionStream) append(doc);
        afterId = doc.id;
        if (stream === 'version') afterVersion = version as number;
        if (page.length === limit) break;
      }
      if (scanned < docs.length || docs.length === scanSize) continue;
      if (stream === 'version') {
        stream = 'legacy';
        afterId = '';
      } else exhausted = true;
    }
    const hasMore = !exhausted;
    const nextCursor = hasMore ? encodeCursor(session.secret, binding, {
      stream, id: afterId || null, ...(stream === 'version' ? { version: afterVersion } : {}),
    }) : null;
    const partial = hasMore && remaining <= 0 && page.length < limit;
    if (partial) context.warnings.push({ code: 'HISTORY_READ_BUDGET', message: 'Chưa quét hết lịch sử trong lượt đọc này. Tải thêm để tiếp tục.' });
    if (page.some(item => item.version === null)) context.warnings.push({ code: 'HISTORY_LEGACY_VERSION', message: 'Một số phiếu lịch sử chưa ghi nhận phiên bản hợp lệ.' });
    return { context, page, nextCursor, hasMore, partial };
  }, { readOnly: true });
  await revalidate(session, context);
  return { items: page, nextCursor, hasMore, completeness: partial ? 'partial' : 'complete', warnings: distinctWarnings(context.warnings) };
}

/** Resolve one historical publication independently of history pagination. */
export async function historicalPublication(req: VercelRequest, session: Session, id: string) {
  const ownerId = param(req, 'owner') || id;
  const currentSeries = param(req, 'currentSeries');
  const rawVersion = param(req, 'currentVersion', 16);
  const currentVersion = Number(rawVersion);
  const requestedHistoryId = param(req, 'historyId');
  const currentMode = !!(currentSeries || rawVersion);
  if (currentMode && (requestedHistoryId || !validId(currentSeries) || !/^\d+$/.test(rawVersion) ||
      !Number.isSafeInteger(currentVersion) || currentVersion < 1)) {
    throw new ExplorerError(400, 'Định danh phiên bản hiện tại không hợp lệ.');
  }
  const historyId = currentMode ? `v${currentVersion}_${currentSeries}` : requestedHistoryId;
  if (!validId(ownerId) || !validId(historyId)) throw new ExplorerError(400, 'Định danh phiên bản không hợp lệ.');
  const { context, item } = await session.db.runTransaction(async tx => {
    const context = await readContext(session, tx, id);
    const owner = context.owners.find(candidate => candidate.doc.id === ownerId && candidate.allowed.size > 0);
    if (!owner) throw new ExplorerError(404, 'Phiên bản không còn khả dụng.');
    const current = currentMode ? currentPublications(context).find(candidate => candidate.ownerRequestId === ownerId &&
      candidate.seriesId === currentSeries && candidate.version === currentVersion) : undefined;
    if (currentMode && !current) throw new ExplorerError(409, 'Phiếu hiện tại đã thay đổi. Hãy tải lại mẻ.');
    const doc = await tx.get(owner.doc.ref.collection('history').doc(historyId));
    const data = object(doc.data());
    if (!doc.exists || (data['status'] !== undefined && data['status'] !== 'published' && data['status'] !== 'stale')) {
      if (current) throw new ExplorerError(422, 'Chưa tìm thấy lịch sử khớp với phiếu hiện tại. Vui lòng đối chiếu PDF.');
      throw new ExplorerError(404, 'Phiên bản không còn khả dụng.');
    }
    const series = string(data['reportId']);
    const item = publication(ownerId, validId(series) ? series : null, doc.id, data, owner.allowed);
    if (current && (!item || !samePublication(current, item))) {
      throw new ExplorerError(422, 'Lịch sử chưa khớp với phiếu hiện tại. Vui lòng đối chiếu PDF.');
    }
    if (!item) throw new ExplorerError(404, 'Phiên bản không còn khả dụng.');
    context.watched.push(doc);
    return { context, item };
  }, { readOnly: true });
  await revalidate(session, context);
  return { publication: item, results: [], qc: [], warnings: distinctWarnings(context.warnings) };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Vary', 'Authorization');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'API chỉ hỗ trợ GET.' });
    return;
  }
  try {
    const secret = process.env['LIMS_RESULT_EXPLORER_CURSOR_SECRET'] || '';
    if (process.env['LIMS_RESULT_EXPLORER_ENABLED'] !== 'true' || secret.length < 32) {
      throw new ExplorerError(503, 'Tra cứu kết quả chưa được bật cho môi trường này.');
    }
    const session = await authorize(req, secret);
    const op = param(req, 'op', 24);
    if (op === 'batches') { res.status(200).json(await listBatches(req, session)); return; }
    if (op !== 'batch' && op !== 'history' && op !== 'publication') throw new ExplorerError(400, 'Thao tác tra cứu không hợp lệ.');
    const id = param(req, 'requestId');
    if (!validId(id)) throw new ExplorerError(400, 'Mã mẻ không hợp lệ.');
    if (op === 'batch') { res.status(200).json(await batchDetail(session, id)); return; }
    res.status(200).json(op === 'history' ? await history(req, session, id) : await historicalPublication(req, session, id));
  } catch (error) {
    if (error instanceof ExplorerError) res.status(error.status).json({ error: error.message });
    else res.status(503).json({ error: 'Không thể tra cứu lúc này. Vui lòng thử lại.' });
  }
}
