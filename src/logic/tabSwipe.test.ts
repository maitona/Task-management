import { describe, expect, it } from 'vitest';
import {
  computeTabDragVisualOffset,
  decideTabSwipeDelta,
  detectTabSwipeAxis,
  stepTab,
} from './tabSwipe';

describe('tabSwipe', () => {
  describe('stepTab', () => {
    it('steps forward and wraps from settings to today', () => {
      expect(stepTab('today', 1)).toBe('calendar');
      expect(stepTab('calendar', 1)).toBe('settings');
      expect(stepTab('settings', 1)).toBe('today');
    });

    it('steps backward and wraps from today to settings', () => {
      expect(stepTab('today', -1)).toBe('settings');
      expect(stepTab('settings', -1)).toBe('calendar');
      expect(stepTab('calendar', -1)).toBe('today');
    });
  });

  describe('detectTabSwipeAxis', () => {
    it('remains undecided below threshold', () => {
      expect(detectTabSwipeAxis(6, 4)).toBe('undecided');
      expect(detectTabSwipeAxis(-10, 8)).toBe('undecided');
    });

    it('detects clear horizontal swipes and rejects diagonal/vertical scrolls', () => {
      expect(detectTabSwipeAxis(20, 6)).toBe('horizontal');
      expect(detectTabSwipeAxis(-24, -10)).toBe('horizontal');
      expect(detectTabSwipeAxis(14, 14)).toBe('vertical');
      expect(detectTabSwipeAxis(4, 18)).toBe('vertical');
    });
  });

  describe('decideTabSwipeDelta', () => {
    it('returns +1 on right-to-left swipe (dx < 0) and -1 on left-to-right swipe (dx > 0)', () => {
      expect(decideTabSwipeDelta(-80, 260, 390)).toBe(1);
      expect(decideTabSwipeDelta(80, 260, 390)).toBe(-1);
    });

    it('recognizes fast short flicks', () => {
      expect(decideTabSwipeDelta(-40, 80, 390)).toBe(1);
      expect(decideTabSwipeDelta(42, 90, 390)).toBe(-1);
    });

    it('returns 0 when drag is too short or too slow', () => {
      expect(decideTabSwipeDelta(-20, 50, 390)).toBe(0);
      expect(decideTabSwipeDelta(45, 500, 390)).toBe(0);
    });
  });

  describe('computeTabDragVisualOffset', () => {
    it('applies resistance and clamps within visual max', () => {
      expect(computeTabDragVisualOffset(0)).toBe(0);
      expect(computeTabDragVisualOffset(100)).toBeCloseTo(42);
      expect(computeTabDragVisualOffset(300)).toBe(72);
      expect(computeTabDragVisualOffset(-300)).toBe(-72);
    });
  });
});
