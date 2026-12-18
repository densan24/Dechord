/**
 * The library sections, in Apple's sidebar order (report §1: Recently Added ·
 * Artists · Albums · Songs · Made for You).
 *
 * BitChord's version listed YouTube Music's library browse ids
 * (`FEmusic_history`, `FEmusic_liked_videos`, …). Those only exist on the music
 * host, and only for an account with a subscription — so Dechord's sections are
 * built from the device's own library instead (`local.ts`), and there is no
 * browse id to list here any more.
 */
export const LIBRARY_SECTIONS = {
  recent: { title: 'Recently Played' },
  artists: { title: 'Artists' },
  albums: { title: 'Saved' },
  songs: { title: 'Liked Songs' },
  'made-for-you': { title: 'Made for You' },
  playlists: { title: 'Playlists' },
} as const;

export type LibrarySection = keyof typeof LIBRARY_SECTIONS;

export function isLibrarySection(value: string): value is LibrarySection {
  return Object.hasOwn(LIBRARY_SECTIONS, value);
}

/**
 * YouTube Music's "Liked Music" list id. Nothing asks YouTube for it any more;
 * the id is kept because the queue and the share links still use it as the name
 * of the liked set.
 */
export const LIKED_MUSIC_PLAYLIST = 'LM';
