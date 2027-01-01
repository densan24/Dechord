/**
 * The signed-in account's YouTube playlists, liked videos and subscriptions,
 * through the YouTube Data API. That is all an account can give an app: the
 * API has no watch history, no Watch Later, and nothing of YouTube Music's own
 * library (docs/google-sign-in.md). Songs found here play like any other.
 */
import { infiniteQueryOptions, useInfiniteQuery } from '@tanstack/react-query';
import type { MusicItem, PlaylistPage, Track } from '@/data/music/types';
import type { Paged } from '@/data/music/api';
import { accountPlaylistPage, GoogleError, useGoogle, YOUTUBE_ACCOUNT_KEY, youtubeGet } from './google';

type Thumbnails = Record<string, { url: string; width?: number }> | undefined;

interface ListAnswer<T> {
  items?: T[];
  nextPageToken?: string;
  pageInfo?: { totalResults?: number };
}
interface Snippet {
  title: string;
  description?: string;
  channelTitle?: string;
  thumbnails?: Thumbnails;
}
interface PlaylistResource {
  id: string;
  snippet: Snippet;
  contentDetails?: { itemCount?: number };
}
interface PlaylistRow {
  snippet: Snippet & { videoOwnerChannelTitle?: string; videoOwnerChannelId?: string; resourceId?: { videoId?: string } };
}
interface ChannelResource {
  id: string;
  contentDetails?: { relatedPlaylists?: { likes?: string } };
}
interface SubscriptionResource {
  snippet: Snippet & { resourceId?: { channelId?: string } };
}

const PAGE = '50';

function largest(thumbnails: Thumbnails): string | null {
  const all = Object.values(thumbnails ?? {});
  return all.sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ?? null;
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

function card(kind: MusicItem['kind'], id: string, title: string, subtitle: string, thumbnail: string | null): MusicItem {
  return { kind, id, title, subtitle, artists: [], album: null, thumbnail, wide: false, durationSec: null, explicit: false };
}

function playlistCard({ id, snippet, contentDetails }: PlaylistResource): MusicItem {
  const videos = contentDetails?.itemCount;
  return card(
    'playlist',
    accountPlaylistPage(id),
    snippet.title,
    videos === undefined ? 'Playlist' : count(videos, 'video', 'videos'),
    largest(snippet.thumbnails),
  );
}

/** The channel's playlist of liked videos, which `playlists.list` leaves out. Null for one YouTube doesn't name. */
async function likedPlaylist(): Promise<string | null> {
  const { items } = await youtubeGet<ListAnswer<ChannelResource>>('channels', { part: 'contentDetails', mine: 'true' });
  if (!items?.length) throw new GoogleError('NO_CHANNEL', 'This Google account has no YouTube channel, so it has no playlists or likes to show.');
  return items[0]!.contentDetails?.relatedPlaylists?.likes || null;
}

async function playlistsPage(pageToken?: string): Promise<Paged<MusicItem[]>> {
  const answer = await youtubeGet<ListAnswer<PlaylistResource>>('playlists', {
    part: 'snippet,contentDetails',
    mine: 'true',
    maxResults: PAGE,
    ...(pageToken && { pageToken }),
  });
  const next = answer.nextPageToken;
  return { data: (answer.items ?? []).map(playlistCard), next: next ? () => playlistsPage(next) : null };
}

/** Liked Videos, then the account's own playlists, newest first as YouTube gives them. */
export async function fetchAccountPlaylists(): Promise<Paged<MusicItem[]>> {
  const likes = await likedPlaylist();
  const page = await playlistsPage();
  const liked = likes ? [card('playlist', accountPlaylistPage(likes), 'Liked Videos', 'From YouTube', null)] : [];
  return { data: [...liked, ...page.data], next: page.next };
}

export async function fetchSubscriptions(pageToken?: string): Promise<Paged<MusicItem[]>> {
  const answer = await youtubeGet<ListAnswer<SubscriptionResource>>('subscriptions', {
    part: 'snippet',
    mine: 'true',
    order: 'alphabetical',
    maxResults: PAGE,
    ...(pageToken && { pageToken }),
  });
  const next = answer.nextPageToken;
  const items = (answer.items ?? []).flatMap(({ snippet }) => {
    const id = snippet.resourceId?.channelId;
    return id ? [card('artist', id, snippet.title, 'Channel', largest(snippet.thumbnails))] : [];
  });
  return { data: items, next: next ? () => fetchSubscriptions(next) : null };
}

/** "PT1H2M3S" in seconds, or null for a live stream (P0D) and anything unreadable. */
export function secondsOf(duration: string | undefined): number | null {
  const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration ?? '');
  if (!parts) return null;
  const [days, hours, minutes, seconds] = parts.slice(1).map((part) => Number(part ?? 0)) as [number, number, number, number];
  return days * 86_400 + hours * 3600 + minutes * 60 + seconds || null;
}

/** How long each video is: playlist rows don't say. Missing lengths cost nothing but the number in the row. */
async function lengths(ids: string[]): Promise<Map<string, number | null>> {
  if (!ids.length) return new Map();
  try {
    const { items } = await youtubeGet<ListAnswer<{ id: string; contentDetails?: { duration?: string } }>>('videos', {
      part: 'contentDetails',
      id: ids.join(','),
      maxResults: PAGE,
    });
    return new Map((items ?? []).map((item) => [item.id, secondsOf(item.contentDetails?.duration)]));
  } catch {
    return new Map();
  }
}

/** One page of a playlist. Private and deleted videos have no owner, and can't be played, so they are left out. */
async function rowsPage(playlistId: string, pageToken?: string): Promise<Paged<Track[]> & { total: number | null }> {
  const answer = await youtubeGet<ListAnswer<PlaylistRow>>('playlistItems', {
    part: 'snippet',
    playlistId,
    maxResults: PAGE,
    ...(pageToken && { pageToken }),
  });
  const rows = (answer.items ?? []).filter(({ snippet }) => snippet.resourceId?.videoId && snippet.videoOwnerChannelTitle);
  const seconds = await lengths([...new Set(rows.map((row) => row.snippet.resourceId!.videoId!))]);
  const next = answer.nextPageToken;
  return {
    data: rows.map(({ snippet }) => ({
      videoId: snippet.resourceId!.videoId!,
      title: snippet.title,
      // An artist's own uploads come from their "… - Topic" channel.
      artists: [{ name: snippet.videoOwnerChannelTitle!.replace(/ - Topic$/, ''), id: snippet.videoOwnerChannelId ?? null }],
      album: null,
      durationSec: seconds.get(snippet.resourceId!.videoId!) ?? null,
      explicit: false,
      thumbnail: largest(snippet.thumbnails),
      index: null,
      plays: null,
    })),
    next: next ? () => rowsPage(playlistId, next) : null,
    total: answer.pageInfo?.totalResults ?? null,
  };
}

/** A playlist as the account sees it, private ones included. */
export async function fetchAccountPlaylist(playlistId: string): Promise<{ page: PlaylistPage; more: Paged<Track[]>['next'] }> {
  // One ask at a time, as everywhere else here: each Data API call silently
  // authorizes on the phone, and two authorizations racing left this page on
  // its loading skeleton forever while the (sequential) lists page worked.
  const about = await youtubeGet<ListAnswer<PlaylistResource>>('playlists', { part: 'snippet', id: playlistId }).then(
    (answer) => answer.items?.[0]?.snippet,
  );
  const rows = await rowsPage(playlistId);
  const liked = playlistId.startsWith('LL');
  return {
    page: {
      id: accountPlaylistPage(playlistId),
      title: liked ? 'Liked Videos' : (about?.title ?? 'Playlist'),
      subtitle: 'From your YouTube account',
      meta: rows.total === null ? '' : count(rows.total, 'video', 'videos'),
      description: about?.description || null,
      thumbnail: largest(about?.thumbnails) ?? rows.data[0]?.thumbnail ?? null,
      artists: [],
      explicit: false,
      library: null,
      tracks: rows.data,
    },
    more: rows.next,
  };
}

// ---- For the pages ----------------------------------------------------------

type PageParam = (() => Promise<Paged<MusicItem[]>>) | null;

const listQuery = (name: string, email: string, first: () => Promise<Paged<MusicItem[]>>) =>
  infiniteQueryOptions({
    // The account is part of the key, so one account's lists are never shown to another.
    queryKey: [YOUTUBE_ACCOUNT_KEY, name, email],
    queryFn: ({ pageParam }: { pageParam: PageParam }) => (pageParam ? pageParam() : first()),
    initialPageParam: null as PageParam,
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 10 * 60_000,
    // Asking again only helps when the answer never came.
    retry: (failures, error) => failures < 2 && error instanceof GoogleError && error.problem === 'OFFLINE',
  });

function useList(name: string, first: () => Promise<Paged<MusicItem[]>>) {
  const { status, account } = useGoogle();
  return useInfiniteQuery({
    ...listQuery(name, account?.email ?? '', first),
    enabled: account !== null && (status === 'in' || status === 'unchecked'),
  });
}

export const useAccountPlaylists = () => useList('playlists', fetchAccountPlaylists);
export const useSubscriptions = () => useList('subscriptions', () => fetchSubscriptions());
