import type { PeriodUnit, Task } from '../types/domain';

export function isSingleTask(task: Pick<Task, 'kind'>): boolean {
  return task.kind === 'single';
}

const UNIT_LABELS: Record<PeriodUnit, string> = {
  day: '日',
  week: '週間',
  month: 'か月',
};

export function clampPeriodLength(periodLength: number): number {
  if (!Number.isFinite(periodLength)) {
    return 1;
  }
  return Math.max(1, Math.trunc(periodLength));
}

/**
 * Maximum count M per period (at most 1 occurrence per day):
 * - day: N
 * - week: 7 * N
 * - month: 28 * N
 */
export function getMaxCountForPeriod(periodLength: number, periodUnit: PeriodUnit): number {
  const n = clampPeriodLength(periodLength);
  switch (periodUnit) {
    case 'day':
      return n;
    case 'week':
      return n * 7;
    case 'month':
      return n * 28;
  }
}

export function clampCount(
  count: number,
  periodLength: number,
  periodUnit: PeriodUnit,
): number {
  const max = getMaxCountForPeriod(periodLength, periodUnit);
  if (!Number.isFinite(count)) {
    return 1;
  }
  return Math.min(max, Math.max(1, Math.trunc(count)));
}

export function formatFrequencyLabel(
  count: number,
  periodLength: number,
  periodUnit: PeriodUnit,
): string {
  const n = clampPeriodLength(periodLength);
  const m = clampCount(count, n, periodUnit);
  return `${n}${UNIT_LABELS[periodUnit]}に${m}回`;
}

export function formatTaskScheduleLabel(
  task: Pick<Task, 'kind' | 'count' | 'periodLength' | 'periodUnit'>,
): string {
  if (isSingleTask(task)) {
    return '単発';
  }
  return formatFrequencyLabel(task.count, task.periodLength, task.periodUnit);
}
