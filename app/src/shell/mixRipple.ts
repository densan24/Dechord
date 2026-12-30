/**
 * The center-outward ripple on the "Mixing" word.
 *
 * BitChord's player spells the word with a wave running out from its middle:
 * the centre letters lift first, the ends follow. The same clock drives the
 * seek bar's pulse, so the two read as one motion. This is Dechord's own
 * version, kept as pure functions so the timing can be tested without a frame.
 */

/** How long one ripple takes to travel from the centre to both ends. */
export const MIX_RIPPLE_SEC = 1.5;
/** Opacity between ripples: low enough to read, never gone. */
export const MIX_REST_OPACITY = 0.35;
/** How far the tallest letter lifts, in pixels. */
export const MIX_LIFT_PX = 3;

/** The word's letters, each with how far behind the centre it starts (0..1 of a cycle). */
export const MIXING_CHARS = [
  { ch: 'M', lag: 0.5 },
  { ch: 'i', lag: 0.25 },
  { ch: 'x', lag: 0 },
  { ch: 'i', lag: 0 },
  { ch: 'n', lag: 0.25 },
  { ch: 'g', lag: 0.5 },
] as const;

/** A raised cosine: 1 at the centre of the cycle, 0 at its edges. */
export function mixWave(phase: number): number {
  const cosine = 0.5 + 0.5 * Math.cos(2 * Math.PI * phase);
  return cosine * cosine;
}

/**
 * One letter's lift and opacity at [phase]. [lag] shifts its cycle, so the
 * centre of the word peaks first and the ends follow it out. [amplitude]
 * (0..1) scales the whole gesture: a blend swells in from still and settles
 * back to it as it ends, rather than snapping to full lift.
 */
export function mixCharStyle(
  phase: number,
  lag: number,
  amplitude = 1,
): { transform: string; opacity: number } {
  const shifted = (((phase - lag) % 1) + 1) % 1;
  const lift = mixWave(shifted) * Math.min(1, Math.max(0, amplitude));
  // Whole pixels: a 3 px lift that lands on 2.99 px reads as a blur.
  const offset = -MIX_LIFT_PX * lift;
  return {
    transform: `translateY(${Math.abs(offset) < 0.005 ? 0 : offset.toFixed(2)}px)`,
    opacity: MIX_REST_OPACITY + (1 - MIX_REST_OPACITY) * lift,
  };
}

/**
 * The phase for a frame, in 0..1. The mix's own beat sets the pace when there
 * is one; otherwise the ripple breathes at [fallbackSec] per cycle.
 */
export function mixPhaseStep(
  phase: number,
  beatPhase: number | null,
  dtSec: number,
  fallbackSec: number,
): number {
  const next = beatPhase != null ? beatPhase : phase + dtSec / fallbackSec;
  return ((next % 1) + 1) % 1;
}
