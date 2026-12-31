import type { Track } from '@/data/music/types';
import { artistSet, artistLine, normalisedTitle } from './builder';

/**
 * Keeps YouTube's watch queue musical: `/next` mixes real songs with AI covers,
 * fan uploads, tutorials, sped-up edits and hour-long loops. Those are rejected
 * before Last.fm similarity is considered, so a seed's radio stays on music.
 */

const BAD_TITLE = [
  /\bai\s*(?:generated|cover|version|remix|voice|sings|singing|music|song|recreation|reimagined|covered)\b/i,
  /\b(?:suno|udio|boomy|mubert|aiva|amper)\b/i,
  /\b(?:made|created|generated)\s+(?:with|by)\s+ai\b/i,
  /\b(?:machine|neural)\s+learning\b/i,
  /\btext[- ]to[- ](?:song|music)\b/i,
  /\b(?:deepfake|voice\s+clone|cloned\s+voice)\b/i,
  /\b(?:1|2|3|5|8|10|12|24)\s*(?:hour|hr)s?\b/i,
  /\b(?:sleep|study|relax|rain|white\s+noise|brown\s+noise|ambient\s+noise)\s+(?:sounds?|music|mix|loop)\b/i,
  /\b(?:karaoke|instrumental\s+cover|tribute|parody|mashup|megamix|mega\s+mix)\b/i,
  /\b(?:sped\s+up|slowed(?:\s+down)?|nightcore|8d\s+audio|bass\s+boosted)\b/i,
  /\b(?:reaction|review|explained|breakdown|tutorial|how\s+to|lesson|commentary|podcast|interview|news)\b/i,
  /\b(?:full\s+movie|full\s+episode|trailer|commercial|advert|shorts?|#shorts)\b/i,
  /\b(?:cover\s+by|performed\s+by)\b/i,
];

const BAD_ARTIST = /\b(?:ai\s*(?:music|cover|voice|generator|sings|studio|lab)|suno|udio|bot|generated|soundboard|noise\s+factory|lofi\s+girl\s+ai)\b/i;

/** Markers that describe the seed itself: a nightcore or karaoke station may keep them. */
const SEED_MARKERS = /\b(?:karaoke|tribute|parody|mashup|megamix|sped\s+up|slowed|nightcore|8d\s+audio|ai|suno|udio|cover)\b/i;

/** How far a re-upload's length may drift from the seed's before it's a different song. */
const REUPLOAD_SECONDS_TOLERANCE = 30;

/** Same song uploaded again by an unrelated channel, which `/next` mixes into a station. */
function isSeedReupload(track: Track, seed: Track): boolean {
  const title = normalisedTitle(track.title);
  if (!title || title !== normalisedTitle(seed.title)) return false;
  const trackArtists = artistSet(artistLine(track));
  const seedArtists = artistSet(artistLine(seed));
  if (!trackArtists.size || !seedArtists.size || [...trackArtists].some((name) => seedArtists.has(name))) return false;
  if (
    track.durationSec !== null &&
    seed.durationSec !== null &&
    Math.abs(track.durationSec - seed.durationSec) > REUPLOAD_SECONDS_TOLERANCE
  ) {
    return false;
  }
  return true;
}

export function isUnwantedCandidate(track: Track, seed?: Track | null): boolean {
  const title = track.title.trim();
  if (!title) return true;
  const seedHasMarkers = seed ? SEED_MARKERS.test(seed.title) || SEED_MARKERS.test(artistLine(seed)) : false;
  if (!seedHasMarkers) {
    if (BAD_TITLE.some((pattern) => pattern.test(title))) return true;
    if (BAD_ARTIST.test(artistLine(track))) return true;
    if (seed && isSeedReupload(track, seed)) return true;
  }
  // Too short to be a song (stingers, ads, AI snippets), or a multi-hour loop.
  if (track.durationSec !== null && (track.durationSec < 35 || track.durationSec > 1500)) return true;
  return false;
}

export interface LastFmGuidance {
  artists: string[];
  tracks: string[];
}

const keyOf = (title: string, artists: string) => `${normalisedTitle(title)}::${[...artistSet(artists)].sort().join('|')}`;

/** Higher is a better fit for the station seeded on [seed]. */
export function scoreCandidate(track: Track, seed: Track, guidance: LastFmGuidance | null): number {
  let score = 0;
  const trackArtists = artistSet(artistLine(track));
  const seedArtists = artistSet(artistLine(seed));
  if ([...trackArtists].some((a) => seedArtists.has(a))) score += 3;
  if (guidance) {
    const similarArtists = guidance.artists.map((name) => name.trim().toLowerCase());
    if ([...trackArtists].some((a) => similarArtists.includes(a))) score += 6;
    const similarTracks = new Set(guidance.tracks.map((name) => normalisedTitle(name)));
    if (similarTracks.has(normalisedTitle(track.title))) score += 4;
  }
  return score;
}

/** Stable, highest-score-first ordering; ties keep YouTube's original order. */
export function rankCandidates<T extends { track: Track }>(
  candidates: readonly T[],
  seed: Track,
  guidance: LastFmGuidance | null,
): T[] {
  return candidates
    .map((candidate, index) => ({ candidate, index, score: scoreCandidate(candidate.track, seed, guidance) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.candidate);
}

export { keyOf as candidateKey };
