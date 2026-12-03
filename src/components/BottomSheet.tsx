import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  SHEET_INTERACTIVE_SELECTOR,
  canStartSheetDragClose,
  computeBackdropOpacity,
  decideSheetDragAxis,
  shouldCloseSheetOnRelease,
  type SheetDragZone,
} from '../logic/sheetSwipe';

const CLOSE_ANIMATION_MS = 180;
const SNAP_BACK_ANIMATION_MS = 200;

interface BottomSheetProps {
  ariaLabel: string;
  onClose: () => void;
  zIndexClass?: string;
  maxHeightClass?: string;
  backdropToneClass?: string;
  panelClassName?: string;
  header?: ReactNode;
  footer?: ReactNode;
  bodyClassName?: string;
  children: ReactNode;
}

export function BottomSheet({
  ariaLabel,
  onClose,
  zIndexClass = 'z-40',
  maxHeightClass = 'max-h-[90dvh]',
  backdropToneClass = 'bg-teal-950/40 dark:bg-black/65',
  panelClassName = '',
  header,
  footer,
  bodyClassName = 'flex-1 overflow-y-auto px-5 py-4',
  children,
}: BottomSheetProps) {
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [transitionMode, setTransitionMode] = useState<'none' | 'snap' | 'close'>('none');
  const [sheetHeight, setSheetHeight] = useState(400);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const footerRef = useRef<HTMLDivElement | null>(null);
  const backdropPointerDownRef = useRef(false);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const gestureRef = useRef<{
    active: boolean;
    phase: 'undecided' | 'dragging';
    zone: SheetDragZone;
    startX: number;
    startY: number;
    dragStartY: number;
    dragStartTime: number;
    lastOffsetY: number;
  }>({
    active: false,
    phase: 'undecided',
    zone: 'body',
    startX: 0,
    startY: 0,
    dragStartY: 0,
    dragStartTime: 0,
    lastOffsetY: 0,
  });

  const triggerAnimatedClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;

    const currentHeight = panelRef.current?.offsetHeight || 420;
    setSheetHeight(currentHeight);
    setTransitionMode('close');
    setDragOffsetY(currentHeight + 48);

    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onCloseRef.current();
    }, CLOSE_ANIMATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  // Close topmost dialog on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || closingRef.current) return;
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (dialogs.length > 0 && dialogs[dialogs.length - 1] !== dialogRef.current) {
        return;
      }
      e.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Native touch swipe-down-to-close listeners (non-passive touchmove to prevent scroll jitter)
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const resetGesture = () => {
      gestureRef.current.active = false;
      gestureRef.current.phase = 'undecided';
      gestureRef.current.lastOffsetY = 0;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (closingRef.current || e.touches.length !== 1) {
        resetGesture();
        return;
      }

      const target = e.target instanceof Element ? e.target : null;
      if (target && target.closest(SHEET_INTERACTIVE_SELECTOR)) {
        resetGesture();
        return;
      }

      const inHeaderOrFooter =
        (target !== null && headerRef.current?.contains(target)) ||
        (target !== null && footerRef.current?.contains(target));

      const touch = e.touches[0];
      gestureRef.current = {
        active: true,
        phase: 'undecided',
        zone: inHeaderOrFooter ? 'header' : 'body',
        startX: touch.clientX,
        startY: touch.clientY,
        dragStartY: touch.clientY,
        dragStartTime: Date.now(),
        lastOffsetY: 0,
      };
    };

    const handleTouchMove = (e: TouchEvent) => {
      const gesture = gestureRef.current;
      if (!gesture.active || closingRef.current) return;

      if (e.touches.length !== 1) {
        if (gesture.phase === 'dragging') {
          setTransitionMode('snap');
          setDragOffsetY(0);
        }
        resetGesture();
        return;
      }

      const touch = e.touches[0];

      if (gesture.phase === 'undecided') {
        const dx = touch.clientX - gesture.startX;
        const dy = touch.clientY - gesture.startY;
        const axis = decideSheetDragAxis(dx, dy);
        if (axis === 'undecided') {
          return;
        }
        if (axis === 'cancel') {
          resetGesture();
          return;
        }

        const scrollTop = bodyRef.current?.scrollTop ?? 0;
        if (!canStartSheetDragClose(gesture.zone, scrollTop)) {
          resetGesture();
          return;
        }

        gesture.phase = 'dragging';
        gesture.dragStartY = touch.clientY;
        gesture.dragStartTime = Date.now();
        setSheetHeight(panel.offsetHeight || 400);
        setTransitionMode('none');
      }

      if (gesture.phase === 'dragging') {
        if (e.cancelable) {
          e.preventDefault();
        }
        const offsetY = Math.max(0, touch.clientY - gesture.dragStartY);
        gesture.lastOffsetY = offsetY;
        setDragOffsetY(offsetY);
      }
    };

    const finishGesture = (cancelled: boolean) => {
      const gesture = gestureRef.current;
      if (!gesture.active) return;

      const wasDragging = gesture.phase === 'dragging';
      const offsetY = gesture.lastOffsetY;
      const durationMs = Date.now() - gesture.dragStartTime;
      resetGesture();

      if (!wasDragging || closingRef.current) return;

      const height = panel.offsetHeight || 400;
      if (!cancelled && shouldCloseSheetOnRelease(offsetY, durationMs, height)) {
        triggerAnimatedClose();
      } else {
        setTransitionMode('snap');
        setDragOffsetY(0);
      }
    };

    const handleTouchEnd = () => finishGesture(false);
    const handleTouchCancel = () => finishGesture(true);

    panel.addEventListener('touchstart', handleTouchStart, { passive: true });
    panel.addEventListener('touchmove', handleTouchMove, { passive: false });
    panel.addEventListener('touchend', handleTouchEnd, { passive: true });
    panel.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      panel.removeEventListener('touchstart', handleTouchStart);
      panel.removeEventListener('touchmove', handleTouchMove);
      panel.removeEventListener('touchend', handleTouchEnd);
      panel.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [triggerAnimatedClose]);

  const backdropOpacity =
    transitionMode === 'close' ? 0 : computeBackdropOpacity(dragOffsetY, sheetHeight);

  const panelTransition =
    transitionMode === 'close'
      ? `transform ${CLOSE_ANIMATION_MS}ms cubic-bezier(0.32, 0.72, 0, 1)`
      : transitionMode === 'snap'
        ? `transform ${SNAP_BACK_ANIMATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
        : 'none';

  const backdropTransition =
    transitionMode === 'none'
      ? 'none'
      : `opacity ${transitionMode === 'close' ? CLOSE_ANIMATION_MS : SNAP_BACK_ANIMATION_MS}ms ease-out`;

  return (
    <div
      ref={dialogRef}
      className={`fixed inset-0 ${zIndexClass} flex items-end justify-center`}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
    >
      {/* Dimmed Backdrop (tap outside sheet to close) */}
      <div
        aria-hidden="true"
        onPointerDown={(e) => {
          e.stopPropagation();
          backdropPointerDownRef.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (backdropPointerDownRef.current && e.target === e.currentTarget) {
            backdropPointerDownRef.current = false;
            onClose();
          }
        }}
        className={`absolute inset-0 backdrop-blur-[2px] ${backdropToneClass}`}
        style={{
          opacity: backdropOpacity,
          transition: backdropTransition,
        }}
      />

      {/* Sheet Panel */}
      <div
        ref={panelRef}
        className={`relative z-10 flex ${maxHeightClass} w-full max-w-md flex-col rounded-t-3xl bg-white shadow-2xl will-change-transform dark:border-t dark:border-teal-100/10 dark:bg-[#162120] ${panelClassName}`}
        style={{
          transform:
            dragOffsetY === 0
              ? 'translate3d(0px, 0px, 0px)'
              : `translate3d(0px, ${dragOffsetY}px, 0px)`,
          transition: panelTransition,
        }}
      >
        {/* Drag Handle + Optional Header */}
        <div ref={headerRef} className="shrink-0">
          <div className="flex justify-center pt-2.5 pb-1">
            <span
              aria-hidden="true"
              className="h-1 w-10 rounded-full bg-[#c9d3d0] dark:bg-[#3a4d49]"
            />
          </div>
          {header}
        </div>

        {/* Scrollable / Main Body */}
        <div ref={bodyRef} className={bodyClassName}>
          {children}
        </div>

        {/* Optional Sticky Footer */}
        {footer && (
          <div ref={footerRef} className="shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
