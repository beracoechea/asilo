import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RecaptchaVerifier, type ConfirmationResult } from 'firebase/auth';
import {
  AlertCircle,
  ArrowRight,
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
import { normalizePhoneE164 } from '../services/firestore';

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
    signOut,
    getDefaultRouteForUser,
  } = useApp();
  const navigate = useNavigate();

  const [authTab, setAuthTab] = useState<'google' | 'phone'>('google');

  // Teléfono Móvil (SMS OTP)
  const [countryCode, setCountryCode] = useState('+52');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);

  // Registro inicial si la organización aún no tiene ninguna residencia dada de alta
  const [showCreateSedeForm, setShowCreateSedeForm] = useState(false);
  const [fullName, setFullName] = useState('');
  const [residenceName, setResidenceName] = useState('Residencia Principal');
  const [residenceCode, setResidenceCode] = useState('PRINCIPAL');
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
    navigate(getDefaultRouteForUser(res.profile), { replace: true });
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await signInWithGoogle();
      handlePostAuthResult(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No fue posible iniciar sesión con Google.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Cerraste la ventana de Google antes de completar el acceso.');
      } else if (msg.includes('unauthorized-domain')) {
        setError('Dominio no autorizado en Firebase Auth.');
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
      const res = await verifyPhoneOtp(confirmationResult, otpCode);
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

  // Pantalla cuando un correo o celular autenticado no tiene permisos asignados aún
  if (firebaseUser && needsBootstrap) {
    const identityLabel = firebaseUser.email || firebaseUser.phoneNumber || 'Cuenta verificada';
    return (
      <div className="min-h-screen bg-cream flex flex-col justify-center py-10 px-4 sm:px-6">
        <div className="max-w-md w-full mx-auto space-y-5">
          <div className="text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-3xl bg-sage-600 text-white shadow-warm-lg mb-4">
              <HeartHandshake className="w-9 h-9" />
            </div>
            <h1 className="text-2xl font-extrabold text-ink">Acceso en Espera de Asignación</h1>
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
                  <p className="font-extrabold text-ink mb-1.5">
                    Tu correo o celular aún no tiene permisos registrados
                  </p>
                  <p className="text-xs text-ink-muted">
                    • Si eres <strong>familiar</strong>, solicita en recepción que agreguen{' '}
                    <strong>{identityLabel}</strong> en el expediente de tu adulto mayor.
                  </p>
                  <p className="text-xs text-ink-muted mt-1.5">
                    • Si eres <strong>enfermero(a) o colaborador</strong>, solicita en Dirección que habiliten tus permisos de acceso.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => signOut()}
                  className="btn-primary w-full"
                >
                  <LogOut className="w-4 h-4" />
                  Intentar con otra cuenta o número
                </button>

                <button
                  type="button"
                  onClick={() => setShowCreateSedeForm(true)}
                  className="w-full text-xs font-bold text-ink-muted hover:text-sage-700 py-1"
                >
                  Inicializar residencia por primera vez (Dirección)
                </button>
              </div>
            ) : (
              <form onSubmit={handleBootstrapSubmit} className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-sage-50 border border-sage-100 text-xs text-sage-800 flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-sage-600 shrink-0 mt-0.5" />
                  <span>
                    Configura la residencia inicial con tu cuenta <strong>{identityLabel}</strong>.
                  </span>
                </div>

                <div>
                  <label className="label-warm">Tu nombre completo</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="input-warm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="label-warm">Nombre de la Residencia</label>
                    <input
                      type="text"
                      required
                      value={residenceName}
                      onChange={(e) => setResidenceName(e.target.value)}
                      className="input-warm"
                    />
                  </div>
                  <div>
                    <label className="label-warm">Clave</label>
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
                  <label className="label-warm">Dirección</label>
                  <input
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="input-warm"
                  />
                </div>

                <div>
                  <label className="label-warm">Teléfono</label>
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
                  <span className="text-xs text-ink">
                    <strong>Cargar datos clínicos de muestra</strong> para pruebas inmediatas.
                  </span>
                </label>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateSedeForm(false)}
                    className="btn-secondary"
                  >
                    Atrás
                  </button>
                  <button type="submit" disabled={submitting} className="btn-primary flex-1">
                    {submitting ? 'Inicializando...' : 'Crear e Ingresar'}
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
        <div className="text-center mb-7">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-3xl bg-sage-600 text-white shadow-warm-lg mb-4">
            <HeartHandshake className="w-9 h-9" />
          </div>
          <h1 className="text-3xl font-extrabold text-ink tracking-tight">AsiloCare</h1>
          <p className="text-sm text-ink-muted mt-1.5 max-w-xs mx-auto leading-relaxed">
            Plataforma clínica, administrativa y familiar de nuestra casa de descanso.
          </p>
        </div>

        <div className="card-warm p-6 sm:p-8 space-y-5">
          {/* Pestañas de acceso: Google vs Teléfono Móvil */}
          <div className="bg-cream-100 p-1.5 rounded-2xl grid grid-cols-2 gap-1.5 border border-cream-200">
            <button
              type="button"
              onClick={() => {
                setAuthTab('google');
                setError(null);
              }}
              className={`min-h-[46px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition ${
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
              className={`min-h-[46px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition ${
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
            <div className="space-y-4 py-1">
              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignIn}
                className="w-full min-h-[56px] px-5 py-3.5 rounded-2xl bg-white border-2 border-cream-200 hover:border-sage-400 hover:bg-cream-50 active:scale-[0.99] transition-all flex items-center justify-center gap-3 font-extrabold text-ink shadow-warm disabled:opacity-50"
              >
                <GoogleLogoIcon />
                <span>{submitting ? 'Conectando con Google...' : 'Continuar con Google'}</span>
              </button>

              <p className="text-xs text-center text-ink-muted leading-relaxed">
                La aplicación mostrará automáticamente tus módulos clínicos, administrativos o el apartado de tu familiar según los permisos de tu cuenta.
              </p>
            </div>
          ) : !confirmationResult ? (
            <form onSubmit={handleSendSms} className="space-y-4">
              <div>
                <label className="label-warm" htmlFor="phone-input">
                  Número de celular registrado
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
                {submitting ? 'Enviando código SMS...' : 'Recibir Código por SMS'}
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

          <div id="recaptcha-container" ref={recaptchaContainerRef} />

          <div className="pt-4 border-t border-cream-100 flex items-center justify-center gap-2 text-xs text-ink-muted">
            <ShieldCheck className="w-4 h-4 text-sage-600 shrink-0" />
            <span>Vistas y permisos dinámicos según tu perfil autorizado</span>
          </div>
        </div>
      </div>
    </div>
  );
}
