// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { LyricsSettings } from './LyricsSettings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('LyricsSettings', () => {
  it('lists YouTube Music as unavailable, switched off and locked, beside the working providers', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(<LyricsSettings onClose={() => {}} />));
    const input = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="Use ${label}"]`)!;
    expect(input('YouTube Music').disabled).toBe(true);
    expect(input('YouTube Music').checked).toBe(false);
    expect(document.body.textContent).toContain('Unavailable: Dechord doesn’t use YouTube Music');
    expect(input('LRCLIB').disabled).toBe(false);
    expect(input('LRCLIB').checked).toBe(true);
    act(() => root.unmount());
    host.remove();
  });
});
