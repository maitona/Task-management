import { CalendarClock, CalendarRange, X } from 'lucide-react';
import { BottomSheet } from './BottomSheet';

interface ShiftChoiceDialogProps {
  title: string;
  description: string;
  onceLabel: string;
  onceDescription: string;
  onceDisabled?: boolean;
  onceDisabledReason?: string | null;
  shiftLabel: string;
  shiftDescription: string;
  shiftDisabled?: boolean;
  shiftDisabledReason?: string | null;
  onChoose: (mode: 'once' | 'shift') => void;
  onCancel: () => void;
}

export function ShiftChoiceDialog({
  title,
  description,
  onceLabel,
  onceDescription,
  onceDisabled = false,
  onceDisabledReason = null,
  shiftLabel,
  shiftDescription,
  shiftDisabled = false,
  shiftDisabledReason = null,
  onChoose,
  onCancel,
}: ShiftChoiceDialogProps) {
  return (
    <BottomSheet
      ariaLabel={title}
      onClose={onCancel}
      zIndexClass="z-50"
      backdropToneClass="bg-teal-950/45 dark:bg-black/65"
      panelClassName="safe-bottom"
      bodyClassName="overflow-y-auto px-5 pt-3 pb-1"
      header={
        <div className="flex items-start justify-between gap-3 px-5 pt-2 pb-1">
          <div>
            <h2 className="text-base font-bold text-teal-950 dark:text-[#e8f0ee]">
              {title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5c6b66] dark:text-[#94a8a3]">
              {description}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="キャンセル"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f7f6f2] text-[#4b5a55] active:bg-accent-50 dark:bg-[#1e2c2a] dark:text-[#94a8a3] dark:active:bg-[#243634]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      }
    >
      <div className="space-y-2.5">
          <button
            type="button"
            disabled={onceDisabled}
            onClick={() => onChoose('once')}
            className="flex min-h-18 w-full items-center gap-3.5 rounded-2xl border border-teal-900/15 bg-[#f7f6f2] px-4 py-3 text-left active:bg-accent-50 disabled:opacity-45 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:active:bg-[#243634]"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-accent-800 shadow-2xs dark:bg-[#162120] dark:text-accent-300">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-teal-950 dark:text-[#e8f0ee]">
                {onceLabel}
              </div>
              <div className="mt-0.5 text-xs text-[#5c6b66] dark:text-[#94a8a3]">
                {onceDisabled && onceDisabledReason
                  ? onceDisabledReason
                  : onceDescription}
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={shiftDisabled}
            onClick={() => onChoose('shift')}
            className="flex min-h-18 w-full items-center gap-3.5 rounded-2xl border border-accent-solid-border bg-accent-solid px-4 py-3 text-left text-accent-fg shadow-xs active:bg-accent-solid-active disabled:opacity-45"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-black/15 text-accent-fg">
              <CalendarRange className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold">{shiftLabel}</div>
              <div className="mt-0.5 text-xs text-accent-fg-muted">
                {shiftDisabled && shiftDisabledReason
                  ? shiftDisabledReason
                  : shiftDescription}
              </div>
            </div>
          </button>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="mt-3 min-h-12 w-full rounded-xl text-sm font-semibold text-[#5c6b66] active:bg-[#f7f6f2] dark:text-[#94a8a3] dark:active:bg-[#1e2c2a]"
        >
          キャンセル
        </button>
    </BottomSheet>
  );
}
