import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../db/defaults';
import { completeTaskOnDate, createTask, deleteOccurrenceOnce } from './mutations';
import {
  buildNotificationDaysMap,
  buildNotificationSyncPayload,
  formatSummaryNotification,
} from './notifications';

describe('summary notifications builder (60-day horizon)', () => {
  it('formats summary messages according to F7 spec', () => {
    expect(formatSummaryNotification([])).toBeNull();
    expect(formatSummaryNotification(['洗濯機を回す'])).toBe(
      '今日は『洗濯機を回す』の日です',
    );
    expect(formatSummaryNotification(['洗濯機を回す', '筋トレ'])).toBe(
      '今日は『洗濯機を回す』『筋トレ』の日です',
    );
  });

  it('excludes completed tasks, skipped dates, and task-free days', () => {
    let laundry = createTask({
      id: 't1',
      name: '洗濯機を回す',
      genreId: 'g1',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'ask',
      missedMode: 'carry',
    });
    // Complete today (Dec 2) and skip Dec 5
    laundry = completeTaskOnDate(laundry, '2026-12-02', 'once');
    laundry = deleteOccurrenceOnce(laundry, '2026-12-05');

    const workout = createTask({
      id: 't2',
      name: '筋トレ',
      genreId: 'g2',
      count: 1,
      periodLength: 4,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
    });

    const days = buildNotificationDaysMap([laundry, workout], '2026-12-02', 10);

    // Today: laundry is done, only workout remains
    expect(days['2026-12-02']).toBe('今日は『筋トレ』の日です');
    // Task-free days must be omitted
    expect(days['2026-12-03']).toBeUndefined();
    expect(days['2026-12-04']).toBeUndefined();
    // Dec 5: laundry was skipped -> omitted
    expect(days['2026-12-05']).toBeUndefined();
    // Dec 6: workout
    expect(days['2026-12-06']).toBe('今日は『筋トレ』の日です');
    // Dec 8: laundry
    expect(days['2026-12-08']).toBe('今日は『洗濯機を回す』の日です');
    // Dec 10: workout
    expect(days['2026-12-10']).toBe('今日は『筋トレ』の日です');
    // Dec 11: laundry (within 10 days: Dec 2 .. Dec 11)
    expect(days['2026-12-11']).toBe('今日は『洗濯機を回す』の日です');
    // Outside 10-day horizon
    expect(days['2026-12-12']).toBeUndefined();
  });

  it('includes overdue carry-over tasks on today without spamming future non-scheduled days', () => {
    const overdueCarry = createTask({
      id: 't1',
      name: 'ゴミ出し',
      genreId: 'g1',
      count: 1,
      periodLength: 5,
      periodUnit: 'day',
      startDate: '2026-12-01', // missed yesterday
      shiftMode: 'ask',
      missedMode: 'carry',
    });

    const days = buildNotificationDaysMap([overdueCarry], '2026-12-02', 8);
    expect(days['2026-12-02']).toBe('今日は『ゴミ出し』の日です');
    expect(days['2026-12-03']).toBeUndefined();
    expect(days['2026-12-04']).toBeUndefined();
    expect(days['2026-12-05']).toBeUndefined();
    expect(days['2026-12-06']).toBe('今日は『ゴミ出し』の日です');
  });

  it('builds a full 60-day sync payload with settings metadata', () => {
    const daily = createTask({
      id: 't1',
      name: 'ストレッチ',
      genreId: 'g1',
      count: 1,
      periodLength: 1,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
    });

    const payload = buildNotificationSyncPayload(
      [daily],
      {
        ...DEFAULT_SETTINGS,
        notifyEnabled: true,
        notifyTime: '07:30',
        ntfyTopic: 'meguri-test-topic',
      },
      '2026-12-02',
      '2026-12-02T00:00:00.000Z',
    );

    expect(payload.enabled).toBe(true);
    expect(payload.notifyTime).toBe('07:30');
    expect(payload.timezone).toBe('Asia/Tokyo');
    expect(payload.ntfyTopic).toBe('meguri-test-topic');
    expect(Object.keys(payload.days)).toHaveLength(60);
  });
});
