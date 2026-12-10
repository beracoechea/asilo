import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithPhoneNumber,
  signOut as firebaseSignOut,
  type ApplicationVerifier,
  type ConfirmationResult,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, initOptionalAnalytics } from '../lib/firebase';
import {
  resolveOrClaimUserProfile,
  subscribeUserProfile,
  getEffectivePermissions,
  getTenantsForUser,
  subscribeTenant,
  subscribeResidents,
  subscribeNotifications,
  bootstrapInitialAdminAndTenant,
} from '../services/firestore';
import {
  listenForegroundPushMessages,
  requestAndRegisterFcmToken,
  unregisterCurrentFcmToken,
} from '../services/notifications';
import type {
  AppModuleKey,
  AppNotification,
  AppUser,
  ModulePermissionsMap,
  Resident,
  Tenant,
} from '../types';

interface ForegroundPushBanner {
  id: string;
  title: string;
  body: string;
}

export interface SessionHydrationResult {
  profile: AppUser | null;
  tenants: Tenant[];
  needsBootstrap: boolean;
}

interface AppContextValue {
  firebaseUser: FirebaseUser | null;
  profile: AppUser | null;
  permissions: ModulePermissionsMap;
  canView: (moduleKey: AppModuleKey) => boolean;
  canEdit: (moduleKey: AppModuleKey) => boolean;
  tenants: Tenant[];
  activeTenant: Tenant | null;
  activeTenantId: string | null;
  residents: Resident[];
  selectedResident: Resident | null;
  selectedResidentId: string | null;
  notifications: AppNotification[];
  unreadNotificationsCount: number;
  foregroundPush: ForegroundPushBanner | null;
  dismissForegroundPush: () => void;
  isOnline: boolean;
  loadingAuth: boolean;
  needsBootstrap: boolean;
  selectTenant: (tenantId: string) => void;
  selectResident: (residentId: string) => void;
  signInWithGoogle: () => Promise<SessionHydrationResult>;
  sendPhoneOtp: (
    phoneNumberE164: string,
    appVerifier: ApplicationVerifier
  ) => Promise<ConfirmationResult>;
  verifyPhoneOtp: (
    confirmationResult: ConfirmationResult,
    otpCode: string
  ) => Promise<SessionHydrationResult>;
  registerAndBootstrapFirstSede: (params: {
    fullName: string;
    residenceName: string;
    residenceCode: string;
    address: string;
    phone: string;
    seedSampleData: boolean;
  }) => Promise<{ user: AppUser; tenant: Tenant }>;
  enablePushNotifications: () => Promise<{ ok: boolean; reason?: string }>;
  signOut: () => Promise<void>;
  getDefaultRouteForUser: (user: AppUser | null) => string;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

const ACTIVE_TENANT_STORAGE_KEY = 'asilocare_active_tenant_id';
const ACTIVE_RESIDENT_STORAGE_KEY = 'asilocare_selected_resident_id';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<AppUser | null>(null);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_TENANT_STORAGE_KEY)
  );
  const [activeTenant, setActiveTenant] = useState<Tenant | null>(null);
  const [residents, setResidents] = useState<Resident[]>([]);
  const [selectedResidentId, setSelectedResidentId] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_RESIDENT_STORAGE_KEY)
  );
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [foregroundPush, setForegroundPush] = useState<ForegroundPushBanner | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [loadingAuth, setLoadingAuth] = useState<boolean>(true);
  const [needsBootstrap, setNeedsBootstrap] = useState<boolean>(false);

  useEffect(() => {
    auth.useDeviceLanguage();
    initOptionalAnalytics();
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const applyUserDoc = useCallback(async (userDoc: AppUser): Promise<SessionHydrationResult> => {
    setNeedsBootstrap(false);
    setProfile(userDoc);

    const userTenants = await getTenantsForUser(userDoc);
    setTenants(userTenants);

    const availableIds = userTenants.map((t) => t.id);
    const savedTid = localStorage.getItem(ACTIVE_TENANT_STORAGE_KEY);
    const validTid =
      savedTid && availableIds.includes(savedTid)
        ? savedTid
        : availableIds[0] || userDoc.tenantIds[0] || null;

    setActiveTenantId(validTid);
    if (validTid) {
      localStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, validTid);
    }

    if (userDoc.role === 'family') {
      const savedRid = localStorage.getItem(ACTIVE_RESIDENT_STORAGE_KEY);
      const validRid =
        savedRid && userDoc.linkedResidentIds.includes(savedRid)
          ? savedRid
          : userDoc.linkedResidentIds.length === 1
          ? userDoc.linkedResidentIds[0]
          : null;
      setSelectedResidentId(validRid);
      if (validRid) {
        localStorage.setItem(ACTIVE_RESIDENT_STORAGE_KEY, validRid);
      }
    }

    return { profile: userDoc, tenants: userTenants, needsBootstrap: false };
  }, []);

  const hydrateUserSession = useCallback(
    async (fbUser: FirebaseUser): Promise<SessionHydrationResult> => {
      const userDoc = await resolveOrClaimUserProfile(fbUser);
      if (!userDoc) {
        setProfile(null);
        setTenants([]);
        setActiveTenant(null);
        setNeedsBootstrap(true);
        return { profile: null, tenants: [], needsBootstrap: true };
      }
      return applyUserDoc(userDoc);
    },
    [applyUserDoc]
  );

  useEffect(() => {
    let unsubProfile: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }

      setFirebaseUser(fbUser);
      if (!fbUser) {
        setProfile(null);
        setTenants([]);
        setActiveTenant(null);
        setResidents([]);
        setNotifications([]);
        setNeedsBootstrap(false);
        setLoadingAuth(false);
        return;
      }

      try {
        const res = await hydrateUserSession(fbUser);
        if (res.profile) {
          unsubProfile = subscribeUserProfile(fbUser.uid, (liveUser) => {
            if (liveUser) {
              applyUserDoc(liveUser);
            }
          });
        }
      } finally {
        setLoadingAuth(false);
      }
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
    };
  }, [hydrateUserSession, applyUserDoc]);

  // Escucha en tiempo real de la residencia activa
  useEffect(() => {
    if (!activeTenantId || !profile) {
      setActiveTenant(null);
      return;
    }
    const unsub = subscribeTenant(activeTenantId, (tenant) => {
      setActiveTenant(tenant);
      if (tenant) {
        setTenants((prev) => {
          const exists = prev.some((t) => t.id === tenant.id);
          return exists ? prev.map((t) => (t.id === tenant.id ? tenant : t)) : [...prev, tenant];
        });
      }
    });
    return () => unsub();
  }, [activeTenantId, profile]);

  // Escucha en tiempo real de residentes permitidos
  useEffect(() => {
    if (!activeTenantId || !profile) {
      setResidents([]);
      return;
    }
    const unsub = subscribeResidents(activeTenantId, profile, (list) => {
      setResidents(list);
      if (profile.role === 'family' && list.length === 1) {
        setSelectedResidentId(list[0].id);
        localStorage.setItem(ACTIVE_RESIDENT_STORAGE_KEY, list[0].id);
        if (list[0].tenantId && list[0].tenantId !== activeTenantId) {
          setActiveTenantId(list[0].tenantId);
          localStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, list[0].tenantId);
        }
      }
    });
    return () => unsub();
  }, [activeTenantId, profile]);

  // Escucha en tiempo real de notificaciones
  useEffect(() => {
    if (!activeTenantId || !profile) {
      setNotifications([]);
      return;
    }
    const unsub = subscribeNotifications(
      activeTenantId,
      profile,
      selectedResidentId,
      (list) => setNotifications(list)
    );
    return () => unsub();
  }, [activeTenantId, profile, selectedResidentId]);

  // Escucha de Push Notifications en primer plano (FCM)
  useEffect(() => {
    if (!profile) return;
    let dispose = () => {};
    listenForegroundPushMessages((payload) => {
      const title = payload.notification?.title || payload.data?.title || 'Aviso de Residencia';
      const body = payload.notification?.body || payload.data?.body || '';
      setForegroundPush({
        id: `${Date.now()}`,
        title,
        body,
      });
    }).then((fn) => {
      dispose = fn;
    });
    return () => dispose();
  }, [profile]);

  const permissions = useMemo(() => getEffectivePermissions(profile), [profile]);

  const canView = useCallback(
    (moduleKey: AppModuleKey): boolean => {
      if (!profile || !profile.active) return false;
      return Boolean(permissions[moduleKey]?.view);
    },
    [profile, permissions]
  );

  const canEdit = useCallback(
    (moduleKey: AppModuleKey): boolean => {
      if (!profile || !profile.active) return false;
      if (profile.role === 'family') return false;
      return Boolean(permissions[moduleKey]?.edit);
    },
    [profile, permissions]
  );

  const selectTenant = useCallback((tenantId: string) => {
    setActiveTenantId(tenantId);
    localStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, tenantId);
  }, []);

  const selectResident = useCallback(
    (residentId: string) => {
      setSelectedResidentId(residentId);
      localStorage.setItem(ACTIVE_RESIDENT_STORAGE_KEY, residentId);
      const found = residents.find((r) => r.id === residentId);
      if (found?.tenantId && found.tenantId !== activeTenantId) {
        setActiveTenantId(found.tenantId);
        localStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, found.tenantId);
      }
    },
    [residents, activeTenantId]
  );

  const signInWithGoogle = useCallback(async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    return hydrateUserSession(cred.user);
  }, [hydrateUserSession]);

  const sendPhoneOtp = useCallback(
    async (phoneNumberE164: string, appVerifier: ApplicationVerifier) => {
      return signInWithPhoneNumber(auth, phoneNumberE164, appVerifier);
    },
    []
  );

  const verifyPhoneOtp = useCallback(
    async (confirmationResult: ConfirmationResult, otpCode: string) => {
      const cred = await confirmationResult.confirm(otpCode.trim());
      return hydrateUserSession(cred.user);
    },
    [hydrateUserSession]
  );

  const registerAndBootstrapFirstSede = useCallback(
    async (params: {
      fullName: string;
      residenceName: string;
      residenceCode: string;
      address: string;
      phone: string;
      seedSampleData: boolean;
    }) => {
      const currentFbUser = auth.currentUser;
      if (!currentFbUser) {
        throw new Error('Primero autentícate con tu cuenta de Google o Teléfono Móvil.');
      }

      const result = await bootstrapInitialAdminAndTenant({
        uid: currentFbUser.uid,
        email: currentFbUser.email || '',
        userPhone: currentFbUser.phoneNumber || '',
        authProvider: currentFbUser.phoneNumber ? 'phone' : 'google',
        fullName: params.fullName,
        residenceName: params.residenceName,
        residenceCode: params.residenceCode,
        address: params.address,
        phone: params.phone,
        seedSampleData: params.seedSampleData,
      });

      setNeedsBootstrap(false);
      setProfile(result.user);
      setTenants([result.tenant]);
      setActiveTenant(result.tenant);
      setActiveTenantId(result.tenant.id);
      localStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, result.tenant.id);
      return result;
    },
    []
  );

  const enablePushNotifications = useCallback(async () => {
    if (!profile || !activeTenantId) {
      return { ok: false, reason: 'Inicia sesión primero.' };
    }
    return requestAndRegisterFcmToken({ uid: profile.uid, tenantId: activeTenantId });
  }, [profile, activeTenantId]);

  const signOut = useCallback(async () => {
    if (profile) {
      await unregisterCurrentFcmToken(profile.uid);
    }
    await firebaseSignOut(auth);
    localStorage.removeItem(ACTIVE_RESIDENT_STORAGE_KEY);
    setSelectedResidentId(null);
  }, [profile]);

  const getDefaultRouteForUser = useCallback((user: AppUser | null): string => {
    if (!user) return '/login';
    if (user.role === 'family') {
      return user.linkedResidentIds.length === 1 ? '/family' : '/select-resident';
    }

    const eff = getEffectivePermissions(user);
    const orderedRoutes: Array<{ mod: AppModuleKey; path: string }> = [
      { mod: 'admin', path: '/admin' },
      { mod: 'residents', path: '/residents' },
      { mod: 'users', path: '/users' },
      { mod: 'medications', path: '/medications' },
      { mod: 'handoff', path: '/handoff' },
      { mod: 'stats', path: '/stats' },
      { mod: 'schedule', path: '/schedule' },
      { mod: 'payments', path: '/payments' },
      { mod: 'notifications', path: '/notifications' },
    ];
    const match = orderedRoutes.find((r) => eff[r.mod]?.view);
    return match ? match.path : '/notifications';
  }, []);

  const selectedResident = useMemo(() => {
    if (!residents.length) return null;
    if (selectedResidentId) {
      const found = residents.find((r) => r.id === selectedResidentId);
      if (found) return found;
    }
    return residents[0] || null;
  }, [residents, selectedResidentId]);

  const unreadNotificationsCount = useMemo(() => {
    if (!profile) return 0;
    return notifications.filter((n) => !n.readBy?.includes(profile.uid)).length;
  }, [notifications, profile]);

  const value = useMemo<AppContextValue>(
    () => ({
      firebaseUser,
      profile,
      permissions,
      canView,
      canEdit,
      tenants,
      activeTenant,
      activeTenantId,
      residents,
      selectedResident,
      selectedResidentId,
      notifications,
      unreadNotificationsCount,
      foregroundPush,
      dismissForegroundPush: () => setForegroundPush(null),
      isOnline,
      loadingAuth,
      needsBootstrap,
      selectTenant,
      selectResident,
      signInWithGoogle,
      sendPhoneOtp,
      verifyPhoneOtp,
      registerAndBootstrapFirstSede,
      enablePushNotifications,
      signOut,
      getDefaultRouteForUser,
    }),
    [
      firebaseUser,
      profile,
      permissions,
      canView,
      canEdit,
      tenants,
      activeTenant,
      activeTenantId,
      residents,
      selectedResident,
      selectedResidentId,
      notifications,
      unreadNotificationsCount,
      foregroundPush,
      isOnline,
      loadingAuth,
      needsBootstrap,
      selectTenant,
      selectResident,
      signInWithGoogle,
      sendPhoneOtp,
      verifyPhoneOtp,
      registerAndBootstrapFirstSede,
      enablePushNotifications,
      signOut,
      getDefaultRouteForUser,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp debe utilizarse dentro de <AppProvider>');
  }
  return ctx;
}
