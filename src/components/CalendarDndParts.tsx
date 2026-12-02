import type { ReactNode } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { AlertCircle, Bell, BellOff, Check, GripVertical } from 'lucide-react';
import {
  formatTaskScheduleLabel,
  isTaskNotificationEnabled,
  type DayOccurrenceItem,
} from '../logic';
import type { DateString, Genre } from '../types/domain';

export interface CalendarDragData {
  item: DayOccurrenceItem;
  source: 'cell' | 'list';
}

interface DroppableDayCellProps {
  date: DateString;
  inCurrentMonth: boolean;
  isSelected: boolean;
  dropState: 'idle' | 'valid' | 'blocked';
  ariaLabel: string;
  onSelect: () => void;
  children: ReactNode;
}

export function DroppableDayCell({
  date,
  inCurrentMonth,
  isSelected,
  dropState,
  ariaLabel,
  onSelect,
  children,
}: DroppableDayCellProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: date,
    data: { date },
  });

  const highlightClass =
    isOver && dropState === 'valid'
      ? 'bg-teal-100/90 ring-2 ring-inset ring-teal-700'
      : isOver && dropState === 'blocked'
        ? 'bg-red-50 ring-2 ring-inset ring-red-400'
        : isSelected
          ? 'bg-teal-50/80 ring-2 ring-inset ring-teal-700'
          : inCurrentMonth
            ? 'bg-white active:bg-[#f7f6f2]'
            : 'bg-[#f7f6f2]/50 active:bg-[#f7f6f2]';

  return (
    <div
      ref={setNodeRef}
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-pressed={isSelected}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`flex min-h-[78px] cursor-pointer select-none flex-col items-stretch justify-start p-1 text-left transition-colors ${highlightClass}`}
    >
      {children}
    </div>
  );
}

interface StaticCalendarPillProps {
  item: DayOccurrenceItem;
  color: string;
}

/**
 * Lightweight non-draggable pill used for adjacent month preview panels
 * in the horizontal month carousel (avoids duplicate dnd-kit IDs).
 */
export function StaticCalendarPill({ item, color }: StaticCalendarPillProps) {
  const { occurrence, task } = item;

  if (occurrence.status === 'done') {
    return (
      <div
        className="flex items-center gap-0.5 truncate rounded px-1 py-px text-[9px] leading-tight text-[#5c6b66] line-through opacity-75"
        style={{
          backgroundColor: `${color}18`,
          borderLeft: `2px solid ${color}`,
        }}
      >
        <Check className="h-2.5 w-2.5 shrink-0 text-teal-700" />
        <span className="truncate">{task.name}</span>
      </div>
    );
  }

  if (occurrence.status === 'missed') {
    return (
      <div className="flex items-center gap-0.5 truncate rounded border border-dashed border-amber-500/80 bg-amber-50/90 px-1 py-px text-[9px] font-medium leading-tight text-amber-900">
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
        <span className="truncate">{task.name}</span>
      </div>
    );
  }

  return (
    <div
      className="truncate rounded px-1 py-px text-[9px] font-semibold leading-tight text-teal-950"
      style={{
        backgroundColor: `${color}22`,
        borderLeft: `2px solid ${color}`,
      }}
    >
      {task.name}
    </div>
  );
}

interface DraggableCalendarPillProps {
  item: DayOccurrenceItem;
  color: string;
}

export function DraggableCalendarPill({ item, color }: DraggableCalendarPillProps) {
  const { occurrence, task } = item;
  const disabled = occurrence.isUnplannedDone;

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `cell:${task.id}:${occurrence.date}`,
    data: { item, source: 'cell' } satisfies CalendarDragData,
    disabled,
  });

  const dragClasses = disabled
    ? ''
    : isDragging
      ? 'opacity-30 touch-none select-none'
      : 'touch-none select-none cursor-grab active:cursor-grabbing';

  if (occurrence.status === 'done') {
    return (
      <div
        ref={setNodeRef}
        {...listeners}
        {...attributes}
        className={`flex items-center gap-0.5 truncate rounded px-1 py-px text-[9px] leading-tight text-[#5c6b66] line-through opacity-75 ${dragClasses}`}
        style={{
          backgroundColor: `${color}18`,
          borderLeft: `2px solid ${color}`,
        }}
      >
        <Check className="h-2.5 w-2.5 shrink-0 text-teal-700" />
        <span className="truncate">{task.name}</span>
      </div>
    );
  }

  if (occurrence.status === 'missed') {
    return (
      <div
        ref={setNodeRef}
        {...listeners}
        {...attributes}
        className={`flex items-center gap-0.5 truncate rounded border border-dashed border-amber-500/80 bg-amber-50/90 px-1 py-px text-[9px] font-medium leading-tight text-amber-900 ${dragClasses}`}
      >
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
        <span className="truncate">{task.name}</span>
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`truncate rounded px-1 py-px text-[9px] font-semibold leading-tight text-teal-950 ${dragClasses}`}
      style={{
        backgroundColor: `${color}22`,
        borderLeft: `2px solid ${color}`,
      }}
    >
      {task.name}
    </div>
  );
}

interface DraggableDetailRowProps {
  item: DayOccurrenceItem;
  genre: Genre | undefined;
  onSelect: () => void;
}

export function DraggableDetailRow({
  item,
  genre,
  onSelect,
}: DraggableDetailRowProps) {
  const { occurrence, task } = item;
  const color = genre?.color ?? '#0f766e';
  const freqLabel = formatTaskScheduleLabel(task);
  const canDrag = !occurrence.isUnplannedDone;

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `list:${task.id}:${occurrence.date}`,
    data: { item, source: 'list' } satisfies CalendarDragData,
    disabled: !canDrag,
  });

  return (
    <div
      className={`flex min-h-15 w-full items-center gap-1 rounded-xl border border-teal-950/10 bg-[#f7f6f2]/70 transition-opacity ${
        isDragging ? 'opacity-40' : ''
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-h-15 min-w-0 flex-1 items-center justify-between gap-2.5 py-2.5 pl-3.5 pr-2 text-left active:bg-teal-50/70"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="h-8 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
          <div className="min-w-0">
            <div
              className={`truncate text-sm font-bold ${
                occurrence.status === 'done'
                  ? 'text-[#5c6b66] line-through'
                  : 'text-teal-950'
              }`}
            >
              {task.name}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5c6b66]">
              <span>{freqLabel}</span>
              {genre && (
                <span className="rounded-full bg-white px-2 py-0.5 font-medium">
                  {genre.name}
                </span>
              )}
              {occurrence.isMoved && (
                <span className="rounded-full bg-teal-50 px-2 py-0.5 font-semibold text-teal-800">
                  移動
                </span>
              )}
              {occurrence.isUnplannedDone && (
                <span className="rounded-full bg-teal-50 px-2 py-0.5 font-semibold text-teal-800">
                  予定外完了
                </span>
              )}
              {!isTaskNotificationEnabled(task) ? (
                <span
                  className="inline-flex items-center gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#788782]"
                  title="通知OFF"
                >
                  <BellOff className="h-3 w-3" />
                </span>
              ) : task.notifyTime ? (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-teal-800">
                  <Bell className="h-3 w-3" />
                  {task.notifyTime}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="shrink-0">
          {occurrence.status === 'done' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2.5 py-1 text-[11px] font-bold text-teal-800">
              <Check className="h-3 w-3" />
              完了
            </span>
          )}
          {occurrence.status === 'missed' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800">
              <AlertCircle className="h-3 w-3" />
              未実施
            </span>
          )}
          {occurrence.status === 'scheduled' && (
            <span className="inline-flex items-center rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-teal-900 shadow-2xs">
              予定
            </span>
          )}
        </div>
      </button>

      {canDrag && (
        <div
          ref={setNodeRef}
          {...listeners}
          {...attributes}
          aria-label={`「${task.name}」を別の日にドラッグ移動`}
          className="flex h-12 w-10 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-xl text-[#8c9b96] active:cursor-grabbing active:bg-teal-100 active:text-teal-800"
        >
          <GripVertical className="h-5 w-5" />
        </div>
      )}
    </div>
  );
}
