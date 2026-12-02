import type { DateString, Task, TodayTaskItem } from '../types/domain';
import { isSingleTask } from './frequency';
import { getScheduledDates, getTaskStartDate } from './scheduler';

export function formatMissedLabel(consecutiveMissedCount: number): string | null {
  if (consecutiveMissedCount <= 0) {
    return null;
  }
  if (consecutiveMissedCount === 1) {
    return '前回未実施';
  }
  return `${consecutiveMissedCount}回連続で未実施`;
}

function hasCompletionInInterval(
  doneDates: readonly DateString[],
  startInclusive: DateString,
  endExclusive: DateString,
): boolean {
  for (const d of doneDates) {
    if (d >= startInclusive && d < endExclusive) {
      return true;
    }
  }
  return false;
}

/**
 * Counts consecutive missed scheduled occurrences in `pastScheduled` strictly prior
 * to index `endIndex` (exclusive), using `upperBound` as the exclusive upper date
 * of the latest checked occurrence.
 */
function countConsecutiveMissedPrior(
  pastScheduled: readonly DateString[],
  doneDates: readonly DateString[],
  endIndex: number,
  upperBound: DateString,
): number {
  let count = 0;
  for (let i = endIndex - 1; i >= 0; i--) {
    const occurrenceDate = pastScheduled[i];
    const nextBound = i + 1 < endIndex ? pastScheduled[i + 1] : upperBound;
    if (hasCompletionInInterval(doneDates, occurrenceDate, nextBound)) {
      break;
    }
    count++;
  }
  return count;
}

/**
 * Evaluates a single task for Today's list on `today`.
 * Returns null if the task does not belong in Today's list on `today`.
 */
export function getTodayTaskItem(task: Task, today: DateString): TodayTaskItem | null {
  const isDoneToday = task.doneDates.includes(today);
  const taskStart = getTaskStartDate(task);

  const scheduledUpToToday =
    taskStart != null && taskStart <= today
      ? getScheduledDates(task, taskStart, today)
      : [];

  const isScheduledToday = scheduledUpToToday.includes(today);
  const pastScheduled = scheduledUpToToday.filter((d) => d < today);

  // Case 1: Scheduled today
  if (isScheduledToday) {
    if (isSingleTask(task) && !isDoneToday && task.doneDates.length > 0) {
      // Single event was already completed on an earlier date
      return null;
    }

    const consecutiveMissedCount =
      task.missedMode === 'carry'
        ? countConsecutiveMissedPrior(
            pastScheduled,
            task.doneDates,
            pastScheduled.length,
            today,
          )
        : 0;

    return {
      taskId: task.id,
      task,
      kind: 'scheduled',
      scheduledDate: today,
      completed: isDoneToday,
      consecutiveMissedCount,
      missedLabel: formatMissedLabel(consecutiveMissedCount),
      requiresShiftChoiceOnComplete: false,
    };
  }

  // Case 2: Overdue carry-over (only if missedMode === 'carry' and task is not ended on/before today)
  const isEnded = task.endDate != null && today >= task.endDate;
  if (!isEnded && task.missedMode === 'carry' && pastScheduled.length > 0) {
    const lastPast = pastScheduled[pastScheduled.length - 1];
    const satisfiedBeforeToday = isSingleTask(task)
      ? task.doneDates.some((d) => d < today)
      : hasCompletionInInterval(task.doneDates, lastPast, today);

    if (!satisfiedBeforeToday) {
      const priorMissedCount = countConsecutiveMissedPrior(
        pastScheduled,
        task.doneDates,
        pastScheduled.length - 1,
        lastPast,
      );

      return {
        taskId: task.id,
        task,
        kind: 'overdue',
        scheduledDate: lastPast,
        completed: isDoneToday,
        consecutiveMissedCount: priorMissedCount,
        missedLabel: formatMissedLabel(priorMissedCount),
        requiresShiftChoiceOnComplete: !isDoneToday && !isSingleTask(task),
      };
    }
  }

  // Case 3: Unplanned completion recorded today
  if (isDoneToday) {
    return {
      taskId: task.id,
      task,
      kind: 'unplanned',
      scheduledDate: null,
      completed: true,
      consecutiveMissedCount: 0,
      missedLabel: null,
      requiresShiftChoiceOnComplete: false,
    };
  }

  return null;
}

/**
 * Returns Today's list items for all tasks on `today`.
 * Overdue items are ordered first, followed by today's scheduled items, then unplanned completions.
 */
export function getTodayTasks(tasks: readonly Task[], today: DateString): TodayTaskItem[] {
  const items: TodayTaskItem[] = [];
  for (const task of tasks) {
    const item = getTodayTaskItem(task, today);
    if (item !== null) {
      items.push(item);
    }
  }

  const kindOrder: Record<TodayTaskItem['kind'], number> = {
    overdue: 0,
    scheduled: 1,
    unplanned: 2,
  };

  return items.sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind]);
}
