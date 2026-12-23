import { useEffect } from 'react';
import { create } from 'zustand';
import { config } from '@/config';
import { nativeCall, nativeListen } from './native';

/**
 * The phone's own media volume and screen, through DechordMediaPlugin. Only in
 * the Android app; browsers and the desktop keep the player's volume, and use
 * the web's wake lock.
 */
const PLUGIN = 'DechordMedia';

interface Volume {
  volume: number;
  max: number;
}

const useDeviceVolume = create<{ level: number | null }>()(() => ({ level: null }));
let listening = false;

function take(v: Volume | null | undefined) {
  if (v && v.max > 0) useDeviceVolume.setState({ level: v.volume / v.max });
}

/** The phone's media volume, 0–1; null until it answers, or while [enabled] is false. */
export function useSystemVolume(enabled: boolean): number | null {
  const level = useDeviceVolume((s) => s.level);
  useEffect(() => {
    if (!enabled) return;
    // The volume keys change it too.
    listening ||= nativeListen<Volume>(PLUGIN, 'volumeChanged', take);
    void nativeCall<Volume>(PLUGIN, 'getVolume')?.then(take, () => undefined);
  }, [enabled]);
  return enabled ? level : null;
}

export function setSystemVolume(level: number): void {
  const clamped = Math.min(1, Math.max(0, level));
  useDeviceVolume.setState({ level: clamped });
  void nativeCall(PLUGIN, 'setVolume', { level: clamped })?.catch(() => undefined);
}

/**
 * Keeps the screen from sleeping while [active]: the app's window flag, or a
 * wake lock in a touch browser.
 */
export function useKeepScreenOn(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    if (config.native) {
      const keep = (on: boolean) => void nativeCall(PLUGIN, 'keepScreenOn', { on })?.catch(() => undefined);
      keep(true);
      return () => keep(false);
    }
    if (!('wakeLock' in navigator) || !window.matchMedia('(pointer: coarse)').matches) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    // The browser drops the lock while the page is hidden; take it back on return.
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(
        (held) => {
          if (done) void held.release();
          else lock = held;
        },
        () => undefined,
      );
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, [active]);
}
