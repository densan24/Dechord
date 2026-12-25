import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { queryClient } from '@/lib/queryClient';
import { checkGoogle } from '@/account/google';
import { routes } from '@/routes';
import { installNativeShell } from '@/shell/native';
import '@/styles/global.css';

const router = createBrowserRouter(routes);

/**
 * On a phone the request stack is patched before anything fetches (see
 * shell/native.ts). Everywhere else this resolves immediately.
 */
void installNativeShell().then(() => {
  void checkGoogle();
  // Firebase is only needed when an account is present; keep it out of the first paint.
  void import('@/account/cloudSyncSession').then(({ startCloudSyncSession }) => startCloudSyncSession());
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
});
