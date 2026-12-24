import { timestampToMillis } from '../../shared/utils/timestamp';

export function calendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === value;
}

// Same +07:00 business-day boundaries as api/result-explorer.ts.
export function statsDay(date: Date): string {
  return new Date(date.getTime() + 7 * 3600000).toISOString().slice(0,10);
}

export function requestDay(req: {analysisDate?: unknown; approvedAt?: unknown; timestamp?: unknown}): string | null {
  if (calendarDay(req.analysisDate)) return req.analysisDate;
  const value = req.approvedAt ?? req.timestamp;
  if (calendarDay(value)) return value;
  if (typeof value === 'string' && !calendarDay(value.slice(0,10))) return null;
  const ms = timestampToMillis(value);
  return ms == null || !Number.isFinite(new Date(ms).getTime()) ? null : statsDay(new Date(ms));
}

export function dayStart(day: string): Date {
  if (!calendarDay(day)) throw new Error('Ngày thống kê không hợp lệ');
  return new Date(day + 'T00:00:00+07:00');
}
