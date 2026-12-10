import { getToken, onMessage, type MessagePayload } from 'firebase/messaging';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db, firebaseConfig, getMessagingIfSupported } from '../lib/firebase';
import type { FcmTokenRecord } from '../types';

async function hashTokenId(token: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(token);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .slice(0, 16)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return token.replace(/[^a-zA-Z0-9]/g, '').slice(-32);
}

function detectPlatform(): string {
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return 'ios-pwa';
  if (/Android/i.test(ua)) return 'android-pwa';
  if (/Win/i.test(ua)) return 'windows-web';
  if (/Mac/i.test(ua)) return 'macos-web';
  return 'web';
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestAndRegisterFcmToken(params: {
  uid: string;
  tenantId: string;
}): Promise<{ ok: boolean; token?: string; reason?: string }> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, reason: 'Este navegador no soporta notificaciones Web Push.' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, reason: 'Permiso de notificaciones denegado por el usuario.' };
  }

  const messaging = await getMessagingIfSupported();
  if (!messaging) {
    return {
      ok: false,
      reason: 'Firebase Cloud Messaging requiere contexto seguro HTTPS o localhost.',
    };
  }

  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
  if (!vapidKey) {
    return {
      ok: false,
      reason:
        'Configura VITE_FIREBASE_VAPID_KEY en tu archivo .env (Firebase Console > Cloud Messaging > Certificados Web Push).',
    };
  }

  try {
    const swParams = new URLSearchParams({
      apiKey: firebaseConfig.apiKey,
      authDomain: firebaseConfig.authDomain,
      projectId: firebaseConfig.projectId,
      storageBucket: firebaseConfig.storageBucket,
      messagingSenderId: firebaseConfig.messagingSenderId,
      appId: firebaseConfig.appId,
    });

    const swRegistration = await navigator.serviceWorker.register(
      `/firebase-messaging-sw.js?${swParams.toString()}`,
      { scope: '/firebase-cloud-messaging-push-scope' }
    );

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swRegistration,
    });

    if (!token) {
      return { ok: false, reason: 'No se pudo obtener el token FCM del navegador.' };
    }

    const tokenId = await hashTokenId(token);
    const record: FcmTokenRecord = {
      token,
      tenantId: params.tenantId,
      platform: detectPlatform(),
      userAgent: navigator.userAgent.slice(0, 180),
      updatedAt: Date.now(),
    };

    await setDoc(doc(db, 'users', params.uid, 'fcmTokens', tokenId), record, { merge: true });
    localStorage.setItem('asilocare_fcm_token_id', tokenId);

    return { ok: true, token };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error registrando FCM';
    return { ok: false, reason: message };
  }
}

export async function unregisterCurrentFcmToken(uid: string) {
  const tokenId = localStorage.getItem('asilocare_fcm_token_id');
  if (!tokenId) return;
  try {
    await deleteDoc(doc(db, 'users', uid, 'fcmTokens', tokenId));
    localStorage.removeItem('asilocare_fcm_token_id');
  } catch {
    // Ignore errors when signing out offline
  }
}

export async function listenForegroundPushMessages(
  onPayload: (payload: MessagePayload) => void
): Promise<() => void> {
  const messaging = await getMessagingIfSupported();
  if (!messaging) return () => {};
  return onMessage(messaging, (payload) => {
    onPayload(payload);
  });
}
