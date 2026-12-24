// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LyricsCreditLine } from '@/shell/LyricsPanel';
import { readCredit, unisonCredit, writeCredit } from './credit';
import { parseSavedLyrics } from './parse';
import { betterLyrics, unison, type LyricsQuery } from './providers';
import { sharedResult } from './repository';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TTML =
  '<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p begin="1.000" end="2.000"><span begin="1.000" end="1.400">two</span> <span begin="1.400" end="2.000">words</span></p></div></body></tt>';
const query: LyricsQuery = { videoId: 'Ugr4KKK_SqY', title: 'Explorer', artist: 'Justice', durationMs: 239_000, album: null, isrc: null };
const answer = (body: unknown) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body)));

afterEach(() => vi.restoreAllMocks());

describe('the credit a provider asks for', () => {
  // The fields and links https://unison.boidu.dev/docs asks for, 2026-12-23.
  const expected = {
    from: { name: 'Unison', url: 'https://unison.betterlyrics.org/song/Ugr4KKK_SqY' },
    by: { name: 'boidu', url: 'https://unison.betterlyrics.org/curator/a80e8e35' },
  };

  it('names Unison and who submitted the lyrics, both linked', async () => {
    answer({ success: true, data: { videoId: 'Ugr4KKK_SqY', format: 'ttml', syncType: 'richsync', lyrics: TTML, submitter: { keyId: 'a80e8e35', displayName: 'boidu' } } });
    const found = await unison(query);
    expect(found?.credit).toEqual(expected);

    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(<LyricsCreditLine credit={found!.credit!} full={false} />));
    expect(host.textContent).toBe('Lyrics from Unison · submitted by boidu');
    expect([...host.querySelectorAll('a')].map((a) => a.href)).toEqual([expected.from.url, expected.by.url]);
    act(() => root.unmount());
  });

  it('still names Unison when the submitter is missing', async () => {
    answer({ success: true, data: { format: 'plain', syncType: 'plain', lyrics: 'a line' } });
    expect((await unison(query))?.credit).toEqual({ from: { name: 'Unison', url: 'https://unison.betterlyrics.org/' } });
  });

  it('links Better Lyrics', async () => {
    answer({ ttml: TTML });
    expect((await betterLyrics(query))?.credit?.from.url).toBe('https://better-lyrics.boidu.dev/');
  });

  it('stays with lyrics looked up by a connected phone', () => {
    expect(sharedResult('unison', 'Unison', []).credit?.from.name).toBe('Unison');
    expect(sharedResult('lrclib', 'LRCLIB', []).credit).toBeUndefined();
  });

  it('stays with lyrics saved beside a download, in both forms', () => {
    const credit = unisonCredit('Ugr4KKK_SqY', { keyId: 'a80e8e35', displayName: 'a--b ] 楽音' });
    const ttml = parseSavedLyrics('ttml', writeCredit('ttml', TTML, credit));
    expect(ttml?.credit).toEqual(credit);
    expect(ttml?.ttml).toBe(TTML);
    const doc = new DOMParser().parseFromString(writeCredit('ttml', TTML, credit), 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();

    const lrc = parseSavedLyrics('lrc', writeCredit('lrc', '[00:01.00] a line\n[00:02.00] another', credit));
    expect(lrc?.credit).toEqual(credit);
    expect(lrc?.lines.map((l) => l.text).filter(Boolean)).toEqual(['a line', 'another']);
  });

  it('leaves other files alone, and doesn’t link anywhere but the web', () => {
    expect(writeCredit('lrc', '[00:01.00] a line', undefined)).toBe('[00:01.00] a line');
    expect(readCredit('[00:01.00] a line')).toEqual({ content: '[00:01.00] a line' });
    const forged = writeCredit('lrc', 'x', { from: { name: 'x', url: 'javascript:alert(1)' } });
    expect(readCredit(forged)).toEqual({ content: 'x' });
  });
});
