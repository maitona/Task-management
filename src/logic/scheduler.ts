import type {
  CalendarOccurrence,
  DateString,
  PeriodUnit,
  ScheduleSegment,
  Task,
} from '../types/domain';
import {
  addDays,
  addMonthsClamped,
  compareDate,
  diffDays,
  maxDate,
  minDate,
  parseDate,
  uniqueSortedDates,
} from './dateUtils';
import { clampCount, clampPeriodLength, isSingleTask } from './frequency';

export interface ScheduledDateEntry {
  date: DateString;
  isMoved: boolean;
  originalDate: DateString;
}

interface FrequencyDefaults {
  count: number;
  periodLength: number;
  periodUnit: PeriodUnit;
}

/**
 * Generates base scheduled dates for a single ScheduleSegment within [rangeStart, rangeEnd],
 * respecting segment.activeFrom, segment.activeUntil (inclusive), and task endDate (exclusive).
 */
export function generateSegmentDates(
  segment: ScheduleSegment,
  defaults: FrequencyDefaults,
  rangeStart: DateString,
  rangeEnd: DateString,
  endDate: DateString | null,
): DateString[] {
  if (rangeStart > rangeEnd) {
    return [];
  }

  const effectiveStart = maxDate(rangeStart, segment.activeFrom);
  let effectiveEnd = rangeEnd;
  if (segment.activeUntil != null) {
    effectiveEnd = minDate(effectiveEnd, segment.activeUntil);
  }
  if (endDate != null) {
    effectiveEnd = minDate(effectiveEnd, addDays(endDate, -1));
  }

  if (effectiveStart > effectiveEnd) {
    return [];
  }

  const unit = segment.periodUnit ?? defaults.periodUnit;
  const periodLength = clampPeriodLength(segment.periodLength ?? defaults.periodLength);
  const count = clampCount(segment.count ?? defaults.count, periodLength, unit);
  const results: DateString[] = [];

  if (unit === 'day' || unit === 'week') {
    const periodDays = unit === 'day' ? periodLength : periodLength * 7;
    let k = 0;
    if (segment.anchorDate < effectiveStart) {
      const elapsedDays = diffDays(segment.anchorDate, effectiveStart);
      k = Math.max(0, Math.floor(elapsedDays / periodDays) - 1);
    }

    for (; ; k++) {
      const periodStart = addDays(segment.anchorDate, k * periodDays);
      if (periodStart > effectiveEnd) {
        break;
      }
      for (let i = 0; i < count; i++) {
        const offset = Math.round((i * periodDays) / count);
        const date = addDays(periodStart, offset);
        if (date > effectiveEnd) {
          break;
        }
        if (date >= effectiveStart) {
          results.push(date);
        }
      }
    }
    return results;
  }

  // periodUnit === 'month'
  let k = 0;
  if (segment.anchorDate < effectiveStart) {
    const anchor = parseDate(segment.anchorDate);
    const start = parseDate(effectiveStart);
    const monthsElapsed = (start.year - anchor.year) * 12 + (start.month - anchor.month);
    k = Math.max(0, Math.floor(monthsElapsed / periodLength) - 1);
  }

  for (; ; k++) {
    const periodStart = addMonthsClamped(segment.anchorDate, k * periodLength);
    if (periodStart > effectiveEnd) {
      break;
    }
    const nextPeriodStart = addMonthsClamped(segment.anchorDate, (k + 1) * periodLength);
    const periodDays = diffDays(periodStart, nextPeriodStart);

    for (let i = 0; i < count; i++) {
      const offset = Math.round((i * periodDays) / count);
      const date = addDays(periodStart, offset);
      if (date > effectiveEnd) {
        break;
      }
      if (date >= effectiveStart) {
        results.push(date);
      }
    }
  }

  return results;
}

/**
 * Generates raw base scheduled dates across all ScheduleSegments (before skipDates & moves).
 */
export function getBaseScheduledDates(
  task: Task,
  rangeStart: DateString,
  rangeEnd: DateString,
): DateString[] {
  if (rangeStart > rangeEnd || task.schedules.length === 0) {
    return [];
  }

  if (isSingleTask(task)) {
    const targetDate = task.schedules[0].anchorDate;
    if (task.endDate != null && targetDate >= task.endDate) {
      return [];
    }
    return targetDate >= rangeStart && targetDate <= rangeEnd ? [targetDate] : [];
  }

  const defaults: FrequencyDefaults = {
    count: task.count,
    periodLength: task.periodLength,
    periodUnit: task.periodUnit,
  };

  const allDates: DateString[] = [];
  for (const segment of task.schedules) {
    const segDates = generateSegmentDates(
      segment,
      defaults,
      rangeStart,
      rangeEnd,
      task.endDate,
    );
    for (const d of segDates) {
      allDates.push(d);
    }
  }
  return uniqueSortedDates(allDates);
}

/**
 * Computes effective scheduled date entries for a task within [rangeStart, rangeEnd],
 * applying schedule segments, endDate, skipDates, and single-occurrence moves.
 */
export function getScheduledDateEntries(
  task: Task,
  rangeStart: DateString,
  rangeEnd: DateString,
): ScheduledDateEntry[] {
  if (rangeStart > rangeEnd || task.schedules.length === 0) {
    return [];
  }

  // Expand base lookup range if any move targets a date inside [rangeStart, rangeEnd]
  let expandedStart = rangeStart;
  let expandedEnd = rangeEnd;
  for (const move of task.moves) {
    if (move.to >= rangeStart && move.to <= rangeEnd) {
      expandedStart = minDate(expandedStart, move.from);
      expandedEnd = maxDate(expandedEnd, move.from);
    }
  }

  const baseDates = getBaseScheduledDates(task, expandedStart, expandedEnd);
  const skipSet = new Set(task.skipDates);
  const moveByFrom = new Map<DateString, DateString>();
  for (const move of task.moves) {
    moveByFrom.set(move.from, move.to);
  }

  const entryByDate = new Map<DateString, ScheduledDateEntry>();

  for (const baseDate of baseDates) {
    if (skipSet.has(baseDate)) {
      continue;
    }

    const movedTo = moveByFrom.get(baseDate);
    if (movedTo !== undefined) {
      if (task.endDate != null && movedTo >= task.endDate) {
        continue;
      }
      if (skipSet.has(movedTo)) {
        continue;
      }
      if (movedTo >= rangeStart && movedTo <= rangeEnd) {
        if (!entryByDate.has(movedTo)) {
          entryByDate.set(movedTo, {
            date: movedTo,
            isMoved: true,
            originalDate: baseDate,
          });
        }
      }
    } else if (baseDate >= rangeStart && baseDate <= rangeEnd) {
      entryByDate.set(baseDate, {
        date: baseDate,
        isMoved: false,
        originalDate: baseDate,
      });
    }
  }

  return Array.from(entryByDate.values()).sort((a, b) => compareDate(a.date, b.date));
}

/**
 * Returns sorted effective scheduled dates for a task within [rangeStart, rangeEnd].
 */
export function getScheduledDates(
  task: Task,
  rangeStart: DateString,
  rangeEnd: DateString,
): DateString[] {
  return getScheduledDateEntries(task, rangeStart, rangeEnd).map((e) => e.date);
}

/** Returns true if `date` is an effective scheduled date for `task`. */
export function isDateScheduled(task: Task, date: DateString): boolean {
  return getScheduledDates(task, date, date).includes(date);
}

/** Returns the earliest start date across all schedule segments (or null if none). */
export function getTaskStartDate(task: Task): DateString | null {
  if (task.schedules.length === 0) {
    return null;
  }
  let earliest = task.schedules[0].activeFrom;
  for (const seg of task.schedules) {
    if (seg.activeFrom < earliest) {
      earliest = seg.activeFrom;
    }
  }
  return earliest;
}

/**
 * Returns all calendar display occurrences for a task in [rangeStart, rangeEnd],
 * including scheduled/missed/done occurrences and unplanned/late completions.
 */
export function getCalendarOccurrences(
  task: Task,
  rangeStart: DateString,
  rangeEnd: DateString,
  today: DateString,
): CalendarOccurrence[] {
  if (rangeStart > rangeEnd) {
    return [];
  }

  const entries = getScheduledDateEntries(task, rangeStart, rangeEnd);
  const doneSet = new Set(task.doneDates);
  const scheduledSet = new Set<DateString>();
  const occurrences: CalendarOccurrence[] = [];

  for (const entry of entries) {
    scheduledSet.add(entry.date);
    const isDone = doneSet.has(entry.date);
    const status = isDone
      ? 'done'
      : entry.date < today
        ? 'missed'
        : 'scheduled';

    occurrences.push({
      taskId: task.id,
      date: entry.date,
      status,
      isMoved: entry.isMoved,
      originalDate: entry.originalDate,
      isUnplannedDone: false,
    });
  }

  // Also include completed dates that were not scheduled (unplanned / late carry completion)
  for (const doneDate of task.doneDates) {
    if (doneDate >= rangeStart && doneDate <= rangeEnd && !scheduledSet.has(doneDate)) {
      occurrences.push({
        taskId: task.id,
        date: doneDate,
        status: 'done',
        isMoved: false,
        originalDate: doneDate,
        isUnplannedDone: true,
      });
    }
  }

  return occurrences.sort((a, b) => compareDate(a.date, b.date));
}
