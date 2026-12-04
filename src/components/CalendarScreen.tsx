import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  type Modifier,
} from '@dnd-kit/core';
import { Check, ChevronLeft, ChevronRight, Move, Plus, RotateCcw } from 'lucide-react';
import {
  buildMonthCalendarGrid,
  clampSwipeOffset,
  computeSnapCenterToCursorTransform,
  consumeHorizontalWheel,
  createHorizontalWheelState,
  decideSwipeMonthDelta,
  detectSwipeAxis,
  groupOccurrencesByDate,
  isSingleTask,
  moveOccurrenceAndShift,
  moveOccurrenceOnce,
  parseDate,
  planOccurrenceMove,
  stepYearMonth,
  toDateString,
  toggleGenreFilter,
  type DayOccurrenceItem,
  type MonthCalendarGrid,
  type SwipeAxis,
} from '../logic';
import type { DateString, Genre, Task } from '../types/domain';
import {
  DraggableCalendarPill,
  DraggableDetailRow,
  DroppableDayCell,
  StaticCalendarPill,
  type CalendarDragData,
} from './CalendarDndParts';
import { ShiftChoiceDialog } from './ShiftChoiceDialog';

interface CalendarScreenProps {
  tasks: readonly Task[];
  genres: readonly Genre[];
  selectedDate: DateString | null;
  onSelectedDateChange: (date: DateString | null) => void;
  onAddSingleForDate: (date: DateString) => void;
  onSelectOccurrence: (item: DayOccurrenceItem) => void;
  onSaveTask: (task: Task) => Promise<void>;
  onFeedback: (message: string) => void;
}

const WEEKDAY_HEADERS = ['日', '月', '火', '水', '木', '金', '土'] as const;
const SLIDE_ANIMATION_MS = 220;
const CLICK_SUPPRESS_AFTER_SWIPE_MS = 250;

const snapCenterToCursor: Modifier = (args) =>
  computeSnapCenterToCursorTransform(args);

const DRAG_OVERLAY_MODIFIERS: Modifier[] = [snapCenterToCursor];

/**
 * Prefer the cell directly under the finger / pointer so wide floating drag cards
 * never accidentally drop onto an adjacent day.
 */
const pointerFirstCollisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  return pointerCollisions.length > 0 ? pointerCollisions : rectIntersection(args);
};

function formatJapaneseFullDay(dateStr: DateString): string {
  const { year, month, day } = parseDate(dateStr);
  const weekday = WEEKDAY_HEADERS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${month}月${day}日（${weekday}）`;
}

interface MonthGridPanelProps {
  grid: MonthCalendarGrid;
  today: DateString;
  selectedDate: DateString | null;
  occurrencesByDate: Map<DateString, DayOccurrenceItem[]>;
  genreMap: Map<string, Genre>;
  interactive: boolean;
  positionClass?: string;
  getCellDropState: (date: DateString) => 'idle' | 'valid' | 'blocked';
  onSelectDate: (date: DateString) => void;
}

function MonthGridPanel({
  grid,
  today,
  selectedDate,
  occurrencesByDate,
  genreMap,
  interactive,
  positionClass = '',
  getCellDropState,
  onSelectDate,
}: MonthGridPanelProps) {
  return (
    <div
      className={`grid w-full grid-cols-7 divide-x divide-y divide-teal-950/8 dark:divide-teal-100/10 ${positionClass}`}
      aria-hidden={!interactive}
    >
      {grid.cells.map((cell) => {
        const items = occurrencesByDate.get(cell.date) ?? [];
        const isToday = cell.date === today;
        const isSelected = interactive && cell.date === selectedDate;
        const visibleItems = items.slice(0, 3);
        const overflowCount = items.length - visibleItems.length;

        const cellBody = (
          <>
            <div className="mb-1 flex items-center justify-center">
              <span
                className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold tabular-nums ${
                  isToday
                    ? 'bg-accent-solid text-accent-fg'
                    : !cell.inCurrentMonth
                      ? 'text-[#9aa7a2] dark:text-[#526560]'
                      : cell.weekday === 0
                        ? 'text-red-600 dark:text-rose-400'
                        : cell.weekday === 6
                          ? 'text-blue-600 dark:text-sky-400'
                          : 'text-teal-950 dark:text-[#e8f0ee]'
                }`}
              >
                {cell.dayOfMonth}
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              {visibleItems.map((item) => {
                const color = genreMap.get(item.task.genreId)?.color ?? '#0f766e';
                if (interactive) {
                  return (
                    <DraggableCalendarPill
                      key={`${item.task.id}-${item.occurrence.date}`}
                      item={item}
                      color={color}
                    />
                  );
                }
                return (
                  <StaticCalendarPill
                    key={`${item.task.id}-${item.occurrence.date}`}
                    item={item}
                    color={color}
                  />
                );
              })}
              {overflowCount > 0 && (
                <div className="px-1 text-[9px] font-bold text-[#5c6b66] dark:text-[#94a8a3]">
                  +{overflowCount}件
                </div>
              )}
            </div>
          </>
        );

        if (!interactive) {
          return (
            <div
              key={`${grid.year}-${grid.month}-${cell.date}`}
              className={`flex min-h-[78px] select-none flex-col items-stretch justify-start p-1 text-left ${
                cell.inCurrentMonth
                  ? 'bg-white dark:bg-[#162120]'
                  : 'bg-[#f7f6f2]/50 dark:bg-[#111b1a]'
              }`}
            >
              {cellBody}
            </div>
          );
        }

        return (
          <DroppableDayCell
            key={cell.date}
            date={cell.date}
            inCurrentMonth={cell.inCurrentMonth}
            isSelected={isSelected}
            dropState={getCellDropState(cell.date)}
            ariaLabel={`${cell.date} (${items.length}件)`}
            onSelect={() => onSelectDate(cell.date)}
          >
            {cellBody}
          </DroppableDayCell>
        );
      })}
    </div>
  );
}

export function CalendarScreen({
  tasks,
  genres,
  selectedDate,
  onSelectedDateChange,
  onAddSingleForDate,
  onSelectOccurrence,
  onSaveTask,
  onFeedback,
}: CalendarScreenProps) {
  const today = useMemo(() => toDateString(new Date()), []);
  const todayParsed = useMemo(() => parseDate(today), [today]);
  const initialParsed = useMemo(
    () => parseDate(selectedDate ?? today),
    [selectedDate, today],
  );

  const [viewYM, setViewYM] = useState({
    year: initialParsed.year,
    month: initialParsed.month,
  });
  const viewYMRef = useRef(viewYM);
  viewYMRef.current = viewYM;
  /** null means "すべて" (all genres active) */
  const [selectedGenreIds, setSelectedGenreIds] = useState<string[] | null>(null);

  // Horizontal month swipe / slide state
  const [swipeOffsetPx, setSwipeOffsetPx] = useState(0);
  const [swipeTransitioning, setSwipeTransitioning] = useState(false);
  const [slidingToDelta, setSlidingToDelta] = useState<-1 | 0 | 1>(0);

  const carouselViewportRef = useRef<HTMLDivElement | null>(null);
  const slideTimerRef = useRef<number | null>(null);
  const pendingDeltaRef = useRef<-1 | 0 | 1>(0);
  const wheelStateRef = useRef(createHorizontalWheelState());
  const suppressClickUntilRef = useRef(0);
  const touchGestureRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startTime: number;
    lastDx: number;
    axis: SwipeAxis;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startTime: 0,
    lastDx: 0,
    axis: 'undecided',
  });

  // Drag & drop state
  const [activeDragItem, setActiveDragItem] = useState<DayOccurrenceItem | null>(null);
  const activeDragItemRef = useRef<DayOccurrenceItem | null>(null);
  activeDragItemRef.current = activeDragItem;

  const [pendingDropAsk, setPendingDropAsk] = useState<{
    item: DayOccurrenceItem;
    targetDate: DateString;
    canOnce: boolean;
    onceError: string | null;
    canShift: boolean;
    shiftError: string | null;
  } | null>(null);

  // Mobile-friendly sensors: short delay + movement tolerance prevents hijacking vertical scroll or quick horizontal swipe
  const mouseSensor = useSensor(MouseSensor, {
    activationConstraint: { distance: 6 },
  });
  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: { delay: 180, tolerance: 8 },
  });
  const sensors = useSensors(mouseSensor, touchSensor);

  const genreMap = useMemo(
    () => new Map(genres.map((g) => [g.id, g])),
    [genres],
  );
  const allGenreIds = useMemo(() => genres.map((g) => g.id), [genres]);

  const effectiveSelectedGenreIds = useMemo(() => {
    if (selectedGenreIds === null) return null;
    const valid = selectedGenreIds.filter((id) => genreMap.has(id));
    if (valid.length === 0 || valid.length === genres.length) {
      return null;
    }
    return valid;
  }, [selectedGenreIds, genreMap, genres.length]);

  const prevYM = useMemo(
    () => stepYearMonth(viewYM.year, viewYM.month, -1),
    [viewYM.year, viewYM.month],
  );
  const nextYM = useMemo(
    () => stepYearMonth(viewYM.year, viewYM.month, 1),
    [viewYM.year, viewYM.month],
  );

  const prevGrid = useMemo(
    () => buildMonthCalendarGrid(prevYM.year, prevYM.month),
    [prevYM.year, prevYM.month],
  );
  const currentGrid = useMemo(
    () => buildMonthCalendarGrid(viewYM.year, viewYM.month),
    [viewYM.year, viewYM.month],
  );
  const nextGrid = useMemo(
    () => buildMonthCalendarGrid(nextYM.year, nextYM.month),
    [nextYM.year, nextYM.month],
  );

  const occurrencesByDate = useMemo(
    () =>
      groupOccurrencesByDate(
        tasks,
        prevGrid.rangeStart,
        nextGrid.rangeEnd,
        today,
        effectiveSelectedGenreIds,
      ),
    [tasks, prevGrid.rangeStart, nextGrid.rangeEnd, today, effectiveSelectedGenreIds],
  );

  const isCurrentMonth =
    viewYM.year === todayParsed.year && viewYM.month === todayParsed.month;

  const applyMonthStep = useCallback(
    (delta: number) => {
      const next = stepYearMonth(viewYMRef.current.year, viewYMRef.current.month, delta);
      viewYMRef.current = next;
      setViewYM(next);
      onSelectedDateChange(null);
    },
    [onSelectedDateChange],
  );

  const flushPendingSlide = useCallback(() => {
    if (slideTimerRef.current !== null) {
      window.clearTimeout(slideTimerRef.current);
      slideTimerRef.current = null;
    }
    const pending = pendingDeltaRef.current;
    pendingDeltaRef.current = 0;
    if (pending !== 0) {
      applyMonthStep(pending);
    }
    setSwipeTransitioning(false);
    setSlidingToDelta(0);
    setSwipeOffsetPx(0);
  }, [applyMonthStep]);

  const animateMonthStep = useCallback(
    (delta: -1 | 1) => {
      flushPendingSlide();

      const viewportWidth = carouselViewportRef.current?.clientWidth ?? 0;
      if (viewportWidth <= 0) {
        applyMonthStep(delta);
        return;
      }

      pendingDeltaRef.current = delta;
      setSwipeTransitioning(true);
      setSlidingToDelta(delta);
      setSwipeOffsetPx(0);

      slideTimerRef.current = window.setTimeout(() => {
        slideTimerRef.current = null;
        const committed = pendingDeltaRef.current;
        pendingDeltaRef.current = 0;
        if (committed !== 0) {
          applyMonthStep(committed);
        }
        setSwipeTransitioning(false);
        setSlidingToDelta(0);
        setSwipeOffsetPx(0);
      }, SLIDE_ANIMATION_MS);
    },
    [applyMonthStep, flushPendingSlide],
  );

  const animateSnapBack = useCallback(() => {
    if (slideTimerRef.current !== null) {
      window.clearTimeout(slideTimerRef.current);
      slideTimerRef.current = null;
    }
    pendingDeltaRef.current = 0;
    setSwipeTransitioning(true);
    setSlidingToDelta(0);
    setSwipeOffsetPx(0);

    slideTimerRef.current = window.setTimeout(() => {
      slideTimerRef.current = null;
      setSwipeTransitioning(false);
    }, SLIDE_ANIMATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (slideTimerRef.current !== null) {
        window.clearTimeout(slideTimerRef.current);
      }
    };
  }, []);

  // Native touch swipe + trackpad horizontal wheel listeners (non-passive so horizontal scroll never jitters vertically or triggers browser back)
  useEffect(() => {
    const viewport = carouselViewportRef.current;
    if (!viewport) return;

    const resetTouchGesture = () => {
      touchGestureRef.current.active = false;
      touchGestureRef.current.axis = 'undecided';
      touchGestureRef.current.lastDx = 0;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (activeDragItemRef.current !== null || e.touches.length !== 1) {
        resetTouchGesture();
        return;
      }

      // Immediately settle any in-flight month transition so rapid swipes feel instant
      if (slideTimerRef.current !== null) {
        flushPendingSlide();
      }

      const touch = e.touches[0];
      touchGestureRef.current = {
        active: true,
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        lastDx: 0,
        axis: 'undecided',
      };
    };

    const handleTouchMove = (e: TouchEvent) => {
      const gesture = touchGestureRef.current;
      if (!gesture.active) return;

      if (activeDragItemRef.current !== null || e.touches.length !== 1) {
        if (gesture.axis === 'horizontal') {
          animateSnapBack();
        }
        resetTouchGesture();
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - gesture.startX;
      const dy = touch.clientY - gesture.startY;

      if (gesture.axis === 'undecided') {
        const detected = detectSwipeAxis(dx, dy);
        if (detected === 'undecided') {
          return;
        }
        gesture.axis = detected;
        if (detected === 'vertical') {
          gesture.active = false;
          return;
        }
      }

      if (gesture.axis === 'horizontal') {
        if (e.cancelable) {
          e.preventDefault();
        }
        const width = viewport.clientWidth;
        const clamped = clampSwipeOffset(dx, width);
        gesture.lastDx = clamped;
        setSwipeTransitioning(false);
        setSlidingToDelta(0);
        setSwipeOffsetPx(clamped);
      }
    };

    const finishTouchGesture = (cancelled: boolean) => {
      const gesture = touchGestureRef.current;
      if (!gesture.active) return;

      const wasHorizontal = gesture.axis === 'horizontal';
      const finalDx = gesture.lastDx;
      const durationMs = Date.now() - gesture.startTime;
      resetTouchGesture();

      if (!wasHorizontal) return;

      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_AFTER_SWIPE_MS;

      if (cancelled || activeDragItemRef.current !== null) {
        animateSnapBack();
        return;
      }

      const delta = decideSwipeMonthDelta(finalDx, durationMs, viewport.clientWidth);
      if (delta === 0) {
        animateSnapBack();
      } else {
        animateMonthStep(delta);
      }
    };

    const handleTouchEnd = () => finishTouchGesture(false);
    const handleTouchCancel = () => finishTouchGesture(true);

    const handleWheel = (e: WheelEvent) => {
      if (activeDragItemRef.current !== null) return;
      const { nextState, monthDelta, isHorizontalIntent } = consumeHorizontalWheel(
        wheelStateRef.current,
        e.deltaX,
        e.deltaY,
        Date.now(),
      );
      wheelStateRef.current = nextState;

      if (isHorizontalIntent && e.cancelable) {
        e.preventDefault();
      }
      if (monthDelta !== 0) {
        animateMonthStep(monthDelta);
      }
    };

    viewport.addEventListener('touchstart', handleTouchStart, { passive: true });
    viewport.addEventListener('touchmove', handleTouchMove, { passive: false });
    viewport.addEventListener('touchend', handleTouchEnd, { passive: true });
    viewport.addEventListener('touchcancel', handleTouchCancel, { passive: true });
    viewport.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      viewport.removeEventListener('touchstart', handleTouchStart);
      viewport.removeEventListener('touchmove', handleTouchMove);
      viewport.removeEventListener('touchend', handleTouchEnd);
      viewport.removeEventListener('touchcancel', handleTouchCancel);
      viewport.removeEventListener('wheel', handleWheel);
    };
  }, [animateMonthStep, animateSnapBack, flushPendingSlide]);

  // Deselect date when tapping any empty area outside date cells, buttons, and detail card
  useEffect(() => {
    if (selectedDate === null) return;

    const handleDocumentClick = (e: MouseEvent) => {
      if (
        Date.now() < suppressClickUntilRef.current ||
        activeDragItemRef.current !== null ||
        pendingDropAsk !== null
      ) {
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (
        target.closest(
          '[role="dialog"], button, a, input, select, textarea, [data-calendar-keep-selection="true"]',
        )
      ) {
        return;
      }
      onSelectedDateChange(null);
    };

    document.addEventListener('click', handleDocumentClick);
    return () => {
      document.removeEventListener('click', handleDocumentClick);
    };
  }, [selectedDate, pendingDropAsk, onSelectedDateChange]);

  const handleJumpToday = () => {
    flushPendingSlide();
    setViewYM({ year: todayParsed.year, month: todayParsed.month });
    onSelectedDateChange(null);
  };

  const handleSelectDate = (date: DateString) => {
    if (Date.now() < suppressClickUntilRef.current) {
      return;
    }
    onSelectedDateChange(selectedDate === date ? null : date);
  };

  const handleToggleGenre = (genreId: string) => {
    setSelectedGenreIds((prev) => toggleGenreFilter(prev, genreId, allGenreIds));
  };

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as CalendarDragData | undefined;
    if (data?.item) {
      // Cancel any partial swipe when DnD takes over
      touchGestureRef.current.active = false;
      touchGestureRef.current.axis = 'undecided';
      setSwipeTransitioning(false);
      setSlidingToDelta(0);
      setSwipeOffsetPx(0);
      setActiveDragItem(data.item);
    }
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const data = event.active.data.current as CalendarDragData | undefined;
    const targetDate = event.over?.id as DateString | undefined;
    setActiveDragItem(null);

    if (!data?.item || !targetDate) {
      return;
    }

    const { task, occurrence } = data.item;
    if (targetDate === occurrence.date) {
      return;
    }

    const plan = planOccurrenceMove(task, occurrence.date, targetDate);

    if (plan.kind === 'blocked') {
      onFeedback(plan.message);
      return;
    }

    if (plan.kind === 'execute') {
      await onSaveTask(plan.nextTask);
      onSelectedDateChange(targetDate);
      onFeedback(
        isSingleTask(task)
          ? `「${task.name}」を ${formatJapaneseFullDay(targetDate)} へ移動しました`
          : plan.mode === 'shift'
            ? `「${task.name}」を ${formatJapaneseFullDay(targetDate)} へ移動し、以降もずらしました`
            : `「${task.name}」のこの回だけ ${formatJapaneseFullDay(targetDate)} へ移動しました`,
      );
      return;
    }

    // plan.kind === 'ask'
    setPendingDropAsk({
      item: data.item,
      targetDate,
      canOnce: plan.canOnce,
      onceError: plan.onceError,
      canShift: plan.canShift,
      shiftError: plan.shiftError,
    });
  };

  const handleChooseDropMode = async (chosenMode: 'once' | 'shift') => {
    if (!pendingDropAsk) return;
    const { item, targetDate } = pendingDropAsk;
    setPendingDropAsk(null);

    const nextTask =
      chosenMode === 'shift'
        ? moveOccurrenceAndShift(item.task, item.occurrence.date, targetDate)
        : moveOccurrenceOnce(item.task, item.occurrence.date, targetDate);

    await onSaveTask(nextTask);
    onSelectedDateChange(targetDate);
    onFeedback(
      chosenMode === 'shift'
        ? `「${item.task.name}」を ${formatJapaneseFullDay(targetDate)} へ移動し、以降もずらしました`
        : `「${item.task.name}」のこの回だけ ${formatJapaneseFullDay(targetDate)} へ移動しました`,
    );
  };

  const getCellDropState = (cellDate: DateString): 'idle' | 'valid' | 'blocked' => {
    if (!activeDragItem) return 'idle';
    const plan = planOccurrenceMove(
      activeDragItem.task,
      activeDragItem.occurrence.date,
      cellDate,
    );
    return plan.kind === 'blocked' ? 'blocked' : 'valid';
  };

  const filterModeLabel =
    effectiveSelectedGenreIds === null
      ? '全体表示（ジャンル別色分け）'
      : effectiveSelectedGenreIds.length === 1
        ? `ジャンル別表示: ${genreMap.get(effectiveSelectedGenreIds[0])?.name ?? ''}`
        : `組み合わせ表示（${effectiveSelectedGenreIds.length}ジャンル）`;

  const selectedDayItems = selectedDate
    ? (occurrencesByDate.get(selectedDate) ?? [])
    : [];

  const trackTransform =
    slidingToDelta === -1
      ? 'translate3d(100%, 0, 0)'
      : slidingToDelta === 1
        ? 'translate3d(-100%, 0, 0)'
        : swipeOffsetPx === 0
          ? 'translate3d(0px, 0, 0)'
          : `translate3d(${swipeOffsetPx}px, 0, 0)`;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerFirstCollisionDetection}
      onDragStart={handleDragStart}
      onDragEnd={(e) => void handleDragEnd(e)}
      onDragCancel={() => setActiveDragItem(null)}
    >
      <div
        className="space-y-3.5"
        data-no-tab-swipe={activeDragItem ? 'true' : undefined}
      >
        {/* 1. Top Genre Toggle Buttons */}
        <section className="rounded-2xl border border-teal-900/10 bg-white p-3.5 shadow-xs dark:border-teal-100/10 dark:bg-[#162120]">
          <div className="mb-2 flex items-center justify-between px-0.5">
            <span className="text-[11px] font-bold tracking-wide text-[#5c6b66] dark:text-[#94a8a3]">
              {filterModeLabel}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedGenreIds(null)}
              aria-pressed={effectiveSelectedGenreIds === null}
              className={`min-h-10 rounded-xl border px-3 text-xs font-bold transition-colors ${
                effectiveSelectedGenreIds === null
                  ? 'border-accent-solid-border bg-accent-solid text-accent-fg shadow-2xs'
                  : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
              }`}
            >
              すべて
            </button>
            {genres.map((genre) => {
              const isSelected =
                effectiveSelectedGenreIds !== null &&
                effectiveSelectedGenreIds.includes(genre.id);
              return (
                <button
                  key={genre.id}
                  type="button"
                  onClick={() => handleToggleGenre(genre.id)}
                  aria-pressed={isSelected}
                  className={`flex min-h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
                    isSelected
                      ? 'border-transparent text-white shadow-2xs'
                      : 'border-teal-950/12 bg-[#f7f6f2] text-teal-950 active:bg-accent-50 dark:border-teal-100/12 dark:bg-[#1e2c2a] dark:text-[#e8f0ee] dark:active:bg-[#243634]'
                  }`}
                  style={isSelected ? { backgroundColor: genre.color } : undefined}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: isSelected ? '#ffffff' : genre.color,
                    }}
                  />
                  <span>{genre.name}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Month Calendar Card */}
        <section className="overflow-hidden rounded-2xl border border-teal-900/10 bg-white shadow-xs dark:border-teal-100/10 dark:bg-[#162120]">
          {/* Month Navigation Header */}
          <div className="flex items-center justify-between border-b border-teal-950/8 px-3 py-2.5 dark:border-teal-100/10">
            <button
              type="button"
              onClick={() => animateMonthStep(-1)}
              aria-label="前の月"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f7f6f2] text-accent-900 active:bg-accent-50 dark:bg-[#1e2c2a] dark:text-accent-200 dark:active:bg-[#243634]"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold tabular-nums text-teal-950 dark:text-[#e8f0ee]">
                {viewYM.year}年{viewYM.month}月
              </h2>
              {!isCurrentMonth && (
                <button
                  type="button"
                  onClick={handleJumpToday}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-accent-50 px-2.5 text-[11px] font-bold text-accent-800 active:bg-accent-100 dark:bg-accent-900/50 dark:text-accent-200 dark:active:bg-accent-900/70"
                >
                  <RotateCcw className="h-3 w-3" />
                  今月
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => animateMonthStep(1)}
              aria-label="次の月"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f7f6f2] text-accent-900 active:bg-accent-50 dark:bg-[#1e2c2a] dark:text-accent-200 dark:active:bg-[#243634]"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-b border-teal-950/8 bg-[#f7f6f2]/70 py-1.5 text-center text-[11px] font-bold dark:border-teal-100/10 dark:bg-[#121c1b]">
            {WEEKDAY_HEADERS.map((label, idx) => (
              <div
                key={label}
                className={
                  idx === 0
                    ? 'text-red-600 dark:text-rose-400'
                    : idx === 6
                      ? 'text-blue-600 dark:text-sky-400'
                      : 'text-[#5c6b66] dark:text-[#94a8a3]'
                }
              >
                {label}
              </div>
            ))}
          </div>

          {/* 3-Month Horizontal Swipe Carousel (Prev / Current / Next) */}
          <div
            ref={carouselViewportRef}
            data-no-tab-swipe="true"
            className="overflow-hidden overscroll-x-contain touch-pan-y"
          >
            <div
              className="relative w-full will-change-transform"
              style={{
                transform: trackTransform,
                transition: swipeTransitioning
                  ? `transform ${SLIDE_ANIMATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
                  : 'none',
              }}
            >
              <MonthGridPanel
                grid={prevGrid}
                today={today}
                selectedDate={selectedDate}
                occurrencesByDate={occurrencesByDate}
                genreMap={genreMap}
                interactive={false}
                positionClass="pointer-events-none absolute top-0 right-full"
                getCellDropState={getCellDropState}
                onSelectDate={handleSelectDate}
              />
              <MonthGridPanel
                grid={currentGrid}
                today={today}
                selectedDate={selectedDate}
                occurrencesByDate={occurrencesByDate}
                genreMap={genreMap}
                interactive={true}
                getCellDropState={getCellDropState}
                onSelectDate={handleSelectDate}
              />
              <MonthGridPanel
                grid={nextGrid}
                today={today}
                selectedDate={selectedDate}
                occurrencesByDate={occurrencesByDate}
                genreMap={genreMap}
                interactive={false}
                positionClass="pointer-events-none absolute top-0 left-full"
                getCellDropState={getCellDropState}
                onSelectDate={handleSelectDate}
              />
            </div>
          </div>

          {/* Visual Legend + Swipe & D&D Hint */}
          <div className="space-y-1 border-t border-teal-950/8 bg-[#f7f6f2]/60 px-3 py-2 text-center text-[11px] text-[#5c6b66] dark:border-teal-100/10 dark:bg-[#121c1b] dark:text-[#94a8a3]">
            <div className="flex items-center justify-center gap-4">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-accent-700/25 ring-1 ring-accent-700 dark:bg-accent-400/25 dark:ring-accent-400" />
                予定
              </span>
              <span className="inline-flex items-center gap-1">
                <Check className="h-3 w-3 text-accent-700 dark:text-accent-400" />
                完了
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs border border-dashed border-amber-600 bg-amber-50 dark:border-amber-400/70 dark:bg-amber-950/60" />
                未実施
              </span>
            </div>
            <p className="text-[10px] text-[#788782] dark:text-[#7c928d]">
              左右スワイプで前後の月に移動・予定を長押しドラッグで日付移動できます
            </p>
          </div>
        </section>

        {/* 3. Selected Day Detail List (or 1-line hint when no date is selected) */}
        {selectedDate !== null ? (
          <section
            data-calendar-keep-selection="true"
            className="rounded-2xl border border-teal-900/10 bg-white p-4 shadow-xs dark:border-teal-100/10 dark:bg-[#162120]"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-teal-950 dark:text-[#e8f0ee]">
                {formatJapaneseFullDay(selectedDate)}
                {selectedDate === today && (
                  <span className="ml-2 rounded-full bg-accent-50 px-2 py-0.5 text-[11px] font-bold text-accent-800 dark:bg-accent-900/50 dark:text-accent-200">
                    今日
                  </span>
                )}
              </h3>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-[#5c6b66] dark:text-[#94a8a3]">
                  {selectedDayItems.length}件
                </span>
                <button
                  type="button"
                  onClick={() => onAddSingleForDate(selectedDate)}
                  className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-accent-700/25 bg-accent-50 px-2.5 text-[11px] font-bold text-accent-800 active:bg-accent-100 dark:border-accent-400/30 dark:bg-accent-950/60 dark:text-accent-200 dark:active:bg-accent-900/60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  予定追加
                </button>
              </div>
            </div>

            {selectedDayItems.length === 0 ? (
              <p className="mt-3 rounded-xl bg-[#f7f6f2] px-3.5 py-4 text-center text-xs text-[#5c6b66] dark:bg-[#1e2c2a] dark:text-[#94a8a3]">
                この日の表示対象タスクはありません
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {selectedDayItems.map((item) => (
                  <DraggableDetailRow
                    key={`${item.task.id}-${item.occurrence.date}`}
                    item={item}
                    genre={genreMap.get(item.task.genreId)}
                    onSelect={() => onSelectOccurrence(item)}
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
          <p className="py-1 text-center text-xs font-medium text-[#788782] dark:text-[#7c928d]">
            日付をタップすると、その日のタスク詳細を表示します
          </p>
        )}
      </div>

      {/* Floating Drag Active Guide Banner (fixed overlay so the calendar never shifts) */}
      {activeDragItem && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 z-40 mx-auto max-w-md px-4"
          style={{ top: 'calc(max(env(safe-area-inset-top), 0.75rem) + 3.25rem)' }}
        >
          <div className="flex items-center justify-center gap-1.5 rounded-xl bg-accent-solid px-3.5 py-2 text-xs font-bold text-accent-fg shadow-md">
            <Move className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              「{activeDragItem.task.name}」を移動先の日付にドロップしてください
            </span>
          </div>
        </div>
      )}

      {/* Floating Drag Preview */}
      <DragOverlay
        dropAnimation={null}
        modifiers={DRAG_OVERLAY_MODIFIERS}
        style={{ width: 'max-content', height: 'auto' }}
      >
        {activeDragItem ? (
          <div className="flex items-center gap-2 rounded-xl border border-accent-700/30 bg-white px-3 py-2 text-xs font-bold text-teal-950 shadow-xl dark:border-accent-400/35 dark:bg-[#1e2c2a] dark:text-[#e8f0ee]">
            <span
              className="h-3 w-3 shrink-0 rounded-full"
              style={{
                backgroundColor:
                  genreMap.get(activeDragItem.task.genreId)?.color ?? '#0f766e',
              }}
            />
            <span className="max-w-44 truncate">{activeDragItem.task.name}</span>
          </div>
        ) : null}
      </DragOverlay>

      {/* 2-Way Shift Choice Dialog after Drop (when task.shiftMode === 'ask') */}
      {pendingDropAsk && (
        <ShiftChoiceDialog
          title={`「${pendingDropAsk.item.task.name}」の移動方法`}
          description={`${formatJapaneseFullDay(pendingDropAsk.item.occurrence.date)} → ${formatJapaneseFullDay(pendingDropAsk.targetDate)} へ移動します。次回以降の予定をどうしますか？`}
          onceLabel="この回だけ移動"
          onceDescription="この1回だけ日付を変更し、次回以降は元のペースを維持します"
          onceDisabled={!pendingDropAsk.canOnce}
          onceDisabledReason={pendingDropAsk.onceError}
          shiftLabel="次回以降もずらす"
          shiftDescription="移動先の日を新しい起点にして、以降の予定を再計算します（過去記録は保持）"
          shiftDisabled={!pendingDropAsk.canShift}
          shiftDisabledReason={pendingDropAsk.shiftError}
          onChoose={(mode) => void handleChooseDropMode(mode)}
          onCancel={() => setPendingDropAsk(null)}
        />
      )}
    </DndContext>
  );
}
