import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  HeartHandshake,
  Lock,
  Mail,
  Sparkles,
  UserPlus,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getKnownTenantsCache } from '../services/firestore';
import type { AppUser, Tenant } from '../types';

export function LoginPage() {
  const {
    firebaseUser,
    needsBootstrap,
    signIn,
    registerAndBootstrapFirstSede,
    selectTenant,
    getDefaultRouteForUser,
  } = useApp();
  const navigate = useNavigate();

  const knownTenants = getKnownTenantsCache();
  const [mode, setMode] = useState<'login' | 'bootstrap'>(needsBootstrap ? 'bootstrap' : 'login');

  // Login form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [preferredTenantId, setPreferredTenantId] = useState<string>(knownTenants[0]?.id || '');

  // Post-login multi-residence picker modal when user has >1 residence and chose 'auto'
  const [pendingTenantChoice, setPendingTenantChoice] = useState<{
    user: AppUser;
    tenants: Tenant[];
  } | null>(null);

  // Bootstrap first residence state
  const [fullName, setFullName] = useState('');
  const [residenceName, setResidenceName] = useState('Casa de Descanso Los Olivos');
  const [residenceCode, setResidenceCode] = useState('OLIVOS');
  const [address, setAddress] = useState('Av. de la Paz 240, Col. Jardines');
  const [phone, setPhone] = useState('+52 55 4123 8890');
  const [seedSampleData, setSeedSampleData] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await signIn(email, password, preferredTenantId || undefined);
      if (res.needsBootstrap || !res.profile) {
        setMode('bootstrap');
        setError(
          'Tu cuenta de Firebase Auth está activa pero aún no tiene una residencia vinculada. Configura tu primera sede abajo.'
        );
        return;
      }

      // Si el usuario pertenece a varias residencias y no preseleccionó una específica, mostrar selector
      if (res.tenants.length > 1 && !preferredTenantId) {
        setPendingTenantChoice({ user: res.profile, tenants: res.tenants });
        return;
      }

      navigate(getDefaultRouteForUser(res.profile), { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No fue posible iniciar sesión.';
      if (msg.includes('invalid-credential') || msg.includes('wrong-password') || msg.includes('user-not-found')) {
        setError('Correo o contraseña incorrectos. Verifica tus datos o da de alta tu primera sede.');
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await registerAndBootstrapFirstSede({
        email: firebaseUser?.email || email,
        password: firebaseUser ? undefined : password,
        fullName,
        residenceName,
        residenceCode,
        address,
        phone,
        seedSampleData,
      });
      navigate(getDefaultRouteForUser(result.user), { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al inicializar la residencia.';
      if (msg.includes('email-already-in-use')) {
        setError('Ese correo ya está registrado. Cambia a la pestaña "Iniciar Sesión".');
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (pendingTenantChoice) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center p-4">
        <div className="card-warm max-w-md w-full p-7 sm:p-8">
          <div className="w-14 h-14 rounded-2xl bg-sage-100 text-sage-700 flex items-center justify-center mb-5">
            <Building2 className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-extrabold text-ink">Selecciona tu Residencia</h1>
          <p className="text-sm text-ink-muted mt-1.5">
            Hola <strong>{pendingTenantChoice.user.fullName}</strong>, tu cuenta tiene acceso a{' '}
            {pendingTenantChoice.tenants.length} casas de asilo. ¿A cuál deseas ingresar ahora?
          </p>

          <div className="mt-6 space-y-3">
            {pendingTenantChoice.tenants.map((tenant) => (
              <button
                key={tenant.id}
                type="button"
                onClick={() => {
                  selectTenant(tenant.id);
                  navigate(getDefaultRouteForUser(pendingTenantChoice.user), { replace: true });
                }}
                className="w-full text-left p-4 rounded-2xl border border-cream-200 bg-cream-50 hover:bg-sage-50 hover:border-sage-300 transition flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-bold text-ink">{tenant.name}</p>
                  <p className="text-xs text-ink-muted mt-0.5">{tenant.address}</p>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-white text-xs font-bold text-sage-700 border border-cream-200">
                  {tenant.code}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cream flex flex-col justify-center py-10 px-4 sm:px-6">
      <div className="max-w-md w-full mx-auto">
        {/* Cabecera de marca cálida */}
        <div className="text-center mb-7">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-3xl bg-sage-600 text-white shadow-warm-lg mb-4">
            <HeartHandshake className="w-9 h-9" />
          </div>
          <h1 className="text-3xl font-extrabold text-ink tracking-tight">AsiloCare</h1>
          <p className="text-sm text-ink-muted mt-1.5 max-w-xs mx-auto leading-relaxed">
            Cuidado clínico cálido, conectado y transparente para casas de descanso y familias.
          </p>
        </div>

        {/* Selector de pestaña */}
        <div className="bg-cream-100 p-1.5 rounded-2xl grid grid-cols-2 gap-1.5 mb-6 border border-cream-200">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`min-h-[44px] rounded-xl text-sm font-bold transition ${
              mode === 'login' ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Iniciar Sesión
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('bootstrap');
              setError(null);
            }}
            className={`min-h-[44px] rounded-xl text-sm font-bold transition ${
              mode === 'bootstrap' ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Nueva Residencia
          </button>
        </div>

        <div className="card-warm p-6 sm:p-8">
          {error && (
            <div className="mb-5 p-4 rounded-2xl bg-terracotta-50 border border-terracotta-100 text-terracotta-700 text-sm flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label className="label-warm" htmlFor="residence-select">
                  Casa de Asilo / Residencia
                </label>
                <div className="relative">
                  <select
                    id="residence-select"
                    value={preferredTenantId}
                    onChange={(e) => setPreferredTenantId(e.target.value)}
                    className="input-warm font-medium"
                  >
                    <option value="">Detectar automáticamente según mi cuenta</option>
                    {knownTenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.code})
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-xs text-ink-soft mt-1">
                  Si perteneces a más de una sede podrás elegirla o cambiarla en cualquier momento.
                </p>
              </div>

              <div>
                <label className="label-warm" htmlFor="login-email">
                  Correo electrónico
                </label>
                <div className="relative">
                  <Mail className="w-5 h-5 text-ink-soft absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nombre@residencia.com"
                    className="input-warm pl-12"
                  />
                </div>
              </div>

              <div>
                <label className="label-warm" htmlFor="login-password">
                  Contraseña
                </label>
                <div className="relative">
                  <Lock className="w-5 h-5 text-ink-soft absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="input-warm pl-12"
                  />
                </div>
              </div>

              <button type="submit" disabled={submitting} className="btn-primary w-full mt-2">
                {submitting ? 'Verificando acceso...' : 'Entrar a mi Residencia'}
                <ArrowRight className="w-5 h-5" />
              </button>

              <div className="pt-4 border-t border-cream-100 text-xs text-ink-muted leading-relaxed">
                <p className="font-semibold text-ink mb-1">Redirección inteligente por rol:</p>
                <ul className="space-y-1">
                  <li>• <strong>Dirección:</strong> Panel de sede, usuarios, pagos y reportes.</li>
                  <li>• <strong>Enfermería:</strong> Signos vitales, medicamentos, notas y entrega de turno.</li>
                  <li>• <strong>Familiar:</strong> Selector y seguimiento exclusivo de su adulto mayor.</li>
                </ul>
              </div>
            </form>
          ) : (
            <form onSubmit={handleBootstrapSubmit} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-sage-50 border border-sage-100 text-xs text-sage-800 flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-sage-600 shrink-0 mt-0.5" />
                <span>
                  Crea una residencia aislada (multi-tenant) y tu cuenta de <strong>Dirección (Admin)</strong>. Desde adentro podrás dar de alta enfermeras y familiares.
                </span>
              </div>

              <div>
                <label className="label-warm">Tu nombre completo (Dirección)</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ej. Dra. Patricia Gómez"
                  className="input-warm"
                />
              </div>

              {!firebaseUser && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label-warm">Correo de acceso</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="direccion@asilo.mx"
                      className="input-warm"
                    />
                  </div>
                  <div>
                    <label className="label-warm">Contraseña</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mín. 6 caracteres"
                      className="input-warm"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="label-warm">Nombre de la Casa de Asilo</label>
                  <input
                    type="text"
                    required
                    value={residenceName}
                    onChange={(e) => setResidenceName(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Código corto</label>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={residenceCode}
                    onChange={(e) => setResidenceCode(e.target.value.toUpperCase())}
                    className="input-warm uppercase font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="label-warm">Dirección de la sede</label>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="input-warm"
                />
              </div>

              <div>
                <label className="label-warm">Teléfono de recepción / urgencias</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="input-warm"
                />
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-cream-50 border border-cream-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={seedSampleData}
                  onChange={(e) => setSeedSampleData(e.target.checked)}
                  className="mt-1 w-5 h-5 accent-sage-600 rounded"
                />
                <span className="text-xs text-ink leading-relaxed">
                  <strong>Incluir residentes y datos clínicos de demostración</strong> (3 adultos mayores, 6 meses de signos vitales para gráficas, medicamentos, notas, citas y pagos).
                </span>
              </label>

              <button type="submit" disabled={submitting} className="btn-primary w-full">
                <UserPlus className="w-5 h-5" />
                {submitting ? 'Creando residencia en Firestore...' : 'Crear Residencia e Ingresar'}
              </button>

              <div className="flex items-center justify-center gap-1.5 text-xs text-ink-soft pt-1">
                <CheckCircle2 className="w-4 h-4 text-sage-600" />
                <span>Aislamiento garantizado por tenantId en Cloud Firestore</span>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
