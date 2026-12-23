// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';
import { useKaraoke } from '@/playback/karaoke/store';
import { getAudio, setPartyHooks, setRemoteHooks, speedHold, syncPartyMixing, usePlayer } from './player';

const loads: string[] = [];
vi.mock('@/playback/youtube/engine', () => ({
  YouTubeEngine: class {
    constructor(readonly audio: HTMLAudioElement) {}
    async load(videoId: string) {
      loads.push(videoId);
      return { videoId, title: videoId, author: 'A', durationSec: 200, thumbnails: [], format: 'aac', client: 'test', stream: {}, loudnessDb: null };
    }
    stop = async () => {};
    isExclusiveActive = () => false;
    durationSec = () => 200;
    currentTimeSec = () => this.audio.currentTime;
    isPaused = () => this.audio.paused;
    isLoading = () => false;
    betweenStreams = () => null;
  },
}));
vi.mock('@/playback/youtube/videoDeck', () => ({ followVideo: vi.fn() }));
vi.mock('@/playback/karaoke/session', () => ({ startKaraoke: () => () => {} }));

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

const front = () => getAudio()!;
const speed = (value: number) => usePlayer.getState().setSpeed(value);

beforeAll(async () => {
  // The Android shell is its own bridge: no extension needed to play.
  (window as unknown as { dechordNative: boolean }).dechordNative = true;
  usePlayer.getState().setAutoplay(false); // no radio requests
  usePlayer.getState().playTracks([song('first000001'), song('second00002')], 0, { title: 'T', type: 'search', id: null });
  await vi.waitFor(() => expect(getAudio()).toBeTruthy());
  await vi.waitFor(() => expect(loads).toContain('first000001'));
});

afterAll(() => {
  setPartyHooks(null);
  useKaraoke.setState({ on: false });
});

describe('playback speed', () => {
  it('is applied to loads as well as to what is playing, clamped and kept', () => {
    speed(1.5);
    expect(front().playbackRate).toBe(1.5);
    expect(front().defaultPlaybackRate).toBe(1.5);
    speed(3);
    expect(usePlayer.getState().speed).toBe(2);
    speed(0.1);
    expect(front().playbackRate).toBe(0.5);
    speed(1.5);
    expect(JSON.parse(localStorage.getItem('dechord:player')!)).toMatchObject({ speed: 1.5 });
  });

  it('is held at 1× under Karaoke and in a party, then comes back', () => {
    speed(1.5);
    useKaraoke.setState({ on: true });
    expect(front().playbackRate).toBe(1);
    expect(usePlayer.getState().speed).toBe(1.5);
    useKaraoke.setState({ on: false });
    expect(front().playbackRate).toBe(1.5);

    setPartyHooks({ inParty: () => true } as unknown as Parameters<typeof setPartyHooks>[0]);
    syncPartyMixing();
    expect(front().playbackRate).toBe(1);
    setPartyHooks(null);
    syncPartyMixing();
    expect(front().playbackRate).toBe(1.5);
  });

  it('is held while a Connect phone plays the music', () => {
    speed(1.5);
    setRemoteHooks({ active: () => true } as unknown as Parameters<typeof setRemoteHooks>[0]);
    expect(speedHold()).toBe('Dechord Connect');
    setRemoteHooks(null);
    expect(speedHold()).toBeNull();
  });

  it('times the crossfade by the clock, not by the song’s seconds', async () => {
    usePlayer.getState().setCrossfade(6);
    speed(2);
    usePlayer.setState({ status: 'playing' });
    const audio = front();
    Object.defineProperty(audio, 'duration', { value: 200, configurable: true });
    const at = (sec: number) => {
      Object.defineProperty(audio, 'currentTime', { value: sec, configurable: true, writable: true });
      audio.dispatchEvent(new Event('timeupdate'));
    };
    at(187); // 13 s of song left, 6.5 s of clock
    expect(loads).not.toContain('second00002');
    at(189); // 5.5 s of clock
    await vi.waitFor(() => expect(loads).toContain('second00002'));
  });
});
