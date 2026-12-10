import React, { useEffect, useState } from 'react';
import { Calendar, Check, Clock, MapPin, Plus, User, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  createAppointment,
  subscribeAppointments,
  updateAppointmentStatus,
} from '../services/firestore';
import type { Appointment, AppointmentType } from '../types';
import { APPOINTMENT_TYPE_META, formatDateTime } from '../utils/format';

export function SchedulePage() {
  const { activeTenant, activeTenantId, profile, residents, selectedResident } = useApp();

  const isFamily = profile?.role === 'family';
  const canManage = profile?.role === 'admin' || profile?.role === 'staff';
  const targetResidentId = isFamily ? selectedResident?.id || residents[0]?.id || null : null;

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

  useEffect(() => {
    if (!activeTenantId) return;
    if (isFamily && !targetResidentId) return;
    return subscribeAppointments(activeTenantId, targetResidentId, setAppointments);
  }, [activeTenantId, isFamily, targetResidentId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !profile) return;
    const res = residents.find((r) => r.id === (residentId || residents[0]?.id));
    if (!res) return;
    setSaving(true);
    try {
      const scheduledAt = dateTimeLocal ? new Date(dateTimeLocal).getTime() : Date.now() + 86400_000;
      await createAppointment(activeTenantId, {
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-ink tracking-tight">
            Agenda de Citas y Visitas
          </h2>
          <p className="text-sm text-ink-muted mt-0.5">
            {activeTenant?.settings?.visitingHours || 'Consultas geriátricas, terapias y visitas familiares.'}
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowForm(!showForm)}
            className="btn-primary shrink-0"
          >
            <Plus className="w-5 h-5" />
            Programar Cita o Visita
          </button>
        )}
      </div>

      {showForm && canManage && (
        <form onSubmit={handleCreate} className="card-warm p-6 space-y-4 border-2 border-sage-200">
          <h3 className="text-base font-extrabold text-ink">Nueva Cita en Agenda</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label-warm">Residente</label>
              <select
                value={residentId || residents[0]?.id || ''}
                onChange={(e) => setResidentId(e.target.value)}
                className="input-warm"
              >
                {residents.map((r) => (
                  <option key={r.id} value={r.id}>
                    Hab. {r.roomNumber} · {r.fullName}
                  </option>
                ))}
              </select>
            </div>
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
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Guardando...' : 'Agendar Evento'}
            </button>
          </div>
        </form>
      )}

      {/* Lista cronológica */}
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
                  <span className="text-xs font-bold text-sage-800">{appt.residentName}</span>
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
                {appt.notes && <p className="text-xs text-ink-muted pt-1">{appt.notes}</p>}
              </div>

              {canManage && appt.status === 'scheduled' && activeTenantId && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateAppointmentStatus(activeTenantId, appt.id, 'completed')}
                    className="px-3.5 py-2 rounded-xl bg-sage-100 text-sage-800 text-xs font-bold hover:bg-sage-200 inline-flex items-center gap-1"
                  >
                    <Check className="w-4 h-4" /> Cumplida
                  </button>
                  <button
                    type="button"
                    onClick={() => updateAppointmentStatus(activeTenantId, appt.id, 'cancelled')}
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
    </div>
  );
}
