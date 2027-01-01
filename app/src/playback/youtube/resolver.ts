import type { ApiResponse, Innertube, YT } from 'youtubei.js/web';
import { config } from '@/config';
import { withTimeout } from '@/lib/withTimeout';
import { trackLog } from '../trackLog';
import { botguard } from './botguard';
import { isCappedUrl } from './streamHealth';

/**
 * Which identity asks YouTube for a track, in order (prompt §5.2 step 5,
 * following StreamResolver.kt / InnerTubeXResolver.kt).
 *
 * InnerTubeX's automatic catalog leads with VISIONOS, then the TV clients,
 * then WEB_REMIX and the other web clients. Measured from a browser-shaped
 * request (text/plain, Chrome UA, 2026-10-15): VISIONOS, YTMUSIC (YouTube.js's
 * name for WEB_REMIX), WEB and MWEB all answer OK with a SABR URL; TV answers
 * "The page needs to be reloaded" and WEB_EMBEDDED "This video is unavailable",
 * so those two are left out. googlevideo's own SABR example uses VISIONOS.
 */
export const CLIENT_ORDER = ['WEB', 'MWEB', 'VISIONOS', 'TV'] as const;
export type PlayerClientName = (typeof CLIENT_ORDER)[number];

/**
 * The BotGuard (WebPO) clients. As on Android (PoTokenGenerator /
 * InnerTubeX's WEB_BOTGUARD provider), they get two tokens: one bound to the
 * session's visitor data for the player request, and one bound to the
 * videoId for the stream. VISIONOS and TV don't take them.
 */
const WEBPO_CLIENTS: ReadonlySet<PlayerClientName> = new Set(['WEB', 'MWEB']);

export function usesWebPo(client: PlayerClientName): boolean {
  return WEBPO_CLIENTS.has(client);
}

/** The player-request token for [client], or undefined for a client that doesn't take one. */
async function playerRequestToken(yt: Innertube, client: PlayerClientName): Promise<string | undefined> {
  if (!WEBPO_CLIENTS.has(client)) return undefined;
  const visitorData = yt.session.context.client.visitorData;
  if (!visitorData) return undefined;
  return botguard.mint(decodeURIComponent(visitorData));
}

/** StreamResolver: how many clients are worth trying for one track. */
export const CLIENT_ATTEMPTS = 4;
/** InnerTubeXResolver.EXCLUDE_MS: a client that refused a track sits out for this long. */
const EXCLUDE_MS = 10 * 60_000;
/** StreamResolver.UNPLAYABLE_TTL_MS: a settled "no" isn't asked again for this long. */
const UNPLAYABLE_TTL_MS = 10 * 60_000;
const MAX_REMEMBERED = 64;

/**
 * A track no client will play, for a reason that will read the same in ten
 * seconds: an age gate, a region block, a takedown. Its own type so callers
 * can tell it from a failure worth retrying (StreamResolver's
 * PermanentlyUnplayableException).
 */
export class UnplayableError extends Error {
  override readonly name = 'UnplayableError';

  /** An age gate, which a signed-in request may get past (prompt §5.3). */
  readonly ageGated: boolean;

  constructor(message: string, ageGated = false) {
    super(message);
    this.ageGated = ageGated;
  }
}

/**
 * YouTube takes the connection for a bot: a shared or hosting address, a VPN.
 * It says nothing about the track, so it is never remembered against it.
 * Signing in is what YouTube asks for, so a signed-in request may get past.
 */
export class BotCheckError extends Error {
  override readonly name = 'BotCheckError';

  constructor() {
    super('YouTube is turning this connection away as a suspected bot. Try another network, turn off any VPN, or wait a while.');
  }
}

/** A client answered OK, with a stream to play (direct URLs, a SABR URL, or both). */
export interface ResolvedPlayer {
  videoId: string;
  client: PlayerClientName;
  info: YT.VideoInfo;
  /** The instance that asked, which SABR's reload requests must use too. */
  yt: Innertube;
  /** Asked as the signed-in user, through the extension. */
  signed: boolean;
  /** Its direct URLs only serve about the first minute (streamHealth.ts); another visitor's may serve it all. */
  capped: boolean;
}

/**
 * Whether any URL a tokenless client handed out belongs to the capped
 * experiment. The cap applies to the visitor's whole player response, so a
 * mark on a video rendition means the audio rendition is cut too; checking
 * only audio-only formats missed responses where the mark appeared elsewhere.
 */
function hasCappedAudio(client: PlayerClientName, info: YT.VideoInfo): boolean {
  if (usesWebPo(client)) return false;
  return !!info.streaming_data?.adaptive_formats.some(
    (f) => (f.has_audio || f.has_video) && (isCappedUrl(f.url) || isCappedUrl(f.signature_cipher) || isCappedUrl(f.cipher)),
  );
}

// ---- Verdicts and exclusions ----------------------------------------------------

// Verdicts and exclusions are kept per identity: what YouTube refuses a
// visitor it may serve the signed-in user, and the other way round.
const unplayable = new Map<string, { reason: string; at: number; ageGated: boolean }>();
const excluded = new Map<string, Map<PlayerClientName, number>>();
/**
 * Clients whose own stream just died — in the media pipeline (Shaka
 * 3014/3016: MSE refused an append), or by answering fatal empty responses
 * (Shaka 1002) until the engine's threshold established the stream was dead
 * — rather than being refused at the player request. That is about the
 * client's stream, not the track, so it outlasts the track: a Windows log
 * (2026-12-31) died at 5.6 s on signed-in WEB four songs in a row, each time
 * picked up by signed-in MWEB, because "skip it for this track" forgot it by
 * the next song. Kept per identity, as [excluded] is.
 */
const cooled = new Map<string, Map<PlayerClientName, number>>();
/** A client cooled by a media death sits out this long: a handful of songs, not the session. */
const COOLDOWN_MS = 10 * 60_000;

const keyOf = (videoId: string, signed: boolean) => (signed ? `${videoId}#signed` : videoId);
const identityOf = (signed: boolean) => (signed ? 'signed' : 'anonymous');

function knownVerdict(videoId: string, signed: boolean): { reason: string; ageGated: boolean } | null {
  const key = keyOf(videoId, signed);
  const verdict = unplayable.get(key);
  if (!verdict) return null;
  if (Date.now() - verdict.at < UNPLAYABLE_TTL_MS) return verdict;
  unplayable.delete(key);
  return null;
}

export function unplayableReason(videoId: string, signed = false): string | null {
  return knownVerdict(videoId, signed)?.reason ?? null;
}

function rememberUnplayable(videoId: string, signed: boolean, reason: string, ageGated: boolean) {
  if (unplayable.size > MAX_REMEMBERED) unplayable.clear();
  unplayable.set(keyOf(videoId, signed), { reason, at: Date.now(), ageGated });
  trackLog.w(`not playable${signed ? ' signed in' : ''}: ${reason}; not asking again for 10 minutes`, videoId);
}

/** Records that [client] failed [videoId], so the next walk skips it for a while. */
export function excludeClient(videoId: string, client: PlayerClientName, why: string, signed = false) {
  trackLog.w(`${client}${signed ? ' (signed in)' : ''} refused: ${why}; skipping it for this track`, videoId);
  const key = keyOf(videoId, signed);
  let entries = excluded.get(key);
  if (!entries) {
    if (excluded.size > MAX_REMEMBERED) excluded.clear();
    entries = new Map();
    excluded.set(key, entries);
  }
  entries.set(client, Date.now() + EXCLUDE_MS);
}

/**
 * Records that [client]'s own stream died (a media death, or a thresholded
 * run of fatal empty responses) — not that the track was refused, and not
 * ordinary SABR pacing — so the walks for the songs after it do not start
 * there and die at the same second. [signed] because the signed-in and
 * anonymous walks are answered quite differently (StreamResolver.onSessionChanged).
 */
export function coolClient(client: PlayerClientName, why: string, signed = false) {
  const identity = identityOf(signed);
  let entries = cooled.get(identity);
  if (!entries) {
    entries = new Map();
    cooled.set(identity, entries);
  }
  const now = Date.now();
  // A dying pipeline reports the same death over and over (and a deferred
  // recovery can report it again when the buffer runs out): refresh the
  // sit-out silently instead of logging the same death every time.
  if ((entries.get(client) ?? 0) > now) {
    entries.set(client, now + COOLDOWN_MS);
    return;
  }
  trackLog.w(`${client}${signed ? ' (signed in)' : ''} stream died (${why}); not leading with it for 10 minutes`);
  entries.set(client, now + COOLDOWN_MS);
}

/** Clients sitting out for this identity right now. */
function cooling(signed: boolean, now: number): ReadonlySet<PlayerClientName> {
  const entries = cooled.get(identityOf(signed));
  const out = new Set<PlayerClientName>();
  if (!entries) return out;
  for (const [client, until] of entries) {
    if (until <= now) entries.delete(client);
    else out.add(client);
  }
  return out;
}

/** Debug override (Debug page): localStorage "dechord:debug:clients" = "YTMUSIC,WEB". */
export const DEBUG_CLIENTS_KEY = 'dechord:debug:clients';

/**
 * Platforms that can reach googlevideo themselves (the desktop app's header
 * rules, the Android MediaProxy) lead with the direct-URL client, the way
 * Anora — the native BitChord port — does: it plays VISIONOS/ANDROID_VR
 * direct URLs with no SABR and no BotGuard at all, and ships doing it.
 * SABR-first on these platforms dragged the BotGuard mint and the Shaka
 * media pipeline into every tap, where one stalled session left the track
 * loading forever. WEB/MWEB stay as fallbacks for tracks VISIONOS refuses.
 * The browser keeps WEB first: it cannot fetch googlevideo directly (CORS),
 * so SABR is its only path.
 */
/**
 * TV (TVHTML5) is the last direct-URL client. VISIONOS is faster and needs no
 * player-script decoding of TV's device fields, but when a visitor lands in
 * the token experiment (52227522) googlevideo cuts its URLs after about the
 * first megabyte — roughly 30 s of a music video's audio, 60 s of a quieter
 * track. TVHTML5 streams have not shown that cap, so when every fresh VISIONOS
 * visitor is cut Dechord can still play the whole track instead of stopping
 * part-way through.
 */
const DIRECT_FIRST_ORDER: readonly PlayerClientName[] = ['VISIONOS', 'WEB', 'MWEB', 'TV'];

function clientOrder(): readonly PlayerClientName[] {
  const forced = localStorage.getItem(DEBUG_CLIENTS_KEY)
    ?.split(',')
    .map((c) => c.trim())
    .filter((c): c is PlayerClientName => (CLIENT_ORDER as readonly string[]).includes(c));
  if (forced?.length) return forced;
  if (config.desktop || config.native) return DIRECT_FIRST_ORDER;
  return CLIENT_ORDER;
}

/**
 * Signed in, the web clients go first: they are the ones YouTube accepts the
 * SAPISIDHASH session on, and the phone plays age-restricted tracks the same
 * way (WEB_REMIX with cookies, InnerTubeX). VISIONOS and TV follow in case
 * the session is honoured there too.
 */
const SIGNED_ORDER: readonly PlayerClientName[] = ['WEB', 'MWEB', 'VISIONOS', 'TV'];

export function clientsFor(videoId: string, signed = false): PlayerClientName[] {
  const entries = excluded.get(keyOf(videoId, signed));
  const now = Date.now();
  const order = signed ? SIGNED_ORDER : clientOrder();
  const open = order.filter((client) => {
    const until = entries?.get(client);
    return until === undefined || until <= now;
  });
  // Every client sitting out would leave the track dead for ten minutes
  // however often it is tapped; asking them all again is the better answer.
  if (!open.length) return [...order];
  // A client whose stream just died moves to the back rather than out: it is
  // still there if the others refuse this track.
  const cool = cooling(signed, now);
  return [...open.filter((client) => !cool.has(client)), ...open.filter((client) => cool.has(client))];
}

/** Signing in or out changes what YouTube will serve; old verdicts don't apply (StreamResolver.onSessionChanged). */
export function onSessionChanged() {
  unplayable.clear();
  excluded.clear();
  cooled.clear();
}

// ---- The player request ------------------------------------------------------

/**
 * Asks [client] for [videoId]'s player response. The parameters follow
 * googlevideo's example; `reloadPlaybackContext` is set when the SABR server
 * asks for a fresh response mid-stream.
 *
 * No `adPlaybackContext`. Kira sends `{ pyv: true }`, and with it YouTube
 * mints streams that googlevideo cuts off after ~1.3 MB, about 70s of audio
 * (measured 2026-10-15: 4 of 4 VISIONOS URLs refused a range past that point
 * with it, 0 of 4 without; the browser saw the same wall over SABR).
 */
/**
 * Every await inside a player request is network-bound (the WebPO mint's
 * BotGuard setup, then the POST itself) and none of them times out on its own:
 * a stalled connection used to leave the track on "loading" forever — and the
 * shared BotGuard init made it every later track's stall too. Bound the whole
 * request; the caller's per-client catch excludes the client and moves on.
 */
const PLAYER_REQUEST_TIMEOUT_MS = 15_000;

export async function playerRequest(
  yt: Innertube,
  videoId: string,
  client: PlayerClientName,
  reloadPlaybackContext?: unknown,
): Promise<ApiResponse> {
  return withTimeout(
    (async () => {
      const poToken = await playerRequestToken(yt, client);
      return yt.actions.execute('/player', {
        ...(poToken && { serviceIntegrityDimensions: { poToken } }),
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
        client,
        playbackContext: {
          contentPlaybackContext: { signatureTimestamp: yt.session.player?.signature_timestamp },
          ...(reloadPlaybackContext !== undefined && { reloadPlaybackContext }),
        },
      });
    })(),
    PLAYER_REQUEST_TIMEOUT_MS,
    `player request timed out (${client})`,
  );
}

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Why a playability status is a verdict on the track rather than on the client, or null if it isn't. */
const AGE_GATE = /confirm your age|age-restricted|inappropriate for some users/;
/** "Sign in to confirm you’re not a bot", under the same LOGIN_REQUIRED as an age gate. */
const BOT_CHECK = /not a bot/;

function permanentReason(status: string | undefined, reason: string | undefined, signedIn: boolean): string | null {
  const text = (reason ?? '').toLowerCase();
  if (AGE_GATE.test(text)) {
    return signedIn
      ? 'YouTube won’t serve this age-restricted track to this account. Check the account’s age is verified on YouTube.'
      : config.native
        ? 'This track is age-restricted, and YouTube only plays those signed in.'
        : 'This track is age-restricted. Sign in to YouTube Music in this browser to play it.';
  }
  if (/country|region/.test(text)) return 'This track isn’t available in your country';
  if (/private/.test(text)) return 'This track is private';
  if (/terminated/.test(text)) return 'The channel behind this track was terminated';
  if (/premium/.test(text)) return 'This track needs YouTube Music Premium';
  if (status === 'ERROR' && /removed|no longer available|does not exist/.test(text)) return 'This track was removed from YouTube';
  return null;
}

/**
 * Walks the clients until one answers OK. Each refusal is logged; if every
 * client refuses for a reason that is about the track, the verdict is
 * remembered so retries above this layer are answered without a request. A
 * bot check is about the connection instead: see [BotCheckError].
 *
 * @param skip clients the caller has already seen fail at the streaming stage.
 * @param signed [yt] is the signed-in instance (getSignedInnertube).
 */
export async function resolvePlayer(
  yt: Innertube,
  videoId: string,
  skip: ReadonlySet<PlayerClientName> = new Set(),
  signed = false,
): Promise<ResolvedPlayer> {
  const known = knownVerdict(videoId, signed);
  if (known) throw new UnplayableError(known.reason, known.ageGated);

  const { Utils, YT } = await import('youtubei.js/web');
  const candidates = clientsFor(videoId, signed).filter((c) => !skip.has(c)).slice(0, CLIENT_ATTEMPTS);
  let lastReason = 'No YouTube client would play this track';
  let permanent: string | null = null;
  let ageGated = false;
  let botCheck = false;

  for (const client of candidates) {
    const started = performance.now();
    try {
      const response = await playerRequest(yt, videoId, client);
      const info = new YT.VideoInfo([response], yt.actions, Utils.generateRandomString(16));
      const status = info.playability_status?.status;
      const ms = Math.round(performance.now() - started);
      const streaming = info.streaming_data;
      const playable = !!streaming?.server_abr_streaming_url || !!streaming?.adaptive_formats.some((f) => f.has_audio && !f.has_video);
      if (status === 'OK' && playable) {
        trackLog.d(`${client}${signed ? ' (signed in)' : ''} answered OK in ${ms}ms`, videoId);
        return { videoId, client, info, yt, signed, capped: hasCappedAudio(client, info) };
      }
      const reason = info.playability_status?.reason ?? (status === 'OK' ? 'no audio stream in the response' : status ?? 'no status');
      lastReason = reason;
      if (BOT_CHECK.test(reason.toLowerCase())) {
        botCheck = true;
        trackLog.w(`${client}${signed ? ' (signed in)' : ''} refused this connection: ${status}: ${reason} (${ms}ms)`, videoId);
        continue;
      }
      const verdict = permanentReason(status, reason, signed);
      if (verdict) {
        permanent = verdict;
        ageGated ||= AGE_GATE.test(reason.toLowerCase());
      }
      excludeClient(videoId, client, `${status}: ${reason} (${ms}ms)`, signed);
    } catch (error) {
      lastReason = String(error);
      // No answer at all says nothing about the client: a dropped connection
      // must not keep all three away from this track once it's back.
      if (offline() || error instanceof TypeError) trackLog.w(`${client} couldn't be reached: ${lastReason}`, videoId);
      else excludeClient(videoId, client, `request failed: ${lastReason}`, signed);
    }
  }

  if (permanent) {
    rememberUnplayable(videoId, signed, permanent, ageGated);
    throw new UnplayableError(permanent, ageGated);
  }
  if (botCheck) throw new BotCheckError();
  throw new Error(lastReason);
}
