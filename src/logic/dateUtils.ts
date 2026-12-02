import type { DateString } from '../types/domain';

const MS_PER_DAY = 86_400_000;

export interface ParsedDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

export function parseDate(dateStr: DateString): ParsedDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid DateString format: "${dateStr}" (expected YYYY-MM-DD)`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new Error(`Invalid calendar date: "${dateStr}"`);
  }
  return { year, month, day };
}

export function formatDate(year: number, month: number, day: number): DateString {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toDateString(date: Date): DateString {
  return formatDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function toUtcMs(dateStr: DateString): number {
  const { year, month, day } = parseDate(dateStr);
  return Date.UTC(year, month - 1, day);
}

export function fromUtcMs(ms: number): DateString {
  const d = new Date(ms);
  return formatDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addDays(dateStr: DateString, days: number): DateString {
  return fromUtcMs(toUtcMs(dateStr) + days * MS_PER_DAY);
}

/** Returns (to - from) in whole days. Positive if to > from. */
export function diffDays(from: DateString, to: DateString): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
}

/**
 * Adds whole months to `anchorDate`, clamping day-of-month to the target month's last day.
 * Example: 2026-01-31 + 1 month -> 2026-02-28; 2026-01-31 + 2 months -> 2026-03-31.
 */
export function addMonthsClamped(anchorDate: DateString, months: number): DateString {
  const { year, month, day } = parseDate(anchorDate);
  const totalMonths = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12 + 1;
  const targetDay = Math.min(day, daysInMonth(targetYear, targetMonth));
  return formatDate(targetYear, targetMonth, targetDay);
}

export function compareDate(a: DateString, b: DateString): -1 | 0 | 1 {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function minDate(a: DateString, b: DateString): DateString {
  return a <= b ? a : b;
}

export function maxDate(a: DateString, b: DateString): DateString {
  return a >= b ? a : b;
}

export function getMonthRange(year: number, month: number): {
  start: DateString;
  end: DateString;
} {
  return {
    start: formatDate(year, month, 1),
    end: formatDate(year, month, daysInMonth(year, month)),
  };
}

export function uniqueSortedDates(dates: readonly DateString[]): DateString[] {
  return Array.from(new Set(dates)).sort(compareDate);
}
