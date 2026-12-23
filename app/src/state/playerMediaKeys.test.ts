// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';

/**
 * The phone's lock screen, notification and headset buttons (issue #15). An
 * Android WebView has no `navigator.mediaSession`, so nothing here may depend
 * on it: the presses arrive through the shell's native plugin instead.
 */

const engines = vi.hoisted(
  () =>
    [] as {
      audio: HTMLAudioElement;
      loads: { videoId: string; startSec: number }[];
      between: { sec: number; play: boolean } | null;
      onFatal: (videoId: string, message: string, permanent: boolean, atSec: number) => void;
    }[],
);

vi.mock('@/playback/youtube/engine', () => ({
  YouTubeEngine: class {
    loads: { videoId: string; startSec: number }[] = [];
    between: { sec: number; play: boolean } | null = null;
    onFatal = () => {};
    constructor(readonly audio: HTMLAudioElement) {
      engines.push(this);
    }
    async load(videoId: string, { startSec = 0, autoplay = true } = {}) {
      this.loads.push({ videoId, startSec });
      this.audio.currentTime = startSec;
      if (autoplay) await this.audio.play();
      return { videoId, title: videoId, author: 'A', durationSec: 200, thumbnails: [], format: 'opus', client: 'test', stream: {}, loudnessDb: null };
    }
    stop = async () => {};
    isExclusiveActive = () => false;
    isLoading = () => false;
    durationSec = () => 200;
    betweenStreams = () => this.between;
    promotePrefetched = () => {};
    currentTimeSec = () => this.between?.sec ?? this.audio.currentTime;
    isPaused = () => (this.between ? !this.between.play : this.audio.paused);
    playControl = async () => {
      if (this.between) this.between.play = true;
    };
    pauseControl = () => {
      if (this.between) this.between.play = false;
    };
    seekControl = (sec: number) => {
      if (this.between) this.between.sec = sec;
      else this.audio.currentTime = sec;
    };
  },
}));
vi.mock('@/playback/youtube/videoDeck', () => ({ followVideo: vi.fn() }));
vi.mock('@/playback/karaoke/session', () => ({ startKaraoke: () => () => {} }));

import { getAudio, getPlayhead, usePlayer } from './player';

const song = (videoId: string): Track => ({
  videoId,
  title: videoId,
  artists: [{ name: 'A', id: null }],
  album: null,
  durationSec: 200,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
});

/** The shell, as the injected native bridge presents it. */
const listeners: { plugin: string; event: string; callback: (data: unknown) => void }[] = [];
const updates: { title: string; playing: boolean; positionSec: number }[] = [];
const press = (action: string, seekSec = 0) => listeners.forEach((l) => l.callback({ action, seekSec }));
const front = () => engines.find((e) => e.audio === getAudio())!;

beforeAll(async () => {
  Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get: () => paused });
  let paused = true;
  HTMLMediaElement.prototype.play = async function play(this: HTMLMediaElement) {
    paused = false;
    this.dispatchEvent(new Event('play'));
    this.dispatchEvent(new Event('playing'));
  };
  HTMLMediaElement.prototype.pause = function pause(this: HTMLMediaElement) {
    paused = true;
    this.dispatchEvent(new Event('pause'));
  };
  Reflect.deleteProperty(Object.getPrototypeOf(navigator) as object, 'mediaSession');
  Object.assign(window, {
    dechordNative: true,
    Capacitor: {
      nativePromise: async (_plugin: string, method: string, options: never) => {
        if (method === 'update') updates.push(options);
      },
      addListener: (plugin: string, event: string, callback: (data: unknown) => void) => listeners.push({ plugin, event, callback }),
    },
  });
  usePlayer.getState().setAutoplay(false);
});

beforeEach(async () => {
  usePlayer.getState().playTracks([song('first000001'), song('second00002'), song('third000003')], 0, { title: 'T', type: 'search', id: null });
  await vi.waitFor(() => expect(usePlayer.getState()).toMatchObject({ status: 'playing', index: 0 }));
});

describe('the phone’s media buttons', () => {
  it('are connected although the WebView has no mediaSession, and only once', () => {
    expect('mediaSession' in navigator).toBe(false);
    expect(listeners.map(({ plugin, event }) => [plugin, event])).toEqual([['DechordMedia', 'mediaAction']]);
  });

  it('pause and play, each only when it changes something', () => {
    press('play');
    expect(usePlayer.getState().status).toBe('playing');
    press('pause');
    expect(usePlayer.getState().status).toBe('paused');
    expect(updates.at(-1)).toMatchObject({ playing: false });
    press('pause');
    expect(usePlayer.getState().status).toBe('paused');
    press('play');
    expect(usePlayer.getState().status).toBe('playing');
    expect(updates.at(-1)).toMatchObject({ playing: true });
  });

  it('skip through the queue, and the card follows', async () => {
    press('next');
    await vi.waitFor(() => expect(usePlayer.getState()).toMatchObject({ index: 1, status: 'playing' }));
    expect(updates.at(-1)).toMatchObject({ title: 'second00002' });
    press('previous');
    await vi.waitFor(() => expect(usePlayer.getState()).toMatchObject({ index: 0, status: 'playing' }));
  });

  it('seek', () => {
    press('seekto', 90);
    expect(getAudio()!.currentTime).toBe(90);
  });
});

describe('while a lost stream is being replaced', () => {
  it('the controls and the playhead go by where the track is, not by the empty element', () => {
    front().between = { sec: 50, play: true };
    getAudio()!.pause();
    expect(getPlayhead()).toEqual({ sec: 50, paused: false });
    usePlayer.getState().togglePlay();
    expect(front().between).toEqual({ sec: 50, play: false });
    expect(usePlayer.getState().status).toBe('paused');
    press('play');
    usePlayer.getState().seek(20);
    expect(front().between).toEqual({ sec: 20, play: true });
    front().between = null;
  });
});

describe('a track that gave out', () => {
  it('stays where it stopped, and play goes on from there', async () => {
    front().onFatal('first000001', 'YouTube stopped sending this track.', false, 63);
    getAudio()!.pause();
    expect(usePlayer.getState()).toMatchObject({ status: 'error', error: 'YouTube stopped sending this track.' });
    expect(getPlayhead()).toEqual({ sec: 63, paused: true });
    press('play');
    await vi.waitFor(() => expect(usePlayer.getState().status).toBe('playing'));
    expect(front().loads.at(-1)).toEqual({ videoId: 'first000001', startSec: 63 });
  });
});
