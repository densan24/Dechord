// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';
import { ReorderHandle } from './PlaylistReorder';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('ReorderHandle', () => {
  it('reorders with the arrow keys on the drag handle', () => {
    const onNudge = vi.fn();
    act(() => {
      root.render(
        <ReorderHandle title="Song B" index={1} length={3} onGrab={vi.fn()} onNudge={onNudge} />,
      );
    });
    const handle = host.querySelector<HTMLButtonElement>('button[aria-label="Reorder Song B"]')!;
    expect(handle).not.toBeNull();
    act(() => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })));
    expect(onNudge).toHaveBeenLastCalledWith(1, -1);
    act(() => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    expect(onNudge).toHaveBeenLastCalledWith(1, 1);
  });

  it('offers explicit up and down buttons for touch screens', () => {
    const onNudge = vi.fn();
    act(() => {
      root.render(<ReorderHandle title="Song B" index={1} length={3} onGrab={vi.fn()} onNudge={onNudge} />);
    });
    const up = host.querySelector<HTMLButtonElement>('button[aria-label="Move Song B up"]')!;
    const down = host.querySelector<HTMLButtonElement>('button[aria-label="Move Song B down"]')!;
    act(() => up.click());
    expect(onNudge).toHaveBeenLastCalledWith(1, -1);
    act(() => down.click());
    expect(onNudge).toHaveBeenLastCalledWith(1, 1);
    // The ends of the list disable the move that would leave it.
    act(() => root.render(<ReorderHandle title="Song A" index={0} length={3} onGrab={vi.fn()} onNudge={onNudge} />));
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Move Song A up"]')!.disabled).toBe(true);
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Move Song A down"]')!.disabled).toBe(false);
  });

  it('hands the drag to the pointer handler', () => {
    const onGrab = vi.fn();
    act(() => {
      root.render(<ReorderHandle title="Song B" index={1} length={3} onGrab={onGrab} onNudge={vi.fn()} />);
    });
    const handle = host.querySelector<HTMLButtonElement>('button[aria-label="Reorder Song B"]')!;
    const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
    act(() => handle.dispatchEvent(event));
    expect(onGrab).toHaveBeenCalledWith(expect.anything(), 1);
  });
});

const _trackType: Track | null = null;
void _trackType;
