import { describe, expect, it } from 'vitest';
import {
  completeTaskOnDate,
  createTask,
  deleteFromDateOnward,
  deleteOccurrenceOnce,
  moveOccurrenceAndShift,
  moveOccurrenceOnce,
} from './mutations';
import { planOccurrenceMove } from './occurrenceActions';
import { getScheduledDates } from './scheduler';

describe('occurrenceActions integration (move & 3-stage delete)', () => {
  const baseTask = createTask({
    id: 't1',
    name: '洗濯機を回す',
    genreId: 'genre-housework',
    count: 1,
    periodLength: 3,
    periodUnit: 'day',
    startDate: '2026-12-01',
    shiftMode: 'ask',
    missedMode: 'carry',
  });
  // Base dates: Dec 1, Dec 4, Dec 7, Dec 10, Dec 13...

  it('asks for 2-way choice when shiftMode is ask and both once & shift are valid', () => {
    const plan = planOccurrenceMove(baseTask, '2026-12-07', '2026-12-08');
    expect(plan).toEqual({
      kind: 'ask',
      canOnce: true,
      onceError: null,
      canShift: true,
      shiftError: null,
    });
  });

  it('allows shift but blocks once when moving forward onto an existing future occurrence', () => {
    const plan = planOccurrenceMove(baseTask, '2026-12-07', '2026-12-10');
    expect(plan.kind).toBe('ask');
    if (plan.kind === 'ask') {
      expect(plan.canOnce).toBe(false);
      expect(plan.onceError).toContain('すでに同じタスクの予定');
      expect(plan.canShift).toBe(true);
    }
  });

  it('executes immediately for once/shift modes and blocks duplicate in once mode', () => {
    const onceTask = { ...baseTask, shiftMode: 'once' as const };
    const okOnce = planOccurrenceMove(onceTask, '2026-12-07', '2026-12-08');
    expect(okOnce.kind).toBe('execute');
    if (okOnce.kind === 'execute') {
      expect(okOnce.mode).toBe('once');
      expect(getScheduledDates(okOnce.nextTask, '2026-12-01', '2026-12-14')).toEqual([
        '2026-12-01',
        '2026-12-04',
        '2026-12-08',
        '2026-12-10',
        '2026-12-13',
      ]);
    }

    const dupOnce = planOccurrenceMove(onceTask, '2026-12-07', '2026-12-10');
    expect(dupOnce.kind).toBe('blocked');

    const shiftTask = { ...baseTask, shiftMode: 'shift' as const };
    const completedPast = completeTaskOnDate(shiftTask, '2026-12-01', 'once');
    const okShift = planOccurrenceMove(completedPast, '2026-12-07', '2026-12-09');
    expect(okShift.kind).toBe('execute');
    if (okShift.kind === 'execute') {
      expect(okShift.mode).toBe('shift');
      expect(getScheduledDates(okShift.nextTask, '2026-12-01', '2026-12-16')).toEqual([
        '2026-12-01',
        '2026-12-04',
        '2026-12-09',
        '2026-12-12',
        '2026-12-15',
      ]);
      expect(okShift.nextTask.doneDates).toEqual(['2026-12-01']);
    }
  });

  it('preserves past completion & skip history across combined move, shift, and 3-stage delete', () => {
    let task = completeTaskOnDate(baseTask, '2026-12-01', 'once');
    task = deleteOccurrenceOnce(task, '2026-12-04');
    task = moveOccurrenceOnce(task, '2026-12-07', '2026-12-08');
    task = moveOccurrenceAndShift(task, '2026-12-10', '2026-12-12');
    task = deleteFromDateOnward(task, '2026-12-18');

    expect(getScheduledDates(task, '2026-12-01', '2026-12-25')).toEqual([
      '2026-12-01',
      '2026-12-08',
      '2026-12-12',
      '2026-12-15',
    ]);
    expect(task.doneDates).toEqual(['2026-12-01']);
  });
});
