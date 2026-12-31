/**
 * YouTube's response JSON → Dechord's view models (`../types`).
 *
 * Read docs/MISTAKES.md §"parser rot" before changing this file. YouTube is
 * migrating every card to "view models" (`lockupViewModel`, `listItemViewModel`,
 * `thumbnailBadgeViewModel`), and the music host still ships its own renderers
 * (`musicResponsiveListItemRenderer`, `musicTwoRowItemRenderer`,
 * `musicResponsiveHeaderRenderer`) alongside the classic web ones
 * (`videoRenderer`, `playlistVideoRenderer`, `playlistHeaderRenderer`). On any
 * given day a page may answer in any of them; the captures in `fixtures/`
 * (2026-12) are music-host rows and the classic web ones. Nothing here trusts
 * a name: each extractor tries the shapes it knows, in document order, and
 * skips what it can't read instead of throwing.
 */

import {
  asArray,
  asRecord,
  findAll,
  bestThumbnail,
  continuationOf,
  findOne,
  secondsOf,
  text,
  type Raw,
} from './client';
import type { HeaderInfo, MusicItem, Shelf, Track } from '../types';

/**
 * The keys that hold one playable or browsable thing. New ones get added here
 * as YouTube ships them; a missing entry costs a row, never a page.
 */
const ITEM_KEYS = new Set([
  'videoRenderer',
  'compactVideoRenderer',
  'gridVideoRenderer',
  'playlistVideoRenderer',
  'playlistPanelVideoRenderer',
  'lockupViewModel',
  'playlistRenderer',
  'gridPlaylistRenderer',
  'channelRenderer',
  'gridChannelRenderer',
  // The music host's own renderers. Every `/browse` and `/search` capture the
  // repository has (2026-12) uses these and none of the above: a playlist is a
  // `musicResponsiveListItemRenderer` list under a `musicResponsiveHeaderRenderer`
  // header, a card row is a `musicTwoRowItemRenderer`, a search result sits in a
  // `musicCardShelfRenderer` / `musicShelfRenderer`. Without them a real
  // playlist parsed to zero rows.
  'musicResponsiveListItemRenderer',
  'musicTwoRowItemRenderer',
]);

const SHELF_KEYS = new Set([
  'shelfRenderer',
  'richShelfRenderer',
  'reelShelfRenderer',
  'gridRenderer',
  'expandedShelfContentsRenderer',
  'musicShelfRenderer',
  'musicPlaylistShelfRenderer',
  'musicCarouselShelfRenderer',
]);

/** The `browseEndpoint` a node navigates to, anywhere inside it. */
function browseIdOf(node: unknown): string | null {
  const id = findOne(node, 'browseEndpoint')?.browseId;
  return typeof id === 'string' ? id : null;
}

/** What a `browseId` names, by its prefix. */
function kindOfBrowseId(id: string | null): MusicItem['kind'] | null {
  if (!id) return null;
  if (id.startsWith('MPREb_') || id.startsWith('VLOLAK5uy_') || id.startsWith('OLAK5uy_')) return 'album';
  if (id.startsWith('VL') || /^(PL|RD|FL|LL|UU|WL|LM)/.test(id)) return 'playlist';
  if (id.startsWith('UC')) return 'artist';
  if (id.startsWith('MPSP')) return 'podcast';
  return null;
}

/** The `musicVideoType` a row states about its playable thing, if any. */
function musicTypeOf(node: Raw): string | null {
  return stringUnder(node, MUSIC_VIDEO_TYPE_KEY);
}

function kindOf(key: string, node: Raw): MusicItem['kind'] | 'row' {
  if (key === 'playlistRenderer' || key === 'gridPlaylistRenderer') return 'playlist';
  if (key === 'channelRenderer' || key === 'gridChannelRenderer') return 'artist';
  if (key === 'playlistVideoRenderer' || key === 'playlistPanelVideoRenderer') return 'row';
  if (key === 'musicTwoRowItemRenderer') {
    // The page type YouTube states (album, playlist, artist) decides; the id's
    // prefix is the fallback for a card that leaves it out.
    const page = String(findOne(node, 'pageType') ?? '');
    if (page.includes('ALBUM')) return 'album';
    if (page.includes('PLAYLIST')) return 'playlist';
    if (page.includes('ARTIST')) return 'artist';
    return kindOfBrowseId(browseIdOf(node)) ?? 'video';
  }
  if (key === 'musicResponsiveListItemRenderer') return musicRowKind(node);
  if (key === 'lockupViewModel') {
    const type = String(node.contentType ?? '');
    if (type.includes('PLAYLIST')) return 'playlist';
    if (type.includes('CHANNEL')) return 'artist';
    return 'video';
  }
  return 'video';
}

// ---- Music video vs catalogue song -----------------------------------------
//
// YouTube states what each playable row is: its play button's watch endpoint
// carries `musicVideoType` (ATV for the catalogue track, OMV/UGC for a video
// upload). Where a response leaves it out, the art's shape decides. The mark
// sits in more than one place, so the row's endpoints are searched, not trusted
// to one path.

const VIDEO_UPLOAD_TYPES = new Set(['MUSIC_VIDEO_TYPE_OMV', 'MUSIC_VIDEO_TYPE_UGC']);
const CATALOGUE_TRACK_TYPE = 'MUSIC_VIDEO_TYPE_ATV';
const MUSIC_VIDEO_TYPE_KEY = 'musicVideoType';

/** The first string value stored under [key] anywhere in [root] (bounded walk). */
function stringUnder(root: unknown, key: string, depth = 0): string | null {
  if (depth > 12) return null;
  if (Array.isArray(root)) {
    for (const child of root) {
      const found = stringUnder(child, key, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const record = asRecord(root);
  if (!record) return null;
  const value = record[key];
  if (typeof value === 'string') return value;
  for (const child of Object.values(record)) {
    const found = stringUnder(child, key, depth + 1);
    if (found) return found;
  }
  return null;
}

/** Every `musicVideoType` the row states: its play button, its own endpoint, its overlay. */
function statedVideoTypes(node: Raw): string[] {
  const types: string[] = [];
  for (const part of [node.overlay, node.navigationEndpoint, node.onTap, node.thumbnailOverlay, node.flexColumns]) {
    const type = stringUnder(part, MUSIC_VIDEO_TYPE_KEY);
    if (type) types.push(type);
  }
  return [...new Set(types)];
}

/** The largest thumbnail is wider than tall (a video still) rather than square (cover art). */
function isWideArtwork(thumbnail: unknown): boolean {
  const sizes: { width: number; height: number }[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const record = asRecord(node);
    if (!record) return;
    const width = Number(record.width);
    const height = Number(record.height);
    if (typeof record.url === 'string' && width > 0 && height > 0) sizes.push({ width, height });
    for (const child of Object.values(record)) visit(child);
  };
  visit(thumbnail);
  sizes.sort((a, b) => b.width - a.width);
  const widest = sizes[0];
  return !!widest && widest.width > widest.height * 1.2;
}

/** Whether a row is a music video upload: what it states, else the art's shape. */
function isVideoRow(node: Raw, stated: readonly string[]): boolean {
  if (stated.some((type) => VIDEO_UPLOAD_TYPES.has(type))) return true;
  if (stated.includes(CATALOGUE_TRACK_TYPE)) return false;
  return isWideArtwork(node.thumbnail);
}

/** Walks a response in document order, handing back each item node and its key. */
function eachItem(root: unknown, visit: (node: Raw, key: string) => void) {
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    const record = asRecord(node);
    if (!record) return;
    for (const [key, value] of Object.entries(record)) {
      if (ITEM_KEYS.has(key)) {
        for (const entry of Array.isArray(value) ? value : [value]) {
          const item = asRecord(entry);
          if (item) visit(item, key);
        }
        continue;
      }
      walk(value);
    }
  };
  walk(root);
}

/** The metadata lines of a lockup card ("Artist • 12M views", "3:48"). */
function lockupLines(node: Raw): string[] {
  const meta = asRecord(findOne(node.metadata, 'lockupMetadataViewModel'));
  return asArray(asRecord(asRecord(meta?.metadata)?.contentMetadataViewModel)?.metadataRows)
    .flatMap((row) => asArray(asRecord(row)?.metadataParts))
    .map((part) => text(asRecord(asRecord(part)?.text)).trim())
    .filter(Boolean);
}

function lockupDuration(node: Raw): number | null {
  // The duration badge has moved between overlays twice now (it now sits in a
  // `thumbnailBadgeViewModel` under whichever overlay this build renders), so
  // take any badge in the card that reads as a time.
  for (const badge of findAll(node, 'thumbnailBadgeViewModel')) {
    const seconds = secondsOf(badge.text);
    if (seconds !== null) return seconds;
  }
  for (const overlay of findAll(node, 'thumbnailOverlayTimeStatusRenderer')) {
    const seconds = secondsOf(overlay.text);
    if (seconds !== null) return seconds;
  }
  // Some builds keep it in the metadata rows instead.
  for (const line of lockupLines(node)) {
    const seconds = secondsOf(line);
    if (seconds !== null) return seconds;
  }
  return null;
}

/** The channel a lockup points at, if it points at one. */
function lockupChannel(node: Raw): { name: string; id: string | null } | null {
  const meta = asRecord(findOne(node.metadata, 'lockupMetadataViewModel'));
  const avatar = asRecord(findOne(meta?.image, 'decoratedAvatarViewModel'));
  const label = text(avatar?.a11yLabel).replace(/^Go to channel\s+/i, '').trim();
  const id = typeof findOne(avatar, 'browseEndpoint')?.browseId === 'string' ? (findOne(avatar, 'browseEndpoint')?.browseId as string) : null;
  const fallback = lockupLines(node).find((line) => !/views?$|·|^Playlist$/i.test(line)) ?? '';
  const name = label || fallback;
  if (!name) return null;
  return { name, id: id?.startsWith('UC') ? id : null };
}

/** `lockupViewModel`: YouTube's current card, for videos, mixes and channels. */
export function itemFromLockup(node: Raw): MusicItem | null {
  const id = typeof node.contentId === 'string' ? node.contentId : null;
  if (!id) return null;
  const meta = asRecord(findOne(node.metadata, 'lockupMetadataViewModel'));
  const kind = kindOf('lockupViewModel', node);
  const channel = lockupChannel(node);
  const lines = lockupLines(node);
  const title = text(meta?.title) || 'Untitled';

  if (kind === 'playlist') {
    // A mix card's title is "Mix • Amapiano"; its byline lists the tracks.
    return {
      kind: 'playlist',
      id,
      title,
      subtitle: lines.filter((line) => !/^Playlist$/i.test(line)).slice(0, 2).join(' • '),
      artists: channel ? [{ name: channel.name, id: channel.id }] : [],
      album: null,
      thumbnail: bestThumbnail(node.contentImage),
      wide: false,
      durationSec: null,
      explicit: false,
    };
  }
  if (kind === 'artist') {
    return {
      kind: 'artist',
      id,
      title,
      subtitle: lines.slice(0, 2).join(' • '),
      artists: [{ name: title, id }],
      album: null,
      thumbnail: bestThumbnail(node.contentImage ?? meta?.image),
      wide: false,
      durationSec: null,
      explicit: false,
    };
  }
  return {
    kind: 'video',
    id,
    title,
    subtitle: [channel?.name, lines.find((line) => /views?$|ago$/i.test(line))].filter(Boolean).join(' • '),
    artists: channel ? [{ name: channel.name, id: channel.id }] : [],
    album: null,
    thumbnail: bestThumbnail(node.contentImage),
    wide: true,
    durationSec: lockupDuration(node),
    explicit: lines.some((line) => /explicit/i.test(line)),
  };
}

// ---- The music host's renderers (music.youtube.com / WEB_REMIX captures) ----
//
// Every capture in `fixtures/innertube/` (2026-12) answers in these renderers
// and none of the older ones: a playlist is a `musicResponsiveListItemRenderer`
// list under a `musicResponsiveHeaderRenderer` header, a card row is a
// `musicTwoRowItemRenderer`, and search results sit in a `musicCardShelfRenderer`
// / `musicShelfRenderer`. Without them a real playlist parsed to zero rows.
//
// A row's `flexColumns` are: the title (its runs carry the watch endpoint and
// the stated `musicVideoType`), the byline ("Radiohead • Album • 3:48"), and an
// optional plays/likes line. `fixedColumns` holds the duration where there is
// one, `playlistItemData` holds the video id and its entry token, and
// `navigationEndpoint` holds the browse id for anything that is not a song.

/** One `musicResponsiveListItemFlexColumnRenderer`'s text. */
function columnText(column: unknown): string {
  return text(asRecord(asRecord(column)?.musicResponsiveListItemFlexColumnRenderer)?.text).trim();
}

/** Each column's runs, in order (empty columns included). */
function columnRuns(node: Raw): Raw[][] {
  return asArray(node.flexColumns).map((column) => {
    const textNode = asRecord(asRecord(asRecord(column)?.musicResponsiveListItemFlexColumnRenderer)?.text);
    return asArray(textNode?.runs).map((run) => asRecord(run)).filter((run): run is Raw => run !== null);
  });
}

/**
 * The row's columns as trimmed strings. A column that renders nothing (the
 * album track list leaves its byline column empty) keeps its place, so the
 * plays column is still known to be the third one.
 */
function musicRowColumns(node: Raw): string[] {
  return asArray(node.flexColumns).map(columnText);
}

/** The split parts of a column's line: `"Song • 3:11"` → `["Song", "3:11"]`. */
function splitByline(line: string): string[] {
  return line
    .split('•')
    .map((part) => part.trim())
    .filter(Boolean);
}

/** The duration a music row shows: a fixed-column time, else a time in its byline. */
function musicRowDuration(node: Raw): number | null {
  for (const column of asArray(node.fixedColumns)) {
    const seconds = secondsOf(asRecord(asRecord(column)?.musicResponsiveListItemFixedColumnRenderer)?.text);
    if (seconds !== null) return seconds;
  }
  for (const line of musicRowColumns(node)) {
    for (const part of splitByline(line)) {
      const seconds = secondsOf(part);
      if (seconds !== null) return seconds;
    }
  }
  return null;
}

const KIND_WORDS = /^(song|video|album|single|ep|playlist|mix|episode|podcast|profile|channel)$/i;
const COUNT_WORD = /\b(?:views?|plays?|songs?|tracks?)\b/i;

/**
 * A row's byline: the first column after the title that says something other
 * than a play count. It is `artist` on a playlist row, `artist • album •
 * duration` on a song row, `Album • artist • year` on an album row and
 * `Playlist • owner • 19 songs` on a playlist row.
 */
function musicRowByline(node: Raw): { line: string; parts: string[]; runs: Raw[] } {
  const columns = musicRowColumns(node);
  const runs = columnRuns(node);
  for (let i = 1; i < columns.length; i += 1) {
    const line = columns[i] ?? '';
    if (!line || /plays?$|views?$/i.test(line.trim())) continue;
    return { line, parts: splitByline(line), runs: runs[i] ?? [] };
  }
  return { line: '', parts: [], runs: [] };
}

/**
 * The artists a music row names, with their channel ids: every run that links
 * a `UC…` channel, else the first name-like run (a row whose artist it does not
 * link, like a playlist's uploader).
 */
function musicRowArtists(node: Raw): { name: string; id: string | null }[] {
  const { runs } = musicRowByline(node);
  const linked: { name: string; id: string | null }[] = [];
  const named: { name: string; id: string | null }[] = [];
  for (const run of runs) {
    const name = text(run.text).trim();
    if (!name || KIND_WORDS.test(name) || /^[•,&]+$/.test(name) || COUNT_WORD.test(name) || /^[\d:]+$/.test(name)) continue;
    if (/^[12]\d{3}$/.test(name)) continue;
    const browseId = asRecord(asRecord(run.navigationEndpoint)?.browseEndpoint)?.browseId;
    const id = typeof browseId === 'string' && browseId.startsWith('UC') ? browseId : null;
    if (id) linked.push({ name, id });
    else named.push({ name, id: null });
  }
  return linked.length ? linked : named.slice(0, 1);
}

/** The album a music row names, when its byline links one. */
function musicRowAlbum(node: Raw): { name: string; id: string | null } | null {
  for (const runs of columnRuns(node)) {
    for (const run of runs) {
      const browseId = asRecord(asRecord(run.navigationEndpoint)?.browseEndpoint)?.browseId;
      if (typeof browseId === 'string' && (browseId.startsWith('MPREb_') || browseId.startsWith('OLAK5uy_'))) {
        return { name: text(run.text).trim(), id: browseId };
      }
    }
  }
  return null;
}

/**
 * The list id behind an album card: `watchPlaylistEndpoint.playlistId`
 * (`OLAK5uy_…`), else the `OLAK5uy_…` the browse endpoint's `params` carry.
 *
 * A music-host album card browses to `MPREb_…`, which only the music host
 * answers; the list id is what `www.youtube.com` can read, so that is the id a
 * Dechord album page takes.
 */
function albumListId(node: unknown): string | null {
  const played = findOne(node, 'watchPlaylistEndpoint')?.playlistId;
  if (typeof played === 'string' && played.startsWith('OLAK5uy_')) return played;
  for (const endpoint of findAll(node, 'browseEndpoint')) {
    const params = endpoint.params;
    if (typeof params !== 'string' || !params) continue;
    try {
      const decoded = atob(decodeURIComponent(params));
      const match = /OLAK5uy_[A-Za-z0-9_-]+/.exec(decoded);
      if (match) return match[0];
    } catch {
      // Not base64: nothing to read.
    }
  }
  return null;
}

/** The ids a music row plays or opens. */
function musicRowIds(node: Raw): { videoId: string | null; browseId: string | null } {
  const item = asRecord(node.playlistItemData);
  const watch = findOne(node, 'watchEndpoint');
  const playlist = findOne(node, 'watchPlaylistEndpoint');
  const videoId =
    (typeof item?.videoId === 'string' && item.videoId) ||
    (typeof watch?.videoId === 'string' && watch.videoId) ||
    null;
  const browseId =
    browseIdOf(node.navigationEndpoint) ||
    (typeof playlist?.playlistId === 'string' ? playlist.playlistId : null);
  return { videoId, browseId };
}

/** What a `musicResponsiveListItemRenderer` row names. */
function musicRowKind(node: Raw): MusicItem['kind'] {
  const lead = splitByline(musicRowColumns(node)[1] ?? '')[0] ?? '';
  const ids = musicRowIds(node);
  if (/^album|^single|^ep$/i.test(lead)) return 'album';
  if (/^playlist|^mix$/i.test(lead)) return 'playlist';
  if (/^podcast$/i.test(lead)) return 'podcast';
  if (/^profile$/i.test(lead)) return 'artist';
  if (/^episode$/i.test(lead)) return 'episode';
  if (/^video$/i.test(lead)) return 'video';
  if (/^song$/i.test(lead)) return 'song';
  const type = musicTypeOf(node);
  if (ids.videoId && type) return VIDEO_UPLOAD_TYPES.has(type) ? 'video' : 'song';
  const byId = kindOfBrowseId(ids.browseId);
  if (byId && !ids.videoId) return byId;
  if (ids.videoId) return 'song';
  return byId ?? 'unknown';
}

/** The byline a music row shows under its title, as YouTube words it. */
function musicRowSubtitle(node: Raw): string {
  return musicRowByline(node)
    .parts.filter((part) => !secondsOf(part) && !KIND_WORDS.test(part))
    .join(' • ');
}

/** A music row as an item, for shelves, grids and search. */
export function itemFromMusicRow(node: Raw): MusicItem | null {
  const kind = musicRowKind(node);
  const ids = musicRowIds(node);
  const playable = kind === 'song' || kind === 'video' || kind === 'episode';
  const browseId = kind === 'album' ? (albumListId(node) ?? ids.browseId) : ids.browseId;
  const id = playable ? (ids.videoId ?? browseId) : (browseId ?? ids.videoId);
  if (!id) return null;
  const columns = musicRowColumns(node);
  const title = columns[0] || 'Untitled';
  const artists = musicRowArtists(node);
  const album = musicRowAlbum(node);
  const type = musicTypeOf(node);
  const plays = columns.slice(2).find((line) => /plays?$|views?$/i.test(line.trim())) ?? null;
  return {
    kind,
    id,
    title,
    subtitle: [musicRowSubtitle(node), plays].filter(Boolean).join(' • '),
    artists,
    album,
    thumbnail: bestThumbnail(node.thumbnail),
    wide: type ? VIDEO_UPLOAD_TYPES.has(type) : false,
    durationSec: musicRowDuration(node),
    explicit: asArray(node.badges).some((badge) => /explicit/i.test(JSON.stringify(badge))),
  };
}

/** A `musicTwoRowItemRenderer` card (playlist, album, artist). */
export function itemFromTwoRow(node: Raw): MusicItem | null {
  const endpoint = asRecord(node.navigationEndpoint);
  const browseId = asRecord(endpoint?.browseEndpoint)?.browseId;
  const watchId = asRecord(endpoint?.watchEndpoint)?.videoId;
  const kind = kindOf('musicTwoRowItemRenderer', node);
  const cardId =
    kind === 'album' ? albumListId(node) : null;
  const id = cardId || (typeof browseId === 'string' && browseId) || (typeof watchId === 'string' && watchId) || null;
  if (!id) return null;
  const title = text(node.title) || 'Untitled';
  const subtitle = text(node.subtitle).trim();
  const runs = asArray(asRecord(node.subtitle)?.runs)
    .map((run) => asRecord(run))
    .filter((run): run is Raw => run !== null);
  const artists = runs
    .map((run) => {
      const linked = asRecord(asRecord(run.navigationEndpoint)?.browseEndpoint)?.browseId;
      const channel = typeof linked === 'string' && linked.startsWith('UC') ? linked : null;
      return { name: text(run.text).trim(), id: channel };
    })
    .filter((artist) => artist.name && !/^[•,&]$/.test(artist.name) && !/^\d{4}$/.test(artist.name));
  const type = musicTypeOf(node);
  const cardKind: MusicItem['kind'] = kind === 'row' || kind === 'unknown' ? 'video' : kind;
  return {
    kind: cardKind,
    id,
    title,
    subtitle,
    artists: cardKind === 'artist' ? [{ name: title, id }] : artists,
    album: cardKind === 'album' ? { name: title, id } : null,
    thumbnail: bestThumbnail(node.thumbnailRenderer ?? node.thumbnail),
    wide: Boolean(watchId) && (type ? VIDEO_UPLOAD_TYPES.has(type) : false),
    durationSec: null,
    explicit: false,
  };
}
// ---- The older renderers, kept because pages still mix them in --------------

function itemFromVideoRenderer(node: Raw): MusicItem | null {
  const id = typeof node.videoId === 'string' ? node.videoId : null;
  if (!id) return null;
  const byline = asRecord(node.longBylineText ?? node.ownerText ?? node.shortBylineText);
  const run = asRecord(asArray(byline?.runs)[0]);
  const channelId = typeof findOne(run, 'browseEndpoint')?.browseId === 'string' ? (findOne(run, 'browseEndpoint')?.browseId as string) : null;
  const name = text(run?.text).trim();
  return {
    kind: 'video',
    id,
    title: text(node.title) || 'Untitled',
    subtitle: [name, text(node.viewCountText).trim() || text(node.publishedTimeText).trim()].filter(Boolean).join(' • '),
    artists: name ? [{ name, id: channelId?.startsWith('UC') ? channelId : null }] : [],
    album: null,
    thumbnail: bestThumbnail(node.thumbnail),
    wide: true,
    durationSec: secondsOf(node.lengthText),
    explicit: asArray(node.badges).some((badge) => /explicit/i.test(JSON.stringify(badge))),
  };
}

function itemFromPlaylistRenderer(node: Raw): MusicItem | null {
  const id = typeof node.playlistId === 'string' ? node.playlistId : null;
  if (!id) return null;
  const byline = asRecord(node.shortBylineText ?? node.longBylineText);
  const name = text(byline).trim();
  const run = asRecord(asArray(byline?.runs)[0]);
  const channelId = findOne(run, 'browseEndpoint')?.browseId;
  return {
    kind: 'playlist',
    id,
    title: text(node.title) || 'Untitled playlist',
    subtitle: [name, text(node.videoCountText).trim()].filter(Boolean).join(' • '),
    artists: name ? [{ name, id: typeof channelId === 'string' ? channelId : null }] : [],
    album: null,
    thumbnail: bestThumbnail(node.thumbnail ?? node.thumbnails),
    wide: false,
    durationSec: null,
    explicit: false,
  };
}

function itemFromChannelRenderer(node: Raw): MusicItem | null {
  const id = typeof node.channelId === 'string' ? node.channelId : null;
  if (!id) return null;
  const title = text(node.title) || 'Unknown channel';
  return {
    kind: 'artist',
    id,
    title,
    subtitle: [text(node.videoCountText).trim(), text(node.subscriberCountText).trim()].filter(Boolean).join(' • '),
    artists: [{ name: title, id }],
    album: null,
    thumbnail: bestThumbnail(node.thumbnail ?? node.avatar),
    wide: false,
    durationSec: null,
    explicit: false,
  };
}

/** Any item node as a view model. */
export function itemOf(node: Raw, key: string): MusicItem | null {
  if (key === 'lockupViewModel') return itemFromLockup(node);
  if (key === 'musicTwoRowItemRenderer') return itemFromTwoRow(node);
  if (key === 'musicResponsiveListItemRenderer') return itemFromMusicRow(node);
  if (key === 'channelRenderer' || key === 'gridChannelRenderer') return itemFromChannelRenderer(node);
  if (key === 'playlistRenderer' || key === 'gridPlaylistRenderer') return itemFromPlaylistRenderer(node);
  return itemFromVideoRenderer(node);
}

/** Every item in a response, in document order, deduplicated. */
export function itemsIn(root: unknown): MusicItem[] {
  const seen = new Set<string>();
  const items: MusicItem[] = [];
  eachItem(root, (node, key) => {
    const item = itemOf(node, key);
    if (!item || seen.has(item.id)) return;
    seen.add(item.id);
    items.push(item);
  });
  return items;
}

// ---- Rows ------------------------------------------------------------------

/** A `musicResponsiveListItemRenderer` row as a Track, when it is a playable song or video. */
function trackFromMusicRow(node: Raw): Track | null {
  const kind = musicRowKind(node);
  if (kind !== 'song' && kind !== 'video' && kind !== 'episode') return null;
  const ids = musicRowIds(node);
  const id = ids.videoId ?? ids.browseId;
  if (!id) return null;
  const columns = musicRowColumns(node);
  const title = columns[0] || 'Untitled';
  // The album's own watch endpoint states the track's position (0-based).
  const watchIndex = findOne(node, 'watchEndpoint')?.index;
  const index = typeof watchIndex === 'number' ? watchIndex + 1 : null;
  // "12M plays" / "16K views" sits in the last column, when there is one.
  const plays = columns.slice(2).find((line) => /plays?$|views?$/i.test(line.trim())) ?? null;
  const type = musicTypeOf(node);
  const entry = asRecord(node.playlistItemData);
  const setVideoId = typeof entry?.playlistSetVideoId === 'string' ? entry.playlistSetVideoId : null;
  const playlistId = findOne(node, 'watchEndpoint')?.playlistId ?? findOne(node, 'watchPlaylistEndpoint')?.playlistId;
  return {
    videoId: id,
    title,
    artists: musicRowArtists(node),
    album: musicRowAlbum(node),
    durationSec: musicRowDuration(node),
    explicit: asArray(node.badges).some((badge) => /explicit/i.test(JSON.stringify(badge))),
    thumbnail: bestThumbnail(node.thumbnail),
    index,
    plays,
    ...(type ? { video: VIDEO_UPLOAD_TYPES.has(type) } : {}),
    ...(setVideoId && typeof playlistId === 'string' ? { removal: { playlistId, setVideoId } } : {}),
  };
}

/** One playable row as a Track. */
export function trackOf(node: Raw, key: string): Track | null {
  if (key === 'musicResponsiveListItemRenderer') return trackFromMusicRow(node);
  const id =
    typeof node.videoId === 'string'
      ? node.videoId
      : key === 'lockupViewModel' && typeof node.contentId === 'string'
        ? node.contentId
        : null;
  if (!id) return null;
  if (key === 'lockupViewModel') {
    const meta = asRecord(findOne(node.metadata, 'lockupMetadataViewModel'));
    const channel = lockupChannel(node);
    return {
      videoId: id,
      title: text(meta?.title) || 'Untitled',
      artists: channel ? [{ name: channel.name, id: channel.id }] : [],
      album: null,
      durationSec: lockupDuration(node),
      explicit: lockupLines(node).some((line) => /explicit/i.test(line)),
      thumbnail: bestThumbnail(node.contentImage),
      index: null,
      plays: null,
      video: true,
    };
  }
  const byline = asRecord(node.longBylineText ?? node.shortBylineText ?? node.ownerText);
  // A queue row (`playlistPanelVideoRenderer`) words its byline
  // "Radiohead • Amnesiac • 2001": the first run is the artist, the rest album
  // and year. Reading the whole line as one name credited every radio track to
  // an artist named after its album.
  const runs = asArray(byline?.runs)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is Raw => entry !== null);
  // Runs grouped around the " • " separators: [artists, album, year].
  const segments: Raw[][] = [[]];
  for (const run of runs) {
    if (/^\s*[•·]\s*$/.test(text(run.text))) segments.push([]);
    else segments[segments.length - 1]!.push(run);
  }
  const artistRuns = segments[0]!.length ? segments[0]! : runs;
  const name = artistRuns.map((run) => text(run.text).trim()).filter(Boolean).join(' ') || text(byline).trim();
  const channelId = findOne(artistRuns[0], 'browseEndpoint')?.browseId;
  const albumRun = segments.slice(1).flat().find((run) => /MPREb_|OLAK5uy_/.test(String(findOne(run, 'browseEndpoint')?.browseId ?? '')));
  const albumId = findOne(albumRun, 'browseEndpoint')?.browseId;
  const index = typeof node.index === 'number' ? node.index + 1 : null;
  return {
    videoId: id,
    title: text(node.title) || 'Untitled',
    artists: name ? [{ name, id: typeof channelId === 'string' ? channelId : null }] : [],
    album: albumRun ? { name: text(albumRun?.text).trim(), id: typeof albumId === 'string' ? albumId : null } : null,
    durationSec: secondsOf(node.lengthText),
    explicit: asArray(node.badges).some((badge) => /explicit/i.test(JSON.stringify(badge))),
    thumbnail: bestThumbnail(node.thumbnail),
    index,
    plays: text(node.shortViewCountText).trim() || null,
    video: isVideoRow(node, statedVideoTypes(node)),
  };
}

/** Every playable row in a response, in order, deduplicated. */
export function tracksIn(root: unknown, limit = 500): Track[] {
  const seen = new Set<string>();
  const tracks: Track[] = [];
  eachItem(root, (node, key) => {
    const kind = kindOf(key, node);
    // Music rows state their own kind ("Song" vs "Album" vs "Playlist"); only
    // the playable ones become tracks.
    if (kind !== 'video' && kind !== 'row' && kind !== 'song' && kind !== 'episode') return;
    const track = trackOf(node, key);
    if (!track || seen.has(track.videoId) || tracks.length >= limit) return;
    seen.add(track.videoId);
    tracks.push(track);
  });
  return tracks;
}

// ---- Shelves ---------------------------------------------------------------

/**
 * The layout a list of items is drawn in: songs and videos as rows, artists as
 * circles, lists as squares, and a run of widescreen videos as video cards.
 */
function layoutFor(items: MusicItem[]): Shelf['layout'] {
  const first = items[0];
  if (!first) return 'square';
  if (items.every((item) => item.kind === 'artist')) return 'circle';
  if (first.kind === 'song' || first.kind === 'episode') return 'tracks';
  if (items.filter((item) => item.wide).length > items.length / 2) return 'video';
  if (first.kind === 'video') return 'video';
  return 'square';
}

/** Groups the items under one container into a shelf, or null if it's empty. */
export function shelfOf(node: Raw, fallbackTitle = ''): Shelf | null {
  const items = itemsIn(node);
  if (items.length < 2) return null;
  const header = asRecord(findOne(node, 'musicCarouselShelfBasicHeaderRenderer'));
  const title =
    text(asRecord(node.title) ?? {}).trim() ||
    text(findOne(node.header, 'title') ?? {}).trim() ||
    text(asRecord(findOne(node, 'shelfRenderer')?.title) ?? {}).trim() ||
    fallbackTitle;
  const strapline = text(header?.strapline).trim() || null;
  // A music shelf's "see all" is the header's own link, not the first item's.
  const headerLink = findOne(header, 'browseEndpoint');
  const seeAll = headerLink ?? findOne(node, 'browseEndpoint');
  const browseId = typeof seeAll?.browseId === 'string' ? seeAll.browseId : null;
  return {
    title,
    strapline,
    layout: layoutFor(items),
    items,
    seeAll: browseId ? { browseId, params: typeof seeAll?.params === 'string' ? seeAll.params : null } : null,
  };
}

/**
 * Every shelf in a response. Titled containers (shelves, grids under a rich
 * shelf) come first in document order; a page that is one big untitled grid
 * still yields that grid, named after the page.
 */
export function shelvesIn(root: unknown, pageTitle = ''): Shelf[] {
  const shelves: Shelf[] = [];
  const seen = new Set<string>();
  const push = (shelf: Shelf | null) => {
    if (!shelf || shelf.items.length < 2) return;
    const key = `${shelf.title}|${shelf.items[0]?.id ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    shelves.push(shelf);
  };

  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    const record = asRecord(node);
    if (!record) return;
    let matched = false;
    for (const [key, value] of Object.entries(record)) {
      if (SHELF_KEYS.has(key)) {
        matched = true;
        for (const entry of Array.isArray(value) ? value : [value]) {
          const container = asRecord(entry);
          if (container) push(shelfOf(container, pageTitle));
        }
      }
    }
    if (matched) return;
    for (const value of Object.values(record)) walk(value);
  };
  walk(root);

  // Never leave a page with playable things and no shelf: fall back to one grid.
  if (!shelves.length) {
    const items = itemsIn(root);
    if (items.length >= 2) {
      const shown = items.slice(0, 40);
      shelves.push({ title: pageTitle, strapline: null, layout: layoutFor(shown), items: shown, seeAll: null });
    }
  }
  return shelves;
}

// ---- Headers ---------------------------------------------------------------

/** The "about" of a playlist page: title, owner, counts, artwork. */
export function playlistHeader(root: unknown, listId: string, fallbackTitle = ''): HeaderInfo {
  const meta = asRecord(findOne(root, 'playlistMetadataRenderer'));
  const header = asRecord(findOne(root, 'pageHeaderViewModel'));
  // The music host's own header: title, "Playlist • 2025", "19 tracks • 1+ hours",
  // the owner in straplineTextOne (an album) or the facepile (a playlist).
  const music = asRecord(findOne(root, 'musicResponsiveHeaderRenderer'));
  // The ordinary web client's playlist page (www.youtube.com, the one Dechord
  // actually asks): a `playlistHeaderRenderer` and a sidebar with the stats,
  // beside a `playlistVideoListRenderer` whose rows are `playlistVideoRenderer`s.
  const classic = asRecord(findOne(root, 'playlistHeaderRenderer'));
  const sidebar = asRecord(findOne(root, 'playlistSidebarPrimaryInfoRenderer'));
  const isAlbum = listId.startsWith('OLAK5uy_');

  if (classic || sidebar) {
    const sides = asArray(sidebar?.stats).map((stat) => text(stat).trim()).filter(Boolean);
    const owner = text(asRecord(classic?.ownerText)).trim() || text(asRecord(sidebar?.title)).trim() || null;
    const ownerEndpoint = asRecord(classic?.ownerText)?.runs;
    const ownerId = browseIdOf(ownerEndpoint) ?? browseIdOf(classic) ?? browseIdOf(sidebar);
    const title =
      text(classic?.title) ||
      text(sidebar?.title) ||
      text(meta?.title) ||
      fallbackTitle ||
      'Playlist';
    return {
      title,
      subtitle: text(classic?.subtitle).trim() || (isAlbum ? 'Album' : 'Playlist'),
      meta: (sides.length ? sides : asArray(classic?.briefStats).map((stat) => text(stat).trim())).filter(Boolean).join(' • '),
      description: text(classic?.descriptionText) || text(sidebar?.description) || text(meta?.description) || null,
      thumbnail: bestThumbnail(sidebar?.thumbnailRenderer) ?? bestThumbnail(classic) ?? bestThumbnail(root),
      artists: owner ? [{ name: owner, id: ownerId }] : [],
      explicit: false,
      library: null,
    };
  }

  const title = text(meta?.title) || text(music?.title) || text(header?.title) || fallbackTitle || 'Playlist';
  const rows = asArray(asRecord(asRecord(findOne(header, 'metadata'))?.contentMetadataViewModel)?.metadataRows)
    .flatMap((row) => asArray(asRecord(row)?.metadataParts))
    .map((part) => text(asRecord(asRecord(part)?.text)).trim())
    .filter(Boolean);
  const ownerId = findOne(asRecord(header?.metadata) ?? {}, 'browseEndpoint')?.browseId;
  // The first row that is neither a count nor the word "Playlist"/"Album" is
  // the channel that owns the list.
  const pageOwner = rows.find((row) => !/^(playlist|album|mix)$/i.test(row) && !/video|song|minute|hour|view/i.test(row)) ?? null;

  const straplineRuns = asArray(asRecord(music?.straplineTextOne)?.runs)
    .map((run) => asRecord(run))
    .filter((run): run is Raw => run !== null);
  const strapline = straplineRuns.map((run) => text(run.text).trim()).filter(Boolean);
  const straplineId = browseIdOf(straplineRuns[0]);
  const facepile = text(asRecord(music?.facepile)?.text).trim() || text(findOne(music?.facepile, 'text'));
  const facepileId = browseIdOf(music?.facepile);

  const ownerName = pageOwner ?? (strapline.join(', ') || facepile || null);
  const ownerChannel = pageOwner ? (typeof ownerId === 'string' ? ownerId : null) : (straplineId ?? facepileId);
  const musicRows = asArray(asRecord(music?.secondSubtitle)?.runs)
    .map((run) => text(asRecord(run)?.text).trim())
    .join(' ')
    .split('•')
    .map((part) => part.trim())
    .filter(Boolean);
  const counts = musicRows.length
    ? musicRows
    : rows.filter((row) => /video|song|minute|hour/i.test(row));
  return {
    title,
    subtitle:
      text(music?.subtitle).trim() ||
      (ownerName ? `${isAlbum ? 'Album' : 'Playlist'} • ${ownerName}` : isAlbum ? 'Album' : 'Playlist'),
    meta: counts.filter((row) => /song|track|minute|hour/i.test(row)).join(' • '),
    description: text(meta?.description) || text(asRecord(findOne(music, 'description'))?.text) || null,
    thumbnail: bestThumbnail(music ?? header ?? root),
    artists: ownerName ? [{ name: ownerName, id: ownerChannel }] : [],
    explicit: false,
    library: null,
  };
}

/** The "about" of a channel page. */
export function channelHeader(root: unknown, fallbackName = ''): {
  name: string;
  description: string | null;
  heroImage: string | null;
  audience: string | null;
} {
  const meta = asRecord(findOne(root, 'channelMetadataRenderer'));
  const header = asRecord(findOne(root, 'pageHeaderViewModel'));
  const name = text(meta?.title) || fallbackName || 'Artist';
  const lines = asArray(asRecord(asRecord(findOne(header, 'metadata'))?.contentMetadataViewModel)?.metadataRows)
    .flatMap((row) => asArray(asRecord(row)?.metadataParts))
    .map((part) => text(asRecord(asRecord(part)?.text)).trim());
  return {
    name,
    description: text(meta?.description) || null,
    heroImage: bestThumbnail(meta?.avatar ?? header ?? root),
    audience: lines.find((line) => /subscriber/i.test(line)) ?? null,
  };
}

/** The token that fetches one more page of a list, if this response has one. */
export function nextToken(root: unknown): string | null {
  return continuationOf(root);
}
