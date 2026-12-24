import type { MouseEvent, ReactNode } from 'react';
import { useLocation } from 'react-router';
import { PrefetchNavLink } from '@/components/PrefetchLink';
import { getLastSearchHref, scrollPageToTop } from './navigationMemory';

/**
 * Where a section's link leads and what a tap does: Search comes back with its
 * last query, a section comes back where it was left, and the section already
 * showing scrolls to its top.
 */
export function useSectionLink(to: string) {
  const location = useLocation();
  const target = to === '/search' && location.pathname !== '/search' ? getLastSearchHref() : to;
  const targetPath = target.split(/[?#]/)[0] ?? target;
  const sameHref = `${location.pathname}${location.search}` === target;
  return {
    to: target,
    state: { restoreScroll: true },
    onClick: (e: MouseEvent<HTMLAnchorElement>) => {
      if (!sameHref) return;
      e.preventDefault();
      scrollPageToTop();
      if (targetPath === '/search') {
        document.querySelector<HTMLInputElement>('main input[type="search"]')?.focus();
      }
    },
  };
}

export function SectionNavLink({ to, end, className, children }: { to: string; end?: boolean; className: string; children: ReactNode }) {
  return (
    <PrefetchNavLink {...useSectionLink(to)} end={end} className={className}>
      {children}
    </PrefetchNavLink>
  );
}
