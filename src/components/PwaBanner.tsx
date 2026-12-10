import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Download, RefreshCw, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_INSTALL_KEY = 'asilocare_pwa_install_dismissed_at';

export function PwaBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError() {
      // Ignore SW registration errors in local dev
    },
  });

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    const raw = localStorage.getItem(DISMISS_INSTALL_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < 7 * 24 * 60 * 60 * 1000;
  });

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (isStandalone) return;

    const ua = window.navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua) && !('MSStream' in window);
    if (isIos) {
      setShowIosHint(true);
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const dismissBanner = () => {
    setDismissed(true);
    localStorage.setItem(DISMISS_INSTALL_KEY, String(Date.now()));
  };

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  if (needRefresh) {
    return (
      <div className="fixed bottom-20 lg:bottom-6 right-4 left-4 lg:left-auto lg:w-96 z-50 bg-sage-800 text-white rounded-2xl p-4 shadow-warm-lg border border-sage-700 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-sage-700 flex items-center justify-center shrink-0">
            <RefreshCw className="w-5 h-5 text-cream-100" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold">Nueva versión disponible</p>
            <p className="text-xs text-sage-200 truncate">
              Actualiza para aplicar las últimas mejoras.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => updateServiceWorker(true)}
            className="px-3.5 py-2 rounded-xl bg-cream text-sage-900 text-xs font-bold hover:bg-white transition"
          >
            Actualizar
          </button>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            aria-label="Cerrar aviso"
            className="p-2 rounded-xl text-sage-200 hover:bg-sage-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  if (dismissed || (!deferredPrompt && !showIosHint)) {
    return null;
  }

  return (
    <div className="fixed bottom-20 lg:bottom-6 right-4 left-4 lg:left-auto lg:w-[410px] z-40 bg-white rounded-3xl p-4 shadow-warm-lg border border-cream-200">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-sage-100 text-sage-700 flex items-center justify-center shrink-0 mt-0.5">
            {deferredPrompt ? <Download className="w-5 h-5" /> : <Share className="w-5 h-5" />}
          </div>
          <div>
            <p className="text-sm font-bold text-ink">Instalar AsiloCare en tu inicio</p>
            {deferredPrompt ? (
              <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                Accede directo desde tu celular con soporte sin conexión para rondas y avisos.
              </p>
            ) : (
              <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                En iPhone/iPad toca el botón <strong>Compartir</strong> del navegador y elige{' '}
                <strong>“Agregar a pantalla de inicio”</strong>.
              </p>
            )}
            {deferredPrompt && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="mt-2.5 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sage-600 text-white text-xs font-semibold hover:bg-sage-700 transition"
              >
                <Download className="w-3.5 h-3.5" />
                Agregar a pantalla de inicio
              </button>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={dismissBanner}
          aria-label="Ocultar sugerencia de instalación"
          className="p-1.5 rounded-xl text-ink-soft hover:bg-cream-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
