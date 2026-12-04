import { parseDate } from '../logic/dateUtils';
import { MAX_REMIND_COUNT } from '../logic/notifications';
import type {
  AccentColorId,
  AppIconId,
  DateString,
  Genre,
  MissedMode,
  PeriodUnit,
  ScheduleSegment,
  Settings,
  ShiftMode,
  Task,
  TaskKind,
  TaskMove,
  ThemeMode,
} from '../types/domain';
import { db as defaultDb, type MeguriDatabase } from './database';
import { DEFAULT_SETTINGS } from './defaults';
import { loadAllData } from './repository';

export const BACKUP_APP_ID = 'meguri' as const;
export const BACKUP_VERSION = 1 as const;

export interface MeguriBackup {
  app: typeof BACKUP_APP_ID;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  data: {
    genres: Genre[];
    tasks: Task[];
    settings: Settings;
  };
}

export interface ExportBackupOptions {
  /** Whether to include workerUrl / workerToken / ntfyTopic in the export (default: true) */
  includeNotificationSecrets?: boolean;
  exportedAt?: string;
}

export type ParseBackupResult =
  | { ok: true; backup: MeguriBackup }
  | { ok: false; error: string };

const PERIOD_UNITS = new Set<PeriodUnit>(['day', 'week', 'month']);
const TASK_KINDS = new Set<TaskKind>(['recurring', 'single']);
const SHIFT_MODES = new Set<ShiftMode>(['once', 'shift', 'ask']);
const MISSED_MODES = new Set<MissedMode>(['carry', 'drop']);
const THEME_MODES = new Set<ThemeMode>(['system', 'light', 'dark']);
const ACCENT_COLORS = new Set<AccentColorId>([
  'teal',
  'lightgreen',
  'sky',
  'blue',
  'purple',
  'pink',
  'orange',
  'yellow',
  'slate',
]);
const APP_ICONS = new Set<AppIconId>(['classic', 'leaf', 'wave']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidDateString(value: unknown): value is DateString {
  if (typeof value !== 'string') {
    return false;
  }
  try {
    parseDate(value);
    return true;
  } catch {
    return false;
  }
}

function isValidTimeString(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function validateGenre(raw: unknown, index: number): Genre | string {
  if (!isRecord(raw)) {
    return `ジャンル[${index}]の形式が不正です。`;
  }
  if (!isNonEmptyString(raw.id) || !isNonEmptyString(raw.name) || !isNonEmptyString(raw.color)) {
    return `ジャンル[${index}]に必須項目（id / name / color）が不足しています。`;
  }
  return {
    id: raw.id,
    name: raw.name,
    color: raw.color,
  };
}

function validateScheduleSegment(raw: unknown, taskIndex: number, segIndex: number): ScheduleSegment | string {
  if (!isRecord(raw)) {
    return `タスク[${taskIndex}]のスケジュール区間[${segIndex}]が不正です。`;
  }
  if (!isValidDateString(raw.anchorDate) || !isValidDateString(raw.activeFrom)) {
    return `タスク[${taskIndex}]のスケジュール区間[${segIndex}]の日付が不正です。`;
  }
  if (raw.activeUntil !== undefined && raw.activeUntil !== null && !isValidDateString(raw.activeUntil)) {
    return `タスク[${taskIndex}]のスケジュール区間[${segIndex}]の activeUntil が不正です。`;
  }

  const seg: ScheduleSegment = {
    anchorDate: raw.anchorDate,
    activeFrom: raw.activeFrom,
    activeUntil: raw.activeUntil ?? null,
  };

  if (raw.count !== undefined) {
    if (typeof raw.count !== 'number' || !Number.isFinite(raw.count) || raw.count < 1) {
      return `タスク[${taskIndex}]のスケジュール区間[${segIndex}]の count が不正です。`;
    }
    seg.count = Math.trunc(raw.count);
  }
  if (raw.periodLength !== undefined) {
    if (typeof raw.periodLength !== 'number' || !Number.isFinite(raw.periodLength) || raw.periodLength < 1) {
      return `タスク[${taskIndex}]のスケジュール区間[${segIndex}]の periodLength が不正です。`;
    }
    seg.periodLength = Math.trunc(raw.periodLength);
  }
  if (raw.periodUnit !== undefined) {
    if (!PERIOD_UNITS.has(raw.periodUnit as PeriodUnit)) {
      return `タスク[${taskIndex}]のスケジュール区間[${segIndex}]の periodUnit が不正です。`;
    }
    seg.periodUnit = raw.periodUnit as PeriodUnit;
  }

  return seg;
}

function validateTask(raw: unknown, index: number): Task | string {
  if (!isRecord(raw)) {
    return `タスク[${index}]の形式が不正です。`;
  }
  if (!isNonEmptyString(raw.id) || !isNonEmptyString(raw.name) || !isNonEmptyString(raw.genreId)) {
    return `タスク[${index}]に必須項目（id / name / genreId）が不足しています。`;
  }
  if (raw.kind !== undefined && !TASK_KINDS.has(raw.kind as TaskKind)) {
    return `タスク[${index}]の種別（kind）が不正です。`;
  }
  if (typeof raw.count !== 'number' || !Number.isFinite(raw.count) || raw.count < 1) {
    return `タスク[${index}]の回数（count）が不正です。`;
  }
  if (typeof raw.periodLength !== 'number' || !Number.isFinite(raw.periodLength) || raw.periodLength < 1) {
    return `タスク[${index}]の期間（periodLength）が不正です。`;
  }
  if (!PERIOD_UNITS.has(raw.periodUnit as PeriodUnit)) {
    return `タスク[${index}]の期間単位（periodUnit）が不正です。`;
  }
  if (!SHIFT_MODES.has(raw.shiftMode as ShiftMode)) {
    return `タスク[${index}]の shiftMode が不正です。`;
  }
  if (!MISSED_MODES.has(raw.missedMode as MissedMode)) {
    return `タスク[${index}]の missedMode が不正です。`;
  }
  if (raw.notifyEnabled !== undefined && typeof raw.notifyEnabled !== 'boolean') {
    return `タスク[${index}]の通知設定（notifyEnabled）が不正です。`;
  }
  if (
    raw.notifyTime !== undefined &&
    raw.notifyTime !== null &&
    !isValidTimeString(raw.notifyTime)
  ) {
    return `タスク[${index}]の通知時刻（notifyTime）は HH:MM 形式で指定してください。`;
  }
  if (raw.endDate !== null && !isValidDateString(raw.endDate)) {
    return `タスク[${index}]の endDate が不正です。`;
  }
  if (!Array.isArray(raw.schedules)) {
    return `タスク[${index}]の schedules が配列ではありません。`;
  }

  const schedules: ScheduleSegment[] = [];
  for (let i = 0; i < raw.schedules.length; i++) {
    const seg = validateScheduleSegment(raw.schedules[i], index, i);
    if (typeof seg === 'string') {
      return seg;
    }
    schedules.push(seg);
  }

  if (!Array.isArray(raw.skipDates) || !raw.skipDates.every(isValidDateString)) {
    return `タスク[${index}]の skipDates に不正な日付が含まれています。`;
  }
  if (!Array.isArray(raw.doneDates) || !raw.doneDates.every(isValidDateString)) {
    return `タスク[${index}]の doneDates に不正な日付が含まれています。`;
  }
  if (!Array.isArray(raw.moves)) {
    return `タスク[${index}]の moves が配列ではありません。`;
  }

  const moves: TaskMove[] = [];
  for (let i = 0; i < raw.moves.length; i++) {
    const m = raw.moves[i];
    if (!isRecord(m) || !isValidDateString(m.from) || !isValidDateString(m.to)) {
      return `タスク[${index}]の moves[${i}] が不正です。`;
    }
    moves.push({ from: m.from, to: m.to });
  }

  return {
    id: raw.id,
    name: raw.name,
    genreId: raw.genreId,
    ...(raw.kind !== undefined ? { kind: raw.kind as TaskKind } : {}),
    count: Math.trunc(raw.count),
    periodLength: Math.trunc(raw.periodLength),
    periodUnit: raw.periodUnit as PeriodUnit,
    schedules,
    endDate: raw.endDate,
    skipDates: [...raw.skipDates],
    moves,
    doneDates: [...raw.doneDates],
    shiftMode: raw.shiftMode as ShiftMode,
    missedMode: raw.missedMode as MissedMode,
    ...(raw.notifyEnabled !== undefined ? { notifyEnabled: raw.notifyEnabled } : {}),
    ...(raw.notifyTime !== undefined
      ? { notifyTime: raw.notifyTime as string | null }
      : {}),
  };
}

function validateSettings(raw: unknown): Settings | string {
  if (!isRecord(raw)) {
    return '設定（settings）の形式が不正です。';
  }

  const notifyTime =
    raw.notifyTime === undefined ? DEFAULT_SETTINGS.notifyTime : raw.notifyTime;
  if (!isValidTimeString(notifyTime)) {
    return '通知時刻（notifyTime）は HH:MM 形式で指定してください。';
  }

  let remindTimes: string[] = [];
  if (raw.remindTimes !== undefined) {
    if (!Array.isArray(raw.remindTimes)) {
      return 'リマインド時刻（remindTimes）の形式が不正です。';
    }
    if (raw.remindTimes.length > MAX_REMIND_COUNT) {
      return `リマインド回数は最大 ${MAX_REMIND_COUNT} 回までです。`;
    }
    if (!raw.remindTimes.every(isValidTimeString)) {
      return 'リマインド時刻（remindTimes）は HH:MM 形式で指定してください。';
    }
    remindTimes = [...raw.remindTimes];
  }

  const defaultShiftMode =
    raw.defaultShiftMode === undefined
      ? DEFAULT_SETTINGS.defaultShiftMode
      : raw.defaultShiftMode;
  if (!SHIFT_MODES.has(defaultShiftMode as ShiftMode)) {
    return '既定の移動ルール（defaultShiftMode）が不正です。';
  }

  const defaultMissedMode =
    raw.defaultMissedMode === undefined
      ? DEFAULT_SETTINGS.defaultMissedMode
      : raw.defaultMissedMode;
  if (!MISSED_MODES.has(defaultMissedMode as MissedMode)) {
    return '既定の未実施ルール（defaultMissedMode）が不正です。';
  }

  const notifyEnabled =
    raw.notifyEnabled === undefined
      ? DEFAULT_SETTINGS.notifyEnabled
      : raw.notifyEnabled;
  if (typeof notifyEnabled !== 'boolean') {
    return '通知の有効設定（notifyEnabled）が不正です。';
  }

  const workerUrl =
    raw.workerUrl === undefined ? DEFAULT_SETTINGS.workerUrl : raw.workerUrl;
  const workerToken =
    raw.workerToken === undefined ? DEFAULT_SETTINGS.workerToken : raw.workerToken;
  const ntfyTopic =
    raw.ntfyTopic === undefined ? DEFAULT_SETTINGS.ntfyTopic : raw.ntfyTopic;

  if (
    typeof workerUrl !== 'string' ||
    typeof workerToken !== 'string' ||
    typeof ntfyTopic !== 'string'
  ) {
    return '通知連携設定（workerUrl / workerToken / ntfyTopic）は文字列である必要があります。';
  }

  const theme =
    raw.theme === undefined ? (DEFAULT_SETTINGS.theme ?? 'system') : raw.theme;
  if (!THEME_MODES.has(theme as ThemeMode)) {
    return 'テーマ設定（theme）が不正です。';
  }

  const accentColor =
    raw.accentColor === undefined
      ? (DEFAULT_SETTINGS.accentColor ?? 'teal')
      : raw.accentColor;
  if (!ACCENT_COLORS.has(accentColor as AccentColorId)) {
    return 'カラー設定（accentColor）が不正です。';
  }

  const appIcon =
    raw.appIcon === undefined ? (DEFAULT_SETTINGS.appIcon ?? 'classic') : raw.appIcon;
  if (!APP_ICONS.has(appIcon as AppIconId)) {
    return 'アイコン設定（appIcon）が不正です。';
  }

  return {
    notifyTime,
    remindTimes,
    defaultShiftMode: defaultShiftMode as ShiftMode,
    defaultMissedMode: defaultMissedMode as MissedMode,
    notifyEnabled,
    workerUrl,
    workerToken,
    ntfyTopic,
    theme: theme as ThemeMode,
    accentColor: accentColor as AccentColorId,
    appIcon: appIcon as AppIconId,
  };
}

export async function exportBackup(
  database: MeguriDatabase = defaultDb,
  options: ExportBackupOptions = {},
): Promise<MeguriBackup> {
  const { tasks, genres, settings } = await loadAllData(database);
  const includeSecrets = options.includeNotificationSecrets ?? true;

  const baseSettings: Settings = {
    ...settings,
    remindTimes: [...(settings.remindTimes ?? [])],
  };

  const exportedSettings: Settings = includeSecrets
    ? baseSettings
    : {
        ...baseSettings,
        workerUrl: '',
        workerToken: '',
        ntfyTopic: '',
      };

  return {
    app: BACKUP_APP_ID,
    version: BACKUP_VERSION,
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    data: {
      genres: genres.map((g) => ({ ...g })),
      tasks: tasks.map((t) => ({
        ...t,
        schedules: t.schedules.map((s) => ({ ...s })),
        skipDates: [...t.skipDates],
        moves: t.moves.map((m) => ({ ...m })),
        doneDates: [...t.doneDates],
      })),
      settings: exportedSettings,
    },
  };
}

export function serializeBackup(backup: MeguriBackup): string {
  return JSON.stringify(backup, null, 2);
}

export async function exportBackupJson(
  database: MeguriDatabase = defaultDb,
  options: ExportBackupOptions = {},
): Promise<string> {
  const backup = await exportBackup(database, options);
  return serializeBackup(backup);
}

export function parseAndValidateBackup(rawJson: string): ParseBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      error: 'JSON ファイルの形式が正しくありません。',
    };
  }

  if (!isRecord(parsed)) {
    return {
      ok: false,
      error: 'バックアップデータのルート構造が不正です。',
    };
  }

  if (parsed.app !== BACKUP_APP_ID) {
    return {
      ok: false,
      error: '「めぐり」のバックアップファイルではありません。',
    };
  }

  if (parsed.version !== BACKUP_VERSION) {
    return {
      ok: false,
      error: `未対応のバックアップバージョンです（version: ${String(parsed.version)}）。`,
    };
  }

  if (!isRecord(parsed.data)) {
    return {
      ok: false,
      error: 'バックアップの data セクションが不足しています。',
    };
  }

  if (!Array.isArray(parsed.data.genres) || !Array.isArray(parsed.data.tasks)) {
    return {
      ok: false,
      error: 'バックアップの genres または tasks が配列ではありません。',
    };
  }

  const genres: Genre[] = [];
  for (let i = 0; i < parsed.data.genres.length; i++) {
    const genre = validateGenre(parsed.data.genres[i], i);
    if (typeof genre === 'string') {
      return { ok: false, error: genre };
    }
    genres.push(genre);
  }

  const tasks: Task[] = [];
  for (let i = 0; i < parsed.data.tasks.length; i++) {
    const task = validateTask(parsed.data.tasks[i], i);
    if (typeof task === 'string') {
      return { ok: false, error: task };
    }
    tasks.push(task);
  }

  const settings = validateSettings(parsed.data.settings);
  if (typeof settings === 'string') {
    return { ok: false, error: settings };
  }

  return {
    ok: true,
    backup: {
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt:
        typeof parsed.exportedAt === 'string'
          ? parsed.exportedAt
          : new Date().toISOString(),
      data: {
        genres,
        tasks,
        settings,
      },
    },
  };
}

/**
 * Replaces all local IndexedDB data with the validated backup inside a single transaction.
 */
export async function importBackup(
  backup: MeguriBackup,
  database: MeguriDatabase = defaultDb,
): Promise<void> {
  await database.transaction(
    'rw',
    [database.tasks, database.genres, database.meta],
    async () => {
      await database.tasks.clear();
      await database.genres.clear();
      if (backup.data.genres.length > 0) {
        await database.genres.bulkPut(backup.data.genres);
      }
      if (backup.data.tasks.length > 0) {
        await database.tasks.bulkPut(backup.data.tasks);
      }
      await database.meta.put({
        key: 'settings',
        value: {
          ...DEFAULT_SETTINGS,
          ...backup.data.settings,
          remindTimes: [...(backup.data.settings.remindTimes ?? [])],
        },
      });
      await database.meta.put({
        key: 'initialized',
        value: true,
      });
    },
  );
}

export async function importBackupJson(
  rawJson: string,
  database: MeguriDatabase = defaultDb,
): Promise<{ ok: true; taskCount: number; genreCount: number } | { ok: false; error: string }> {
  const parsed = parseAndValidateBackup(rawJson);
  if (!parsed.ok) {
    return parsed;
  }
  await importBackup(parsed.backup, database);
  return {
    ok: true,
    taskCount: parsed.backup.data.tasks.length,
    genreCount: parsed.backup.data.genres.length,
  };
}
