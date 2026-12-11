import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Check, Clock, MapPin, Plus, User, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  DistributionBarsCard,
  ExcelTableCard,
  FindingsPanel,
  PageHeaderWithViewToggle,
  SortableHeader,
  TimelineProjectionChart,
  exportRowsToCsv,
  useViewDisplayMode,
  type FindingInsight,
  type TimePointSeries,
} from '../components/DataViewPrimitives';
import { SearchableResidentPicker } from '../components/FormPickers';
import {
  createAppointment,
  subscribeAppointments,
  subscribeMergedByTenant,
  updateAppointmentStatus,
} from '../services/firestore';
import type { Appointment, AppointmentType } from '../types';
import { APPOINTMENT_TYPE_META, formatDateTime } from '../utils/format';

type ApptSortKey = 'date' | 'type' | 'resident' | 'title' | 'specialist' | 'status';

export function SchedulePage() {
  const {
    activeTenant,
    profile,
    residents,
    selectedResident,
    canEdit,
    scopeTenantIds,
    resolveWriteTenantId,
  } = useApp();

  const isFamily = profile?.role === 'family';
  const canManage = !isFamily && canEdit('schedule');
  const targetResidentId = isFamily
    ? selectedResident?.id || residents[0]?.id || null
    : null;

  const [displayMode, setDisplayMode] = useViewDisplayMode('schedule_appts', 'table');
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [residentId, setResidentId] = useState(residents[0]?.id || '');
  const [type, setType] = useState<AppointmentType>('medical');
  const [title, setTitle] = useState('');
  const [specialistOrVisitor, setSpecialistOrVisitor] = useState('');
  const [location, setLocation] = useState('Consultorio Geriátrico PB');
  const [dateTimeLocal, setDateTimeLocal] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('45');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [sortKey, setSortKey] = useState<ApptSortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const handleSort = (key: ApptSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  useEffect(() => {
    if (!scopeTenantIds.length) return;
    if (isFamily && !targetResidentId) return;
    return subscribeMergedByTenant(
      scopeTenantIds,
      (tid, emit) => subscribeAppointments(tid, targetResidentId, emit),
      setAppointments
    );
  }, [scopeTenantIds, isFamily, targetResidentId]);

  const sortedAppointments = useMemo(() => {
    const factor = sortDir === 'asc' ? 1 : -1;
    return [...appointments].sort((a, b) => {
      switch (sortKey) {
        case 'date':
          return factor * (a.scheduledAt - b.scheduledAt);
        case 'type':
          return factor * a.type.localeCompare(b.type);
        case 'resident':
          return factor * a.residentName.localeCompare(b.residentName);
        case 'title':
          return factor * a.title.localeCompare(b.title);
        case 'specialist':
          return factor * a.specialistOrVisitor.localeCompare(b.specialistOrVisitor);
        case 'status':
          return factor * a.status.localeCompare(b.status);
      }
    });
  }, [appointments, sortKey, sortDir]);

  const metricsData = useMemo(() => {
    const now = Date.now();
    const weekMs = 7 * 86_400_000;
    const series: TimePointSeries[] = [];
    for (let w = -2; w <= 3; w++) {
      const start = now + w * weekMs;
      const end = start + weekMs;
      const count = appointments.filter(
        (a) => a.status !== 'cancelled' && a.scheduledAt >= start && a.scheduledAt < end
      ).length;
      series.push({
        label: w === 0 ? 'Esta Sem.' : w < 0 ? `Sem. ${w}` : `+${w} Sem.`,
        value: count,
        projected: w > 0,
        hint: new Date(start).toLocaleDateString('es-MX', {
          day: '2-digit',
          month: 'short',
        }),
      });
    }

    const typeBreakdown = [
      {
        label: 'Consultas Médicas Especializadas',
        value: appointments.filter((a) => a.type === 'medical').length,
        tone: 'sage' as const,
      },
      {
        label: 'Visitas Familiares Programadas',
        value: appointments.filter((a) => a.type === 'family_visit').length,
        tone: 'sage' as const,
      },
      {
        label: 'Fisioterapia y Rehabilitación',
        value: appointments.filter((a) => a.type === 'therapy').length,
        tone: 'amber' as const,
      },
      {
        label: 'Tomas de Laboratorio / Gabinete',
        value: appointments.filter((a) => a.type === 'lab').length,
        tone: 'slate' as const,
      },
    ];

    const upcoming = appointments.filter(
      (a) => a.status === 'scheduled' && a.scheduledAt >= now
    );
    const completed = appointments.filter((a) => a.status === 'completed').length;
    const cancelled = appointments.filter((a) => a.status === 'cancelled').length;

    const residentsWithoutFutureAppt = residents.filter(
      (r) => !upcoming.some((a) => a.residentId === r.id)
    );

    const findings: FindingInsight[] = [
      {
        title: `Eventos próximos agendados: ${upcoming.length}`,
        detail: `Histórico acumulado: ${completed} realizadas y ${cancelled} canceladas.`,
        tone: 'projection',
      },
      {
        title:
          !isFamily && residentsWithoutFutureAppt.length > 0
            ? `${residentsWithoutFutureAppt.length} residente(s) sin valoración o visita próxima en agenda`
            : 'Agenda activa y balanceada',
        detail:
          !isFamily && residentsWithoutFutureAppt.length > 0
            ? `Considera programar revisión geriátrica periódica para: ${residentsWithoutFutureAppt
                .slice(0, 3)
                .map((r) => r.preferredName || r.fullName)
                .join(', ')}.`
            : 'Las actividades médicas y familiares están debidamente calendarizadas.',
        tone:
          !isFamily && residentsWithoutFutureAppt.length > 0 ? 'warning' : 'positive',
      },
    ];

    return { series, typeBreakdown, findings };
  }, [appointments, residents, isFamily]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const res = residents.find((r) => r.id === (residentId || residents[0]?.id));
    if (!res) return;
    const tenantId = resolveWriteTenantId(res.tenantId);
    if (!tenantId) return;
    setSaving(true);
    try {
      const scheduledAt = dateTimeLocal
        ? new Date(dateTimeLocal).getTime()
        : Date.now() + 86400_000;
      await createAppointment(tenantId, {
        residentId: res.id,
        residentName: res.fullName,
        type,
        title: title.trim(),
        specialistOrVisitor: specialistOrVisitor.trim(),
        location: location.trim(),
        scheduledAt,
        durationMinutes: Number(durationMinutes) || 45,
        status: 'scheduled',
        notes: notes.trim(),
        createdBy: profile.uid,
      });
      setTitle('');
      setSpecialistOrVisitor('');
      setNotes('');
      setShowForm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = () => {
    exportRowsToCsv(
      `agenda_citas_${activeTenant?.code || 'asilo'}_${new Date()
        .toISOString()
        .slice(0, 10)}`,
      [
        'Fecha y Hora',
        'Tipo',
        'Adulto Mayor',
        'Motivo / Evento',
        'Especialista / Visitante',
        'Ubicación',
        'Duración (min)',
        'Estatus',
        'Notas',
      ],
      sortedAppointments.map((a) => [
        formatDateTime(a.scheduledAt),
        APPOINTMENT_TYPE_META[a.type].label,
        a.residentName,
        a.title,
        a.specialistOrVisitor,
        a.location,
        a.durationMinutes,
        a.status === 'scheduled'
          ? 'Programada'
          : a.status === 'completed'
          ? 'Realizada'
          : 'Cancelada',
        a.notes || '',
      ])
    );
  };

  return (
    <div className="space-y-6">
      <PageHeaderWithViewToggle
        mode={displayMode}
        onModeChange={setDisplayMode}
        actions={
          canManage ? (
            <button
              type="button"
              onClick={() => setShowForm(!showForm)}
              className="btn-primary shrink-0"
            >
              <Plus className="w-5 h-5" />
              Programar Cita
            </button>
          ) : undefined
        }
      />

      {showForm && canManage && (
        <form
          onSubmit={handleCreate}
          className="card-warm p-6 space-y-4 border-2 border-sage-200"
        >
          <h3 className="text-base font-extrabold text-ink">Nueva Cita en Agenda</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <SearchableResidentPicker
              residents={residents}
              value={residentId || residents[0]?.id || ''}
              onChange={setResidentId}
              required
            />
            <div>
              <label className="label-warm">Tipo de evento</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as AppointmentType)}
                className="input-warm"
              >
                <option value="medical">Consulta Médica</option>
                <option value="family_visit">Visita Familiar</option>
                <option value="therapy">Fisioterapia / Rehabilitación</option>
                <option value="lab">Toma de Laboratorio</option>
              </select>
            </div>
            <div>
              <label className="label-warm">Fecha y hora</label>
              <input
                type="datetime-local"
                required
                value={dateTimeLocal}
                onChange={(e) => setDateTimeLocal(e.target.value)}
                className="input-warm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label-warm">Motivo / Título</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Valoración Cardiológica"
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Especialista o Familiar</label>
              <input
                type="text"
                required
                value={specialistOrVisitor}
                onChange={(e) => setSpecialistOrVisitor(e.target.value)}
                placeholder="Dra. Solís / Hija Sofía"
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Ubicación / Área</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="input-warm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="label-warm">Duración (min)</label>
              <input
                type="number"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="input-warm"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="label-warm">Preparación / Notas</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tener últimos laboratorios impresos..."
                className="input-warm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="btn-secondary"
            >
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Guardando...' : 'Agendar Evento'}
            </button>
          </div>
        </form>
      )}

      {/* MODO 1: TARJETAS */}
      {displayMode === 'cards' && (
        <div className="space-y-3">
          {appointments.length === 0 ? (
            <div className="card-warm p-10 text-center text-sm text-ink-muted">
              No hay citas ni visitas programadas.
            </div>
          ) : (
            appointments.map((appt) => (
              <div
                key={appt.id}
                className={`card-warm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  appt.status === 'cancelled' ? 'opacity-50' : ''
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-xs font-bold ${
                        APPOINTMENT_TYPE_META[appt.type].className
                      }`}
                    >
                      {APPOINTMENT_TYPE_META[appt.type].label}
                    </span>
                    <span className="text-xs font-bold text-sage-800">
                      {appt.residentName}
                    </span>
                    {appt.status === 'completed' && (
                      <span className="px-2 py-0.5 rounded-md bg-sage-50 text-sage-700 text-[11px] font-bold">
                        Realizada
                      </span>
                    )}
                  </div>

                  <h3 className="text-base font-extrabold text-ink">{appt.title}</h3>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1 font-semibold text-ink">
                      <Calendar className="w-3.5 h-3.5 text-sage-600" />
                      {formatDateTime(appt.scheduledAt)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> {appt.durationMinutes} min
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5" /> {appt.specialistOrVisitor}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" /> {appt.location}
                    </span>
                  </div>
                  {appt.notes && (
                    <p className="text-xs text-ink-muted pt-1">{appt.notes}</p>
                  )}
                </div>

                {canManage && appt.status === 'scheduled' && resolveWriteTenantId(appt.tenantId) && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        updateAppointmentStatus(
                          resolveWriteTenantId(appt.tenantId)!,
                          appt.id,
                          'completed'
                        )
                      }
                      className="px-3.5 py-2 rounded-xl bg-sage-100 text-sage-800 text-xs font-bold hover:bg-sage-200 inline-flex items-center gap-1"
                    >
                      <Check className="w-4 h-4" /> Cumplida
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateAppointmentStatus(
                          resolveWriteTenantId(appt.tenantId)!,
                          appt.id,
                          'cancelled'
                        )
                      }
                      className="p-2 rounded-xl text-ink-soft hover:bg-terracotta-50 hover:text-terracotta-600"
                      title="Cancelar cita"
                    >
                      <XCircle className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* MODO 2: LISTA TIPO EXCEL */}
      {displayMode === 'table' && (
        <ExcelTableCard
          title="Sábana de Agenda Médica y Visitas"
          subtitle="Vista compacta ordenable por fecha, residente, tipo de cita o estatus."
          rowCount={sortedAppointments.length}
          onExportCsv={handleExportExcel}
        >
          <thead>
            <tr>
              <SortableHeader
                label="Fecha y Hora"
                sortKey="date"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Categoría"
                sortKey="type"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Residente"
                sortKey="resident"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Evento / Estudio"
                sortKey="title"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Especialista / Visitante"
                sortKey="specialist"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <th className="px-3 py-2.5 bg-cream-100/90 border-b border-r border-cream-200 font-extrabold text-[11px] uppercase tracking-wider text-ink">
                Ubicación
              </th>
              <SortableHeader
                label="Estatus"
                sortKey="status"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              {canManage && (
                <th className="px-3 py-2.5 bg-cream-100/90 border-b border-cream-200 font-extrabold text-[11px] uppercase tracking-wider text-ink text-right">
                  Acciones
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200/80">
            {sortedAppointments.map((a, idx) => (
              <tr
                key={a.id}
                className={`${idx % 2 === 1 ? 'bg-cream-50/40' : 'bg-white'} ${
                  a.status === 'cancelled' ? 'opacity-50' : ''
                }`}
              >
                <td className="px-3 py-2.5 border-r border-cream-100 font-bold text-ink whitespace-nowrap">
                  {formatDateTime(a.scheduledAt)}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 whitespace-nowrap">
                  <span
                    className={`px-2 py-0.5 rounded-md font-bold ${
                      APPOINTMENT_TYPE_META[a.type].className
                    }`}
                  >
                    {APPOINTMENT_TYPE_META[a.type].label}
                  </span>
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 font-bold text-ink whitespace-nowrap">
                  {a.residentName}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 font-semibold text-ink whitespace-nowrap">
                  {a.title}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-ink-muted whitespace-nowrap">
                  {a.specialistOrVisitor}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-ink-muted whitespace-nowrap">
                  {a.location} ({a.durationMinutes}m)
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 whitespace-nowrap">
                  <span
                    className={`px-2 py-0.5 rounded-md font-bold ${
                      a.status === 'completed'
                        ? 'bg-sage-100 text-sage-800'
                        : a.status === 'cancelled'
                        ? 'bg-terracotta-50 text-terracotta-700'
                        : 'bg-amber-50 text-amber-900'
                    }`}
                  >
                    {a.status === 'completed'
                      ? 'Realizada'
                      : a.status === 'cancelled'
                      ? 'Cancelada'
                      : 'Programada'}
                  </span>
                </td>
                {canManage && (
                  <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                    {a.status === 'scheduled' && resolveWriteTenantId(a.tenantId) && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            updateAppointmentStatus(
                              resolveWriteTenantId(a.tenantId)!,
                              a.id,
                              'completed'
                            )
                          }
                          className="px-2 py-1 rounded-lg bg-sage-600 text-white font-bold hover:bg-sage-700"
                        >
                          Cumplida
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateAppointmentStatus(
                              resolveWriteTenantId(a.tenantId)!,
                              a.id,
                              'cancelled'
                            )
                          }
                          className="px-2 py-1 rounded-lg bg-cream-100 text-terracotta-600 font-bold hover:bg-terracotta-50"
                        >
                          Cancelar
                        </button>
                      </>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </ExcelTableCard>
      )}

      {/* MODO 3: MÉTRICOS Y PROYECCIONES */}
      {displayMode === 'metrics' && (
        <div className="space-y-5">
          <TimelineProjectionChart
            title="Volumen Semanal de Citas y Proyección de Agenda"
            subtitle="Comparativa entre semanas recientes y carga programada para las próximas semanas."
            points={metricsData.series}
            unit="eventos"
            primaryLabel="Ejecutadas / Semana actual"
            projectedLabel="Carga futura agendada"
          />
          <DistributionBarsCard
            title="Distribución por Tipo de Atención"
            subtitle="Proporción entre valoraciones clínicas, rehabilitación y convivencia familiar."
            items={metricsData.typeBreakdown}
            unit="citas"
          />
          <FindingsPanel
            title="Hallazgos de Agenda y Seguimiento"
            findings={metricsData.findings}
          />
        </div>
      )}
    </div>
  );
}
