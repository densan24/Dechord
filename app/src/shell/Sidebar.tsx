import { ArrowUpRight, CircleArrowDown } from 'lucide-react';
import type { CSSProperties } from 'react';
import { MdOutlineExtension } from 'react-icons/md';
import { useLocation } from 'react-router';
import { PrefetchLink } from '@/components/PrefetchLink';
import { LogoMark } from '@/components/icons/LogoMark';
import { config } from '@/config';
import { desktop } from '@/desktop';
import { useSignedIn } from '@/data/music/queries';
import { useExtensionUpdate } from '@/extension/useExtensionUpdate';
import { useSpotifySignedIn } from '@/extension/useSpotifyAuth';
import { AccountButton } from './AccountButton';
import { openUpdateDialog, useSoftwareUpdate } from './softwareUpdate';
import { scrollPageToTop } from './navigationMemory';
import { DOWNLOADS, HOME, NEW, SEARCH, type NavItem } from './navItems';
import { LibraryNav, NavList, SpotifyNav, type NavLook } from './NavSections';
import { SectionNavLink } from './SectionNavLink';
import { SettingsLink } from './SettingsLink';

const PRIMARY: NavItem[] = [SEARCH, HOME, NEW];

// A sidebar row; NavLink sets aria-current on the page's own row.
const item =
  'group flex h-9 items-center gap-2.5 mb-0.5 px-2.5 py-1 rounded-[11px] type-body-reduced text-primary transition-[background-color] duration-150 hover:bg-quinary aria-[current=page]:bg-[color-mix(in_srgb,var(--systemPrimary)_10%,transparent)]';
// Apple's glyphs, drawn at 24px (their 24-unit box), which the user preferred to Apple's own 28px.
const icon =
  'inline-grid size-6 flex-none place-items-center transition-colors duration-200 [color:var(--artist-icon,var(--systemPrimary))] group-aria-[current=page]:[color:var(--artist-icon,var(--keyColor))]';
const navLabel = 'min-w-0 truncate';
// "Library", "Playlists" (report §1: 12px/15px 600, secondary, padding 4px 8px).
const sectionHeader = 'mt-4 px-2 py-1 type-callout-emphasized text-secondary';

const look: NavLook = { item, icon, iconSize: 24, header: sectionHeader };

/**
 * macOS draws its own window buttons (the traffic lights) at the top-left of
 * the window, at desktop/src/main.ts's trafficLightPosition; the sidebar
 * keeps that strip clear, and draggable, so the logo sits below them.
 */
const MAC_TRAFFIC_LIGHTS = desktop?.platform === 'darwin';

/** The left glass sidebar (report §1). A phone has PhoneDock and the Library page instead. */
export function Sidebar() {
  const location = useLocation();
  const update = useExtensionUpdate();
  const softwareUpdate = useSoftwareUpdate();
  const signedIn = useSignedIn();
  const spotifySignedIn = useSpotifySignedIn();

  return (
    <nav
      className="glass-pill absolute inset-y-0 left-0 z-(--z-web-chrome) flex w-(--web-navigation-width) flex-col overflow-hidden rounded-none shadow-none! [contain:layout_style] after:shadow-[inset_-1px_0_0_var(--glassMaterialInnerStroke)]! max-sm:hidden"
      aria-label="Main"
    >
      {MAC_TRAFFIC_LIGHTS && (
        <div className="relative z-1 h-10 flex-none" style={{ WebkitAppRegion: 'drag' } as CSSProperties} aria-hidden="true" />
      )}
      <div className={`relative z-1 flex items-center px-4.5 ${MAC_TRAFFIC_LIGHTS ? 'h-12' : 'mt-1 h-15'}`}>
        <PrefetchLink
          to="/home"
          state={{ restoreScroll: true }}
          className="inline-flex items-center gap-2 rounded-[6px]"
          aria-label="Dechord, Home"
          onClick={(e) => {
            if (location.pathname === '/home') {
              e.preventDefault();
              scrollPageToTop();
            }
          }}
        >
          {/* White on dark, as Apple's own wordmark; tints to the artist's colour on artist pages while leaving the text primary. */}
          <LogoMark size={22} className="transition-colors duration-200 [color:var(--artist-icon,var(--systemPrimary))]" />
          <span className="type-[700_19px/24px] tracking-[-0.01em]">Dechord</span>
        </PrefetchLink>
      </div>
      <div className="relative z-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-1 [mask-image:linear-gradient(180deg,transparent_0%,#000_10px,#000_calc(100%-12px),transparent_100%)] [scrollbar-width:none]">
        <NavList items={PRIMARY} look={look} />
        {signedIn ? (
          <LibraryNav look={look} />
        ) : (
          <>
            <h2 className={sectionHeader}>Library</h2>
            <NavList items={[DOWNLOADS]} look={look} />
          </>
        )}
        {spotifySignedIn && <SpotifyNav look={look} />}
      </div>
      <div className="relative z-1 flex flex-col gap-2 px-3 pt-2.5 pb-4">
        {!config.desktop && (
          <SectionNavLink to="/extension" className={item}>
            {/* Chrome's own toolbar glyph for extensions (Material "extension"). */}
            <span className={icon}>
              <MdOutlineExtension size={18} />
            </span>
            <span className={navLabel}>Dechord Extension</span>
            {update.state === 'available' && (
              <span className="ml-auto rounded-[10px] bg-key px-[7px] py-0.5 type-subhead-emphasized text-white" title={`Version ${update.latest.version} is available`}>
                Update
              </span>
            )}
          </SectionNavLink>
        )}
        {config.desktop && softwareUpdate?.available && (
          <button type="button" className={`${item} w-full text-left`} onClick={openUpdateDialog}>
            <span className={icon}>
              <CircleArrowDown size={18} />
            </span>
            <span className={navLabel}>
              {softwareUpdate.download.state === 'ready'
                ? 'Install Update'
                : softwareUpdate.download.state === 'downloading'
                  ? 'Downloading Update…'
                  : 'Software Update'}
            </span>
            <span className="ml-auto rounded-[10px] bg-key px-[7px] py-0.5 type-subhead-emphasized text-white" title={`Dechord ${softwareUpdate.available.version} is available`}>
              {softwareUpdate.available.version}
            </span>
          </button>
        )}
        {/* In the app the account sits in the row below; the "get the app"
            link is for browsers, where it actually leads somewhere. */}
        {!config.desktop && !config.native && <AccountButton />}
        <div className="flex items-center justify-between gap-2">
          {config.desktop || config.native ? (
            <div className="min-w-0 flex-1">
              <AccountButton />
            </div>
          ) : (
            <a className="inline-flex items-center gap-1 ps-1 type-callout text-primary hover:underline" href={config.androidAppUrl} target="_blank" rel="noreferrer">
              <span>Get the Android app</span>
              <ArrowUpRight size={14} strokeWidth={2} className="transition-colors duration-200 [color:var(--artist-icon,currentColor)]" />
            </a>
          )}
          <SettingsLink className="grid size-7 flex-none place-items-center rounded-nav text-secondary hover:bg-quinary hover:text-primary" />
        </div>
      </div>
    </nav>
  );
}
