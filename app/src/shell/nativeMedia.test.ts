// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportNativeMedia, resetNativeMediaForTests, type NativeMediaState } from './nativeMedia';

const updates: Array<{ positionSec: number; rate: number }> = [];
const win = window as unknown as { dechordNative?: boolean; Capacitor?: unknown };

const state: NativeMediaState = {
  videoId: 'v',
  title: 't',
  artist: 'a',
  artworkUrl: null,
  playing: true,
  positionSec: 0,
  durationSec: 300,
  rate: 2,
};

beforeEach(() => {
  vi.useFakeTimers();
  win.dechordNative = true;
  win.Capacitor = {
    nativePromise: async (_plugin: string, method: string, options: { positionSec: number; rate: number }) => {
      if (method === 'update') updates.push(options);
    },
  };
  resetNativeMediaForTests();
  updates.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  delete win.dechordNative;
  delete win.Capacitor;
});

describe('the lock screen at another speed', () => {
  it('sends the speed, and expects the playhead to move at it', () => {
    reportNativeMedia(state);
    vi.advanceTimersByTime(10_000);
    reportNativeMedia({ ...state, positionSec: 20, rate: 2.001 }); // on course (a tiny Automix nudge)
    expect(updates).toHaveLength(1);
    expect(updates[0]!.rate).toBe(2);
    reportNativeMedia({ ...state, positionSec: 20, rate: 1 });
    expect(updates).toHaveLength(2);
  });
});
