import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  Edit3,
  FileText,
  HeartPulse,
  Mail,
  Phone,
  Pill,
  Plus,
  ShieldAlert,
  Smartphone,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  DisplayModeToggle,
  DistributionBarsCard,
  ExcelTableCard,
  FindingsPanel,
  TimelineProjectionChart,
  exportRowsToCsv,
  useViewDisplayMode,
  type FindingInsight,
  type TimePointSeries,
} from '../components/DataViewPrimitives';
import { ResidentFormModal } from '../components/ResidentFormModal';
import { ResidentStatsPanel } from '../components/ResidentStatsPanel';
import {
  addDailyNote,
  calculateMedicationForecast,
  logMedicationAdministration,
  recordVitalSigns,
  saveMedication,
  subscribeDailyNotes,
  subscribeMedicationLogs,
  subscribeMedications,
  subscribeVitals,
} from '../services/firestore';
import type {
  CareQualityLevel,
  DailyNote,
  GlucoseContext,
  Medication,
  MedicationLog,
  MedicationRoute,
  MoodLevel,
  ShiftType,
  VitalRecord,
} from '../types';
import {
  MOBILITY_LABELS,
  MOOD_LABELS,
  QUALITY_LABELS,
  SHIFT_LABELS,
  calculateAge,
  formatDateLong,
  formatDateTime,
  getInitials,
} from '../utils/format';

type ClinicalTab = 'vitals' | 'stats' | 'medications' | 'notes' | 'profile';

const QUALITY_SCORE: Record<CareQualityLevel, number> = {
  good: 100,
  regular: 65,
  poor: 30,
};

const MOOD_SCORE: Record<MoodLevel, number> = {
  happy: 100,
  calm: 88,
  tired: 62,
  anxious: 45,
  pain: 25,
};

export function ResidentClinicalPage() {
  const { residentId } = useParams<{ residentId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { activeTenant, activeTenantId, profile, residents, canView, canEdit } = useApp();

  const resident = residents.find((r) => r.id === residentId) || null;
  const isFamily = profile?.role === 'family';

  const canViewVitals = isFamily || canView('vitals');
  const canEditVitals = !isFamily && canEdit('vitals');
  const canViewStats = isFamily || canView('stats');

  const canViewMeds = isFamily || canView('medications');
  const canEditMeds = !isFamily && canEdit('medications');

  const canViewNotes = isFamily || canView('notes');
  const canEditNotes = !isFamily && canEdit('notes');

  const canEditResidentProfile = !isFamily && canEdit('residents');

  const initialTab = (searchParams.get('tab') as ClinicalTab) || 'vitals';
  const [tab, setTab] = useState<ClinicalTab>(initialTab);
  const [showEditResidentModal, setShowEditResidentModal] = useState(false);

  // Modos de visualización por sub-sección del expediente
  const [vitalsMode, setVitalsMode] = useViewDisplayMode('resident_vitals', 'cards');
  const [medsMode, setMedsMode] = useViewDisplayMode('resident_meds', 'cards');
  const [notesMode, setNotesMode] = useViewDisplayMode('resident_notes', 'cards');

  const [vitals, setVitals] = useState<VitalRecord[]>([]);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [medLogs, setMedLogs] = useState<MedicationLog[]>([]);
  const [notes, setNotes] = useState<DailyNote[]>([]);

  // Form signos vitales
  const [showVitalForm, setShowVitalForm] = useState(false);
  const [systolic, setSystolic] = useState('120');
  const [diastolic, setDiastolic] = useState('76');
  const [heartRate, setHeartRate] = useState('72');
  const [glucose, setGlucose] = useState('102');
  const [glucoseContext, setGlucoseContext] = useState<GlucoseContext>('fasting');
  const [temperature, setTemperature] = useState('36.5');
  const [spo2, setSpo2] = useState('97');
  const [vitalNotes, setVitalNotes] = useState('');
  const [notifyFamilyAlert, setNotifyFamilyAlert] = useState(true);
  const [savingVital, setSavingVital] = useState(false);

  // Form nuevo medicamento
  const [showMedForm, setShowMedForm] = useState(false);
  const [medName, setMedName] = useState('');
  const [medDosage, setMedDosage] = useState('');
  const [medRoute, setMedRoute] = useState<MedicationRoute>('oral');
  const [medFreq, setMedFreq] = useState('Cada 12 horas');
  const [medTimes, setMedTimes] = useState('08:00, 20:00');
  const [medStock, setMedStock] = useState('30');
  const [medThreshold, setMedThreshold] = useState('8');
  const [medUnit, setMedUnit] = useState('tabletas');
  const [medInstructions, setMedInstructions] = useState('');
  const [savingMed, setSavingMed] = useState(false);

  // Form nota diaria
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [shift, setShift] = useState<ShiftType>('morning');
  const [mood, setMood] = useState<MoodLevel>('calm');
  const [appetite, setAppetite] = useState<CareQualityLevel>('good');
  const [hydration, setHydration] = useState<CareQualityLevel>('good');
  const [sleepQuality, setSleepQuality] = useState<CareQualityLevel>('good');
  const [clinicalSummary, setClinicalSummary] = useState('');
  const [activities, setActivities] = useState('');
  const [visibleToFamily, setVisibleToFamily] = useState(true);
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    const targetTid = resident?.tenantId || activeTenantId;
    if (!targetTid || !residentId || !profile) return;

    const unsubs: Array<() => void> = [];
    if (canViewVitals || canViewStats) {
      unsubs.push(subscribeVitals(targetTid, residentId, setVitals));
    }
    if (canViewMeds) {
      unsubs.push(subscribeMedications(targetTid, residentId, setMedications));
      unsubs.push(subscribeMedicationLogs(targetTid, residentId, setMedLogs));
    }
    if (canViewNotes) {
      unsubs.push(subscribeDailyNotes(targetTid, residentId, isFamily, setNotes));
    }
    return () => unsubs.forEach((u) => u());
  }, [
    activeTenantId,
    resident?.tenantId,
    residentId,
    profile,
    isFamily,
    canViewVitals,
    canViewStats,
    canViewMeds,
    canViewNotes,
  ]);

  // Analítica temporal para Signos Vitales
  const vitalsFindings = useMemo<FindingInsight[]>(() => {
    if (!vitals.length) {
      return [
        {
          title: 'Sin registros suficientes de signos vitales',
          detail: 'Registra tomas periódicas para activar el motor de detección de tendencias.',
          tone: 'projection',
        },
      ];
    }
    const outCount = vitals.filter((v) => v.isOutOfRange).length;
    const outPct = Math.round((outCount / vitals.length) * 100);
    const recent5 = vitals.slice(0, 5);
    const avgSys = Math.round(
      recent5.reduce((s, v) => s + v.systolic, 0) / recent5.length
    );
    const avgDia = Math.round(
      recent5.reduce((s, v) => s + v.diastolic, 0) / recent5.length
    );

    return [
      {
        title: `Estabilidad hemodinámica: ${100 - outPct}% de tomas en rango meta`,
        detail: `De ${vitals.length} mediciones históricas, ${outCount} presentaron desviación respecto al rango geriátrico de referencia.`,
        tone: outPct > 25 ? 'warning' : 'positive',
      },
      {
        title: `Promedio reciente (últimas ${recent5.length} tomas): ${avgSys}/${avgDia} mmHg`,
        detail:
          avgSys > 135
            ? 'Tendencia sistólica ligeramente elevada; valorar horario de antihipertensivo.'
            : 'Presión arterial media dentro de parámetros esperados.',
        tone: avgSys > 135 ? 'critical' : 'projection',
      },
    ];
  }, [vitals]);

  // Analítica temporal para Kardex y Medicamentos del Paciente
  const medsAnalytics = useMemo(() => {
    const adminCount = medLogs.filter((l) => l.status === 'administered').length;
    const totalLogs = medLogs.length;
    const adherencePct = totalLogs > 0 ? Math.round((adminCount / totalLogs) * 100) : 100;

    const forecastBars = medications.map((m) => {
      const fc = calculateMedicationForecast(m, medLogs);
      return {
        label: `${m.name} (${m.dosage})`,
        value: fc.daysRemaining ?? 30,
        helper: `${m.stockCount} ${m.unit}`,
        tone:
          fc.urgency === 'out_of_stock' || fc.urgency === 'critical'
            ? ('terracotta' as const)
            : fc.urgency === 'reorder_now'
            ? ('amber' as const)
            : ('sage' as const),
      };
    });

    const findings: FindingInsight[] = [
      {
        title: `Adherencia terapéutica en Kardex: ${adherencePct}%`,
        detail: `${adminCount} de ${totalLogs} dosis registradas fueron administradas satisfactoriamente.`,
        tone: adherencePct < 90 ? 'warning' : 'positive',
      },
      {
        title: `Carga farmacológica actual: ${medications.length} medicamento(s) activos`,
        detail:
          medications.length >= 5
            ? 'Polifarmacia geriátrica detectada (≥ 5 fármacos). Mantener vigilancia de horarios e interacciones.'
            : 'Esquema farmacológico controlado.',
        tone: medications.length >= 5 ? 'projection' : 'positive',
      },
    ];

    return { forecastBars, findings };
  }, [medications, medLogs]);

  // Analítica temporal para Notas Clínicas Diarias
  const notesAnalytics = useMemo(() => {
    const chronological = [...notes].slice(0, 8).reverse();
    const wellnessSeries: TimePointSeries[] = chronological.map((n) => {
      const score = Math.round(
        (MOOD_SCORE[n.mood] +
          QUALITY_SCORE[n.appetite] +
          QUALITY_SCORE[n.hydration] +
          QUALITY_SCORE[n.sleepQuality]) /
          4
      );
      return {
        label: new Date(n.createdAt).toLocaleDateString('es-MX', {
          day: '2-digit',
          month: 'short',
        }),
        value: score,
        projected: false,
        hint: SHIFT_LABELS[n.shift].slice(0, 3),
      };
    });

    if (wellnessSeries.length >= 2) {
      const last = wellnessSeries[wellnessSeries.length - 1].value;
      const prev = wellnessSeries[wellnessSeries.length - 2].value;
      const proj = Math.min(100, Math.max(25, Math.round(last + (last - prev) * 0.5)));
      wellnessSeries.push({
        label: 'Proy.',
        value: proj,
        projected: true,
        hint: 'Tendencia',
      });
    }

    const moodItems = [
      {
        label: 'Alegre / Tranquilo',
        value: notes.filter((n) => n.mood === 'happy' || n.mood === 'calm').length,
        tone: 'sage' as const,
      },
      {
        label: 'Cansado',
        value: notes.filter((n) => n.mood === 'tired').length,
        tone: 'amber' as const,
      },
      {
        label: 'Inquieto / Con molestia',
        value: notes.filter((n) => n.mood === 'anxious' || n.mood === 'pain').length,
        tone: 'terracotta' as const,
      },
    ];

    const poorHydration = notes.filter((n) => n.hydration === 'poor').length;
    const poorSleep = notes.filter((n) => n.sleepQuality === 'poor').length;

    const findings: FindingInsight[] = [
      {
        title:
          poorHydration > 0
            ? `Atención: ${poorHydration} turno(s) con hidratación baja`
            : 'Hidratación y apetito estables en bitácora',
        detail:
          poorHydration > 0
            ? 'Reforzar oferta de líquidos fraccionados en turnos matutino y vespertino.'
            : 'Los registros recientes reflejan buena ingesta hídrica y alimentaria.',
        tone: poorHydration > 0 ? 'warning' : 'positive',
      },
      {
        title:
          poorSleep > 0
            ? `${poorSleep} reporte(s) de descanso nocturno interrumpido`
            : 'Calidad de sueño conservada',
        detail:
          poorSleep > 0
            ? 'Valorar confort ambiental nocturno y somnolencia diurna.'
            : 'Sin alteraciones relevantes del ciclo sueño-vigilia.',
        tone: poorSleep > 0 ? 'warning' : 'projection',
      },
    ];

    return { wellnessSeries, moodItems, findings };
  }, [notes]);

  if (!resident) {
    return (
      <div className="card-warm p-8 text-center">
        <p className="text-base font-bold text-ink">
          Residente no encontrado o sin permisos.
        </p>
        <button
          type="button"
          onClick={() => navigate(isFamily ? '/family' : '/residents')}
          className="btn-secondary mt-4"
        >
          Volver
        </button>
      </div>
    );
  }

  const effectiveTenantId = resident.tenantId || activeTenantId || '';

  const handleSaveVital = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveTenantId || !profile || !canEditVitals) return;
    setSavingVital(true);
    try {
      await recordVitalSigns({
        tenantId: effectiveTenantId,
        resident,
        systolic: Number(systolic),
        diastolic: Number(diastolic),
        heartRate: Number(heartRate),
        glucose: glucose ? Number(glucose) : null,
        glucoseContext,
        temperature: Number(temperature),
        spo2: spo2 ? Number(spo2) : null,
        notes: vitalNotes,
        author: profile,
        settings: activeTenant?.settings,
        notifyFamilyIfAlert: notifyFamilyAlert,
      });
      setVitalNotes('');
      setShowVitalForm(false);
    } finally {
      setSavingVital(false);
    }
  };

  const handleSaveMedication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveTenantId || !canEditMeds) return;
    setSavingMed(true);
    try {
      await saveMedication(effectiveTenantId, {
        residentId: resident.id,
        residentName: resident.fullName,
        name: medName.trim(),
        dosage: medDosage.trim(),
        presentation: medUnit,
        route: medRoute,
        frequency: medFreq,
        scheduleTimes: medTimes
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        stockCount: Number(medStock) || 0,
        reorderThreshold: Number(medThreshold) || 5,
        unit: medUnit,
        prescribedBy: resident.primaryDoctor,
        instructions: medInstructions.trim(),
        active: true,
      });
      setMedName('');
      setMedDosage('');
      setMedInstructions('');
      setShowMedForm(false);
    } finally {
      setSavingMed(false);
    }
  };

  const handleAdministerMed = async (
    med: Medication,
    status: MedicationLog['status'] = 'administered'
  ) => {
    if (!effectiveTenantId || !profile || !canEditMeds) return;
    await logMedicationAdministration({
      tenantId: effectiveTenantId,
      medication: med,
      scheduledTime: med.scheduleTimes[0] || 'Horario programado',
      status,
      author: profile,
      residentFamilyIds: resident.familyUserIds,
    });
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveTenantId || !profile || !canEditNotes) return;
    setSavingNote(true);
    try {
      await addDailyNote({
        tenantId: effectiveTenantId,
        resident,
        shift,
        mood,
        appetite,
        hydration,
        sleepQuality,
        clinicalSummary,
        activities,
        visibleToFamily,
        author: profile,
      });
      setClinicalSummary('');
      setActivities('');
      setShowNoteForm(false);
    } finally {
      setSavingNote(false);
    }
  };

  const availableTabs = [
    ...(canViewVitals
      ? [{ id: 'vitals' as const, label: 'Signos Vitales', icon: Activity }]
      : []),
    ...(canViewStats
      ? [{ id: 'stats' as const, label: 'Estadísticas Clínicas', icon: TrendingUp }]
      : []),
    ...(canViewMeds
      ? [{ id: 'medications' as const, label: 'Medicamentos / Kardex', icon: Pill }]
      : []),
    ...(canViewNotes
      ? [{ id: 'notes' as const, label: 'Notas Diarias', icon: FileText }]
      : []),
    { id: 'profile' as const, label: 'Ficha y Accesos', icon: ShieldAlert },
  ];

  const selectTab = (nextTab: ClinicalTab) => {
    setTab(nextTab);
    if (nextTab === 'stats') {
      setSearchParams({ tab: 'stats' }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate(isFamily ? '/family' : '/residents')}
          className="inline-flex items-center gap-2 text-sm font-bold text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="w-4 h-4" />
          {isFamily ? 'Volver a Seguimiento' : 'Directorio de Residentes'}
        </button>

        {canViewStats && tab !== 'stats' && (
          <button
            type="button"
            onClick={() => selectTab('stats')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sage-100 text-sage-800 text-xs font-bold hover:bg-sage-200 transition"
          >
            <TrendingUp className="w-4 h-4" />
            Ver Estadísticas Clínicas
          </button>
        )}
      </div>

      {/* Cabecera de la Ficha Clínica */}
      <section className="card-warm p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              className="w-16 h-16 rounded-3xl text-white font-extrabold text-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: resident.avatarColor || '#466B56' }}
            >
              {getInitials(resident.fullName)}
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-ink">
                {resident.fullName}
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                Hab. <strong>{resident.roomNumber}</strong>
                {resident.bed ? `-${resident.bed}` : ''} · {calculateAge(resident.birthDate)}{' '}
                años · Sangre <strong>{resident.bloodType}</strong> ·{' '}
                {MOBILITY_LABELS[resident.mobilityLevel]}
              </p>
              {resident.allergies.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {resident.allergies.map((al) => (
                    <span
                      key={al}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-terracotta-50 text-terracotta-700 text-xs font-bold border border-terracotta-100"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Alergia: {al}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {canEditVitals && (
              <button
                type="button"
                onClick={() => {
                  selectTab('vitals');
                  setShowVitalForm(true);
                }}
                className="btn-primary !min-h-[42px] !py-2 !px-4 text-xs"
              >
                <HeartPulse className="w-4 h-4" />
                Tomar Signos
              </button>
            )}
            {canEditNotes && (
              <button
                type="button"
                onClick={() => {
                  selectTab('notes');
                  setShowNoteForm(true);
                }}
                className="btn-secondary !min-h-[42px] !py-2 !px-4 text-xs"
              >
                <FileText className="w-4 h-4" />
                Nota Diaria
              </button>
            )}
            {canEditResidentProfile && (
              <button
                type="button"
                onClick={() => setShowEditResidentModal(true)}
                className="btn-secondary !min-h-[42px] !py-2 !px-4 text-xs"
              >
                <Edit3 className="w-4 h-4 text-sage-700" />
                Editar y Accesos
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mt-6 pt-5 border-t border-cream-100">
          {availableTabs.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`min-h-[44px] px-3 py-2.5 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 transition ${
                  tab === item.id
                    ? 'bg-sage-600 text-white shadow-sm'
                    : 'bg-cream-50 text-ink-muted hover:bg-cream-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* TAB 1: SIGNOS VITALES (Cards / Excel / Métricos) */}
      {tab === 'vitals' && canViewVitals && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-extrabold text-ink">
              Bitácora de Signos Vitales ({vitals.length})
            </h3>
            <div className="flex items-center gap-2">
              <DisplayModeToggle mode={vitalsMode} onChange={setVitalsMode} compact />
              {canEditVitals && !showVitalForm && (
                <button
                  type="button"
                  onClick={() => setShowVitalForm(true)}
                  className="btn-primary !min-h-[38px] !py-1.5 !px-3.5 text-xs"
                >
                  <Plus className="w-4 h-4" /> Nueva toma
                </button>
              )}
            </div>
          </div>

          {showVitalForm && canEditVitals && (
            <form
              onSubmit={handleSaveVital}
              className="card-warm p-6 space-y-4 border-2 border-sage-200"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-base font-extrabold text-ink">
                  Registrar Toma de Signos Vitales
                </h4>
                <button
                  type="button"
                  onClick={() => setShowVitalForm(false)}
                  className="text-xs font-bold text-ink-muted hover:text-ink"
                >
                  Cerrar
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div>
                  <label className="label-warm">Sistólica (mmHg)</label>
                  <input
                    type="number"
                    required
                    min={50}
                    max={250}
                    value={systolic}
                    onChange={(e) => setSystolic(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Diastólica (mmHg)</label>
                  <input
                    type="number"
                    required
                    min={30}
                    max={160}
                    value={diastolic}
                    onChange={(e) => setDiastolic(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">FC (lpm)</label>
                  <input
                    type="number"
                    required
                    min={30}
                    max={220}
                    value={heartRate}
                    onChange={(e) => setHeartRate(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Glucosa (mg/dL)</label>
                  <input
                    type="number"
                    min={30}
                    max={500}
                    value={glucose}
                    onChange={(e) => setGlucose(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Temperatura (°C)</label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    min={34}
                    max={42}
                    value={temperature}
                    onChange={(e) => setTemperature(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">SpO2 (%)</label>
                  <input
                    type="number"
                    min={60}
                    max={100}
                    value={spo2}
                    onChange={(e) => setSpo2(e.target.value)}
                    className="input-warm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label-warm">Momento glucemia</label>
                  <select
                    value={glucoseContext}
                    onChange={(e) => setGlucoseContext(e.target.value as GlucoseContext)}
                    className="input-warm"
                  >
                    <option value="fasting">En ayuno</option>
                    <option value="postprandial">Postprandial (2h)</option>
                    <option value="random">Capilar eventual</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="label-warm">Observaciones clínicas</label>
                  <input
                    type="text"
                    value={vitalNotes}
                    onChange={(e) => setVitalNotes(e.target.value)}
                    placeholder="Posición sedente, brazo izquierdo, sin mareo..."
                    className="input-warm"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-ink font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyFamilyAlert}
                  onChange={(e) => setNotifyFamilyAlert(e.target.checked)}
                  className="w-4 h-4 accent-sage-600"
                />
                Notificar automáticamente a familiares vinculados si algún signo sale de rango
              </label>

              <div className="flex justify-end gap-2">
                <button type="submit" disabled={savingVital} className="btn-primary">
                  {savingVital ? 'Guardando...' : 'Guardar Signos Vitales'}
                </button>
              </div>
            </form>
          )}

          {vitalsMode === 'cards' && (
            <div className="card-warm overflow-hidden">
              {vitals.length === 0 ? (
                <p className="p-6 text-sm text-ink-muted">
                  No hay signos vitales registrados aún.
                </p>
              ) : (
                <div className="divide-y divide-cream-100">
                  {vitals.slice(0, 25).map((v) => (
                    <div
                      key={v.id}
                      className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-cream-50/50"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-ink">
                            {formatDateTime(v.recordedAt)}
                          </span>
                          <span className="text-xs text-ink-soft">
                            · {v.recordedByName}
                          </span>
                          {v.isOutOfRange && (
                            <span className="px-2 py-0.5 rounded-lg bg-terracotta-50 text-terracotta-700 text-[11px] font-bold">
                              Fuera de rango
                            </span>
                          )}
                        </div>
                        {v.notes && (
                          <p className="text-xs text-ink-muted mt-1">{v.notes}</p>
                        )}
                      </div>

                      <div className="grid grid-cols-4 gap-3 text-center sm:text-right">
                        <div>
                          <p className="text-[10px] uppercase text-ink-soft font-bold">
                            P/A
                          </p>
                          <p className="text-sm font-extrabold text-ink">
                            {v.systolic}/{v.diastolic}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-ink-soft font-bold">
                            Glucosa
                          </p>
                          <p className="text-sm font-extrabold text-ink">
                            {v.glucose ?? '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-ink-soft font-bold">
                            FC
                          </p>
                          <p className="text-sm font-extrabold text-ink">
                            {v.heartRate} lpm
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-ink-soft font-bold">
                            Temp
                          </p>
                          <p className="text-sm font-extrabold text-ink">
                            {v.temperature.toFixed(1)}°
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {vitalsMode === 'table' && (
            <ExcelTableCard
              title="Hoja Clínica de Signos Vitales"
              subtitle="Registro cronológico completo con Presión Arterial Media (PAM) calculada."
              rowCount={vitals.length}
              onExportCsv={() =>
                exportRowsToCsv(
                  `signos_${resident.fullName.replace(/\s+/g, '_')}`,
                  [
                    'Fecha y Hora',
                    'Sistólica',
                    'Diastólica',
                    'PAM',
                    'FC (lpm)',
                    'Glucosa (mg/dL)',
                    'Temp (°C)',
                    'SpO2 (%)',
                    'Fuera de Rango',
                    'Registró',
                    'Notas',
                  ],
                  vitals.map((v) => [
                    formatDateTime(v.recordedAt),
                    v.systolic,
                    v.diastolic,
                    Math.round((v.systolic + 2 * v.diastolic) / 3),
                    v.heartRate,
                    v.glucose ?? '',
                    v.temperature,
                    v.spo2 ?? '',
                    v.isOutOfRange ? 'Sí' : 'No',
                    v.recordedByName,
                    v.notes || '',
                  ])
                )
              }
            >
              <thead>
                <tr className="bg-cream-100/90 border-b border-cream-200 text-[11px] font-extrabold uppercase text-ink">
                  <th className="px-3 py-2.5 border-r border-cream-200">Fecha / Hora</th>
                  <th className="px-3 py-2.5 border-r border-cream-200 text-right">P/A</th>
                  <th className="px-3 py-2.5 border-r border-cream-200 text-right">PAM</th>
                  <th className="px-3 py-2.5 border-r border-cream-200 text-right">FC</th>
                  <th className="px-3 py-2.5 border-r border-cream-200 text-right">Glucosa</th>
                  <th className="px-3 py-2.5 border-r border-cream-200 text-right">Temp</th>
                  <th className="px-3 py-2.5 border-r border-cream-200 text-right">SpO2</th>
                  <th className="px-3 py-2.5 border-r border-cream-200">Enfermería</th>
                  <th className="px-3 py-2.5">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200/80">
                {vitals.map((v, idx) => (
                  <tr
                    key={v.id}
                    className={idx % 2 === 1 ? 'bg-cream-50/40' : 'bg-white'}
                  >
                    <td className="px-3 py-2 border-r border-cream-100 font-bold text-ink whitespace-nowrap">
                      {formatDateTime(v.recordedAt)}
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-right font-extrabold text-ink whitespace-nowrap">
                      {v.systolic}/{v.diastolic}
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-right text-ink-muted whitespace-nowrap">
                      {Math.round((v.systolic + 2 * v.diastolic) / 3)} mmHg
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-right font-bold text-ink whitespace-nowrap">
                      {v.heartRate}
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-right font-bold text-ink whitespace-nowrap">
                      {v.glucose ?? '—'}
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-right font-bold text-ink whitespace-nowrap">
                      {v.temperature.toFixed(1)}°C
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-right text-ink whitespace-nowrap">
                      {v.spo2 ? `${v.spo2}%` : '—'}
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-ink-muted whitespace-nowrap">
                      {v.recordedByName}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {v.isOutOfRange ? (
                        <span className="px-2 py-0.5 rounded-md bg-terracotta-50 text-terracotta-700 font-bold">
                          Alerta
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-sage-100 text-sage-800 font-bold">
                          En rango
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </ExcelTableCard>
          )}

          {vitalsMode === 'metrics' && (
            <div className="space-y-5">
              <ResidentStatsPanel
                vitals={vitals}
                vitalRanges={activeTenant?.settings?.vitalRanges}
                residentName={resident.preferredName || resident.fullName}
              />
              <FindingsPanel
                title="Hallazgos Clínicos de Signos Vitales"
                findings={vitalsFindings}
              />
            </div>
          )}
        </section>
      )}

      {/* TAB ESTADÍSTICAS CLÍNICAS INDIVIDUALES */}
      {tab === 'stats' && canViewStats && (
        <section className="space-y-5">
          <ResidentStatsPanel
            vitals={vitals}
            vitalRanges={activeTenant?.settings?.vitalRanges}
            residentName={resident.preferredName || resident.fullName}
          />
          <FindingsPanel
            title="Hallazgos Clínicos en el Tiempo"
            findings={vitalsFindings}
          />
        </section>
      )}

      {/* TAB 2: MEDICAMENTOS Y KARDEX (Cards / Excel / Métricos) */}
      {tab === 'medications' && canViewMeds && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-extrabold text-ink">
              Esquema Terapéutico Activo ({medications.length})
            </h3>
            <div className="flex items-center gap-2">
              <DisplayModeToggle mode={medsMode} onChange={setMedsMode} compact />
              {canEditMeds && (
                <button
                  type="button"
                  onClick={() => setShowMedForm(!showMedForm)}
                  className="btn-primary !min-h-[38px] !py-1.5 !px-3.5 text-xs"
                >
                  <Plus className="w-4 h-4" />
                  Agregar Medicamento
                </button>
              )}
            </div>
          </div>

          {showMedForm && canEditMeds && (
            <form
              onSubmit={handleSaveMedication}
              className="card-warm p-6 space-y-4 border-2 border-sage-200"
            >
              <h4 className="text-sm font-extrabold text-ink">
                Nueva Indicación Farmacológica
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label-warm">Medicamento</label>
                  <input
                    type="text"
                    required
                    value={medName}
                    onChange={(e) => setMedName(e.target.value)}
                    placeholder="Ej. Losartán"
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Dosis</label>
                  <input
                    type="text"
                    required
                    value={medDosage}
                    onChange={(e) => setMedDosage(e.target.value)}
                    placeholder="50 mg"
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Vía</label>
                  <select
                    value={medRoute}
                    onChange={(e) => setMedRoute(e.target.value as MedicationRoute)}
                    className="input-warm"
                  >
                    <option value="oral">Oral</option>
                    <option value="sublingual">Sublingual</option>
                    <option value="topical">Tópica</option>
                    <option value="injectable">Inyectable / SC</option>
                    <option value="inhaled">Inhalada</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="label-warm">Frecuencia</label>
                  <input
                    type="text"
                    value={medFreq}
                    onChange={(e) => setMedFreq(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Horarios (coma)</label>
                  <input
                    type="text"
                    value={medTimes}
                    onChange={(e) => setMedTimes(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Stock inicial</label>
                  <input
                    type="number"
                    value={medStock}
                    onChange={(e) => setMedStock(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Alerta resurtido</label>
                  <input
                    type="number"
                    value={medThreshold}
                    onChange={(e) => setMedThreshold(e.target.value)}
                    className="input-warm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label-warm">Unidad</label>
                  <input
                    type="text"
                    value={medUnit}
                    onChange={(e) => setMedUnit(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label-warm">Instrucciones de enfermería</label>
                  <input
                    type="text"
                    value={medInstructions}
                    onChange={(e) => setMedInstructions(e.target.value)}
                    placeholder="Administrar después de desayuno..."
                    className="input-warm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button type="submit" disabled={savingMed} className="btn-primary">
                  {savingMed ? 'Guardando...' : 'Guardar en Kardex'}
                </button>
              </div>
            </form>
          )}

          {medsMode === 'cards' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {medications.map((med) => {
                  const fc = calculateMedicationForecast(med, medLogs);
                  const isLow =
                    fc.urgency === 'out_of_stock' ||
                    fc.urgency === 'critical' ||
                    fc.urgency === 'reorder_now';
                  return (
                    <div
                      key={med.id}
                      className="card-warm p-5 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="text-base font-extrabold text-ink">
                              {med.name} ·{' '}
                              <span className="text-sage-700">{med.dosage}</span>
                            </h4>
                            <p className="text-xs text-ink-muted mt-0.5">
                              {med.frequency} · Horarios:{' '}
                              <strong>{med.scheduleTimes.join(', ')}</strong>
                            </p>
                            {fc.daysRemaining != null && (
                              <p className="text-[11px] font-semibold text-sage-800 mt-1">
                                Consumo: {fc.effectiveDailyUnits} {med.unit}/día · Autonomía: ~
                                {fc.daysRemaining} días
                              </p>
                            )}
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-xl text-xs font-bold shrink-0 ${
                              isLow
                                ? 'bg-terracotta-50 text-terracotta-700 border border-terracotta-100'
                                : 'bg-sage-100 text-sage-800'
                            }`}
                          >
                            {med.stockCount} {med.unit}
                          </span>
                        </div>
                        {med.instructions && (
                          <p className="text-xs text-ink-muted mt-2.5 bg-cream-50 p-2.5 rounded-xl">
                            {med.instructions}
                          </p>
                        )}
                      </div>

                      {canEditMeds && (
                        <div className="flex items-center gap-2 pt-2 border-t border-cream-100">
                          <button
                            type="button"
                            onClick={() => handleAdministerMed(med, 'administered')}
                            className="flex-1 min-h-[42px] rounded-xl bg-sage-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-sage-700 transition"
                          >
                            <Check className="w-4 h-4" />
                            Registrar Toma
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdministerMed(med, 'refused')}
                            className="px-3 min-h-[42px] rounded-xl bg-cream-100 text-ink-muted text-xs font-bold hover:bg-cream-200 transition"
                          >
                            Omitida
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="card-warm p-5">
                <h4 className="text-sm font-extrabold text-ink mb-3">
                  Bitácora de Administración Reciente
                </h4>
                {medLogs.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    Aún no se han registrado tomas en el Kardex.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {medLogs.slice(0, 10).map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between text-xs p-3 rounded-xl bg-cream-50"
                      >
                        <div>
                          <span className="font-bold text-ink">
                            {log.medicationName} ({log.dosage})
                          </span>
                          <span className="text-ink-muted ml-2">
                            · {log.administeredByName}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold ${
                              log.status === 'administered'
                                ? 'bg-sage-100 text-sage-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {log.status === 'administered'
                              ? 'Administrado'
                              : 'No administrado'}
                          </span>
                          <span className="text-ink-soft">
                            {formatDateTime(log.administeredAt)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {medsMode === 'table' && (
            <ExcelTableCard
              title="Kardex Farmacológico Tipo Excel"
              subtitle="Esquema terapéutico activo con horarios, consumo diario y autonomía."
              rowCount={medications.length}
              onExportCsv={() =>
                exportRowsToCsv(
                  `kardex_${resident.fullName.replace(/\s+/g, '_')}`,
                  [
                    'Medicamento',
                    'Dosis',
                    'Vía',
                    'Frecuencia',
                    'Horarios',
                    'Consumo Diario',
                    'Stock',
                    'Días Restantes',
                    'Instrucciones',
                  ],
                  medications.map((m) => {
                    const fc = calculateMedicationForecast(m, medLogs);
                    return [
                      m.name,
                      m.dosage,
                      m.route,
                      m.frequency,
                      m.scheduleTimes.join(' / '),
                      fc.effectiveDailyUnits,
                      `${m.stockCount} ${m.unit}`,
                      fc.daysRemaining ?? 'PRN',
                      m.instructions,
                    ];
                  })
                )
              }
            >
              <thead>
                <tr className="bg-cream-100/90 border-b border-cream-200 text-[11px] font-extrabold uppercase text-ink">
                  <th className="px-3 py-2.5 border-r border-cream-200">Medicamento</th>
                  <th className="px-3 py-2.5 border-r border-cream-200">Dosis / Vía</th>
                  <th className="px-3 py-2.5 border-r border-cream-200">Horarios</th>
                  <th className="px-3 py-2.5 border-r border-cream-200 text-right">
                    Consumo/Día
                  </th>
                  <th className="px-3 py-2.5 border-r border-cream-200 text-right">
                    Existencia
                  </th>
                  <th className="px-3 py-2.5 border-r border-cream-200 text-right">
                    Autonomía
                  </th>
                  {canEditMeds && <th className="px-3 py-2.5 text-right">Acción</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200/80">
                {medications.map((m, idx) => {
                  const fc = calculateMedicationForecast(m, medLogs);
                  return (
                    <tr
                      key={m.id}
                      className={idx % 2 === 1 ? 'bg-cream-50/40' : 'bg-white'}
                    >
                      <td className="px-3 py-2.5 border-r border-cream-100 font-extrabold text-ink whitespace-nowrap">
                        {m.name}
                      </td>
                      <td className="px-3 py-2.5 border-r border-cream-100 text-ink whitespace-nowrap">
                        {m.dosage} · <span className="text-ink-muted">{m.route}</span>
                      </td>
                      <td className="px-3 py-2.5 border-r border-cream-100 text-ink-muted whitespace-nowrap">
                        {m.scheduleTimes.join(', ') || m.frequency}
                      </td>
                      <td className="px-3 py-2.5 border-r border-cream-100 text-right font-bold text-ink whitespace-nowrap">
                        {fc.effectiveDailyUnits} {m.unit}
                      </td>
                      <td className="px-3 py-2.5 border-r border-cream-100 text-right font-extrabold text-ink whitespace-nowrap">
                        {m.stockCount} {m.unit}
                      </td>
                      <td className="px-3 py-2.5 border-r border-cream-100 text-right font-bold text-sage-800 whitespace-nowrap">
                        {fc.daysRemaining != null ? `${fc.daysRemaining} d` : 'PRN'}
                      </td>
                      {canEditMeds && (
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleAdministerMed(m, 'administered')}
                            className="px-2.5 py-1 rounded-lg bg-sage-600 text-white text-[11px] font-bold hover:bg-sage-700"
                          >
                            Administrar
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </ExcelTableCard>
          )}

          {medsMode === 'metrics' && (
            <div className="space-y-5">
              <DistributionBarsCard
                title="Días Estimados de Autonomía por Medicamento"
                subtitle="Cobertura proyectada según velocidad de consumo individual."
                items={medsAnalytics.forecastBars}
                unit="días"
              />
              <FindingsPanel
                title="Hallazgos de Adherencia y Abasto del Paciente"
                findings={medsAnalytics.findings}
              />
            </div>
          )}
        </section>
      )}

      {/* TAB 3: NOTAS CLÍNICAS DIARIAS (Cards / Excel / Métricos) */}
      {tab === 'notes' && canViewNotes && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-extrabold text-ink">
              Bitácora de Notas Diarias ({notes.length})
            </h3>
            <div className="flex items-center gap-2">
              <DisplayModeToggle mode={notesMode} onChange={setNotesMode} compact />
              {canEditNotes && !showNoteForm && (
                <button
                  type="button"
                  onClick={() => setShowNoteForm(true)}
                  className="btn-primary !min-h-[38px] !py-1.5 !px-3.5 text-xs"
                >
                  <Plus className="w-4 h-4" /> Nueva nota
                </button>
              )}
            </div>
          </div>

          {showNoteForm && canEditNotes && (
            <form
              onSubmit={handleSaveNote}
              className="card-warm p-6 space-y-4 border-2 border-sage-200"
            >
              <h4 className="text-base font-extrabold text-ink">Nueva Nota Clínica Diaria</h4>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="label-warm">Turno</label>
                  <select
                    value={shift}
                    onChange={(e) => setShift(e.target.value as ShiftType)}
                    className="input-warm"
                  >
                    <option value="morning">Matutino</option>
                    <option value="afternoon">Vespertino</option>
                    <option value="night">Nocturno</option>
                  </select>
                </div>
                <div>
                  <label className="label-warm">Ánimo</label>
                  <select
                    value={mood}
                    onChange={(e) => setMood(e.target.value as MoodLevel)}
                    className="input-warm"
                  >
                    <option value="happy">Alegre</option>
                    <option value="calm">Tranquilo</option>
                    <option value="tired">Cansado</option>
                    <option value="anxious">Inquieto</option>
                    <option value="pain">Con molestia</option>
                  </select>
                </div>
                <div>
                  <label className="label-warm">Apetito</label>
                  <select
                    value={appetite}
                    onChange={(e) => setAppetite(e.target.value as CareQualityLevel)}
                    className="input-warm"
                  >
                    <option value="good">Óptimo</option>
                    <option value="regular">Regular</option>
                    <option value="poor">Bajo</option>
                  </select>
                </div>
                <div>
                  <label className="label-warm">Hidratación</label>
                  <select
                    value={hydration}
                    onChange={(e) => setHydration(e.target.value as CareQualityLevel)}
                    className="input-warm"
                  >
                    <option value="good">Óptima</option>
                    <option value="regular">Regular</option>
                    <option value="poor">Baja</option>
                  </select>
                </div>
                <div>
                  <label className="label-warm">Descanso</label>
                  <select
                    value={sleepQuality}
                    onChange={(e) => setSleepQuality(e.target.value as CareQualityLevel)}
                    className="input-warm"
                  >
                    <option value="good">Óptimo</option>
                    <option value="regular">Interrumpido</option>
                    <option value="poor">Malo</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="label-warm">Actividades realizadas</label>
                <input
                  type="text"
                  value={activities}
                  onChange={(e) => setActivities(e.target.value)}
                  placeholder="Caminata en jardín, estimulación cognitiva, visita familiar..."
                  className="input-warm"
                />
              </div>

              <div>
                <label className="label-warm">Resumen clínico y de cuidados</label>
                <textarea
                  rows={3}
                  required
                  value={clinicalSummary}
                  onChange={(e) => setClinicalSummary(e.target.value)}
                  placeholder="Describe el estado general, tolerancia a alimentos, ánimo..."
                  className="input-warm"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs font-semibold text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={visibleToFamily}
                  onChange={(e) => setVisibleToFamily(e.target.checked)}
                  className="w-4 h-4 accent-sage-600"
                />
                Visible en el apartado de familiares vinculados
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNoteForm(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={savingNote} className="btn-primary">
                  {savingNote ? 'Guardando...' : 'Publicar Nota'}
                </button>
              </div>
            </form>
          )}

          {notesMode === 'cards' && (
            <div className="space-y-3">
              {notes.length === 0 ? (
                <div className="card-warm p-6 text-sm text-ink-muted">
                  No hay notas diarias registradas para este residente.
                </div>
              ) : (
                notes.map((n) => (
                  <div key={n.id} className="card-warm p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-xl text-xs font-bold ${
                            MOOD_LABELS[n.mood].badge
                          }`}
                        >
                          {MOOD_LABELS[n.mood].label}
                        </span>
                        <span className="px-2.5 py-1 rounded-xl text-xs font-bold bg-cream-100 text-ink">
                          Turno {SHIFT_LABELS[n.shift]}
                        </span>
                        {!n.visibleToFamily && (
                          <span className="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-amber-100 text-amber-900">
                            Solo interno
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-ink-soft">
                        {formatDateTime(n.createdAt)} · {n.createdByName}
                      </span>
                    </div>
                    <p className="text-sm text-ink leading-relaxed">{n.clinicalSummary}</p>
                    <div className="flex flex-wrap gap-3 text-xs text-ink-muted pt-2 border-t border-cream-100">
                      <span>
                        Apetito: <strong>{QUALITY_LABELS[n.appetite]}</strong>
                      </span>
                      <span>
                        Hidratación: <strong>{QUALITY_LABELS[n.hydration]}</strong>
                      </span>
                      <span>
                        Descanso: <strong>{QUALITY_LABELS[n.sleepQuality]}</strong>
                      </span>
                      {n.activities && <span>• Actividades: {n.activities}</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {notesMode === 'table' && (
            <ExcelTableCard
              title="Sábana de Evolución Diaria por Turno"
              subtitle="Comparativa rápida de ánimo, ingesta, hidratación y sueño."
              rowCount={notes.length}
              onExportCsv={() =>
                exportRowsToCsv(
                  `notas_${resident.fullName.replace(/\s+/g, '_')}`,
                  [
                    'Fecha y Hora',
                    'Turno',
                    'Ánimo',
                    'Apetito',
                    'Hidratación',
                    'Sueño',
                    'Actividades',
                    'Resumen Clínico',
                    'Autor',
                  ],
                  notes.map((n) => [
                    formatDateTime(n.createdAt),
                    SHIFT_LABELS[n.shift],
                    MOOD_LABELS[n.mood].label,
                    QUALITY_LABELS[n.appetite],
                    QUALITY_LABELS[n.hydration],
                    QUALITY_LABELS[n.sleepQuality],
                    n.activities || '',
                    n.clinicalSummary,
                    n.createdByName,
                  ])
                )
              }
            >
              <thead>
                <tr className="bg-cream-100/90 border-b border-cream-200 text-[11px] font-extrabold uppercase text-ink">
                  <th className="px-3 py-2.5 border-r border-cream-200">Fecha</th>
                  <th className="px-3 py-2.5 border-r border-cream-200">Turno</th>
                  <th className="px-3 py-2.5 border-r border-cream-200">Ánimo</th>
                  <th className="px-3 py-2.5 border-r border-cream-200">Apetito</th>
                  <th className="px-3 py-2.5 border-r border-cream-200">Hidrat.</th>
                  <th className="px-3 py-2.5 border-r border-cream-200">Sueño</th>
                  <th className="px-3 py-2.5 border-r border-cream-200">Resumen</th>
                  <th className="px-3 py-2.5">Enfermería</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200/80">
                {notes.map((n, idx) => (
                  <tr
                    key={n.id}
                    className={idx % 2 === 1 ? 'bg-cream-50/40' : 'bg-white'}
                  >
                    <td className="px-3 py-2 border-r border-cream-100 font-bold text-ink whitespace-nowrap">
                      {formatDateTime(n.createdAt)}
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-ink whitespace-nowrap">
                      {SHIFT_LABELS[n.shift]}
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-md font-bold ${MOOD_LABELS[n.mood].badge}`}
                      >
                        {MOOD_LABELS[n.mood].label}
                      </span>
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-ink whitespace-nowrap">
                      {QUALITY_LABELS[n.appetite]}
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-ink whitespace-nowrap">
                      {QUALITY_LABELS[n.hydration]}
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-ink whitespace-nowrap">
                      {QUALITY_LABELS[n.sleepQuality]}
                    </td>
                    <td className="px-3 py-2 border-r border-cream-100 text-ink max-w-[280px] truncate">
                      {n.clinicalSummary}
                    </td>
                    <td className="px-3 py-2 text-ink-muted whitespace-nowrap">
                      {n.createdByName}
                    </td>
                  </tr>
                ))}
              </tbody>
            </ExcelTableCard>
          )}

          {notesMode === 'metrics' && (
            <div className="space-y-5">
              <TimelineProjectionChart
                title="Índice Integral de Bienestar por Turno (Escala 0–100)"
                subtitle="Combina estado de ánimo, apetito, hidratación y calidad de sueño con proyección de tendencia."
                points={notesAnalytics.wellnessSeries}
                unit="pts"
              />
              <DistributionBarsCard
                title="Distribución Emocional y Conductual"
                subtitle="Frecuencia histórica de estados anímicos reportados."
                items={notesAnalytics.moodItems}
                unit="notas"
              />
              <FindingsPanel
                title="Hallazgos de Bienestar Geriátrico"
                findings={notesAnalytics.findings}
              />
            </div>
          )}
        </section>
      )}

      {/* TAB 4: FICHA BASE, ACCESOS DEL PACIENTE Y URGENCIAS */}
      {tab === 'profile' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="card-warm p-6 space-y-4">
            <h3 className="text-base font-extrabold text-ink">Expediente Clínico Base</h3>
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between border-b border-cream-100 pb-2">
                <dt className="text-ink-muted">Fecha de nacimiento</dt>
                <dd className="font-bold text-ink">{formatDateLong(resident.birthDate)}</dd>
              </div>
              <div className="flex justify-between border-b border-cream-100 pb-2">
                <dt className="text-ink-muted">Fecha de ingreso</dt>
                <dd className="font-bold text-ink">
                  {formatDateLong(resident.admissionDate)}
                </dd>
              </div>
              <div className="flex justify-between border-b border-cream-100 pb-2">
                <dt className="text-ink-muted">Médico de cabecera</dt>
                <dd className="font-bold text-ink">{resident.primaryDoctor}</dd>
              </div>
              <div>
                <dt className="text-ink-muted mb-1">Diagnósticos crónicos</dt>
                <dd className="font-semibold text-ink">
                  {resident.diagnoses.join(', ') || 'Sin diagnósticos especificados'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted mb-1">Plan nutricional / Dieta</dt>
                <dd className="font-semibold text-ink bg-cream-50 p-3 rounded-xl">
                  {resident.dietNotes || 'Dieta general geriátrica'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="space-y-5">
            {!isFamily && (
              <div className="card-warm p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-extrabold text-ink">
                    Accesos al Apartado del Paciente
                  </h3>
                  {canEditResidentProfile && (
                    <button
                      type="button"
                      onClick={() => setShowEditResidentModal(true)}
                      className="text-xs font-bold text-sage-700 hover:underline"
                    >
                      Administrar accesos
                    </button>
                  )}
                </div>

                {(resident.familyAccessEmails?.length || 0) === 0 &&
                (resident.familyAccessPhones?.length || 0) === 0 ? (
                  <p className="text-xs text-ink-muted">
                    No hay correos ni celulares autorizados aún. Usa “Administrar accesos” para vincular familiares.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {resident.familyAccessEmails?.map((em) => (
                      <div
                        key={em}
                        className="px-3.5 py-2 rounded-xl bg-sage-50 text-xs font-bold text-sage-900 flex items-center gap-2"
                      >
                        <Mail className="w-3.5 h-3.5 text-sage-700" />
                        {em}
                      </div>
                    ))}
                    {resident.familyAccessPhones?.map((ph) => (
                      <div
                        key={ph}
                        className="px-3.5 py-2 rounded-xl bg-sage-50 text-xs font-bold text-sage-900 flex items-center gap-2"
                      >
                        <Smartphone className="w-3.5 h-3.5 text-sage-700" />
                        {ph}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="card-warm p-6 space-y-4">
              <h3 className="text-base font-extrabold text-ink">Contactos de Emergencia</h3>
              {resident.emergencyContacts.length === 0 ? (
                <p className="text-sm text-ink-muted">Sin contactos registrados.</p>
              ) : (
                <div className="space-y-3">
                  {resident.emergencyContacts.map((contact, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-2xl bg-cream-50 border border-cream-200 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-extrabold text-ink">{contact.name}</p>
                        <p className="text-xs text-ink-muted mt-0.5">
                          {contact.relationship} · {contact.phone}
                        </p>
                      </div>
                      <a
                        href={`tel:${contact.phone}`}
                        className="btn-primary !min-h-[40px] !px-3.5 !py-2 text-xs"
                      >
                        <Phone className="w-4 h-4" />
                        Llamar
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showEditResidentModal && canEditResidentProfile && (
        <ResidentFormModal
          existingResident={resident}
          onClose={() => setShowEditResidentModal(false)}
        />
      )}
    </div>
  );
}
