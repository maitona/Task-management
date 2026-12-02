export type SwipeAxis = 'undecided' | 'horizontal' | 'vertical';

export const SWIPE_LOCK_DISTANCE_PX = 10;
export const SWIPE_HORIZONTAL_RATIO = 1.15;
export const SWIPE_COMMIT_RATIO = 0.22;
export const SWIPE_MIN_COMMIT_PX = 56;
export const SWIPE_FLICK_MIN_PX = 28;
export const SWIPE_FLICK_VELOCITY_PX_PER_MS = 0.35;
export const WHEEL_STEP_THRESHOLD_PX = 60;
export const WHEEL_COOLDOWN_MS = 450;
export const WHEEL_RESET_IDLE_MS = 180;

/**
 * Determines whether a touch gesture has locked onto horizontal month swipe
 * or vertical page scroll.
 */
export function detectSwipeAxis(
  dx: number,
  dy: number,
  lockDistancePx: number = SWIPE_LOCK_DISTANCE_PX,
): SwipeAxis {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.hypot(absX, absY) < lockDistancePx) {
    return 'undecided';
  }
  if (absX > absY * SWIPE_HORIZONTAL_RATIO) {
    return 'horizontal';
  }
  return 'vertical';
}

/**
 * Clamps horizontal swipe offset to one viewport width in either direction.
 */
export function clampSwipeOffset(dx: number, containerWidth: number): number {
  if (containerWidth <= 0) {
    return 0;
  }
  return Math.max(-containerWidth, Math.min(containerWidth, dx));
}

/**
 * Decides whether a finished horizontal swipe should step to the next (+1),
 * previous (-1), or stay on the current (0) month.
 * Negative `dx` (swipe left) -> next month (+1).
 * Positive `dx` (swipe right) -> previous month (-1).
 */
export function decideSwipeMonthDelta(
  dx: number,
  durationMs: number,
  containerWidth: number,
): -1 | 0 | 1 {
  if (containerWidth <= 0 || dx === 0) {
    return 0;
  }

  const absX = Math.abs(dx);
  const distanceThreshold = Math.max(
    SWIPE_MIN_COMMIT_PX,
    containerWidth * SWIPE_COMMIT_RATIO,
  );
  const safeDuration = Math.max(1, durationMs);
  const velocity = absX / safeDuration;

  const isDistanceCommit = absX >= distanceThreshold;
  const isFlickCommit =
    absX >= SWIPE_FLICK_MIN_PX && velocity >= SWIPE_FLICK_VELOCITY_PX_PER_MS;

  if (!isDistanceCommit && !isFlickCommit) {
    return 0;
  }

  return dx < 0 ? 1 : -1;
}

export interface HorizontalWheelState {
  accumulatedX: number;
  lastEventAt: number;
  cooldownUntil: number;
}

export function createHorizontalWheelState(): HorizontalWheelState {
  return {
    accumulatedX: 0,
    lastEventAt: 0,
    cooldownUntil: 0,
  };
}

/**
 * Processes a wheel event to detect intentional horizontal trackpad/wheel scrolling
 * while guarding against momentum scroll double-triggers.
 */
export function consumeHorizontalWheel(
  state: HorizontalWheelState,
  deltaX: number,
  deltaY: number,
  nowMs: number,
): {
  nextState: HorizontalWheelState;
  monthDelta: -1 | 0 | 1;
  isHorizontalIntent: boolean;
} {
  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);
  const isHorizontalIntent = absX > 0 && absX > absY * SWIPE_HORIZONTAL_RATIO;

  if (!isHorizontalIntent) {
    return {
      nextState: {
        ...state,
        accumulatedX: 0,
        lastEventAt: nowMs,
      },
      monthDelta: 0,
      isHorizontalIntent: false,
    };
  }

  if (nowMs < state.cooldownUntil) {
    return {
      nextState: {
        ...state,
        accumulatedX: 0,
        lastEventAt: nowMs,
      },
      monthDelta: 0,
      isHorizontalIntent: true,
    };
  }

  const idleExpired = nowMs - state.lastEventAt > WHEEL_RESET_IDLE_MS;
  const directionChanged =
    state.accumulatedX !== 0 && Math.sign(deltaX) !== Math.sign(state.accumulatedX);
  const base = idleExpired || directionChanged ? 0 : state.accumulatedX;
  const nextAccumulated = base + deltaX;

  if (Math.abs(nextAccumulated) >= WHEEL_STEP_THRESHOLD_PX) {
    return {
      nextState: {
        accumulatedX: 0,
        lastEventAt: nowMs,
        cooldownUntil: nowMs + WHEEL_COOLDOWN_MS,
      },
      monthDelta: nextAccumulated > 0 ? 1 : -1,
      isHorizontalIntent: true,
    };
  }

  return {
    nextState: {
      accumulatedX: nextAccumulated,
      lastEventAt: nowMs,
      cooldownUntil: state.cooldownUntil,
    },
    monthDelta: 0,
    isHorizontalIntent: true,
  };
}
