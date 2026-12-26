import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { mergeWithStandardCategories } from '../lib/categories';
import { DEFAULT_PORTAL_SETTINGS } from '../lib/seedData';
import type {
  Advertisement,
  Author,
  Category,
  EditorialNotification,
  LanguageCode,
  PortalSettings,
  PortalUser,
  TagItem,
  UserRole,
} from '../types/news';

interface PortalContextValue {
  user: User | null;
  portalUser: PortalUser | null;
  authReady: boolean;
  isStaff: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  lang: LanguageCode;
  setLang: (l: LanguageCode) => void;
  settings: PortalSettings;
  categories: Category[];
  tags: TagItem[];
  authors: Author[];
  activeAds: Advertisement[];
  notifications: EditorialNotification[];
  dataLoading: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  refreshPortalData: () => Promise<void>;
}

const PortalContext = createContext<PortalContextValue | null>(null);

export function PortalProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [portalUser, setPortalUser] = useState<PortalUser | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [lang, setLangState] = useState<LanguageCode>(() => {
    if (typeof window !== 'undefined') {
      const urlLang = new URLSearchParams(window.location.search).get('lang');
      if (urlLang === 'en' || urlLang === 'bn') return urlLang;
      const saved = window.localStorage.getItem('cdp_lang');
      if (saved === 'en' || saved === 'bn') return saved;
    }
    return 'bn';
  });

  const [settings, setSettings] = useState<PortalSettings>(DEFAULT_PORTAL_SETTINGS);
  const [categories, setCategories] = useState<Category[]>(() => mergeWithStandardCategories([]));
  const [tags, setTags] = useState<TagItem[]>([]);
  const [authors, setAuthors] = useState<Author[]>([]);
  const [activeAds, setActiveAds] = useState<Advertisement[]>([]);
  const [notifications, setNotifications] = useState<EditorialNotification[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const setLang = useCallback((nextLang: LanguageCode) => {
    setLangState(nextLang);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('cdp_lang', nextLang);
      document.documentElement.lang = nextLang;
    }
  }, []);

  const syncUserProfile = useCallback(async (firebaseUser: User) => {
    const userRef = doc(db, 'users', firebaseUser.uid);
    const email = firebaseUser.email || '';
    const isBootstrapAdmin =
      email.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase() &&
      firebaseUser.emailVerified;

    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const existingData = snap.data() as PortalUser;
        if (isBootstrapAdmin && existingData.role !== 'super_admin') {
          await setDoc(
            userRef,
            {
              uid: firebaseUser.uid,
              email,
              displayName: firebaseUser.displayName || existingData.displayName || 'Super Admin',
              photoURL: firebaseUser.photoURL || existingData.photoURL || '',
              role: 'super_admin',
              status: 'active',
              createdAt: existingData.createdAt || serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: false }
          );
          setPortalUser({ ...existingData, role: 'super_admin', status: 'active' });
        } else {
          setPortalUser(existingData);
        }

        // Record login activity for staff
        if (isBootstrapAdmin || existingData.role !== 'reader') {
          const logId = `login_${firebaseUser.uid}_${Date.now()}`;
          await setDoc(doc(db, 'activity_logs', logId), {
            actorUid: firebaseUser.uid,
            actorEmail: email,
            actorRole: isBootstrapAdmin ? 'super_admin' : existingData.role,
            action: 'ADMIN_LOGIN',
            targetType: 'session',
            targetId: firebaseUser.uid,
            details: 'Signed in via Google Authentication',
            createdAt: serverTimestamp(),
          });
        }
        return;
      }

      // Check if email was invited as staff (only readable when matching verified email)
      let assignedRole: UserRole = isBootstrapAdmin ? 'super_admin' : 'reader';
      const newUserDoc: Record<string, unknown> = {
        uid: firebaseUser.uid,
        email,
        displayName: (firebaseUser.displayName || email.split('@')[0] || 'Reader').slice(0, 120),
        photoURL: (firebaseUser.photoURL || '').slice(0, 500),
        role: assignedRole,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(userRef, newUserDoc);
      setPortalUser({
        uid: firebaseUser.uid,
        email,
        displayName: String(newUserDoc.displayName),
        photoURL: String(newUserDoc.photoURL),
        role: assignedRole,
        status: 'active',
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          await syncUserProfile(firebaseUser);
        } catch (err) {
          console.error('Failed syncing user profile:', err);
        }
      } else {
        setPortalUser(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [syncUserProfile]);

  const refreshPortalData = useCallback(async () => {
    setDataLoading(true);
    try {
      const [settingsSnap, catSnap, tagSnap, authorSnap, adSnap, notifSnap] = await Promise.all([
        getDoc(doc(db, 'settings', 'portal_config')).catch(() => null),
        getDocs(query(collection(db, 'categories'), where('isVisible', '==', true), limit(50))).catch(() => null),
        getDocs(query(collection(db, 'tags'), limit(40))).catch(() => null),
        getDocs(query(collection(db, 'authors'), where('isActive', '==', true), limit(30))).catch(() => null),
        getDocs(query(collection(db, 'advertisements'), where('isActive', '==', true), limit(30))).catch(() => null),
        getDocs(query(collection(db, 'notifications'), where('isActive', '==', true), orderBy('createdAt', 'desc'), limit(5))).catch(() => null),
      ]);

      if (settingsSnap && settingsSnap.exists()) {
        const merged = { ...DEFAULT_PORTAL_SETTINGS, ...(settingsSnap.data() as PortalSettings) };
        setSettings(merged);
      }
      if (catSnap) {
        const list = catSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Category, 'id'>) }));
        setCategories(mergeWithStandardCategories(list));
      } else {
        setCategories(mergeWithStandardCategories([]));
      }
      if (tagSnap) {
        setTags(tagSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TagItem, 'id'>) })));
      }
      if (authorSnap) {
        setAuthors(authorSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Author, 'id'>) })));
      }
      if (adSnap) {
        setActiveAds(adSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Advertisement, 'id'>) })));
      }
      if (notifSnap) {
        setNotifications(notifSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EditorialNotification, 'id'>) })));
      }
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshPortalData();
  }, [refreshPortalData]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    setPortalUser(null);
  }, []);

  const role = portalUser?.role;
  const isSuperAdmin =
    Boolean(user?.emailVerified && user.email?.toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL) ||
    role === 'super_admin';
  const isAdmin = isSuperAdmin || role === 'editor' || role === 'news_manager';
  const isStaff = isAdmin || role === 'author' || role === 'reporter';

  return (
    <PortalContext.Provider
      value={{
        user,
        portalUser,
        authReady,
        isStaff,
        isAdmin,
        isSuperAdmin,
        lang,
        setLang,
        settings,
        categories,
        tags,
        authors,
        activeAds,
        notifications,
        dataLoading,
        signInWithGoogle,
        signOutUser,
        refreshPortalData,
      }}
    >
      {children}
    </PortalContext.Provider>
  );
}

export function usePortal() {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('usePortal must be used inside PortalProvider');
  return ctx;
}
