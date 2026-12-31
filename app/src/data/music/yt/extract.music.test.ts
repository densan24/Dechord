/**
 * The WEB client's own renderers, read from the captures in `fixtures/`.
 *
 * Every `/browse` and `/search` capture the repository has (2026-12) answers
 * with `musicResponsiveListItemRenderer` rows and a `musicResponsiveHeaderRenderer`
 * header — none of them carry a `videoRenderer` or a `lockupViewModel`. Before
 * these tests existed, a playlist capture parsed to zero tracks.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { playlistHeader, shelvesIn, tracksIn } from './extract';
import type { Raw } from './client';

const fixture = (name: string): Raw =>
  JSON.parse(readFileSync(new URL(`../../../../../fixtures/innertube/${name}.json`, import.meta.url), 'utf8')) as Raw;

describe('the WEBy playlist capture parses into songs', () => {
  const data = fixture('browse-playlist');

  it('reads every row of the playlist shelf, with its video id and title', () => {
    const tracks = tracksIn(data);
    expect(tracks).toHaveLength(17);
    expect(tracks[0]?.videoId).toBe('FntjAArPFeQ');
    expect(tracks[0]?.title).toBe('Subterranean Homesick Alien - Radiohead 432hz');
  });

  it('reads the duration off the fixed column and the artist off the byline column', () => {
    const tracks = tracksIn(data);
    expect(tracks[0]?.durationSec).toBe(268);
    expect(tracks[0]?.artists[0]?.name).toBe('BSignal 2124');
    expect(tracks[0]?.artists[0]?.id).toBe('UC4MlPBC2KILBFglODp0MuTQ');
  });

  it('reads the row’s stated video type off the title’s watch endpoint', () => {
    const tracks = tracksIn(data);
    expect(tracks.every((t) => t.video === true)).toBe(true);
  });

  it('reads the modern header: title, count and artwork, not the word "Playlist"', () => {
    const header = playlistHeader(data, 'PLauIakxQC9OXxmial8RvMM0R3a9HZYUU7');
    expect(header.title).toBe('radiohead 432hz');
    expect(header.subtitle).toBe('Playlist • 2025');
    expect(header.meta).toBe('19 tracks • 1+ hours');
    expect(header.artists[0]?.name).toBe('masha');
    expect(header.thumbnail).toContain('FntjAArPFeQ');
  });
});

describe('the album capture parses into a track list in album order', () => {
  const data = fixture('browse-album');

  it('reads the album’s songs with numbers, durations and plays', () => {
    const tracks = tracksIn(data);
    expect(tracks).toHaveLength(12);
    expect(tracks[0]?.title).toBe('Airbag');
    expect(tracks[0]?.index).toBe(1);
    expect(tracks[0]?.durationSec).toBe(288);
    expect(tracks[0]?.plays).toBe('19M plays');
  });

  it('keeps each track’s stated kind: catalogue cuts are songs, an official video is a video', () => {
    const tracks = tracksIn(data);
    const byTitle = new Map(tracks.map((t) => [t.title, t.video]));
    expect(byTitle.get('Airbag')).toBe(false);
    expect(byTitle.get('Paranoid Android')).toBe(true);
  });

  it('reads the album header: title, artist, year and track count', () => {
    const header = playlistHeader(data, 'OLAK5uy_nc6afxSnmK8OFML8dF9q_0D1MBMXsGnL4');
    expect(header.title).toBe('OK Computer');
    expect(header.subtitle).toBe('Album • 1997');
    expect(header.meta).toBe('12 songs • 53 minutes');
    expect(header.artists[0]?.name).toBe('Radiohead');
    expect(header.artists[0]?.id).toBe('UCr_iyUANcn9OX_yy9piYoLw');
  });
});

describe('the radio capture reads as queue rows with real credits', () => {
  const data = fixture('next-radio');

  it('credits each queue row to its artist, not to "artist • album • year"', () => {
    const tracks = tracksIn(data);
    expect(tracks).toHaveLength(50);
    const first = tracks[0];
    expect(first?.title).toBe('You And Whose Army?');
    expect(first?.artists).toEqual([{ name: 'Radiohead', id: 'UCr_iyUANcn9OX_yy9piYoLw' }]);
    expect(first?.durationSec).toBe(191);
  });

  it('reads the album the row links to', () => {
    const tracks = tracksIn(data);
    expect(tracks[0]?.album).toEqual({ name: 'Amnesiac', id: 'MPREb_DyYPOfs7HPD' });
  });
});

describe('the other music-host captures read as items and shelves', () => {
  it('reads the rows of a music shelf (search results are shelves of songs)', () => {
    const shelves = shelvesIn(fixture('search-songs'), 'radiohead let down');
    expect(shelves.length).toBeGreaterThan(0);
    expect(shelves[0]?.layout).toBe('tracks');
    expect(shelves[0]?.items.length).toBeGreaterThan(1);
    expect(shelves[0]?.items[0]?.title).toBe('Let Down');
    expect(shelves[0]?.items[0]?.artists[0]?.name).toBe('Radiohead');
    expect(shelves[0]?.items[0]?.durationSec).toBe(300);
  });

  it('reads an album row as an album, and a playlist row as a playlist', () => {
    const albums = shelvesIn(fixture('search-albums'), 'ok computer radiohead')[0]?.items ?? [];
    expect(albums[0]?.kind).toBe('album');
    // The card browses to MPREb_…, which only the music host answers; its
    // playable list id (OLAK5uy_…) is what a Dechord album page reads.
    expect(albums[0]?.id).toBe('OLAK5uy_nc6afxSnmK8OFML8dF9q_0D1MBMXsGnL4');
    expect(albums[0]?.title).toBe('OK Computer');
  });

  it('keeps the two-row carousel cards (playlists, albums, artists) as grid items', () => {
    const shelves = shelvesIn(fixture('browse-home'));
    const cards = shelves.flatMap((shelf) => shelf.items);
    expect(cards.length).toBeGreaterThan(5);
    expect(cards.some((item) => item.kind === 'playlist')).toBe(true);
    expect(cards.some((item) => item.id.startsWith('VLRD'))).toBe(true);
  });
});
