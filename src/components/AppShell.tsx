import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Building2,
  Calendar,
  ClipboardList,
  CreditCard,
  HeartHandshake,
  LogOut,
  Pill,
  ShieldCheck,
  Users,
  WifiOff,
  X,
  ArrowLeftRight,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ROLE_LABELS, getInitials } from '../utils/format';

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    profile,
    tenants,
    activeTenant,
    activeTenantId,
    selectTenant,
    residents,
    selectedResident,
    unreadNotificationsCount,
    foregroundPush,
    dismissForegroundPush,
    isOnline,
    signOut,
  } = useApp();
  const navigate = useNavigate();

  if (!profile) return <>{children}</>;

  const navItems: NavItem[] =
    profile.role === 'family'
      ? [
          {
            to: '/family',
            label: 'Seguimiento Familiar',
            shortLabel: 'Familiar',
            icon: HeartHandshake,
          },
          {
            to: '/stats',
            label: 'Estadísticas Clínicas',
            shortLabel: 'Signos',
            icon: Activity,
          },
          {
            to: '/schedule',
            label: 'Citas y Visitas',
            shortLabel: 'Agenda',
            icon: Calendar,
          },
          {
            to: '/payments',
            label: 'Pagos y Comprobantes',
            shortLabel: 'Pagos',
            icon: CreditCard,
          },
          {
            to: '/notifications',
            label: 'Avisos',
            shortLabel: 'Avisos',
            icon: Bell,
            badge: unreadNotificationsCount,
          },
        ]
      : profile.role === 'admin'
      ? [
          {
            to: '/admin',
            label: 'Panel de Dirección',
            shortLabel: 'Sede',
            icon: ShieldCheck,
          },
          {
            to: '/residents',
            label: 'Directorio Clínico',
            shortLabel: 'Residentes',
            icon: Users,
          },
          {
            to: '/stats',
            label: 'Estadísticas Comparativas',
            shortLabel: 'Gráficas',
            icon: Activity,
          },
          {
            to: '/medications',
            label: 'Medicamentos y Resurtido',
            shortLabel: 'Botiquín',
            icon: Pill,
          },
          {
            to: '/handoff',
            label: 'Entrega de Turno',
            shortLabel: 'Turno',
            icon: ClipboardList,
          },
          {
            to: '/schedule',
            label: 'Agenda y Visitas',
            shortLabel: 'Agenda',
            icon: Calendar,
          },
          {
            to: '/payments',
            label: 'Módulo de Pagos',
            shortLabel: 'Pagos',
            icon: CreditCard,
          },
          {
            to: '/notifications',
            label: 'Centro de Avisos',
            shortLabel: 'Avisos',
            icon: Bell,
            badge: unreadNotificationsCount,
          },
        ]
      : [
          {
            to: '/residents',
            label: 'Directorio de Residentes',
            shortLabel: 'Residentes',
            icon: Users,
          },
          {
            to: '/stats',
            label: 'Estadísticas Clínicas',
            shortLabel: 'Signos',
            icon: Activity,
          },
          {
            to: '/medications',
            label: 'Control de Medicamentos',
            shortLabel: 'Botiquín',
            icon: Pill,
          },
          {
            to: '/handoff',
            label: 'Entrega de Turno',
            shortLabel: 'Turno',
            icon: ClipboardList,
          },
          {
            to: '/schedule',
            label: 'Agenda y Citas',
            shortLabel: 'Agenda',
            icon: Calendar,
          },
          {
            to: '/notifications',
            label: 'Notificaciones',
            shortLabel: 'Avisos',
            icon: Bell,
            badge: unreadNotificationsCount,
          },
        ];

  const mobileBottomItems =
    profile.role === 'admin'
      ? [navItems[0], navItems[1], navItems[3], navItems[6], navItems[7]]
      : navItems.slice(0, 5);

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-cream flex flex-col lg:flex-row">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:flex-col lg:w-72 bg-white border-r border-cream-200 shrink-0 sticky top-0 h-screen">
        <div className="p-6 border-b border-cream-100">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-sage-600 text-white flex items-center justify-center shadow-warm">
              <HeartHandshake className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="text-lg font-extrabold text-ink tracking-tight leading-none">
                AsiloCare
              </p>
              <p className="text-xs text-ink-muted mt-1 truncate">
                {activeTenant?.name || 'Cargando sede...'}
              </p>
            </div>
          </div>

          {tenants.length > 1 && (
            <div className="mt-4">
              <label className="text-[11px] font-bold uppercase tracking-wider text-ink-soft block mb-1">
                Residencia Activa
              </label>
              <select
                value={activeTenantId || ''}
                onChange={(e) => selectTenant(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-sm font-semibold text-ink focus:outline-none focus:border-sage-600"
              >
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          {profile.role === 'family' && residents.length > 1 && selectedResident && (
            <button
              type="button"
              onClick={() => navigate('/select-resident')}
              className="mt-3 w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-sage-50 text-sage-800 text-xs font-semibold hover:bg-sage-100 transition"
            >
              <span className="truncate">Familiar: {selectedResident.preferredName || selectedResident.fullName}</span>
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0 ml-2" />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center justify-between px-4 py-3 rounded-2xl text-sm font-semibold transition-all ${
                    isActive
                      ? 'bg-sage-600 text-white shadow-warm'
                      : 'text-ink-muted hover:bg-cream-100 hover:text-ink'
                  }`
                }
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-5 h-5" />
                  {item.label}
                </span>
                {item.badge && item.badge > 0 ? (
                  <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-terracotta-500 text-white">
                    {item.badge}
                  </span>
                ) : null}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-cream-100">
          <div className="flex items-center gap-3 px-2 py-2">
            <div className="w-10 h-10 rounded-2xl bg-sage-100 text-sage-800 font-bold flex items-center justify-center text-sm shrink-0">
              {getInitials(profile.fullName)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-ink truncate">{profile.fullName}</p>
              <p className="text-xs text-ink-muted truncate">{ROLE_LABELS[profile.role]}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Cerrar sesión"
              className="p-2.5 rounded-xl text-ink-muted hover:bg-terracotta-50 hover:text-terracotta-600 transition"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Contenedor Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar Móvil y Estado de Conexión */}
        <header className="sticky top-0 z-30 bg-cream/95 backdrop-blur-md border-b border-cream-200/80 pt-safe">
          {!isOnline && (
            <div className="bg-amber-100 text-amber-950 px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                Modo sin conexión activo · Puedes consultar fichas y registrar notas; se sincronizarán al reconectar.
              </span>
            </div>
          )}

          <div className="px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="lg:hidden w-10 h-10 rounded-2xl bg-sage-600 text-white flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {tenants.length > 1 ? (
                    <select
                      value={activeTenantId || ''}
                      onChange={(e) => selectTenant(e.target.value)}
                      aria-label="Cambiar de residencia"
                      className="bg-transparent font-bold text-ink text-sm sm:text-base focus:outline-none truncate max-w-[210px] sm:max-w-xs"
                    >
                      {tenants.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <h1 className="font-bold text-ink text-sm sm:text-base truncate">
                      {activeTenant?.name || 'AsiloCare'}
                    </h1>
                  )}
                  <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sage-100 text-sage-800">
                    {ROLE_LABELS[profile.role]}
                  </span>
                </div>
                <p className="text-xs text-ink-muted truncate">
                  {profile.role === 'family' && selectedResident
                    ? `Adulto mayor: ${selectedResident.fullName} · Hab. ${selectedResident.roomNumber}`
                    : activeTenant?.address || profile.email || profile.phone}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {profile.role === 'family' && residents.length > 1 && (
                <button
                  type="button"
                  onClick={() => navigate('/select-resident')}
                  className="px-3 py-2 rounded-xl bg-white border border-cream-200 text-xs font-bold text-sage-700 hover:bg-cream-100 transition"
                >
                  Cambiar familiar
                </button>
              )}

              <NavLink
                to="/notifications"
                aria-label="Centro de notificaciones"
                className="relative w-11 h-11 rounded-2xl bg-white border border-cream-200 flex items-center justify-center text-ink hover:bg-cream-100 transition"
              >
                <Bell className="w-5 h-5" />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-terracotta-500 text-white text-[11px] font-bold flex items-center justify-center">
                    {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                  </span>
                )}
              </NavLink>

              <button
                type="button"
                onClick={handleLogout}
                aria-label="Cerrar sesión"
                className="lg:hidden w-11 h-11 rounded-2xl bg-white border border-cream-200 flex items-center justify-center text-ink-muted hover:text-terracotta-600 transition"
              >
                <LogOut className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>

        {/* Banner Push en Primer Plano */}
        {foregroundPush && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 bg-sage-800 text-white rounded-2xl p-4 shadow-warm-lg flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Bell className="w-5 h-5 text-sage-200 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold">{foregroundPush.title}</p>
                <p className="text-xs text-sage-100 mt-0.5">{foregroundPush.body}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissForegroundPush}
              className="p-1 rounded-lg hover:bg-sage-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Contenido de la Vista */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 pb-28 lg:pb-10 max-w-6xl w-full mx-auto">
          {children}
        </main>

        {/* Barra de Navegación Inferior Mobile-First */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-cream-200 pb-safe">
          <div className="grid grid-cols-5 px-2 pt-1.5 pb-1">
            {mobileBottomItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `relative flex flex-col items-center justify-center py-2 px-1 rounded-2xl text-[11px] font-semibold transition ${
                      isActive ? 'text-sage-700 bg-sage-50' : 'text-ink-muted'
                    }`
                  }
                >
                  <Icon className="w-5 h-5 mb-0.5" />
                  <span className="truncate max-w-full">{item.shortLabel}</span>
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute top-1 right-3 w-4 h-4 rounded-full bg-terracotta-500 text-white text-[10px] font-bold flex items-center justify-center">
                      {item.badge > 9 ? '9' : item.badge}
                    </span>
                  ) : null}
                </NavLink>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
