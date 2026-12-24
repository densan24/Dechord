import { BridgeCallError } from '@dechord/shared/bridge';
import { getBridge } from '@/extension/bridge';
import { nativeCall } from '@/shell/native';

/**
 * The providers' one way out (LyricsHttp.kt): a GET that answers with the body
 * or null, never an exception. They're raced against each other, so the
 * deadline is short: a lyric that arrives after the second chorus is no use.
 *
 * - `direct`: from the page, for the hosts that allow cross-site requests;
 *   if the browser blocks it anyway (BetterLyrics allows some origins and
 *   not others), it's retried through the extension.
 * - `extension`: always through the extension's `lyrics.fetch`, for hosts
 *   that send no CORS headers or need headers a page can't set. The Android
 *   app has no extension and asks them natively instead.
 */

/** Hosts the page can't reach itself: KuGou, Genius and Apple's catalogue. */
export const LYRIC_EXTENSION_ORIGINS = [
  'https://mobileservice.kugou.com',
  'https://lyrics.kugou.com',
  'https://genius.com',
  'https://music.apple.com',
  'https://amp-api.music.apple.com',
  'https://lyrics-api.boidu.dev',
  'https://unison.boidu.dev',
];

/**
 * What the Android app may ask natively: those, and the direct hosts the
 * extension also serves (extension/lib/lyricHosts.ts), for when they refuse
 * the app's page.
 */
const NATIVE_ORIGINS = [
  ...LYRIC_EXTENSION_ORIGINS,
  'https://lrc.red',
  'https://lrclib.net',
  'https://lyrics-api.binimum.org',
  'https://lyricsplus.prjktla.my.id',
  'https://lyricsplus.binimum.org',
];

/** LRCLIB requires an app to say who it is, by this header where the User-Agent can't be set (https://lrclib.net/docs). */
const IDENTIFIED: Record<string, Record<string, string>> = {
  'https://lrclib.net': { 'Lrclib-Client': 'Dechord (https://github.com/densan24/Dechord)' },
};

/** Hosts that asked to be left alone for a while, and until when. */
const resting = new Map<string, number>();

/**
 * A host that is asked too often says how long to stay away (Retry-After, in
 * seconds or as a date), and LRCLIB bans an app that doesn't. A third more is
 * added at random, so that many of us don't come back at once.
 */
function heed(origin: string, status: number, retryAfter: string | null | undefined) {
  if (status !== 429 && status !== 503) return;
  const stated = Number(retryAfter || NaN) * 1000 || Date.parse(retryAfter ?? '') - Date.now();
  // 503 is also what a host that is merely down says; without a time it is asked again as before.
  const wait = stated > 0 ? stated : status === 429 ? 30_000 : 0;
  if (wait) resting.set(origin, Date.now() + wait * (1 + Math.random() * 0.3));
}

const DIRECT_TIMEOUT_MS = 6000;
const EXTENSION_TIMEOUT_MS = 15_000;

/** Lyric hosts the extension was refused for: the panel offers to allow them. */
export const ungrantedOrigins = new Set<string>();
const listeners = new Set<() => void>();
export function onUngrantedChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const grantListeners = new Set<() => void>();
/** Called once a refused host has been allowed, so the lookups it failed can run again. */
export function onGranted(listener: () => void): () => void {
  grantListeners.add(listener);
  return () => grantListeners.delete(listener);
}

/**
 * Asks the extension which refused hosts it may reach now. The grant happens
 * on the extension's own page in another tab, so this runs when Dechord's
 * tab comes back.
 */
export async function recheckGrants(): Promise<void> {
  const bridge = getBridge();
  if (!bridge || !ungrantedOrigins.size) return;
  const { granted } = await bridge.call('lyrics.permissions', { origins: [...ungrantedOrigins] }).catch(() => ({ granted: [] }));
  if (!granted.length) return;
  granted.forEach((o) => ungrantedOrigins.delete(o));
  listeners.forEach((l) => l());
  grantListeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  window.addEventListener('focus', () => void recheckGrants());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void recheckGrants());
}

export interface GetOptions {
  route?: 'direct' | 'extension';
  headers?: Record<string, string>;
  /** Longer deadline for slower upstream lookups. */
  patient?: boolean;
}

/** Apple's catalogue answers its own web player: headers a page can't set, the app and the extension can. */
const NATIVE_HEADERS: Record<string, Record<string, string>> = {
  'https://amp-api.music.apple.com': { Origin: 'https://music.apple.com', Referer: 'https://music.apple.com/' },
};

/**
 * The Android app's GET for the lyric hosts, and only those: native, so CORS
 * doesn't apply (CapacitorHttp). Null without the app shell, for any other
 * host, and on any failure.
 */
async function viaNativeApp(url: string, headers: Record<string, string> | undefined): Promise<string | null> {
  const { origin } = new URL(url);
  if (!NATIVE_ORIGINS.includes(origin)) return null;
  const pending = nativeCall<{ status: number; data: unknown; headers?: Record<string, string> }>('CapacitorHttp', 'request', {
    url,
    method: 'GET',
    headers: { Accept: 'application/json, text/plain, */*', 'User-Agent': navigator.userAgent, ...NATIVE_HEADERS[origin], ...headers },
    responseType: 'text',
    connectTimeout: EXTENSION_TIMEOUT_MS,
    readTimeout: EXTENSION_TIMEOUT_MS,
  });
  if (!pending) return null;
  try {
    const { status, data, headers: answered } = await pending;
    heed(origin, status, headerOf(answered, 'retry-after'));
    if (!(status >= 200 && status < 300)) return null;
    // A JSON content type arrives already parsed, whatever was asked for.
    return typeof data === 'string' ? data : JSON.stringify(data);
  } catch {
    return null;
  }
}

async function viaExtension(url: string, headers: Record<string, string> | undefined): Promise<string | null> {
  const bridge = getBridge();
  if (!bridge) return viaNativeApp(url, headers);
  try {
    const response = await bridge.call(
      'lyrics.fetch',
      { url, ...(headers && { headers }) },
      { timeoutMs: EXTENSION_TIMEOUT_MS },
    );
    heed(new URL(url).origin, response.status, headerOf(response.headers, 'retry-after'));
    if (response.status < 200 || response.status >= 300) return null;
    return response.bodyEncoding === 'base64' ? new TextDecoder().decode(Uint8Array.from(atob(response.body), (c) => c.charCodeAt(0))) : response.body;
  } catch (error) {
    if (error instanceof BridgeCallError && error.code === 'permission') {
      const origin = new URL(url).origin;
      if (!ungrantedOrigins.has(origin)) {
        ungrantedOrigins.add(origin);
        listeners.forEach((l) => l());
      }
    }
    return null;
  }
}

/** Header names keep the server's own case on Android. */
const headerOf = (headers: Record<string, string> | undefined, name: string) =>
  Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1];

export async function lyricsGet(url: string, { route = 'direct', headers: own, patient }: GetOptions = {}): Promise<string | null> {
  const { origin } = new URL(url);
  if ((resting.get(origin) ?? 0) > Date.now()) return null;
  const headers = IDENTIFIED[origin] ? { ...IDENTIFIED[origin], ...own } : own;
  if (route === 'extension') return viaExtension(url, headers);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json, text/plain, */*', ...headers },
      signal: AbortSignal.timeout(patient ? EXTENSION_TIMEOUT_MS : DIRECT_TIMEOUT_MS),
      referrerPolicy: 'no-referrer',
    });
    heed(origin, response.status, response.headers.get('retry-after'));
    return response.ok ? await response.text() : null;
  } catch (error) {
    // A CORS refusal looks like a network error from here; the extension isn't bound by it.
    if (error instanceof TypeError) return viaExtension(url, headers);
    return null;
  }
}

/** A URL with query parameters, skipping empty ones. */
export function urlWith(base: string, params: Record<string, string | number | null | undefined>): string {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }
  return url.toString();
}
