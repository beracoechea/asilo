import type {
  AppointmentType,
  CareQualityLevel,
  MobilityLevel,
  MoodLevel,
  PaymentStatus,
  ShiftType,
  UserRole,
} from '../types';

export function calculateAge(birthDate: string): number {
  if (!birthDate) return 0;
  const birth = new Date(birthDate);
  if (Number.isNaN(birth.getTime())) return 0;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

export function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

export function formatDateTime(ts?: number | null): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts));
}

export function formatDateLong(ts?: number | string | null): string {
  if (!ts) return '—';
  const d = typeof ts === 'string' ? new Date(`${ts}T12:00:00`) : new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

export function formatRelativeTime(ts: number): string {
  const diffMin = Math.round((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Hace un momento';
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffHrs = Math.round(diffMin / 60);
  if (diffHrs < 24) return `Hace ${diffHrs} h`;
  const diffDays = Math.round(diffHrs / 24);
  return `Hace ${diffDays} día${diffDays === 1 ? '' : 's'}`;
}

export function formatCurrency(amount: number, currency = 'MXN'): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount);
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Dirección / Admin',
  staff: 'Enfermería / Cuidados',
  family: 'Familiar Vinculado',
};

export const SHIFT_LABELS: Record<ShiftType, string> = {
  morning: 'Matutino',
  afternoon: 'Vespertino',
  night: 'Nocturno',
};

export const MOOD_LABELS: Record<MoodLevel, { label: string; badge: string }> = {
  happy: { label: 'Alegre y participativo', badge: 'bg-sage-100 text-sage-800' },
  calm: { label: 'Tranquilo y estable', badge: 'bg-cream-100 text-ink' },
  tired: { label: 'Somnoliento / cansado', badge: 'bg-amber-100 text-amber-900' },
  anxious: { label: 'Inquieto / ansioso', badge: 'bg-orange-100 text-orange-900' },
  pain: { label: 'Refiere molestia', badge: 'bg-terracotta-100 text-terracotta-700' },
};

export const QUALITY_LABELS: Record<CareQualityLevel, string> = {
  good: 'Óptimo',
  regular: 'Regular',
  poor: 'Bajo',
};

export const MOBILITY_LABELS: Record<MobilityLevel, string> = {
  independent: 'Independiente',
  assisted: 'Marcha asistida / bastón',
  wheelchair: 'Silla de ruedas',
  bedridden: 'Cuidados en cama',
};

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; className: string }
> = {
  paid: { label: 'Pagado', className: 'bg-sage-100 text-sage-800 border-sage-200' },
  pending: { label: 'Pendiente', className: 'bg-amber-50 text-amber-900 border-amber-200' },
  overdue: { label: 'Vencido', className: 'bg-terracotta-50 text-terracotta-700 border-terracotta-100' },
};

export const APPOINTMENT_TYPE_META: Record<
  AppointmentType,
  { label: string; className: string }
> = {
  medical: { label: 'Consulta Médica', className: 'bg-sage-100 text-sage-800' },
  family_visit: { label: 'Visita Familiar', className: 'bg-amber-100 text-amber-900' },
  therapy: { label: 'Terapia / Rehab', className: 'bg-blue-50 text-blue-800' },
  lab: { label: 'Laboratorio / Estudios', className: 'bg-purple-50 text-purple-800' },
};
