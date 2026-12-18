/**
 * The app's catalogue API.
 *
 * Dechord's version of this file was a thin wrapper over `yt.music.*`:
 * YouTube Music's home feed, its library sections (`FEmusic_liked_videos`), its
 * album ids (`MPREb_…`), its moods-and-genres page. All of that is served only
 * by music.youtube.com, which is exactly the host that doesn't answer in
 * Malawi. Dechord keeps this file's shape — the pages, the queue and the player
 * all call the functions below — and puts a YouTube source underneath:
 *
 *   • catalogue  → `yt/source.ts` (www.youtube.com, the ordinary WEB client)
 *   • library    → `local.ts` (on the device, no account)
 *
 * Nothing here talks to a music host, needs a Google account, or fabricates a
 * section YouTube can't fill.
 */

import { asRecord, bestThumbnail, findOne, type Raw } from '@/data/music/yt/client';
import * as yt from '@/data/music/yt/source';
import * as local from './local';
import { LIBRARY_SECTIONS, type LibrarySection } from './library';
import type {
  AlbumPage,
  ArtistPage,
  BrowseLink,
  BrowsePage,
  CategoryGroup,
  MusicItem,
  PlaylistPage,
  SearchResults,
  Shelf,
  Suggestions,
  Track,
} from './types';

export interface Paged<T> {
  data: T;
  next: (() => Promise<Paged<T>>) | null;
}

// ---- Playable things as items ----------------------------------------------

/** A Track as a card (used by the local library sections). */
function itemOfTrack(track: Track): MusicItem {
  return {
    kind: 'video',
    id: track.videoId,
    title: track.title,
    subtitle: track.artists.map((artist) => artist.name).join(', '),
    artists: track.artists,
    album: track.album,
    thumbnail: track.thumbnail,
    wide: true,
    durationSec: track.durationSec,
    explicit: track.explicit,
  };
}

/** The genres Home and the Genres page show, from Settings → Content. */
export function genres(): string[] {
  try {
    const raw = localStorage.getItem('dechord:genres');
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const clean = parsed.map((entry) => String(entry).trim()).filter(Boolean);
        if (clean.length) return clean;
      }
    }
  } catch {
    // Fall through to the defaults.
  }
  return [...yt.DEFAULT_GENRES];
}

export function setGenres(list: string[]) {
  try {
    localStorage.setItem('dechord:genres', JSON.stringify(list.map((entry) => entry.trim()).filter(Boolean)));
  } catch {
    // Not persisted.
  }
}

// ---- Home ------------------------------------------------------------------

/** How many genre rows Home loads per page. */
const HOME_PAGE = 3;

function localShelves(): Shelf[] {
  const shelves: Shelf[] = [];
  const recent = local.history();
  if (recent.length >= 2) {
    shelves.push({
      title: 'Recently played',
      strapline: null,
      layout: 'video',
      items: recent.slice(0, 20).map(itemOfTrack),
      seeAll: { browseId: 'dechord:library:recent', params: null },
    });
  }
  const saved = local.playlists().filter((entry) => entry.tracks.length);
  if (saved.length) {
    shelves.push({
      title: 'Your playlists',
      strapline: null,
      layout: 'square',
      items: saved.slice(0, 12).map((entry) => ({
        kind: 'playlist' as const,
        id: `dechord:playlist:${entry.id}`,
        title: entry.title,
        subtitle: `${entry.tracks.length} ${entry.tracks.length === 1 ? 'track' : 'tracks'}`,
        artists: [],
        album: null,
        thumbnail: entry.tracks[0]?.thumbnail ?? null,
        wide: false,
        durationSec: null,
        explicit: false,
      })),
      seeAll: { browseId: 'dechord:library:playlists', params: null },
    });
  }
  const liked = local.likedTracks();
  if (liked.length >= 2) {
    shelves.push({
      title: 'Liked',
      strapline: null,
      layout: 'video',
      items: liked.slice(0, 20).map(itemOfTrack),
      seeAll: { browseId: 'dechord:library:songs', params: null },
    });
  }
  return shelves;
}

/**
 * Home: what's on this device first, then YouTube by genre.
 *
 * There is deliberately no "made for you" row: an algorithmic feed needs an
 * account and a watch history on YouTube's side, and Dechord doesn't have one.
 * The genre rows are real YouTube results, and the rest of the list is paged —
 * "load more" appends the next genres rather than pretending to scroll forever.
 */
export async function fetchHome(): Promise<Paged<Shelf[]>> {
  const list = genres();
  const head = localShelves();
  const page = await pageOfGenres(list, 0);
  return { data: [...head, ...page.data], next: page.next };
}

async function pageOfGenres(list: string[], from: number): Promise<Paged<Shelf[]>> {
  const slice = list.slice(from, from + HOME_PAGE);
  if (!slice.length) return { data: [], next: null };
  const rows = await Promise.all(
    slice.map((query) =>
      yt.genreShelf(query).catch(() => null),
    ),
  );
  const data = rows.filter((shelf): shelf is Shelf => shelf !== null);
  const nextFrom = from + HOME_PAGE;
  return {
    data,
    next: nextFrom < list.length ? () => pageOfGenres(list, nextFrom) : null,
  };
}

/** The New page: everything that isn't on Home yet — the rest of the genres. */
export async function fetchExplore(): Promise<Shelf[]> {
  const list = genres();
  const rows = await Promise.all(
    list.slice(0, 12).map((query) => yt.genreShelf(query).catch(() => null)),
  );
  return rows.filter((shelf): shelf is Shelf => shelf !== null);
}

/** Moods and genres, as tiles. Colours are Dechord's, not YouTube's palette. */
const GENRE_COLORS = ['#7d4cdb', '#e0573f', '#2f7d6d', '#c9932c', '#3b6fd4', '#b4478f', '#4d7a2f', '#a3541f'];

export async function fetchCategories(): Promise<CategoryGroup[]> {
  const categories = genres().map((title, index) => ({
    title,
    color: GENRE_COLORS[index % GENRE_COLORS.length] ?? '#7d4cdb',
    link: { browseId: yt.genreId(title), params: null },
  }));
  return [{ title: 'Genres', categories }];
}

// ---- Search ----------------------------------------------------------------

export async function fetchSearch(query: string): Promise<SearchResults> {
  return yt.search(query);
}

/** YouTube's own results for [query], as tracks: what an import is matched against. */
export async function searchSongs(query: string): Promise<Track[]> {
  const data = await yt.searchRaw(query, yt.FILTER.video);
  return (await import('./yt/extract')).tracksIn(data).slice(0, 20);
}

/** The same search, unfiltered: music videos and uploads alike. */
export async function searchVideos(query: string): Promise<Track[]> {
  const data = await yt.searchRaw(query);
  return (await import('./yt/extract')).tracksIn(data).slice(0, 20);
}

export async function fetchSuggestions(input: string): Promise<Suggestions> {
  const queries = await yt.suggestions(input);
  return {
    queries: queries.map((line) => {
      const typed = input.trim();
      const lower = line.toLowerCase();
      const at = lower.indexOf(typed.toLowerCase());
      return at === 0
        ? { text: line, typed: line.slice(0, typed.length), rest: line.slice(typed.length) }
        : { text: line, typed: '', rest: line };
    }),
    items: [],
  };
}

// ---- Albums and playlists ---------------------------------------------------

/**
 * An album. On YouTube a release is a playlist (`OLAK5uy_…`, made by the
 * label's Topic channel) or, for an upload, an ordinary playlist. There is no
 * album entity to ask for, so this reads the list and labels it correctly.
 */
export async function fetchAlbum(id: string): Promise<AlbumPage> {
  const chunk = await yt.playlist(id);
  const tracks = chunk.tracks.map((track, index) => ({ ...track, index: track.index ?? index + 1 }));
  return {
    id,
    ...chunk.header,
    subtitle: chunk.header.subtitle.replace(/^Playlist/, 'Album'),
    tracks,
    playlistId: id.replace(/^VL/, ''),
    more: chunk.next ? [moreShelf(id, tracks)] : [],
  };
}

function moreShelf(id: string, tracks: Track[]): Shelf {
  return {
    title: 'Tracklist',
    strapline: null,
    layout: 'tracks',
    items: tracks.map(itemOfTrack),
    seeAll: { browseId: `VL${id}`, params: null },
  };
}

export async function fetchArtist(id: string): Promise<ArtistPage> {
  const result = await yt.artist(id);
  return {
    id,
    name: result.name,
    description: result.description,
    heroImage: result.heroImage,
    audience: result.audience,
    topSongs: result.topSongs,
    topSongsSeeAll: null,
    shelves: result.shelves,
  };
}

function tracksPage(tracks: Track[], next: string | null): Paged<Track[]> {
  return {
    data: tracks,
    next: next
      ? async () => {
          const more = await yt.continuation(next);
          return tracksPage(more.tracks, more.next);
        }
      : null,
  };
}

export async function fetchPlaylist(id: string): Promise<{ page: PlaylistPage; more: Paged<Track[]>['next'] }> {
  const chunk = await yt.playlist(id);
  const page: PlaylistPage = { id, ...chunk.header, tracks: chunk.tracks };
  const next = tracksPage([], chunk.next).next;
  return { page, more: next };
}

/** See All, a genre, or any YouTube page a card links to. */
export async function fetchBrowse({ browseId }: BrowseLink): Promise<BrowsePage> {
  if (browseId.startsWith('dechord:library:')) {
    return fetchLibrary(browseId.slice('dechord:library:'.length) as LibrarySection).then((page) => page.data);
  }
  if (browseId.startsWith('dechord:playlist:')) {
    const entry = local.playlist(browseId.slice('dechord:playlist:'.length));
    if (!entry) throw new Error('That playlist is gone from this device');
    return {
      title: entry.title,
      shelves: [],
      grid: [],
      tracks: entry.tracks,
    };
  }
  const page = await yt.anyPage(browseId);
  if (!page) throw new Error('Nothing to show for that link');
  return page;
}

// ---- Raw access (songInfo + history reporting) -----------------------------

export type { Raw };

/** Every object stored under [key], anywhere inside a raw response. */
export function collect(root: unknown, key: string, out: Raw[] = []): Raw[] {
  if (Array.isArray(root)) {
    for (const item of root) collect(item, key, out);
    return out;
  }
  const record = asRecord(root);
  if (!record) return out;
  for (const [name, value] of Object.entries(record)) {
    if (name === key) {
      if (Array.isArray(value)) out.push(...value.map(asRecord).filter((entry): entry is Raw => entry !== null));
      else {
        const single = asRecord(value);
        if (single) out.push(single);
      }
    } else collect(value, key, out);
  }
  return out;
}

export function runsText(node: unknown): string {
  const record = asRecord(node);
  if (!record) return '';
  if (typeof record.simpleText === 'string') return record.simpleText;
  if (typeof record.content === 'string') return record.content;
  return (Array.isArray(record.runs) ? record.runs : [])
    .map((run) => String(asRecord(run)?.text ?? ''))
    .join('');
}

/** The raw `/next` response for [videoId]; `signedIn` is kept for callers. */
export async function fetchWatchNext(videoId: string, _signedIn = false): Promise<unknown> {
  return (await import('./yt/client')).ytRequest('next', { videoId });
}

// ---- The library, on this device -------------------------------------------

function pageOf(section: LibrarySection, title: string): BrowsePage {
  const likes = local.likedTracks();
  const tracks = local.history();
  const lists = local.playlists();

  switch (section) {
    case 'recent':
      return { title, shelves: [], grid: [], tracks };
    case 'songs':
      return { title, shelves: [], grid: [], tracks: likes };
    case 'albums':
    case 'playlists': {
      const saved = lists.filter((entry) => (section === 'playlists' ? true : entry.tracks.length > 2));
      return {
        title,
        shelves: [],
        grid: saved.map((entry) => ({
          kind: 'playlist' as const,
          id: `dechord:playlist:${entry.id}`,
          title: entry.title,
          subtitle: `${entry.tracks.length} ${entry.tracks.length === 1 ? 'track' : 'tracks'}`,
          artists: [],
          album: null,
          thumbnail: entry.tracks[0]?.thumbnail ?? null,
          wide: false,
          durationSec: null,
          explicit: false,
        })),
        tracks: [],
      };
    }
    case 'artists': {
      const byArtist = new Map<string, MusicItem>();
      for (const track of [...likes, ...tracks]) {
        const artist = track.artists[0];
        if (!artist?.id || byArtist.has(artist.id)) continue;
        byArtist.set(artist.id, {
          kind: 'artist',
          id: artist.id,
          title: artist.name,
          subtitle: 'Artist',
          artists: [{ name: artist.name, id: artist.id }],
          album: null,
          thumbnail: track.thumbnail,
          wide: false,
          durationSec: null,
          explicit: false,
        });
      }
      return { title, shelves: [], grid: [...byArtist.values()], tracks: [] };
    }
    case 'made-for-you':
    default: {
      // "Made for You" without an account: mixes built from the artists this
      // device actually plays, each a YouTube search. Documented, not magic.
      const seeds = [...new Set([...likes, ...tracks].map((track) => track.artists[0]?.name).filter(Boolean))].slice(0, 6) as string[];
      return {
        title,
        shelves: seeds.map((seed) => ({
          title: `More like ${seed}`,
          strapline: null,
          layout: 'video' as const,
          items: [],
          seeAll: { browseId: yt.genreId(`${seed} mix`), params: null },
        })),
        grid: [],
        tracks: [],
      };
    }
  }
}

/**
 * A library section. Local sections answer at once; a local library never
 * pages, because it is small enough not to need to.
 */
export async function fetchLibrary(section: LibrarySection): Promise<Paged<BrowsePage>> {
  const title = LIBRARY_SECTIONS[section]?.title ?? 'Library';
  const page = pageOf(section, title);
  // "Made for You" mixes are searches, so fill them in from YouTube.
  const shelves = await Promise.all(
    page.shelves.map(async (shelf) => {
      if (shelf.items.length || !shelf.seeAll) return shelf;
      const filled = await yt.genreShelf(decodeURIComponent(shelf.seeAll.browseId.replace(yt.GENRE_PREFIX, ''))).catch(() => null);
      return filled ? { ...filled, title: shelf.title } : null;
    }),
  );
  return {
    data: { ...page, shelves: shelves.filter((shelf): shelf is Shelf => shelf !== null && shelf.items.length > 0) },
    next: null,
  };
}

export async function fetchLibraryPlaylists(): Promise<MusicItem[]> {
  const { data } = await fetchLibrary('playlists');
  return data.grid.filter((item) => item.kind === 'playlist');
}

// ---- Likes -----------------------------------------------------------------

export type LikeStatus = 'LIKE' | 'DISLIKE' | 'INDIFFERENT';

export async function fetchLikeStatus(videoId: string): Promise<LikeStatus> {
  if (local.isLiked(videoId)) return 'LIKE';
  if (local.isDisliked(videoId)) return 'DISLIKE';
  return 'INDIFFERENT';
}

/**
 * Likes a track. [track] carries the metadata the library keeps; callers that
 * only know the id (a row from a page that has already unmounted) still get a
 * usable entry.
 */
export async function setTrackLiked(videoId: string, liked: boolean, track?: Track): Promise<void> {
  const subject = track ?? local.findTrack(videoId) ?? placeholder(videoId);
  local.setLiked(subject, liked);
}

export async function setTrackDisliked(videoId: string, disliked: boolean, track?: Track): Promise<void> {
  const subject = track ?? local.findTrack(videoId) ?? placeholder(videoId);
  local.setDisliked(subject, disliked);
}

function placeholder(videoId: string): Track {
  return {
    videoId,
    title: 'Unknown track',
    artists: [],
    album: null,
    durationSec: null,
    explicit: false,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    index: null,
    plays: null,
  };
}

// ---- Playlists the listener owns -------------------------------------------

export interface PlaylistOption {
  playlistId: string;
  title: string;
}

export async function fetchPlaylistOptions(_videoId: string): Promise<PlaylistOption[]> {
  return local.playlists().map((entry) => ({ playlistId: entry.id, title: entry.title }));
}

export async function addToPlaylist(playlistId: string, videoId: string | string[], tracks?: Track[]): Promise<void> {
  const ids = (Array.isArray(videoId) ? videoId : [videoId]).filter(Boolean);
  if (!ids.length) return;
  const items = tracks ?? ids.map((id) => local.findTrack(id) ?? placeholder(id));
  local.addToPlaylist(playlistId.replace(/^dechord:playlist:/, ''), items);
}

export async function createPlaylist(title: string, videoIds: string[], _description = '', tracks?: Track[]): Promise<string> {
  const items = tracks ?? videoIds.map((id) => local.findTrack(id) ?? placeholder(id));
  return local.createPlaylist(title, items).id;
}

/** One entry out of a playlist on this device. */
export async function removeFromPlaylist(playlistId: string, videoId: string, _setVideoId?: string): Promise<void> {
  local.removeTrackFromPlaylist(playlistId.replace(/^dechord:playlist:/, ''), videoId);
}

/** Removes a row from the history; the row's token *is* the video id here. */
export async function removeFromHistory(videoId: string): Promise<void> {
  local.removeFromHistory(videoId);
}

export async function setListSaved(playlistId: string, saved: boolean): Promise<void> {
  local.setPlaylistSaved(playlistId.replace(/^VL/, ''), saved);
}

// ---- Radio (what plays next) ----------------------------------------------

export interface Radio {
  candidates: { track: Track; isVideo: boolean }[];
  seedIsVideo: boolean;
}

/**
 * YouTube's watch queue for [videoId]. Signed out this is the same anonymous
 * radio Dechord asked YouTube Music for; it needs no account and no region.
 * Tracks the listener disliked on this device are left out.
 */
export async function fetchRadio(videoId: string): Promise<Radio> {
  const result = await yt.radio(videoId);
  const disliked = new Set(
    [...local.likedTracks(), ...local.history()].filter((track) => local.isDisliked(track.videoId)).map((track) => track.videoId),
  );
  return {
    candidates: result.rows.filter((row) => !disliked.has(row.track.videoId)),
    seedIsVideo: true,
  };
}

/** The album and artist a track links to, from its own watch page. */
export async function fetchTrackLinks(videoId: string): Promise<Track | null> {
  const facts = await yt.videoFacts(videoId).catch(() => null);
  if (!facts) return null;
  return {
    videoId,
    title: facts.title,
    artists: facts.author ? [{ name: facts.author, id: null }] : [],
    album: null,
    durationSec: facts.durationSec,
    explicit: false,
    thumbnail: facts.thumbnail,
    index: null,
    plays: null,
  };
}

/**
 * The "audio cut" of a music video. YouTube has no separate catalogue cut — a
 * video is the recording — so Dechord plays what it was given and says so
 * instead of silently swapping in a different upload (Dechord's version of
 * this function could call YouTube Music's Song/Video pairing, which is gone).
 */
export async function fetchAudioVersion(_videoId: string): Promise<Track | null> {
  return null;
}

/** The channel called exactly [name], for links built from an artist credit. */
export async function findArtistPageId(name: string): Promise<string | null> {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return null;
  const results = await fetchSearch(name);
  const exact = results.artists.find((item) => item.title.trim().toLowerCase() === wanted);
  return exact?.id ?? null;
}

/** The last thing played, from this device's history. */
export async function fetchLastPlayedFromYouTube(): Promise<Track | null> {
  return local.history()[0] ?? null;
}

// Re-exported so a page can paint a card from a track without importing the
// item shapes itself.
export { itemOfTrack, bestThumbnail, findOne };
