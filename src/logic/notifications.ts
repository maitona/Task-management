import type {
  AppIconId,
  DateString,
  MissedMode,
  PeriodUnit,
  ScheduleSegment,
  Settings,
  Task,
  TaskKind,
  TaskMove,
} from '../types/domain';
import { addDays } from './dateUtils';
import { isSingleTask } from './frequency';
import { getScheduledDates } from './scheduler';
import { getTodayTasks } from './today';

export const NOTIFICATION_HORIZON_DAYS = 60;
export const MAX_REMIND_COUNT = 5;
export const DEFAULT_REMIND_TIME_SUGGESTIONS = [
  '12:00',
  '18:00',
  '21:00',
  '15:00',
  '22:00',
] as const;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Minimal task snapshot sent to Worker for live indefinite schedule & carry-over calculation */
export interface SyncTaskSnapshot {
  id: string;
  name: string;
  kind?: TaskKind;
  count: number;
  periodLength: number;
  periodUnit: PeriodUnit;
  schedules: ScheduleSegment[];
  endDate: DateString | null;
  skipDates: DateString[];
  moves: TaskMove[];
  doneDates: DateString[];
  missedMode: MissedMode;
  notifyEnabled?: boolean;
  notifyTime?: string | null;
}

export interface NotificationSyncPayload {
  enabled: boolean;
  notifyTime: string;
  remindTimes: string[];
  appIcon: AppIconId;
  timezone: 'Asia/Tokyo';
  ntfyTopic: string;
  /** Task definitions for live indefinite calculation on Worker (including daily carry-over) */
  tasks: SyncTaskSnapshot[];
  /** Legacy map of YYYY-MM-DD -> summary notification text (default notifyTime tasks) */
  days: Record<DateString, string>;
  /** Fallback 60-day precomputed per-date, per-15min-slot map for older Workers */
  slots: Record<DateString, Record<string, string>>;
  updatedAt: string;
}

export function toSyncTaskSnapshot(task: Task): SyncTaskSnapshot {
  return {
    id: task.id,
    name: task.name,
    ...(task.kind !== undefined ? { kind: task.kind } : {}),
    count: task.count,
    periodLength: task.periodLength,
    periodUnit: task.periodUnit,
    schedules: task.schedules.map((s) => ({ ...s })),
    endDate: task.endDate,
    skipDates: [...task.skipDates],
    moves: task.moves.map((m) => ({ ...m })),
    doneDates: [...task.doneDates],
    missedMode: task.missedMode,
    ...(task.notifyEnabled !== undefined ? { notifyEnabled: task.notifyEnabled } : {}),
    ...(task.notifyTime !== undefined ? { notifyTime: task.notifyTime } : {}),
  };
}

export function isValidNotifyTime(value: unknown): value is string {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

/** Returns true unless per-task notifications are explicitly disabled. */
export function isTaskNotificationEnabled(
  task: Pick<Task, 'notifyEnabled'>,
): boolean {
  return task.notifyEnabled !== false;
}

/** Returns the task's custom HH:MM notification time if explicitly set and valid, else null. */
export function getTaskCustomNotifyTime(
  task: Pick<Task, 'notifyTime'>,
): string | null {
  return isValidNotifyTime(task.notifyTime) ? task.notifyTime : null;
}

/** Resolves the effective HH:MM notification slot for a task. */
export function resolveTaskNotifyTime(
  task: Pick<Task, 'notifyTime'>,
  defaultNotifyTime: string,
): string {
  return getTaskCustomNotifyTime(task) ?? defaultNotifyTime;
}

/** Filters valid HH:MM reminder times and caps to MAX_REMIND_COUNT. */
export function normalizeRemindTimes(
  remindTimes: readonly string[] | undefined,
): string[] {
  if (!Array.isArray(remindTimes)) {
    return [];
  }
  return remindTimes.filter(isValidNotifyTime).slice(0, MAX_REMIND_COUNT);
}

/** Picks a convenient default HH:MM when incrementing the reminder count in Settings. */
export function pickNextRemindTime(
  existingTimes: readonly string[],
  defaultNotifyTime: string,
): string {
  const used = new Set<string>([...existingTimes, defaultNotifyTime]);
  for (const candidate of DEFAULT_REMIND_TIME_SUGGESTIONS) {
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return DEFAULT_REMIND_TIME_SUGGESTIONS[0];
}

function dedupeTaskNames(taskNames: readonly string[]): string[] {
  return Array.from(new Set(taskNames.filter((n) => n.trim().length > 0)));
}

function formatQuotedTaskNames(taskNames: readonly string[]): string | null {
  const uniqueNames = dedupeTaskNames(taskNames);
  if (uniqueNames.length === 0) {
    return null;
  }
  return uniqueNames.map((name) => `『${name}』`).join('');
}

/**
 * Formats a daily summary notification message for a list of task names.
 * Example: ['洗濯機を回す', '筋トレ'] -> "今日は『洗濯機を回す』『筋トレ』の日です"
 * Returns null if there are no tasks.
 */
export function formatSummaryNotification(taskNames: readonly string[]): string | null {
  const quoted = formatQuotedTaskNames(taskNames);
  if (quoted === null) {
    return null;
  }
  return `今日は${quoted}の日です`;
}

/**
 * Formats a per-task custom-time notification message.
 * Example: ['筋トレ'] -> "『筋トレ』の時間です"
 */
export function formatCustomTimeNotification(taskNames: readonly string[]): string | null {
  const quoted = formatQuotedTaskNames(taskNames);
  if (quoted === null) {
    return null;
  }
  return `${quoted}の時間です`;
}

/**
 * Formats a reminder notification message for uncompleted tasks.
 * Example: ['洗濯機を回す', '筋トレ'] -> "未完了のタスクがあります：『洗濯機を回す』『筋トレ』"
 */
export function formatRemindNotification(taskNames: readonly string[]): string | null {
  const quoted = formatQuotedTaskNames(taskNames);
  if (quoted === null) {
    return null;
  }
  return `未完了のタスクがあります：${quoted}`;
}

/**
 * Formats a merged notification when a custom-time slot and a reminder slot coincide.
 * - If other uncompleted tasks exist beyond the custom-time tasks:
 *   "『筋トレ』の時間です（未完了：『洗濯機を回す』『筋トレ』）"
 * - If the custom-time tasks are the only uncompleted tasks:
 *   "『筋トレ』の時間です"
 */
export function formatCustomWithRemindNotification(
  customTaskNames: readonly string[],
  allPendingTaskNames: readonly string[],
): string | null {
  const customUnique = dedupeTaskNames(customTaskNames);
  const customMsg = formatCustomTimeNotification(customUnique);
  if (customMsg === null) {
    return formatRemindNotification(allPendingTaskNames);
  }

  const pendingUnique = dedupeTaskNames(allPendingTaskNames);
  const customSet = new Set(customUnique);
  const hasOtherPending = pendingUnique.some((name) => !customSet.has(name));
  if (!hasOtherPending) {
    return customMsg;
  }

  const pendingQuoted = formatQuotedTaskNames(pendingUnique);
  if (pendingQuoted === null) {
    return customMsg;
  }
  return `${customMsg}（未完了：${pendingQuoted}）`;
}

interface DayNotificationAccumulator {
  allPendingNames: string[];
  customBySlot: Map<string, string[]>;
}

/**
 * Generates a map of `date -> (timeSlot -> notification message)` for the next `horizonDays` (default 60):
 * - Excludes tasks whose `notifyEnabled === false` from all notifications (summary, custom, reminder).
 * - Global `defaultNotifyTime`: sends one summary notification containing ALL pending tasks for that day
 *   (including tasks that also have a custom `notifyTime`).
 * - Per-task custom `notifyTime`: sends an additional notification at that time (`『タスク』の時間です`).
 * - `remindTimes`: sends uncompleted-task reminders (`未完了のタスクがあります：...`) at each configured
 *   time slot regardless of whether a task's custom `notifyTime` has passed or not.
 * - Overlapping slots on the same HH:MM are merged into a single notification cleanly.
 * - On `today`: includes uncompleted scheduled tasks AND uncompleted overdue carry-over tasks.
 * - On future days (`today + 1` .. `today + horizonDays - 1`): includes scheduled tasks that are
 *   not already done on that date (and excludes already-completed single events).
 */
export function buildNotificationSlotsMap(
  tasks: readonly Task[],
  defaultNotifyTime: string,
  today: DateString,
  horizonDays: number = NOTIFICATION_HORIZON_DAYS,
  remindTimes: readonly string[] = [],
): Record<DateString, Record<string, string>> {
  if (horizonDays <= 0 || tasks.length === 0) {
    return {};
  }

  const enabledTasks = tasks.filter(isTaskNotificationEnabled);
  if (enabledTasks.length === 0) {
    return {};
  }

  const byDate = new Map<DateString, DayNotificationAccumulator>();

  const addTaskForDate = (date: DateString, task: Task) => {
    let acc = byDate.get(date);
    if (!acc) {
      acc = {
        allPendingNames: [],
        customBySlot: new Map<string, string[]>(),
      };
      byDate.set(date, acc);
    }
    acc.allPendingNames.push(task.name);

    const customTime = getTaskCustomNotifyTime(task);
    if (customTime !== null) {
      const list = acc.customBySlot.get(customTime);
      if (list) {
        list.push(task.name);
      } else {
        acc.customBySlot.set(customTime, [task.name]);
      }
    }
  };

  // 1. Today: scheduled uncompleted + overdue carry-over uncompleted
  for (const item of getTodayTasks(enabledTasks, today)) {
    if (item.completed) {
      continue;
    }
    addTaskForDate(today, item.task);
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

      for (const date of scheduledDates) {
        if (doneSet.has(date)) {
          continue;
        }
        addTaskForDate(date, task);
      }
    }
  }

  const hasValidDefaultTime = isValidNotifyTime(defaultNotifyTime);
  const validRemindSlots = new Set(normalizeRemindTimes(remindTimes));

  const slots: Record<DateString, Record<string, string>> = {};
  const sortedDates = Array.from(byDate.keys()).sort();

  for (const date of sortedDates) {
    const acc = byDate.get(date);
    if (!acc) continue;

    const allPending = dedupeTaskNames(acc.allPendingNames);
    if (allPending.length === 0) continue;

    const candidateTimes = new Set<string>();
    if (hasValidDefaultTime) {
      candidateTimes.add(defaultNotifyTime);
    }
    for (const customTime of acc.customBySlot.keys()) {
      candidateTimes.add(customTime);
    }
    for (const remindTime of validRemindSlots) {
      candidateTimes.add(remindTime);
    }

    const sortedTimes = Array.from(candidateTimes).sort();
    const daySlotMessages: Record<string, string> = {};

    for (const time of sortedTimes) {
      const isSummarySlot = hasValidDefaultTime && time === defaultNotifyTime;
      const customNames = dedupeTaskNames(acc.customBySlot.get(time) ?? []);
      const isRemindSlot = validRemindSlots.has(time);

      let msg: string | null = null;
      if (isSummarySlot) {
        // Summary slot already lists all pending tasks for the day
        msg = formatSummaryNotification(allPending);
      } else if (customNames.length > 0 && isRemindSlot) {
        msg = formatCustomWithRemindNotification(customNames, allPending);
      } else if (customNames.length > 0) {
        msg = formatCustomTimeNotification(customNames);
      } else if (isRemindSlot) {
        msg = formatRemindNotification(allPending);
      }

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
  const slots = buildNotificationSlotsMap(tasks, '00:00', today, horizonDays, []);
  const days: Record<DateString, string> = {};

  for (const [date, slotMap] of Object.entries(slots)) {
    const summaryMsg = slotMap['00:00'];
    if (summaryMsg) {
      days[date] = summaryMsg;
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
  const normalizedRemindTimes = normalizeRemindTimes(settings.remindTimes);
  const slots = buildNotificationSlotsMap(
    tasks,
    settings.notifyTime,
    today,
    horizonDays,
    normalizedRemindTimes,
  );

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
    remindTimes: normalizedRemindTimes,
    appIcon: settings.appIcon ?? 'classic',
    timezone: 'Asia/Tokyo',
    ntfyTopic: settings.ntfyTopic.trim(),
    tasks: tasks.map(toSyncTaskSnapshot),
    days,
    slots,
    updatedAt,
  };
}
