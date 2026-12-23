import type { ReactNode } from 'react';
import {
  AlbumsIcon,
  ArtistsIcon,
  DownloadsNavIcon,
  HomeIcon,
  MadeForYouIcon,
  NewIcon,
  RecentlyAddedIcon,
  SearchIcon,
  SongsIcon,
  type NavIconProps,
} from '@/components/icons/NavIcons';
import { LIBRARY_SECTIONS, type LibrarySection } from '@/data/music/library';

/**
 * Where the app's navigation leads. The desktop's sidebar and the phone's tabs
 * and Library page are drawn from the same lists, so neither can lose a page.
 */
export interface NavItem {
  to: string;
  label: string;
  Icon: (props: NavIconProps) => ReactNode;
}

export const SEARCH: NavItem = { to: '/search', label: 'Search', Icon: SearchIcon };
export const HOME: NavItem = { to: '/home', label: 'Home', Icon: HomeIcon };
export const NEW: NavItem = { to: '/new', label: 'New', Icon: NewIcon };
export const DOWNLOADS: NavItem = { to: '/downloads', label: 'Downloads', Icon: DownloadsNavIcon };

const LIBRARY_ICONS: Record<Exclude<LibrarySection, 'playlists'>, NavItem['Icon']> = {
  recent: RecentlyAddedIcon,
  artists: ArtistsIcon,
  albums: AlbumsIcon,
  songs: SongsIcon,
  'made-for-you': MadeForYouIcon,
};

export const LIBRARY: NavItem[] = [
  ...(Object.keys(LIBRARY_ICONS) as (keyof typeof LIBRARY_ICONS)[]).map((section) => ({
    to: `/library/${section}`,
    label: LIBRARY_SECTIONS[section].title,
    Icon: LIBRARY_ICONS[section],
  })),
  DOWNLOADS,
];

// ---- The phone's tabs ------------------------------------------------------------------

export type PhoneTab = 'home' | 'new' | 'library' | 'search';
export type PhoneTabItem = NavItem & { id: PhoneTab };

/** Search is last: when the bar folds it keeps the end of the row. */
export const PHONE_TABS: PhoneTabItem[] = [
  { id: 'home', ...HOME },
  { id: 'new', ...NEW },
  { id: 'library', to: '/library', label: 'Library', Icon: AlbumsIcon },
  { id: 'search', ...SEARCH },
];

/** The tab a page belongs to, or null for one reached from anywhere (an album, a setting). */
export function phoneTabOf(pathname: string): PhoneTab | null {
  const [, first] = pathname.split('/');
  switch (first) {
    case 'home':
    case 'new':
    case 'search':
    case 'library':
      return first;
    case 'downloads':
    case 'spotify':
      return 'library';
    default:
      return null;
  }
}
