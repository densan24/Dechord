/**
 * Dechord's catalogue: YouTube, through its own web client.
 *
 * Every function returns Dechord's view models, so pages and the player never
 * see a YouTube object. The names mirror the ones the app used to get from
 * `yt.music.*`, which is why Dechord's interface could be kept while the
 * source underneath was replaced.
 */

import {
  asArray,
  asRecord,
  bestThumbnail,
  findOne,
  secondsOf,
  text,
  ytRequest,
  YtError,
  type Raw,
} from './client';
import {
  channelHeader,
  itemsIn,
  nextToken,
  playlistHeader,
  shelfOf,
  shelvesIn,
  tracksIn,
} from './extract';
import type { ArtistPage, BrowsePage, MusicItem, SearchResults, Shelf, Track } from '../types';
import type { Candidate } from '@/playback/queue/builder';

/** Search filters, as YouTube's own "Filters" chips send them (base64, unwrapped). */
export const FILTER = {
  video: 'EgIQAQ==',
  channel: 'EgIQAg==',
  playlist: 'EgIQAw==',
  live: 'EgJAAQ==',
} as const;

/**
 * Dechord's "genres". YouTube has no moods-and-genres page off the music host
 * (`FEmusic_moods_and_genres` 400s there), so these are searches: honest,
 * editable in Settings → Content, and they work in every country.
 */
export const DEFAULT_GENRES = [
  'Amapiano',
  'Afrobeats',
  'Gospel',
  'Hip hop',
  'R&B',
  'Dancehall',
  'Reggae',
  'Maskandi',
  'Zimdancehall',
  'Congolese rumba',
  'Kwaito',
  'Bongo flava',
  'Pop hits',
  'Rock',
  'Jazz',
  'Country',
  'Soul',
  'Deep house',
  'Lo-fi',
  'Classical',
] as const;

/** A search, raw. */
export async function searchRaw(query: string, params?: string, signal?: AbortSignal): Promise<Raw> {
  return ytRequest<Raw>('search', { query, ...(params && { params }) }, { signal });
}

/**
 * The Search page: one general query plus channel and playlist filters, asked
 * in parallel. YouTube's music search row states its own kind ("Song", "Album",
 * "Playlist", "Episode", "Profile"), so the rows are sorted into Apple's
 * sections by what each row says it is.
 */
export async function search(query: string, signal?: AbortSignal): Promise<SearchResults> {
  const [general, channels, playlists] = await Promise.all([
    searchRaw(query, undefined, signal),
    searchRaw(query, FILTER.channel, signal).catch((): Raw => ({})),
    searchRaw(query, FILTER.playlist, signal).catch((): Raw => ({})),
  ]);

  const generalItems = itemsIn(general);
  const playlistItems = itemsIn(playlists).filter((item) => item.kind === 'playlist');

  const unique = (items: MusicItem[]) => {
    const seen = new Set<string>();
    return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
  };
  const ofKind = (kind: MusicItem['kind']) => generalItems.filter((item) => item.kind === kind);

  const songs = unique([...ofKind('song'), ...ofKind('episode')]).slice(0, 20);
  const artists = unique([...itemsIn(channels).filter((item) => item.kind === 'artist'), ...ofKind('artist')]).slice(0, 12);
  const albums = unique(ofKind('album')).slice(0, 12);
  const mixes = unique([...playlistItems, ...ofKind('playlist')]).slice(0, 12);
  const videos = unique(ofKind('video')).slice(0, 20);

  // The top row is the first of each kind, in Apple's order.
  const top = unique([songs[0], artists[0], albums[0], mixes[0]].filter((item): item is MusicItem => !!item));

  return { top, songs, artists, albums, playlists: mixes, videos };
}

/** A search's results as shelves (genre pages, Home rows). */
export async function searchShelves(query: string, signal?: AbortSignal): Promise<Shelf[]> {
  return shelvesIn(await searchRaw(query, undefined, signal), query);
}

/**
 * Typeahead. YouTube's suggestion endpoint is JSONP with no CORS headers, so
 * this is best-effort: a failure is an empty list, never an error, and the
 * search field still works.
 */
export async function suggestions(input: string): Promise<string[]> {
  const query = input.trim();
  if (!query) return [];
  try {
    const response = await fetch(
      `https://suggestqueries.google.com/complete/search?client=youtube&ds=yt&hl=en&xssi=t&q=${encodeURIComponent(query)}`,
      { credentials: 'omit' },
    );
    if (!response.ok) return [];
    const body = (await response.text()).replace(/^\)\]\}'/, '');
    const parsed = JSON.parse(body) as [string, [string, number][]];
    return asArray(parsed?.[1])
      .map((entry) => (Array.isArray(entry) ? String(entry[0] ?? '') : ''))
      .filter(Boolean)
      .slice(0, 10);
  } catch {
    return [];
  }
}

// ---- Playlists (which is what an album is on YouTube) -----------------------

/** The id prefixes YouTube uses for playlists, mixes, albums and generated lists. */
const PLAYLIST_PREFIXES = ['PL', 'OLAK5uy_', 'RD', 'FL', 'LL', 'UU', 'WL', 'LM'];

/** Whether [id] names one of YouTube's lists (as opposed to a channel or a search page). */
export function isPlaylistId(id: string): boolean {
  const bare = id.replace(/^VL/, '');
  return PLAYLIST_PREFIXES.some((prefix) => bare.startsWith(prefix));
}

/** The `browseId` YouTube expects for a playlist: `VL` + the list id. */
export const playlistBrowseId = (id: string): string => (id.startsWith('VL') ? id : `VL${id}`);

/** The other shape to try when YouTube refuses the preferred one for a list. */
export const alternatePlaylistBrowseId = (id: string): string => id.replace(/^VL/, '');

export const isAlbumId = (id: string) => id.replace(/^VL/, '').startsWith('OLAK5uy_');

export interface PlaylistChunk {
  header: ReturnType<typeof playlistHeader>;
  tracks: Track[];
  next: string | null;
}

async function browsePlaylist(browseId: string, listId: string, signal?: AbortSignal): Promise<PlaylistChunk> {
  const data = await ytRequest<Raw>('browse', { browseId }, { signal });
  const tracks = tracksIn(data);
  const hasHeader =
    findOne(data, 'playlistMetadataRenderer') ||
    findOne(data, 'pageHeaderViewModel') ||
    findOne(data, 'musicResponsiveHeaderRenderer') ||
    findOne(data, 'playlistHeaderRenderer') ||
    findOne(data, 'playlistVideoListRenderer') ||
    findOne(data, 'musicPlaylistShelfRenderer') ||
    findOne(data, 'musicShelfRenderer');
  if (!tracks.length && !hasHeader) {
    throw new YtError('That playlist is empty, private, or gone from YouTube.', 404);
  }
  return { header: playlistHeader(data, listId), tracks, next: nextToken(data) };
}

/**
 * A YouTube playlist, mix or auto-generated album. YouTube's `VL` prefix is
 * needed for ordinary `PL…` lists but refused for some `RD…` mixes (and vice
 * versa on a bare id), so a refusal of one shape retries the other before the
 * page gives up.
 */
export async function playlist(id: string, signal?: AbortSignal): Promise<PlaylistChunk> {
  const listId = id.replace(/^VL/, '');
  const preferred = playlistBrowseId(id);
  try {
    return await browsePlaylist(preferred, listId, signal);
  } catch (error) {
    const alternate = alternatePlaylistBrowseId(id);
    // Only a refused browse id is worth the second call; an empty or private
    // list answered fine the first time.
    if (!(error instanceof YtError) || error.status !== 400 || !alternate || alternate === preferred) throw error;
    return browsePlaylist(alternate, listId, signal);
  }
}

/** One more page of a list. */
export async function continuation(token: string, signal?: AbortSignal): Promise<{ tracks: Track[]; shelves: Shelf[]; next: string | null }> {
  const data = await ytRequest<Raw>('browse', { continuation: token }, { signal });
  return { tracks: tracksIn(data), shelves: shelvesIn(data), next: nextToken(data) };
}

// ---- Channels (which is what an artist is on YouTube) ----------------------

/** YouTube's own "Videos" tab parameters; its most-viewed uploads live there. */
const CHANNEL_VIDEOS_PARAMS = 'EgZ2aWRlb3PyBgQKAjoA';

export interface ArtistResult extends ArtistPage {
  header: { name: string; description: string | null; heroImage: string | null; audience: string | null };
}

/**
 * A channel as an artist page: its header, its uploads as the song list, and
 * whatever shelves YouTube hangs off it. Channels have no "top songs" list, so
 * the Videos tab is the reading of one — documented, not faked.
 */
export async function artist(id: string, signal?: AbortSignal): Promise<ArtistResult> {
  const [home, videos] = await Promise.all([
    ytRequest<Raw>('browse', { browseId: id }, { signal }),
    ytRequest<Raw>('browse', { browseId: id, params: CHANNEL_VIDEOS_PARAMS }, { signal }).catch((): Raw => ({})),
  ]);
  const header = channelHeader(home, '');
  const uploads = tracksIn(videos);
  const topSongs = (uploads.length ? uploads : tracksIn(home)).slice(0, 20);
  return {
    id,
    name: header.name,
    description: header.description,
    heroImage: header.heroImage,
    audience: header.audience,
    topSongs,
    topSongsSeeAll: null,
    shelves: shelvesIn(home, header.name).filter((shelf) => shelf.items.length >= 2),
    header,
  };
}

// ---- One video -------------------------------------------------------------

export interface VideoFacts {
  videoId: string;
  title: string;
  author: string;
  durationSec: number | null;
  thumbnail: string | null;
}

/**
 * A video's own metadata, from `/next` (which answers the web client without
 * the player's integrity checks) and YouTube's oEmbed endpoint as a fallback.
 * `/player` is not used here: on a cold web session it answers "The page needs
 * to be reloaded", and the stream resolver already handles that separately.
 */
export async function videoFacts(videoId: string, signal?: AbortSignal): Promise<VideoFacts | null> {
  try {
    const data = await ytRequest<Raw>('next', { videoId }, { signal });
    const details = asRecord(findOne(data, 'videoPrimaryInfoRenderer'));
    const secondary = asRecord(findOne(data, 'videoSecondaryInfoRenderer'));
    const owner = asRecord(findOne(secondary, 'videoOwnerRenderer'));
    const title = text(details?.title) || '';
    if (title) {
      return {
        videoId,
        title,
        author: text(asRecord(owner?.title)).trim(),
        durationSec: null,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };
    }
  } catch {
    // Fall through to oEmbed.
  }
  try {
    const response = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { credentials: 'omit', signal },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
    return {
      videoId,
      title: data.title ?? '',
      author: data.author_name ?? '',
      durationSec: null,
      thumbnail: data.thumbnail_url ?? null,
    };
  } catch {
    return null;
  }
}

// ---- The queue's next rows -------------------------------------------------

/**
 * What YouTube would play after [videoId]: `/next`, whose watch queue is the
 * same list YouTube Music used to hand out (its "RDAMVM…" mixes included).
 * This is what replaced `yt.music.getUpNext`.
 */
export async function radio(videoId: string, signal?: AbortSignal): Promise<{ rows: Candidate[]; tracks: Track[] }> {
  const data = await ytRequest<Raw>('next', { videoId }, { signal });
  const seen = new Set<string>([videoId]);
  const rows: Candidate[] = [];
  for (const track of tracksIn(data)) {
    if (seen.has(track.videoId)) continue;
    seen.add(track.videoId);
    rows.push({ track, isVideo: true });
  }
  return { rows, tracks: tracksIn(data) };
}

// ---- Genre pages -----------------------------------------------------------

/**
 * `dechord:genre:` browse ids are searches; anything else is a real YouTube
 * page. Encoding a query in the id keeps every route a plain string, so links,
 * history and the router work unchanged.
 */
export const GENRE_PREFIX = 'dechord:genre:';
export const genreId = (query: string) => `${GENRE_PREFIX}${encodeURIComponent(query)}`;
export const isGenreId = (browseId: string) => browseId.startsWith(GENRE_PREFIX);
export const genreQuery = (browseId: string) => decodeURIComponent(browseId.slice(GENRE_PREFIX.length));

export async function genrePage(browseId: string, signal?: AbortSignal): Promise<BrowsePage> {
  const query = genreQuery(browseId);
  const data = await searchRaw(query, undefined, signal);
  const shelves = shelvesIn(data, query);
  return { title: query, shelves, grid: shelves[0]?.items ?? [], tracks: tracksIn(data) };
}

/** A genre as one shelf, for Home and the Genres page. */
export async function genreShelf(query: string, signal?: AbortSignal): Promise<Shelf | null> {
  const data = await searchRaw(query, undefined, signal);
  const shelves = shelvesIn(data, query);
  const best = shelves.find((shelf) => shelf.items.length >= 4) ?? shelves[0] ?? null;
  if (!best) return null;
  return { ...best, title: query, seeAll: { browseId: genreId(query), params: null } };
}

/** What a "See All" link on a shelf should open. */
export async function anyPage(browseId: string, signal?: AbortSignal): Promise<BrowsePage | null> {
  if (isGenreId(browseId)) return genrePage(browseId, signal);
  // A See All link can carry a bare playlist id; /browse 400s on those.
  if (isPlaylistId(browseId)) {
    const chunk = await playlist(browseId, signal);
    return { title: chunk.header.title, shelves: [], grid: [], tracks: chunk.tracks };
  }
  const data = await ytRequest<Raw>('browse', { browseId }, { signal });
  const shelves = shelvesIn(data, '');
  return { title: shelves[0]?.title ?? '', shelves, grid: shelves[0]?.items ?? [], tracks: tracksIn(data) };
}

/** One shelf of a real browse page (a channel's playlists section, say). */
export function shelfFromPage(root: unknown, title: string): Shelf | null {
  const records = asArray(root);
  for (const record of records) {
    const shelf = shelfOf(asRecord(record) ?? {}, title);
    if (shelf) return shelf;
  }
  return null;
}

export { secondsOf as seconds, bestThumbnail, findOne, text };
