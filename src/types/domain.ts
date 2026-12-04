/** ISO local calendar date string in YYYY-MM-DD format */
export type DateString = string;

export type PeriodUnit = 'day' | 'week' | 'month';

export type TaskKind = 'recurring' | 'single';

export type ShiftMode = 'once' | 'shift' | 'ask';

export type MissedMode = 'carry' | 'drop';

export type ThemeMode = 'system' | 'light' | 'dark';

export type AccentColorId =
  | 'teal'
  | 'lightgreen'
  | 'sky'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'orange'
  | 'yellow'
  | 'slate';

export type AppIconId = 'classic' | 'leaf' | 'wave';

export interface ScheduleSegment {
  /** Base anchor date for equal-interval calculation (YYYY-MM-DD) */
  anchorDate: DateString;
  /** Inclusive start date when this segment takes effect (YYYY-MM-DD) */
  activeFrom: DateString;
  /** Inclusive end date for this segment, or null/undefined if open-ended */
  activeUntil?: DateString | null;
  /** Optional snapshot of frequency for historical preservation */
  count?: number;
  periodLength?: number;
  periodUnit?: PeriodUnit;
}

export interface TaskMove {
  from: DateString;
  to: DateString;
}

export interface Task {
  id: string;
  name: string;
  genreId: string;
  /** 'recurring' (default when omitted) or 'single' (one-time event) */
  kind?: TaskKind;
  count: number;
  periodLength: number;
  periodUnit: PeriodUnit;
  schedules: ScheduleSegment[];
  /** Exclusive cutoff: dates >= endDate are never shown */
  endDate: DateString | null;
  skipDates: DateString[];
  moves: TaskMove[];
  doneDates: DateString[];
  shiftMode: ShiftMode;
  missedMode: MissedMode;
  /** Per-task notification toggle (defaults to true when omitted) */
  notifyEnabled?: boolean;
  /** Optional per-task notification time (HH:MM in 15-min increments); also included in the global Settings.notifyTime summary */
  notifyTime?: string | null;
}

export interface Genre {
  id: string;
  name: string;
  color: string;
}

export interface Settings {
  notifyTime: string;
  /** Daily reminder times (HH:MM in 15-min increments) for uncompleted tasks; length = reminder count (0..5) */
  remindTimes?: string[];
  defaultShiftMode: ShiftMode;
  defaultMissedMode: MissedMode;
  notifyEnabled: boolean;
  workerUrl: string;
  workerToken: string;
  ntfyTopic: string;
  theme?: ThemeMode;
  accentColor?: AccentColorId;
  appIcon?: AppIconId;
}

export type OccurrenceStatus = 'scheduled' | 'done' | 'missed';

export interface CalendarOccurrence {
  taskId: string;
  date: DateString;
  status: OccurrenceStatus;
  /** True when this date comes from a single-occurrence move */
  isMoved: boolean;
  /** Original pre-move date when isMoved is true, otherwise same as date */
  originalDate: DateString;
  /** True when completed on a non-scheduled day (unplanned / late carry completion) */
  isUnplannedDone: boolean;
}

export type TodayTaskKind = 'scheduled' | 'overdue' | 'unplanned';

export interface TodayTaskItem {
  taskId: string;
  task: Task;
  kind: TodayTaskKind;
  /** The scheduled date this item represents (today, past overdue date, or null for unplanned) */
  scheduledDate: DateString | null;
  completed: boolean;
  /** Number of consecutive prior uncompleted occurrences (for missedMode === 'carry') */
  consecutiveMissedCount: number;
  /** Human-readable Japanese badge label (e.g. '前回未実施', '2回連続で未実施'), or null */
  missedLabel: string | null;
  /** True when completing this item MUST always prompt the 2-way shift choice (overdue carry rule) */
  requiresShiftChoiceOnComplete: boolean;
}
