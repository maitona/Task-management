import { describe, expect, it } from 'vitest';
import {
  buildMonthCalendarGrid,
  groupOccurrencesByDate,
  stepYearMonth,
  toggleGenreFilter,
} from './calendarGrid';
import { createTask } from './mutations';

describe('calendarGrid', () => {
  it('builds Sunday-start full-week grids for normal and leap months', () => {
    // 2026-12 starts on Tuesday (weekday 2), has 31 days -> 35 cells (Nov 29 .. Jan 2)
    const dec2026 = buildMonthCalendarGrid(2026, 12);
    expect(dec2026.cells).toHaveLength(35);
    expect(dec2026.rangeStart).toBe('2026-11-29');
    expect(dec2026.rangeEnd).toBe('2027-01-02');
    expect(dec2026.cells[0]).toMatchObject({
      date: '2026-11-29',
      inCurrentMonth: false,
      weekday: 0,
    });
    expect(dec2026.cells[2]).toMatchObject({
      date: '2026-12-01',
      inCurrentMonth: true,
      weekday: 2,
    });

    // 2024-02 (leap year) has 29 days
    const feb2024 = buildMonthCalendarGrid(2024, 2);
    expect(feb2024.cells.some((c) => c.date === '2024-02-29' && c.inCurrentMonth)).toBe(
      true,
    );
  });

  it('steps months across year boundaries cleanly', () => {
    expect(stepYearMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(stepYearMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
  });

  it('transitions cleanly between all, single-genre, and multi-genre combination filters', () => {
    const all = ['g1', 'g2', 'g3'];

    // All -> tap g1 -> single genre [g1]
    const single = toggleGenreFilter(null, 'g1', all);
    expect(single).toEqual(['g1']);

    // [g1] -> tap g2 -> multi-genre combination [g1, g2]
    const combo = toggleGenreFilter(single, 'g2', all);
    expect(combo).toEqual(['g1', 'g2']);

    // [g1, g2] -> tap g3 -> all genres selected -> snaps back to null ("すべて")
    expect(toggleGenreFilter(combo, 'g3', all)).toBeNull();

    // [g1, g2] -> tap g1 -> [g2]
    expect(toggleGenreFilter(combo, 'g1', all)).toEqual(['g2']);

    // [g2] -> tap g2 -> empty -> snaps back to null ("すべて")
    expect(toggleGenreFilter(['g2'], 'g2', all)).toBeNull();
  });

  it('groups occurrences by date respecting genre filter', () => {
    const t1 = createTask({
      id: 't1',
      name: '洗濯',
      genreId: 'g1',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-12-01',
      shiftMode: 'ask',
      missedMode: 'carry',
    });
    const t2 = createTask({
      id: 't2',
      name: '筋トレ',
      genreId: 'g2',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-12-01',
      shiftMode: 'once',
      missedMode: 'drop',
    });

    // All genres
    const allMap = groupOccurrencesByDate(
      [t1, t2],
      '2026-12-01',
      '2026-12-05',
      '2026-12-02',
      null,
    );
    expect(allMap.get('2026-12-01')?.map((i) => i.task.id)).toEqual(['t1', 't2']);
    expect(allMap.get('2026-12-01')?.[0].occurrence.status).toBe('missed');
    expect(allMap.get('2026-12-04')?.[0].occurrence.status).toBe('scheduled');

    // Single genre filter
    const g1Map = groupOccurrencesByDate(
      [t1, t2],
      '2026-12-01',
      '2026-12-05',
      '2026-12-02',
      ['g1'],
    );
    expect(g1Map.get('2026-12-01')?.map((i) => i.task.id)).toEqual(['t1']);
  });
});
