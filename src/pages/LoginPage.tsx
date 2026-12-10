import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RecaptchaVerifier, type ConfirmationResult } from 'firebase/auth';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  HeartHandshake,
  LogOut,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { useApp, type SessionHydrationResult } from '../context/AppContext';
import { getKnownTenantsCache, normalizePhoneE164 } from '../services/firestore';
import type { AppUser, Tenant } from '../types';

function GoogleLogoIcon() {
  return (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v2.98h3.86c2.26-2.09 3.56-5.17 3.56-8.8z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-2.98c-1.08.72-2.45 1.16-4.07 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.07C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.31c-.24-.72-.38-1.49-.38-2.31s.14-1.59.38-2.31V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.07z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.07c.95-2.85 3.6-4.94 6.72-4.94z"
      />
    </svg>
  );
}

export function LoginPage() {
  const {
    firebaseUser,
    needsBootstrap,
    signInWithGoogle,
    sendPhoneOtp,
    verifyPhoneOtp,
    registerAndBootstrapFirstSede,
    selectTenant,
    signOut,
    getDefaultRouteForUser,
  } = useApp();
  const navigate = useNavigate();

  const knownTenants = getKnownTenantsCache();
  const [preferredTenantId, setPreferredTenantId] = useState<string>(knownTenants[0]?.id || '');

  // Pestaña de método de autenticación: 'google' o 'phone'
  const [authTab, setAuthTab] = useState<'google' | 'phone'>('google');

  // Estado autenticación por Teléfono Móvil (SMS OTP)
  const [countryCode, setCountryCode] = useState('+52');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);

  // Selector post-login cuando el usuario pertenece a varias residencias
  const [pendingTenantChoice, setPendingTenantChoice] = useState<{
    user: AppUser;
    tenants: Tenant[];
  } | null>(null);

  // Estado de registro inicial de residencia (cuando un usuario autenticado aún no tiene sede ni invitación)
  const [showCreateSedeForm, setShowCreateSedeForm] = useState(false);
  const [fullName, setFullName] = useState('');
  const [residenceName, setResidenceName] = useState('Casa de Descanso Los Olivos');
  const [residenceCode, setResidenceCode] = useState('OLIVOS');
  const [address, setAddress] = useState('Av. de la Paz 240, Col. Jardines');
  const [phone, setPhone] = useState('+52 55 4123 8890');
  const [seedSampleData, setSeedSampleData] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (firebaseUser) {
      setFullName((prev) => prev || firebaseUser.displayName || '');
      if (firebaseUser.phoneNumber) {
        setPhone((prev) => (prev === '+52 55 4123 8890' ? firebaseUser.phoneNumber! : prev));
      }
    }
  }, [firebaseUser]);

  useEffect(() => {
    return () => {
      if (recaptchaRef.current) {
        try {
          recaptchaRef.current.clear();
        } catch {
          // Ignore cleanup errors
        }
        recaptchaRef.current = null;
      }
    };
  }, []);

  const clearRecaptcha = () => {
    if (recaptchaRef.current) {
      try {
        recaptchaRef.current.clear();
      } catch {
        // Ignore
      }
      recaptchaRef.current = null;
    }
    if (recaptchaContainerRef.current) {
      recaptchaContainerRef.current.innerHTML = '';
    }
  };

  const getOrCreateRecaptcha = (): RecaptchaVerifier => {
    if (!recaptchaRef.current) {
      recaptchaRef.current = new RecaptchaVerifier(auth, 'recaptcha-container', {
        size: 'invisible',
      });
    }
    return recaptchaRef.current;
  };

  const handlePostAuthResult = (res: SessionHydrationResult) => {
    if (res.needsBootstrap || !res.profile) {
      return;
    }
    if (res.tenants.length > 1 && !preferredTenantId) {
      setPendingTenantChoice({ user: res.profile, tenants: res.tenants });
      return;
    }
    navigate(getDefaultRouteForUser(res.profile), { replace: true });
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await signInWithGoogle(preferredTenantId || undefined);
      handlePostAuthResult(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No fue posible iniciar sesión con Google.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Cerraste la ventana de Google antes de completar el acceso.');
      } else if (msg.includes('unauthorized-domain')) {
        setError('Dominio no autorizado en Firebase Auth. Verifica Dominios Autorizados en Firebase Console.');
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendSms = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const formattedPhone = normalizePhoneE164(countryCode, phoneInput);
    if (formattedPhone.length < 11) {
      setError('Ingresa un número celular válido de al menos 10 dígitos.');
      return;
    }

    setSubmitting(true);
    try {
      const verifier = getOrCreateRecaptcha();
      const result = await sendPhoneOtp(formattedPhone, verifier);
      setConfirmationResult(result);
    } catch (err) {
      clearRecaptcha();
      const msg = err instanceof Error ? err.message : 'Error al enviar el código SMS.';
      if (msg.includes('invalid-phone-number')) {
        setError('Formato de teléfono inválido. Verifica la lada y los 10 dígitos.');
      } else if (msg.includes('too-many-requests')) {
        setError('Demasiados intentos desde este dispositivo. Intenta de nuevo en unos minutos.');
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmationResult) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await verifyPhoneOtp(
        confirmationResult,
        otpCode,
        preferredTenantId || undefined
      );
      handlePostAuthResult(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Código incorrecto.';
      if (msg.includes('invalid-verification-code')) {
        setError('El código SMS ingresado es incorrecto. Revísalo e intenta nuevamente.');
      } else if (msg.includes('code-expired')) {
        setError('El código expiró. Solicita un nuevo SMS.');
        setConfirmationResult(null);
        clearRecaptcha();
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
        fullName,
        residenceName,
        residenceCode,
        address,
        phone,
        seedSampleData,
      });
      navigate(getDefaultRouteForUser(result.user), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear la residencia.');
    } finally {
      setSubmitting(false);
    }
  };

  // Modal de elección cuando el usuario pertenece a 2 o más casas de asilo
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

  // Vista cuando el usuario ya se autenticó con Google o Teléfono pero aún no tiene invitación ni sede
  if (firebaseUser && needsBootstrap) {
    const identityLabel = firebaseUser.email || firebaseUser.phoneNumber || 'Cuenta verificada';
    return (
      <div className="min-h-screen bg-cream flex flex-col justify-center py-10 px-4 sm:px-6">
        <div className="max-w-md w-full mx-auto space-y-5">
          <div className="text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-3xl bg-sage-600 text-white shadow-warm-lg mb-4">
              <HeartHandshake className="w-9 h-9" />
            </div>
            <h1 className="text-2xl font-extrabold text-ink">Cuenta Verificada</h1>
            <p className="text-sm text-ink-muted mt-1">{identityLabel}</p>
          </div>

          <div className="card-warm p-6 sm:p-8 space-y-5">
            {error && (
              <div className="p-4 rounded-2xl bg-terracotta-50 border border-terracotta-100 text-terracotta-700 text-sm flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {!showCreateSedeForm ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200 text-sm text-ink leading-relaxed">
                  <p className="font-extrabold text-ink mb-1">
                    Aún no tienes una residencia asignada
                  </p>
                  <p className="text-xs text-ink-muted">
                    • Si eres <strong>familiar o personal de enfermería</strong>, solicita en administración que vinculen tu correo o teléfono (<strong>{identityLabel}</strong>) a la residencia.
                  </p>
                  <p className="text-xs text-ink-muted mt-2">
                    • Si eres <strong>director(a) o administrador(a)</strong>, puedes dar de alta tu primera casa de asilo ahora mismo.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowCreateSedeForm(true)}
                  className="btn-primary w-full"
                >
                  <Sparkles className="w-5 h-5" />
                  Soy Dirección: Crear Nueva Residencia
                </button>

                <button
                  type="button"
                  onClick={() => signOut()}
                  className="btn-secondary w-full text-xs"
                >
                  <LogOut className="w-4 h-4" />
                  Cambiar de cuenta o teléfono
                </button>
              </div>
            ) : (
              <form onSubmit={handleBootstrapSubmit} className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-sage-50 border border-sage-100 text-xs text-sage-800 flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-sage-600 shrink-0 mt-0.5" />
                  <span>
                    Configura tu casa de asilo aislada (`tenantId`). Quedarás registrado como{' '}
                    <strong>Dirección (Admin)</strong> con <strong>{identityLabel}</strong>.
                  </span>
                </div>

                <div>
                  <label className="label-warm">Tu nombre completo</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. Dra. Patricia Gómez"
                    className="input-warm"
                  />
                </div>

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
                    <label className="label-warm">Código</label>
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
                  <label className="label-warm">Dirección física de la sede</label>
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
                    <strong>Cargar residentes y datos clínicos de demostración</strong> (3 adultos mayores, 6 meses de signos vitales, medicamentos, notas, citas y pagos).
                  </span>
                </label>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowCreateSedeForm(false)}
                    className="btn-secondary"
                  >
                    Atrás
                  </button>
                  <button type="submit" disabled={submitting} className="btn-primary flex-1">
                    {submitting ? 'Creando residencia...' : 'Crear Sede e Ingresar'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cream flex flex-col justify-center py-10 px-4 sm:px-6">
      <div className="max-w-md w-full mx-auto">
        {/* Cabecera cálida Stitch */}
        <div className="text-center mb-7">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-3xl bg-sage-600 text-white shadow-warm-lg mb-4">
            <HeartHandshake className="w-9 h-9" />
          </div>
          <h1 className="text-3xl font-extrabold text-ink tracking-tight">AsiloCare</h1>
          <p className="text-sm text-ink-muted mt-1.5 max-w-xs mx-auto leading-relaxed">
            Cuidado clínico cálido, conectado y transparente para casas de descanso y familias.
          </p>
        </div>

        <div className="card-warm p-6 sm:p-8 space-y-5">
          {/* Selector de Residencia */}
          <div>
            <label className="label-warm" htmlFor="residence-select">
              Casa de Asilo / Residencia
            </label>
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

          {/* Pestañas de proveedor: Google vs Teléfono Móvil */}
          <div className="bg-cream-100 p-1.5 rounded-2xl grid grid-cols-2 gap-1.5 border border-cream-200">
            <button
              type="button"
              onClick={() => {
                setAuthTab('google');
                setError(null);
              }}
              className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition ${
                authTab === 'google'
                  ? 'bg-white text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <GoogleLogoIcon />
              Cuenta Google
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('phone');
                setError(null);
              }}
              className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition ${
                authTab === 'phone'
                  ? 'bg-white text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Smartphone className="w-4 h-4 text-sage-700" />
              Teléfono Móvil
            </button>
          </div>

          {error && (
            <div className="p-4 rounded-2xl bg-terracotta-50 border border-terracotta-100 text-terracotta-700 text-sm flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {authTab === 'google' ? (
            <div className="space-y-4">
              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignIn}
                className="w-full min-h-[54px] px-5 py-3.5 rounded-2xl bg-white border-2 border-cream-200 hover:border-sage-400 hover:bg-cream-50 active:scale-[0.99] transition-all flex items-center justify-center gap-3 font-extrabold text-ink shadow-warm disabled:opacity-50"
              >
                <GoogleLogoIcon />
                <span>{submitting ? 'Conectando con Google...' : 'Continuar con Google'}</span>
              </button>

              <p className="text-xs text-center text-ink-muted leading-relaxed">
                Accede con un toque usando el correo de Google autorizado por tu residencia o crea una sede nueva si eres Dirección.
              </p>
            </div>
          ) : !confirmationResult ? (
            <form onSubmit={handleSendSms} className="space-y-4">
              <div>
                <label className="label-warm" htmlFor="phone-input">
                  Número de celular (recibirás un código SMS)
                </label>
                <div className="flex gap-2">
                  <select
                    aria-label="Lada internacional"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="input-warm !w-28 font-bold px-3 shrink-0"
                  >
                    <option value="+52">🇲🇽 +52</option>
                    <option value="+1">🇺🇸 +1</option>
                    <option value="+34">🇪🇸 +34</option>
                    <option value="+57">🇨🇴 +57</option>
                    <option value="+54">🇦🇷 +54</option>
                    <option value="+56">🇨🇱 +56</option>
                  </select>
                  <div className="relative flex-1">
                    <Phone className="w-4 h-4 text-ink-soft absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="phone-input"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      required
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="55 1234 5678"
                      className="input-warm pl-10 font-semibold tracking-wide"
                    />
                  </div>
                </div>
              </div>

              <button type="submit" disabled={submitting} className="btn-primary w-full">
                {submitting ? 'Enviando código SMS...' : 'Enviar Código por SMS'}
                <ArrowRight className="w-5 h-5" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-sage-50 border border-sage-200 text-xs text-sage-800">
                Enviamos un código de 6 dígitos por SMS al{' '}
                <strong>{normalizePhoneE164(countryCode, phoneInput)}</strong>.
              </div>

              <div>
                <label className="label-warm" htmlFor="otp-input">
                  Código de verificación (6 dígitos)
                </label>
                <input
                  id="otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="input-warm text-center text-2xl font-extrabold tracking-[0.4em]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || otpCode.length < 6}
                className="btn-primary w-full"
              >
                <CheckCircle2 className="w-5 h-5" />
                {submitting ? 'Verificando código...' : 'Verificar e Ingresar'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setConfirmationResult(null);
                  setOtpCode('');
                  clearRecaptcha();
                }}
                className="w-full text-xs font-bold text-ink-muted hover:text-ink py-1"
              >
                Cambiar número telefónico o reenviar
              </button>
            </form>
          )}

          {/* Contenedor invisible para Firebase reCAPTCHA de Phone Auth */}
          <div id="recaptcha-container" ref={recaptchaContainerRef} />

          <div className="pt-4 border-t border-cream-100 text-xs text-ink-muted space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-ink">
              <ShieldCheck className="w-4 h-4 text-sage-600" />
              <span>Acceso sin contraseñas y aislado por rol:</span>
            </div>
            <p>• <strong>Dirección:</strong> Gestión de sede, usuarios, pagos y reportes.</p>
            <p>• <strong>Enfermería:</strong> Signos vitales, kardex, notas y entrega de turno.</p>
            <p>• <strong>Familiar:</strong> Seguimiento exclusivo de su adulto mayor vinculado.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
