/**
 * Which install banner fits the current platform — pure so the decision can be
 * tested without rendering the shell.
 *
 * The rule that used to be missing: the "get the app" banner must never show
 * inside the app itself. The Android shell has a mobile user agent, so a
 * UA-only check offered Danny's APK a download of itself.
 */
export type BannerKind = 'app' | 'extension' | null;

export interface BannerInput {
  /** Mobile browser (or any mobile user agent). */
  mobile: boolean;
  /** Running inside the Android shell. */
  native: boolean;
  /** The extension is genuinely absent. */
  extensionMissing: boolean;
  /** The visitor dismissed the extension banner. */
  dismissed: boolean;
}

export function bannerKind({ mobile, native, extensionMissing, dismissed }: BannerInput): BannerKind {
  if (mobile) return native ? null : 'app';
  if (extensionMissing && !dismissed) return 'extension';
  return null;
}
