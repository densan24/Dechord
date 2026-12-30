/**
 * One clock for the Automix / crossfade animations, so every player chrome
 * that shows a blend moves as one: the seek bar's fill claims the bar and
 * breathes on the beat, the "Mixing" word ripples centre-outward on the same
 * phase, the times and quality badge stage out before it arrives, and the
 * desktop pill's glass carries a matching aura, wave and rim.
 *
 * The drivers are plain functions that take an element and a frame, so the
 * timing is unit-tested without React and the per-frame work stays out of the
 * render path: no component re-renders while a blend runs.
 */
import { MIXING_CHARS, mixCharStyle, mixWave, MIX_RIPPLE_SEC } from './mixRipple';

/** The ripple's period when no beat grid drives it: plain crossfades breathe at this pace. */
export const RIPPLE_FALLBACK_SEC = MIX_RIPPLE_SEC;

/** How long the fill takes to glide out to full width, and back, around a blend. */
const COVER_SEC = 0.7;
/** How long the beat pulse takes to swell in as a blend starts and settle as it ends. */
const PULSE_FADE_SEC = 0.9;
/** Opacity between beats, as a share of the fill's own: low enough to read, never gone. */
const PULSE_REST = 0.1;
/** Share of the remaining phase error corrected each frame; small enough to be invisible. */
const PHASE_PULL = 0.06;
/** Breathing period when the mix's tempo isn't known. */
const BREATH_SEC = 1.8;
/** Beats spanned by one centre-outward ripple cycle when beat-locked. */
const BEATS_PER_RIPPLE = 2;

export interface MixPulse {
  cover: number;
  depth: number;
  phase: number;
  ripple: number;
  locked: boolean;
  rateInit: boolean;
  lastBeat: number;
  beatRate: number;
  last: number | null;
}

export interface MixFrame {
  /** 0..1: the seek fill's glide to full width while a blend runs. */
  cover: number;
  /** 0..1: the beat pulse's swell in and settle out. */
  depth: number;
  /** The fill's own opacity: 1 between beats of a pulsing blend. */
  alpha: number;
  /** 0..1: the centre-outward phase the "Mixing" letters follow. */
  ripplePhase: number;
  active: boolean;
  /** 1 while no blend is on; falls to 0 as the quality badge yields to "Mixing". */
  qualityFade: number;
  /** 0 while no blend is on; rises to 1 as "Mixing" arrives. */
  mixFade: number;
}

export function createMixPulse(): MixPulse {
  return {
    cover: 0,
    depth: 0,
    phase: 0,
    ripple: 0,
    locked: false,
    rateInit: false,
    lastBeat: 0,
    beatRate: 1 / 0.6,
    last: null,
  };
}

function wrap01(x: number): number {
  const r = x % 1;
  return r < 0 ? r + 1 : r;
}

/**
 * Advances one frame of the mix pulse: the seek fill expands across the bar
 * while a blend runs, breathes on the beat (or 1.8s fallback), and drives a
 * phase-locked centre-outward ripple peaking on every second downbeat (or the
 * 1.5s crossfade cycle when there is no beat grid).
 */
export function stepMixPulse(
  p: MixPulse,
  now: number,
  beat: { phase: number | null } | null,
  paused: boolean,
): MixFrame {
  const dt = p.last === null ? 0 : Math.min(0.1, Math.max(0, (now - p.last) / 1000));
  p.last = now;
  p.cover = Math.min(1, Math.max(0, p.cover + (beat ? dt : -dt) / COVER_SEC));
  p.depth = Math.min(1, Math.max(0, p.depth + (beat && !paused ? dt : -dt) / PULSE_FADE_SEC));

  if (beat?.phase != null) {
    if (!p.locked) {
      p.phase = beat.phase;
      p.lastBeat = beat.phase;
      // A downbeat is the ripple's crest, so each wave leaves the middle of the word on the beat.
      p.ripple = wrap01(beat.phase / BEATS_PER_RIPPLE);
      p.locked = true;
      p.rateInit = false;
    } else {
      if (dt > 0) {
        const measured = wrap01(beat.phase - p.lastBeat);
        if (measured > 0 && measured < 0.5) {
          const instantRate = Math.min(4, Math.max(0.5, measured / dt));
          p.beatRate = p.rateInit ? p.beatRate * 0.85 + instantRate * 0.15 : instantRate;
          p.rateInit = true;
        }
      }
      p.lastBeat = beat.phase;
      const freeStep = dt * p.beatRate;
      const error = ((((beat.phase - p.phase) % 1) + 1.5) % 1) - 0.5;
      p.phase += freeStep + error * PHASE_PULL;
      p.ripple = wrap01(p.ripple + (freeStep + error * PHASE_PULL) / BEATS_PER_RIPPLE);
    }
  } else {
    p.phase += dt / BREATH_SEC;
    p.ripple = wrap01(p.ripple + dt / MIX_RIPPLE_SEC);
    // No beat to follow, whether a crossfade (no phase) or no blend at all: the next blend
    // re-locks to its own beat and measures its own tempo, rather than keeping this one's.
    p.locked = false;
    p.rateInit = false;
  }
  p.phase = wrap01(p.phase);

  const cover = mixEase(p.cover);
  const depth = mixEase(p.depth);
  const pulsed = PULSE_REST + (1 - PULSE_REST) * mixWave(p.phase);
  const active = p.cover > 0 || p.depth > 0;
  // Stage the quality badge out (cover 0..0.42) before "Mixing" fades in (0.45..1) so the two never overlap.
  const qualityFade = active ? mixEase(Math.min(1, Math.max(0, 1 - cover / 0.42))) : 1;
  const mixFade = active ? mixEase(Math.min(1, Math.max(0, (cover - 0.45) / 0.55))) : 0;
  return { cover, depth, alpha: 1 + (pulsed - 1) * depth, ripplePhase: p.ripple, active, qualityFade, mixFade };
}

/** The FastOutSlowIn-like ease the phone's tweens use, over a linear 0..1. */
export function mixEase(x: number): number {
  return x * x * (3 - 2 * x);
}

// ---- Shared clock & subscriber hub across the mounted player chrome -----------------------

type MixFrameListener = (frame: MixFrame) => void;

const sharedPulse = createMixPulse();
let sharedConsumers = 0;
let lastFrameNow: number | null = null;
let lastFrame: MixFrame | null = null;
const listeners = new Set<MixFrameListener>();

/**
 * The scrubbers on screen hold the one clock open. When the last one goes the
 * pulse is forgotten, so the next player to mount starts still rather than
 * replaying an old blend's tail.
 */
export function acquireMixClock(): () => void {
  sharedConsumers += 1;
  return () => {
    sharedConsumers = Math.max(0, sharedConsumers - 1);
    if (sharedConsumers === 0) {
      Object.assign(sharedPulse, createMixPulse());
      lastFrameNow = null;
      lastFrame = null;
    }
  };
}

/** Steps the shared clock once per animation frame and hands the frame to every subscriber. */
export function stepSharedMix(
  now: number,
  beat: { phase: number | null } | null,
  paused: boolean,
): MixFrame {
  if (lastFrame !== null && lastFrameNow === now) return lastFrame;
  lastFrameNow = now;
  const frame = stepMixPulse(sharedPulse, now, beat, paused);
  lastFrame = frame;
  for (const listener of listeners) listener(frame);
  return frame;
}

/** Tells subscribers the blend is over and the chrome can return to rest. */
export function resetSharedMixBroadcast(): void {
  if (lastFrame && !lastFrame.active) return;
  const idle: MixFrame = {
    cover: 0,
    depth: 0,
    alpha: 1,
    ripplePhase: sharedPulse.ripple,
    active: false,
    qualityFade: 1,
    mixFade: 0,
  };
  lastFrame = idle;
  for (const listener of listeners) listener(idle);
}

export function subscribeMixFrame(listener: MixFrameListener): () => void {
  listeners.add(listener);
  if (lastFrame) listener(lastFrame);
  return () => {
    listeners.delete(listener);
  };
}

// ---- DOM writers -------------------------------------------------------------------------

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

/**
 * Styles the `.mix-char` letters inside [container] on the shared ripple
 * phase, lifting the centre first. [amplitude] is the pulse's depth: the word
 * settles flat as a blend ends instead of stopping mid-wave.
 */
export function applyMixingCharsStyle(
  container: HTMLElement,
  ripplePhase: number,
  amplitude: number,
  active: boolean,
  reducedMotion: boolean,
): void {
  const chars = container.querySelectorAll<HTMLElement>('.mix-char');
  if (!active || reducedMotion) {
    for (const el of chars) {
      el.style.transform = '';
      el.style.opacity = '';
    }
    return;
  }
  const compact = container.hasAttribute('data-compact');
  const liftScale = compact ? 0.72 : 1;
  chars.forEach((el, idx) => {
    const lag = MIXING_CHARS[idx]?.lag ?? 0;
    const style = mixCharStyle(ripplePhase, lag, amplitude * liftScale);
    el.style.transform = style.transform;
    el.style.opacity = String(style.opacity);
  });
}

/** The ripple's peaking crest read as 0..1, away from its resting opacity. */
function rippleCrest(phase: number, amplitude: number): number {
  const wave = mixWave(phase);
  return wave * Math.min(1, Math.max(0, amplitude));
}

/**
 * Styles the pill's aura, travelling wave and rim shimmer on the shared
 * frame. The floating glass pill is the desktop's compact player; this gives
 * it the same centre-outward motion the phone's mini player and the full
 * screen show, without an extra element per frame.
 */
export function applyPlayerBarMixStyle(
  overlay: HTMLElement,
  frame: MixFrame,
  visible: boolean,
  reducedMotion: boolean,
): void {
  if (!visible || !frame.active || frame.mixFade <= 0.005) {
    overlay.style.opacity = '0';
    return;
  }
  overlay.style.opacity = frame.mixFade.toFixed(3);
  const core = overlay.querySelector<HTMLElement>('[data-mix-core]');
  const wave = overlay.querySelector<HTMLElement>('[data-mix-wave]');
  const rim = overlay.querySelector<HTMLElement>('[data-mix-rim]');

  if (reducedMotion) {
    if (core) {
      core.style.opacity = '0.45';
      core.style.transform = 'scale(1, 1)';
    }
    if (wave) wave.style.opacity = '0';
    if (rim) rim.style.opacity = '0.4';
    return;
  }

  const amp = frame.depth;
  const center = rippleCrest(frame.ripplePhase, amp);
  const outer = rippleCrest(frame.ripplePhase - 140 / 1500, amp);
  // The crest starts at the centre and spreads outward over the cycle.
  const expand = wrap01(frame.ripplePhase);

  if (core) {
    core.style.opacity = (0.28 + 0.72 * center).toFixed(3);
    core.style.transform = `scale(${(0.86 + 0.28 * center).toFixed(3)}, ${(0.9 + 0.2 * center).toFixed(3)})`;
  }
  if (wave) {
    const waveAlpha = Math.sin(Math.PI * Math.min(1, expand * 1.15)) * (0.25 + 0.75 * amp);
    wave.style.opacity = Math.max(0, waveAlpha).toFixed(3);
    wave.style.transform = `scaleX(${(0.28 + 0.82 * expand).toFixed(3)})`;
  }
  if (rim) {
    rim.style.opacity = (0.22 + 0.78 * Math.max(center, outer * 0.85)).toFixed(3);
  }
}
