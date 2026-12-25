import { describe, expect, it } from 'vitest';
import type { Track } from '@/data/music/types';
import { isUnwantedCandidate, rankCandidates } from './quality';

function track(videoId: string, title = videoId, artist = 'Black Missionaries', durationSec = 220): Track {
  return {
    videoId,
    title,
    artists: artist.split(/, /).map((name) => ({ name, id: null })),
    album: null,
    durationSec,
    explicit: false,
    thumbnail: null,
    index: null,
    plays: null,
  };
}

describe('queue quality', () => {
  const seed = track('seed', 'Njira Zawo', 'Black Missionaries');

  it('rejects AI covers, loops, shorts and too-short uploads', () => {
    expect(isUnwantedCandidate(track('ai', 'Njira Zawo (AI Cover)', 'Some AI Studio'), seed)).toBe(true);
    expect(isUnwantedCandidate(track('suno', 'Made with Suno', 'A Channel'), seed)).toBe(true);
    expect(isUnwantedCandidate(track('loop', 'Black Missionaries 10 Hours Loop', 'Loops'), seed)).toBe(true);
    expect(isUnwantedCandidate(track('short', 'Njira Zawo #shorts', 'Fan'), seed)).toBe(true);
    expect(isUnwantedCandidate(track('karaoke', 'Njira Zawo Karaoke', 'Karaoke Club'), seed)).toBe(true);
    expect(isUnwantedCandidate(track('tut', 'How to play Njira Zawo', 'Guitar Lesson'), seed)).toBe(true);
    expect(isUnwantedCandidate(track('snippet', 'Njira Zawo', 'Black Missionaries', 12), seed)).toBe(true);
    expect(isUnwantedCandidate(track('hours', 'Njira Zawo', 'Black Missionaries', 3600), seed)).toBe(true);
  });

  it('keeps ordinary songs, even with official video or lyric markers', () => {
    expect(isUnwantedCandidate(track('good', 'Njira Zawo (Official Video)', 'Black Missionaries'), seed)).toBe(false);
    expect(isUnwantedCandidate(track('good2', 'Kwacha (Lyrics)', 'Black Missionaries'), seed)).toBe(false);
    expect(isUnwantedCandidate(track('good3', 'Another Song', 'Vishal-Shekhar'), seed)).toBe(false);
  });

  it('allows marked uploads when the seed itself is of that kind', () => {
    const karaokeSeed = track('kseed', 'Njira Zawo Karaoke', 'Karaoke Club');
    expect(isUnwantedCandidate(track('k2', 'Another Song Karaoke', 'Karaoke Club'), karaokeSeed)).toBe(false);
  });

  it('ranks Last.fm similar artists and tracks ahead of unrelated ones', () => {
    const candidates = [
      { track: track('other', 'Random Track', 'Unrelated Artist') },
      { track: track('artist', 'Different Song', 'Wayed Zeni') },
      { track: track('match', 'Njira Zawo', 'Black Missionaries') },
    ];
    const ordered = rankCandidates(candidates, seed, { artists: ['Wayed Zeni'], tracks: ['Njira Zawo'] });
    expect(ordered.map((c) => c.track.videoId)).toEqual(['match', 'artist', 'other']);
  });

  it('keeps YouTube order without Last.fm guidance', () => {
    const candidates = [
      { track: track('first', 'First', 'Unrelated Artist') },
      { track: track('second', 'Second', 'Another Artist') },
    ];
    expect(rankCandidates(candidates, seed, null).map((c) => c.track.videoId)).toEqual(['first', 'second']);
  });
});
