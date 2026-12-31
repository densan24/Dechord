import { isAlbumId, isPlaylistId } from '@/data/music/yt/source';
import type { BrowseLink, MusicItem } from '@/data/music/types';

/** Where tapping an item goes; null for songs and videos, which play instead. */
export function hrefFor(item: Pick<MusicItem, 'kind' | 'id'>): string | null {
  switch (item.kind) {
    case 'album':
      return `/album/${encodeURIComponent(item.id)}`;
    case 'playlist':
      return `/playlist/${encodeURIComponent(item.id)}`;
    case 'spotify-playlist':
      return `/spotify/playlist/${encodeURIComponent(item.id)}`;
    case 'artist':
      return `/artist/${encodeURIComponent(item.id)}`;
    case 'podcast':
      return `/browse/${encodeURIComponent(item.id)}`;
    default:
      return null;
  }
}

export function artistHref(id: string | null): string | null {
  return id ? `/artist/${encodeURIComponent(id)}` : null;
}

export function albumHref(id: string | null): string | null {
  return id ? `/album/${encodeURIComponent(id)}` : null;
}

/**
 * See All and mood/genre pages. A playlist — bare or VL-prefixed — opens as a
 * playlist, an album list (`OLAK5uy_…`) as an album, and a music-host album id
 * (`MPREb_…`) as an album too.
 */
export function browseHref(link: BrowseLink): string {
  if (isAlbumId(link.browseId)) return `/album/${encodeURIComponent(link.browseId)}`;
  if (link.browseId.startsWith('VL') || isPlaylistId(link.browseId)) return `/playlist/${encodeURIComponent(link.browseId)}`;
  if (link.browseId.startsWith('MPREb_')) return `/album/${encodeURIComponent(link.browseId)}`;
  if (link.browseId.startsWith('UC')) return `/artist/${encodeURIComponent(link.browseId)}`;
  const query = link.params ? `?params=${encodeURIComponent(link.params)}` : '';
  return `/browse/${encodeURIComponent(link.browseId)}${query}`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds)) return '';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
