// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A Windows build's DEBUG log (2026-12-31): after the WEB stream died at 5.7s
 * the engine moved to MWEB, which streams over SABR. From then on every
 * segment request came back as googlevideo's "Empty response with no redirect
 * information" (HTTP_ERROR 1002), and the engine answered each one with
 * `retryStreaming` — about two hundred times over eleven minutes, with no
 * recovery and nothing told to the listener. The track sat silent for good.
 *
 * Shaka's SABR pacing ("no media this time") is normal and must still be
 * retried. A stretch of them with nothing new buffered is not pacing.
 */

const fake = vi.hoisted(() => {
  class ShakaError extends Error {
    static Severity = { RECOVERABLE: 1, CRITICAL: 2 };
    static Category = { NETWORK: 1, MEDIA: 3 };
    static Code = { BAD_HTTP_STATUS: 1001, HTTP_ERROR: 1002, TIMEOUT: 1003, VIDEO_ERROR: 3016 };
    severity: number;
    category: number;
    code: number;
    data: unknown[];
    constructor(severity: number, category: number, code: number, ...data: unknown[]) {
      super(`Shaka ${code}`);
      this.severity = severity;
      this.category = category;
      this.code = code;
      this.data = data;
    }
  }
  return {
    ShakaError,
    player: null as null | {
      emitError(error: unknown): void;
      failSegment(error: unknown): void;
      retryStreaming: ReturnType<typeof vi.fn>;
    },
    loadedAt: [] as number[],
  };
});

vi.mock('shaka-player/dist/shaka-player.compiled', () => {
  class FakePlayer {
    static isBrowserSupported = () => true;
    private element: FakeAudio | null = null;
    private onError: ((event: unknown) => void) | null = null;
    private failureCallback: (error: unknown) => void = () => {};
    retryStreaming = vi.fn(() => true);
    selectVariantTrack = vi.fn();
    constructor() {
      fake.player = this;
    }
    configure(options: { streaming?: { failureCallback?: (error: unknown) => void } }) {
      if (options.streaming?.failureCallback) this.failureCallback = options.streaming.failureCallback;
    }
    async attach(element: FakeAudio) {
      this.element = element;
    }
    async detach() {
      this.element = null;
    }
    getMediaElement = () => this.element;
    private operation = 0;
    async unload() {
      this.operation++;
      this.element?.empty();
    }
    async load(_uri: string, startSec: number) {
      const operation = ++this.operation;
      fake.loadedAt.push(startSec);
      if (operation !== this.operation) throw new fake.ShakaError(2, 7, 7000);
      this.element?.fill(startSec);
    }
    getNetworkingEngine = () => ({ registerRequestFilter: vi.fn(), registerResponseFilter: vi.fn() });
    addEventListener(type: string, listener: (event: unknown) => void) {
      if (type === 'error') this.onError = listener;
    }
    seekRange = () => ({ start: 0, end: 200 });
    getVariantTracks = () => [
      { active: true, audioCodec: 'opus', audioBandwidth: 146_000, bandwidth: 146_000, originalAudioId: '251' },
    ];
    getStats = () => ({ estimatedBandwidth: 1_000_000 });
    emitError(error: unknown) {
      this.onError?.({ detail: error });
    }
    failSegment(error: unknown) {
      this.failureCallback(error);
      this.emitError(error);
    }
  }
  return {
    default: {
      polyfill: { installAll: vi.fn() },
      Player: FakePlayer,
      net: {
        NetworkingEngine: { registerScheme: vi.fn(), unregisterScheme: vi.fn(), PluginPriority: { FALLBACK: 1 } },
        HttpFetchPlugin: { parse: vi.fn() },
      },
      util: { Error: fake.ShakaError },
    },
  };
});

class FakeAudio extends EventTarget {
  muted = false;
  paused = true;
  ended = false;
  readyState = 0;
  duration = NaN;
  bufferedTo = 0;
  currentTime = 0;
  get buffered() {
    return { length: this.bufferedTo > 0 ? 1 : 0, end: () => this.bufferedTo };
  }
  empty() {
    this.readyState = 0;
    this.paused = true;
    this.currentTime = 0;
    this.bufferedTo = 0;
    this.duration = NaN;
    this.dispatchEvent(new Event('emptied'));
  }
  fill(startSec: number) {
    this.readyState = 4;
    this.duration = 200;
    this.currentTime = startSec;
    this.bufferedTo = startSec + 45;
    this.dispatchEvent(new Event('canplay'));
  }
  play = vi.fn(async () => {
    this.paused = false;
  });
  pause = vi.fn(() => {
    this.paused = true;
  });
  getAttribute = () => null;
  removeAttribute = () => undefined;
  load = () => undefined;
}

const asked: string[] = [];
const excluded: string[] = [];
const cooled: string[] = [];

vi.mock('./innertube', () => ({
  getInnertube: async () => ({ visitor: 0 }),
  getSignedInnertube: async () => ({ visitor: 0 }),
  renewInnertube: async () => ({ visitor: 1 }),
}));
vi.mock('./resolver', () => ({
  BotCheckError: class extends Error {},
  CLIENT_ATTEMPTS: 4,
  CLIENT_ORDER: ['WEB', 'MWEB', 'VISIONOS', 'TV'],
  usesWebPo: () => true,
  coolClient: (client: string) => cooled.push(client),
  excludeClient: (_id: string, client: string) => excluded.push(client),
  playerRequest: vi.fn(),
  UnplayableError: class extends Error {
    ageGated = false;
  },
  resolvePlayer: async (yt: { visitor: number }, videoId: string, skip: ReadonlySet<string>) => {
    const client = (['WEB', 'MWEB', 'VISIONOS', 'TV'] as const).find((c) => !skip.has(c) && !excluded.includes(c));
    if (!client) throw new Error('No YouTube client would play this track');
    asked.push(`${videoId}:${client}@${yt.visitor}`);
    return {
      videoId,
      client,
      yt: {
        ...yt,
        session: {
          context: { client: { clientName: 'WEB', clientVersion: '2.20260623.01.00', osName: 'Windows', osVersion: '10.0' } },
          player: { decipher: async (url: string) => url },
        },
      },
      signed: false,
      capped: false,
      info: {
        basic_info: { title: 'Song', author: 'Artist', duration: 200 },
        // No direct URLs: only SABR, as the WEB/MWEB clients answer.
        streaming_data: {
          server_abr_streaming_url: 'https://rr1.googlevideo.com/videoplayback?sabr=1',
          adaptive_formats: [
            { itag: 251, has_audio: true, has_video: false, bitrate: 146_000, approx_duration_ms: '200000' },
          ],
        },
        player_config: null,
        toDash: async () => '<MPD/>',
      },
    };
  },
}));
vi.mock('googlevideo/sabr-streaming-adapter', () => ({
  SabrStreamingAdapter: class {
    attach = vi.fn();
    setStreamingURL = vi.fn();
    setUstreamerConfig = vi.fn();
    setServerAbrFormats = vi.fn();
    onMintPoToken = vi.fn();
    onReloadPlayerResponse = vi.fn();
    dispose = vi.fn();
  },
}));
vi.mock('./botguard', () => ({
  botguard: { init: vi.fn().mockResolvedValue(undefined), coldStartToken: vi.fn(async () => 'cold'), mint: vi.fn(async () => 'pot') },
}));
vi.mock('./premium', () => ({ premiumRouteActive: () => false }));
vi.mock('@/extension/useYtAuth', () => ({ ytAuthSnapshot: () => ({ signedIn: false }) }));
vi.mock('@/playback/exclusiveTransport', () => ({
  clearExclusiveFallbackReason: vi.fn(),
  isEligibleAddonStreamForExclusive: () => false,
  isExclusiveAudioRequested: vi.fn(async () => false),
  openExclusivePreparedPayload: vi.fn(),
  prepareExclusiveAddonPayload: vi.fn(),
  releaseExclusiveSession: vi.fn(),
  setActiveExclusivePlayhead: vi.fn(),
  startExclusiveForAddon: vi.fn(),
}));
vi.mock('@/addons/store', () => ({
  activeAddons: [],
  ensureAddonsLoaded: vi.fn(),
  lengthSlackSec: () => 0,
  useAddons: { getState: () => ({ directSourceStream: false }), subscribe: vi.fn() },
}));
vi.mock('@/addons/resolve', () => ({
  addonStreamFor: vi.fn(),
  clearAddonLookups: vi.fn(),
  isAddonKey: () => false,
  streamForKey: vi.fn(),
}));
vi.mock('@/addons/upgrade', () => ({
  allowUpgrades: vi.fn(),
  beginUpgrade: vi.fn(),
  endUpgrade: vi.fn(),
  isPinned: () => false,
  noteNothingBetter: vi.fn(),
  pin: vi.fn(),
  refuseUpgrades: vi.fn(),
  sameRecording: () => false,
  targetDuration: () => 0,
  unpin: vi.fn(),
  upgradesRefused: () => false,
  useUpgrades: { getState: () => ({}), subscribe: vi.fn() },
  worthSwapping: () => false,
}));
vi.mock('@/playback/downloadedStore', () => ({ resolveLocalDownload: vi.fn(async () => null) }));

import { YouTubeEngine } from './engine';

const settle = () => vi.advanceTimersByTimeAsync(0);

const emptyResponse = () => new fake.ShakaError(2, 1, 1002, 'Empty response with no redirect information', { info: {} });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.assign(fake, { loadedAt: [], player: null });
  asked.length = 0;
  excluded.length = 0;
  cooled.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a burst of identical Shaka errors', () => {
  it('is logged once, with the count, not as a wall of repeats', async () => {
    const audio = new FakeAudio();
    const engine = new YouTubeEngine(audio as unknown as HTMLAudioElement);
    await engine.load('song');
    const shaka = fake.player!;
    // A dead pipeline fires 3014 over and over (the Windows log had ~60 in a
    // second). The listener's debug log should say what happened, not drown.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const before = warn.mock.calls.length;
    for (let i = 0; i < 60; i++) {
      shaka.emitError(new fake.ShakaError(2, 3, 3014));
      await vi.advanceTimersByTimeAsync(5);
    }
    const lines = warn.mock.calls.slice(before).map((call) => String(call[0]));
    const about3014 = lines.filter((line) => line.includes('Shaka error 3014'));
    expect(about3014.length).toBeGreaterThan(0);
    expect(about3014.length).toBeLessThanOrEqual(4);
  });
});

describe('a playhead that stops while the element still claims it has data', () => {
  it('is noticed and the track is picked up again', async () => {
    const audio = new FakeAudio();
    const engine = new YouTubeEngine(audio as unknown as HTMLAudioElement);
    const fatal = vi.fn();
    engine.onFatal = fatal;
    await engine.load('song');
    // The Windows log's 4-minute gap: first audio at 3023, then nothing until
    // 3281, with the element at 5.7s. No error came, and the watchdog's
    // "starved" rule only looked at readyState, which said it had data.
    audio.currentTime = 5.7;
    audio.readyState = 4;
    audio.paused = false;
    audio.bufferedTo = 50;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(asked.length).toBeGreaterThan(1);
    expect(fatal).not.toHaveBeenCalled();
  });
});

describe('a SABR stream that keeps answering with nothing', () => {
  it('is picked up again instead of being retried for ever', async () => {
    const audio = new FakeAudio();
    const engine = new YouTubeEngine(audio as unknown as HTMLAudioElement);
    const recovered = vi.fn();
    const fatal = vi.fn();
    engine.onRecovered = recovered;
    engine.onFatal = fatal;
    await engine.load('song');
    const shaka = fake.player!;
    // Playing on MWEB over SABR, then every segment comes back empty.
    expect(asked).toEqual(['song:WEB@0']);
    for (let i = 0; i < 8; i++) {
      shaka.failSegment(emptyResponse());
      await vi.advanceTimersByTimeAsync(3300);
    }
    // The track was picked up again (fresh URLs / next client), not left to
    // retry the same dead SABR session until the end of time.
    expect(asked.length).toBeGreaterThan(1);
    expect(fatal).not.toHaveBeenCalled();
    // The fatal-empty threshold established WEB's stream was dead, so it is
    // cooled for the songs after this one too.
    expect(cooled).toContain('WEB');
  });

  it('leaves the client whose SABR session answered nothing, instead of asking it again first', async () => {
    const audio = new FakeAudio();
    const engine = new YouTubeEngine(audio as unknown as HTMLAudioElement);
    const fatal = vi.fn();
    engine.onFatal = fatal;
    await engine.load('song');
    const shaka = fake.player!;
    // WEB died mid-track (stream lost -> next client), so the track is now on
    // MWEB, whose SABR session answers nothing at all.
    shaka.emitError(new fake.ShakaError(2, 3, 3016, 'x'));
    await vi.advanceTimersByTimeAsync(0);
    // Picked up on MWEB at 5.7s, with nothing new arriving (the log: "at 5.7s,
    // buffered to 0.0s, readyState 1").
    audio.currentTime = 5.7;
    audio.bufferedTo = 0;
    audio.readyState = 1;
    audio.paused = false;
    asked.length = 0;
    for (let i = 0; i < 8; i++) {
      shaka.failSegment(emptyResponse());
      await vi.advanceTimersByTimeAsync(3300);
    }
    // The dead SABR client is left behind: the next ask is not MWEB again.
    expect(asked.length).toBeGreaterThan(0);
    expect(asked[0]).not.toMatch(/^song:MWEB@/);
    expect(excluded).toContain('MWEB');
    // And it is cooled cross-track: the Windows shape this closes is WEB
    // dying first, MWEB recovering the song, then MWEB itself answering
    // nothing — the next song must not lead with MWEB again.
    expect(cooled).toContain('MWEB');
  });
});

/**
 * Ordinary SABR pacing must not be mistaken for a dead stream: the adapter
 * answers some segment requests with no media while it paces delivery, and
 * Shaka surfaces those as recoverable failures. They are retried. Only the
 * fatal pattern — critical empties in a row with nothing new buffered —
 * cools the client.
 */
describe('SABR pacing', () => {
  /** A recoverable empty answer, as the adapter's pacing reaches the engine. */
  const pacingEmpty = () => new fake.ShakaError(1, 1, 1002, 'Empty response with no redirect information', { info: {} });

  it('is retried without cooling the client', async () => {
    const audio = new FakeAudio();
    const engine = new YouTubeEngine(audio as unknown as HTMLAudioElement);
    await engine.load('song');
    const shaka = fake.player!;
    expect(asked).toEqual(['song:WEB@0']);
    for (let i = 0; i < 3; i++) shaka.failSegment(pacingEmpty());
    expect(shaka.retryStreaming).toHaveBeenCalledTimes(3);
    expect(asked).toEqual(['song:WEB@0']);
    expect(excluded).toEqual([]);
    expect(cooled).toEqual([]);
  });

  it('two critical empties do not cool the client either', async () => {
    const audio = new FakeAudio();
    const engine = new YouTubeEngine(audio as unknown as HTMLAudioElement);
    await engine.load('song');
    const shaka = fake.player!;
    shaka.emitError(emptyResponse());
    shaka.emitError(emptyResponse());
    expect(asked).toEqual(['song:WEB@0']);
    expect(excluded).toEqual([]);
    expect(cooled).toEqual([]);
  });
});
