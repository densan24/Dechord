// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlayer } from '@/state/player';
import { useKeepScreenOn } from './nativeDevice';
import { VolumeRow } from './VolumeRow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const calls: [string, unknown][] = [];
let volumeChanged: ((v: { volume: number; max: number }) => void) | null = null;
const win = window as unknown as { Capacitor?: unknown; dechordNative?: boolean };

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  calls.length = 0;
  win.Capacitor = {
    nativePromise: async (_plugin: string, method: string, options: unknown) => {
      calls.push([method, options]);
      return method === 'getVolume' ? { volume: 6, max: 15 } : {};
    },
    addListener: (_plugin: string, _event: string, cb: typeof volumeChanged) => (volumeChanged = cb),
  };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete win.Capacitor;
  delete win.dechordNative;
});

const slider = () => host.querySelector('input')!;
function drag(to: number) {
  const input = slider();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(to));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('VolumeRow', () => {
  it('moves the phone’s media volume in the app, and follows the volume keys', async () => {
    win.dechordNative = true;
    usePlayer.setState({ volume: 1, muted: false });
    await act(async () => root.render(<VolumeRow />));
    expect(slider().value).toBe('0.4');
    drag(0.8);
    expect(calls).toContainEqual(['setVolume', { level: 0.8 }]);
    expect(usePlayer.getState().volume).toBe(1);
    act(() => volumeChanged!({ volume: 3, max: 15 }));
    expect(slider().value).toBe('0.2');
  });

  it('moves the player’s own volume in a browser', async () => {
    usePlayer.setState({ volume: 0.5, muted: false });
    await act(async () => root.render(<VolumeRow />));
    expect(slider().value).toBe('0.5');
    drag(0.25);
    expect(usePlayer.getState().volume).toBe(0.25);
    expect(calls).toEqual([]);
  });
});

function Awake({ on }: { on: boolean }) {
  useKeepScreenOn(on);
  return null;
}

describe('useKeepScreenOn', () => {
  it('sets the app’s screen flag while active and clears it after', () => {
    win.dechordNative = true;
    act(() => root.render(<Awake on />));
    act(() => root.render(<Awake on={false} />));
    expect(calls).toEqual([
      ['keepScreenOn', { on: true }],
      ['keepScreenOn', { on: false }],
    ]);
  });

  it('takes a wake lock in a touch browser, and releases it', async () => {
    const release = vi.fn(async () => undefined);
    const request = vi.fn(async () => ({ release }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    const matchMedia = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    await act(async () => root.render(<Awake on />));
    expect(request).toHaveBeenCalledWith('screen');
    await act(async () => root.render(<Awake on={false} />));
    expect(release).toHaveBeenCalled();
    matchMedia.mockRestore();
    delete (navigator as { wakeLock?: unknown }).wakeLock;
  });
});
