import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';

/** Scrolling this far one way folds the dock, this far back unfolds it. */
const TRAVEL_PX = 24;
/** Near the top of a page the tabs always show. */
const TOP_PX = 48;

/**
 * Whether the phone's dock is folded: scrolling down folds it, scrolling up,
 * reaching the top or opening another page brings it back. Only a scroll that
 * someone made counts; a page putting its old position back does not.
 */
export function useDockFold(): { folded: boolean; unfold: () => void } {
  const { key } = useLocation();
  // Held as the page it was folded on, so a new page starts with the tabs out.
  const [foldedOn, setFoldedOn] = useState<string | null>(null);

  useEffect(() => {
    const page = document.getElementById('scrollable-page');
    if (!page) return;
    let last = page.scrollTop;
    let travel = 0;
    let byHand = false;
    const onHand = () => (byHand = true);
    const onScroll = () => {
      const step = page.scrollTop - last;
      last = page.scrollTop;
      if (!byHand || !step) return;
      travel = Math.sign(step) === Math.sign(travel) ? travel + step : step;
      if (last <= TOP_PX || travel <= -TRAVEL_PX) setFoldedOn(null);
      else if (travel >= TRAVEL_PX) setFoldedOn(key);
    };
    const passive = { passive: true };
    page.addEventListener('scroll', onScroll, passive);
    page.addEventListener('touchstart', onHand, passive);
    page.addEventListener('wheel', onHand, passive);
    page.addEventListener('pointerdown', onHand, passive);
    window.addEventListener('keydown', onHand);
    return () => {
      page.removeEventListener('scroll', onScroll);
      page.removeEventListener('touchstart', onHand);
      page.removeEventListener('wheel', onHand);
      page.removeEventListener('pointerdown', onHand);
      window.removeEventListener('keydown', onHand);
    };
  }, [key]);

  return { folded: foldedOn === key, unfold: () => setFoldedOn(null) };
}
