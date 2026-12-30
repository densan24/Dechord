import { describe, expect, it } from 'vitest';
import type { Track } from './types';
import { applyReorder, nudgeIndex, reorderTracks } from './reorder';

const track = (videoId: string): Track => ({
  videoId,
  title: videoId,
  artists: [],
  album: null,
  durationSec: null,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
});

const ids = (tracks: Track[]) => tracks.map((t) => t.videoId);
const list = ['a', 'b', 'c', 'd'].map(track);

describe('reordering a playlist', () => {
  it('moves a row down and up without changing what is in the list', () => {
    expect(ids(applyReorder(list, 0, 2))).toEqual(['b', 'c', 'a', 'd']);
    expect(ids(applyReorder(list, 3, 1))).toEqual(['a', 'd', 'b', 'c']);
    expect(ids(applyReorder(list, 1, 1))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('clamps a drop past either end instead of losing the row', () => {
    expect(ids(applyReorder(list, 0, 99))).toEqual(['b', 'c', 'd', 'a']);
    expect(ids(applyReorder(list, 2, -5))).toEqual(['c', 'a', 'b', 'd']);
    expect(ids(applyReorder(list, 9, 1))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('never mutates the list it was given', () => {
    const before = ids(list);
    applyReorder(list, 0, 3);
    expect(ids(list)).toEqual(before);
    expect(list[0]).toBe(list[0]);
  });

  it('moves a row named by its video id', () => {
    expect(ids(reorderTracks(list, 'c', 0))).toEqual(['c', 'a', 'b', 'd']);
    expect(ids(reorderTracks(list, 'missing', 0))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('nudges a row one slot for a keyboard reorder, stopping at the ends', () => {
    expect(nudgeIndex(1, 1, 4)).toBe(2);
    expect(nudgeIndex(1, -1, 4)).toBe(0);
    expect(nudgeIndex(0, -1, 4)).toBe(0);
    expect(nudgeIndex(3, 1, 4)).toBe(3);
  });
});
