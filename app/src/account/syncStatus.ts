/**
 * The "last synced" line on the Dechord Account card.
 *
 * Sync is a background reconcile, not a progress bar: what the listener needs
 * is whether it has reached the account recently and, if not, that it is still
 * trying. Anything older than a few hours falls back to a day count rather than
 * a clock time, which would be noise next to a library that is already here.
 */
export function describeLastSynced(at: number | null, now: number = Date.now()): string {
  if (!at || !Number.isFinite(at)) return 'Not synced yet';
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return 'Synced just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `Synced ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Synced ${hours} h ago`;
  const days = Math.round(hours / 24);
  return days <= 1 ? 'Synced yesterday' : `Synced ${days} days ago`;
}
