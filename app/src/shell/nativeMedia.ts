/**
 * Phone media controls (lock screen, notification shade, quick-settings card,
 * headset buttons) for the Android shell.
 *
 * The WebView's own `navigator.mediaSession` never reaches Android's system UI, so
 * the APK runs a native MediaSession + foreground service (DechordMediaPlugin /
 * PlaybackService). This module pushes the player's state to it and routes its
 * button presses back. Everywhere else (browser, desktop) every function here is a
 * no-op.
 */
import { nativeCall, nativeListen } from '@/shell/native';

const PLUGIN = 'DechordMedia';

export interface NativeMediaState {
  videoId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  playing: boolean;
  positionSec: number;
  durationSec: number;
  rate: number;
}

export type NativeMediaAction = 'play' | 'pause' | 'next' | 'previous' | 'seekto';

let last: { key: string; playing: boolean; rate: number; positionSec: number; at: number } | null = null;
let permissionAsked = false;
let listening = false;

function send(method: string, options?: unknown) {
  // Fire and forget: the shell may be absent, and a failed call must not break playback.
  void nativeCall(PLUGIN, method, options)?.catch(() => undefined);
}

/** Tells the phone what is playing. Cheap to call often: repeats are dropped. */
export function reportNativeMedia(state: NativeMediaState | null) {
  if (!(window as { dechordNative?: boolean }).dechordNative) return;
  if (!state) {
    if (last) send('clear');
    last = null;
    return;
  }
  if (!permissionAsked) {
    permissionAsked = true;
    send('ensurePermission');
  }
  const now = Date.now();
  const key = `${state.videoId}|${state.title}|${state.artworkUrl ?? ''}`;
  // Rounded: Automix's sub-percent nudges aren't worth a notification update.
  const rate = Math.round(state.rate * 100) / 100;
  if (last && last.key === key && last.playing === state.playing && last.rate === rate) {
    // Same song, state and speed: only resend when the playhead jumped (a seek).
    const expected = last.positionSec + (last.playing ? ((now - last.at) / 1000) * rate : 0);
    if (Math.abs(state.positionSec - expected) < 1.5) return;
  }
  last = { key, playing: state.playing, rate, positionSec: state.positionSec, at: now };
  send('update', {
    title: state.title,
    artist: state.artist,
    artworkUrl: state.artworkUrl ?? undefined,
    playing: state.playing,
    positionSec: state.positionSec,
    durationSec: state.durationSec,
    rate,
  });
}

/** Routes the phone's play/pause/next/previous/seek presses to [handler]. Once. */
export function onNativeMediaAction(handler: (action: NativeMediaAction, seekSec: number) => void) {
  if (listening) return;
  listening = nativeListen<{ action: NativeMediaAction; seekSec?: number }>(PLUGIN, 'mediaAction', (event) =>
    handler(event.action, event.seekSec ?? 0),
  );
}

/** Test hook. */
export function resetNativeMediaForTests() {
  last = null;
  permissionAsked = false;
  listening = false;
}
