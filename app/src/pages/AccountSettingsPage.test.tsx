// @vitest-environment happy-dom
import { act, type ComponentType } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkGoogle, useGoogle } from '@/account/google';
import { ADA, installPhone, removePhone } from '@/account/testPhone';
import { queryClient } from '@/lib/queryClient';
import { AccountButton } from '@/shell/AccountButton';
import AccountSettingsPage from './AccountSettingsPage';
import YouTubeLibraryPage from './YouTubeLibraryPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  queryClient.clear();
  useGoogle.setState({ status: 'unsupported', account: null, problem: null });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  removePhone();
});

async function show(Page: ComponentType) {
  await act(async () => {
    await checkGoogle();
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <Page />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

const text = () => document.body.textContent ?? '';
async function press(label: string) {
  const buttons = [...document.body.querySelectorAll('button')].filter((button) => button.textContent?.trim() === label);
  expect(buttons.length, `a button "${label}"`).toBeGreaterThan(0);
  await act(async () => buttons.at(-1)!.click());
}

/** Issue #15: "ready · not signed in", with no way to sign in. */
it('signs in and out from Account settings in the Android app', async () => {
  installPhone({ current: { status: 'out' }, signIn: { status: 'in', account: ADA }, signOut: { revoked: true } });
  await show(AccountSettingsPage);
  expect(text()).toContain('Not signed in');
  expect(text()).toContain('Signing in is optional');
  // Neither is something the account gives this app.
  expect(text()).not.toContain('YouTube Premium Audio');

  await press('Continue with Google');
  expect(text()).toContain('ada@example.com');
  expect(text()).not.toContain('Not signed in');
  expect(host.querySelector('a[href="/library/youtube"]')).not.toBeNull();

  await press('Sign Out');
  expect(text()).toContain('on this phone stay');
  await press('Sign Out');
  expect(text()).toContain('Not signed in');
});

it('says what to register when Google does not know the build', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  installPhone({
    current: { status: 'out' },
    signIn: { reject: 'NOT_REGISTERED' },
    identity: { packageName: 'in.dechord.app', sha1: 'AA:BB' },
  });
  await show(AccountSettingsPage);
  await press('Continue with Google');
  await vi.waitFor(() => expect(text()).toContain('AA:BB'));
  expect(text()).toContain('in.dechord.app');
  expect(text()).toContain('Not signed in');
  expect(text()).toContain('Android OAuth client');
  expect(host.querySelector('a[href="https://console.cloud.google.com/apis/credentials"]')).not.toBeNull();
  expect([...document.body.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Copy')).toBe(true);
  await press('Copy');
  expect(writeText).toHaveBeenCalledWith('AA:BB');
  Reflect.deleteProperty(navigator, 'clipboard');
});

it('offers the sign-in on the Library tab, and the account once there is one', async () => {
  installPhone({ current: { status: 'out' }, signIn: { status: 'in', account: ADA } });
  await show(AccountButton);
  await press('Continue with Google');
  expect(host.querySelector('a[href="/settings/account"]')?.textContent).toContain('Ada');
});

it('shows the account’s playlists and subscriptions, and why one of them is missing', async () => {
  installPhone({ current: { status: 'in', account: ADA } }, (url) => {
    if (url.pathname.endsWith('/subscriptions')) return { status: 403, body: { error: { errors: [{ reason: 'quotaExceeded' }] } } };
    if (url.pathname.endsWith('/channels')) return { items: [{ id: 'UC', contentDetails: { relatedPlaylists: { likes: 'LL' } } }] };
    return { items: [{ id: 'PL1', snippet: { title: 'Nyimbo zanga' }, contentDetails: { itemCount: 3 } }] };
  });
  await show(YouTubeLibraryPage);
  await vi.waitFor(() => expect(text()).toContain('Nyimbo zanga'));
  expect(text()).toContain('Liked Videos');
  await vi.waitFor(() => expect(text()).toContain('today’s allowance'));
});

it('asks for the sign-in again when consent is gone', async () => {
  installPhone({ current: { status: 'expired', account: ADA, problem: 'SIGN_IN_NEEDED' } });
  await show(YouTubeLibraryPage);
  expect(text()).toContain('Sign in again');
  expect(text()).toContain('Continue with Google');
});
