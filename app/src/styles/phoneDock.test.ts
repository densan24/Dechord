import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** Nothing on a phone may end under the dock (shell/PhoneDock.tsx), whichever bar the system draws below it. */
it('counts the system’s own bar in the dock’s height, and pads every page by it', () => {
  const height = /--phone-dock-height: calc\(([^;]*)\);/.exec(read('./tokens.css'))?.[1] ?? '';
  for (const part of ['--phone-dock-lift', '--phone-tab-bar-height', '--phone-dock-gap', '--mini-player-height', 'safe-area-inset-bottom']) {
    expect(height).toContain(part);
  }
  expect(read('../shell/AppShell.tsx')).toContain('max-sm:pb-[calc(var(--phone-dock-height)+28px)]');
  expect(read('../components/Toaster.tsx')).toContain('max-sm:bottom-[calc(var(--phone-dock-height)+12px)]');
});

/** The phone's compact player is BitChord v1.12's: a 56dp bar with a 40dp cover. */
it('sizes the compact player at 56dp, with the dock height counting it', () => {
  const css = read('./tokens.css');
  expect(css).toMatch(/--mini-player-height:\s*56px/);
  expect(read('../shell/MiniPlayer.tsx')).toContain('size-10');
});
