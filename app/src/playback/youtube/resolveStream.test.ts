import type { Innertube } from 'youtubei.js/web';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const renewInnertube = vi.fn();
const resolvePlayer = vi.fn();
vi.mock('./innertube', () => ({ renewInnertube: (yt: unknown) => renewInnertube(yt) }));
vi.mock('./resolver', () => ({
  BotCheckError: class extends Error {},
  CLIENT_ORDER: ['WEB', 'MWEB', 'VISIONOS', 'TV'],
  usesWebPo: (client: string) => client === 'WEB' || client === 'MWEB',
  resolvePlayer: (...args: unknown[]) => resolvePlayer(...args),
}));

import { BotCheckError } from './resolver';
import { resolveStream, visitorDraws } from './resolveStream';

/** A session whose visitor YouTube cuts off after a minute, or not. */
const visitor = (name: string, capped: boolean) => ({ name, capped }) as unknown as Innertube;
const nameOf = (yt: Innertube) => (yt as unknown as { name: string }).name;

beforeEach(() => {
  renewInnertube.mockReset();
  resolvePlayer.mockReset();
  resolvePlayer.mockImplementation(async (yt: { capped: boolean }, videoId: string, _skip: unknown, signed: boolean) => ({
    videoId,
    yt,
    signed,
    client: 'VISIONOS',
    capped: yt.capped,
  }));
});

const none = new Set<never>();

describe('resolveStream', () => {
  it('asks once for a visitor YouTube serves in full', async () => {
    const resolved = await resolveStream(visitor('a', false), 'song', none, false);
    expect(nameOf(resolved.yt)).toBe('a');
    expect(resolvePlayer).toHaveBeenCalledTimes(1);
    expect(renewInnertube).not.toHaveBeenCalled();
  });

  it('swaps a capped visitor for another before the track starts', async () => {
    renewInnertube.mockResolvedValueOnce(visitor('b', true)).mockResolvedValueOnce(visitor('c', false));
    const resolved = await resolveStream(visitor('a', true), 'song', none, false);
    expect(nameOf(resolved.yt)).toBe('c');
    expect(resolved.capped).toBe(false);
  });

  it('stops drawing after its share, and says the URLs are still capped', async () => {
    renewInnertube.mockImplementation(async () => visitor('x', true));
    const draws = visitorDraws();
    const resolved = await resolveStream(visitor('a', true), 'song', none, false, draws);
    expect(resolved.capped).toBe(true);
    expect(renewInnertube).toHaveBeenCalledTimes(3);
    // The same load asking again gets no more.
    await resolveStream(visitor('a', true), 'song', none, false, draws);
    expect(renewInnertube).toHaveBeenCalledTimes(3);
  });

  it('plays what it has when no new session can be made', async () => {
    renewInnertube.mockRejectedValue(new TypeError('Failed to fetch'));
    const resolved = await resolveStream(visitor('a', true), 'song', none, false);
    expect(nameOf(resolved.yt)).toBe('a');
    expect(resolved.capped).toBe(true);
  });

  it('moves to the uncapped TV client when every visitor drawn is capped', async () => {
    const capped = visitor('a', true);
    renewInnertube.mockResolvedValue(visitor('b', true));
    resolvePlayer.mockImplementation(async (yt: { capped: boolean }, videoId: string, skip: Set<string>, signed: boolean) =>
      skip.has('VISIONOS')
        ? { videoId, yt, signed, client: 'TV', capped: false }
        : { videoId, yt, signed, client: 'VISIONOS', capped: yt.capped },
    );
    const resolved = await resolveStream(capped, 'song', none, false);
    expect(resolved.client).toBe('TV');
    expect(resolved.capped).toBe(false);
    // The TV ask skipped the capped direct client and the WebPO clients.
    const last = resolvePlayer.mock.calls.at(-1)![2] as Set<string>;
    expect([...last].sort()).toEqual(['MWEB', 'VISIONOS', 'WEB']);
  });

  it('keeps the capped answer when TV has no stream either', async () => {
    renewInnertube.mockRejectedValue(new TypeError('Failed to fetch'));
    resolvePlayer.mockImplementation(async (yt: { capped: boolean }, videoId: string, skip: Set<string>, signed: boolean) => {
      if (skip.has('VISIONOS')) throw new Error('TV refused the track');
      return { videoId, yt, signed, client: 'VISIONOS', capped: yt.capped };
    });
    const resolved = await resolveStream(visitor('a', true), 'song', none, false);
    expect(resolved.client).toBe('VISIONOS');
    expect(resolved.capped).toBe(true);
  });

  it('never swaps to TV for a signed-in listener', async () => {
    const signed = visitor('me', true);
    const resolved = await resolveStream(signed, 'song', none, true);
    expect(resolved.client).toBe('VISIONOS');
    expect(resolvePlayer).toHaveBeenCalledTimes(1);
  });

  it('never changes who a signed-in listener is', async () => {
    const resolved = await resolveStream(visitor('me', true), 'song', none, true);
    expect(nameOf(resolved.yt)).toBe('me');
    expect(renewInnertube).not.toHaveBeenCalled();
  });

  it('keeps a capped answer when the next visitor is refused outright', async () => {
    renewInnertube.mockResolvedValue(visitor('b', false));
    resolvePlayer.mockImplementationOnce(async (yt: unknown) => ({ yt, client: 'VISIONOS', capped: true })).mockRejectedValueOnce(new BotCheckError());
    const resolved = await resolveStream(visitor('a', true), 'song', none, false);
    expect(nameOf(resolved.yt)).toBe('a');
  });
});

describe('a visitor YouTube takes for a bot', () => {
  it('is swapped for another', async () => {
    renewInnertube.mockResolvedValue(visitor('b', false));
    resolvePlayer.mockRejectedValueOnce(new BotCheckError());
    const resolved = await resolveStream(visitor('a', false), 'song', none, false);
    expect(nameOf(resolved.yt)).toBe('b');
  });

  it('is swapped once: after that it is the address, not the visitor', async () => {
    renewInnertube.mockResolvedValue(visitor('b', false));
    resolvePlayer.mockRejectedValue(new BotCheckError());
    await expect(resolveStream(visitor('a', false), 'song', none, false)).rejects.toBeInstanceOf(BotCheckError);
    expect(renewInnertube).toHaveBeenCalledTimes(1);
  });

  it('leaves a signed-in listener who they are', async () => {
    resolvePlayer.mockRejectedValue(new BotCheckError());
    await expect(resolveStream(visitor('me', false), 'song', none, true)).rejects.toBeInstanceOf(BotCheckError);
    expect(renewInnertube).not.toHaveBeenCalled();
  });
});
