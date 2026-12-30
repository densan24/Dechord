/**
 * Dechord's library, kept on the device.
 *
 * Dechord's library *was* YouTube Music's: likes, saved albums and playlists
 * only existed inside a Google account, reached through the extension with a
 * SAPISIDHASH-signed request. That is the second thing that fails in Malawi —
 * not because Google is blocked, but because a music library there needs a
 * YouTube Music subscription that isn't sold, and because the mobile forks pile
 * a Google-login shim (microG), its permissions and its battery exemption on
 * top of that (docs/MISTAKES.md §"the account").
 *
 * So Dechord owns its library: likes, play history and playlists live in
 * localStorage, work with no account, no extension and no network, and survive
 * on a phone the same way they do on a laptop. A YouTube account is optional
 * and only ever used to browse someone else's public playlists.
 *
 * localStorage (not IndexedDB) on purpose: the whole library is a few hundred
 * small objects, it is read synchronously by the player, and a phone that
 * kills a backgrounded WebView still flushes it.
 */

import type { MusicItem, Track } from './types';

const KEY = 'dechord:library';
/** How much play history is kept. Enough for "Recently played" and a radio seed. */
const HISTORY_LIMIT = 200;

export interface LocalPlaylist {
  id: string;
  title: string;
  tracks: Track[];
  createdAt: number;
  /**
   * When this device last changed the playlist. The account merge compares it
   * with the other device's copy, so a reorder or a rename made here is not
   * silently overwritten by an older copy, and a reorder made elsewhere wins
   * when it is the newer one.
   */
  updatedAt: number;
  /**
   * Songs taken out of this playlist on this device, by video id, with when.
   * Playlists merge by union, so without this a removal on one device would be
   * undone by the other device's copy. Adding a song again clears its entry.
   */
  removed?: Record<string, number>;
}

interface LocalState {
  likes: Track[];
  /** Newest first. */
  history: Track[];
  playlists: LocalPlaylist[];
  /** Playlist ids the listener saved to the library (an "Add to library"). */
  saved: string[];
  /** What a saved list looks like on the Saved page, which has to show it without asking YouTube. */
  cards: MusicItem[];
  /** Tracks the listener skipped repeatedly, kept out of radios. */
  disliked: string[];
}

const EMPTY: LocalState = { likes: [], history: [], playlists: [], saved: [], cards: [], disliked: [] };

let state: LocalState | null = null;
const listeners = new Set<() => void>();

/** Reads a stored playlist, filling the fields a library written before they existed. */
function playlistOf(entry: Partial<LocalPlaylist> | null | undefined): LocalPlaylist | null {
  if (!entry || typeof entry.id !== 'string' || typeof entry.title !== 'string' || !Array.isArray(entry.tracks)) return null;
  const createdAt = typeof entry.createdAt === 'number' ? entry.createdAt : 0;
  return {
    id: entry.id,
    title: entry.title,
    tracks: entry.tracks.filter((track): track is Track => Boolean(track && typeof track.videoId === 'string')),
    createdAt,
    // A library from before the field existed is treated as last touched when
    // it was made, so a device that has since edited it still wins the merge.
    updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : createdAt,
    ...(entry.removed && typeof entry.removed === 'object' ? { removed: { ...entry.removed } } : {}),
  };
}

function load(): LocalState {
  if (state) return state;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<LocalState>) : null;
    state = {
      likes: Array.isArray(parsed?.likes) ? parsed.likes : [],
      history: Array.isArray(parsed?.history) ? parsed.history : [],
      playlists: (Array.isArray(parsed?.playlists) ? parsed.playlists : [])
        .map((entry) => playlistOf(entry as Partial<LocalPlaylist> | null | undefined))
        .filter((entry): entry is LocalPlaylist => entry !== null),
      saved: Array.isArray(parsed?.saved) ? parsed.saved : [],
      cards: Array.isArray(parsed?.cards) ? parsed.cards : [],
      disliked: Array.isArray(parsed?.disliked) ? parsed.disliked : [],
    };
  } catch {
    state = { ...EMPTY };
  }
  return state;
}

function save() {
  if (!state) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Full or private: the library still works for this session.
  }
  for (const listener of listeners) listener();
}

/** Runs [listener] after every library change (the query layer invalidates). */
export function onLibraryChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function librarySnapshot() {
  const current = load();
  return {
    likes: [...current.likes],
    history: [...current.history],
    playlists: current.playlists.map((entry) => ({ ...entry, tracks: [...entry.tracks] })),
    saved: [...current.saved],
    cards: [...current.cards],
    disliked: [...current.disliked],
  };
}

/** Applies an account merge without routing it through device mutation methods. */
export function applyLibrarySnapshot(snapshot: ReturnType<typeof librarySnapshot>) {
  state = {
    likes: [...snapshot.likes],
    history: [...snapshot.history],
    playlists: snapshot.playlists.map((entry) => ({ ...entry, tracks: [...entry.tracks] })),
    saved: [...snapshot.saved],
    cards: [...snapshot.cards],
    disliked: [...snapshot.disliked],
  };
  save();
}

export function likedTracks(): Track[] {
  return [...load().likes];
}

export function history(): Track[] {
  return [...load().history];
}

export function playlists(): LocalPlaylist[] {
  return [...load().playlists];
}

export function playlist(id: string): LocalPlaylist | null {
  return load().playlists.find((entry) => entry.id === id) ?? null;
}

export function isLiked(videoId: string): boolean {
  return load().likes.some((track) => track.videoId === videoId);
}

export function isDisliked(videoId: string): boolean {
  return load().disliked.includes(videoId);
}

/** Likes (or un-likes) a track. The metadata is kept so Library → Songs works offline. */
export function setLiked(track: Track, liked: boolean) {
  const current = load();
  current.likes = liked
    ? [track, ...current.likes.filter((entry) => entry.videoId !== track.videoId)]
    : current.likes.filter((entry) => entry.videoId !== track.videoId);
  current.disliked = current.disliked.filter((id) => id !== track.videoId);
  save();
}

export function setDisliked(track: Track, disliked: boolean) {
  const current = load();
  current.disliked = disliked
    ? [...new Set([track.videoId, ...current.disliked])]
    : current.disliked.filter((id) => id !== track.videoId);
  if (disliked) current.likes = current.likes.filter((entry) => entry.videoId !== track.videoId);
  save();
}

/** Records a play. Called by the player, not by the queue. */
export function recordPlay(track: Track) {
  const current = load();
  current.history = [track, ...current.history.filter((entry) => entry.videoId !== track.videoId)].slice(0, HISTORY_LIMIT);
  save();
}

export function removeFromHistory(videoId: string) {
  const current = load();
  current.history = current.history.filter((entry) => entry.videoId !== videoId);
  save();
}

export function createPlaylist(title: string, tracks: Track[] = []): LocalPlaylist {
  const current = load();
  const now = Date.now();
  const entry: LocalPlaylist = {
    id: `dechord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    title: title.trim() || 'New playlist',
    tracks,
    createdAt: now,
    updatedAt: now,
  };
  current.playlists = [entry, ...current.playlists];
  save();
  return entry;
}

export function renamePlaylist(id: string, title: string) {
  const current = load();
  const now = Date.now();
  current.playlists = current.playlists.map((entry) => (entry.id === id ? { ...entry, title, updatedAt: now } : entry));
  save();
}

export function deletePlaylist(id: string) {
  const current = load();
  current.playlists = current.playlists.filter((entry) => entry.id !== id);
  current.saved = current.saved.filter((entry) => entry !== id);
  save();
}

/** Adds tracks, skipping ones the playlist already holds (as YouTube does). */
export function addToPlaylist(id: string, tracks: Track[]) {
  const current = load();
  const now = Date.now();
  current.playlists = current.playlists.map((entry) => {
    if (entry.id !== id) return entry;
    // Dedup against what the playlist already holds *and* within the incoming
    // batch itself: one pass, extending the set as each track is accepted, so
    // [a, b, a] adds a and b once.
    const have = new Set(entry.tracks.map((track) => track.videoId));
    const added: Track[] = [];
    for (const track of tracks) {
      if (have.has(track.videoId)) continue;
      have.add(track.videoId);
      added.push(track);
    }
    if (!added.length) return entry;
    // Adding a song again takes it off this playlist's removal list.
    const removed = { ...(entry.removed ?? {}) };
    for (const track of added) delete removed[track.videoId];
    return { ...entry, tracks: [...entry.tracks, ...added], updatedAt: now, removed };
  });
  save();
}

export function removeTrackFromPlaylist(id: string, videoId: string) {
  const current = load();
  const now = Date.now();
  current.playlists = current.playlists.map((entry) => {
    if (entry.id !== id) return entry;
    if (!entry.tracks.some((track) => track.videoId === videoId)) return entry;
    return {
      ...entry,
      tracks: entry.tracks.filter((track) => track.videoId !== videoId),
      updatedAt: now,
      // Recorded so the other device's copy doesn't put the song back on merge.
      removed: { ...(entry.removed ?? {}), [videoId]: now },
    };
  });
  save();
}

/**
 * Puts [videoId] at [toIndex], as a drag handle does. The order is part of the
 * playlist, so a reorder is a change like any other: it is stamped and synced.
 */
export function moveTrackInPlaylist(id: string, videoId: string, toIndex: number) {
  const current = load();
  const now = Date.now();
  current.playlists = current.playlists.map((entry) => {
    if (entry.id !== id) return entry;
    const from = entry.tracks.findIndex((track) => track.videoId === videoId);
    if (from < 0) return entry;
    const tracks = [...entry.tracks];
    const [moved] = tracks.splice(from, 1);
    const to = Math.max(0, Math.min(toIndex, tracks.length));
    tracks.splice(to, 0, moved!);
    return { ...entry, tracks, updatedAt: now };
  });
  save();
}

export function isPlaylistSaved(id: string): boolean {
  return load().saved.includes(id);
}

export function setPlaylistSaved(id: string, saved: boolean, card?: MusicItem) {
  const current = load();
  current.saved = saved ? [...new Set([id, ...current.saved])] : current.saved.filter((entry) => entry !== id);
  if (!saved || card) current.cards = current.cards.filter((entry) => entry.id !== id);
  if (saved && card) current.cards = [{ ...card, id }, ...current.cards];
  save();
}

/** The saved lists as cards, the latest first. */
export function savedPlaylists(): MusicItem[] {
  const current = load();
  return current.saved.map(
    (id) =>
      current.cards.find((card) => card.id === id) ?? {
        kind: 'playlist',
        id,
        title: 'Playlist',
        subtitle: 'YouTube',
        artists: [],
        album: null,
        thumbnail: null,
        wide: false,
        durationSec: null,
        explicit: false,
      },
  );
}

/** Puts [track]'s details wherever the library holds that song, for one that was saved by its id alone. */
export function describeTrack(track: Track) {
  const current = load();
  const swap = (entry: Track) => (entry.videoId === track.videoId ? track : entry);
  current.likes = current.likes.map(swap);
  current.history = current.history.map(swap);
  current.playlists = current.playlists.map((entry) => ({ ...entry, tracks: entry.tracks.map(swap) }));
  save();
}

/** Every track the library knows about, so a bare video id can be looked up. */
export function findTrack(videoId: string): Track | null {
  const current = load();
  return (
    current.likes.find((track) => track.videoId === videoId) ??
    current.history.find((track) => track.videoId === videoId) ??
    current.playlists.flatMap((entry) => entry.tracks).find((track) => track.videoId === videoId) ??
    null
  );
}
