import type { DateString, Settings, Task } from '../types/domain';
import { addDays } from './dateUtils';
import { isSingleTask } from './frequency';
import { getScheduledDates } from './scheduler';
import { getTodayTasks } from './today';

export const NOTIFICATION_HORIZON_DAYS = 60;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface NotificationSyncPayload {
  enabled: boolean;
  notifyTime: string;
  timezone: 'Asia/Tokyo';
  ntfyTopic: string;
  /** Legacy map of YYYY-MM-DD -> summary notification text (default notifyTime tasks) */
  days: Record<DateString, string>;
  /** Per-date, per-15min-slot map: slots[YYYY-MM-DD][HH:MM] = summary notification text */
  slots: Record<DateString, Record<string, string>>;
  updatedAt: string;
}

/** Returns true unless per-task notifications are explicitly disabled. */
export function isTaskNotificationEnabled(
  task: Pick<Task, 'notifyEnabled'>,
): boolean {
  return task.notifyEnabled !== false;
}

/** Resolves the effective HH:MM notification slot for a task. */
export function resolveTaskNotifyTime(
  task: Pick<Task, 'notifyTime'>,
  defaultNotifyTime: string,
): string {
  if (typeof task.notifyTime === 'string' && TIME_PATTERN.test(task.notifyTime)) {
    return task.notifyTime;
  }
  return defaultNotifyTime;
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
 * Generates a map of `date -> (timeSlot -> summary message)` for the next `horizonDays` (default 60):
 * - Excludes tasks whose `notifyEnabled === false`.
 * - Groups tasks scheduled on the same date and same effective notify time into one summary message.
 * - On `today`: includes uncompleted scheduled tasks AND uncompleted overdue carry-over tasks.
 * - On future days (`today + 1` .. `today + horizonDays - 1`): includes scheduled tasks that are
 *   not already done on that date (and excludes already-completed single events).
 */
export function buildNotificationSlotsMap(
  tasks: readonly Task[],
  defaultNotifyTime: string,
  today: DateString,
  horizonDays: number = NOTIFICATION_HORIZON_DAYS,
): Record<DateString, Record<string, string>> {
  if (horizonDays <= 0 || tasks.length === 0) {
    return {};
  }

  const enabledTasks = tasks.filter(isTaskNotificationEnabled);
  if (enabledTasks.length === 0) {
    return {};
  }

  // date -> (timeSlot -> task names[])
  const namesByDateAndSlot = new Map<DateString, Map<string, string[]>>();

  const addEntry = (date: DateString, slot: string, taskName: string) => {
    let bySlot = namesByDateAndSlot.get(date);
    if (!bySlot) {
      bySlot = new Map<string, string[]>();
      namesByDateAndSlot.set(date, bySlot);
    }
    const list = bySlot.get(slot);
    if (list) {
      list.push(taskName);
    } else {
      bySlot.set(slot, [taskName]);
    }
  };

  // 1. Today: scheduled uncompleted + overdue carry-over uncompleted
  for (const item of getTodayTasks(enabledTasks, today)) {
    if (item.completed) {
      continue;
    }
    const slot = resolveTaskNotifyTime(item.task, defaultNotifyTime);
    addEntry(today, slot, item.task.name);
  }

  // 2. Future days (today + 1 .. today + horizonDays - 1)
  if (horizonDays > 1) {
    const futureStart = addDays(today, 1);
    const futureEnd = addDays(today, horizonDays - 1);

    for (const task of enabledTasks) {
      if (isSingleTask(task) && task.doneDates.length > 0) {
        continue;
      }
      const doneSet = new Set(task.doneDates);
      const scheduledDates = getScheduledDates(task, futureStart, futureEnd);
      const slot = resolveTaskNotifyTime(task, defaultNotifyTime);

      for (const date of scheduledDates) {
        if (doneSet.has(date)) {
          continue;
        }
        addEntry(date, slot, task.name);
      }
    }
  }

  const slots: Record<DateString, Record<string, string>> = {};
  const sortedDates = Array.from(namesByDateAndSlot.keys()).sort();

  for (const date of sortedDates) {
    const bySlot = namesByDateAndSlot.get(date);
    if (!bySlot) continue;

    const sortedTimes = Array.from(bySlot.keys()).sort();
    const daySlotMessages: Record<string, string> = {};

    for (const time of sortedTimes) {
      const msg = formatSummaryNotification(bySlot.get(time) ?? []);
      if (msg !== null) {
        daySlotMessages[time] = msg;
      }
    }

    if (Object.keys(daySlotMessages).length > 0) {
      slots[date] = daySlotMessages;
    }
  }

  return slots;
}

/**
 * Generates a map of `date -> summary notification message` for the next `horizonDays` (default 60)
 * across all notification-enabled tasks (regardless of individual notify time).
 */
export function buildNotificationDaysMap(
  tasks: readonly Task[],
  today: DateString,
  horizonDays: number = NOTIFICATION_HORIZON_DAYS,
): Record<DateString, string> {
  const enabledTasks = tasks.filter(isTaskNotificationEnabled);
  const unified = buildNotificationSlotsMap(enabledTasks, '00:00', today, horizonDays);
  const days: Record<DateString, string> = {};

  for (const [date, slotMap] of Object.entries(unified)) {
    const allNames: string[] = [];
    // If tasks had different times, merge them into a single summary string per date
    const messages = Object.values(slotMap);
    if (messages.length === 1) {
      days[date] = messages[0];
    } else {
      for (const msg of messages) {
        const matches = msg.matchAll(/『([^』]+)』/g);
        for (const m of matches) {
          allNames.push(m[1]);
        }
      }
      const merged = formatSummaryNotification(allNames);
      if (merged !== null) {
        days[date] = merged;
      }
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
  const slots = buildNotificationSlotsMap(tasks, settings.notifyTime, today, horizonDays);

  // Backward-compatible `days` map for tasks scheduled on the global default notifyTime
  const days: Record<DateString, string> = {};
  for (const [date, slotMap] of Object.entries(slots)) {
    const defaultMsg = slotMap[settings.notifyTime];
    if (defaultMsg) {
      days[date] = defaultMsg;
    }
  }

  return {
    enabled: settings.notifyEnabled,
    notifyTime: settings.notifyTime,
    timezone: 'Asia/Tokyo',
    ntfyTopic: settings.ntfyTopic.trim(),
    days,
    slots,
    updatedAt,
  };
}
