import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  CalendarArrowUp,
  CalendarOff,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  addDays,
  buildMonthCalendarGrid,
  completeTaskOnDate,
  deleteFromDateOnward,
  deleteOccurrenceOnce,
  formatTaskScheduleLabel,
  getScheduledDates,
  isSingleTask,
  isTaskNotificationEnabled,
  moveOccurrenceAndShift,
  moveOccurrenceOnce,
  parseDate,
  planOccurrenceMove,
  stepYearMonth,
  uncompleteTaskOnDate,
  type DayOccurrenceItem,
} from '../logic';
import type { DateString, Genre, Task } from '../types/domain';
import { ShiftChoiceDialog } from './ShiftChoiceDialog';

interface OccurrenceBottomSheetProps {
  item: DayOccurrenceItem;
  genre: Genre | undefined;
  onSaveTask: (task: Task) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onEditTask: (task: Task) => void;
  onFeedback: (message: string) => void;
  onClose: () => void;
}

const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;

function formatDateJa(dateStr: DateString): string {
  const { year, month, day } = parseDate(dateStr);
  const weekday = WEEKDAYS_JA[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${month}月${day}日（${weekday}）`;
}

export function OccurrenceBottomSheet({
  item,
  genre,
  onSaveTask,
  onDeleteTask,
  onEditTask,
  onFeedback,
  onClose,
}: OccurrenceBottomSheetProps) {
  const { task, occurrence } = item;
  const isSingle = isSingleTask(task);
  const isDone = occurrence.status === 'done';
  const canManipulateSchedule = !occurrence.isUnplannedDone;

  const initialDateParsed = useMemo(
    () => parseDate(occurrence.date),
    [occurrence.date],
  );

  const [mode, setMode] = useState<'actions' | 'move'>('actions');
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [pickerYear, setPickerYear] = useState(initialDateParsed.year);
  const [pickerMonth, setPickerMonth] = useState(initialDateParsed.month);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [pendingMoveAsk, setPendingMoveAsk] = useState<{
    targetDate: DateString;
    canOnce: boolean;
    onceError: string | null;
    canShift: boolean;
    shiftError: string | null;
  } | null>(null);

  const pickerGrid = useMemo(
    () => buildMonthCalendarGrid(pickerYear, pickerMonth),
    [pickerYear, pickerMonth],
  );

  const scheduledSetInPicker = useMemo(
    () =>
      new Set(
        getScheduledDates(task, pickerGrid.rangeStart, pickerGrid.rangeEnd),
      ),
    [task, pickerGrid.rangeStart, pickerGrid.rangeEnd],
  );

  const freqLabel = formatTaskScheduleLabel(task);
  const color = genre?.color ?? '#0f766e';

  const handleToggleDone = async () => {
    const nextTask = isDone
      ? uncompleteTaskOnDate(task, occurrence.date)
      : completeTaskOnDate(task, occurrence.date, 'once');
    await onSaveTask(nextTask);
    onFeedback(
      isDone
        ? `「${task.name}」の完了を取り消しました`
        : `「${task.name}」を完了にしました`,
    );
    onClose();
  };

  const handleDeleteOnce = async () => {
    const nextTask = deleteOccurrenceOnce(task, occurrence.date);
    await onSaveTask(nextTask);
    onFeedback(`「${task.name}」の ${formatDateJa(occurrence.date)} 分を削除しました`);
    onClose();
  };

  const handleDeleteFromDateOnward = async () => {
    const nextTask = deleteFromDateOnward(task, occurrence.date);
    await onSaveTask(nextTask);
    onFeedback(
      `「${task.name}」の ${formatDateJa(occurrence.date)} 以降を削除しました`,
    );
    onClose();
  };

  const handleDeleteAll = async () => {
    await onDeleteTask(task.id);
    onFeedback(
      isSingle
        ? `「${task.name}」の予定を削除しました`
        : `「${task.name}」をすべて削除しました`,
    );
    onClose();
  };

  const handlePickTargetDate = async (targetDate: DateString) => {
    setMoveError(null);
    const plan = planOccurrenceMove(task, occurrence.date, targetDate);

    if (plan.kind === 'blocked') {
      setMoveError(plan.message);
      return;
    }

    if (plan.kind === 'execute') {
      await onSaveTask(plan.nextTask);
      onFeedback(
        isSingle
          ? `「${task.name}」を ${formatDateJa(targetDate)} へ移動しました`
          : plan.mode === 'shift'
            ? `「${task.name}」を ${formatDateJa(targetDate)} へ移動し、以降もずらしました`
            : `「${task.name}」のこの回だけ ${formatDateJa(targetDate)} へ移動しました`,
      );
      onClose();
      return;
    }

    // plan.kind === 'ask'
    setPendingMoveAsk({
      targetDate,
      canOnce: plan.canOnce,
      onceError: plan.onceError,
      canShift: plan.canShift,
      shiftError: plan.shiftError,
    });
  };

  const handleChooseMoveMode = async (chosenMode: 'once' | 'shift') => {
    if (!pendingMoveAsk) return;
    const { targetDate } = pendingMoveAsk;
    setPendingMoveAsk(null);

    const nextTask =
      chosenMode === 'shift'
        ? moveOccurrenceAndShift(task, occurrence.date, targetDate)
        : moveOccurrenceOnce(task, occurrence.date, targetDate);

    await onSaveTask(nextTask);
    onFeedback(
      chosenMode === 'shift'
        ? `「${task.name}」を ${formatDateJa(targetDate)} へ移動し、以降もずらしました`
        : `「${task.name}」のこの回だけ ${formatDateJa(targetDate)} へ移動しました`,
    );
    onClose();
  };

  const handleStepPickerMonth = (delta: number) => {
    const next = stepYearMonth(pickerYear, pickerMonth, delta);
    setPickerYear(next.year);
    setPickerMonth(next.month);
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex items-end justify-center bg-teal-950/40 backdrop-blur-[2px] dark:bg-black/65"
        role="dialog"
        aria-modal="true"
        aria-label={`${task.name} の操作`}
      >
        <div className="safe-bottom flex max-h-[90dvh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-2xl dark:border-t dark:border-teal-100/10 dark:bg-[#162120]">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-teal-950/10 px-5 py-4 dark:border-teal-100/10">
            <div className="flex min-w-0 items-start gap-3">
              {mode === 'move' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('actions');
                    setMoveError(null);
                  }}
                  aria-label="戻る"
                  className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f7f6f2] text-teal-900 active:bg-teal-50 dark:bg-[#1e2c2a] dark:text-teal-200 dark:active:bg-[#243634]"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              ) : (
                <span
                  className="mt-0.5 h-10 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
              )}
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
                  {mode === 'move' ? '移動先の日付を選ぶ' : task.name}
                </h2>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#5c6b66] dark:text-[#94a8a3]">
                  <span className="font-semibold text-teal-800 dark:text-teal-300">
                    {formatDateJa(occurrence.date)}
                  </span>
                  <span>・{freqLabel}</span>
                  {genre && (
                    <span className="rounded-full bg-[#f7f6f2] px-2 py-0.5 text-[11px] dark:bg-[#1e2c2a] dark:text-[#b7c7c3]">
                      {genre.name}
                    </span>
                  )}
                  {!isTaskNotificationEnabled(task) ? (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-[#f7f6f2] px-2 py-0.5 text-[10px] font-semibold text-[#788782] dark:bg-[#1e2c2a] dark:text-[#7c928d]">
                      <BellOff className="h-3 w-3" />
                      通知OFF
                    </span>
                  ) : task.notifyTime ? (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold tabular-nums text-teal-800 dark:bg-teal-900/50 dark:text-teal-200">
                      <Bell className="h-3 w-3" />
                      {task.notifyTime}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f7f6f2] text-[#4b5a55] active:bg-teal-50 dark:bg-[#1e2c2a] dark:text-[#94a8a3] dark:active:bg-[#243634]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4">
            {mode === 'actions' ? (
              <div className="space-y-4">
                {/* Primary One-Tap Actions */}
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleDone()}
                    className={`flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold shadow-xs ${
                      isDone
                        ? 'border border-teal-700/30 bg-teal-50 text-teal-900 active:bg-teal-100 dark:border-teal-400/30 dark:bg-teal-950/60 dark:text-teal-200 dark:active:bg-teal-900/60'
                        : 'bg-teal-700 text-white active:bg-teal-800 dark:bg-teal-600 dark:active:bg-teal-500'
                    }`}
                  >
                    {isDone ? (
                      <>
                        <RotateCcw className="h-4 w-4" />
                        未完了に戻す
                      </>
                    ) : (
                      <>
                        <Check className="h-5 w-5" />
                        完了にする
                      </>
                    )}
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onEditTask(task);
                      }}
                      className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-teal-950/12 bg-[#f7f6f2] text-sm font-bold text-teal-950 active:bg-teal-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]"
                    >
                      <Pencil className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                      {isSingle ? '予定を編集' : 'タスクを編集'}
                    </button>

                    <button
                      type="button"
                      disabled={!canManipulateSchedule}
                      onClick={() => {
                        setMoveError(null);
                        setMode('move');
                      }}
                      className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-teal-950/12 bg-[#f7f6f2] text-sm font-bold text-teal-950 active:bg-teal-50 disabled:opacity-40 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]"
                    >
                      <CalendarArrowUp className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                      別の日に移動
                    </button>
                  </div>

                  {!canManipulateSchedule && (
                    <p className="px-1 text-[11px] text-[#5c6b66] dark:text-[#94a8a3]">
                      予定外完了の記録です。未完了に戻す・編集・すべて削除を行えます。
                    </p>
                  )}
                </div>

                {/* Delete Buttons (Single: 1-step delete; Recurring: 3-stage delete) */}
                <div className="space-y-2 border-t border-teal-950/10 pt-3.5 dark:border-teal-100/10">
                  <div className="px-0.5 text-xs font-bold text-[#5c6b66] dark:text-[#94a8a3]">
                    削除
                  </div>

                  {isSingle ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAll(true)}
                      className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-red-300 bg-red-50/80 px-3 text-sm font-bold text-red-800 active:bg-red-100 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300 dark:active:bg-red-900/50"
                    >
                      <Trash2 className="h-4 w-4" />
                      この予定を削除
                    </button>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={!canManipulateSchedule}
                        onClick={() => void handleDeleteOnce()}
                        className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border border-red-200/80 bg-red-50/50 px-1.5 py-2 text-center text-[11px] font-bold text-red-800 active:bg-red-100 disabled:opacity-40 dark:border-red-500/30 dark:bg-red-950/35 dark:text-red-300 dark:active:bg-red-900/50"
                      >
                        <XCircle className="h-4 w-4" />
                        <span className="leading-tight">この日だけ削除</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDeleteFromDateOnward()}
                        className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border border-red-200/80 bg-red-50/75 px-1.5 py-2 text-center text-[11px] font-bold text-red-800 active:bg-red-100 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300 dark:active:bg-red-900/50"
                      >
                        <CalendarOff className="h-4 w-4" />
                        <span className="leading-tight">この日以降を削除</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAll(true)}
                        className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border border-red-300 bg-red-100/70 px-1.5 py-2 text-center text-[11px] font-bold text-red-900 active:bg-red-200 dark:border-red-500/45 dark:bg-red-950/60 dark:text-red-200 dark:active:bg-red-900/70"
                      >
                        <Trash2 className="h-4 w-4" />
                        <span className="leading-tight">すべて削除</span>
                      </button>
                    </div>
                  )}

                  {confirmDeleteAll && (
                    <div className="mt-2 space-y-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 dark:border-red-500/35 dark:bg-red-950/45">
                      <p className="text-xs font-semibold leading-relaxed text-red-800 dark:text-red-200">
                        {isSingle
                          ? `「${task.name}」の予定を削除します。よろしいですか？`
                          : `「${task.name}」の過去・未来の記録を含めて完全に削除します。よろしいですか？`}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAll(false)}
                          className="min-h-11 rounded-xl border border-red-200 bg-white text-xs font-bold text-[#4b5a55] dark:border-red-500/30 dark:bg-[#162120] dark:text-[#b7c7c3]"
                        >
                          キャンセル
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAll()}
                          className="min-h-11 rounded-xl bg-red-600 text-xs font-bold text-white active:bg-red-700"
                        >
                          {isSingle ? '削除する' : '完全に削除する'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Move Destination Date Picker (Zero dropdowns, 1-tap selection) */
              <div className="space-y-3.5">
                {/* Quick Offset Buttons */}
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: '前日', date: addDays(occurrence.date, -1) },
                    { label: '翌日', date: addDays(occurrence.date, 1) },
                    { label: '2日後', date: addDays(occurrence.date, 2) },
                    { label: '1週間後', date: addDays(occurrence.date, 7) },
                  ].map((quick) => (
                    <button
                      key={quick.label}
                      type="button"
                      onClick={() => void handlePickTargetDate(quick.date)}
                      className="min-h-10 rounded-xl border border-teal-900/15 bg-[#f7f6f2] text-xs font-bold text-teal-950 active:bg-teal-100 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]"
                    >
                      {quick.label}
                    </button>
                  ))}
                </div>

                {moveError && (
                  <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300">
                    {moveError}
                  </p>
                )}

                {/* Mini Month Calendar */}
                <div className="overflow-hidden rounded-2xl border border-teal-950/10 bg-[#f7f6f2]/60 dark:border-teal-100/12 dark:bg-[#121c1b]">
                  <div className="flex items-center justify-between border-b border-teal-950/8 bg-white px-3 py-2 dark:border-teal-100/10 dark:bg-[#162120]">
                    <button
                      type="button"
                      onClick={() => handleStepPickerMonth(-1)}
                      aria-label="前の月"
                      className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f7f6f2] text-teal-900 active:bg-teal-50 dark:bg-[#1e2c2a] dark:text-teal-200 dark:active:bg-[#243634]"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="text-sm font-bold tabular-nums text-teal-950 dark:text-[#e8f0ee]">
                      {pickerYear}年{pickerMonth}月
                    </span>
                    <button
                      type="button"
                      onClick={() => handleStepPickerMonth(1)}
                      aria-label="次の月"
                      className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f7f6f2] text-teal-900 active:bg-teal-50 dark:bg-[#1e2c2a] dark:text-teal-200 dark:active:bg-[#243634]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-7 py-1 text-center text-[10px] font-bold text-[#5c6b66] dark:text-[#94a8a3]">
                    {WEEKDAYS_JA.map((w) => (
                      <div key={w}>{w}</div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1 px-2 pb-2.5">
                    {pickerGrid.cells.map((cell) => {
                      const isOrigin = cell.date === occurrence.date;
                      const hasSameTask = scheduledSetInPicker.has(cell.date);
                      const isAfterEnd =
                        task.endDate !== null && cell.date >= task.endDate;

                      return (
                        <button
                          key={cell.date}
                          type="button"
                          disabled={isOrigin || isAfterEnd}
                          onClick={() => void handlePickTargetDate(cell.date)}
                          className={`flex h-10 flex-col items-center justify-center rounded-xl text-xs font-bold tabular-nums transition-colors ${
                            isOrigin
                              ? 'bg-teal-700 text-white dark:bg-teal-600'
                              : isAfterEnd
                                ? 'text-[#c0cbc7] opacity-40 dark:text-[#4b5f5a]'
                                : cell.inCurrentMonth
                                  ? 'bg-white text-teal-950 shadow-2xs active:bg-teal-100 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                                  : 'bg-white/40 text-[#8c9b96] active:bg-teal-50 dark:bg-[#162120]/50 dark:text-[#5d716c] dark:active:bg-[#243634]'
                          }`}
                        >
                          <span>{cell.dayOfMonth}</span>
                          {hasSameTask && !isOrigin && (
                            <span
                              className="mt-0.5 h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <p className="px-1 text-[11px] leading-relaxed text-[#5c6b66] dark:text-[#94a8a3]">
                  {isSingle
                    ? '移動先の日付をタップしてください。'
                    : '● 印はすでにこのタスクの予定がある日です（「この回だけ移動」では重複不可）。'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {pendingMoveAsk && (
        <ShiftChoiceDialog
          title={`「${task.name}」の移動方法`}
          description={`${formatDateJa(occurrence.date)} → ${formatDateJa(pendingMoveAsk.targetDate)} へ移動します。次回以降の予定をどうしますか？`}
          onceLabel="この回だけ移動"
          onceDescription="この1回だけ日付を変更し、次回以降は元のペースを維持します"
          onceDisabled={!pendingMoveAsk.canOnce}
          onceDisabledReason={pendingMoveAsk.onceError}
          shiftLabel="次回以降もずらす"
          shiftDescription="移動先の日を新しい起点にして、以降の予定を再計算します（過去記録は保持）"
          shiftDisabled={!pendingMoveAsk.canShift}
          shiftDisabledReason={pendingMoveAsk.shiftError}
          onChoose={(chosen) => void handleChooseMoveMode(chosen)}
          onCancel={() => setPendingMoveAsk(null)}
        />
      )}
    </>
  );
}
