/** Keeps the signed-in Dechord account connected to Firestore library sync. */
import { firebaseAuth } from '@/firebase';
import { linkCloudAccount, noteCloudSignedOut, watchCloudLibrary } from '@/data/music/cloud';
import { initCloudAccount, useCloudAccount } from './firebase';

export function startCloudSyncSession(): () => void {
  const unsubAuth = initCloudAccount();
  let unsubLibrary: (() => void) | null = null;
  let linkedUid: string | null = null;
  const stopLibrary = () => {
    unsubLibrary?.();
    unsubLibrary = null;
  };
  const unsubStore = useCloudAccount.subscribe(({ account }) => {
    const uid = account?.uid ?? null;
    if (uid && firebaseAuth.currentUser?.uid === uid) {
      // A different account: re-base before its watcher can push anything.
      if (linkedUid !== uid) {
        stopLibrary();
        linkCloudAccount(uid);
        linkedUid = uid;
      }
      if (!unsubLibrary) unsubLibrary = watchCloudLibrary(firebaseAuth.currentUser);
    } else {
      stopLibrary();
      if (linkedUid !== null && !uid) noteCloudSignedOut();
      linkedUid = null;
    }
  });
  return () => {
    unsubStore();
    stopLibrary();
    unsubAuth();
  };
}
