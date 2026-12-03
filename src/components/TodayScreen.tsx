import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  completeTaskOnDate,
  formatTaskScheduleLabel,
  getCompletionShiftDecision,
  getTodayTasks,
  isSingleTask,
  isTaskNotificationEnabled,
  parseDate,
  toDateString,
  uncompleteTaskOnDate,
} from '../logic';
import type { DateString, Genre, Task, TodayTaskItem } from '../types/domain';
import { ShiftChoiceDialog } from './ShiftChoiceDialog';
import { UnplannedCompleteSheet } from './UnplannedCompleteSheet';

interface TodayScreenProps {
  ready: boolean;
  tasks: readonly Task[];
  genres: readonly Genre[];
  onSaveTask: (task: Task) => Promise<void>;
  onEditTask: (task: Task) => void;
  onOpenCreate: () => void;
}

interface PendingShiftChoice {
  task: Task;
  reason: 'overdue' | 'unplanned';
  overdueFrom: DateString | null;
}

function formatMonthDay(dateStr: DateString): string {
  const { month, day } = parseDate(dateStr);
  return `${month}/${day}`;
}

export function TodayScreen({
  ready,
  tasks,
  genres,
  onSaveTask,
  onEditTask,
  onOpenCreate,
}: TodayScreenProps) {
  const today = useMemo(() => toDateString(new Date()), []);
  const [showCompleted, setShowCompleted] = useState(false);
  const [unplannedOpen, setUnplannedOpen] = useState(false);
  const [pendingChoice, setPendingChoice] = useState<PendingShiftChoice | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const genreMap = useMemo(
    () => new Map(genres.map((g) => [g.id, g])),
    [genres],
  );

  const todayItems = useMemo(() => getTodayTasks(tasks, today), [tasks, today]);
  const pendingItems = useMemo(
    () => todayItems.filter((item) => !item.completed),
    [todayItems],
  );
  const completedItems = useMemo(
    () => todayItems.filter((item) => item.completed),
    [todayItems],
  );

  const todayTaskIdSet = useMemo(
    () => new Set(todayItems.map((i) => i.taskId)),
    [todayItems],
  );

  const unplannedCandidates = useMemo(
    () =>
      tasks.filter(
        (task) =>
          !todayTaskIdSet.has(task.id) &&
          !(isSingleTask(task) && task.doneDates.length > 0) &&
          (task.endDate === null || today < task.endDate),
      ),
    [tasks, todayTaskIdSet, today],
  );

  const executeComplete = async (task: Task, mode: 'once' | 'shift') => {
    const updated = completeTaskOnDate(task, today, mode);
    await onSaveTask(updated);
    setStatusMessage(
      mode === 'shift'
        ? `「${task.name}」を完了し、今日から次回を再計算しました`
        : `「${task.name}」を完了にしました`,
    );
  };

  const handleToggleItem = async (item: TodayTaskItem) => {
    if (item.completed) {
      const updated = uncompleteTaskOnDate(item.task, today);
      await onSaveTask(updated);
      setStatusMessage(`「${item.task.name}」を未完了に戻しました`);
      return;
    }

    const isOverdue = item.kind === 'overdue';
    const decision = getCompletionShiftDecision(item.task, today, isOverdue);

    if (decision === 'ask') {
      setPendingChoice({
        task: item.task,
        reason: isOverdue ? 'overdue' : 'unplanned',
        overdueFrom: isOverdue ? item.scheduledDate : null,
      });
      return;
    }

    await executeComplete(item.task, decision);
  };

  const handleSelectUnplanned = async (task: Task) => {
    setUnplannedOpen(false);
    const decision = getCompletionShiftDecision(task, today, false);
    if (decision === 'ask') {
      setPendingChoice({
        task,
        reason: 'unplanned',
        overdueFrom: null,
      });
      return;
    }
    await executeComplete(task, decision);
  };

  const handleChooseShiftMode = async (mode: 'once' | 'shift') => {
    if (!pendingChoice) return;
    const { task } = pendingChoice;
    setPendingChoice(null);
    await executeComplete(task, mode);
  };

  if (!ready) {
    return (
      <div className="rounded-2xl border border-teal-900/10 bg-white p-6 text-center text-sm text-[#5c6b66] shadow-xs dark:border-teal-100/10 dark:bg-[#162120] dark:text-[#94a8a3]">
        読み込み中...
      </div>
    );
  }

  if (tasks.length === 0) {
    return (
      <section className="rounded-2xl border border-teal-900/10 bg-white p-6 text-center shadow-xs dark:border-teal-100/10 dark:bg-[#162120]">
        <p className="text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
          まだタスクが登録されていません
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-[#5c6b66] dark:text-[#94a8a3]">
          右下の「＋」ボタンから、洗濯や筋トレなどの周期タスクや単発予定を追加してみましょう。
        </p>
        <button
          type="button"
          onClick={onOpenCreate}
          className="mt-4 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-accent-solid px-5 text-sm font-bold text-accent-fg shadow-xs active:bg-accent-solid-active"
        >
          <Plus className="h-4 w-4" />
          最初のタスクを追加
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Status Bar & Show Completed Toggle */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div>
          <h2 className="text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
            今日のタスク
          </h2>
          <p className="text-xs text-[#5c6b66] dark:text-[#94a8a3]">
            {pendingItems.length > 0
              ? `未完了 ${pendingItems.length}件`
              : completedItems.length > 0
                ? '今日の予定はすべて完了！'
                : '今日の予定はありません'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCompleted((prev) => !prev)}
          aria-pressed={showCompleted}
          className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
            showCompleted
              ? 'border-accent-solid-border bg-accent-solid text-accent-fg shadow-2xs'
              : 'border-teal-950/12 bg-white text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#162120] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
          }`}
        >
          {showCompleted ? (
            <Eye className="h-3.5 w-3.5" />
          ) : (
            <EyeOff className="h-3.5 w-3.5" />
          )}
          <span>完了済みを表示</span>
          {completedItems.length > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                showCompleted
                  ? 'bg-black/15 text-accent-fg dark:bg-black/20'
                  : 'bg-accent-50 text-accent-800 dark:bg-accent-900/50 dark:text-accent-200'
              }`}
            >
              {completedItems.length}
            </span>
          )}
        </button>
      </div>

      {/* Feedback Banner */}
      {statusMessage && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-accent-700/15 bg-accent-50 px-3.5 py-2.5 text-xs font-semibold text-accent-900 dark:border-accent-400/20 dark:bg-accent-950/60 dark:text-accent-200">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="shrink-0 text-[11px] font-bold text-accent-700 dark:text-accent-300"
          >
            閉じる
          </button>
        </div>
      )}

      {/* Pending Tasks */}
      {pendingItems.length === 0 ? (
        <section className="rounded-2xl border border-teal-900/10 bg-white px-5 py-7 text-center shadow-xs dark:border-teal-100/10 dark:bg-[#162120]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-accent-50 text-accent-700 dark:bg-accent-900/50 dark:text-accent-300">
            <Sparkles className="h-6 w-6" />
          </div>
          <p className="mt-3 text-sm font-bold text-teal-950 dark:text-[#e8f0ee]">
            {completedItems.length > 0
              ? '今日のタスクはすべて完了しました！'
              : '今日予定されているタスクはありません'}
          </p>
          <p className="mt-1 text-xs text-[#5c6b66] dark:text-[#94a8a3]">
            前倒しで済ませたタスクがあれば、下のボタンから記録できます。
          </p>
        </section>
      ) : (
        <div className="space-y-2.5">
          {pendingItems.map((item) => {
            const genre = genreMap.get(item.task.genreId);
            const color = genre?.color ?? '#0f766e';
            const freq = formatTaskScheduleLabel(item.task);
            const isOverdue = item.kind === 'overdue';

            return (
              <div
                key={item.taskId}
                className={`flex items-center gap-2 rounded-2xl border bg-white p-2.5 shadow-xs dark:bg-[#162120] ${
                  isOverdue
                    ? 'border-amber-300 bg-amber-50/35 dark:border-amber-500/40 dark:bg-amber-950/25'
                    : 'border-teal-900/10 dark:border-teal-100/10'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void handleToggleItem(item)}
                  aria-label={`「${item.task.name}」を完了にする`}
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-accent-700 active:bg-accent-50 dark:text-accent-400 dark:active:bg-[#243634]"
                >
                  <Circle className="h-7 w-7" strokeWidth={2} />
                </button>

                <button
                  type="button"
                  onClick={() => onEditTask(item.task)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 py-1 pr-2 text-left"
                >
                  <span
                    className="h-9 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-teal-950 dark:text-[#e8f0ee]">
                      {item.task.name}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {isOverdue && item.scheduledDate && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                          <AlertTriangle className="h-3 w-3" />
                          期限切れ（{formatMonthDay(item.scheduledDate)}予定）
                        </span>
                      )}
                      {item.missedLabel && (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 font-bold text-rose-800 dark:bg-rose-900/50 dark:text-rose-200">
                          {item.missedLabel}
                        </span>
                      )}
                      {genre && (
                        <span className="rounded-full bg-[#f7f6f2] px-2 py-0.5 font-medium text-[#4b5a55] dark:bg-[#1e2c2a] dark:text-[#b7c7c3]">
                          {genre.name}
                        </span>
                      )}
                      <span className="text-[#5c6b66] dark:text-[#94a8a3]">{freq}</span>
                      {!isTaskNotificationEnabled(item.task) ? (
                        <span
                          className="inline-flex items-center gap-0.5 rounded-full bg-[#f7f6f2] px-1.5 py-0.5 text-[10px] font-semibold text-[#788782] dark:bg-[#1e2c2a] dark:text-[#7c928d]"
                          title="通知OFF"
                        >
                          <BellOff className="h-3 w-3" />
                        </span>
                      ) : item.task.notifyTime ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-accent-50 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-accent-800 dark:bg-accent-900/50 dark:text-accent-200">
                          <Bell className="h-3 w-3" />
                          {item.task.notifyTime}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Completed Tasks (when toggled ON) */}
      {showCompleted && (
        <section className="space-y-2">
          <div className="px-1 text-xs font-bold text-[#5c6b66] dark:text-[#94a8a3]">
            今日の完了済み（{completedItems.length}件）
          </div>
          {completedItems.length === 0 ? (
            <p className="rounded-xl bg-white/80 px-4 py-3 text-center text-xs text-[#5c6b66] dark:bg-[#162120]/80 dark:text-[#94a8a3]">
              今日完了したタスクはまだありません
            </p>
          ) : (
            <div className="space-y-2">
              {completedItems.map((item) => {
                const genre = genreMap.get(item.task.genreId);
                const color = genre?.color ?? '#0f766e';
                const kindTag =
                  item.kind === 'unplanned'
                    ? '予定外完了'
                    : item.kind === 'overdue'
                      ? '期限切れを完了'
                      : '完了';

                return (
                  <div
                    key={item.taskId}
                    className="flex items-center gap-2 rounded-2xl border border-teal-950/8 bg-white/75 p-2.5 opacity-85 dark:border-teal-100/10 dark:bg-[#162120]/75"
                  >
                    <button
                      type="button"
                      onClick={() => void handleToggleItem(item)}
                      aria-label={`「${item.task.name}」を未完了に戻す`}
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-accent-700 active:bg-accent-50 dark:text-accent-400 dark:active:bg-[#243634]"
                    >
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-solid text-accent-fg">
                        <Check className="h-4 w-4" strokeWidth={3} />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onEditTask(item.task)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 py-1 pr-2 text-left"
                    >
                      <span
                        className="h-8 w-1.5 shrink-0 rounded-full opacity-50"
                        style={{ backgroundColor: color }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-[#5c6b66] line-through dark:text-[#7c928d]">
                          {item.task.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5c6b66] dark:text-[#94a8a3]">
                          <span className="rounded-full bg-accent-50 px-2 py-0.5 font-semibold text-accent-800 dark:bg-accent-900/50 dark:text-accent-200">
                            {kindTag}
                          </span>
                          {genre && <span>{genre.name}</span>}
                        </div>
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Bottom Action: Complete Unplanned Task */}
      <div className="pt-1">
        <button
          type="button"
          onClick={() => setUnplannedOpen(true)}
          disabled={unplannedCandidates.length === 0}
          className="flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-accent-700/35 bg-white px-4 text-sm font-bold text-accent-800 shadow-2xs active:bg-accent-50 disabled:opacity-45 dark:border-accent-400/35 dark:bg-[#162120] dark:text-accent-200 dark:active:bg-[#243634]"
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>
            {unplannedCandidates.length > 0
              ? '予定外のタスクを完了'
              : 'ほかに予定外のタスクはありません'}
          </span>
        </button>
      </div>

      {/* Unplanned Task Picker Sheet */}
      {unplannedOpen && (
        <UnplannedCompleteSheet
          tasks={unplannedCandidates}
          genres={genres}
          onSelectTask={(task) => void handleSelectUnplanned(task)}
          onClose={() => setUnplannedOpen(false)}
        />
      )}

      {/* 2-Way Shift Choice Dialog (Overdue exception OR Unplanned 'ask') */}
      {pendingChoice && (
        <ShiftChoiceDialog
          title={`「${pendingChoice.task.name}」の次回予定`}
          description={
            pendingChoice.reason === 'overdue' && pendingChoice.overdueFrom
              ? `期限切れタスク（${formatMonthDay(pendingChoice.overdueFrom)}予定）を今日完了します。過去の未実施記録はカレンダーに残ります。次回以降の予定を選んでください。`
              : '予定外の日に完了します。次回以降の予定をどうしますか？'
          }
          onceLabel="元のペースを維持"
          onceDescription="今日完了を記録し、次回の予定日はそのまま維持します"
          shiftLabel="今日から数え直す"
          shiftDescription="今日を新しい起点にして、次回以降の予定を再計算します"
          onChoose={(mode) => void handleChooseShiftMode(mode)}
          onCancel={() => setPendingChoice(null)}
        />
      )}
    </div>
  );
}
