// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { line } from './model';
import type { Parsed } from './parse';
import { forgetLyrics, lookupLyrics, type LyricsTrack } from './repository';
import { useLyricsSettings } from './settings';
import type { LyricsSourceId } from './sources';

/**
 * Which provider's lyrics a song gets when some have none, fail or are slow.
 * The providers are stand-ins that answer as told; asking them is the
 * repository's own.
 */

type Answer = Parsed | null | 'fails';
const answers = vi.hoisted(() => ({ of: {} as Record<string, [answer: unknown, afterMs: number]>, asked: [] as string[] }));

vi.mock('./providers', () => {
  const provider = (id: string) => async () => {
    answers.asked.push(id);
    const [answer, afterMs] = answers.of[id] ?? [null, 0];
    if (afterMs) await new Promise((resolve) => setTimeout(resolve, afterMs));
    if (answer === 'fails') throw new Error(`${id} is down`);
    return answer;
  };
  return {
    biniIdentify: async () => null,
    lrcRed: provider('lrc-red'),
    bini: provider('bini'),
    betterLyrics: provider('better-lyrics'),
    betterLyricsPortato: provider('better-lyrics-portato'),
    lyricsPlus: provider('lyrics-plus'),
    unison: provider('unison'),
    youtubeCaptions: provider('youtube-captions'),
    youtubeMusicLyrics: provider('youtube-music'),
    kugou: provider('kugou'),
    lrclib: provider('lrclib'),
    genius: provider('genius'),
  };
});

const word = (): Parsed => ({ lines: [line(1000, 'word', { words: [{ startMs: 1000, endMs: 1500, text: 'word', syllables: [] }] })], ttml: null, lrc: null });
const timed = (): Parsed => ({ lines: [line(1000, 'a line')], ttml: null, lrc: null });
const plain = (): Parsed => ({ lines: [line(0, 'a line')], ttml: null, lrc: null });

const ALL: LyricsSourceId[] = ['lrc-red', 'bini', 'better-lyrics', 'better-lyrics-portato', 'lyrics-plus', 'unison', 'youtube-captions', 'youtube-music', 'kugou', 'lrclib', 'genius'];
const track: LyricsTrack = { videoId: 'abcdefghijk', title: 'Song', artist: 'Artist', durationMs: 180_000, album: null };
const given = (of: Partial<Record<LyricsSourceId, Answer | [Answer, number]>>) => {
  answers.of = Object.fromEntries(Object.entries(of).map(([id, a]) => [id, Array.isArray(a) ? a : [a, 0]]));
};
async function lyrics(ms = 0) {
  const found = lookupLyrics(track);
  await vi.advanceTimersByTimeAsync(ms);
  return found;
}

beforeEach(() => {
  vi.useFakeTimers();
  forgetLyrics();
  answers.asked = [];
  answers.of = {};
  useLyricsSettings.setState({ order: ALL, disabled: [], preferSyllables: false });
});
afterEach(() => vi.useRealTimers());

describe('the providers, one after another', () => {
  it('goes down the list past those that have nothing or are down', async () => {
    given({ 'lrc-red': 'fails', 'better-lyrics': 'fails', kugou: 'fails', lrclib: timed() });
    expect(await lyrics()).toMatchObject({ source: 'lrclib', synced: true, wordSynced: false });
  });

  it('takes the higher one even when a lower one answers first', async () => {
    given({ 'better-lyrics': [word(), 3000], lrclib: timed() });
    expect((await lyrics(3000))?.source).toBe('better-lyrics');
  });

  it('prefers timed lyrics below to plain ones above, and keeps the plain ones for want of any', async () => {
    given({ unison: plain(), lrclib: timed() });
    expect(await lyrics()).toMatchObject({ source: 'lrclib', synced: true });
    forgetLyrics();
    given({ unison: plain() });
    expect(await lyrics()).toMatchObject({ source: 'unison', synced: false, wordSynced: false });
  });

  it('asks Genius only when nobody above had anything', async () => {
    given({ lrclib: timed(), genius: plain() });
    await lyrics();
    expect(answers.asked).not.toContain('genius');
    forgetLyrics();
    given({ genius: plain() });
    expect(await lyrics()).toMatchObject({ source: 'genius', synced: false });
  });

  it('doesn’t ask one that is switched off', async () => {
    useLyricsSettings.setState({ disabled: ['lrc-red'] });
    given({ 'lrc-red': word(), lrclib: timed() });
    expect((await lyrics())?.source).toBe('lrclib');
    expect(answers.asked).not.toContain('lrc-red');
  });

  it('never makes word timings out of lines', async () => {
    given({ lrclib: timed() });
    const found = await lyrics();
    expect(found?.wordSynced).toBe(false);
    expect(found?.lines.every((l) => l.words.length === 0)).toBe(true);
  });
});

describe('a song nobody had lyrics for', () => {
  it('is not asked about over and over, but is asked again after a while', async () => {
    expect(await lyrics()).toBeNull();
    const once = answers.asked.length;
    expect(await lyrics()).toBeNull();
    expect(answers.asked).toHaveLength(once);
    given({ lrclib: timed() });
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect((await lyrics())?.source).toBe('lrclib');
  });

  it('is asked again at once when the connection is back, and lyrics once found stay', async () => {
    expect(await lyrics()).toBeNull();
    given({ lrclib: timed() });
    window.dispatchEvent(new Event('online'));
    expect((await lyrics())?.source).toBe('lrclib');
    const asked = answers.asked.length;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect((await lyrics())?.source).toBe('lrclib');
    expect(answers.asked).toHaveLength(asked);
  });
});
