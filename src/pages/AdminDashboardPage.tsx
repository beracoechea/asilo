import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  createAdditionalTenantForAdmin,
  provisionUserInTenant,
  seedSampleClinicalData,
  subscribeMedications,
  subscribePayments,
  subscribeTenantUsers,
  updateTenantSettings,
  updateUserAccess,
} from '../services/firestore';
import type { AppUser, Medication, PaymentRecord, UserRole } from '../types';
import { ROLE_LABELS, formatCurrency } from '../utils/format';

export function AdminDashboardPage() {
  const { activeTenant, activeTenantId, profile, residents, selectTenant } = useApp();

  const [tenantUsers, setTenantUsers] = useState<AppUser[]>([]);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [tab, setTab] = useState<'users' | 'sede' | 'multisite'>('users');

  // Provision new user state
  const [showUserForm, setShowUserForm] = useState(false);
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uRole, setURole] = useState<UserRole>('family');
  const [uJobTitle, setUJobTitle] = useState('');
  const [uLinkedResidents, setULinkedResidents] = useState<string[]>([]);
  const [uFeedback, setUFeedback] = useState<string | null>(null);
  const [creatingUser, setCreatingUser] = useState(false);

  // Sede config state
  const [sedeName, setSedeName] = useState(activeTenant?.name || '');
  const [sedeAddress, setSedeAddress] = useState(activeTenant?.address || '');
  const [sedePhone, setSedePhone] = useState(activeTenant?.phone || '');
  const [sedeCapacity, setSedeCapacity] = useState(String(activeTenant?.capacity || 32));
  const [visitingHours, setVisitingHours] = useState(
    activeTenant?.settings?.visitingHours || 'Lunes a Domingo · 10:00 a 18:00 hrs'
  );
  const [savingSede, setSavingSede] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);

  // Multi-sede creation state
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
    if (!activeTenantId || profile?.role !== 'admin') return;
    const u1 = subscribeTenantUsers(activeTenantId, setTenantUsers);
    const u2 = subscribeMedications(activeTenantId, null, setMedications);
    const u3 = subscribePayments(activeTenantId, null, setPayments);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [activeTenantId, profile]);

  const toggleLinkedResident = (id: string) => {
    setULinkedResidents((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleProvisionUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setCreatingUser(true);
    setUFeedback(null);
    try {
      await provisionUserInTenant({
        email: uEmail,
        password: uPassword,
        fullName: uName,
        phone: uPhone,
        role: uRole,
        tenantId: activeTenantId,
        linkedResidentIds: uRole === 'family' ? uLinkedResidents : [],
        jobTitle: uJobTitle,
      });
      setUFeedback(`Cuenta creada correctamente para ${uName} (${ROLE_LABELS[uRole]}).`);
      setUName('');
      setUEmail('');
      setUPassword('');
      setUPhone('');
      setULinkedResidents([]);
      setShowUserForm(false);
    } catch (err) {
      setUFeedback(err instanceof Error ? err.message : 'Error al crear usuario.');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleSaveSede = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !activeTenant) return;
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
      setUFeedback('Configuración de la residencia actualizada.');
    } finally {
      setSavingSede(false);
    }
  };

  const handleCreateNewTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setCreatingSite(true);
    try {
      const created = await createAdditionalTenantForAdmin(profile, {
        name: newSiteName,
        code: newSiteCode,
        address: newSiteAddress,
        phone: newSitePhone,
        email: profile.email,
        capacity: 30,
      });
      selectTenant(created.id);
      setNewSiteName('');
      setNewSiteCode('');
      setNewSiteAddress('');
      setNewSitePhone('');
      setTab('sede');
      setUFeedback(`Nueva residencia "${created.name}" creada y seleccionada.`);
    } finally {
      setCreatingSite(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!activeTenantId || !profile) return;
    setSeedingDemo(true);
    try {
      await seedSampleClinicalData(activeTenantId, profile);
      setUFeedback('Datos clínicos de muestra cargados en esta residencia.');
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sage-100 text-sage-800 text-xs font-bold mb-2">
            <ShieldCheck className="w-3.5 h-3.5" />
            Dirección Multi-Residencia
          </span>
          <h2 className="text-2xl font-extrabold text-ink tracking-tight">
            {activeTenant?.name || 'Panel de Dirección'}
          </h2>
          <p className="text-sm text-ink-muted">
            Código de sede: <strong>{activeTenant?.code}</strong> · Suscripción:{' '}
            <strong className="uppercase text-sage-700">
              {activeTenant?.subscriptionStatus || 'active'}
            </strong>
          </p>
        </div>

        {residents.length === 0 && (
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

      {uFeedback && (
        <div className="p-4 rounded-2xl bg-sage-50 border border-sage-200 text-xs font-bold text-sage-800">
          {uFeedback}
        </div>
      )}

      {/* KPIs Ejecutivos */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card-warm p-5">
          <p className="text-xs font-semibold text-ink-muted">Ocupación Residencial</p>
          <p className="text-2xl font-extrabold text-ink mt-1">
            {residents.length} / {activeTenant?.capacity || 32}
          </p>
          <p className="text-xs text-sage-700 font-bold mt-1">{occupancyPct}% capacidad</p>
        </div>

        <div className="card-warm p-5">
          <p className="text-xs font-semibold text-ink-muted">Usuarios de la Sede</p>
          <p className="text-2xl font-extrabold text-ink mt-1">{tenantUsers.length}</p>
          <p className="text-xs text-ink-muted mt-1">Personal y familiares</p>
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
          <p className="text-xs text-ink-muted mt-1">En historial actual</p>
        </div>
      </div>

      {/* Pestañas Administrativas */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`min-h-[44px] px-4 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition ${
            tab === 'users' ? 'bg-sage-600 text-white' : 'bg-white border border-cream-200 text-ink'
          }`}
        >
          <Users className="w-4 h-4" />
          Usuarios y Vínculos Familiares
        </button>
        <button
          type="button"
          onClick={() => setTab('sede')}
          className={`min-h-[44px] px-4 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition ${
            tab === 'sede' ? 'bg-sage-600 text-white' : 'bg-white border border-cream-200 text-ink'
          }`}
        >
          <Settings className="w-4 h-4" />
          Configuración de Sede
        </button>
        <button
          type="button"
          onClick={() => setTab('multisite')}
          className={`min-h-[44px] px-4 rounded-2xl text-xs font-extrabold flex items-center gap-2 transition ${
            tab === 'multisite'
              ? 'bg-sage-600 text-white'
              : 'bg-white border border-cream-200 text-ink'
          }`}
        >
          <Building2 className="w-4 h-4" />
          Agregar Otra Casa de Asilo
        </button>
      </div>

      {/* TAB: GESTIÓN DE USUARIOS Y VÍNCULO ESTRICTO DE FAMILIARES */}
      {tab === 'users' && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-extrabold text-ink">
                Cuentas con Acceso a esta Residencia
              </h3>
              <p className="text-xs text-ink-muted">
                Asigna enfermeras (`staff`) o vincula familiares (`family`) únicamente a sus adultos mayores.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowUserForm(!showUserForm)}
              className="btn-primary !min-h-[42px] !py-2 !px-4 text-xs"
            >
              <UserPlus className="w-4 h-4" />
              Dar de Alta Usuario
            </button>
          </div>

          {showUserForm && (
            <form
              onSubmit={handleProvisionUser}
              className="card-warm p-6 space-y-4 border-2 border-sage-200"
            >
              <h4 className="text-sm font-extrabold text-ink">
                Crear Cuenta en Firebase Auth y Vincular a {activeTenant?.name}
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label-warm">Nombre completo</label>
                  <input
                    type="text"
                    required
                    value={uName}
                    onChange={(e) => setUName(e.target.value)}
                    placeholder="Ej. Sofía Ríos Morales"
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Correo electrónico</label>
                  <input
                    type="email"
                    required
                    value={uEmail}
                    onChange={(e) => setUEmail(e.target.value)}
                    placeholder="familiar@correo.com"
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Contraseña inicial</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={uPassword}
                    onChange={(e) => setUPassword(e.target.value)}
                    placeholder="Mín. 6 caracteres"
                    className="input-warm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label-warm">Rol en la residencia</label>
                  <select
                    value={uRole}
                    onChange={(e) => setURole(e.target.value as UserRole)}
                    className="input-warm font-bold"
                  >
                    <option value="family">Familiar (acceso restringido)</option>
                    <option value="staff">Enfermería / Cuidador (staff)</option>
                    <option value="admin">Dirección / Admin</option>
                  </select>
                </div>
                <div>
                  <label className="label-warm">Teléfono</label>
                  <input
                    type="tel"
                    value={uPhone}
                    onChange={(e) => setUPhone(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Cargo / Parentesco</label>
                  <input
                    type="text"
                    value={uJobTitle}
                    onChange={(e) => setUJobTitle(e.target.value)}
                    placeholder={uRole === 'family' ? 'Hija / Responsable' : 'Enfermera Turno Matutino'}
                    className="input-warm"
                  />
                </div>
              </div>

              {uRole === 'family' && (
                <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200">
                  <label className="label-warm">
                    Adultos mayores vinculados (`linkedResidentIds`) — Solo verá estos expedientes:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                    {residents.map((res) => {
                      const checked = uLinkedResidents.includes(res.id);
                      return (
                        <label
                          key={res.id}
                          className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2.5 cursor-pointer transition ${
                            checked
                              ? 'bg-sage-50 border-sage-600 text-sage-900'
                              : 'bg-white border-cream-200 text-ink'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleLinkedResident(res.id)}
                            className="w-4 h-4 accent-sage-600"
                          />
                          <span>
                            Hab. {res.roomNumber} · {res.fullName}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowUserForm(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={creatingUser} className="btn-primary">
                  <Check className="w-4 h-4" />
                  {creatingUser ? 'Aprovisionando...' : 'Crear Cuenta y Permisos'}
                </button>
              </div>
            </form>
          )}

          <div className="card-warm divide-y divide-cream-100">
            {tenantUsers.map((u) => (
              <div
                key={u.uid}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-extrabold text-ink">{u.fullName}</p>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sage-100 text-sage-800">
                      {ROLE_LABELS[u.role]}
                    </span>
                    {!u.active && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-terracotta-50 text-terracotta-700">
                        Suspendido
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink-muted mt-0.5">
                    {u.email} {u.jobTitle ? `· ${u.jobTitle}` : ''}
                  </p>
                  {u.role === 'family' && (
                    <p className="text-xs text-sage-700 font-semibold mt-1">
                      Residentes vinculados:{' '}
                      {u.linkedResidentIds.length === 0
                        ? 'Ninguno asignado'
                        : u.linkedResidentIds
                            .map((id) => residents.find((r) => r.id === id)?.fullName || id)
                            .join(', ')}
                    </p>
                  )}
                </div>

                {u.uid !== profile?.uid && activeTenantId && (
                  <button
                    type="button"
                    onClick={() =>
                      updateUserAccess({
                        targetUser: u,
                        tenantId: activeTenantId,
                        role: u.role,
                        linkedResidentIds: u.linkedResidentIds,
                        active: !u.active,
                      })
                    }
                    className="btn-secondary !min-h-[38px] !px-3.5 !py-1.5 text-xs shrink-0"
                  >
                    {u.active ? 'Suspender acceso' : 'Reactivar acceso'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB: CONFIGURACIÓN DE SEDE */}
      {tab === 'sede' && (
        <form onSubmit={handleSaveSede} className="card-warm p-6 space-y-4 max-w-2xl">
          <h3 className="text-base font-extrabold text-ink">Datos Generales de la Residencia</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="label-warm">Nombre oficial</label>
              <input
                type="text"
                required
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
                value={sedePhone}
                onChange={(e) => setSedePhone(e.target.value)}
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Horario de visitas familiares</label>
              <input
                type="text"
                value={visitingHours}
                onChange={(e) => setVisitingHours(e.target.value)}
                className="input-warm"
              />
            </div>
          </div>

          <button type="submit" disabled={savingSede} className="btn-primary">
            {savingSede ? 'Guardando...' : 'Guardar Cambios de Sede'}
          </button>
        </form>
      )}

      {/* TAB: ALTA DE NUEVA CASA DE ASILO (MULTI-TENANT) */}
      {tab === 'multisite' && (
        <form onSubmit={handleCreateNewTenant} className="card-warm p-6 space-y-4 max-w-2xl">
          <h3 className="text-base font-extrabold text-ink">
            Dar de Alta una Nueva Residencia Aislada
          </h3>
          <p className="text-xs text-ink-muted leading-relaxed">
            Cada residencia opera con su propio `tenantId` aislado en Firestore. Podrás alternar entre tus residencias desde el selector superior sin cerrar sesión.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="label-warm">Nombre de la nueva residencia</label>
              <input
                type="text"
                required
                value={newSiteName}
                onChange={(e) => setNewSiteName(e.target.value)}
                placeholder="Ej. Residencia Monte Líbano"
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Código corto</label>
              <input
                type="text"
                required
                maxLength={10}
                value={newSiteCode}
                onChange={(e) => setNewSiteCode(e.target.value.toUpperCase())}
                placeholder="LIBANO"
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
            {creatingSite ? 'Creando sede...' : 'Crear Nueva Casa de Asilo'}
          </button>
        </form>
      )}
    </div>
  );
}
