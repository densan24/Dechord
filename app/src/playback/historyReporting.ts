import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { usePlayer } from '@/state/player';
import { recordPlay } from '@/data/music/local';
import { trackLog } from './trackLog';

/**
 * Play history.
 *
 * Dechord wrote plays into the signed-in account's YouTube Music history with
 * three `videostats*` pings per track, signed through the extension. That needs
 * a YouTube Music session, which is the thing that doesn't exist here — so
 * Dechord keeps the history itself, on the device (data/music/local.ts), and
 * reports nothing to YouTube.
 *
 * The settings hook is kept because Settings → Playback and the Content page
 * read it; "Share listening activity" now means "remember what I play on this
 * device", which is the only thing it can honestly mean without an account.
 */

export const useHistorySettings = create<{ share: boolean; setShare: (on: boolean) => void }>()(
  persist((set) => ({ share: true, setShare: (share) => set({ share }) }), { name: 'dechord:history', version: 1 }),
);

/** Subscribes to the player and records each track once it is the front deck's. */
export function startHistoryReporting(): () => void {
  let lastVideoId: string | null = null;

  const record = () => {
    if (!useHistorySettings.getState().share) return;

    const state = usePlayer.getState();
    // nowPlaying is the authoritative front-deck snapshot. The queue is richer
    // metadata when it still contains the same video (including restored and
    // mirrored playback), but can briefly lag during queue/deck transitions.
    const nowPlaying = state.nowPlaying;
    const videoId = nowPlaying?.videoId;
    if (!nowPlaying || !videoId || videoId === lastVideoId) return;

    const selected = state.queue[state.index]?.track;
    const queued = selected?.videoId === videoId
      ? selected
      : state.queue.find((entry) => entry.track.videoId === videoId)?.track;

    const track = queued ?? {
      videoId,
      title: nowPlaying.title || 'Unknown track',
      artists: nowPlaying.artist ? [{ name: nowPlaying.artist, id: null }] : [],
      album: null,
      durationSec: Number.isFinite(nowPlaying.durationSec) ? nowPlaying.durationSec : null,
      explicit: false,
      thumbnail: nowPlaying.artworkUrl ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      index: null,
      plays: null,
    };

    // Set the guard only after we have a valid front-deck identity and before
    // writing; recordPlay is synchronous and may notify other store listeners.
    lastVideoId = videoId;
    try {
      recordPlay(track);
    } catch (error) {
      trackLog.w(`history: ${String(error)}`);
    }
  };

  const unsubscribe = usePlayer.subscribe(record);
  try {
    record();
  } catch (error) {
    trackLog.w(`history: ${String(error)}`);
  }
  return unsubscribe;
}
