import { initializeApp } from 'firebase-admin/app';
import { getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';

initializeApp();

const db = getFirestore();

type UserRole = 'admin' | 'staff' | 'family';
type NotificationAudience = 'linked_family' | 'staff_and_admin' | 'specific_users';

interface UserDoc {
  email: string;
  fullName: string;
  role: UserRole;
  tenantIds: string[];
  linkedResidentIds?: string[];
  active?: boolean;
}

interface NotificationDoc {
  tenantId: string;
  residentId?: string | null;
  residentName?: string | null;
  targetAudience: NotificationAudience;
  targetUserIds?: string[];
  type: 'vitals_alert' | 'medication' | 'daily_note' | 'billing' | 'shift';
  severity?: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
  createdBy?: string;
}

interface FcmTokenEntry {
  token: string;
  ref: DocumentReference;
}

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

/**
 * Cloud Function v2: Escucha creaciones en tenants/{tenantId}/notifications/{notificationId}
 * Verifica aislamiento por tenantId y vínculo familiar (linkedResidentIds) antes de despachar Push FCM.
 */
export const dispatchTenantPushNotification = onDocumentCreated(
  'tenants/{tenantId}/notifications/{notificationId}',
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const { tenantId, notificationId } = event.params;
    const data = snapshot.data() as NotificationDoc;

    if (!data || data.tenantId !== tenantId) {
      logger.warn('Notificación ignorada por discrepancia de tenantId', {
        paramTenant: tenantId,
        docTenant: data?.tenantId,
      });
      return;
    }

    // 1. Consultar usuarios que pertenezcan a la misma residencia (tenantId)
    const usersSnap = await db
      .collection('users')
      .where('tenantIds', 'array-contains', tenantId)
      .get();

    if (usersSnap.empty) {
      logger.info('No hay usuarios registrados para el tenant', { tenantId });
      return;
    }

    const recipientUids: string[] = [];
    const specificSet = new Set(data.targetUserIds || []);
    const residentId = data.residentId || null;

    usersSnap.forEach((userDoc) => {
      const u = userDoc.data() as UserDoc;
      if (u.active === false) return;

      const linkedIds = Array.isArray(u.linkedResidentIds) ? u.linkedResidentIds : [];

      if (data.targetAudience === 'staff_and_admin') {
        if (u.role === 'admin' || u.role === 'staff') {
          recipientUids.push(userDoc.id);
        }
        return;
      }

      if (data.targetAudience === 'linked_family') {
        if (u.role === 'family' && residentId && linkedIds.includes(residentId)) {
          recipientUids.push(userDoc.id);
        }
        return;
      }

      if (data.targetAudience === 'specific_users' && specificSet.has(userDoc.id)) {
        // Si el destinatario es family, validar estrictamente acceso al residentId
        if (u.role === 'family') {
          if (residentId && linkedIds.includes(residentId)) {
            recipientUids.push(userDoc.id);
          }
        } else {
          recipientUids.push(userDoc.id);
        }
      }
    });

    if (recipientUids.length === 0) {
      logger.info('Ningún destinatario elegible tras aplicar reglas de rol/residente', {
        tenantId,
        notificationId,
        audience: data.targetAudience,
      });
      return;
    }

    // 2. Recolectar tokens FCM activos de cada destinatario
    const tokenEntries: FcmTokenEntry[] = [];
    const seenTokens = new Set<string>();

    await Promise.all(
      recipientUids.map(async (uid) => {
        const tokensSnap = await db.collection('users').doc(uid).collection('fcmTokens').get();
        tokensSnap.forEach((tDoc) => {
          const tData = tDoc.data() as { token?: string; tenantId?: string };
          if (!tData.token) return;
          // Enviar si el token fue registrado en el mismo tenant o es global del usuario autenticado
          if (tData.tenantId && tData.tenantId !== tenantId) return;
          if (seenTokens.has(tData.token)) return;
          seenTokens.add(tData.token);
          tokenEntries.push({ token: tData.token, ref: tDoc.ref });
        });
      })
    );

    if (tokenEntries.length === 0) {
      logger.info('Los usuarios destinatarios no tienen tokens FCM registrados', {
        recipientCount: recipientUids.length,
      });
      return;
    }

    // 3. Despachar en bloques de hasta 500 tokens con sendEachForMulticast
    const targetUrl =
      data.type === 'billing'
        ? '/payments'
        : data.targetAudience === 'linked_family'
        ? '/family'
        : '/notifications';

    const messaging = getMessaging();
    const staleRefs: DocumentReference[] = [];
    const CHUNK_SIZE = 500;

    for (let i = 0; i < tokenEntries.length; i += CHUNK_SIZE) {
      const chunk = tokenEntries.slice(i, i + CHUNK_SIZE);
      const response = await messaging.sendEachForMulticast({
        tokens: chunk.map((c) => c.token),
        notification: {
          title: data.title,
          body: data.body,
        },
        data: {
          notificationId,
          tenantId,
          residentId: residentId || '',
          type: data.type,
          url: targetUrl,
          title: data.title,
          body: data.body,
        },
        webpush: {
          notification: {
            icon: '/icons/icon-192.png',
            badge: '/icons/icon-192.png',
          },
          fcmOptions: {
            link: targetUrl,
          },
        },
      });

      response.responses.forEach((sendRes, idx) => {
        if (!sendRes.success && sendRes.error?.code) {
          if (INVALID_TOKEN_CODES.has(sendRes.error.code)) {
            staleRefs.push(chunk[idx].ref);
          } else {
            logger.warn('Fallo al enviar push individual', {
              code: sendRes.error.code,
              message: sendRes.error.message,
            });
          }
        }
      });
    }

    // 4. Limpiar tokens FCM inválidos o dados de baja
    if (staleRefs.length > 0) {
      await Promise.all(staleRefs.map((ref) => ref.delete().catch(() => null)));
      logger.info('Tokens FCM inválidos eliminados', { removedCount: staleRefs.length });
    }

    logger.info('Despacho Push FCM completado', {
      tenantId,
      notificationId,
      sentToTokens: tokenEntries.length,
    });
  }
);
