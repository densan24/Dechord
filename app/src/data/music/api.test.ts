// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { genreShelf } = vi.hoisted(() => ({ genreShelf: vi.fn() }));

vi.mock('@/data/music/yt/source', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/music/yt/source')>();
  return { ...actual, genreShelf };
});

import type { Track } from './types';
import { fetchLibrary } from './api';

const likedTrack: Track = {
  videoId: 'local-seed',
  title: 'A locally liked song',
  artists: [{ name: 'Local Artist', id: 'UC_LOCAL' }],
  album: null,
  durationSec: 180,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
};

describe('the on-device library without YouTube access', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      'dechord:library',
      JSON.stringify({
        likes: [likedTrack],
        history: [],
        playlists: [],
        saved: [],
        disliked: [],
      }),
    );
    genreShelf.mockReset();
    genreShelf.mockRejectedValue(new TypeError('YouTube is unavailable without the extension'));
  });

  it('degrades Made for You to an empty result when YouTube searches fail', async () => {
    const result = await fetchLibrary('made-for-you');

    expect(genreShelf).toHaveBeenCalledTimes(1);
    expect(result.data.shelves).toEqual([]);
    expect(result.data.grid).toEqual([]);
    expect(result.data.tracks).toEqual([]);
    expect(result.next).toBeNull();
  });
});
