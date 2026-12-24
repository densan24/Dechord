import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { create } from 'zustand';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Dialog, DialogButton, dialogField } from '@/components/Dialog';
import { useCreatePlaylist, useDeletePlaylist, useRenamePlaylist } from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import { toast } from '@/state/toast';
import { useUi } from '@/state/ui';

/** What is being asked about a playlist on this device. */
type Asking =
  | { what: 'new'; tracks: Track[] }
  | { what: 'rename' | 'delete'; playlistId: string; title: string };

const usePlaylistDialog = create<{ asking: Asking | null }>()(() => ({ asking: null }));
const close = () => usePlaylistDialog.setState({ asking: null });

/** Asks for a name, then makes a playlist holding [tracks]. */
export const openNewPlaylist = (tracks: Track[] = []) => usePlaylistDialog.setState({ asking: { what: 'new', tracks } });
export const openRenamePlaylist = (playlistId: string, title: string) =>
  usePlaylistDialog.setState({ asking: { what: 'rename', playlistId, title } });
export const openDeletePlaylist = (playlistId: string, title: string) =>
  usePlaylistDialog.setState({ asking: { what: 'delete', playlistId, title } });

function NameDialog({ heading, action, initial, onSubmit }: { heading: string; action: string; initial: string; onSubmit: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const trimmed = name.trim();
  return (
    <Dialog
      title={heading}
      onClose={close}
      onSubmit={() => trimmed && onSubmit(trimmed)}
      actions={
        <>
          <DialogButton onClick={close}>Cancel</DialogButton>
          <DialogButton type="submit" tone="primary" disabled={!trimmed}>
            {action}
          </DialogButton>
        </>
      }
    >
      <input
        className={dialogField}
        aria-label="Playlist name"
        placeholder="Playlist name"
        value={name}
        maxLength={150}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setName(e.currentTarget.value)}
      />
    </Dialog>
  );
}

/** The one dialog for playlists on this device: new, rename, delete. Opened from menus, which are gone by the time it shows. */
export function PlaylistDialog() {
  const asking = usePlaylistDialog((s) => s.asking);
  const navigate = useNavigate();
  const create = useCreatePlaylist();
  const rename = useRenamePlaylist();
  const remove = useDeletePlaylist();
  useEffect(() => close, []);
  if (!asking) return null;

  if (asking.what === 'new') {
    const { tracks } = asking;
    return (
      <NameDialog
        heading="New Playlist"
        action="Create"
        initial=""
        onSubmit={(title) => {
          close();
          create.mutate(
            { title, tracks },
            {
              onSuccess: (page) => {
                const open = () => {
                  useUi.getState().setFullScreen(false);
                  navigate(`/playlist/${encodeURIComponent(page)}`);
                };
                // From a song's menu the page stays put; from the Playlists page the new list is what comes next.
                if (tracks.length) toast(`Added to ${title}`, { label: 'Show', run: open });
                else open();
              },
              onError: () => toast('Couldn’t make the playlist'),
            },
          );
        }}
      />
    );
  }

  const { playlistId, title } = asking;
  if (asking.what === 'rename') {
    return (
      <NameDialog
        heading="Rename Playlist"
        action="Rename"
        initial={title}
        onSubmit={(name) => {
          close();
          rename.mutate({ playlistId, title: name }, { onError: () => toast('Couldn’t rename the playlist') });
        }}
      />
    );
  }
  return (
    <ConfirmDialog
      title={`Delete “${title}”?`}
      confirmLabel="Delete"
      onCancel={close}
      onConfirm={() => {
        close();
        remove.mutate(
          { playlistId },
          {
            onSuccess: () => {
              toast(`Deleted ${title}`);
              navigate('/library/playlists', { replace: true });
            },
            onError: () => toast('Couldn’t delete the playlist'),
          },
        );
      }}
    >
      It’s only on this device, so it can’t be brought back. The songs stay in your other playlists and Liked Songs.
    </ConfirmDialog>
  );
}
