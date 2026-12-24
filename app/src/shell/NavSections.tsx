import { ListMusic } from 'lucide-react';
import { SiYoutube } from 'react-icons/si';
import { useGoogle } from '@/account/google';
import { AllPlaylistsIcon } from '@/components/icons/NavIcons';
import { hrefFor } from '@/components/music/links';
import { isQueueSourceCurrent } from '@/components/music/nowPlayingMatch';
import { PlayingIndicator } from '@/components/music/PlayingIndicator';
import { LIBRARY_SECTIONS } from '@/data/music/library';
import { useLibraryPlaylists } from '@/data/music/queries';
import { useSpotifyPlaylists } from '@/data/spotify/queries';
import { usePlayer } from '@/state/player';
import { LIBRARY, type NavItem } from './navItems';
import { SectionNavLink } from './SectionNavLink';

/** How a list of pages is drawn: small rows in the sidebar, finger-sized ones on the phone's Library page. */
export interface NavLook {
  item: string;
  icon: string;
  iconSize: number;
  header: string;
  /** False where the page's own title already says Library. */
  libraryHeader?: boolean;
}

/** A plain list of pages. */
export function NavList({ items, look }: { items: NavItem[]; look: NavLook }) {
  return (
    <ul className="flex flex-col">
      {items.map(({ to, label, Icon }) => (
        <li key={to}>
          <SectionNavLink to={to} className={look.item}>
            <Icon size={look.iconSize} className={look.icon} />
            <span className="min-w-0 truncate">{label}</span>
          </SectionNavLink>
        </li>
      ))}
    </ul>
  );
}

/** Library and Playlists (report §1), once YouTube requests are made as the user. */
export function LibraryNav({ look }: { look: NavLook }) {
  const account = useGoogle((s) => s.account);
  const playlists = useLibraryPlaylists();
  const activeSource = usePlayer((s) => (s.nowPlaying ? (s.queue[s.index]?.source ?? null) : null));
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  return (
    <>
      {look.libraryHeader !== false && <h2 className={look.header}>Library</h2>}
      <NavList items={LIBRARY} look={look} />
      <h2 className={look.header}>Playlists</h2>
      <ul className="flex flex-col">
        <li>
          <SectionNavLink to="/library/playlists" className={look.item}>
            <AllPlaylistsIcon size={look.iconSize} className={look.icon} />
            <span className="min-w-0 truncate">{LIBRARY_SECTIONS.playlists.title}</span>
          </SectionNavLink>
        </li>
        {account && (
          <li>
            <SectionNavLink to="/library/youtube" className={look.item}>
              <span className={look.icon}>
                <SiYoutube size={Math.round(look.iconSize * 0.71)} />
              </span>
              <span className="min-w-0 truncate">Your YouTube</span>
            </SectionNavLink>
          </li>
        )}
        {playlists.data?.map((playlist) => {
          const isCurrent = isQueueSourceCurrent(activeSource, 'playlist', playlist.id);
          return (
            <li key={playlist.id}>
              <SectionNavLink to={hrefFor(playlist) ?? '/library/playlists'} className={look.item}>
                <span className={look.icon}>
                  <ListMusic size={Math.round(look.iconSize * 0.71)} strokeWidth={1.8} />
                </span>
                <span className="min-w-0 truncate">{playlist.title}</span>
                {isCurrent && (
                  <PlayingIndicator
                    playing={playing}
                    plate={false}
                    className="ml-auto shrink-0 [color:var(--artist-icon,var(--keyColor))]"
                  />
                )}
              </SectionNavLink>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Spotify's playlists, once the extension can read them as the user (prompt §7.1). */
export function SpotifyNav({ look }: { look: NavLook }) {
  const playlists = useSpotifyPlaylists();
  const activeSource = usePlayer((s) => (s.nowPlaying ? (s.queue[s.index]?.source ?? null) : null));
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  return (
    <>
      <h2 className={look.header}>Spotify</h2>
      <ul className="flex flex-col">
        <li>
          <SectionNavLink to="/spotify" end className={look.item}>
            <AllPlaylistsIcon size={look.iconSize} className={look.icon} />
            <span className="min-w-0 truncate">All Spotify Playlists</span>
          </SectionNavLink>
        </li>
        {playlists.data?.map((playlist) => {
          const isCurrent = isQueueSourceCurrent(activeSource, 'spotify-playlist', playlist.id);
          return (
            <li key={playlist.id}>
              <SectionNavLink to={`/spotify/playlist/${encodeURIComponent(playlist.id)}`} className={look.item}>
                <span className={look.icon}>
                  <ListMusic size={Math.round(look.iconSize * 0.71)} strokeWidth={1.8} />
                </span>
                <span className="min-w-0 truncate">{playlist.name}</span>
                {isCurrent && (
                  <PlayingIndicator
                    playing={playing}
                    plate={false}
                    className="ml-auto shrink-0 [color:var(--artist-icon,var(--keyColor))]"
                  />
                )}
              </SectionNavLink>
            </li>
          );
        })}
      </ul>
    </>
  );
}
