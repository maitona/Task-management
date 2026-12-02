import type { DateString, Settings, Task } from '../types/domain';
import { addDays } from './dateUtils';
import { isSingleTask } from './frequency';
import { getScheduledDates } from './scheduler';
import { getTodayTasks } from './today';

export const NOTIFICATION_HORIZON_DAYS = 60;

export interface NotificationSyncPayload {
  enabled: boolean;
  notifyTime: string;
  timezone: 'Asia/Tokyo';
  ntfyTopic: string;
  /** Map of YYYY-MM-DD -> summary notification text (only days with >=1 uncompleted task) */
  days: Record<DateString, string>;
  updatedAt: string;
}

/**
 * Formats a summary notification message for a list of task names.
 * Example: ['洗濯機を回す', '筋トレ'] -> "今日は『洗濯機を回す』『筋トレ』の日です"
 * Returns null if there are no tasks.
 */
export function formatSummaryNotification(taskNames: readonly string[]): string | null {
  const uniqueNames = Array.from(new Set(taskNames.filter((n) => n.trim().length > 0)));
  if (uniqueNames.length === 0) {
    return null;
  }
  const quoted = uniqueNames.map((name) => `『${name}』`).join('');
  return `今日は${quoted}の日です`;
}

/**
 * Generates a map of `date -> summary notification message` for the next `horizonDays` (default 60)
 * starting from `today`:
 * - On `today`: includes uncompleted scheduled tasks AND uncompleted overdue carry-over tasks.
 * - On future days (`today + 1` .. `today + horizonDays - 1`): includes scheduled tasks that are
 *   not already marked done on that date.
 * - Days with no uncompleted tasks are omitted so no notification is sent on task-free days.
 */
export function buildNotificationDaysMap(
  tasks: readonly Task[],
  today: DateString,
  horizonDays: number = NOTIFICATION_HORIZON_DAYS,
): Record<DateString, string> {
  if (horizonDays <= 0 || tasks.length === 0) {
    return {};
  }

  const days: Record<DateString, string> = {};

  // 1. Today: scheduled uncompleted + overdue carry-over uncompleted
  const todayPendingNames = getTodayTasks(tasks, today)
    .filter((item) => !item.completed)
    .map((item) => item.task.name);

  const todayMessage = formatSummaryNotification(todayPendingNames);
  if (todayMessage !== null) {
    days[today] = todayMessage;
  }

  if (horizonDays === 1) {
    return days;
  }

  // 2. Future days (today + 1 .. today + horizonDays - 1)
  const futureStart = addDays(today, 1);
  const futureEnd = addDays(today, horizonDays - 1);
  const namesByDate = new Map<DateString, string[]>();

  for (const task of tasks) {
    if (isSingleTask(task) && task.doneDates.length > 0) {
      continue;
    }
    const doneSet = new Set(task.doneDates);
    const scheduledDates = getScheduledDates(task, futureStart, futureEnd);

    for (const date of scheduledDates) {
      if (doneSet.has(date)) {
        continue;
      }
      const list = namesByDate.get(date);
      if (list) {
        list.push(task.name);
      } else {
        namesByDate.set(date, [task.name]);
      }
    }
  }

  const sortedFutureDates = Array.from(namesByDate.keys()).sort();
  for (const date of sortedFutureDates) {
    const msg = formatSummaryNotification(namesByDate.get(date) ?? []);
    if (msg !== null) {
      days[date] = msg;
    }
  }

  return days;
}

export function buildNotificationSyncPayload(
  tasks: readonly Task[],
  settings: Settings,
  today: DateString,
  updatedAt: string = new Date().toISOString(),
  horizonDays: number = NOTIFICATION_HORIZON_DAYS,
): NotificationSyncPayload {
  return {
    enabled: settings.notifyEnabled,
    notifyTime: settings.notifyTime,
    timezone: 'Asia/Tokyo',
    ntfyTopic: settings.ntfyTopic.trim(),
    days: buildNotificationDaysMap(tasks, today, horizonDays),
    updatedAt,
  };
}
