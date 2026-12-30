/**
 * Account-scoped synchronization of Dechord's own library.
 *
 * Downloads, cached streams, thumbnails and device-only files never leave the
 * device: their ids (`disk:`, `src:`, `dechord-local://`) are filtered out before
 * anything is written to Firestore. Sync is opt-in, so a library that predates
 * the account is never uploaded without the listener asking for it.
 */
import { create } from 'zustand';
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

/** The library as it stood when sync was first turned on: it stays on this device. */
function readBaseline(): LocalLibrarySnapshot | null {
  try {
    const raw = localStorage.getItem(BASELINE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalLibrarySnapshot>;
    return {
      likes: Array.isArray(parsed.likes) ? parsed.likes : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
      saved: Array.isArray(parsed.saved) ? parsed.saved : [],
      cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      disliked: Array.isArray(parsed.disliked) ? parsed.disliked : [],
    };
  } catch {
    return null;
  }
}

function writeBaseline(snapshot: LocalLibrarySnapshot): void {
  try {
    localStorage.setItem(BASELINE_KEY, JSON.stringify(filterLocal(snapshot)));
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
      useCloudSync.getState().setError(null);
      useCloudSync.setState({ status: 'idle' });
    } else {
      localStorage.removeItem(SYNC_KEY);
      useCloudSync.getState().setOff();
    }
  } catch {
    // Private browsing: sync stays off for this session.
  }
}

/**
 * The account this device last synced with, so switching accounts never
 * carries one person's library into another's cloud document.
 */
const ACCOUNT_KEY = 'dechord:cloud:account';

export function cloudSyncAccount(): string | null {
  try {
    return localStorage.getItem(ACCOUNT_KEY);
  } catch {
    return null;
  }
}

/**
 * Starts or re-bases sync for [uid]. Sync stays on if it already was: the
 * local library is kept, and edits made while it was off become the new
 * baseline, so a different account only ever uploads what changed from here.
 * Called when an account signs in or the signed-in account changes.
 *
 * The key is kept when the account signs out: it names the last account this
 * device synced, so the next different account re-bases instead of receiving
 * the previous person's changes.
 */
export function linkCloudAccount(uid: string): void {
  const previous = cloudSyncAccount();
  if (previous === uid) return;
  try {
    localStorage.setItem(ACCOUNT_KEY, uid);
    // A different person's account starts from this device's library as it
    // stands now: nothing that was here before linking is uploaded to them.
    if (previous !== null) writeBaseline(librarySnapshot());
  } catch {
    // Storage unavailable: sync behaves as before for this session.
  }
  useCloudSync.setState({ lastSyncedAt: null });
}

/** Signing out stops the watcher; the record of the last account stays for the next link. */
export function noteCloudSignedOut(): void {
  useCloudSync.setState({ lastSyncedAt: null });
}

/**
 * Keeps only entries that were not already on this device before sync began.
 * Edits to an existing playlist or saved card after sync began are included as
 * changes; untouched pre-account entries stay local.
 */
export function postAccountChanges(
  snapshot: LocalLibrarySnapshot,
  baseline: LocalLibrarySnapshot | null,
): LocalLibrarySnapshot {
  const clean = filterLocal(snapshot);
  if (!baseline) return clean;
  const before = filterLocal(baseline);
  const oldIds = (items: { videoId: string }[]) => new Set(items.map((item) => item.videoId));
  const oldLikes = oldIds(before.likes);
  const oldHistory = oldIds(before.history);
  const oldSaved = new Set(before.saved);
  const oldDisliked = new Set(before.disliked);
  const oldPlaylists = new Map(before.playlists.map((p) => [p.id, JSON.stringify(p)]));
  const oldCards = new Map(before.cards.map((c) => [c.id, JSON.stringify(c)]));
  return {
    likes: clean.likes.filter((t) => !oldLikes.has(t.videoId)),
    history: clean.history.filter((t) => !oldHistory.has(t.videoId)),
    playlists: clean.playlists.filter((p) => oldPlaylists.get(p.id) !== JSON.stringify(p)),
    saved: clean.saved.filter((id) => !oldSaved.has(id)),
    cards: clean.cards.filter((c) => oldCards.get(c.id) !== JSON.stringify(c)),
    disliked: clean.disliked.filter((id) => !oldDisliked.has(id)),
  };
}

/** Deletion tombstones are shared: a delete on one device must stay deleted on all. */
function mergeDeleted(...lists: (CloudLibrary['deleted'] | undefined)[]): CloudLibrary['deleted'] {
  const out = { ...EMPTY_DELETED };
  for (const list of lists) {
    for (const key of Object.keys(out) as (keyof CloudLibrary['deleted'])[]) {
      out[key] = [...new Set([...out[key], ...(list?.[key] ?? [])])]
        .filter((id) => !isLocalOnlyId(id))
        .slice(0, TOMBSTONE_LIMIT);
    }
  }
  return out;
}

function readTombstones(): CloudLibrary['deleted'] {
  try {
    const raw = localStorage.getItem(TOMBSTONE_KEY);
    if (!raw) return { ...EMPTY_DELETED };
    const parsed = JSON.parse(raw) as Partial<CloudLibrary['deleted']>;
    return mergeDeleted({
      likes: Array.isArray(parsed.likes) ? parsed.likes : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
      saved: Array.isArray(parsed.saved) ? parsed.saved : [],
      cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      disliked: Array.isArray(parsed.disliked) ? parsed.disliked : [],
    });
  } catch {
    return { ...EMPTY_DELETED };
  }
}

function noteDeletions(before: LocalLibrarySnapshot, after: LocalLibrarySnapshot): void {
  const ids = (tracks: Track[]) => new Set(tracks.map((t) => t.videoId));
  const removed = (a: Set<string>, b: Set<string>) => [...a].filter((id) => !b.has(id) && !isLocalOnlyId(id));
  const current = mergeDeleted(
    readTombstones(),
    {
      likes: removed(ids(before.likes), ids(after.likes)),
      history: removed(ids(before.history), ids(after.history)),
      disliked: before.disliked.filter((id) => !after.disliked.includes(id)),
      playlists: before.playlists.map((p) => p.id).filter((id) => !after.playlists.some((p) => p.id === id)),
      saved: before.saved.filter((id) => !after.saved.includes(id)),
      cards: before.cards.map((c) => c.id).filter((id) => !after.cards.some((c) => c.id === id)),
    },
  );
  try {
    localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(current));
  } catch {
    // Full storage: deletions still apply in this session.
  }
}

/** The part of a library that is safe to send to the account: no device-only entries. */
export function syncedOnly(snapshot: LocalLibrarySnapshot): LocalLibrarySnapshot {
  return filterLocal(snapshot);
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

/**
 * Tracks from this device and the account, each id once. This device's own
 * downloaded and local-file tracks stay: they exist nowhere else, so dropping
 * them in a merge would delete them from the library. The account's copy never
 * contributes device-only ids.
 */
function mergeTracks(local: Track[], remote: Track[], deleted: string[]): Track[] {
  const gone = new Set(deleted);
  const byId = new Map<string, Track>();
  // Earlier entries are newer: a device's own recent metadata wins a title change.
  for (const track of [...local, ...remote.filter((t) => !isLocalOnlyId(t.videoId))]) {
    if (gone.has(track.videoId)) continue;
    if (!byId.has(track.videoId)) byId.set(track.videoId, track);
  }
  return [...byId.values()];
}

/** Ids from both sides, keeping device-only ids this device holds; the account cannot add them. */
function mergeIds(a: string[], b: string[], deleted: string[]): string[] {
  const gone = new Set(deleted);
  return [...new Set([...a, ...b.filter((id) => !isLocalOnlyId(id))])].filter((id) => !gone.has(id));
}

/** Drops device-only tracks and makes sure a stored copy carries a timestamp. */
function cloudPlaylist(entry: LocalPlaylist): LocalPlaylist {
  // Firestore refuses an `undefined` field value, so an empty map is left off.
  const removed = entry.removed
    ? Object.fromEntries(Object.entries(entry.removed).filter(([videoId]) => !isLocalOnlyId(videoId)))
    : null;
  const { removed: _dropped, ...rest } = entry;
  return {
    ...rest,
    createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
    updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : (entry.createdAt || 0),
    tracks: entry.tracks.filter((track) => !isLocalOnlyId(track.videoId)),
    ...(removed && Object.keys(removed).length ? { removed } : {}),
  };
}

/**
 * One playlist as the two devices hold it. Whichever copy was changed last
 * sets the title and the track order; the other device's tracks are kept, so
 * an add on one phone is not lost because the other was reordered. A tie keeps
 * this device's order, which is the one its listener is looking at.
 *
 * A song removed from the playlist on either device stays removed: the
 * playlist's `removed` map (video id → when removed) is compared with the
 * song's addition into the winning copy's order.
 */
function mergePlaylistPair(local: LocalPlaylist, cloud: LocalPlaylist): LocalPlaylist {
  const newer = cloud.updatedAt > local.updatedAt ? cloud : local;
  const other = newer === cloud ? local : cloud;
  const removedAt = mergeRemoved(newer.removed, other.removed);
  // A removal made with the newer edit is honored: the song was taken out of
  // this playlist on purpose and the copy that still lists it is just older.
  // A removal from an older copy yields to a newer edit elsewhere, because
  // that edit may have added the song back. Erring this way resurrects a row
  // rather than losing one.
  const gone = Object.entries(newer.removed ?? {})
    .filter(([videoId, at]) => !newer.tracks.some((track) => track.videoId === videoId) && at >= other.updatedAt)
    .map(([videoId]) => videoId);
  const tracks = mergeTracks(newer.tracks, other.tracks, gone);
  // Forget removals for songs that are back in the playlist.
  const present = new Set(tracks.map((track) => track.videoId));
  const removed: Record<string, number> = {};
  for (const [videoId, at] of Object.entries(removedAt)) {
    if (!present.has(videoId)) removed[videoId] = at;
  }
  return {
    ...newer,
    title: newer.title || other.title,
    tracks,
    removed,
  };
}

/** Removals from both copies, the later time for a song removed on both. */
function mergeRemoved(a: Record<string, number> | undefined, b: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const source of [a, b]) {
    for (const [videoId, at] of Object.entries(source ?? {})) {
      if (isLocalOnlyId(videoId)) continue;
      if (!(videoId in out) || at > out[videoId]!) out[videoId] = at;
    }
  }
  return out;
}

function mergePlaylists(a: LocalPlaylist[], b: LocalPlaylist[], deleted: string[]): LocalPlaylist[] {
  const gone = new Set(deleted);
  const byId = new Map<string, LocalPlaylist>();
  for (const entry of [...a, ...b]) {
    if (gone.has(entry.id) || isLocalOnlyId(entry.id)) continue;
    const clean = cloudPlaylist(entry);
    const previous = byId.get(entry.id);
    if (!previous) {
      byId.set(entry.id, clean);
    } else {
      byId.set(entry.id, mergePlaylistPair(previous, clean));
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

/**
 * Merges local and cloud libraries without losing either device's post-sign-in
 * changes. Returns the library this device should hold: its own downloaded and
 * local-file entries are kept as they are, and only synced entries merge.
 */
export function mergeLibrary(local: LocalLibrarySnapshot, cloud: CloudLibrary | null): LocalLibrarySnapshot {
  const deleted = mergeDeleted(cloud?.deleted, readTombstones());
  const own = filterLocal(local);
  const remote: LocalLibrarySnapshot = cloud
    ? filterLocal({
        likes: cloud.likes ?? [],
        history: cloud.history ?? [],
        playlists: cloud.playlists ?? [],
        saved: cloud.saved ?? [],
        cards: cloud.cards ?? [],
        disliked: cloud.disliked ?? [],
      })
    : { likes: [], history: [], playlists: [], saved: [], cards: [], disliked: [] };
  const likes = mergeTracks(own.likes, remote.likes, deleted.likes);
  const disliked = mergeIds(own.disliked, remote.disliked, deleted.disliked);
  const merged: LocalLibrarySnapshot = {
    // A dislike beats a like from the other device.
    likes: likes.filter((track) => !disliked.includes(track.videoId)),
    history: mergeTracks(own.history, remote.history, deleted.history),
    playlists: mergePlaylists(own.playlists, remote.playlists, deleted.playlists),
    saved: mergeIds(own.saved, remote.saved, deleted.saved),
    cards: mergeCards(own.cards, remote.cards, deleted.cards),
    disliked,
  };
  return withOwnDeviceOnly(local, merged);
}

/**
 * Puts back the entries that only exist on this device: downloaded and
 * local-file likes, plays, playlist rows and playlists. They are never synced,
 * so a merge has no opinion about them and must not lose them.
 */
function withOwnDeviceOnly(local: LocalLibrarySnapshot, merged: LocalLibrarySnapshot): LocalLibrarySnapshot {
  const ownTrack = (t: Track) => isLocalOnlyId(t.videoId);
  const ownRows = new Map<string, Track[]>();
  for (const playlist of local.playlists) {
    const rows = playlist.tracks.filter(ownTrack);
    if (rows.length) ownRows.set(playlist.id, rows);
  }
  const playlists = [
    ...merged.playlists.map((playlist) => {
      const own = ownRows.get(playlist.id);
      if (!own?.length) return playlist;
      const have = new Set(playlist.tracks.map((t) => t.videoId));
      return { ...playlist, tracks: [...playlist.tracks, ...own.filter((t) => !have.has(t.videoId))] };
    }),
    ...local.playlists.filter((playlist) => isLocalOnlyId(playlist.id)).map((playlist) => ({ ...playlist, tracks: [...playlist.tracks] })),
  ];
  return {
    likes: [...merged.likes, ...local.likes.filter(ownTrack)],
    history: [...merged.history, ...local.history.filter(ownTrack)],
    playlists,
    saved: [...merged.saved, ...local.saved.filter(isLocalOnlyId)],
    cards: [...merged.cards, ...local.cards.filter((card) => isLocalOnlyId(card.id))],
    disliked: [...merged.disliked, ...local.disliked.filter(isLocalOnlyId)],
  };
}

/**
 * Visible sync status for the Dechord Account card: what it is doing, when it
 * last reached the account, and the last failure. Kept in a store so the card
 * can show it and the watcher can set it from whichever device is open.
 */
export type CloudSyncStatus = 'off' | 'idle' | 'syncing' | 'error';

interface CloudSyncState {
  status: CloudSyncStatus;
  lastSyncedAt: number | null;
  error: string | null;
  setError: (error: string | null) => void;
  setSyncing: () => void;
  setSynced: (at: number) => void;
  setOff: () => void;
}

export const useCloudSync = create<CloudSyncState>()((set) => ({
  status: isCloudSyncEnabled() ? 'idle' : 'off',
  lastSyncedAt: null,
  error: null,
  setError: (error) => set(error ? { error, status: 'error' } : { error }),
  setSyncing: () => set({ status: 'syncing' }),
  setSynced: (at) => set({ status: 'idle', lastSyncedAt: at, error: null }),
  setOff: () => set({ status: 'off', error: null }),
}));

export function libraryDoc(user: User) {
  return doc(firebaseDb, 'users', user.uid, 'library', 'main');
}

/** Reads the cloud once, merges it with this device, and pushes the result back. */
export async function reconcileCloudLibrary(user: User): Promise<void> {
  if (!isCloudSyncEnabled()) return;
  useCloudSync.getState().setSyncing();
  try {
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
      deleted: mergeDeleted(cloud?.deleted, readTombstones()),
    };
    if (!cloud || JSON.stringify({ ...cloud, updatedAt: 0 }) !== JSON.stringify({ ...payload, updatedAt: 0 })) {
      await setDoc(libraryDoc(user), payload, { merge: true });
    }
    useCloudSync.getState().setSynced(Date.now());
  } catch (error) {
    // Nothing is written to the device library on the way in, and the cloud
    // copy is only ever replaced by a merged one, so a failure is recoverable.
    useCloudSync.getState().setError('Couldn’t reach the Dechord account. Your library stays on this device.');
    throw error;
  }
}

/** Watches the account's library in real time, and mirrors local changes into it. */
export function watchCloudLibrary(user: User): Unsubscribe {
  let writing = false;
  let reconcileAfter = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let previous = librarySnapshot();
  /** Offline edits are kept and sent later: retry on a timer, and on reconnect. */
  const RETRY_START_MS = 15_000;
  const RETRY_MAX_MS = 120_000;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelay = RETRY_START_MS;

  const clearRetry = () => {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  };

  const scheduleRetry = () => {
    if (retryTimer !== null) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void push();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
  };

  const push = async () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (writing || !isCloudSyncEnabled()) return;
    writing = true;
    try {
      await reconcileCloudLibrary(user);
      retryDelay = RETRY_START_MS;
      clearRetry();
    } catch {
      // Offline or refused: local library remains intact; try again on the
      // timer, and sooner if the browser reports a connection.
      scheduleRetry();
    } finally {
      writing = false;
      // A snapshot arrived during the write: reconcile again so it isn't lost.
      if (reconcileAfter) {
        reconcileAfter = false;
        void push();
      }
    }
  };

  const onOnline = () => {
    if (isCloudSyncEnabled()) void push();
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
    if (!snap.exists() || !isCloudSyncEnabled()) return;
    if (writing) {
      reconcileAfter = true;
      return;
    }
    const cloud = snap.data() as CloudLibrary;
    const local = librarySnapshot();
    const merged = mergeLibrary(local, cloud);
    if (JSON.stringify(merged) === JSON.stringify(local)) return;
    previous = merged;
    applyLibrarySnapshot(merged);
  }, () => useCloudSync.getState().setError('Couldn’t read the Dechord account library.'));

  window.addEventListener('online', onOnline);
  void push();
  return () => {
    window.removeEventListener('online', onOnline);
    clearRetry();
    if (timer !== null) clearTimeout(timer);
    unsubLocal();
    unsubCloud();
  };
}
