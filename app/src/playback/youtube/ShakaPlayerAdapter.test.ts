// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Shaka keeps its scheme plugins in ONE map for the whole page —
 * `NetworkingEngine.registerScheme` replaces the plugin for every Player, and
 * `unregisterScheme` removes it for every Player (shaka-player.compiled.js:
 * `function Yg(a,b,c){var e=$g.get(a);(!e||c>=e.priority)&&$g.set(a,...)}`).
 *
 * Dechord attaches two decks at once: the one playing, and the spare deck that
 * prefetches the next track. Both stream over SABR, so each adapter's
 * initialize() registered http/https for the entire page and took the other
 * deck's segment requests with it, and its dispose() unregistered them for the
 * page. A Windows debug log (2026-12-31) shows it happening: the front song
 * started on WEB SABR at 43.0s, the spare deck loaded the next track on SABR
 * at 45.7s, and the front song died at 5.7s with Shaka 3016 at 49.3s — then
 * MWEB picked it up and went silent for good.
 */

const fake = vi.hoisted(() => ({
  /** Shaka's scheme registry: one plugin per scheme, for the page. */
  schemes: new Map<string, { priority: number; plugin: (...args: unknown[]) => unknown }>(),
  /** Shaka's own fetch plugin, which every request we do not own must reach. */
  plainFetch: vi.fn((..._args: unknown[]) => ({ promise: Promise.resolve({}), abort: () => undefined })),
}));

vi.mock('shaka-player/dist/shaka-player.compiled', () => ({
  default: {
    net: {
      NetworkingEngine: {
        registerScheme: (scheme: string, plugin: (...args: unknown[]) => unknown, priority = 2) => {
          const key = scheme.toLowerCase();
          const existing = fake.schemes.get(key);
          // Shaka's own rule: an equal or higher priority replaces the plugin.
          if (!existing || priority >= existing.priority) fake.schemes.set(key, { priority, plugin });
        },
        unregisterScheme: (scheme: string) => fake.schemes.delete(scheme.toLowerCase()),
        PluginPriority: { FALLBACK: 1, PREFERRED_SECONDARY: 2, PREFERRED: 3, APPLICATION: 4 },
        RequestType: { MANIFEST: 0, SEGMENT: 1, LICENSE: 2, APP: 3 },
      },
      HttpFetchPlugin: { isSupported: () => true, parse: fake.plainFetch },
    },
    util: {},
  },
}));

import { ShakaPlayerAdapter } from './ShakaPlayerAdapter';

type Filter = (type: number, request: unknown, context?: unknown) => Promise<void>;

/** One deck's Player, as far as the adapter's networking goes. */
function fakePlayer() {
  const filters: Filter[] = [];
  return {
    filters,
    getNetworkingEngine: () => ({
      registerRequestFilter: (fn: Filter) => filters.push(fn),
      unregisterRequestFilter: (fn: Filter) => {
        const at = filters.indexOf(fn);
        if (at >= 0) filters.splice(at, 1);
      },
      registerResponseFilter: vi.fn(),
      unregisterResponseFilter: vi.fn(),
    }),
  };
}

/** A segment request as Shaka makes it: the deck's filters, then the scheme plugin. */
async function requestFrom(player: ReturnType<typeof fakePlayer>, uri: string) {
  const request = { uris: [uri], method: 'POST', headers: {}, body: null, retryParameters: { timeout: 0 } };
  for (const filter of player.filters) await filter(1, request);
  const scheme = new URL(uri).protocol.slice(0, -1).toLowerCase();
  const plugin = fake.schemes.get(scheme)?.plugin;
  if (!plugin) throw new Error(`no scheme plugin registered for ${scheme}://`);
  return plugin(uri, request, 1, () => undefined, () => undefined, {});
}

/** Which adapter Shaka's scheme plugin actually handed the request to. */
const served: unknown[] = [];

beforeEach(() => {
  fake.schemes.clear();
  fake.plainFetch.mockClear();
  served.length = 0;
  vi.spyOn(
    ShakaPlayerAdapter.prototype as unknown as { parseRequest: (...args: unknown[]) => unknown },
    'parseRequest',
  ).mockImplementation(function (this: unknown) {
    served.push(this);
    return { promise: Promise.resolve({}), abort: () => undefined };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Two decks streaming over SABR at once: the one playing, and the prefetch. */
function twoDecks() {
  const deckA = fakePlayer();
  const deckB = fakePlayer();
  const a = new ShakaPlayerAdapter();
  const b = new ShakaPlayerAdapter();
  a.initialize(deckA as never, undefined as never, undefined as never);
  b.initialize(deckB as never, undefined as never, undefined as never);
  // SabrStreamingAdapter.registerRequestInterceptor: what marks a request as
  // this session's (its interceptor rewrites the SABR URL in place).
  a.registerRequestInterceptor(async () => undefined);
  b.registerRequestInterceptor(async () => undefined);
  return { deckA, deckB, a, b };
}

describe('two decks streaming over SABR at once', () => {
  it('hands each deck its own segment requests, not the last adapter to attach', async () => {
    const { deckA, deckB, a, b } = twoDecks();
    await requestFrom(deckA, 'https://rr1.googlevideo.com/videoplayback?sabr=1&rn=0');
    await requestFrom(deckB, 'https://rr1.googlevideo.com/videoplayback?sabr=1&rn=0');
    // Each deck's segments are parsed against that deck's own SABR session
    // (its metadata manager, its streaming URL, its cache).
    expect(served).toEqual([a, b]);
  });

  it('keeps the other deck’s requests working when one deck’s adapter is disposed', async () => {
    const { deckA, b } = twoDecks();
    b.dispose();
    // The spare deck let its prefetch go: the deck still playing is untouched.
    await requestFrom(deckA, 'https://rr1.googlevideo.com/videoplayback?sabr=1&rn=1');
    expect(served).toHaveLength(1);
  });

  it('still lets requests no SABR session owns reach Shaka’s own fetch plugin', async () => {
    const { deckA } = twoDecks();
    // An addon stream, or a plain manifest: nothing tagged it, so it is none
    // of the adapters' traffic.
    const request = { uris: ['https://example.test/song.flac'], method: 'GET', headers: {}, body: null };
    const plugin = fake.schemes.get('https')!.plugin;
    plugin('https://example.test/song.flac', request, 1, () => undefined, () => undefined, {});
    expect(fake.plainFetch).toHaveBeenCalled();
    expect(served).toHaveLength(0);
    void deckA;
  });
});
