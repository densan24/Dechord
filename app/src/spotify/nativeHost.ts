import { nativeCall } from '@/shell/native';

/**
 * The desktop app's bargain, on the phone (desktop/src/browserShim.ts):
 * extension/lib/spotify.ts is written against a `browser` global — cookies,
 * storage.local, declarativeNetRequest rules, and a fetch through the host's
 * session — and the WebView has none of it. This installs that global backed
 * by the APK's DechordSpotify plugin (DechordSpotifyPlugin.java):
 *
 * - storage.local is localStorage under one prefix.
 * - cookies.get('sp_dc') asks the plugin, which reads the jar the sign-in
 *   WebView filled. The value crosses only as the one explicit Cookie header
 *   the token mint sets through a session rule, exactly as on desktop.
 * - declarativeNetRequest rules are stored and applied by the fetch patch
 *   below: a WebView fetch cannot set Origin/Referer/Cookie, so requests to
 *   Spotify's own hosts go through the plugin's HTTP instead, with the
 *   rules' headers on them.
 *
 * Nothing here runs without the shell: installNativeShell calls it only
 * after the proxy answered, and the bridge installer probes the plugin
 * first. The pure helpers (rule matching, header application) are exported
 * for tests.
 */

interface HeaderOp {
  header: string;
  operation: string;
  value?: string;
}

interface SessionRule {
  id: number;
  priority?: number;
  condition: { urlFilter?: string };
  action: { type: string; requestHeaders?: HeaderOp[] };
}

/** Hosts whose requests the WebView fetch cannot shape, so the plugin makes them. */
const NATIVE_HOSTS = new Set(['open.spotify.com', 'api-partner.spotify.com', 'clienttoken.spotify.com']);

export function isNativeSpotifyUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && NATIVE_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/**
 * One declarativeNetRequest urlFilter against a URL. The filters the Spotify
 * rules use are domain-anchored (`||host/path`, optionally with subdomains);
 * anything else falls back to a substring test, which is all a future rule
 * here should need before this grows up.
 */
export function ruleMatchesUrl(filter: string, raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (!filter.startsWith('||')) return raw.includes(filter);
  const rest = filter.slice(2);
  const slash = rest.indexOf('/');
  const host = slash < 0 ? rest : rest.slice(0, slash);
  const path = slash < 0 ? '' : rest.slice(slash);
  const hostMatches = url.hostname === host || url.hostname.endsWith(`.${host}`);
  return hostMatches && (path === '' || url.pathname.startsWith(path));
}

/** The stored rules' modifyHeaders, lowest priority first so higher rules win per header. */
export function applyHeaderRules(
  rules: Iterable<SessionRule>,
  url: string,
  headers: Record<string, string>,
): Record<string, string> {
  const out = { ...headers };
  const matching = [...rules]
    .filter((rule) => rule.action?.type === 'modifyHeaders' && rule.condition?.urlFilter && ruleMatchesUrl(rule.condition.urlFilter, url))
    .sort((a, b) => (a.priority ?? 1) - (b.priority ?? 1));
  for (const rule of matching) {
    for (const op of rule.action.requestHeaders ?? []) {
      const key = Object.keys(out).find((k) => k.toLowerCase() === op.header.toLowerCase());
      if (op.operation === 'remove') {
        if (key) delete out[key];
      } else if (op.operation === 'set') {
        if (key && key !== op.header) delete out[key];
        out[op.header] = op.value ?? '';
      }
    }
  }
  return out;
}

const STORAGE_PREFIX = 'dechord:spotify-host:';
const sessionRules = new Map<number, SessionRule>();

function storageKeys(keys: string | string[] | Record<string, unknown> | null | undefined): string[] {
  if (keys == null) {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(STORAGE_PREFIX))
      .map((k) => k.slice(STORAGE_PREFIX.length));
  }
  if (typeof keys === 'string') return [keys];
  if (Array.isArray(keys)) return keys;
  return Object.keys(keys);
}

async function storageGet(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const key of storageKeys(keys)) {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (raw != null) {
      try {
        out[key] = JSON.parse(raw);
      } catch {
        out[key] = raw;
      }
    } else if (keys && typeof keys === 'object' && !Array.isArray(keys) && key in keys) {
      out[key] = (keys as Record<string, unknown>)[key];
    }
  }
  return out;
}

async function storageSet(items: Record<string, unknown>): Promise<void> {
  for (const [key, value] of Object.entries(items)) {
    if (value === undefined) localStorage.removeItem(STORAGE_PREFIX + key);
    else localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  }
}

async function cookieGet(details: { name?: string }): Promise<unknown> {
  if (details?.name !== 'sp_dc') return null;
  const answer = await nativeCall<{ cookie: string | null }>('DechordSpotify', 'sessionCookie')?.catch(() => null);
  const value = answer?.cookie ?? null;
  if (!value) return null;
  return {
    name: 'sp_dc',
    value,
    domain: '.spotify.com',
    hostOnly: false,
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'no_restriction',
    session: false,
    expirationDate: Math.floor(Date.now() / 1000) + 365 * 86_400,
    storeId: '0',
  };
}

async function updateRules(options: { removeRuleIds?: number[]; addRules?: SessionRule[] }): Promise<void> {
  for (const id of options?.removeRuleIds ?? []) sessionRules.delete(id);
  for (const rule of options?.addRules ?? []) sessionRules.set(rule.id, rule);
}

async function tabsCreate(details: { url: string }): Promise<{ id: number; url: string }> {
  if (details.url.includes('accounts.spotify.com')) {
    await nativeCall('DechordSpotify', 'openSignIn')?.catch(() => undefined);
  }
  return { id: 0, url: details.url };
}

const shim = {
  runtime: { id: 'dechord-android' },
  cookies: {
    get: cookieGet,
    onChanged: { addListener: () => {}, removeListener: () => {} },
  },
  storage: {
    local: {
      get: storageGet,
      set: storageSet,
      remove: async (keys: string | string[]): Promise<void> => {
        for (const key of storageKeys(keys)) localStorage.removeItem(STORAGE_PREFIX + key);
      },
      clear: async (): Promise<void> => {
        for (const key of storageKeys(null)) localStorage.removeItem(STORAGE_PREFIX + key);
      },
    },
    onChanged: { addListener: () => {}, removeListener: () => {} },
  },
  declarativeNetRequest: {
    updateSessionRules: updateRules,
    updateDynamicRules: updateRules,
  },
  permissions: {
    contains: async () => true,
    request: async () => true,
  },
  tabs: {
    create: tabsCreate,
    query: async () => [],
    remove: async () => {},
  },
};

/** Whether the APK answered to the Spotify plugin at all (an older shell has none). */
export async function nativeSpotifyReady(): Promise<boolean> {
  const answer = nativeCall<{ cookie: string | null }>('DechordSpotify', 'sessionCookie');
  if (!answer) return false;
  try {
    await answer;
    return true;
  } catch {
    return false;
  }
}

let installed = false;

/**
 * Installs the `browser` global and reroutes Spotify-host fetches through the
 * native plugin. Call once, after the proxy fetch patch, so the original
 * here is already the proxy-aware fetch for everything else.
 */
export function installNativeSpotifyHost(): void {
  if (installed) return;
  installed = true;
  (globalThis as { browser?: unknown }).browser = shim;
  const original = window.fetch.bind(window);
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!isNativeSpotifyUrl(url)) return original(input as RequestInfo, init);
    const request = input instanceof Request ? input : null;
    const headers = new Headers(init?.headers ?? request?.headers);
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    let body: string | null = null;
    if (typeof init?.body === 'string') {
      body = init.body;
    } else if (request && method !== 'GET' && method !== 'HEAD') {
      try {
        body = (await request.clone().text()) || null;
      } catch {
        body = null;
      }
    }
    const given: Record<string, string> = {};
    headers.forEach((value, key) => {
      given[key] = value;
    });
    if (!Object.keys(given).some((k) => k.toLowerCase() === 'user-agent')) given['User-Agent'] = navigator.userAgent;
    const withRules = applyHeaderRules(sessionRules.values(), url, given);
    const answerPromise = nativeCall<{ status: number; body: string }>('DechordSpotify', 'request', {
      method,
      url,
      headers: withRules,
      body,
    });
    if (!answerPromise) return original(input as RequestInfo, init);
    const answer = await answerPromise;
    const text = answer.body && ![204, 205, 304].includes(answer.status) ? answer.body : '';
    return new Response(text, { status: answer.status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof window.fetch;
}
