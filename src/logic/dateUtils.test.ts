import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonthsClamped,
  daysInMonth,
  diffDays,
  getMonthRange,
  parseDate,
} from './dateUtils';
import {
  clampCount,
  clampPeriodLength,
  formatFrequencyLabel,
  getMaxCountForPeriod,
} from './frequency';

describe('dateUtils', () => {
  it('handles leap years accurately', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(1900, 2)).toBe(28);
  });

  it('adds and diffs days without timezone drift', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(diffDays('2026-01-31', '2026-02-28')).toBe(28);
    expect(diffDays('2026-02-28', '2026-03-31')).toBe(31);
  });

  it('clamps month-end dates and restores original anchor day in later months', () => {
    // Non-leap year
    expect(addMonthsClamped('2026-01-31', 0)).toBe('2026-01-31');
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-01-31', 2)).toBe('2026-03-31');
    expect(addMonthsClamped('2026-01-31', 3)).toBe('2026-04-30');
    expect(addMonthsClamped('2026-01-31', 4)).toBe('2026-05-31');

    // Leap year
    expect(addMonthsClamped('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonthsClamped('2024-01-31', 2)).toBe('2024-03-31');
  });

  it('rejects invalid date strings', () => {
    expect(() => parseDate('2026-02-29')).toThrow();
    expect(() => parseDate('2026-13-01')).toThrow();
    expect(() => parseDate('invalid')).toThrow();
  });

  it('returns month range', () => {
    expect(getMonthRange(2024, 2)).toEqual({
      start: '2024-02-01',
      end: '2024-02-29',
    });
  });
});

describe('frequency constraints', () => {
  it('enforces max 1 occurrence per day upper limits', () => {
    expect(getMaxCountForPeriod(3, 'day')).toBe(3);
    expect(getMaxCountForPeriod(2, 'week')).toBe(14);
    expect(getMaxCountForPeriod(1, 'month')).toBe(28);
    expect(getMaxCountForPeriod(2, 'month')).toBe(56);
  });

  it('clamps out-of-range counts and period lengths', () => {
    expect(clampPeriodLength(0)).toBe(1);
    expect(clampPeriodLength(-5)).toBe(1);
    expect(clampCount(0, 5, 'day')).toBe(1);
    expect(clampCount(10, 5, 'day')).toBe(5);
    expect(clampCount(99, 1, 'week')).toBe(7);
    expect(clampCount(31, 1, 'month')).toBe(28);
  });

  it('formats Japanese frequency labels', () => {
    expect(formatFrequencyLabel(1, 3, 'day')).toBe('3日に1回');
    expect(formatFrequencyLabel(2, 1, 'week')).toBe('1週間に2回');
    expect(formatFrequencyLabel(1, 1, 'month')).toBe('1か月に1回');
  });
});
