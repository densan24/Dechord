/**
 * The Search page, read from the music host's own captures. Before the music
 * renderers were handled, a search answered with nothing at all.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Raw } from './client';

const request = vi.hoisted(() => vi.fn<(path: string, body: Record<string, unknown>) => Promise<Raw>>());
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  ytRequest: (path: string, body: Record<string, unknown>) => request(path, body),
}));

import { search } from './source';

const fixture = (name: string): Raw =>
  JSON.parse(readFileSync(new URL(`../../../../../fixtures/innertube/${name}.json`, import.meta.url), 'utf8')) as Raw;

beforeEach(() => {
  request.mockReset();
});

describe('search on the web client', () => {
  it('sorts the music rows into songs, albums, playlists and artists', async () => {
    const general = fixture('search-all');
    const albums = fixture('search-albums');
    const songs = fixture('search-songs');
    request.mockImplementation((_path, body) => {
      if (body.params === 'EgIQAg==') return Promise.resolve(fixture('search-all')); // channel filter: nothing usable in the capture
      if (body.params === 'EgIQAw==') return Promise.resolve({});
      if (String(body.query).includes('let down')) return Promise.resolve(songs);
      if (String(body.query).includes('ok computer')) return Promise.resolve(albums);
      return Promise.resolve(general);
    });

    const results = await search('radiohead');
    console.log('COUNTS', results.songs.length, results.artists.length, results.albums.length, results.playlists.length, results.videos.length, results.top.length);
    expect(results.songs.length).toBeGreaterThan(5);
    expect(results.songs[0]?.title).toBe('You And Whose Army?');
    expect(results.songs[0]?.kind).toBe('song');
    // That first row states no artist ("Song • 3:11"); the next rows do.
    expect(results.songs.find((s) => s.title === 'A Wolf At the Door')?.artists[0]?.name).toBe('Radiohead');
    expect(results.playlists.length).toBeGreaterThan(0);
    expect(results.playlists.every((p) => p.kind === 'playlist')).toBe(true);
    expect(results.artists.length).toBeGreaterThan(0);
    expect(results.artists.every((a) => a.kind === 'artist')).toBe(true);
    expect(results.albums.length).toBeGreaterThan(0);
    expect(results.albums[0]?.kind).toBe('album');
    expect(results.albums[0]?.id).toMatch(/^OLAK5uy_/);
    expect(results.videos.every((v) => v.kind === 'video')).toBe(true);
    expect(results.top.length).toBeGreaterThan(0);
    // The same row must not land in two sections.
    const ids = [...results.songs, ...results.albums, ...results.playlists, ...results.artists, ...results.videos].map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('puts a plain video upload in Videos, not Songs', async () => {
    request.mockResolvedValue(fixture('search-all'));
    const results = await search('radiohead');
    expect(results.videos.length).toBeGreaterThan(0);
    expect(results.videos.some((v) => /Lyrics On Screen/.test(v.title))).toBe(true);
    expect(results.songs.some((s) => /Lyrics On Screen/.test(s.title))).toBe(false);
  });
});
