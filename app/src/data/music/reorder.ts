/**
 * Reordering a playlist on this device.
 *
 * The track order is part of the playlist and syncs, so every move is a
 * stamped local change. These helpers are pure: given the tracks and a drag
 * or a keyboard nudge, where does the moved row land?
 */
import type { Track } from './types';

/** The tracks with the row at [fromIndex] put at [toIndex], clamped to the list. */
export function applyReorder(tracks: Track[], fromIndex: number, toIndex: number): Track[] {
  const copy = tracks.map((track) => ({ ...track }));
  if (fromIndex === toIndex || fromIndex < 0 || fromIndex >= copy.length) return copy;
  const [moved] = copy.splice(fromIndex, 1);
  const to = Math.max(0, Math.min(toIndex, copy.length));
  copy.splice(to, 0, moved!);
  return copy;
}

/** The tracks with [videoId] put at [toIndex], for a caller that names the row by id. */
export function reorderTracks(tracks: Track[], videoId: string, toIndex: number): Track[] {
  const from = tracks.findIndex((track) => track.videoId === videoId);
  if (from < 0) return tracks.map((track) => ({ ...track }));
  return applyReorder(tracks, from, toIndex);
}

/** The index a row moved by [delta] lands on (clamped, never out of range). */
export function nudgeIndex(index: number, delta: number, length: number): number {
  if (length <= 0) return index;
  return Math.max(0, Math.min(length - 1, index + delta));
}
