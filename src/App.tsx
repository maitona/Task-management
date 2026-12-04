import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Settings,
} from 'lucide-react';
import { CalendarScreen } from './components/CalendarScreen';
import { OccurrenceBottomSheet } from './components/OccurrenceBottomSheet';
import { SettingsScreen } from './components/SettingsScreen';
import { TaskEditorSheet } from './components/TaskEditorSheet';
import { TodayScreen } from './components/TodayScreen';
import type { DayOccurrenceItem } from './logic';
import {
  TAB_SWIPE_BLOCKED_SELECTOR,
  computeTabDragVisualOffset,
  decideTabSwipeDelta,
  detectTabSwipeAxis,
  stepTab,
  type TabKey,
  type TabSwipeAxis,
} from './logic/tabSwipe';
import { useAppData } from './store/AppDataContext';
import type { DateString, Task, TaskKind } from './types/domain';
import { formatJapaneseDate } from './utils/pwa';
import {
  applyAppIconToDocument,
  buildAppIconDataUrl,
  getAppIconOption,
} from './utils/appIcon';
import {
  applyAccentColorToDocument,
  applyThemeToDocument,
  getAppVersionInfo,
  resolveAccentColor,
} from './utils/theme';

const TABS: { key: TabKey; label: string; icon: typeof CheckCircle2 }[] = [
  { key: 'today', label: '今日', icon: CheckCircle2 },
  { key: 'calendar', label: 'カレンダー', icon: CalendarDays },
  { key: 'settings', label: '設定', icon: Settings },
];

const TAB_LABEL_MAP: Record<TabKey, string> = {
  today: '今日',
  calendar: 'カレンダー',
  settings: '設定',
};

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [tabEnterDir, setTabEnterDir] = useState<'from-right' | 'from-left' | null>(null);
  const [tabSwipeOffsetPx, setTabSwipeOffsetPx] = useState(0);
  const [tabSwipeSnapping, setTabSwipeSnapping] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editorCreateOptions, setEditorCreateOptions] = useState<{
    initialDate?: DateString;
    initialKind?: TaskKind;
  }>({});
  const [calendarSelectedDate, setCalendarSelectedDate] =
    useState<DateString | null>(null);
  const [selectedOccurrence, setSelectedOccurrence] =
    useState<DayOccurrenceItem | null>(null);
  const [calendarFeedback, setCalendarFeedback] = useState<string | null>(null);

  const mainRef = useRef<HTMLElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const snapTimerRef = useRef<number | null>(null);
  const suppressTabClickUntilRef = useRef(0);
  const modalOpenRef = useRef(false);
  modalOpenRef.current = editorOpen || selectedOccurrence !== null;
  const tabGestureRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startTime: number;
    lastDx: number;
    axis: TabSwipeAxis;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startTime: 0,
    lastDx: 0,
    axis: 'undecided',
  });

  const { ready, error, tasks, genres, settings, saveTask, removeTask } = useAppData();
  const todayLabel = formatJapaneseDate(new Date());
  const versionInfo = useMemo(() => getAppVersionInfo(), []);
  const themeMode = settings.theme ?? 'system';
  const accentColor = resolveAccentColor(settings.accentColor);
  const appIconOption = useMemo(
    () => getAppIconOption(settings.appIcon),
    [settings.appIcon],
  );
  const appIconDataUrl = useMemo(
    () => buildAppIconDataUrl(appIconOption.id, accentColor),
    [appIconOption.id, accentColor],
  );

  // Sync accent color theme whenever selected accentColor changes
  useEffect(() => {
    applyAccentColorToDocument(accentColor);
  }, [accentColor]);

  // Sync favicon & apple-touch-icon whenever selected appIcon or accentColor changes
  useEffect(() => {
    applyAppIconToDocument(appIconOption.id, accentColor);
  }, [appIconOption.id, accentColor]);

  // Apply light / dark / system theme and react to OS appearance changes
  useEffect(() => {
    applyThemeToDocument(themeMode);

    if (
      themeMode !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => applyThemeToDocument('system');
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [themeMode]);

  // Horizontal touch swipe to switch between 今日 / カレンダー / 設定 (with wrap-around)
  // Active on both main content area and bottom navigation bar
  useEffect(() => {
    const targets = [mainRef.current, navRef.current].filter(
      (el): el is HTMLElement => el !== null,
    );
    if (targets.length === 0) return;

    const resetGesture = () => {
      tabGestureRef.current.active = false;
      tabGestureRef.current.axis = 'undecided';
      tabGestureRef.current.lastDx = 0;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (
        modalOpenRef.current ||
        e.touches.length !== 1 ||
        document.querySelector('[role="dialog"]') !== null
      ) {
        resetGesture();
        return;
      }

      const target = e.target instanceof Element ? e.target : null;
      if (target && target.closest(TAB_SWIPE_BLOCKED_SELECTOR)) {
        resetGesture();
        return;
      }

      const touch = e.touches[0];
      tabGestureRef.current = {
        active: true,
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        lastDx: 0,
        axis: 'undecided',
      };
    };

    const handleTouchMove = (e: TouchEvent) => {
      const gesture = tabGestureRef.current;
      if (!gesture.active) return;

      if (modalOpenRef.current || e.touches.length !== 1) {
        if (gesture.axis === 'horizontal') {
          setTabSwipeSnapping(true);
          setTabSwipeOffsetPx(0);
        }
        resetGesture();
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - gesture.startX;
      const dy = touch.clientY - gesture.startY;

      if (gesture.axis === 'undecided') {
        const detected = detectTabSwipeAxis(dx, dy);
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
        gesture.lastDx = dx;
        setTabSwipeSnapping(false);
        setTabSwipeOffsetPx(computeTabDragVisualOffset(dx));
      }
    };

    const finishGesture = (cancelled: boolean) => {
      const gesture = tabGestureRef.current;
      if (!gesture.active) return;

      const wasHorizontal = gesture.axis === 'horizontal';
      const finalDx = gesture.lastDx;
      const durationMs = Date.now() - gesture.startTime;
      resetGesture();

      if (!wasHorizontal) return;

      // Prevent stray button click immediately after swiping on the bottom nav bar
      suppressTabClickUntilRef.current = Date.now() + 300;

      const viewportWidth = mainRef.current?.clientWidth || window.innerWidth;
      const delta = cancelled
        ? 0
        : decideTabSwipeDelta(finalDx, durationMs, viewportWidth);

      if (delta !== 0) {
        if (snapTimerRef.current !== null) {
          window.clearTimeout(snapTimerRef.current);
          snapTimerRef.current = null;
        }
        setTabSwipeSnapping(false);
        setTabSwipeOffsetPx(0);
        setTabEnterDir(delta === 1 ? 'from-right' : 'from-left');
        setActiveTab((prev) => stepTab(prev, delta));
        window.scrollTo({ top: 0 });
      } else {
        setTabSwipeSnapping(true);
        setTabSwipeOffsetPx(0);
        if (snapTimerRef.current !== null) {
          window.clearTimeout(snapTimerRef.current);
        }
        snapTimerRef.current = window.setTimeout(() => {
          snapTimerRef.current = null;
          setTabSwipeSnapping(false);
        }, 210);
      }
    };

    const handleTouchEnd = () => finishGesture(false);
    const handleTouchCancel = () => finishGesture(true);

    for (const el of targets) {
      el.addEventListener('touchstart', handleTouchStart, { passive: true });
      el.addEventListener('touchmove', handleTouchMove, { passive: false });
      el.addEventListener('touchend', handleTouchEnd, { passive: true });
      el.addEventListener('touchcancel', handleTouchCancel, { passive: true });
    }

    return () => {
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
      }
      for (const el of targets) {
        el.removeEventListener('touchstart', handleTouchStart);
        el.removeEventListener('touchmove', handleTouchMove);
        el.removeEventListener('touchend', handleTouchEnd);
        el.removeEventListener('touchcancel', handleTouchCancel);
      }
    };
  }, []);

  const swipePreviewTab: { side: 'left' | 'right'; label: string } | null =
    tabSwipeOffsetPx <= -16
      ? { side: 'right', label: TAB_LABEL_MAP[stepTab(activeTab, 1)] }
      : tabSwipeOffsetPx >= 16
        ? { side: 'left', label: TAB_LABEL_MAP[stepTab(activeTab, -1)] }
        : null;

  const genreMap = useMemo(
    () => new Map(genres.map((g) => [g.id, g])),
    [genres],
  );

  const openCreateSheet = (
    options: {
      initialDate?: DateString;
      initialKind?: TaskKind;
    } = {},
  ) => {
    setEditingTask(null);
    setEditorCreateOptions(options);
    setEditorOpen(true);
  };

  const openEditSheet = (task: Task) => {
    setEditingTask(task);
    setEditorCreateOptions({});
    setEditorOpen(true);
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setEditingTask(null);
    setEditorCreateOptions({});
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-[#f7f6f2] text-[#1c2422] transition-colors dark:bg-[#0f1716] dark:text-[#e8f0ee]">
      <header className="safe-top sticky top-0 z-10 border-b border-teal-950/8 bg-[#f7f6f2]/95 px-5 pb-3 backdrop-blur dark:border-teal-100/10 dark:bg-[#0f1716]/95">
        <div className="flex items-baseline justify-between">
          <div className="flex items-center gap-2">
            <img
              src={appIconDataUrl}
              alt="めぐり"
              className="h-7 w-7 rounded-lg shadow-xs"
            />
            <h1 className="text-xl font-bold tracking-tight text-teal-950 dark:text-[#e8f0ee]">
              めぐり
            </h1>
            <span className="rounded-md bg-teal-950/6 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#5c6b66] dark:bg-teal-100/10 dark:text-[#94a8a3]">
              v{versionInfo.version}
            </span>
          </div>
          <span className="text-sm font-medium text-[#5c6b66] dark:text-[#94a8a3]">
            {todayLabel}
          </span>
        </div>
      </header>

      <main
        ref={mainRef}
        className="flex-1 overflow-x-hidden px-4 pt-4 pb-32"
      >
        <div
          className={`space-y-4 ${
            tabSwipeOffsetPx !== 0 || tabSwipeSnapping ? 'will-change-transform' : ''
          }`}
          onTransitionEnd={() => {
            if (tabSwipeSnapping && tabSwipeOffsetPx === 0) {
              setTabSwipeSnapping(false);
            }
          }}
          style={
            tabSwipeOffsetPx !== 0 || tabSwipeSnapping
              ? {
                  transform: `translate3d(${tabSwipeOffsetPx}px, 0, 0)`,
                  transition: tabSwipeSnapping
                    ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
                    : 'none',
                }
              : undefined
          }
        >
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300">
              {error}
            </div>
          )}

          <div
            key={activeTab}
            onAnimationEnd={() => setTabEnterDir(null)}
            className={
              tabEnterDir === 'from-right'
                ? 'animate-tab-from-right'
                : tabEnterDir === 'from-left'
                  ? 'animate-tab-from-left'
                  : undefined
            }
          >
            {activeTab === 'today' && (
              <TodayScreen
                ready={ready}
                tasks={tasks}
                genres={genres}
                onSaveTask={saveTask}
                onEditTask={openEditSheet}
                onOpenCreate={openCreateSheet}
              />
            )}

            {activeTab === 'calendar' && (
              <div className="space-y-3">
                {calendarFeedback && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-accent-700/15 bg-accent-50 px-3.5 py-2.5 text-xs font-semibold text-accent-900 dark:border-accent-400/20 dark:bg-accent-950/60 dark:text-accent-200">
                    <span>{calendarFeedback}</span>
                    <button
                      type="button"
                      onClick={() => setCalendarFeedback(null)}
                      className="shrink-0 text-[11px] font-bold text-accent-700 dark:text-accent-300"
                    >
                      閉じる
                    </button>
                  </div>
                )}
                <CalendarScreen
                  tasks={tasks}
                  genres={genres}
                  selectedDate={calendarSelectedDate}
                  onSelectedDateChange={setCalendarSelectedDate}
                  onAddSingleForDate={(date) =>
                    openCreateSheet({ initialDate: date, initialKind: 'single' })
                  }
                  onSelectOccurrence={(item) => setSelectedOccurrence(item)}
                  onSaveTask={saveTask}
                  onFeedback={setCalendarFeedback}
                />
              </div>
            )}

            {activeTab === 'settings' && <SettingsScreen />}
          </div>
        </div>
      </main>

      {/* Edge Preview Pill while swiping between tabs */}
      {swipePreviewTab && (
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed top-1/2 z-30 -translate-y-1/2 ${
            swipePreviewTab.side === 'left' ? 'left-3' : 'right-3'
          }`}
        >
          <div className="inline-flex items-center gap-1 rounded-full bg-accent-solid px-3 py-1.5 text-xs font-bold text-accent-fg shadow-md">
            {swipePreviewTab.side === 'left' && <ChevronLeft className="h-3.5 w-3.5" />}
            <span>{swipePreviewTab.label}</span>
            {swipePreviewTab.side === 'right' && <ChevronRight className="h-3.5 w-3.5" />}
          </div>
        </div>
      )}

      {/* Thumb-friendly Floating "+" Button */}
      {activeTab !== 'settings' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-30 mx-auto flex max-w-md justify-end px-4">
          <button
            type="button"
            onClick={() =>
              openCreateSheet(
                activeTab === 'calendar' && calendarSelectedDate
                  ? { initialDate: calendarSelectedDate }
                  : {},
              )
            }
            aria-label="新しいタスク・予定を追加"
            className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-solid text-accent-fg shadow-lg shadow-black/20 active:scale-95 active:bg-accent-solid-active dark:shadow-black/40"
          >
            <Plus className="h-7 w-7" strokeWidth={2.5} />
          </button>
        </div>
      )}

      <nav
        ref={navRef}
        aria-label="メインナビゲーション"
        className="safe-bottom fixed inset-x-0 bottom-0 z-20 select-none touch-pan-y border-t border-teal-950/10 bg-white/95 backdrop-blur dark:border-teal-100/10 dark:bg-[#162120]/95"
      >
        <div className="mx-auto grid max-w-md grid-cols-3 px-2 pt-2">
          {TABS.map(({ key, label, icon: Icon }) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (Date.now() < suppressTabClickUntilRef.current) {
                    return;
                  }
                  setTabEnterDir(null);
                  setActiveTab(key);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-accent-50 text-accent-800 dark:bg-accent-900/50 dark:text-accent-200'
                    : 'text-[#5c6b66] active:bg-teal-950/5 dark:text-[#94a8a3] dark:active:bg-teal-100/5'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 2} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {selectedOccurrence && (
        <OccurrenceBottomSheet
          item={selectedOccurrence}
          genre={genreMap.get(selectedOccurrence.task.genreId)}
          onSaveTask={saveTask}
          onDeleteTask={removeTask}
          onEditTask={openEditSheet}
          onFeedback={setCalendarFeedback}
          onClose={() => setSelectedOccurrence(null)}
        />
      )}

      {editorOpen && (
        <TaskEditorSheet
          editingTask={editingTask}
          initialDate={editorCreateOptions.initialDate}
          initialKind={editorCreateOptions.initialKind}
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
