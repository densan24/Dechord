/**
 * Optional Last.fm similarity guidance for radio and AutoPlay.
 *
 * The API key is a user setting stored on the device (or a build-time VITE_
 * variable), never committed to the repository. Without a key, queue quality
 * filtering and YouTube's own order still work unchanged.
 */
import type { Track } from './types';
import { artistLine } from '@/playback/queue/builder';
import type { LastFmGuidance } from '@/playback/queue/quality';

const KEY_STORAGE = 'dechord:lastfm:key';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ENDPOINT = 'https://ws.audioscrobbler.com/2.0/';

export function getLastFmKey(): string | null {
  try {
    const saved = localStorage.getItem(KEY_STORAGE)?.trim();
    if (saved) return saved;
  } catch {
    // Private browsing: fall through to the build-time key.
  }
  const buildKey = import.meta.env.VITE_LASTFM_API_KEY?.trim();
  return buildKey || null;
}

/** Saves or clears the listener's own Last.fm API key on this device. */
export function setLastFmKey(key: string | null): void {
  try {
    if (key?.trim()) localStorage.setItem(KEY_STORAGE, key.trim());
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    // Storage unavailable: key applies for this session only if passed directly.
  }
}

interface CacheEntry {
  at: number;
  value: LastFmGuidance;
}

const cache = new Map<string, CacheEntry>();

async function callLastFm(key: string, params: Record<string, string>): Promise<unknown> {
  const search = new URLSearchParams({ ...params, api_key: key, format: 'json' });
  const response = await fetch(`${ENDPOINT}?${search}`, {
    credentials: 'omit',
    signal: AbortSignal.timeout(2500),
  });
  if (!response.ok) throw new Error(`Last.fm answered ${response.status}`);
  return response.json();
}

function artistOf(seed: Track): string {
  return artistLine(seed).split(',')[0]?.trim() ?? '';
}

/**
 * Similar artists and tracks for [seed], or null when there is no key, no answer
 * or no useful match. A failure never blocks the station from starting.
 */
export async function lastFmGuidance(seed: Track): Promise<LastFmGuidance | null> {
  const key = getLastFmKey();
  const artist = artistOf(seed);
  if (!key || !artist) return null;
  const cacheKey = artist.toLowerCase();
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  try {
    const [artistAnswer, trackAnswer] = await Promise.allSettled([
      callLastFm(key, { method: 'artist.getsimilar', artist, limit: '50' }),
      callLastFm(key, { method: 'track.getsimilar', artist, track: seed.title, limit: '50' }),
    ]);
    const similarArtists =
      artistAnswer.status === 'fulfilled'
        ? ((artistAnswer.value as { similarartists?: { artist?: { name?: string }[] } }).similarartists?.artist ?? [])
            .map((a) => a.name ?? '')
            .filter(Boolean)
        : [];
    const similarTracks =
      trackAnswer.status === 'fulfilled'
        ? ((trackAnswer.value as { similartracks?: { track?: { name?: string }[] } }).similartracks?.track ?? [])
            .map((t) => t.name ?? '')
            .filter(Boolean)
        : [];
    const value: LastFmGuidance = { artists: similarArtists, tracks: similarTracks };
    if (!value.artists.length && !value.tracks.length) return null;
    cache.set(cacheKey, { at: Date.now(), value });
    return value;
  } catch {
    return null;
  }
}

/**
 * Guidance for a station that is starting now. Waits at most [waitMs] so a slow
 * Last.fm never holds up playback; the answer is cached for the next refill.
 */
export function lastFmGuidanceNow(seed: Track, waitMs = 500): Promise<LastFmGuidance | null> {
  let done: () => void = () => {};
  const deadline = new Promise<null>((resolve) => {
    const timer = setTimeout(() => resolve(null), waitMs);
    done = () => {
      clearTimeout(timer);
      resolve(null);
    };
  });
  return Promise.race([
    lastFmGuidance(seed).finally(done),
    deadline,
  ]);
}

/** Clears the in-memory similarity cache when the key changes. */
export function clearLastFmCache(): void {
  cache.clear();
}
