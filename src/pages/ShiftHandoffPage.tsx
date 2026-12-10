import React, { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Plus, AlertCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  acknowledgeShiftHandoff,
  createShiftHandoff,
  subscribeShiftHandoffs,
} from '../services/firestore';
import type { ShiftHandoff, ShiftType } from '../types';
import { SHIFT_LABELS, formatDateTime } from '../utils/format';

export function ShiftHandoffPage() {
  const { activeTenantId, profile, residents, canEdit } = useApp();
  const canEditHandoff = canEdit('handoff');

  const [handoffs, setHandoffs] = useState<ShiftHandoff[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [shiftOutgoing, setShiftOutgoing] = useState<ShiftType>('morning');
  const [shiftIncoming, setShiftIncoming] = useState<ShiftType>('afternoon');
  const [receivedByName, setReceivedByName] = useState('');
  const [generalSummary, setGeneralSummary] = useState('');
  const [pendingTasksText, setPendingTasksText] = useState('');
  const [incidentsReport, setIncidentsReport] = useState('');
  const [criticalIds, setCriticalIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!activeTenantId) return;
    return subscribeShiftHandoffs(activeTenantId, setHandoffs);
  }, [activeTenantId]);

  const toggleCritical = (id: string) => {
    setCriticalIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !profile) return;
    setSaving(true);
    try {
      await createShiftHandoff({
        tenantId: activeTenantId,
        shiftOutgoing,
        shiftIncoming,
        receivedByName,
        generalSummary,
        criticalResidentIds: criticalIds,
        pendingTasks: pendingTasksText
          .split('\n')
          .map((t) => t.trim())
          .filter(Boolean),
        incidentsReport,
        author: profile,
      });
      setGeneralSummary('');
      setPendingTasksText('');
      setIncidentsReport('');
      setCriticalIds([]);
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
            Entrega y Recepción de Turno
          </h2>
          <p className="text-sm text-ink-muted mt-0.5">
            Continuidad clínica de enfermería entre turnos matutino, vespertino y nocturno.
          </p>
        </div>

        {canEditHandoff && (
          <button
            type="button"
            onClick={() => setShowForm(!showForm)}
            className="btn-primary shrink-0"
          >
            <Plus className="w-5 h-5" />
            Registrar Entrega de Turno
          </button>
        )}
      </div>

      {showForm && canEditHandoff && (
        <form onSubmit={handleSubmit} className="card-warm p-6 space-y-4 border-2 border-sage-200">
          <h3 className="text-lg font-extrabold text-ink">Nueva Acta de Entrega de Guardia</h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label-warm">Turno saliente</label>
              <select
                value={shiftOutgoing}
                onChange={(e) => setShiftOutgoing(e.target.value as ShiftType)}
                className="input-warm"
              >
                <option value="morning">Matutino</option>
                <option value="afternoon">Vespertino</option>
                <option value="night">Nocturno</option>
              </select>
            </div>
            <div>
              <label className="label-warm">Turno entrante</label>
              <select
                value={shiftIncoming}
                onChange={(e) => setShiftIncoming(e.target.value as ShiftType)}
                className="input-warm"
              >
                <option value="afternoon">Vespertino</option>
                <option value="night">Nocturno</option>
                <option value="morning">Matutino</option>
              </select>
            </div>
            <div>
              <label className="label-warm">Enfermero(a) que recibe</label>
              <input
                type="text"
                required
                value={receivedByName}
                onChange={(e) => setReceivedByName(e.target.value)}
                placeholder="Nombre de quien recibe piso"
                className="input-warm"
              />
            </div>
          </div>

          <div>
            <label className="label-warm">Residentes en observación prioritaria</label>
            <div className="flex flex-wrap gap-2">
              {residents.map((r) => {
                const selected = criticalIds.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleCritical(r.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                      selected
                        ? 'bg-terracotta-500 text-white border-terracotta-500'
                        : 'bg-cream-50 text-ink border-cream-200 hover:bg-cream-100'
                    }`}
                  >
                    Hab. {r.roomNumber} · {r.preferredName || r.fullName}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="label-warm">Resumen general del turno</label>
            <textarea
              rows={3}
              required
              value={generalSummary}
              onChange={(e) => setGeneralSummary(e.target.value)}
              placeholder="Rondas completadas, signos vitales, hidratación general..."
              className="input-warm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label-warm">Pendientes para el turno entrante (uno por línea)</label>
              <textarea
                rows={3}
                value={pendingTasksText}
                onChange={(e) => setPendingTasksText(e.target.value)}
                placeholder="Tomar glucemia capilar 22:00 a Hab. 102&#10;Confirmar resurtido de Apixabán"
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Incidentes / Eventualidades</label>
              <textarea
                rows={3}
                value={incidentsReport}
                onChange={(e) => setIncidentsReport(e.target.value)}
                placeholder="Sin caídas ni urgencias médicas."
                className="input-warm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              <ClipboardCheck className="w-4 h-4" />
              {saving ? 'Firmando entrega...' : 'Firmar y Entregar Turno'}
            </button>
          </div>
        </form>
      )}

      {/* Bitácora histórica de entregas */}
      <div className="space-y-4">
        {handoffs.length === 0 ? (
          <div className="card-warm p-8 text-center text-sm text-ink-muted">
            Aún no se han registrado entregas de turno en esta sede.
          </div>
        ) : (
          handoffs.map((h) => (
            <div key={h.id} className="card-warm p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-3 py-1 rounded-xl bg-sage-100 text-sage-800 text-xs font-extrabold">
                    {SHIFT_LABELS[h.shiftOutgoing]} → {SHIFT_LABELS[h.shiftIncoming]}
                  </span>
                  <span className="text-xs text-ink-muted">
                    Entrega: <strong>{h.deliveredByName}</strong> · Recibe:{' '}
                    <strong>{h.receivedByName}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-ink-soft">{formatDateTime(h.createdAt)}</span>
                  {h.acknowledged ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-sage-50 text-sage-700 text-xs font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Recibido conforme
                    </span>
                  ) : (
                    activeTenantId &&
                    canEditHandoff && (
                      <button
                        type="button"
                        onClick={() => acknowledgeShiftHandoff(activeTenantId, h.id)}
                        className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 text-xs font-bold hover:bg-amber-200 transition"
                      >
                        Confirmar recepción
                      </button>
                    )
                  )}
                </div>
              </div>

              <p className="text-sm text-ink leading-relaxed">{h.generalSummary}</p>

              {h.criticalResidentIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-terracotta-600">
                    <AlertCircle className="w-4 h-4" />
                    En vigilancia:
                  </span>
                  {h.criticalResidentIds.map((id) => {
                    const r = residents.find((x) => x.id === id);
                    return (
                      <span
                        key={id}
                        className="px-2.5 py-0.5 rounded-lg bg-terracotta-50 text-terracotta-700 text-xs font-bold"
                      >
                        {r ? `Hab. ${r.roomNumber} · ${r.preferredName || r.fullName}` : id}
                      </span>
                    );
                  })}
                </div>
              )}

              {h.pendingTasks.length > 0 && (
                <div className="bg-cream-50 p-4 rounded-2xl border border-cream-100">
                  <p className="text-xs font-bold text-ink mb-2"> consignas / pendientes:</p>
                  <ul className="space-y-1 text-xs text-ink-muted list-disc list-inside">
                    {h.pendingTasks.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
