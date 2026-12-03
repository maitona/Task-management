import { Minus, Plus } from 'lucide-react';

interface StepperControlProps {
  label: string;
  valueDisplay: string;
  sublabel?: string;
  onDecrement: () => void;
  onIncrement: () => void;
  disableDecrement?: boolean;
  disableIncrement?: boolean;
}

export function StepperControl({
  label,
  valueDisplay,
  sublabel,
  onDecrement,
  onIncrement,
  disableDecrement = false,
  disableIncrement = false,
}: StepperControlProps) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-teal-950/10 bg-[#f7f6f2] px-3.5 py-2.5 dark:border-teal-100/12 dark:bg-[#1e2c2a]">
      <div className="min-w-0">
        <div className="text-sm font-semibold text-teal-950 dark:text-[#e8f0ee]">
          {label}
        </div>
        {sublabel && (
          <div className="text-xs text-[#5c6b66] dark:text-[#94a8a3]">{sublabel}</div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onDecrement}
          disabled={disableDecrement}
          aria-label={`${label}を減らす`}
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-teal-900/15 bg-white text-accent-900 shadow-2xs active:bg-accent-50 disabled:opacity-35 dark:border-teal-100/15 dark:bg-[#162120] dark:text-accent-200 dark:active:bg-[#243634]"
        >
          <Minus className="h-5 w-5" />
        </button>
        <span className="min-w-14 text-center text-base font-bold tabular-nums text-teal-950 dark:text-[#e8f0ee]">
          {valueDisplay}
        </span>
        <button
          type="button"
          onClick={onIncrement}
          disabled={disableIncrement}
          aria-label={`${label}を増やす`}
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-teal-900/15 bg-white text-accent-900 shadow-2xs active:bg-accent-50 disabled:opacity-35 dark:border-teal-100/15 dark:bg-[#162120] dark:text-accent-200 dark:active:bg-[#243634]"
        >
          <Plus className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
