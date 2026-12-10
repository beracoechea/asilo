import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  KeyRound,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  DisplayModeToggle,
  DistributionBarsCard,
  ExcelTableCard,
  FindingsPanel,
  exportRowsToCsv,
  useViewDisplayMode,
} from '../components/DataViewPrimitives';
import {
  createAdditionalTenantForAdmin,
  seedSampleClinicalData,
  subscribeMedications,
  subscribePayments,
  updateTenantSettings,
} from '../services/firestore';
import type { Medication, PaymentRecord } from '../types';
import { formatCurrency } from '../utils/format';

export function AdminDashboardPage() {
  const {
    activeTenant,
    activeTenantId,
    tenants,
    profile,
    residents,
    selectTenant,
    canEdit,
    canView,
  } = useApp();

  const canEditAdmin = canEdit('admin');

  const [displayMode, setDisplayMode] = useViewDisplayMode('admin_residences', 'cards');
  const [medications, setMedications] = useState<Medication[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [tab, setTab] = useState<'residences' | 'settings' | 'new_residence'>('residences');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Configuración de Residencia Activa
  const [sedeName, setSedeName] = useState(activeTenant?.name || '');
  const [sedeAddress, setSedeAddress] = useState(activeTenant?.address || '');
  const [sedePhone, setSedePhone] = useState(activeTenant?.phone || '');
  const [sedeCapacity, setSedeCapacity] = useState(String(activeTenant?.capacity || 32));
  const [visitingHours, setVisitingHours] = useState(
    activeTenant?.settings?.visitingHours || 'Lunes a Domingo · 10:00 a 18:00 hrs'
  );
  const [savingSede, setSavingSede] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);

  // Nueva residencia interna del mismo asilo
  const [newSiteName, setNewSiteName] = useState('');
  const [newSiteCode, setNewSiteCode] = useState('');
  const [newSiteAddress, setNewSiteAddress] = useState('');
  const [newSitePhone, setNewSitePhone] = useState('');
  const [creatingSite, setCreatingSite] = useState(false);

  useEffect(() => {
    if (activeTenant) {
      setSedeName(activeTenant.name);
      setSedeAddress(activeTenant.address);
      setSedePhone(activeTenant.phone);
      setSedeCapacity(String(activeTenant.capacity || 32));
      setVisitingHours(activeTenant.settings?.visitingHours || '');
    }
  }, [activeTenant]);

  useEffect(() => {
    if (!activeTenantId) return;
    const u1 = subscribeMedications(activeTenantId, null, setMedications);
    const u2 = subscribePayments(activeTenantId, null, setPayments);
    return () => {
      u1();
      u2();
    };
  }, [activeTenantId]);

  const handleSaveSede = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !activeTenant || !canEditAdmin) return;
    setSavingSede(true);
    try {
      await updateTenantSettings(activeTenantId, {
        name: sedeName.trim(),
        address: sedeAddress.trim(),
        phone: sedePhone.trim(),
        capacity: Number(sedeCapacity) || 30,
        settings: {
          ...activeTenant.settings,
          visitingHours: visitingHours.trim(),
        },
      });
      setFeedback('Configuración de la residencia actualizada.');
    } finally {
      setSavingSede(false);
    }
  };

  const handleCreateNewTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !canEditAdmin) return;
    setCreatingSite(true);
    try {
      const created = await createAdditionalTenantForAdmin(profile, {
        name: newSiteName,
        code: newSiteCode,
        address: newSiteAddress,
        phone: newSitePhone,
        email: profile.email || '',
        capacity: 30,
      });
      selectTenant(created.id);
      setNewSiteName('');
      setNewSiteCode('');
      setNewSiteAddress('');
      setNewSitePhone('');
      setTab('residences');
      setFeedback(`Nueva residencia "${created.name}" creada y seleccionada.`);
    } finally {
      setCreatingSite(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!activeTenantId || !profile || !canEditAdmin) return;
    setSeedingDemo(true);
    try {
      await seedSampleClinicalData(activeTenantId, profile);
      setFeedback('Datos clínicos de muestra cargados en esta residencia.');
    } finally {
      setSeedingDemo(false);
    }
  };

  const lowMeds = medications.filter((m) => m.stockCount <= m.reorderThreshold).length;
  const collectedMonth = payments
    .filter((p) => p.status === 'paid')
    .reduce((acc, p) => acc + p.amount, 0);
  const occupancyPct = activeTenant?.capacity
    ? Math.min(100, Math.round((residents.length / activeTenant.capacity) * 100))
    : 0;

  const totalGroupCapacity = useMemo(
    () => tenants.reduce((s, t) => s + (t.capacity || 30), 0),
    [tenants]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sage-100 text-sage-800 text-xs font-bold mb-2">
            <ShieldCheck className="w-3.5 h-3.5" />
            Administración General del Asilo
          </span>
          <h2 className="text-2xl font-extrabold text-ink tracking-tight">
            {activeTenant?.name || 'Panel de Dirección'}
          </h2>
          <p className="text-sm text-ink-muted">
            Residencia activa: <strong>{activeTenant?.code}</strong> · {tenants.length}{' '}
            residencia(s) habilitada(s)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canView('users') && (
            <Link to="/users" className="btn-primary text-xs">
              <KeyRound className="w-4 h-4" />
              Gestión de Usuarios y Permisos
            </Link>
          )}
          {residents.length === 0 && canEditAdmin && (
            <button
              type="button"
              onClick={handleSeedDemo}
              disabled={seedingDemo}
              className="btn-secondary text-xs"
            >
              <Sparkles className="w-4 h-4 text-sage-600" />
              {seedingDemo ? 'Generando...' : 'Cargar Residentes Demo'}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="p-4 rounded-2xl bg-sage-50 border border-sage-200 text-xs font-bold text-sage-800">
          {feedback}
        </div>
      )}

      {/* KPIs de la Residencia Seleccionada */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card-warm p-5">
          <p className="text-xs font-semibold text-ink-muted">Ocupación en Residencia</p>
          <p className="text-2xl font-extrabold text-ink mt-1">
            {residents.length} / {activeTenant?.capacity || 32}
          </p>
          <p className="text-xs text-sage-700 font-bold mt-1">{occupancyPct}% capacidad</p>
        </div>

        <div className="card-warm p-5">
          <p className="text-xs font-semibold text-ink-muted">Residencias del Asilo</p>
          <p className="text-2xl font-extrabold text-ink mt-1">{tenants.length}</p>
          <p className="text-xs text-ink-muted mt-1">
            {totalGroupCapacity} plazas instaladas
          </p>
        </div>

        <div className="card-warm p-5">
          <p className="text-xs font-semibold text-ink-muted">Alertas Botiquín</p>
          <p className="text-2xl font-extrabold text-terracotta-600 mt-1">{lowMeds}</p>
          <p className="text-xs text-ink-muted mt-1">Medicamentos por resurtir</p>
        </div>

        <div className="card-warm p-5">
          <p className="text-xs font-semibold text-ink-muted">Ingresos Liquidados</p>
          <p className="text-2xl font-extrabold text-sage-700 mt-1">
            {formatCurrency(collectedMonth)}
          </p>
          <p className="text-xs text-ink-muted mt-1">En residencia activa</p>
        </div>
      </div>

      {/* Pestañas Internas de Dirección + Selector de Vista */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('residences')}
            className={`min-h-[44px] px-4 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition ${
              tab === 'residences'
                ? 'bg-sage-600 text-white'
                : 'bg-white border border-cream-200 text-ink'
            }`}
          >
            <Building2 className="w-4 h-4" />
            Seleccionar Residencia ({tenants.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`min-h-[44px] px-4 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition ${
              tab === 'settings'
                ? 'bg-sage-600 text-white'
                : 'bg-white border border-cream-200 text-ink'
            }`}
          >
            <Settings className="w-4 h-4" />
            Datos de Residencia Activa
          </button>
          {canEditAdmin && (
            <button
              type="button"
              onClick={() => setTab('new_residence')}
              className={`min-h-[44px] px-4 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition ${
                tab === 'new_residence'
                  ? 'bg-sage-600 text-white'
                  : 'bg-white border border-cream-200 text-ink'
              }`}
            >
              <Plus className="w-4 h-4" />
              Agregar Residencia
            </button>
          )}
        </div>

        {tab === 'residences' && (
          <DisplayModeToggle mode={displayMode} onChange={setDisplayMode} compact />
        )}
      </div>

      {/* Selector visual interno de residencias (Cards / Excel / Métricos) */}
      {tab === 'residences' && displayMode === 'cards' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tenants.map((t) => {
            const isSelected = t.id === activeTenantId;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => selectTenant(t.id)}
                className={`text-left card-warm p-5 border-2 transition-all flex items-start justify-between gap-4 ${
                  isSelected
                    ? 'border-sage-600 bg-sage-50/40'
                    : 'border-transparent hover:border-sage-300'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-extrabold text-ink">{t.name}</h3>
                    <span className="px-2 py-0.5 rounded-lg bg-cream-100 text-ink text-[11px] font-bold">
                      {t.code}
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted mt-1">{t.address}</p>
                  <p className="text-xs text-ink-soft mt-1">
                    Tel: {t.phone} · Capacidad: {t.capacity} residentes
                  </p>
                </div>

                {isSelected ? (
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-sage-600 text-white text-xs font-bold shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Activa
                  </span>
                ) : (
                  <span className="px-3 py-1 rounded-xl bg-cream-100 text-ink-muted text-xs font-bold shrink-0">
                    Cambiar aquí
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {tab === 'residences' && displayMode === 'table' && (
        <ExcelTableCard
          title="Catálogo de Residencias del Asilo"
          subtitle="Haz clic en cualquier residencia para seleccionarla como activa."
          rowCount={tenants.length}
          onExportCsv={() =>
            exportRowsToCsv(
              'residencias_asilo',
              ['Clave', 'Nombre Residencia', 'Dirección', 'Teléfono', 'Capacidad', 'Activa'],
              tenants.map((t) => [
                t.code,
                t.name,
                t.address,
                t.phone,
                t.capacity,
                t.id === activeTenantId ? 'Sí' : 'No',
              ])
            )
          }
        >
          <thead>
            <tr className="bg-cream-100/90 border-b border-cream-200 text-[11px] font-extrabold uppercase text-ink">
              <th className="px-3 py-2.5 border-r border-cream-200">Clave</th>
              <th className="px-3 py-2.5 border-r border-cream-200">Residencia</th>
              <th className="px-3 py-2.5 border-r border-cream-200">Dirección</th>
              <th className="px-3 py-2.5 border-r border-cream-200">Teléfono</th>
              <th className="px-3 py-2.5 border-r border-cream-200 text-right">Capacidad</th>
              <th className="px-3 py-2.5 text-right">Selección</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200/80">
            {tenants.map((t, idx) => {
              const isSelected = t.id === activeTenantId;
              return (
                <tr
                  key={t.id}
                  onClick={() => selectTenant(t.id)}
                  className={`cursor-pointer hover:bg-sage-50/70 ${
                    isSelected
                      ? 'bg-sage-50/50'
                      : idx % 2 === 1
                      ? 'bg-cream-50/40'
                      : 'bg-white'
                  }`}
                >
                  <td className="px-3 py-2.5 border-r border-cream-100 font-mono font-bold text-sage-800">
                    {t.code}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 font-extrabold text-ink whitespace-nowrap">
                    {t.name}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-ink-muted">
                    {t.address}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-ink whitespace-nowrap">
                    {t.phone}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-right font-bold text-ink">
                    {t.capacity} camas
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    {isSelected ? (
                      <span className="px-2.5 py-0.5 rounded-md bg-sage-600 text-white font-bold">
                        Activa
                      </span>
                    ) : (
                      <span className="text-sage-700 font-bold">Activar</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </ExcelTableCard>
      )}

      {tab === 'residences' && displayMode === 'metrics' && (
        <div className="space-y-5">
          <DistributionBarsCard
            title="Capacidad Instalada por Residencia"
            subtitle="Distribución de camas habilitadas en el grupo residencial."
            items={tenants.map((t) => ({
              label: `${t.name} (${t.code})`,
              value: t.capacity || 30,
              tone: t.id === activeTenantId ? ('sage' as const) : ('amber' as const),
            }))}
            unit="camas"
          />
          <FindingsPanel
            title="Hallazgos Ejecutivos de Dirección"
            findings={[
              {
                title: `Ocupación en sede activa (${activeTenant?.code}): ${occupancyPct}%`,
                detail: `${residents.length} residentes activos sobre una capacidad de ${
                  activeTenant?.capacity || 32
                } plazas.`,
                tone: occupancyPct >= 90 ? 'warning' : 'positive',
              },
              {
                title: `Capacidad global instalada: ${totalGroupCapacity} plazas en ${tenants.length} residencia(s)`,
                detail:
                  'Puedes habilitar nuevas sedes y asignar enfermeros de manera independiente sin requerir cuentas duplicadas.',
                tone: 'projection',
              },
            ]}
          />
        </div>
      )}

      {/* Configuración de la residencia activa */}
      {tab === 'settings' && (
        <form onSubmit={handleSaveSede} className="card-warm p-6 space-y-4 max-w-2xl">
          <h3 className="text-base font-extrabold text-ink">
            Configuración de {activeTenant?.name}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="label-warm">Nombre de la residencia</label>
              <input
                type="text"
                required
                disabled={!canEditAdmin}
                value={sedeName}
                onChange={(e) => setSedeName(e.target.value)}
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Capacidad camas</label>
              <input
                type="number"
                required
                disabled={!canEditAdmin}
                value={sedeCapacity}
                onChange={(e) => setSedeCapacity(e.target.value)}
                className="input-warm"
              />
            </div>
          </div>

          <div>
            <label className="label-warm">Dirección física</label>
            <input
              type="text"
              required
              disabled={!canEditAdmin}
              value={sedeAddress}
              onChange={(e) => setSedeAddress(e.target.value)}
              className="input-warm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label-warm">Teléfono principal</label>
              <input
                type="tel"
                disabled={!canEditAdmin}
                value={sedePhone}
                onChange={(e) => setSedePhone(e.target.value)}
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Horario de visitas familiares</label>
              <input
                type="text"
                disabled={!canEditAdmin}
                value={visitingHours}
                onChange={(e) => setVisitingHours(e.target.value)}
                className="input-warm"
              />
            </div>
          </div>

          {canEditAdmin && (
            <button type="submit" disabled={savingSede} className="btn-primary">
              {savingSede ? 'Guardando...' : 'Guardar Cambios'}
            </button>
          )}
        </form>
      )}

      {/* Alta de otra residencia interna del asilo */}
      {tab === 'new_residence' && canEditAdmin && (
        <form onSubmit={handleCreateNewTenant} className="card-warm p-6 space-y-4 max-w-2xl">
          <h3 className="text-base font-extrabold text-ink">
            Registrar Nueva Residencia del Asilo
          </h3>
          <p className="text-xs text-ink-muted leading-relaxed">
            Útil si el asilo cuenta con más de una casa o sede. Después podrás elegir qué enfermeros tienen acceso a esta residencia desde Gestión de Usuarios.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="label-warm">Nombre de la residencia</label>
              <input
                type="text"
                required
                value={newSiteName}
                onChange={(e) => setNewSiteName(e.target.value)}
                placeholder="Ej. Residencia Jardín Sur"
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Clave corta</label>
              <input
                type="text"
                required
                maxLength={10}
                value={newSiteCode}
                onChange={(e) => setNewSiteCode(e.target.value.toUpperCase())}
                placeholder="SUR"
                className="input-warm uppercase font-bold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label-warm">Dirección</label>
              <input
                type="text"
                required
                value={newSiteAddress}
                onChange={(e) => setNewSiteAddress(e.target.value)}
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Teléfono</label>
              <input
                type="tel"
                required
                value={newSitePhone}
                onChange={(e) => setNewSitePhone(e.target.value)}
                className="input-warm"
              />
            </div>
          </div>

          <button type="submit" disabled={creatingSite} className="btn-primary">
            <Plus className="w-4 h-4" />
            {creatingSite ? 'Creando...' : 'Agregar Residencia'}
          </button>
        </form>
      )}
    </div>
  );
}
