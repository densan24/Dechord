// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Track } from './types';
import { isCloudSyncEnabled, isLocalOnlyId, mergeLibrary, postAccountChanges, setCloudSyncEnabled, type CloudLibrary, type LocalLibrarySnapshot } from './cloud';
import { cloudSyncAccount, linkCloudAccount, noteCloudSignedOut, syncedOnly } from './cloud';
import { applyLibrarySnapshot, librarySnapshot } from './local';

const track = (videoId: string, title = videoId): Track => ({
  videoId,
  title,
  artists: [{ name: 'Artist', id: null }],
  album: null,
  durationSec: 200,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
});

const empty = (): LocalLibrarySnapshot => ({ likes: [], history: [], playlists: [], saved: [], cards: [], disliked: [] });

const cloud = (overrides: Partial<CloudLibrary> = {}): CloudLibrary => ({
  schema: 2,
  updatedAt: 1,
  ...empty(),
  deleted: { likes: [], history: [], playlists: [], saved: [], cards: [], disliked: [] },
  ...overrides,
});

describe('Dechord account sync', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('is opt-in, so pre-account libraries stay on the device', () => {
    expect(isCloudSyncEnabled()).toBe(false);
    setCloudSyncEnabled(true);
    expect(isCloudSyncEnabled()).toBe(true);
    setCloudSyncEnabled(false);
    expect(isCloudSyncEnabled()).toBe(false);
  });

  it('recognises downloaded and addon ids as device-only', () => {
    expect(isLocalOnlyId('disk:Artist - Song.flac')).toBe(true);
    expect(isLocalOnlyId('src:addon::song')).toBe(true);
    expect(isLocalOnlyId('dechord-local://track/Artist%20-%20Song.flac')).toBe(true);
    expect(isLocalOnlyId('dQw4w9WgXcQ')).toBe(false);
  });

  it('merges both devices, keeps this device’s own tracks, and never sends device-only ids', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      likes: [track('local-win'), track('disk:Local Song.flac')],
      playlists: [{ id: 'pl-local', title: 'Windows', createdAt: 1, updatedAt: 10, tracks: [track('p1'), track('disk:Local.flac')] }],
    };
    const otherDevice = cloud({
      likes: [track('cloud-win'), track('src:addon::x')],
      history: [track('cloud-play')],
      playlists: [{ id: 'pl-cloud', title: 'Android', createdAt: 2, updatedAt: 20, tracks: [track('p2')] }],
    });
    const merged = mergeLibrary(local, otherDevice);
    // The device keeps its own downloaded/local rows; the other device's device-only ids stay out.
    expect(merged.likes.map((t) => t.videoId)).toEqual(['local-win', 'cloud-win', 'disk:Local Song.flac']);
    expect(merged.history.map((t) => t.videoId)).toEqual(['cloud-play']);
    expect(merged.playlists.map((p) => p.id)).toEqual(['pl-local', 'pl-cloud']);
    expect(merged.playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['p1', 'disk:Local.flac']);
    // What would be uploaded holds none of the device-only ids.
    const upload = syncedOnly(merged);
    expect(upload.likes.map((t) => t.videoId)).toEqual(['local-win', 'cloud-win']);
    expect(upload.playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['p1']);
    expect(upload.playlists.flatMap((p) => p.tracks.map((t) => t.videoId))).not.toContain('src:addon::x');
  });

  it('keeps deletions deleted across devices', () => {
    localStorage.setItem('dechord:cloud:deleted', JSON.stringify({ likes: ['removed'], history: [], playlists: [], saved: [], cards: [], disliked: [] }));
    const merged = mergeLibrary({ ...empty(), likes: [track('kept')] }, cloud({ likes: [track('removed'), track('cloud-kept')] }));
    expect(merged.likes.map((t) => t.videoId)).toEqual(['kept', 'cloud-kept']);
  });

  it('honours tombstones from the cloud as well as this device', () => {
    const merged = mergeLibrary(
      { ...empty(), likes: [track('cloud-removed'), track('kept')] },
      cloud({
        likes: [track('kept'), track('cloud-removed')],
        deleted: {
          likes: ['cloud-removed'],
          history: [],
          playlists: [],
          saved: [],
          cards: [],
          disliked: [],
        },
      }),
    );
    expect(merged.likes.map((t) => t.videoId)).toEqual(['kept']);
  });

  it('lets a dislike win over a like from the other device', () => {
    const merged = mergeLibrary({ ...empty(), disliked: ['bad'] }, cloud({ likes: [track('bad'), track('good')] }));
    expect(merged.likes.map((t) => t.videoId)).toEqual(['good']);
    expect(merged.disliked).toEqual(['bad']);
  });

  it('syncs only library entries made after sync is turned on', () => {
    applyLibrarySnapshot({ ...empty(), likes: [track('old-like')], history: [track('old-play')] });
    setCloudSyncEnabled(true);
    applyLibrarySnapshot({ ...empty(), likes: [track('new-like'), track('old-like')], history: [track('old-play')] });
    const changes = postAccountChanges(librarySnapshot(), JSON.parse(localStorage.getItem('dechord:cloud:baseline')!));
    expect(changes.likes.map((t) => t.videoId)).toEqual(['new-like']);
    expect(changes.history).toEqual([]);
  });

  it('takes the track order from the device that changed the playlist last', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 100, tracks: [track('a'), track('b'), track('c')] }],
    };
    const reordered = cloud({
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 200, tracks: [track('c'), track('a'), track('b')] }],
    });
    expect(mergeLibrary(local, reordered).playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['c', 'a', 'b']);
  });

  it('keeps this device’s newer order over the cloud’s older one', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 300, tracks: [track('b'), track('a')] }],
    };
    const older = cloud({
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 200, tracks: [track('a'), track('b')] }],
    });
    expect(mergeLibrary(local, older).playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['b', 'a']);
  });

  it('keeps a track added on the other device when this device’s order is newer', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 300, tracks: [track('b'), track('a')] }],
    };
    const other = cloud({
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 200, tracks: [track('a'), track('b'), track('new')] }],
    });
    const merged = mergeLibrary(local, other).playlists[0]!;
    expect(merged.tracks.map((t) => t.videoId)).toEqual(['b', 'a', 'new']);
  });

  it('takes a rename from the newer device and keeps the older title as a fallback', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [{ id: 'pl', title: 'Old', createdAt: 1, updatedAt: 100, tracks: [] }],
    };
    const renamed = cloud({
      playlists: [{ id: 'pl', title: 'New', createdAt: 1, updatedAt: 250, tracks: [] }],
    });
    expect(mergeLibrary(local, renamed).playlists[0]!.title).toBe('New');
  });

  it('keeps this device’s order when both copies carry the same time', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [{ id: 'pl', title: 'Local', createdAt: 1, updatedAt: 100, tracks: [track('a'), track('b')] }],
    };
    const same = cloud({
      playlists: [{ id: 'pl', title: 'Cloud', createdAt: 1, updatedAt: 100, tracks: [track('b'), track('a')] }],
    });
    const merged = mergeLibrary(local, same).playlists[0]!;
    expect(merged.tracks.map((t) => t.videoId)).toEqual(['a', 'b']);
    expect(merged.title).toBe('Local');
  });
});

describe('linking an account to this device', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('remembers which account this device is linked to across a sign-out', () => {
    expect(cloudSyncAccount()).toBeNull();
    linkCloudAccount('uid-ada');
    expect(cloudSyncAccount()).toBe('uid-ada');
    noteCloudSignedOut();
    // Signing out stops sync but keeps who this device belonged to, so a
    // different account next time is recognised as different.
    expect(cloudSyncAccount()).toBe('uid-ada');
  });

  it('re-bases the baseline when a different account signs in, so nothing old is uploaded to them', () => {
    applyLibrarySnapshot({ ...empty(), likes: [track('made-for-ada')] });
    setCloudSyncEnabled(true);
    linkCloudAccount('uid-ada');
    // Ada adds one thing; then a different person signs in on this device.
    applyLibrarySnapshot({ ...empty(), likes: [track('ada-new'), track('made-for-ada')] });
    linkCloudAccount('uid-grace');
    // Grace starts from the library as it stands now: her first upload is empty.
    const changes = postAccountChanges(librarySnapshot(), JSON.parse(localStorage.getItem('dechord:cloud:baseline')!));
    expect(changes.likes).toEqual([]);
    expect(cloudSyncAccount()).toBe('uid-grace');
  });

  it('re-bases for a different account even when it signs in after a sign-out', () => {
    applyLibrarySnapshot({ ...empty(), likes: [track('made-for-ada')] });
    setCloudSyncEnabled(true);
    linkCloudAccount('uid-ada');
    noteCloudSignedOut();
    applyLibrarySnapshot({ ...empty(), likes: [track('ada-new'), track('made-for-ada')] });
    linkCloudAccount('uid-grace');
    const changes = postAccountChanges(librarySnapshot(), JSON.parse(localStorage.getItem('dechord:cloud:baseline')!));
    expect(changes.likes).toEqual([]);
  });

  it('keeps the same account’s baseline across sign-out and sign-in', () => {
    applyLibrarySnapshot({ ...empty(), likes: [track('before')] });
    setCloudSyncEnabled(true);
    linkCloudAccount('uid-ada');
    applyLibrarySnapshot({ ...empty(), likes: [track('after-sign-out'), track('before')] });
    noteCloudSignedOut();
    // Signing back in to the same account does not re-base: what changed
    // while signed out still merges with the cloud.
    linkCloudAccount('uid-ada');
    const changes = postAccountChanges(librarySnapshot(), JSON.parse(localStorage.getItem('dechord:cloud:baseline')!));
    expect(changes.likes.map((t) => t.videoId)).toEqual(['after-sign-out']);
    expect(localStorage.getItem('dechord:cloud:baseline')).not.toBeNull();
  });

  it('keeps the local library when sync is paused or the account signs out', () => {
    applyLibrarySnapshot({ ...empty(), likes: [track('mine')], playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 1, tracks: [track('a')] }] });
    setCloudSyncEnabled(true);
    setCloudSyncEnabled(false);
    expect(librarySnapshot().likes.map((t) => t.videoId)).toEqual(['mine']);
    expect(librarySnapshot().playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['a']);
  });
});

describe('offline edits and reconnect', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps an offline reorder locally and merges it when the other device’s edit is older', () => {
    setCloudSyncEnabled(true);
    applyLibrarySnapshot({
      ...empty(),
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 500, tracks: [track('b'), track('a')] }],
    });
    // The cloud still has the order from before this device went offline.
    const cloudCopy = cloud({
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 100, tracks: [track('a'), track('b')] }],
    });
    const merged = mergeLibrary(librarySnapshot(), cloudCopy);
    expect(merged.playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['b', 'a']);
  });

  it('keeps both devices’ additions when they edited different playlists while offline', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [{ id: 'pl-a', title: 'Windows list', createdAt: 1, updatedAt: 200, tracks: [track('win-song')] }],
    };
    const cloudCopy = cloud({
      playlists: [{ id: 'pl-b', title: 'Android list', createdAt: 2, updatedAt: 150, tracks: [track('phone-song')] }],
    });
    const merged = mergeLibrary(local, cloudCopy);
    expect(merged.playlists.map((p) => p.id).sort()).toEqual(['pl-a', 'pl-b']);
    expect(merged.playlists.find((p) => p.id === 'pl-a')!.tracks.map((t) => t.videoId)).toEqual(['win-song']);
    expect(merged.playlists.find((p) => p.id === 'pl-b')!.tracks.map((t) => t.videoId)).toEqual(['phone-song']);
  });

  it('keeps a playlist added offline alongside the cloud’s copy of the other device', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [{ id: 'pl-offline', title: 'Made on the plane', createdAt: 9, updatedAt: 9, tracks: [track('offline-song')] }],
    };
    const merged = mergeLibrary(local, cloud({ playlists: [{ id: 'pl-cloud', title: 'At home', createdAt: 3, updatedAt: 3, tracks: [track('home-song')] }] }));
    expect(merged.playlists.map((p) => p.id)).toEqual(['pl-offline', 'pl-cloud']);
  });

  it('drops a duplicate track when both devices added the same song', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 200, tracks: [track('same'), track('local-only')] }],
    };
    const cloudCopy = cloud({
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 100, tracks: [track('same'), track('cloud-only')] }],
    });
    const merged = mergeLibrary(local, cloudCopy);
    expect(merged.playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['same', 'local-only', 'cloud-only']);
  });

  it('lets a deleted playlist stay deleted after the other device reconnects', () => {
    localStorage.setItem(
      'dechord:cloud:deleted',
      JSON.stringify({ likes: [], history: [], playlists: ['pl-gone'], saved: [], cards: [], disliked: [] }),
    );
    const local: LocalLibrarySnapshot = { ...empty() };
    const cloudCopy = cloud({
      playlists: [{ id: 'pl-gone', title: 'Gone', createdAt: 1, updatedAt: 300, tracks: [track('x')] }],
    });
    expect(mergeLibrary(local, cloudCopy).playlists).toEqual([]);
  });
});

describe('keeping this device’s own library through a merge', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('does not strip downloaded or local-file music from this device when merging', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      likes: [track('yt-song'), track('disk:My Download.flac')],
      history: [track('src:addon::local-song')],
      playlists: [
        {
          id: 'dechord-pl',
          title: 'Mine',
          createdAt: 1,
          updatedAt: 2,
          tracks: [track('yt-song'), track('disk:My Download.flac')],
        },
      ],
    };
    const merged = mergeLibrary(local, cloud());
    // The device's own tracks are still here after the merge.
    expect(merged.likes.map((t) => t.videoId)).toEqual(['yt-song', 'disk:My Download.flac']);
    expect(merged.history.map((t) => t.videoId)).toEqual(['src:addon::local-song']);
    expect(merged.playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['yt-song', 'disk:My Download.flac']);
  });

  it('keeps a device-only playlist through a merge, even when it is the playlists page’s own list', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [{ id: 'dechord-local-pl', title: 'On the plane', createdAt: 1, updatedAt: 1, tracks: [track('a')] }],
    };
    expect(mergeLibrary(local, cloud()).playlists.map((p) => p.id)).toEqual(['dechord-local-pl']);
  });

  it('does not remove a song from a playlist because it was un-liked', () => {
    localStorage.setItem(
      'dechord:cloud:deleted',
      JSON.stringify({ likes: ['unliked'], history: [], playlists: [], saved: [], cards: [], disliked: [] }),
    );
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 50, tracks: [track('unliked'), track('kept')] }],
    };
    // Un-liking a song takes it out of Liked Songs, not out of playlists it was added to.
    expect(mergeLibrary(local, cloud()).playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['unliked', 'kept']);
  });
});

describe('removing a song from a playlist on one device', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stays removed after merging with the other device’s older copy', () => {
    // Windows removed 'b' at time 300; Android's copy still lists it.
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [
        { id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 300, tracks: [track('a'), track('c')], removed: { b: 300 } },
      ],
    };
    const other = cloud({
      playlists: [{ id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 200, tracks: [track('a'), track('b'), track('c')] }],
    });
    const merged = mergeLibrary(local, other);
    expect(merged.playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['a', 'c']);
  });

  it('puts the song back when it is added again on either device', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [
        { id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 400, tracks: [track('a'), track('b')], removed: {} },
      ],
    };
    const other = cloud({
      playlists: [
        { id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 300, tracks: [track('a')], removed: { b: 300 } },
      ],
    });
    // The newer edit (re-adding b here) wins over the older removal.
    expect(mergeLibrary(local, other).playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['a', 'b']);
  });

  it('lets a newer removal win over an older edit elsewhere', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      playlists: [
        { id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 100, tracks: [track('a'), track('b'), track('c')] },
      ],
    };
    const other = cloud({
      playlists: [
        { id: 'pl', title: 'Trip', createdAt: 1, updatedAt: 500, tracks: [track('c'), track('a')], removed: { b: 500 } },
      ],
    });
    expect(mergeLibrary(local, other).playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['c', 'a']);
  });
});

describe('likes, history and saved collections ride the same sync', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('brings a like made on the other device into this library', () => {
    const other = cloud({ likes: [track('liked-on-android')] });
    expect(mergeLibrary({ ...empty() }, other).likes.map((t) => t.videoId)).toEqual(['liked-on-android']);
  });

  it('keeps a like and a saved playlist from both devices, newest metadata first', () => {
    const local: LocalLibrarySnapshot = {
      likes: [track('song', 'New Title')],
      history: [],
      playlists: [],
      saved: ['OLAK5uy_saved-cloud'],
      cards: [],
      disliked: [],
    };
    const other = cloud({
      likes: [track('song', 'Old Title'), track('android-like')],
      saved: ['VLPL_saved-android'],
    });
    const merged = mergeLibrary(local, other);
    expect(merged.likes.map((t) => t.videoId)).toEqual(['song', 'android-like']);
    expect(merged.likes[0]!.title).toBe('New Title');
    expect(merged.saved).toEqual(['OLAK5uy_saved-cloud', 'VLPL_saved-android']);
  });

  it('merges play history from both devices', () => {
    const local: LocalLibrarySnapshot = { ...empty(), history: [track('played-on-windows')] };
    const other = cloud({ history: [track('played-on-android')] });
    expect(mergeLibrary(local, other).history.map((t) => t.videoId)).toEqual(['played-on-windows', 'played-on-android']);
  });
});
