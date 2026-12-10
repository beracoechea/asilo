import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BellRing,
  Calendar,
  CreditCard,
  Heart,
  Phone,
  Pill,
  Sparkles,
  Stethoscope,
  Thermometer,
  Droplets,
  ChevronRight,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ResidentStatsPanel } from '../components/ResidentStatsPanel';
import {
  calculateMedicationForecast,
  subscribeVitals,
  subscribeMedications,
  subscribeDailyNotes,
  subscribeAppointments,
  subscribePayments,
} from '../services/firestore';
import { getNotificationPermissionState } from '../services/notifications';
import type {
  Appointment,
  DailyNote,
  Medication,
  PaymentRecord,
  VitalRecord,
} from '../types';
import {
  APPOINTMENT_TYPE_META,
  MOOD_LABELS,
  PAYMENT_STATUS_META,
  QUALITY_LABELS,
  SHIFT_LABELS,
  calculateAge,
  formatCurrency,
  formatDateTime,
  formatRelativeTime,
  getInitials,
} from '../utils/format';

export function FamilyDashboardPage() {
  const {
    profile,
    activeTenant,
    activeTenantId,
    residents,
    selectedResident,
    enablePushNotifications,
  } = useApp();
  const navigate = useNavigate();

  const [vitals, setVitals] = useState<VitalRecord[]>([]);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [notes, setNotes] = useState<DailyNote[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [showStatsPanel, setShowStatsPanel] = useState(true);

  useEffect(() => {
    if (profile?.role === 'family' && residents.length > 1 && !selectedResident) {
      navigate('/select-resident');
    }
  }, [profile, residents, selectedResident, navigate]);

  useEffect(() => {
    if (!activeTenantId || !selectedResident) return;
    const rid = selectedResident.id;
    const unsubVitals = subscribeVitals(activeTenantId, rid, setVitals);
    const unsubMeds = subscribeMedications(activeTenantId, rid, setMedications);
    const unsubNotes = subscribeDailyNotes(activeTenantId, rid, true, setNotes);
    const unsubAppts = subscribeAppointments(activeTenantId, rid, setAppointments);
    const unsubPayments = subscribePayments(activeTenantId, rid, setPayments);
    return () => {
      unsubVitals();
      unsubMeds();
      unsubNotes();
      unsubAppts();
      unsubPayments();
    };
  }, [activeTenantId, selectedResident]);

  if (!selectedResident) {
    return (
      <div className="card-warm p-8 text-center">
        <p className="text-base font-bold text-ink">
          No hay un adulto mayor seleccionado para mostrar.
        </p>
        <Link to="/select-resident" className="btn-primary mt-4 inline-flex">
          Ir al selector de familiar
        </Link>
      </div>
    );
  }

  const latestVital = vitals[0];
  const latestNote = notes[0];
  const upcomingAppts = appointments
    .filter((a) => a.status === 'scheduled' && a.scheduledAt >= Date.now() - 3600_000)
    .slice(0, 3);
  const pendingPayments = payments.filter((p) => p.status !== 'paid');

  const handleEnablePush = async () => {
    const res = await enablePushNotifications();
    setPushStatus(
      res.ok
        ? 'Notificaciones push activadas en este dispositivo.'
        : res.reason || 'No se pudieron activar.'
    );
  };

  return (
    <div className="space-y-6">
      {/* Cabecera cálida del Adulto Mayor */}
      <section className="card-warm p-6 sm:p-7 bg-gradient-to-br from-white via-white to-cream-100/70">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl text-white font-extrabold text-2xl flex items-center justify-center shrink-0 shadow-warm"
              style={{ backgroundColor: selectedResident.avatarColor || '#466B56' }}
            >
              {getInitials(selectedResident.fullName)}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-2xl font-extrabold text-ink">
                  {selectedResident.preferredName || selectedResident.fullName}
                </h2>
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-sage-100 text-sage-800">
                  Estable en residencia
                </span>
              </div>
              <p className="text-sm text-ink-muted mt-0.5">
                {selectedResident.fullName} · {calculateAge(selectedResident.birthDate)} años · Habitación{' '}
                <strong>{selectedResident.roomNumber}</strong>
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-2.5">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-sage-800 bg-cream-100 px-2.5 py-1 rounded-xl">
                  <Stethoscope className="w-3.5 h-3.5 text-sage-600" />
                  {selectedResident.primaryDoctor}
                </span>
                {selectedResident.allergies.map((al) => (
                  <span
                    key={al}
                    className="inline-flex items-center gap-1 text-xs font-semibold bg-terracotta-50 text-terracotta-700 px-2.5 py-1 rounded-xl border border-terracotta-100"
                  >
                    <AlertTriangle className="w-3 h-3" />
                    Alergia: {al}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
            {activeTenant?.phone && (
              <a href={`tel:${activeTenant.phone}`} className="btn-secondary text-sm">
                <Phone className="w-4 h-4 text-sage-600" />
                Llamar a Enfermería
              </a>
            )}
            {getNotificationPermissionState() !== 'granted' && (
              <button
                type="button"
                onClick={handleEnablePush}
                className="btn-primary text-sm"
              >
                <BellRing className="w-4 h-4" />
                Activar alertas en celular
              </button>
            )}
          </div>
        </div>
        {pushStatus && (
          <p className="mt-3 text-xs font-semibold text-sage-700 bg-sage-50 px-3.5 py-2 rounded-xl">
            {pushStatus}
          </p>
        )}
      </section>

      {/* Resumen de Signos Vitales Recientes */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-lg font-extrabold text-ink">Últimos Signos Vitales</h3>
            <p className="text-xs text-ink-muted">
              {latestVital
                ? `Registrado ${formatRelativeTime(latestVital.recordedAt)} por ${latestVital.recordedByName}`
                : 'Aún sin tomas registradas'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowStatsPanel((prev) => !prev)}
            className="inline-flex items-center gap-1 text-sm font-bold text-sage-700 hover:text-sage-900"
          >
            {showStatsPanel ? 'Ocultar gráficas' : 'Ver gráficas de tendencia'}
            <ChevronRight
              className={`w-4 h-4 transition-transform ${showStatsPanel ? 'rotate-90' : ''}`}
            />
          </button>
        </div>

        {latestVital ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="card-warm p-4">
              <div className="flex items-center justify-between text-ink-muted text-xs font-semibold">
                <span>Presión Arterial</span>
                <Activity className="w-4 h-4 text-sage-600" />
              </div>
              <p className="text-2xl font-extrabold text-ink mt-2">
                {latestVital.systolic}/{latestVital.diastolic}
                <span className="text-xs font-semibold text-ink-muted ml-1">mmHg</span>
              </p>
              <span className="inline-block mt-2 text-[11px] font-bold px-2 py-0.5 rounded-lg bg-sage-50 text-sage-700">
                Meta 90-135 / 60-85
              </span>
            </div>

            <div className="card-warm p-4">
              <div className="flex items-center justify-between text-ink-muted text-xs font-semibold">
                <span>Glucosa Capilar</span>
                <Droplets className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-extrabold text-ink mt-2">
                {latestVital.glucose ?? '—'}
                <span className="text-xs font-semibold text-ink-muted ml-1">mg/dL</span>
              </p>
              <span className="inline-block mt-2 text-[11px] font-bold px-2 py-0.5 rounded-lg bg-cream-100 text-ink-muted">
                {latestVital.glucoseContext === 'fasting' ? 'En ayuno' : 'Postprandial'}
              </span>
            </div>

            <div className="card-warm p-4">
              <div className="flex items-center justify-between text-ink-muted text-xs font-semibold">
                <span>Frec. Cardíaca</span>
                <Heart className="w-4 h-4 text-terracotta-500" />
              </div>
              <p className="text-2xl font-extrabold text-ink mt-2">
                {latestVital.heartRate}
                <span className="text-xs font-semibold text-ink-muted ml-1">lpm</span>
              </p>
              <span className="inline-block mt-2 text-[11px] font-bold px-2 py-0.5 rounded-lg bg-sage-50 text-sage-700">
                SpO2: {latestVital.spo2 ?? 97}%
              </span>
            </div>

            <div className="card-warm p-4">
              <div className="flex items-center justify-between text-ink-muted text-xs font-semibold">
                <span>Temperatura</span>
                <Thermometer className="w-4 h-4 text-sage-600" />
              </div>
              <p className="text-2xl font-extrabold text-ink mt-2">
                {latestVital.temperature.toFixed(1)}
                <span className="text-xs font-semibold text-ink-muted ml-1">°C</span>
              </p>
              <span className="inline-block mt-2 text-[11px] font-bold px-2 py-0.5 rounded-lg bg-sage-50 text-sage-700">
                Rango normal
              </span>
            </div>
          </div>
        ) : (
          <div className="card-warm p-6 text-sm text-ink-muted">
            Enfermería aún no ha registrado signos vitales para este periodo.
          </div>
        )}

        {showStatsPanel && vitals.length > 0 && (
          <div className="mt-5">
            <ResidentStatsPanel
              vitals={vitals}
              vitalRanges={activeTenant?.settings?.vitalRanges}
              residentName={selectedResident.preferredName || selectedResident.fullName}
            />
          </div>
        )}
      </section>

      {/* Nota Diaria de Bienestar + Medicamentos Activos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="card-warm p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-sage-100 text-sage-700 flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-ink">Bitácora de Bienestar Diario</h3>
                <p className="text-xs text-ink-muted">Notas compartidas por enfermería</p>
              </div>
            </div>
          </div>

          {latestNote ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-3 py-1 rounded-xl text-xs font-bold ${
                    MOOD_LABELS[latestNote.mood].badge
                  }`}
                >
                  {MOOD_LABELS[latestNote.mood].label}
                </span>
                <span className="px-2.5 py-1 rounded-xl text-xs font-semibold bg-cream-100 text-ink">
                  Turno {SHIFT_LABELS[latestNote.shift]}
                </span>
                <span className="text-xs text-ink-soft ml-auto">
                  {formatDateTime(latestNote.createdAt)}
                </span>
              </div>

              <p className="text-sm text-ink leading-relaxed bg-cream-50 p-4 rounded-2xl border border-cream-100">
                “{latestNote.clinicalSummary}”
              </p>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-2xl bg-cream-50">
                  <p className="text-[11px] text-ink-muted">Apetito</p>
                  <p className="text-xs font-bold text-ink mt-0.5">
                    {QUALITY_LABELS[latestNote.appetite]}
                  </p>
                </div>
                <div className="p-2.5 rounded-2xl bg-cream-50">
                  <p className="text-[11px] text-ink-muted">Hidratación</p>
                  <p className="text-xs font-bold text-ink mt-0.5">
                    {QUALITY_LABELS[latestNote.hydration]}
                  </p>
                </div>
                <div className="p-2.5 rounded-2xl bg-cream-50">
                  <p className="text-[11px] text-ink-muted">Descanso</p>
                  <p className="text-xs font-bold text-ink mt-0.5">
                    {QUALITY_LABELS[latestNote.sleepQuality]}
                  </p>
                </div>
              </div>

              {notes.length > 1 && (
                <div className="pt-2 border-t border-cream-100 space-y-2">
                  <p className="text-xs font-bold text-ink-muted">Notas anteriores</p>
                  {notes.slice(1, 3).map((n) => (
                    <div key={n.id} className="text-xs text-ink-muted flex justify-between gap-2">
                      <span className="truncate">{n.clinicalSummary}</span>
                      <span className="shrink-0 text-ink-soft">{formatDateTime(n.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-ink-muted">No hay notas diarias compartidas todavía.</p>
          )}
        </section>

        {/* Medicamentos Activos */}
        <section className="card-warm p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-800 flex items-center justify-center">
                <Pill className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-ink">Tratamiento y Medicamentos</h3>
                <p className="text-xs text-ink-muted">Horarios y disponibilidad en botiquín</p>
              </div>
            </div>
          </div>

          {medications.length === 0 ? (
            <p className="text-sm text-ink-muted">Sin medicamentos activos registrados.</p>
          ) : (
            <div className="space-y-3">
              {medications.map((med) => {
                const fc = calculateMedicationForecast(med, []);
                const lowStock =
                  fc.urgency === 'out_of_stock' ||
                  fc.urgency === 'critical' ||
                  fc.urgency === 'reorder_now';
                return (
                  <div
                    key={med.id}
                    className="p-3.5 rounded-2xl bg-cream-50 border border-cream-100 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink truncate">
                        {med.name} · <span className="text-sage-700">{med.dosage}</span>
                      </p>
                      <p className="text-xs text-ink-muted mt-0.5">
                        {med.frequency} ({med.scheduleTimes.join(', ')})
                      </p>
                      {fc.daysRemaining != null && (
                        <p className="text-[11px] font-semibold text-sage-800 mt-1">
                          Cobertura estimada: ~{fc.daysRemaining} días
                          {fc.depletionDateMs
                            ? ` (hasta ${new Date(fc.depletionDateMs).toLocaleDateString('es-MX', {
                                day: 'numeric',
                                month: 'short',
                              })})`
                            : ''}
                        </p>
                      )}
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-xl text-xs font-bold shrink-0 ${
                        lowStock
                          ? 'bg-terracotta-50 text-terracotta-700 border border-terracotta-100'
                          : 'bg-sage-100 text-sage-800'
                      }`}
                    >
                      {med.stockCount} {med.unit}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Próximas Visitas/Citas y Estado de Pagos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="card-warm p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <Calendar className="w-5 h-5 text-sage-600" />
              <h3 className="text-base font-extrabold text-ink">Próximas Citas y Visitas</h3>
            </div>
            <Link to="/schedule" className="text-xs font-bold text-sage-700 hover:underline">
              Ver agenda
            </Link>
          </div>

          {upcomingAppts.length === 0 ? (
            <p className="text-sm text-ink-muted">Sin citas próximas programadas.</p>
          ) : (
            <div className="space-y-3">
              {upcomingAppts.map((appt) => (
                <div
                  key={appt.id}
                  className="p-3.5 rounded-2xl bg-cream-50 border border-cream-100 flex items-center justify-between gap-3"
                >
                  <div>
                    <span
                      className={`inline-block px-2 py-0.5 rounded-lg text-[11px] font-bold mb-1 ${
                        APPOINTMENT_TYPE_META[appt.type].className
                      }`}
                    >
                      {APPOINTMENT_TYPE_META[appt.type].label}
                    </span>
                    <p className="text-sm font-bold text-ink">{appt.title}</p>
                    <p className="text-xs text-ink-muted">{appt.specialistOrVisitor}</p>
                  </div>
                  <p className="text-xs font-bold text-sage-800 shrink-0">
                    {formatDateTime(appt.scheduledAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card-warm p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <CreditCard className="w-5 h-5 text-sage-600" />
              <h3 className="text-base font-extrabold text-ink">Estado de Cuenta y Recibos</h3>
            </div>
            <Link to="/payments" className="text-xs font-bold text-sage-700 hover:underline">
              Ver comprobantes
            </Link>
          </div>

          {payments.length === 0 ? (
            <p className="text-sm text-ink-muted">No hay movimientos de pago registrados.</p>
          ) : (
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-sage-50/70 border border-sage-100 flex items-center justify-between">
                <div>
                  <p className="text-xs text-ink-muted">Estatus actual</p>
                  <p className="text-sm font-extrabold text-ink">
                    {pendingPayments.length === 0
                      ? 'Al corriente en mensualidades'
                      : `${pendingPayments.length} cargo(s) pendiente(s)`}
                  </p>
                </div>
                <Link to="/payments" className="btn-secondary !min-h-[38px] !py-1.5 !px-3.5 text-xs">
                  Consultar
                </Link>
              </div>
              {payments.slice(0, 2).map((pay) => (
                <div
                  key={pay.id}
                  className="flex items-center justify-between text-xs p-3 rounded-2xl bg-cream-50"
                >
                  <div>
                    <p className="font-bold text-ink">{pay.periodLabel}</p>
                    <p className="text-ink-muted">{pay.receiptFolio}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-extrabold text-ink">
                      {formatCurrency(pay.amount, pay.currency)}
                    </p>
                    <span
                      className={`inline-block mt-0.5 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                        PAYMENT_STATUS_META[pay.status].className
                      }`}
                    >
                      {PAYMENT_STATUS_META[pay.status].label}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
