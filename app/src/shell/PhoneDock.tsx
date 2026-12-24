import { useRef } from 'react';
import { useLocation } from 'react-router';
import { PrefetchLink } from '@/components/PrefetchLink';
import { useUi } from '@/state/ui';
import { MiniPlayer } from './MiniPlayer';
import { PHONE_TABS, phoneTabOf, type PhoneTab, type PhoneTabItem } from './navItems';
import { useSectionLink } from './SectionNavLink';
import { useDockFold } from './useDockFold';

// The pill and its folded circle share one element, so the fold is one movement.
const fold = 'duration-[420ms] ease-(--spring-soft)';
const bottom = 'bottom-[calc(env(safe-area-inset-bottom,0px)+var(--phone-dock-lift))]';
const tint = '[color:var(--artist-icon,var(--keyColor))]';

function Tab({
  tab: { id, to, label, Icon },
  current,
  folded,
  anchor,
  unfold,
}: {
  tab: PhoneTabItem;
  current: boolean;
  folded: boolean;
  /** The tab that stays as the circle when the bar folds. */
  anchor: boolean;
  unfold: () => void;
}) {
  const link = useSectionLink(to);
  const gone = folded && !anchor;
  return (
    <PrefetchLink
      {...link}
      data-tab={id}
      inert={gone}
      aria-current={current ? 'page' : undefined}
      aria-label={folded ? `${label}, show all tabs` : label}
      className={`flex h-full min-w-0 basis-0 flex-col items-center justify-center overflow-hidden rounded-pill transition-[flex-grow,opacity,background-color] ${fold} ${gone ? 'grow-0 opacity-0' : 'grow opacity-100'} ${current && !folded ? 'bg-[color-mix(in_srgb,var(--systemPrimary)_10%,transparent)]' : ''} ${current ? tint : 'text-secondary'}`}
      onClick={(e) => {
        if (folded) {
          e.preventDefault();
          unfold();
        } else link.onClick(e);
      }}
    >
      <Icon size={26} className="flex-none" />
      <span
        className={`overflow-hidden whitespace-nowrap type-[600_10px/13px] transition-[height,opacity] ${fold} ${folded ? 'h-0 opacity-0' : 'h-[13px] opacity-100'}`}
        aria-hidden="true"
      >
        {label}
      </span>
    </PrefetchLink>
  );
}

/** Search on its own at the end of the folded row; unfolded it is the bar's last tab. */
function SearchCircle({ tab: { to, label, Icon }, current, folded }: { tab: PhoneTabItem; current: boolean; folded: boolean }) {
  return (
    <PrefetchLink
      {...useSectionLink(to)}
      data-search-circle
      inert={!folded}
      aria-current={current ? 'page' : undefined}
      aria-label={label}
      className={`glass-pill absolute right-4 grid size-(--phone-dock-folded) place-items-center rounded-pill transition-[opacity,scale] ${fold} ${bottom} ${folded ? 'pointer-events-auto scale-100 opacity-100' : 'pointer-events-none scale-75 opacity-0'} ${current ? tint : 'text-secondary'}`}
    >
      <Icon size={26} />
    </PrefetchLink>
  );
}

/**
 * The phone's navigation: the player over a pill of tabs, floating clear of the
 * system's own bar. Scrolling down folds both into one row (the tab you are
 * in, the player, Search) and scrolling up, or a tap on that tab, unfolds it.
 * The shape is BitChord's GlassNavBar.
 */
export function PhoneDock() {
  const { pathname } = useLocation();
  const covered = useUi((s) => s.fullScreenPhase === 'open');
  const { folded, unfold } = useDockFold();

  // A page reached from anywhere (an album, a setting) keeps the tab it was opened from.
  const lastTab = useRef<PhoneTab>('home');
  const lastAnchor = useRef<PhoneTab>('home');
  const tab = phoneTabOf(pathname) ?? lastTab.current;
  lastTab.current = tab;
  if (tab !== 'search') lastAnchor.current = tab;
  const anchor = lastAnchor.current;

  return (
    <div
      data-phone-dock
      data-folded={folded || undefined}
      inert={covered}
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-[calc(var(--z-web-chrome)-2)] h-(--phone-dock-height) ${covered ? 'invisible' : ''}`}
    >
      <MiniPlayer folded={folded} />
      <nav
        aria-label="Main"
        className={`glass-pill pointer-events-auto absolute flex rounded-pill transition-[left,right,height,padding] ${fold} ${bottom} ${folded ? 'right-[calc(100%-1rem-var(--phone-dock-folded))] left-4 h-(--phone-dock-folded) p-0' : 'right-3 left-3 h-(--phone-tab-bar-height) p-1'}`}
      >
        {PHONE_TABS.map((item) => (
          <Tab key={item.id} tab={item} current={item.id === tab} folded={folded} anchor={item.id === anchor} unfold={unfold} />
        ))}
      </nav>
      <SearchCircle tab={PHONE_TABS[PHONE_TABS.length - 1]!} current={tab === 'search'} folded={folded} />
    </div>
  );
}
