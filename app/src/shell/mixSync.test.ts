// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  acquireMixClock,
  applyMixingCharsStyle,
  applyPlayerBarMixStyle,
  createMixPulse,
  mixEase,
  resetSharedMixBroadcast,
  RIPPLE_FALLBACK_SEC,
  stepMixPulse,
  stepSharedMix,
  subscribeMixFrame,
  type MixFrame,
} from './mixSync';

describe('the shared Automix / crossfade clock', () => {
  it('swells the seek fill to full width during a blend and eases it back afterwards', () => {
    const pulse = createMixPulse();
    // The first frame only opens the clock: the fill starts from nothing.
    expect(stepMixPulse(pulse, 1000, { phase: 0.2 }, false).cover).toBe(0);
    let frame = stepMixPulse(pulse, 1100, { phase: 0.2 }, false);
    expect(frame.active).toBe(true);
    expect(frame.cover).toBeGreaterThan(0);
    // After a little more than COVER_SEC (0.7s) of blended frames the fill spans the bar.
    for (let t = 1125; t <= 1800; t += 25) frame = stepMixPulse(pulse, t, { phase: (t / 500) % 1 }, false);
    expect(frame.cover).toBeCloseTo(1, 2);
    // The blend ends: the fill eases back, and the pulse reads idle once it has.
    for (let t = 1800; t <= 3200; t += 50) frame = stepMixPulse(pulse, t, null, false);
    expect(frame.cover).toBeCloseTo(0, 2);
    expect(frame.active).toBe(false);
    expect(frame.alpha).toBeCloseTo(1, 5);
  });

  it('breathes on the blend beat: dim between beats, full on the beat', () => {
    const pulse = createMixPulse();
    let onBeat = stepMixPulse(pulse, 1000, { phase: 0 }, false);
    // Let the pulse's depth swell in on the beat.
    for (let t = 1025; t <= 2000; t += 25) onBeat = stepMixPulse(pulse, t, { phase: ((t - 1000) / 500) % 1 }, false);
    expect(onBeat.depth).toBeGreaterThan(0.5);
    expect(onBeat.alpha).toBeGreaterThan(0.9);
    // Half a beat later (phase 0.5) the fill is at rest.
    const offBeat = stepMixPulse(pulse, 2250, { phase: 0.5 }, false);
    expect(offBeat.alpha).toBeLessThan(0.6);
  });

  it('re-locks to the next blend’s beat and falls back to the 1.5s cycle for a plain crossfade', () => {
    const pulse = createMixPulse();
    stepMixPulse(pulse, 1000, { phase: 0.4 }, false);
    stepMixPulse(pulse, 1025, { phase: 0.45 }, false);
    // The blend ends: the next phase starts from the free-running fallback.
    stepMixPulse(pulse, 1050, null, false);
    expect(pulse.locked).toBe(false);
    expect(pulse.rateInit).toBe(false);

    // A crossfade has no beat grid: { phase: null } still keeps the pulse alive
    // and advances the ripple at the 1.5s fallback rate, one frame at a time.
    stepMixPulse(pulse, 1075, { phase: null }, false);
    const before = pulse.ripple;
    // A quarter of a 1.5s cycle of frames later, the ripple has moved a quarter of the way round.
    const quarterFrames = Math.round((RIPPLE_FALLBACK_SEC * 250) / 25);
    for (let i = 1; i <= quarterFrames; i++) stepMixPulse(pulse, 1075 + i * 25, { phase: null }, false);
    expect(pulse.ripple - before).toBeCloseTo(0.25, 2);

    // The next Automix blend starts on a downbeat: the ripple re-locks to it.
    const next = stepMixPulse(pulse, 3000, { phase: 0 }, false);
    expect(next.ripplePhase).toBeCloseTo(0, 5);
  });

  it('stages the quality badge out before "Mixing" comes in, so the two never overlap', () => {
    const pulse = createMixPulse();
    for (let t = 1000; t <= 2000; t += 25) {
      const frame = stepMixPulse(pulse, t, { phase: 0.3 }, false);
      if (!frame.active) continue;
      // Both visible at once would be two labels stacked on the same spot.
      expect(frame.qualityFade > 0.02 && frame.mixFade > 0.02).toBe(false);
    }
    const settled = stepMixPulse(pulse, 2200, { phase: 0.3 }, false);
    expect(settled.qualityFade).toBe(0);
    expect(settled.mixFade).toBeGreaterThan(0.9);
  });

  it('is idle at rest: no fade on the badge, nothing of "Mixing" showing', () => {
    const frame = stepMixPulse(createMixPulse(), 1000, null, false);
    expect(frame.active).toBe(false);
    expect(frame.qualityFade).toBe(1);
    expect(frame.mixFade).toBe(0);
    expect(frame.alpha).toBe(1);
  });

  it('holds the beat pulse still while the blend is paused', () => {
    const pulse = createMixPulse();
    stepMixPulse(pulse, 1000, { phase: 0 }, true);
    // A blend is on (the fill covers the bar) but the audio is paused, so the pulse settles to rest.
    let frame = stepMixPulse(pulse, 1025, { phase: 0 }, true);
    for (let t = 1050; t <= 1800; t += 25) frame = stepMixPulse(pulse, t, { phase: 0 }, true);
    expect(frame.mixFade).toBeGreaterThan(0);
    expect(frame.cover).toBeGreaterThan(0.9);
    expect(frame.depth).toBeLessThan(0.05);
    expect(frame.alpha).toBeCloseTo(1, 2);
  });

  it('forgets the pulse once the last scrubber unmounts', () => {
    const releaseA = acquireMixClock();
    const releaseB = acquireMixClock();
    stepSharedMix(1000, { phase: 0 }, false);
    const mid = stepSharedMix(1600, { phase: 0 }, false);
    expect(mid.active).toBe(true);
    releaseA();
    // One scrubber still holds the clock: its frame is unchanged.
    expect(stepSharedMix(1600, { phase: 0 }, false)).toBe(mid);
    releaseB();
    // The next player to mount starts still.
    const fresh = stepSharedMix(2000, null, false);
    expect(fresh.active).toBe(false);
    releaseA();
    releaseB();
  });

  it('hands every subscriber the same frame, and an idle frame when the blend ends', () => {
    const offered: MixFrame[] = [];
    const release = acquireMixClock();
    const stop = subscribeMixFrame((frame) => offered.push(frame));
    stepSharedMix(5000, { phase: 0 }, false);
    stepSharedMix(5400, { phase: 0.8 }, false);
    expect(offered.at(-1)?.active).toBe(true);
    resetSharedMixBroadcast();
    expect(offered.at(-1)?.active).toBe(false);
    expect(offered.at(-1)?.mixFade).toBe(0);
    stop();
    release();
  });
});

describe('the DOM writers for the Mixing word and the pill glow', () => {
  it('lifts the centre letter first on the shared ripple phase, and settles flat with no amplitude', () => {
    const label = document.createElement('span');
    for (const ch of 'Mixing') {
      const span = document.createElement('span');
      span.className = 'mix-char';
      span.textContent = ch;
      label.append(span);
    }
    const chars = [...label.querySelectorAll<HTMLElement>('.mix-char')];

    applyMixingCharsStyle(label, 0, 1, true, false);
    // Peak of the cycle: the middle letters sit at the top of their lift, the ends at rest.
    expect(chars[2]!.style.transform).toMatch(/translateY\(-3\.00px\)/);
    expect(chars[0]!.style.transform).toBe('translateY(0px)');
    expect(Number(chars[2]!.style.opacity)).toBeCloseTo(1, 3);

    // Half a cycle out of step the letters have come back down.
    applyMixingCharsStyle(label, 0.5, 1, true, false);
    expect(chars[2]!.style.transform).toBe('translateY(0px)');

    // Reduced motion, or a finished blend, leaves no inline styling behind.
    applyMixingCharsStyle(label, 0, 1, true, true);
    expect(chars[2]!.style.transform).toBe('');

    applyMixingCharsStyle(label, 0, 1, true, false);
    applyMixingCharsStyle(label, 0, 0, true, false);
    expect(chars[2]!.style.transform).toBe('translateY(0px)');
  });

  it('drives the pill’s aura, wave and rim from the frame, dimmed by depth', () => {
    const overlay = document.createElement('div');
    const core = document.createElement('div');
    core.dataset.mixCore = '';
    const wave = document.createElement('div');
    wave.dataset.mixWave = '';
    const rim = document.createElement('div');
    rim.dataset.mixRim = '';
    overlay.append(core, wave, rim);

    const idle = { cover: 0, depth: 0, alpha: 1, ripplePhase: 0, active: false, qualityFade: 1, mixFade: 0 };
    applyPlayerBarMixStyle(overlay, idle, true, false);
    expect(overlay.style.opacity).toBe('0');

    // On the crest of the ripple the aura is at its brightest.
    const blend = { cover: 1, depth: 1, alpha: 1, ripplePhase: 0, active: true, qualityFade: 0, mixFade: 1 };
    applyPlayerBarMixStyle(overlay, blend, true, false);
    expect(overlay.style.opacity).toBe('1.000');
    expect(Number(core.style.opacity)).toBeGreaterThan(0.9);
    expect(wave.style.transform).toMatch(/^scaleX\(0\.2[0-9]+\)$/);
    expect(Number(rim.style.opacity)).toBeGreaterThan(0.9);

    // With reduced motion the glow is a steady wash rather than a pulse.
    applyPlayerBarMixStyle(overlay, blend, true, true);
    expect(core.style.opacity).toBe('0.45');
    expect(wave.style.opacity).toBe('0');
    expect(rim.style.opacity).toBe('0.4');

    // Hidden behind the full-screen player: nothing drawn.
    applyPlayerBarMixStyle(overlay, blend, false, false);
    expect(overlay.style.opacity).toBe('0');
  });

  it('eases the pulse with the phone’s curve', () => {
    expect(mixEase(0)).toBe(0);
    expect(mixEase(0.5)).toBeCloseTo(0.5, 5);
    expect(mixEase(1)).toBe(1);
  });
});
