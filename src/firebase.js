import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  deleteField,
  serverTimestamp,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.authDomain &&
    firebaseConfig.appId
);

let app = null;
let auth = null;
let db = null;
let storage = null;

if (isFirebaseConfigured) {
  app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  auth = getAuth(app);
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    db = getFirestore(app);
  }
  storage = getStorage(app);
}

export { app, auth, db, storage, deleteField, serverTimestamp };

export async function commitWrite(writePromise, timeoutMs = 2500) {
  writePromise.catch((err) => {
    console.warn('Firestore write deferred/error:', err?.code || err?.message || err);
  });

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: false, offline: true, queued: true, value: undefined };
  }

  let timer;
  try {
    return await Promise.race([
      writePromise.then((value) => ({
        synced: true,
        offline: false,
        queued: false,
        value,
      })),
      new Promise((resolve) => {
        timer = setTimeout(() => {
          resolve({
            synced: false,
            offline: false,
            queued: true,
            value: undefined,
          });
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
