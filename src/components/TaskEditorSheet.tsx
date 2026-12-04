import { useMemo, useState } from 'react';
import { Bell, BellOff, Calendar, Clock, Repeat, Trash2, X } from 'lucide-react';
import {
  addDays,
  clampCount,
  createSingleTask,
  createTask,
  formatFrequencyLabel,
  getMaxCountForPeriod,
  getScheduledDates,
  isSingleTask,
  isTaskNotificationEnabled,
  parseDate,
  toDateString,
  updateSingleTaskDate,
  updateTaskFrequency,
} from '../logic';
import type {
  DateString,
  Genre,
  MissedMode,
  PeriodUnit,
  Settings,
  ShiftMode,
  Task,
  TaskKind,
} from '../types/domain';
import { createId, stepTimeString } from '../utils/time';
import { BottomSheet } from './BottomSheet';
import { StepperControl } from './StepperControl';

type TaskNotifyMode = 'default' | 'custom' | 'off';

const CUSTOM_TIME_PRESETS = ['07:00', '12:00', '18:00', '21:00'] as const;

interface TaskEditorSheetProps {
  /** Existing task when editing; null when creating a new task */
  editingTask: Task | null;
  /** Optional initial date when creating from Calendar screen */
  initialDate?: DateString;
  /** Optional initial kind ('recurring' | 'single') when creating */
  initialKind?: TaskKind;
  genres: readonly Genre[];
  settings: Settings;
  onSave: (task: Task) => Promise<void>;
  onDelete?: (taskId: string) => Promise<void>;
  onClose: () => void;
}

const PERIOD_UNIT_OPTIONS: { value: PeriodUnit; label: string; unitSuffix: string }[] = [
  { value: 'day', label: '日', unitSuffix: '日' },
  { value: 'week', label: '週', unitSuffix: '週間' },
  { value: 'month', label: '月', unitSuffix: 'か月' },
];

const SHIFT_MODE_OPTIONS: { value: ShiftMode; label: string; desc: string }[] = [
  { value: 'once', label: 'この回だけ', desc: '元のペースを維持' },
  { value: 'shift', label: '以降もずらす', desc: 'その日から数え直す' },
  { value: 'ask', label: '毎回選ぶ', desc: '実行時に2択で確認' },
];

const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;

function formatShortDate(dateStr: DateString): string {
  const { year, month, day } = parseDate(dateStr);
  const weekday = WEEKDAYS_JA[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${month}/${day}(${weekday})`;
}

export function TaskEditorSheet({
  editingTask,
  initialDate,
  initialKind,
  genres,
  settings,
  onSave,
  onDelete,
  onClose,
}: TaskEditorSheetProps) {
  const today = useMemo(() => toDateString(new Date()), []);
  const isEditing = editingTask !== null;

  const [taskKind, setTaskKind] = useState<TaskKind>(
    editingTask
      ? isSingleTask(editingTask)
        ? 'single'
        : 'recurring'
      : (initialKind ?? 'recurring'),
  );
  const isSingle = taskKind === 'single';

  const [name, setName] = useState(editingTask?.name ?? '');
  const [genreId, setGenreId] = useState(
    editingTask?.genreId ?? genres[0]?.id ?? 'genre-housework',
  );
  const [periodUnit, setPeriodUnit] = useState<PeriodUnit>(
    editingTask?.periodUnit ?? 'day',
  );
  const [periodLength, setPeriodLength] = useState(editingTask?.periodLength ?? 3);
  const [count, setCount] = useState(editingTask?.count ?? 1);
  const [startDate, setStartDate] = useState<DateString>(
    editingTask?.schedules[0]?.anchorDate ?? initialDate ?? today,
  );
  const [shiftMode, setShiftMode] = useState<ShiftMode>(
    editingTask?.shiftMode ?? settings.defaultShiftMode,
  );
  const [missedMode, setMissedMode] = useState<MissedMode>(
    editingTask?.missedMode ?? settings.defaultMissedMode,
  );
  const [notifyMode, setNotifyMode] = useState<TaskNotifyMode>(() => {
    if (!editingTask) return 'default';
    if (!isTaskNotificationEnabled(editingTask)) return 'off';
    return editingTask.notifyTime ? 'custom' : 'default';
  });
  const [customNotifyTime, setCustomNotifyTime] = useState<string>(
    editingTask?.notifyTime ?? settings.notifyTime,
  );
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const missedModeOptions: { value: MissedMode; label: string; desc: string }[] = [
    {
      value: 'carry',
      label: '翌日以降に繰り越す',
      desc: isSingle ? '完了するまで残る' : '次回予定日まで残る',
    },
    { value: 'drop', label: 'その日で消える', desc: '未実施は繰り越さない' },
  ];

  const maxCount = getMaxCountForPeriod(periodLength, periodUnit);
  const effectiveCount = clampCount(count, periodLength, periodUnit);
  const unitSuffix =
    PERIOD_UNIT_OPTIONS.find((u) => u.value === periodUnit)?.unitSuffix ?? '日';

  const frequencyLabel = formatFrequencyLabel(effectiveCount, periodLength, periodUnit);

  const previewDates = useMemo(() => {
    if (isSingle) return [];
    const previewAnchor = isEditing ? today : startDate;
    const previewTask = createTask({
      id: 'preview',
      name: 'preview',
      genreId,
      count: effectiveCount,
      periodLength,
      periodUnit,
      startDate: previewAnchor,
      shiftMode,
      missedMode,
    });
    const horizonDays =
      periodUnit === 'month' ? periodLength * 125 : periodLength * 35;
    const endRange = addDays(previewAnchor, Math.min(400, Math.max(45, horizonDays)));
    return getScheduledDates(previewTask, previewAnchor, endRange).slice(0, 4);
  }, [
    isSingle,
    isEditing,
    today,
    startDate,
    genreId,
    effectiveCount,
    periodLength,
    periodUnit,
    shiftMode,
    missedMode,
  ]);

  const handleUnitChange = (nextUnit: PeriodUnit) => {
    setPeriodUnit(nextUnit);
    setCount((prev) => clampCount(prev, periodLength, nextUnit));
  };

  const handlePeriodLengthChange = (nextLength: number) => {
    const clamped = Math.max(1, nextLength);
    setPeriodLength(clamped);
    setCount((prev) => clampCount(prev, clamped, periodUnit));
  };

  const handleSubmit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setValidationError(
        isSingle ? '予定名を入力してください。' : 'タスク名を入力してください。',
      );
      return;
    }
    setValidationError(null);
    setSubmitting(true);

    const resolvedNotifyEnabled = notifyMode !== 'off';
    const resolvedNotifyTime = notifyMode === 'custom' ? customNotifyTime : null;

    try {
      let nextTask: Task;
      if (isSingle) {
        if (editingTask) {
          const dateUpdated =
            editingTask.schedules[0]?.anchorDate !== startDate
              ? updateSingleTaskDate(editingTask, startDate)
              : editingTask;
          nextTask = {
            ...dateUpdated,
            kind: 'single',
            name: trimmed,
            genreId,
            missedMode,
            notifyEnabled: resolvedNotifyEnabled,
            notifyTime: resolvedNotifyTime,
          };
        } else {
          nextTask = createSingleTask({
            id: createId('task'),
            name: trimmed,
            genreId,
            date: startDate,
            missedMode,
            notifyEnabled: resolvedNotifyEnabled,
            notifyTime: resolvedNotifyTime,
          });
        }
      } else if (editingTask) {
        const frequencyChanged =
          editingTask.count !== effectiveCount ||
          editingTask.periodLength !== periodLength ||
          editingTask.periodUnit !== periodUnit;

        const baseUpdated: Task = {
          ...editingTask,
          name: trimmed,
          genreId,
          shiftMode,
          missedMode,
          notifyEnabled: resolvedNotifyEnabled,
          notifyTime: resolvedNotifyTime,
        };

        nextTask = frequencyChanged
          ? updateTaskFrequency(baseUpdated, today, {
              count: effectiveCount,
              periodLength,
              periodUnit,
            })
          : baseUpdated;
      } else {
        nextTask = createTask({
          id: createId('task'),
          name: trimmed,
          genreId,
          count: effectiveCount,
          periodLength,
          periodUnit,
          startDate,
          shiftMode,
          missedMode,
          notifyEnabled: resolvedNotifyEnabled,
          notifyTime: resolvedNotifyTime,
        });
      }

      await onSave(nextTask);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!editingTask || !onDelete) return;
    setSubmitting(true);
    try {
      await onDelete(editingTask.id);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const headerTitle = isEditing
    ? isSingle
      ? '予定を編集'
      : 'タスクを編集'
    : isSingle
      ? '新しい予定（単発）'
      : '新しいタスク';

  return (
    <BottomSheet
      ariaLabel={headerTitle}
      onClose={onClose}
      maxHeightClass="max-h-[92dvh]"
      bodyClassName="flex-1 space-y-5 overflow-y-auto px-5 py-5"
      header={
        <div className="flex items-center justify-between border-b border-teal-950/10 px-5 pt-2 pb-3.5 dark:border-teal-100/10">
          <h2 className="text-lg font-bold text-teal-950 dark:text-[#e8f0ee]">
            {headerTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#f7f6f2] text-[#4b5a55] active:bg-accent-50 dark:bg-[#1e2c2a] dark:text-[#94a8a3] dark:active:bg-[#243634]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      }
      footer={
        <div className="safe-bottom border-t border-teal-950/10 bg-white px-5 pt-3 dark:border-teal-100/10 dark:bg-[#162120]">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="min-h-13 w-full rounded-2xl bg-accent-solid text-base font-bold text-accent-fg shadow-sm active:bg-accent-solid-active disabled:opacity-50"
          >
            {isEditing
              ? '変更を保存'
              : isSingle
                ? 'この予定を追加'
                : 'このタスクを追加'}
          </button>
        </div>
      }
    >
      {/* Kind Toggle (Creation only: Recurring vs Single) */}
          {!isEditing && (
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#f7f6f2] p-1 dark:bg-[#1e2c2a]">
              <button
                type="button"
                onClick={() => {
                  setTaskKind('recurring');
                  setValidationError(null);
                }}
                aria-pressed={!isSingle}
                className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors ${
                  !isSingle
                    ? 'bg-accent-solid text-accent-fg shadow-2xs'
                    : 'text-[#5c6b66] active:bg-white/70 dark:text-[#94a8a3] dark:active:bg-[#243634]'
                }`}
              >
                <Repeat className="h-4 w-4" />
                周期タスク
              </button>
              <button
                type="button"
                onClick={() => {
                  setTaskKind('single');
                  setValidationError(null);
                }}
                aria-pressed={isSingle}
                className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors ${
                  isSingle
                    ? 'bg-accent-solid text-accent-fg shadow-2xs'
                    : 'text-[#5c6b66] active:bg-white/70 dark:text-[#94a8a3] dark:active:bg-[#243634]'
                }`}
              >
                <Calendar className="h-4 w-4" />
                単発の予定
              </button>
            </div>
          )}

          {/* Task / Event Name */}
          <div className="space-y-1.5">
            <label
              htmlFor="task-name-input"
              className="block text-xs font-bold tracking-wide text-[#5c6b66] dark:text-[#94a8a3]"
            >
              {isSingle ? '予定名' : 'タスク名'}
            </label>
            <input
              id="task-name-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder={isSingle ? '例: 歯医者に行く・書類を提出' : '例: 洗濯機を回す'}
              className="min-h-12 w-full rounded-xl border border-teal-900/15 bg-[#f7f6f2] px-4 text-base text-teal-950 placeholder:text-[#8c9b96] focus:border-accent-700 focus:bg-white focus:outline-none dark:border-teal-100/15 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:placeholder:text-[#617570] dark:focus:border-accent-400 dark:focus:bg-[#162120]"
            />
            {validationError && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">
                {validationError}
              </p>
            )}
          </div>

          {/* Genre Toggle Buttons */}
          <div className="space-y-2">
            <div className="text-xs font-bold tracking-wide text-[#5c6b66] dark:text-[#94a8a3]">
              ジャンル
            </div>
            <div className="flex flex-wrap gap-2">
              {genres.map((genre) => {
                const selected = genre.id === genreId;
                return (
                  <button
                    key={genre.id}
                    type="button"
                    onClick={() => setGenreId(genre.id)}
                    aria-pressed={selected}
                    className={`flex min-h-11 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors ${
                      selected
                        ? 'border-accent-solid-border bg-accent-solid text-accent-fg shadow-2xs'
                        : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-full ring-2 ring-white/80"
                      style={{ backgroundColor: genre.color }}
                    />
                    <span>{genre.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Frequency: Recurring tasks only */}
          {!isSingle && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-wide text-[#5c6b66] dark:text-[#94a8a3]">
                  頻度
                </span>
                <span className="rounded-full bg-accent-50 px-3 py-0.5 text-xs font-bold text-accent-800 dark:bg-accent-900/50 dark:text-accent-200">
                  {frequencyLabel}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {PERIOD_UNIT_OPTIONS.map((opt) => {
                  const selected = opt.value === periodUnit;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleUnitChange(opt.value)}
                      aria-pressed={selected}
                      className={`min-h-11 rounded-xl border text-sm font-bold transition-colors ${
                        selected
                          ? 'border-accent-solid-border bg-accent-solid text-accent-fg shadow-2xs'
                          : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                      }`}
                    >
                      {opt.label}単位
                    </button>
                  );
                })}
              </div>

              <StepperControl
                label="期間の長さ"
                valueDisplay={`${periodLength}${unitSuffix}`}
                onDecrement={() => handlePeriodLengthChange(periodLength - 1)}
                onIncrement={() => handlePeriodLengthChange(periodLength + 1)}
                disableDecrement={periodLength <= 1}
              />

              <StepperControl
                label="期間内の回数"
                sublabel={`1日最大1回（上限 ${maxCount}回）`}
                valueDisplay={`${effectiveCount}回`}
                onDecrement={() => setCount(Math.max(1, effectiveCount - 1))}
                onIncrement={() => setCount(Math.min(maxCount, effectiveCount + 1))}
                disableDecrement={effectiveCount <= 1}
                disableIncrement={effectiveCount >= maxCount}
              />

              {/* Preview */}
              <div className="rounded-xl bg-accent-50/70 px-3.5 py-2.5 text-xs text-accent-900 dark:bg-accent-950/50 dark:text-accent-200">
                <div className="font-semibold">
                  {isEditing ? '頻度変更時の今後の配置イメージ' : '配置イメージ（先頭4回）'}
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {previewDates.map((d) => (
                    <span
                      key={d}
                      className="rounded-lg bg-white px-2 py-0.5 font-medium text-accent-900 shadow-2xs dark:bg-[#162120] dark:text-accent-200"
                    >
                      {formatShortDate(d)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Scheduled Date (Single: always editable; Recurring: creation only) */}
          {(isSingle || !isEditing) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-wide text-[#5c6b66] dark:text-[#94a8a3]">
                  {isSingle ? '予定日' : '開始日（最初の予定日）'}
                </span>
                <input
                  type="date"
                  aria-label={isSingle ? '予定日を直接選択' : '開始日を直接選択'}
                  value={startDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setStartDate(e.target.value);
                    }
                  }}
                  className="rounded-lg border border-teal-900/15 bg-[#f7f6f2] px-2.5 py-1 text-xs font-semibold text-teal-950 focus:border-accent-700 focus:bg-white focus:outline-none dark:border-teal-100/15 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:focus:border-accent-400 dark:focus:bg-[#162120]"
                />
              </div>
              <StepperControl
                label={isSingle ? '予定日' : '開始日'}
                valueDisplay={formatShortDate(startDate)}
                onDecrement={() => setStartDate((prev) => addDays(prev, -1))}
                onIncrement={() => setStartDate((prev) => addDays(prev, 1))}
              />
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: '今日', date: today },
                  { label: '明日', date: addDays(today, 1) },
                  { label: '1週間後', date: addDays(today, 7) },
                ].map((preset) => {
                  const selected = startDate === preset.date;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setStartDate(preset.date)}
                      aria-pressed={selected}
                      className={`min-h-10 rounded-xl border text-xs font-semibold ${
                        selected
                          ? 'border-accent-solid-border bg-accent-solid text-accent-fg'
                          : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Shift Mode Toggle: Recurring tasks only */}
          {!isSingle && (
            <div className="space-y-2">
              <div className="text-xs font-bold tracking-wide text-[#5c6b66] dark:text-[#94a8a3]">
                移動・予定外達成したとき
              </div>
              <div className="grid grid-cols-3 gap-2">
                {SHIFT_MODE_OPTIONS.map((opt) => {
                  const selected = shiftMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setShiftMode(opt.value)}
                      aria-pressed={selected}
                      className={`flex min-h-14 flex-col items-center justify-center rounded-xl border px-1.5 py-2 text-center transition-colors ${
                        selected
                          ? 'border-accent-solid-border bg-accent-solid text-accent-fg shadow-2xs'
                          : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                      }`}
                    >
                      <span className="text-xs font-bold">{opt.label}</span>
                      <span
                        className={`mt-0.5 text-[10px] leading-tight ${
                          selected ? 'text-accent-fg-muted' : 'text-[#5c6b66] dark:text-[#94a8a3]'
                        }`}
                      >
                        {opt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Missed Mode Toggle (Both recurring and single) */}
          <div className="space-y-2">
            <div className="text-xs font-bold tracking-wide text-[#5c6b66] dark:text-[#94a8a3]">
              {isSingle ? 'やらなかった日の予定' : 'やらなかった日のタスク'}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {missedModeOptions.map((opt) => {
                const selected = missedMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMissedMode(opt.value)}
                    aria-pressed={selected}
                    className={`flex min-h-14 flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-colors ${
                      selected
                        ? 'border-accent-solid-border bg-accent-solid text-accent-fg shadow-2xs'
                        : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                    }`}
                  >
                    <span className="text-xs font-bold">{opt.label}</span>
                    <span
                      className={`mt-0.5 text-[10px] leading-tight ${
                        selected ? 'text-accent-fg-muted' : 'text-[#5c6b66] dark:text-[#94a8a3]'
                      }`}
                    >
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Per-Task Notification Settings */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold tracking-wide text-[#5c6b66] dark:text-[#94a8a3]">
                通知設定
              </span>
              {!settings.notifyEnabled && (
                <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  ※全体の通知がOFFです
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  value: 'default' as const,
                  label: 'まとめのみ',
                  desc: `${settings.notifyTime}に通知`,
                  icon: Bell,
                },
                {
                  value: 'custom' as const,
                  label: '個別も通知',
                  desc: `${settings.notifyTime}＋${customNotifyTime}`,
                  icon: Clock,
                },
                {
                  value: 'off' as const,
                  label: '通知OFF',
                  desc: '通知しない',
                  icon: BellOff,
                },
              ].map((opt) => {
                const selected = notifyMode === opt.value;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setNotifyMode(opt.value)}
                    aria-pressed={selected}
                    className={`flex min-h-14 flex-col items-center justify-center rounded-xl border px-1.5 py-2 text-center transition-colors ${
                      selected
                        ? 'border-accent-solid-border bg-accent-solid text-accent-fg shadow-2xs'
                        : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 text-xs font-bold">
                      <Icon className="h-3.5 w-3.5" />
                      {opt.label}
                    </span>
                    <span
                      className={`mt-0.5 text-[10px] leading-tight tabular-nums ${
                        selected ? 'text-accent-fg-muted' : 'text-[#5c6b66] dark:text-[#94a8a3]'
                      }`}
                    >
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>

            {notifyMode === 'custom' && (
              <div className="rounded-xl border border-teal-900/10 bg-[#f7f6f2] p-3.5 dark:border-teal-100/12 dark:bg-[#1e2c2a]">
                <div className="text-center text-2xl font-bold tracking-wider tabular-nums text-teal-950 dark:text-[#e8f0ee]">
                  {customNotifyTime}
                </div>
                <div className="mt-2.5 grid grid-cols-4 gap-1.5">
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
                        setCustomNotifyTime((prev) => stepTimeString(prev, btn.delta))
                      }
                      className="min-h-10 rounded-xl border border-teal-900/15 bg-white text-xs font-bold text-accent-900 shadow-2xs active:bg-accent-50 dark:border-teal-100/15 dark:bg-[#162120] dark:text-accent-200 dark:active:bg-[#243634]"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {CUSTOM_TIME_PRESETS.map((preset) => {
                    const selected = customNotifyTime === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCustomNotifyTime(preset)}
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
                <p className="mt-2 text-[11px] leading-relaxed text-[#5c6b66] dark:text-[#94a8a3]">
                  {customNotifyTime === settings.notifyTime
                    ? `共通のまとめ通知（${settings.notifyTime}）と同じ時刻のため、1通にまとめて通知されます。`
                    : `共通のまとめ通知（${settings.notifyTime}）に加えて、${customNotifyTime}にも個別通知します。`}
                </p>
              </div>
            )}
          </div>

          {/* Delete All (Edit mode only, with confirmation step) */}
          {isEditing && onDelete && (
            <div className="border-t border-teal-950/10 pt-4 dark:border-teal-100/10">
              {!confirmingDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50/70 text-sm font-semibold text-red-700 active:bg-red-100 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300 dark:active:bg-red-900/50"
                >
                  <Trash2 className="h-4 w-4" />
                  {isSingle ? 'この予定を削除' : 'このタスクをすべて削除'}
                </button>
              ) : (
                <div className="space-y-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 dark:border-red-500/35 dark:bg-red-950/45">
                  <p className="text-xs font-semibold leading-relaxed text-red-800 dark:text-red-200">
                    {isSingle
                      ? `「${editingTask.name}」の予定を削除します。よろしいですか？`
                      : `「${editingTask.name}」の過去・未来の記録をすべて完全に削除します。よろしいですか？`}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(false)}
                      className="min-h-11 rounded-xl border border-red-200 bg-white text-sm font-semibold text-[#4b5a55] dark:border-red-500/30 dark:bg-[#162120] dark:text-[#b7c7c3]"
                    >
                      キャンセル
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleConfirmDelete()}
                      className="min-h-11 rounded-xl bg-red-600 text-sm font-bold text-white active:bg-red-700 disabled:opacity-50"
                    >
                      {isSingle ? '削除する' : '完全に削除'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
    </BottomSheet>
  );
}
