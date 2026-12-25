/**
 * Public Firebase web configuration for the Dechord app.
 * Security is enforced by Firebase Authentication and Firestore Rules.
 */
import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: 'AIzaSyAftiwLoH0sx-IxGKFJ941ROySfGXOJYLc',
  authDomain: 'dechord-14869.firebaseapp.com',
  projectId: 'dechord-14869',
  storageBucket: 'dechord-14869.firebasestorage.app',
  messagingSenderId: '737197376972',
  appId: '1:737197376972:web:4f947b97a9c2ec4af3c969',
  measurementId: 'G-30NKHV6MH8',
} as const;

export const firebaseApp = getApps()[0] ?? initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);
export const firebaseDb = getFirestore(firebaseApp);
