import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { PrivacyGeoMode } from '../types/meshbrowser';

export interface UserSyncedPrefs {
  geoPrivacyMode: PrivacyGeoMode;
  localMeshOptIn: boolean;
  psiphonActive: boolean;
  cloudflareActive: boolean;
  preferredModel: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  idToken: string | null;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  getFreshToken: () => Promise<string | null>;
  syncedPrefs: UserSyncedPrefs | null;
  savePreferences: (prefs: Partial<UserSyncedPrefs>) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncedPrefs, setSyncedPrefs] = useState<UserSyncedPrefs | null>(null);

  const ensureUserDocs = useCallback(async (firebaseUser: User) => {
    const profilePath = `users/${firebaseUser.uid}`;
    const privatePath = `users/${firebaseUser.uid}/private/info`;

    try {
      const profileRef = doc(db, 'users', firebaseUser.uid);
      const profileSnap = await getDoc(profileRef);

      const safeDisplayName = (firebaseUser.displayName || 'MeshOperator')
        .trim()
        .slice(0, 100) || 'MeshOperator';

      if (!profileSnap.exists()) {
        const defaultPrefs: UserSyncedPrefs = {
          geoPrivacyMode: 'coarse',
          localMeshOptIn: false,
          psiphonActive: false,
          cloudflareActive: false,
          preferredModel: 'gemini-4-hydrogen',
        };
        await setDoc(profileRef, {
          uid: firebaseUser.uid,
          displayName: safeDisplayName,
          ...defaultPrefs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setSyncedPrefs(defaultPrefs);
      } else {
        const data = profileSnap.data();
        setSyncedPrefs({
          geoPrivacyMode: data.geoPrivacyMode || 'coarse',
          localMeshOptIn: Boolean(data.localMeshOptIn),
          psiphonActive: Boolean(data.psiphonActive),
          cloudflareActive: Boolean(data.cloudflareActive),
          preferredModel:
            data.preferredModel === 'gemini-3.1-flash-lite'
              ? 'gemini-3.1-flash-lite'
              : 'gemini-4-hydrogen',
        });
      }

      const privateRef = doc(db, 'users', firebaseUser.uid, 'private', 'info');
      const privateSnap = await getDoc(privateRef);
      const safeEmail = (firebaseUser.email || 'user@meshbrowser.local').slice(0, 320);

      if (!privateSnap.exists()) {
        await setDoc(privateRef, {
          uid: firebaseUser.uid,
          email: safeEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (privateSnap.data().email !== safeEmail) {
        await updateDoc(privateRef, {
          email: safeEmail,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.WRITE, profilePath || privatePath);
      }
      console.error('Failed to sync Firestore profile:', error);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        try {
          const token = await currentUser.getIdToken();
          setIdToken(token);
          await ensureUserDocs(currentUser);
        } catch (err) {
          console.error('Auth initialization error:', err);
        }
      } else {
        setIdToken(null);
        setSyncedPrefs(null);
      }
      setAuthReady(true);
    });

    return () => unsubscribe();
  }, [ensureUserDocs]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleAuthProvider);
      const token = await result.user.getIdToken();
      setIdToken(token);
      await ensureUserDocs(result.user);
    } catch (error: any) {
      setAuthError(error?.message || 'Google Sign-In failed');
    }
  };

  const signOut = async () => {
    setAuthError(null);
    try {
      await firebaseSignOut(auth);
      setIdToken(null);
      setSyncedPrefs(null);
    } catch (error: any) {
      setAuthError(error?.message || 'Sign-out failed');
    }
  };

  const getFreshToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    try {
      const token = await auth.currentUser.getIdToken();
      setIdToken(token);
      return token;
    } catch {
      return null;
    }
  }, []);

  const savePreferences = useCallback(
    async (prefs: Partial<UserSyncedPrefs>) => {
      if (!auth.currentUser) return;
      const path = `users/${auth.currentUser.uid}`;
      try {
        const profileRef = doc(db, 'users', auth.currentUser.uid);
        await updateDoc(profileRef, {
          ...prefs,
          updatedAt: serverTimestamp(),
        });
        setSyncedPrefs((prev) => ({
          geoPrivacyMode: prefs.geoPrivacyMode ?? prev?.geoPrivacyMode ?? 'coarse',
          localMeshOptIn: prefs.localMeshOptIn ?? prev?.localMeshOptIn ?? false,
          psiphonActive: prefs.psiphonActive ?? prev?.psiphonActive ?? false,
          cloudflareActive: prefs.cloudflareActive ?? prev?.cloudflareActive ?? false,
          preferredModel: prefs.preferredModel ?? prev?.preferredModel ?? 'gemini-4-hydrogen',
        }));
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        idToken,
        authError,
        signInWithGoogle,
        signOut,
        getFreshToken,
        syncedPrefs,
        savePreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
