/**
 * A playlist page opened from a link, end to end: the real `fetchPlaylist`,
 * the real extractor, and the music host's own captured response.
 *
 * This is the report the user made: "when I try to get to a playlist, it won't
 * load". The route, the fetch and the id were all fine — the extractor read
 * zero rows out of the response, so the page had a header and no songs.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { YtError, type Raw } from './yt/client';

const request = vi.hoisted(() => vi.fn<(path: string, body: Record<string, unknown>) => Promise<Raw>>());
vi.mock('./yt/client', async (original) => ({
  ...(await original<typeof import('./yt/client')>()),
  ytRequest: (path: string, body: Record<string, unknown>) => request(path, body),
}));

import { fetchAlbum, fetchPlaylist } from './api';

const fixture = (name: string): Raw =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../../fixtures/innertube/${name}.json`, import.meta.url)), 'utf8')) as Raw;

// `local.ts` reads the device library out of localStorage at import time; the
// API layer's playlist path never touches it, but Node has no localStorage.
if (typeof globalThis.localStorage === 'undefined') {
  const cells = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => cells.get(key) ?? null,
      setItem: (key: string, value: string) => void cells.set(key, String(value)),
      removeItem: (key: string) => void cells.delete(key),
      clear: () => cells.clear(),
      key: (index: number) => [...cells.keys()][index] ?? null,
      get length() {
        return cells.size;
      },
    },
    configurable: true,
  });
}

beforeEach(() => {
  request.mockReset();
  localStorage.clear();
});

describe('fetchPlaylist', () => {
  it('loads the tracks of a bare PL id from YouTube’s own response', async () => {
    request.mockResolvedValue(fixture('browse-playlist'));
    const { page, more } = await fetchPlaylist('PLauIakxQC9OXxmial8RvMM0R3a9HZYUU7');
    expect(page.title).toBe('radiohead 432hz');
    expect(page.tracks).toHaveLength(17);
    expect(page.tracks[0]?.title).toBe('Subterranean Homesick Alien - Radiohead 432hz');
    expect(page.tracks[0]?.videoId).toBe('FntjAArPFeQ');
    expect(page.tracks[0]?.durationSec).toBe(268);
    // The capture carries one legacy continuation token: there is more to load.
    expect(typeof more).toBe('function');
  });

  it('asks YouTube for VL + the list id, which is the shape that doesn’t 400', async () => {
    request.mockResolvedValue(fixture('browse-playlist'));
    await fetchPlaylist('PLauIakxQC9OXxmial8RvMM0R3a9HZYUU7');
    expect(request.mock.calls.map((call) => call[1].browseId)).toEqual(['VLPLauIakxQC9OXxmial8RvMM0R3a9HZYUU7']);
  });

  it('retries the bare id when YouTube refuses the VL-prefixed one', async () => {
    request.mockImplementation((_path, body) =>
      body.browseId === 'RDAMVMabc' ? Promise.resolve(fixture('browse-playlist')) : Promise.reject(new YtError('bad request', 400)),
    );
    const { page } = await fetchPlaylist('RDAMVMabc');
    expect(page.tracks).toHaveLength(17);
    expect(request.mock.calls.map((call) => call[1].browseId)).toEqual(['VLRDAMVMabc', 'RDAMVMabc']);
  });
});

describe('fetchAlbum', () => {
  it('loads an album list id as an album with numbered tracks', async () => {
    request.mockResolvedValue(fixture('browse-album'));
    const album = await fetchAlbum('OLAK5uy_nc6afxSnmK8OFML8dF9q_0D1MBMXsGnL4');
    expect(album.title).toBe('OK Computer');
    expect(album.subtitle).toBe('Album • 1997');
    expect(album.tracks).toHaveLength(12);
    expect(album.tracks[0]).toMatchObject({ title: 'Airbag', index: 1, durationSec: 288 });
    expect(album.playlistId).toBe('OLAK5uy_nc6afxSnmK8OFML8dF9q_0D1MBMXsGnL4');
  });
});
