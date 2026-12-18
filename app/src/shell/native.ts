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

/** Hosts whose requests go through the phone's proxy. */
const PROXIED = [/\.googlevideo\.com$/, /(^|\.)youtube\.com$/, /\.ytimg\.com$/, /\.ggpht\.com$/, /\.googleusercontent\.com$/];

interface CapacitorBridge {
  Plugins?: { DechordProxy?: { base: () => Promise<{ base: string }> } };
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

/**
 * Runs before the app mounts. Returns the shell (or null), and patches the
 * network stack only when a shell answered.
 */
export async function installNativeShell(): Promise<NativeShell | null> {
  const capacitor = (window as { Capacitor?: CapacitorBridge }).Capacitor;
  const plugin = capacitor?.Plugins?.DechordProxy;
  if (!plugin) return null;
  try {
    const { base } = await plugin.base();
    if (!base) return null;
    shell = { proxyBase: base };
    (window as { dechordNative?: boolean }).dechordNative = true;
    patchFetch();
    patchXhr();
    return shell;
  } catch {
    // No proxy: the app still browses; some playback may be refused.
    return null;
  }
}
