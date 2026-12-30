import { ArrowDownUp, MoreHorizontal } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { Menu, MenuItem } from '@/components/Menu';
import { AlbumActions, playlistShareUrl, useTrackListControls } from '@/components/music/AlbumActions';
import { DetailHeader, detailButton } from '@/components/music/DetailHeader';
import { usePlaylistReorder } from '@/components/music/PlaylistReorder';
import { playList, shuffleList } from '@/components/music/play';
import { EmptyState, LoadError, LoadMoreError, NeedsExtension } from '@/components/music/States';
import { TrackList } from '@/components/music/TrackList';
import { localPlaylistId } from '@/data/music/api';
import { drainPlaylist, useMoveTrackInPlaylist, usePlaylist, useYouTubeReady } from '@/data/music/queries';
import { nudgeIndex } from '@/data/music/reorder';
import { useArtworkColor } from '@/lib/artworkColor';
import { usePageTint } from '@/lib/usePageTint';
import { openDeletePlaylist, openRenamePlaylist } from '@/shell/PlaylistDialog';
import { PlaylistSkeleton } from '@/skeletons/PageSkeletons';
import { toast } from '@/state/toast';
import { detailFooter } from './pageStyles';

/** Rename, reorder and Delete, for a playlist kept on this device. */
function OwnPlaylistMenu({
  playlistId,
  title,
  reordering,
  canReorder,
  onToggleReorder,
}: {
  playlistId: string;
  title: string;
  reordering: boolean;
  canReorder: boolean;
  onToggleReorder: () => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  return (
    <>
      <button
        className={detailButton.circle}
        aria-label={`More options for ${title}`}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
      >
        <MoreHorizontal size={18} strokeWidth={2.2} />
      </button>
      {anchor && (
        <Menu anchor={anchor} onClose={close} label={title}>
          {canReorder && (
            <MenuItem icon={<ArrowDownUp size={16} />} checked={reordering} onSelect={() => (close(), onToggleReorder())}>
              Reorder Songs
            </MenuItem>
          )}
          <MenuItem onSelect={() => (close(), openRenamePlaylist(playlistId, title))}>Rename…</MenuItem>
          <MenuItem destructive onSelect={() => (close(), openDeletePlaylist(playlistId, title))}>
            Delete Playlist…
          </MenuItem>
        </Menu>
      )}
    </>
  );
}

/** A playlist (report §14): header, then the artwork track list, loading on as you scroll. */
export default function PlaylistPage() {
  const id = decodeURIComponent(useParams().id ?? '');
  const { missing } = useYouTubeReady();
  const playlist = usePlaylist(id);
  const header = playlist.data?.pages[0]?.header ?? null;
  usePageTint(useArtworkColor(header?.thumbnail));
  const [reordering, setReordering] = useState(false);
  const moveTrack = useMoveTrackInPlaylist();

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = playlist;
  const onNearEnd = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  const own = localPlaylistId(id);
  const tracks = playlist.data?.pages.flatMap((page) => page.tracks) ?? [];
  const controls = useTrackListControls(tracks);

  // A long playlist's remaining pages load in the background while it is open,
  // so Play and Shuffle know the whole list without scrolling to the bottom.
  useEffect(() => {
    if (!id || !playlist.data?.pages.length || !hasNextPage || isFetchNextPageError) return;
    let active = true;
    void drainPlaylist(id, { shouldContinue: () => active });
    return () => {
      active = false;
    };
  }, [id, playlist.data?.pages.length, hasNextPage, isFetchNextPageError]);

  const moveRow = useCallback(
    (from: number, to: number) => {
      if (!own || from === to) return;
      const moved = tracks[from];
      if (!moved) return;
      moveTrack.mutate(
        { playlistId: own, videoId: moved.videoId, toIndex: to },
        { onError: () => toast('Couldn’t reorder the playlist') },
      );
    },
    [own, tracks, moveTrack.mutate],
  );
  const { drag, grab } = usePlaylistReorder(moveRow);
  const nudgeRow = useCallback(
    (index: number, delta: number) => {
      const to = nudgeIndex(index, delta, tracks.length);
      if (to !== index) moveRow(index, to);
    },
    [tracks.length, moveRow],
  );

  if (missing && !own) return <NeedsExtension />;
  if (playlist.isError && !playlist.data) return <LoadError error={playlist.error} onRetry={() => void playlist.refetch()} />;
  if (!playlist.data || !header) return <PlaylistSkeleton />;

  const canReorder = Boolean(own) && tracks.length > 1;
  // Reordering drags rows against the list's own order, so the sort and the
  // search step aside for the length of the drag; they come back after.
  const reorder = canReorder && reordering ? { drag, grab, nudge: nudgeRow } : undefined;
  const context = { source: { title: header.title, type: 'playlist' as const, id } };
  const narrowed = !reorder && (controls.sortOrder !== 'default' || Boolean(controls.normalizedQuery));
  const listTracks = reorder ? tracks : controls.visibleTracks;
  const playRow = narrowed
    ? (track: { videoId: string }) => {
        const index = controls.playableTracks.findIndex((candidate) => candidate.videoId === track.videoId);
        playList(controls.playableTracks, Math.max(0, index), context);
      }
    : undefined;
  return (
    <>
      <DetailHeader
        info={header}
        source={context.source}
        canPlay={controls.sortedTracks.length > 0}
        onPlay={() => playList(controls.sortedTracks, 0, context)}
        onShuffle={() => shuffleList(controls.sortedTracks, context)}
        rightActions={
          <>
            {own ? (
              <OwnPlaylistMenu
                playlistId={own}
                title={header.title}
                reordering={reordering}
                canReorder={canReorder}
                onToggleReorder={() => {
                  if (!reordering) {
                    controls.closeSearch();
                    controls.setSortOrder('default');
                  }
                  setReordering((on) => !on);
                }}
              />
            ) : null}
            {!reorder && (
              <AlbumActions
                albumId={id}
                albumTitle={header.title}
                tracks={controls.sortedTracks}
                context={context}
                sort={controls.sortOrder}
                onChangeSort={controls.setSortOrder}
                searchOpen={controls.searchOpen}
                searchQuery={controls.searchQuery}
                matchCount={controls.visibleTracks.length}
                totalCount={controls.sortedTracks.length}
                onOpenSearch={controls.openSearch}
                onSearchChange={controls.setSearchQuery}
                onCloseSearch={controls.closeSearch}
                kind="playlist"
                shareUrl={playlistShareUrl(id)}
              />
            )}
          </>
        }
      />
      {reorder && (
        <p className="mx-(--body-gutter) mb-2 type-callout text-secondary" role="status">
          Drag a song’s handle, or use its arrow keys, to change the order. It stays in step on your other device when sync is on.
        </p>
      )}
      {own && !tracks.length && <EmptyState title="No songs yet" detail="Open a song’s menu and choose Add to playlist." />}
      {controls.normalizedQuery && !controls.visibleTracks.length && !reorder ? (
        <div className="mx-(--body-gutter) py-10 text-center type-body text-secondary">
          No songs matching “{controls.searchQuery.trim()}”
        </div>
      ) : (
        (tracks.length > 0 || !own) && (
          <TrackList
            tracks={listTracks}
            variant="playlist"
            onNearEnd={onNearEnd}
            source={context.source}
            onPlayTrack={playRow}
            reorder={reorder}
          />
        )
      )}
      {isFetchingNextPage && <div className="flex justify-center py-5 type-callout text-secondary">Loading more songs…</div>}
      {playlist.isFetchNextPageError && <LoadMoreError onRetry={() => void fetchNextPage()} />}
      <footer className={detailFooter}>
        <p>{header.meta}</p>
      </footer>
    </>
  );
}
