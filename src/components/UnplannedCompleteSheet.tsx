import { CheckCircle2, X } from 'lucide-react';
import { formatTaskScheduleLabel, isSingleTask, parseDate } from '../logic';
import type { Genre, ShiftMode, Task } from '../types/domain';

interface UnplannedCompleteSheetProps {
  tasks: readonly Task[];
  genres: readonly Genre[];
  onSelectTask: (task: Task) => void;
  onClose: () => void;
}

const SHIFT_HINT: Record<ShiftMode, string> = {
  once: '元のペースを維持',
  shift: '今日から数え直す',
  ask: '完了時に2択で確認',
};

export function UnplannedCompleteSheet({
  tasks,
  genres,
  onSelectTask,
  onClose,
}: UnplannedCompleteSheetProps) {
  const genreMap = new Map(genres.map((g) => [g.id, g]));

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-teal-950/40 backdrop-blur-[2px] dark:bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-label="予定外のタスクを完了"
    >
      <div className="safe-bottom flex max-h-[82dvh] w-full max-w-md flex-col rounded-t-3xl bg-white shadow-2xl dark:border-t dark:border-teal-100/10 dark:bg-[#162120]">
        <div className="flex items-center justify-between border-b border-teal-950/10 px-5 py-4 dark:border-teal-100/10">
          <div>
            <h2 className="text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
              予定外のタスクを完了
            </h2>
            <p className="mt-0.5 text-xs text-[#5c6b66] dark:text-[#94a8a3]">
              タップすると今日の完了として記録します
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#f7f6f2] text-[#4b5a55] active:bg-teal-50 dark:bg-[#1e2c2a] dark:text-[#94a8a3] dark:active:bg-[#243634]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          {tasks.length === 0 ? (
            <p className="rounded-xl bg-[#f7f6f2] px-4 py-6 text-center text-xs text-[#5c6b66] dark:bg-[#1e2c2a] dark:text-[#94a8a3]">
              ほかに完了できる登録済みタスクがありません
            </p>
          ) : (
            <div className="space-y-2">
              {tasks.map((task) => {
                const genre = genreMap.get(task.genreId);
                const freq = formatTaskScheduleLabel(task);
                const isSingle = isSingleTask(task);
                const singleDate = task.schedules[0]?.anchorDate;
                const singleDateLabel = singleDate
                  ? (() => {
                      const p = parseDate(singleDate);
                      return `${p.month}/${p.day}予定`;
                    })()
                  : null;
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onSelectTask(task)}
                    className="flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border border-teal-950/10 bg-[#f7f6f2]/80 px-4 py-3 text-left active:bg-teal-50 dark:border-teal-100/10 dark:bg-[#1e2c2a] dark:active:bg-[#243634]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="h-9 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: genre?.color ?? '#0f766e' }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-teal-950 dark:text-[#e8f0ee]">
                          {task.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5c6b66] dark:text-[#94a8a3]">
                          <span className="font-semibold text-teal-800 dark:text-teal-300">
                            {freq}
                          </span>
                          {genre && (
                            <span className="rounded-full bg-white px-2 py-0.5 dark:bg-[#162120] dark:text-[#b7c7c3]">
                              {genre.name}
                            </span>
                          )}
                          <span>
                            ・
                            {isSingle
                              ? (singleDateLabel ?? '単発の予定')
                              : SHIFT_HINT[task.shiftMode]}
                          </span>
                        </div>
                      </div>
                    </div>
                    <CheckCircle2 className="h-6 w-6 shrink-0 text-teal-700 dark:text-teal-400" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
