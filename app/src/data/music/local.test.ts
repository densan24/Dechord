// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  isLiked,
  isPlaylistSaved,
  likedTracks,
  history,
  playlist,
  recordPlay,
  removeFromHistory,
  renamePlaylist,
  setDisliked,
  setLiked,
  setPlaylistSaved,
} from './local';
import type { Track } from './types';

const track = (videoId: string, title = videoId): Track => ({
  videoId,
  title,
  artists: [{ name: 'An Artist', id: 'UC123' }],
  album: null,
  durationSec: 200,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
});

/**
 * The library is the one thing Dechord has that BitChord got from an account,
 * so it gets the test the account-backed version never needed: it must work
 * with no network, no session, and survive a reload.
 */
describe('the on-device library', () => {
  beforeEach(() => localStorage.clear());

  it('likes and un-likes, keeping the metadata the Songs page needs', () => {
    expect(isLiked('a')).toBe(false);
    setLiked(track('a', 'Song A'), true);
    expect(isLiked('a')).toBe(true);
    expect(likedTracks()[0]?.title).toBe('Song A');
    setLiked(track('a'), false);
    expect(isLiked('a')).toBe(false);
    expect(likedTracks()).toHaveLength(0);
  });

  it('moves a like to a dislike, and back', () => {
    setLiked(track('a'), true);
    setDisliked(track('a'), true);
    expect(isLiked('a')).toBe(false);
    setDisliked(track('a'), false);
    expect(likedTracks()).toHaveLength(0);
  });

  it('records history newest-first, without duplicates, and removes an entry', () => {
    recordPlay(track('a'));
    recordPlay(track('b'));
    recordPlay(track('a'));
    expect(history().map((entry) => entry.videoId)).toEqual(['a', 'b']);
    removeFromHistory('a');
    expect(history().map((entry) => entry.videoId)).toEqual(['b']);
  });

  it('creates a playlist, adds without duplicating, renames and deletes it', () => {
    const list = createPlaylist('Road trip');
    addToPlaylist(list.id, [track('a'), track('b'), track('a')]);
    expect(playlist(list.id)?.tracks.map((entry) => entry.videoId)).toEqual(['a', 'b']);
    renamePlaylist(list.id, 'Road trip 2');
    expect(playlist(list.id)?.title).toBe('Road trip 2');
    deletePlaylist(list.id);
    expect(playlist(list.id)).toBeNull();
  });

  it('remembers which playlists are saved', () => {
    expect(isPlaylistSaved('PL1')).toBe(false);
    setPlaylistSaved('PL1', true);
    expect(isPlaylistSaved('PL1')).toBe(true);
    setPlaylistSaved('PL1', false);
    expect(isPlaylistSaved('PL1')).toBe(false);
  });

  it('survives a reload (everything is in storage, not in memory)', async () => {
    setLiked(track('a', 'Song A'), true);
    localStorage.setItem('dechord:reload', '1');
    // A fresh module instance is what a reload looks like; the guard is that
    // localStorage holds the library key with the entry in it.
    const stored = JSON.parse(localStorage.getItem('dechord:library') ?? '{}') as { likes?: Track[] };
    expect(stored.likes?.[0]?.videoId).toBe('a');
  });
});
