// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { isCrossfading } from '@/state/player';

// The crossfade's fade record is module state, stepped by timers only while a
// real track is playing, so what can be pinned here is the guard its callers
// rely on: with no fade in flight (this fresh module's state) the scrubber
// must not report a crossfade, and so must leave the quality badge alone.
describe('the crossfade guard the scrubber reads', () => {
  it('reports no crossfade when no fade is running', () => {
    expect(isCrossfading()).toBe(false);
  });
});
