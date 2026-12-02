import type { DateString, Task } from '../types/domain';
import { isSingleTask } from './frequency';
import {
  canMoveOccurrenceAndShift,
  canMoveOccurrenceOnce,
  moveOccurrenceAndShift,
  moveOccurrenceOnce,
  type MoveValidationError,
} from './mutations';

export function describeMoveError(reason: MoveValidationError): string {
  switch (reason) {
    case 'same_date':
      return '現在と同じ日付には移動できません。';
    case 'duplicate_date':
      return '移動先の日付にはすでに同じタスクの予定があります。';
    case 'after_end_date':
      return '削除済みの終了日以降には移動できません。';
    case 'not_scheduled':
      return '移動元の日付にこのタスクの予定がありません。';
  }
}

export type PlannedMoveResult =
  | {
      kind: 'execute';
      mode: 'once' | 'shift';
      nextTask: Task;
    }
  | {
      kind: 'ask';
      canOnce: boolean;
      onceError: string | null;
      canShift: boolean;
      shiftError: string | null;
    }
  | {
      kind: 'blocked';
      message: string;
    };

/**
 * Evaluates moving `task` from `fromDate` to `toDate` according to `task.shiftMode`
 * and all validation constraints (duplicate prevention, endDate boundary, past history protection).
 * Shared by Step 7 tap-move and Step 8 drag-and-drop.
 */
export function planOccurrenceMove(
  task: Task,
  fromDate: DateString,
  toDate: DateString,
): PlannedMoveResult {
  const onceCheck = canMoveOccurrenceOnce(task, fromDate, toDate);

  if (isSingleTask(task)) {
    if (!onceCheck.ok) {
      return { kind: 'blocked', message: describeMoveError(onceCheck.reason) };
    }
    return {
      kind: 'execute',
      mode: 'once',
      nextTask: moveOccurrenceOnce(task, fromDate, toDate),
    };
  }

  const shiftCheck = canMoveOccurrenceAndShift(task, fromDate, toDate);

  if (task.shiftMode === 'once') {
    if (!onceCheck.ok) {
      return { kind: 'blocked', message: describeMoveError(onceCheck.reason) };
    }
    return {
      kind: 'execute',
      mode: 'once',
      nextTask: moveOccurrenceOnce(task, fromDate, toDate),
    };
  }

  if (task.shiftMode === 'shift') {
    if (!shiftCheck.ok) {
      return { kind: 'blocked', message: describeMoveError(shiftCheck.reason) };
    }
    return {
      kind: 'execute',
      mode: 'shift',
      nextTask: moveOccurrenceAndShift(task, fromDate, toDate),
    };
  }

  // task.shiftMode === 'ask'
  if (!onceCheck.ok && !shiftCheck.ok) {
    return { kind: 'blocked', message: describeMoveError(onceCheck.reason) };
  }

  return {
    kind: 'ask',
    canOnce: onceCheck.ok,
    onceError: onceCheck.ok ? null : describeMoveError(onceCheck.reason),
    canShift: shiftCheck.ok,
    shiftError: shiftCheck.ok ? null : describeMoveError(shiftCheck.reason),
  };
}
