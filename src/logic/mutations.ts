import type {
  DateString,
  MissedMode,
  PeriodUnit,
  ScheduleSegment,
  ShiftMode,
  Task,
} from '../types/domain';
import { addDays, minDate, uniqueSortedDates } from './dateUtils';
import { clampCount, clampPeriodLength, isSingleTask } from './frequency';
import { isDateScheduled } from './scheduler';

export interface CreateTaskInput {
  id: string;
  name: string;
  genreId: string;
  count: number;
  periodLength: number;
  periodUnit: PeriodUnit;
  startDate: DateString;
  shiftMode: ShiftMode;
  missedMode: MissedMode;
  notifyEnabled?: boolean;
  notifyTime?: string | null;
}

export function createTask(input: CreateTaskInput): Task {
  const periodLength = clampPeriodLength(input.periodLength);
  const count = clampCount(input.count, periodLength, input.periodUnit);

  return {
    id: input.id,
    name: input.name,
    genreId: input.genreId,
    kind: 'recurring',
    count,
    periodLength,
    periodUnit: input.periodUnit,
    schedules: [
      {
        anchorDate: input.startDate,
        activeFrom: input.startDate,
        activeUntil: null,
        count,
        periodLength,
        periodUnit: input.periodUnit,
      },
    ],
    endDate: null,
    skipDates: [],
    moves: [],
    doneDates: [],
    shiftMode: input.shiftMode,
    missedMode: input.missedMode,
    notifyEnabled: input.notifyEnabled ?? true,
    notifyTime: input.notifyTime ?? null,
  };
}

export interface CreateSingleTaskInput {
  id: string;
  name: string;
  genreId: string;
  date: DateString;
  missedMode: MissedMode;
  notifyEnabled?: boolean;
  notifyTime?: string | null;
}

/** Creates a one-time (non-recurring) scheduled event on a specific date. */
export function createSingleTask(input: CreateSingleTaskInput): Task {
  return {
    id: input.id,
    name: input.name,
    genreId: input.genreId,
    kind: 'single',
    count: 1,
    periodLength: 1,
    periodUnit: 'day',
    schedules: [
      {
        anchorDate: input.date,
        activeFrom: input.date,
        activeUntil: input.date,
        count: 1,
        periodLength: 1,
        periodUnit: 'day',
      },
    ],
    endDate: null,
    skipDates: [],
    moves: [],
    doneDates: [],
    shiftMode: 'once',
    missedMode: input.missedMode,
    notifyEnabled: input.notifyEnabled ?? true,
    notifyTime: input.notifyTime ?? null,
  };
}

/** Updates the scheduled date of a single (one-time) task directly. */
export function updateSingleTaskDate(task: Task, nextDate: DateString): Task {
  return {
    ...task,
    kind: 'single',
    schedules: [
      {
        anchorDate: nextDate,
        activeFrom: nextDate,
        activeUntil: nextDate,
        count: 1,
        periodLength: 1,
        periodUnit: 'day',
      },
    ],
    endDate: null,
    skipDates: [],
    moves: [],
  };
}

/**
 * Truncates existing segments strictly before `cutoverDate` (preserving their frequency snapshots)
 * and appends a new open-ended segment starting at `newAnchorDate`.
 */
function appendShiftedSegment(
  task: Task,
  cutoverDate: DateString,
  newAnchorDate: DateString,
  nextFreq?: { count: number; periodLength: number; periodUnit: PeriodUnit },
): ScheduleSegment[] {
  const oldActiveUntil = addDays(cutoverDate, -1);
  const preserved: ScheduleSegment[] = [];

  for (const seg of task.schedules) {
    if (seg.activeFrom >= cutoverDate) {
      // Completely superseded by the new segment
      continue;
    }

    const segCount = seg.count ?? task.count;
    const segLength = seg.periodLength ?? task.periodLength;
    const segUnit = seg.periodUnit ?? task.periodUnit;

    if (seg.activeUntil == null || seg.activeUntil >= cutoverDate) {
      preserved.push({
        ...seg,
        activeUntil: oldActiveUntil,
        count: segCount,
        periodLength: segLength,
        periodUnit: segUnit,
      });
    } else {
      preserved.push({
        ...seg,
        count: segCount,
        periodLength: segLength,
        periodUnit: segUnit,
      });
    }
  }

  const count = nextFreq?.count ?? task.count;
  const periodLength = nextFreq?.periodLength ?? task.periodLength;
  const periodUnit = nextFreq?.periodUnit ?? task.periodUnit;

  preserved.push({
    anchorDate: newAnchorDate,
    activeFrom: newAnchorDate,
    activeUntil: null,
    count,
    periodLength,
    periodUnit,
  });

  return preserved;
}

/** F5-1: 「この日だけ削除」 */
export function deleteOccurrenceOnce(task: Task, date: DateString): Task {
  const existingMove = task.moves.find((m) => m.to === date);
  if (existingMove) {
    return {
      ...task,
      moves: task.moves.filter((m) => m !== existingMove),
      skipDates: uniqueSortedDates([...task.skipDates, existingMove.from]),
    };
  }

  return {
    ...task,
    skipDates: uniqueSortedDates([...task.skipDates, date]),
  };
}

/** F5-2: 「この日以降を削除」 (inclusive of `fromDate` and all future dates) */
export function deleteFromDateOnward(task: Task, fromDate: DateString): Task {
  const nextEndDate =
    task.endDate != null && task.endDate < fromDate ? task.endDate : fromDate;

  return {
    ...task,
    endDate: nextEndDate,
  };
}

export type MoveValidationError =
  | 'same_date'
  | 'not_scheduled'
  | 'duplicate_date'
  | 'after_end_date';

export type MoveValidationResult =
  | { ok: true }
  | { ok: false; reason: MoveValidationError };

/** Validates whether a single-occurrence move (「この回だけ移動」) is allowed. */
export function canMoveOccurrenceOnce(
  task: Task,
  fromDate: DateString,
  toDate: DateString,
): MoveValidationResult {
  if (fromDate === toDate) {
    return { ok: false, reason: 'same_date' };
  }
  if (task.endDate != null && toDate >= task.endDate) {
    return { ok: false, reason: 'after_end_date' };
  }
  if (!isDateScheduled(task, fromDate)) {
    return { ok: false, reason: 'not_scheduled' };
  }
  if (isDateScheduled(task, toDate)) {
    return { ok: false, reason: 'duplicate_date' };
  }
  return { ok: true };
}

/** F4-1: 「この回だけ移動」 (throws if validation fails; UI should pre-check with canMoveOccurrenceOnce) */
export function moveOccurrenceOnce(
  task: Task,
  fromDate: DateString,
  toDate: DateString,
): Task {
  const check = canMoveOccurrenceOnce(task, fromDate, toDate);
  if (!check.ok) {
    throw new Error(`Cannot move occurrence from ${fromDate} to ${toDate}: ${check.reason}`);
  }

  if (isSingleTask(task)) {
    return updateSingleTaskDate(task, toDate);
  }

  const existingMove = task.moves.find((m) => m.to === fromDate);
  let nextMoves = task.moves;

  if (existingMove) {
    if (toDate === existingMove.from) {
      // Moving back to its original base date cancels the move
      nextMoves = task.moves.filter((m) => m !== existingMove);
    } else {
      nextMoves = task.moves.map((m) =>
        m === existingMove ? { from: existingMove.from, to: toDate } : m,
      );
    }
  } else {
    nextMoves = [...task.moves, { from: fromDate, to: toDate }];
  }

  // Ensure destination date isn't suppressed by a stale skipDate
  const nextSkipDates = task.skipDates.filter((d) => d !== toDate);

  return {
    ...task,
    moves: nextMoves,
    skipDates: nextSkipDates,
  };
}

/** Validates whether shifting from `fromDate` to `toDate` (「次回以降もずらす」) is allowed. */
export function canMoveOccurrenceAndShift(
  task: Task,
  fromDate: DateString,
  toDate: DateString,
): MoveValidationResult {
  if (fromDate === toDate) {
    return { ok: false, reason: 'same_date' };
  }
  if (task.endDate != null && toDate >= task.endDate) {
    return { ok: false, reason: 'after_end_date' };
  }
  if (!isDateScheduled(task, fromDate)) {
    return { ok: false, reason: 'not_scheduled' };
  }
  if (toDate < fromDate && isDateScheduled(task, toDate)) {
    return { ok: false, reason: 'duplicate_date' };
  }
  return { ok: true };
}

function pruneOverridesForCutover(
  task: Task,
  cutoverDate: DateString,
): { moves: Task['moves']; skipDates: DateString[] } {
  const ghostSkipDates: DateString[] = [];
  const keptMoves: Task['moves'] = [];

  for (const m of task.moves) {
    if (m.from < cutoverDate && m.to < cutoverDate) {
      keptMoves.push(m);
    } else if (m.from < cutoverDate && m.to >= cutoverDate) {
      // Moved out of the past into the superseded future: keep m.from skipped so it doesn't ghost-reappear
      ghostSkipDates.push(m.from);
    }
  }

  const keptSkipDates = task.skipDates.filter((d) => d < cutoverDate);
  return {
    moves: keptMoves,
    skipDates: uniqueSortedDates([...keptSkipDates, ...ghostSkipDates]),
  };
}

/**
 * F4-2: 「次回以降もずらす」
 * Preserves past schedule segments and records before cutover, then restarts the cycle from `toDate`.
 */
export function moveOccurrenceAndShift(
  task: Task,
  fromDate: DateString,
  toDate: DateString,
): Task {
  const check = canMoveOccurrenceAndShift(task, fromDate, toDate);
  if (!check.ok) {
    throw new Error(
      `Cannot shift occurrence from ${fromDate} to ${toDate}: ${check.reason}`,
    );
  }

  const cutoverDate = minDate(fromDate, toDate);
  const { moves: nextMoves, skipDates: nextSkipDates } = pruneOverridesForCutover(
    task,
    cutoverDate,
  );
  const nextSchedules = appendShiftedSegment(task, cutoverDate, toDate);

  return {
    ...task,
    schedules: nextSchedules,
    moves: nextMoves,
    skipDates: nextSkipDates,
  };
}

/**
 * Determines how completing `task` on `completionDate` should handle schedule shifting:
 * - Overdue carry-over completion: ALWAYS 'ask' (regardless of task.shiftMode)
 * - Scheduled on-time completion: 'once' (no shift needed)
 * - Unplanned / early completion: follows task.shiftMode ('once' | 'shift' | 'ask')
 */
export function getCompletionShiftDecision(
  task: Task,
  completionDate: DateString,
  isOverdue: boolean,
): ShiftMode {
  if (isSingleTask(task)) {
    return 'once';
  }
  if (isOverdue) {
    return 'ask';
  }
  if (isDateScheduled(task, completionDate)) {
    return 'once';
  }
  return task.shiftMode;
}

/**
 * F3 / F6: Records completion on `completionDate`.
 * - mode === 'once': keeps existing schedule pace intact.
 * - mode === 'shift': preserves history before `completionDate` and restarts cycle from `completionDate`.
 */
export function completeTaskOnDate(
  task: Task,
  completionDate: DateString,
  mode: 'once' | 'shift',
): Task {
  const nextDoneDates = uniqueSortedDates([...task.doneDates, completionDate]);

  if (mode === 'once' || isSingleTask(task)) {
    return {
      ...task,
      doneDates: nextDoneDates,
    };
  }

  const nextSchedules = appendShiftedSegment(task, completionDate, completionDate);
  const { moves: nextMoves, skipDates: nextSkipDates } = pruneOverridesForCutover(
    task,
    completionDate,
  );

  return {
    ...task,
    schedules: nextSchedules,
    doneDates: nextDoneDates,
    moves: nextMoves,
    skipDates: nextSkipDates,
  };
}

/** Undoes a completion record on `completionDate`. */
export function uncompleteTaskOnDate(task: Task, completionDate: DateString): Task {
  return {
    ...task,
    doneDates: task.doneDates.filter((d) => d !== completionDate),
  };
}

/**
 * Updates a task's frequency starting from `effectiveFrom` while keeping past schedule history intact.
 */
export function updateTaskFrequency(
  task: Task,
  effectiveFrom: DateString,
  next: { count: number; periodLength: number; periodUnit: PeriodUnit },
): Task {
  const periodLength = clampPeriodLength(next.periodLength);
  const count = clampCount(next.count, periodLength, next.periodUnit);

  const nextSchedules = appendShiftedSegment(task, effectiveFrom, effectiveFrom, {
    count,
    periodLength,
    periodUnit: next.periodUnit,
  });
  const { moves: nextMoves, skipDates: nextSkipDates } = pruneOverridesForCutover(
    task,
    effectiveFrom,
  );

  return {
    ...task,
    count,
    periodLength,
    periodUnit: next.periodUnit,
    schedules: nextSchedules,
    moves: nextMoves,
    skipDates: nextSkipDates,
  };
}
