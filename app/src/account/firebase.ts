/**
 * The Dechord account: one Google identity for the Windows EXE and the Android APK.
 *
 * Desktop / browser use Firebase Web Auth. Android signs in with Google Play
 * services natively and hands the ID token to this page, which exchanges it for
 * a Firebase credential so both platforms share one Firebase UID.
 */
import { create } from 'zustand';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { config } from '@/config';
import { firebaseAuth } from '@/firebase';
import { nativeCall } from '@/shell/native';

export type CloudStatus = 'out' | 'signing-in' | 'in' | 'error';

export interface CloudAccount {
  uid: string;
  email: string;
  name: string;
  picture: string;
}

interface CloudState {
  status: CloudStatus;
  account: CloudAccount | null;
  error: string | null;
}

export const useCloudAccount = create<CloudState>()(() => ({ status: 'out', account: null, error: null }));

function ofUser(user: User | null): CloudAccount | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email ?? '',
    name: user.displayName ?? user.email ?? 'Dechord account',
    picture: user.photoURL ?? '',
  };
}

/** Human-readable message for the failure, without exposing internal details. */
function messageOf(error: unknown): string {
  const code = (error as { code?: string } | null)?.code ?? '';
  const detail = (error as { message?: string } | null)?.message ?? '';
  switch (code) {
    case 'CANCELED':
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in was closed before it finished.';
    case 'SIGNING_IN':
      return 'Google’s sign-in screen is already open.';
    case 'NO_ID_TOKEN':
    case 'auth/invalid-credential':
    case 'auth/account-exists-with-different-credential':
      return 'Google didn’t accept this Dechord build’s sign-in. Check the Firebase and Google OAuth app settings.';
    case 'FAILED':
      return detail.includes('10') || detail.includes('12501')
        ? 'Google rejected this APK’s certificate. Register the installed APK’s SHA-1 with the Dechord Google OAuth client.'
        : 'Google sign-in failed on this phone. Check your connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is turned off in the Dechord Firebase project.';
    case 'auth/unauthorized-domain':
      return 'This domain isn’t allowed to sign in to Dechord.';
    case 'auth/network-request-failed':
      return 'Couldn’t reach Google. Check the connection and try again.';
    default:
      return 'Google sign-in failed. Try again in a moment.';
  }
}

/** Called once from the app shell: restores an existing session and keeps state current. */
export function initCloudAccount(): () => void {
  return onAuthStateChanged(firebaseAuth, (user) => {
    useCloudAccount.setState({ account: ofUser(user), status: user ? 'in' : 'out', error: null });
  });
}

async function nativeIdToken(): Promise<string> {
  const answer = await nativeCall<{ idToken?: string }>('FirebaseAccount', 'idToken');
  if (!answer?.idToken) throw new Error('No Google ID token from the Android sign-in');
  return answer.idToken;
}

/** Opens the Google sign-in screen. Single account across devices. */
export async function signInToCloud(): Promise<void> {
  if (useCloudAccount.getState().status === 'signing-in') return;
  useCloudAccount.setState({ status: 'signing-in', error: null });
  try {
    if (config.native) {
      const idToken = await nativeIdToken();
      await signInWithCredential(firebaseAuth, GoogleAuthProvider.credential(idToken));
    } else {
      await signInWithPopup(firebaseAuth, new GoogleAuthProvider());
    }
  } catch (error) {
    useCloudAccount.setState((s) => ({ status: s.account ? 'in' : 'out', error: messageOf(error) }));
  }
}

/** Signs out of Dechord's account here. Cloud data is kept, never deleted. */
export async function signOutOfCloud(): Promise<void> {
  if (config.native) await nativeCall('FirebaseAccount', 'signOut')?.catch(() => undefined);
  await signOut(firebaseAuth).catch(() => undefined);
  useCloudAccount.setState({ status: 'out', account: null, error: null });
}
