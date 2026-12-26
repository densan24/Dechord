// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';

/**
 * From one song to the next, and back to one already heard: what the listener
 * reported as songs that wouldn't play twice and music that stopped between
 * them. The engine is a stand-in that loads, fails or answers late on request;
 * the queue, the decks and the element's own events are the player's.
 */

const youtube = vi.hoisted(() => ({
  loads: [] as { videoId: string; startSec: number; autoplay: boolean }[],
  /** What loading a song runs into, if anything. */
  answer: (_videoId: string): Promise<void> | void => {},
}));

vi.mock('@/playback/youtube/engine', () => ({
  YouTubeEngine: class {
    private generation = 0;
    videoId: string | null = null;
    onFatal = () => {};
    constructor(readonly audio: HTMLAudioElement) {}
    async load(videoId: string, { startSec = 0, autoplay = true, prefetch = false } = {}) {
      const generation = ++this.generation;
      if (!prefetch) youtube.loads.push({ videoId, startSec, autoplay });
      this.audio.pause();
      await youtube.answer(videoId);
      if (generation !== this.generation) throw Object.assign(new Error('superseded'), { name: 'SupersededError' });
      this.videoId = videoId;
      this.audio.currentTime = startSec;
      if (autoplay) await this.audio.play();
      return { videoId, title: videoId, author: 'A', durationSec: 200, thumbnails: [], format: 'opus', client: 'test', stream: {}, loudnessDb: null };
    }
    stop = async () => {
      this.generation++;
      this.audio.pause();
    };
    isExclusiveActive = () => false;
    isLoading = () => false;
    durationSec = () => 200;
    betweenStreams = () => null;
    promotePrefetched = () => {};
    currentTimeSec = () => this.audio.currentTime;
    isPaused = () => this.audio.paused;
    seekControl = (sec: number) => void (this.audio.currentTime = sec);
  },
}));
vi.mock('@/playback/youtube/videoDeck', () => ({ followVideo: vi.fn() }));
vi.mock('@/playback/karaoke/session', () => ({ startKaraoke: () => () => {} }));
const station = vi.hoisted(() => ({ songs: [] as string[] }));
vi.mock('@/data/music/api', async (original) => ({
  ...(await original<object>()),
  fetchRadio: async () => ({ seedIsVideo: true, candidates: station.songs.map((id) => ({ track: song(id), isVideo: true })) }),
}));

import { getAudio, usePlayer } from './player';

function song(videoId: string): Track {
  return { videoId, title: videoId, artists: [{ name: videoId, id: null }], album: null, durationSec: 200, explicit: false, thumbnail: null, index: null, plays: null };
}

const player = () => usePlayer.getState();
const now = () => [player().nowPlaying?.videoId, player().status, player().index];
const loaded = () => youtube.loads.map((load) => load.videoId);
const settle = () => vi.advanceTimersByTimeAsync(0);
const SOURCE = { title: 'T', type: 'search' as const, id: null };

async function play(songs: string[], at = 0) {
  player().playTracks(songs.map(song), at, SOURCE);
  await settle();
}
/** The song plays to its end, as an element reports it: paused, then ended. */
async function finish() {
  const audio = getAudio()!;
  audio.currentTime = 200;
  audio.pause();
  audio.dispatchEvent(new Event('ended'));
  await settle();
}

const paused = new WeakMap<HTMLMediaElement, boolean>();
let connected = true;

beforeAll(() => {
  Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get(this: HTMLMediaElement) { return paused.get(this) ?? true; } });
  HTMLMediaElement.prototype.play = async function play(this: HTMLMediaElement) {
    paused.set(this, false);
    // An element that has ended starts over (HTML, "internal play steps").
    if (this.currentTime >= 200) this.currentTime = 0;
    this.dispatchEvent(new Event('play'));
    this.dispatchEvent(new Event('playing'));
  };
  HTMLMediaElement.prototype.pause = function pause(this: HTMLMediaElement) {
    if (this.paused) return;
    paused.set(this, true);
    this.dispatchEvent(new Event('pause'));
  };
  Object.assign(window, { dechordNative: true });
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  connected = true;
  vi.stubGlobal('fetch', async () => {
    if (!connected) throw new TypeError('Failed to fetch');
    return new Response(null, { status: 204 });
  });
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => connected });
  Object.assign(youtube, { loads: [], answer: () => {} });
  station.songs = [];
  player().setAutoplay(false);
  while (player().repeat !== 'off') player().cycleRepeat();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a song that was played before', () => {
  it('plays again from its start once it has finished', async () => {
    await play(['one']);
    await finish();
    expect(now()).toEqual(['one', 'paused', 0]);
    player().togglePlay();
    await settle();
    expect(now()).toEqual(['one', 'playing', 0]);
    expect(getAudio()!.currentTime).toBe(0);
  });

  it('plays from its start when it is picked again, finished, paused or still playing', async () => {
    for (const before of [finish, async () => player().togglePlay(), async () => void (getAudio()!.currentTime = 90)]) {
      await play(['one', 'two']);
      await before();
      await play(['one', 'two']);
      expect(now()).toEqual(['one', 'playing', 0]);
      expect(youtube.loads.at(-1)).toMatchObject({ videoId: 'one', startSec: 0 });
      expect(getAudio()!.currentTime).toBe(0);
    }
  });

  it('plays again after others, by going back or by picking it from the queue', async () => {
    await play(['one', 'two', 'three']);
    player().next();
    await settle();
    player().previous();
    await settle();
    expect(now()).toEqual(['one', 'playing', 0]);
    player().jumpTo(2);
    await settle();
    player().jumpTo(0);
    await settle();
    expect(now()).toEqual(['one', 'playing', 0]);
    expect(loaded()).toEqual(['one', 'two', 'one', 'three', 'one']);
  });

  it('plays again after it failed', async () => {
    youtube.answer = () => Promise.reject(new Error('no stream'));
    await play(['one']);
    expect(now()).toEqual(['one', 'error', 0]);
    youtube.answer = () => {};
    player().togglePlay();
    await settle();
    expect(now()).toEqual(['one', 'playing', 0]);
    expect(player().error).toBeNull();
  });
});

describe('from one song to the next', () => {
  it('goes through the queue to its end, and stays there ready to play', async () => {
    await play(['one', 'two', 'three']);
    for (const next of ['two', 'three']) {
      await finish();
      expect(now().slice(0, 2)).toEqual([next, 'playing']);
    }
    await finish();
    expect(now()).toEqual(['three', 'paused', 2]);
    expect(loaded()).toEqual(['one', 'two', 'three']);
  });

  it('goes round with Repeat All, and stays with Repeat One until Next is pressed', async () => {
    await play(['one', 'two'], 1);
    player().cycleRepeat();
    expect(player().repeat).toBe('all');
    await finish();
    expect(now()).toEqual(['one', 'playing', 0]);
    player().cycleRepeat();
    expect(player().repeat).toBe('one');
    for (let i = 0; i < 2; i++) {
      await finish();
      expect(now()).toEqual(['one', 'playing', 0]);
      expect(getAudio()!.currentTime).toBe(0);
    }
    player().next();
    await settle();
    expect(now()).toEqual(['two', 'playing', 1]);
  });

  it('goes on with AutoPlay past the end of the queue', async () => {
    station.songs = ['four', 'five'];
    player().setAutoplay(true);
    await play(['one']);
    await finish();
    await vi.waitFor(() => expect(now().slice(0, 2)).toEqual(['four', 'playing']));
  });

  it('plays only the last of several quick picks, however their answers come in', async () => {
    const answers = new Map<string, () => void>();
    youtube.answer = (videoId) => new Promise<void>((resolve) => answers.set(videoId, resolve));
    player().playTracks(['one', 'two', 'three', 'four'].map(song), 0, SOURCE);
    await settle();
    for (const at of [1, 2, 3]) {
      player().jumpTo(at);
      await settle();
    }
    for (const late of ['four', 'two', 'one', 'three']) {
      answers.get(late)?.();
      await settle();
    }
    expect(now()).toEqual(['four', 'playing', 3]);
    expect(player().error).toBeNull();
  });

  it('leaves out a song that can’t be played, but not one the listener picked', async () => {
    youtube.answer = (videoId) => (videoId === 'two' ? Promise.reject(new Error('blocked')) : undefined);
    await play(['one', 'two', 'three']);
    await finish();
    expect(now()).toEqual(['two', 'error', 1]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(now()).toEqual(['three', 'playing', 2]);
    player().jumpTo(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(now()).toEqual(['two', 'error', 1]);
  });

  it('shows paused when the prefetched next track refuses to play, so Play can start it', async () => {
    await play(['one', 'two']);
    await vi.advanceTimersByTimeAsync(2000);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementationOnce(() =>
      Promise.reject(Object.assign(new Error('autoplay refused'), { name: 'NotAllowedError' })),
    );
    const front = getAudio()!;
    front.currentTime = 200;
    front.pause();
    front.dispatchEvent(new Event('ended'));
    await settle();
    expect(now()).toEqual(['two', 'paused', 1]);
    player().togglePlay();
    await settle();
    expect(now()).toEqual(['two', 'playing', 1]);
  });

  it('asks AutoPlay for more when the last song of the queue can’t be played', async () => {
    youtube.answer = (videoId) => (videoId === 'two' ? Promise.reject(new Error('blocked')) : undefined);
    await play(['one', 'two']);
    station.songs = ['four'];
    player().setAutoplay(true);
    await finish();
    await vi.advanceTimersByTimeAsync(3000);
    await vi.waitFor(() => expect(now().slice(0, 2)).toEqual(['four', 'playing']));
  });
});

describe('when the connection is lost between two songs', () => {
  const lost = () => {
    connected = false;
    youtube.answer = () => (connected ? undefined : Promise.reject(new TypeError('Failed to fetch')));
  };

  it('waits for the next song instead of running through the queue, and plays it when the connection is back', async () => {
    await play(['one', 'two', 'three', 'four']);
    lost();
    await finish();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(now()).toEqual(['two', 'error', 1]);
    expect(player().error).toMatch(/connection/i);
    connected = true;
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(now()).toEqual(['two', 'playing', 1]);
  });

  it('notices by itself when a connection that never said it was lost works again', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    await play(['one', 'two', 'three']);
    lost();
    await finish();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(now()).toEqual(['two', 'error', 1]);
    connected = true;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(now()).toEqual(['two', 'playing', 1]);
  });

  it('gives up after a while, so music doesn’t start by itself much later', async () => {
    await play(['one', 'two']);
    lost();
    await finish();
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    connected = true;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(now()).toEqual(['two', 'error', 1]);
    player().togglePlay();
    await settle();
    expect(now()).toEqual(['two', 'playing', 1]);
  });

  it('leaves the choice to a listener who picks something else meanwhile', async () => {
    await play(['one', 'two', 'three']);
    lost();
    await finish();
    await vi.advanceTimersByTimeAsync(5000);
    connected = true;
    player().jumpTo(2);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(now()).toEqual(['three', 'playing', 2]);
  });
});

it('stops at once when YouTube turns the connection away, rather than asking for every song', async () => {
  await play(['one', 'two', 'three', 'four']);
  youtube.answer = () => Promise.reject(Object.assign(new Error('suspected bot'), { name: 'BotCheckError' }));
  await finish();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(now()).toEqual(['two', 'error', 1]);
  expect(loaded()).toEqual(['one', 'two']);
});

it('stops after ten songs in a row that can’t be played, also with Repeat All', async () => {
  const songs = Array.from({ length: 30 }, (_, i) => `song${i}`);
  await play(songs);
  player().cycleRepeat();
  youtube.answer = () => Promise.reject(new Error('blocked'));
  await finish();
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(loaded()).toHaveLength(11);
  expect(player().status).toBe('error');
});
