// @vitest-environment happy-dom
import { act } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it } from 'vitest';
import AccountSettingsPage from './AccountSettingsPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(window, 'dechordNative');
});

/** Issue #15: the row read "ready · not signed in", as if signing in were a step still to do. */
it('says in the Android app that no account is used, and offers nothing that would need one', async () => {
  Object.assign(window, { dechordNative: true });
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <AccountSettingsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  const text = host.textContent ?? '';
  expect(text).toContain('No account needed');
  expect(text).toContain('isn’t available in the Android app');
  expect(text).not.toMatch(/not signed in/i);
  expect(text).not.toContain('Premium');
});
