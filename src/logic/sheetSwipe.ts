export type SheetDragAxis = 'undecided' | 'drag-close' | 'cancel';
export type SheetDragZone = 'header' | 'body';

export const SHEET_INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, [data-no-sheet-drag="true"]';

/**
 * Decides whether initial touch movement should start a downward swipe-to-close gesture
 * or yield back to normal scrolling / horizontal gestures.
 */
export function decideSheetDragAxis(
  dx: number,
  dy: number,
  thresholdPx = 8,
): SheetDragAxis {
  if (Math.hypot(dx, dy) < thresholdPx) {
    return 'undecided';
  }
  if (dy > 0 && Math.abs(dy) >= Math.abs(dx) * 1.1) {
    return 'drag-close';
  }
  return 'cancel';
}

/**
 * Header (including drag handle) can always initiate swipe-to-close.
 * Scrollable body can only initiate swipe-to-close when scrolled to the very top.
 */
export function canStartSheetDragClose(
  zone: SheetDragZone,
  scrollTop: number,
): boolean {
  if (zone === 'header') {
    return true;
  }
  return scrollTop <= 1;
}

/**
 * Decides whether releasing a downward drag should dismiss the bottom sheet
 * based on pull distance or flick velocity.
 */
export function shouldCloseSheetOnRelease(
  offsetY: number,
  durationMs: number,
  sheetHeightPx: number,
): boolean {
  if (offsetY <= 0) {
    return false;
  }
  const distanceThreshold = Math.min(110, Math.max(75, sheetHeightPx * 0.22));
  if (offsetY >= distanceThreshold) {
    return true;
  }
  if (durationMs > 0 && offsetY >= 28 && offsetY / durationMs >= 0.5) {
    return true;
  }
  return false;
}

/**
 * Computes smoothly dimmed backdrop opacity multiplier while pulling down.
 */
export function computeBackdropOpacity(
  offsetY: number,
  sheetHeightPx: number,
): number {
  if (offsetY <= 0) {
    return 1;
  }
  const denom = Math.max(240, sheetHeightPx);
  return Math.max(0.2, 1 - offsetY / denom);
}
