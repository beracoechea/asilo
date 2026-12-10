import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, PackagePlus, Pill, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  logMedicationAdministration,
  restockMedication,
  subscribeMedicationLogs,
  subscribeMedications,
} from '../services/firestore';
import type { Medication, MedicationLog } from '../types';
import { formatDateTime } from '../utils/format';

export function MedicationInventoryPage() {
  const { activeTenantId, profile, residents, canEdit } = useApp();
  const canEditMeds = canEdit('medications');

  const [medications, setMedications] = useState<Medication[]>([]);
  const [logs, setLogs] = useState<MedicationLog[]>([]);
  const [search, setSearch] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [restockTarget, setRestockTarget] = useState<Medication | null>(null);
  const [addedUnits, setAddedUnits] = useState('30');

  useEffect(() => {
    if (!activeTenantId) return;
    const u1 = subscribeMedications(activeTenantId, null, setMedications);
    const u2 = subscribeMedicationLogs(activeTenantId, null, setLogs);
    return () => {
      u1();
      u2();
    };
  }, [activeTenantId]);

  const lowStockCount = useMemo(
    () => medications.filter((m) => m.stockCount <= m.reorderThreshold).length,
    [medications]
  );

  const todayLogsCount = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    return logs.filter((l) => l.administeredAt >= startOfDay.getTime()).length;
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return medications.filter((m) => {
      if (onlyLowStock && m.stockCount > m.reorderThreshold) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.residentName.toLowerCase().includes(q) ||
        m.dosage.toLowerCase().includes(q)
      );
    });
  }, [medications, search, onlyLowStock]);

  const handleQuickDose = async (med: Medication) => {
    if (!activeTenantId || !profile) return;
    const res = residents.find((r) => r.id === med.residentId);
    await logMedicationAdministration({
      tenantId: activeTenantId,
      medication: med,
      scheduledTime: med.scheduleTimes[0] || 'Ronda actual',
      status: 'administered',
      author: profile,
      residentFamilyIds: res?.familyUserIds,
    });
  };

  const handleConfirmRestock = async () => {
    if (!activeTenantId || !restockTarget) return;
    await restockMedication(
      activeTenantId,
      restockTarget.id,
      Number(addedUnits) || 0,
      restockTarget.stockCount
    );
    setRestockTarget(null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-ink tracking-tight">
          Control de Medicamentos y Resurtido
        </h2>
        <p className="text-sm text-ink-muted mt-0.5">
          Inventario por adulto mayor, alertas de agotamiento y registro de dosis en piso.
        </p>
      </div>

      {/* KPIs de Botiquín */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card-warm p-5">
          <p className="text-xs font-semibold text-ink-muted">Tratamientos activos</p>
          <p className="text-3xl font-extrabold text-ink mt-1">{medications.length}</p>
        </div>

        <div className="card-warm p-5 border-terracotta-100 bg-terracotta-50/40">
          <p className="text-xs font-bold text-terracotta-700">Requieren resurtido pronto</p>
          <p className="text-3xl font-extrabold text-terracotta-600 mt-1">{lowStockCount}</p>
        </div>

        <div className="card-warm p-5">
          <p className="text-xs font-semibold text-ink-muted">Dosis administradas hoy</p>
          <p className="text-3xl font-extrabold text-sage-700 mt-1">{todayLogsCount}</p>
        </div>
      </div>

      {/* Buscador y filtro bajo stock */}
      <div className="card-warm p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-5 h-5 text-ink-soft absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por medicamento o nombre del residente..."
            className="input-warm pl-12"
          />
        </div>
        <button
          type="button"
          onClick={() => setOnlyLowStock(!onlyLowStock)}
          className={`min-h-[48px] px-5 rounded-2xl text-xs font-extrabold transition flex items-center justify-center gap-2 ${
            onlyLowStock
              ? 'bg-terracotta-500 text-white'
              : 'bg-cream-100 text-ink hover:bg-cream-200'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          Solo por resurtir ({lowStockCount})
        </button>
      </div>

      {/* Tarjetas de inventario */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((med) => {
          const isLow = med.stockCount <= med.reorderThreshold;
          return (
            <div key={med.id} className="card-warm p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-sage-700">{med.residentName}</p>
                    <h3 className="text-base font-extrabold text-ink mt-0.5">
                      <Pill className="w-4 h-4 inline mr-1.5 text-sage-600" />
                      {med.name} · {med.dosage}
                    </h3>
                    <p className="text-xs text-ink-muted mt-1">
                      {med.frequency} ({med.scheduleTimes.join(', ')})
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-xl text-xs font-extrabold ${
                      isLow
                        ? 'bg-terracotta-50 text-terracotta-700 border border-terracotta-100'
                        : 'bg-sage-100 text-sage-800'
                    }`}
                  >
                    {med.stockCount} {med.unit}
                  </span>
                </div>
                {isLow && (
                  <p className="mt-2 text-xs font-semibold text-terracotta-600">
                    Umbral mínimo: {med.reorderThreshold} {med.unit} · Solicitar caja a familiar o farmacia.
                  </p>
                )}
              </div>

              {canEditMeds && (
                <div className="flex items-center gap-2 pt-3 border-t border-cream-100">
                  <button
                    type="button"
                    onClick={() => handleQuickDose(med)}
                    className="flex-1 min-h-[42px] rounded-xl bg-sage-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-sage-700 transition"
                  >
                    <Check className="w-4 h-4" />
                    Administrar 1 dosis
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRestockTarget(med);
                      setAddedUnits('30');
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-cream-100 text-ink text-xs font-bold flex items-center gap-1.5 hover:bg-cream-200 transition"
                  >
                    <PackagePlus className="w-4 h-4 text-sage-700" />
                    Resurtir
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Últimas administraciones globales */}
      <section className="card-warm p-5">
        <h3 className="text-sm font-extrabold text-ink mb-3">
          Últimas Administraciones en la Sede
        </h3>
        {logs.length === 0 ? (
          <p className="text-xs text-ink-muted">Sin registros recientes.</p>
        ) : (
          <div className="divide-y divide-cream-100">
            {logs.slice(0, 8).map((l) => (
              <div key={l.id} className="py-2.5 flex items-center justify-between text-xs gap-2">
                <div>
                  <span className="font-bold text-ink">{l.residentName}</span> · {l.medicationName} (
                  {l.dosage})
                </div>
                <span className="text-ink-soft shrink-0">
                  {formatDateTime(l.administeredAt)} · {l.administeredByName}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modal de Resurtido */}
      {restockTarget && (
        <div className="fixed inset-0 z-50 bg-ink/40 flex items-center justify-center p-4">
          <div className="card-warm max-w-sm w-full p-6 space-y-4">
            <h3 className="text-lg font-extrabold text-ink">Resurtir Inventario</h3>
            <p className="text-xs text-ink-muted">
              {restockTarget.name} ({restockTarget.dosage}) de{' '}
              <strong>{restockTarget.residentName}</strong>. Stock actual:{' '}
              {restockTarget.stockCount} {restockTarget.unit}.
            </p>
            <div>
              <label className="label-warm">Unidades que ingresan al botiquín</label>
              <input
                type="number"
                min={1}
                value={addedUnits}
                onChange={(e) => setAddedUnits(e.target.value)}
                className="input-warm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="btn-secondary"
              >
                Cancelar
              </button>
              <button type="button" onClick={handleConfirmRestock} className="btn-primary">
                Confirmar Entrada
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
