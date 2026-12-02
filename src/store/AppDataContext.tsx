import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_SETTINGS,
  deleteGenre,
  deleteTask,
  exportBackupJson,
  importBackupJson,
  loadAllData,
  putGenre,
  putTask,
  saveSettings,
  type ExportBackupOptions,
} from '../db';
import type { Genre, Settings, Task } from '../types/domain';

export interface AppDataContextValue {
  ready: boolean;
  error: string | null;
  tasks: Task[];
  genres: Genre[];
  settings: Settings;
  saveTask: (task: Task) => Promise<void>;
  removeTask: (taskId: string) => Promise<void>;
  saveGenre: (genre: Genre) => Promise<void>;
  removeGenre: (genreId: string, reassignToGenreId?: string) => Promise<void>;
  updateSettings: (next: Settings) => Promise<void>;
  exportJson: (options?: ExportBackupOptions) => Promise<string>;
  importJson: (
    rawJson: string,
  ) => Promise<
    { ok: true; taskCount: number; genreCount: number } | { ok: false; error: string }
  >;
  reload: () => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);

  const reload = useCallback(async () => {
    try {
      const snapshot = await loadAllData();
      setTasks(snapshot.tasks);
      setGenres(snapshot.genres);
      setSettings(snapshot.settings);
      setError(null);
      setReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'データの読み込みに失敗しました。');
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const saveTaskAction = useCallback(async (task: Task) => {
    await putTask(task);
    setTasks((prev) => {
      const idx = prev.findIndex((t) => t.id === task.id);
      if (idx === -1) {
        return [...prev, task];
      }
      const next = [...prev];
      next[idx] = task;
      return next;
    });
  }, []);

  const removeTaskAction = useCallback(async (taskId: string) => {
    await deleteTask(taskId);
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
  }, []);

  const saveGenreAction = useCallback(async (genre: Genre) => {
    await putGenre(genre);
    setGenres((prev) => {
      const idx = prev.findIndex((g) => g.id === genre.id);
      if (idx === -1) {
        return [...prev, genre];
      }
      const next = [...prev];
      next[idx] = genre;
      return next;
    });
  }, []);

  const removeGenreAction = useCallback(
    async (genreId: string, reassignToGenreId?: string) => {
      await deleteGenre(genreId, reassignToGenreId);
      setGenres((prev) => prev.filter((g) => g.id !== genreId));
      if (reassignToGenreId && reassignToGenreId !== genreId) {
        setTasks((prev) =>
          prev.map((t) =>
            t.genreId === genreId ? { ...t, genreId: reassignToGenreId } : t,
          ),
        );
      }
    },
    [],
  );

  const updateSettingsAction = useCallback(async (next: Settings) => {
    await saveSettings(next);
    setSettings({ ...DEFAULT_SETTINGS, ...next });
  }, []);

  const exportJsonAction = useCallback(async (options?: ExportBackupOptions) => {
    return exportBackupJson(undefined, options);
  }, []);

  const importJsonAction = useCallback(
    async (rawJson: string) => {
      const result = await importBackupJson(rawJson);
      if (result.ok) {
        await reload();
      }
      return result;
    },
    [reload],
  );

  return (
    <AppDataContext.Provider
      value={{
        ready,
        error,
        tasks,
        genres,
        settings,
        saveTask: saveTaskAction,
        removeTask: removeTaskAction,
        saveGenre: saveGenreAction,
        removeGenre: removeGenreAction,
        updateSettings: updateSettingsAction,
        exportJson: exportJsonAction,
        importJson: importJsonAction,
        reload,
      }}
    >
      {children}
    </AppDataContext.Provider>
  );
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) {
    throw new Error('useAppData must be used within AppDataProvider');
  }
  return ctx;
}
