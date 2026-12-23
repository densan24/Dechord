// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lyricsGet } from './http';

// No browser extension here, as in the Android app.
const win = window as unknown as { Capacitor?: unknown };
type Request = { url: string; method: string; headers: Record<string, string> };
const request = vi.fn(async (_options: Request) => ({ status: 200, data: 'body' as unknown }));

beforeEach(() => {
  win.Capacitor = {
    nativePromise: (plugin: string, method: string, options: Request) =>
      plugin === 'CapacitorHttp' && method === 'request' ? request(options) : Promise.reject(new Error('unexpected')),
  };
});

afterEach(() => {
  delete win.Capacitor;
  request.mockClear();
  vi.restoreAllMocks();
});

describe('lyricsGet without the extension', () => {
  it('asks the extension’s hosts natively in the app, with Apple’s own Origin', async () => {
    request.mockResolvedValueOnce({ status: 200, data: { results: [1] } });
    const body = await lyricsGet('https://amp-api.music.apple.com/v1/catalog/us/search?term=a+b', {
      route: 'extension',
      headers: { Authorization: 'Bearer t' },
    });
    expect(body).toBe('{"results":[1]}');
    const sent = request.mock.calls[0]![0];
    expect(sent.url).toBe('https://amp-api.music.apple.com/v1/catalog/us/search?term=a+b');
    expect(sent.headers).toMatchObject({ Origin: 'https://music.apple.com', Authorization: 'Bearer t' });
    expect(sent.headers['User-Agent']).toBe(navigator.userAgent);
  });

  it('falls back to it when the browser refuses a direct request (CORS)', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await lyricsGet('https://lyrics-api.boidu.dev/getLyrics?s=x')).toBe('body');
    expect(request.mock.calls[0]![0].headers).not.toHaveProperty('Origin');
  });

  it('retries every lyric host the page asks directly', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    for (const origin of ['lrc.red', 'lrclib.net', 'lyrics-api.binimum.org', 'lyricsplus.prjktla.my.id', 'lyricsplus.binimum.org', 'unison.boidu.dev']) {
      expect(await lyricsGet(`https://${origin}/x`)).toBe('body');
    }
  });

  it('never asks any other host, and treats errors as a miss', async () => {
    expect(await lyricsGet('https://example.com/secret', { route: 'extension' })).toBeNull();
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce({ status: 403, data: 'denied' });
    expect(await lyricsGet('https://genius.com/x', { route: 'extension' })).toBeNull();
    request.mockRejectedValueOnce(new Error('offline'));
    expect(await lyricsGet('https://genius.com/x', { route: 'extension' })).toBeNull();
  });

  it('is a plain miss in a browser', async () => {
    delete win.Capacitor;
    expect(await lyricsGet('https://lyrics.kugou.com/search', { route: 'extension' })).toBeNull();
  });
});
