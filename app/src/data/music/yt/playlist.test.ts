import { beforeEach, describe, expect, it, vi } from 'vitest';
import { YtError, type Raw } from './client';

const request = vi.hoisted(() => vi.fn<(path: string, body: Record<string, unknown>) => Promise<Raw>>());
vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  ytRequest: (path: string, body: Record<string, unknown>) => request(path, body),
}));

import { anyPage, isPlaylistId, playlist, playlistBrowseId } from './source';

const track = (videoId: string, title: string) => ({
  videoId,
  title: { simpleText: title },
  lengthText: { simpleText: '3:48' },
  shortBylineText: { simpleText: 'An Artist' },
  thumbnail: { thumbnails: [{ url: 'https://img/1.jpg', width: 100, height: 100 }] },
});

/** A modern playlist response: pageHeaderViewModel, no legacy playlistMetadataRenderer. */
const page = (title: string, tracks: ReturnType<typeof track>[] = []) => ({
  pageHeaderViewModel: {
    title: { content: title },
    metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Playlist' } }] }] } },
    heroImage: { contentImage: { sources: [{ url: 'https://img/cover.jpg', width: 400, height: 400 }] } },
  },
  contents: tracks.length ? { playlistVideoListRenderer: { contents: tracks.map((t) => ({ playlistVideoRenderer: t })) } } : {},
});

const badId = () => Promise.reject(new YtError("YouTube didn't recognise that request", 400));

beforeEach(() => {
  request.mockReset();
});

describe('playlist IDs', () => {
  it('recognises every YouTube list shape, with or without the VL wrapper, but not albums or channels', () => {
    for (const id of ['PLabc', 'VLOLAK5uy_abc', 'RDAMVMabc', 'FLabc', 'LLabc', 'UUabc', 'WLabc']) {
      expect(isPlaylistId(id)).toBe(true);
    }
    expect(isPlaylistId('MPREb_abc')).toBe(false);
    expect(isPlaylistId('UCabc')).toBe(false);
    expect(isPlaylistId('dechord:genre:Amapiano')).toBe(false);
    expect(playlistBrowseId('PLabc')).toBe('VLPLabc');
    expect(playlistBrowseId('VLPLabc')).toBe('VLPLabc');
    expect(playlistBrowseId('RDAMVMabc')).toBe('VLRDAMVMabc');
    expect(playlistBrowseId('VLRDAMVMabc')).toBe('VLRDAMVMabc');
  });
});

describe('playlist retrieval', () => {
  it('tries a bare mix id when YouTube refuses the VL-prefixed one', async () => {
    request.mockImplementation((_path, body) => (body.browseId === 'RDAMVMabc' ? Promise.resolve(page('My Mix', [track('v1', 'One')])) : badId()));
    const result = await playlist('RDAMVMabc');
    expect(result.header.title).toBe('My Mix');
    expect(result.tracks.map((t) => t.videoId)).toEqual(['v1']);
    expect(request.mock.calls.map((call) => call[1].browseId)).toEqual(['VLRDAMVMabc', 'RDAMVMabc']);
  });

  it('tries the bare list id when a VL-prefixed playlist id is refused', async () => {
    request.mockImplementation((_path, body) => (body.browseId === 'PLabc' ? Promise.resolve(page('Road Trip', [track('v1', 'One')])) : badId()));
    const result = await playlist('PLabc');
    expect(result.header.title).toBe('Road Trip');
    expect(request.mock.calls.map((call) => call[1].browseId)).toEqual(['VLPLabc', 'PLabc']);
  });

  it('reads a header-only (empty) modern playlist instead of calling it private or gone', async () => {
    request.mockResolvedValue(page('Empty Mix'));
    const result = await playlist('RDAMVMempty');
    expect(result.header.title).toBe('Empty Mix');
    expect(result.tracks).toEqual([]);
  });

  it('reads the ordinary web client’s playlist page (playlistHeaderRenderer + playlistVideoListRenderer)', async () => {
    // The shape www.youtube.com answers with for a playlist (WEB client), which
    // is what Dechord's own client asks: the music-host captures above are
    // WEB_REMIX; both generations have to read.
    const web = {
      header: {
        playlistHeaderRenderer: {
          playlistId: 'PLabc',
          title: { runs: [{ text: 'Road Trip' }] },
          subtitle: { runs: [{ text: 'Playlist by Someone' }] },
          ownerText: {
            runs: [
              {
                text: 'Someone',
                navigationEndpoint: { browseEndpoint: { browseId: 'UCowner' } },
              },
            ],
          },
          briefStats: { runs: [{ text: '12 songs' }] },
        },
      },
      sidebar: {
        playlistSidebarPrimaryInfoRenderer: {
          title: { runs: [{ text: 'Road Trip' }] },
          stats: [{ runs: [{ text: '12 songs' }] }, { runs: [{ text: '1 hour' }] }],
        },
      },
      contents: {
        playlistVideoListRenderer: {
          contents: [
            { playlistVideoRenderer: track('v1', 'One') },
            { playlistVideoRenderer: track('v2', 'Two') },
          ],
        },
      },
    };
    request.mockResolvedValue(web);
    const result = await playlist('PLabc');
    expect(result.header.title).toBe('Road Trip');
    expect(result.header.meta).toBe('12 songs • 1 hour');
    expect(result.header.artists[0]).toEqual({ name: 'Someone', id: 'UCowner' });
    expect(result.tracks.map((t) => t.videoId)).toEqual(['v1', 'v2']);
  });

  it('opens a playlist-shaped See All link through the playlist endpoint', async () => {
    request.mockImplementation((_path, body) =>
      body.browseId === 'VLPLabc' ? Promise.resolve(page('Road Trip', [track('v1', 'One'), track('v2', 'Two')])) : badId(),
    );
    const result = await anyPage('PLabc');
    expect(result?.title).toBe('Road Trip');
    expect(result?.tracks.map((t) => t.videoId)).toEqual(['v1', 'v2']);
  });
});
