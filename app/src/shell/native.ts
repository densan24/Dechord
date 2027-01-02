/**
 * The Android shell's one hook into the app.
 *
 * On a phone there is no extension and no Electron session to add YouTube's
 * Origin/Referer — the WebView cannot set those headers on an XHR — so the APK
 * runs a loopback proxy (android/…/MediaProxy.java) that adds them. This module
 * asks the shell for the proxy's port and rewrites YouTube requests through it,
 * once, before React mounts.
 *
 * Nothing else in the app knows about any of this: `fetch` and `XMLHttpRequest`
 * are patched, so the InnerTube client and the playback engine keep using
 * ordinary URLs. When the shell isn't there (a browser, the desktop app) this
 * function returns at once and changes nothing.
 */

import { trackLog } from '@/playback/trackLog';

/** Hosts whose requests go through the phone's proxy. */
const PROXIED = [/\.googlevideo\.com$/, /(^|\.)youtube\.com$/, /\.ytimg\.com$/, /\.ggpht\.com$/, /\.googleusercontent\.com$/];

interface CapacitorBridge {
  Plugins?: Record<string, Record<string, ((options?: unknown) => Promise<unknown>) | undefined> | undefined>;
  nativePromise?: (plugin: string, method: string, options?: unknown) => Promise<unknown>;
  addListener?: (plugin: string, event: string, callback: (data: unknown) => void) => unknown;
}

/**
 * Calls a method on one of the APK's native plugins, or returns null when there is
 * no Capacitor bridge (a browser, the desktop app).
 *
 * `Capacitor.Plugins.<Name>` only exists when `@capacitor/core` is bundled into the
 * page, and this app doesn't bundle it — the injected native bridge only provides
 * `nativePromise` / `addListener`. So go through those, and keep the `Plugins` path
 * as a first choice for builds that do have it.
 */
export function nativeCall<T>(plugin: string, method: string, options?: unknown): Promise<T> | null {
  const capacitor = (window as { Capacitor?: CapacitorBridge }).Capacitor;
  const viaPlugins = capacitor?.Plugins?.[plugin]?.[method];
  if (viaPlugins) return viaPlugins(options) as Promise<T>;
  if (capacitor?.nativePromise) return capacitor.nativePromise(plugin, method, options ?? {}) as Promise<T>;
  return null;
}

/** Subscribes to a native plugin's event. Returns false when there is no bridge. */
export function nativeListen<T>(plugin: string, event: string, callback: (data: T) => void): boolean {
  const capacitor = (window as { Capacitor?: CapacitorBridge }).Capacitor;
  if (!capacitor?.addListener) return false;
  capacitor.addListener(plugin, event, callback as (data: unknown) => void);
  return true;
}

export interface NativeShell {
  proxyBase: string;
}

let shell: NativeShell | null = null;

export function nativeShell(): NativeShell | null {
  return shell;
}

/** base64url, so the target URL can ride in a path segment. */
function encodeTarget(url: string): string {
  const bytes = new TextEncoder().encode(url);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Rewrites one YouTube URL through the proxy; anything else is left alone. */
function rewrite(url: string): string | null {
  if (!shell) return null;
  let parsed: URL;
  try {
    parsed = new URL(url, 'https://localhost/');
  } catch {
    return null;
  }
  if (parsed.origin.startsWith(shell.proxyBase)) return null;
  if (!PROXIED.some((pattern) => pattern.test(parsed.hostname))) return null;
  const target = `${parsed.origin}${parsed.pathname}`;
  const query = parsed.search ? parsed.search.slice(1) : '';
  return `${shell.proxyBase}/p/${encodeTarget(target)}${query ? `?${query}` : ''}`;
}

function patchFetch() {
  const original = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const proxied = rewrite(url);
    if (!proxied) return original(input as RequestInfo, init);
    return original(proxied, init);
  }) as typeof window.fetch;
}

function patchXhr() {
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function openPatched(
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    const proxied = rewrite(String(url));
    // eslint-disable-next-line prefer-rest-params
    return open.apply(this, [method, proxied ?? String(url), ...rest] as unknown as Parameters<typeof open>);
  } as typeof XMLHttpRequest.prototype.open;
}

/** How long the phone gets to answer before it is asked again, and how often it is asked. */
const ANSWER_MS = 1000;
const ASKS = 15;

/**
 * Where the proxy is, or null without a shell. Nothing is drawn before this is
 * known, so it must not hang on a lost answer: Capacitor passes a page's first
 * call to its worker before it notes that this is the page to answer
 * (MessageHandler.java), and after a reload a quick answer goes to the page
 * before it. By the second call it knows.
 */
function askForProxy(): Promise<string | null> {
  return new Promise((resolve) => {
    let asks = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (base: string | null) => {
      clearTimeout(timer);
      resolve(base);
    };
    const ask = () => {
      if (asks === ASKS) return done(null);
      asks++;
      const answer = nativeCall<{ base: string }>('DechordProxy', 'base');
      if (!answer) return done(null);
      if (asks > 1) trackLog.w(`the phone did not answer; asking again (${asks})`);
      timer = setTimeout(ask, ANSWER_MS);
      // No proxy: the app still browses; some playback may be refused.
      answer.then(({ base }) => done(base || null), () => done(null));
    };
    ask();
  });
}

/**
 * Runs before the app mounts. Returns the shell (or null), and patches the
 * network stack only when a shell answered.
 */
export async function installNativeShell(): Promise<NativeShell | null> {
  const base = await askForProxy();
  if (!base) return null;
  shell = { proxyBase: base };
  (window as { dechordNative?: boolean }).dechordNative = true;
  document.documentElement.dataset.touch = '';
  patchFetch();
  patchXhr();
  // Spotify, hosted the desktop way: the extension's lib code in the page,
  // its `browser` global backed by the APK's plugin (spotify/nativeHost.ts).
  // Loaded only here, so browsers and the desktop app never carry it; an
  // older shell without the plugin simply seeds nothing.
  const { installNativeSpotifyBridge } = await import('@/spotify/nativeBridge');
  await installNativeSpotifyBridge().catch(() => undefined);
  return shell;
}
