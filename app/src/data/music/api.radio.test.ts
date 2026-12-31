import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from './types';

const radio = vi.hoisted(() => vi.fn());
vi.mock('./yt/source', async (original) => ({
  ...(await original<typeof import('./yt/source')>()),
  radio: (...args: unknown[]) => radio(...args),
}));

import { fetchRadio } from './api';

const track = (videoId: string, title: string, artist = 'Arijit Singh'): Track => ({
  videoId,
  title,
  artists: [{ name: artist, id: null }],
  album: null,
  durationSec: 200,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
});

beforeEach(() => {
  radio.mockReset();
});

describe('fetchRadio', () => {
  it('leaves out other versions of the song that seeded the station', async () => {
    const seed = track('seed', 'Kesariya (Official Video)');
    radio.mockResolvedValue({
      rows: [
        { track: track('v1', 'Kesariya (Official Audio)'), isVideo: true },
        { track: track('v2', 'Kesariya (Remix)'), isVideo: true },
        { track: track('v3', 'Kesariya - Lyrical Video'), isVideo: true },
        { track: track('v4', 'Tum Hi Ho'), isVideo: true },
        { track: track('v5', 'Channa Mereya'), isVideo: true },
      ],
      tracks: [],
    });

    const result = await fetchRadio('seed', seed);
    expect(result.candidates.map((c) => c.track.videoId)).toEqual(['v4', 'v5']);
    expect(result.seedIsVideo).toBe(true);
  });
});
