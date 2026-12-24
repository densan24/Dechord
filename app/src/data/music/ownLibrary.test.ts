// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import * as api from './api';
import * as local from './local';
import type { Track } from './types';
import * as yt from './yt/source';

const song = (videoId: string, title: string, durationSec: number | null = 200): Track => ({
  videoId,
  title,
  artists: [{ name: 'Lucius Banda', id: 'UCx' }],
  album: null,
  durationSec,
  explicit: false,
  thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  index: null,
  plays: null,
});

/** Anything not answered by a test would go to YouTube. */
const youtube = vi.fn(async () => {
  throw new Error('asked YouTube');
});

beforeEach(() => {
  for (const entry of local.playlists()) local.deletePlaylist(entry.id);
  for (const track of local.likedTracks()) local.setLiked(track, false);
  for (const card of local.savedPlaylists()) local.setPlaylistSaved(card.id, false);
  youtube.mockClear();
  vi.stubGlobal('fetch', youtube);
  vi.restoreAllMocks();
});

it('opens a playlist kept on this device, by every id its links have used, without YouTube', async () => {
  const { id } = local.createPlaylist('Road trip', [song('aaaaaaaaaaa', 'Zakwathu'), song('bbbbbbbbbbb', 'Mabala')]);
  const card = (await api.fetchLibrary('playlists')).data.grid[0]!;
  for (const link of [card.id, id, `VL${id}`, `VL${card.id}`]) {
    const { page, more } = await api.fetchPlaylist(link);
    expect(page).toMatchObject({ title: 'Road trip', meta: '2 songs • 7 minutes', library: null });
    expect(page.tracks.map((track) => track.title)).toEqual(['Zakwathu', 'Mabala']);
    expect(more).toBeNull();
  }
  expect(youtube).not.toHaveBeenCalled();
});

it('removes the row a playlist page shows', async () => {
  const { id } = local.createPlaylist('Road trip', [song('aaaaaaaaaaa', 'Zakwathu'), song('bbbbbbbbbbb', 'Mabala')]);
  const { removal, videoId } = (await api.fetchPlaylist(id)).page.tracks[0]!;
  await api.removeFromPlaylist(removal!.playlistId, videoId, removal!.setVideoId);
  expect(local.playlist(id)!.tracks.map((track) => track.title)).toEqual(['Mabala']);
});

it('says so when the playlist was deleted', async () => {
  await expect(api.fetchPlaylist('dechord:playlist:dechord-gone')).rejects.toThrow('gone from this device');
  await expect(api.addToPlaylist('dechord-gone', 'aaaaaaaaaaa')).rejects.toThrow('gone from this device');
});

it('keeps the name of a song that was never played, liked or added from its row', async () => {
  const track = { ...song('ccccccccccc', 'Cease Fire'), removal: { playlistId: 'x', setVideoId: 'y' }, historyToken: 'z' };
  await api.setTrackLiked(track.videoId, true, track);
  const list = await api.createPlaylist('New', [track.videoId], '', [track]);
  for (const kept of [local.likedTracks()[0]!, local.playlist(list)!.tracks[0]!]) {
    expect(kept.title).toBe('Cease Fire');
    // Where the row came from is not the song's.
    expect(kept).not.toHaveProperty('removal');
    expect(kept).not.toHaveProperty('historyToken');
  }
});

it('names the songs earlier versions saved as "Unknown track", asking for each once', async () => {
  const facts = vi.spyOn(yt, 'videoFacts').mockResolvedValue({
    title: 'Njira Zawo',
    author: 'Black Missionaries',
    durationSec: 301,
    thumbnail: null,
  } as Awaited<ReturnType<typeof yt.videoFacts>>);
  await api.setTrackLiked('ddddddddddd', true);
  await vi.waitFor(() => expect(local.likedTracks()[0]!.title).toBe('Njira Zawo'));
  expect(local.likedTracks()[0]!.artists[0]!.name).toBe('Black Missionaries');
  await api.fetchLibrary('songs');
  expect(facts).toHaveBeenCalledTimes(1);
});

it('lists a saved album or playlist on Saved, and only there', async () => {
  const card = { ...(await api.fetchLibrary('playlists')).data.grid[0], id: 'x', title: 'Ndikhale ndi inu', kind: 'album' as const };
  await api.setListSaved('VLOLAK5uy_abc', true, card as never);
  expect((await api.fetchLibrary('albums')).data.grid).toMatchObject([{ id: 'OLAK5uy_abc', title: 'Ndikhale ndi inu', kind: 'album' }]);
  expect((await api.fetchLibrary('playlists')).data.grid).toEqual([]);

  vi.spyOn(yt, 'playlist').mockResolvedValue({
    header: { title: 'T', subtitle: 'Playlist', meta: '', description: null, thumbnail: null, artists: [], explicit: false, library: null },
    tracks: [],
    next: null,
  });
  expect((await api.fetchAlbum('OLAK5uy_abc')).library).toEqual({ playlistId: 'OLAK5uy_abc', saved: true });
  expect((await api.fetchPlaylist('VLPLother')).page.library).toEqual({ playlistId: 'PLother', saved: false });

  await api.setListSaved('OLAK5uy_abc', false);
  expect((await api.fetchLibrary('albums')).data.grid).toEqual([]);
});

it('offers "Remove from history" on Recently Played', async () => {
  local.recordPlay(song('eeeeeeeeeee', 'Chinyengo'));
  const row = (await api.fetchLibrary('recent')).data.tracks[0]!;
  await api.removeFromHistory(row.historyToken!);
  expect(local.history().some((track) => track.videoId === 'eeeeeeeeeee')).toBe(false);
});
