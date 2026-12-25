/**
 * Account-scoped synchronization of Dechord's own library.
 *
 * Downloads, cached streams, thumbnails and device-only files never leave the
 * device: their ids (`disk:`, `src:`, `dechord-local://`) are filtered out before
 * anything is written to Firestore. Sync is opt-in, so a library that predates
 * the account is never uploaded without the listener asking for it.
 */
import type { User } from 'firebase/auth';
import { doc, getDoc, onSnapshot, setDoc, type Unsubscribe } from 'firebase/firestore';
import { firebaseDb } from '@/firebase';
import { applyLibrarySnapshot, librarySnapshot, onLibraryChange, type LocalPlaylist } from './local';
import type { MusicItem, Track } from './types';

export interface CloudLibrary {
  schema: 2;
  updatedAt: number;
  likes: Track[];
  history: Track[];
  playlists: LocalPlaylist[];
  saved: string[];
  cards: MusicItem[];
  disliked: string[];
  /** Deletions so a removed like/playlist doesn't come back from another device. */
  deleted: {
    likes: string[];
    history: string[];
    playlists: string[];
    saved: string[];
    cards: string[];
    disliked: string[];
  };
}

export type LocalLibrarySnapshot = Omit<CloudLibrary, 'schema' | 'updatedAt' | 'deleted'>;

const SYNC_KEY = 'dechord:cloud:sync';
const BASELINE_KEY = 'dechord:cloud:baseline';
const TOMBSTONE_KEY = 'dechord:cloud:deleted';
const TOMBSTONE_LIMIT = 500;
const EMPTY_DELETED: CloudLibrary['deleted'] = {
  likes: [],
  history: [],
  playlists: [],
  saved: [],
  cards: [],
  disliked: [],
};

/** Ids of downloaded and addon tracks: those exist on one device only. */
export function isLocalOnlyId(videoId: string): boolean {
  return videoId.startsWith('disk:') || videoId.startsWith('src:') || videoId.startsWith('dechord-local://');
}

export function isCloudSyncEnabled(): boolean {
  try {
    return localStorage.getItem(SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

type IdBaseline = CloudLibrary['deleted'];

/** The library as it stood when sync was first turned on: it stays on this device. */
function readBaseline(): IdBaseline | null {
  try {
    const raw = localStorage.getItem(BASELINE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<IdBaseline>;
    return { ...EMPTY_DELETED, ...parsed };
  } catch {
    return null;
  }
}

function writeBaseline(snapshot: LocalLibrarySnapshot): void {
  const clean = filterLocal(snapshot);
  const baseline: IdBaseline = {
    likes: clean.likes.map((t) => t.videoId),
    history: clean.history.map((t) => t.videoId),
    playlists: clean.playlists.map((p) => p.id),
    saved: clean.saved,
    cards: clean.cards.map((c) => c.id),
    disliked: clean.disliked,
  };
  try {
    localStorage.setItem(BASELINE_KEY, JSON.stringify(baseline));
  } catch {
    // Storage unavailable: this session still syncs new changes.
  }
}

export function setCloudSyncEnabled(enabled: boolean): void {
  try {
    if (enabled) {
      // Only library entries made after the account is turned on are uploaded.
      if (!readBaseline()) writeBaseline(librarySnapshot());
      localStorage.setItem(SYNC_KEY, '1');
    } else {
      localStorage.removeItem(SYNC_KEY);
    }
  } catch {
    // Private browsing: sync stays off for this session.
  }
}

/** Keeps only entries that were not already on this device before sync began. */
export function postAccountChanges(snapshot: LocalLibrarySnapshot, baseline: IdBaseline | null): LocalLibrarySnapshot {
  if (!baseline) return filterLocal(snapshot);
  const old = (key: keyof IdBaseline) => new Set(baseline[key]);
  return filterLocal({
    likes: snapshot.likes.filter((t) => !old('likes').has(t.videoId)),
    history: snapshot.history.filter((t) => !old('history').has(t.videoId)),
    playlists: snapshot.playlists.filter((p) => !old('playlists').has(p.id)),
    saved: snapshot.saved.filter((id) => !old('saved').has(id)),
    cards: snapshot.cards.filter((c) => !old('cards').has(c.id)),
    disliked: snapshot.disliked.filter((id) => !old('disliked').has(id)),
  });
}

function readTombstones(): CloudLibrary['deleted'] {
  try {
    const raw = localStorage.getItem(TOMBSTONE_KEY);
    if (!raw) return { ...EMPTY_DELETED };
    const parsed = JSON.parse(raw) as Partial<CloudLibrary['deleted']>;
    return {
      likes: Array.isArray(parsed.likes) ? parsed.likes : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
      saved: Array.isArray(parsed.saved) ? parsed.saved : [],
      cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      disliked: Array.isArray(parsed.disliked) ? parsed.disliked : [],
    };
  } catch {
    return { ...EMPTY_DELETED };
  }
}

function noteDeletions(before: LocalLibrarySnapshot, after: LocalLibrarySnapshot): void {
  const current = readTombstones();
  const add = (key: keyof CloudLibrary['deleted'], removed: string[]) => {
    const merged = [...new Set([...removed, ...current[key]])].slice(0, TOMBSTONE_LIMIT);
    current[key] = merged;
  };
  const ids = (tracks: Track[]) => new Set(tracks.map((t) => t.videoId));
  const removed = (a: Set<string>, b: Set<string>) => [...a].filter((id) => !b.has(id) && !isLocalOnlyId(id));

  add('likes', removed(ids(before.likes), ids(after.likes)));
  add('history', removed(ids(before.history), ids(after.history)));
  add('disliked', before.disliked.filter((id) => !after.disliked.includes(id) && !isLocalOnlyId(id)));
  add('playlists', before.playlists.map((p) => p.id).filter((id) => !after.playlists.some((p) => p.id === id)));
  add('saved', before.saved.filter((id) => !after.saved.includes(id)));
  add('cards', before.cards.map((c) => c.id).filter((id) => !after.cards.some((c) => c.id === id)));
  try {
    localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(current));
  } catch {
    // Full storage: deletions still apply in this session.
  }
}

function filterLocal(snapshot: LocalLibrarySnapshot): LocalLibrarySnapshot {
  const track = (t: Track) => !isLocalOnlyId(t.videoId);
  const playlist = (p: LocalPlaylist) => ({ ...p, tracks: p.tracks.filter(track) });
  return {
    likes: snapshot.likes.filter(track),
    history: snapshot.history.filter(track),
    playlists: snapshot.playlists.map(playlist).filter((p) => !isLocalOnlyId(p.id)),
    saved: snapshot.saved.filter((id) => !isLocalOnlyId(id)),
    cards: snapshot.cards.filter((card) => !isLocalOnlyId(card.id)),
    disliked: snapshot.disliked.filter((id) => !isLocalOnlyId(id)),
  };
}

function mergeTracks(a: Track[], b: Track[], deleted: string[]): Track[] {
  const gone = new Set(deleted);
  const byId = new Map<string, Track>();
  // Earlier entries are newer: a device's own recent metadata wins a title change.
  for (const track of [...a, ...b]) {
    if (gone.has(track.videoId) || isLocalOnlyId(track.videoId)) continue;
    if (!byId.has(track.videoId)) byId.set(track.videoId, track);
  }
  return [...byId.values()].slice(0, 200);
}

function mergeIds(a: string[], b: string[], deleted: string[]): string[] {
  const gone = new Set(deleted);
  return [...new Set([...a, ...b])].filter((id) => !gone.has(id) && !isLocalOnlyId(id));
}

function mergePlaylists(a: LocalPlaylist[], b: LocalPlaylist[], deleted: string[], trackDeleted: string[]): LocalPlaylist[] {
  const gone = new Set(deleted);
  const byId = new Map<string, LocalPlaylist>();
  for (const entry of [...a, ...b]) {
    if (gone.has(entry.id) || isLocalOnlyId(entry.id)) continue;
    const previous = byId.get(entry.id);
    if (!previous) {
      byId.set(entry.id, { ...entry, tracks: entry.tracks.filter((t) => !isLocalOnlyId(t.videoId)) });
    } else {
      // Keep the newer title, and the union of tracks from both devices.
      byId.set(entry.id, {
        ...previous,
        tracks: mergeTracks(previous.tracks, entry.tracks, trackDeleted),
      });
    }
  }
  return [...byId.values()];
}

function mergeCards(a: MusicItem[], b: MusicItem[], deleted: string[]): MusicItem[] {
  const gone = new Set(deleted);
  const byId = new Map<string, MusicItem>();
  for (const card of [...a, ...b]) {
    if (gone.has(card.id) || isLocalOnlyId(card.id)) continue;
    if (!byId.has(card.id) || byId.get(card.id)?.title === 'Playlist') byId.set(card.id, card);
  }
  return [...byId.values()];
}

/** Merges local and cloud libraries without losing either device's post-sign-in changes. */
export function mergeLibrary(local: LocalLibrarySnapshot, cloud: CloudLibrary | null): LocalLibrarySnapshot {
  const deleted = { ...EMPTY_DELETED, ...(cloud?.deleted ?? {}), ...readTombstones() };
  const left = filterLocal(local);
  const right: LocalLibrarySnapshot = cloud
    ? filterLocal({
        likes: cloud.likes ?? [],
        history: cloud.history ?? [],
        playlists: cloud.playlists ?? [],
        saved: cloud.saved ?? [],
        cards: cloud.cards ?? [],
        disliked: cloud.disliked ?? [],
      })
    : { likes: [], history: [], playlists: [], saved: [], cards: [], disliked: [] };
  const likes = mergeTracks(left.likes, right.likes, deleted.likes);
  const disliked = mergeIds(left.disliked, right.disliked, deleted.disliked);
  return {
    // A dislike beats a like from the other device.
    likes: likes.filter((track) => !disliked.includes(track.videoId)),
    history: mergeTracks(left.history, right.history, deleted.history),
    playlists: mergePlaylists(left.playlists, right.playlists, deleted.playlists, deleted.likes),
    saved: mergeIds(left.saved, right.saved, deleted.saved),
    cards: mergeCards(left.cards, right.cards, deleted.cards),
    disliked,
  };
}

export function libraryDoc(user: User) {
  return doc(firebaseDb, 'users', user.uid, 'library', 'main');
}

/** Reads the cloud once, merges it with this device, and pushes the result back. */
export async function reconcileCloudLibrary(user: User): Promise<void> {
  if (!isCloudSyncEnabled()) return;
  const snapshot = await getDoc(libraryDoc(user));
  const cloud = snapshot.exists() ? (snapshot.data() as CloudLibrary) : null;
  const before = librarySnapshot();
  const baseline = readBaseline();
  // Local keeps its pre-account library; the cloud only receives entries made since sign-in.
  const localMerged = mergeLibrary(before, cloud);
  if (JSON.stringify(localMerged) !== JSON.stringify(before)) applyLibrarySnapshot(localMerged);
  const cloudMerged = mergeLibrary(postAccountChanges(localMerged, baseline), cloud);
  const payload: CloudLibrary = {
    ...filterLocal(cloudMerged),
    schema: 2,
    updatedAt: Date.now(),
    deleted: readTombstones(),
  };
  if (!cloud || JSON.stringify({ ...cloud, updatedAt: 0 }) !== JSON.stringify({ ...payload, updatedAt: 0 })) {
    await setDoc(libraryDoc(user), payload, { merge: true });
  }
}

/** Watches the account's library in real time, and mirrors local changes into it. */
export function watchCloudLibrary(user: User): Unsubscribe {
  let writing = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let previous = librarySnapshot();

  const push = async () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (writing || !isCloudSyncEnabled()) return;
    writing = true;
    try {
      await reconcileCloudLibrary(user);
    } catch {
      // Offline or refused: local library remains intact and retries on the next change.
    } finally {
      writing = false;
    }
  };

  const unsubLocal = onLibraryChange(() => {
    const next = librarySnapshot();
    if (isCloudSyncEnabled()) noteDeletions(previous, next);
    previous = next;
    if (!isCloudSyncEnabled()) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => void push(), 500);
  });

  const unsubCloud = onSnapshot(libraryDoc(user), (snap) => {
    if (!snap.exists() || writing || !isCloudSyncEnabled()) return;
    const cloud = snap.data() as CloudLibrary;
    const local = librarySnapshot();
    const merged = mergeLibrary(local, cloud);
    if (JSON.stringify(merged) === JSON.stringify(local)) return;
    previous = merged;
    applyLibrarySnapshot(merged);
  }, () => {});

  void push();
  return () => {
    if (timer !== null) clearTimeout(timer);
    unsubLocal();
    unsubCloud();
  };
}
