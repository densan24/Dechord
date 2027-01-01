// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Songs stopping "from a few seconds to about a minute in" on Windows: every
 * way a YouTube stream can fail mid-track, and what the listener should get,
 * which is the same track going on from the same place.
 */

// ---- Shaka and the audio element, as far as the engine can tell ---------------------------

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
    /** What the next loads do: nothing listed is a stream that starts. */
    loads: [] as ((startSec: number) => Promise<void>)[],
    /** A rule applied to every player.load, for refusing a position. */
    loadHook: null as null | ((startSec: number) => void | Promise<void>),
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
      const next = fake.loads.shift();
      if (next) await next(startSec);
      if (fake.loadHook) await fake.loadHook(startSec);
      // As Shaka does (LOAD_INTERRUPTED) when something newer came along.
      if (operation !== this.operation) throw new fake.ShakaError(2, 7, 7000);
      this.element?.fill(startSec);
    }
    getNetworkingEngine = () => ({ registerRequestFilter: vi.fn() });
    addEventListener(type: string, listener: (event: unknown) => void) {
      if (type === 'error') this.onError = listener;
    }
    seekRange = () => ({ start: 0, end: 200 });
    getVariantTracks = () => [{ active: true, audioCodec: 'opus', audioBandwidth: 133_000, bandwidth: 133_000, originalAudioId: '251' }];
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
      net: { NetworkingEngine: { registerScheme: vi.fn(), PluginPriority: { FALLBACK: 1 } }, HttpFetchPlugin: { parse: vi.fn() } },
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
  /** What `load()` does to an element: it forgets where it was and that it was playing. */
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

// ---- YouTube --------------------------------------------------------------------------------

type Client = 'VISIONOS' | 'WEB' | 'MWEB' | 'TV';
const youtube = {
  /** Which visitors get URLs that stop after a minute; the last one stands for all after it. */
  capped: [false],
  visitor: 0,
  asked: [] as string[],
  excluded: [] as string[],
  cooled: [] as string[],
  resolve: null as null | ((client: Client, visitor: number) => void | Promise<void>),
};
const session = (n: number) => ({ visitor: n });
/** The listener's own session, as a visitor number. */
const SIGNED_IN = 100;

vi.mock('./innertube', () => ({
  getInnertube: async () => session(youtube.visitor),
  getSignedInnertube: async () => session(SIGNED_IN),
  renewInnertube: async () => session(++youtube.visitor),
}));
vi.mock('./resolver', () => ({
  BotCheckError: class extends Error {},
  CLIENT_ATTEMPTS: 4,
  CLIENT_ORDER: ['WEB', 'MWEB', 'VISIONOS', 'TV'],
  usesWebPo: (client: Client) => client === 'WEB' || client === 'MWEB',
  coolClient: (client: Client, _why: string) => youtube.cooled.push(client),
  excludeClient: (_id: string, client: Client) => youtube.excluded.push(client),
  playerRequest: vi.fn(),
  UnplayableError: class extends Error {
    ageGated = false;
  },
  resolvePlayer: async (yt: { visitor: number }, videoId: string, skip: ReadonlySet<Client>) => {
    const client = (['VISIONOS', 'WEB', 'MWEB', 'TV'] as const).find((c) => !skip.has(c) && !youtube.excluded.includes(c));
    if (!client) throw new Error('No YouTube client would play this track');
    youtube.asked.push(`${videoId}:${client}@${yt.visitor}`);
    await youtube.resolve?.(client, yt.visitor);
    return {
      videoId,
      client,
      yt,
      signed: false,
      capped: client === 'VISIONOS' && (youtube.capped[yt.visitor] ?? youtube.capped.at(-1)!),
      info: {
        basic_info: { title: 'Song', author: 'Artist', duration: 200 },
        streaming_data: { adaptive_formats: [{ has_audio: true, has_video: false, url: 'https://x/videoplayback' }] },
        toDash: async () => '<MPD/>',
      },
    };
  },
}));
vi.mock('./botguard', () => ({
  botguard: { init: vi.fn().mockResolvedValue(undefined), coldStartToken: vi.fn(), mint: vi.fn().mockResolvedValue('pot') },
}));
vi.mock('./premium', () => ({ premiumRouteActive: () => false }));

const auth = vi.hoisted(() => ({ signedIn: false }));
vi.mock('@/extension/useYtAuth', () => ({ ytAuthSnapshot: () => auth }));

import { YouTubeEngine } from './engine';
import { BotCheckError } from './resolver';

// ---- The failures ---------------------------------------------------------------------------

const GOOD_URL = 'https://rr1.googlevideo.com/videoplayback?expire=4000000000&c=VISIONOS';
const EXPIRED_URL = 'https://rr1.googlevideo.com/videoplayback?expire=1000000000&c=VISIONOS';
const http = (status: number, url = GOOD_URL, severity = 2) => new fake.ShakaError(severity, 1, 1001, url, status, '', {});
const dropped = () => new fake.ShakaError(1, 1, 1002, GOOD_URL, new Error('Failed to fetch'));
/** What Windows logged around the 60 s jam: the SABR adapter's fatal empty response. */
const emptyResponse = () => new fake.ShakaError(2, 1, 1002, 'Empty response with no redirect information', { info: '' });
/** A critical network fetch failure carrying the URL, as HttpFetchPlugin/HttpXhrPlugin emit. */
const criticalNetworkDrop = () => new fake.ShakaError(2, 1, 1002, GOOD_URL, new Error('Failed to fetch'));

/** Lets everything already under way finish, without time passing. */
const settle = () => vi.advanceTimersByTimeAsync(0);

/** [seconds] of the track, a second at a time, as the element would play it. */
async function listen(audio: FakeAudio, seconds: number) {
  for (let i = 0; i < seconds; i++) {
    if (!audio.paused && audio.readyState >= 3) audio.currentTime += 1;
    await vi.advanceTimersByTimeAsync(1000);
  }
}

async function playing(startSec = 0) {
  const audio = new FakeAudio();
  const engine = new YouTubeEngine(audio as unknown as HTMLAudioElement);
  const recovered = vi.fn();
  const fatal = vi.fn();
  engine.onRecovered = recovered;
  engine.onFatal = fatal;
  await engine.load('song', { startSec });
  return { audio, engine, recovered, fatal, shaka: fake.player! };
}

let online = true;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  online = true;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  Object.assign(fake, { loads: [], loadHook: null, loadedAt: [], player: null });
  Object.assign(youtube, { capped: [false], visitor: 0, asked: [], excluded: [], cooled: [], resolve: null });
  auth.signedIn = false;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a visitor YouTube cuts off after a minute', () => {
  it('is replaced before the first note', async () => {
    youtube.capped = [true, false];
    const { audio } = await playing();
    expect(youtube.asked).toEqual(['song:VISIONOS@0', 'song:VISIONOS@1']);
    expect(audio.paused).toBe(false);
  });

  it('is replaced for the tracks after it too', async () => {
    youtube.capped = [true, false];
    const { engine } = await playing();
    youtube.asked = [];
    await engine.load('next');
    expect(youtube.asked).toEqual(['next:VISIONOS@1']);
  });
});

describe('a stream refused mid-track', () => {
  it('moves off the capped client at a 30 s music video wall, instead of restarting on it', async () => {
    const { audio, shaka, recovered, fatal } = await playing();
    // From here on every fresh VISIONOS visitor is in the capped experiment.
    youtube.capped = [true];
    await listen(audio, 30);
    shaka.emitError(http(403));
    await settle();
    const last = youtube.asked.at(-1)!;
    expect(last).toMatch(/^song:TV@/);
    expect(fake.loadedAt).toEqual([0, 30]);
    expect(audio).toMatchObject({ currentTime: 30, paused: false });
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(fatal).not.toHaveBeenCalled();
  });

  it('goes on from the same place with another visitor, on the same client', async () => {
    const { audio, shaka, recovered, fatal } = await playing();
    await listen(audio, 58);
    shaka.emitError(http(403));
    await settle();
    expect(youtube.asked.at(-1)).toBe('song:VISIONOS@1');
    expect(fake.loadedAt).toEqual([0, 58]);
    expect(audio).toMatchObject({ currentTime: 58, paused: false });
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(youtube.excluded).toEqual([]);
    expect(fatal).not.toHaveBeenCalled();
  });

  it('counts a refusal Shaka calls recoverable: nothing else would ever retry it', async () => {
    const { audio, shaka, recovered } = await playing();
    await listen(audio, 20);
    shaka.emitError(http(403, GOOD_URL, 1));
    await settle();
    expect(recovered).toHaveBeenCalledTimes(1);
  });

  it('only asks again for a URL that expired during a long pause', async () => {
    const { audio, shaka } = await playing();
    await listen(audio, 30);
    audio.pause();
    shaka.emitError(http(403, EXPIRED_URL));
    await settle();
    // The visitor did nothing wrong, and the listener's pause stands.
    expect(youtube.asked.at(-1)).toBe('song:VISIONOS@0');
    expect(audio).toMatchObject({ currentTime: 30, paused: true });
  });

  it('only asks again for a URL that is gone', async () => {
    const { audio, shaka, recovered } = await playing();
    await listen(audio, 30);
    shaka.emitError(http(404));
    await settle();
    expect(youtube.asked.at(-1)).toBe('song:VISIONOS@0');
    expect(recovered).toHaveBeenCalledTimes(1);
  });

  it('plays what is buffered before trying again when the last recovery did not hold', async () => {
    const { audio, shaka, recovered } = await playing();
    await listen(audio, 30);
    shaka.emitError(http(403));
    await settle();
    shaka.emitError(http(403));
    await settle();
    expect(recovered).toHaveBeenCalledTimes(1);
    // 45 s are buffered; it is picked up with a few of them left.
    await listen(audio, 12);
    expect(recovered).toHaveBeenCalledTimes(1);
    await listen(audio, 30);
    expect(recovered).toHaveBeenCalledTimes(2);
  });

  it('resumes a mid-track media pipeline death from the last known position', async () => {
    const { audio, shaka, recovered, fatal } = await playing();
    await listen(audio, 70);
    // A dead MSE pipeline can leave the element reset at 0 with no ready state.
    audio.currentTime = 0;
    audio.readyState = 0;
    audio.bufferedTo = 0;
    shaka.emitError(new fake.ShakaError(2, 3, 3014));
    await settle();
    expect(fatal).not.toHaveBeenCalled();
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(fake.loadedAt).toEqual([0, 70]);
    expect(audio.currentTime).toBe(70);
    // The client's own stream died, so the next song does not start on it again.
    expect(youtube.cooled).toEqual(['VISIONOS']);
  });

  it('does not replay the opening a few times when a cold stream is refused at 3-5s', async () => {
    const { audio, shaka, recovered, fatal } = await playing();
    await listen(audio, 4);
    shaka.emitError(http(403));
    await settle();
    // The position is carried across the empty element, and a refused cold
    // client is left at once instead of replaying its first seconds twice more.
    expect(fake.loadedAt).toEqual([0, 4]);
    expect(youtube.excluded).toEqual(['VISIONOS']);
    expect(audio).toMatchObject({ currentTime: 4, paused: false });
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(fatal).not.toHaveBeenCalled();
  });

  it('replays from the start instead of stopping when a fresh track keeps failing in its first seconds', async () => {
    // Resuming at the 2 s mark is refused by every client, while starting the
    // same song from 0 works — what a listener does by rewinding and pressing Play.
    youtube.resolve = () => {
      youtube.excluded.length = 0;
    };
    fake.loadHook = (startSec) => {
      if (startSec > 0) throw http(403);
    };
    const { audio, recovered, fatal } = await playing();
    await listen(audio, 2);
    fake.player!.emitError(http(403));
    await settle();
    // Listening to it, as a listener would: the replay from 0 plays on, and a
    // playhead that does move is not the silence the watchdog watches for.
    await listen(audio, 40);
    expect(fatal).not.toHaveBeenCalled();
    expect(recovered).toHaveBeenCalled();
    expect(fake.loadedAt.at(-1)).toBe(0);
    expect(audio.paused).toBe(false);
  });

  it('tries the cold restart only once when the track cannot play at all', async () => {
    youtube.resolve = () => {
      youtube.excluded.length = 0;
    };
    const { audio, fatal } = await playing();
    let loadsAtFatal = -1;
    fatal.mockImplementation(() => {
      loadsAtFatal = fake.loadedAt.length;
    });
    fake.loadHook = () => {
      throw http(403);
    };
    await listen(audio, 2);
    fake.player!.emitError(http(403));
    await settle();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(fatal).toHaveBeenCalledTimes(1);
    expect(fake.loadedAt.length).toBe(loadsAtFatal);
  });

  it('ends in an error that knows where it stopped when nothing will serve the track', async () => {
    const { audio, shaka, fatal } = await playing();
    await listen(audio, 40);
    for (let i = 0; i < 12 && !fatal.mock.calls.length; i++) {
      audio.bufferedTo = audio.currentTime;
      shaka.emitError(http(403));
      await vi.advanceTimersByTimeAsync(6000);
    }
    expect(fatal).toHaveBeenCalledTimes(1);
    const [videoId, message, permanent, atSec] = fatal.mock.calls[0]!;
    expect(videoId).toBe('song');
    expect(message).toMatch(/YouTube stopped sending this track/);
    expect(permanent).toBe(false);
    expect(atSec).toBe(40);
    expect(youtube.asked.length).toBeLessThan(15);
  });
});

describe('refused before the first note', () => {
  it('moves on at once instead of waiting for audio that will not come', async () => {
    // Shaka's own load never settles: the init segment came, the first media segment is refused.
    fake.loads.push(() => new Promise(() => undefined));
    const audio = new FakeAudio();
    const engine = new YouTubeEngine(audio as unknown as HTMLAudioElement);
    const loading = engine.load('song');
    await settle();
    fake.player!.emitError(http(403));
    await settle();
    const track = await loading;
    expect(track.client).toBe('VISIONOS');
    expect(youtube.asked).toEqual(['song:VISIONOS@0', 'song:VISIONOS@1']);
  });
});

describe('a connection YouTube takes for a bot', () => {
  beforeEach(() => {
    youtube.resolve = (_client, visitor) => {
      if (visitor !== SIGNED_IN) throw new BotCheckError();
    };
  });

  it('plays as the signed-in listener, which is what YouTube asks for', async () => {
    auth.signedIn = true;
    await playing();
    expect(youtube.asked).toEqual(['song:VISIONOS@0', 'song:VISIONOS@1', `song:VISIONOS@${SIGNED_IN}`]);
  });

  it('is reported as one when nobody is signed in', async () => {
    await expect(playing()).rejects.toBeInstanceOf(BotCheckError);
    expect(youtube.asked).toHaveLength(2);
  });
});

describe('segments that fail in passing', () => {
  it('asks for them again, slower each time, without touching the stream', async () => {
    const { audio, shaka, recovered } = await playing();
    await listen(audio, 20);
    shaka.failSegment(http(503, GOOD_URL, 1));
    await vi.advanceTimersByTimeAsync(1900);
    expect(shaka.retryStreaming).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(shaka.retryStreaming).toHaveBeenCalledTimes(1);
    shaka.failSegment(dropped());
    await vi.advanceTimersByTimeAsync(3900);
    expect(shaka.retryStreaming).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(shaka.retryStreaming).toHaveBeenCalledTimes(2);
    expect(youtube.asked).toHaveLength(1);
    expect(recovered).not.toHaveBeenCalled();
  });

  it('gets new URLs when they keep failing', async () => {
    const { audio, shaka, recovered } = await playing();
    await listen(audio, 20);
    for (let i = 0; i < 6; i++) {
      shaka.failSegment(http(503, GOOD_URL, 1));
      await vi.advanceTimersByTimeAsync(31_000);
    }
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(youtube.asked).toEqual(['song:VISIONOS@0', 'song:VISIONOS@0']);
  });

  it('waits out a lost connection, and goes on the moment it is back', async () => {
    const { audio, shaka, recovered, fatal } = await playing();
    await listen(audio, 20);
    online = false;
    for (let i = 0; i < 20; i++) {
      shaka.failSegment(dropped());
      await vi.advanceTimersByTimeAsync(31_000);
    }
    expect(recovered).not.toHaveBeenCalled();
    expect(fatal).not.toHaveBeenCalled();
    shaka.failSegment(dropped());
    shaka.retryStreaming.mockClear();
    online = true;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(shaka.retryStreaming).toHaveBeenCalledTimes(1);
  });
});

describe('critical empty responses with no HTTP status', () => {
  it('moves off the client before the 60 s wall instead of ignoring them until the watchdog fires', async () => {
    const { audio, shaka, recovered, fatal } = await playing();
    await listen(audio, 20);
    // SABR pre-buffered to the ~60 s wall; every request past it comes back empty.
    audio.bufferedTo = 60;
    for (let i = 0; i < 3; i++) shaka.emitError(emptyResponse());
    await settle();
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(fatal).not.toHaveBeenCalled();
    expect(youtube.excluded).toEqual(['VISIONOS']);
    // The threshold established this client's stream is dead, so the next
    // song does not lead with it again either (see resolver.ts).
    expect(youtube.cooled).toEqual(['VISIONOS']);
    expect(fake.loadedAt).toEqual([0, 20]);
    expect(audio).toMatchObject({ currentTime: 20, paused: false });
  });

  it('fails a starting stream at once instead of waiting 15 s for audio', async () => {
    fake.loads.push(() => new Promise(() => undefined));
    const audio = new FakeAudio();
    const engine = new YouTubeEngine(audio as unknown as HTMLAudioElement);
    const loading = engine.load('song');
    await settle();
    for (let i = 0; i < 3; i++) fake.player!.emitError(emptyResponse());
    await settle();
    const track = await loading;
    expect(track.client).toBe('WEB');
    expect(youtube.asked).toEqual(['song:VISIONOS@0', 'song:WEB@0']);
    // A starting stream that only ever answered empty is dead for the songs
    // after this one too, not just skipped here.
    expect(youtube.cooled).toEqual(['VISIONOS']);
  });

  it('still tolerates a single passing empty response', async () => {
    const { audio, shaka, recovered } = await playing();
    await listen(audio, 20);
    shaka.emitError(emptyResponse());
    await settle();
    expect(recovered).not.toHaveBeenCalled();
    expect(youtube.asked).toHaveLength(1);
    // Below the threshold this is passing turbulence, not a dead stream:
    // no exclusion and no cross-track cooldown.
    expect(youtube.excluded).toEqual([]);
    expect(youtube.cooled).toEqual([]);
  });

  it('delivered through both Shaka error paths leaves no stale segment retry behind', async () => {
    const { audio, shaka, recovered } = await playing();
    await listen(audio, 20);
    audio.bufferedTo = 60;
    for (let i = 0; i < 3; i++) shaka.failSegment(emptyResponse());
    await settle();
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(youtube.excluded).toEqual(['VISIONOS']);
    // Both Shaka paths saw the same empties: counted (and cooled) once.
    expect(youtube.cooled).toEqual(['VISIONOS']);
    await vi.advanceTimersByTimeAsync(3000);
    expect(shaka.retryStreaming).not.toHaveBeenCalled();
  });

  it('does not blame the client for a critical network drop with a URL', async () => {
    online = false;
    const { audio, shaka, recovered } = await playing();
    await listen(audio, 20);
    for (let i = 0; i < 3; i++) shaka.failSegment(criticalNetworkDrop());
    await settle();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(recovered).not.toHaveBeenCalled();
    expect(youtube.excluded).toEqual([]);
    expect(youtube.cooled).toEqual([]);
  });
});

describe('silence that raises no error', () => {
  it('is noticed, and the track goes on from there', async () => {
    const { audio, recovered } = await playing();
    await listen(audio, 45);
    audio.readyState = 2;
    await listen(audio, 10);
    expect(recovered).not.toHaveBeenCalled();
    await listen(audio, 4);
    expect(recovered).toHaveBeenCalledTimes(1);
    expect(fake.loadedAt).toEqual([0, 45]);
    expect(audio.paused).toBe(false);
  });

  it('is left alone while paused', async () => {
    const { audio, recovered } = await playing();
    await listen(audio, 45);
    audio.pause();
    audio.readyState = 2;
    await listen(audio, 60);
    expect(recovered).not.toHaveBeenCalled();
  });
});

describe('the listener during a recovery', () => {
  /** A refusal at 0:50, held between the two streams until [go]. */
  async function between() {
    const held = await playing();
    await listen(held.audio, 50);
    let go = () => {};
    fake.loads.push(() => new Promise<void>((resolve) => (go = resolve)));
    held.shaka.emitError(http(403));
    await settle();
    expect(held.audio).toMatchObject({ readyState: 0, currentTime: 0, paused: true });
    return { ...held, finish: async () => (go(), settle()) };
  }

  it('still sees the track playing where it was', async () => {
    const { engine, finish } = await between();
    expect(engine.betweenStreams()).toEqual({ sec: 50, play: true });
    expect([engine.currentTimeSec(), engine.isPaused()]).toEqual([50, false]);
    await finish();
    expect(engine.betweenStreams()).toBeNull();
  });

  it('can pause it', async () => {
    const { engine, audio, finish } = await between();
    audio.play.mockClear();
    engine.pauseControl();
    await finish();
    expect(audio.play).not.toHaveBeenCalled();
    expect(audio).toMatchObject({ currentTime: 50, paused: true });
  });

  it('can pause it and change their mind', async () => {
    const { engine, audio, finish } = await between();
    engine.pauseControl();
    await engine.playControl();
    await finish();
    expect(audio).toMatchObject({ currentTime: 50, paused: false, muted: false });
  });

  it('can seek', async () => {
    const { engine, audio, finish } = await between();
    engine.seekControl(12);
    await finish();
    expect(audio).toMatchObject({ currentTime: 12, paused: false });
  });

  it('can switch to another track, which nothing about the old one disturbs', async () => {
    const { engine, audio, recovered, fatal, finish } = await between();
    const track = await engine.load('other', { startSec: 0 });
    await finish();
    await listen(audio, 5);
    expect(track.videoId).toBe('other');
    expect(audio.currentTime).toBe(5);
    expect(recovered).not.toHaveBeenCalled();
    expect(fatal).not.toHaveBeenCalled();
    expect(youtube.excluded).toEqual([]);
  });
});
