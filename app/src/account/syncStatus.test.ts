import { describe, expect, it } from 'vitest';
import { describeLastSynced } from './syncStatus';

describe('the last-synced line', () => {
  it('says when the account has never been reached', () => {
    expect(describeLastSynced(null, 10_000)).toBe('Not synced yet');
  });

  it('reads as immediate for the first minute', () => {
    expect(describeLastSynced(9_000, 10_000)).toBe('Synced just now');
    expect(describeLastSynced(4_000, 10_000)).toBe('Synced just now');
  });

  it('counts minutes, then hours, then days', () => {
    expect(describeLastSynced(10_000 - 5 * 60_000, 10_000)).toBe('Synced 5 min ago');
    expect(describeLastSynced(10_000 - 3 * 3_600_000, 10_000)).toBe('Synced 3 h ago');
    expect(describeLastSynced(10_000 - 26 * 3_600_000, 10_000)).toBe('Synced yesterday');
    expect(describeLastSynced(10_000 - 5 * 24 * 3_600_000, 10_000)).toBe('Synced 5 days ago');
  });

  it('never reports a future sync as a long-ago one', () => {
    expect(describeLastSynced(20_000, 10_000)).toBe('Synced just now');
  });
});
