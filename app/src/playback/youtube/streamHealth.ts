/**
 * What the engine knows about streams going wrong, kept free of Shaka and the
 * DOM so every rule here can be tested on its own.
 *
 * Why songs stopped "from a few seconds to about a minute in" on Windows:
 * YouTube runs an experiment on some anonymous visitors whose VISIONOS stream
 * URLs only serve about the first minute of a track; every later byte range is
 * answered 403. The URL says so itself (`fexp=…52227522…`), and the group is
 * tied to the *visitor id*, not to the track. Dechord kept one visitor id in
 * YouTube.js's persistent cache, so an unlucky install had every song cut off,
 * restarts included. New visitor data draws again. Reported independently by
 * OpenTubeX (#4325), NewPipe (#13824) and others; see docs/youtube-playback.md.
 */

/** The experiment id carried in a capped stream URL's `fexp`. */
export const CAPPED_EXPERIMENT = '52227522';

/** A capped URL serves about this much; past it nothing will come. Kept under the reported 59–60 s. */
export const CAPPED_SECONDS = 45;

/** Whether a stream URL (or a `signature_cipher` holding one) belongs to the capped experiment. */
export function isCappedUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  let text = url;
  // A cipher holds the whole URL percent-encoded, and fexp's commas are encoded again inside it.
  for (let i = 0; i < 3 && /%[0-9a-f]{2}/i.test(text); i++) {
    try {
      text = decodeURIComponent(text);
    } catch {
      break;
    }
  }
  return [...text.matchAll(/[?&/]fexp[=/]([\d,]+)/g)].some((match) => match[1]!.split(',').includes(CAPPED_EXPERIMENT));
}

/** Whether a stream URL's own `expire` has passed: a long pause, not a refusal of this visitor. */
export function isExpiredUrl(url: string | null | undefined, now = Date.now()): boolean {
  const seconds = Number(/[?&/]expire[=/](\d+)/.exec(url ?? '')?.[1]);
  return Number.isFinite(seconds) && seconds > 0 && seconds * 1000 <= now;
}

// ---- What kind of failure it is ------------------------------------------------------

/**
 * - `refused`: this URL or client isn't being served (401, 403, a token required).
 * - `gone`: the URL no longer exists (404, 410).
 * - `busy`: ask later (429, 5xx).
 * - `network`: no usable answer at all.
 */
export type FailureKind = 'refused' | 'gone' | 'busy' | 'network';

export function kindOfStatus(status: number | null): FailureKind {
  if (status === null) return 'network';
  if (status === 401 || status === 403) return 'refused';
  if (status === 404 || status === 410) return 'gone';
  if (status === 429 || status >= 500) return 'busy';
  return 'network';
}

const FIRST_RETRY_SEC = 2;
const MAX_RETRY_SEC = 30;

/**
 * How long to wait before the [failures]th retry: 2, 4, 8… up to 30 s. A 429
 * waits as long as the server asked (Retry-After), within a minute.
 */
export function retryDelaySec(failures: number, status: number | null = null, retryAfter: string | null = null): number {
  const asked = Number(retryAfter);
  if (status === 429 && retryAfter !== null && Number.isFinite(asked) && asked > 0) return Math.min(60, asked);
  const base = status === 429 ? FIRST_RETRY_SEC * 4 : FIRST_RETRY_SEC;
  return Math.min(MAX_RETRY_SEC, base * 2 ** Math.max(0, failures - 1));
}

/** Failed segment requests in a row, with nothing new buffered, before the URLs themselves are replaced. */
export const MAX_SEGMENT_RETRIES = 5;

/** Critical Shaka HTTP_ERROR empty responses in a row with no new buffered audio before leaving this client. */
export const EMPTY_RESPONSE_LIMIT = 3;

// ---- How often a track may be picked up again --------------------------------------------

/** `same-client`: fresh URLs from the client it was on. `next-client`: leave that client. `give-up`: tell the listener. */
export type RecoveryStep = 'same-client' | 'next-client' | 'give-up';

const SAME_CLIENT_TRIES = 2;
const MAX_IN_A_ROW = 5;
const MAX_PER_TRACK = 20;
/** This much heard since the last recovery means it worked, and the count starts over. */
const HEALTHY_AFTER_SEC = 15;

/**
 * Bounds recovery for one track. Fresh URLs from the same client come first
 * (they fix an expired or capped URL), then the next client, then it stops:
 * a track nothing will serve must end in an error, not in a loop of requests.
 */
export class RecoveryBudget {
  private inARow = 0;
  private total = 0;
  private heardSec = 0;

  /**
   * [early] marks a failure in the first seconds of a cold start: retrying the
   * same refused client repeats the opening a few seconds over and over, so
   * move to the next client at once and keep the position.
   */
  next(early = false): RecoveryStep {
    this.inARow++;
    this.total++;
    this.heardSec = 0;
    if (this.inARow > MAX_IN_A_ROW || this.total > MAX_PER_TRACK) return 'give-up';
    if (early) this.inARow = Math.max(this.inARow, SAME_CLIENT_TRIES + 1);
    return this.inARow <= SAME_CLIENT_TRIES ? 'same-client' : 'next-client';
  }

  /** The last recovery hasn't proved itself yet. */
  get struggling(): boolean {
    return this.inARow > 0;
  }

  /** Seconds of the track actually heard since the last call. */
  heard(seconds: number): void {
    if (seconds <= 0) return;
    this.heardSec += seconds;
    if (this.heardSec >= HEALTHY_AFTER_SEC) this.inARow = 0;
  }

  reset(): void {
    this.inARow = 0;
    this.total = 0;
    this.heardSec = 0;
  }
}

// ---- The stall watchdog ----------------------------------------------------------------

/** Out of data this long while it should be playing means nothing is coming. */
export const STALL_MS = 12_000;
/** A gap this long between looks is a sleeping laptop or a frozen tab, not a stall. */
const LOOK_GAP_MS = 5_000;

export interface PlayheadSample {
  now: number;
  positionSec: number;
  /**
   * Meant to be playing: not paused, not ended, and the connection is up.
   * Whether the element says it has data is not the question — a dead MSE
   * pipeline can go on reporting readyState 4 while the playhead sits still
   * (a Windows log, 2026-12-31: first audio at 5.7 s, then nothing for four
   * minutes, no error, and the watchdog said it was fed).
   */
  playing: boolean;
}

/**
 * Notices silence that raised no error: requests that hang, retries that
 * never bring anything, or an element that says it has data while its
 * playhead does not move. Fed about once a second; answers true once per stall.
 */
export class StallWatchdog {
  private since: number | null = null;
  private last: PlayheadSample | null = null;

  look(sample: PlayheadSample): boolean {
    const last = this.last;
    this.last = sample;
    const moved = last === null || sample.positionSec !== last.positionSec;
    const slept = last !== null && sample.now - last.now > LOOK_GAP_MS;
    if (!sample.playing || moved || slept) {
      this.since = sample.playing ? sample.now : null;
      return false;
    }
    this.since ??= sample.now;
    if (sample.now - this.since < STALL_MS) return false;
    this.since = null;
    return true;
  }

  reset(): void {
    this.since = null;
    this.last = null;
  }
}
