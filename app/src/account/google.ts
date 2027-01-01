/**
 * The listener's Google account in the Android app, for reading their YouTube
 * playlists, likes and subscriptions (docs/google-sign-in.md).
 *
 * The phone's side is GoogleAccountPlugin.java: it opens Google's own screen,
 * holds the access token and makes the requests. This page only ever has the
 * account's name and picture and the answers. Every state here comes from the
 * phone; nothing is assumed, and playback never waits for any of it.
 */
import { create } from 'zustand';
import { config } from '@/config';
import { queryClient } from '@/lib/queryClient';
import { withTimeout } from '@/lib/withTimeout';
import { nativeCall } from '@/shell/native';

const PLUGIN = 'GoogleAccount';

export interface GoogleAccount {
  email: string;
  name: string;
  picture: string;
}

/** What went wrong, in the phone's words (GoogleProblem.java). */
export type GoogleProblem =
  | 'CANCELED'
  | 'NOT_REGISTERED'
  | 'OFFLINE'
  | 'NO_PLAY_SERVICES'
  | 'SIGN_IN_NEEDED'
  | 'YOUTUBE_REFUSED'
  | 'FAILED';

export type GoogleStatus =
  /** Not the Android app: the browser and the desktop app have their own ways (useYtAuth). */
  | 'unsupported'
  | 'checking'
  | 'out'
  | 'signing-in'
  | 'in'
  /** Google wants the account confirmed again: consent was taken back, or the password changed. */
  | 'expired'
  /** An account is known, but Google couldn't be asked about it. */
  | 'unchecked';

interface GoogleState {
  status: GoogleStatus;
  account: GoogleAccount | null;
  problem: GoogleProblem | null;
}

export const useGoogle = create<GoogleState>()(() => ({ status: 'unsupported', account: null, problem: null }));

/** The account's lists, and playlists opened from them (youtube.ts). */
export const YOUTUBE_ACCOUNT_KEY = 'youtube-account';
const ACCOUNT_PLAYLIST = 'dechord:account:';

/** The page id of a playlist read as the signed-in account. */
export const accountPlaylistPage = (id: string) => `${ACCOUNT_PLAYLIST}${id}`;

/** YouTube's id of the account playlist [id] names, or null for any other list. */
export function accountPlaylistId(id: string): string | null {
  const bare = id.replace(/^VL/, '');
  return bare.startsWith(ACCOUNT_PLAYLIST) ? bare.slice(ACCOUNT_PLAYLIST.length) : null;
}

/** Drops everything read as an account: another one must never see it. */
function forgetLists() {
  queryClient.removeQueries({
    predicate: ({ queryKey: [area, kind, id] }) =>
      area === YOUTUBE_ACCOUNT_KEY ||
      (area === 'music' && kind === 'playlist' && typeof id === 'string' && accountPlaylistId(id) !== null),
  });
}

function problemOf(error: unknown): GoogleProblem {
  const code = (error as { code?: unknown } | null)?.code;
  const known: GoogleProblem[] = ['CANCELED', 'NOT_REGISTERED', 'OFFLINE', 'NO_PLAY_SERVICES', 'SIGN_IN_NEEDED', 'YOUTUBE_REFUSED'];
  return known.find((problem) => problem === code) ?? 'FAILED';
}

interface Answer {
  status: 'out' | 'in' | 'expired' | 'unchecked';
  account?: GoogleAccount;
  problem?: string;
}

function adopt({ status, account, problem }: Answer) {
  if (account?.email !== useGoogle.getState().account?.email) forgetLists();
  useGoogle.setState({ status, account: account ?? null, problem: problem ? problemOf({ code: problem }) : null });
}

/** Asks the phone who is signed in. Run when the app starts, and again by a Try Again button. */
export async function checkGoogle(): Promise<void> {
  if (!config.native || useGoogle.getState().status === 'signing-in') return;
  useGoogle.setState({ status: 'checking' });
  try {
    const answer = await nativeCall<Answer>(PLUGIN, 'current');
    // A sign-in begun meanwhile answers for itself.
    if (useGoogle.getState().status === 'checking') adopt(answer ?? { status: 'out' });
  } catch {
    if (useGoogle.getState().status === 'checking') adopt({ status: 'out' });
  }
}

/** Opens Google's screen. The state says how it ended. */
export async function signInToGoogle(): Promise<void> {
  const before = useGoogle.getState();
  if (!config.native || before.status === 'signing-in') return;
  useGoogle.setState({ status: 'signing-in', problem: null });
  try {
    const answer = await nativeCall<Answer>(PLUGIN, 'signIn');
    adopt(answer ?? { status: 'out' });
  } catch (error) {
    const problem = problemOf(error);
    // Backing out changes nothing: whoever was signed in still is.
    const back = before.status === 'checking' ? 'out' : before.status;
    useGoogle.setState({ status: back, account: before.account, problem: problem === 'CANCELED' ? null : problem });
  }
}

/** Forgets the account here and takes back the consent. False when Google couldn't be told about the second. */
export async function signOutOfGoogle(): Promise<boolean> {
  try {
    const answer = await nativeCall<{ revoked: boolean }>(PLUGIN, 'signOut');
    adopt({ status: 'out' });
    return answer?.revoked ?? false;
  } catch {
    // Still signed in as far as the phone knows: ask it rather than guess.
    await checkGoogle();
    return false;
  }
}

/** The package and certificate a Google Cloud OAuth client has to name for this build. */
export function appIdentity(): Promise<{ packageName: string; sha1: string } | null> {
  return nativeCall<{ packageName: string; sha1: string }>(PLUGIN, 'identity') ?? Promise.resolve(null);
}

/** One sentence for each problem, saying what would help. */
export const PROBLEM_TEXT: Record<GoogleProblem, string> = {
  CANCELED: 'Sign-in was closed before it finished.',
  NOT_REGISTERED: 'Google doesn’t recognize this build of Dechord. Its package name and SHA-1 certificate must be added as an Android OAuth client in Google Cloud before Google will sign it in.',
  OFFLINE: 'Couldn’t reach Google. Check the connection and try again.',
  NO_PLAY_SERVICES: 'Signing in needs Google Play services, which are missing, off or out of date on this phone.',
  SIGN_IN_NEEDED: 'Google wants you to sign in again.',
  YOUTUBE_REFUSED: 'Dechord wasn’t allowed to see your YouTube account. Sign in again and leave the YouTube box ticked.',
  FAILED: 'Google’s sign-in failed. Try again in a moment.',
};

export class GoogleError extends Error {
  constructor(
    readonly problem: GoogleProblem | 'QUOTA' | 'API_OFF' | 'NO_CHANNEL' | 'NOT_FOUND',
    message: string,
  ) {
    super(message);
    this.name = 'GoogleError';
  }
}

/** How long one Data API ask may take. The plugin bounds its own socket, but its silent authorization has no bound of its own: unbounded waits left the account playlist page loading forever. */
const DATA_API_TIMEOUT_MS = 30_000;
const DATA_API_TIMED_OUT = `the phone did not answer within ${DATA_API_TIMEOUT_MS / 1000}s`;

/** Reads one YouTube Data API resource as the account. */
export async function youtubeGet<T>(resource: string, params: Record<string, string>): Promise<T> {
  const url = `https://www.googleapis.com/youtube/v3/${resource}?${new URLSearchParams(params)}`;
  let answer: { status: number; body: string } | null;
  try {
    const pending = nativeCall<{ status: number; body: string }>(PLUGIN, 'get', { url });
    // A timed-out ask reads as OFFLINE (retryable, and honest about what to
    // do next); the phone's late answer, if it ever comes, lands nowhere.
    answer = pending === null ? null : await withTimeout(pending, DATA_API_TIMEOUT_MS, DATA_API_TIMED_OUT);
  } catch (error) {
    const problem = error instanceof Error && error.message === DATA_API_TIMED_OUT ? 'OFFLINE' : problemOf(error);
    if (problem === 'SIGN_IN_NEEDED' && useGoogle.getState().account) useGoogle.setState({ status: 'expired' });
    throw new GoogleError(problem, PROBLEM_TEXT[problem]);
  }
  if (!answer) throw new GoogleError('FAILED', 'Signing in works in the Android app only.');
  if (answer.status !== 200) throw refusal(answer.status, answer.body);
  if (useGoogle.getState().status === 'unchecked') useGoogle.setState({ status: 'in', problem: null });
  return JSON.parse(answer.body) as T;
}

/** The API's refusal as something a listener can act on. */
function refusal(status: number, body: string): GoogleError {
  let reason = '';
  try {
    const { error } = JSON.parse(body) as { error?: { errors?: { reason?: string }[] } };
    reason = error?.errors?.[0]?.reason ?? '';
  } catch {
    // Not JSON: a proxy or captive portal's page.
  }
  switch (reason) {
    case 'quotaExceeded':
    case 'dailyLimitExceeded':
    case 'rateLimitExceeded':
      return new GoogleError('QUOTA', 'Dechord has used up today’s allowance from YouTube. It starts again at midnight Pacific time.');
    case 'accessNotConfigured':
      return new GoogleError('API_OFF', 'The YouTube Data API isn’t turned on in Dechord’s Google Cloud project.');
    case 'channelNotFound':
    case 'youtubeSignupRequired':
      return new GoogleError('NO_CHANNEL', 'This Google account has no YouTube channel, so it has no playlists or likes to show.');
    case 'playlistNotFound':
      return new GoogleError('NOT_FOUND', 'That playlist is gone from YouTube, or this account can’t see it.');
    default:
      if (status === 401) {
        useGoogle.setState({ status: 'expired' });
        return new GoogleError('SIGN_IN_NEEDED', PROBLEM_TEXT.SIGN_IN_NEEDED);
      }
      return new GoogleError('FAILED', `YouTube refused the request (${status}${reason ? `, ${reason}` : ''}).`);
  }
}
