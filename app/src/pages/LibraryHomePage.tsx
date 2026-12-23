import { ArrowUpRight, Settings } from 'lucide-react';
import { MdOutlineExtension } from 'react-icons/md';
import { PageHeader } from '@/components/PageHeader';
import { config } from '@/config';
import { useSpotifySignedIn } from '@/extension/useSpotifyAuth';
import { AccountButton } from '@/shell/AccountButton';
import { LibraryNav, SpotifyNav, type NavLook } from '@/shell/NavSections';
import { SectionNavLink } from '@/shell/SectionNavLink';

const look: NavLook = {
  item: 'flex min-h-[52px] items-center gap-3.5 px-(--body-gutter) type-title-3 text-primary active:bg-quinary',
  icon: 'inline-grid size-7 flex-none place-items-center [color:var(--keyColor)]',
  iconSize: 28,
  header: 'mx-(--body-gutter) mt-7 mb-1.5 type-title-3-emphasized',
  libraryHeader: false,
};

/** The phone's Library tab: everything the desktop's sidebar leads to that isn't a tab of its own. */
export default function LibraryHomePage() {
  const spotifySignedIn = useSpotifySignedIn();
  return (
    <>
      <PageHeader title="Library" />
      <div className="mx-auto mt-3 max-w-[640px]">
        <LibraryNav look={look} />
        {spotifySignedIn && <SpotifyNav look={look} />}
        <h2 className={look.header}>Dechord</h2>
        {!config.desktop && !config.native && (
          <>
            <SectionNavLink to="/extension" className={look.item}>
              <span className={look.icon}>
                <MdOutlineExtension size={22} />
              </span>
              <span>Dechord Extension</span>
            </SectionNavLink>
            <a className={look.item} href={config.androidAppUrl} target="_blank" rel="noreferrer">
              <span className={look.icon}>
                <ArrowUpRight size={22} strokeWidth={1.8} />
              </span>
              <span>Get the Android app</span>
            </a>
          </>
        )}
        <SectionNavLink to="/settings" className={look.item}>
          <span className={look.icon}>
            <Settings size={22} strokeWidth={1.8} />
          </span>
          <span>Settings</span>
        </SectionNavLink>
        <div className="mx-(--body-gutter) mt-5 empty:hidden">
          <AccountButton />
        </div>
      </div>
    </>
  );
}
