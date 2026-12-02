import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  completeTaskOnDate,
  createTask,
  moveOccurrenceAndShift,
  moveOccurrenceOnce,
} from '../logic';
import {
  BACKUP_APP_ID,
  BACKUP_VERSION,
  exportBackupJson,
  importBackupJson,
  parseAndValidateBackup,
} from './backup';
import { MeguriDatabase } from './database';
import { DEFAULT_GENRES, DEFAULT_SETTINGS } from './defaults';
import {
  deleteGenre,
  deleteTask,
  ensureInitialized,
  getGenres,
  getSettings,
  getTasks,
  loadAllData,
  putGenre,
  putTask,
  saveSettings,
} from './repository';

const createdDbs: MeguriDatabase[] = [];

function createTestDb(suffix: string): MeguriDatabase {
  const testDb = new MeguriDatabase(`meguri-test-${suffix}-${Math.random()}`);
  createdDbs.push(testDb);
  return testDb;
}

afterEach(async () => {
  while (createdDbs.length > 0) {
    const testDb = createdDbs.pop()!;
    testDb.close();
    await testDb.delete();
  }
});

describe('IndexedDB repository (Dexie)', () => {
  it('seeds default genres and settings once on initial launch', async () => {
    const db = createTestDb('seed');
    const first = await loadAllData(db);

    expect(first.genres).toHaveLength(DEFAULT_GENRES.length);
    expect(first.tasks).toEqual([]);
    expect(first.settings).toEqual(DEFAULT_SETTINGS);

    // Delete a genre and verify ensureInitialized does not re-seed it
    await deleteGenre(DEFAULT_GENRES[0].id, undefined, db);
    await ensureInitialized(db);
    const afterGenres = await getGenres(db);
    expect(afterGenres).toHaveLength(DEFAULT_GENRES.length - 1);
  });

  it('persists tasks, genres, and settings with full CRUD and genre reassignment', async () => {
    const db = createTestDb('crud');
    await ensureInitialized(db);

    const customGenre = { id: 'genre-custom', name: '趣味', color: '#db2777' };
    await putGenre(customGenre, db);

    const task = createTask({
      id: 'task-1',
      name: '洗濯機を回す',
      genreId: customGenre.id,
      count: 1,
      periodLength: 3,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'ask',
      missedMode: 'carry',
    });
    await putTask(task, db);
    expect(await getTasks(db)).toEqual([task]);

    // Delete custom genre while reassigning tasks to housework
    await deleteGenre(customGenre.id, 'genre-housework', db);
    const reassignedTasks = await getTasks(db);
    expect(reassignedTasks[0].genreId).toBe('genre-housework');

    // Delete task
    await deleteTask(task.id, db);
    expect(await getTasks(db)).toEqual([]);

    // Save settings
    const nextSettings = {
      ...DEFAULT_SETTINGS,
      notifyTime: '08:15',
      notifyEnabled: true,
      workerUrl: 'https://example.workers.dev',
      workerToken: 'secret-token',
      ntfyTopic: 'meguri-random-topic',
    };
    await saveSettings(nextSettings, db);
    expect(await getSettings(db)).toEqual(nextSettings);
  });
});

describe('JSON backup export, validation, and import', () => {
  it('round-trips full tasks (with history, moves, completions), genres, and settings across DBs', async () => {
    const sourceDb = createTestDb('source');
    await ensureInitialized(sourceDb);

    let task = createTask({
      id: 'task-complex',
      name: 'エアコン掃除',
      genreId: 'genre-housework',
      count: 1,
      periodLength: 1,
      periodUnit: 'month',
      startDate: '2026-01-31',
      shiftMode: 'shift',
      missedMode: 'carry',
    });
    task = completeTaskOnDate(task, '2026-01-31', 'once');
    task = moveOccurrenceOnce(task, '2026-02-28', '2026-03-02');
    task = moveOccurrenceAndShift(task, '2026-03-31', '2026-04-02');
    await putTask(task, sourceDb);

    await saveSettings(
      {
        ...DEFAULT_SETTINGS,
        notifyTime: '07:45',
        defaultShiftMode: 'shift',
        notifyEnabled: true,
        workerUrl: 'https://worker.example',
        workerToken: 'tok-123',
        ntfyTopic: 'topic-xyz',
      },
      sourceDb,
    );

    const json = await exportBackupJson(sourceDb, {
      exportedAt: '2026-12-02T05:00:00.000Z',
    });

    // Import into a brand new DB
    const targetDb = createTestDb('target');
    const result = await importBackupJson(json, targetDb);
    expect(result).toEqual({
      ok: true,
      taskCount: 1,
      genreCount: DEFAULT_GENRES.length,
    });

    const sourceData = await loadAllData(sourceDb);
    const targetData = await loadAllData(targetDb);
    expect(targetData).toEqual(sourceData);
  });

  it('strips notification secrets when includeNotificationSecrets is false', async () => {
    const db = createTestDb('strip-secrets');
    await ensureInitialized(db);
    await saveSettings(
      {
        ...DEFAULT_SETTINGS,
        notifyEnabled: true,
        workerUrl: 'https://worker.example',
        workerToken: 'secret-token',
        ntfyTopic: 'secret-topic',
      },
      db,
    );

    const json = await exportBackupJson(db, { includeNotificationSecrets: false });
    const parsed = parseAndValidateBackup(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.backup.data.settings.workerUrl).toBe('');
      expect(parsed.backup.data.settings.workerToken).toBe('');
      expect(parsed.backup.data.settings.ntfyTopic).toBe('');
      expect(parsed.backup.data.settings.notifyEnabled).toBe(true);
    }
  });

  it('rejects malformed backups and leaves existing IndexedDB data intact', async () => {
    const db = createTestDb('invalid-import');
    await ensureInitialized(db);
    const originalTask = createTask({
      id: 'keep-me',
      name: '既存タスク',
      genreId: 'genre-housework',
      count: 1,
      periodLength: 2,
      periodUnit: 'day',
      startDate: '2026-01-01',
      shiftMode: 'once',
      missedMode: 'drop',
    });
    await putTask(originalTask, db);

    // Invalid JSON syntax
    expect((await importBackupJson('{broken', db)).ok).toBe(false);

    // Wrong app identifier
    expect(
      (
        await importBackupJson(
          JSON.stringify({ app: 'other', version: 1, data: {} }),
          db,
        )
      ).ok,
    ).toBe(false);

    // Unsupported version
    expect(
      (
        await importBackupJson(
          JSON.stringify({ app: BACKUP_APP_ID, version: 99, data: {} }),
          db,
        )
      ).ok,
    ).toBe(false);

    // Invalid date inside task (2026-02-29 does not exist)
    const badTaskBackup = {
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-02T00:00:00.000Z',
      data: {
        genres: [{ id: 'g1', name: '家事', color: '#0f766e' }],
        tasks: [
          {
            ...originalTask,
            doneDates: ['2026-02-29'],
          },
        ],
        settings: DEFAULT_SETTINGS,
      },
    };
    expect((await importBackupJson(JSON.stringify(badTaskBackup), db)).ok).toBe(false);

    // Existing DB data must remain untouched
    expect(await getTasks(db)).toEqual([originalTask]);
  });
});
