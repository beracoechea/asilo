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
import { ALL_RESIDENCES_ID, isAllResidencesScope } from '../constants/tenants';
import {
  resolveOrClaimUserProfile,
  subscribeUserProfile,
  getEffectivePermissions,
  getTenantsForUser,
  subscribeTenant,
  subscribeResidents,
  subscribeNotifications,
  subscribeMergedByTenant,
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
  /** Primera residencia del alcance (compatibilidad) */
  activeTenantId: string | null;
  /** Residencias activas en el concentrado (selección múltiple) */
  activeTenantIds: string[];
  /** IDs de residencia en el alcance actual */
  scopeTenantIds: string[];
  isAllResidencesView: boolean;
  /** Residencia concreta para altas/escrituras cuando hay varias activas */
  writeTenantId: string | null;
  resolveWriteTenantId: (preferredTenantId?: string | null) => string | null;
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
  /** Deja solo esa residencia activa (p. ej. al editar configuración) */
  selectTenant: (tenantId: string) => void;
  /** Activa/desactiva una residencia en el concentrado (checkbox) */
  toggleTenantInScope: (tenantId: string) => void;
  /** Activa todas las residencias asignadas */
  selectAllTenantsInScope: () => void;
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
const ACTIVE_TENANT_IDS_STORAGE_KEY = 'asilocare_active_tenant_ids';
const WRITE_TENANT_STORAGE_KEY = 'asilocare_write_tenant_id';
const ACTIVE_RESIDENT_STORAGE_KEY = 'asilocare_selected_resident_id';

function persistActiveTenantIds(ids: string[]) {
  localStorage.setItem(ACTIVE_TENANT_IDS_STORAGE_KEY, JSON.stringify(ids));
  if (ids.length === 1) {
    localStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, ids[0]);
  } else if (ids.length > 1) {
    localStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, ALL_RESIDENCES_ID);
  }
}

function loadActiveTenantIds(availableIds: string[], role: string): string[] {
  const raw = localStorage.getItem(ACTIVE_TENANT_IDS_STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const filtered = parsed.filter(
          (id): id is string => typeof id === 'string' && availableIds.includes(id)
        );
        if (filtered.length) return filtered;
      }
    } catch {
      // ignore corrupt storage
    }
  }

  const legacy = localStorage.getItem(ACTIVE_TENANT_STORAGE_KEY);
  if (legacy === ALL_RESIDENCES_ID && role !== 'family' && availableIds.length > 1) {
    return availableIds;
  }
  if (legacy && availableIds.includes(legacy)) return [legacy];
  return availableIds[0] ? [availableIds[0]] : [];
}

function buildAllResidencesTenant(tenantsList: Tenant[]): Tenant {
  return {
    id: ALL_RESIDENCES_ID,
    name: 'Todas las residencias',
    code: 'TODAS',
    address:
      tenantsList.length > 0
        ? `Concentrado de ${tenantsList.length} sedes asignadas`
        : 'Sin residencias asignadas',
    phone: '',
    email: '',
    capacity: tenantsList.reduce((s, t) => s + (t.capacity || 0), 0),
    subscriptionStatus: 'active',
    settings: tenantsList[0]?.settings || {
      currency: 'MXN',
      monthlyBaseFee: 18500,
      timezone: 'America/Mexico_City',
      visitingHours: 'Lunes a Domingo · 10:00 a 18:00 hrs',
      allowFamilyNotes: true,
      allowFamilyPayments: true,
      vitalRanges: {
        systolicMax: 140,
        diastolicMax: 90,
        heartRateMin: 50,
        heartRateMax: 100,
        glucoseMax: 180,
        spo2Min: 92,
        temperatureMax: 37.5,
      },
    },
    createdAt: 0,
    updatedAt: 0,
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<AppUser | null>(null);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [activeTenantIds, setActiveTenantIds] = useState<string[]>([]);
  const [writeTenantId, setWriteTenantId] = useState<string | null>(() =>
    localStorage.getItem(WRITE_TENANT_STORAGE_KEY)
  );
  const [activeTenant, setActiveTenant] = useState<Tenant | null>(null);
  const activeTenantId = activeTenantIds[0] || null;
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
    const nextActiveIds =
      userDoc.role === 'family'
        ? availableIds[0]
          ? [availableIds[0]]
          : []
        : loadActiveTenantIds(availableIds, userDoc.role);

    setActiveTenantIds(nextActiveIds);
    persistActiveTenantIds(nextActiveIds);

    const savedWriteTid = localStorage.getItem(WRITE_TENANT_STORAGE_KEY);
    const nextWriteTid =
      savedWriteTid && availableIds.includes(savedWriteTid)
        ? savedWriteTid
        : nextActiveIds[0] || availableIds[0] || null;
    setWriteTenantId(nextWriteTid);
    if (nextWriteTid) {
      localStorage.setItem(WRITE_TENANT_STORAGE_KEY, nextWriteTid);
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

  const scopeTenantIds = useMemo(() => {
    if (!profile) return [];
    const available = new Set(tenants.map((t) => t.id));
    const selected = activeTenantIds.filter((id) => available.has(id));
    if (selected.length) return selected;
    return tenants[0]?.id ? [tenants[0].id] : [];
  }, [profile, tenants, activeTenantIds]);

  const isAllResidencesView = scopeTenantIds.length > 1;

  // Escucha en tiempo real de la residencia activa (o concentrado)
  useEffect(() => {
    if (!profile || scopeTenantIds.length === 0) {
      setActiveTenant(null);
      return;
    }
    if (scopeTenantIds.length > 1) {
      const scoped = tenants.filter((t) => scopeTenantIds.includes(t.id));
      setActiveTenant(buildAllResidencesTenant(scoped.length ? scoped : tenants));
      return;
    }

    const onlyId = scopeTenantIds[0];
    const unsub = subscribeTenant(onlyId, (tenant) => {
      setActiveTenant(tenant);
      if (tenant) {
        setTenants((prev) => {
          const exists = prev.some((t) => t.id === tenant.id);
          return exists ? prev.map((t) => (t.id === tenant.id ? tenant : t)) : [...prev, tenant];
        });
      }
    });
    return () => unsub();
  }, [profile, scopeTenantIds, tenants]);

  // Escucha en tiempo real de residentes permitidos (una sede o concentrado)
  useEffect(() => {
    if (!profile || scopeTenantIds.length === 0) {
      setResidents([]);
      return;
    }
    const unsub = subscribeMergedByTenant<Resident>(
      scopeTenantIds,
      (tid, emit) => subscribeResidents(tid, profile, emit),
      (list) => {
        const sorted = [...list].sort((a, b) =>
          a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true })
        );
        setResidents(sorted);
        if (profile.role === 'family' && sorted.length === 1) {
          setSelectedResidentId(sorted[0].id);
          localStorage.setItem(ACTIVE_RESIDENT_STORAGE_KEY, sorted[0].id);
          if (sorted[0].tenantId) {
            setActiveTenantIds([sorted[0].tenantId]);
            persistActiveTenantIds([sorted[0].tenantId]);
          }
        }
      }
    );
    return () => unsub();
  }, [scopeTenantIds, profile]);

  // Escucha en tiempo real de notificaciones
  useEffect(() => {
    if (!profile || scopeTenantIds.length === 0) {
      setNotifications([]);
      return;
    }
    const unsub = subscribeMergedByTenant<AppNotification>(
      scopeTenantIds,
      (tid, emit) =>
        subscribeNotifications(tid, profile, selectedResidentId, emit),
      (list) => {
        setNotifications(
          [...list].sort((a, b) => b.createdAt - a.createdAt)
        );
      }
    );
    return () => unsub();
  }, [scopeTenantIds, profile, selectedResidentId]);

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
    if (isAllResidencesScope(tenantId)) {
      setActiveTenantIds((prev) => {
        const all = tenants.map((t) => t.id);
        const next = all.length ? all : prev;
        persistActiveTenantIds(next);
        return next;
      });
      return;
    }
    setActiveTenantIds([tenantId]);
    persistActiveTenantIds([tenantId]);
    setWriteTenantId(tenantId);
    localStorage.setItem(WRITE_TENANT_STORAGE_KEY, tenantId);
  }, [tenants]);

  const toggleTenantInScope = useCallback((tenantId: string) => {
    setActiveTenantIds((prev) => {
      const has = prev.includes(tenantId);
      let next = has ? prev.filter((id) => id !== tenantId) : [...prev, tenantId];
      if (next.length === 0) next = [tenantId];
      persistActiveTenantIds(next);
      return next;
    });
    setWriteTenantId(tenantId);
    localStorage.setItem(WRITE_TENANT_STORAGE_KEY, tenantId);
  }, []);

  const selectAllTenantsInScope = useCallback(() => {
    const all = tenants.map((t) => t.id);
    if (!all.length) return;
    setActiveTenantIds(all);
    persistActiveTenantIds(all);
  }, [tenants]);

  const resolveWriteTenantId = useCallback(
    (preferredTenantId?: string | null) => {
      if (preferredTenantId && !isAllResidencesScope(preferredTenantId)) {
        return preferredTenantId;
      }
      if (writeTenantId && tenants.some((t) => t.id === writeTenantId)) {
        return writeTenantId;
      }
      if (scopeTenantIds[0]) return scopeTenantIds[0];
      return tenants[0]?.id || null;
    },
    [writeTenantId, tenants, scopeTenantIds]
  );

  const selectResident = useCallback(
    (residentId: string) => {
      setSelectedResidentId(residentId);
      localStorage.setItem(ACTIVE_RESIDENT_STORAGE_KEY, residentId);
      const found = residents.find((r) => r.id === residentId);
      if (!found?.tenantId) return;

      setWriteTenantId(found.tenantId);
      localStorage.setItem(WRITE_TENANT_STORAGE_KEY, found.tenantId);

      // En concentrado multi-sede no forzamos salir del alcance;
      // solo si hay una sola activa y pertenece a otra sede, alineamos.
      setActiveTenantIds((prev) => {
        if (prev.length === 1 && prev[0] !== found.tenantId) {
          persistActiveTenantIds([found.tenantId]);
          return [found.tenantId];
        }
        return prev;
      });
    },
    [residents]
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
      setActiveTenantIds([result.tenant.id]);
      persistActiveTenantIds([result.tenant.id]);
      setWriteTenantId(result.tenant.id);
      localStorage.setItem(WRITE_TENANT_STORAGE_KEY, result.tenant.id);
      return result;
    },
    []
  );

  const enablePushNotifications = useCallback(async () => {
    if (!profile) {
      return { ok: false, reason: 'Inicia sesión primero.' };
    }
    const tokenTenantId = resolveWriteTenantId();
    if (!tokenTenantId) {
      return { ok: false, reason: 'No hay residencia asignada.' };
    }
    return requestAndRegisterFcmToken({ uid: profile.uid, tenantId: tokenTenantId });
  }, [profile, resolveWriteTenantId]);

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
      activeTenantIds,
      scopeTenantIds,
      isAllResidencesView,
      writeTenantId: resolveWriteTenantId(),
      resolveWriteTenantId,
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
      toggleTenantInScope,
      selectAllTenantsInScope,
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
      activeTenantIds,
      scopeTenantIds,
      isAllResidencesView,
      writeTenantId,
      resolveWriteTenantId,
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
      toggleTenantInScope,
      selectAllTenantsInScope,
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
