/**
 * Dechord's own InnerTube client, for the ordinary YouTube web client.
 *
 * Why this file exists at all (docs/MISTAKES.md, "the YTM client"):
 *
 * YouTube Music's web frontend (music.youtube.com, the `WEB_REMIX` and
 * `YTMUSIC` clients) is only served in the countries YouTube Music is sold in.
 * In Malawi — and anywhere else outside that list — the music host answers
 * "Request contains an invalid argument" or redirects to the region gate, so
 * every fork that keeps the YouTube Music client keeps failing there no matter
 * how good its patches are.
 *
 * The ordinary YouTube client (`WEB`, on www.youtube.com) is served everywhere
 * YouTube itself is available, and it carries the very same audio streams. So
 * Dechord talks only to www.youtube.com, and treats a song as what it is on
 * YouTube: a video with audio.
 *
 * This module is deliberately dependency-free (no youtubei.js, no parser
 * classes): it speaks JSON and reads it defensively. YouTube renames and
 * reshapes its renderers constantly (see docs/MISTAKES.md §"parser rot"), and a
 * client that hard-depends on generated parser classes breaks on the day
 * YouTube ships a new shelf. Everything here degrades: an unknown renderer is
 * skipped, not fatal.
 */

/** Where every request goes. There is no music host in Dechord. */
export const YT_ORIGIN = 'https://www.youtube.com';

/** The pinned fallback; refreshed from YouTube's own bootstrap when possible. */
const FALLBACK_CLIENT_VERSION = '2.20261217.00.00';

export interface YtSession {
  /** e.g. 2.20261217.00.00 — YouTube refuses a stale one on some endpoints. */
  clientVersion: string;
  /** Keeps a visitor's answers stable between calls; YouTube hands it out. */
  visitorData: string | null;
  /** Content language. */
  hl: string;
  /** Content region. `null` = let YouTube use the request's own region. */
  gl: string | null;
}

const SESSION_KEY = 'dechord:yt:session';
const SESSION_TTL_MS = 6 * 60 * 60_000;

interface StoredSession extends YtSession {
  at: number;
}

let session: YtSession | null = null;
let sessionPromise: Promise<YtSession> | null = null;

function readStored(): YtSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredSession;
    if (!stored?.clientVersion || Date.now() - stored.at > SESSION_TTL_MS) return null;
    return { clientVersion: stored.clientVersion, visitorData: stored.visitorData ?? null, hl: stored.hl ?? 'en', gl: stored.gl ?? null };
  } catch {
    return null;
  }
}

function writeStored(value: YtSession) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ ...value, at: Date.now() } satisfies StoredSession));
  } catch {
    // Private mode: the session just isn't cached.
  }
}

/**
 * Reads YouTube's own bootstrap (`/sw.js_data`, the call its web player makes
 * first). It answers with the client version currently being served and a
 * visitor id, which is nicer than hard-coding a version that rots.
 *
 * The payload is `)]}'` followed by JSON of loosely-specified shape, so the two
 * values are found by pattern rather than by index: the version matches
 * `2.YYYYMMDD.NN.NN`, the visitor id starts with the `Cg` prefix of a protobuf
 * visitor cookie. If either is missing the pinned version stands.
 */
async function readBootstrap(fetchImpl: typeof fetch): Promise<Partial<YtSession>> {
  try {
    const response = await fetchImpl(`${YT_ORIGIN}/sw.js_data`, { credentials: 'omit' });
    if (!response.ok) return {};
    const text = (await response.text()).replace(/^\)\]\}'/, '');
    let version: string | undefined;
    let visitorData: string | undefined;
    let gl: string | undefined;
    const walk = (node: unknown) => {
      if (typeof node === 'string') {
        if (!version && /^2\.\d{8}\.\d{2}\.\d{2}$/.test(node)) version = node;
        else if (!visitorData && /^Cg[A-Za-z0-9_\-%=]{10,}$/.test(node)) visitorData = node;
        else if (!gl && /^[A-Z]{2}$/.test(node)) gl = node;
        return;
      }
      if (Array.isArray(node)) for (const item of node) walk(item);
    };
    walk(JSON.parse(text));
    return {
      ...(version && { clientVersion: version }),
      ...(visitorData && { visitorData }),
      // Only used to know what YouTube thinks the region is; never sent back.
      ...(gl && { gl }),
    };
  } catch {
    return {};
  }
}

/** The session every request uses, created once per page load. */
export async function ytSession(fetchImpl: typeof fetch = fetch): Promise<YtSession> {
  if (session) return session;
  sessionPromise ??= (async () => {
    const stored = readStored();
    if (stored) {
      session = stored;
      return stored;
    }
    const boot = await readBootstrap(fetchImpl);
    const settings = regionSetting();
    session = {
      clientVersion: boot.clientVersion ?? FALLBACK_CLIENT_VERSION,
      visitorData: boot.visitorData ?? null,
      hl: languageSetting(),
      gl: settings,
    };
    writeStored(session);
    return session;
  })();
  return sessionPromise;
}

/** Re-reads the session (Settings → Region after a change). */
export function resetYtSession() {
  session = null;
  sessionPromise = null;
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing to clear.
  }
}

/**
 * The region sent with each request. Empty means "don't send one": YouTube then
 * answers for whatever region the connection is in, which is what a listener in
 * Malawi wants. A listener who travels (or who wants another country's charts)
 * can pin one in Settings → Content.
 */
function regionSetting(): string | null {
  try {
    const value = localStorage.getItem('dechord:yt:gl');
    if (value === null) return null;
    const trimmed = value.trim().toUpperCase();
    return /^[A-Z]{2}$/.test(trimmed) ? trimmed : null;
  } catch {
    return null;
  }
}

function languageSetting(): string {
  try {
    const value = localStorage.getItem('dechord:yt:hl');
    if (value && /^[a-z]{2}(-[A-Z]{2})?$/.test(value)) return value;
  } catch {
    // Fall through.
  }
  return (typeof navigator !== 'undefined' && navigator.language?.split('-')[0]) || 'en';
}

export function setRegion(gl: string) {
  try {
    if (gl.trim()) localStorage.setItem('dechord:yt:gl', gl.trim().toUpperCase());
    else localStorage.removeItem('dechord:yt:gl');
  } catch {
    // Not persisted; the change still applies for this run.
  }
  resetYtSession();
}

export function setLanguage(hl: string) {
  try {
    localStorage.setItem('dechord:yt:hl', hl);
  } catch {
    // Not persisted.
  }
  resetYtSession();
}

/** A request that failed in a way the UI should explain, not retry blindly. */
export class YtError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.name = 'YtError';
    this.status = status;
  }
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** Overrides the session's `gl` for this call (a chart pinned to a country). */
  gl?: string;
}

/**
 * InnerTube answers CORS preflights with 400 (docs/youtube-playback.md), so
 * every call has to be a "simple" request: a `text/plain` body and no custom
 * headers. The extension's declarativeNetRequest rules supply the YouTube
 * Origin/Referer in a browser; the desktop and Android shells do the same
 * natively. YouTube parses the JSON body whatever the declared type.
 */
export async function ytRequest<T = Raw>(
  path: string,
  body: Record<string, unknown> = {},
  options: RequestOptions = {},
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const active = await ytSession(fetchImpl);
  const client: Record<string, unknown> = {
    clientName: 'WEB',
    clientVersion: active.clientVersion,
    hl: active.hl,
    ...(active.visitorData && { visitorData: active.visitorData }),
  };
  const gl = options.gl ?? active.gl;
  if (gl) client.gl = gl;

  const response = await fetchImpl(`${YT_ORIGIN}/youtubei/v1/${path}?prettyPrint=false`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify({ context: { client }, ...body }),
    credentials: 'omit',
    signal: options.signal,
  }).catch((error: unknown) => {
    throw new YtError(`Can't reach YouTube (${String(error)}). Check the connection, or the extension.`);
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new YtError(reasonForStatus(response.status, detail), response.status);
  }
  const data = (await response.json()) as T & { responseContext?: { visitorData?: string } };
  // YouTube may hand back a fresh visitor id; keeping it keeps answers stable.
  const handed = data?.responseContext?.visitorData;
  if (handed && handed !== active.visitorData) {
    session = { ...active, visitorData: handed };
    writeStored(session);
  }
  return data;
}

/**
 * The failures that are worth a sentence in the UI. A 400 from a browse call
 * means YouTube didn't like the id (deleted playlist, wrong kind of id) — the
 * old client blamed the country for it, which was wrong and confusing.
 */
function reasonForStatus(status: number, detail: string): string {
  // YouTube's errors are JSON; read the sentence out of them rather than
  // pasting a body into the UI.
  let message = '';
  try {
    const parsed = JSON.parse(detail) as { error?: { message?: string } };
    message = parsed.error?.message ?? '';
  } catch {
    message = detail.slice(0, 120);
  }
  const suffix = message ? ` (${message})` : '';
  if (status === 400) return `YouTube didn't recognise that request${suffix}`;
  if (status === 401 || status === 403) return 'YouTube refused the request (403). A VPN or ad-blocker can cause this.';
  if (status === 404) return 'Not found on YouTube';
  if (status === 429) return 'YouTube is rate-limiting this connection. Wait a minute.';
  if (status >= 500) return `YouTube is having a problem (HTTP ${status})`;
  return `YouTube answered HTTP ${status}`;
}

// ---- Reading YouTube's JSON --------------------------------------------------

/** Any JSON object, read without trusting a schema. */
export type Raw = Record<string, unknown>;

export function asRecord(value: unknown): Raw | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : null;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Every value stored under [key], anywhere in [root], in document order. */
export function findAll(root: unknown, key: string, out: Raw[] = []): Raw[] {
  if (Array.isArray(root)) {
    for (const item of root) findAll(item, key, out);
    return out;
  }
  const record = asRecord(root);
  if (!record) return out;
  for (const [name, value] of Object.entries(record)) {
    if (name === key) {
      if (Array.isArray(value)) out.push(...value.map(asRecord).filter((v): v is Raw => v !== null));
      else {
        const single = asRecord(value);
        if (single) out.push(single);
      }
    } else findAll(value, key, out);
  }
  return out;
}

/** The first value stored under [key], or null. */
export function findOne(root: unknown, key: string): Raw | null {
  if (Array.isArray(root)) {
    for (const item of root) {
      const found = findOne(item, key);
      if (found) return found;
    }
    return null;
  }
  const record = asRecord(root);
  if (!record) return null;
  for (const [name, value] of Object.entries(record)) {
    if (name === key) {
      if (Array.isArray(value)) {
        const first = asRecord(value[0]);
        if (first) return first;
      } else {
        const single = asRecord(value);
        if (single) return single;
      }
    }
  }
  for (const value of Object.values(record)) {
    const found = findOne(value, key);
    if (found) return found;
  }
  return null;
}

/**
 * The text of any YouTube text node: `simpleText`, `runs`, `content` (the newer
 * "view model" shape) or a bare string. This one function is why Dechord keeps
 * working when YouTube swaps a renderer for a view model.
 */
export function text(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  const record = asRecord(value);
  if (!record) return '';
  if (typeof record.simpleText === 'string') return record.simpleText;
  if (typeof record.content === 'string') return record.content;
  const runs = asArray(record.runs);
  if (runs.length) {
    return runs
      .map((run) => text(asRecord(run)?.text ?? ''))
      .join('')
      .trim();
  }
  return '';
}

/** "1:03:56" / "3:48" / "Live" → seconds, or null. */
export function secondsOf(value: unknown): number | null {
  const raw = text(value);
  const match = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const [, hours, minutes, seconds] = match;
  return (hours ? Number(hours) * 3600 : 0) + Number(minutes) * 60 + Number(seconds);
}

/** The largest image URL in any of YouTube's thumbnail shapes. */
export function bestThumbnail(value: unknown): string | null {
  const candidates: { url: string; width: number }[] = [];
  const collect = (node: unknown) => {
    const record = asRecord(node);
    if (!record) {
      if (Array.isArray(node)) for (const item of node) collect(item);
      return;
    }
    const sources = asArray(record.sources).length ? asArray(record.sources) : asArray(record.thumbnails);
    for (const source of sources) {
      const entry = asRecord(source);
      const url = typeof entry?.url === 'string' ? entry.url : null;
      if (!url) continue;
      const width = typeof entry?.width === 'number' ? entry.width : 0;
      candidates.push({ url: url.startsWith('//') ? `https:${url}` : url, width });
    }
    for (const [name, child] of Object.entries(record)) {
      if (name === 'sources' || name === 'thumbnails') continue;
      collect(child);
    }
  };
  collect(value);
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.width - a.width);
  return candidates[0]?.url ?? null;
}

/** A channel reference from a byline (`ownerText`, `longBylineText`, …). */
export function channelRef(value: unknown): { name: string; id: string | null } | null {
  const record = asRecord(value);
  if (!record) return null;
  const runs = asArray(record.runs);
  const first = asRecord(runs[0]);
  const name = text(record).trim();
  if (!name) return null;
  const endpoint = asRecord(first?.navigationEndpoint) ?? asRecord(record.navigationEndpoint);
  const browse = asRecord(asRecord(endpoint?.browseEndpoint));
  const id = typeof browse?.browseId === 'string' ? browse.browseId : null;
  return { name, id: id?.startsWith('UC') ? id : null };
}

/**
 * The continuation token of a page, wherever this build of YouTube put it.
 * `nextContinuationData` is the old shape, `continuationCommand` the new one.
 */
export function continuationOf(root: unknown): string | null {
  const command = findOne(root, 'continuationCommand');
  const token = typeof command?.token === 'string' ? command.token : null;
  if (token) return token;
  const legacy = findOne(root, 'nextContinuationData');
  return typeof legacy?.continuation === 'string' ? legacy.continuation : null;
}
