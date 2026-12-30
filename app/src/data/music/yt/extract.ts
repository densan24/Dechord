/**
 * YouTube's response JSON → Dechord's view models (`../types`).
 *
 * Read docs/MISTAKES.md §"parser rot" before changing this file. YouTube is
 * migrating every card to "view models" (`lockupViewModel`, `listItemViewModel`,
 * `thumbnailBadgeViewModel`), so on any given day a page may answer in the old
 * renderers, the new ones, or both, mixed. Nothing here trusts a name: each
 * extractor tries the shapes it knows, in document order, and skips what it
 * can't read instead of throwing.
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
]);

const SHELF_KEYS = new Set(['shelfRenderer', 'richShelfRenderer', 'reelShelfRenderer', 'gridRenderer', 'expandedShelfContentsRenderer']);

function kindOf(key: string, node: Raw): MusicItem['kind'] | 'row' {
  if (key === 'playlistRenderer' || key === 'gridPlaylistRenderer') return 'playlist';
  if (key === 'channelRenderer' || key === 'gridChannelRenderer') return 'artist';
  if (key === 'playlistVideoRenderer' || key === 'playlistPanelVideoRenderer') return 'row';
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

/** One playable row as a Track. */
export function trackOf(node: Raw, key: string): Track | null {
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
  const name = text(byline).trim();
  const run = asRecord(asArray(byline?.runs)[0]);
  const channelId = findOne(run, 'browseEndpoint')?.browseId;
  const index = typeof node.index === 'number' ? node.index + 1 : null;
  return {
    videoId: id,
    title: text(node.title) || 'Untitled',
    artists: name ? [{ name, id: typeof channelId === 'string' ? channelId : null }] : [],
    album: null,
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
    if (kind !== 'video' && kind !== 'row') return;
    const track = trackOf(node, key);
    if (!track || seen.has(track.videoId) || tracks.length >= limit) return;
    seen.add(track.videoId);
    tracks.push(track);
  });
  return tracks;
}

// ---- Shelves ---------------------------------------------------------------

/** Groups the items under one container into a shelf, or null if it's empty. */
export function shelfOf(node: Raw, fallbackTitle = ''): Shelf | null {
  const items = itemsIn(node);
  if (items.length < 2) return null;
  const title =
    text(asRecord(node.title) ?? {}).trim() ||
    text(findOne(node.header, 'title') ?? {}).trim() ||
    text(asRecord(findOne(node, 'shelfRenderer')?.title) ?? {}).trim() ||
    fallbackTitle;
  const seeAll = findOne(node, 'browseEndpoint');
  const browseId = typeof seeAll?.browseId === 'string' ? seeAll.browseId : null;
  const kind = items[0]?.kind ?? 'video';
  return {
    title,
    strapline: null,
    layout: kind === 'artist' ? 'circle' : kind === 'playlist' ? 'square' : kind === 'video' ? 'video' : 'tracks',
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
      shelves.push({ title: pageTitle, strapline: null, layout: 'video', items: items.slice(0, 40), seeAll: null });
    }
  }
  return shelves;
}

// ---- Headers ---------------------------------------------------------------

/** The "about" of a playlist page: title, owner, counts, artwork. */
export function playlistHeader(root: unknown, listId: string, fallbackTitle = ''): HeaderInfo {
  const meta = asRecord(findOne(root, 'playlistMetadataRenderer'));
  const header = asRecord(findOne(root, 'pageHeaderViewModel'));
  const isAlbum = listId.startsWith('OLAK5uy_');
  const title = text(meta?.title) || text(header?.title) || fallbackTitle || 'Playlist';
  const rows = asArray(asRecord(asRecord(findOne(header, 'metadata'))?.contentMetadataViewModel)?.metadataRows)
    .flatMap((row) => asArray(asRecord(row)?.metadataParts))
    .map((part) => text(asRecord(asRecord(part)?.text)).trim())
    .filter(Boolean);
  const ownerId = findOne(asRecord(header?.metadata) ?? {}, 'browseEndpoint')?.browseId;
  // The first row that is neither a count nor the word "Playlist"/"Album" is
  // the channel that owns the list.
  const ownerName = rows.find((row) => !/^(playlist|album|mix)$/i.test(row) && !/video|song|minute|hour|view/i.test(row)) ?? null;
  return {
    title,
    subtitle: ownerName ? `${isAlbum ? 'Album' : 'Playlist'} • ${ownerName}` : isAlbum ? 'Album' : 'Playlist',
    meta: rows.filter((row) => /video|song|minute|hour/i.test(row)).join(' • '),
    description: text(meta?.description) || null,
    thumbnail: bestThumbnail(header ?? root),
    artists: ownerName ? [{ name: ownerName, id: typeof ownerId === 'string' ? ownerId : null }] : [],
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
