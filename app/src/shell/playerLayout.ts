/**
 * How the full-screen player lays out.
 *
 * A phone held upright is a single column: artwork on top, controls under it.
 * A phone held sideways is short and wide — BitChord's Android player puts the
 * deck beside the controls there, at a size the short side can still hold.
 * Tablets and desktops get the full two-column deck. Keying this on the
 * orientation (not only on width) matters: a landscape phone is wider than
 * Tailwind's `md` breakpoint, so a width-only rule would give it the desktop
 * layout, whose artwork is `100dvh - 330px` — about 30px on a 360dp-tall phone.
 */

/** A phone on its side: short and wide. */
export const LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 500px)';
/** Tablet and desktop width. */
export const WIDE_PLAYER_QUERY = '(min-width: 600px)';
/**
 * Narrower than Tailwind's `md` — the phone layout. A phone held sideways is
 * wider than this, but [LANDSCAPE_QUERY] is checked first wherever it matters.
 */
export const PHONE_PORTRAIT_QUERY = '(max-width: 767px)';

export interface PlayerLayout {
  /** Phone held sideways: the deck shrinks and sits beside the controls. */
  phoneLandscape: boolean;
  /** Tablet or desktop: the two-column deck. */
  wide: boolean;
}

export function playerLayout(phoneLandscape: boolean, wide: boolean): PlayerLayout {
  return { phoneLandscape, wide };
}

/** The artwork's side on a landscape phone. */
export const LANDSCAPE_ART = 'min(46vh,300px)';

interface PlayerParts {
  /** A music video fills the window: just the controls along the bottom. */
  theater: boolean;
  /** Lyrics or Up Next is open: a second column exists on the right. */
  column: boolean;
  phoneLandscape: boolean;
}

/**
 * The artwork's side, set on the player root as `--art`. The height term
 * reserves room for everything under the artwork in the column — the grid's
 * py-16 (128px), the title/artist block and its margins (~110px), the seek
 * line (~52px), the transport row (~68px) and slack for the nerd-stats row.
 * Under-reserving clips the transport (and the lyric preview) below the
 * fold at shorter window heights.
 */
export function artSize({ phoneLandscape, phonePortrait }: Pick<PlayerParts, 'phoneLandscape'> & { phonePortrait?: boolean }): string {
  // The spaces around the minuses are load-bearing: this string reaches the
  // browser through an inline style, which the build never normalizes (it
  // does normalize Tailwind classes). Without them `100dvh-400px-…`
  // tokenizes as one dimension with unit `dvh-400px-var`, the calc is
  // invalid, and --art — hence the two-column lyrics grid built on it —
  // silently collapses to auto sizing.
  //
  // A portrait phone takes the phone width, not the desktop's 32vw: at 390px
  // wide that is a 125px box, and with the grid centering the column the
  // controls stranded mid-screen under a thumbnail no one could call a cover.
  // (The root also carried this as a `max-md:[--art:…]` class, but the inline
  // style here always outranked it — one definition, here, wins.)
  if (phoneLandscape) return LANDSCAPE_ART;
  if (phonePortrait) return 'min(84vw,calc(100dvh - 400px - var(--extra-rows)),420px)';
  return 'min(32vw,calc(100dvh - 400px - var(--extra-rows)),720px)';
}

/**
 * The class list for the player's grid. It has one child per column: the
 * player section, then the lyrics or queue section when [column] is set.
 */
export function playerGridClass({ theater, column, phoneLandscape }: PlayerParts): string {
  if (theater) {
    return 'absolute inset-x-0 bottom-0 flex justify-center bg-[linear-gradient(to_top,rgb(0_0_0/0.72),rgb(0_0_0/0.35)_55%,transparent)] px-6 pt-32 pb-16 transition-[opacity,padding] duration-300 ease-panel';
  }
  const base = 'grid h-full items-center justify-center';
  if (phoneLandscape) {
    // Short side: the deck beside the controls, and a side column sharing the width.
    return `${base} gap-x-5 px-5 py-4 ${column ? 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)]' : 'grid-cols-[minmax(0,1fr)]'}`;
  }
  if (column) {
    return `${base} gap-x-[clamp(48px,7vw,144px)] px-[clamp(24px,9vw,144px)] py-16 max-md:px-6 max-md:pb-18 grid-cols-[var(--art)_minmax(0,38vw)] max-md:grid-cols-[minmax(0,1fr)] max-md:grid-rows-[minmax(0,1fr)_auto] max-md:items-stretch max-md:gap-y-4`;
  }
  return `${base} gap-x-[clamp(48px,7vw,144px)] px-[clamp(24px,9vw,144px)] py-16 max-md:px-6 max-md:pb-18 grid-cols-[var(--art)] max-md:grid-cols-[minmax(0,420px)]`;
}

/** The player section's own layout: artwork over controls, or beside them on its side. */
export function playerColumnClass({ theater, column, phoneLandscape }: PlayerParts): string {
  if (theater) return 'flex w-[min(720px,100%)] min-w-0 flex-col';
  if (phoneLandscape) return 'flex w-full min-w-0 flex-row items-center gap-5 self-stretch';
  return `flex w-(--art) min-w-0 flex-col max-md:w-full ${column ? 'max-md:order-2' : ''}`;
}

/** The controls block: full width under the artwork, or the remaining width beside it. */
export function playerControlsClass({ phoneLandscape }: Pick<PlayerParts, 'phoneLandscape'>): string {
  return phoneLandscape ? 'min-w-0 flex-1 will-change-[transform,opacity]' : 'will-change-[transform,opacity]';
}
