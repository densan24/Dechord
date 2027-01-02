// @vitest-environment happy-dom
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyHeaderRules,
  installNativeSpotifyHost,
  isNativeSpotifyUrl,
  nativeSpotifyReady,
  ruleMatchesUrl,
} from './nativeHost';

/** The slice of the installed `browser` shim these tests drive. */
interface Shim {
  storage: {
    local: {
      get: (keys?: string | string[] | Record<string, unknown> | null) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
  cookies: { get: (details: { name?: string }) => Promise<{ name: string; value: string } | null> };
  declarativeNetRequest: {
    updateSessionRules: (options: { removeRuleIds?: number[]; addRules?: unknown[] }) => Promise<void>;
  };
}
const shim = () => (globalThis as { browser?: Shim }).browser!;

const sessionCookie = vi.fn(async (): Promise<{ cookie: string | null }> => ({ cookie: 'sp-dc-value' }));
const request = vi.fn(async (): Promise<{ status: number; body: string }> => ({ status: 200, body: '{"ok":true}' }));
const openSignIn = vi.fn(async (): Promise<{ signedIn: boolean }> => ({ signedIn: true }));

const originalFetch = vi.fn(async () => new Response('from the page fetch'));

beforeAll(() => {
  Object.assign(window, {
    Capacitor: { Plugins: { DechordSpotify: { sessionCookie, request, openSignIn } } },
  });
  window.fetch = originalFetch as unknown as typeof window.fetch;
  installNativeSpotifyHost();
});

afterAll(() => {
  Reflect.deleteProperty(window, 'Capacitor');
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  sessionCookie.mockResolvedValue({ cookie: 'sp-dc-value' });
  request.mockResolvedValue({ status: 200, body: '{"ok":true}' });
});

describe('isNativeSpotifyUrl', () => {
  it('routes the hosts a WebView fetch cannot shape', () => {
    expect(isNativeSpotifyUrl('https://open.spotify.com/api/token?reason=init')).toBe(true);
    expect(isNativeSpotifyUrl('https://api-partner.spotify.com/pathfinder/v2/query')).toBe(true);
    expect(isNativeSpotifyUrl('https://clienttoken.spotify.com/v1/clienttoken')).toBe(true);
  });

  it('leaves the CDN and lookalikes to the page fetch', () => {
    expect(isNativeSpotifyUrl('https://open.spotifycdn.com/cdn/build/web-player/x.js')).toBe(false);
    expect(isNativeSpotifyUrl('https://open.spotify.com.evil.example/api/token')).toBe(false);
    expect(isNativeSpotifyUrl('https://evilopen.spotify.com/api/token')).toBe(false);
    expect(isNativeSpotifyUrl('http://open.spotify.com/api/token')).toBe(false);
    expect(isNativeSpotifyUrl('not a url')).toBe(false);
  });
});

describe('declarativeNetRequest rules, as stored and applied', () => {
  it('matches domain-anchored filters by host and path', () => {
    expect(ruleMatchesUrl('||open.spotify.com/', 'https://open.spotify.com/api/token')).toBe(true);
    expect(ruleMatchesUrl('||open.spotify.com/api/token', 'https://open.spotify.com/api/token?reason=init')).toBe(true);
    expect(ruleMatchesUrl('||open.spotify.com/api/token', 'https://open.spotify.com/api/refresh')).toBe(false);
    expect(ruleMatchesUrl('||open.spotify.com/', 'https://api-partner.spotify.com/pathfinder/v2/query')).toBe(false);
  });

  it('sets and removes headers, higher priority winning per header', () => {
    const rules = [
      {
        id: 300,
        priority: 1,
        condition: { urlFilter: '||open.spotify.com/' },
        action: {
          type: 'modifyHeaders',
          requestHeaders: [
            { header: 'Origin', operation: 'set', value: 'https://open.spotify.com' },
            { header: 'Cookie', operation: 'set', value: 'sp_dc=old' },
          ],
        },
      },
      {
        id: 303,
        priority: 2,
        condition: { urlFilter: '||open.spotify.com/api/token' },
        action: { type: 'modifyHeaders', requestHeaders: [{ header: 'cookie', operation: 'set', value: 'sp_dc=new' }] },
      },
    ];
    const applied = applyHeaderRules(rules, 'https://open.spotify.com/api/token', {
      Accept: 'application/json',
      COOKIE: 'sp_dc=stale',
    });
    expect(applied).toEqual({
      Accept: 'application/json',
      Origin: 'https://open.spotify.com',
      cookie: 'sp_dc=new',
    });
    // The token rule does not leak onto other paths.
    const elsewhere = applyHeaderRules(rules, 'https://open.spotify.com/', { Cookie: 'sp_dc=stale' });
    expect(elsewhere.Cookie).toBe('sp_dc=old');
  });
});

describe('the browser shim', () => {
  it('round-trips storage.local, with recorded defaults', async () => {
    await shim().storage.local.set({ 'spotify.prefs': { connected: true } });
    await expect(shim().storage.local.get('spotify.prefs')).resolves.toEqual({ 'spotify.prefs': { connected: true } });
    await expect(shim().storage.local.get(['spotify.prefs', 'missing'])).resolves.toEqual({
      'spotify.prefs': { connected: true },
    });
    await expect(
      shim().storage.local.get({ 'spotify.webPlayer': 'fallback' } as Record<string, unknown>),
    ).resolves.toEqual({ 'spotify.webPlayer': 'fallback' });
  });

  it('answers cookies.get(sp_dc) from the plugin and nothing else', async () => {
    await expect(shim().cookies.get({ name: 'sp_dc' })).resolves.toMatchObject({ name: 'sp_dc', value: 'sp-dc-value' });
    expect(sessionCookie).toHaveBeenCalledTimes(1);
    await expect(shim().cookies.get({ name: 'sp_key' })).resolves.toBeNull();
    expect(sessionCookie).toHaveBeenCalledTimes(1);
    sessionCookie.mockResolvedValue({ cookie: null });
    await expect(shim().cookies.get({ name: 'sp_dc' })).resolves.toBeNull();
  });

  it('knows whether the plugin answered', async () => {
    await expect(nativeSpotifyReady()).resolves.toBe(true);
    sessionCookie.mockRejectedValueOnce(new Error('no plugin'));
    await expect(nativeSpotifyReady()).resolves.toBe(false);
  });
});

describe('the patched fetch', () => {
  it('sends Spotify hosts through the plugin with the rules applied', async () => {
    await shim().declarativeNetRequest.updateSessionRules({
      addRules: [
        {
          id: 900,
          priority: 1,
          condition: { urlFilter: '||api-partner.spotify.com/' },
          action: {
            type: 'modifyHeaders',
            requestHeaders: [
              { header: 'Origin', operation: 'set', value: 'https://open.spotify.com' },
              { header: 'Referer', operation: 'set', value: 'https://open.spotify.com/' },
            ],
          },
        },
      ],
    });
    const response = await window.fetch('https://api-partner.spotify.com/pathfinder/v2/query', {
      method: 'POST',
      headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json;charset=UTF-8' },
      body: '{"variables":{}}',
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(request).toHaveBeenCalledWith({
      method: 'POST',
      url: 'https://api-partner.spotify.com/pathfinder/v2/query',
      headers: expect.objectContaining({
        Authorization: 'Bearer token',
        Origin: 'https://open.spotify.com',
        Referer: 'https://open.spotify.com/',
        'User-Agent': navigator.userAgent,
      }),
      body: '{"variables":{}}',
    });
    await shim().declarativeNetRequest.updateSessionRules({ removeRuleIds: [900] });
  });

  it('leaves other hosts on the page fetch', async () => {
    const response = await window.fetch('https://open.spotifycdn.com/cdn/build/web-player/x.js');
    await expect(response.text()).resolves.toBe('from the page fetch');
    expect(originalFetch).toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
});
