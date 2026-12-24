// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '@/config';
import { installNativeShell } from '@/shell/native';

const BASE = 'http://127.0.0.1:47231';

interface CapacitorLike {
  Plugins?: { DechordProxy?: { base: () => Promise<{ base: string }> } };
}
const win = window as unknown as CapacitorLike & { dechordNative?: boolean };

function b64urlDecode(segment: string): string {
  const b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Regression coverage for the Android init sequence and the proxy rewrite.
 * `main.tsx` imports config (flag still unset), awaits install, then renders —
 * so install must flip the flag config reads, and only proxied hosts may be
 * rewritten onto the loopback server.
 *
 * Ordered deliberately: the failure paths run before the first success,
 * because one successful install patches fetch/XHR for the rest of the file.
 */
describe('installNativeShell', () => {
  const originalFetch = window.fetch;
  const xhrOpens: string[] = [];

  beforeEach(() => {
    Reflect.deleteProperty(window, 'dechordNative');
    Reflect.deleteProperty(window, 'Capacitor');
  });

  afterEach(() => {
    window.fetch = originalFetch;
    Reflect.deleteProperty(window, 'dechordNative');
    Reflect.deleteProperty(window, 'Capacitor');
    vi.restoreAllMocks();
  });

  it('does nothing without the Capacitor bridge (browser/desktop)', async () => {
    const shell = await installNativeShell();
    expect(shell).toBeNull();
    expect(win.dechordNative).toBeUndefined();
    expect(config.native).toBe(false);
    expect(window.fetch).toBe(originalFetch);
  });

  it('gives up on a phone that never answers, so the app is drawn all the same', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    Object.assign(window, { Capacitor: { Plugins: { DechordProxy: { base: () => new Promise(() => undefined) } } } });
    const shell = installNativeShell();
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    await expect(shell).resolves.toBeNull();
  });

  it('leaves the flag unset when the proxy base cannot be resolved', async () => {
    Object.assign(window, {
      Capacitor: { Plugins: { DechordProxy: { base: vi.fn().mockRejectedValue(new Error('proxy down')) } } },
    });
    const shell = await installNativeShell();
    expect(shell).toBeNull();
    expect(win.dechordNative).toBeUndefined();
    expect(config.native).toBe(false);
    expect(window.fetch).toBe(originalFetch);
  });

  it('installs after async init, flips config.native, rewrites proxied hosts only', async () => {
    // config is imported before the shell installs (module graph order); a
    // value captured at import would stay false forever — PR #10's bug.
    expect(config.native).toBe(false);

    // Record what the (about-to-be-installed) XHR patch hands to the real
    // implementation — happy-dom's own `url` field is not part of lib.dom.
    const realOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function spyOpen(
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      ...rest: unknown[]
    ) {
      xhrOpens.push(String(url));
      return realOpen.apply(this, [method, url, ...rest] as Parameters<typeof realOpen>);
    };

    // The first answer is lost, as after a reload; the app asks again.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const base = vi
      .fn()
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockResolvedValue({ base: BASE });
    Object.assign(window, {
      Capacitor: { Plugins: { DechordProxy: { base } } },
    });
    const origFetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response('{}'));
    window.fetch = origFetch as unknown as typeof fetch;

    const shell = await installNativeShell();
    expect(base).toHaveBeenCalledTimes(2);
    expect(shell?.proxyBase).toBe(BASE);
    expect(win.dechordNative).toBe(true);
    expect(config.native).toBe(true);
    // What only a hover shows elsewhere (global.css, pointer-coarse).
    expect(document.documentElement.dataset.touch).toBe('');

    // Proxied host: the origin+path rides in /p/<base64url>, the query
    // outside it — exactly what MediaProxy's serve() decodes.
    const proxied = 'https://www.youtube.com/youtubei/v1/player?key=AIza';
    await window.fetch(proxied);
    const rewritten = String(origFetch.mock.calls[0]?.[0]);
    expect(rewritten.startsWith(`${BASE}/p/`)).toBe(true);
    expect(rewritten.endsWith('?key=AIza')).toBe(true);
    expect(b64urlDecode(rewritten.split('/p/')[1]!.split('?')[0]!)).toBe('https://www.youtube.com/youtubei/v1/player');

    // Second proxied host family (stream hosts).
    const stream = 'https://redirector.googlevideo.com/videoplayback?id=1';
    await window.fetch(stream);
    expect(String(origFetch.mock.calls[1]?.[0]).startsWith(`${BASE}/p/`)).toBe(true);

    // Non-proxied host: untouched, straight to the original fetch.
    await window.fetch('https://api.example.com/health');
    expect(origFetch.mock.calls[2]?.[0]).toBe('https://api.example.com/health');

    // Relative URL (same document origin): untouched too.
    await window.fetch('/api/whoami');
    expect(origFetch.mock.calls[3]?.[0]).toBe('/api/whoami');
  });

  it('rewrites XMLHttpRequest targets for proxied hosts only', async () => {
    // The install above patched XMLHttpRequest.prototype.open; the spy set up
    // there records what the patch delivered to the real implementation.
    xhrOpens.length = 0;

    new XMLHttpRequest().open('GET', 'https://www.youtube.com/youtubei/v1/browse');
    expect(xhrOpens[0]?.startsWith(`${BASE}/p/`)).toBe(true);

    new XMLHttpRequest().open('POST', 'https://api.example.com/v1/ping');
    expect(xhrOpens[1]).toBe('https://api.example.com/v1/ping');
  });

  it('reaches the proxy through nativePromise when @capacitor/core is not bundled', async () => {
    const nativePromise = vi.fn().mockResolvedValue({ base: BASE });
    Object.assign(window, { Capacitor: { nativePromise } });
    const shell = await installNativeShell();
    expect(nativePromise).toHaveBeenCalledWith('DechordProxy', 'base', {});
    expect(shell).toEqual({ proxyBase: BASE });
    expect(win.dechordNative).toBe(true);
  });
});
