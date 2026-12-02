import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  Check,
  Download,
  Eye,
  EyeOff,
  Palette,
  Plus,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { downloadBackupJson, GENRE_COLOR_PALETTE, readBackupFile } from '../db';
import {
  getExistingPushSubscription,
  isNotificationConfigured,
  isWebPushSupported,
  subscribeDeviceForWebPush,
  unsubscribeDeviceForWebPush,
} from '../services/notificationSync';
import { useAppData } from '../store/AppDataContext';
import type { Genre, MissedMode, ShiftMode } from '../types/domain';
import { createId, stepTimeString } from '../utils/time';

const TIME_PRESETS = ['07:00', '07:30', '08:00', '21:00'] as const;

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

  // Notification connection draft fields
  const [workerUrlDraft, setWorkerUrlDraft] = useState(settings.workerUrl);
  const [workerTokenDraft, setWorkerTokenDraft] = useState(settings.workerToken);
  const [showToken, setShowToken] = useState(false);
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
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
      if (syncRes.ok) {
        setNotifyFeedback({
          type: 'success',
          text: `この端末の通知を有効化し、今後60日分（${syncRes.dayCount}日分）を同期しました！テスト通知をお試しください。`,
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
      const res = await unsubscribeDeviceForWebPush(buildDraftSettings());
      if (res.ok) {
        setDeviceSubscribed(false);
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
      if (res.ok) {
        setNotifyFeedback({
          type: 'success',
          text: `保存して同期しました（今後60日分のうち ${res.dayCount}日分に通知予定）。`,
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

  return (
    <div className="space-y-4">
      {/* 1. Summary Notification Time & Web Push Integration */}
      <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-bold text-teal-950">まとめ通知</h2>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#f7f6f2] p-1">
            <button
              type="button"
              onClick={() => void updateSettings({ ...settings, notifyEnabled: true })}
              aria-pressed={settings.notifyEnabled}
              className={`min-h-9 rounded-lg px-3 text-xs font-bold transition-colors ${
                settings.notifyEnabled
                  ? 'bg-teal-700 text-white shadow-2xs'
                  : 'text-[#5c6b66]'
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
                  ? 'bg-teal-900/15 text-teal-950'
                  : 'text-[#5c6b66]'
              }`}
            >
              OFF
            </button>
          </div>
        </div>

        {/* Time Stepper (15-min increments) */}
        <div className="mt-4 rounded-xl bg-[#f7f6f2] p-4">
          <div className="text-center text-3xl font-bold tracking-wider tabular-nums text-teal-950">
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
                className="min-h-11 rounded-xl border border-teal-900/15 bg-white text-xs font-bold text-teal-900 shadow-2xs active:bg-teal-50"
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
                      ? 'border-teal-800 bg-teal-700 text-white'
                      : 'border-teal-950/10 bg-white/80 text-[#5c6b66] active:bg-teal-50'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        {/* Cloudflare Worker + Web Push Settings */}
        <div className="mt-4 space-y-3 border-t border-teal-950/10 pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-teal-950">
              プッシュ通知連携（Web Push）
            </span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                syncState.status === 'synced'
                  ? 'bg-teal-50 text-teal-800'
                  : syncState.status === 'error'
                    ? 'bg-red-50 text-red-700'
                    : deviceSubscribed
                      ? 'bg-teal-50 text-teal-800'
                      : configured
                        ? 'bg-[#f7f6f2] text-[#4b5a55]'
                        : 'bg-amber-50 text-amber-800'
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
              className="block text-[11px] font-bold text-[#5c6b66]"
            >
              Cloudflare Worker URL
            </label>
            <input
              id="worker-url-input"
              type="url"
              value={workerUrlDraft}
              onChange={(e) => setWorkerUrlDraft(e.target.value)}
              placeholder="https://meguri-notify.your-subdomain.workers.dev"
              className="min-h-11 w-full rounded-xl border border-teal-900/15 bg-[#f7f6f2] px-3.5 text-xs text-teal-950 placeholder:text-[#8c9b96] focus:border-teal-700 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="worker-token-input"
              className="block text-[11px] font-bold text-[#5c6b66]"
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
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-teal-900/15 bg-[#f7f6f2] px-3.5 text-xs text-teal-950 placeholder:text-[#8c9b96] focus:border-teal-700 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowToken((prev) => !prev)}
                aria-label={showToken ? 'トークンを隠す' : 'トークンを表示'}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-900/15 bg-[#f7f6f2] text-[#4b5a55] active:bg-teal-50"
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
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-3 text-sm font-bold text-white shadow-xs active:bg-teal-800 disabled:opacity-50"
            >
              <BellRing className="h-4 w-4" />
              {deviceSubscribed ? 'この端末の通知を再登録' : 'この端末で通知を有効化'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={notifyBusy}
                onClick={() => void handleSaveAndSyncNotifications()}
                className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-teal-900/15 bg-[#f7f6f2] px-3 text-xs font-bold text-teal-950 active:bg-teal-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${notifyBusy ? 'animate-spin' : ''}`} />
                60日分を同期
              </button>
              <button
                type="button"
                disabled={notifyBusy}
                onClick={() => void handleSendTestNotification()}
                className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-teal-700/30 bg-teal-50 px-3 text-xs font-bold text-teal-900 active:bg-teal-100 disabled:opacity-50"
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
                className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-[#5c6b66] active:bg-[#f7f6f2]"
              >
                <BellOff className="h-3.5 w-3.5" />
                この端末の通知登録を解除
              </button>
            )}
          </div>

          {(notifyFeedback || syncState.error) && (
            <p
              className={`break-words [overflow-wrap:anywhere] rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                notifyFeedback?.type === 'success'
                  ? 'bg-teal-50 text-teal-800'
                  : 'bg-red-50 text-red-700'
              }`}
            >
              {notifyFeedback ? notifyFeedback.text : syncState.error}
            </p>
          )}

          <p className="text-[11px] leading-relaxed text-[#5c6b66]">
            ※ 追加アプリ不要で「めぐり」から直接プッシュ通知が届きます。各タスク・予定の編集画面から個別の通知ON/OFFや時刻も設定できます（接続情報はこの端末内にのみ保存されます）。
          </p>
        </div>
      </section>

      {/* 2. New Task Defaults */}
      <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-teal-700" />
          <h2 className="text-base font-bold text-teal-950">新規タスクの初期ルール</h2>
        </div>

        <div className="mt-4 space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-bold text-[#5c6b66]">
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
                        ? 'border-teal-800 bg-teal-700 text-white shadow-2xs'
                        : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-teal-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-[#5c6b66]">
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
                        ? 'border-teal-800 bg-teal-700 text-white shadow-2xs'
                        : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-teal-50'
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
      <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-teal-700" />
          <h2 className="text-base font-bold text-teal-950">ジャンル管理</h2>
        </div>
        <p className="mt-1 text-xs text-[#5c6b66]">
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
                className="overflow-hidden rounded-xl border border-teal-950/10 bg-[#f7f6f2]"
              >
                <button
                  type="button"
                  onClick={() => startEditGenre(genre)}
                  className="flex min-h-12 w-full items-center justify-between px-3.5 text-left active:bg-teal-950/5"
                >
                  <span className="flex items-center gap-2.5">
                    <span
                      className="h-4 w-4 rounded-full shadow-2xs"
                      style={{ backgroundColor: genre.color }}
                    />
                    <span className="text-sm font-semibold text-teal-950">
                      {genre.name}
                    </span>
                  </span>
                  <span className="text-xs font-medium text-[#5c6b66]">
                    {count}件{isEditing ? ' ▲' : ' ▼'}
                  </span>
                </button>

                {isEditing && (
                  <div className="space-y-3 border-t border-teal-950/10 bg-white p-3.5">
                    <input
                      type="text"
                      value={editGenreName}
                      onChange={(e) => setEditGenreName(e.target.value)}
                      placeholder="ジャンル名"
                      className="min-h-11 w-full rounded-xl border border-teal-900/15 bg-[#f7f6f2] px-3.5 text-sm text-teal-950 focus:border-teal-700 focus:bg-white focus:outline-none"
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
                              selected ? 'scale-110 ring-2 ring-teal-900 ring-offset-2' : ''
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
                        className="min-h-11 flex-1 rounded-xl bg-teal-700 text-sm font-bold text-white active:bg-teal-800"
                      >
                        保存
                      </button>
                      {genres.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteGenre(genre.id)}
                          className="flex min-h-11 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-bold text-red-700 active:bg-red-100"
                        >
                          <Trash2 className="h-4 w-4" />
                          削除
                        </button>
                      )}
                    </div>
                    {count > 0 && fallbackGenre && (
                      <p className="text-[11px] text-[#5c6b66]">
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
        <div className="mt-4 space-y-2.5 rounded-xl border border-dashed border-teal-900/20 bg-[#f7f6f2]/60 p-3.5">
          <div className="text-xs font-bold text-teal-900">新しいジャンルを追加</div>
          <input
            type="text"
            value={newGenreName}
            onChange={(e) => {
              setNewGenreName(e.target.value);
              if (genreMessage) setGenreMessage(null);
            }}
            placeholder="例: 趣味・買い物"
            className="min-h-11 w-full rounded-xl border border-teal-900/15 bg-white px-3.5 text-sm text-teal-950 placeholder:text-[#8c9b96] focus:border-teal-700 focus:outline-none"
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
                    selected ? 'scale-110 ring-2 ring-teal-900 ring-offset-2' : ''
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
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 text-sm font-bold text-white active:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            ジャンルを追加
          </button>
          {genreMessage && (
            <p className="text-xs font-medium text-red-600">{genreMessage}</p>
          )}
        </div>
      </section>

      {/* 4. JSON Backup */}
      <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs">
        <h2 className="text-base font-bold text-teal-950">データバックアップ（JSON）</h2>
        <p className="mt-1 text-xs leading-relaxed text-[#5c6b66]">
          データは端末内（IndexedDB）に保存されています。機種変更やバックアップ時に JSON ファイルを書き出し／読み込みできます。
        </p>

        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-teal-700 px-3 text-sm font-bold text-white active:bg-teal-800"
          >
            <Download className="h-4 w-4" />
            書き出す
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-teal-700/30 bg-teal-50 px-3 text-sm font-bold text-teal-900 active:bg-teal-100"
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
                ? 'bg-teal-50 text-teal-800'
                : 'bg-red-50 text-red-700'
            }`}
          >
            {backupMessage.text}
          </p>
        )}
      </section>
    </div>
  );
}
