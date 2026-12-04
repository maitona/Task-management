export interface Point2D {
  x: number;
  y: number;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TransformLike {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
}

/**
 * Extracts viewport client coordinates from a TouchEvent, MouseEvent, or PointerEvent.
 */
export function getEventClientCoordinates(event: Event | null): Point2D | null {
  if (!event) {
    return null;
  }

  // TouchEvent (mobile long-press drag)
  if ('touches' in event) {
    const touchEvent = event as TouchEvent;
    const touch = touchEvent.touches[0] ?? touchEvent.changedTouches?.[0];
    if (touch) {
      return { x: touch.clientX, y: touch.clientY };
    }
  }

  // MouseEvent / PointerEvent (desktop drag)
  if ('clientX' in event && 'clientY' in event) {
    const mouseEvent = event as MouseEvent;
    if (
      typeof mouseEvent.clientX === 'number' &&
      typeof mouseEvent.clientY === 'number'
    ) {
      return { x: mouseEvent.clientX, y: mouseEvent.clientY };
    }
  }

  return null;
}

/**
 * Adjusts a dnd-kit DragOverlay transform so that the center of the floating overlay
 * stays aligned with the pointer / finger coordinates from the exact moment dragging begins.
 */
export function computeSnapCenterToCursorTransform(args: {
  activatorEvent: Event | null;
  activeNodeRect: RectLike | null;
  overlayNodeRect: RectLike | null;
  draggingNodeRect: RectLike | null;
  transform: TransformLike;
}): TransformLike {
  const { activatorEvent, activeNodeRect, overlayNodeRect, draggingNodeRect, transform } =
    args;
  const cursor = getEventClientCoordinates(activatorEvent);
  const targetRect = overlayNodeRect ?? draggingNodeRect;

  if (!cursor || !activeNodeRect || !targetRect) {
    return transform;
  }

  const offsetX = cursor.x - activeNodeRect.left;
  const offsetY = cursor.y - activeNodeRect.top;

  return {
    ...transform,
    x: transform.x + offsetX - targetRect.width / 2,
    y: transform.y + offsetY - targetRect.height / 2,
  };
}
