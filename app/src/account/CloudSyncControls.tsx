import { useEffect, useState } from 'react';
import { Cloud, CloudOff } from 'lucide-react';
import { settingsUi } from '@/pages/settingsStyles';
import { toast } from '@/state/toast';
import { useCloudAccount, signInToCloud, signOutOfCloud } from './firebase';
import {
  isCloudSyncEnabled,
  reconcileCloudLibrary,
  setCloudSyncEnabled,
  useCloudSync,
} from '@/data/music/cloud';
import { describeLastSynced } from './syncStatus';
import { firebaseAuth } from '@/firebase';

const pill = 'inline-flex h-9 items-center rounded-pill bg-quaternary px-4 type-body-emphasized text-primary active:bg-tertiary disabled:opacity-60';
const primaryPill = 'inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-pill bg-key px-4 type-[600_14px/18px] text-inverse active:brightness-95 disabled:opacity-60';

/** One Dechord account for the Windows EXE and the Android APK. */
export function CloudSyncControls() {
  const { status, account, error } = useCloudAccount();
  const syncError = useCloudSync((s) => s.error);
  const syncStatus = useCloudSync((s) => s.status);
  const lastSyncedAt = useCloudSync((s) => s.lastSyncedAt);
  const [syncOn, setSyncOn] = useState(isCloudSyncEnabled());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSyncOn(isCloudSyncEnabled());
  }, [account?.uid]);

  function syncNow(message: string) {
    const user = firebaseAuth.currentUser;
    if (!user) return;
    setBusy(true);
    void reconcileCloudLibrary(user)
      .catch(() => toast(message))
      .finally(() => setBusy(false));
  }

  function toggleSync() {
    const next = !syncOn;
    setCloudSyncEnabled(next);
    setSyncOn(next);
    toast(next ? 'Dechord account sync is on' : 'Sync paused. This device’s library stays here.');
    if (next) syncNow('Couldn’t sync just now. It will try again when you’re online.');
  }

  function retrySync() {
    syncNow('Couldn’t sync just now. It will try again when you’re online.');
  }

  return (
    <section>
      <div className={`${settingsUi.group} p-4`}>
        <div className="flex items-center gap-3">
          {account?.picture ? (
            <img className="flex-none rounded-full object-cover" src={account.picture} alt="" width={40} height={40} referrerPolicy="no-referrer" />
          ) : (
            <span className="inline-grid flex-none place-items-center rounded-full bg-quaternary text-primary" style={{ width: 40, height: 40 }} aria-hidden="true">
              {syncOn ? <Cloud size={20} /> : <CloudOff size={20} />}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate type-title-3">Dechord Account</p>
            <p className="truncate type-callout text-secondary" role="status">
              {status === 'signing-in'
                ? 'Waiting for Google…'
                : account
                  ? account.email
                  : 'One account for Windows and Android'}
            </p>
          </div>
          {account && (
            <button
              className={pill}
              disabled={status === 'signing-in'}
              onClick={() => void signOutOfCloud().then(() => toast('Signed out of Dechord Account'))}
            >
              Sign Out
            </button>
          )}
        </div>

        <div className="mt-3 flex flex-col gap-3 empty:hidden">
          {error && <p role="alert" className="type-callout text-secondary">{error}</p>}
          {syncError && (
            <div className="flex items-center gap-2">
              <p role="alert" className="min-w-0 flex-1 type-callout text-secondary">{syncError}</p>
              <button className={pill} onClick={retrySync} disabled={busy || syncStatus === 'syncing'}>
                Retry
              </button>
            </div>
          )}
          {!account && status !== 'signing-in' && (
            <button className={primaryPill} onClick={() => void signInToCloud()}>
              <Cloud size={18} />
              <span>Continue with Dechord Account</span>
            </button>
          )}
          {account && (
            <button className={pill} onClick={toggleSync} disabled={busy} aria-pressed={syncOn}>
              {syncOn ? 'Sync On — Pause' : 'Sync New Changes'}
            </button>
          )}
          {account && syncOn && (
            <p className="type-callout text-secondary" role="status">
              {syncStatus === 'syncing' ? 'Syncing…' : describeLastSynced(lastSyncedAt)}
            </p>
          )}
        </div>
      </div>
      <p className={settingsUi.footer}>
        {syncOn
          ? 'Likes, dislikes, playlists (including their song order), saved lists and history made after you turned sync on appear on your Windows and Android devices.'
          : 'Turn sync on to carry likes, dislikes, playlists (including their song order), saved lists and history between your Windows and Android devices.'}
        Your older library, downloaded songs, local files and caches stay on the device where they were made.
      </p>
    </section>
  );
}
