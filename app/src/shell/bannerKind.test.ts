import { describe, expect, it } from 'vitest';
import { bannerKind, type BannerInput } from './bannerKind';

const base: BannerInput = { mobile: false, native: false, extensionMissing: false, dismissed: false };

/**
 * Regression: the shell runs a mobile user agent, so a UA-only banner check
 * offered the installed app a download of itself. The app banner must never
 * show inside the app.
 */
describe('bannerKind', () => {
  it('never offers the app to someone already inside it', () => {
    expect(bannerKind({ ...base, mobile: true, native: true })).toBe(null);
    // …even when the extension is also missing and undismissed.
    expect(bannerKind({ ...base, mobile: true, native: true, extensionMissing: true })).toBe(null);
  });

  it('offers the app to a phone browser without it', () => {
    expect(bannerKind({ ...base, mobile: true, native: false })).toBe('app');
  });

  it('offers the extension to a desktop browser that lacks it', () => {
    expect(bannerKind({ ...base, extensionMissing: true })).toBe('extension');
  });

  it('honours dismissal and an installed extension', () => {
    expect(bannerKind({ ...base, extensionMissing: true, dismissed: true })).toBe(null);
    expect(bannerKind({ ...base, extensionMissing: false })).toBe(null);
  });

  it('still offers the extension when missing on a non-mobile platform (behaviour unchanged)', () => {
    expect(bannerKind({ ...base, extensionMissing: true, dismissed: false })).toBe('extension');
  });
});
