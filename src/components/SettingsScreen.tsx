import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  Check,
  Clock,
  Download,
  Eye,
  EyeOff,
  Info,
  Monitor,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { downloadBackupJson, GENRE_COLOR_PALETTE, readBackupFile } from '../db';
import { MAX_REMIND_COUNT, pickNextRemindTime } from '../logic';
import {
  fetchWorkerStatus,
  getExistingPushSubscription,
  isNotificationConfigured,
  isWebPushSupported,
  subscribeDeviceForWebPush,
  unsubscribeDeviceForWebPush,
  type WorkerStatusResult,
} from '../services/notificationSync';
import { useAppData } from '../store/AppDataContext';
import type { Genre, MissedMode, ShiftMode, ThemeMode } from '../types/domain';
import {
  APP_ICON_OPTIONS,
  buildAppIconDataUrl,
  resolveAppIconId,
} from '../utils/appIcon';
import {
  ACCENT_COLOR_OPTIONS,
  checkForAppUpdate,
  getAppVersionInfo,
  resolveAccentColor,
} from '../utils/theme';
import { createId, stepTimeString } from '../utils/time';
import { StepperControl } from './StepperControl';

const TIME_PRESETS = ['07:00', '07:30', '08:00', '21:00'] as const;

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: typeof Monitor }[] = [
  { value: 'system', label: '端末に合わせる', icon: Monitor },
  { value: 'light', label: 'ライト', icon: Sun },
  { value: 'dark', label: 'ダーク', icon: Moon },
];

const SHIFT_OPTIONS: { value: ShiftMode; label: string }[] = [
  { value: 'once', label: 'この回だけ' },
  { value: 'shift', label: '以降もずらす' },
  { value: 'ask', label: '毎回選ぶ' },
];

const MISSED_OPTIONS: { value: MissedMode; label: string }[] = [
  { value: 'carry', label: '翌日以降に繰り越す' },
  { value: 'drop', label: 'その日で消える' },
];

function formatSyncTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function SettingsScreen() {
  const {
    tasks,
    genres,
    settings,
    syncState,
    saveGenre,
    removeGenre,
    updateSettings,
    syncNow,
    sendTestNotify,
    exportJson,
    importJson,
  } = useAppData();

  const versionInfo = useMemo(() => getAppVersionInfo(), []);
  const currentTheme: ThemeMode = settings.theme ?? 'system';
  const currentAccentColor = resolveAccentColor(settings.accentColor);
  const currentAppIcon = resolveAppIconId(settings.appIcon);

  // App update check state
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);

  // Notification connection draft fields
  const [workerUrlDraft, setWorkerUrlDraft] = useState(settings.workerUrl);
  const [workerTokenDraft, setWorkerTokenDraft] = useState(settings.workerToken);
  const [showToken, setShowToken] = useState(false);
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
  const [workerStatus, setWorkerStatus] = useState<WorkerStatusResult | null>(null);
  const [notifyBusy, setNotifyBusy] = useState(false);
  const [notifyFeedback, setNotifyFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setWorkerUrlDraft(settings.workerUrl);
    setWorkerTokenDraft(settings.workerToken);
  }, [settings.workerUrl, settings.workerToken]);

  useEffect(() => {
    void getExistingPushSubscription().then((sub) => {
      setDeviceSubscribed(sub !== null);
    });
  }, []);

  useEffect(() => {
    if (!isNotificationConfigured(settings)) {
      setWorkerStatus(null);
      return;
    }
    let cancelled = false;
    void fetchWorkerStatus(settings).then((res) => {
      if (!cancelled) {
        setWorkerStatus(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [settings.workerUrl, settings.workerToken, syncState.lastSyncedAt]);

  // Genre editor state
  const [editingGenreId, setEditingGenreId] = useState<string | null>(null);
  const [editGenreName, setEditGenreName] = useState('');
  const [editGenreColor, setEditGenreColor] = useState<string>(GENRE_COLOR_PALETTE[0]);

  // New genre state
  const [newGenreName, setNewGenreName] = useState('');
  const [newGenreColor, setNewGenreColor] = useState<string>(GENRE_COLOR_PALETTE[4]);
  const [genreMessage, setGenreMessage] = useState<string | null>(null);

  // Backup state
  const [backupMessage, setBackupMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const taskCountByGenre = (genreId: string) =>
    tasks.filter((t) => t.genreId === genreId).length;

  const buildDraftSettings = () => ({
    ...settings,
    workerUrl: workerUrlDraft.trim(),
    workerToken: workerTokenDraft.trim(),
  });

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateMessage(null);
    try {
      const result = await checkForAppUpdate();
      if (result === 'up-to-date') {
        setUpdateMessage('現在お使いのバージョンが最新です。');
      } else if (result === 'unsupported') {
        setUpdateMessage('最新版を取得するため画面を再読み込みしてください。');
      }
    } catch {
      setUpdateMessage('更新の確認に失敗しました。通信状態を確認してください。');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleEnableDevicePush = async () => {
    setNotifyBusy(true);
    setNotifyFeedback(null);
    try {
      const next = { ...buildDraftSettings(), notifyEnabled: true };
      await updateSettings(next);

      const subRes = await subscribeDeviceForWebPush(next);
      if (!subRes.ok) {
        setNotifyFeedback({ type: 'error', text: subRes.error });
        return;
      }

      setDeviceSubscribed(true);
      const syncRes = await syncNow(next);
      void fetchWorkerStatus(next).then(setWorkerStatus);
      if (syncRes.ok) {
        setNotifyFeedback({
          type: 'success',
          text: syncRes.dynamicSchedule
            ? 'この端末の通知を有効化し、自動スケジュール（無期限・自動繰り越し対応）を同期しました！テスト通知をお試しください。'
            : `この端末の通知を有効化し、今後60日分（${syncRes.dayCount}日分）を同期しました！テスト通知をお試しください。`,
        });
      } else {
        setNotifyFeedback({ type: 'error', text: syncRes.error });
      }
    } finally {
      setNotifyBusy(false);
    }
  };

  const handleDisableDevicePush = async () => {
    setNotifyBusy(true);
    setNotifyFeedback(null);
    try {
      const next = buildDraftSettings();
      const res = await unsubscribeDeviceForWebPush(next);
      if (res.ok) {
        setDeviceSubscribed(false);
        if (isNotificationConfigured(next)) {
          void fetchWorkerStatus(next).then(setWorkerStatus);
        }
        setNotifyFeedback({
          type: 'success',
          text: 'この端末への通知登録を解除しました。',
        });
      } else {
        setNotifyFeedback({ type: 'error', text: res.error });
      }
    } finally {
      setNotifyBusy(false);
    }
  };

  const handleSaveAndSyncNotifications = async () => {
    setNotifyBusy(true);
    setNotifyFeedback(null);
    try {
      const next = buildDraftSettings();
      await updateSettings(next);
      if (!isNotificationConfigured(next)) {
        setNotifyFeedback({
          type: 'error',
          text: 'Worker URL（https://〜）と認証トークンを入力してください。',
        });
        return;
      }
      const res = await syncNow(next);
      void fetchWorkerStatus(next).then(setWorkerStatus);
      if (res.ok) {
        setNotifyFeedback({
          type: 'success',
          text: res.dynamicSchedule
            ? '保存して同期しました（アプリを開かなくても自動で毎日計算・通知されます）。'
            : `保存して同期しました（今後60日分のうち ${res.dayCount}日分に通知予定）。※無期限の自動計算を使うには Worker を再デプロイしてください。`,
        });
      } else {
        setNotifyFeedback({ type: 'error', text: res.error });
      }
    } finally {
      setNotifyBusy(false);
    }
  };

  const handleSendTestNotification = async () => {
    setNotifyBusy(true);
    setNotifyFeedback(null);
    try {
      const next = buildDraftSettings();
      await updateSettings(next);
      const res = await sendTestNotify(next);
      if (res.ok) {
        setNotifyFeedback({
          type: 'success',
          text: 'テスト通知を送信しました！「めぐり」からの通知が届くか確認してください。',
        });
      } else {
        setNotifyFeedback({ type: 'error', text: res.error });
      }
    } finally {
      setNotifyBusy(false);
    }
  };

  const startEditGenre = (genre: Genre) => {
    if (editingGenreId === genre.id) {
      setEditingGenreId(null);
      return;
    }
    setEditingGenreId(genre.id);
    setEditGenreName(genre.name);
    setEditGenreColor(genre.color);
    setGenreMessage(null);
  };

  const handleSaveGenreEdit = async () => {
    if (!editingGenreId) return;
    const trimmed = editGenreName.trim();
    if (!trimmed) {
      setGenreMessage('ジャンル名を入力してください。');
      return;
    }
    await saveGenre({
      id: editingGenreId,
      name: trimmed,
      color: editGenreColor,
    });
    setEditingGenreId(null);
    setGenreMessage(null);
  };

  const handleDeleteGenre = async (genreId: string) => {
    if (genres.length <= 1) {
      setGenreMessage('ジャンルは最低1つ必要です。');
      return;
    }
    const fallback = genres.find((g) => g.id !== genreId);
    await removeGenre(genreId, fallback?.id);
    if (editingGenreId === genreId) {
      setEditingGenreId(null);
    }
    setGenreMessage(null);
  };

  const handleAddGenre = async () => {
    const trimmed = newGenreName.trim();
    if (!trimmed) {
      setGenreMessage('追加するジャンル名を入力してください。');
      return;
    }
    await saveGenre({
      id: createId('genre'),
      name: trimmed,
      color: newGenreColor,
    });
    setNewGenreName('');
    setGenreMessage(null);
  };

  const handleExport = async () => {
    try {
      const json = await exportJson();
      downloadBackupJson(json);
      setBackupMessage({
        type: 'success',
        text: 'バックアップ（JSON）を書き出しました。',
      });
    } catch {
      setBackupMessage({
        type: 'error',
        text: 'バックアップの書き出しに失敗しました。',
      });
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const raw = await readBackupFile(file);
      const result = await importJson(raw);
      if (result.ok) {
        setBackupMessage({
          type: 'success',
          text: `復元しました（ジャンル ${result.genreCount}件 / タスク ${result.taskCount}件）。`,
        });
      } else {
        setBackupMessage({ type: 'error', text: result.error });
      }
    } catch {
      setBackupMessage({
        type: 'error',
        text: 'ファイルの読み込みに失敗しました。',
      });
    }
  };

  const configured = isNotificationConfigured(settings);
  const webPushAvailable = isWebPushSupported();
  const remindTimes = settings.remindTimes ?? [];

  const handleRemindCountChange = (nextCount: number) => {
    const clamped = Math.max(0, Math.min(MAX_REMIND_COUNT, nextCount));
    let nextRemindTimes: string[];
    if (clamped < remindTimes.length) {
      nextRemindTimes = remindTimes.slice(0, clamped);
    } else if (clamped > remindTimes.length) {
      nextRemindTimes = [...remindTimes];
      while (nextRemindTimes.length < clamped) {
        nextRemindTimes.push(pickNextRemindTime(nextRemindTimes, settings.notifyTime));
      }
    } else {
      return;
    }
    void updateSettings({ ...settings, remindTimes: nextRemindTimes });
  };

  const handleStepRemindTime = (index: number, deltaMinutes: number) => {
    const nextRemindTimes = remindTimes.map((time, idx) =>
      idx === index ? stepTimeString(time, deltaMinutes) : time,
    );
    void updateSettings({ ...settings, remindTimes: nextRemindTimes });
  };

  return (
    <div className="space-y-4">
      {/* 0. Appearance: Theme, Accent Color & App Icon */}
      <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs dark:border-teal-100/10 dark:bg-[#162120]">
        <div className="flex items-center gap-2">
          <Moon className="h-4 w-4 text-accent-700 dark:text-accent-400" />
          <h2 className="text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
            外観（テーマ・カラー・アイコン）
          </h2>
        </div>

        <div className="mt-3.5 grid grid-cols-3 gap-2">
          {THEME_OPTIONS.map((opt) => {
            const selected = currentTheme === opt.value;
            const Icon = opt.icon;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => void updateSettings({ ...settings, theme: opt.value })}
                aria-pressed={selected}
                className={`flex min-h-13 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-bold transition-colors ${
                  selected
                    ? 'border-accent-solid-border bg-accent-solid text-accent-fg shadow-2xs'
                    : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Accent / Core Color Selector (9 Colors in 3x3 Grid) */}
        <div className="mt-4 space-y-2 border-t border-teal-950/10 pt-4 dark:border-teal-100/10">
          <div className="text-xs font-bold text-[#5c6b66] dark:text-[#94a8a3]">
            テーマカラー
          </div>
          <div className="grid grid-cols-3 gap-2">
            {ACCENT_COLOR_OPTIONS.map((opt) => {
              const selected = currentAccentColor === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    void updateSettings({ ...settings, accentColor: opt.id })
                  }
                  aria-pressed={selected}
                  className={`flex min-h-11 items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    selected
                      ? 'border-accent-700 bg-accent-50/90 text-teal-950 ring-2 ring-accent-700/25 dark:border-accent-400 dark:bg-accent-950/60 dark:text-[#e8f0ee] dark:ring-accent-400/25'
                      : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                  }`}
                >
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full shadow-2xs ring-1 ring-black/5"
                    style={{
                      background: `linear-gradient(135deg, ${opt.swatchLight} 0%, ${opt.swatch} 100%)`,
                    }}
                  >
                    {selected && (
                      <Check
                        className={`h-3 w-3 ${opt.checkDark ? 'text-[#262015]' : 'text-white'}`}
                        strokeWidth={3}
                      />
                    )}
                  </span>
                  <span className="truncate text-[11px] font-bold leading-tight">
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* App Icon Selector (Classic / Leaf / Wave) */}
        <div className="mt-4 space-y-2 border-t border-teal-950/10 pt-4 dark:border-teal-100/10">
          <div className="text-xs font-bold text-[#5c6b66] dark:text-[#94a8a3]">
            アプリアイコン
          </div>
          <div className="grid grid-cols-3 gap-2">
            {APP_ICON_OPTIONS.map((opt) => {
              const selected = currentAppIcon === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void updateSettings({ ...settings, appIcon: opt.id })}
                  aria-pressed={selected}
                  className={`relative flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-center transition-colors ${
                    selected
                      ? 'border-accent-700 bg-accent-50/90 text-teal-950 ring-2 ring-accent-700/25 dark:border-accent-400 dark:bg-accent-950/60 dark:text-[#e8f0ee] dark:ring-accent-400/25'
                      : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                  }`}
                >
                  {selected && (
                    <span className="absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-accent-solid text-accent-fg">
                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                    </span>
                  )}
                  <img
                    src={buildAppIconDataUrl(opt.id, currentAccentColor)}
                    alt={opt.label}
                    className="h-12 w-12 rounded-xl shadow-xs"
                  />
                  <span className="text-[11px] font-bold leading-tight">{opt.label}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] leading-relaxed text-[#5c6b66] dark:text-[#94a8a3]">
            ※ アプリ内・ブラウザタブのアイコンにはテーマカラーも反映されます（プッシュ通知・ホーム画面のアイコンは OS の仕様上、固定配色となります）。
          </p>
        </div>
      </section>

      {/* 1. Summary Notification Time & Web Push Integration */}
      <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs dark:border-teal-100/10 dark:bg-[#162120]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-accent-700 dark:text-accent-400" />
            <h2 className="text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
              まとめ通知
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#f7f6f2] p-1 dark:bg-[#1e2c2a]">
            <button
              type="button"
              onClick={() => void updateSettings({ ...settings, notifyEnabled: true })}
              aria-pressed={settings.notifyEnabled}
              className={`min-h-9 rounded-lg px-3 text-xs font-bold transition-colors ${
                settings.notifyEnabled
                  ? 'bg-accent-solid text-accent-fg shadow-2xs'
                  : 'text-[#5c6b66] dark:text-[#94a8a3]'
              }`}
            >
              ON
            </button>
            <button
              type="button"
              onClick={() => void updateSettings({ ...settings, notifyEnabled: false })}
              aria-pressed={!settings.notifyEnabled}
              className={`min-h-9 rounded-lg px-3 text-xs font-bold transition-colors ${
                !settings.notifyEnabled
                  ? 'bg-teal-900/15 text-teal-950 dark:bg-teal-100/15 dark:text-[#e8f0ee]'
                  : 'text-[#5c6b66] dark:text-[#94a8a3]'
              }`}
            >
              OFF
            </button>
          </div>
        </div>

        {/* Time Stepper (15-min increments) */}
        <div className="mt-4 rounded-xl bg-[#f7f6f2] p-4 dark:bg-[#1e2c2a]">
          <div className="mb-1 text-center text-[11px] font-bold text-[#5c6b66] dark:text-[#94a8a3]">
            共通のまとめ通知時刻（その日の全タスク）
          </div>
          <div className="text-center text-3xl font-bold tracking-wider tabular-nums text-teal-950 dark:text-[#e8f0ee]">
            {settings.notifyTime}
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {[
              { label: '-1時間', delta: -60 },
              { label: '-15分', delta: -15 },
              { label: '+15分', delta: 15 },
              { label: '+1時間', delta: 60 },
            ].map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={() =>
                  void updateSettings({
                    ...settings,
                    notifyTime: stepTimeString(settings.notifyTime, btn.delta),
                  })
                }
                className="min-h-11 rounded-xl border border-teal-900/15 bg-white text-xs font-bold text-accent-900 shadow-2xs active:bg-accent-50 dark:border-teal-100/15 dark:bg-[#162120] dark:text-accent-200 dark:active:bg-[#243634]"
              >
                {btn.label}
              </button>
            ))}
          </div>
          <div className="mt-2.5 grid grid-cols-4 gap-2">
            {TIME_PRESETS.map((preset) => {
              const selected = settings.notifyTime === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => void updateSettings({ ...settings, notifyTime: preset })}
                  aria-pressed={selected}
                  className={`min-h-9 rounded-xl border text-xs font-semibold tabular-nums ${
                    selected
                      ? 'border-accent-solid-border bg-accent-solid text-accent-fg'
                      : 'border-teal-950/10 bg-white/80 text-[#5c6b66] active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#162120]/80 dark:text-[#94a8a3] dark:active:bg-[#243634]'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        {/* Uncompleted Task Reminders */}
        <div className="mt-4 space-y-3 border-t border-teal-950/10 pt-4 dark:border-teal-100/10">
          <div className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-accent-700 dark:text-accent-400" />
            <span className="text-xs font-bold text-teal-950 dark:text-[#e8f0ee]">
              未完了タスクのリマインド通知
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-[#5c6b66] dark:text-[#94a8a3]">
            その日にまだ終わっていないタスクを、個別時刻の前後にかかわらず設定した回数・時刻で再通知します（完了すると以降の通知から除外されます）。
          </p>

          <StepperControl
            label="リマインド回数"
            sublabel={`最大${MAX_REMIND_COUNT}回（0回でOFF）`}
            valueDisplay={remindTimes.length === 0 ? 'OFF' : `${remindTimes.length}回`}
            onDecrement={() => handleRemindCountChange(remindTimes.length - 1)}
            onIncrement={() => handleRemindCountChange(remindTimes.length + 1)}
            disableDecrement={remindTimes.length <= 0}
            disableIncrement={remindTimes.length >= MAX_REMIND_COUNT}
          />

          {remindTimes.length > 0 && (
            <div className="space-y-2">
              {remindTimes.map((time, index) => {
                const sameAsSummary = time === settings.notifyTime;
                const duplicateRemind = remindTimes.some(
                  (other, otherIdx) => otherIdx !== index && other === time,
                );
                return (
                  <div
                    key={`remind-slot-${index}`}
                    className="rounded-xl border border-teal-950/10 bg-[#f7f6f2] p-3 dark:border-teal-100/12 dark:bg-[#1e2c2a]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#5c6b66] dark:text-[#94a8a3]">
                        {index + 1}回目
                      </span>
                      <span className="text-xl font-bold tracking-wider tabular-nums text-teal-950 dark:text-[#e8f0ee]">
                        {time}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-1.5">
                      {[
                        { label: '-1時間', delta: -60 },
                        { label: '-15分', delta: -15 },
                        { label: '+15分', delta: 15 },
                        { label: '+1時間', delta: 60 },
                      ].map((btn) => (
                        <button
                          key={btn.label}
                          type="button"
                          onClick={() => handleStepRemindTime(index, btn.delta)}
                          className="min-h-10 rounded-xl border border-teal-900/15 bg-white text-xs font-bold text-accent-900 shadow-2xs active:bg-accent-50 dark:border-teal-100/15 dark:bg-[#162120] dark:text-accent-200 dark:active:bg-[#243634]"
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                    {(sameAsSummary || duplicateRemind) && (
                      <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        {sameAsSummary
                          ? '※ 共通のまとめ通知と同じ時刻のため、1通に統合されます。'
                          : '※ 他のリマインドと同じ時刻のため、1通に統合されます。'}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Cloudflare Worker + Web Push Settings */}
        <div className="mt-4 space-y-3 border-t border-teal-950/10 pt-4 dark:border-teal-100/10">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-teal-950 dark:text-[#e8f0ee]">
              プッシュ通知連携（Web Push）
            </span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                syncState.status === 'synced'
                  ? 'bg-accent-50 text-accent-800 dark:bg-accent-900/50 dark:text-accent-200'
                  : syncState.status === 'error'
                    ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                    : deviceSubscribed
                      ? 'bg-accent-50 text-accent-800 dark:bg-accent-900/50 dark:text-accent-200'
                      : configured
                        ? 'bg-[#f7f6f2] text-[#4b5a55] dark:bg-[#1e2c2a] dark:text-[#94a8a3]'
                        : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
              }`}
            >
              {syncState.status === 'syncing'
                ? '同期中...'
                : syncState.status === 'synced' && syncState.lastSyncedAt
                  ? `同期済 ${formatSyncTime(syncState.lastSyncedAt)}`
                  : syncState.status === 'error'
                    ? '同期エラー'
                    : deviceSubscribed
                      ? '端末登録済'
                      : configured
                        ? '端末未登録'
                        : '未設定'}
            </span>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="worker-url-input"
              className="block text-[11px] font-bold text-[#5c6b66] dark:text-[#94a8a3]"
            >
              Cloudflare Worker URL
            </label>
            <input
              id="worker-url-input"
              type="url"
              value={workerUrlDraft}
              onChange={(e) => setWorkerUrlDraft(e.target.value)}
              placeholder="https://meguri-notify.your-subdomain.workers.dev"
              className="min-h-11 w-full rounded-xl border border-teal-900/15 bg-[#f7f6f2] px-3.5 text-xs text-teal-950 placeholder:text-[#8c9b96] focus:border-accent-700 focus:bg-white focus:outline-none dark:border-teal-100/15 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:placeholder:text-[#617570] dark:focus:border-accent-400 dark:focus:bg-[#162120]"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="worker-token-input"
              className="block text-[11px] font-bold text-[#5c6b66] dark:text-[#94a8a3]"
            >
              秘密の認証トークン（AUTH_TOKEN）
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="worker-token-input"
                type={showToken ? 'text' : 'password'}
                value={workerTokenDraft}
                onChange={(e) => setWorkerTokenDraft(e.target.value)}
                placeholder="Worker に設定した秘密文字列"
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-teal-900/15 bg-[#f7f6f2] px-3.5 text-xs text-teal-950 placeholder:text-[#8c9b96] focus:border-accent-700 focus:bg-white focus:outline-none dark:border-teal-100/15 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:placeholder:text-[#617570] dark:focus:border-accent-400 dark:focus:bg-[#162120]"
              />
              <button
                type="button"
                onClick={() => setShowToken((prev) => !prev)}
                aria-label={showToken ? 'トークンを隠す' : 'トークンを表示'}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-900/15 bg-[#f7f6f2] text-[#4b5a55] active:bg-accent-50 dark:border-teal-100/15 dark:bg-[#1e2c2a] dark:text-[#94a8a3] dark:active:bg-[#243634]"
              >
                {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Primary Web Push Device Subscription Button */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={notifyBusy || !webPushAvailable}
              onClick={() => void handleEnableDevicePush()}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent-solid px-3 text-sm font-bold text-accent-fg shadow-xs active:bg-accent-solid-active disabled:opacity-50"
            >
              <BellRing className="h-4 w-4" />
              {deviceSubscribed ? 'この端末の通知を再登録' : 'この端末で通知を有効化'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={notifyBusy}
                onClick={() => void handleSaveAndSyncNotifications()}
                className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-teal-900/15 bg-[#f7f6f2] px-3 text-xs font-bold text-teal-950 active:bg-accent-50 disabled:opacity-50 dark:border-teal-100/15 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${notifyBusy ? 'animate-spin' : ''}`} />
                今すぐ同期
              </button>
              <button
                type="button"
                disabled={notifyBusy}
                onClick={() => void handleSendTestNotification()}
                className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-accent-700/30 bg-accent-50 px-3 text-xs font-bold text-accent-900 active:bg-accent-100 disabled:opacity-50 dark:border-accent-400/30 dark:bg-accent-950/60 dark:text-accent-200 dark:active:bg-accent-900/60"
              >
                <Send className="h-3.5 w-3.5" />
                テスト通知
              </button>
            </div>

            {deviceSubscribed && (
              <button
                type="button"
                disabled={notifyBusy}
                onClick={() => void handleDisableDevicePush()}
                className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-[#5c6b66] active:bg-[#f7f6f2] dark:text-[#94a8a3] dark:active:bg-[#1e2c2a]"
              >
                <BellOff className="h-3.5 w-3.5" />
                この端末の通知登録を解除
              </button>
            )}
          </div>

          {workerStatus?.ok && workerStatus.legacyWorker && (
            <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[11px] font-medium leading-relaxed text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              ※ Cloudflare Worker が旧バージョンのため、60日先までの固定予定で動作しています。`worker` フォルダで再デプロイすると、アプリを開かなくても無期限・自動繰り越しで通知されるようになります。
            </p>
          )}

          {workerStatus?.ok && !workerStatus.legacyWorker && (
            <div className="space-y-1 rounded-xl bg-[#f7f6f2] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#4b5a55] dark:bg-[#1e2c2a] dark:text-[#94a8a3]">
              <div className="flex flex-wrap items-center justify-between gap-1 font-semibold text-teal-950 dark:text-[#e8f0ee]">
                <span>
                  {workerStatus.dynamicSchedule
                    ? 'サーバー側：無期限の自動計算が有効'
                    : 'サーバー側：初回同期待ち（「今すぐ同期」を押してください）'}
                </span>
                <span className="tabular-nums text-[10px] text-[#5c6b66] dark:text-[#94a8a3]">
                  登録端末 {workerStatus.subscriptionCount}台
                </span>
              </div>
              {workerStatus.subscriptionCount === 0 && (
                <p className="font-medium text-amber-700 dark:text-amber-300">
                  ※ サーバーに通知先端末が登録されていません。「この端末で通知を有効化」を押してください。
                </p>
              )}
              {workerStatus.lastCronStatus && (
                <p
                  className={
                    workerStatus.lastCronStatus.ok
                      ? 'text-[#5c6b66] dark:text-[#94a8a3]'
                      : 'font-medium text-red-700 dark:text-red-300'
                  }
                >
                  {workerStatus.lastCronStatus.ok
                    ? `最終自動送信：${workerStatus.lastCronStatus.todayJst} ${workerStatus.lastCronStatus.slot}（${workerStatus.lastCronStatus.sentCount ?? 1}台へ送信済）`
                    : `直近の送信エラー（${workerStatus.lastCronStatus.todayJst} ${workerStatus.lastCronStatus.slot}）：${workerStatus.lastCronStatus.error ?? '不明なエラー'}`}
                </p>
              )}
            </div>
          )}

          {(notifyFeedback || syncState.error) && (
            <p
              className={`break-words [overflow-wrap:anywhere] rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                notifyFeedback?.type === 'success'
                  ? 'bg-accent-50 text-accent-800 dark:bg-accent-950/60 dark:text-accent-200'
                  : 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
              }`}
            >
              {notifyFeedback ? notifyFeedback.text : syncState.error}
            </p>
          )}

          <p className="text-[11px] leading-relaxed text-[#5c6b66] dark:text-[#94a8a3]">
            ※ 追加アプリ不要で「めぐり」から直接プッシュ通知が届きます。共通時刻にその日の全タスクが届き、個別時刻を設定したタスクはその時刻にも追加通知されます（接続情報はこの端末内にのみ保存されます）。
          </p>
        </div>
      </section>

      {/* 2. New Task Defaults */}
      <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs dark:border-teal-100/10 dark:bg-[#162120]">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-accent-700 dark:text-accent-400" />
          <h2 className="text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
            新規タスクの初期ルール
          </h2>
        </div>

        <div className="mt-4 space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-bold text-[#5c6b66] dark:text-[#94a8a3]">
              移動・予定外達成したとき
            </div>
            <div className="grid grid-cols-3 gap-2">
              {SHIFT_OPTIONS.map((opt) => {
                const selected = settings.defaultShiftMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      void updateSettings({ ...settings, defaultShiftMode: opt.value })
                    }
                    aria-pressed={selected}
                    className={`min-h-11 rounded-xl border px-2 text-xs font-bold transition-colors ${
                      selected
                        ? 'border-accent-solid-border bg-accent-solid text-accent-fg shadow-2xs'
                        : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-[#5c6b66] dark:text-[#94a8a3]">
              やらなかった日のタスク
            </div>
            <div className="grid grid-cols-2 gap-2">
              {MISSED_OPTIONS.map((opt) => {
                const selected = settings.defaultMissedMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      void updateSettings({ ...settings, defaultMissedMode: opt.value })
                    }
                    aria-pressed={selected}
                    className={`min-h-11 rounded-xl border px-2 text-xs font-bold transition-colors ${
                      selected
                        ? 'border-accent-solid-border bg-accent-solid text-accent-fg shadow-2xs'
                        : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Genre Management */}
      <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs dark:border-teal-100/10 dark:bg-[#162120]">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-accent-700 dark:text-accent-400" />
          <h2 className="text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
            ジャンル管理
          </h2>
        </div>
        <p className="mt-1 text-xs text-[#5c6b66] dark:text-[#94a8a3]">
          ジャンルをタップすると名前・色の変更や削除ができます。
        </p>

        <div className="mt-3.5 space-y-2">
          {genres.map((genre) => {
            const isEditing = editingGenreId === genre.id;
            const count = taskCountByGenre(genre.id);
            const fallbackGenre = genres.find((g) => g.id !== genre.id);

            return (
              <div
                key={genre.id}
                className="overflow-hidden rounded-xl border border-teal-950/10 bg-[#f7f6f2] dark:border-teal-100/12 dark:bg-[#1e2c2a]"
              >
                <button
                  type="button"
                  onClick={() => startEditGenre(genre)}
                  className="flex min-h-12 w-full items-center justify-between px-3.5 text-left active:bg-teal-950/5 dark:active:bg-teal-100/5"
                >
                  <span className="flex items-center gap-2.5">
                    <span
                      className="h-4 w-4 rounded-full shadow-2xs"
                      style={{ backgroundColor: genre.color }}
                    />
                    <span className="text-sm font-semibold text-teal-950 dark:text-[#e8f0ee]">
                      {genre.name}
                    </span>
                  </span>
                  <span className="text-xs font-medium text-[#5c6b66] dark:text-[#94a8a3]">
                    {count}件{isEditing ? ' ▲' : ' ▼'}
                  </span>
                </button>

                {isEditing && (
                  <div className="space-y-3 border-t border-teal-950/10 bg-white p-3.5 dark:border-teal-100/10 dark:bg-[#162120]">
                    <input
                      type="text"
                      value={editGenreName}
                      onChange={(e) => setEditGenreName(e.target.value)}
                      placeholder="ジャンル名"
                      className="min-h-11 w-full rounded-xl border border-teal-900/15 bg-[#f7f6f2] px-3.5 text-sm text-teal-950 focus:border-accent-700 focus:bg-white focus:outline-none dark:border-teal-100/15 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:focus:border-accent-400 dark:focus:bg-[#162120]"
                    />
                    <div className="flex flex-wrap gap-2">
                      {GENRE_COLOR_PALETTE.map((color) => {
                        const selected = editGenreColor === color;
                        return (
                          <button
                            key={color}
                            type="button"
                            onClick={() => setEditGenreColor(color)}
                            aria-label={`色 ${color}`}
                            aria-pressed={selected}
                            className={`flex h-9 w-9 items-center justify-center rounded-full transition-transform ${
                              selected
                                ? 'scale-110 ring-2 ring-accent-900 ring-offset-2 dark:ring-accent-200 dark:ring-offset-[#162120]'
                                : ''
                            }`}
                            style={{ backgroundColor: color }}
                          >
                            {selected && <Check className="h-4 w-4 text-white" />}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveGenreEdit()}
                        className="min-h-11 flex-1 rounded-xl bg-accent-solid text-sm font-bold text-accent-fg active:bg-accent-solid-active"
                      >
                        保存
                      </button>
                      {genres.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteGenre(genre.id)}
                          className="flex min-h-11 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-bold text-red-700 active:bg-red-100 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300 dark:active:bg-red-900/50"
                        >
                          <Trash2 className="h-4 w-4" />
                          削除
                        </button>
                      )}
                    </div>
                    {count > 0 && fallbackGenre && (
                      <p className="text-[11px] text-[#5c6b66] dark:text-[#94a8a3]">
                        削除すると所属する {count}件 のタスクは「{fallbackGenre.name}」へ移動します。
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Add New Genre */}
        <div className="mt-4 space-y-2.5 rounded-xl border border-dashed border-teal-900/20 bg-[#f7f6f2]/60 p-3.5 dark:border-teal-100/20 dark:bg-[#1e2c2a]/70">
          <div className="text-xs font-bold text-accent-900 dark:text-accent-200">
            新しいジャンルを追加
          </div>
          <input
            type="text"
            value={newGenreName}
            onChange={(e) => {
              setNewGenreName(e.target.value);
              if (genreMessage) setGenreMessage(null);
            }}
            placeholder="例: 趣味・買い物"
            className="min-h-11 w-full rounded-xl border border-teal-900/15 bg-white px-3.5 text-sm text-teal-950 placeholder:text-[#8c9b96] focus:border-accent-700 focus:outline-none dark:border-teal-100/15 dark:bg-[#162120] dark:text-[#e8f0ee] dark:placeholder:text-[#617570] dark:focus:border-accent-400"
          />
          <div className="flex flex-wrap gap-2">
            {GENRE_COLOR_PALETTE.map((color) => {
              const selected = newGenreColor === color;
              return (
                <button
                  key={color}
                  type="button"
                  onClick={() => setNewGenreColor(color)}
                  aria-label={`新規ジャンル色 ${color}`}
                  aria-pressed={selected}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-transform ${
                    selected
                      ? 'scale-110 ring-2 ring-accent-900 ring-offset-2 dark:ring-accent-200 dark:ring-offset-[#1e2c2a]'
                      : ''
                  }`}
                  style={{ backgroundColor: color }}
                >
                  {selected && <Check className="h-3.5 w-3.5 text-white" />}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void handleAddGenre()}
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent-solid text-sm font-bold text-accent-fg active:bg-accent-solid-active"
          >
            <Plus className="h-4 w-4" />
            ジャンルを追加
          </button>
          {genreMessage && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">
              {genreMessage}
            </p>
          )}
        </div>
      </section>

      {/* 4. JSON Backup */}
      <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs dark:border-teal-100/10 dark:bg-[#162120]">
        <h2 className="text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
          データバックアップ（JSON）
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#5c6b66] dark:text-[#94a8a3]">
          データは端末内（IndexedDB）に保存されています。機種変更やバックアップ時に JSON ファイルを書き出し／読み込みできます。
        </p>

        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-accent-solid px-3 text-sm font-bold text-accent-fg active:bg-accent-solid-active"
          >
            <Download className="h-4 w-4" />
            書き出す
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-accent-700/30 bg-accent-50 px-3 text-sm font-bold text-accent-900 active:bg-accent-100 dark:border-accent-400/30 dark:bg-accent-950/60 dark:text-accent-200 dark:active:bg-accent-900/60"
          >
            <Upload className="h-4 w-4" />
            読み込む
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
          />
        </div>

        {backupMessage && (
          <p
            className={`mt-3 rounded-xl px-3.5 py-2.5 text-xs font-medium ${
              backupMessage.type === 'success'
                ? 'bg-accent-50 text-accent-800 dark:bg-accent-950/60 dark:text-accent-200'
                : 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
            }`}
          >
            {backupMessage.text}
          </p>
        )}
      </section>

      {/* 5. App Version & Update Check */}
      <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs dark:border-teal-100/10 dark:bg-[#162120]">
        <div className="flex items-center gap-2">
          <Info className="h-4 w-4 text-accent-700 dark:text-accent-400" />
          <h2 className="text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
            アプリ情報
          </h2>
        </div>

        <dl className="mt-3 space-y-1.5 rounded-xl bg-[#f7f6f2] px-3.5 py-3 text-xs dark:bg-[#1e2c2a]">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#5c6b66] dark:text-[#94a8a3]">バージョン</dt>
            <dd className="font-bold tabular-nums text-teal-950 dark:text-[#e8f0ee]">
              v{versionInfo.version} ({versionInfo.commit})
            </dd>
          </div>
          {versionInfo.buildTime && (
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[#5c6b66] dark:text-[#94a8a3]">ビルド日時</dt>
              <dd className="font-medium tabular-nums text-teal-950 dark:text-[#e8f0ee]">
                {versionInfo.buildTime}
              </dd>
            </div>
          )}
        </dl>

        <button
          type="button"
          disabled={checkingUpdate}
          onClick={() => void handleCheckUpdate()}
          className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-teal-900/15 bg-[#f7f6f2] px-3 text-xs font-bold text-teal-950 active:bg-accent-50 disabled:opacity-50 dark:border-teal-100/15 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
          最新バージョンを確認
        </button>

        {updateMessage && (
          <p className="mt-2.5 rounded-xl bg-accent-50 px-3.5 py-2 text-xs font-medium text-accent-800 dark:bg-accent-950/60 dark:text-accent-200">
            {updateMessage}
          </p>
        )}
      </section>
    </div>
  );
}
