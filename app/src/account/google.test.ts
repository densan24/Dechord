// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { queryClient } from '@/lib/queryClient';
import { accountPlaylistPage, checkGoogle, GoogleError, signInToGoogle, signOutOfGoogle, useGoogle, youtubeGet } from './google';
import { ADA, installPhone, removePhone } from './testPhone';

const state = () => useGoogle.getState();

beforeEach(() => {
  useGoogle.setState({ status: 'unsupported', account: null, problem: null });
  queryClient.clear();
});
afterEach(removePhone);

it('stays out of the way where there is no phone', async () => {
  await checkGoogle();
  await signInToGoogle();
  expect(state().status).toBe('unsupported');
});

it('takes who is signed in from the phone, also after a restart', async () => {
  installPhone({ current: { status: 'in', account: ADA } });
  await checkGoogle();
  expect(state()).toEqual({ status: 'in', account: ADA, problem: null });
});

it('never claims a sign-in the phone did not confirm', async () => {
  installPhone({});
  await checkGoogle();
  expect(state()).toMatchObject({ status: 'out', account: null });
  await signInToGoogle();
  expect(state()).toEqual({ status: 'out', account: null, problem: 'FAILED' });
});

it('signs in, out and in again', async () => {
  const calls = installPhone({ current: { status: 'out' }, signIn: { status: 'in', account: ADA }, signOut: { revoked: true } });
  await checkGoogle();
  for (let i = 0; i < 2; i++) {
    await signInToGoogle();
    expect(state()).toEqual({ status: 'in', account: ADA, problem: null });
    expect(await signOutOfGoogle()).toBe(true);
    expect(state()).toEqual({ status: 'out', account: null, problem: null });
  }
  expect(calls.map((call) => call.method)).toEqual(['current', 'signIn', 'signOut', 'signIn', 'signOut']);
});

it('opens one screen however often the button is pressed', async () => {
  let finish = (_: object) => {};
  const calls = installPhone({ signIn: () => new Promise<object>((resolve) => (finish = resolve)) });
  const first = signInToGoogle();
  await signInToGoogle();
  await checkGoogle();
  expect(state().status).toBe('signing-in');
  finish({ status: 'in', account: ADA });
  await first;
  expect(calls).toHaveLength(1);
  expect(state().status).toBe('in');
});

it.each([
  ['CANCELED', null],
  ['NOT_REGISTERED', 'NOT_REGISTERED'],
  ['YOUTUBE_REFUSED', 'YOUTUBE_REFUSED'],
  ['OFFLINE', 'OFFLINE'],
  ['something new', 'FAILED'],
])('is signed out after %s, and says %s', async (reject, problem) => {
  installPhone({ current: { status: 'out' }, signIn: { reject } });
  await checkGoogle();
  await signInToGoogle();
  expect(state()).toEqual({ status: 'out', account: null, problem });
});

it('keeps the account when changing it is given up', async () => {
  useGoogle.setState({ status: 'in', account: ADA, problem: null });
  installPhone({ signIn: { reject: 'CANCELED' } });
  await signInToGoogle();
  expect(state()).toEqual({ status: 'in', account: ADA, problem: null });
});

it('keeps the account through a lost connection, and asks for a sign-in when consent is gone', async () => {
  installPhone({ current: { status: 'unchecked', account: ADA, problem: 'OFFLINE' } });
  await checkGoogle();
  expect(state()).toEqual({ status: 'unchecked', account: ADA, problem: 'OFFLINE' });
  installPhone({ get: { reject: 'SIGN_IN_NEEDED' } });
  await expect(youtubeGet('playlists', {})).rejects.toThrow('sign in again');
  expect(state()).toMatchObject({ status: 'expired', account: ADA });
});

it('forgets everything read as an account when it leaves or changes', async () => {
  const own = ['music', 'playlist', 'dechord:playlist:dechord-1'];
  const fill = () => {
    queryClient.setQueryData(['youtube-account', 'playlists', ADA.email], 'private');
    queryClient.setQueryData(['music', 'playlist', accountPlaylistPage('PLprivate')], 'private');
    queryClient.setQueryData(own, 'on this phone');
  };
  const left = () => queryClient.getQueryCache().getAll().map((query) => query.queryKey);

  installPhone({ signIn: { status: 'in', account: { ...ADA, email: 'other@example.com' } }, signOut: { revoked: false } });
  useGoogle.setState({ status: 'in', account: ADA, problem: null });
  fill();
  await signInToGoogle();
  expect(left()).toEqual([own]);
  fill();
  expect(await signOutOfGoogle()).toBe(false);
  expect(state().account).toBeNull();
  expect(left()).toEqual([own]);
});

it.each([
  [403, 'quotaExceeded', 'QUOTA'],
  [403, 'accessNotConfigured', 'API_OFF'],
  [404, 'channelNotFound', 'NO_CHANNEL'],
  [404, 'playlistNotFound', 'NOT_FOUND'],
  [500, 'backendError', 'FAILED'],
  [401, 'authError', 'SIGN_IN_NEEDED'],
])('names a %i %s as %s', async (status, reason, problem) => {
  installPhone({}, () => ({ status, body: { error: { errors: [{ reason }] } } }));
  const error = await youtubeGet('playlists', { mine: 'true' }).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(GoogleError);
  expect((error as GoogleError).problem).toBe(problem);
});
