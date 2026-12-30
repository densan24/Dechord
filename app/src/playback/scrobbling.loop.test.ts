// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScrobbleSnapshot } from '@/desktop';

/**
 * What the page reports to the desktop's scrobble queue while a song plays:
 * Last.fm at half the song (or three minutes), Resonance at its own share,
 * ListenBrainz only when the song ends by itself. A pause stops the clock; a
 * resume says "now playing" again.
 */

const sent = vi.hoisted(() => ({ listen: [] as unknown[], nowPlaying: [] as unknown[] }));

const snapshot: ScrobbleSnapshot = {
  lastfm: { available: true, username: 'ada', connected: true, scrobble: true, nowPlaying: true, primaryArtistOnly: false, signingIn: false, error: null },
  listenbrainz: { connected: true, username: 'ada', enabled: true, primaryArtistOnly: false },
  resonance: { connected: true, server: 'https://r', username: 'ada', enabled: true, nowPlaying: true, primaryArtistOnly: false, thresholdPercent: 45 },
  rules: { minDurationSec: 30, delayPercent: 0.5, delaySeconds: 180 },
  pending: 0,
};

vi.mock('@/desktop', () => ({
  desktop: {
    scrobbling: {
      snapshot: () => Promise.resolve(snapshot),
      onListen: () => {},
      onChange: () => () => {},
      listen: (play: unknown) => sent.listen.push(play),
      nowPlaying: (track: unknown) => sent.nowPlaying.push(track),
    },
  },
}));

interface FakePlayer {
  nowPlaying: { videoId: string; title: string; artist: string; durationSec: number } | null;
  queue: { track: { album: { name: string } | null } }[];
  index: number;
  status: 'playing' | 'paused' | 'idle';
}

type PlayerListener = (state: FakePlayer, before: FakePlayer) => void;

interface FakePlayerModule {
  state: FakePlayer;
  end: Set<() => void>;
  handoff: Set<() => void>;
  subs: Set<PlayerListener>;
  audio: { duration: number; currentTime: number };
}

const player: FakePlayerModule = vi.hoisted(() => ({
  state: {
    nowPlaying: { videoId: 'v1', title: 'Song', artist: 'Artist', durationSec: 200 },
    queue: [{ track: { album: { name: 'Record' } } }],
    index: 0,
    status: 'playing',
  },
  end: new Set<() => void>(),
  handoff: new Set<() => void>(),
  subs: new Set<PlayerListener>(),
  audio: { duration: 200, currentTime: 0 },
}));

vi.mock('@/state/player', () => ({
  usePlayer: {
    getState: () => player.state,
    subscribe: (cb: PlayerListener) => {
      player.subs.add(cb);
      return () => player.subs.delete(cb);
    },
  },
  getAudio: () => player.audio,
  isRemote: () => false,
  onTrackEnded: (cb: () => void) => {
    player.end.add(cb);
    return () => player.end.delete(cb);
  },
  onAutoHandoff: (cb: () => void) => {
    player.handoff.add(cb);
    return () => player.handoff.delete(cb);
  },
}));

const { startScrobbling, useScrobbling } = await import('./scrobbling');

function setStatus(status: 'playing' | 'paused' | 'idle') {
  const before = { ...player.state };
  player.state.status = status;
  player.subs.forEach((cb) => cb(player.state, before));
}

/** 1 s per tick: the loop reads performance.now() against its last tick. */
/** Advances the fake clock one tick at a time; each tick is a second that sounded. */
function run(seconds: number) {
  vi.advanceTimersByTime(seconds * 1_000);
}

const services = () => sent.listen.map((play) => (play as { services: string[] }).services).flat();

let stop: () => void = () => {};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('performance', { now: () => Date.now() });
  sent.listen.length = 0;
  sent.nowPlaying.length = 0;
  player.state.nowPlaying = { videoId: 'v1', title: 'Song', artist: 'Artist', durationSec: 200 };
  player.state.status = 'playing';
  player.end.clear();
  player.handoff.clear();
  player.subs.clear();
  player.state.queue = [{ track: { album: { name: 'Record' } } }];
  player.state.index = 0;
  useScrobbling.setState({ snapshot });
  stop = startScrobbling();
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('scrobbling a play', () => {
  it('says now playing once at the start, and counts Resonance then Last.fm at their own points', () => {
    run(1);
    expect(sent.nowPlaying.length).toBe(1);
    expect(services()).toEqual([]);

    // Resonance's share of a 200 s song is 90 s; Last.fm's is half of it, 100 s.
    run(88);
    expect(services()).toEqual([]);
    run(1);
    expect(services()).toEqual(['resonance']);
    run(9);
    expect(services()).toEqual(['resonance']);
    run(1);
    expect(services()).toEqual(['resonance', 'lastfm']);
    run(150);
    expect(services()).toEqual(['resonance', 'lastfm']);
  });

  it('counts ListenBrainz only when the song ends by itself', () => {
    run(200);
    expect(services()).toEqual(['resonance', 'lastfm']);
    player.end.forEach((cb) => cb());
    expect(services()).toEqual(['resonance', 'lastfm', 'listenbrainz']);
    // A crossfade or blend into the next track counts the same way.
    sent.listen.length = 0;
    player.state.nowPlaying = { videoId: 'v2', title: 'Next', artist: 'Artist', durationSec: 200 };
    run(1);
    player.handoff.forEach((cb) => cb());
    // ListenBrainz counts any song that ended by itself; Resonance counts a song played to its end.
    expect(services()).toEqual(['listenbrainz', 'resonance']);
    expect(sent.listen.at(-1)).toMatchObject({ services: ['listenbrainz', 'resonance'], track: { title: 'Next' } });
  });

  it('stops the clock while paused and says now playing again on resume', () => {
    run(60);
    setStatus('paused');
    run(200);
    expect(services()).toEqual([]);
    expect(sent.nowPlaying.length).toBe(1);

    setStatus('playing');
    expect(sent.nowPlaying.length).toBe(2);
    // 60 s had sounded before the pause; Resonance's share is 30 s away.
    run(29);
    expect(services()).toEqual([]);
    run(1);
    expect(services()).toEqual(['resonance']);
  });

  it('starts a new play when the next song begins', () => {
    run(101);
    expect(services()).toEqual(['resonance', 'lastfm']);
    player.state.nowPlaying = { videoId: 'v2', title: 'Next', artist: 'Artist', durationSec: 200 };
    player.state.queue = [{ track: { album: { name: 'Record' } } }, { track: { album: { name: 'Record' } } }];
    player.state.index = 1;
    setStatus('playing');
    run(1);
    expect(services()).toEqual(['resonance', 'lastfm']);
    run(99);
    expect(services()).toEqual(['resonance', 'lastfm', 'resonance', 'lastfm']);
    expect(sent.listen.at(-1)).toMatchObject({ services: ['lastfm'], track: { title: 'Next', album: 'Record' } });
  });
});
