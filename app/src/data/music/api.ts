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
 *   • a signed-in account's own playlists → `account/youtube.ts`, by their ids
 *
 * Nothing here talks to a music host, needs a Google account, or fabricates a
 * section YouTube can't fill.
 */

import { accountPlaylistId } from '@/account/google';
import { asRecord, bestThumbnail, findOne, type Raw } from '@/data/music/yt/client';
import * as yt from '@/data/music/yt/source';
import * as local from './local';
import { lastFmGuidanceNow } from './lastfm';
import { isSameSong } from '@/playback/queue/builder';
import { isUnwantedCandidate, rankCandidates } from '@/playback/queue/quality';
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

// ---- Playlists on this device ------------------------------------------------

const LOCAL_PLAYLIST = 'dechord:playlist:';

/** The page id of a playlist kept on this device. */
export const localPlaylistPage = (id: string) => `${LOCAL_PLAYLIST}${id}`;

/** The on-device playlist [id] names, in any form the app has used for one, or null for one of YouTube's. */
export function localPlaylistId(id: string): string | null {
  const bare = id.replace(/^VL/, '');
  if (bare.startsWith(LOCAL_PLAYLIST)) return bare.slice(LOCAL_PLAYLIST.length);
  return bare.startsWith('dechord-') ? bare : null;
}

function itemOfPlaylist(entry: local.LocalPlaylist): MusicItem {
  return {
    kind: 'playlist',
    id: localPlaylistPage(entry.id),
    title: entry.title,
    subtitle: songCount(entry.tracks.length),
    artists: [],
    album: null,
    thumbnail: entry.tracks[0]?.thumbnail ?? null,
    wide: false,
    durationSec: null,
    explicit: false,
  };
}

const songCount = (count: number) => `${count} ${count === 1 ? 'song' : 'songs'}`;

/** "12 songs • 48 minutes", without the time while a song's length isn't known. */
function playlistMeta(tracks: Track[]): string {
  const known = tracks.length > 0 && tracks.every((track) => track.durationSec != null);
  if (!known) return songCount(tracks.length);
  const minutes = Math.max(1, Math.round(tracks.reduce((sum, track) => sum + (track.durationSec ?? 0), 0) / 60));
  const hours = Math.floor(minutes / 60);
  const parts = [
    hours ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : null,
    minutes % 60 || !hours ? `${minutes % 60} ${minutes % 60 === 1 ? 'minute' : 'minutes'}` : null,
  ];
  return `${songCount(tracks.length)} • ${parts.filter(Boolean).join(', ')}`;
}

function localPlaylistPageOf(id: string): PlaylistPage {
  const entry = local.playlist(id);
  if (!entry) throw new Error('That playlist is gone from this device');
  return {
    id: localPlaylistPage(entry.id),
    title: entry.title,
    subtitle: 'Playlist',
    meta: playlistMeta(entry.tracks),
    description: null,
    thumbnail: entry.tracks[0]?.thumbnail ?? null,
    artists: [],
    explicit: false,
    library: null,
    // A song is in a playlist here once, so its own id names the entry.
    tracks: entry.tracks.map((track) => ({ ...track, removal: { playlistId: entry.id, setVideoId: track.videoId } })),
  };
}

/** The header's "Add to Library" state for a list of YouTube's. */
function libraryState(id: string): { playlistId: string; saved: boolean } {
  const playlistId = id.replace(/^VL/, '');
  return { playlistId, saved: local.isPlaylistSaved(playlistId) };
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
  const own = local.playlists().filter((entry) => entry.tracks.length);
  if (own.length) {
    shelves.push({
      title: 'Your playlists',
      strapline: null,
      layout: 'square',
      items: own.slice(0, 12).map(itemOfPlaylist),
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
    library: libraryState(id),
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
  const own = localPlaylistId(id);
  if (own) return { page: localPlaylistPageOf(own), more: null };
  const account = accountPlaylistId(id);
  if (account) return (await import('@/account/youtube')).fetchAccountPlaylist(account);
  const chunk = await yt.playlist(id);
  const page: PlaylistPage = { id, ...chunk.header, library: libraryState(id), tracks: chunk.tracks };
  const next = tracksPage([], chunk.next).next;
  return { page, more: next };
}

/** See All, a genre, or any YouTube page a card links to. */
export async function fetchBrowse({ browseId }: BrowseLink): Promise<BrowsePage> {
  if (browseId.startsWith('dechord:library:')) {
    return fetchLibrary(browseId.slice('dechord:library:'.length) as LibrarySection).then((page) => page.data);
  }
  const own = localPlaylistId(browseId);
  if (own) {
    const { title, tracks } = localPlaylistPageOf(own);
    return { title, shelves: [], grid: [], tracks };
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

  switch (section) {
    case 'recent':
      // The row's own id is what "Remove from history" names.
      return { title, shelves: [], grid: [], tracks: tracks.map((track) => ({ ...track, historyToken: track.videoId })) };
    case 'songs':
      return { title, shelves: [], grid: [], tracks: likes };
    case 'albums':
      return { title, shelves: [], grid: local.savedPlaylists(), tracks: [] };
    case 'playlists':
      return { title, shelves: [], grid: local.playlists().map(itemOfPlaylist), tracks: [] };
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
  void nameUnknownTracks();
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
 * Likes a track. [track] carries the metadata the library keeps, so callers
 * pass the song they show. One that only knows the id (a like made on another
 * device) has the song's name looked up afterwards.
 */
export async function setTrackLiked(videoId: string, liked: boolean, track?: Track | null): Promise<void> {
  local.setLiked(trackFor(videoId, track), liked);
  void nameUnknownTracks();
}

export async function setTrackDisliked(videoId: string, disliked: boolean, track?: Track | null): Promise<void> {
  local.setDisliked(trackFor(videoId, track), disliked);
}

/** What the library keeps of a song: not where the row it came from sat in some list. */
function trackFor(videoId: string, track?: Track | null): Track {
  const { removal: _removal, historyToken: _token, ...kept } = track ?? local.findTrack(videoId) ?? placeholder(videoId);
  return kept;
}

const UNKNOWN = 'Unknown track';
const lookedUp = new Set<string>();

/**
 * Finds the names of songs saved by their id alone. Earlier versions saved
 * every song that way unless it had been played before, so libraries hold
 * rows called "Unknown track". Each is asked for once per run.
 */
async function nameUnknownTracks(): Promise<void> {
  const unknown = [...local.likedTracks(), ...local.playlists().flatMap((entry) => entry.tracks)]
    .filter((track) => track.title === UNKNOWN && !track.artists.length && !lookedUp.has(track.videoId))
    .map((track) => track.videoId);
  for (const videoId of new Set(unknown)) {
    lookedUp.add(videoId);
    const found = await fetchTrackLinks(videoId);
    if (found?.title) local.describeTrack(found);
  }
}

function placeholder(videoId: string): Track {
  return {
    videoId,
    title: UNKNOWN,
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
  const items = ids.map((id) => trackFor(id, tracks?.find((track) => track.videoId === id)));
  const own = localPlaylistId(playlistId) ?? playlistId;
  if (!local.playlist(own)) throw new Error('That playlist is gone from this device');
  local.addToPlaylist(own, items);
  void nameUnknownTracks();
}

export async function createPlaylist(title: string, videoIds: string[], _description = '', tracks?: Track[]): Promise<string> {
  const items = videoIds.map((id) => trackFor(id, tracks?.find((track) => track.videoId === id)));
  const { id } = local.createPlaylist(title, items);
  void nameUnknownTracks();
  return id;
}

export async function renamePlaylist(playlistId: string, title: string): Promise<void> {
  if (title.trim()) local.renamePlaylist(localPlaylistId(playlistId) ?? playlistId, title.trim());
}

export async function deletePlaylist(playlistId: string): Promise<void> {
  local.deletePlaylist(localPlaylistId(playlistId) ?? playlistId);
}

/** One entry out of a playlist on this device. */
export async function removeFromPlaylist(playlistId: string, videoId: string, _setVideoId?: string): Promise<void> {
  local.removeTrackFromPlaylist(localPlaylistId(playlistId) ?? playlistId, videoId);
}

/**
 * Puts [videoId] at [toIndex] in one of this device's playlists. The order is
 * part of the playlist, so the move is stamped and reaches the other device on
 * the next sync, exactly like an add or a rename.
 */
export async function moveTrackInPlaylist(playlistId: string, videoId: string, toIndex: number): Promise<void> {
  const own = localPlaylistId(playlistId);
  if (!own) throw new Error('Only playlists on this device can be reordered');
  local.moveTrackInPlaylist(own, videoId, toIndex);
}

/** Removes a row from the history; the row's token *is* the video id here. */
export async function removeFromHistory(videoId: string): Promise<void> {
  local.removeFromHistory(videoId);
}

/** Keeps a YouTube album or playlist on the Saved page. [card] is what that page shows for it. */
export async function setListSaved(playlistId: string, saved: boolean, card?: MusicItem): Promise<void> {
  local.setPlaylistSaved(playlistId.replace(/^VL/, ''), saved, card);
}

// ---- Radio (what plays next) ----------------------------------------------

export interface Radio {
  candidates: { track: Track; isVideo: boolean }[];
  seedIsVideo: boolean;
}

/**
 * YouTube's watch queue for [videoId], cleaned of AI/spam uploads and ordered
 * by Last.fm similarity when a key is set. Disliked tracks are left out.
 * The Last.fm request runs alongside YouTube's and never blocks the station.
 */
export async function fetchRadio(videoId: string, seed?: Track | null): Promise<Radio> {
  const knownSeed = seed ?? local.history().find((track) => track.videoId === videoId) ?? null;
  const guidance = knownSeed ? lastFmGuidanceNow(knownSeed).catch(() => null) : Promise.resolve(null);
  const result = await yt.radio(videoId);
  const disliked = new Set(local.librarySnapshot().disliked);
  const clean = result.rows
    .filter((row) => !disliked.has(row.track.videoId))
    .filter((row) => !isUnwantedCandidate(row.track, knownSeed))
    // YouTube's watch queue opens with other cuts and edits of the very song
    // playing; a station has to move on to different music.
    .filter((row) => !knownSeed || !isSameSong(knownSeed, row.track));
  return {
    candidates: knownSeed ? rankCandidates(clean, knownSeed, await guidance) : clean,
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
