/**
 * Who to thank for the lyrics on screen, where the provider asks for it.
 *
 * Unison requires it of every app that shows its lyrics
 * (https://unison.boidu.dev/docs, "Attribution"): the song's page and the
 * person who submitted it, by name, both linked, and not only on a settings
 * page. Better Lyrics asks for a link.
 */
export interface LyricsCredit {
  from: { name: string; url: string };
  by?: { name: string; url: string };
}

const UNISON = 'https://unison.betterlyrics.org';

export const BETTER_LYRICS_CREDIT: LyricsCredit = { from: { name: 'Better Lyrics', url: 'https://better-lyrics.boidu.dev/' } };

export function unisonCredit(videoId?: string | null, submitter?: { keyId?: string | null; displayName?: string | null } | null): LyricsCredit {
  const name = submitter?.displayName?.trim().slice(0, 60);
  return {
    from: { name: 'Unison', url: videoId ? `${UNISON}/song/${encodeURIComponent(videoId)}` : `${UNISON}/` },
    ...(name && submitter?.keyId && { by: { name, url: `${UNISON}/curator/${encodeURIComponent(submitter.keyId)}` } }),
  };
}

/** The credit for lyrics another device looked up, which says the provider but not who submitted them. */
export function creditOfSource(source: string): LyricsCredit | undefined {
  if (source === 'unison') return unisonCredit();
  return source === 'better-lyrics' || source === 'better-lyrics-portato' ? BETTER_LYRICS_CREDIT : undefined;
}

// ---- Beside a download ------------------------------------------------------------------

const MARK = /\n?(?:<!-- credit:(\S+) -->|\[credit:([^\]\s]+)\])\s*$/;

/** A lyrics file that still says whom it is from: a comment at its end, in the file's own form. */
export function writeCredit(ext: 'ttml' | 'lrc', content: string, credit: LyricsCredit | undefined): string {
  if (!credit) return content;
  // "--" may not stand in an XML comment.
  const packed = encodeURIComponent(JSON.stringify(credit)).replaceAll('-', '%2D');
  return `${content.trimEnd()}\n${ext === 'ttml' ? `<!-- credit:${packed} -->` : `[credit:${packed}]`}\n`;
}

const isLink = (value: unknown): value is { name: string; url: string } => {
  const { name, url } = (value ?? {}) as { name?: unknown; url?: unknown };
  return typeof name === 'string' && typeof url === 'string' && url.startsWith('https://');
};

export function readCredit(content: string): { content: string; credit?: LyricsCredit } {
  const found = MARK.exec(content);
  if (!found) return { content };
  const rest = content.slice(0, found.index);
  try {
    const { from, by } = JSON.parse(decodeURIComponent(found[1] ?? found[2]!)) as Partial<LyricsCredit>;
    return isLink(from) ? { content: rest, credit: { from, ...(isLink(by) && { by }) } } : { content: rest };
  } catch {
    return { content: rest };
  }
}
