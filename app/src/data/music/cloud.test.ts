// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Track } from './types';
import { isCloudSyncEnabled, isLocalOnlyId, mergeLibrary, postAccountChanges, setCloudSyncEnabled, type CloudLibrary, type LocalLibrarySnapshot } from './cloud';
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

  it('merges both devices while never uploading device-only ids', () => {
    const local: LocalLibrarySnapshot = {
      ...empty(),
      likes: [track('local-win'), track('disk:Local Song.flac')],
      playlists: [{ id: 'pl-local', title: 'Windows', createdAt: 1, tracks: [track('p1'), track('disk:Local.flac')] }],
    };
    const otherDevice = cloud({
      likes: [track('cloud-win'), track('src:addon::x')],
      history: [track('cloud-play')],
      playlists: [{ id: 'pl-cloud', title: 'Android', createdAt: 2, tracks: [track('p2')] }],
    });
    const merged = mergeLibrary(local, otherDevice);
    expect(merged.likes.map((t) => t.videoId)).toEqual(['local-win', 'cloud-win']);
    expect(merged.history.map((t) => t.videoId)).toEqual(['cloud-play']);
    expect(merged.playlists.map((p) => p.id)).toEqual(['pl-local', 'pl-cloud']);
    expect(merged.playlists[0]!.tracks.map((t) => t.videoId)).toEqual(['p1']);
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
});
