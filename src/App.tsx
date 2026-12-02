import { useRef, useState, type ChangeEvent } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Database,
  Download,
  Settings,
  Smartphone,
  Upload,
} from 'lucide-react';
import { downloadBackupJson, readBackupFile } from './db';
import { useAppData } from './store/AppDataContext';
import { formatJapaneseDate, isStandaloneDisplayMode } from './utils/pwa';

type TabKey = 'today' | 'calendar' | 'settings';

const TABS: { key: TabKey; label: string; icon: typeof CheckCircle2 }[] = [
  { key: 'today', label: '今日', icon: CheckCircle2 },
  { key: 'calendar', label: 'カレンダー', icon: CalendarDays },
  { key: 'settings', label: '設定', icon: Settings },
];

function detectStandalone(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return isStandaloneDisplayMode(window.matchMedia?.bind(window), nav.standalone);
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [backupMessage, setBackupMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { ready, error, tasks, genres, exportJson, importJson } = useAppData();
  const todayLabel = formatJapaneseDate(new Date());
  const standalone = detectStandalone();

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
    if (!file) {
      return;
    }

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

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-[#f7f6f2] text-[#1c2422]">
      <header className="safe-top sticky top-0 z-10 border-b border-teal-950/8 bg-[#f7f6f2]/95 px-5 pb-3 backdrop-blur">
        <div className="flex items-baseline justify-between">
          <div className="flex items-center gap-2">
            <img
              src="./favicon.svg"
              alt="めぐり"
              className="h-7 w-7 rounded-lg shadow-xs"
            />
            <h1 className="text-xl font-bold tracking-tight text-teal-950">めぐり</h1>
          </div>
          <span className="text-sm font-medium text-[#5c6b66]">{todayLabel}</span>
        </div>
      </header>

      <main className="flex-1 space-y-4 px-4 pt-5 pb-28">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
              <Smartphone className="h-3.5 w-3.5" />
              {standalone ? 'ホーム画面アプリ（standalone）' : 'ブラウザ表示中'}
            </span>
            <span className="text-xs font-medium text-[#5c6b66]">Step 3</span>
          </div>

          {activeTab === 'today' && (
            <div className="mt-4 space-y-3">
              <h2 className="text-lg font-bold text-teal-950">今日のリスト</h2>
              <p className="text-sm leading-relaxed text-[#5c6b66]">
                端末内データ保存（IndexedDB）と JSON バックアップの準備が完了しました。次の Step 4 でタスク作成・設定画面を実装します。
              </p>
              <div className="flex items-center gap-2 rounded-xl bg-[#f7f6f2] px-3.5 py-2.5 text-xs text-[#4b5a55]">
                <Database className="h-4 w-4 shrink-0 text-teal-700" />
                <span>
                  {ready
                    ? `保存データ: ジャンル ${genres.length}件 ／ タスク ${tasks.length}件`
                    : '端末内データを読み込み中...'}
                </span>
              </div>
            </div>
          )}

          {activeTab === 'calendar' && (
            <div className="mt-4 space-y-3">
              <h2 className="text-lg font-bold text-teal-950">カレンダー</h2>
              <p className="text-sm leading-relaxed text-[#5c6b66]">
                Step 5 で月カレンダー表示とジャンル切替トグルを実装予定です。
              </p>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="mt-4 space-y-4">
              <div>
                <h2 className="text-lg font-bold text-teal-950">設定</h2>
                <p className="mt-1 text-xs text-[#5c6b66]">
                  初期ジャンル {genres.length}件・タスク {tasks.length}件 が端末内（IndexedDB）に保存されています。
                </p>
              </div>

              <div className="space-y-2 rounded-xl bg-[#f7f6f2] p-3.5">
                <div className="text-xs font-semibold text-teal-900">登録ジャンル</div>
                <div className="flex flex-wrap gap-2">
                  {genres.map((genre) => (
                    <span
                      key={genre.id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-[#1c2422] shadow-2xs"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: genre.color }}
                      />
                      {genre.name}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-sm font-semibold text-teal-950">
                  データバックアップ（JSON）
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleExport()}
                    className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-teal-700 px-3 text-sm font-semibold text-white active:bg-teal-800"
                  >
                    <Download className="h-4 w-4" />
                    書き出す
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-teal-700/30 bg-teal-50 px-3 text-sm font-semibold text-teal-900 active:bg-teal-100"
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
                    className={`rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                      backupMessage.type === 'success'
                        ? 'bg-teal-50 text-teal-800'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {backupMessage.text}
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      </main>

      <nav
        aria-label="メインナビゲーション"
        className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-teal-950/10 bg-white/95 backdrop-blur"
      >
        <div className="mx-auto grid max-w-md grid-cols-3 px-2 pt-2">
          {TABS.map(({ key, label, icon: Icon }) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-[#5c6b66] active:bg-teal-950/5'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 2} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default App;
