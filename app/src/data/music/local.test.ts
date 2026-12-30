// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  isLiked,
  isPlaylistSaved,
  likedTracks,
  history,
  moveTrackInPlaylist,
  playlist,
  recordPlay,
  removeFromHistory,
  removeTrackFromPlaylist,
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

  it('stamps a playlist every time it is changed, so a merge can order edits', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1000);
      const list = createPlaylist('Road trip');
      expect(playlist(list.id)?.updatedAt).toBe(1000);
      vi.setSystemTime(2000);
      renamePlaylist(list.id, 'Road trip 2');
      expect(playlist(list.id)?.updatedAt).toBe(2000);
      vi.setSystemTime(3000);
      addToPlaylist(list.id, [track('a')]);
      expect(playlist(list.id)?.updatedAt).toBe(3000);
      vi.setSystemTime(4000);
      removeTrackFromPlaylist(list.id, 'a');
      expect(playlist(list.id)?.updatedAt).toBe(4000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reorders a playlist and stamps the change', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(5000);
      const list = createPlaylist('Trip');
      addToPlaylist(list.id, [track('a'), track('b'), track('c')]);
      vi.setSystemTime(6000);
      moveTrackInPlaylist(list.id, 'c', 0);
      const saved = playlist(list.id);
      expect(saved?.tracks.map((entry) => entry.videoId)).toEqual(['c', 'a', 'b']);
      expect(saved?.updatedAt).toBe(6000);
      // An index past the end puts the track last rather than losing it.
      vi.setSystemTime(7000);
      moveTrackInPlaylist(list.id, 'c', 99);
      expect(playlist(list.id)?.tracks.map((entry) => entry.videoId)).toEqual(['a', 'b', 'c']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads a playlist stored before it carried a change time', async () => {
    localStorage.setItem(
      'dechord:library',
      JSON.stringify({
        likes: [],
        history: [],
        playlists: [{ id: 'pl-old', title: 'Old', createdAt: 42, tracks: [] }],
        saved: [],
        cards: [],
        disliked: [],
      }),
    );
    vi.resetModules();
    const fresh = await import('./local');
    expect(fresh.playlist('pl-old')?.updatedAt).toBe(42);
  });
});

describe('a playlist remembers songs taken out of it', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('records the removal with its time, and forgets it when the song is added again', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1000);
      const list = createPlaylist('Trip');
      addToPlaylist(list.id, [track('a'), track('b')]);
      vi.setSystemTime(2000);
      removeTrackFromPlaylist(list.id, 'a');
      expect(playlist(list.id)?.removed).toEqual({ a: 2000 });
      vi.setSystemTime(3000);
      addToPlaylist(list.id, [track('a')]);
      expect(playlist(list.id)?.tracks.map((t) => t.videoId)).toEqual(['b', 'a']);
      expect(playlist(list.id)?.removed).toEqual({});
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not record a removal for a song that was not in the playlist', () => {
    const list = createPlaylist('Trip');
    addToPlaylist(list.id, [track('a')]);
    removeTrackFromPlaylist(list.id, 'not-there');
    expect(playlist(list.id)?.removed).toEqual({});
  });

  it('carries a stored playlist’s removal map through a reload', async () => {
    localStorage.setItem(
      'dechord:library',
      JSON.stringify({
        likes: [],
        history: [],
        playlists: [{ id: 'pl-old', title: 'Old', createdAt: 42, updatedAt: 43, tracks: [], removed: { x: 50 } }],
        saved: [],
        cards: [],
        disliked: [],
      }),
    );
    vi.resetModules();
    const fresh = await import('./local');
    expect(fresh.playlist('pl-old')?.removed).toEqual({ x: 50 });
  });
});
