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
import type {
  Tenant,
  TenantSettings,
  AppUser,
  UserInvite,
  UserRole,
  Resident,
  VitalRecord,
  Medication,
  MedicationLog,
  DailyNote,
  ShiftHandoff,
  Appointment,
  AppNotification,
  PaymentRecord,
} from '../types';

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

const CACHED_TENANTS_KEY = 'asilocare_known_tenants_v1';

export interface KnownTenantOption {
  id: string;
  name: string;
  code: string;
}

export function getKnownTenantsCache(): KnownTenantOption[] {
  try {
    const raw = localStorage.getItem(CACHED_TENANTS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as KnownTenantOption[];
  } catch {
    return [];
  }
}

export function saveKnownTenantsCache(tenants: Tenant[]) {
  try {
    const existing = getKnownTenantsCache();
    const map = new Map<string, KnownTenantOption>();
    existing.forEach((t) => map.set(t.id, t));
    tenants.forEach((t) => map.set(t.id, { id: t.id, name: t.name, code: t.code }));
    localStorage.setItem(CACHED_TENANTS_KEY, JSON.stringify(Array.from(map.values())));
  } catch {
    // Ignore storage quota errors
  }
}

// =========================================================
// Usuarios y Residencias (Multi-tenant)
// =========================================================

export function normalizePhoneE164(countryCode: string, rawPhone: string): string {
  const trimmed = rawPhone.trim();
  if (trimmed.startsWith('+')) {
    return `+${trimmed.slice(1).replace(/\D/g, '')}`;
  }
  const cleanPrefix = countryCode.startsWith('+')
    ? `+${countryCode.slice(1).replace(/\D/g, '')}`
    : `+${countryCode.replace(/\D/g, '')}`;
  const digits = trimmed.replace(/\D/g, '');
  return `${cleanPrefix}${digits}`;
}

export async function getUserProfile(uid: string): Promise<AppUser | null> {
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return null;
  return { uid: snap.id, ...(snap.data() as Omit<AppUser, 'uid'>) };
}

export async function resolveOrClaimUserProfile(fbUser: {
  uid: string;
  email?: string | null;
  phoneNumber?: string | null;
  displayName?: string | null;
}): Promise<AppUser | null> {
  const existing = await getUserProfile(fbUser.uid);
  if (existing) return existing;

  const candidateInviteIds: string[] = [];
  if (fbUser.email) {
    candidateInviteIds.push(`email_${fbUser.email.trim().toLowerCase()}`);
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
      const newUser: AppUser = {
        uid: fbUser.uid,
        email: (fbUser.email || inv.email || '').toLowerCase(),
        fullName: inv.fullName || fbUser.displayName || 'Usuario AsiloCare',
        phone: fbUser.phoneNumber || inv.phone || '',
        authProvider: fbUser.phoneNumber ? 'phone' : 'google',
        claimedInviteId: inv.id,
        role: inv.role,
        tenantIds: [inv.tenantId],
        linkedResidentIds: inv.role === 'family' ? inv.linkedResidentIds || [] : [],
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
      // Continuar probando siguiente identificador si aplica
    }
  }

  return null;
}

export async function getTenantsForUser(tenantIds: string[]): Promise<Tenant[]> {
  if (!tenantIds.length) return [];
  const results = await Promise.all(
    tenantIds.map(async (tid) => {
      try {
        const snap = await getDoc(doc(db, 'tenants', tid));
        if (snap.exists()) {
          return { id: snap.id, ...(snap.data() as Omit<Tenant, 'id'>) };
        }
      } catch {
        // Ignore inaccessible tenant
      }
      return null;
    })
  );
  const valid = results.filter((t): t is Tenant => t !== null);
  saveKnownTenantsCache(valid);
  return valid;
}

export function subscribeTenant(tenantId: string, cb: (tenant: Tenant | null) => void): Unsubscribe {
  return onSnapshot(doc(db, 'tenants', tenantId), (snap) => {
    if (!snap.exists()) {
      cb(null);
      return;
    }
    const tenant = { id: snap.id, ...(snap.data() as Omit<Tenant, 'id'>) };
    saveKnownTenantsCache([tenant]);
    cb(tenant);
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
  const tenantId = `${slug || 'sede'}-${Math.random().toString(36).slice(2, 6)}`;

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

export function subscribeTenantUsers(tenantId: string, cb: (users: AppUser[]) => void): Unsubscribe {
  const q = query(collection(db, 'users'), where('tenantIds', 'array-contains', tenantId));
  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => ({ uid: d.id, ...(d.data() as Omit<AppUser, 'uid'>) }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    cb(list);
  });
}

export function subscribeTenantInvites(
  tenantId: string,
  cb: (invites: UserInvite[]) => void
): Unsubscribe {
  const q = query(collection(db, 'userInvites'), where('tenantId', '==', tenantId));
  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<UserInvite, 'id'>) }))
      .filter((inv) => inv.status === 'pending')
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
  tenantId: string;
  tenantName: string;
  linkedResidentIds?: string[];
  jobTitle?: string;
  authorUid: string;
}): Promise<UserInvite> {
  const now = Date.now();
  const cleanEmail = params.email?.trim().toLowerCase() || '';
  const cleanPhone = params.phone?.trim() || '';

  const inviteId =
    params.inviteMethod === 'google' ? `email_${cleanEmail}` : `phone_${cleanPhone}`;

  if (params.inviteMethod === 'google' && !cleanEmail) {
    throw new Error('Ingresa el correo de la cuenta de Google del usuario.');
  }
  if (params.inviteMethod === 'phone' && cleanPhone.length < 10) {
    throw new Error('Ingresa un número de teléfono móvil válido con lada internacional.');
  }

  const linkedIds = params.role === 'family' ? params.linkedResidentIds || [] : [];
  const payload: Omit<UserInvite, 'id'> = {
    tenantId: params.tenantId,
    tenantName: params.tenantName,
    inviteMethod: params.inviteMethod,
    email: cleanEmail,
    phone: cleanPhone,
    fullName: params.fullName.trim(),
    role: params.role,
    linkedResidentIds: linkedIds,
    jobTitle: params.jobTitle?.trim() || '',
    status: 'pending',
    createdBy: params.authorUid,
    createdAt: now,
  };

  await setDoc(doc(db, 'userInvites', inviteId), payload);
  return { id: inviteId, ...payload };
}

export async function deleteUserInvite(inviteId: string) {
  await deleteDoc(doc(db, 'userInvites', inviteId));
}

export async function updateUserAccess(params: {
  targetUser: AppUser;
  tenantId: string;
  role: UserRole;
  linkedResidentIds: string[];
  active: boolean;
  jobTitle?: string;
}) {
  const now = Date.now();
  const prevLinked = new Set(params.targetUser.linkedResidentIds || []);
  const nextLinked = new Set(params.role === 'family' ? params.linkedResidentIds : []);

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', params.targetUser.uid), {
    role: params.role,
    linkedResidentIds: Array.from(nextLinked),
    active: params.active,
    jobTitle: params.jobTitle ?? params.targetUser.jobTitle ?? '',
    updatedAt: now,
  });

  for (const resId of nextLinked) {
    if (!prevLinked.has(resId)) {
      batch.update(doc(db, 'tenants', params.tenantId, 'residents', resId), {
        familyUserIds: arrayUnion(params.targetUser.uid),
        updatedAt: now,
      });
    }
  }
  for (const resId of prevLinked) {
    if (!nextLinked.has(resId)) {
      batch.update(doc(db, 'tenants', params.tenantId, 'residents', resId), {
        familyUserIds: arrayRemove(params.targetUser.uid),
        updatedAt: now,
      });
    }
  }

  await batch.commit();
}

// =========================================================
// Residentes / Adultos Mayores
// =========================================================

export function subscribeResidents(
  tenantId: string,
  user: AppUser,
  cb: (residents: Resident[]) => void
): Unsubscribe {
  const colRef = collection(db, 'tenants', tenantId, 'residents');

  if (user.role === 'family') {
    const linkedIds = user.linkedResidentIds || [];
    if (linkedIds.length === 0) {
      cb([]);
      return () => {};
    }
    // Escucha individual estricta solo a documentos autorizados en linkedResidentIds
    const map = new Map<string, Resident>();
    const unsubs = linkedIds.map((resId) =>
      onSnapshot(
        doc(db, 'tenants', tenantId, 'residents', resId),
        (snap) => {
          if (snap.exists()) {
            map.set(snap.id, { id: snap.id, ...(snap.data() as Omit<Resident, 'id'>) });
          } else {
            map.delete(resId);
          }
          cb(Array.from(map.values()).sort((a, b) => a.fullName.localeCompare(b.fullName)));
        },
        () => {
          map.delete(resId);
          cb(Array.from(map.values()));
        }
      )
    );
    return () => unsubs.forEach((u) => u());
  }

  return onSnapshot(colRef, (snap) => {
    const list = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Resident, 'id'>) }))
      .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
    cb(list);
  });
}

export async function saveResident(
  tenantId: string,
  data: Omit<Resident, 'id' | 'tenantId' | 'createdAt' | 'updatedAt'>,
  residentId?: string
): Promise<string> {
  const now = Date.now();
  if (residentId) {
    await updateDoc(doc(db, 'tenants', tenantId, 'residents', residentId), {
      ...data,
      tenantId,
      updatedAt: now,
    });
    return residentId;
  }
  const docRef = await addDoc(collection(db, 'tenants', tenantId, 'residents'), {
    ...data,
    tenantId,
    createdAt: now,
    updatedAt: now,
  });
  return docRef.id;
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
    // Alerta interna automática para enfermería y dirección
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
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Medication, 'id'>) }))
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
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MedicationLog, 'id'>) }))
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
  const nextStock =
    params.status === 'administered'
      ? Math.max(0, params.medication.stockCount - 1)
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

  // Notificar resurtido si el inventario cae al umbral o menos
  if (
    params.status === 'administered' &&
    nextStock <= params.medication.reorderThreshold &&
    params.medication.stockCount > params.medication.reorderThreshold
  ) {
    await createNotification({
      tenantId: params.tenantId,
      residentId: params.medication.residentId,
      residentName: params.medication.residentName,
      targetAudience: 'staff_and_admin',
      targetUserIds: [],
      type: 'medication',
      severity: 'warning',
      title: `Resurtido requerido · ${params.medication.name}`,
      body: `Quedan ${nextStock} ${params.medication.unit} para ${params.medication.residentName}.`,
      author: params.author,
    });

    if (params.residentFamilyIds && params.residentFamilyIds.length > 0) {
      await createNotification({
        tenantId: params.tenantId,
        residentId: params.medication.residentId,
        residentName: params.medication.residentName,
        targetAudience: 'linked_family',
        targetUserIds: params.residentFamilyIds,
        type: 'medication',
        severity: 'info',
        title: `Resurtido próximo de medicamento`,
        body: `${params.medication.name} (${params.medication.dosage}) para ${params.medication.residentName} cuenta con ${nextStock} ${params.medication.unit} disponibles.`,
        author: params.author,
      });
    }
  }
}

export async function restockMedication(
  tenantId: string,
  medicationId: string,
  addedUnits: number,
  currentStock: number
) {
  await updateDoc(doc(db, 'tenants', tenantId, 'medications', medicationId), {
    stockCount: Math.max(0, currentStock + addedUnits),
    updatedAt: Date.now(),
  });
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
    const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ShiftHandoff, 'id'>) }));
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
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) }))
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
        .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
        .sort((a, b) => b.createdAt - a.createdAt);
      cb(list);
    });
  }

  // Admin recibe todas las notificaciones de la sede; staff las de staff_and_admin
  const q =
    user.role === 'admin'
      ? query(colRef, orderBy('createdAt', 'desc'), limit(100))
      : query(colRef, where('targetAudience', '==', 'staff_and_admin'));

  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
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
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentRecord, 'id'>) }))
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
  const tenantId = `${cleanCode || 'casa-olivos'}-${Math.random().toString(36).slice(2, 6)}`;

  const tenant: Tenant = {
    id: tenantId,
    name: params.residenceName.trim(),
    code: (cleanCode || 'OLIVOS').toUpperCase(),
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
    jobTitle: 'Dirección General',
    active: true,
    createdAt: now,
    updatedAt: now,
  };

  // Batch atómico inicial que cumple isSafeInitialTenantBootstrap en firestore.rules
  const initBatch = writeBatch(db);
  initBatch.set(doc(db, 'tenants', tenantId), tenant);
  initBatch.set(doc(db, 'users', params.uid), user);
  await initBatch.commit();

  if (params.seedSampleData) {
    await seedSampleClinicalData(tenantId, user);
  }

  saveKnownTenantsCache([tenant]);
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

  // Generar signos vitales históricos (hoy, 3 días, semana, mes y 6 meses) para gráficas comparativas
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

  // Vitales recientes para Don Roberto y Carmelita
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

  // Medicamentos e inventario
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

  // Notas diarias cálidas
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

  // Entrega de turno inicial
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

  // Citas y visitas próximas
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

  // Pagos de muestra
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

  // Notificación inicial de bienvenida/resurtido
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
