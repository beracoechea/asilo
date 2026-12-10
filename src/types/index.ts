export type UserRole = 'admin' | 'staff' | 'family';

export type SubscriptionStatus = 'active' | 'trial' | 'past_due' | 'suspended';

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
  jobTitle?: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface UserInvite {
  id: string;
  tenantId: string;
  tenantName: string;
  inviteMethod: 'google' | 'phone';
  email?: string;
  phone?: string;
  fullName: string;
  role: UserRole;
  linkedResidentIds: string[];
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

export interface Medication {
  id: string;
  tenantId: string;
  residentId: string;
  residentName: string;
  name: string;
  dosage: string;
  presentation: string;
  route: MedicationRoute;
  frequency: string;
  scheduleTimes: string[];
  stockCount: number;
  reorderThreshold: number;
  unit: string;
  prescribedBy: string;
  instructions: string;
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
