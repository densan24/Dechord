import { useLocation } from 'react-router';
import { PrefetchLink } from '@/components/PrefetchLink';
import { LogoMark } from '@/components/icons/LogoMark';
import { scrollPageToTop } from './navigationMemory';
import { SettingsLink } from './SettingsLink';

/** Above the page on a phone: the logo, and Settings where nothing can cover it. The tabs are in PhoneDock. */
export function MobileTopBar() {
  const location = useLocation();
  return (
    <header className="hidden max-sm:absolute max-sm:inset-x-0 max-sm:top-0 max-sm:z-[calc(var(--z-web-chrome)-2)] max-sm:grid max-sm:h-(--mobile-top-bar-height) max-sm:grid-cols-[44px_1fr_44px] max-sm:items-center max-sm:px-3.5 max-sm:glass-material">
      <PrefetchLink
        to="/home"
        state={{ restoreScroll: true }}
        className="col-start-2 inline-flex items-center gap-1.5 justify-self-center type-[700_16px/20px]"
        aria-label="Dechord, Home"
        onClick={(e) => {
          if (location.pathname === '/home') {
            e.preventDefault();
            scrollPageToTop();
          }
        }}
      >
        <LogoMark size={20} className="transition-colors duration-200 [color:var(--artist-icon,var(--systemPrimary))]" />
        <span>Dechord</span>
      </PrefetchLink>
      <SettingsLink size={22} className="grid size-11 place-items-center rounded-full text-primary" />
    </header>
  );
}
