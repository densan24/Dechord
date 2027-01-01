import { collectGarbage } from '@/lib/gc';
import { SabrStreamingAdapter } from 'googlevideo/sabr-streaming-adapter';
import { buildSabrFormat } from 'googlevideo/utils';
import shaka from 'shaka-player/dist/shaka-player.compiled';
import { Constants, Utils, YT, type Innertube } from 'youtubei.js/web';
import { timed, trackLog } from '../trackLog';
import { resolveLocalDownload, type ResolvedLocalDownload } from '../downloadedStore';
import { botguard } from './botguard';
import { config } from '@/config';
import { desktop } from '@/desktop';
import { ytAuthSnapshot } from '@/extension/useYtAuth';
import {
  clearExclusiveFallbackReason,
  isEligibleAddonStreamForExclusive,
  isExclusiveAudioRequested,
  openExclusivePreparedPayload,
  prepareExclusiveAddonPayload,
  releaseExclusiveSession,
  setActiveExclusivePlayhead,
  startExclusiveForAddon,
} from '@/playback/exclusiveTransport';
import { isLossless, summary } from '@/addons/format';
import { mimeTypeFor, MEDIA_SCHEME, proxied } from '@/addons/media';
import { addonStreamFor, clearAddonLookups, isAddonKey, streamForKey, type ResolvedAddonStream } from '@/addons/resolve';
import { activeAddons, ensureAddonsLoaded, lengthSlackSec, useAddons } from '@/addons/store';
import {
  allowUpgrades,
  beginUpgrade,
  endUpgrade,
  isPinned,
  noteNothingBetter,
  pin,
  refuseUpgrades,
  sameRecording,
  targetDuration,
  unpin,
  upgradesRefused,
  useUpgrades,
  worthSwapping,
} from '@/addons/upgrade';
import { getInnertube, getSignedInnertube } from './innertube';
import { premiumRouteActive } from './premium';
import {
  BotCheckError,
  CLIENT_ATTEMPTS,
  coolClient,
  usesWebPo,
  excludeClient,
  playerRequest,
  UnplayableError,
  type PlayerClientName,
  type ResolvedPlayer,
} from './resolver';
import { freshVisitor, resolveStream, visitorDraws } from './resolveStream';
import { ShakaPlayerAdapter } from './ShakaPlayerAdapter';
import {
  CAPPED_SECONDS,
  EMPTY_RESPONSE_LIMIT,
  isCappedUrl,
  isExpiredUrl,
  kindOfStatus,
  MAX_SEGMENT_RETRIES,
  RecoveryBudget,
  retryDelaySec,
  StallWatchdog,
  type FailureKind,
} from './streamHealth';

/** What the engine knows about the track it loaded. */
export interface LoadedTrack {
  videoId: string;
  title: string;
  author: string;
  durationSec: number;
  /** Largest first. */
  thumbnails: { url: string; width: number; height: number }[];
  /** The YouTube client it streams through, or the addon's name. */
  client: PlayerClientName | string;
  /** Set when an addon serves the audio rather than YouTube. */
  addon: { configId: string; name: string } | null;
  /** The audio format actually selected, e.g. "251 opus 140kbps". */
  format: string;
  /** The same, field by field, for stats for nerds. */
  stream: StreamStats;
  loudnessDb: number | null;
}

/** What stats for nerds shows about the audio stream (the phone's NerdStats.Snapshot). */
export interface StreamStats {
  /** "Opus", "AAC". */
  codec: string | null;
  itag: string | null;
  bitrateKbps: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  /** Lossless addon streams say it; YouTube's never do. */
  bitDepth?: number | null;
  /** "direct" (googlevideo URLs, by range), "SABR", an addon stream, or a local downloaded file. */
  mode: 'direct' | 'SABR' | 'addon' | 'local';
}

/** What the queue knows about a track: enough to find it on an addon. */
export interface TrackMeta {
  title: string;
  artist: string;
  album: string | null;
  durationSec: number | null;
  artworkUrl: string | null;
}

/**
 * With Direct Source Stream on, how long a track waits for the addons before
 * it starts on YouTube (DirectSourceGate.LOOKUP_TIMEOUT_MS). A limit on the
 * wait, not the lookup: it runs on, and swaps in if it lands later.
 */
const LOOKUP_TIMEOUT_MS = 15_000;

export interface LoadOptions {
  startSec?: number;
  autoplay?: boolean;
  /** The queue's metadata for a YouTube Music track: what its addon copy is looked for with. */
  meta?: TrackMeta | null;
  /** In a Listen Together party: Direct Source Stream stays off, as on the phone, so a sync never waits on an addon. */
  inParty?: boolean;
  /** YouTube's own copy only: a revert, or a substitute that broke. */
  youtubeOnly?: boolean;
  /** A music video, heard for its own audio: no addon stands in for it, then or later. */
  isVideo?: boolean;
  /** True when preloading onto the spare deck while another track plays: defers mid-song upgrades until promoted. */
  prefetch?: boolean;
}

/** The engine picking its own track up again after its stream failed. */
interface Resume {
  /** Ask as another visitor first: this one's URLs were refused. */
  newVisitor: boolean;
}

/** One track's addon lookup, shared between the start of playback and its second look. */
interface Lookup {
  promise: Promise<ResolvedAddonStream | null>;
  settled: boolean;
  value: ResolvedAddonStream | null;
}

const targetOf = (meta: TrackMeta) => ({ title: meta.title, artist: meta.artist, album: meta.album, durationSec: meta.durationSec });

/** A music video's picture: a video-only DASH manifest over the same response's direct URLs. */
export interface VideoStream {
  videoId: string;
  manifest: string;
  /** Width over height of the largest rendition, e.g. 16/9. */
  aspect: number;
  /** Every height the response offers, largest first: what the quality switcher lists. */
  heights: number[];
}

/**
 * A square picture is YouTube's art track (a song): the album artwork as a
 * still video. Only a wider picture is a music video worth playing.
 */
const MIN_VIDEO_ASPECT = 1.2;

export type SourceMergeResult = 'merged' | 'cancelled' | 'unavailable' | 'failed';

export class SupersededError extends Error {
  override readonly name = 'SupersededError';
}

/** How long to wait before re-asking after the server sent no media (its backoffs measured 0-2s). */
const RETRY_STREAMING_SECONDS = 2;

/** A run of the same Shaka error within this long is one thing happening, logged once. */
const SHAKA_ERROR_REPEAT_MS = 5000;

/** Waiting longer than this for the first audio means the client's stream isn't going to start. */
const FIRST_AUDIO_TIMEOUT_MS = 15_000;

/** What the listener reads when every way of picking a track up again has run out. */
const STOPPED = 'YouTube stopped sending this track. Press play to try again.';

/** How often the engine looks at the playhead for silence nothing reported (StallWatchdog). */
const HEALTH_CHECK_MS = 1000;

/** With less than this left to play, a lost stream is picked up without waiting any longer. */
const LOW_BUFFER_SEC = 8;

/**
 * YouTube playback in the browser (prompt §5.2): a player request through
 * YouTube.js, then audio only through Shaka, from the response's direct URLs
 * when it has them (VISIONOS does, and that's what plays; see
 * docs/youtube-playback.md) and over SABR through googlevideo otherwise.
 *
 * One engine, one `<audio>` element. Loading a new track supersedes whatever
 * was loading before. A client that fails to stream is excluded for the track
 * and the next one in the walk is tried, at the same position.
 */
export class YouTubeEngine {
  readonly audio: HTMLAudioElement;
  private player: shaka.Player | null = null;
  private adapter: SabrStreamingAdapter | null = null;
  private yt: Innertube | null = null;
  private generation = 0;
  private loading = false;
  private current: { videoId: string; client: PlayerClientName; signed: boolean } | null = null;
  /** How the YouTube track was asked for, so picking it up again asks the same way. */
  private asked: { videoId: string; options: LoadOptions } | null = null;
  private readonly budget = new RecoveryBudget();
  private readonly watchdog = new StallWatchdog();
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** The stream is lost, but there is still audio to hear before it has to be picked up. */
  private pendingRecovery: { why: string; newVisitor: boolean } | null = null;
  /** See [betweenStreams]. */
  private between: { sec: number; play: boolean } | null = null;
  /** Last observed playhead: MSE/media death can reset the element to 0 before recovery reads it. */
  private lastKnownSec = 0;
  /** One clean restart from 0 is allowed when a fresh track fails in its first seconds. */
  private coldRestartTried = false;
  /** Segment requests that failed in a row with nothing new buffered since. */
  private segmentFailures = { count: 0, bufferedTo: 0 };
  /** Critical "Empty response with no redirect information" errors in a row with nothing new buffered. */
  private emptyResponses = { count: 0, bufferedTo: 0 };
  /** The Shaka error just logged, and how many more of it arrived since. */
  private shakaErrorRepeat: { code: number; atMs: number } | null = null;
  /** Ends the wait for a starting stream at once, for an error that settles it. */
  private failStart: ((error: unknown) => void) | null = null;
  /** The response the playing track streams from, when it has direct URLs; the video picture comes from it too. */
  private direct: ResolvedPlayer | null = null;
  /** An addon stream is loaded: Shaka's requests go through dechord-media:// (addons/media.ts). */
  private proxyMedia = false;
  /** The addon stream playing, for recovering from its failure. */
  private addonPlaying: { key: string; meta: TrackMeta | null; retried: boolean } | null = null;
  /** A YouTube Music track playing YouTube's own copy: what a second look searches with, and the bitrate it has to beat. */
  private onYouTube: { videoId: string; meta: TrackMeta; kbps: number | null } | null = null;
  /** A local downloaded audio file is attached directly to this.audio (Shaka detached). */
  private localPlaying = false;
  /** Native Bit-Perfect exclusive playback state when desktop exclusive output drives this deck directly. */
  private exclusiveSession: {
    durationSec: number;
    currentTimeSec: number;
    syncedAtMs: number;
    paused: boolean;
    clockFlowing: boolean;
    hasFlowSignal: boolean;
    sampleRateHz: number;
    bitDepth: number;
    channels: number;
  } | null = null;
  /** Guards against stale pre-seek IPC snapshots snapping the playhead backward right after seekControl(). */
  private lastExclusiveSeek: { atMs: number; sec: number } | null = null;
  /** Cancels any in-flight addon segment download for exclusive mode when superseded or stopped. */
  private exclusiveFetchAbort: AbortController | null = null;
  /** Deferred second look for a track preloaded onto the back deck until it becomes active. */
  private deferredSecondLook: {
    videoId: string;
    meta: TrackMeta;
    kbps: number | null;
    inFlight: Promise<ResolvedAddonStream | null> | null;
  } | null = null;
  /** Stops the loaded track's addon lookup and second look; a new load, a stop, or a revert ends them. */
  private trackAbort: AbortController | null = null;
  private preferredCodecs: string[];

  /** Raised when a track can't be played at all, after every fallback; [atSec] is where it stopped. */
  onFatal: (videoId: string, message: string, permanent: boolean, atSec: number) => void = () => {};
  /** Raised when the engine moved a track to another client mid-playback. */
  onRecovered: (track: LoadedTrack) => void = () => {};
  /** Optional dual-deck equal-power crossfade hook for upgrading seamlessly from normal to lossless. */
  onMergeSource: ((videoId: string, meta: TrackMeta, stream: ResolvedAddonStream) => Promise<SourceMergeResult>) | null = null;

  isExclusiveActive(): boolean {
    return this.exclusiveSession !== null;
  }

  isLoading(): boolean {
    return this.loading;
  }

  /**
   * Set while a lost stream is being swapped for another and the element is
   * empty: where the track goes on from, and whether it plays then. An empty
   * element always says "paused at 0:00" and forgets what it is told, so the
   * controls below keep a pause, a play or a seek here until there is a stream.
   */
  betweenStreams(): { readonly sec: number; readonly play: boolean } | null {
    return this.between;
  }

  currentTimeSec(): number {
    if (!this.exclusiveSession) return this.between?.sec ?? this.audio.currentTime;
    const { currentTimeSec, syncedAtMs, paused, clockFlowing, durationSec } = this.exclusiveSession;
    if (paused || !clockFlowing) return currentTimeSec;
    const elapsed = Math.min(0.25, Math.max(0, (performance.now() - syncedAtMs) / 1000));
    const next = currentTimeSec + elapsed;
    return durationSec > 0 ? Math.min(durationSec, next) : next;
  }

  durationSec(): number {
    if (this.exclusiveSession) return this.exclusiveSession.durationSec;
    return Number.isFinite(this.audio.duration) && this.audio.duration > 0 ? this.audio.duration : 0;
  }

  isPaused(): boolean {
    if (this.exclusiveSession) return this.exclusiveSession.paused;
    return this.between ? !this.between.play : this.audio.paused;
  }

  syncExclusiveSnapshot(snap: { currentTimeSec: number; durationSec: number; paused: boolean; clockFlowing?: boolean }): void {
    if (!this.exclusiveSession) return;
    const now = performance.now();
    if (this.lastExclusiveSeek) {
      const age = now - this.lastExclusiveSeek.atMs;
      if (age < 350 && Math.abs(snap.currentTimeSec - this.lastExclusiveSeek.sec) > 0.35) {
        return;
      }
      if (age >= 350) this.lastExclusiveSeek = null;
    }
    if (snap.durationSec > 0) this.exclusiveSession.durationSec = snap.durationSec;
    this.exclusiveSession.paused = snap.paused;
    if (typeof snap.clockFlowing === 'boolean') {
      this.exclusiveSession.hasFlowSignal = true;
      this.exclusiveSession.clockFlowing = snap.clockFlowing;
    }
    if (snap.paused || !this.exclusiveSession.clockFlowing) {
      this.exclusiveSession.currentTimeSec = snap.currentTimeSec;
      this.exclusiveSession.syncedAtMs = now;
      return;
    }
    // Keep the interpolated playhead monotonic across minor IPC transit jitter so LyricClock stays locked at 1.0x.
    const predicted = this.currentTimeSec();
    const diff = snap.currentTimeSec - predicted;
    if (diff < 0 && diff > -0.045) {
      this.exclusiveSession.currentTimeSec = predicted * 0.85 + snap.currentTimeSec * 0.15;
    } else {
      this.exclusiveSession.currentTimeSec = snap.currentTimeSec;
    }
    this.exclusiveSession.syncedAtMs = now;
  }

  playControl(): Promise<void> {
    if (this.exclusiveSession) {
      this.exclusiveSession.paused = false;
      this.exclusiveSession.syncedAtMs = performance.now();
      return desktop?.exclusiveAudio?.resume() ?? Promise.resolve();
    }
    if (this.between) {
      this.between.play = true;
      return Promise.resolve();
    }
    this.audio.muted = false;
    return this.audio.play();
  }

  pauseControl(): void {
    if (this.exclusiveSession) {
      this.exclusiveSession.currentTimeSec = this.currentTimeSec();
      this.exclusiveSession.syncedAtMs = performance.now();
      this.exclusiveSession.paused = true;
      if (this.exclusiveSession.hasFlowSignal) this.exclusiveSession.clockFlowing = false;
      void desktop?.exclusiveAudio?.pause();
      return;
    }
    if (this.between) this.between.play = false;
    else this.audio.pause();
  }

  seekControl(seconds: number): void {
    const limit = this.durationSec();
    const clamped = Math.max(0, limit > 0 ? Math.min(seconds, limit) : seconds);
    if (this.exclusiveSession) {
      this.exclusiveSession.currentTimeSec = clamped;
      this.exclusiveSession.syncedAtMs = performance.now();
      if (this.exclusiveSession.hasFlowSignal) this.exclusiveSession.clockFlowing = false;
      this.lastExclusiveSeek = { atMs: performance.now(), sec: clamped };
      void desktop?.exclusiveAudio?.seek(clamped);
      this.audio.dispatchEvent(new Event('seeked'));
      return;
    }
    if (this.between) this.between.sec = clamped;
    else this.audio.currentTime = clamped;
  }

  clearExclusiveSession(stopHardware = true): void {
    this.exclusiveFetchAbort?.abort();
    this.exclusiveFetchAbort = null;
    this.lastExclusiveSeek = null;
    if (!this.exclusiveSession) return;
    this.exclusiveSession = null;
    setActiveExclusivePlayhead(null);
    if (stopHardware) void releaseExclusiveSession();
  }

  async clearExclusiveSessionAsync(stopHardware = true): Promise<void> {
    this.exclusiveFetchAbort?.abort();
    this.exclusiveFetchAbort = null;
    this.lastExclusiveSeek = null;
    if (!this.exclusiveSession) return;
    this.exclusiveSession = null;
    setActiveExclusivePlayhead(null);
    if (stopHardware) await releaseExclusiveSession();
  }

  constructor(audio: HTMLAudioElement) {
    this.audio = audio;
    // Opus (itag 251) when the browser can decode it in MSE, AAC (140)
    // otherwise, which is Safari: unsupported, but it must not crash.
    const opus = typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/webm; codecs="opus"');
    this.preferredCodecs = opus ? ['opus', 'mp4a'] : ['mp4a'];
    // Back online: carry on at once rather than when the next backoff ends.
    if (typeof window !== 'undefined') window.addEventListener('online', () => this.retrySegments(0));
  }

  private async ensurePlayer(): Promise<shaka.Player> {
    if (this.player) {
      if (!this.player.getMediaElement()) await this.player.attach(this.audio);
      return this.player;
    }
    shaka.polyfill.installAll();
    if (!shaka.Player.isBrowserSupported()) throw new Error('This browser can’t play YouTube streams (no Media Source Extensions)');
    const player = new shaka.Player();
    player.configure({
      manifest: { disableVideo: true, disableText: true, disableThumbnails: true },
      abr: { enabled: false },
      preferredAudioCodecs: this.preferredCodecs,
      // Based on Kira's streaming settings, with one measured change.
      //
      // The SABR server paces delivery and answers requests past what it's
      // willing to send with no media; Shaka treats those as failures. Kira
      // lets Shaka retry them (8 attempts, exponential backoff), but a Shaka
      // retry re-sends the same request object, and googlevideo builds the
      // SABR body once, in a request filter. So every retry replays a stale
      // body: the old player time and the cold-start PO token minted before
      // the real one was ready (measured: retries a minute later still carried
      // the body built at 0.4s). With no Shaka-level retries, the failure
      // callback restarts streaming instead, which builds a fresh request.
      streaming: {
        bufferingGoal: 45,
        rebufferingGoal: 0.5,
        stallSkip: 0,
        bufferBehind: 30,
        retryParameters: { maxAttempts: 1, baseDelay: 1000, backoffFactor: 1, fuzzFactor: 0.5, timeout: 30_000 },
        // A refusal is handled by asking for fresh URLs (onShakaError);
        // retrying it would only collect more 403s.
        failureCallback: (error: shaka.util.Error) => this.onSegmentFailure(error),
      },
    });
    await player.attach(this.audio);
    // Addon media goes through the desktop app (addons/media.ts); YouTube's never does.
    player.getNetworkingEngine()?.registerRequestFilter((_type, request) => {
      if (this.proxyMedia) request.uris = request.uris.map(proxied);
    });
    player.addEventListener('error', (event) => this.onShakaError((event as unknown as { detail: shaka.util.Error }).detail));
    this.player = player;
    return player;
  }

  /** Pays the cold costs before the first tap (InnerTubeXResolver.warm): the session, the player script, BotGuard. */
  async warm(): Promise<void> {
    this.yt = await getInnertube();
    await botguard.init().catch((error: unknown) => trackLog.w(`BotGuard warm-up failed: ${String(error)}`));
  }

  /**
   * Loads [videoId] and starts it at [startSec]. Resolves once audio is
   * actually flowing; rejects with [UnplayableError] for a settled "no",
   * [SupersededError] if another load replaced this one.
   */
  async load(videoId: string, options: LoadOptions = {}): Promise<LoadedTrack> {
    this.budget.reset();
    this.between = null;
    this.lastKnownSec = 0;
    this.coldRestartTried = false;
    return this.loadTrack(videoId, options, null);
  }

  /** [load], or with [resume] the same track picked up where its stream failed. */
  private async loadTrack(videoId: string, options: LoadOptions, resume: Resume | null): Promise<LoadedTrack> {
    const { startSec = 0, autoplay = true, meta = null, inParty = false, youtubeOnly = false, isVideo = false, prefetch = false } = options;
    const generation = ++this.generation;
    this.loading = true;
    this.failStart = null;
    this.asked = { videoId, options };
    this.watchHealth(false);
    this.abandonTrack();
    const started = performance.now();
    trackLog.i(`loading at ${startSec.toFixed(1)}s`, videoId);
    try {
      await this.clearExclusiveSessionAsync();
      this.checkCurrent(generation);

      if (!youtubeOnly) {
        const local = await resolveLocalDownload(videoId).catch(() => null);
        this.checkCurrent(generation);
        if (local) {
          try {
            return await this.playLocal(videoId, local, meta, startSec, autoplay, generation, started);
          } catch (error) {
            if (error instanceof SupersededError) throw error;
            this.clearLocalAudio();
            if (videoId.startsWith('disk:')) {
              throw new UnplayableError(`Couldn’t play downloaded file (${describe(error)})`);
            }
            trackLog.w(`local file playback failed (${describe(error)}); falling back to stream`, videoId);
          }
        } else if (videoId.startsWith('disk:')) {
          throw new UnplayableError('Downloaded file is missing from Music/Dechord/songs');
        }
      }

      // Tear down any previous native local file before re-attaching Shaka MSE to this.audio.
      this.clearLocalAudio();
      const player = await this.ensurePlayer();
      // An addon row the listener picked: its own stream, nothing else to fall back to.
      if (isAddonKey(videoId)) {
        const resolved = await timed('addon stream', videoId, () => streamForKey(videoId));
        this.checkCurrent(generation);
        if (!resolved) throw new UnplayableError('The addon has no stream for this track');
        return await this.startAddonStream(player, videoId, resolved, meta, startSec, autoplay, generation);
      }
      // A YouTube Music track: its addon copy is looked for from the start
      // (SourceResolver). A track put back on YouTube's own copy isn't.
      const lookup = meta && config.desktop && !youtubeOnly && !isVideo && !isPinned(videoId) ? this.lookUp(meta) : null;
      const exclusiveRequested = await isExclusiveAudioRequested();
      this.checkCurrent(generation);
      const direct = useAddons.getState().directSourceStream && !inParty;
      let addonFailed = false;
      if (lookup && meta && direct) {
        if (exclusiveRequested) {
          // Bit-Perfect mode: play immediately as usual until lossless finishes resolving & buffering,
          // unless the addon copy already answered instantaneously.
          if (lookup.settled && lookup.value) {
            const fromAddon = await this.playAddon(player, videoId, lookup.value, meta, startSec, autoplay, generation, started);
            if (fromAddon) return fromAddon;
            addonFailed = true;
          }
        } else {
          // Direct Source Stream: the addons are waited for, and YouTube is the fallback.
          const resolved = await Promise.race([lookup.promise, sleep(LOOKUP_TIMEOUT_MS).then(() => null)]);
          this.checkCurrent(generation);
          if (resolved) {
            const fromAddon = await this.playAddon(player, videoId, resolved, meta, startSec, autoplay, generation, started);
            if (fromAddon) return fromAddon;
            addonFailed = true;
          } else if (!lookup.settled) {
            trackLog.w(`no addon answered within ${LOOKUP_TIMEOUT_MS / 1000}s; starting on YouTube, still looking`, videoId);
          }
        }
      }
      this.proxyMedia = false;
      this.addonPlaying = null;
      this.yt = await timed('InnerTube session', videoId, getInnertube);
      void botguard.init().catch((error: unknown) => trackLog.w(`BotGuard init failed: ${String(error)}`, videoId));

      const skip = new Set<PlayerClientName>();
      let lastError: unknown = null;
      const draws = visitorDraws(resume !== null);
      if (resume?.newVisitor) {
        this.yt = (await freshVisitor(this.yt, videoId, 'the last one was refused mid-track', draws)) ?? this.yt;
        this.checkCurrent(generation);
      }
      let yt = this.yt;
      let signed = false;
      // YouTube Premium audio: only a signed-in session is offered itag 774
      // (~256 kbps Opus), so ask as the signed-in user first. If that route
      // can't play the track, the anonymous one still can.
      let premiumRoute = premiumRouteActive();
      if (premiumRoute) {
        trackLog.i('YouTube Premium audio: asking signed in', videoId);
        yt = await timed('signed-in InnerTube session', videoId, getSignedInnertube);
        signed = true;
      }
      const leavePremiumRoute = (why: string) => {
        trackLog.w(`YouTube Premium route failed (${why}); asking anonymously`, videoId);
        premiumRoute = false;
        yt = this.yt!;
        signed = false;
        skip.clear();
      };
      for (let attempt = 0; attempt < CLIENT_ATTEMPTS; attempt++) {
        let resolved: ResolvedPlayer;
        try {
          resolved = await timed('player request', videoId, () => resolveStream(yt, videoId, skip, signed, draws));
          // A capped visitor was swapped for another on the way: that one asks from here on.
          if (!signed) yt = this.yt = resolved.yt;
        } catch (error) {
          if (premiumRoute) {
            leavePremiumRoute(describe(error));
            attempt = -1;
            continue;
          }
          // An age gate and a bot check are verdicts on the visitor, not the
          // track: ask again as the signed-in user, through the extension (prompt §5.3).
          const botCheck = error instanceof BotCheckError;
          if (!(botCheck || (error instanceof UnplayableError && error.ageGated)) || signed || !ytAuthSnapshot().signedIn) throw error;
          trackLog.i(`${botCheck ? 'taken for a bot' : 'age-restricted'}; asking again signed in`, videoId);
          yt = await timed('signed-in InnerTube session', videoId, getSignedInnertube);
          signed = true;
          skip.clear();
          attempt = -1;
          continue;
        }
        this.checkCurrent(generation);
        // Direct Source Stream off: whichever answered first plays. An addon
        // that already has the track beats YouTube to the first note.
        if (lookup && meta && !direct && !addonFailed && lookup.value) {
          const fromAddon = await this.playAddon(player, videoId, lookup.value, meta, startSec, autoplay, generation, started);
          if (fromAddon) return fromAddon;
          addonFailed = true;
        }
        const fromSec = resume ? this.placeSec(startSec) : startSec;
        // Nothing past the first megabyte will come from these URLs — about
        // 60 s of quiet audio, and as little as 30 s of a music video's
        // higher-bitrate sound. A recovery must never pick up again on URLs
        // that just cut the track: leave that client and try the next one.
        if (resolved.capped && (resume !== null || fromSec > CAPPED_SECONDS)) {
          lastError = new Error(`${resolved.client}'s URLs stop before ${Math.round(fromSec)}s`);
          trackLog.w(`${describe(lastError)}; trying the next client`, videoId);
          skip.add(resolved.client);
          continue;
        }
        try {
          const track = await this.startStream(player, resolved, startSec, autoplay, generation, resume !== null);
          trackLog.i(
            `playing via ${track.client}, ${track.format}, first audio after ${Math.round(performance.now() - started)}ms`,
            videoId,
          );
          if (meta && config.desktop && !isVideo) {
            this.onYouTube = { videoId, meta, kbps: track.stream.bitrateKbps };
            // Started on less than an addon may have: the second look, with the lookup still running handed over.
            if (lookup && !addonFailed) {
              if (prefetch) {
                this.deferredSecondLook = {
                  videoId,
                  meta,
                  kbps: track.stream.bitrateKbps,
                  inFlight: lookup.promise,
                };
              } else {
                void this.secondLook(videoId, meta, track.stream.bitrateKbps, lookup.promise, false);
              }
            }
          }
          return track;
        } catch (error) {
          if (error instanceof SupersededError) throw error;
          // Switched away mid-start: whatever broke then says nothing about this client.
          this.checkCurrent(generation);
          lastError = error;
          // Refused from the start by a client that needs no token: it's this visitor, not the client.
          if (isRefusal(error) && !signed && !usesWebPo(resolved.client)) {
            const fresh = await freshVisitor(yt, videoId, `${resolved.client} refused the stream`, draws);
            this.checkCurrent(generation);
            if (fresh) {
              yt = this.yt = fresh;
              attempt--;
              continue;
            }
          }
          skip.add(resolved.client);
          excludeClient(videoId, resolved.client, `streaming failed: ${describe(error)}`, resolved.signed);
          if (premiumRoute && attempt === CLIENT_ATTEMPTS - 1) {
            leavePremiumRoute(describe(error));
            attempt = -1;
          }
        }
      }
      throw lastError instanceof Error ? lastError : new Error('No YouTube client could stream this track');
    } catch (error) {
      if (!(error instanceof SupersededError)) {
        trackLog.e(`load failed: ${describe(error)}`, videoId);
      }
      throw error;
    } finally {
      if (generation === this.generation) this.loading = false;
    }
  }

  private checkCurrent(generation: number) {
    if (generation !== this.generation) throw new SupersededError('Replaced by a newer load');
  }

  /** Starts the track's addon lookup. It runs to an answer, whether or not playback waits for it. */
  private lookUp(meta: TrackMeta): Lookup {
    const abort = new AbortController();
    this.trackAbort = abort;
    const lookup: Lookup = { promise: Promise.resolve(null), settled: false, value: null };
    lookup.promise = addonStreamFor(targetOf(meta), abort.signal)
      .catch((error: unknown) => {
        trackLog.w(`addon lookup failed: ${describe(error)}`);
        return null;
      })
      .then((value) => {
        lookup.settled = true;
        lookup.value = abort.signal.aborted ? null : value;
        return lookup.value;
      });
    return lookup;
  }

  /** Ends whatever the last track was still looking for. */
  private abandonTrack() {
    this.trackAbort?.abort();
    this.trackAbort = null;
    this.exclusiveFetchAbort?.abort();
    this.exclusiveFetchAbort = null;
    this.deferredSecondLook = null;
    if (this.onYouTube) endUpgrade(this.onYouTube.videoId);
    this.onYouTube = null;
  }

  /** Starts any deferred mid-song addon upgrade check once a prefetched track starts playing in front. */
  promotePrefetched(): void {
    const pending = this.deferredSecondLook;
    if (!pending) return;
    this.deferredSecondLook = null;
    if (this.onYouTube?.videoId !== pending.videoId) return;
    void this.secondLook(pending.videoId, pending.meta, pending.kbps, pending.inFlight, false);
  }

  /** The addon's copy, played; null when it wouldn't play, so YouTube does (and no second look tries it again). */
  private async playAddon(
    player: shaka.Player,
    videoId: string,
    resolved: ResolvedAddonStream,
    meta: TrackMeta,
    startSec: number,
    autoplay: boolean,
    generation: number,
    started: number,
  ): Promise<LoadedTrack | null> {
    try {
      const track = await this.startAddonStream(player, videoId, resolved, meta, startSec, autoplay, generation);
      trackLog.i(`playing from ${track.client}, ${track.format}, first audio after ${Math.round(performance.now() - started)}ms`, videoId);
      return track;
    } catch (error) {
      if (error instanceof SupersededError) throw error;
      trackLog.w(`${resolved.sourceName} wouldn't play (${describe(error)}); playing from YouTube`, videoId);
      refuseUpgrades(videoId);
      return null;
    }
  }

  /**
   * The second look (QualityUpgrade): a track playing YouTube's own copy is
   * looked for again, and an addon's copy swapped in mid-song when it is the
   * same recording (runtime within the length tolerance of what's playing)
   * and clearly better (worthSwapping). A lossy first upgrade gets one more
   * pass for lossless, with itself as the floor. Each swap is a short break
   * in the audio, so every doubt is a no.
   *
   * [inFlight] is the lookup that lost the race: what it returns is what would
   * have played had it been quicker, so it is waited on rather than repeated.
   *
   * @returns whether a better copy was swapped in.
   */
  private async secondLook(
    videoId: string,
    meta: TrackMeta,
    playingKbps: number | null,
    inFlight: Promise<ResolvedAddonStream | null> | null,
    byHand: boolean,
  ): Promise<boolean> {
    if (!byHand && upgradesRefused(videoId)) return false;
    await ensureAddonsLoaded();
    if (!useAddons.getState().playFromAddons || !activeAddons().length) return false;
    const abort = (this.trackAbort ??= new AbortController());
    let generation = this.generation;
    beginUpgrade(videoId);
    let floor: { kbps: number | null; servedBy: string | null } = { kbps: playingKbps, servedBy: null };
    let swapped = false;
    try {
      for (let pass = 0; pass < 2; pass++) {
        const found = await this.findBetter(videoId, meta, floor, pass === 0 ? inFlight : null, abort.signal);
        if (!found || abort.signal.aborted || generation !== this.generation) return swapped;
        const result = await this.swapIn(videoId, meta, found);
        if (result === 'stopped') return swapped;
        swapped = true;
        if (result === 'merged' || isLossless(found.format) === true) return true;
        generation = this.generation;
        floor = { kbps: found.format.kbps, servedBy: found.configId };
      }
      return swapped;
    } catch (error) {
      trackLog.w(`second look failed: ${describe(error)}`, videoId);
      return swapped;
    } finally {
      endUpgrade(videoId);
    }
  }

  /** A copy that clears the bar against what's playing, or null (QualityUpgrade.lookAgain). */
  private async findBetter(
    videoId: string,
    meta: TrackMeta,
    floor: { kbps: number | null; servedBy: string | null },
    inFlight: Promise<ResolvedAddonStream | null> | null,
    signal: AbortSignal,
  ): Promise<ResolvedAddonStream | null> {
    const dur = this.durationSec();
    const playingSec = dur > 0 ? Math.round(dur) : null;
    const durationSec = targetDuration(meta.durationSec, playingSec);
    const slack = lengthSlackSec();
    const refusal = (candidate: ResolvedAddonStream): string | null => {
      if (!sameRecording(candidate.durationSec, durationSec, slack)) {
        return `runs ${candidate.durationSec ?? '?'}s against ${durationSec ?? '?'}s playing, outside ±${slack}s`;
      }
      if (!worthSwapping(candidate.format, floor.kbps)) return `isn't enough better than ${floor.kbps ?? '?'} kbps`;
      return null;
    };
    let exclude = floor.servedBy;
    if (inFlight) {
      const late = await inFlight;
      if (signal.aborted) return null;
      // It ran to an answer with no time limit: nothing there means nothing to find.
      if (!late) return null;
      const why = refusal(late);
      if (!why) return late;
      trackLog.d(`${late.sourceName}'s ${summary(late.format)} ${why}; asking the others`, videoId);
      exclude = late.configId;
    }
    const fresh = await addonStreamFor({ ...targetOf(meta), durationSec }, signal, { exclude });
    if (signal.aborted) return null;
    if (!fresh) {
      trackLog.d(`no better copy of '${meta.title}' on the addons`, videoId);
      return null;
    }
    const why = refusal(fresh);
    if (why) {
      trackLog.d(`${fresh.sourceName}'s ${summary(fresh.format)} ${why}; keeping what's playing`, videoId);
      return null;
    }
    return fresh;
  }

  /** Loads an already-resolved addon stream onto this engine's deck at [startSec]. */
  async loadAddonStream(
    videoId: string,
    stream: ResolvedAddonStream,
    meta: TrackMeta | null,
    startSec: number,
    autoplay: boolean,
  ): Promise<LoadedTrack> {
    const generation = ++this.generation;
    this.loading = true;
    this.abandonTrack();
    try {
      return await this.startAddonStream(await this.ensurePlayer(), videoId, stream, meta, startSec, autoplay, generation);
    } finally {
      if (generation === this.generation) this.loading = false;
    }
  }

  /** Pre-buffers lossless addon audio while current playback continues, then smoothly transitions into WASAPI Exclusive. */
  private async smoothSwapToExclusive(
    key: string,
    meta: TrackMeta | null,
    stream: ResolvedAddonStream,
    baseGeneration: number,
  ): Promise<boolean> {
    const fetchAbort = new AbortController();
    this.exclusiveFetchAbort = fetchAbort;
    try {
      const payload = await prepareExclusiveAddonPayload(stream, fetchAbort.signal);
      if (this.exclusiveFetchAbort === fetchAbort) this.exclusiveFetchAbort = null;
      if (this.generation !== baseGeneration) return true;

      const wasPlaying = !this.isPaused();
      this.audio.pause();
      const handoffAt = this.currentTimeSec();
      await this.player?.unload();
      this.proxyMedia = false;

      const exclusive = await openExclusivePreparedPayload(
        payload,
        handoffAt,
        wasPlaying,
        () => this.generation === baseGeneration,
      );
      if (this.generation !== baseGeneration) {
        if (exclusive?.ok) void releaseExclusiveSession();
        return true;
      }
      if (!exclusive?.ok) {
        // YouTube's copy is already unloaded: carry on from the same spot on it rather than fall silent.
        trackLog.w(`WASAPI Exclusive transition skipped (${exclusive?.error ?? 'unavailable'}); back on shared audio`, key);
        this.resumeOnYouTube(key, meta, handoffAt, wasPlaying);
        return true;
      }

      this.adapter?.dispose();
      this.adapter = null;
      this.current = null;
      this.direct = null;
      this.onYouTube = null;
      this.addonPlaying = { key, meta, retried: false };

      const nativeState = exclusive.state;
      const durationSec = meta?.durationSec ?? stream.durationSec ?? Math.round(nativeState.durationSec || 0);
      this.exclusiveSession = {
        durationSec: nativeState.durationSec || durationSec,
        currentTimeSec: handoffAt,
        syncedAtMs: performance.now(),
        paused: !wasPlaying,
        clockFlowing: nativeState.clockFlowing ?? true,
        hasFlowSignal: typeof nativeState.clockFlowing === 'boolean',
        sampleRateHz: nativeState.sourceSampleRateHz || stream.format.sampleRateHz || 44100,
        bitDepth: nativeState.sourceBitDepth || stream.format.bitDepth || 16,
        channels: nativeState.sourceChannels || 2,
      };
      setActiveExclusivePlayhead(() => (this.exclusiveSession ? this.currentTimeSec() : null));

      const { format } = stream;
      trackLog.i(`transitioned smoothly to ${stream.sourceName} ${summary(format)} (WASAPI Exclusive) at ${handoffAt.toFixed(1)}s`, key);
      this.onRecovered({
        videoId: key,
        title: meta?.title ?? '',
        author: meta?.artist ?? '',
        durationSec,
        thumbnails: meta?.artworkUrl ? [{ url: meta.artworkUrl, width: 0, height: 0 }] : [],
        client: stream.sourceName,
        addon: { configId: stream.configId, name: stream.sourceName },
        format: summary(format),
        stream: {
          codec: format.codec?.toUpperCase() ?? null,
          itag: null,
          bitrateKbps: format.kbps,
          sampleRateHz: this.exclusiveSession.sampleRateHz,
          channels: this.exclusiveSession.channels,
          bitDepth: this.exclusiveSession.bitDepth,
          mode: 'addon',
        },
        loudnessDb: null,
      });
      return true;
    } catch (error) {
      if (this.exclusiveFetchAbort === fetchAbort) this.exclusiveFetchAbort = null;
      if (error instanceof DOMException && error.name === 'AbortError') return true;
      trackLog.w(`WASAPI Exclusive preload failed (${describe(error)})`, key);
      return false;
    }
  }

  /** Merges or cuts over to [stream] where the track is. Back to YouTube, for good this launch, if it won't play. */
  private async swapIn(videoId: string, meta: TrackMeta, stream: ResolvedAddonStream): Promise<'swapped' | 'merged' | 'stopped'> {
    const preferExclusiveCutover = isEligibleAddonStreamForExclusive(stream) && (await isExclusiveAudioRequested());
    if (preferExclusiveCutover) {
      const transitioned = await this.smoothSwapToExclusive(videoId, meta, stream, this.generation);
      if (transitioned) return this.exclusiveSession ? 'merged' : 'stopped';
    }
    if (this.onMergeSource) {
      const merged = await this.onMergeSource(videoId, meta, stream);
      if (merged === 'merged') {
        this.onYouTube = null;
        return 'merged';
      }
      if (merged === 'cancelled') return 'stopped';
      if (merged === 'failed') {
        refuseUpgrades(videoId);
        return 'stopped';
      }
    }

    const at = this.currentTimeSec();
    const wasPlaying = !this.isPaused();
    const generation = ++this.generation;
    this.loading = true;
    trackLog.i(`upgrading to ${summary(stream.format)} from ${stream.sourceName} at ${at.toFixed(1)}s`, videoId);
    try {
      const track = await this.startAddonStream(await this.ensurePlayer(), videoId, stream, meta, at, wasPlaying, generation);
      this.onRecovered(track);
      return 'swapped';
    } catch (error) {
      if (error instanceof SupersededError) return 'stopped';
      trackLog.w(`the upgrade to ${stream.sourceName} wouldn't play (${describe(error)}); back to YouTube`, videoId);
      refuseUpgrades(videoId);
      this.resumeOnYouTube(videoId, meta, at, wasPlaying);
      return 'stopped';
    } finally {
      if (generation === this.generation) this.loading = false;
    }
  }

  /** The same track from YouTube's own copy, where it was. */
  private resumeOnYouTube(videoId: string, meta: TrackMeta | null, at: number, wasPlaying: boolean) {
    this.load(videoId, { startSec: at, autoplay: wasPlaying, meta, youtubeOnly: true })
      .then((track) => this.onRecovered(track))
      .catch((failure: unknown) => {
        if (failure instanceof SupersededError) return;
        void this.stop();
        this.onFatal(videoId, describe(failure), failure instanceof UnplayableError, at);
      });
  }

  /**
   * "Upgrade quality" (PlaybackService.upgradeQualityNow): the playing track,
   * on YouTube's own copy, looked for again now. Clears a revert and a broken
   * upgrade, and asks the addons afresh rather than replaying cached answers.
   *
   * @returns whether a better copy was swapped in; null when there's nothing to look for.
   */
  async upgradeNow(): Promise<boolean | null> {
    const on = this.onYouTube;
    if (!on || this.loading || useUpgrades.getState().upgrading.includes(on.videoId)) return null;
    unpin(on.videoId);
    allowUpgrades(on.videoId);
    clearAddonLookups();
    trackLog.i('upgrade asked for by hand', on.videoId);
    const swapped = await this.secondLook(on.videoId, on.meta, on.kbps, null, true);
    if (!swapped) noteNothingBetter(on.videoId);
    return swapped;
  }

  /**
   * "Revert to original": the playing substitute back to YouTube's own
   * upload, where it is, and kept there (no lookup or second look) until the
   * listener asks for an upgrade.
   */
  revertToOriginal(): boolean {
    const playing = this.addonPlaying;
    if (!playing || isAddonKey(playing.key) || this.loading) return false;
    pin(playing.key);
    trackLog.i('reverted to the original by hand', playing.key);
    this.resumeOnYouTube(playing.key, playing.meta, this.currentTimeSec(), !this.isPaused());
    return true;
  }

  /**
   * An addon's stream through Shaka: a DASH or HLS manifest, or a plain file
   * (src= on the element). Every request goes through dechord-media:// on
   * the desktop app. Refused when it's far shorter than the recording: an
   * addon's 30-second preview under a full-length row.
   */
  private async startAddonStream(
    player: shaka.Player,
    key: string,
    resolved: ResolvedAddonStream,
    meta: TrackMeta | null,
    startSec: number,
    autoplay: boolean,
    generation: number,
  ): Promise<LoadedTrack> {
    await this.clearExclusiveSessionAsync();
    this.checkCurrent(generation);
    await player.unload();
    this.adapter?.dispose();
    this.adapter = null;
    this.current = null;
    this.direct = null;
    // The addon's dechord-media:// needs a plugin of its own; http/https are
    // registered at FALLBACK so the SABR dispatcher (PREFERRED, ShakaPlayerAdapter)
    // keeps them for the decks that are streaming.
    for (const scheme of ['http', 'https', MEDIA_SCHEME]) {
      shaka.net.NetworkingEngine.registerScheme(scheme, shaka.net.HttpFetchPlugin.parse, shaka.net.NetworkingEngine.PluginPriority.FALLBACK);
    }
    this.proxyMedia = true;
    this.onYouTube = null;
    this.addonPlaying = { key, meta, retried: this.addonPlaying?.key === key ? this.addonPlaying.retried : false };
    // Keep preloaded/paused decks muted during MSE/Shaka attach & seek so buffer init cannot click on startup.
    this.audio.muted = !autoplay;

    // Go directly into Bit-Perfect exclusive hardware output (URL or assembled DASH/HLS) when enabled,
    // bypassing intermediate shared Shaka Hi-Res loading/crossfades.
    const wantExclusive = isEligibleAddonStreamForExclusive(resolved) && (await isExclusiveAudioRequested());
    if (wantExclusive) {
      this.checkCurrent(generation);
      const fetchAbort = new AbortController();
      this.exclusiveFetchAbort = fetchAbort;
      try {
        const exclusive = await startExclusiveForAddon(
          resolved,
          startSec,
          autoplay,
          () => this.generation === generation,
          fetchAbort.signal,
        );
        if (this.exclusiveFetchAbort === fetchAbort) this.exclusiveFetchAbort = null;
        if (this.generation !== generation) {
          if (exclusive?.ok) void releaseExclusiveSession();
          throw new SupersededError('Replaced by a newer load');
        }
        if (exclusive?.ok) {
          this.proxyMedia = false;
          const nativeState = exclusive.state;
          const durationSec = meta?.durationSec ?? resolved.durationSec ?? Math.round(nativeState.durationSec || 0);
          this.exclusiveSession = {
            durationSec: nativeState.durationSec || durationSec,
            currentTimeSec: startSec,
            syncedAtMs: performance.now(),
            paused: !autoplay,
            clockFlowing: nativeState.clockFlowing ?? true,
            hasFlowSignal: typeof nativeState.clockFlowing === 'boolean',
            sampleRateHz: nativeState.sourceSampleRateHz || resolved.format.sampleRateHz || 44100,
            bitDepth: nativeState.sourceBitDepth || resolved.format.bitDepth || 16,
            channels: nativeState.sourceChannels || 2,
          };
          setActiveExclusivePlayhead(() => (this.exclusiveSession ? this.currentTimeSec() : null));
          const { format } = resolved;
          return {
            videoId: key,
            title: meta?.title ?? '',
            author: meta?.artist ?? '',
            durationSec,
            thumbnails: meta?.artworkUrl ? [{ url: meta.artworkUrl, width: 0, height: 0 }] : [],
            client: resolved.sourceName,
            addon: { configId: resolved.configId, name: resolved.sourceName },
            format: summary(format),
            stream: {
              codec: format.codec?.toUpperCase() ?? null,
              itag: null,
              bitrateKbps: format.kbps,
              sampleRateHz: this.exclusiveSession.sampleRateHz,
              channels: this.exclusiveSession.channels,
              bitDepth: this.exclusiveSession.bitDepth,
              mode: 'addon',
            },
            loudnessDb: null,
          };
        }
        if (exclusive?.error) {
          trackLog.w(`WASAPI Exclusive skipped (${exclusive.error}); falling back to shared audio`, key);
        }
      } catch (err) {
        if (err instanceof SupersededError) throw err;
        trackLog.w(`WASAPI Exclusive preload failed (${describe(err)}); falling back to Shaka`, key);
      }
    }

    // Keep preloaded/paused decks muted during MSE/Shaka attach & seek so buffer init cannot click on startup.
    // Unmuted again once it's loaded (and paused): AutoMix and the crossfades play a preloaded deck themselves.
    this.audio.muted = !autoplay;
    try {
      await timed(`${resolved.sourceName} load`, key, () =>
        player.load(proxied(resolved.url), startSec, mimeTypeFor(resolved.transport, resolved.format.codec)),
      );
    } finally {
      this.audio.muted = false;
    }
    this.checkCurrent(generation);

    const length = Number.isFinite(this.audio.duration) && this.audio.duration > 0 ? this.audio.duration : player.seekRange().end;
    const expected = meta?.durationSec ?? resolved.durationSec;
    if (expected && length > 0 && length < expected - lengthSlackSec()) {
      await player.unload();
      throw new Error(`the stream is ${Math.round(length)}s, too short for a ${expected}s recording (a preview?)`);
    }

    // A manifest offering several renditions: the richest one.
    const variants = player.getVariantTracks();
    const best = [...variants].sort((a, b) => (b.audioBandwidth ?? b.bandwidth) - (a.audioBandwidth ?? a.bandwidth))[0];
    if (best && !best.active) player.selectVariantTrack(best, true);
    const variant = best ?? variants.find((t) => t.active) ?? null;

    if (autoplay) {
      this.audio.muted = false;
      await this.audio.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          trackLog.w('autoplay was blocked by the browser; waiting for a tap', key);
        } else throw error;
      });
    }
    await this.firstAudio(generation);

    const { format } = resolved;
    return {
      videoId: key,
      title: meta?.title ?? '',
      author: meta?.artist ?? '',
      durationSec: expected ?? Math.round(length),
      thumbnails: meta?.artworkUrl ? [{ url: meta.artworkUrl, width: 0, height: 0 }] : [],
      client: resolved.sourceName,
      addon: { configId: resolved.configId, name: resolved.sourceName },
      format: summary(format),
      stream: {
        codec: format.codec?.toUpperCase() ?? codecName(variant?.audioCodec ?? null),
        itag: null,
        bitrateKbps: format.kbps ?? (variant ? Math.round((variant.audioBandwidth ?? variant.bandwidth) / 1000) || null : null),
        sampleRateHz: format.sampleRateHz ?? variant?.audioSamplingRate ?? null,
        channels: variant?.channelsCount ?? null,
        bitDepth: format.bitDepth,
        mode: 'addon',
      },
      loudnessDb: null,
    };
  }

  /**
   * The addon stream stopped mid-track (an expired URL, a CDN refusing): a
   * picked addon row asks its addon once more for a fresh URL; a YouTube
   * track carries on from YouTube where it stopped.
   */
  private recoverAddon(error: shaka.util.Error) {
    const playing = this.addonPlaying;
    if (!playing || this.loading || error.severity !== shaka.util.Error.Severity.CRITICAL) return;
    trackLog.w(`addon stream failed: ${describe(error)}`, playing.key);
    const resumeAt = this.audio.currentTime;
    const wasPlaying = !this.audio.paused;
    const picked = isAddonKey(playing.key);
    if (picked && playing.retried) {
      this.addonPlaying = null;
      void this.stop();
      this.onFatal(playing.key, describe(error), false, resumeAt);
      return;
    }
    this.addonPlaying = picked ? { ...playing, retried: true } : null;
    // A substitute that broke isn't offered again this launch (refuseUpgrades).
    if (!picked) refuseUpgrades(playing.key);
    const reload: Promise<LoadedTrack> = picked
      ? streamForKey(playing.key, { fresh: true }).then(async (resolved) => {
          if (!resolved) throw new UnplayableError('The addon has no stream for this track');
          const generation = ++this.generation;
          return this.startAddonStream(await this.ensurePlayer(), playing.key, resolved, playing.meta, resumeAt, wasPlaying, generation);
        })
      : this.load(playing.key, { startSec: resumeAt, autoplay: wasPlaying, meta: playing.meta, youtubeOnly: true });
    reload
      .then((track) => this.onRecovered(track))
      .catch((failure: unknown) => {
        if (failure instanceof SupersededError) return;
        void this.stop();
        this.onFatal(playing.key, describe(failure), failure instanceof UnplayableError, resumeAt);
      });
  }

  private async startStream(
    player: shaka.Player,
    resolved: ResolvedPlayer,
    startSec: number,
    autoplay: boolean,
    generation: number,
    resuming: boolean,
  ): Promise<LoadedTrack> {
    const { videoId, client, info, signed } = resolved;
    await this.clearExclusiveSessionAsync();
    this.checkCurrent(generation);
    clearExclusiveFallbackReason();
    // Picked up again: what was buffered played on while the new URLs were
    // fetched, and the listener may have sought or paused meanwhile.
    if (resuming) {
      this.between ??= this.audio.readyState > 0 ? { sec: this.audio.currentTime, play: !this.audio.paused } : { sec: startSec, play: autoplay };
      startSec = this.between.sec;
      autoplay = this.between.play;
    }
    await player.unload();
    this.adapter?.dispose();
    this.adapter = null;
    this.current = { videoId, client, signed };
    this.direct = null;
    this.proxyMedia = false;
    this.addonPlaying = null;
    // Keep preloaded/paused decks muted during MSE/Shaka attach & seek so buffer init cannot click on startup.
    this.audio.muted = !autoplay;

    const direct = hasDirectAudio(info);
    const manifest = direct ? await this.directManifest(resolved) : await this.sabrManifest(player, resolved);
    this.checkCurrent(generation);
    const mode = direct ? 'direct' : 'SABR';

    // A refusal can come at any point from here to the first audio, and none
    // of the waits below ends on one: play() in particular stays pending for
    // as long as no data comes, which left the track on "loading" for good.
    let fail: (error: unknown) => void = () => {};
    const refused = new Promise<never>((_, reject) => (fail = reject));
    refused.catch(() => undefined);
    this.failStart = fail;

    await Promise.race([
      timed(`${client} ${mode} load`, videoId, () =>
        player.load(`data:application/dash+xml;base64,${btoa(manifest)}`, startSec, 'application/dash+xml'),
      ),
      refused,
    ]);
    this.checkCurrent(generation);
    const selected = this.selectAudio(player);
    const format = `${selected.label} ${mode}`;
    if (direct) this.direct = resolved;

    // The element holds a stream again, and with it its own position and play state.
    const between = this.between;
    this.between = null;
    if (between) {
      if (Math.abs(between.sec - startSec) > 0.05) this.audio.currentTime = between.sec;
      autoplay = between.play;
      this.audio.muted = !autoplay;
    }

    const starting: Promise<unknown>[] = [this.firstAudio(generation), refused];
    if (autoplay) {
      this.audio.muted = false;
      const playing = this.audio.play().catch((error: unknown) => {
        // Autoplay without a gesture is refused; the track is loaded and the
        // play button will start it.
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          trackLog.w('autoplay was blocked by the browser; waiting for a tap', videoId);
          return;
        }
        // Paused before the first note. That is the listener's doing, not the stream's.
        if (error instanceof DOMException && error.name === 'AbortError') return;
        throw error;
      });
      starting[0] = Promise.all([playing, starting[0]]);
    }
    await Promise.race(starting);
    this.checkCurrent(generation);
    this.failStart = null;
    this.watchHealth(true);

    const basic = info.basic_info;
    return {
      videoId,
      title: basic.title ?? '',
      author: basic.author ?? '',
      durationSec: basic.duration ?? Math.round(player.seekRange().end),
      thumbnails: [...(basic.thumbnail ?? [])]
        .map((t) => ({ url: t.url, width: t.width, height: t.height }))
        .sort((a, b) => b.width - a.width),
      client,
      addon: null,
      format,
      stream: { ...selected.stats, mode },
      loudnessDb: info.player_config?.audio_config?.loudness_db ?? null,
    };
  }

  /**
   * A plain DASH manifest over the response's own audio URLs, which Shaka
   * fetches by byte range. This is how Android plays YouTube: InnerTubeX runs
   * with SABR off and plays the direct URLs a client like VISIONOS returns.
   * YouTube.js deciphers each URL (signature and n parameter) with the player
   * script while rendering the manifest.
   */
  private async directManifest({ videoId, client, info }: ResolvedPlayer): Promise<string> {
    // A FALLBACK plugin for what the SABR dispatcher does not claim; a plain
    // manifest's requests are tagged by no session, so they land here.
    for (const scheme of ['http', 'https']) {
      shaka.net.NetworkingEngine.registerScheme(
        scheme,
        shaka.net.HttpFetchPlugin.parse,
        shaka.net.NetworkingEngine.PluginPriority.FALLBACK,
      );
    }
    // BotGuard clients attach the streaming token to every media URL, as
    // InnerTubeX does on Android (`pot`, bound to the videoId).
    const pot = usesWebPo(client) ? await botguard.mint(videoId) : undefined;
    return info.toDash({
      format_filter: (format) => format.has_video || !format.has_audio,
      url_transformer: (url) => {
        if (pot) url.searchParams.set('pot', pot);
        return url;
      },
      manifest_options: { include_thumbnails: false },
    });
  }

  /**
   * The playing track's picture, if it's a music video: its video-only
   * renditions from the same response, as a DASH manifest for a second,
   * muted player. Null for a song (YouTube's square art track), for a track
   * that streams over SABR, and while nothing is loaded.
   *
   * [height] keeps only the renditions of that height, which is how a picked
   * quality is held: Shaka would otherwise drop every codec but the preferred
   * one (StreamUtils.chooseCodecsAndFilterManifest), and YouTube's H.264
   * ladder stops at 1080p, so 1440p and 2160p are only reachable with the
   * manifest cut down to them.
   */
  async videoStream(height: number | null = null, maxHeight: number | null = null): Promise<VideoStream | null> {
    const resolved = this.direct;
    if (!resolved) return null;
    const { videoId, client, info } = resolved;
    const pictures = (info.streaming_data?.adaptive_formats ?? []).filter(
      (f) => f.has_video && !f.has_audio && f.width && f.height && (f.url || f.signature_cipher || f.cipher),
    );
    const largest = pictures.sort((a, b) => b.width! * b.height! - a.width! * a.height!)[0];
    if (!largest || largest.width! / largest.height! < MIN_VIDEO_ASPECT) return null;
    const heights = [...new Set(pictures.map((f) => f.height!))].sort((a, b) => b - a);
    let wanted = height !== null && heights.includes(height) ? height : null;
    if (wanted === null && maxHeight !== null && heights.length > 0) {
      const capped = heights.filter((h) => h <= maxHeight);
      wanted = capped.length > 0 ? capped[0]! : heights[heights.length - 1]!;
    }
    const pot = usesWebPo(client) ? await botguard.mint(videoId) : undefined;
    const manifest = await info.toDash({
      // YouTube.js drops the formats this returns true for.
      format_filter: (format) => !format.has_video || format.has_audio || (wanted !== null && format.height !== wanted),
      url_transformer: (url) => {
        if (pot) url.searchParams.set('pot', pot);
        return url;
      },
      manifest_options: { include_thumbnails: false },
    });
    return { videoId, manifest, aspect: largest.width! / largest.height!, heights };
  }

  /** The SABR session: googlevideo's adapter in front of Shaka (Kira, googlevideo's example). */
  private async sabrManifest(player: shaka.Player, { videoId, client, info, yt }: ResolvedPlayer): Promise<string> {
    const streaming = info.streaming_data!;
    const sessionClient = yt.session.context.client;
    // Kira and googlevideo's example describe the session's own client here.
    const adapter = new SabrStreamingAdapter({
      playerAdapter: new ShakaPlayerAdapter(),
      clientInfo: {
        osName: sessionClient.osName,
        osVersion: sessionClient.osVersion,
        clientName: parseInt(Constants.CLIENT_NAME_IDS[sessionClient.clientName as keyof typeof Constants.CLIENT_NAME_IDS]),
        clientVersion: sessionClient.clientVersion,
      },
    });

    // The GVS token is bound to the videoId. A cold-start token answers at
    // once and the real one is minted in the background, so a VOD never
    // waits on BotGuard (Kira).
    const coldStart = await botguard.coldStartToken(videoId);
    let webPoToken: string | undefined;
    let minting = false;
    adapter.onMintPoToken(async () => {
      if (!webPoToken && !minting) {
        minting = true;
        void botguard.mint(videoId).then((token) => {
          webPoToken = token;
          minting = false;
        });
      }
      return webPoToken ?? coldStart;
    });

    adapter.onReloadPlayerResponse(async (reloadContext) => {
      trackLog.d(`SABR asked for a fresh player response (${client})`, videoId);
      const response = await playerRequest(yt, videoId, client, reloadContext);
      const reloaded = new YT.VideoInfo([response], yt.actions, Utils.generateRandomString(16));
      adapter.setStreamingURL(await yt.session.player!.decipher(reloaded.streaming_data?.server_abr_streaming_url));
      adapter.setUstreamerConfig(
        (reloaded.player_config ?? info.player_config)?.media_common_config.media_ustreamer_request_config
          ?.video_playback_ustreamer_config,
      );
    });

    adapter.attach(player);
    this.adapter = adapter;

    adapter.setStreamingURL(await yt.session.player!.decipher(streaming.server_abr_streaming_url));
    adapter.setUstreamerConfig(info.player_config?.media_common_config.media_ustreamer_request_config?.video_playback_ustreamer_config);
    adapter.setServerAbrFormats(streaming.adaptive_formats.map(buildSabrFormat));

    return info.toDash({
      manifest_options: { is_sabr: true, captions_format: 'vtt', include_thumbnails: false },
    });
  }

  /** Picks Opus 251 (else AAC 140): the preferred codec's highest bitrate, avoiding DRC renditions. */
  private selectAudio(player: shaka.Player): { label: string; stats: Omit<StreamStats, 'mode'> } {
    const tracks = player.getVariantTracks().filter((t) => !/drc/i.test(t.originalAudioId ?? ''));
    const statsOf = (t: shaka.extern.Track) => ({
      codec: codecName(t.audioCodec),
      itag: (t.originalAudioId ?? '').split('-')[0] || null,
      bitrateKbps: Math.round((t.audioBandwidth ?? t.bandwidth) / 1000) || null,
      sampleRateHz: t.audioSamplingRate,
      channels: t.channelsCount,
    });
    for (const codec of this.preferredCodecs) {
      const best = tracks
        .filter((t) => t.audioCodec?.startsWith(codec))
        .sort((a, b) => (b.audioBandwidth ?? b.bandwidth) - (a.audioBandwidth ?? a.bandwidth))[0];
      if (best) {
        if (!best.active) player.selectVariantTrack(best, true);
        const itag = (best.originalAudioId ?? '').split('-')[0];
        return { label: `${itag} ${codec} ${Math.round((best.audioBandwidth ?? best.bandwidth) / 1000)}kbps`, stats: statsOf(best) };
      }
    }
    const active = player.getVariantTracks().find((t) => t.active);
    return active
      ? { label: `${active.originalAudioId} ${active.audioCodec}`, stats: statsOf(active) }
      : { label: 'unknown', stats: { codec: null, itag: null, bitrateKbps: null, sampleRateHz: null, channels: null } };
  }

  /** Resolves once the element has data to play, or rejects after the timeout. */
  private firstAudio(generation: number): Promise<void> {
    const audio = this.audio;
    if (audio.readyState >= (HTMLMediaElement.HAVE_FUTURE_DATA ?? 3)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const settle = () => {
        clearTimeout(timer);
        audio.removeEventListener('canplay', done);
      };
      const done = () => {
        settle();
        if (generation !== this.generation) reject(new SupersededError('Replaced by a newer load'));
        else resolve();
      };
      const timer = setTimeout(() => {
        settle();
        reject(new Error(`no audio within ${FIRST_AUDIO_TIMEOUT_MS / 1000}s`));
      }, FIRST_AUDIO_TIMEOUT_MS);
      audio.addEventListener('canplay', done);
    });
  }

  /**
   * Shaka gave up on something. A refused stream (HTTP 401/403, or stream
   * protection saying a token is required), a URL that is gone and a dead
   * media pipeline all need new URLs; anything else is the server's pacing or
   * a passing failure, which [onSegmentFailure] retries.
   */
  private onShakaError(error: shaka.util.Error) {
    if (this.addonPlaying) return this.recoverAddon(error);
    const current = this.current;
    const line = `Shaka error ${error.code} (severity ${error.severity}): ${describe(error)}`;
    const refused = isRefusal(error);
    const gone = failureKind(error) === 'gone';
    const mediaDeath = isMediaDeath(error);
    // Critical empty responses (Shaka 1002, no HTTP status) are a fatal answer
    // from this client, not passing pacing: Windows sat silent for ~60 s while
    // Shaka spewed them, and the watchdog then retried the very same client.
    // Leave that client after a few in a row, or fail a starting load at once.
    if (isEmptyResponse(error) && !isOffline()) {
      const failures = this.emptyResponses;
      const bufferedTo = this.bufferedToSec();
      if (bufferedTo > failures.bufferedTo + 0.5 || bufferedTo < failures.bufferedTo - 0.5) failures.count = 0;
      failures.bufferedTo = bufferedTo;
      if (++failures.count >= EMPTY_RESPONSE_LIMIT) {
        failures.count = 0;
        const why = 'empty responses from this stream';
        trackLog.w(`${line}; ${why}; ${this.whereabouts()}`, current?.videoId ?? null);
        // The threshold establishes this client's stream is dead (fatal empty
        // answers, nothing new buffered), which is about the client, not this
        // track — the same verdict as a media death below. Cool it cross-track
        // so a following song does not lead with the client that just went
        // silent (the Windows shape: WEB dies, MWEB recovers the song, then
        // MWEB itself starts answering nothing). Ordinary SABR pacing never
        // reaches this branch: it is recoverable, counted in onSegmentFailure,
        // and a single critical empty is tolerated above.
        if (current) coolClient(current.client, why, current.signed);
        if (this.loading) return this.failStart?.(new Error(why));
        if (current) return this.recover(why, false, true);
      }
      return;
    }
    // A dead MSE pipeline fires the same error dozens of times a second (a
    // Windows log, 2026-12-31: ~60 3014s in one burst). One line says what
    // happened; a wall of repeats only buries the next thing that matters.
    // Only the line is skipped: every error is still acted on below.
    const repeat = this.shakaErrorRepeated(error.code);
    if (!refused && !gone && !mediaDeath) {
      if (!repeat) trackLog.d(line, current?.videoId ?? null);
      return;
    }
    if (!repeat) trackLog.w(`${line}; ${this.whereabouts()}`, current?.videoId ?? null);
    // SABR's refusals arrive marked recoverable, and nothing retried them: the
    // buffer ran out and the track sat silent. A refusal is one whatever its severity.
    if (!gone && !refused && error.severity !== shaka.util.Error.Severity.CRITICAL) return;
    // Still waiting for the first audio: that load moves on now, not when its wait runs out.
    if (this.loading) return this.failStart?.(error);
    if (!current) return;
    // An expired URL (paused for hours) only needs asking again; any other refusal is about this visitor.
    const newVisitor = refused && !usesWebPo(current.client) && !current.signed && !isExpiredUrl(uriOf(error));
    const why = isCappedUrl(uriOf(error)) ? 'this visitor’s URLs stop after about a minute' : describe(error);
    // Media pipeline death (e.g. Shaka 3014/3016) can leave the element at 0s/readyState 0.
    // Reusing the same broken SABR/client path often loops; force a client move and keep lastKnownSec.
    // The client's own stream is what died (not this track being refused), so the
    // songs after this one must not start on it and die at the same second.
    if (mediaDeath) coolClient(current.client, why, current.signed);
    this.recover(why, newVisitor, mediaDeath);
  }

  /** True when this exact error code was already logged a moment ago (see [onShakaError]). */
  private shakaErrorRepeated(code: number): boolean {
    const now = Date.now();
    const last = this.shakaErrorRepeat;
    if (last && last.code === code && now - last.atMs < SHAKA_ERROR_REPEAT_MS) {
      last.atMs = now;
      return true;
    }
    this.shakaErrorRepeat = { code, atMs: now };
    return false;
  }

  /** A segment request failed in a way that may pass: ask again, slower each time, then with new URLs. */
  private onSegmentFailure(error: shaka.util.Error) {
    // The SABR adapter's fatal (critical) empty response is handled by
    // onShakaError; don't also count it as a passing segment failure or arm a
    // stale retry timer. A recoverable empty answer is pacing until the
    // adapter-branch count below says nothing has been buffered for a while.
    if (isEmptyResponse(error) || isRefusal(error) || failureKind(error) === 'gone') return;
    // Addon streams keep their own rule (recoverAddon).
    if (this.addonPlaying) {
      this.player?.retryStreaming(RETRY_STREAMING_SECONDS);
      return;
    }
    const bufferedTo = this.bufferedToSec();
    const failures = this.segmentFailures;
    if (bufferedTo > failures.bufferedTo + 0.5 || bufferedTo < failures.bufferedTo - 0.5) failures.count = 0;
    failures.bufferedTo = bufferedTo;
    failures.count++;
    // SABR paces delivery by answering with no media, which Shaka calls a
    // failure; a little of that is normal (a Windows log, 2026-12-31: after
    // picking a track up on MWEB over SABR, every request came back "Empty
    // response with no redirect information" for eleven minutes, retried
    // every 3.3 s and never once recovered — the track sat silent for good).
    // Pacing ends with media arriving and the buffer growing, which resets the
    // count; a run of them with nothing new buffered is a lost stream, and is
    // picked up again like any other. Deliberately not cooled here: this
    // recovery may be same-client fresh URLs, so it does not establish that
    // the client itself is dead — only the fatal-empty threshold above (and
    // media deaths) do that.
    if (this.adapter) {
      trackLog.w(
        `SABR segment ${failures.count} in a row answered with nothing (${describe(error)}); ${this.whereabouts()}`,
        this.current?.videoId ?? null,
      );
      if (failures.count > MAX_SEGMENT_RETRIES && !isOffline() && !this.loading) {
        failures.count = 0;
        this.recover(`SABR kept answering with nothing: ${describe(error)}`, false);
        return;
      }
      this.player?.retryStreaming(RETRY_STREAMING_SECONDS);
      return;
    }
    const status = statusOf(error);
    const wait = retryDelaySec(failures.count, status, headerOf(error, 'retry-after'));
    trackLog.w(
      `segment ${failures.count} in a row failed (${describe(error)}); ${isOffline() ? 'offline, ' : ''}again in ${wait}s; ${this.whereabouts()}`,
      this.current?.videoId ?? null,
    );
    if (failures.count > MAX_SEGMENT_RETRIES && !isOffline() && !this.loading) {
      failures.count = 0;
      this.recover(`segments kept failing: ${describe(error)}`, false);
      return;
    }
    this.retrySegments(wait);
  }

  /**
   * Lets Shaka ask again for the segment it stopped at, in [delaySec]. The wait
   * is ours rather than Shaka's: once it has a retry scheduled it ignores an
   * earlier one, and coming back online must not sit out a long backoff.
   */
  private retrySegments(delaySec: number) {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.current && !this.adapter && this.player?.getMediaElement()) this.player.retryStreaming(0.1);
    }, delaySec * 1000);
  }

  /**
   * Picks the track up where it is, on fresh URLs. What is already buffered
   * plays on while they are fetched. Bounded by [RecoveryBudget]; the track
   * the listener has since switched to is never touched (loadTrack's generation).
   */
  private recover(why: string, newVisitor: boolean, forceNextClient = false) {
    const current = this.current;
    const asked = this.asked;
    if (!current || !asked || this.loading) return;
    // The last recovery didn't hold. There is no hurry while there is audio
    // left to hear, so the next one waits for the end of it: that spaces out
    // what YouTube is asked, and never cuts off sound the listener already has.
    const bufferedAhead = this.bufferedToSec() - this.audio.currentTime;
    if (this.budget.struggling && bufferedAhead > LOW_BUFFER_SEC) {
      if (!this.pendingRecovery) trackLog.d(`stream lost again (${why}); playing what is buffered first`, current.videoId);
      this.pendingRecovery ??= { why, newVisitor };
      return;
    }
    this.pendingRecovery = null;
    // One recovery at a time: later errors from the same stream are echoes.
    this.current = null;
    const atSec = this.placeSec(this.audio.currentTime);
    const play = !this.audio.paused;
    // Hold the position before Shaka empties the element: an empty element
    // reports 0:00, which would replay the first few seconds on each recovery.
    this.between ??= { sec: atSec, play };
    this.lastKnownSec = Math.max(this.lastKnownSec, atSec);
    const deadMidTrack = this.audio.currentTime < 0.05 && this.audio.readyState <= 1 && this.lastKnownSec > COLD_RESTART_SEC;
    const step = this.budget.next((atSec < COLD_RESTART_SEC && !deadMidTrack) || forceNextClient);
    trackLog.w(`stream lost (${why}); ${step === 'same-client' ? 'asking for fresh URLs' : step}; ${this.whereabouts()}`, current.videoId);
    if (step === 'give-up') return this.giveUp(current.videoId, new Error(STOPPED), atSec);
    if (step === 'next-client') excludeClient(current.videoId, current.client, why, current.signed);
    this.resume(asked, { startSec: atSec, autoplay: play }, { newVisitor: newVisitor && step === 'same-client' });
  }

  private resume(asked: { videoId: string; options: LoadOptions }, at: { startSec: number; autoplay: boolean }, how: Resume) {
    // Keep any seek or play/pause the listener made while the URLs were being fetched.
    const position = this.placeSec(at.startSec);
    const play = this.between ? this.between.play : at.autoplay;
    this.between = { sec: position, play };
    // YouTube's own copy again, whatever the addons were still looking for: a recovery isn't the time to change source.
    const options: LoadOptions = { ...asked.options, ...at, startSec: position, autoplay: play, youtubeOnly: true };
    const loading = this.loadTrack(asked.videoId, options, how);
    const generation = this.generation;
    loading
      .then((track) => {
        trackLog.i(`picked up at ${this.audio.currentTime.toFixed(1)}s via ${track.client}`, asked.videoId);
        this.onRecovered(track);
      })
      .catch((failure: unknown) => {
        if (failure instanceof SupersededError || generation !== this.generation) return;
        const currentSec = this.placeSec(at.startSec);
        if (failure instanceof UnplayableError) return this.giveUp(asked.videoId, failure, currentSec);
        // The connection may be what's wrong. Try again after a while, or once it's back.
        const step = isOffline() ? 'same-client' : this.budget.next(currentSec < COLD_RESTART_SEC);
        if (step === 'give-up') return this.giveUp(asked.videoId, new Error(STOPPED), currentSec);
        const retryAt = { startSec: currentSec, autoplay: this.between?.play ?? at.autoplay };
        this.between = { sec: retryAt.startSec, play: retryAt.autoplay };
        void whenOnline(RESUME_RETRY_MS).then(() => {
          if (generation === this.generation) this.resume(asked, retryAt, { newVisitor: false });
        });
      });
  }

  /** Where the track is, also while its element is empty; [fallbackSec] when nothing knows better. */
  private placeSec(fallbackSec: number): number {
    if (this.between) return this.between.sec;
    const current = this.audio.readyState > 0 ? this.audio.currentTime : 0;
    if (current > 0.05) return current;
    return Math.max(fallbackSec, this.lastKnownSec);
  }

  private giveUp(videoId: string, failure: unknown, fallbackSec: number) {
    const atSec = this.placeSec(fallbackSec);
    const asked = this.asked;
    // A track that keeps failing in its first seconds may be stuck on a refused
    // URL or a position no client will serve. Before telling the listener it
    // stopped (which needs a manual rewind and press of Play), give it one clean
    // run from 0, the way picking the song again would.
    if (
      asked &&
      atSec < COLD_RESTART_SEC &&
      !isOffline() &&
      !(failure instanceof UnplayableError) &&
      !this.coldRestartTried
    ) {
      this.coldRestartTried = true;
      this.between = null;
      this.current = null;
      this.budget.reset();
      trackLog.w('stream kept failing in its first seconds; replaying from the start', videoId);
      const loading = this.loadTrack(videoId, { ...asked.options, startSec: 0, autoplay: true, youtubeOnly: true }, null);
      const generation = this.generation;
      loading
        .then((track) => this.onRecovered(track))
        .catch((error: unknown) => {
          if (error instanceof SupersededError || generation !== this.generation) return;
          this.giveUp(videoId, error, 0);
        });
      return;
    }
    void this.stop();
    this.onFatal(videoId, describe(failure), failure instanceof UnplayableError, atSec);
  }

  private bufferedToSec(): number {
    const { buffered } = this.audio;
    return buffered && buffered.length ? buffered.end(buffered.length - 1) : 0;
  }

  /** For the log: enough to tell a cut-off stream from a slow one after the fact. */
  private whereabouts(): string {
    const { currentTime, readyState, paused } = this.audio;
    return `at ${currentTime.toFixed(1)}s, buffered to ${this.bufferedToSec().toFixed(1)}s, readyState ${readyState}${paused ? ', paused' : ''}`;
  }

  /** Watches the playhead while a YouTube stream is loaded, for silence that raised no error. */
  private watchHealth(on: boolean) {
    if (this.healthTimer !== null) clearInterval(this.healthTimer);
    this.healthTimer = null;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.pendingRecovery = null;
    this.watchdog.reset();
    this.segmentFailures = { count: 0, bufferedTo: 0 };
    this.emptyResponses = { count: 0, bufferedTo: 0 };
    if (!on) return;
    let lastSec = this.audio.currentTime;
    this.healthTimer = setInterval(() => {
      const { currentTime, paused, ended } = this.audio;
      const heard = currentTime - lastSec;
      lastSec = currentTime;
      if (currentTime > 0.05) this.lastKnownSec = currentTime;
      // A seek is not listening.
      if (heard > 0 && heard < 5) this.budget.heard(heard);
      if (!this.current || this.loading) return;
      if (this.pendingRecovery) return this.recover(this.pendingRecovery.why, this.pendingRecovery.newVisitor);
      // "Playing" is the listener's intent and the connection, not what the
      // element claims about its buffer: a frozen playhead on an element that
      // still reports readyState 4 is exactly the silence this catches.
      const playing = !paused && !ended && !isOffline();
      if (this.watchdog.look({ now: Date.now(), positionSec: currentTime, playing })) {
        this.recover('no audio is arriving', false);
      }
    }, HEALTH_CHECK_MS);
  }

  private clearLocalAudio(): void {
    if (!this.localPlaying) return;
    this.localPlaying = false;
    this.audio.muted = false;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  /** Plays a locally saved file directly through Chromium's media engine with Shaka detached cleanly. */
  private async playLocal(
    videoId: string,
    local: ResolvedLocalDownload,
    meta: TrackMeta | null,
    startSec: number,
    autoplay: boolean,
    generation: number,
    started: number,
  ): Promise<LoadedTrack> {
    if (this.player) {
      await this.player.unload();
      if (this.player.getMediaElement()) await this.player.detach();
    }
    this.checkCurrent(generation);
    this.adapter?.dispose();
    this.adapter = null;
    this.current = null;
    this.direct = null;
    this.proxyMedia = false;
    this.addonPlaying = null;
    this.onYouTube = null;

    this.clearLocalAudio();
    this.localPlaying = true;
    const audio = this.audio;
    audio.muted = !autoplay;

    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        if (generation !== this.generation) reject(new SupersededError('Replaced by a newer load'));
        else resolve();
      };
      const onError = () => {
        cleanup();
        const code = audio.error?.code;
        reject(new Error(code ? `media error ${code}` : 'failed to load downloaded audio'));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`local audio timed out after ${FIRST_AUDIO_TIMEOUT_MS / 1000}s`));
      }, FIRST_AUDIO_TIMEOUT_MS);
      const cleanup = () => {
        clearTimeout(timer);
        audio.removeEventListener('loadedmetadata', onLoaded);
        audio.removeEventListener('error', onError);
      };
      audio.addEventListener('loadedmetadata', onLoaded);
      audio.addEventListener('error', onError);
      audio.src = local.url;
      audio.load();
    });
    this.checkCurrent(generation);

    const mediaDuration = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration) : 0;
    const durationSec = mediaDuration || local.meta?.track.durationSec || meta?.durationSec || 0;
    if (startSec > 0 && (!durationSec || startSec < durationSec)) {
      audio.currentTime = startSec;
    }
    // Loaded and (if not autoplaying) paused: unmuted now, as AutoMix and the crossfades play a preloaded deck themselves.
    audio.muted = false;

    if (autoplay) {
      await audio.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          trackLog.w('autoplay was blocked by the browser; waiting for a tap', videoId);
        } else throw error;
      });
    }
    await this.firstAudio(generation);

    const extCodecMap: Record<string, string> = {
      flac: 'FLAC',
      m4a: 'AAC',
      mp4: 'AAC',
      aac: 'AAC',
      alac: 'ALAC',
      mp3: 'MP3',
      opus: 'Opus',
      ogg: 'Vorbis',
      wav: 'PCM',
      webm: 'Opus',
    };
    const codec = extCodecMap[local.ext.toLowerCase()] ?? local.ext.toUpperCase();
    const bitrateKbps =
      local.meta?.sizeBytes && durationSec > 0
        ? Math.round((local.meta.sizeBytes * 8) / (durationSec * 1000)) || null
        : null;
    const format = [codec, bitrateKbps ? `${bitrateKbps}kbps` : null].filter(Boolean).join(' ');
    const artwork = local.meta?.track.thumbnail ?? meta?.artworkUrl ?? null;

    trackLog.i(`playing local .${local.ext} after ${Math.round(performance.now() - started)}ms`, videoId);

    return {
      videoId,
      title: local.meta?.track.title || meta?.title || '',
      author: local.meta?.track.artists.map((a) => a.name).join(', ') || meta?.artist || '',
      durationSec,
      thumbnails: artwork ? [{ url: artwork, width: 0, height: 0 }] : [],
      client: 'Local Storage',
      addon: null,
      format,
      stream: {
        codec,
        itag: null,
        bitrateKbps,
        sampleRateHz: codec === 'FLAC' || codec === 'ALAC' ? 44100 : null,
        channels: 2,
        bitDepth: codec === 'FLAC' || codec === 'ALAC' ? 16 : null,
        mode: 'local',
      },
      loudnessDb: null,
    };
  }

  /** Stops the loaded track cleanly without leaving an audio element playing. */
  async stop(): Promise<void> {
    this.generation++;
    this.abandonTrack();
    this.watchHealth(false);
    this.between = null;
    this.asked = null;
    this.current = null;
    this.direct = null;
    this.addonPlaying = null;
    await this.clearExclusiveSessionAsync();
    this.audio.muted = false;
    await this.player?.unload();
    this.clearLocalAudio();
    const hadAdapter = this.adapter !== null;
    this.adapter?.dispose();
    this.adapter = null;
    if (hadAdapter) {
      // Shaka's scheme registry is the page's, and the SABR dispatcher owns
      // http/https; this only makes sure a FALLBACK is there for anything the
      // dispatcher does not claim (the addon scheme, a plain manifest).
      for (const scheme of ['http', 'https', MEDIA_SCHEME]) {
        shaka.net.NetworkingEngine.registerScheme(scheme, shaka.net.HttpFetchPlugin.parse, shaka.net.NetworkingEngine.PluginPriority.FALLBACK);
      }
    }
    collectGarbage();
  }
}

/** The codec under its usual name rather than its RFC 6381 string (the phone's codecLabel). */
function codecName(codec: string | null): string | null {
  if (!codec) return null;
  if (codec.startsWith('opus')) return 'Opus';
  if (codec.startsWith('mp4a')) return 'AAC';
  if (codec.startsWith('ec-3')) return 'E-AC-3';
  if (codec.startsWith('ac-3')) return 'AC-3';
  return codec.toUpperCase();
}

/** Whether the response carries audio URLs to fetch directly (VISIONOS does; the web clients only offer SABR). */
function hasDirectAudio(info: YT.VideoInfo): boolean {
  return !!info.streaming_data?.adaptive_formats.some((f) => f.has_audio && !f.has_video && (f.url || f.signature_cipher || f.cipher));
}

/** The HTTP status a Shaka network error carries, or null when no answer came. */
function statusOf(error: shaka.util.Error): number | null {
  if (error.code !== shaka.util.Error.Code.BAD_HTTP_STATUS) return null;
  const status: unknown = error.data?.[1];
  return typeof status === 'number' ? status : null;
}

function uriOf(error: shaka.util.Error): string | null {
  const uri: unknown = error.data?.[0];
  return typeof uri === 'string' ? uri : null;
}

function headerOf(error: shaka.util.Error, name: string): string | null {
  if (error.code !== shaka.util.Error.Code.BAD_HTTP_STATUS) return null;
  return (error.data?.[3] as Record<string, string> | undefined)?.[name] ?? null;
}

function failureKind(error: shaka.util.Error): FailureKind {
  return kindOfStatus(statusOf(error));
}

/** googlevideo saying no to this client, as opposed to pacing or a network blip. */
function isRefusal(error: unknown): boolean {
  if (!(error instanceof shaka.util.Error)) return false;
  if (failureKind(error) === 'refused') return true;
  // The adapter's "Server streaming error": stream protection status 3, a token is required.
  return error.code === shaka.util.Error.Code.HTTP_ERROR && error.data?.[0] === 'Server streaming error';
}

/** The SABR adapter's fatal "Empty response with no redirect information", distinct from network fetch failures. */
function isEmptyResponse(error: shaka.util.Error): boolean {
  return (
    error.code === shaka.util.Error.Code.HTTP_ERROR &&
    error.severity === shaka.util.Error.Severity.CRITICAL &&
    uriOf(error) === 'Empty response with no redirect information'
  );
}

/**
 * The media pipeline is dead, not pacing: MSE refused an append or the media
 * element itself errored. This is what an unattested SABR stream looks like
 * once stream protection upgrades mid-track — the first segments buffer,
 * later ones are refused, and the element dies with 3014/3016 spam while
 * retryStreaming (a network-level retry) cannot repair an append. Like a
 * refusal, the track has to move on to the next client, where one without
 * WebPO requirements can stream the direct URLs by byte range.
 */
function isMediaDeath(error: shaka.util.Error): boolean {
  const code = (shaka.util.Error.Code as unknown as Record<string, number>).MEDIA_SOURCE_OPERATION_FAILED;
  const threw = (shaka.util.Error.Code as unknown as Record<string, number>).MEDIA_SOURCE_OPERATION_THREW;
  const video = (shaka.util.Error.Code as unknown as Record<string, number>).VIDEO_ERROR;
  return (
    error.code === code ||
    error.code === threw ||
    error.code === video ||
    error.code === 3014 ||
    error.code === 3015 ||
    error.code === 3016
  );
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Between attempts to pick a track up when even asking for its URLs failed. */
const RESUME_RETRY_MS = 5_000;
/** Past this, a failure is a mid-song stream problem, not a cold start that can be replayed from 0. */
const COLD_RESTART_SEC = 15;

/** Waits [ms], or while offline until the connection is back. */
async function whenOnline(ms: number): Promise<void> {
  if (!isOffline()) return sleep(ms);
  await new Promise<void>((resolve) => window.addEventListener('online', () => resolve(), { once: true }));
}

function describe(error: unknown): string {
  if (error instanceof shaka.util.Error) {
    const detail = error.data?.[1];
    const status = typeof detail === 'number' ? ` HTTP ${detail}` : detail instanceof Error ? ` (${detail.message})` : '';
    const uri = typeof error.data?.[0] === 'string' ? ` ${error.data[0].slice(0, 80)}` : '';
    return `Shaka ${error.code}${status}${uri}`;
  }
  return error instanceof Error ? error.message : String(error);
}
