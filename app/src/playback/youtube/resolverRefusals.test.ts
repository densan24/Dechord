// @vitest-environment happy-dom
import type { Innertube } from 'youtubei.js/web';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
