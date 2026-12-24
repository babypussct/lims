import { getAuth } from 'firebase-admin/auth';
import { FieldPath, getFirestore, Timestamp, type DocumentSnapshot, type Firestore, type QueryDocumentSnapshot, type Transaction } from 'firebase-admin/firestore';
import { initializeFirebaseAdminIfNeeded } from './_lib/firebase-admin.js';
import { sendFirestoreQuotaError } from './_lib/firestore-quota.js';
import { configuredBackupAppId } from './_lib/backup-contract.js';
import type { VercelRequest, VercelResponse } from './_lib/vercel-types.js';
import { batchItem, canViewResults, canViewUnfinishedBatches, cursorBinding, decodeCursor, effectiveDate, eligible, encodeCursor,
  hasExactSample, masterMembers, matchesMetadata, matchesGroups, metadataGroups, normalizeSampleCode, type MetadataGroup, MAX_CURSOR_LENGTH, object, publication, reportableSamples, samePublication, samplePublicationRow, string, strings, validDate, validId, verifiedMasterScope,
  type ExplorerPublication, type ExplorerSamplePublication, type RecordData } from './_lib/result-explorer.js';
import { getSafeGoogleUrl } from './_lib/report-url.js';
import { readPublishedValues } from './_lib/published-report-values.js';
import { fallbackRolePermissions } from './_lib/activity-notification-dispatch.js';

class ExplorerError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}

const LIST_READ_BUDGET = 48;
const HISTORY_READ_BUDGET = 78;
const DATE_QUERY_LIMIT = 12;
const MAX_CHILDREN = 20;
const DATE_FIELDS = ['analysisDate', 'approvedAt', 'timestamp'] as const;
const BATCH_FIELDS = ['status', '_isDeleted', ...DATE_FIELDS, 'inputs.batchCode', 'sopId', 'sopName', 'user', 'sampleList'];
const SNAPSHOT_WARNING = { code: 'SNAPSHOT_UNVERIFIED', message: 'Phiên bản này chưa có số liệu đã xác minh để hiển thị. Hãy mở PDF đã phát hành nếu có.' };
const SCOPE_WARNING = { code: 'SCOPE_UNVERIFIED', message: 'Một số phiếu hoặc liên hệ mẻ tổng hợp chưa có đủ bằng chứng phạm vi. Liên kết liên quan đã được ẩn.' };
const UNCOVERED_SAMPLE_WARNING = { code: 'UNCOVERED_MATCHING_BATCH', message: 'Có mẻ hoàn thành chứa mã mẫu này nhưng chưa có phiếu công bố xác minh phạm vi cho mẫu.' };
type Warning = { code: string; message: string };
type ReadUsage = { queries: number; emptyQueries: number; returned: number; documents: number; permission: number; revalidation: number };
type Session = { db: Firestore; namespace: string; uid: string; secret: string; usage?: ReadUsage; showPublishedValues?: boolean; canViewUnfinished?: boolean };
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
  const raw = param(req, 'cursor', MAX_CURSOR_LENGTH);
  if (!raw) return null;
  try {
    const value = decodeCursor(session.secret, binding, raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid position');
    return object(value);
  } catch {
    throw new ExplorerError(400, 'Trang tra cứu đã hết hạn hoặc không hợp lệ. Hãy tải lại.');
  }
}

async function authorize(req: VercelRequest, secret: string, usage: ReadUsage): Promise<Session> {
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
  usage.permission++;
  const profileDoc = await db.doc(`artifacts/${namespace}/users/${uid}`).get();
  if (!profileDoc.exists) throw new ExplorerError(403, 'Bạn không có quyền tra cứu kết quả.');
  const profile = object(profileDoc.data());
  let permissions: string[] = [];
  const roleId = string(profile['roleId']);
  if (profile['role'] === 'staff' && roleId) {
    if (!validId(roleId)) throw new ExplorerError(403, 'Bạn không có quyền tra cứu kết quả.');
    usage.permission++;
    const role = await db.doc(`artifacts/${namespace}/roles_config/${roleId}`).get();
    permissions = role.exists ? strings(role.data()?.['permissions']) : fallbackRolePermissions(roleId);
  }
  if (!canViewResults(profile, permissions)) throw new ExplorerError(403, 'Bạn không có quyền tra cứu kết quả.');
  return {
    db,
    namespace,
    uid,
    secret,
    usage,
    showPublishedValues: process.env['LIMS_RESULT_EXPLORER_NUMERIC_ENABLED'] === 'true',
    canViewUnfinished: canViewUnfinishedBatches(profile, permissions),
  };
}

function requests(session: Session) {
  return session.db.collection(`artifacts/${session.namespace}/requests`);
}

function countQuery(session: Session, size: number): number {
  if (session.usage) {
    session.usage.queries++;
    session.usage.returned += size;
    if (!size) session.usage.emptyQueries++;
  }
  return Math.max(1, size);
}

type DateKey = { day: string; id: string; value?: string; seconds?: number; nanoseconds?: number };
type DateStream = { after: DateKey | null; done: boolean; buffer: QueryDocumentSnapshot[]; readToEnd: boolean };

function dateKey(doc: QueryDocumentSnapshot, field: typeof DATE_FIELDS[number]): DateKey {
  const value = doc.get(field);
  if (field === 'analysisDate') {
    const raw = string(value);
    const day = raw.slice(0, 10);
    // No valid date sorts between a malformed long value and its date prefix plus NUL.
    return { day, id: doc.id, value: raw.length > 128 ? `${day}\0` : raw };
  }
  const time = value as Timestamp;
  const day = new Date(time.toMillis() + 7 * 3600_000).toISOString().slice(0, 10);
  return { day, id: doc.id, seconds: time.seconds, nanoseconds: time.nanoseconds };
}

function dateStream(raw: unknown, index: number, from: string, to: string): DateStream {
  const saved = object(raw);
  const after = object(saved['after']);
  const day = string(after['day']);
  const id = string(after['id']);
  const seconds = after['seconds'];
  const nanoseconds = after['nanoseconds'];
  const value = after['value'];
  if (typeof saved['done'] !== 'boolean' || (saved['after'] !== null &&
    (!validId(id) || day.length !== 10 || day < from || day > to ||
      (index === 0 && (typeof value !== 'string' || value.slice(0, 10) !== day)) ||
      (index !== 0 && (!Number.isInteger(seconds) || !Number.isInteger(nanoseconds) || Number(nanoseconds) < 0 || Number(nanoseconds) >= 1e9))))) {
    throw new ExplorerError(400, 'Trang tra cứu không hợp lệ.');
  }
  return { after: saved['after'] as DateKey | null, done: saved['done'], buffer: [], readToEnd: false };
}

function batchScope(req: VercelRequest): 'completed' | 'approved' {
  const scope = param(req, 'scope', 16);
  if (!scope || scope === 'completed') return 'completed';
  if (scope === 'unfinished') return 'approved';
  throw new ExplorerError(400, 'Phạm vi tra cứu không hợp lệ.');
}

function validateDateRange(from: string, to: string): void {
  if (!validDate(from) || !validDate(to) || from > to || to > new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10) || Date.parse(to) - Date.parse(from) > 89 * 86400_000) {
    throw new ExplorerError(400, 'Chọn khoảng ngày hợp lệ, tối đa 90 ngày và không sau hôm nay.');
  }
}

function batchFilters(req: VercelRequest) {
  const from = param(req, 'from', 10);
  const to = param(req, 'to', 10);
  const search = param(req, 'search', 120).trim().toLocaleLowerCase('vi');
  const limit = pageLimit(req, 25);
  validateDateRange(from, to);
  const groups = {} as Record<MetadataGroup, string[]>;
  for (const group of metadataGroups) {
    const codes = param(req, group, 360).split(/[,\n]+/).map(code => code.trim().toLocaleLowerCase('vi')).filter(Boolean);
    if (codes.length > 20) throw new ExplorerError(400, 'Mỗi tiêu chí nhận tối đa 20 giá trị.');
    groups[group] = [...new Set(codes)].sort();
  }
  return { from, to, search, limit, groups, status: batchScope(req) };
}

function samplePublicationFilters(req: VercelRequest) {
  const sample = param(req, 'sample', 120).trim();
  const normalizedSample = normalizeSampleCode(sample);
  if (!normalizedSample || /[,\r\n]/.test(sample)) {
    throw new ExplorerError(400, 'Nhập một mã số mẫu chính xác.');
  }
  const from = param(req, 'from', 10);
  const to = param(req, 'to', 10);
  validateDateRange(from, to);
  const limit = pageLimit(req, 25);
  return { sample, normalizedSample, from, to, limit };
}

function computeScanBounds(streams: DateStream[], from: string, to: string) {
  let remainingTo = streams.reduce<string | null>((latest, stream) => {
    if (stream.done) return latest;
    const day = stream.after?.day ?? to;
    return latest === null || day > latest ? day : latest;
  }, null);
  if (remainingTo !== null && !validDate(remainingTo)) {
    const bound = remainingTo;
    let day = new Date(to).getTime();
    do {
      day -= 86400_000;
      remainingTo = new Date(day).toISOString().slice(0, 10);
    } while (remainingTo > bound);
  }
  const hasMore = remainingTo !== null;
  const checkedFrom = remainingTo === null ? from : remainingTo === to ? null :
    new Date(Date.parse(remainingTo) + 86400_000).toISOString().slice(0, 10);
  return { hasMore, scan: { from, to, checkedFrom, remainingTo } };
}

export async function listBatches(req: VercelRequest, session: Session) {
  const { from, to, search, limit, groups, status } = batchFilters(req);
  if (status === 'approved' && session.canViewUnfinished !== true) {
    throw new ExplorerError(403, 'Bạn không có quyền xem mẻ đã duyệt (chưa hoàn thành).', 'SCOPE_FORBIDDEN');
  }
  const binding = cursorBinding(session.uid, session.namespace, ['batches-v4', from, to, search, limit, groups, ...(status === 'approved' ? [status] : [])]);
  const position = cursorPosition(req, session, binding);
  const saved = position?.['streams'];
  if (position && (!Array.isArray(saved) || saved.length !== DATE_FIELDS.length)) {
    throw new ExplorerError(400, 'Trang tra cứu không hợp lệ.');
  }
  const streams = DATE_FIELDS.map((_, index) => dateStream(Array.isArray(saved) ? saved[index] : { after: null, done: false }, index, from, to));
  const start = new Date(from + 'T00:00:00+07:00');
  const end = new Date(new Date(to + 'T00:00:00+07:00').getTime() + 86400_000);
  const fields = search || groups.targets.length ? [...BATCH_FIELDS, 'targetIds', 'targetNames'] : BATCH_FIELDS;
  return session.db.runTransaction(async transaction => {
    let remaining = LIST_READ_BUDGET;
    const items: ReturnType<typeof batchItem>[] = [];
    while (items.length < limit) {
      // A stream with no buffered row can contain any date up to its last consumed date.
      // Resolve that upper bound before emitting rows from a lower-priority stream.
      let index = -1;
      let latest = '';
      for (let i = 0; i < streams.length; i++) {
        const stream = streams[i];
        if (stream.done) continue;
        const head = stream.buffer[0];
        const day = head ? dateKey(head, DATE_FIELDS[i]).day : stream.after?.day ?? to;
        if (day > latest) { index = i; latest = day; }
      }
      if (index < 0) break;
      const stream = streams[index];
      const field = DATE_FIELDS[index];
      const doc = stream.buffer.shift();
      if (!doc) {
        if (!remaining) break;
        // Leave enough room to inspect all three stream heads on a resumed page.
        const scanSize = Math.min(remaining, DATE_QUERY_LIMIT, Math.max(8, limit - items.length));
        let query = requests(session).where('status', '==', status).where(field, '>=', field === 'analysisDate' ? from : start)
          .where(field, field === 'analysisDate' ? '<=' : '<', field === 'analysisDate' ? to : end)
          .orderBy(field, 'desc').orderBy(FieldPath.documentId(), 'desc');
        if (stream.after) {
          const after = stream.after;
          const value = field === 'analysisDate' ? after.value : new Timestamp(after.seconds!, after.nanoseconds!);
          query = query.startAfter(value, after.id);
        }
        const result = await transaction.get(query.select(...fields).limit(scanSize));
        remaining -= countQuery(session, result.size);
        stream.buffer = result.docs;
        stream.readToEnd = result.size < scanSize;
        stream.done = result.empty;
        continue;
      }
      stream.after = dateKey(doc, field);
      if (stream.readToEnd && stream.buffer.length === 0) stream.done = true;
      const data = object(doc.data());
      const effective = effectiveDate(data);
      if (eligible(data, status) && effective?.source === field && matchesMetadata(doc.id, data, search) && matchesGroups(doc.id, data, groups)) {
        items.push(batchItem(doc.id, data));
      }
    }
    const { hasMore, scan } = computeScanBounds(streams, from, to);
    const partial = hasMore && remaining <= 0 && items.length < limit;
    return { items, hasMore, scan, completeness: partial ? 'partial' : 'complete',
      nextCursor: hasMore ? encodeCursor(session.secret, binding, { streams: streams.map(({ after, done }) => ({ after, done })) }) : null,
      warnings: partial ? [{ code: 'READ_BUDGET', message: 'Lượt này đã chạm giới hạn đọc.' }] : [] };
  }, { readOnly: true });
}

async function revalidateWatched(session: Session, watched: DocumentSnapshot[]): Promise<void> {
  if (!watched.length) return;
  if (session.usage) session.usage.revalidation += watched.length;
  const current = await session.db.getAll(...watched.map(doc => doc.ref), { fieldMask: ['status', '_isDeleted'] });
  for (let i = 0; i < current.length; i++) {
    const before = watched[i];
    const after = current[i];
    if (before.exists !== after.exists || !after.exists || !eligible(object(after.data())) ||
      (before.updateTime && (!after.updateTime || !before.updateTime.isEqual(after.updateTime)))) {
      throw new ExplorerError(409, 'Dữ liệu mẻ đã thay đổi. Hãy tải lại.');
    }
  }
}

export async function listSamplePublications(req: VercelRequest, session: Session) {
  const { sample, normalizedSample, from, to, limit } = samplePublicationFilters(req);
  const binding = cursorBinding(session.uid, session.namespace, ['sample-publications-v2', normalizedSample, from, to, limit]);
  const position = cursorPosition(req, session, binding);
  const saved = position?.['streams'];
  if (position && (!Array.isArray(saved) || saved.length !== DATE_FIELDS.length)) {
    throw new ExplorerError(400, 'Trang tra cứu không hợp lệ.');
  }
  const streams = DATE_FIELDS.map((_, index) => dateStream(Array.isArray(saved) ? saved[index] : { after: null, done: false }, index, from, to));
  const start = new Date(from + 'T00:00:00+07:00');
  const end = new Date(new Date(to + 'T00:00:00+07:00').getTime() + 86400_000);
  const fields = [...new Set([...BATCH_FIELDS, ...SCOPE_FIELDS, ...REPORT_FIELDS])];

  const { items, watchedList, hasMore, scan, partial, nextCursor, warnings } = await session.db.runTransaction(async tx => {
    let remaining = LIST_READ_BUDGET;
    const items: ExplorerSamplePublication[] = [];
    let matchedBatches = 0;
    const watched = new Map<string, DocumentSnapshot>();
    const warnings: Warning[] = [];
    let budgetStopped = false;
    let progressed = false;

    const addWatched = (docs: DocumentSnapshot[]): number => {
      let added = 0;
      for (const doc of docs) {
        if (!watched.has(doc.ref.path)) {
          watched.set(doc.ref.path, doc);
          added++;
        }
      }
      return added;
    };

    while (matchedBatches < limit) {
      let index = -1;
      let latest = '';
      for (let i = 0; i < streams.length; i++) {
        const stream = streams[i];
        if (stream.done) continue;
        const head = stream.buffer[0];
        const day = head ? dateKey(head, DATE_FIELDS[i]).day : stream.after?.day ?? to;
        if (day > latest) { index = i; latest = day; }
      }
      if (index < 0) break;
      const stream = streams[index];
      const field = DATE_FIELDS[index];
      const head = stream.buffer[0];
      if (!head) {
        if (remaining <= 0) { budgetStopped = true; break; }
        // Until a cursor advances, reserve 20 related reads and 21 revalidations
        // across all streams that still need a head (empty queries cost one read).
        const unbufferedCount = streams.filter(candidate => !candidate.done && !candidate.buffer.length).length;
        const probeLimit = progressed ? DATE_QUERY_LIMIT :
          Math.max(1, Math.floor((remaining - (MAX_CHILDREN * 2 + 1)) / unbufferedCount));
        const scanSize = Math.min(remaining, probeLimit, DATE_QUERY_LIMIT);
        let query = requests(session).where('status', '==', 'completed').where(field, '>=', field === 'analysisDate' ? from : start)
          .where(field, field === 'analysisDate' ? '<=' : '<', field === 'analysisDate' ? to : end)
          .orderBy(field, 'desc').orderBy(FieldPath.documentId(), 'desc');
        if (stream.after) {
          const after = stream.after;
          const value = field === 'analysisDate' ? after.value : new Timestamp(after.seconds!, after.nanoseconds!);
          query = query.startAfter(value, after.id);
        }
        const result = await tx.get(query.select(...fields).limit(scanSize));
        remaining -= countQuery(session, result.size);
        stream.buffer = result.docs;
        stream.readToEnd = result.size < scanSize;
        stream.done = result.empty;
        continue;
      }

      const data = object(head.data());
      const effective = effectiveDate(data);
      const isCandidate = eligible(data, 'completed') && effective?.source === field && hasExactSample(data, normalizedSample);
      if (!isCandidate) {
        stream.buffer.shift();
        stream.after = dateKey(head, field);
        progressed = true;
        if (stream.readToEnd && stream.buffer.length === 0) stream.done = true;
        continue;
      }

      const parentId = string(data['parentMasterId']);
      const hasChildren = data['childRequestIds'] !== undefined &&
        (!Array.isArray(data['childRequestIds']) || data['childRequestIds'].length > 0);
      const isMasterDoc = data['isVirtualMaster'] === true || hasChildren;
      const estimatedExtra = isMasterDoc
        ? ((masterMembers(head.id, data, MAX_CHILDREN)?.length ?? 0) * 2 + 1)
        : 1;

      if (remaining < estimatedExtra) {
        budgetStopped = true;
        break;
      }

      let pubs: ExplorerPublication[] = [];
      let batchWatched: DocumentSnapshot[] = [];
      let extraReads = 0;
      let delegatedToMaster = false;
      const batchWarnings: Warning[] = [];

      if (isMasterDoc) {
        const members = masterMembers(head.id, data, MAX_CHILDREN);
        if (!members) {
          batchWarnings.push(SCOPE_WARNING);
        } else {
          const childDocs = await readRequests(session, tx, members, SCOPE_FIELDS);
          extraReads += members.length;
          const scope = verifiedMasterScope(head.id, data, members, new Map(childDocs.filter(child => child.exists)
            .map(child => [child.id, object(child.data())])));
          if (!scope) {
            batchWarnings.push(SCOPE_WARNING);
          } else {
            const context: BatchContext = { root: head, owners: [{ doc: head, allowed: scope }], watched: [head, ...childDocs], warnings: [] };
            pubs = currentPublications(context);
            batchWatched = context.watched;
            batchWarnings.push(...context.warnings);
          }
        }
      } else if (parentId) {
        if (!validId(parentId) || parentId === head.id) {
          batchWarnings.push(SCOPE_WARNING);
        } else {
          const [parent] = await readRequests(session, tx, [parentId], fields);
          extraReads += 1;
          const parentData = object(parent.data());
          const members = masterMembers(parentId, parentData, MAX_CHILDREN);
          if (!parent.exists || !eligible(parentData) || !members?.includes(head.id)) {
            batchWarnings.push(SCOPE_WARNING);
          } else {
            const parentEff = effectiveDate(parentData);
            if (parentEff && parentEff.date >= from && parentEff.date <= to && hasExactSample(parentData, normalizedSample)) {
              // The parent master falls inside [from, to] and will emit the authoritative publication once.
              delegatedToMaster = true;
            } else {
              const siblingIds = members.filter(member => member !== head.id);
              // Reserve all related reads plus the worst-case revalidation
              // before advancing the cursor or fetching any sibling.
              if (remaining < extraReads + siblingIds.length + members.length + 1) {
                remaining -= extraReads;
                budgetStopped = true;
                break;
              }
              const siblings = await readRequests(session, tx, siblingIds, [...SCOPE_FIELDS, ...DATE_FIELDS]);
              extraReads += siblingIds.length;
              const childData = new Map([head, ...siblings].filter(child => child.exists)
                .map(child => [child.id, object(child.data())]));
              const parentScope = verifiedMasterScope(parentId, parentData, members, childData);
              if (!parentScope) {
                batchWarnings.push(SCOPE_WARNING);
              } else {
                const ownScope = new Set(reportableSamples(data));
                const allowed = new Set([...ownScope].filter(itemSample => parentScope.has(itemSample)));
                const context: BatchContext = {
                  root: head,
                  owners: [{ doc: head, allowed: ownScope }, { doc: parent, allowed }],
                  watched: [head, parent, ...siblings],
                  warnings: [],
                };
                pubs = currentPublications(context);
                // Choose one in-range child capable of proving each publication's
                // full scope. Member order is stable across pages of the scan.
                const earlierChildren = members.slice(0, members.indexOf(head.id))
                  .map(member => childData.get(member)!)
                  .filter(child => {
                    const date = effectiveDate(child);
                    return date && date.date >= from && date.date <= to && hasExactSample(child, normalizedSample);
                  }).map(child => new Set(reportableSamples(child)));
                pubs = pubs.filter(pub => {
                  const duplicate = pub.samples.some(sample => normalizeSampleCode(sample) === normalizedSample) &&
                    earlierChildren.some(scope => pub.samples.every(sample => scope.has(sample)));
                  if (duplicate) delegatedToMaster = true;
                  return !duplicate;
                });
                batchWatched = context.watched;
                batchWarnings.push(...context.warnings);
              }
            }
          }
        }
      } else {
        const ownScope = new Set(reportableSamples(data));
        const context: BatchContext = { root: head, owners: [{ doc: head, allowed: ownScope }], watched: [head], warnings: [] };
        pubs = currentPublications(context);
        batchWatched = context.watched;
        batchWarnings.push(...context.warnings);
      }

      stream.buffer.shift();
      stream.after = dateKey(head, field);
      progressed = true;
      if (stream.readToEnd && stream.buffer.length === 0) stream.done = true;

      const batch = batchItem(head.id, data);
      const matchedRows = pubs
        .map(pub => samplePublicationRow(batch, pub, normalizedSample, isMasterDoc))
        .filter((row): row is ExplorerSamplePublication => row !== null);

      if (matchedRows.length > 0) {
        items.push(...matchedRows);
        matchedBatches++;
        remaining -= extraReads + addWatched(batchWatched);
      } else {
        remaining -= extraReads;
        if (!delegatedToMaster && !batchWarnings.length) {
          warnings.push(UNCOVERED_SAMPLE_WARNING);
        }
      }
      warnings.push(...batchWarnings);
      if (remaining <= 0) {
        budgetStopped = true;
        break;
      }
    }

    const { hasMore, scan } = computeScanBounds(streams, from, to);
    const partial = hasMore && (budgetStopped || remaining <= 0) && matchedBatches < limit;
    if (partial) warnings.push({ code: 'READ_BUDGET', message: 'Lượt này đã chạm giới hạn đọc. Tải thêm để tiếp tục quét khoảng ngày còn lại.' });
    return {
      items,
      watchedList: [...watched.values()],
      hasMore,
      scan,
      partial,
      nextCursor: hasMore ? encodeCursor(session.secret, binding, { streams: streams.map(({ after, done }) => ({ after, done })) }) : null,
      warnings: distinctWarnings(warnings),
    };
  }, { readOnly: true });

  await revalidateWatched(session, watchedList);
  return {
    sample,
    items,
    hasMore,
    scan,
    completeness: partial ? 'partial' as const : 'complete' as const,
    nextCursor,
    warnings,
  };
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

const SCOPE_FIELDS = ['status', '_isDeleted', 'sampleList', 'parentMasterId', 'childRequestIds', 'isVirtualMaster'];
const REPORT_FIELDS = ['analysisResultSummary',
  'analysisResult.reports', 'analysisResult.pdfUrl', 'analysisResult.pdfViewUrl', 'analysisResult.includedSamples',
  'analysisResult.version', 'analysisResult.publishedAt', 'analysisResult.pdfCreatedAt', 'analysisResult.status',
  'analysisResult.allReportStatus'];
const PUBLICATION_FIELDS = ['version', 'reportId', 'prefix', 'includedSamples', 'pdfUrl', 'pdfViewUrl', 'publishedAt', 'pdfCreatedAt', 'status'];

function isReleasedHistory(status: unknown): boolean {
  return status === undefined || status === 'published' || status === 'stale' || status === 'archived';
}

async function readRequests(session: Session, tx: Transaction, ids: string[], fieldMask: string[]) {
  if (!ids.length) return [];
  if (session.usage) session.usage.documents += ids.length;
  return tx.getAll(...ids.map(id => requests(session).doc(id)), { fieldMask });
}

async function readContext(session: Session, tx: Transaction, id: string, view: 'detail' | 'scope' | 'current'): Promise<BatchContext> {
  const rootFields = view === 'detail' ? [...new Set([...BATCH_FIELDS, ...SCOPE_FIELDS, ...REPORT_FIELDS])]
    : view === 'current' ? [...SCOPE_FIELDS, ...REPORT_FIELDS] : SCOPE_FIELDS;
  const [root] = await readRequests(session, tx, [id], rootFields);
  const data = object(root.data());
  if (!root.exists || !eligible(data)) throw new ExplorerError(404, 'Mẻ không còn khả dụng.');
  const warnings: Warning[] = [];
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
      const childDocs = await readRequests(session, tx, members, SCOPE_FIELDS);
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
      const [parent] = await readRequests(session, tx, [parentId], view === 'scope' ? SCOPE_FIELDS : [...SCOPE_FIELDS, ...REPORT_FIELDS]);
      watched.push(parent);
      const parentData = object(parent.data());
      const members = masterMembers(parentId, parentData, MAX_CHILDREN);
      if (!parent.exists || !eligible(parentData) || !members?.includes(id)) {
        warnings.push(SCOPE_WARNING);
      } else {
        const siblingIds = members.filter(member => member !== id);
        const siblings = await readRequests(session, tx, siblingIds, SCOPE_FIELDS);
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
  if (session.usage) session.usage.revalidation += context.watched.length;
  const current = await session.db.getAll(...context.watched.map(doc => doc.ref), { fieldMask: ['status', '_isDeleted'] });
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

export async function batchDetail(session: Session, id: string, status: 'completed' | 'approved' = 'completed') {
  if (status === 'approved') {
    if (session.canViewUnfinished !== true) {
      throw new ExplorerError(403, 'Bạn không có quyền xem mẻ đã duyệt (chưa hoàn thành).', 'SCOPE_FORBIDDEN');
    }
    const [doc] = await session.db.getAll(requests(session).doc(id), { fieldMask: BATCH_FIELDS });
    const data = object(doc.data());
    if (!doc.exists || !eligible(data, status)) throw new ExplorerError(404, 'Mẻ không còn trong phạm vi chưa hoàn thành.');
    return { batch: batchItem(id, data), samples: [], publications: [], historyOwners: [], results: [], qc: [], warnings: [] };
  }
  const { context, items } = await session.db.runTransaction(async tx => {
    const context = await readContext(session, tx, id, 'detail');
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

function historyOptions(req: VercelRequest, id: string) {
  const ownerId = param(req, 'owner') || id;
  if (!validId(ownerId)) throw new ExplorerError(400, 'Nguồn lịch sử không hợp lệ.');
  return { ownerId, limit: pageLimit(req, 20) };
}

export async function history(req: VercelRequest, session: Session, id: string) {
  const { ownerId, limit } = historyOptions(req, id);
  const binding = cursorBinding(session.uid, session.namespace, ['history-v3', id, ownerId, limit]);
  const position = cursorPosition(req, session, binding);
  if (position && ((position['stream'] !== 'version' && position['stream'] !== 'legacy') ||
      (position['id'] !== null && !validId(string(position['id']))) ||
      (position['stream'] === 'version' && (typeof position['version'] !== 'number' ||
        !Number.isFinite(position['version']) || !validId(string(position['id'])))))) {
    throw new ExplorerError(400, 'Trang lịch sử không hợp lệ.');
  }
  const { context, page, nextCursor, hasMore, partial } = await session.db.runTransaction(async tx => {
    const context = await readContext(session, tx, id, 'scope');
    const owner = context.owners.find(candidate => candidate.doc.id === ownerId && candidate.allowed.size > 0);
    if (!owner) throw new ExplorerError(404, 'Lịch sử không còn khả dụng.');
    const collection = owner.doc.ref.collection('history');
    const page: ExplorerPublication[] = [];
    const append = (doc: DocumentSnapshot) => {
      const data = object(doc.data());
      if (!isReleasedHistory(data['status'])) return;
      const series = string(data['reportId']);
      const item = publication(ownerId, validId(series) ? series : null, doc.id, data, owner.allowed);
      if (item) page.push(item);
      else context.warnings.push(SCOPE_WARNING);
    };
    // Firestore orderBy(version) omits documents with no version. Scan them
    // separately by ascending document ID after the normal version-ordered stream.
    let remaining = HISTORY_READ_BUDGET - context.watched.length * 2;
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
      const scanSize = Math.min(remaining, Math.max(8, limit - page.length));
      const docs = (await tx.get(query.select(...PUBLICATION_FIELDS).limit(scanSize))).docs;
      remaining -= countQuery(session, docs.length);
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

function publicationOptions(req: VercelRequest, id: string) {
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
  return { ownerId, currentSeries, currentVersion, currentMode, historyId };
}

/** Resolve one historical publication independently of history pagination. */
export async function historicalPublication(req: VercelRequest, session: Session, id: string) {
  const { ownerId, currentSeries, currentVersion, currentMode, historyId } = publicationOptions(req, id);
  const { context, item, values, snapshot } = await session.db.runTransaction(async tx => {
    const context = await readContext(session, tx, id, currentMode ? 'current' : 'scope');
    const owner = context.owners.find(candidate => candidate.doc.id === ownerId && candidate.allowed.size > 0);
    if (!owner) throw new ExplorerError(404, 'Phiên bản không còn khả dụng.');
    const current = currentMode ? currentPublications(context).find(candidate => candidate.ownerRequestId === ownerId &&
      candidate.seriesId === currentSeries && candidate.version === currentVersion) : undefined;
    if (currentMode && !current) throw new ExplorerError(409, 'Phiếu hiện tại đã thay đổi. Hãy tải lại mẻ.');
    if (session.usage) session.usage.documents++;
    const fields = session.showPublishedValues ? [...PUBLICATION_FIELDS, 'publishedValues', 'gasRequestId', 'pdfId'] : PUBLICATION_FIELDS;
    const [doc] = await tx.getAll(owner.doc.ref.collection('history').doc(historyId), { fieldMask: fields });
    const data = object(doc.data());
    if (!doc.exists || !isReleasedHistory(data['status'])) {
      if (current) throw new ExplorerError(422, 'Chưa tìm thấy lịch sử khớp với phiếu hiện tại. Vui lòng đối chiếu PDF.');
      throw new ExplorerError(404, 'Phiên bản không còn khả dụng.');
    }
    const series = string(data['reportId']);
    const item = publication(ownerId, validId(series) ? series : null, doc.id, data, owner.allowed);
    if (current && (!item || item.archived || !samePublication(current, item))) {
      throw new ExplorerError(422, 'Lịch sử chưa khớp với phiếu hiện tại. Vui lòng đối chiếu PDF.');
    }
    if (!item) throw new ExplorerError(404, 'Phiên bản không còn khả dụng.');
    context.watched.push(doc);
    const stored = string(data['publishedValues']);
    const pdfId = string(data['pdfId']);
    const verified = session.showPublishedValues && !!stored && item.version !== null && !!item.seriesId &&
      doc.id === `v${item.version}_${item.seriesId}` && !!string(data['gasRequestId']) && !!pdfId &&
      item.pdfUrl === `https://drive.google.com/file/d/${pdfId}/view`;
    return { context, item, values: verified ? readPublishedValues(stored, item.samples) : null, snapshot: !!stored };
  }, { readOnly: true });
  await revalidate(session, context);
  if (!values) context.warnings.push(snapshotWarning(session, item, snapshot));
  if (values && !values.qc.length) context.warnings.push({ code: 'QC_UNVERIFIED', message: 'Chưa thể hiển thị số liệu QC của phiên bản này.' });
  return {
    publication: values ? { ...item, sourceKind: 'published-values' as const } : item,
    results: values?.results ?? [], qc: values?.qc ?? [], warnings: distinctWarnings(context.warnings),
  };
}

function snapshotWarning(session: Session, item: ExplorerPublication, snapshot: boolean): Warning {
  if (!item.pdfUrl) return { code: SNAPSHOT_WARNING.code, message: 'Phiên bản này chưa có số liệu đã xác minh hoặc liên kết PDF hợp lệ.' };
  if (session.showPublishedValues && snapshot) return { ...SNAPSHOT_WARNING, message: 'Số liệu đã lưu chưa khớp với phiên bản hoặc mẫu phiếu này. Hãy mở PDF đã phát hành.' };
  if (session.showPublishedValues) return { ...SNAPSHOT_WARNING, message: 'Phiên bản này chưa có bản số liệu đã lưu để hiển thị. Hãy mở PDF đã phát hành.' };
  return SNAPSHOT_WARNING;
}

export interface ExplorerCatalogSop {
  id: string;
  name: string;
}

export async function listCatalog(session: Session): Promise<{ sops: ExplorerCatalogSop[] }> {
  const snapshot = await session.db
    .collection(`artifacts/${session.namespace}/sops`)
    .select('name', '_isDeleted')
    .limit(200)
    .get();
  countQuery(session, snapshot.size);
  const sops: ExplorerCatalogSop[] = [];
  for (const doc of snapshot.docs) {
    const data = object(doc.data());
    if (data['_isDeleted'] === true) continue;
    sops.push({ id: doc.id, name: string(data['name']) || doc.id });
  }
  sops.sort((a, b) => a.id.localeCompare(b.id, 'vi'));
  return { sops };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const startedAt = performance.now();
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Vary', 'Authorization');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'API chỉ hỗ trợ GET.' });
    return;
  }
  const usage: ReadUsage = { queries: 0, emptyQueries: 0, returned: 0, documents: 0, permission: 0, revalidation: 0 };
  let operation = 'invalid';
  let status = 200;
  try {
    const secret = process.env['LIMS_RESULT_EXPLORER_CURSOR_SECRET'] || '';
    if (process.env['LIMS_RESULT_EXPLORER_ENABLED'] !== 'true' || secret.length < 32) {
      throw new ExplorerError(503, 'Tra cứu kết quả chưa được bật cho môi trường này.');
    }
    const op = param(req, 'op', 24);
    if (op !== 'batches' && op !== 'batch' && op !== 'history' && op !== 'publication' && op !== 'sample-publications' && op !== 'catalog') {
      throw new ExplorerError(400, 'Thao tác tra cứu không hợp lệ.');
    }
    operation = op;
    const id = op === 'batches' || op === 'sample-publications' || op === 'catalog' ? '' : param(req, 'requestId');
    if (op === 'batches') batchFilters(req);
    else if (op === 'sample-publications') samplePublicationFilters(req);
    else if (op !== 'catalog' && !validId(id)) throw new ExplorerError(400, 'Mã mẻ không hợp lệ.');
    const statusFilter = op === 'batch' ? batchScope(req) : 'completed';
    if (op === 'history') historyOptions(req, id);
    if (op === 'publication') publicationOptions(req, id);
    if (op === 'batches' || op === 'history' || op === 'sample-publications') param(req, 'cursor', MAX_CURSOR_LENGTH);
    const session = await authorize(req, secret, usage);
    if (op === 'catalog') { res.status(200).json(await listCatalog(session)); return; }
    if (op === 'batches') { res.status(200).json(await listBatches(req, session)); return; }
    if (op === 'sample-publications') { res.status(200).json(await listSamplePublications(req, session)); return; }
    if (op === 'batch') { res.status(200).json(await batchDetail(session, id, statusFilter)); return; }
    res.status(200).json(op === 'history' ? await history(req, session, id) : await historicalPublication(req, session, id));
  } catch (error) {
    if (sendFirestoreQuotaError(res, error)) { status = 429; return; }
    status = error instanceof ExplorerError ? error.status : 503;
    res.status(status).json({
      error: error instanceof ExplorerError ? error.message : 'Không thể tra cứu lúc này. Vui lòng thử lại.',
      ...(error instanceof ExplorerError && error.code ? { code: error.code } : {}),
    });
  } finally {
    if (process.env['LIMS_RESULT_EXPLORER_USAGE_LOG'] === 'true' && (status >= 500 || Math.random() < 0.1)) {
      console.info('result-explorer-usage', { operation, status, durationMs: Math.round(performance.now() - startedAt), ...usage });
    }
  }
}
