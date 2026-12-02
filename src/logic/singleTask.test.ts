import { describe, expect, it } from 'vitest';
import { parseAndValidateBackup, serializeBackup, BACKUP_APP_ID, BACKUP_VERSION } from '../db/backup';
import { DEFAULT_SETTINGS } from '../db/defaults';
import {
  buildNotificationDaysMap,
  completeTaskOnDate,
  createSingleTask,
  formatTaskScheduleLabel,
  getCompletionShiftDecision,
  getScheduledDates,
  getTodayTaskItem,
  isSingleTask,
  planOccurrenceMove,
  updateSingleTaskDate,
} from './index';

describe('single (one-time) tasks', () => {
  it('generates only the single scheduled date and formats label as 単発', () => {
    const event = createSingleTask({
      id: 'single-1',
      name: '歯医者に行く',
      genreId: 'genre-health',
      date: '2026-12-10',
      missedMode: 'carry',
    });

    expect(isSingleTask(event)).toBe(true);
    expect(formatTaskScheduleLabel(event)).toBe('単発');
    expect(getScheduledDates(event, '2026-12-01', '2026-12-31')).toEqual(['2026-12-10']);
  });

  it('carries over when missedMode is carry and completes without shift choice', () => {
    const event = createSingleTask({
      id: 'single-carry',
      name: '書類を提出',
      genreId: 'genre-work',
      date: '2026-12-05',
      missedMode: 'carry',
    });

    const overdue = getTodayTaskItem(event, '2026-12-07');
    expect(overdue).not.toBeNull();
    expect(overdue?.kind).toBe('overdue');
    expect(overdue?.scheduledDate).toBe('2026-12-05');
    expect(overdue?.requiresShiftChoiceOnComplete).toBe(false);
    expect(getCompletionShiftDecision(event, '2026-12-07', true)).toBe('once');

    const completed = completeTaskOnDate(event, '2026-12-07', 'once');
    expect(getTodayTaskItem(completed, '2026-12-07')?.completed).toBe(true);
    // Once completed, it no longer carries over on subsequent days
    expect(getTodayTaskItem(completed, '2026-12-08')).toBeNull();
  });

  it('drops on subsequent days when missedMode is drop', () => {
    const event = createSingleTask({
      id: 'single-drop',
      name: 'タイムセール確認',
      genreId: 'genre-life',
      date: '2026-12-05',
      missedMode: 'drop',
    });

    expect(getTodayTaskItem(event, '2026-12-05')?.kind).toBe('scheduled');
    expect(getTodayTaskItem(event, '2026-12-06')).toBeNull();
  });

  it('moves directly without ask dialog even when moved to an earlier date', () => {
    const event = createSingleTask({
      id: 'single-move',
      name: 'ミーティング',
      genreId: 'genre-work',
      date: '2026-12-15',
      missedMode: 'carry',
    });

    const plan = planOccurrenceMove(event, '2026-12-15', '2026-12-10');
    expect(plan.kind).toBe('execute');
    if (plan.kind !== 'execute') return;

    expect(plan.mode).toBe('once');
    expect(getScheduledDates(plan.nextTask, '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-10',
    ]);
    // Works properly on Today view after moving backward
    expect(getTodayTaskItem(plan.nextTask, '2026-12-10')?.kind).toBe('scheduled');
  });

  it('does not re-appear or notify on original date after early completion', () => {
    const event = createSingleTask({
      id: 'single-early',
      name: '家賃振込',
      genreId: 'genre-life',
      date: '2026-12-10',
      missedMode: 'carry',
    });

    const beforeDone = buildNotificationDaysMap([event], '2026-12-08', 10);
    expect(beforeDone['2026-12-10']).toContain('家賃振込');

    const completedEarly = completeTaskOnDate(event, '2026-12-08', 'once');
    expect(getTodayTaskItem(completedEarly, '2026-12-10')).toBeNull();
    expect(getTodayTaskItem(completedEarly, '2026-12-11')).toBeNull();

    const afterDone = buildNotificationDaysMap([completedEarly], '2026-12-08', 10);
    expect(afterDone['2026-12-10']).toBeUndefined();
  });

  it('updates single task date cleanly via updateSingleTaskDate', () => {
    const event = createSingleTask({
      id: 'single-edit',
      name: '美容院',
      genreId: 'genre-life',
      date: '2026-12-12',
      missedMode: 'drop',
    });

    const updated = updateSingleTaskDate(event, '2026-12-20');
    expect(getScheduledDates(updated, '2026-12-01', '2026-12-31')).toEqual(['2026-12-20']);
  });

  it('round-trips single tasks through JSON backup validation', () => {
    const event = createSingleTask({
      id: 'single-bak',
      name: '免許更新',
      genreId: 'genre-life',
      date: '2026-12-22',
      missedMode: 'carry',
    });

    const raw = serializeBackup({
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-03T00:00:00.000Z',
      data: {
        genres: [{ id: 'genre-life', name: '生活', color: '#0f766e' }],
        tasks: [event],
        settings: DEFAULT_SETTINGS,
      },
    });

    const parsed = parseAndValidateBackup(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.backup.data.tasks[0].kind).toBe('single');
    expect(parsed.backup.data.tasks[0].schedules[0].anchorDate).toBe('2026-12-22');
  });
});
