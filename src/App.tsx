import { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Plus,
  Settings,
} from 'lucide-react';
import { SettingsScreen } from './components/SettingsScreen';
import { TaskEditorSheet } from './components/TaskEditorSheet';
import { formatFrequencyLabel } from './logic';
import { useAppData } from './store/AppDataContext';
import type { Task } from './types/domain';
import { formatJapaneseDate } from './utils/pwa';

type TabKey = 'today' | 'calendar' | 'settings';

const TABS: { key: TabKey; label: string; icon: typeof CheckCircle2 }[] = [
  { key: 'today', label: '今日', icon: CheckCircle2 },
  { key: 'calendar', label: 'カレンダー', icon: CalendarDays },
  { key: 'settings', label: '設定', icon: Settings },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  const { ready, error, tasks, genres, settings, saveTask, removeTask } = useAppData();
  const todayLabel = formatJapaneseDate(new Date());

  const genreMap = useMemo(
    () => new Map(genres.map((g) => [g.id, g])),
    [genres],
  );

  const openCreateSheet = () => {
    setEditingTask(null);
    setEditorOpen(true);
  };

  const openEditSheet = (task: Task) => {
    setEditingTask(task);
    setEditorOpen(true);
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setEditingTask(null);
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

      <main className="flex-1 space-y-4 px-4 pt-4 pb-32">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {activeTab === 'today' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-base font-bold text-teal-950">登録済みのタスク</h2>
              <span className="text-xs font-medium text-[#5c6b66]">
                {ready ? `${tasks.length}件` : '読込中...'}
              </span>
            </div>

            {ready && tasks.length === 0 ? (
              <div className="rounded-2xl border border-teal-900/10 bg-white p-6 text-center shadow-xs">
                <p className="text-sm font-semibold text-teal-950">
                  まだタスクが登録されていません
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5c6b66]">
                  右下の「＋」ボタンから、洗濯や筋トレなどの周期タスクを追加してみましょう。
                </p>
                <button
                  type="button"
                  onClick={openCreateSheet}
                  className="mt-4 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-bold text-white shadow-xs active:bg-teal-800"
                >
                  <Plus className="h-4 w-4" />
                  最初のタスクを追加
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {tasks.map((task) => {
                  const genre = genreMap.get(task.genreId);
                  const freqLabel = formatFrequencyLabel(
                    task.count,
                    task.periodLength,
                    task.periodUnit,
                  );
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => openEditSheet(task)}
                      className="flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border border-teal-900/10 bg-white px-4 py-3 text-left shadow-xs active:bg-teal-50/60"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="h-9 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: genre?.color ?? '#0f766e' }}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-teal-950">
                            {task.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#5c6b66]">
                            <span className="font-semibold text-teal-800">
                              {freqLabel}
                            </span>
                            {genre && (
                              <span className="rounded-full bg-[#f7f6f2] px-2 py-0.5 text-[11px]">
                                {genre.name}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#8c9b96]" />
                    </button>
                  );
                })}
              </div>
            )}

            <p className="px-1 text-[11px] leading-relaxed text-[#5c6b66]">
              タスクをタップして編集できます。当日リスト・チェック完了・繰り越し表示は Step 6 で追加します。
            </p>
          </section>
        )}

        {activeTab === 'calendar' && (
          <section className="rounded-2xl border border-teal-900/10 bg-white p-5 shadow-xs">
            <h2 className="text-base font-bold text-teal-950">カレンダー</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#5c6b66]">
              次の Step 5 で月カレンダー表示とジャンル切替トグルを実装します。
            </p>
            <p className="mt-2 text-xs text-teal-800">
              現在の登録タスク: {tasks.length}件（配置準備完了）
            </p>
          </section>
        )}

        {activeTab === 'settings' && <SettingsScreen />}
      </main>

      {/* Thumb-friendly Floating "+" Button */}
      {activeTab !== 'settings' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-30 mx-auto flex max-w-md justify-end px-4">
          <button
            type="button"
            onClick={openCreateSheet}
            aria-label="新しいタスクを追加"
            className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-lg shadow-teal-950/20 active:scale-95 active:bg-teal-800"
          >
            <Plus className="h-7 w-7" strokeWidth={2.5} />
          </button>
        </div>
      )}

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

      {editorOpen && (
        <TaskEditorSheet
          editingTask={editingTask}
          genres={genres}
          settings={settings}
          onSave={saveTask}
          onDelete={removeTask}
          onClose={closeEditor}
        />
      )}
    </div>
  );
}

export default App;
