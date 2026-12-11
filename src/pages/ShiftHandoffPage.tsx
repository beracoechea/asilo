import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardCheck, Plus } from 'lucide-react';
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
import {
  acknowledgeShiftHandoff,
  createShiftHandoff,
  subscribeMergedByTenant,
  subscribeShiftHandoffs,
} from '../services/firestore';
import type { ShiftHandoff, ShiftType } from '../types';
import { SHIFT_LABELS, formatDateTime } from '../utils/format';

type HandoffSortKey = 'date' | 'shift' | 'delivered' | 'received' | 'critical' | 'ack';

export function ShiftHandoffPage() {
  const {
    activeTenant,
    profile,
    residents,
    canEdit,
    scopeTenantIds,
    resolveWriteTenantId,
    isAllResidencesView,
    tenants,
    writeTenantId,
  } = useApp();
  const canEditHandoff = canEdit('handoff');

  const [displayMode, setDisplayMode] = useViewDisplayMode('shift_handoffs', 'table');
  const [handoffs, setHandoffs] = useState<ShiftHandoff[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [formTenantId, setFormTenantId] = useState(writeTenantId || tenants[0]?.id || '');
  const [shiftOutgoing, setShiftOutgoing] = useState<ShiftType>('morning');
  const [shiftIncoming, setShiftIncoming] = useState<ShiftType>('afternoon');
  const [receivedByName, setReceivedByName] = useState('');
  const [generalSummary, setGeneralSummary] = useState('');
  const [pendingTasksText, setPendingTasksText] = useState('');
  const [incidentsReport, setIncidentsReport] = useState('');
  const [criticalIds, setCriticalIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const [sortKey, setSortKey] = useState<HandoffSortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const handleSort = (key: HandoffSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  useEffect(() => {
    if (!scopeTenantIds.length) return;
    return subscribeMergedByTenant(
      scopeTenantIds,
      (tid, emit) => subscribeShiftHandoffs(tid, emit),
      setHandoffs
    );
  }, [scopeTenantIds]);

  const sortedHandoffs = useMemo(() => {
    const factor = sortDir === 'asc' ? 1 : -1;
    return [...handoffs].sort((a, b) => {
      switch (sortKey) {
        case 'date':
          return factor * (a.createdAt - b.createdAt);
        case 'shift':
          return factor * a.shiftOutgoing.localeCompare(b.shiftOutgoing);
        case 'delivered':
          return factor * a.deliveredByName.localeCompare(b.deliveredByName);
        case 'received':
          return factor * a.receivedByName.localeCompare(b.receivedByName);
        case 'critical':
          return factor * (a.criticalResidentIds.length - b.criticalResidentIds.length);
        case 'ack':
          return factor * (Number(a.acknowledged) - Number(b.acknowledged));
      }
    });
  }, [handoffs, sortKey, sortDir]);

  const metricsData = useMemo(() => {
    const recent = [...handoffs].slice(0, 7).reverse();
    const series: TimePointSeries[] = recent.map((h) => ({
      label: new Date(h.createdAt).toLocaleDateString('es-MX', {
        day: '2-digit',
        month: 'short',
      }),
      value: h.criticalResidentIds.length + h.pendingTasks.length,
      projected: false,
      hint: SHIFT_LABELS[h.shiftOutgoing].slice(0, 3),
    }));

    if (series.length >= 2) {
      const avgLoad =
        series.reduce((s, p) => s + p.value, 0) / Math.max(1, series.length);
      series.push({
        label: 'Próx. Turno',
        value: Number(avgLoad.toFixed(1)),
        projected: true,
        hint: 'Carga est.',
      });
    }

    const shiftDist = [
      {
        label: 'Saliente Matutino → Vespertino',
        value: handoffs.filter((h) => h.shiftOutgoing === 'morning').length,
        tone: 'sage' as const,
      },
      {
        label: 'Saliente Vespertino → Nocturno',
        value: handoffs.filter((h) => h.shiftOutgoing === 'afternoon').length,
        tone: 'amber' as const,
      },
      {
        label: 'Saliente Nocturno → Matutino',
        value: handoffs.filter((h) => h.shiftOutgoing === 'night').length,
        tone: 'slate' as const,
      },
    ];

    const ackCount = handoffs.filter((h) => h.acknowledged).length;
    const ackPct = handoffs.length ? Math.round((ackCount / handoffs.length) * 100) : 100;

    // Residente más repetido en vigilancia crítica
    const watchFreq = new Map<string, number>();
    for (const h of handoffs) {
      for (const rid of h.criticalResidentIds) {
        watchFreq.set(rid, (watchFreq.get(rid) || 0) + 1);
      }
    }
    const topWatchedEntry = Array.from(watchFreq.entries()).sort((a, b) => b[1] - a[1])[0];
    const topWatchedRes = topWatchedEntry
      ? residents.find((r) => r.id === topWatchedEntry[0])
      : null;

    const findings: FindingInsight[] = [
      {
        title: `Tasa de recepción firmada: ${ackPct}% (${ackCount}/${handoffs.length})`,
        detail:
          ackPct < 100
            ? `Existen ${handoffs.length - ackCount} acta(s) pendientes de confirmar recepción por el turno entrante.`
            : 'Todas las entregas registradas cuentan con acuse conforme del turno receptor.',
        tone: ackPct < 90 ? 'warning' : 'positive',
      },
      {
        title: topWatchedRes
          ? `Vigilancia recurrente: ${topWatchedRes.fullName} (Hab. ${topWatchedRes.roomNumber})`
          : 'Sin recurrencia crítica concentrada en un solo residente',
        detail: topWatchedRes
          ? `Reportado en observación prioritaria durante ${topWatchedEntry?.[1]} cambio(s) de guardia recientes.`
          : 'La carga de observación clínica se mantiene estable entre turnos.',
        tone: topWatchedRes ? 'critical' : 'positive',
      },
    ];

    return { series, shiftDist, findings };
  }, [handoffs, residents]);

  const toggleCritical = (id: string) => {
    setCriticalIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const tenantId = resolveWriteTenantId(formTenantId || writeTenantId);
    if (!tenantId) return;
    setSaving(true);
    try {
      await createShiftHandoff({
        tenantId,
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

  const handleExportExcel = () => {
    exportRowsToCsv(
      `entregas_turno_${activeTenant?.code || 'asilo'}_${new Date()
        .toISOString()
        .slice(0, 10)}`,
      [
        'Fecha y Hora',
        'Turno Saliente',
        'Turno Entrante',
        'Entregó',
        'Recibió',
        'Residentes en Vigilancia',
        'Pendientes',
        'Resumen',
        'Incidentes',
        'Confirmado',
      ],
      sortedHandoffs.map((h) => [
        formatDateTime(h.createdAt),
        SHIFT_LABELS[h.shiftOutgoing],
        SHIFT_LABELS[h.shiftIncoming],
        h.deliveredByName,
        h.receivedByName,
        h.criticalResidentIds
          .map((id) => residents.find((r) => r.id === id)?.fullName || id)
          .join('; '),
        h.pendingTasks.join('; '),
        h.generalSummary,
        h.incidentsReport || '',
        h.acknowledged ? 'Sí' : 'Pendiente',
      ])
    );
  };

  return (
    <div className="space-y-6">
      <PageHeaderWithViewToggle
        mode={displayMode}
        onModeChange={setDisplayMode}
        actions={
          canEditHandoff ? (
            <button
              type="button"
              onClick={() => setShowForm(!showForm)}
              className="btn-primary shrink-0"
            >
              <Plus className="w-5 h-5" />
              Registrar Entrega
            </button>
          ) : undefined
        }
      />

      {showForm && canEditHandoff && (
        <form
          onSubmit={handleSubmit}
          className="card-warm p-6 space-y-4 border-2 border-sage-200"
        >
          <h3 className="text-lg font-extrabold text-ink">
            Nueva Acta de Entrega de Guardia
          </h3>

          {isAllResidencesView && tenants.length > 1 && (
            <div>
              <label className="label-warm">Residencia de la entrega</label>
              <select
                required
                value={formTenantId || writeTenantId || ''}
                onChange={(e) => setFormTenantId(e.target.value)}
                className="input-warm"
              >
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.code})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-ink-muted mt-1">
                En concentrado debes indicar en qué sede se registra el acta.
              </p>
            </div>
          )}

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
              <label className="label-warm">
                Pendientes para el turno entrante (uno por línea)
              </label>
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
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="btn-secondary"
            >
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              <ClipboardCheck className="w-4 h-4" />
              {saving ? 'Firmando entrega...' : 'Firmar y Entregar Turno'}
            </button>
          </div>
        </form>
      )}

      {/* MODO 1: TARJETAS */}
      {displayMode === 'cards' && (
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
                    <span className="text-xs text-ink-soft">
                      {formatDateTime(h.createdAt)}
                    </span>
                    {h.acknowledged ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-sage-50 text-sage-700 text-xs font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Recibido conforme
                      </span>
                    ) : (
                      resolveWriteTenantId(h.tenantId) &&
                      canEditHandoff && (
                        <button
                          type="button"
                          onClick={() =>
                            acknowledgeShiftHandoff(resolveWriteTenantId(h.tenantId)!, h.id)
                          }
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
                          {r
                            ? `Hab. ${r.roomNumber} · ${r.preferredName || r.fullName}`
                            : id}
                        </span>
                      );
                    })}
                  </div>
                )}

                {h.pendingTasks.length > 0 && (
                  <div className="bg-cream-50 p-4 rounded-2xl border border-cream-100">
                    <p className="text-xs font-bold text-ink mb-2">
                      Consignas / pendientes:
                    </p>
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
      )}

      {/* MODO 2: LISTA TIPO EXCEL */}
      {displayMode === 'table' && (
        <ExcelTableCard
          title="Bitácora Tabular de Entregas de Guardia"
          subtitle="Auditoría rápida de cambios de turno, vigilancia prioritaria y firmas de recepción."
          rowCount={sortedHandoffs.length}
          onExportCsv={handleExportExcel}
        >
          <thead>
            <tr>
              <SortableHeader
                label="Fecha / Hora"
                sortKey="date"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Cambio Guardia"
                sortKey="shift"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Entregó"
                sortKey="delivered"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Recibió"
                sortKey="received"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="En Vigilancia"
                sortKey="critical"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
                align="center"
              />
              <th className="px-3 py-2.5 bg-cream-100/90 border-b border-r border-cream-200 font-extrabold text-[11px] uppercase tracking-wider text-ink">
                Resumen y Pendientes
              </th>
              <SortableHeader
                label="Conformidad"
                sortKey="ack"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200/80">
            {sortedHandoffs.map((h, idx) => (
              <tr
                key={h.id}
                className={idx % 2 === 1 ? 'bg-cream-50/40' : 'bg-white'}
              >
                <td className="px-3 py-2.5 border-r border-cream-100 font-bold text-ink whitespace-nowrap">
                  {formatDateTime(h.createdAt)}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 font-bold text-sage-800 whitespace-nowrap">
                  {SHIFT_LABELS[h.shiftOutgoing]} → {SHIFT_LABELS[h.shiftIncoming]}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-ink whitespace-nowrap">
                  {h.deliveredByName}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-ink whitespace-nowrap">
                  {h.receivedByName}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-center whitespace-nowrap">
                  <span
                    className={`px-2 py-0.5 rounded-md font-extrabold ${
                      h.criticalResidentIds.length > 0
                        ? 'bg-terracotta-50 text-terracotta-700'
                        : 'bg-cream-100 text-ink-muted'
                    }`}
                  >
                    {h.criticalResidentIds.length}
                  </span>
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 max-w-[300px]">
                  <p className="truncate text-ink">{h.generalSummary}</p>
                  {h.pendingTasks.length > 0 && (
                    <p className="text-[11px] text-amber-900 font-semibold truncate">
                      {h.pendingTasks.length} consigna(s): {h.pendingTasks.join(' · ')}
                    </p>
                  )}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  {h.acknowledged ? (
                    <span className="px-2 py-0.5 rounded-md bg-sage-100 text-sage-800 font-bold">
                      Firmado
                    </span>
                  ) : resolveWriteTenantId(h.tenantId) && canEditHandoff ? (
                    <button
                      type="button"
                      onClick={() =>
                        acknowledgeShiftHandoff(resolveWriteTenantId(h.tenantId)!, h.id)
                      }
                      className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-950 font-bold hover:bg-amber-200"
                    >
                      Confirmar
                    </button>
                  ) : (
                    <span className="text-amber-800 font-bold">Pendiente</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </ExcelTableCard>
      )}

      {/* MODO 3: MÉTRICOS Y PROYECCIONES */}
      {displayMode === 'metrics' && (
        <div className="space-y-5">
          <TimelineProjectionChart
            title="Carga Operativa en Relevo de Turno (Vigilancia + Consignas)"
            subtitle="Evolución histórica de pendientes por acta y proyección de carga para el próximo turno."
            points={metricsData.series}
            unit="ítems"
          />
          <DistributionBarsCard
            title="Distribución de Actas por Guardia"
            subtitle="Participación de registros entre los tres turnos de enfermería."
            items={metricsData.shiftDist}
            unit="actas"
          />
          <FindingsPanel
            title="Hallazgos de Continuidad Asistencial"
            findings={metricsData.findings}
          />
        </div>
      )}
    </div>
  );
}
