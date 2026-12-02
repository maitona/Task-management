import type { CalendarOccurrence, DateString, Task } from '../types/domain';
import { addDays, daysInMonth, formatDate, parseDate } from './dateUtils';
import { getCalendarOccurrences } from './scheduler';

export interface CalendarCell {
  date: DateString;
  dayOfMonth: number;
  inCurrentMonth: boolean;
  weekday: number; // 0 (Sun) .. 6 (Sat)
}

export interface MonthCalendarGrid {
  year: number;
  month: number; // 1-12
  rangeStart: DateString;
  rangeEnd: DateString;
  cells: CalendarCell[];
}

/**
 * Builds a Sunday-start 7-column calendar grid (5 or 6 full weeks) for the given year & month.
 */
export function buildMonthCalendarGrid(year: number, month: number): MonthCalendarGrid {
  const firstOfMonth = formatDate(year, month, 1);
  const lastDay = daysInMonth(year, month);
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const totalSlots = Math.ceil((firstWeekday + lastDay) / 7) * 7;

  const rangeStart = addDays(firstOfMonth, -firstWeekday);
  const rangeEnd = addDays(rangeStart, totalSlots - 1);

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalSlots; i++) {
    const date = addDays(rangeStart, i);
    const parsed = parseDate(date);
    cells.push({
      date,
      dayOfMonth: parsed.day,
      inCurrentMonth: parsed.year === year && parsed.month === month,
      weekday: i % 7,
    });
  }

  return {
    year,
    month,
    rangeStart,
    rangeEnd,
    cells,
  };
}

export function stepYearMonth(
  year: number,
  month: number,
  deltaMonths: number,
): { year: number; month: number } {
  const total = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (((total % 12) + 12) % 12) + 1;
  return { year: nextYear, month: nextMonth };
}

/**
 * Genre toggle state machine:
 * - `selectedIds === null` means "すべて" (all genres active).
 * - Tapping a genre while in "すべて" focuses on ONLY that genre (single-genre view).
 * - Tapping additional genres toggles them in/out (multi-genre combination view).
 * - Removing the last genre or selecting every genre returns to `null` ("すべて").
 */
export function toggleGenreFilter(
  currentSelectedIds: readonly string[] | null,
  toggledGenreId: string,
  allGenreIds: readonly string[],
): string[] | null {
  if (allGenreIds.length === 0) {
    return null;
  }

  // From "すべて" -> focus single genre (unless there is only 1 genre total)
  if (currentSelectedIds === null) {
    if (allGenreIds.length <= 1) {
      return null;
    }
    return [toggledGenreId];
  }

  const nextSet = new Set(currentSelectedIds);
  if (nextSet.has(toggledGenreId)) {
    nextSet.delete(toggledGenreId);
  } else {
    nextSet.add(toggledGenreId);
  }

  // Empty or all selected -> return to "すべて"
  if (nextSet.size === 0 || allGenreIds.every((id) => nextSet.has(id))) {
    return null;
  }

  return Array.from(nextSet);
}

export interface DayOccurrenceItem {
  occurrence: CalendarOccurrence;
  task: Task;
}

/**
 * Groups all visible occurrences across `tasks` by DateString for the given grid range.
 */
export function groupOccurrencesByDate(
  tasks: readonly Task[],
  rangeStart: DateString,
  rangeEnd: DateString,
  today: DateString,
  selectedGenreIds: readonly string[] | null,
): Map<DateString, DayOccurrenceItem[]> {
  const filterSet = selectedGenreIds === null ? null : new Set(selectedGenreIds);
  const byDate = new Map<DateString, DayOccurrenceItem[]>();

  for (const task of tasks) {
    if (filterSet !== null && !filterSet.has(task.genreId)) {
      continue;
    }
    const occurrences = getCalendarOccurrences(task, rangeStart, rangeEnd, today);
    for (const occurrence of occurrences) {
      const list = byDate.get(occurrence.date);
      const item: DayOccurrenceItem = { occurrence, task };
      if (list) {
        list.push(item);
      } else {
        byDate.set(occurrence.date, [item]);
      }
    }
  }

  return byDate;
}
