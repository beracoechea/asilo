import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCheck,
  CreditCard,
  FileText,
  Pill,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { createNotification, markNotificationAsRead } from '../services/firestore';
import { getNotificationPermissionState } from '../services/notifications';
import type {
  NotificationAudience,
  NotificationSeverity,
  NotificationType,
} from '../types';
import { formatDateTime } from '../utils/format';

export function NotificationsPage() {
  const {
    activeTenantId,
    profile,
    residents,
    notifications,
    enablePushNotifications,
    canEdit,
  } = useApp();

  const canSend = profile?.role !== 'family' && canEdit('notifications');
  const [filter, setFilter] = useState<'all' | 'unread' | NotificationType>('all');
  const [showCompose, setShowCompose] = useState(false);

  // Compose state
  const [audience, setAudience] = useState<NotificationAudience>('linked_family');
  const [residentId, setResidentId] = useState<string>(residents[0]?.id || '');
  const [type, setType] = useState<NotificationType>('daily_note');
  const [severity, setSeverity] = useState<NotificationSeverity>('info');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [pushMsg, setPushMsg] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (filter === 'unread') {
        return profile ? !n.readBy?.includes(profile.uid) : false;
      }
      if (filter !== 'all' && n.type !== filter) return false;
      return true;
    });
  }, [notifications, filter, profile]);

  const handleEnablePush = async () => {
    const res = await enablePushNotifications();
    setPushMsg(
      res.ok
        ? 'Dispositivo suscrito correctamente a Push Notifications (FCM).'
        : res.reason || 'No fue posible registrar el token FCM.'
    );
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !profile) return;
    setSending(true);
    try {
      const targetRes =
        audience === 'linked_family'
          ? residents.find((r) => r.id === (residentId || residents[0]?.id))
          : null;

      await createNotification({
        tenantId: activeTenantId,
        residentId: targetRes?.id || null,
        residentName: targetRes?.fullName || null,
        targetAudience: audience,
        targetUserIds: targetRes?.familyUserIds || [],
        type,
        severity,
        title,
        body,
        author: profile,
      });

      setTitle('');
      setBody('');
      setShowCompose(false);
    } finally {
      setSending(false);
    }
  };

  const iconForType = (t: NotificationType) => {
    switch (t) {
      case 'vitals_alert':
        return <ShieldAlert className="w-5 h-5 text-terracotta-500" />;
      case 'medication':
        return <Pill className="w-5 h-5 text-amber-700" />;
      case 'billing':
        return <CreditCard className="w-5 h-5 text-sage-700" />;
      case 'daily_note':
        return <FileText className="w-5 h-5 text-sage-600" />;
      default:
        return <Bell className="w-5 h-5 text-sage-600" />;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-ink tracking-tight">
            Centro de Notificaciones y Alertas
          </h2>
          <p className="text-sm text-ink-muted mt-0.5">
            Avisos en tiempo real y Push Notifications (FCM) aislados por residencia y rol.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleEnablePush} className="btn-secondary text-xs">
            <BellRing className="w-4 h-4 text-sage-600" />
            {getNotificationPermissionState() === 'granted'
              ? 'Sincronizar Push FCM'
              : 'Activar Push en Celular'}
          </button>

          {canSend && (
            <button
              type="button"
              onClick={() => setShowCompose(!showCompose)}
              className="btn-primary text-xs"
            >
              <Send className="w-4 h-4" />
              Enviar Aviso
            </button>
          )}
        </div>
      </div>

      {pushMsg && (
        <div className="p-3.5 rounded-2xl bg-sage-50 border border-sage-200 text-xs font-semibold text-sage-800">
          {pushMsg}
        </div>
      )}

      {showCompose && canSend && (
        <form onSubmit={handleSend} className="card-warm p-6 space-y-4 border-2 border-sage-200">
          <h3 className="text-base font-extrabold text-ink">
            Emitir Notificación (Firestore + Push FCM)
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label-warm">Destinatarios</label>
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as NotificationAudience)}
                className="input-warm"
              >
                <option value="linked_family">Familiares vinculados a residente</option>
                <option value="staff_and_admin">Personal interno (Enfermería y Dirección)</option>
              </select>
            </div>

            {audience === 'linked_family' && (
              <div>
                <label className="label-warm">Adulto Mayor</label>
                <select
                  value={residentId || residents[0]?.id || ''}
                  onChange={(e) => setResidentId(e.target.value)}
                  className="input-warm"
                >
                  {residents.map((r) => (
                    <option key={r.id} value={r.id}>
                      Hab. {r.roomNumber} · {r.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="label-warm">Categoría / Prioridad</label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as NotificationType)}
                  className="input-warm text-xs"
                >
                  <option value="daily_note">Nota diaria</option>
                  <option value="vitals_alert">Signos vitales</option>
                  <option value="medication">Medicamento</option>
                  <option value="billing">Pagos</option>
                  <option value="shift">Turno</option>
                </select>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as NotificationSeverity)}
                  className="input-warm text-xs"
                >
                  <option value="info">Informativa</option>
                  <option value="warning">Preventiva</option>
                  <option value="critical">Urgente</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="label-warm">Título del aviso</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Actualización vespertina de bienestar"
              className="input-warm"
            />
          </div>

          <div>
            <label className="label-warm">Mensaje</label>
            <textarea
              rows={3}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Escribe un mensaje claro y cálido..."
              className="input-warm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCompose(false)} className="btn-secondary">
              Cancelar
            </button>
            <button type="submit" disabled={sending} className="btn-primary">
              <Send className="w-4 h-4" />
              {sending ? 'Enviando...' : 'Publicar y Enviar Push'}
            </button>
          </div>
        </form>
      )}

      {/* Filtros */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'all', label: 'Todas' },
            { id: 'unread', label: 'Sin leer' },
            { id: 'vitals_alert', label: 'Signos Vitales' },
            { id: 'medication', label: 'Medicamentos' },
            { id: 'daily_note', label: 'Notas' },
            { id: 'billing', label: 'Pagos' },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`min-h-[40px] px-4 rounded-2xl text-xs font-bold whitespace-nowrap transition ${
              filter === f.id
                ? 'bg-sage-600 text-white'
                : 'bg-white border border-cream-200 text-ink-muted hover:bg-cream-100'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Lista de Notificaciones */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="card-warm p-10 text-center text-sm text-ink-muted">
            No tienes notificaciones en esta bandeja.
          </div>
        ) : (
          filtered.map((n) => {
            const isRead = profile ? n.readBy?.includes(profile.uid) : true;
            return (
              <div
                key={n.id}
                onClick={() => {
                  if (!isRead && activeTenantId && profile) {
                    markNotificationAsRead(activeTenantId, n.id, profile.uid);
                  }
                }}
                className={`card-warm p-5 transition cursor-pointer flex items-start gap-4 ${
                  !isRead ? 'border-l-4 border-l-sage-600 bg-white' : 'opacity-85'
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-cream-100 flex items-center justify-center shrink-0">
                  {iconForType(n.type)}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm sm:text-base font-extrabold text-ink">{n.title}</h3>
                      {n.severity === 'critical' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-terracotta-50 text-terracotta-700 text-[11px] font-bold">
                          <AlertTriangle className="w-3 h-3" /> Urgente
                        </span>
                      )}
                      {!isRead && (
                        <span className="w-2.5 h-2.5 rounded-full bg-sage-600 inline-block" />
                      )}
                    </div>
                    <span className="text-xs text-ink-soft">{formatDateTime(n.createdAt)}</span>
                  </div>

                  <p className="text-sm text-ink-muted mt-1 leading-relaxed">{n.body}</p>

                  <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 text-xs text-ink-soft">
                    <span>
                      Emitido por {n.createdByName}
                      {n.residentName ? ` · Residente: ${n.residentName}` : ''}
                    </span>
                    {isRead && (
                      <span className="inline-flex items-center gap-1 text-sage-700 font-semibold">
                        <CheckCheck className="w-3.5 h-3.5" /> Leída
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
