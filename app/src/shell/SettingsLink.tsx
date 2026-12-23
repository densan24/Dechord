import { Settings } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { PrefetchNavLink } from '@/components/PrefetchLink';
import { getLastNonSettingsHref, isSettingsPath } from './navigationMemory';

/** The gear: opens Settings, and from inside Settings goes back to the page before it. */
export function SettingsLink({ className, size = 17 }: { className: string; size?: number }) {
  const navigate = useNavigate();
  const inSettings = isSettingsPath(useLocation().pathname);
  return (
    <PrefetchNavLink
      to="/settings"
      className={`${className} aria-[current=page]:bg-quinary aria-[current=page]:text-primary`}
      aria-label={inSettings ? 'Close Settings' : 'Settings'}
      title={inSettings ? 'Back to previous page' : 'Settings'}
      onClick={(e) => {
        if (!inSettings) return;
        e.preventDefault();
        void navigate(getLastNonSettingsHref(), { state: { restoreScroll: true } });
      }}
    >
      <Settings size={size} strokeWidth={1.9} className="transition-colors duration-200 [color:var(--artist-icon,currentColor)]" />
    </PrefetchNavLink>
  );
}
