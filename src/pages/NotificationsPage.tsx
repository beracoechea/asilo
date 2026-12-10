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
import {
  DisplayModeToggle,
  DistributionBarsCard,
  ExcelTableCard,
  FindingsPanel,
  SortableHeader,
  TimelineProjectionChart,
  exportRowsToCsv,
  useViewDisplayMode,
  type FindingInsight,
  type TimePointSeries,
} from '../components/DataViewPrimitives';
import { createNotification, markNotificationAsRead } from '../services/firestore';
import { getNotificationPermissionState } from '../services/notifications';
import type {
  NotificationAudience,
  NotificationSeverity,
  NotificationType,
} from '../types';
import { formatDateTime } from '../utils/format';

type NotifSortKey = 'date' | 'severity' | 'type' | 'title' | 'resident' | 'read';

const TYPE_LABELS: Record<NotificationType, string> = {
  vitals_alert: 'Signos Vitales',
  medication: 'Medicamento',
  daily_note: 'Nota Diaria',
  billing: 'Pagos',
  shift: 'Turno',
};

export function NotificationsPage() {
  const {
    activeTenant,
    activeTenantId,
    profile,
    residents,
    notifications,
    enablePushNotifications,
    canEdit,
  } = useApp();

  const canSend = profile?.role !== 'family' && canEdit('notifications');
  const [displayMode, setDisplayMode] = useViewDisplayMode('notifications_feed', 'cards');
  const [filter, setFilter] = useState<'all' | 'unread' | NotificationType>('all');
  const [showCompose, setShowCompose] = useState(false);

  const [sortKey, setSortKey] = useState<NotifSortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const handleSort = (key: NotifSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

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

  const sortedNotifications = useMemo(() => {
    const factor = sortDir === 'asc' ? 1 : -1;
    const sevOrder: Record<NotificationSeverity, number> = {
      critical: 0,
      warning: 1,
      info: 2,
    };
    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'date':
          return factor * (a.createdAt - b.createdAt);
        case 'severity':
          return factor * (sevOrder[a.severity] - sevOrder[b.severity]);
        case 'type':
          return factor * a.type.localeCompare(b.type);
        case 'title':
          return factor * a.title.localeCompare(b.title);
        case 'resident':
          return factor * (a.residentName || '').localeCompare(b.residentName || '');
        case 'read': {
          const ar = profile ? Number(a.readBy?.includes(profile.uid)) : 1;
          const br = profile ? Number(b.readBy?.includes(profile.uid)) : 1;
          return factor * (ar - br);
        }
      }
    });
  }, [filtered, sortKey, sortDir, profile]);

  const metricsData = useMemo(() => {
    const now = Date.now();
    const dayMs = 86_400_000;
    const series: TimePointSeries[] = [];
    let recentSum = 0;
    for (let d = 5; d >= 0; d--) {
      const start = now - (d + 1) * dayMs;
      const end = now - d * dayMs;
      const cnt = notifications.filter(
        (n) => n.createdAt >= start && n.createdAt < end
      ).length;
      recentSum += cnt;
      series.push({
        label: new Date(end).toLocaleDateString('es-MX', {
          day: '2-digit',
          month: 'short',
        }),
        value: cnt,
        projected: false,
      });
    }
    series.push({
      label: 'Mañana',
      value: Number((recentSum / 6).toFixed(1)),
      projected: true,
      hint: 'Prom. diario',
    });

    const catBreakdown = [
      {
        label: 'Alertas de Signos Vitales',
        value: notifications.filter((n) => n.type === 'vitals_alert').length,
        tone: 'terracotta' as const,
      },
      {
        label: 'Medicamentos y Resurtidos',
        value: notifications.filter((n) => n.type === 'medication').length,
        tone: 'amber' as const,
      },
      {
        label: 'Notas Clínicas Diarias',
        value: notifications.filter((n) => n.type === 'daily_note').length,
        tone: 'sage' as const,
      },
      {
        label: 'Pagos y Avisos Generales',
        value: notifications.filter((n) => n.type === 'billing' || n.type === 'shift')
          .length,
        tone: 'slate' as const,
      },
    ];

    const criticalCount = notifications.filter((n) => n.severity === 'critical').length;
    const unreadCount = profile
      ? notifications.filter((n) => !n.readBy?.includes(profile.uid)).length
      : 0;

    const findings: FindingInsight[] = [
      {
        title: `Incidencia crítica: ${criticalCount} alerta(s) urgentes en historial`,
        detail: `${unreadCount} notificación(es) se encuentran pendientes de lectura en tu bandeja actual.`,
        tone: criticalCount > 0 ? 'critical' : 'positive',
      },
      {
        title: `Ritmo promedio de comunicación: ${(recentSum / 6).toFixed(1)} avisos/día`,
        detail:
          'Refleja la frecuencia combinada de reportes de bienestar, recordatorios de botiquín y alertas automáticas.',
        tone: 'projection',
      },
    ];

    return { series, catBreakdown, findings };
  }, [notifications, profile]);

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

  const handleExportExcel = () => {
    exportRowsToCsv(
      `notificaciones_${activeTenant?.code || 'asilo'}_${new Date()
        .toISOString()
        .slice(0, 10)}`,
      [
        'Fecha y Hora',
        'Prioridad',
        'Categoría',
        'Título',
        'Mensaje',
        'Adulto Mayor',
        'Emitido Por',
        'Leída',
      ],
      sortedNotifications.map((n) => [
        formatDateTime(n.createdAt),
        n.severity,
        TYPE_LABELS[n.type],
        n.title,
        n.body,
        n.residentName || 'General',
        n.createdByName,
        profile && n.readBy?.includes(profile.uid) ? 'Sí' : 'No',
      ])
    );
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
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-ink tracking-tight">
            Centro de Notificaciones y Alertas
          </h2>
          <p className="text-sm text-ink-muted mt-0.5">
            Avisos en tiempo real y Push Notifications (FCM) aislados por residencia y rol.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DisplayModeToggle mode={displayMode} onChange={setDisplayMode} />
          <button
            type="button"
            onClick={handleEnablePush}
            className="btn-secondary text-xs"
          >
            <BellRing className="w-4 h-4 text-sage-600" />
            {getNotificationPermissionState() === 'granted'
              ? 'Sincronizar Push'
              : 'Activar Push'}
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
        <form
          onSubmit={handleSend}
          className="card-warm p-6 space-y-4 border-2 border-sage-200"
        >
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
                <option value="staff_and_admin">
                  Personal interno (Enfermería y Dirección)
                </option>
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
            <button
              type="button"
              onClick={() => setShowCompose(false)}
              className="btn-secondary"
            >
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

      {/* MODO 1: TARJETAS */}
      {displayMode === 'cards' && (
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
                        <h3 className="text-sm sm:text-base font-extrabold text-ink">
                          {n.title}
                        </h3>
                        {n.severity === 'critical' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-terracotta-50 text-terracotta-700 text-[11px] font-bold">
                            <AlertTriangle className="w-3 h-3" /> Urgente
                          </span>
                        )}
                        {!isRead && (
                          <span className="w-2.5 h-2.5 rounded-full bg-sage-600 inline-block" />
                        )}
                      </div>
                      <span className="text-xs text-ink-soft">
                        {formatDateTime(n.createdAt)}
                      </span>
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
      )}

      {/* MODO 2: LISTA TIPO EXCEL */}
      {displayMode === 'table' && (
        <ExcelTableCard
          title="Registro General de Alertas y Avisos"
          subtitle="Haz clic en una fila no leída para marcarla como revisada."
          rowCount={sortedNotifications.length}
          onExportCsv={handleExportExcel}
        >
          <thead>
            <tr>
              <SortableHeader
                label="Fecha / Hora"
                sortKey="date"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Prioridad"
                sortKey="severity"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Categoría"
                sortKey="type"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Título y Mensaje"
                sortKey="title"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Adulto Mayor"
                sortKey="resident"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Lectura"
                sortKey="read"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200/80">
            {sortedNotifications.map((n, idx) => {
              const isRead = profile ? n.readBy?.includes(profile.uid) : true;
              return (
                <tr
                  key={n.id}
                  onClick={() => {
                    if (!isRead && activeTenantId && profile) {
                      markNotificationAsRead(activeTenantId, n.id, profile.uid);
                    }
                  }}
                  className={`cursor-pointer hover:bg-sage-50/60 ${
                    !isRead
                      ? 'bg-sage-50/40 font-semibold'
                      : idx % 2 === 1
                      ? 'bg-cream-50/40'
                      : 'bg-white'
                  }`}
                >
                  <td className="px-3 py-2.5 border-r border-cream-100 font-bold text-ink whitespace-nowrap">
                    {formatDateTime(n.createdAt)}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold ${
                        n.severity === 'critical'
                          ? 'bg-terracotta-50 text-terracotta-700'
                          : n.severity === 'warning'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-cream-100 text-ink-muted'
                      }`}
                    >
                      {n.severity === 'critical'
                        ? 'Urgente'
                        : n.severity === 'warning'
                        ? 'Preventiva'
                        : 'Info'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-ink whitespace-nowrap">
                    {TYPE_LABELS[n.type]}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 max-w-[300px]">
                    <p className="font-bold text-ink truncate">{n.title}</p>
                    <p className="text-[11px] text-ink-muted truncate">{n.body}</p>
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-ink whitespace-nowrap">
                    {n.residentName || 'General'}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {isRead ? (
                      <span className="text-sage-700 font-bold">Leída</span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-sage-600 text-white font-bold">
                        Nueva
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </ExcelTableCard>
      )}

      {/* MODO 3: MÉTRICOS Y TENDENCIAS DE ALERTAS */}
      {displayMode === 'metrics' && (
        <div className="space-y-5">
          <TimelineProjectionChart
            title="Frecuencia Diaria de Alertas y Proyección Operativa"
            subtitle="Volumen de notificaciones emitidas en los últimos 6 días y ritmo esperado."
            points={metricsData.series}
            unit="avisos"
          />
          <DistributionBarsCard
            title="Concentración de Avisos por Categoría"
            subtitle="Distribución acumulada según módulo clínico o administrativo."
            items={metricsData.catBreakdown}
            unit="avisos"
          />
          <FindingsPanel
            title="Hallazgos del Sistema de Alertamiento"
            findings={metricsData.findings}
          />
        </div>
      )}
    </div>
  );
}
