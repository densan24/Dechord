// @vitest-environment happy-dom
import { create } from 'zustand';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';

const recordPlay = vi.hoisted(() => vi.fn());

vi.mock('@/data/music/local', () => ({ recordPlay }));

interface TestNowPlaying {
  videoId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  durationSec: number;
}

interface TestPlayerState {
  nowPlaying: TestNowPlaying | null;
  queue: { track: Track }[];
}

const player = create<TestPlayerState>(() => ({ nowPlaying: null, queue: [] }));
vi.mock('@/state/player', () => ({ usePlayer: player }));

const { startHistoryReporting, useHistorySettings } = await import('./historyReporting');

const queuedTrack: Track = {
  videoId: 'queued-video',
  title: 'Full queue title',
  artists: [{ name: 'Queue Artist', id: 'UC_QUEUE' }],
  album: { name: 'Queue Album', id: 'MPREb_QUEUE' },
  durationSec: 212,
  explicit: false,
  thumbnail: 'https://example.com/queue.jpg',
  index: 3,
  plays: '2M plays',
};

function nowPlaying(videoId: string): TestNowPlaying {
  return {
    videoId,
    title: 'Player title',
    artist: 'Player Artist',
    artworkUrl: 'https://example.com/player.jpg',
    durationSec: 190,
  };
}

describe('play history reporting', () => {
  let unsubscribe: (() => void) | null = null;

  beforeEach(() => {
    recordPlay.mockReset();
    player.setState({ nowPlaying: null, queue: [] });
    useHistorySettings.setState({ share: true });
  });

  afterEach(() => {
    unsubscribe?.();
    unsubscribe = null;
  });

  it('records the matching queue track using the current NowPlaying id', () => {
    player.setState({ nowPlaying: nowPlaying(queuedTrack.videoId), queue: [{ track: queuedTrack }] });
    unsubscribe = startHistoryReporting();

    expect(recordPlay).toHaveBeenCalledOnce();
    expect(recordPlay).toHaveBeenCalledWith(queuedTrack);
  });

  it('builds a fallback track from NowPlaying when the queue has no metadata', () => {
    const current = nowPlaying('fallback-video');
    player.setState({ nowPlaying: current, queue: [] });
    unsubscribe = startHistoryReporting();

    expect(recordPlay).toHaveBeenCalledOnce();
    expect(recordPlay).toHaveBeenCalledWith({
      videoId: 'fallback-video',
      title: 'Player title',
      artists: [{ name: 'Player Artist', id: null }],
      album: null,
      durationSec: 190,
      explicit: false,
      thumbnail: 'https://example.com/player.jpg',
      index: null,
      plays: null,
    });
  });
});
