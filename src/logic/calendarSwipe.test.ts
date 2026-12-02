import { describe, expect, it } from 'vitest';
import {
  clampSwipeOffset,
  consumeHorizontalWheel,
  createHorizontalWheelState,
  decideSwipeMonthDelta,
  detectSwipeAxis,
  WHEEL_COOLDOWN_MS,
} from './calendarSwipe';

describe('calendarSwipe', () => {
  describe('detectSwipeAxis', () => {
    it('stays undecided for tiny movement below threshold', () => {
      expect(detectSwipeAxis(4, 3)).toBe('undecided');
      expect(detectSwipeAxis(-6, 5)).toBe('undecided');
    });

    it('locks to horizontal when horizontal movement clearly dominates', () => {
      expect(detectSwipeAxis(-18, 4)).toBe('horizontal');
      expect(detectSwipeAxis(20, -10)).toBe('horizontal');
    });

    it('locks to vertical when vertical or diagonal movement dominates', () => {
      expect(detectSwipeAxis(5, 16)).toBe('vertical');
      expect(detectSwipeAxis(12, 12)).toBe('vertical');
    });
  });

  describe('clampSwipeOffset', () => {
    it('clamps offset within [-containerWidth, +containerWidth]', () => {
      expect(clampSwipeOffset(500, 360)).toBe(360);
      expect(clampSwipeOffset(-500, 360)).toBe(-360);
      expect(clampSwipeOffset(-120, 360)).toBe(-120);
      expect(clampSwipeOffset(50, 0)).toBe(0);
    });
  });

  describe('decideSwipeMonthDelta', () => {
    it('commits to next month on left swipe past distance threshold', () => {
      expect(decideSwipeMonthDelta(-90, 400, 360)).toBe(1);
    });

    it('commits to previous month on right swipe past distance threshold', () => {
      expect(decideSwipeMonthDelta(90, 400, 360)).toBe(-1);
    });

    it('commits on a quick short flick', () => {
      expect(decideSwipeMonthDelta(-35, 60, 360)).toBe(1);
      expect(decideSwipeMonthDelta(35, 60, 360)).toBe(-1);
    });

    it('snaps back on a slow short drag', () => {
      expect(decideSwipeMonthDelta(-35, 300, 360)).toBe(0);
      expect(decideSwipeMonthDelta(20, 40, 360)).toBe(0);
    });
  });

  describe('consumeHorizontalWheel', () => {
    it('ignores vertical scrolling', () => {
      const state = createHorizontalWheelState();
      const res = consumeHorizontalWheel(state, 5, 80, 1000);
      expect(res.isHorizontalIntent).toBe(false);
      expect(res.monthDelta).toBe(0);
    });

    it('accumulates horizontal wheel deltas and triggers once with cooldown', () => {
      let state = createHorizontalWheelState();

      const step1 = consumeHorizontalWheel(state, 35, 2, 1000);
      expect(step1.isHorizontalIntent).toBe(true);
      expect(step1.monthDelta).toBe(0);
      state = step1.nextState;

      const step2 = consumeHorizontalWheel(state, 30, 1, 1020);
      expect(step2.isHorizontalIntent).toBe(true);
      expect(step2.monthDelta).toBe(1);
      state = step2.nextState;

      // Momentum events during cooldown must not double-trigger
      const duringCooldown = consumeHorizontalWheel(state, 100, 0, 1100);
      expect(duringCooldown.isHorizontalIntent).toBe(true);
      expect(duringCooldown.monthDelta).toBe(0);
      state = duringCooldown.nextState;

      // After cooldown expires, reverse swipe steps to previous month
      const afterCooldown = consumeHorizontalWheel(
        state,
        -70,
        0,
        1020 + WHEEL_COOLDOWN_MS + 10,
      );
      expect(afterCooldown.monthDelta).toBe(-1);
    });
  });
});
