/** Keeps the signed-in Dechord account connected to Firestore library sync. */
import { firebaseAuth } from '@/firebase';
import { watchCloudLibrary } from '@/data/music/cloud';
import { initCloudAccount, useCloudAccount } from './firebase';

export function startCloudSyncSession(): () => void {
  const unsubAuth = initCloudAccount();
  let unsubLibrary: (() => void) | null = null;
  const stopLibrary = () => {
    unsubLibrary?.();
    unsubLibrary = null;
  };
  const unsubStore = useCloudAccount.subscribe(({ account }) => {
    const uid = account?.uid ?? null;
    if (uid && firebaseAuth.currentUser?.uid === uid) {
      if (!unsubLibrary) unsubLibrary = watchCloudLibrary(firebaseAuth.currentUser);
    } else {
      stopLibrary();
    }
  });
  return () => {
    unsubStore();
    stopLibrary();
    unsubAuth();
  };
}
