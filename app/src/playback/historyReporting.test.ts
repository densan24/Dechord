// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

type MockTrack = { videoId: string };
type MockState = {
  nowPlaying: {
    videoId: string;
    title: string;
    artist: string;
    artworkUrl: string | null;
    durationSec: number;
  } | null;
  queue: { track: MockTrack }[];
  index: number;
};

const mocks = vi.hoisted(() => {
  let state: MockState = { nowPlaying: null, queue: [], index: -1 };
  let subscriber: (() => void) | null = null;
  const recordPlay = vi.fn<(track: MockTrack) => void>();
  const warn = vi.fn();

  return {
    recordPlay,
    warn,
    playerStore: {
      getState: () => state,
      subscribe: (callback: () => void) => {
        subscriber = callback;
        return () => {
          if (subscriber === callback) subscriber = null;
        };
      },
    },
    setState(next: MockState) {
      state = next;
      subscriber?.();
    },
    reset() {
      state = { nowPlaying: null, queue: [], index: -1 };
      subscriber = null;
      recordPlay.mockReset();
      warn.mockReset();
    },
  };
});

vi.mock('@/state/player', () => ({ usePlayer: mocks.playerStore }));
vi.mock('@/data/music/local', () => ({ recordPlay: mocks.recordPlay }));
vi.mock('./trackLog', () => ({ trackLog: { w: mocks.warn } }));

import { useHistorySettings, startHistoryReporting } from './historyReporting';

const queuedTrack = {
  videoId: 'queue-track',
  title: 'Queue metadata title',
  artists: [{ name: 'Queue Artist', id: 'UC_QUEUE' }],
  album: { name: 'Queue Album', id: 'MPREb_QUEUE' },
  durationSec: 212,
  explicit: true,
  thumbnail: 'https://img.example/queue.jpg',
  index: 4,
  plays: '1M plays',
};

function snapshot(videoId: string, queue = [queuedTrack], index = 0): MockState {
  return {
    nowPlaying: {
      videoId,
      title: 'Front deck title',
      artist: 'Front deck artist',
      artworkUrl: 'https://img.example/front.jpg',
      durationSec: 180,
    },
    queue: queue.map((track) => ({ track })),
    index,
  };
}

describe('local play history reporting', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.reset();
    useHistorySettings.setState({ share: true });
  });

  it('uses the selected queue track when it matches the front deck', () => {
    mocks.setState(snapshot('queue-track'));
    const stop = startHistoryReporting();

    expect(mocks.recordPlay).toHaveBeenCalledOnce();
    expect(mocks.recordPlay).toHaveBeenCalledWith(queuedTrack);
    stop();
  });

  it('uses nowPlaying metadata when restored or mirrored playback has no matching queue entry', () => {
    mocks.setState(snapshot('restored-track', [], 0));
    const stop = startHistoryReporting();

    expect(mocks.recordPlay).toHaveBeenCalledWith({
      videoId: 'restored-track',
      title: 'Front deck title',
      artists: [{ name: 'Front deck artist', id: null }],
      album: null,
      durationSec: 180,
      explicit: false,
      thumbnail: 'https://img.example/front.jpg',
      index: null,
      plays: null,
    });
    stop();
  });

  it('does not mistake an upcoming queue item for the front deck', () => {
    mocks.setState(snapshot('front-track', [queuedTrack], 0));
    const stop = startHistoryReporting();

    expect(mocks.recordPlay).toHaveBeenCalledWith(expect.objectContaining({ videoId: 'front-track' }));
    expect(mocks.recordPlay).not.toHaveBeenCalledWith(queuedTrack);
    stop();
  });

  it('records each front-deck video once across repeated store updates and records the next track', () => {
    mocks.setState(snapshot('queue-track'));
    const stop = startHistoryReporting();

    mocks.setState(snapshot('queue-track'));
    mocks.setState(snapshot('next-track', [], -1));

    expect(mocks.recordPlay).toHaveBeenCalledTimes(2);
    expect(mocks.recordPlay.mock.calls.map(([track]) => track.videoId)).toEqual(['queue-track', 'next-track']);
    stop();
  });

  it('respects the local history setting', () => {
    useHistorySettings.setState({ share: false });
    mocks.setState(snapshot('queue-track'));
    const stop = startHistoryReporting();

    expect(mocks.recordPlay).not.toHaveBeenCalled();
    stop();
  });
});
