// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { config } from './config';

/**
 * Regression: `native` used to be a plain boolean captured while this module
 * executed — before `installNativeShell()` could set the flag — so every
 * reader in the app saw `false` inside the Android shell. The getter must
 * answer from the window at call time.
 */
describe('config.native', () => {
  it('reads the shell flag at access time, not at import time', () => {
    Reflect.deleteProperty(window, 'dechordNative');
    expect(config.native).toBe(false);

    // main.tsx installs the shell after the whole module graph has loaded;
    // readers that imported config earlier must still see the flip.
    Object.assign(window, { dechordNative: true });
    expect(config.native).toBe(true);

    Reflect.deleteProperty(window, 'dechordNative');
    expect(config.native).toBe(false);
  });

  it('stays false in a plain browser (no shell ever installs)', () => {
    Reflect.deleteProperty(window, 'dechordNative');
    expect(config.native).toBe(false);
  });
});
