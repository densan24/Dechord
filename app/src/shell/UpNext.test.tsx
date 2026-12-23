// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueueEntry } from '@/playback/queue/timeline';
import { usePlayer } from '@/state/player';
import { UpNext } from './UpNext';

/** UpNext reads desktop settings through react-query (the Bit-Perfect bypass). */
function withQuery(node: ReactNode) {
  return <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>;
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeEntries(count: number): QueueEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    entryId: `entry-${i}`,
    tier: 'context',
    source: { title: 'Test Playlist', type: 'playlist', id: 'pl-1' },
    track: {
      videoId: `vid-${i}`,
      title: `Track ${i}`,
      artists: [{ name: 'Artist', id: null }],
      album: null,
      thumbnail: null,
      durationSec: 180,
      explicit: false,
      index: null,
      plays: null,
    },
  }));
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  usePlayer.setState({ queue: makeEntries(20), index: 0 });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  usePlayer.setState({ queue: [], index: -1 });
  vi.restoreAllMocks();
});

describe('UpNext fullscreen pill scrollbar', () => {
  it('hides the native scrollbar in fullscreen and shows the vertical pill only when pointer moves near the scroll edge', () => {
    act(() => root.render(withQuery(<UpNext />)));

    const scroller = host.querySelector<HTMLDivElement>('[data-fs-queue-scroll]');
    const track = host.querySelector<HTMLDivElement>('[data-fs-scrollbar-track]');
    const thumb = host.querySelector<HTMLDivElement>('[data-fs-scrollbar-thumb]');
    expect(scroller).not.toBeNull();
    expect(track).not.toBeNull();
    expect(thumb).not.toBeNull();

    // Native scrollbar is hidden on fullscreen; only the custom pill thumb is used.
    expect(scroller!.className).toContain('[scrollbar-width:none]');
    expect(scroller!.className).not.toContain('[scrollbar-width:thin]');
    expect(thumb!.className).toContain('rounded-pill');

    // Simulate scrollable overflow and track height.
    Object.defineProperty(scroller!, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(scroller!, 'clientHeight', { configurable: true, value: 400 });
    Object.defineProperty(track!, 'clientHeight', { configurable: true, value: 360 });
    Object.defineProperty(thumb!, 'offsetHeight', { configurable: true, value: 144 });

    const wrapper = scroller!.parentElement!;
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 400,
      bottom: 400,
      width: 400,
      height: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(track!, 'getBoundingClientRect').mockReturnValue({
      left: 384,
      top: 4,
      right: 398,
      bottom: 364,
      width: 14,
      height: 360,
      x: 384,
      y: 4,
      toJSON: () => ({}),
    });

    // Trigger scroll sync so overflow becomes active.
    act(() => {
      scroller!.dispatchEvent(new Event('scroll'));
    });

    // Hidden initially before pointer moves near the right edge.
    expect(track!.getAttribute('data-visible')).toBeNull();
    expect(track!.className).toContain('opacity-0');

    // Pointer in the middle of the list stays hidden.
    act(() => {
      wrapper.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 200, clientY: 150, pointerType: 'mouse' }));
    });
    expect(track!.getAttribute('data-visible')).toBeNull();

    // Pointer near the right edge reveals the pill thumb.
    act(() => {
      wrapper.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 380, clientY: 150, pointerType: 'mouse' }));
    });
    expect(track!.getAttribute('data-visible')).toBe('true');
    expect(track!.className).toContain('opacity-100');
    expect(thumb!.style.height).toBe('144px');

    // Dragging the thumb scrolls the list and keeps the pill visible even away from the edge.
    act(() => {
      thumb!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientY: 100 }));
    });
    expect(track!.getAttribute('data-dragging')).toBe('true');
    act(() => {
      wrapper.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 100, clientY: 150, pointerType: 'mouse' }));
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 208 }));
    });
    // dy = 108, maxThumbTop = 360 - 144 = 216 -> 50% of maxScroll (600) = 300
    expect(scroller!.scrollTop).toBe(300);

    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
    });
    expect(track!.getAttribute('data-dragging')).toBeNull();
    expect(track!.getAttribute('data-visible')).toBeNull();
  });

  it('keeps the side panel scrollbar behavior untouched', () => {
    act(() => root.render(withQuery(<UpNext sidePanel />)));
    expect(host.querySelector('[data-fs-scrollbar-track]')).toBeNull();
  });
});

describe('UpNext on a touch screen', () => {
  const touchPointer = (type: string, target: EventTarget, init: Record<string, unknown>) =>
    act(() => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, ...init }));
    });
  const rowOf = (at: number) => host.querySelector<HTMLElement>(`[data-queue-at="${at}"]`)!;
  const titles = () => usePlayer.getState().queue.map((e) => e.track.title);

  beforeEach(() => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) => ({ matches: query === '(pointer: coarse)', addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList,
    );
    act(() => root.render(withQuery(<UpNext />)));
  });

  it('shows ⋯ and a handle instead of hover controls', () => {
    expect(rowOf(1).getAttribute('draggable')).toBe('false');
    expect(rowOf(1).querySelector('[data-queue-handle]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Remove Track 1"]')).toBeNull();
    expect(rowOf(1).querySelector('[aria-label="More options for Track 1"]')!.className).toContain('size-11');
  });

  it('removes a row swiped most of the way left, not a shorter swipe', () => {
    for (const at of [2, 3]) Object.defineProperty(rowOf(at), 'offsetWidth', { value: 400, configurable: true });
    const swipe = (at: number, dx: number) => {
      touchPointer('pointerdown', rowOf(at), { clientX: 300, clientY: 10 });
      touchPointer('pointermove', window, { clientX: 300 + dx / 2, clientY: 10 });
      touchPointer('pointermove', window, { clientX: 300 + dx, clientY: 10 });
      touchPointer('pointerup', window, { clientX: 300 + dx, clientY: 10 });
    };
    swipe(2, -120);
    expect(titles()).toContain('Track 2');
    swipe(3, -200);
    expect(titles()).not.toContain('Track 3');
  });

  it('moves a row dragged by its handle', () => {
    const scroller = host.querySelector<HTMLElement>('[data-queue-scroller]')!;
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 2000 } as DOMRect);
    for (const row of scroller.querySelectorAll<HTMLElement>('[data-queue-at]')) {
      const top = 100 + (Number(row.dataset.queueAt) - 1) * 55;
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 55 } as DOMRect);
    }
    touchPointer('pointerdown', rowOf(1).querySelector('[data-queue-handle]')!, { clientX: 390, clientY: 120 });
    touchPointer('pointermove', window, { clientX: 390, clientY: 100 + 3 * 55 + 20 }); // over the 4th upcoming row
    expect(rowOf(4).getAttribute('data-over')).toBe('below');
    expect(rowOf(1).hasAttribute('data-lifted')).toBe(true);
    touchPointer('pointerup', window, { clientX: 390, clientY: 100 + 3 * 55 + 20 });
    expect(titles().slice(1, 5)).toEqual(['Track 2', 'Track 3', 'Track 4', 'Track 1']);
    expect(host.querySelector('[data-lifted]')).toBeNull();
  });
});
