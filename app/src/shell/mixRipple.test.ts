import { describe, expect, it } from 'vitest';
import { MIXING_CHARS, MIX_LIFT_PX, MIX_REST_OPACITY, MIX_RIPPLE_SEC, mixCharStyle, mixPhaseStep, mixWave } from './mixRipple';

describe('the Mixing ripple', () => {
  it('spells the word with the centre leading and the ends following', () => {
    expect(MIXING_CHARS.map((entry) => entry.ch).join('')).toBe('Mixing');
    expect(MIXING_CHARS[0]!.lag).toBeGreaterThan(MIXING_CHARS[2]!.lag);
    expect(MIXING_CHARS[5]!.lag).toBeGreaterThan(MIXING_CHARS[3]!.lag);
    expect(MIXING_CHARS[2]!.lag).toBe(0);
    expect(MIXING_CHARS[3]!.lag).toBe(0);
  });

  it('peaks at the centre of a cycle and rests at its edges', () => {
    expect(mixWave(0)).toBeCloseTo(1);
    expect(mixWave(0.5)).toBeCloseTo(0);
    expect(mixWave(1)).toBeCloseTo(1);
  });

  it('lifts the centre letter first and leaves the ends for later', () => {
    const centre = mixCharStyle(0, 0);
    expect(centre.transform).toBe(`translateY(${(-MIX_LIFT_PX).toFixed(2)}px)`);
    expect(centre.opacity).toBeCloseTo(1);

    const end = mixCharStyle(0, MIXING_CHARS[0]!.lag);
    expect(end.transform).toBe('translateY(0px)');
    expect(end.opacity).toBeCloseTo(MIX_REST_OPACITY);
  });

  it('runs on the mix beat when there is one, and breathes otherwise', () => {
    expect(mixPhaseStep(0.2, 0.7, 0.016, MIX_RIPPLE_SEC)).toBeCloseTo(0.7);
    const free = mixPhaseStep(0.2, null, MIX_RIPPLE_SEC / 4, MIX_RIPPLE_SEC);
    expect(free).toBeCloseTo(0.45);
  });

  it('wraps the phase instead of letting it grow', () => {
    expect(mixPhaseStep(0.9, null, MIX_RIPPLE_SEC, MIX_RIPPLE_SEC)).toBeCloseTo(0.9);
    expect(mixPhaseStep(0.1, 0.9, 0.016, MIX_RIPPLE_SEC)).toBeCloseTo(0.9);
  });
});
