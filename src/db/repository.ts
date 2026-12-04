import type { Genre, Settings, Task } from '../types/domain';
import { db as defaultDb, type MeguriDatabase } from './database';
import { DEFAULT_GENRES, DEFAULT_SETTINGS } from './defaults';

export interface AppDataSnapshot {
  tasks: Task[];
  genres: Genre[];
  settings: Settings;
}

/**
 * Ensures initial genres and default settings are seeded on first launch.
 * Idempotent: safe to call repeatedly without overwriting user changes.
 */
export async function ensureInitialized(
  database: MeguriDatabase = defaultDb,
): Promise<void> {
  await database.transaction(
    'rw',
    [database.genres, database.meta],
    async () => {
      const initializedMeta = await database.meta.get('initialized');
      if (!initializedMeta) {
        const existingGenreCount = await database.genres.count();
        if (existingGenreCount === 0) {
          await database.genres.bulkPut(DEFAULT_GENRES.map((g) => ({ ...g })));
        }
        await database.meta.put({ key: 'initialized', value: true });
      }

      const settingsMeta = await database.meta.get('settings');
      if (!settingsMeta || settingsMeta.key !== 'settings') {
        await database.meta.put({
          key: 'settings',
          value: { ...DEFAULT_SETTINGS },
        });
      }
    },
  );
}

export async function loadAllData(
  database: MeguriDatabase = defaultDb,
): Promise<AppDataSnapshot> {
  await ensureInitialized(database);
  const [tasks, genres, settings] = await Promise.all([
    getTasks(database),
    getGenres(database),
    getSettings(database),
  ]);
  return { tasks, genres, settings };
}

export async function getTasks(
  database: MeguriDatabase = defaultDb,
): Promise<Task[]> {
  return database.tasks.toArray();
}

export async function putTask(
  task: Task,
  database: MeguriDatabase = defaultDb,
): Promise<void> {
  await database.tasks.put(task);
}

export async function deleteTask(
  taskId: string,
  database: MeguriDatabase = defaultDb,
): Promise<void> {
  await database.tasks.delete(taskId);
}

export async function getGenres(
  database: MeguriDatabase = defaultDb,
): Promise<Genre[]> {
  return database.genres.toArray();
}

export async function putGenre(
  genre: Genre,
  database: MeguriDatabase = defaultDb,
): Promise<void> {
  await database.genres.put(genre);
}

/**
 * Deletes a genre. If `reassignToGenreId` is provided, all tasks belonging to
 * `genreId` are reassigned to `reassignToGenreId` inside the same transaction.
 */
export async function deleteGenre(
  genreId: string,
  reassignToGenreId?: string,
  database: MeguriDatabase = defaultDb,
): Promise<void> {
  await database.transaction(
    'rw',
    [database.genres, database.tasks],
    async () => {
      if (reassignToGenreId && reassignToGenreId !== genreId) {
        const affectedTasks = await database.tasks
          .where('genreId')
          .equals(genreId)
          .toArray();
        if (affectedTasks.length > 0) {
          await database.tasks.bulkPut(
            affectedTasks.map((t) => ({ ...t, genreId: reassignToGenreId })),
          );
        }
      }
      await database.genres.delete(genreId);
    },
  );
}

export async function getSettings(
  database: MeguriDatabase = defaultDb,
): Promise<Settings> {
  const record = await database.meta.get('settings');
  if (record && record.key === 'settings') {
    return {
      ...DEFAULT_SETTINGS,
      ...record.value,
      remindTimes: [...(record.value.remindTimes ?? DEFAULT_SETTINGS.remindTimes ?? [])],
    };
  }
  return { ...DEFAULT_SETTINGS, remindTimes: [...(DEFAULT_SETTINGS.remindTimes ?? [])] };
}

export async function saveSettings(
  settings: Settings,
  database: MeguriDatabase = defaultDb,
): Promise<void> {
  await database.meta.put({
    key: 'settings',
    value: {
      ...DEFAULT_SETTINGS,
      ...settings,
      remindTimes: [...(settings.remindTimes ?? DEFAULT_SETTINGS.remindTimes ?? [])],
    },
  });
}
