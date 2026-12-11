import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Edit3,
  Eye,
  Mail,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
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
  SUPER_ADMIN_EMAIL,
  createUserInviteInTenant,
  deleteUserInvite,
  getEffectivePermissions,
  normalizePhoneE164,
  subscribeOrganizationInvites,
  subscribeOrganizationUsers,
  updateUserAccessAndPermissions,
} from '../services/firestore';
import {
  APP_MODULES_META,
  buildRoleDefaultPermissions,
  type AppModuleKey,
  type AppUser,
  type ModulePermissionsMap,
  type UserInvite,
  type UserRole,
} from '../types';
import { ROLE_LABELS } from '../utils/format';

type UserSortKey = 'name' | 'role' | 'identity' | 'views' | 'edits' | 'status';

export function UsersManagementPage() {
  const { profile, tenants, activeTenant, residents, canEdit } = useApp();
  const canManageUsers = canEdit('users');

  const [displayMode, setDisplayMode] = useViewDisplayMode('users_management', 'table');
  const accessibleTenantIds = useMemo(() => tenants.map((t) => t.id), [tenants]);

  const [users, setUsers] = useState<AppUser[]>([]);
  const [invites, setInvites] = useState<UserInvite[]>([]);
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [tenantFilter, setTenantFilter] = useState<string>('all');
  const [feedback, setFeedback] = useState<string | null>(null);

  const [sortKey, setSortKey] = useState<UserSortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const handleSort = (key: UserSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  // Modal de Alta o Edición de Usuario y Matriz de Permisos
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);

  const [inviteMethod, setInviteMethod] = useState<'google' | 'phone'>('google');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('+52');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [jobTitle, setJobTitle] = useState('');
  const [selectedTenantIds, setSelectedTenantIds] = useState<string[]>([]);
  const [matrix, setMatrix] = useState<ModulePermissionsMap>(() =>
    buildRoleDefaultPermissions('staff')
  );
  const [userActive, setUserActive] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accessibleTenantIds.length) return;
    const u1 = subscribeOrganizationUsers(accessibleTenantIds, setUsers);
    const u2 = subscribeOrganizationInvites(accessibleTenantIds, setInvites);
    return () => {
      u1();
      u2();
    };
  }, [accessibleTenantIds]);

  const openCreateModal = () => {
    setEditingUser(null);
    setInviteMethod('google');
    setFullName('');
    setEmail('');
    setPhone('');
    setRole('staff');
    setJobTitle('Enfermería');
    const defaultTids =
      tenants.length === 1
        ? [tenants[0].id]
        : activeTenant
        ? [activeTenant.id]
        : accessibleTenantIds.slice(0, 1);
    setSelectedTenantIds(defaultTids);
    setMatrix(buildRoleDefaultPermissions('staff'));
    setUserActive(true);
    setShowModal(true);
  };

  const openEditUserModal = (u: AppUser) => {
    setEditingUser(u);
    setFullName(u.fullName);
    setEmail(u.email || '');
    setPhone(u.phone || '');
    setRole(u.role);
    setJobTitle(u.jobTitle || '');
    setSelectedTenantIds(
      u.tenantIds?.length ? u.tenantIds : accessibleTenantIds.slice(0, 1)
    );
    setMatrix(getEffectivePermissions(u));
    setUserActive(u.active !== false);
    setShowModal(true);
  };

  const handleRolePresetChange = (nextRole: UserRole) => {
    setRole(nextRole);
    setMatrix(buildRoleDefaultPermissions(nextRole));
  };

  const toggleTenantAccess = (tid: string) => {
    setSelectedTenantIds((prev) =>
      prev.includes(tid) ? prev.filter((x) => x !== tid) : [...prev, tid]
    );
  };

  const toggleModulePermission = (mod: AppModuleKey, field: 'view' | 'edit') => {
    setMatrix((prev) => {
      const current = prev[mod] || { view: false, edit: false };
      if (field === 'view') {
        const nextView = !current.view;
        return {
          ...prev,
          [mod]: {
            view: nextView,
            edit: nextView ? current.edit : false,
          },
        };
      }
      const nextEdit = !current.edit;
      return {
        ...prev,
        [mod]: {
          view: nextEdit ? true : current.view,
          edit: nextEdit,
        },
      };
    });
  };

  const applyQuickMatrix = (preset: 'all_full' | 'all_readonly' | 'nursing_default') => {
    if (preset === 'all_full') {
      setMatrix(buildRoleDefaultPermissions('admin'));
      return;
    }
    if (preset === 'nursing_default') {
      setMatrix(buildRoleDefaultPermissions('staff'));
      return;
    }
    const readOnly = buildRoleDefaultPermissions('admin');
    (Object.keys(readOnly) as AppModuleKey[]).forEach((k) => {
      readOnly[k] = { view: k !== 'admin' && k !== 'users', edit: false };
    });
    setMatrix(readOnly);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !canManageUsers) return;
    if (selectedTenantIds.length === 0) {
      setFeedback('Selecciona al menos una residencia con acceso.');
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      if (editingUser) {
        await updateUserAccessAndPermissions({
          targetUser: editingUser,
          role,
          tenantIds: selectedTenantIds,
          permissions: matrix,
          linkedResidentIds: editingUser.linkedResidentIds || [],
          active: userActive,
          jobTitle,
        });
        setFeedback(`Permisos y residencias actualizados para ${editingUser.fullName}.`);
      } else {
        const normalizedPhone =
          inviteMethod === 'phone' ? normalizePhoneE164(countryCode, phone) : phone.trim();
        const primaryTenant =
          tenants.find((t) => t.id === selectedTenantIds[0])?.name || 'Residencia';

        await createUserInviteInTenant({
          inviteMethod,
          email: inviteMethod === 'google' ? email : '',
          phone: normalizedPhone,
          fullName,
          role,
          tenantIds: selectedTenantIds,
          primaryTenantName: primaryTenant,
          permissions: matrix,
          jobTitle,
          authorUid: profile.uid,
        });
        setFeedback(`Usuario ${fullName} dado de alta con sus permisos personalizados.`);
      }
      setShowModal(false);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error al guardar permisos.');
    } finally {
      setSaving(false);
    }
  };

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (tenantFilter !== 'all' && !u.tenantIds?.includes(tenantFilter)) return false;
      return true;
    });
  }, [users, roleFilter, tenantFilter]);

  const sortedUsers = useMemo(() => {
    const factor = sortDir === 'asc' ? 1 : -1;
    return [...filteredUsers].sort((a, b) => {
      const effA = getEffectivePermissions(a);
      const effB = getEffectivePermissions(b);
      const viewsA = APP_MODULES_META.filter((m) => effA[m.key]?.view).length;
      const viewsB = APP_MODULES_META.filter((m) => effB[m.key]?.view).length;
      const editsA = APP_MODULES_META.filter((m) => effA[m.key]?.edit).length;
      const editsB = APP_MODULES_META.filter((m) => effB[m.key]?.edit).length;

      switch (sortKey) {
        case 'name':
          return factor * a.fullName.localeCompare(b.fullName);
        case 'role':
          return factor * a.role.localeCompare(b.role);
        case 'identity':
          return factor * (a.email || a.phone || '').localeCompare(b.email || b.phone || '');
        case 'views':
          return factor * (viewsA - viewsB);
        case 'edits':
          return factor * (editsA - editsB);
        case 'status':
          return factor * (Number(a.active) - Number(b.active));
      }
    });
  }, [filteredUsers, sortKey, sortDir]);

  const metricsData = useMemo(() => {
    const activeStaffCount = users.filter((u) => u.active && u.role === 'staff').length;
    const activeAdminCount = users.filter((u) => u.active && u.role === 'admin').length;
    const activeFamilyCount = users.filter((u) => u.active && u.role === 'family').length;

    // Serie: personal activo actual vs requerido proyectado según ocupación (meta OMS/geriátrica ~1 enfermero cada 6 residentes)
    const recommendedStaff = Math.max(2, Math.ceil(residents.length / 6));
    const series: TimePointSeries[] = [
      { label: 'Admins', value: activeAdminCount, projected: false },
      { label: 'Enfermería', value: activeStaffCount, projected: false },
      { label: 'Familiares', value: activeFamilyCount, projected: false },
      { label: 'Pre-autoriz.', value: invites.length, projected: true, hint: 'Por activar' },
      {
        label: 'Meta Enferm.',
        value: recommendedStaff,
        projected: true,
        hint: '1 c/6 res.',
      },
    ];

    const moduleCoverage = APP_MODULES_META.slice(0, 6).map((m) => {
      const editorsCount = users.filter(
        (u) => u.active && u.role !== 'family' && getEffectivePermissions(u)[m.key]?.edit
      ).length;
      return {
        label: m.label,
        value: editorsCount,
        helper: 'con Edición',
        tone: editorsCount === 0 ? ('terracotta' as const) : ('sage' as const),
      };
    });

    const findings: FindingInsight[] = [
      {
        title: `Relación operativa: ${residents.length} residente(s) / ${Math.max(
          1,
          activeStaffCount
        )} enfermero(s)`,
        detail:
          activeStaffCount < recommendedStaff
            ? `Se sugiere contar con al menos ${recommendedStaff} colaboradores operativos para cubrir los 3 turnos.`
            : 'Plantilla operativa de enfermería alineada al censo actual.',
        tone: activeStaffCount < recommendedStaff ? 'warning' : 'positive',
      },
      {
        title:
          invites.length > 0
            ? `${invites.length} acceso(s) pre-autorizados pendientes de primer inicio de sesión`
            : 'Sin invitaciones rezagadas',
        detail:
          invites.length > 0
            ? 'Al ingresar con su correo Google o celular SMS reclamarán automáticamente sus permisos configurados.'
            : 'Todos los usuarios dados de alta ya activaron su cuenta.',
        tone: invites.length > 0 ? 'projection' : 'positive',
      },
    ];

    return { series, moduleCoverage, findings };
  }, [users, invites, residents]);

  const handleExportExcel = () => {
    exportRowsToCsv(
      `usuarios_permisos_${new Date().toISOString().slice(0, 10)}`,
      [
        'Nombre Completo',
        'Rol',
        'Cargo',
        'Correo / Teléfono',
        'Residencias Asignadas',
        'Vistas con Ver',
        'Vistas con Editar',
        'Estado',
      ],
      sortedUsers.map((u) => {
        const eff = getEffectivePermissions(u);
        const viewCount = APP_MODULES_META.filter((m) => eff[m.key]?.view).length;
        const editCount = APP_MODULES_META.filter((m) => eff[m.key]?.edit).length;
        const assignedNames = (u.tenantIds || [])
          .map((tid) => tenants.find((t) => t.id === tid)?.name || tid)
          .join('; ');
        return [
          u.fullName,
          ROLE_LABELS[u.role],
          u.jobTitle || '',
          u.email || u.phone || '',
          assignedNames,
          viewCount,
          editCount,
          u.active ? 'Activo' : 'Suspendido',
        ];
      })
    );
  };

  return (
    <div className="space-y-6">
      <PageHeaderWithViewToggle
        mode={displayMode}
        onModeChange={setDisplayMode}
        actions={
          canManageUsers ? (
            <button type="button" onClick={openCreateModal} className="btn-primary shrink-0">
              <UserPlus className="w-5 h-5" />
              Dar de Alta Usuario
            </button>
          ) : undefined
        }
      />

      {feedback && (
        <div className="p-4 rounded-2xl bg-sage-50 border border-sage-200 text-xs font-bold text-sage-800">
          {feedback}
        </div>
      )}

      {/* Filtros por Rol y por Residencia */}
      <div className="card-warm p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
          {(
            [
              { key: 'all', label: 'Todos' },
              { key: 'staff', label: 'Enfermería / Operativos' },
              { key: 'admin', label: 'Administrativos' },
              { key: 'family', label: 'Familiares (Pacientes)' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setRoleFilter(item.key)}
              className={`min-h-[40px] px-4 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                roleFilter === item.key
                  ? 'bg-sage-600 text-white'
                  : 'bg-cream-50 text-ink-muted hover:bg-cream-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tenants.length > 1 && (
          <select
            value={tenantFilter}
            onChange={(e) => setTenantFilter(e.target.value)}
            className="input-warm sm:w-64 !min-h-[42px] !py-2 text-xs font-bold"
          >
            <option value="all">Todas las residencias ({tenants.length})</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.code})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Invitaciones Pre-autorizadas Pendientes */}
      {invites.length > 0 && displayMode !== 'metrics' && (
        <div className="card-warm p-5 space-y-3 border-amber-200 bg-amber-50/30">
          <p className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
            Accesos Autorizados en Espera de Primer Ingreso ({invites.length})
          </p>
          <div className="divide-y divide-cream-200">
            {invites.map((inv) => (
              <div
                key={inv.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-extrabold text-ink">{inv.fullName}</p>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sage-100 text-sage-800">
                      {ROLE_LABELS[inv.role]}
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted mt-0.5">
                    {inv.inviteMethod === 'google'
                      ? `Google: ${inv.email}`
                      : `Celular SMS: ${inv.phone}`}
                    {inv.jobTitle ? ` · ${inv.jobTitle}` : ''}
                  </p>
                </div>

                {canManageUsers && (
                  <button
                    type="button"
                    onClick={() => deleteUserInvite(inv.id)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-terracotta-600 hover:text-terracotta-700"
                  >
                    <Trash2 className="w-4 h-4" />
                    Revocar
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODO 1: TARJETAS */}
      {displayMode === 'cards' && (
        <div className="space-y-3">
          {filteredUsers.map((u) => {
            const eff = getEffectivePermissions(u);
            const isMaster = u.email?.toLowerCase() === SUPER_ADMIN_EMAIL;
            const viewCount = APP_MODULES_META.filter((m) => eff[m.key]?.view).length;
            const editCount = APP_MODULES_META.filter((m) => eff[m.key]?.edit).length;
            const assignedNames = (u.tenantIds || [])
              .map((tid) => tenants.find((t) => t.id === tid)?.name || tid)
              .join(', ');

            return (
              <div
                key={u.uid}
                className="card-warm p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-extrabold text-ink">{u.fullName}</h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sage-100 text-sage-800">
                      {ROLE_LABELS[u.role]}
                    </span>
                    {isMaster && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900">
                        <ShieldCheck className="w-3 h-3" /> Super Admin
                      </span>
                    )}
                    {!u.active && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-terracotta-50 text-terracotta-700">
                        Inactivo
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-ink-muted">
                    {u.email || u.phone || 'Usuario verificado'}
                    {u.email && u.phone ? ` · ${u.phone}` : ''}
                    {u.jobTitle ? ` · ${u.jobTitle}` : ''}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                    <span className="inline-flex items-center gap-1 text-ink font-semibold">
                      <Building2 className="w-3.5 h-3.5 text-sage-600" />
                      Residencias: {assignedNames || 'Principal'}
                    </span>
                    {u.role !== 'family' && (
                      <span className="text-ink-muted">
                        • <strong>{viewCount}</strong> vistas habilitadas (
                        <strong>{editCount}</strong> con edición)
                      </span>
                    )}
                  </div>
                </div>

                {canManageUsers && !isMaster && (
                  <button
                    type="button"
                    onClick={() => openEditUserModal(u)}
                    className="btn-primary !min-h-[42px] !py-2 !px-4 text-xs shrink-0 self-start lg:self-center"
                  >
                    <Edit3 className="w-4 h-4" />
                    Editar permisos
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MODO 2: LISTA TIPO EXCEL */}
      {displayMode === 'table' && (
        <ExcelTableCard
          title="Matriz General de Usuarios, Residencias y Permisos"
          subtitle="Vista compacta tipo Excel con conteo de módulos de lectura y edición."
          rowCount={sortedUsers.length}
          onExportCsv={handleExportExcel}
        >
          <thead>
            <tr>
              <SortableHeader
                label="Nombre"
                sortKey="name"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Rol / Cargo"
                sortKey="role"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Identificador"
                sortKey="identity"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <th className="px-3 py-2.5 bg-cream-100/90 border-b border-r border-cream-200 font-extrabold text-[11px] uppercase tracking-wider text-ink">
                Residencias
              </th>
              <SortableHeader
                label="Ver"
                sortKey="views"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
                align="center"
              />
              <SortableHeader
                label="Editar"
                sortKey="edits"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
                align="center"
              />
              <SortableHeader
                label="Estatus"
                sortKey="status"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              {canManageUsers && (
                <th className="px-3 py-2.5 bg-cream-100/90 border-b border-cream-200 font-extrabold text-[11px] uppercase tracking-wider text-ink text-right">
                  Acción
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200/80">
            {sortedUsers.map((u, idx) => {
              const eff = getEffectivePermissions(u);
              const isMaster = u.email?.toLowerCase() === SUPER_ADMIN_EMAIL;
              const viewCount = APP_MODULES_META.filter((m) => eff[m.key]?.view).length;
              const editCount = APP_MODULES_META.filter((m) => eff[m.key]?.edit).length;
              const assignedNames = (u.tenantIds || [])
                .map((tid) => tenants.find((t) => t.id === tid)?.code || tid)
                .join(', ');

              return (
                <tr
                  key={u.uid}
                  className={idx % 2 === 1 ? 'bg-cream-50/40' : 'bg-white'}
                >
                  <td className="px-3 py-2.5 border-r border-cream-100 font-extrabold text-ink whitespace-nowrap">
                    {u.fullName}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 whitespace-nowrap">
                    <span className="font-bold text-sage-800">{ROLE_LABELS[u.role]}</span>
                    {u.jobTitle && (
                      <span className="block text-[10px] text-ink-muted">
                        {u.jobTitle}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-ink-muted whitespace-nowrap">
                    {u.email || u.phone}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 font-semibold text-ink whitespace-nowrap">
                    {assignedNames || 'PRINCIPAL'}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-center font-bold text-ink">
                    {viewCount}/11
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-center font-bold text-sage-800">
                    {u.role === 'family' ? '0' : `${editCount}/11`}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold ${
                        u.active
                          ? 'bg-sage-100 text-sage-800'
                          : 'bg-terracotta-50 text-terracotta-700'
                      }`}
                    >
                      {u.active ? 'Activo' : 'Suspendido'}
                    </span>
                  </td>
                  {canManageUsers && (
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      {!isMaster ? (
                        <button
                          type="button"
                          onClick={() => openEditUserModal(u)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sage-600 text-white text-[11px] font-extrabold hover:bg-sage-700 transition"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Editar permisos
                        </button>
                      ) : (
                        <span className="text-[10px] font-bold text-amber-800">
                          Super Admin
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </ExcelTableCard>
      )}

      {/* MODO 3: MÉTRICOS Y PROYECCIÓN DE PLANTILLA */}
      {displayMode === 'metrics' && (
        <div className="space-y-5">
          <TimelineProjectionChart
            title="Estructura de Usuarios Activos vs Meta Operativa"
            subtitle="Comparativa entre cuentas activas, invitaciones por reclamar y dotación recomendada de enfermería."
            points={metricsData.series}
            unit="usuarios"
          />
          <DistributionBarsCard
            title="Cobertura de Responsables con Permiso de Edición"
            subtitle="Cantidad de colaboradores autorizados para registrar cambios en cada módulo crítico."
            items={metricsData.moduleCoverage}
            unit="usuarios"
          />
          <FindingsPanel
            title="Hallazgos de Gobernanza y Plantilla"
            findings={metricsData.findings}
          />
        </div>
      )}

      {/* Modal de Creación / Edición con Matriz Ver y Editar por Ventana */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-3xl rounded-t-3xl sm:rounded-3xl max-h-[92vh] overflow-y-auto p-6 sm:p-7 shadow-warm-lg">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-xl font-extrabold text-ink">
                  {editingUser
                    ? `Permisos de ${editingUser.fullName}`
                    : 'Alta de Usuario y Matriz de Permisos'}
                </h3>
                <p className="text-xs text-ink-muted">
                  Controla de forma independiente qué residencias y qué ventanas puede ver o editar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-2 rounded-xl hover:bg-cream-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-5">
              {!editingUser && (
                <div className="bg-cream-100 p-1 rounded-xl inline-grid grid-cols-2 gap-1 border border-cream-200">
                  <button
                    type="button"
                    onClick={() => setInviteMethod('google')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                      inviteMethod === 'google'
                        ? 'bg-white text-ink shadow-xs'
                        : 'text-ink-muted'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5 text-sage-700" />
                    Acceso por Cuenta Google
                  </button>
                  <button
                    type="button"
                    onClick={() => setInviteMethod('phone')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                      inviteMethod === 'phone'
                        ? 'bg-white text-ink shadow-xs'
                        : 'text-ink-muted'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5 text-sage-700" />
                    Acceso por Celular SMS
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-warm">Nombre completo</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingUser)}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. Enf. Laura Domínguez"
                    className="input-warm"
                  />
                </div>

                {!editingUser ? (
                  inviteMethod === 'google' ? (
                    <div>
                      <label className="label-warm">Correo de Google</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="enfermera@gmail.com"
                        className="input-warm"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="label-warm">Teléfono celular (SMS)</label>
                      <div className="flex gap-2">
                        <select
                          value={countryCode}
                          onChange={(e) => setCountryCode(e.target.value)}
                          className="input-warm !w-28 px-3 font-bold shrink-0"
                        >
                          <option value="+52">🇲🇽 +52</option>
                          <option value="+1">🇺🇸 +1</option>
                          <option value="+34">🇪🇸 +34</option>
                          <option value="+57">🇨🇴 +57</option>
                        </select>
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="55 1234 5678"
                          className="input-warm flex-1"
                        />
                      </div>
                    </div>
                  )
                ) : (
                  <div>
                    <label className="label-warm">Identidad autenticada</label>
                    <input
                      type="text"
                      disabled
                      value={editingUser.email || editingUser.phone || ''}
                      className="input-warm opacity-75"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-warm">Perfil base</label>
                  <select
                    value={role}
                    onChange={(e) => handleRolePresetChange(e.target.value as UserRole)}
                    className="input-warm font-bold"
                  >
                    <option value="staff">Enfermero(a) / Personal Operativo</option>
                    <option value="admin">Administrativo / Dirección</option>
                    <option value="family">Familiar (Apartado del Paciente)</option>
                  </select>
                </div>
                <div>
                  <label className="label-warm">Puesto / Turno</label>
                  <input
                    type="text"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="Ej. Jefa de Enfermería Matutino"
                    className="input-warm"
                  />
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-extrabold uppercase tracking-wider text-ink block">
                    Residencias Asignadas ({selectedTenantIds.length})
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedTenantIds(tenants.map((t) => t.id))}
                      className="px-2.5 py-1 rounded-lg bg-white border border-cream-200 text-[11px] font-bold text-sage-800 hover:bg-sage-50"
                    >
                      Seleccionar todas
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedTenantIds(tenants[0]?.id ? [tenants[0].id] : [])
                      }
                      className="px-2.5 py-1 rounded-lg bg-white border border-cream-200 text-[11px] font-bold text-ink-muted hover:bg-cream-100"
                    >
                      Solo una
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-ink-muted">
                  Puedes marcar varias residencias a la vez. Quien tenga más de una podrá
                  activarlas juntas en el selector del header (checkboxes). Los permisos
                  Ver/Editar por módulo se editan abajo.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {tenants.map((t) => {
                    const checked = selectedTenantIds.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2.5 cursor-pointer transition ${
                          checked
                            ? 'bg-sage-50 border-sage-600 text-sage-900'
                            : 'bg-white border-cream-200 text-ink'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTenantAccess(t.id)}
                          className="w-4 h-4 accent-sage-600"
                        />
                        <span>
                          {t.name} ({t.code})
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {role !== 'family' ? (
                <div className="border border-cream-200 rounded-2xl overflow-hidden">
                  <div className="bg-cream-100 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-ink">
                      Permisos por Ventana / Módulo
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyQuickMatrix('nursing_default')}
                        className="px-2.5 py-1 rounded-lg bg-white text-[11px] font-bold text-ink hover:bg-sage-50"
                      >
                        Preset Enfermería
                      </button>
                      <button
                        type="button"
                        onClick={() => applyQuickMatrix('all_readonly')}
                        className="px-2.5 py-1 rounded-lg bg-white text-[11px] font-bold text-ink hover:bg-sage-50"
                      >
                        Solo Ver
                      </button>
                      <button
                        type="button"
                        onClick={() => applyQuickMatrix('all_full')}
                        className="px-2.5 py-1 rounded-lg bg-white text-[11px] font-bold text-sage-800 hover:bg-sage-50"
                      >
                        Todo Ver + Editar
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-cream-100">
                    {APP_MODULES_META.map((mod) => {
                      const perm = matrix[mod.key] || { view: false, edit: false };
                      return (
                        <div
                          key={mod.key}
                          className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-cream-50/60"
                        >
                          <div>
                            <p className="text-sm font-bold text-ink">{mod.label}</p>
                            <p className="text-xs text-ink-muted">{mod.description}</p>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <label
                              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                                perm.view
                                  ? 'bg-sage-50 border-sage-500 text-sage-800'
                                  : 'bg-white border-cream-200 text-ink-muted'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={perm.view}
                                onChange={() => toggleModulePermission(mod.key, 'view')}
                                className="w-4 h-4 accent-sage-600"
                              />
                              <Eye className="w-3.5 h-3.5" />
                              Ver
                            </label>

                            <label
                              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                                perm.edit
                                  ? 'bg-sage-600 border-sage-600 text-white'
                                  : 'bg-white border-cream-200 text-ink-muted'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={perm.edit}
                                onChange={() => toggleModulePermission(mod.key, 'edit')}
                                className="w-4 h-4 accent-sage-700"
                              />
                              <Edit3 className="w-3.5 h-3.5" />
                              Editar
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-sage-50 border border-sage-200 text-xs text-sage-800 leading-relaxed">
                  Los familiares tienen acceso de <strong>solo lectura</strong> al Apartado del Paciente. Recuerda que también puedes registrar sus correos y teléfonos directamente al dar de alta o editar al Adulto Mayor.
                </div>
              )}

              {editingUser && (
                <label className="flex items-center gap-2.5 text-xs font-bold text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={userActive}
                    onChange={(e) => setUserActive(e.target.checked)}
                    className="w-4 h-4 accent-sage-600"
                  />
                  Cuenta activa (desmarca para suspender temporalmente el acceso)
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={saving} className="btn-primary">
                  <Check className="w-4 h-4" />
                  {saving ? 'Guardando...' : 'Guardar Accesos y Permisos'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
