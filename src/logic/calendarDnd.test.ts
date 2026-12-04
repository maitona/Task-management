import { describe, expect, it } from 'vitest';
import {
  computeSnapCenterToCursorTransform,
  getEventClientCoordinates,
} from './calendarDnd';

describe('calendar drag-and-drop cursor snapping', () => {
  it('extracts coordinates from MouseEvent-like and TouchEvent-like events', () => {
    expect(getEventClientCoordinates(null)).toBeNull();

    const mouseLike = { clientX: 140, clientY: 260 } as unknown as Event;
    expect(getEventClientCoordinates(mouseLike)).toEqual({ x: 140, y: 260 });

    const touchLike = {
      touches: [{ clientX: 95, clientY: 310 }],
    } as unknown as Event;
    expect(getEventClientCoordinates(touchLike)).toEqual({ x: 95, y: 310 });

    const changedTouchLike = {
      touches: [],
      changedTouches: [{ clientX: 210, clientY: 420 }],
    } as unknown as Event;
    expect(getEventClientCoordinates(changedTouchLike)).toEqual({ x: 210, y: 420 });
  });

  it('centers the larger floating overlay directly on the finger / cursor from drag start', () => {
    // Small calendar pill at (100, 200) of size 48x16; finger long-pressed at (124, 208)
    // Floating overlay card is 160x36 -> its left/top should place its center at (124, 208)
    const activeNodeRect = { left: 100, top: 200, width: 48, height: 16 };
    const overlayNodeRect = { left: 100, top: 200, width: 160, height: 36 };
    const activatorEvent = {
      touches: [{ clientX: 124, clientY: 208 }],
    } as unknown as Event;

    const initial = computeSnapCenterToCursorTransform({
      activatorEvent,
      activeNodeRect,
      overlayNodeRect,
      draggingNodeRect: activeNodeRect,
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1 },
    });

    // Final overlay center = (activeNodeRect.left + initial.x + 160/2, activeNodeRect.top + initial.y + 36/2)
    expect(activeNodeRect.left + initial.x + overlayNodeRect.width / 2).toBe(124);
    expect(activeNodeRect.top + initial.y + overlayNodeRect.height / 2).toBe(208);

    // After dragging by (+50, -30), center follows the finger to (174, 178)
    const moved = computeSnapCenterToCursorTransform({
      activatorEvent,
      activeNodeRect,
      overlayNodeRect,
      draggingNodeRect: activeNodeRect,
      transform: { x: 50, y: -30, scaleX: 1, scaleY: 1 },
    });
    expect(activeNodeRect.left + moved.x + overlayNodeRect.width / 2).toBe(174);
    expect(activeNodeRect.top + moved.y + overlayNodeRect.height / 2).toBe(178);
  });

  it('returns original transform safely when rects or event coordinates are unavailable', () => {
    const base = { x: 12, y: -8, scaleX: 1, scaleY: 1 };
    expect(
      computeSnapCenterToCursorTransform({
        activatorEvent: null,
        activeNodeRect: { left: 0, top: 0, width: 40, height: 20 },
        overlayNodeRect: { left: 0, top: 0, width: 120, height: 36 },
        draggingNodeRect: null,
        transform: base,
      }),
    ).toEqual(base);
  });
});
