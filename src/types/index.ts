export type UserRole = 'admin' | 'staff' | 'family';

export type SubscriptionStatus = 'active' | 'trial' | 'past_due' | 'suspended';

export type AppModuleKey =
  | 'admin'
  | 'users'
  | 'residents'
  | 'vitals'
  | 'medications'
  | 'notes'
  | 'handoff'
  | 'stats'
  | 'schedule'
  | 'payments'
  | 'notifications';

export interface ModulePermission {
  view: boolean;
  edit: boolean;
}

export type ModulePermissionsMap = Record<AppModuleKey, ModulePermission>;

export const APP_MODULES_META: Array<{
  key: AppModuleKey;
  label: string;
  description: string;
}> = [
  {
    key: 'residents',
    label: 'Directorio y Ficha de Residentes',
    description: 'Listado de adultos mayores, expediente base y contactos de urgencia.',
  },
  {
    key: 'vitals',
    label: 'Signos Vitales',
    description: 'Consulta e historial de tomas (P/A, glucosa, FC, temperatura, SpO2).',
  },
  {
    key: 'medications',
    label: 'Inventario · Medicamentos, Higiene y Botiquín',
    description: 'Medicamentos e insumos de higiene por residente, proyección de consumo y resurtido consolidado a familiares.',
  },
  {
    key: 'notes',
    label: 'Notas Clínicas Diarias',
    description: 'Bitácora por turno de estado de ánimo, apetito, hidratación y sueño.',
  },
  {
    key: 'handoff',
    label: 'Entrega de Turno',
    description: 'Actas de cambio de guardia, pendientes y residentes prioritarios.',
  },
  {
    key: 'stats',
    label: 'Estadísticas Clínicas (en Ficha del Residente)',
    description: 'Gráficas individuales de signos vitales dentro del expediente de cada adulto mayor.',
  },
  {
    key: 'schedule',
    label: 'Agenda de Citas y Visitas',
    description: 'Consultas médicas, rehabilitación, laboratorio y visitas familiares.',
  },
  {
    key: 'notifications',
    label: 'Centro de Avisos y Alertas',
    description: 'Bandeja de alertas clínicas y envío de avisos internos o familiares.',
  },
  {
    key: 'payments',
    label: 'Pagos y Estado de Cuenta',
    description: 'Mensualidades, registro de cobros y comprobantes digitales.',
  },
  {
    key: 'users',
    label: 'Gestión de Usuarios y Permisos',
    description: 'Alta de enfermeros/personal y control de accesos Ver/Editar por vista.',
  },
  {
    key: 'admin',
    label: 'Dirección y Residencias',
    description: 'Configuración de sedes del asilo, capacidad e indicadores generales.',
  },
];

export function buildRoleDefaultPermissions(role: UserRole): ModulePermissionsMap {
  if (role === 'admin') {
    return {
      admin: { view: true, edit: true },
      users: { view: true, edit: true },
      residents: { view: true, edit: true },
      vitals: { view: true, edit: true },
      medications: { view: true, edit: true },
      notes: { view: true, edit: true },
      handoff: { view: true, edit: true },
      stats: { view: true, edit: true },
      schedule: { view: true, edit: true },
      payments: { view: true, edit: true },
      notifications: { view: true, edit: true },
    };
  }

  if (role === 'staff') {
    return {
      admin: { view: false, edit: false },
      users: { view: false, edit: false },
      residents: { view: true, edit: true },
      vitals: { view: true, edit: true },
      medications: { view: true, edit: true },
      notes: { view: true, edit: true },
      handoff: { view: true, edit: true },
      stats: { view: true, edit: false },
      schedule: { view: true, edit: true },
      payments: { view: false, edit: false },
      notifications: { view: true, edit: true },
    };
  }

  // Rol family: vistas exclusivas del apartado del paciente vinculado en solo lectura
  return {
    admin: { view: false, edit: false },
    users: { view: false, edit: false },
    residents: { view: false, edit: false },
    vitals: { view: true, edit: false },
    medications: { view: true, edit: false },
    notes: { view: true, edit: false },
    handoff: { view: false, edit: false },
    stats: { view: true, edit: false },
    schedule: { view: true, edit: false },
    payments: { view: true, edit: false },
    notifications: { view: true, edit: false },
  };
}

export interface VitalReferenceRange {
  min: number;
  max: number;
  unit: string;
}

export interface TenantSettings {
  currency: string;
  monthlyBaseFee: number;
  timezone: string;
  visitingHours: string;
  allowFamilyNotes: boolean;
  allowFamilyPayments: boolean;
  vitalRanges: {
    systolic: VitalReferenceRange;
    diastolic: VitalReferenceRange;
    glucose: VitalReferenceRange;
    heartRate: VitalReferenceRange;
    temperature: VitalReferenceRange;
  };
}

export interface Tenant {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  email: string;
  capacity: number;
  subscriptionStatus: SubscriptionStatus;
  ownerUid?: string;
  settings: TenantSettings;
  createdAt: number;
  updatedAt: number;
}

export interface AppUser {
  uid: string;
  email: string;
  fullName: string;
  phone?: string;
  authProvider?: 'google' | 'phone';
  claimedInviteId?: string;
  role: UserRole;
  tenantIds: string[];
  linkedResidentIds: string[];
  permissions?: Partial<ModulePermissionsMap>;
  jobTitle?: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface UserInvite {
  id: string;
  tenantId: string;
  tenantIds?: string[];
  tenantName: string;
  inviteMethod: 'google' | 'phone';
  email?: string;
  phone?: string;
  fullName: string;
  role: UserRole;
  linkedResidentIds: string[];
  permissions?: Partial<ModulePermissionsMap>;
  jobTitle?: string;
  status: 'pending' | 'claimed';
  claimedBy?: string;
  createdBy: string;
  createdAt: number;
}

export interface FcmTokenRecord {
  token: string;
  tenantId: string;
  platform: string;
  userAgent: string;
  updatedAt: number;
}

export interface EmergencyContact {
  name: string;
  relationship: string;
  phone: string;
  isPrimary: boolean;
}

export type ResidentStatus = 'active' | 'hospitalized' | 'discharged';
export type MobilityLevel = 'independent' | 'assisted' | 'wheelchair' | 'bedridden';

export interface Resident {
  id: string;
  tenantId: string;
  fullName: string;
  preferredName?: string;
  birthDate: string;
  gender: 'F' | 'M' | 'Otro';
  roomNumber: string;
  bed?: string;
  admissionDate: string;
  status: ResidentStatus;
  mobilityLevel: MobilityLevel;
  bloodType: string;
  allergies: string[];
  diagnoses: string[];
  dietNotes: string;
  primaryDoctor: string;
  insuranceInfo?: string;
  emergencyContacts: EmergencyContact[];
  familyUserIds: string[];
  familyAccessEmails?: string[];
  familyAccessPhones?: string[];
  monthlyFee: number;
  avatarColor: string;
  createdAt: number;
  updatedAt: number;
}

export type GlucoseContext = 'fasting' | 'postprandial' | 'random';

export interface VitalRecord {
  id: string;
  tenantId: string;
  residentId: string;
  residentName: string;
  systolic: number;
  diastolic: number;
  heartRate: number;
  glucose?: number | null;
  glucoseContext?: GlucoseContext;
  temperature: number;
  spo2?: number | null;
  weight?: number | null;
  notes?: string;
  isOutOfRange: boolean;
  recordedAt: number;
  recordedBy: string;
  recordedByName: string;
}

export type VitalMetricKey = 'bloodPressure' | 'glucose' | 'heartRate' | 'temperature';
export type ComparisonPeriod = '1d' | '3d' | '7d' | '30d' | '180d';

export type MedicationRoute = 'oral' | 'sublingual' | 'topical' | 'injectable' | 'inhaled';
export type MedicationSupplySource = 'family' | 'pharmacy';
export type InventoryItemCategory = 'medication' | 'hygiene';
export type HygieneKind =
  | 'toilet_paper'
  | 'soap'
  | 'shampoo'
  | 'toothpaste'
  | 'diapers'
  | 'wipes'
  | 'lotion'
  | 'deodorant'
  | 'other';

export const HYGIENE_KIND_LABELS: Record<HygieneKind, string> = {
  toilet_paper: 'Papel de baño',
  soap: 'Jabón',
  shampoo: 'Shampoo',
  toothpaste: 'Pasta dental',
  diapers: 'Pañales / Ropa interior absorbente',
  wipes: 'Toallitas húmedas',
  lotion: 'Crema / Loción corporal',
  deodorant: 'Desodorante',
  other: 'Otro insumo de higiene',
};

export interface Medication {
  id: string;
  tenantId: string;
  residentId: string;
  residentName: string;
  /** Medicamento clínico o insumo de higiene personal vinculado al adulto mayor */
  category?: InventoryItemCategory;
  hygieneKind?: HygieneKind;
  name: string;
  dosage: string;
  presentation: string;
  route: MedicationRoute;
  frequency: string;
  scheduleTimes: string[];
  unitsPerDose?: number;
  /** Consumo diario estimado (útil en higiene cuando no hay horarios fijos) */
  estimatedDailyUnits?: number;
  unitsPerBox?: number;
  leadTimeDays?: number;
  supplySource?: MedicationSupplySource;
  stockCount: number;
  reorderThreshold: number;
  unit: string;
  prescribedBy: string;
  instructions: string;
  lastRestockedAt?: number;
  lastRestockedUnits?: number;
  active: boolean;
  updatedAt: number;
}

export type MedicationAdminStatus = 'administered' | 'skipped' | 'delayed' | 'refused';

export interface MedicationLog {
  id: string;
  tenantId: string;
  residentId: string;
  residentName: string;
  medicationId: string;
  medicationName: string;
  dosage: string;
  scheduledTime: string;
  unitsConsumed?: number;
  status: MedicationAdminStatus;
  notes?: string;
  administeredAt: number;
  administeredBy: string;
  administeredByName: string;
}

export type ShiftType = 'morning' | 'afternoon' | 'night';
export type MoodLevel = 'happy' | 'calm' | 'tired' | 'anxious' | 'pain';
export type CareQualityLevel = 'good' | 'regular' | 'poor';

export interface DailyNote {
  id: string;
  tenantId: string;
  residentId: string;
  residentName: string;
  shift: ShiftType;
  mood: MoodLevel;
  appetite: CareQualityLevel;
  hydration: CareQualityLevel;
  sleepQuality: CareQualityLevel;
  clinicalSummary: string;
  activities?: string;
  visibleToFamily: boolean;
  createdAt: number;
  createdBy: string;
  createdByName: string;
}

export interface ShiftHandoff {
  id: string;
  tenantId: string;
  shiftOutgoing: ShiftType;
  shiftIncoming: ShiftType;
  deliveredBy: string;
  deliveredByName: string;
  receivedByName: string;
  generalSummary: string;
  criticalResidentIds: string[];
  pendingTasks: string[];
  incidentsReport?: string;
  acknowledged: boolean;
  createdAt: number;
}

export type AppointmentType = 'medical' | 'family_visit' | 'therapy' | 'lab';
export type AppointmentStatus = 'scheduled' | 'completed' | 'cancelled';

export interface Appointment {
  id: string;
  tenantId: string;
  residentId: string;
  residentName: string;
  type: AppointmentType;
  title: string;
  specialistOrVisitor: string;
  location: string;
  scheduledAt: number;
  durationMinutes: number;
  status: AppointmentStatus;
  notes?: string;
  createdBy: string;
  createdAt: number;
}

export type NotificationAudience = 'linked_family' | 'staff_and_admin' | 'specific_users';
export type NotificationType = 'vitals_alert' | 'medication' | 'daily_note' | 'billing' | 'shift';
export type NotificationSeverity = 'info' | 'warning' | 'critical';

export interface AppNotification {
  id: string;
  tenantId: string;
  residentId?: string | null;
  residentName?: string | null;
  targetAudience: NotificationAudience;
  targetUserIds: string[];
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  body: string;
  readBy: string[];
  createdAt: number;
  createdBy: string;
  createdByName: string;
}

export type PaymentStatus = 'paid' | 'pending' | 'overdue';
export type PaymentMethod = 'transfer' | 'card' | 'cash' | 'check';

export interface PaymentRecord {
  id: string;
  tenantId: string;
  residentId: string;
  residentName: string;
  periodLabel: string;
  concept: string;
  amount: number;
  currency: string;
  dueDate: string;
  paidAt?: number | null;
  status: PaymentStatus;
  method?: PaymentMethod;
  referenceNumber?: string;
  receiptFolio: string;
  notes?: string;
  recordedBy: string;
  recordedByName: string;
  createdAt: number;
}
