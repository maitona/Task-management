import { describe, expect, it } from 'vitest';
import {
  BACKUP_APP_ID,
  BACKUP_VERSION,
  parseAndValidateBackup,
  serializeBackup,
} from '../db/backup';
import { DEFAULT_SETTINGS } from '../db/defaults';
import {
  completeTaskOnDate,
  createSingleTask,
  createTask,
  deleteOccurrenceOnce,
} from './mutations';
import {
  buildNotificationDaysMap,
  buildNotificationSlotsMap,
  buildNotificationSyncPayload,
  formatCustomTimeNotification,
  formatCustomWithRemindNotification,
  formatRemindNotification,
  formatSummaryNotification,
  pickNextRemindTime,
} from './notifications';

describe('summary notifications builder (60-day horizon)', () => {
  it('formats summary, custom-time, reminder, and merged messages', () => {
    expect(formatSummaryNotification([])).toBeNull();
    expect(formatSummaryNotification(['洗濯機を回す'])).toBe(
      '今日は『洗濯機を回す』の日です',
    );
    expect(formatSummaryNotification(['洗濯機を回す', '筋トレ'])).toBe(
      '今日は『洗濯機を回す』『筋トレ』の日です',
    );

    expect(formatCustomTimeNotification([])).toBeNull();
    expect(formatCustomTimeNotification(['筋トレ'])).toBe('『筋トレ』の時間です');
    expect(formatCustomTimeNotification(['筋トレ', '書類確認'])).toBe(
      '『筋トレ』『書類確認』の時間です',
    );

    expect(formatRemindNotification([])).toBeNull();
    expect(formatRemindNotification(['洗濯機を回す', '筋トレ'])).toBe(
      '未完了のタスクがあります：『洗濯機を回す』『筋トレ』',
    );

    expect(
      formatCustomWithRemindNotification(['筋トレ'], ['洗濯機を回す', '筋トレ']),
    ).toBe('『筋トレ』の時間です（未完了：『洗濯機を回す』『筋トレ』）');
    expect(formatCustomWithRemindNotification(['筋トレ'], ['筋トレ'])).toBe(
      '『筋トレ』の時間です',
    );

    expect(pickNextRemindTime([], '07:30')).toBe('12:00');
    expect(pickNextRemindTime(['12:00'], '07:30')).toBe('18:00');
    expect(pickNextRemindTime(['12:00'], '18:00')).toBe('21:00');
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

  it('builds a full 60-day sync payload with settings metadata and remindTimes', () => {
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
        remindTimes: ['12:00', '20:00'],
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
    expect(Object.keys(payload.slots)).toHaveLength(60);
    expect(payload.slots['2026-12-02']).toEqual({
      '07:30': '今日は『ストレッチ』の日です',
      '12:00': '未完了のタスクがあります：『ストレッチ』',
      '20:00': '未完了のタスクがあります：『ストレッチ』',
    });
  });

  it('includes custom-time tasks in the global summary AND notifies them at their custom time, while excluding muted tasks', () => {
    const morningDefault = createTask({
      id: 't-default',
      name: '洗濯機を回す',
      genreId: 'g1',
      count: 1,
      periodLength: 2,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
    });

    const muted = createTask({
      id: 't-muted',
      name: '観葉植物の水やり',
      genreId: 'g1',
      count: 1,
      periodLength: 1,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
      notifyEnabled: false,
    });

    const nightCustom = createTask({
      id: 't-night',
      name: '筋トレ',
      genreId: 'g2',
      count: 1,
      periodLength: 2,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
      notifyEnabled: true,
      notifyTime: '21:00',
    });

    const singleNight = createSingleTask({
      id: 't-single-night',
      name: '書類確認',
      genreId: 'g2',
      date: '2026-12-02',
      missedMode: 'carry',
      notifyEnabled: true,
      notifyTime: '21:00',
    });

    const slots = buildNotificationSlotsMap(
      [morningDefault, muted, nightCustom, singleNight],
      '07:30',
      '2026-12-02',
      5,
    );

    // Muted task never appears (Dec 3 has only muted task)
    expect(slots['2026-12-03']).toBeUndefined();
    // Global summary includes all enabled tasks (default + custom); custom slot fires additionally
    expect(slots['2026-12-02']).toEqual({
      '07:30': '今日は『洗濯機を回す』『筋トレ』『書類確認』の日です',
      '21:00': '『筋トレ』『書類確認』の時間です',
    });
    expect(slots['2026-12-04']).toEqual({
      '07:30': '今日は『洗濯機を回す』『筋トレ』の日です',
      '21:00': '『筋トレ』の時間です',
    });

    // Round-trip through JSON backup including remindTimes
    const raw = serializeBackup({
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-02T00:00:00.000Z',
      data: {
        genres: [{ id: 'g1', name: '家事', color: '#0f766e' }],
        tasks: [muted, nightCustom],
        settings: {
          ...DEFAULT_SETTINGS,
          remindTimes: ['12:00', '20:00'],
        },
      },
    });
    const parsed = parseAndValidateBackup(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.backup.data.tasks[0].notifyEnabled).toBe(false);
    expect(parsed.backup.data.tasks[1].notifyTime).toBe('21:00');
    expect(parsed.backup.data.settings.remindTimes).toEqual(['12:00', '20:00']);
  });

  it('reminds uncompleted tasks before and after custom times, drops completed tasks, and merges overlapping slots', () => {
    const laundry = createTask({
      id: 't-laundry',
      name: '洗濯機を回す',
      genreId: 'g1',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
    });

    const workout = createTask({
      id: 't-workout',
      name: '筋トレ',
      genreId: 'g2',
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
      notifyEnabled: true,
      notifyTime: '18:00',
    });

    const muted = createTask({
      id: 't-muted',
      name: '静音タスク',
      genreId: 'g1',
      count: 1,
      periodLength: 1,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
      notifyEnabled: false,
    });

    // Reminders at:
    // - 07:30 (same as summary -> merged into single summary)
    // - 12:00 (before workout's 18:00 custom time -> still includes workout)
    // - 18:00 (coincides with workout's 18:00 custom time -> merged with uncompleted list)
    // - 21:00 (after workout's 18:00 custom time -> still includes workout; duplicate 21:00 deduped)
    const slots = buildNotificationSlotsMap(
      [laundry, workout, muted],
      '07:30',
      '2026-12-02',
      2,
      ['07:30', '12:00', '18:00', '21:00', '21:00'],
    );

    expect(slots['2026-12-02']).toEqual({
      '07:30': '今日は『洗濯機を回す』『筋トレ』の日です',
      '12:00': '未完了のタスクがあります：『洗濯機を回す』『筋トレ』',
      '18:00': '『筋トレ』の時間です（未完了：『洗濯機を回す』『筋トレ』）',
      '21:00': '未完了のタスクがあります：『洗濯機を回す』『筋トレ』',
    });
    // Next day has only muted task -> no reminders emitted
    expect(slots['2026-12-03']).toBeUndefined();

    // After completing laundry, only workout remains; at 18:00 custom+remind shows concise custom message without redundancy
    const laundryDone = completeTaskOnDate(laundry, '2026-12-02', 'once');
    const afterLaundryDone = buildNotificationSlotsMap(
      [laundryDone, workout, muted],
      '07:30',
      '2026-12-02',
      1,
      ['12:00', '18:00', '21:00'],
    );
    expect(afterLaundryDone['2026-12-02']).toEqual({
      '07:30': '今日は『筋トレ』の日です',
      '12:00': '未完了のタスクがあります：『筋トレ』',
      '18:00': '『筋トレ』の時間です',
      '21:00': '未完了のタスクがあります：『筋トレ』',
    });

    // After completing all tasks, no notifications remain for today
    const workoutDone = completeTaskOnDate(workout, '2026-12-02', 'once');
    const afterAllDone = buildNotificationSlotsMap(
      [laundryDone, workoutDone, muted],
      '07:30',
      '2026-12-02',
      1,
      ['12:00', '18:00', '21:00'],
    );
    expect(afterAllDone['2026-12-02']).toBeUndefined();
  });

  it('merges custom time equal to global summary time into one summary slot without duplicating task names', () => {
    const taskA = createTask({
      id: 't-a',
      name: '朝の体操',
      genreId: 'g1',
      count: 1,
      periodLength: 1,
      periodUnit: 'day',
      startDate: '2026-12-02',
      shiftMode: 'once',
      missedMode: 'drop',
      notifyEnabled: true,
      notifyTime: '07:30',
    });

    const slots = buildNotificationSlotsMap([taskA], '07:30', '2026-12-02', 1, []);
    expect(slots['2026-12-02']).toEqual({
      '07:30': '今日は『朝の体操』の日です',
    });
  });

  it('validates remindTimes in backup JSON (backward-compatible default and rejection of invalid values)', () => {
    // Legacy backup without remindTimes defaults to []
    const legacyJson = JSON.stringify({
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-02T00:00:00.000Z',
      data: {
        genres: [{ id: 'g1', name: '家事', color: '#0f766e' }],
        tasks: [],
        settings: {
          notifyTime: '07:30',
          defaultShiftMode: 'ask',
          defaultMissedMode: 'carry',
          notifyEnabled: true,
          workerUrl: '',
          workerToken: '',
          ntfyTopic: '',
        },
      },
    });
    const legacyParsed = parseAndValidateBackup(legacyJson);
    expect(legacyParsed.ok).toBe(true);
    if (legacyParsed.ok) {
      expect(legacyParsed.backup.data.settings.remindTimes).toEqual([]);
    }

    // Invalid time format rejected
    const badTimeJson = JSON.stringify({
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-02T00:00:00.000Z',
      data: {
        genres: [{ id: 'g1', name: '家事', color: '#0f766e' }],
        tasks: [],
        settings: {
          ...DEFAULT_SETTINGS,
          remindTimes: ['25:00'],
        },
      },
    });
    expect(parseAndValidateBackup(badTimeJson).ok).toBe(false);

    // More than 5 reminders rejected
    const tooManyJson = JSON.stringify({
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-02T00:00:00.000Z',
      data: {
        genres: [{ id: 'g1', name: '家事', color: '#0f766e' }],
        tasks: [],
        settings: {
          ...DEFAULT_SETTINGS,
          remindTimes: ['10:00', '12:00', '14:00', '16:00', '18:00', '20:00'],
        },
      },
    });
    expect(parseAndValidateBackup(tooManyJson).ok).toBe(false);
  });
});
