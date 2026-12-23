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
