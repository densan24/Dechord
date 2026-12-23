import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react';

export interface SwipeHandlers {
  left?: () => void;
  right?: () => void;
  up?: () => void;
  /** The finger's offset while a swipe is under way; (0, 0) once it's over. */
  move?: (dx: number, dy: number) => void;
  /** Commit only past this many px, with no flick shortcut (destructive swipes). */
  commitAt?: () => number;
}

/** Movement before a touch counts as a swipe rather than a tap. */
const SLOP = 10;
/** A swipe commits after this far, or sooner with a quick flick. */
const DISTANCE = 64;
const FLICK_PX_PER_MS = 0.45;

/**
 * Touch swipes on an element (BitChord's miniPlayerGestures): the first
 * movement past the slop picks the axis, the action fires on release, and a
 * swipe never doubles as a tap. A mouse is left alone. Give the element
 * `touch-action: none` (or `pan-y` when only swiping sideways) so the browser
 * doesn't claim the gesture first.
 */
export function useSwipe(handlers: SwipeHandlers) {
  const latest = useRef(handlers);
  latest.current = handlers;
  const stop = useRef<(() => void) | null>(null);
  const swiped = useRef(false);
  const unswipe = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      stop.current?.();
      if (unswipe.current) clearTimeout(unswipe.current);
    },
    [],
  );

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    stop.current?.();
    swiped.current = false;
    const id = e.pointerId;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const t0 = e.timeStamp;
    let axis: 'x' | 'y' | null = null;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      if (!axis) {
        if (Math.hypot(dx, dy) < SLOP) return;
        axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        const wanted = axis === 'x' ? latest.current.left || latest.current.right : dy < 0 && latest.current.up;
        if (!wanted) return remove();
        swiped.current = true;
      }
      latest.current.move?.(axis === 'x' ? dx : 0, axis === 'y' ? Math.min(0, dy) : 0);
    };
    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      remove();
      if (!axis) return;
      latest.current.move?.(0, 0);
      // The click a browser sends after the finger lifts is part of this swipe.
      unswipe.current = setTimeout(() => (swiped.current = false), 400);
      if (ev.type === 'pointercancel') return;
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      const distance = axis === 'x' ? Math.abs(dx) : -dy;
      const commitAt = latest.current.commitAt?.();
      if (commitAt !== undefined) {
        if (distance < Math.max(DISTANCE, commitAt)) return;
      } else if (distance < DISTANCE && (distance < SLOP * 2 || distance / Math.max(1, ev.timeStamp - t0) < FLICK_PX_PER_MS)) return;
      if (axis === 'y') latest.current.up?.();
      else if (dx < 0) latest.current.left?.();
      else latest.current.right?.();
    };
    const remove = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      stop.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    stop.current = remove;
  };

  const onClickCapture = (e: ReactMouseEvent) => {
    if (!swiped.current) return;
    swiped.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  return { onPointerDown, onClickCapture };
}
