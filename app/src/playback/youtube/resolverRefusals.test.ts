// @vitest-environment happy-dom
import type { Innertube } from 'youtubei.js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./botguard', () => ({ botguard: { mint: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('youtubei.js/web', () => ({
  Utils: { generateRandomString: () => 'x' },
  YT: {
    VideoInfo: class {
      playability_status: unknown;
      streaming_data: unknown;
      constructor([response]: [{ data: { playabilityStatus: unknown; streamingData?: unknown } }]) {
        this.playability_status = response.data.playabilityStatus;
        this.streaming_data = response.data.streamingData;
      }
    },
  },
}));

import { config } from '@/config';
import { BotCheckError, onSessionChanged, resolvePlayer, unplayableReason, UnplayableError } from './resolver';

// As YouTube words them, typographic apostrophe and all (the bot check: GitHub's runners, 2026-12-23).
const BOT = { status: 'LOGIN_REQUIRED', reason: 'Sign in to confirm you’re not a bot' };
const AGE = { status: 'LOGIN_REQUIRED', reason: 'Sign in to confirm your age' };
const OK = { status: 'OK' };
const STREAM = { adaptive_formats: [{ has_audio: true, has_video: false, url: 'https://x/videoplayback' }] };

/** A session that answers with [answers] in turn, the last one for good. */
function session(...answers: { status: string; reason?: string }[]) {
  const execute = vi.fn(async () => {
    const playabilityStatus = answers.length > 1 ? answers.shift()! : answers[0]!;
    return { data: { playabilityStatus, ...(playabilityStatus === OK && { streamingData: STREAM }) } };
  });
  return { yt: { actions: { execute }, session: { context: { client: {} }, player: {} } } as unknown as Innertube, execute };
}

beforeEach(() => {
  onSessionChanged();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('a connection YouTube takes for a bot', () => {
  it('is not called an age restriction', async () => {
    const failure = await resolvePlayer(session(BOT).yt, 'song').catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(BotCheckError);
    expect((failure as Error).message).toMatch(/network/);
    expect((failure as Error).message).not.toMatch(/age/);
  });

  it('is asked about again on the next tap, by every client', async () => {
    await resolvePlayer(session(BOT).yt, 'song').catch(() => undefined);
    expect(unplayableReason('song')).toBeNull();
    const later = session(OK);
    await expect(resolvePlayer(later.yt, 'song')).resolves.toMatchObject({ client: 'WEB' });
  });

  it('does not stop a client that gets through', async () => {
    await expect(resolvePlayer(session(BOT, OK).yt, 'song')).resolves.toMatchObject({ client: 'MWEB' });
  });
});

describe('an age gate', () => {
  it('is still a verdict on the song, remembered as one', async () => {
    const failure = await resolvePlayer(session(AGE).yt, 'song').catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(UnplayableError);
    expect((failure as UnplayableError).ageGated).toBe(true);
    const again = session(OK);
    await expect(resolvePlayer(again.yt, 'song')).rejects.toBeInstanceOf(UnplayableError);
    expect(again.execute).not.toHaveBeenCalled();
  });

  it('wins over a bot check from another client', async () => {
    await expect(resolvePlayer(session(BOT, AGE).yt, 'song')).rejects.toBeInstanceOf(UnplayableError);
  });
});

describe('the capped experiment', () => {
  const CAPPED = 'https://rr1.googlevideo.com/videoplayback?fexp=51331020%2C52227522';

  /** A player response whose adaptive formats are [formats]. */
  function streams(...formats: { has_audio: boolean; has_video: boolean; url: string }[]) {
    const execute = vi.fn(async () => ({
      data: {
        playabilityStatus: OK,
        streamingData: { adaptive_formats: formats },
      },
    }));
    return {
      yt: { actions: { execute }, session: { context: { client: {} }, player: {} } } as unknown as Innertube,
      execute,
    };
  }
  const audio = (url: string) => ({ has_audio: true, has_video: false, url });
  const video = (url: string) => ({ has_audio: false, has_video: true, url });

  beforeEach(() => {
    (config as unknown as { desktop: boolean }).desktop = true;
  });

  afterEach(() => {
    (config as unknown as { desktop: boolean }).desktop = false;
  });

  it('sees a cap on a video rendition, not only on audio-only ones', async () => {
    const answer = streams(video(CAPPED), audio('https://x/videoplayback'));
    const resolved = await resolvePlayer(answer.yt, 'song');
    expect(resolved.client).toBe('VISIONOS');
    expect(resolved.capped).toBe(true);
  });

  it('marks a capped response from the TV client too', async () => {
    const answer = streams(audio(CAPPED));
    const resolved = await resolvePlayer(answer.yt, 'song', new Set(['VISIONOS', 'WEB', 'MWEB']));
    expect(resolved.client).toBe('TV');
    expect(resolved.capped).toBe(true);
  });

  it('leaves a clean response alone', async () => {
    const resolved = await resolvePlayer(streams(audio('https://x/videoplayback?fexp=51331020')).yt, 'song');
    expect(resolved.capped).toBe(false);
  });
});
