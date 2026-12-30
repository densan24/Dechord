import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./LyricsPanel.tsx', import.meta.url), 'utf8');

// The rules below live in a constructed CSSStyleSheet injected into am-lyrics'
// shadow root, so no DOM assertion can see them without an <am-lyrics>. These
// pin the rules that keep the lyrics readable on the artwork mesh, which
// BitChord v1.12 carries and an earlier Dechord copy of this file had dropped.
describe('the lyric sheet rules injected into am-lyrics', () => {
  it('keeps the far lines at the library’s farthest step instead of brightening them', () => {
    expect(source).toContain('{ opacity: 0.58; }');
  });

  it('raises dark-mode contrast so ordinary lyrics stay readable over the mesh', () => {
    expect(source).toContain('const DARK_CONTRAST');
    expect(source).toContain('--lyplus-text-secondary: color-mix(in srgb, var(--lyplus-lyrics-palette), transparent 28%)');
    expect(source).toContain('DARK_CONTRAST + LIGHT_THEME');
  });

  it('lets Indic marks paint outside SF Pro’s line box and keeps wrapped lines apart', () => {
    expect(source).toContain('const GLYPH_BLEED');
    expect(source).toContain('--am-lyrics-line-height: 1.28');
    expect(source).toContain('padding-block: 0.22em; margin-block: -0.22em;');
    expect(source).toContain('--am-lyrics-line-height: 1.28; --am-lyrics-line-spacing');
  });
});
