import { getBackupPacificDayWindow } from './backup-read-budget.js';
import type { VercelResponse } from './vercel-types.js';

export const FIRESTORE_QUOTA_CODE = 'FIRESTORE_QUOTA_EXHAUSTED';

const RESET_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  day: '2-digit',
  month: '2-digit',
  hourCycle: 'h23',
});

/** gRPC status 8, as raised by the Admin SDK once the project runs out of quota. */
export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return code === 8 || code === 'resource-exhausted'
    || (typeof message === 'string' && /RESOURCE_EXHAUSTED/.test(message));
}

export function firestoreQuotaMessage(now = new Date()): string {
  const parts = Object.fromEntries(
    RESET_FORMATTER.formatToParts(getBackupPacificDayWindow(now).nextResetAt).map(part => [part.type, part.value]),
  );
  return 'Firestore đã hết hạn mức sử dụng nên máy chủ chưa đọc được dữ liệu. '
    + `Hạn mức ngày được đặt lại lúc ${parts['hour']}:${parts['minute']} ngày ${parts['day']}/${parts['month']}.`;
}

/**
 * Answers a quota failure as a quota failure. Reporting it as an expired
 * session or a lost Drive connection sends people to fix something that works.
 * Returns false, leaving the response untouched, for every other error.
 */
export function sendFirestoreQuotaError(res: VercelResponse, error: unknown, now = new Date()): boolean {
  if (!isFirestoreQuotaError(error)) return false;
  const resetAt = getBackupPacificDayWindow(now).nextResetAt;
  res.setHeader('Retry-After', String(Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000))));
  res.status(429).json({ error: firestoreQuotaMessage(now), code: FIRESTORE_QUOTA_CODE, resetAt: resetAt.toISOString() });
  return true;
}
