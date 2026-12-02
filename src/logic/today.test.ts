import { describe, expect, it } from 'vitest';
import {
  completeTaskOnDate,
  createTask,
  deleteFromDateOnward,
  deleteOccurrenceOnce,
  getCompletionShiftDecision,
  uncompleteTaskOnDate,
} from './mutations';
import { getCalendarOccurrences, getScheduledDates } from './scheduler';
import { formatMissedLabel, getTodayTaskItem, getTodayTasks } from './today';

describe('today list, carry-over, and consecutive missed tracking', () => {
  const carryTask = createTask({
    id: 'carry-1',
    name: '洗濯機を回す',
    genreId: 'g1',
    count: 1,
    periodLength: 5,
    periodUnit: 'day',
    startDate: '2026-01-05',
    shiftMode: 'once',
    missedMode: 'carry',
  });
  // Scheduled dates: Jan 5, Jan 10, Jan 15, Jan 20...

  it('carries over an uncompleted task until the next scheduled date arrives', () => {
    // On Jan 5 (scheduled day)
    const day5 = getTodayTaskItem(carryTask, '2026-01-05');
    expect(day5).toMatchObject({
      kind: 'scheduled',
      scheduledDate: '2026-01-05',
      completed: false,
      consecutiveMissedCount: 0,
      missedLabel: null,
      requiresShiftChoiceOnComplete: false,
    });

    // On Jan 6..9 (carried over as overdue)
    for (const day of ['2026-01-06', '2026-01-07', '2026-01-09']) {
      const item = getTodayTaskItem(carryTask, day);
      expect(item).toMatchObject({
        kind: 'overdue',
        scheduledDate: '2026-01-05',
        completed: false,
        consecutiveMissedCount: 0,
        missedLabel: null,
        requiresShiftChoiceOnComplete: true,
      });
    }
  });

  it('merges into next scheduled occurrence with consecutive missed count badge', () => {
    // Jan 5 missed -> Jan 10 arrives
    const day10 = getTodayTaskItem(carryTask, '2026-01-10');
    expect(day10).toMatchObject({
      kind: 'scheduled',
      scheduledDate: '2026-01-10',
      completed: false,
      consecutiveMissedCount: 1,
      missedLabel: '前回未実施',
      requiresShiftChoiceOnComplete: false,
    });

    // Jan 10 also missed -> Jan 11 is overdue (with 1 prior miss before Jan 10)
    const day11 = getTodayTaskItem(carryTask, '2026-01-11');
    expect(day11).toMatchObject({
      kind: 'overdue',
      scheduledDate: '2026-01-10',
      completed: false,
      consecutiveMissedCount: 1,
      missedLabel: '前回未実施',
      requiresShiftChoiceOnComplete: true,
    });

    // Jan 15 arrives with both Jan 5 and Jan 10 missed
    const day15 = getTodayTaskItem(carryTask, '2026-01-15');
    expect(day15).toMatchObject({
      kind: 'scheduled',
      scheduledDate: '2026-01-15',
      completed: false,
      consecutiveMissedCount: 2,
      missedLabel: '2回連続で未実施',
      requiresShiftChoiceOnComplete: false,
    });
  });

  it('resolves overdue item on completion (once) while keeping past missed day in calendar history', () => {
    // Overdue from Jan 5, completed on Jan 7 with 'once'
    const doneOnce = completeTaskOnDate(carryTask, '2026-01-07', 'once');

    // On Jan 7: marked completed (hidden until "show completed" is toggled)
    expect(getTodayTaskItem(doneOnce, '2026-01-07')).toMatchObject({
      kind: 'overdue',
      scheduledDate: '2026-01-05',
      completed: true,
      requiresShiftChoiceOnComplete: false,
    });

    // Unchecking on Jan 7 restores overdue state
    const undone = uncompleteTaskOnDate(doneOnce, '2026-01-07');
    expect(getTodayTaskItem(undone, '2026-01-07')).toMatchObject({
      kind: 'overdue',
      scheduledDate: '2026-01-05',
      completed: false,
      requiresShiftChoiceOnComplete: true,
    });

    // On Jan 8: no longer overdue
    expect(getTodayTaskItem(doneOnce, '2026-01-08')).toBeNull();

    // On Jan 10: original pace maintained, missed streak reset to 0
    expect(getTodayTaskItem(doneOnce, '2026-01-10')).toMatchObject({
      kind: 'scheduled',
      scheduledDate: '2026-01-10',
      completed: false,
      consecutiveMissedCount: 0,
      missedLabel: null,
    });

    // Calendar history preserves Jan 5 as 'missed' and Jan 7 as 'done'
    const cal = getCalendarOccurrences(doneOnce, '2026-01-05', '2026-01-10', '2026-01-08');
    expect(cal.find((c) => c.date === '2026-01-05')?.status).toBe('missed');
    expect(cal.find((c) => c.date === '2026-01-07')).toMatchObject({
      status: 'done',
      isUnplannedDone: true,
    });
    expect(cal.find((c) => c.date === '2026-01-10')?.status).toBe('scheduled');
  });

  it('resolves overdue item on completion (shift), keeping Jan 5 missed and shifting next to Jan 12', () => {
    const doneShift = completeTaskOnDate(carryTask, '2026-01-07', 'shift');

    // Schedule: Jan 5 (old segment), Jan 7 (new anchor), Jan 12, Jan 17
    expect(getScheduledDates(doneShift, '2026-01-01', '2026-01-18')).toEqual([
      '2026-01-05',
      '2026-01-07',
      '2026-01-12',
      '2026-01-17',
    ]);

    // On Jan 7: completed
    expect(getTodayTaskItem(doneShift, '2026-01-07')).toMatchObject({
      kind: 'scheduled',
      scheduledDate: '2026-01-07',
      completed: true,
    });

    // On Jan 8: nothing pending
    expect(getTodayTaskItem(doneShift, '2026-01-08')).toBeNull();

    // On Jan 10: old occurrence is gone
    expect(getTodayTaskItem(doneShift, '2026-01-10')).toBeNull();

    // On Jan 12: scheduled with 0 consecutive missed
    expect(getTodayTaskItem(doneShift, '2026-01-12')).toMatchObject({
      kind: 'scheduled',
      scheduledDate: '2026-01-12',
      completed: false,
      consecutiveMissedCount: 0,
    });

    // Calendar still preserves Jan 5 as missed!
    const cal = getCalendarOccurrences(doneShift, '2026-01-05', '2026-01-12', '2026-01-08');
    expect(cal.find((c) => c.date === '2026-01-05')?.status).toBe('missed');
    expect(cal.find((c) => c.date === '2026-01-07')?.status).toBe('done');
  });

  it('does not carry over skipped dates or tasks ended on/before today', () => {
    const skipped = deleteOccurrenceOnce(carryTask, '2026-01-05');
    expect(getTodayTaskItem(skipped, '2026-01-06')).toBeNull();
    expect(getTodayTaskItem(skipped, '2026-01-10')?.consecutiveMissedCount).toBe(0);

    const ended = deleteFromDateOnward(carryTask, '2026-01-08');
    expect(getTodayTaskItem(ended, '2026-01-07')?.kind).toBe('overdue');
    expect(getTodayTaskItem(ended, '2026-01-08')).toBeNull();
    expect(getTodayTaskItem(ended, '2026-01-09')).toBeNull();
  });

  it('drops missed occurrences immediately when missedMode is drop', () => {
    const dropTask = createTask({
      id: 'drop-1',
      name: '筋トレ',
      genreId: 'g1',
      count: 1,
      periodLength: 5,
      periodUnit: 'day',
      startDate: '2026-01-05',
      shiftMode: 'once',
      missedMode: 'drop',
    });

    expect(getTodayTaskItem(dropTask, '2026-01-06')).toBeNull();
    expect(getTodayTaskItem(dropTask, '2026-01-10')).toMatchObject({
      kind: 'scheduled',
      scheduledDate: '2026-01-10',
      consecutiveMissedCount: 0,
      missedLabel: null,
    });
  });

  it('applies completion shift decision rules including overdue always-ask exception', () => {
    const onceTask = createTask({
      id: 's1',
      name: 'A',
      genreId: 'g1',
      count: 1,
      periodLength: 5,
      periodUnit: 'day',
      startDate: '2026-01-05',
      shiftMode: 'once',
      missedMode: 'carry',
    });
    const shiftTask = { ...onceTask, shiftMode: 'shift' as const };
    const askTask = { ...onceTask, shiftMode: 'ask' as const };

    // Overdue completion ALWAYS asks regardless of shiftMode
    expect(getCompletionShiftDecision(onceTask, '2026-01-07', true)).toBe('ask');
    expect(getCompletionShiftDecision(shiftTask, '2026-01-07', true)).toBe('ask');
    expect(getCompletionShiftDecision(askTask, '2026-01-07', true)).toBe('ask');

    // Scheduled on-time completion never asks
    expect(getCompletionShiftDecision(askTask, '2026-01-05', false)).toBe('once');

    // Unplanned / early completion follows task.shiftMode
    expect(getCompletionShiftDecision(onceTask, '2026-01-08', false)).toBe('once');
    expect(getCompletionShiftDecision(shiftTask, '2026-01-08', false)).toBe('shift');
    expect(getCompletionShiftDecision(askTask, '2026-01-08', false)).toBe('ask');
  });

  it('tracks unplanned completion in Today list and orders overdue before scheduled', () => {
    const tOverdue = carryTask; // overdue from Jan 5 on Jan 7
    const tToday = createTask({
      id: 'today-1',
      name: 'ゴミ出し',
      genreId: 'g1',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-01-07',
      shiftMode: 'once',
      missedMode: 'drop',
    });
    const tUnplanned = completeTaskOnDate(
      createTask({
        id: 'unplanned-1',
        name: '窓拭き',
        genreId: 'g1',
        count: 1,
        periodLength: 10,
        periodUnit: 'day',
        startDate: '2026-01-01',
        shiftMode: 'once',
        missedMode: 'drop',
      }),
      '2026-01-07',
      'once',
    );

    const list = getTodayTasks([tUnplanned, tToday, tOverdue], '2026-01-07');
    expect(list.map((i) => `${i.taskId}:${i.kind}:${i.completed}`)).toEqual([
      'carry-1:overdue:false',
      'today-1:scheduled:false',
      'unplanned-1:unplanned:true',
    ]);
  });

  it('formats missed labels accurately', () => {
    expect(formatMissedLabel(0)).toBeNull();
    expect(formatMissedLabel(1)).toBe('前回未実施');
    expect(formatMissedLabel(2)).toBe('2回連続で未実施');
    expect(formatMissedLabel(4)).toBe('4回連続で未実施');
  });
});
