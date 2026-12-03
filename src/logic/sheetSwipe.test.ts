import { describe, expect, it } from 'vitest';
import {
  canStartSheetDragClose,
  computeBackdropOpacity,
  decideSheetDragAxis,
  shouldCloseSheetOnRelease,
} from './sheetSwipe';

describe('sheetSwipe', () => {
  describe('decideSheetDragAxis', () => {
    it('stays undecided for small jitter below threshold', () => {
      expect(decideSheetDragAxis(2, 4)).toBe('undecided');
      expect(decideSheetDragAxis(0, 0)).toBe('undecided');
    });

    it('detects downward vertical swipe as drag-close', () => {
      expect(decideSheetDragAxis(2, 14)).toBe('drag-close');
      expect(decideSheetDragAxis(-5, 16)).toBe('drag-close');
    });

    it('cancels on upward swipe or horizontal swipe', () => {
      expect(decideSheetDragAxis(0, -14)).toBe('cancel');
      expect(decideSheetDragAxis(16, 4)).toBe('cancel');
      expect(decideSheetDragAxis(-14, 10)).toBe('cancel');
    });
  });

  describe('canStartSheetDragClose', () => {
    it('always allows drag-close from header even when body is scrolled', () => {
      expect(canStartSheetDragClose('header', 0)).toBe(true);
      expect(canStartSheetDragClose('header', 240)).toBe(true);
    });

    it('only allows drag-close from body when scrolled to top', () => {
      expect(canStartSheetDragClose('body', 0)).toBe(true);
      expect(canStartSheetDragClose('body', 0.5)).toBe(true);
      expect(canStartSheetDragClose('body', 12)).toBe(false);
    });
  });

  describe('shouldCloseSheetOnRelease', () => {
    it('closes when pulled past distance threshold', () => {
      expect(shouldCloseSheetOnRelease(120, 500, 480)).toBe(true);
      expect(shouldCloseSheetOnRelease(80, 600, 320)).toBe(true);
    });

    it('closes on fast downward flick even with shorter pull distance', () => {
      expect(shouldCloseSheetOnRelease(40, 60, 500)).toBe(true);
    });

    it('snaps back on short slow drag', () => {
      expect(shouldCloseSheetOnRelease(35, 300, 500)).toBe(false);
      expect(shouldCloseSheetOnRelease(0, 100, 500)).toBe(false);
    });
  });

  describe('computeBackdropOpacity', () => {
    it('returns 1 at rest and smoothly decreases while pulling down', () => {
      expect(computeBackdropOpacity(0, 400)).toBe(1);
      expect(computeBackdropOpacity(200, 400)).toBeCloseTo(0.5);
      expect(computeBackdropOpacity(600, 400)).toBe(0.2);
    });
  });
});
