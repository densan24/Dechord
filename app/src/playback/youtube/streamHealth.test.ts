import { describe, expect, it } from 'vitest';
import {
  isCappedUrl,
  isExpiredUrl,
  kindOfStatus,
  RecoveryBudget,
  retryDelaySec,
  STALL_MS,
  StallWatchdog,
} from './streamHealth';

const URL_OF = (fexp: string) => `https://rr1.googlevideo.com/videoplayback?expire=1798000000&c=VISIONOS&fexp=${fexp}&sig=x`;

describe('capped stream URLs', () => {
  it('knows the experiment by its id in fexp, however the list is encoded', () => {
    expect(isCappedUrl(URL_OF('51331020%2C52227522%2C51552689'))).toBe(true);
    expect(isCappedUrl(URL_OF('51331020,52227522'))).toBe(true);
    expect(isCappedUrl(`s=abc&sp=sig&url=${encodeURIComponent(URL_OF('51331020%2C52227522'))}`)).toBe(true);
    expect(isCappedUrl('https://rr1.googlevideo.com/videoplayback/expire/1798000000/fexp/51331020,52227522/sig/x')).toBe(true);
  });

  it('leaves every other URL alone, also ones where those digits mean something else', () => {
    expect(isCappedUrl(URL_OF('51331020%2C51552689'))).toBe(false);
    expect(isCappedUrl(URL_OF('152227522'))).toBe(false);
    expect(isCappedUrl('https://rr1.googlevideo.com/videoplayback?clen=52227522&fexp=51331020')).toBe(false);
    expect(isCappedUrl('https://x/?q=100%&fexp=1')).toBe(false);
    expect(isCappedUrl(undefined)).toBe(false);
    expect(isCappedUrl(null)).toBe(false);
  });
});

describe('what a failure means', () => {
  it('tells an expired URL from a refused one', () => {
    const url = URL_OF('1');
    expect(isExpiredUrl(url, 1798000000_000 - 1)).toBe(false);
    expect(isExpiredUrl(url, 1798000000_000)).toBe(true);
    expect(isExpiredUrl('https://x/videoplayback?a=1')).toBe(false);
    expect(isExpiredUrl(null)).toBe(false);
  });

  it('sorts statuses by what can be done about them', () => {
    expect([401, 403].map(kindOfStatus)).toEqual(['refused', 'refused']);
    expect([404, 410].map(kindOfStatus)).toEqual(['gone', 'gone']);
    expect([429, 500, 503].map(kindOfStatus)).toEqual(['busy', 'busy', 'busy']);
    expect(kindOfStatus(null)).toBe('network');
  });

  it('backs off, and waits as long as a 429 asks for within reason', () => {
    expect([1, 2, 3, 4, 5, 9].map((n) => retryDelaySec(n))).toEqual([2, 4, 8, 16, 30, 30]);
    expect(retryDelaySec(1, 429)).toBe(8);
    expect(retryDelaySec(1, 429, '20')).toBe(20);
    expect(retryDelaySec(1, 429, '86400')).toBe(60);
    // A date is allowed there too; ours is a fair guess instead.
    expect(retryDelaySec(1, 429, 'Wed, 23 Dec 2026 07:28:00 GMT')).toBe(8);
  });
});

describe('RecoveryBudget', () => {
  it('asks the same client twice, then the others, then stops', () => {
    const budget = new RecoveryBudget();
    expect(Array.from({ length: 6 }, () => budget.next())).toEqual([
      'same-client',
      'same-client',
      'next-client',
      'next-client',
      'next-client',
      'give-up',
    ]);
  });

  it('starts over once the track has really played on', () => {
    const budget = new RecoveryBudget();
    budget.next();
    budget.next();
    budget.heard(14);
    expect(budget.struggling).toBe(true);
    budget.heard(1);
    expect(budget.struggling).toBe(false);
    expect(budget.next()).toBe('same-client');
  });

  it('still ends for a track that keeps failing after playing a little', () => {
    const budget = new RecoveryBudget();
    let recoveries = 0;
    while (budget.next() !== 'give-up') {
      recoveries++;
      budget.heard(60);
      if (recoveries > 100) break;
    }
    expect(recoveries).toBe(20);
  });
});

describe('StallWatchdog', () => {
  /** Feeds a sample a second; answers at which second it called a stall. */
  function watch(seconds: number, sample: (s: number) => { positionSec: number; playing: boolean }) {
    const dog = new StallWatchdog();
    const stalls: number[] = [];
    for (let s = 0; s <= seconds; s++) if (dog.look({ now: s * 1000, ...sample(s) })) stalls.push(s);
    return stalls;
  }

  it('calls a stall once nothing has moved for long enough', () => {
    // The element may still claim it has data: a dead pipeline does exactly
    // that while the playhead sits still.
    expect(watch(20, () => ({ positionSec: 31, playing: true }))).toEqual([STALL_MS / 1000]);
  });

  it('is quiet while the track plays, is paused, or buffers for a moment', () => {
    expect(watch(60, (s) => ({ positionSec: s, playing: true }))).toEqual([]);
    expect(watch(60, () => ({ positionSec: 31, playing: false }))).toEqual([]);
    expect(watch(60, (s) => ({ positionSec: 31, playing: s % 10 !== 0 }))).toEqual([]);
  });

  it('does not take a laptop waking up for a stall', () => {
    const dog = new StallWatchdog();
    dog.look({ now: 0, positionSec: 31, playing: true });
    dog.look({ now: 1000, positionSec: 31, playing: true });
    expect(dog.look({ now: 3_600_000, positionSec: 31, playing: true })).toBe(false);
  });
});
