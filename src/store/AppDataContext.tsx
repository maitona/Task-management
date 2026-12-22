import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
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
import { toDateString } from '../logic';
import {
  ensurePushSubscriptionSynced,
  isNotificationConfigured,
  sendTestNotification,
  syncNotificationsToWorker,
  type SyncResult,
  type TestNotificationResult,
} from '../services/notificationSync';
import type { Genre, Settings, Task } from '../types/domain';

export interface NotificationSyncState {
  status: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncedAt: string | null;
  syncedDayCount: number | null;
  error: string | null;
}

export interface AppDataContextValue {
  ready: boolean;
  error: string | null;
  tasks: Task[];
  genres: Genre[];
  settings: Settings;
  syncState: NotificationSyncState;
  saveTask: (task: Task) => Promise<void>;
  removeTask: (taskId: string) => Promise<void>;
  saveGenre: (genre: Genre) => Promise<void>;
  removeGenre: (genreId: string, reassignToGenreId?: string) => Promise<void>;
  updateSettings: (next: Settings) => Promise<void>;
  syncNow: (overrideSettings?: Settings) => Promise<SyncResult>;
  sendTestNotify: (overrideSettings?: Settings) => Promise<TestNotificationResult>;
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
  const [syncState, setSyncState] = useState<NotificationSyncState>({
    status: 'idle',
    lastSyncedAt: null,
    syncedDayCount: null,
    error: null,
  });

  // Refs keep latest snapshots available for background sync without stale closures
  const tasksRef = useRef<Task[]>([]);
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const lastAutoSyncRef = useRef<{ timeMs: number; date: string }>({
    timeMs: 0,
    date: '',
  });
  tasksRef.current = tasks;
  settingsRef.current = settings;

  const runSync = useCallback(
    async (nextTasks: readonly Task[], nextSettings: Settings): Promise<SyncResult> => {
      if (!isNotificationConfigured(nextSettings)) {
        return {
          ok: false,
          error: '通知連携（Worker URL・認証トークン）が未設定です。',
        };
      }

      setSyncState((prev) => ({ ...prev, status: 'syncing', error: null }));
      const result = await syncNotificationsToWorker(nextTasks, nextSettings);
      if (result.ok) {
        lastAutoSyncRef.current = {
          timeMs: Date.now(),
          date: toDateString(new Date()),
        };
        setSyncState({
          status: 'synced',
          lastSyncedAt: result.syncedAt,
          syncedDayCount: result.dayCount,
          error: null,
        });
      } else {
        setSyncState((prev) => ({
          ...prev,
          status: 'error',
          error: result.error,
        }));
      }
      return result;
    },
    [],
  );

  const triggerBackgroundSync = useCallback(
    (nextTasks: readonly Task[], nextSettings: Settings) => {
      if (!isNotificationConfigured(nextSettings)) {
        return;
      }
      void runSync(nextTasks, nextSettings);
    },
    [runSync],
  );

  const refreshNotificationHealth = useCallback(
    async (nextTasks: readonly Task[], nextSettings: Settings) => {
      if (!isNotificationConfigured(nextSettings)) {
        return;
      }
      await ensurePushSubscriptionSynced(nextSettings);
      await runSync(nextTasks, nextSettings);
    },
    [runSync],
  );

  const reload = useCallback(async () => {
    try {
      const snapshot = await loadAllData();
      setTasks(snapshot.tasks);
      setGenres(snapshot.genres);
      setSettings(snapshot.settings);
      tasksRef.current = snapshot.tasks;
      settingsRef.current = snapshot.settings;
      setError(null);
      setReady(true);

      // Keep push subscription & Worker schedule fresh automatically on app launch
      if (isNotificationConfigured(snapshot.settings)) {
        void refreshNotificationHealth(snapshot.tasks, snapshot.settings);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'データの読み込みに失敗しました。');
      setReady(true);
    }
  }, [refreshNotificationHealth]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Re-verify subscription and sync quietly when returning to foreground after a gap or day rollover
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const AUTO_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const currentSettings = settingsRef.current;
      if (!isNotificationConfigured(currentSettings)) return;

      const now = Date.now();
      const today = toDateString(new Date());
      const { timeMs, date } = lastAutoSyncRef.current;
      if (date !== today || now - timeMs >= AUTO_REFRESH_INTERVAL_MS) {
        void refreshNotificationHealth(tasksRef.current, currentSettings);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [refreshNotificationHealth]);

  const saveTaskAction = useCallback(
    async (task: Task) => {
      await putTask(task);
      const prev = tasksRef.current;
      const idx = prev.findIndex((t) => t.id === task.id);
      const nextTasks =
        idx === -1
          ? [...prev, task]
          : prev.map((t, i) => (i === idx ? task : t));
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
      triggerBackgroundSync(nextTasks, settingsRef.current);
    },
    [triggerBackgroundSync],
  );

  const removeTaskAction = useCallback(
    async (taskId: string) => {
      await deleteTask(taskId);
      const nextTasks = tasksRef.current.filter((t) => t.id !== taskId);
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
      triggerBackgroundSync(nextTasks, settingsRef.current);
    },
    [triggerBackgroundSync],
  );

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

  const updateSettingsAction = useCallback(
    async (next: Settings) => {
      const merged = { ...DEFAULT_SETTINGS, ...next };
      await saveSettings(merged);
      settingsRef.current = merged;
      setSettings(merged);
      triggerBackgroundSync(tasksRef.current, merged);
    },
    [triggerBackgroundSync],
  );

  const syncNowAction = useCallback(
    async (overrideSettings?: Settings) => {
      return runSync(tasksRef.current, overrideSettings ?? settingsRef.current);
    },
    [runSync],
  );

  const sendTestNotifyAction = useCallback(async (overrideSettings?: Settings) => {
    return sendTestNotification(overrideSettings ?? settingsRef.current);
  }, []);

  const exportJsonAction = useCallback(async (options?: ExportBackupOptions) => {
    return exportBackupJson(undefined, options);
  }, []);

  const importJsonAction = useCallback(
    async (rawJson: string) => {
      const result = await importBackupJson(rawJson);
      if (result.ok) {
        const snapshot = await loadAllData();
        setTasks(snapshot.tasks);
        setGenres(snapshot.genres);
        setSettings(snapshot.settings);
        tasksRef.current = snapshot.tasks;
        settingsRef.current = snapshot.settings;
        triggerBackgroundSync(snapshot.tasks, snapshot.settings);
      }
      return result;
    },
    [triggerBackgroundSync],
  );

  return (
    <AppDataContext.Provider
      value={{
        ready,
        error,
        tasks,
        genres,
        settings,
        syncState,
        saveTask: saveTaskAction,
        removeTask: removeTaskAction,
        saveGenre: saveGenreAction,
        removeGenre: removeGenreAction,
        updateSettings: updateSettingsAction,
        syncNow: syncNowAction,
        sendTestNotify: sendTestNotifyAction,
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
