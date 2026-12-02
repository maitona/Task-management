import { describe, expect, it } from 'vitest';
import {
  canMoveOccurrenceAndShift,
  canMoveOccurrenceOnce,
  completeTaskOnDate,
  createTask,
  deleteFromDateOnward,
  deleteOccurrenceOnce,
  moveOccurrenceAndShift,
  moveOccurrenceOnce,
  updateTaskFrequency,
} from './mutations';
import { getCalendarOccurrences, getScheduledDates } from './scheduler';

describe('scheduler equal-interval placement', () => {
  it('places day-unit tasks evenly using round((i * L) / M)', () => {
    // 3日に1回
    const every3 = createTask({
      id: 't1',
      name: '洗濯',
      genreId: 'g1',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'ask',
      missedMode: 'carry',
    });
    expect(getScheduledDates(every3, '2026-01-01', '2026-01-12')).toEqual([
      '2026-01-01',
      '2026-01-04',
      '2026-01-07',
      '2026-01-10',
    ]);

    // 7日に2回 -> offsets 0, round(3.5)=4
    const twice7 = createTask({
      id: 't2',
      name: '筋トレ',
      genreId: 'g1',
      count: 2,
      periodLength: 7,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'ask',
      missedMode: 'carry',
    });
    expect(getScheduledDates(twice7, '2026-01-01', '2026-01-15')).toEqual([
      '2026-01-01',
      '2026-01-05',
      '2026-01-08',
      '2026-01-12',
      '2026-01-15',
    ]);

    // 5日に3回 -> offsets 0, round(5/3)=2, round(10/3)=3
    const threeIn5 = createTask({
      id: 't3',
      name: 'ストレッチ',
      genreId: 'g1',
      count: 3,
      periodLength: 5,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'once',
      missedMode: 'drop',
    });
    expect(getScheduledDates(threeIn5, '2026-01-01', '2026-01-10')).toEqual([
      '2026-01-01',
      '2026-01-03',
      '2026-01-04',
      '2026-01-06',
      '2026-01-08',
      '2026-01-09',
    ]);
  });

  it('places week-unit tasks evenly', () => {
    // 1週間に3回 -> L=7, offsets 0, round(7/3)=2, round(14/3)=5
    const task = createTask({
      id: 't1',
      name: 'ランニング',
      genreId: 'g1',
      count: 3,
      periodLength: 1,
      periodUnit: 'week',
      startDate: '2026-01-01',
      shiftMode: 'ask',
      missedMode: 'carry',
    });
    expect(getScheduledDates(task, '2026-01-01', '2026-01-14')).toEqual([
      '2026-01-01',
      '2026-01-03',
      '2026-01-06',
      '2026-01-08',
      '2026-01-10',
      '2026-01-13',
    ]);
  });

  it('clamps month-end start dates in February and restores 31st in March (normal & leap year)', () => {
    const task2026 = createTask({
      id: 'm1',
      name: '家賃振込',
      genreId: 'g1',
      count: 1,
      periodLength: 1,
      periodUnit: 'month',
      startDate: '2026-01-31',
      shiftMode: 'once',
      missedMode: 'carry',
    });
    expect(getScheduledDates(task2026, '2026-01-01', '2026-05-31')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
    ]);

    const task2024 = createTask({
      id: 'm2',
      name: 'うるう年確認',
      genreId: 'g1',
      count: 1,
      periodLength: 1,
      periodUnit: 'month',
      startDate: '2024-01-31',
      shiftMode: 'once',
      missedMode: 'carry',
    });
    expect(getScheduledDates(task2024, '2024-01-01', '2024-04-30')).toEqual([
      '2024-01-31',
      '2024-02-29',
      '2024-03-31',
      '2024-04-30',
    ]);
  });

  it('places multi-count monthly tasks without collisions even at max count 28*N', () => {
    const twiceMonthly = createTask({
      id: 'm3',
      name: 'フィルター掃除',
      genreId: 'g1',
      count: 2,
      periodLength: 1,
      periodUnit: 'month',
      startDate: '2026-01-31',
      shiftMode: 'once',
      missedMode: 'carry',
    });
    // Jan 31 -> Feb 28 (L=28): +0 (Jan 31), +14 (Feb 14)
    // Feb 28 -> Mar 31 (L=31): +0 (Feb 28), +round(15.5)=16 (Mar 16)
    expect(getScheduledDates(twiceMonthly, '2026-01-31', '2026-03-31')).toEqual([
      '2026-01-31',
      '2026-02-14',
      '2026-02-28',
      '2026-03-16',
      '2026-03-31',
    ]);

    // Clamped to 28 in 1 month -> exactly 28 unique days between Jan 31 and Feb 27
    const maxMonthly = createTask({
      id: 'm4',
      name: '毎日系',
      genreId: 'g1',
      count: 99,
      periodLength: 1,
      periodUnit: 'month',
      startDate: '2026-01-31',
      shiftMode: 'once',
      missedMode: 'drop',
    });
    expect(maxMonthly.count).toBe(28);
    const febWindow = getScheduledDates(maxMonthly, '2026-01-31', '2026-02-27');
    expect(febWindow).toHaveLength(28);
  });

  it('fast-forwards multi-year tasks accurately', () => {
    const oldTask = createTask({
      id: 'old',
      name: '長期タスク',
      genreId: 'g1',
      count: 1,
      periodLength: 10,
      periodUnit: 'day',
      startDate: '2020-01-01',
      shiftMode: 'once',
      missedMode: 'drop',
    });
    // diffDays(2020-01-01, 2026-01-01) = 2192 days -> next multiple of 10 is 2200 -> 2026-01-09
    expect(getScheduledDates(oldTask, '2026-01-01', '2026-01-25')).toEqual([
      '2026-01-09',
      '2026-01-19',
    ]);
  });
});

describe('3-stage deletion & endDate boundary', () => {
  it('excludes only the skipped date on deleteOccurrenceOnce', () => {
    const base = createTask({
      id: 't1',
      name: '洗濯',
      genreId: 'g1',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'ask',
      missedMode: 'carry',
    });
    const skipped = deleteOccurrenceOnce(base, '2026-01-04');
    expect(getScheduledDates(skipped, '2026-01-01', '2026-01-10')).toEqual([
      '2026-01-01',
      '2026-01-07',
      '2026-01-10',
    ]);
  });

  it('keeps up to day 9 and hides day 10 onward when deleteFromDateOnward(10th)', () => {
    const daily = createTask({
      id: 't1',
      name: '日記',
      genreId: 'g1',
      count: 1,
      periodLength: 1,
      periodUnit: 'day',
      startDate: '2026-01-07',
      shiftMode: 'once',
      missedMode: 'drop',
    });
    const ended = deleteFromDateOnward(daily, '2026-01-10');
    expect(getScheduledDates(ended, '2026-01-07', '2026-01-15')).toEqual([
      '2026-01-07',
      '2026-01-08',
      '2026-01-09',
    ]);
  });

  it('removes a moved occurrence cleanly when deleteOccurrenceOnce is applied to the moved date', () => {
    const base = createTask({
      id: 't1',
      name: '掃除',
      genreId: 'g1',
      count: 1,
      periodLength: 4,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'once',
      missedMode: 'carry',
    });
    const moved = moveOccurrenceOnce(base, '2026-01-05', '2026-01-06');
    const deleted = deleteOccurrenceOnce(moved, '2026-01-06');
    expect(getScheduledDates(deleted, '2026-01-01', '2026-01-10')).toEqual([
      '2026-01-01',
      '2026-01-09',
    ]);
  });
});

describe('moveOccurrenceOnce & duplicate prevention', () => {
  const base = createTask({
    id: 't1',
    name: '筋トレ',
    genreId: 'g1',
    count: 1,
    periodLength: 3,
    periodUnit: 'day',
    startDate: '2026-01-01',
    shiftMode: 'once',
    missedMode: 'carry',
  });

  it('moves a single occurrence while preserving subsequent pace', () => {
    const moved = moveOccurrenceOnce(base, '2026-01-04', '2026-01-05');
    expect(getScheduledDates(moved, '2026-01-01', '2026-01-10')).toEqual([
      '2026-01-01',
      '2026-01-05',
      '2026-01-07',
      '2026-01-10',
    ]);
  });

  it('blocks moving onto a date where the same task already has an occurrence', () => {
    expect(canMoveOccurrenceOnce(base, '2026-01-04', '2026-01-07')).toEqual({
      ok: false,
      reason: 'duplicate_date',
    });
    expect(() => moveOccurrenceOnce(base, '2026-01-04', '2026-01-07')).toThrow();
  });

  it('blocks moving onto or past endDate', () => {
    const ended = deleteFromDateOnward(base, '2026-01-07');
    expect(canMoveOccurrenceOnce(ended, '2026-01-04', '2026-01-07')).toEqual({
      ok: false,
      reason: 'after_end_date',
    });
  });

  it('handles cross-month single-occurrence moves when querying the destination month', () => {
    const febTask = createTask({
      id: 't2',
      name: '掃除',
      genreId: 'g1',
      count: 1,
      periodLength: 7,
      periodUnit: 'day',
      startDate: '2026-02-28',
      shiftMode: 'once',
      missedMode: 'carry',
    });
    const moved = moveOccurrenceOnce(febTask, '2026-02-28', '2026-03-02');
    expect(getScheduledDates(moved, '2026-03-01', '2026-03-10')).toEqual([
      '2026-03-02',
      '2026-03-07',
    ]);
    expect(getScheduledDates(moved, '2026-02-01', '2026-02-28')).toEqual([]);
  });

  it('handles chained moves and moving back to the original date', () => {
    const step1 = moveOccurrenceOnce(base, '2026-01-04', '2026-01-05');
    const step2 = moveOccurrenceOnce(step1, '2026-01-05', '2026-01-06');
    expect(step2.moves).toEqual([{ from: '2026-01-04', to: '2026-01-06' }]);
    const step3 = moveOccurrenceOnce(step2, '2026-01-06', '2026-01-04');
    expect(step3.moves).toEqual([]);
  });
});

describe('schedule segment history (moveOccurrenceAndShift & updateTaskFrequency)', () => {
  it('shifts future occurrences forward while preserving past occurrences and doneDates', () => {
    let task = createTask({
      id: 't1',
      name: '洗濯',
      genreId: 'g1',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'shift',
      missedMode: 'carry',
    });
    // Complete Jan 1 and Jan 4
    task = completeTaskOnDate(task, '2026-01-01', 'once');
    task = completeTaskOnDate(task, '2026-01-04', 'once');

    // Shift Jan 7 -> Jan 9
    const shifted = moveOccurrenceAndShift(task, '2026-01-07', '2026-01-09');
    expect(getScheduledDates(shifted, '2026-01-01', '2026-01-16')).toEqual([
      '2026-01-01',
      '2026-01-04',
      '2026-01-09',
      '2026-01-12',
      '2026-01-15',
    ]);
    expect(shifted.doneDates).toEqual(['2026-01-01', '2026-01-04']);
  });

  it('shifts future occurrences backward without disturbing earlier history', () => {
    const task = createTask({
      id: 't1',
      name: '洗濯',
      genreId: 'g1',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'shift',
      missedMode: 'carry',
    });
    // Shift Jan 7 -> Jan 6
    const shifted = moveOccurrenceAndShift(task, '2026-01-07', '2026-01-06');
    expect(getScheduledDates(shifted, '2026-01-01', '2026-01-13')).toEqual([
      '2026-01-01',
      '2026-01-04',
      '2026-01-06',
      '2026-01-09',
      '2026-01-12',
    ]);

    // Shifting backward onto an already-scheduled past date (Jan 4) is blocked
    expect(canMoveOccurrenceAndShift(task, '2026-01-07', '2026-01-04')).toEqual({
      ok: false,
      reason: 'duplicate_date',
    });

    // Shifting forward onto a future scheduled date (Jan 10) is allowed and produces no duplicates
    const shiftedToNext = moveOccurrenceAndShift(task, '2026-01-07', '2026-01-10');
    expect(getScheduledDates(shiftedToNext, '2026-01-01', '2026-01-16')).toEqual([
      '2026-01-01',
      '2026-01-04',
      '2026-01-10',
      '2026-01-13',
      '2026-01-16',
    ]);
  });

  it('does not resurrect a pre-move ghost date when shifting a previously moved occurrence', () => {
    const task = createTask({
      id: 't1',
      name: '掃除',
      genreId: 'g1',
      count: 1,
      periodLength: 5,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'ask',
      missedMode: 'carry',
    });
    // Base: Jan 1, Jan 6, Jan 11
    const movedOnce = moveOccurrenceOnce(task, '2026-01-06', '2026-01-08');
    // Now shift Jan 8 -> Jan 10: Jan 6 MUST NOT reappear!
    const shifted = moveOccurrenceAndShift(movedOnce, '2026-01-08', '2026-01-10');
    expect(getScheduledDates(shifted, '2026-01-01', '2026-01-20')).toEqual([
      '2026-01-01',
      '2026-01-10',
      '2026-01-15',
      '2026-01-20',
    ]);
  });

  it('preserves old frequency history when updating task frequency', () => {
    const task = createTask({
      id: 't1',
      name: '筋トレ',
      genreId: 'g1',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'once',
      missedMode: 'carry',
    });
    // Old: Jan 1, Jan 4, Jan 7. Starting Jan 10, switch to every 5 days: Jan 10, Jan 15, Jan 20
    const updated = updateTaskFrequency(task, '2026-01-10', {
      count: 1,
      periodLength: 5,
      periodUnit: 'day',
    });
    expect(getScheduledDates(updated, '2026-01-01', '2026-01-20')).toEqual([
      '2026-01-01',
      '2026-01-04',
      '2026-01-07',
      '2026-01-10',
      '2026-01-15',
      '2026-01-20',
    ]);
  });

  it('marks missed, done, scheduled, and unplanned-done occurrences on calendar', () => {
    let task = createTask({
      id: 't1',
      name: '洗濯',
      genreId: 'g1',
      count: 1,
      periodLength: 5,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'once',
      missedMode: 'carry',
    });
    // Jan 1 done, Jan 6 missed, completed late on Jan 8 (once), Jan 11 scheduled
    task = completeTaskOnDate(task, '2026-01-01', 'once');
    task = completeTaskOnDate(task, '2026-01-08', 'once');

    const cal = getCalendarOccurrences(task, '2026-01-01', '2026-01-12', '2026-01-09');
    expect(cal).toEqual([
      {
        taskId: 't1',
        date: '2026-01-01',
        status: 'done',
        isMoved: false,
        originalDate: '2026-01-01',
        isUnplannedDone: false,
      },
      {
        taskId: 't1',
        date: '2026-01-06',
        status: 'missed',
        isMoved: false,
        originalDate: '2026-01-06',
        isUnplannedDone: false,
      },
      {
        taskId: 't1',
        date: '2026-01-08',
        status: 'done',
        isMoved: false,
        originalDate: '2026-01-08',
        isUnplannedDone: true,
      },
      {
        taskId: 't1',
        date: '2026-01-11',
        status: 'scheduled',
        isMoved: false,
        originalDate: '2026-01-11',
        isUnplannedDone: false,
      },
    ]);
  });
});
