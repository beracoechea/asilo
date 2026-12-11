import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  writeBatch,
  arrayUnion,
  arrayRemove,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  buildRoleDefaultPermissions,
  type AppModuleKey,
  type ModulePermissionsMap,
  type Tenant,
  type TenantSettings,
  type AppUser,
  type UserInvite,
  type UserRole,
  type Resident,
  type VitalRecord,
  type Medication,
  type MedicationLog,
  type DailyNote,
  type ShiftHandoff,
  type Appointment,
  type AppNotification,
  type PaymentRecord,
} from '../types';

export const SUPER_ADMIN_EMAIL = 'jofraber203@gmail.com';

/**
 * Combina listeners de varias residencias en una sola lista (concentrado).
 * Cada emit parcial se fusiona por tenantId.
 */
export function subscribeMergedByTenant<T>(
  tenantIds: string[],
  subscribeOne: (tenantId: string, emit: (rows: T[]) => void) => Unsubscribe,
  onChange: (rows: T[]) => void
): Unsubscribe {
  const uniqueIds = Array.from(new Set(tenantIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    onChange([]);
    return () => {};
  }
  if (uniqueIds.length === 1) {
    return subscribeOne(uniqueIds[0], onChange);
  }

  const bucket = new Map<string, T[]>();
  const unsubs = uniqueIds.map((tid) =>
    subscribeOne(tid, (rows) => {
      bucket.set(tid, rows);
      onChange(Array.from(bucket.values()).flat());
    })
  );
  return () => unsubs.forEach((u) => u());
}

export const DEFAULT_TENANT_SETTINGS: TenantSettings = {
  currency: 'MXN',
  monthlyBaseFee: 18500,
  timezone: 'America/Mexico_City',
  visitingHours: 'Lunes a Domingo · 10:00 a 18:00 hrs',
  allowFamilyNotes: true,
  allowFamilyPayments: true,
  vitalRanges: {
    systolic: { min: 90, max: 135, unit: 'mmHg' },
    diastolic: { min: 60, max: 85, unit: 'mmHg' },
    glucose: { min: 70, max: 140, unit: 'mg/dL' },
    heartRate: { min: 60, max: 100, unit: 'lpm' },
    temperature: { min: 36.0, max: 37.4, unit: '°C' },
  },
};

export function normalizePhoneE164(countryCode: string, rawPhone: string): string {
  const trimmed = rawPhone.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('+')) {
    return `+${trimmed.slice(1).replace(/\D/g, '')}`;
  }
  const cleanPrefix = countryCode.startsWith('+')
    ? `+${countryCode.slice(1).replace(/\D/g, '')}`
    : `+${countryCode.replace(/\D/g, '')}`;
  const digits = trimmed.replace(/\D/g, '');
  return digits ? `${cleanPrefix}${digits}` : '';
}

export function getEffectivePermissions(user: AppUser | null): ModulePermissionsMap {
  if (!user) {
    return buildRoleDefaultPermissions('family');
  }
  if (user.email?.toLowerCase() === SUPER_ADMIN_EMAIL) {
    return buildRoleDefaultPermissions('admin');
  }
  const base = buildRoleDefaultPermissions(user.role);
  if (!user.permissions) return base;

  const merged = { ...base };
  (Object.keys(base) as AppModuleKey[]).forEach((mod) => {
    const custom = user.permissions?.[mod];
    if (custom) {
      merged[mod] = {
        view: Boolean(custom.view || custom.edit),
        edit: Boolean(custom.edit),
      };
    }
  });
  return merged;
}

// =========================================================
// Usuarios, Super Admin y Permisos Granulares
// =========================================================

export async function getUserProfile(uid: string): Promise<AppUser | null> {
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return null;
  return { uid: snap.id, ...(snap.data() as Omit<AppUser, 'uid'>) };
}

export function subscribeUserProfile(
  uid: string,
  cb: (user: AppUser | null) => void
): Unsubscribe {
  return onSnapshot(doc(db, 'users', uid), (snap) => {
    if (!snap.exists()) {
      cb(null);
      return;
    }
    cb({ uid: snap.id, ...(snap.data() as Omit<AppUser, 'uid'>) });
  });
}

export async function resolveOrClaimUserProfile(fbUser: {
  uid: string;
  email?: string | null;
  phoneNumber?: string | null;
  displayName?: string | null;
}): Promise<AppUser | null> {
  const cleanEmail = fbUser.email?.trim().toLowerCase() || '';

  // 1. Cuenta maestra administrativa jofraber203@gmail.com: siempre Admin con acceso a todas las residencias
  if (cleanEmail === SUPER_ADMIN_EMAIL) {
    const now = Date.now();
    const tenantsSnap = await getDocs(collection(db, 'tenants'));
    let allTenantIds = tenantsSnap.docs.map((d) => d.id);

    const existing = await getUserProfile(fbUser.uid);

    if (allTenantIds.length === 0) {
      const defaultTenantId = 'residencia-principal';
      const defaultTenant: Tenant = {
        id: defaultTenantId,
        name: 'Residencia Principal AsiloCare',
        code: 'PRINCIPAL',
        address: 'Av. de la Paz 240, Col. Jardines',
        phone: '+52 55 4123 8890',
        email: cleanEmail,
        capacity: 32,
        subscriptionStatus: 'active',
        ownerUid: fbUser.uid,
        settings: DEFAULT_TENANT_SETTINGS,
        createdAt: now,
        updatedAt: now,
      };
      allTenantIds = [defaultTenantId];

      const adminUser: AppUser = {
        uid: fbUser.uid,
        email: cleanEmail,
        fullName: existing?.fullName || fbUser.displayName || 'Dirección General',
        phone: fbUser.phoneNumber || existing?.phone || '',
        authProvider: 'google',
        role: 'admin',
        tenantIds: allTenantIds,
        linkedResidentIds: [],
        permissions: buildRoleDefaultPermissions('admin'),
        jobTitle: 'Administrador General',
        active: true,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'tenants', defaultTenantId), defaultTenant);
      batch.set(doc(db, 'users', fbUser.uid), adminUser, { merge: true });
      await batch.commit();
      await seedSampleClinicalData(defaultTenantId, adminUser);
      return adminUser;
    }

    const syncedAdmin: AppUser = {
      uid: fbUser.uid,
      email: cleanEmail,
      fullName: existing?.fullName || fbUser.displayName || 'Dirección General',
      phone: fbUser.phoneNumber || existing?.phone || '',
      authProvider: 'google',
      role: 'admin',
      tenantIds: Array.from(new Set([...(existing?.tenantIds || []), ...allTenantIds])),
      linkedResidentIds: existing?.linkedResidentIds || [],
      permissions: buildRoleDefaultPermissions('admin'),
      jobTitle: existing?.jobTitle || 'Administrador General',
      active: true,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    await setDoc(doc(db, 'users', fbUser.uid), syncedAdmin, { merge: true });
    return syncedAdmin;
  }

  // 2. Perfil ya existente en users/{uid}
  const existing = await getUserProfile(fbUser.uid);
  if (existing) {
    return existing;
  }

  // 3. Reclamar invitación pendiente por Correo Google o Teléfono Móvil (creada en Gestión de Usuarios o en Ficha de Residente)
  const candidateInviteIds: string[] = [];
  if (cleanEmail) {
    candidateInviteIds.push(`email_${cleanEmail}`);
  }
  if (fbUser.phoneNumber) {
    candidateInviteIds.push(`phone_${fbUser.phoneNumber.trim()}`);
  }

  for (const invId of candidateInviteIds) {
    try {
      const invSnap = await getDoc(doc(db, 'userInvites', invId));
      if (!invSnap.exists()) continue;
      const inv = { id: invSnap.id, ...(invSnap.data() as Omit<UserInvite, 'id'>) };
      if (inv.status !== 'pending') continue;

      const now = Date.now();
      const resolvedTenantIds =
        inv.tenantIds && inv.tenantIds.length > 0 ? inv.tenantIds : [inv.tenantId];

      const newUser: AppUser = {
        uid: fbUser.uid,
        email: cleanEmail || (inv.email || '').toLowerCase(),
        fullName: inv.fullName || fbUser.displayName || 'Usuario AsiloCare',
        phone: fbUser.phoneNumber || inv.phone || '',
        authProvider: fbUser.phoneNumber ? 'phone' : 'google',
        claimedInviteId: inv.id,
        role: inv.role,
        tenantIds: resolvedTenantIds,
        linkedResidentIds: inv.role === 'family' ? inv.linkedResidentIds || [] : [],
        permissions: inv.permissions || buildRoleDefaultPermissions(inv.role),
        jobTitle: inv.jobTitle || '',
        active: true,
        createdAt: now,
        updatedAt: now,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'users', fbUser.uid), newUser);
      batch.update(doc(db, 'userInvites', inv.id), {
        status: 'claimed',
        claimedBy: fbUser.uid,
      });
      await batch.commit();
      return newUser;
    } catch {
      // Continuar probando siguiente identificador
    }
  }

  return null;
}

// =========================================================
// Residencias del Asilo (Multi-residencia interna)
// =========================================================

export async function getTenantsForUser(user: AppUser): Promise<Tenant[]> {
  if (user.email?.toLowerCase() === SUPER_ADMIN_EMAIL) {
    const snap = await getDocs(collection(db, 'tenants'));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Tenant, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  const tenantIds = user.tenantIds || [];
  if (!tenantIds.length) return [];
  const results = await Promise.all(
    tenantIds.map(async (tid) => {
      try {
        const snap = await getDoc(doc(db, 'tenants', tid));
        if (snap.exists()) {
          return { id: snap.id, ...(snap.data() as Omit<Tenant, 'id'>) };
        }
      } catch {
        // Ignorar residencia sin acceso
      }
      return null;
    })
  );
  return results.filter((t): t is Tenant => t !== null);
}

export function subscribeTenant(tenantId: string, cb: (tenant: Tenant | null) => void): Unsubscribe {
  return onSnapshot(doc(db, 'tenants', tenantId), (snap) => {
    if (!snap.exists()) {
      cb(null);
      return;
    }
    cb({ id: snap.id, ...(snap.data() as Omit<Tenant, 'id'>) });
  });
}

export async function updateTenantSettings(
  tenantId: string,
  updates: Partial<Omit<Tenant, 'id' | 'createdAt'>>
) {
  await updateDoc(doc(db, 'tenants', tenantId), {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function createAdditionalTenantForAdmin(
  adminUser: AppUser,
  data: { name: string; code: string; address: string; phone: string; email: string; capacity: number }
): Promise<Tenant> {
  const now = Date.now();
  const slug = data.code
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  const tenantId = `${slug || 'residencia'}-${Math.random().toString(36).slice(2, 6)}`;

  const tenant: Tenant = {
    id: tenantId,
    name: data.name.trim(),
    code: slug.toUpperCase() || 'SEDE',
    address: data.address.trim(),
    phone: data.phone.trim(),
    email: data.email.trim(),
    capacity: data.capacity || 30,
    subscriptionStatus: 'active',
    ownerUid: adminUser.uid,
    settings: DEFAULT_TENANT_SETTINGS,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(doc(db, 'tenants', tenantId), tenant);
  await updateDoc(doc(db, 'users', adminUser.uid), {
    tenantIds: arrayUnion(tenantId),
    updatedAt: now,
  });

  return tenant;
}

// =========================================================
// Gestión Independiente de Usuarios, Residencias y Permisos
// =========================================================

export function subscribeOrganizationUsers(
  accessibleTenantIds: string[],
  cb: (users: AppUser[]) => void
): Unsubscribe {
  if (!accessibleTenantIds.length) {
    cb([]);
    return () => {};
  }
  const q =
    accessibleTenantIds.length <= 10
      ? query(collection(db, 'users'), where('tenantIds', 'array-contains-any', accessibleTenantIds))
      : collection(db, 'users');

  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => ({ uid: d.id, ...(d.data() as Omit<AppUser, 'uid'>) }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    cb(list);
  });
}

export function subscribeOrganizationInvites(
  accessibleTenantIds: string[],
  cb: (invites: UserInvite[]) => void
): Unsubscribe {
  if (!accessibleTenantIds.length) {
    cb([]);
    return () => {};
  }
  const q = query(collection(db, 'userInvites'));
  return onSnapshot(q, (snap) => {
    const allowedSet = new Set(accessibleTenantIds);
    const list = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<UserInvite, 'id'>) }))
      .filter(
        (inv) =>
          inv.status === 'pending' &&
          (allowedSet.has(inv.tenantId) || (inv.tenantIds || []).some((tid) => allowedSet.has(tid)))
      )
      .sort((a, b) => b.createdAt - a.createdAt);
    cb(list);
  });
}

export async function createUserInviteInTenant(params: {
  inviteMethod: 'google' | 'phone';
  email?: string;
  phone?: string;
  fullName: string;
  role: UserRole;
  tenantIds: string[];
  primaryTenantName: string;
  permissions: ModulePermissionsMap;
  linkedResidentIds?: string[];
  jobTitle?: string;
  authorUid: string;
}): Promise<UserInvite> {
  const now = Date.now();
  const cleanEmail = params.email?.trim().toLowerCase() || '';
  const cleanPhone = params.phone?.trim() || '';

  if (!params.tenantIds.length) {
    throw new Error('Selecciona al menos una residencia para este usuario.');
  }

  const inviteId =
    params.inviteMethod === 'google' ? `email_${cleanEmail}` : `phone_${cleanPhone}`;

  if (params.inviteMethod === 'google' && !cleanEmail) {
    throw new Error('Ingresa el correo de la cuenta de Google del usuario.');
  }
  if (params.inviteMethod === 'phone' && cleanPhone.length < 10) {
    throw new Error('Ingresa un número de teléfono móvil válido con lada internacional.');
  }

  // Verificar si ya existe un usuario activo con ese correo o teléfono para actualizarlo directamente
  const usersRef = collection(db, 'users');
  const existingUserSnap =
    params.inviteMethod === 'google'
      ? await getDocs(query(usersRef, where('email', '==', cleanEmail), limit(1)))
      : await getDocs(query(usersRef, where('phone', '==', cleanPhone), limit(1)));

  if (!existingUserSnap.empty) {
    const existingDoc = existingUserSnap.docs[0];
    await updateDoc(existingDoc.ref, {
      fullName: params.fullName.trim(),
      role: params.role,
      tenantIds: params.tenantIds,
      permissions: params.permissions,
      linkedResidentIds: params.role === 'family' ? params.linkedResidentIds || [] : [],
      jobTitle: params.jobTitle?.trim() || '',
      active: true,
      updatedAt: now,
    });
  }

  const linkedIds = params.role === 'family' ? params.linkedResidentIds || [] : [];
  const payload: Omit<UserInvite, 'id'> = {
    tenantId: params.tenantIds[0],
    tenantIds: params.tenantIds,
    tenantName: params.primaryTenantName,
    inviteMethod: params.inviteMethod,
    email: cleanEmail,
    phone: cleanPhone,
    fullName: params.fullName.trim(),
    role: params.role,
    linkedResidentIds: linkedIds,
    permissions: params.permissions,
    jobTitle: params.jobTitle?.trim() || '',
    status: existingUserSnap.empty ? 'pending' : 'claimed',
    createdBy: params.authorUid,
    createdAt: now,
  };

  await setDoc(doc(db, 'userInvites', inviteId), payload, { merge: true });
  return { id: inviteId, ...payload };
}

export async function updateUserAccessAndPermissions(params: {
  targetUser: AppUser;
  role: UserRole;
  tenantIds: string[];
  permissions: ModulePermissionsMap;
  linkedResidentIds: string[];
  active: boolean;
  jobTitle?: string;
}) {
  if (!params.tenantIds.length) {
    throw new Error('El usuario debe conservar acceso al menos a una residencia.');
  }
  const now = Date.now();
  await updateDoc(doc(db, 'users', params.targetUser.uid), {
    role: params.role,
    tenantIds: params.tenantIds,
    permissions: params.permissions,
    linkedResidentIds: params.role === 'family' ? params.linkedResidentIds : [],
    active: params.active,
    jobTitle: params.jobTitle ?? params.targetUser.jobTitle ?? '',
    updatedAt: now,
  });
}

export async function deleteUserInvite(inviteId: string) {
  await deleteDoc(doc(db, 'userInvites', inviteId));
}

// =========================================================
// Adultos Mayores y Vinculación Directa de Correos/Teléfonos Familiares
// =========================================================

export function subscribeResidents(
  tenantId: string,
  user: AppUser,
  cb: (residents: Resident[]) => void
): Unsubscribe {
  if (user.role === 'family') {
    const linkedIds = user.linkedResidentIds || [];
    const userTenants = user.tenantIds?.length ? user.tenantIds : [tenantId];
    if (linkedIds.length === 0) {
      cb([]);
      return () => {};
    }

    // Buscar los adultos mayores vinculados en cualquiera de las residencias asignadas al familiar
    const map = new Map<string, Resident>();
    const unsubs: Unsubscribe[] = [];

    for (const tid of userTenants) {
      for (const resId of linkedIds) {
        const key = `${tid}_${resId}`;
        unsubs.push(
          onSnapshot(
            doc(db, 'tenants', tid, 'residents', resId),
            (snap) => {
              if (snap.exists()) {
                map.set(key, { id: snap.id, ...(snap.data() as Omit<Resident, 'id'>) });
              } else {
                map.delete(key);
              }
              cb(Array.from(map.values()).sort((a, b) => a.fullName.localeCompare(b.fullName)));
            },
            () => {
              map.delete(key);
              cb(Array.from(map.values()));
            }
          )
        );
      }
    }
    return () => unsubs.forEach((u) => u());
  }

  const colRef = collection(db, 'tenants', tenantId, 'residents');
  return onSnapshot(colRef, (snap) => {
    const list = snap.docs
      .map((d) => {
        const data = d.data() as Omit<Resident, 'id'>;
        return {
          id: d.id,
          ...data,
          tenantId: data.tenantId || tenantId,
        };
      })
      .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
    cb(list);
  });
}

async function syncFamilyIdentityForResident(params: {
  mode: 'add' | 'remove';
  inviteMethod: 'google' | 'phone';
  identifier: string;
  tenantId: string;
  tenantName: string;
  residentId: string;
  residentName: string;
  authorUid: string;
}) {
  const cleanId =
    params.inviteMethod === 'google'
      ? params.identifier.trim().toLowerCase()
      : params.identifier.trim();
  if (!cleanId) return;

  const inviteDocId =
    params.inviteMethod === 'google' ? `email_${cleanId}` : `phone_${cleanId}`;
  const now = Date.now();

  // 1. Si ya existe un usuario autenticado con ese correo o teléfono y es rol family, actualizar en vivo
  const usersRef = collection(db, 'users');
  const existingUsers =
    params.inviteMethod === 'google'
      ? await getDocs(query(usersRef, where('email', '==', cleanId), limit(1)))
      : await getDocs(query(usersRef, where('phone', '==', cleanId), limit(1)));

  if (!existingUsers.empty) {
    const userSnap = existingUsers.docs[0];
    const uData = userSnap.data() as Omit<AppUser, 'uid'>;
    if (uData.role === 'family') {
      if (params.mode === 'add') {
        await updateDoc(userSnap.ref, {
          tenantIds: arrayUnion(params.tenantId),
          linkedResidentIds: arrayUnion(params.residentId),
          updatedAt: now,
        });
      } else {
        await updateDoc(userSnap.ref, {
          linkedResidentIds: arrayRemove(params.residentId),
          updatedAt: now,
        });
      }
      return;
    }
    // Si el correo/celular pertenece a un admin o staff existente, no sobreescribir su rol operativo
    return;
  }

  // 2. Gestionar invitación automática en userInvites para cuando el familiar inicie sesión
  const invRef = doc(db, 'userInvites', inviteDocId);
  const invSnap = await getDoc(invRef);

  if (params.mode === 'add') {
    if (invSnap.exists()) {
      const prev = invSnap.data() as Omit<UserInvite, 'id'>;
      if (prev.role === 'family') {
        const mergedTenants = Array.from(
          new Set([...(prev.tenantIds || [prev.tenantId]), params.tenantId])
        );
        const mergedResidents = Array.from(
          new Set([...(prev.linkedResidentIds || []), params.residentId])
        );
        await updateDoc(invRef, {
          tenantIds: mergedTenants,
          linkedResidentIds: mergedResidents,
          status: 'pending',
        });
      }
    } else {
      const newInvite: Omit<UserInvite, 'id'> = {
        tenantId: params.tenantId,
        tenantIds: [params.tenantId],
        tenantName: params.tenantName,
        inviteMethod: params.inviteMethod,
        email: params.inviteMethod === 'google' ? cleanId : '',
        phone: params.inviteMethod === 'phone' ? cleanId : '',
        fullName: `Familiar de ${params.residentName}`,
        role: 'family',
        linkedResidentIds: [params.residentId],
        permissions: buildRoleDefaultPermissions('family'),
        jobTitle: 'Familiar Autorizado',
        status: 'pending',
        createdBy: params.authorUid,
        createdAt: now,
      };
      await setDoc(invRef, newInvite);
    }
  } else if (invSnap.exists()) {
    const prev = invSnap.data() as Omit<UserInvite, 'id'>;
    if (prev.role === 'family') {
      const remaining = (prev.linkedResidentIds || []).filter((id) => id !== params.residentId);
      if (remaining.length === 0) {
        await deleteDoc(invRef);
      } else {
        await updateDoc(invRef, { linkedResidentIds: remaining });
      }
    }
  }
}

export async function saveResident(params: {
  tenantId: string;
  tenantName: string;
  data: Omit<Resident, 'id' | 'tenantId' | 'createdAt' | 'updatedAt'>;
  authorUid: string;
  existingResident?: Resident;
}): Promise<string> {
  const now = Date.now();
  const cleanEmails = Array.from(
    new Set((params.data.familyAccessEmails || []).map((e) => e.trim().toLowerCase()).filter(Boolean))
  );
  const cleanPhones = Array.from(
    new Set((params.data.familyAccessPhones || []).map((p) => p.trim()).filter(Boolean))
  );

  let residentId = params.existingResident?.id;

  // Si se cambió de residencia al editar un residente, mover su ficha a la nueva residencia
  if (params.existingResident && params.existingResident.tenantId !== params.tenantId) {
    const newRef = doc(
      db,
      'tenants',
      params.tenantId,
      'residents',
      params.existingResident.id
    );
    await setDoc(newRef, {
      ...params.data,
      familyAccessEmails: cleanEmails,
      familyAccessPhones: cleanPhones,
      tenantId: params.tenantId,
      createdAt: params.existingResident.createdAt,
      updatedAt: now,
    });
    await deleteDoc(
      doc(db, 'tenants', params.existingResident.tenantId, 'residents', params.existingResident.id)
    );
    residentId = params.existingResident.id;
  } else if (residentId) {
    await updateDoc(doc(db, 'tenants', params.tenantId, 'residents', residentId), {
      ...params.data,
      familyAccessEmails: cleanEmails,
      familyAccessPhones: cleanPhones,
      tenantId: params.tenantId,
      updatedAt: now,
    });
  } else {
    const docRef = await addDoc(collection(db, 'tenants', params.tenantId, 'residents'), {
      ...params.data,
      familyAccessEmails: cleanEmails,
      familyAccessPhones: cleanPhones,
      tenantId: params.tenantId,
      createdAt: now,
      updatedAt: now,
    });
    residentId = docRef.id;
  }

  // Sincronizar accesos de correos y teléfonos al apartado del paciente
  const prevEmails = new Set(params.existingResident?.familyAccessEmails || []);
  const prevPhones = new Set(params.existingResident?.familyAccessPhones || []);
  const nextEmails = new Set(cleanEmails);
  const nextPhones = new Set(cleanPhones);

  for (const email of nextEmails) {
    await syncFamilyIdentityForResident({
      mode: 'add',
      inviteMethod: 'google',
      identifier: email,
      tenantId: params.tenantId,
      tenantName: params.tenantName,
      residentId,
      residentName: params.data.fullName,
      authorUid: params.authorUid,
    });
  }
  for (const email of prevEmails) {
    if (!nextEmails.has(email)) {
      await syncFamilyIdentityForResident({
        mode: 'remove',
        inviteMethod: 'google',
        identifier: email,
        tenantId: params.tenantId,
        tenantName: params.tenantName,
        residentId,
        residentName: params.data.fullName,
        authorUid: params.authorUid,
      });
    }
  }

  for (const phone of nextPhones) {
    await syncFamilyIdentityForResident({
      mode: 'add',
      inviteMethod: 'phone',
      identifier: phone,
      tenantId: params.tenantId,
      tenantName: params.tenantName,
      residentId,
      residentName: params.data.fullName,
      authorUid: params.authorUid,
    });
  }
  for (const phone of prevPhones) {
    if (!nextPhones.has(phone)) {
      await syncFamilyIdentityForResident({
        mode: 'remove',
        inviteMethod: 'phone',
        identifier: phone,
        tenantId: params.tenantId,
        tenantName: params.tenantName,
        residentId,
        residentName: params.data.fullName,
        authorUid: params.authorUid,
      });
    }
  }

  return residentId;
}

// =========================================================
// Signos Vitales y Evaluación de Rango Clínico
// =========================================================

export function evaluateVitalOutOfRange(
  vital: Pick<VitalRecord, 'systolic' | 'diastolic' | 'heartRate' | 'glucose' | 'temperature'>,
  settings: TenantSettings = DEFAULT_TENANT_SETTINGS
): { isOutOfRange: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const r = settings.vitalRanges;

  if (vital.systolic < r.systolic.min || vital.systolic > r.systolic.max) {
    reasons.push(`Sistólica ${vital.systolic} mmHg`);
  }
  if (vital.diastolic < r.diastolic.min || vital.diastolic > r.diastolic.max) {
    reasons.push(`Diastólica ${vital.diastolic} mmHg`);
  }
  if (vital.heartRate < r.heartRate.min || vital.heartRate > r.heartRate.max) {
    reasons.push(`FC ${vital.heartRate} lpm`);
  }
  if (vital.glucose != null && (vital.glucose < r.glucose.min || vital.glucose > r.glucose.max)) {
    reasons.push(`Glucosa ${vital.glucose} mg/dL`);
  }
  if (vital.temperature < r.temperature.min || vital.temperature > r.temperature.max) {
    reasons.push(`Temp ${vital.temperature.toFixed(1)} °C`);
  }

  return { isOutOfRange: reasons.length > 0, reasons };
}

export function subscribeVitals(
  tenantId: string,
  residentId: string | null,
  cb: (vitals: VitalRecord[]) => void
): Unsubscribe {
  const colRef = collection(db, 'tenants', tenantId, 'vitals');
  const q = residentId
    ? query(colRef, where('residentId', '==', residentId))
    : query(colRef, orderBy('recordedAt', 'desc'), limit(200));

  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<VitalRecord, 'id'>) }))
      .sort((a, b) => b.recordedAt - a.recordedAt);
    cb(list);
  });
}

export async function recordVitalSigns(params: {
  tenantId: string;
  resident: Resident;
  systolic: number;
  diastolic: number;
  heartRate: number;
  glucose?: number | null;
  glucoseContext?: VitalRecord['glucoseContext'];
  temperature: number;
  spo2?: number | null;
  weight?: number | null;
  notes?: string;
  author: AppUser;
  settings?: TenantSettings;
  notifyFamilyIfAlert?: boolean;
}) {
  const now = Date.now();
  const evalResult = evaluateVitalOutOfRange(
    {
      systolic: params.systolic,
      diastolic: params.diastolic,
      heartRate: params.heartRate,
      glucose: params.glucose,
      temperature: params.temperature,
    },
    params.settings || DEFAULT_TENANT_SETTINGS
  );

  const payload: Omit<VitalRecord, 'id'> = {
    tenantId: params.tenantId,
    residentId: params.resident.id,
    residentName: params.resident.fullName,
    systolic: params.systolic,
    diastolic: params.diastolic,
    heartRate: params.heartRate,
    glucose: params.glucose ?? null,
    glucoseContext: params.glucoseContext || 'random',
    temperature: params.temperature,
    spo2: params.spo2 ?? null,
    weight: params.weight ?? null,
    notes: params.notes?.trim() || '',
    isOutOfRange: evalResult.isOutOfRange,
    recordedAt: now,
    recordedBy: params.author.uid,
    recordedByName: params.author.fullName,
  };

  await addDoc(collection(db, 'tenants', params.tenantId, 'vitals'), payload);

  if (evalResult.isOutOfRange) {
    await createNotification({
      tenantId: params.tenantId,
      residentId: params.resident.id,
      residentName: params.resident.fullName,
      targetAudience: 'staff_and_admin',
      targetUserIds: [],
      type: 'vitals_alert',
      severity: 'critical',
      title: `Alerta de signos vitales · ${params.resident.fullName}`,
      body: `Valores fuera de rango (${evalResult.reasons.join(', ')}). Hab. ${params.resident.roomNumber}.`,
      author: params.author,
    });

    if (params.notifyFamilyIfAlert) {
      await createNotification({
        tenantId: params.tenantId,
        residentId: params.resident.id,
        residentName: params.resident.fullName,
        targetAudience: 'linked_family',
        targetUserIds: params.resident.familyUserIds || [],
        type: 'vitals_alert',
        severity: 'warning',
        title: `Seguimiento clínico de ${params.resident.preferredName || params.resident.fullName}`,
        body: `Enfermería registró signos en observación (${evalResult.reasons.join(', ')}) y mantiene monitoreo cercano.`,
        author: params.author,
      });
    }
  }
}

// =========================================================
// Medicamentos, Inventario y Kardex de Administración
// =========================================================

export function subscribeMedications(
  tenantId: string,
  residentId: string | null,
  cb: (meds: Medication[]) => void
): Unsubscribe {
  const colRef = collection(db, 'tenants', tenantId, 'medications');
  const q = residentId ? query(colRef, where('residentId', '==', residentId)) : colRef;
  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => {
        const data = d.data() as Omit<Medication, 'id'>;
        return { id: d.id, ...data, tenantId: data.tenantId || tenantId };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    cb(list);
  });
}

export function subscribeMedicationLogs(
  tenantId: string,
  residentId: string | null,
  cb: (logs: MedicationLog[]) => void
): Unsubscribe {
  const colRef = collection(db, 'tenants', tenantId, 'medicationLogs');
  const q = residentId
    ? query(colRef, where('residentId', '==', residentId))
    : query(colRef, orderBy('administeredAt', 'desc'), limit(120));

  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => {
        const data = d.data() as Omit<MedicationLog, 'id'>;
        return { id: d.id, ...data, tenantId: data.tenantId || tenantId };
      })
      .sort((a, b) => b.administeredAt - a.administeredAt);
    cb(list);
  });
}

export async function saveMedication(
  tenantId: string,
  data: Omit<Medication, 'id' | 'tenantId' | 'updatedAt'>,
  medicationId?: string
) {
  const now = Date.now();
  if (medicationId) {
    await updateDoc(doc(db, 'tenants', tenantId, 'medications', medicationId), {
      ...data,
      tenantId,
      updatedAt: now,
    });
    return medicationId;
  }
  const ref = await addDoc(collection(db, 'tenants', tenantId, 'medications'), {
    ...data,
    tenantId,
    updatedAt: now,
  });
  return ref.id;
}

export type LogisticsUrgency =
  | 'out_of_stock'
  | 'critical'
  | 'reorder_now'
  | 'upcoming'
  | 'healthy';

export interface MedicationForecast {
  unitsPerDose: number;
  unitsPerBox: number;
  leadTimeDays: number;
  dosesPerDayScheduled: number;
  scheduledDailyUnits: number;
  observedDailyUnits: number;
  effectiveDailyUnits: number;
  monthlyUnits: number;
  daysRemaining: number | null;
  depletionDateMs: number | null;
  reorderDateMs: number | null;
  urgency: LogisticsUrgency;
  unitsNeededForCycle: number;
  boxesNeededForCycle: number;
}

function estimateDosesPerDayFromFrequency(frequency: string, scheduleTimes: string[]): number {
  if (scheduleTimes && scheduleTimes.length > 0) {
    return scheduleTimes.length;
  }
  const f = (frequency || '').toLowerCase();
  if (f.includes('prn') || f.includes('razón necesaria') || f.includes('dolor') || f.includes('eventual')) {
    return 0;
  }
  if (f.includes('4 h')) return 6;
  if (f.includes('6 h')) return 4;
  if (f.includes('8 h')) return 3;
  if (f.includes('12 h')) return 2;
  if (f.includes('24 h') || f.includes('diari') || f.includes('cada día') || f.includes('1 por día')) {
    return 1;
  }
  // Higiene / insumos: "Cada N días"
  const everyN = f.match(/cada\s+(\d+)\s*d[ií]as?/);
  if (everyN) {
    const n = Number(everyN[1]);
    return n > 0 ? 1 / n : 0;
  }
  if (f.includes('semana') || f.includes('7 d')) return 1 / 7;
  if (f.includes('quincena') || f.includes('15 d')) return 1 / 15;
  if (f.includes('mes') || f.includes('30 d')) return 1 / 30;
  return 1;
}

export function getInventoryCategory(med: Pick<Medication, 'category'>): 'medication' | 'hygiene' {
  return med.category === 'hygiene' ? 'hygiene' : 'medication';
}

export function calculateMedicationForecast(
  med: Medication,
  logs: MedicationLog[],
  targetCycleDays = 30,
  now = Date.now()
): MedicationForecast {
  const unitsPerDose = med.unitsPerDose && med.unitsPerDose > 0 ? med.unitsPerDose : 1;
  const unitsPerBox = med.unitsPerBox && med.unitsPerBox > 0 ? med.unitsPerBox : 30;
  const leadTimeDays =
    med.leadTimeDays != null && med.leadTimeDays >= 1 ? med.leadTimeDays : 5;

  const dosesPerDayScheduled = estimateDosesPerDayFromFrequency(
    med.frequency,
    med.scheduleTimes
  );
  const fromSchedule = Number((dosesPerDayScheduled * unitsPerDose).toFixed(2));
  const fromEstimate =
    med.estimatedDailyUnits != null && med.estimatedDailyUnits > 0
      ? Number(med.estimatedDailyUnits.toFixed(2))
      : 0;
  const scheduledDailyUnits = Math.max(fromSchedule, fromEstimate);

  // Consumo real observado en últimos 14 días (si existen suficientes registros históricos)
  const windowMs = 14 * 86_400_000;
  const recentAdminLogs = logs.filter(
    (l) =>
      l.medicationId === med.id &&
      l.status === 'administered' &&
      l.administeredAt >= now - windowMs
  );

  let observedDailyUnits = 0;
  if (recentAdminLogs.length >= 2) {
    const oldest = Math.min(...recentAdminLogs.map((l) => l.administeredAt));
    const spanDays = Math.max(1, (now - oldest) / 86_400_000);
    if (spanDays >= 0.75) {
      const consumedSum = recentAdminLogs.reduce(
        (acc, l) => acc + (l.unitsConsumed && l.unitsConsumed > 0 ? l.unitsConsumed : unitsPerDose),
        0
      );
      observedDailyUnits = Number((consumedSum / spanDays).toFixed(2));
    }
  }

  const effectiveDailyUnits =
    scheduledDailyUnits > 0
      ? Math.max(scheduledDailyUnits, observedDailyUnits)
      : observedDailyUnits;

  const monthlyUnits = Math.ceil(effectiveDailyUnits * 30);

  const daysRemaining =
    effectiveDailyUnits > 0
      ? Math.max(0, Number((med.stockCount / effectiveDailyUnits).toFixed(1)))
      : null;

  const depletionDateMs =
    daysRemaining != null ? Math.round(now + daysRemaining * 86_400_000) : null;

  const reorderDateMs =
    depletionDateMs != null ? Math.round(depletionDateMs - leadTimeDays * 86_400_000) : null;

  let urgency: LogisticsUrgency = 'healthy';
  if (med.stockCount <= 0) {
    urgency = 'out_of_stock';
  } else if (daysRemaining != null && daysRemaining <= 2) {
    urgency = 'critical';
  } else if (
    (daysRemaining != null && daysRemaining <= leadTimeDays) ||
    med.stockCount <= med.reorderThreshold
  ) {
    urgency = 'reorder_now';
  } else if (daysRemaining != null && daysRemaining <= leadTimeDays + 7) {
    urgency = 'upcoming';
  }

  const rawUnitsNeeded =
    effectiveDailyUnits > 0
      ? Math.ceil(effectiveDailyUnits * targetCycleDays - med.stockCount)
      : Math.ceil(med.reorderThreshold * 2 - med.stockCount);

  const unitsNeededForCycle = Math.max(0, rawUnitsNeeded);
  const boxesNeededForCycle =
    unitsNeededForCycle > 0 ? Math.max(1, Math.ceil(unitsNeededForCycle / unitsPerBox)) : 0;

  return {
    unitsPerDose,
    unitsPerBox,
    leadTimeDays,
    dosesPerDayScheduled,
    scheduledDailyUnits,
    observedDailyUnits,
    effectiveDailyUnits,
    monthlyUnits,
    daysRemaining,
    depletionDateMs,
    reorderDateMs,
    urgency,
    unitsNeededForCycle,
    boxesNeededForCycle,
  };
}

export async function logMedicationAdministration(params: {
  tenantId: string;
  medication: Medication;
  scheduledTime: string;
  status: MedicationLog['status'];
  notes?: string;
  author: AppUser;
  residentFamilyIds?: string[];
}) {
  const now = Date.now();
  const doseUnits =
    params.medication.unitsPerDose && params.medication.unitsPerDose > 0
      ? params.medication.unitsPerDose
      : 1;
  const nextStock =
    params.status === 'administered'
      ? Math.max(0, Number((params.medication.stockCount - doseUnits).toFixed(2)))
      : params.medication.stockCount;

  const batch = writeBatch(db);
  const logRef = doc(collection(db, 'tenants', params.tenantId, 'medicationLogs'));
  batch.set(logRef, {
    tenantId: params.tenantId,
    residentId: params.medication.residentId,
    residentName: params.medication.residentName,
    medicationId: params.medication.id,
    medicationName: params.medication.name,
    dosage: params.medication.dosage,
    scheduledTime: params.scheduledTime,
    unitsConsumed: params.status === 'administered' ? doseUnits : 0,
    status: params.status,
    notes: params.notes?.trim() || '',
    administeredAt: now,
    administeredBy: params.author.uid,
    administeredByName: params.author.fullName,
  } satisfies Omit<MedicationLog, 'id'>);

  if (params.status === 'administered') {
    batch.update(doc(db, 'tenants', params.tenantId, 'medications', params.medication.id), {
      stockCount: nextStock,
      updatedAt: now,
    });
  }

  await batch.commit();

  const dailyConsumption =
    estimateDosesPerDayFromFrequency(
      params.medication.frequency,
      params.medication.scheduleTimes
    ) * doseUnits;
  const leadDays = params.medication.leadTimeDays ?? 5;
  const prevDaysLeft =
    dailyConsumption > 0 ? params.medication.stockCount / dailyConsumption : Infinity;
  const nextDaysLeft = dailyConsumption > 0 ? nextStock / dailyConsumption : Infinity;

  const crossedLeadThreshold = nextDaysLeft <= leadDays && prevDaysLeft > leadDays;
  const crossedUnitThreshold =
    nextStock <= params.medication.reorderThreshold &&
    params.medication.stockCount > params.medication.reorderThreshold;

  // Solo avisa al personal interno; el familiar recibe UNA lista consolidada cuando enfermería lo solicita
  if (params.status === 'administered' && (crossedLeadThreshold || crossedUnitThreshold)) {
    const daysText = Number.isFinite(nextDaysLeft)
      ? ` (~${Math.max(0, Math.round(nextDaysLeft))} días de cobertura)`
      : '';
    const kindLabel =
      getInventoryCategory(params.medication) === 'hygiene' ? 'insumo de higiene' : 'medicamento';

    await createNotification({
      tenantId: params.tenantId,
      residentId: params.medication.residentId,
      residentName: params.medication.residentName,
      targetAudience: 'staff_and_admin',
      targetUserIds: [],
      type: 'medication',
      severity: 'warning',
      title: `Alerta logística · ${params.medication.name}`,
      body: `Quedan ${nextStock} ${params.medication.unit}${daysText} de ${kindLabel} para ${params.medication.residentName}. Usa Inventario para enviar la lista consolidada al familiar.`,
      author: params.author,
    });
  }
}

export async function restockMedication(
  tenantId: string,
  medicationId: string,
  unitsDeltaOrTarget: number,
  currentStock: number,
  mode: 'add' | 'set' = 'add'
) {
  const now = Date.now();
  const nextStock =
    mode === 'set'
      ? Math.max(0, Number(unitsDeltaOrTarget.toFixed(2)))
      : Math.max(0, Number((currentStock + unitsDeltaOrTarget).toFixed(2)));

  await updateDoc(doc(db, 'tenants', tenantId, 'medications', medicationId), {
    stockCount: nextStock,
    lastRestockedAt: now,
    lastRestockedUnits:
      mode === 'add' ? unitsDeltaOrTarget : Math.max(0, nextStock - currentStock),
    updatedAt: now,
  });
}

export async function sendMedicationRestockRequest(params: {
  tenantId: string;
  medication: Medication;
  forecast: MedicationForecast;
  residentFamilyIds: string[];
  author: AppUser;
}) {
  // Compatibilidad: redirige a la notificación consolidada de un solo ítem
  await sendConsolidatedFamilyRestockRequest({
    tenantId: params.tenantId,
    residentId: params.medication.residentId,
    residentName: params.medication.residentName,
    residentFamilyIds: params.residentFamilyIds,
    author: params.author,
    items: [{ medication: params.medication, forecast: params.forecast }],
  });
}

export async function sendConsolidatedFamilyRestockRequest(params: {
  tenantId: string;
  residentId: string;
  residentName: string;
  residentFamilyIds: string[];
  author: AppUser;
  items: Array<{ medication: Medication; forecast: MedicationForecast }>;
}) {
  if (!params.items.length) {
    throw new Error('No hay insumos pendientes para solicitar al familiar.');
  }

  const sorted = [...params.items].sort((a, b) => {
    const order: Record<LogisticsUrgency, number> = {
      out_of_stock: 0,
      critical: 1,
      reorder_now: 2,
      upcoming: 3,
      healthy: 4,
    };
    return order[a.forecast.urgency] - order[b.forecast.urgency];
  });

  const lines = sorted.map((entry, idx) => {
    const cat = getInventoryCategory(entry.medication) === 'hygiene' ? 'Higiene' : 'Medicamento';
    const detail =
      entry.medication.dosage && entry.medication.dosage !== '—'
        ? ` (${entry.medication.dosage})`
        : '';
    const depletion = entry.forecast.depletionDateMs
      ? new Date(entry.forecast.depletionDateMs).toLocaleDateString('es-MX', {
          day: 'numeric',
          month: 'short',
        })
      : 'próximos días';
    const suggest =
      entry.forecast.unitsNeededForCycle > 0
        ? ` · llevar ~${entry.forecast.unitsNeededForCycle} ${entry.medication.unit}` +
          (entry.forecast.boxesNeededForCycle > 0
            ? ` (${entry.forecast.boxesNeededForCycle} caja/pack)`
            : '')
        : '';
    return `${idx + 1}. [${cat}] ${entry.medication.name}${detail}: quedan ${entry.medication.stockCount} ${entry.medication.unit}, se agota ~${depletion}${suggest}`;
  });

  const medCount = sorted.filter((i) => getInventoryCategory(i.medication) === 'medication').length;
  const hygieneCount = sorted.length - medCount;
  const worst = sorted[0].forecast.urgency;
  const severity: 'critical' | 'warning' | 'info' =
    worst === 'out_of_stock' || worst === 'critical' ? 'critical' : 'warning';

  const summaryParts: string[] = [];
  if (medCount > 0) summaryParts.push(`${medCount} medicamento(s)`);
  if (hygieneCount > 0) summaryParts.push(`${hygieneCount} de higiene`);

  await createNotification({
    tenantId: params.tenantId,
    residentId: params.residentId,
    residentName: params.residentName,
    targetAudience: 'linked_family',
    targetUserIds: params.residentFamilyIds,
    type: 'medication',
    severity,
    title: `Lista de resurtido · ${params.residentName} (${sorted.length} ítems)`,
    body: `Para ${params.residentName} se solicita reabastecer ${summaryParts.join(' y ')} en una sola entrega:\n${lines.join('\n')}`,
    author: params.author,
  });
}

/** Registra salida/consumo de un insumo de higiene (o medicamento) sin kardex clínico horario */
export async function recordSupplyUsage(params: {
  tenantId: string;
  item: Medication;
  unitsUsed: number;
  notes?: string;
  author: AppUser;
}) {
  const units = Math.max(0.25, Number(params.unitsUsed) || 1);
  const now = Date.now();
  const nextStock = Math.max(0, Number((params.item.stockCount - units).toFixed(2)));

  const batch = writeBatch(db);
  const logRef = doc(collection(db, 'tenants', params.tenantId, 'medicationLogs'));
  batch.set(logRef, {
    tenantId: params.tenantId,
    residentId: params.item.residentId,
    residentName: params.item.residentName,
    medicationId: params.item.id,
    medicationName: params.item.name,
    dosage: params.item.dosage || '—',
    scheduledTime: 'Consumo / salida de inventario',
    unitsConsumed: units,
    status: 'administered',
    notes: params.notes?.trim() || 'Salida de inventario registrada',
    administeredAt: now,
    administeredBy: params.author.uid,
    administeredByName: params.author.fullName,
  } satisfies Omit<MedicationLog, 'id'>);

  batch.update(doc(db, 'tenants', params.tenantId, 'medications', params.item.id), {
    stockCount: nextStock,
    updatedAt: now,
  });

  await batch.commit();
}

// =========================================================
// Notas Clínicas Diarias y Entrega de Turno
// =========================================================

export function subscribeDailyNotes(
  tenantId: string,
  residentId: string | null,
  isFamilyRole: boolean,
  cb: (notes: DailyNote[]) => void
): Unsubscribe {
  const colRef = collection(db, 'tenants', tenantId, 'dailyNotes');
  let q;
  if (isFamilyRole && residentId) {
    q = query(
      colRef,
      where('residentId', '==', residentId),
      where('visibleToFamily', '==', true)
    );
  } else if (residentId) {
    q = query(colRef, where('residentId', '==', residentId));
  } else {
    q = query(colRef, orderBy('createdAt', 'desc'), limit(100));
  }

  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<DailyNote, 'id'>) }))
      .sort((a, b) => b.createdAt - a.createdAt);
    cb(list);
  });
}

export async function addDailyNote(params: {
  tenantId: string;
  resident: Resident;
  shift: DailyNote['shift'];
  mood: DailyNote['mood'];
  appetite: DailyNote['appetite'];
  hydration: DailyNote['hydration'];
  sleepQuality: DailyNote['sleepQuality'];
  clinicalSummary: string;
  activities?: string;
  visibleToFamily: boolean;
  author: AppUser;
}) {
  const now = Date.now();
  await addDoc(collection(db, 'tenants', params.tenantId, 'dailyNotes'), {
    tenantId: params.tenantId,
    residentId: params.resident.id,
    residentName: params.resident.fullName,
    shift: params.shift,
    mood: params.mood,
    appetite: params.appetite,
    hydration: params.hydration,
    sleepQuality: params.sleepQuality,
    clinicalSummary: params.clinicalSummary.trim(),
    activities: params.activities?.trim() || '',
    visibleToFamily: params.visibleToFamily,
    createdAt: now,
    createdBy: params.author.uid,
    createdByName: params.author.fullName,
  } satisfies Omit<DailyNote, 'id'>);

  if (params.visibleToFamily) {
    await createNotification({
      tenantId: params.tenantId,
      residentId: params.resident.id,
      residentName: params.resident.fullName,
      targetAudience: 'linked_family',
      targetUserIds: params.resident.familyUserIds || [],
      type: 'daily_note',
      severity: 'info',
      title: `Nueva nota del día · ${params.resident.preferredName || params.resident.fullName}`,
      body: params.clinicalSummary.trim().slice(0, 140),
      author: params.author,
    });
  }
}

export function subscribeShiftHandoffs(
  tenantId: string,
  cb: (handoffs: ShiftHandoff[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'tenants', tenantId, 'shiftHandoffs'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(q, (snap) => {
    const list = snap.docs.map((d) => {
      const data = d.data() as Omit<ShiftHandoff, 'id'>;
      return { id: d.id, ...data, tenantId: data.tenantId || tenantId };
    });
    cb(list);
  });
}

export async function createShiftHandoff(params: {
  tenantId: string;
  shiftOutgoing: ShiftHandoff['shiftOutgoing'];
  shiftIncoming: ShiftHandoff['shiftIncoming'];
  receivedByName: string;
  generalSummary: string;
  criticalResidentIds: string[];
  pendingTasks: string[];
  incidentsReport?: string;
  author: AppUser;
}) {
  const now = Date.now();
  await addDoc(collection(db, 'tenants', params.tenantId, 'shiftHandoffs'), {
    tenantId: params.tenantId,
    shiftOutgoing: params.shiftOutgoing,
    shiftIncoming: params.shiftIncoming,
    deliveredBy: params.author.uid,
    deliveredByName: params.author.fullName,
    receivedByName: params.receivedByName.trim(),
    generalSummary: params.generalSummary.trim(),
    criticalResidentIds: params.criticalResidentIds,
    pendingTasks: params.pendingTasks,
    incidentsReport: params.incidentsReport?.trim() || '',
    acknowledged: false,
    createdAt: now,
  } satisfies Omit<ShiftHandoff, 'id'>);

  await createNotification({
    tenantId: params.tenantId,
    residentId: null,
    residentName: null,
    targetAudience: 'staff_and_admin',
    targetUserIds: [],
    type: 'shift',
    severity: 'info',
    title: `Entrega de turno registrada`,
    body: `${params.author.fullName} entregó turno a ${params.receivedByName.trim()}.`,
    author: params.author,
  });
}

export async function acknowledgeShiftHandoff(tenantId: string, handoffId: string) {
  await updateDoc(doc(db, 'tenants', tenantId, 'shiftHandoffs', handoffId), {
    acknowledged: true,
  });
}

// =========================================================
// Agenda de Citas Médicas y Visitas
// =========================================================

export function subscribeAppointments(
  tenantId: string,
  residentId: string | null,
  cb: (appointments: Appointment[]) => void
): Unsubscribe {
  const colRef = collection(db, 'tenants', tenantId, 'appointments');
  const q = residentId
    ? query(colRef, where('residentId', '==', residentId))
    : query(colRef, orderBy('scheduledAt', 'asc'));

  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => {
        const data = d.data() as Omit<Appointment, 'id'>;
        return { id: d.id, ...data, tenantId: data.tenantId || tenantId };
      })
      .sort((a, b) => a.scheduledAt - b.scheduledAt);
    cb(list);
  });
}

export async function createAppointment(
  tenantId: string,
  data: Omit<Appointment, 'id' | 'tenantId' | 'createdAt'>
) {
  await addDoc(collection(db, 'tenants', tenantId, 'appointments'), {
    ...data,
    tenantId,
    createdAt: Date.now(),
  });
}

export async function updateAppointmentStatus(
  tenantId: string,
  appointmentId: string,
  status: Appointment['status']
) {
  await updateDoc(doc(db, 'tenants', tenantId, 'appointments', appointmentId), { status });
}

// =========================================================
// Notificaciones Internas y Familiares
// =========================================================

export function subscribeNotifications(
  tenantId: string,
  user: AppUser,
  selectedResidentId: string | null,
  cb: (notifications: AppNotification[]) => void
): Unsubscribe {
  const colRef = collection(db, 'tenants', tenantId, 'notifications');

  if (user.role === 'family') {
    const targetResId = selectedResidentId || user.linkedResidentIds[0];
    if (!targetResId) {
      cb([]);
      return () => {};
    }
    const q = query(
      colRef,
      where('targetAudience', '==', 'linked_family'),
      where('residentId', '==', targetResId)
    );
    return onSnapshot(q, (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Omit<AppNotification, 'id'>;
          return { id: d.id, ...data, tenantId: data.tenantId || tenantId };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      cb(list);
    });
  }

  const q =
    user.role === 'admin'
      ? query(colRef, orderBy('createdAt', 'desc'), limit(100))
      : query(colRef, where('targetAudience', '==', 'staff_and_admin'));

  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => {
        const data = d.data() as Omit<AppNotification, 'id'>;
        return { id: d.id, ...data, tenantId: data.tenantId || tenantId };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
    cb(list);
  });
}

export async function createNotification(params: {
  tenantId: string;
  residentId?: string | null;
  residentName?: string | null;
  targetAudience: AppNotification['targetAudience'];
  targetUserIds: string[];
  type: AppNotification['type'];
  severity: AppNotification['severity'];
  title: string;
  body: string;
  author: AppUser;
}) {
  await addDoc(collection(db, 'tenants', params.tenantId, 'notifications'), {
    tenantId: params.tenantId,
    residentId: params.residentId ?? null,
    residentName: params.residentName ?? null,
    targetAudience: params.targetAudience,
    targetUserIds: params.targetUserIds,
    type: params.type,
    severity: params.severity,
    title: params.title.trim(),
    body: params.body.trim(),
    readBy: [params.author.uid],
    createdAt: Date.now(),
    createdBy: params.author.uid,
    createdByName: params.author.fullName,
  } satisfies Omit<AppNotification, 'id'>);
}

export async function markNotificationAsRead(
  tenantId: string,
  notificationId: string,
  uid: string
) {
  await updateDoc(doc(db, 'tenants', tenantId, 'notifications', notificationId), {
    readBy: arrayUnion(uid),
  });
}

// =========================================================
// Módulo de Pagos y Comprobantes
// =========================================================

export function subscribePayments(
  tenantId: string,
  residentId: string | null,
  cb: (payments: PaymentRecord[]) => void
): Unsubscribe {
  const colRef = collection(db, 'tenants', tenantId, 'payments');
  const q = residentId
    ? query(colRef, where('residentId', '==', residentId))
    : query(colRef, orderBy('createdAt', 'desc'), limit(150));

  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => {
        const data = d.data() as Omit<PaymentRecord, 'id'>;
        return { id: d.id, ...data, tenantId: data.tenantId || tenantId };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
    cb(list);
  });
}

export async function createPaymentRecord(params: {
  tenantId: string;
  resident: Resident;
  periodLabel: string;
  concept: string;
  amount: number;
  currency?: string;
  dueDate: string;
  status: PaymentRecord['status'];
  method?: PaymentRecord['method'];
  referenceNumber?: string;
  notes?: string;
  author: AppUser;
}) {
  const now = Date.now();
  const folio = `REC-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`;
  await addDoc(collection(db, 'tenants', params.tenantId, 'payments'), {
    tenantId: params.tenantId,
    residentId: params.resident.id,
    residentName: params.resident.fullName,
    periodLabel: params.periodLabel.trim(),
    concept: params.concept.trim(),
    amount: params.amount,
    currency: params.currency || 'MXN',
    dueDate: params.dueDate,
    paidAt: params.status === 'paid' ? now : null,
    status: params.status,
    method: params.method || 'transfer',
    referenceNumber: params.referenceNumber?.trim() || '',
    receiptFolio: folio,
    notes: params.notes?.trim() || '',
    recordedBy: params.author.uid,
    recordedByName: params.author.fullName,
    createdAt: now,
  } satisfies Omit<PaymentRecord, 'id'>);

  await createNotification({
    tenantId: params.tenantId,
    residentId: params.resident.id,
    residentName: params.resident.fullName,
    targetAudience: 'linked_family',
    targetUserIds: params.resident.familyUserIds || [],
    type: 'billing',
    severity: params.status === 'overdue' ? 'warning' : 'info',
    title:
      params.status === 'paid'
        ? `Comprobante disponible · ${params.periodLabel}`
        : `Estado de cuenta · ${params.periodLabel}`,
    body: `${params.concept} por $${params.amount.toLocaleString('es-MX')} ${params.currency || 'MXN'} (${folio}).`,
    author: params.author,
  });
}

export async function markPaymentAsPaid(
  tenantId: string,
  paymentId: string,
  method: PaymentRecord['method'],
  referenceNumber: string
) {
  await updateDoc(doc(db, 'tenants', tenantId, 'payments', paymentId), {
    status: 'paid',
    paidAt: Date.now(),
    method,
    referenceNumber: referenceNumber.trim(),
  });
}

export async function deletePaymentRecord(tenantId: string, paymentId: string) {
  await deleteDoc(doc(db, 'tenants', tenantId, 'payments', paymentId));
}

// =========================================================
// Bootstrap / Semilla de Primera Sede y Datos Clínicos Demo
// =========================================================

export async function bootstrapInitialAdminAndTenant(params: {
  uid: string;
  email: string;
  userPhone?: string;
  authProvider?: 'google' | 'phone';
  fullName: string;
  residenceName: string;
  residenceCode: string;
  address: string;
  phone: string;
  seedSampleData: boolean;
}): Promise<{ user: AppUser; tenant: Tenant }> {
  const now = Date.now();
  const cleanCode = params.residenceCode
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  const tenantId = `${cleanCode || 'residencia'}-${Math.random().toString(36).slice(2, 6)}`;

  const tenant: Tenant = {
    id: tenantId,
    name: params.residenceName.trim(),
    code: (cleanCode || 'PRINCIPAL').toUpperCase(),
    address: params.address.trim() || 'Av. de la Paz 240, Col. Jardines',
    phone: params.phone.trim() || '+52 55 4123 8890',
    email: params.email.trim().toLowerCase(),
    capacity: 32,
    subscriptionStatus: 'active',
    ownerUid: params.uid,
    settings: DEFAULT_TENANT_SETTINGS,
    createdAt: now,
    updatedAt: now,
  };

  const user: AppUser = {
    uid: params.uid,
    email: params.email.trim().toLowerCase(),
    phone: params.userPhone?.trim() || params.phone.trim() || '',
    authProvider: params.authProvider || (params.userPhone ? 'phone' : 'google'),
    fullName: params.fullName.trim(),
    role: 'admin',
    tenantIds: [tenantId],
    linkedResidentIds: [],
    permissions: buildRoleDefaultPermissions('admin'),
    jobTitle: 'Dirección General',
    active: true,
    createdAt: now,
    updatedAt: now,
  };

  const initBatch = writeBatch(db);
  initBatch.set(doc(db, 'tenants', tenantId), tenant);
  initBatch.set(doc(db, 'users', params.uid), user);
  await initBatch.commit();

  if (params.seedSampleData) {
    await seedSampleClinicalData(tenantId, user);
  }

  return { user, tenant };
}

export async function seedSampleClinicalData(tenantId: string, author: AppUser) {
  const existing = await getDocs(query(collection(db, 'tenants', tenantId, 'residents'), limit(1)));
  if (!existing.empty) return;

  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const batch = writeBatch(db);

  const res1Ref = doc(collection(db, 'tenants', tenantId, 'residents'));
  const res2Ref = doc(collection(db, 'tenants', tenantId, 'residents'));
  const res3Ref = doc(collection(db, 'tenants', tenantId, 'residents'));

  const residentsData: Array<{ ref: typeof res1Ref; data: Omit<Resident, 'id'> }> = [
    {
      ref: res1Ref,
      data: {
        tenantId,
        fullName: 'Elena Morales Vda. de Ríos',
        preferredName: 'Doña Elena',
        birthDate: '1941-04-18',
        gender: 'F',
        roomNumber: '102',
        bed: 'A',
        admissionDate: '2024-03-10',
        status: 'active',
        mobilityLevel: 'assisted',
        bloodType: 'O+',
        allergies: ['Penicilina', 'Mariscos'],
        diagnoses: ['Hipertensión arterial controlada', 'Diabetes Mellitus Tipo 2'],
        dietNotes: 'Hiposódica, baja en azúcares refinados, abundante hidratación tibia.',
        primaryDoctor: 'Dr. Arturo Méndez (Geriatría)',
        insuranceInfo: 'GNP Póliza #883920-A',
        emergencyContacts: [
          {
            name: 'Sofía Ríos Morales',
            relationship: 'Hija',
            phone: '+52 55 9182 3344',
            isPrimary: true,
          },
          {
            name: 'Carlos Ríos Morales',
            relationship: 'Hijo',
            phone: '+52 55 4410 9921',
            isPrimary: false,
          },
        ],
        familyUserIds: [],
        familyAccessEmails: [],
        familyAccessPhones: [],
        monthlyFee: 19500,
        avatarColor: '#58836B',
        createdAt: now - 90 * DAY,
        updatedAt: now,
      },
    },
    {
      ref: res2Ref,
      data: {
        tenantId,
        fullName: 'Don Roberto Castellanos Vega',
        preferredName: 'Don Beto',
        birthDate: '1938-11-05',
        gender: 'M',
        roomNumber: '105',
        bed: 'Única',
        admissionDate: '2023-09-22',
        status: 'active',
        mobilityLevel: 'wheelchair',
        bloodType: 'A+',
        allergies: ['Sulfa'],
        diagnoses: ['Artrosis de cadera', 'Arritmia sinusal leve'],
        dietNotes: 'Blanda rica en fibra y proteína, colación a las 17:00 hrs.',
        primaryDoctor: 'Dra. Valeria Solís (Cardiogeriatría)',
        insuranceInfo: 'AXA Mayor #44912',
        emergencyContacts: [
          {
            name: 'Mariana Castellanos',
            relationship: 'Sobrina',
            phone: '+52 33 1928 7765',
            isPrimary: true,
          },
        ],
        familyUserIds: [],
        familyAccessEmails: [],
        familyAccessPhones: [],
        monthlyFee: 21000,
        avatarColor: '#7A6A53',
        createdAt: now - 120 * DAY,
        updatedAt: now,
      },
    },
    {
      ref: res3Ref,
      data: {
        tenantId,
        fullName: 'Carmen Lucía Treviño Garza',
        preferredName: 'Carmelita',
        birthDate: '1945-07-29',
        gender: 'F',
        roomNumber: '201',
        bed: 'B',
        admissionDate: '2025-01-15',
        status: 'active',
        mobilityLevel: 'independent',
        bloodType: 'B+',
        allergies: ['Ninguna conocida'],
        diagnoses: ['Deterioro cognitivo leve', 'Hipotiroidismo'],
        dietNotes: 'Dieta mediterránea normal, té de manzanilla nocturno.',
        primaryDoctor: 'Dr. Arturo Méndez (Geriatría)',
        insuranceInfo: 'Particular',
        emergencyContacts: [
          {
            name: 'Jorge Treviño',
            relationship: 'Hermano',
            phone: '+52 81 2234 9012',
            isPrimary: true,
          },
        ],
        familyUserIds: [],
        familyAccessEmails: [],
        familyAccessPhones: [],
        monthlyFee: 18500,
        avatarColor: '#9C6B56',
        createdAt: now - 60 * DAY,
        updatedAt: now,
      },
    },
  ];

  for (const r of residentsData) {
    batch.set(r.ref, r.data);
  }

  const offsetsHours = [
    1, 6, 14, 22, 34, 48, 64, 96, 120, 148, 192, 260, 360, 480, 650, 900, 1400, 2100, 2900, 3800,
  ];
  offsetsHours.forEach((hrs, idx) => {
    const ts = now - hrs * 3600 * 1000;
    const sys = 118 + Math.round(Math.sin(idx * 0.9) * 11) + (idx === 2 ? 14 : 0);
    const dia = 74 + Math.round(Math.cos(idx * 0.8) * 6);
    const hr = 72 + Math.round(Math.sin(idx * 1.2) * 7);
    const glu = 104 + Math.round(Math.cos(idx * 0.7) * 18) + (idx === 2 ? 28 : 0);
    const temp = Number((36.5 + Math.sin(idx) * 0.3).toFixed(1));
    const vRef = doc(collection(db, 'tenants', tenantId, 'vitals'));
    batch.set(vRef, {
      tenantId,
      residentId: res1Ref.id,
      residentName: residentsData[0].data.fullName,
      systolic: sys,
      diastolic: dia,
      heartRate: hr,
      glucose: glu,
      glucoseContext: idx % 2 === 0 ? 'fasting' : 'postprandial',
      temperature: temp,
      spo2: 96 + (idx % 3),
      weight: 63.4,
      notes: idx === 0 ? 'Toma matutina tranquila tras desayuno.' : '',
      isOutOfRange: sys > 135 || glu > 140,
      recordedAt: ts,
      recordedBy: author.uid,
      recordedByName: author.fullName,
    } satisfies Omit<VitalRecord, 'id'>);
  });

  [res2Ref, res3Ref].forEach((ref, idx) => {
    const rData = residentsData[idx + 1].data;
    [2, 18, 42, 90, 180].forEach((hrs, j) => {
      const vRef = doc(collection(db, 'tenants', tenantId, 'vitals'));
      batch.set(vRef, {
        tenantId,
        residentId: ref.id,
        residentName: rData.fullName,
        systolic: 122 + j * 2,
        diastolic: 76 + (j % 4),
        heartRate: 68 + j * 2,
        glucose: 98 + j * 4,
        glucoseContext: 'fasting',
        temperature: 36.6,
        spo2: 97,
        weight: idx === 0 ? 74.2 : 59.0,
        notes: 'Control rutinario estable.',
        isOutOfRange: false,
        recordedAt: now - hrs * 3600 * 1000,
        recordedBy: author.uid,
        recordedByName: author.fullName,
      } satisfies Omit<VitalRecord, 'id'>);
    });
  });

  const medsSeed: Array<Omit<Medication, 'id'>> = [
    {
      tenantId,
      residentId: res1Ref.id,
      residentName: residentsData[0].data.fullName,
      name: 'Losartán Potásico',
      dosage: '50 mg',
      presentation: 'Tabletas recubiertas',
      route: 'oral',
      frequency: 'Cada 12 horas',
      scheduleTimes: ['08:00', '20:00'],
      stockCount: 24,
      reorderThreshold: 10,
      unit: 'tabletas',
      prescribedBy: 'Dr. Arturo Méndez',
      instructions: 'Administrar con medio vaso de agua después de alimentos.',
      active: true,
      updatedAt: now,
    },
    {
      tenantId,
      residentId: res1Ref.id,
      residentName: residentsData[0].data.fullName,
      name: 'Metformina',
      dosage: '850 mg',
      presentation: 'Tabletas',
      route: 'oral',
      frequency: 'Cada 24 horas',
      scheduleTimes: ['09:00'],
      stockCount: 6,
      reorderThreshold: 8,
      unit: 'tabletas',
      prescribedBy: 'Dr. Arturo Méndez',
      instructions: 'Tomar junto con el desayuno. Vigilar glucemia capilar.',
      active: true,
      updatedAt: now,
    },
    {
      tenantId,
      residentId: res2Ref.id,
      residentName: residentsData[1].data.fullName,
      name: 'Apixabán',
      dosage: '2.5 mg',
      presentation: 'Comprimidos',
      route: 'oral',
      frequency: 'Cada 12 horas',
      scheduleTimes: ['08:30', '20:30'],
      stockCount: 5,
      reorderThreshold: 7,
      unit: 'comprimidos',
      prescribedBy: 'Dra. Valeria Solís',
      instructions: 'No suspender sin indicación cardiológica.',
      active: true,
      updatedAt: now,
    },
  ];
  medsSeed.forEach((m) => batch.set(doc(collection(db, 'tenants', tenantId, 'medications')), m));

  batch.set(doc(collection(db, 'tenants', tenantId, 'dailyNotes')), {
    tenantId,
    residentId: res1Ref.id,
    residentName: residentsData[0].data.fullName,
    shift: 'morning',
    mood: 'happy',
    appetite: 'good',
    hydration: 'good',
    sleepQuality: 'good',
    clinicalSummary:
      'Doña Elena descansó de corrido toda la noche. Desayunó avena con manzana, participó en el taller de música y caminó 15 minutos por el jardín central acompañada.',
    activities: 'Taller de musicoterapia y caminata asistida en jardín',
    visibleToFamily: true,
    createdAt: now - 2 * 3600 * 1000,
    createdBy: author.uid,
    createdByName: author.fullName,
  } satisfies Omit<DailyNote, 'id'>);

  batch.set(doc(collection(db, 'tenants', tenantId, 'shiftHandoffs')), {
    tenantId,
    shiftOutgoing: 'morning',
    shiftIncoming: 'afternoon',
    deliveredBy: author.uid,
    deliveredByName: author.fullName,
    receivedByName: 'Enf. Laura Domínguez',
    generalSummary:
      'Turno matutino sin eventualidades mayores. Se completó ronda de signos vitales de las 08:00 y taller cognitivo.',
    criticalResidentIds: [res1Ref.id],
    pendingTasks: [
      'Solicitar resurtido de Metformina 850 mg para Doña Elena (quedan 6 tabletas)',
      'Confirmar visita de fisioterapia de Don Roberto a las 16:30 hrs',
    ],
    incidentsReport: 'Sin caídas ni urgencias.',
    acknowledged: true,
    createdAt: now - 3600 * 1000,
  } satisfies Omit<ShiftHandoff, 'id'>);

  batch.set(doc(collection(db, 'tenants', tenantId, 'appointments')), {
    tenantId,
    residentId: res1Ref.id,
    residentName: residentsData[0].data.fullName,
    type: 'family_visit',
    title: 'Visita familiar de fin de semana',
    specialistOrVisitor: 'Sofía Ríos Morales (Hija)',
    location: 'Terraza del Jardín',
    scheduledAt: now + 20 * 3600 * 1000,
    durationMinutes: 90,
    status: 'scheduled',
    notes: 'Traerá álbum fotográfico y colación sin azúcar.',
    createdBy: author.uid,
    createdAt: now,
  } satisfies Omit<Appointment, 'id'>);

  batch.set(doc(collection(db, 'tenants', tenantId, 'appointments')), {
    tenantId,
    residentId: res2Ref.id,
    residentName: residentsData[1].data.fullName,
    type: 'therapy',
    title: 'Sesión de Rehabilitación Articular',
    specialistOrVisitor: 'Lic. Marco Pineda (Fisioterapia)',
    location: 'Sala de Rehabilitación PB',
    scheduledAt: now + 4 * 3600 * 1000,
    durationMinutes: 45,
    status: 'scheduled',
    notes: 'Ejercicios suaves de movilidad pasiva en miembros inferiores.',
    createdBy: author.uid,
    createdAt: now,
  } satisfies Omit<Appointment, 'id'>);

  batch.set(doc(collection(db, 'tenants', tenantId, 'payments')), {
    tenantId,
    residentId: res1Ref.id,
    residentName: residentsData[0].data.fullName,
    periodLabel: 'Diciembre 2026',
    concept: 'Estancia residencial integral y cuidados de enfermería',
    amount: 19500,
    currency: 'MXN',
    dueDate: '2026-12-05',
    paidAt: now - 5 * DAY,
    status: 'paid',
    method: 'transfer',
    referenceNumber: 'SPEI-9948210',
    receiptFolio: 'REC-2026-10482',
    notes: 'Pago puntual recibido.',
    recordedBy: author.uid,
    recordedByName: author.fullName,
    createdAt: now - 5 * DAY,
  } satisfies Omit<PaymentRecord, 'id'>);

  batch.set(doc(collection(db, 'tenants', tenantId, 'payments')), {
    tenantId,
    residentId: res2Ref.id,
    residentName: residentsData[1].data.fullName,
    periodLabel: 'Diciembre 2026',
    concept: 'Estancia residencial + paquete rehabilitación física',
    amount: 21000,
    currency: 'MXN',
    dueDate: '2026-12-12',
    paidAt: null,
    status: 'pending',
    method: 'transfer',
    referenceNumber: '',
    receiptFolio: 'REC-2026-10499',
    notes: 'Pendiente de confirmación bancaria.',
    recordedBy: author.uid,
    recordedByName: author.fullName,
    createdAt: now - 2 * DAY,
  } satisfies Omit<PaymentRecord, 'id'>);

  batch.set(doc(collection(db, 'tenants', tenantId, 'notifications')), {
    tenantId,
    residentId: res1Ref.id,
    residentName: residentsData[0].data.fullName,
    targetAudience: 'staff_and_admin',
    targetUserIds: [],
    type: 'medication',
    severity: 'warning',
    title: 'Inventario bajo · Metformina 850 mg',
    body: 'Quedan 6 tabletas disponibles para Doña Elena Morales (Hab. 102). Solicitar resurtido.',
    readBy: [],
    createdAt: now - 1800 * 1000,
    createdBy: author.uid,
    createdByName: author.fullName,
  } satisfies Omit<AppNotification, 'id'>);

  await batch.commit();
}
