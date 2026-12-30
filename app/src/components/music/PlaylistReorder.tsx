import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

interface ReorderDrag {
  from: number;
  over: number;
}

/**
 * Drag-to-reorder for a playlist on this device.
 *
 * Pointer events, so a touch screen and a mouse both work (HTML5 drag never
 * fires for a finger). The row under the pointer takes the drop; the handle
 * also answers ArrowUp/ArrowDown for keyboards and screen readers.
 */
export function usePlaylistReorder(onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<ReorderDrag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const latest = useRef(onMove);
  latest.current = onMove;
  useEffect(() => () => stop.current?.(), []);

  const grab = (event: ReactPointerEvent<HTMLElement>, from: number) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    stop.current?.();
    const id = event.pointerId;
    const scroller = event.currentTarget.closest<HTMLElement>('[data-playlist-scroller]');
    const rows = [...(scroller ?? document).querySelectorAll<HTMLElement>('[data-playlist-at]')];
    let over = from;

    const onPointerMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const hit = rows.find((row) => {
        const rect = row.getBoundingClientRect();
        return ev.clientY >= rect.top && ev.clientY <= rect.bottom;
      });
      if (!hit) return;
      const next = Number(hit.dataset.playlistAt);
      if (next !== over) {
        over = next;
        setDrag({ from, over });
      }
    };
    const end = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      stop.current = null;
      setDrag(null);
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const to = over;
      end();
      if (to !== from) latest.current(from, to);
    };
    const onPointerCancel = (ev: PointerEvent) => {
      if (ev.pointerId === id) end();
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    stop.current = end;
    setDrag({ from, over: from });
  };

  return { drag, grab };
}

/** The handle a row shows in reorder mode: a touch handle plus keyboard nudges. */
export function ReorderHandle({
  title,
  index,
  length,
  onGrab,
  onNudge,
}: {
  title: string;
  index: number;
  length: number;
  onGrab: (e: ReactPointerEvent<HTMLElement>, index: number) => void;
  onNudge: (index: number, delta: number) => void;
}) {
  return (
    <span className="flex shrink-0 items-center" data-playlist-handle>
      <button
        type="button"
        aria-label={`Reorder ${title}`}
        aria-roledescription="draggable"
        aria-describedby={undefined}
        title={`Drag to move ${title}, or use the arrow keys`}
        className="grid size-9 touch-none place-items-center rounded-full text-tertiary hover:text-primary active:scale-90 pointer-coarse:size-11"
        onPointerDown={(e) => onGrab(e, index)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onNudge(index, -1);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onNudge(index, 1);
          }
        }}
      >
        <GripVertical size={18} />
      </button>
      <button
        type="button"
        aria-label={`Move ${title} up`}
        className="hidden size-9 place-items-center rounded-full text-tertiary hover:text-primary active:scale-90 disabled:opacity-35 pointer-coarse:grid pointer-coarse:size-11"
        disabled={index === 0}
        onClick={() => onNudge(index, -1)}
      >
        <ArrowUp size={16} />
      </button>
      <button
        type="button"
        aria-label={`Move ${title} down`}
        className="hidden size-9 place-items-center rounded-full text-tertiary hover:text-primary active:scale-90 disabled:opacity-35 pointer-coarse:grid pointer-coarse:size-11"
        disabled={index === length - 1}
        onClick={() => onNudge(index, 1)}
      >
        <ArrowDown size={16} />
      </button>
    </span>
  );
}
