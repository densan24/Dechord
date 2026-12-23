import { useCallback, useSyncExternalStore } from 'react';

/** Tailwind's `max-sm`: too narrow for the desktop player pill, so the phone gets the mini-player. */
export const PHONE_QUERY = '(max-width: 483.98px)';

/** Whether [query] matches, kept up to date. False where there's no `matchMedia` (tests, SSR). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  );
}
