import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  type InfiniteData,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { DetectedExtension } from '@dechord/shared/bridge';
import { config } from '@/config';
import { extensionQueryKey, useExtension } from '@/extension/useExtension';
import { useYtAuth, ytAuthSnapshot } from '@/extension/useYtAuth';
import { queryClient } from '@/lib/queryClient';
import {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  fetchAlbum,
  fetchArtist,
  fetchBrowse,
  fetchCategories,
  fetchExplore,
  fetchHome,
  fetchLibrary,
  fetchLibraryPlaylists,
  fetchLikeStatus,
  fetchPlaylist,
  fetchPlaylistOptions,
  fetchSearch,
  fetchSuggestions,
  localPlaylistId,
  localPlaylistPage,
  renamePlaylist,
  setListSaved,
  setTrackLiked,
  setTrackDisliked,
  moveTrackInPlaylist,
  removeFromPlaylist,
  removeFromHistory,
  type LikeStatus,
  type Paged,
} from './api';
import { isLibrarySection, LIKED_MUSIC_PLAYLIST, type LibrarySection } from './library';
import { onLibraryChange } from './local';
import type { AlbumPage, BrowseLink, BrowsePage, HeaderInfo, MusicItem, PlaylistPage, Shelf, Track } from './types';

// TanStack Query for every browse request (prompt §1: caching, dedupe,
// retries). YouTube requests need the extension, so every query waits for it;
// pages render their install prompt instead when it's missing.

const STALE = 10 * 60_000;

export const albumQuery = (id: string) =>
  queryOptions({ queryKey: ['music', 'album', id], queryFn: () => fetchAlbum(id), staleTime: STALE });
export const artistQuery = (id: string) =>
  queryOptions({ queryKey: ['music', 'artist', id], queryFn: () => fetchArtist(id), staleTime: STALE });
export const exploreQuery = () =>
  queryOptions({ queryKey: ['music', 'explore'], queryFn: fetchExplore, staleTime: STALE });
export const categoriesQuery = () =>
  queryOptions({ queryKey: ['music', 'categories'], queryFn: fetchCategories, staleTime: 60 * 60_000 });
export const searchQuery = (query: string) =>
  queryOptions({ queryKey: ['music', 'search', query], queryFn: () => fetchSearch(query), staleTime: STALE });
export const browseQuery = (link: BrowseLink) =>
  queryOptions({ queryKey: ['music', 'browse', link.browseId, link.params], queryFn: () => fetchBrowse(link), staleTime: STALE });

type HomePageParam = (() => Promise<Paged<Shelf[]>>) | null;
export const homeQuery = () =>
  infiniteQueryOptions({
    queryKey: ['music', 'home'],
    queryFn: ({ pageParam }: { pageParam: HomePageParam }) => (pageParam ? pageParam() : fetchHome()),
    initialPageParam: null as HomePageParam,
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: STALE,
  });

interface PlaylistChunk {
  header: PlaylistPage | null;
  tracks: Track[];
  next: (() => Promise<Paged<Track[]>>) | null;
}
type PlaylistPageParam = (() => Promise<Paged<Track[]>>) | null;
export const playlistQuery = (id: string) =>
  infiniteQueryOptions({
    queryKey: ['music', 'playlist', id],
    queryFn: async ({ pageParam }: { pageParam: PlaylistPageParam }): Promise<PlaylistChunk> => {
      if (pageParam) {
        const page = await pageParam();
        return { header: null, tracks: page.data, next: page.next };
      }
      const { page, more } = await fetchPlaylist(id);
      return { header: page, tracks: page.tracks, next: more };
    },
    initialPageParam: null as PlaylistPageParam,
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: STALE,
  });

/**
 * True once the network can reach YouTube.
 *
 * The browser build needs the extension, which supplies the Origin/Referer
 * headers YouTube wants. The desktop app is its own bridge, and the Android
 * shell proxies through a loopback server (shell/native.ts) — neither needs the
 * extension, so neither waits for it. BitChord showed an "install the
 * extension" wall in both of those, which was one of the first things a new
 * user hit.
 */
export function useYouTubeReady(): { ready: boolean; missing: boolean } {
  const extension = useExtension();
  if (config.desktop || config.native) return { ready: true, missing: false };
  return {
    ready: extension.state === 'present' && extension.extension.info.capabilities.includes('yt'),
    missing: extension.state === 'missing',
  };
}

export function useAlbum(id: string) {
  const { ready } = useYouTubeReady();
  return useQuery({ ...albumQuery(id), enabled: ready });
}
export function useArtist(id: string) {
  const { ready } = useYouTubeReady();
  return useQuery({ ...artistQuery(id), enabled: ready });
}
/** An artist page already in the cache, or nothing: never fetches. */
export function useCachedArtist(id: string) {
  return useQuery({ ...artistQuery(id), enabled: false });
}
export function useExplore() {
  const { ready } = useYouTubeReady();
  return useQuery({ ...exploreQuery(), enabled: ready });
}
export function useCategories() {
  const { ready } = useYouTubeReady();
  return useQuery({ ...categoriesQuery(), enabled: ready });
}
export function useSearch(query: string) {
  const { ready } = useYouTubeReady();
  return useQuery({ ...searchQuery(query), enabled: ready && query.trim().length > 0 });
}
export function useBrowse(link: BrowseLink) {
  const { ready } = useYouTubeReady();
  return useQuery({ ...browseQuery(link), enabled: ready });
}
export function useHome() {
  const { ready } = useYouTubeReady();
  return useInfiniteQuery({ ...homeQuery(), enabled: ready });
}
/** The tracks of playlist [id] already in the cache, every page loaded so far. */
export function playlistCachedTracks(id: string): Track[] {
  const data = queryClient.getQueryData<InfiniteData<PlaylistChunk, PlaylistPageParam>>(playlistQuery(id).queryKey);
  return data ? data.pages.flatMap((page) => page.tracks) : [];
}

const playlistDrains = new Map<string, Promise<void>>();
const playlistKeepAlives = new Map<string, Set<() => boolean>>();
const playlistUpdateListeners = new Map<string, Set<(tracks: Track[]) => void>>();

/**
 * Drains the remaining continuation pages of playlist [id] into React Query's
 * cache while at least one caller's [shouldContinue] stays true.
 *
 * The query only fetches a page at a time as the list scrolls; a long
 * playlist therefore queued only its first page. Playing or shuffling one
 * calls this so the rest joins the queue as it arrives. Callers coalesce onto
 * one loop and hear about each new page through [onUpdate].
 */
export async function drainPlaylist(
  id: string,
  { shouldContinue, onUpdate }: { shouldContinue?: () => boolean; onUpdate?: (tracks: Track[]) => void } = {},
): Promise<void> {
  if (!id) return;
  const keep = shouldContinue ?? (() => true);
  let keepers = playlistKeepAlives.get(id);
  if (!keepers) {
    keepers = new Set();
    playlistKeepAlives.set(id, keepers);
  }
  keepers.add(keep);

  let listeners = playlistUpdateListeners.get(id);
  if (!listeners) {
    listeners = new Set();
    playlistUpdateListeners.set(id, listeners);
  }
  if (onUpdate) listeners.add(onUpdate);

  let run = playlistDrains.get(id);
  if (!run) {
    run = (async () => {
      const key = playlistQuery(id).queryKey;
      try {
        while (keepers.size > 0 && [...keepers].some((fn) => fn())) {
          const data = queryClient.getQueryData<InfiniteData<PlaylistChunk, PlaylistPageParam>>(key);
          const last = data?.pages.at(-1);
          if (!last?.next) break;
          const nextPage = await last.next();
          if (![...keepers].some((fn) => fn())) break;
          // Another page may have landed while this one loaded; only append after the one we read.
          queryClient.setQueryData<InfiniteData<PlaylistChunk, PlaylistPageParam>>(key, (old) => {
            if (!old) return old;
            if (old.pages.at(-1)?.next !== last.next) return old;
            return {
              pages: [...old.pages, { header: null, tracks: nextPage.data, next: nextPage.next }],
              pageParams: [...old.pageParams, last.next],
            };
          });
          const latest = playlistCachedTracks(id);
          for (const listener of [...(playlistUpdateListeners.get(id) ?? [])]) listener(latest);
        }
      } catch {
        // A blip mid-drain isn't an error to show: scrolling further or playing again retries.
      } finally {
        playlistDrains.delete(id);
      }
    })();
    playlistDrains.set(id, run);
  }

  try {
    await run;
  } finally {
    keepers.delete(keep);
    if (keepers.size === 0) playlistKeepAlives.delete(id);
    if (onUpdate) {
      listeners.delete(onUpdate);
      if (listeners.size === 0) playlistUpdateListeners.delete(id);
    }
  }
}

export function usePlaylist(id: string) {
  const { ready } = useYouTubeReady();
  // A playlist on this device needs nothing from YouTube to open.
  return useInfiniteQuery({ ...playlistQuery(id), enabled: ready || localPlaylistId(id) !== null });
}

/** Typeahead: debounced, and anonymous like the app's (Innertube.searchTypeahead). */
export function useSuggestions(input: string) {
  const { ready } = useYouTubeReady();
  const [debounced, setDebounced] = useState(input);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(input.trim()), 150);
    return () => clearTimeout(timer);
  }, [input]);
  return useQuery({
    queryKey: ['music', 'suggestions', debounced],
    queryFn: () => fetchSuggestions(debounced),
    enabled: ready && debounced.length > 0,
    staleTime: STALE,
    placeholderData: (previous) => previous,
  });
}

/** Warms the first query of a page, for links' hover/focus prefetch (prompt §3). */
export function prefetchPageData(pathname: string): void {
  const detected = queryClient.getQueryData<DetectedExtension | null>(extensionQueryKey);
  if (!detected?.info.capabilities.includes('yt')) return;
  const [, kind, id] = pathname.split('/');
  if (!id) {
    if (kind === 'home') void queryClient.prefetchInfiniteQuery(homeQuery());
    if (kind === 'new') void queryClient.prefetchQuery(exploreQuery());
    return;
  }
  const decoded = decodeURIComponent(id);
  if (kind === 'album') void queryClient.prefetchQuery(albumQuery(decoded));
  else if (kind === 'artist') void queryClient.prefetchQuery(artistQuery(decoded));
  else if (kind === 'playlist') void queryClient.prefetchInfiniteQuery(playlistQuery(decoded));
  else if (kind === 'library' && isLibrarySection(decoded)) {
    void queryClient.prefetchInfiniteQuery(libraryQuery(decoded));
  }
}

// ---- Signed in (prompt §5.3) ------------------------------------------------------

/**
 * The library is on this device (data/music/local.ts), so it is always
 * available: no account, no extension, no YouTube Music subscription. This is
 * kept as a hook because every library call site asks it.
 */
export function useSignedIn(): boolean {
  return true;
}

/**
 * Every list drawn from the library is read again when the library changes,
 * whoever changed it: a menu, the player recording a play, another device.
 * Made for You is left out: it is made of searches, and a song that starts
 * shouldn't repeat them.
 */
onLibraryChange(() => {
  void queryClient.invalidateQueries({
    predicate: ({ queryKey: [area, kind, name] }) =>
      area === 'music' &&
      ((kind === 'library' && name !== 'made-for-you') ||
        kind === 'playlist-options' ||
        (kind === 'playlist' && typeof name === 'string' && localPlaylistId(name) !== null)),
  });
});

type LibraryPageParam = (() => Promise<Paged<BrowsePage>>) | null;
export const libraryQuery = (section: LibrarySection) =>
  infiniteQueryOptions({
    queryKey: ['music', 'library', section],
    queryFn: ({ pageParam }: { pageParam: LibraryPageParam }) => (pageParam ? pageParam() : fetchLibrary(section)),
    initialPageParam: null as LibraryPageParam,
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 2 * 60_000,
  });

export function useLibrary(section: LibrarySection) {
  const signedIn = useSignedIn();
  return useInfiniteQuery({ ...libraryQuery(section), enabled: signedIn });
}

/** The sidebar's playlist list. */
export function useLibraryPlaylists() {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: ['music', 'library', 'sidebar-playlists'],
    queryFn: fetchLibraryPlaylists,
    enabled: signedIn,
    staleTime: 2 * 60_000,
  });
}

const likeKey = (videoId: string) => ['music', 'like', videoId] as const;

export function useLikeStatus(videoId: string | null) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: likeKey(videoId ?? ''),
    queryFn: () => fetchLikeStatus(videoId!),
    enabled: signedIn && !!videoId,
    staleTime: 5 * 60_000,
  });
}

type LikeListener = (videoId: string, liked: boolean) => void;
const likeListeners = new Set<LikeListener>();

/** Hears every like or unlike made here (and its rollback), for Dechord Connect to pass on. */
export function onLocalLike(listener: LikeListener): () => void {
  likeListeners.add(listener);
  return () => likeListeners.delete(listener);
}

function announceLike(videoId: string, liked: boolean) {
  for (const listener of likeListeners) listener(videoId, liked);
}

function refreshLikedLists() {
  void queryClient.invalidateQueries({ queryKey: ['music', 'library', 'songs'] });
  void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', LIKED_MUSIC_PLAYLIST] });
  void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', `VL${LIKED_MUSIC_PLAYLIST}`] });
}

/** A like made on another device: kept here too, and not passed back to it. */
export function applyRemoteLike(videoId: string, liked: boolean) {
  queryClient.setQueryData<LikeStatus>(likeKey(videoId), liked ? 'LIKE' : 'INDIFFERENT');
  void setTrackLiked(videoId, liked);
  refreshLikedLists();
}

/** Like or unlike, shown at once and put back if that fails. [track] is the song as the library will show it. */
export function useSetLiked() {
  return useMutation({
    mutationFn: ({ videoId, liked, track }: { videoId: string; liked: boolean; track?: Track | null }) =>
      setTrackLiked(videoId, liked, track),
    onMutate: ({ videoId, liked }) => {
      const previous = queryClient.getQueryData<LikeStatus>(likeKey(videoId));
      queryClient.setQueryData<LikeStatus>(likeKey(videoId), liked ? 'LIKE' : 'INDIFFERENT');
      announceLike(videoId, liked);
      return { previous };
    },
    onError: (_error, { videoId }, context) => {
      queryClient.setQueryData(likeKey(videoId), context?.previous);
      announceLike(videoId, context?.previous === 'LIKE');
    },
    onSettled: refreshLikedLists,
  });
}

/** Dislike or take it back, shown at once and put back if that fails. */
export function useSetDisliked() {
  return useMutation({
    mutationFn: ({ videoId, disliked, track }: { videoId: string; disliked: boolean; track?: Track | null }) =>
      setTrackDisliked(videoId, disliked, track),
    onMutate: ({ videoId, disliked }) => {
      const previous = queryClient.getQueryData<LikeStatus>(likeKey(videoId));
      queryClient.setQueryData<LikeStatus>(likeKey(videoId), disliked ? 'DISLIKE' : 'INDIFFERENT');
      return { previous };
    },
    onError: (_error, { videoId }, context) => queryClient.setQueryData(likeKey(videoId), context?.previous),
    onSettled: () => {
      // A disliked song leaves Liked Music if it was there.
      void queryClient.invalidateQueries({ queryKey: ['music', 'library', 'songs'] });
      void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', LIKED_MUSIC_PLAYLIST] });
      void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', `VL${LIKED_MUSIC_PLAYLIST}`] });
    },
  });
}

/**
 * Reorders a row in one of this device's playlists. The playlist's page is
 * redrawn from the local library, and the new order is stamped for sync.
 */
export function useMoveTrackInPlaylist() {
  return useMutation({
    mutationFn: ({ playlistId, videoId, toIndex }: { playlistId: string; videoId: string; toIndex: number }) =>
      moveTrackInPlaylist(playlistId, videoId, toIndex),
    onSettled: (_data, _error, { playlistId }) => {
      const bare = playlistId.replace(/^VL/, '');
      void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', bare] });
      void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', `VL${bare}`] });
    },
  });
}

/** "Remove from this playlist": the playlist's pages are fetched again once YouTube has it. */
export function useRemoveFromPlaylist() {
  return useMutation({
    mutationFn: ({ playlistId, videoId, setVideoId }: { playlistId: string; videoId: string; setVideoId: string }) =>
      removeFromPlaylist(playlistId, videoId, setVideoId),
    onSettled: (_data, _error, { playlistId }) => {
      const bare = playlistId.replace(/^VL/, '');
      void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', bare] });
      void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', `VL${bare}`] });
    },
  });
}

/** "Remove from history": History is fetched again once YouTube has it. */
export function useRemoveFromHistory() {
  return useMutation({
    mutationFn: ({ token }: { token: string }) => removeFromHistory(token),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['music', 'library'] }),
  });
}

/** Writes an album's or playlist's "in library" state into whichever cached page shows it. */
function markSaved(playlistId: string, saved: boolean) {
  const apply = <T extends { library: HeaderInfo['library'] }>(page: T | null | undefined): T | null | undefined =>
    page?.library?.playlistId === playlistId ? { ...page, library: { playlistId, saved } } : page;
  queryClient.setQueriesData<AlbumPage>({ queryKey: ['music', 'album'] }, (page) => apply(page) ?? undefined);
  queryClient.setQueriesData<InfiniteData<PlaylistChunk>>({ queryKey: ['music', 'playlist'] }, (data) =>
    data && { ...data, pages: data.pages.map((chunk) => ({ ...chunk, header: apply(chunk.header) ?? null })) },
  );
}

/** "Add to Library" on an album or playlist header. */
export function useSetListSaved() {
  return useMutation({
    mutationFn: ({ playlistId, saved, card }: { playlistId: string; saved: boolean; card?: MusicItem }) =>
      setListSaved(playlistId, saved, card),
    onMutate: ({ playlistId, saved }) => markSaved(playlistId, saved),
    onError: (_error, { playlistId, saved }) => markSaved(playlistId, !saved),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['music', 'library'] });
    },
  });
}

export function usePlaylistOptions(videoId: string, enabled: boolean) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: ['music', 'playlist-options', videoId],
    queryFn: () => fetchPlaylistOptions(videoId),
    enabled: signedIn && enabled,
    staleTime: 0,
  });
}

export function useAddToPlaylist() {
  return useMutation({
    mutationFn: ({ playlistId, tracks }: { playlistId: string; tracks: Track[] }) =>
      addToPlaylist(
        playlistId,
        tracks.map((track) => track.videoId),
        tracks,
      ),
    onSettled: (_data, _error, { playlistId }) => {
      void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', playlistId] });
      void queryClient.invalidateQueries({ queryKey: ['music', 'playlist', `VL${playlistId.replace(/^VL/, '')}`] });
    },
  });
}

/** A new playlist on this device, with [tracks] already in it; answers with its page's id. */
export function useCreatePlaylist() {
  return useMutation({
    mutationFn: async ({ title, tracks }: { title: string; tracks: Track[] }) =>
      localPlaylistPage(
        await createPlaylist(
          title,
          tracks.map((track) => track.videoId),
          '',
          tracks,
        ),
      ),
  });
}

export function useRenamePlaylist() {
  return useMutation({
    mutationFn: ({ playlistId, title }: { playlistId: string; title: string }) => renamePlaylist(playlistId, title),
  });
}

export function useDeletePlaylist() {
  return useMutation({ mutationFn: ({ playlistId }: { playlistId: string }) => deletePlaylist(playlistId) });
}
