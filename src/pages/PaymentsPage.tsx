import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Plus, Printer, Receipt, X } from 'lucide-react';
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
import {
  createPaymentRecord,
  markPaymentAsPaid,
  subscribePayments,
} from '../services/firestore';
import type { PaymentMethod, PaymentRecord, PaymentStatus } from '../types';
import {
  PAYMENT_STATUS_META,
  formatCurrency,
  formatDateLong,
  formatDateTime,
} from '../utils/format';

type PaymentSortKey =
  | 'folio'
  | 'period'
  | 'resident'
  | 'dueDate'
  | 'amount'
  | 'status';

const METHOD_LABELS: Record<PaymentMethod, string> = {
  transfer: 'SPEI',
  card: 'Tarjeta',
  cash: 'Efectivo',
  check: 'Cheque',
};

export function PaymentsPage() {
  const {
    activeTenant,
    activeTenantId,
    profile,
    residents,
    selectedResident,
    canEdit,
  } = useApp();

  const isFamily = profile?.role === 'family';
  const isAdmin = !isFamily && canEdit('payments');
  const targetResId = isFamily
    ? selectedResident?.id || residents[0]?.id || null
    : null;

  const [displayMode, setDisplayMode] = useViewDisplayMode('payments_ledger', 'cards');
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [receiptModal, setReceiptModal] = useState<PaymentRecord | null>(null);

  const [sortKey, setSortKey] = useState<PaymentSortKey>('dueDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const handleSort = (key: PaymentSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  // Create form state
  const [residentId, setResidentId] = useState(residents[0]?.id || '');
  const [periodLabel, setPeriodLabel] = useState('Diciembre 2026');
  const [concept, setConcept] = useState(
    'Estancia mensual integral y atención de enfermería'
  );
  const [amount, setAmount] = useState('19500');
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<PaymentStatus>('paid');
  const [method, setMethod] = useState<PaymentMethod>('transfer');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!activeTenantId) return;
    if (isFamily && !targetResId) return;
    return subscribePayments(activeTenantId, targetResId, setPayments);
  }, [activeTenantId, isFamily, targetResId]);

  const totals = useMemo(() => {
    const paid = payments
      .filter((p) => p.status === 'paid')
      .reduce((sum, p) => sum + p.amount, 0);
    const pending = payments
      .filter((p) => p.status !== 'paid')
      .reduce((sum, p) => sum + p.amount, 0);
    return { paid, pending };
  }, [payments]);

  const sortedPayments = useMemo(() => {
    const factor = sortDir === 'asc' ? 1 : -1;
    return [...payments].sort((a, b) => {
      switch (sortKey) {
        case 'folio':
          return factor * a.receiptFolio.localeCompare(b.receiptFolio);
        case 'period':
          return factor * a.periodLabel.localeCompare(b.periodLabel);
        case 'resident':
          return factor * a.residentName.localeCompare(b.residentName);
        case 'dueDate':
          return factor * a.dueDate.localeCompare(b.dueDate);
        case 'amount':
          return factor * (a.amount - b.amount);
        case 'status':
          return factor * a.status.localeCompare(b.status);
      }
    });
  }, [payments, sortKey, sortDir]);

  const metricsData = useMemo(() => {
    const currency = activeTenant?.settings?.currency || 'MXN';
    // Agrupar cobros por periodo + proyectar siguientes 3 meses según mensualidad base del padrón
    const byPeriod = new Map<string, number>();
    for (const p of [...payments].reverse()) {
      byPeriod.set(p.periodLabel, (byPeriod.get(p.periodLabel) || 0) + p.amount);
    }

    const series: TimePointSeries[] = Array.from(byPeriod.entries())
      .slice(-4)
      .map(([label, val]) => ({
        label: label.slice(0, 10),
        value: Math.round(val / 1000),
        projected: false,
        hint: formatCurrency(val, currency),
      }));

    const expectedMonthly = isFamily
      ? selectedResident?.monthlyFee || payments[0]?.amount || 18500
      : residents
          .filter((r) => r.status !== 'discharged')
          .reduce((s, r) => s + (r.monthlyFee || 18500), 0);

    for (let m = 1; m <= 3; m++) {
      const d = new Date();
      d.setMonth(d.getMonth() + m);
      series.push({
        label: d.toLocaleDateString('es-MX', { month: 'short', year: '2-digit' }),
        value: Math.round(expectedMonthly / 1000),
        projected: true,
        hint: formatCurrency(expectedMonthly, currency),
      });
    }

    const statusBreakdown = [
      {
        label: 'Liquidados / Al corriente',
        value: payments.filter((p) => p.status === 'paid').length,
        tone: 'sage' as const,
      },
      {
        label: 'Pendientes en periodo',
        value: payments.filter((p) => p.status === 'pending').length,
        tone: 'amber' as const,
      },
      {
        label: 'Vencidos / Con atraso',
        value: payments.filter((p) => p.status === 'overdue').length,
        tone: 'terracotta' as const,
      },
    ];

    const totalBilled = totals.paid + totals.pending;
    const collectionRate = totalBilled
      ? Math.round((totals.paid / totalBilled) * 100)
      : 100;
    const overdueCount = payments.filter((p) => p.status === 'overdue').length;

    const findings: FindingInsight[] = [
      {
        title: `Efectividad de liquidación: ${collectionRate}%`,
        detail: `Cubierto: ${formatCurrency(totals.paid, currency)} · Por cubrir: ${formatCurrency(
          totals.pending,
          currency
        )}.`,
        tone: collectionRate < 85 ? 'warning' : 'positive',
      },
      {
        title: `Proyección próximo trimestre: ${formatCurrency(
          expectedMonthly * 3,
          currency
        )}`,
        detail: isFamily
          ? `Calculado sobre cuota mensual vigente de ${formatCurrency(
              expectedMonthly,
              currency
            )}.`
          : `Basado en ${
              residents.filter((r) => r.status !== 'discharged').length
            } adulto(s) mayor(es) activos en padrón.`,
        tone: 'projection',
      },
      ...(overdueCount > 0
        ? [
            {
              title: `${overdueCount} cargo(s) presentan estatus vencido`,
              detail:
                'Se recomienda seguimiento administrativo o conciliación de referencia bancaria.',
              tone: 'critical' as const,
            },
          ]
        : []),
    ];

    return { series, statusBreakdown, findings };
  }, [payments, residents, selectedResident, activeTenant, isFamily, totals]);

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !profile || !isAdmin) return;
    const res = residents.find((r) => r.id === (residentId || residents[0]?.id));
    if (!res) return;
    setSaving(true);
    try {
      await createPaymentRecord({
        tenantId: activeTenantId,
        resident: res,
        periodLabel,
        concept,
        amount: Number(amount) || res.monthlyFee || 18500,
        currency: activeTenant?.settings?.currency || 'MXN',
        dueDate,
        status,
        method,
        referenceNumber,
        notes,
        author: profile,
      });
      setReferenceNumber('');
      setNotes('');
      setShowCreate(false);
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = () => {
    exportRowsToCsv(
      `pagos_${activeTenant?.code || 'asilo'}_${new Date().toISOString().slice(0, 10)}`,
      [
        'Folio',
        'Periodo',
        'Adulto Mayor',
        'Concepto',
        'Vencimiento',
        'Método',
        'Referencia',
        'Monto',
        'Moneda',
        'Estatus',
      ],
      sortedPayments.map((p) => [
        p.receiptFolio,
        p.periodLabel,
        p.residentName,
        p.concept,
        p.dueDate,
        p.method ? METHOD_LABELS[p.method] : '',
        p.referenceNumber || '',
        p.amount,
        p.currency,
        PAYMENT_STATUS_META[p.status].label,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-ink tracking-tight">
            {isFamily
              ? 'Estado de Cuenta y Comprobantes'
              : 'Módulo de Pagos y Mensualidades'}
          </h2>
          <p className="text-sm text-ink-muted mt-0.5">
            {isFamily
              ? `Consulta de mensualidades y recibos digitales de ${
                  selectedResident?.fullName || 'tu familiar'
                }.`
              : 'Control administrativo de colegiaturas residenciales, folios y liquidaciones.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <DisplayModeToggle mode={displayMode} onChange={setDisplayMode} />
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowCreate(!showCreate)}
              className="btn-primary shrink-0"
            >
              <Plus className="w-5 h-5" />
              Registrar Pago / Cargo
            </button>
          )}
        </div>
      </div>

      {/* Resumen Financiero */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="card-warm p-5 bg-sage-50/50 border-sage-200">
          <p className="text-xs font-bold text-sage-800">
            {isFamily ? 'Total cubierto en historial' : 'Total cobrado en sede'}
          </p>
          <p className="text-3xl font-extrabold text-ink mt-1">
            {formatCurrency(totals.paid, activeTenant?.settings?.currency)}
          </p>
        </div>

        <div className="card-warm p-5">
          <p className="text-xs font-bold text-ink-muted">Saldo pendiente por cubrir</p>
          <p className="text-3xl font-extrabold text-terracotta-600 mt-1">
            {formatCurrency(totals.pending, activeTenant?.settings?.currency)}
          </p>
        </div>
      </div>

      {showCreate && isAdmin && (
        <form
          onSubmit={handleCreatePayment}
          className="card-warm p-6 space-y-4 border-2 border-sage-200"
        >
          <h3 className="text-base font-extrabold text-ink">
            Emitir Recibo o Estado de Cuenta
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label-warm">Residente</label>
              <select
                value={residentId || residents[0]?.id || ''}
                onChange={(e) => {
                  setResidentId(e.target.value);
                  const found = residents.find((r) => r.id === e.target.value);
                  if (found) setAmount(String(found.monthlyFee));
                }}
                className="input-warm"
              >
                {residents.map((r) => (
                  <option key={r.id} value={r.id}>
                    Hab. {r.roomNumber} · {r.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-warm">Periodo</label>
              <input
                type="text"
                required
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Monto (MXN)</label>
              <input
                type="number"
                required
                min={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="input-warm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="label-warm">Concepto</label>
              <input
                type="text"
                required
                value={concept}
                onChange={(e) => setConcept(e.target.value)}
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Fecha límite</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Estatus</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as PaymentStatus)}
                className="input-warm"
              >
                <option value="paid">Pagado</option>
                <option value="pending">Pendiente</option>
                <option value="overdue">Vencido</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label-warm">Método de pago</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className="input-warm"
              >
                <option value="transfer">Transferencia SPEI</option>
                <option value="card">Tarjeta crédito/débito</option>
                <option value="cash">Efectivo en caja</option>
                <option value="check">Cheque</option>
              </select>
            </div>
            <div>
              <label className="label-warm">Referencia bancaria</label>
              <input
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="Ej. SPEI-882910"
                className="input-warm"
              />
            </div>
            <div>
              <label className="label-warm">Notas</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="input-warm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="btn-secondary"
            >
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              <FileSpreadsheet className="w-4 h-4" />
              {saving ? 'Guardando...' : 'Emitir Registro y Avisar a Familia'}
            </button>
          </div>
        </form>
      )}

      {/* MODO 1: TARJETAS */}
      {displayMode === 'cards' && (
        <div className="space-y-3">
          {payments.length === 0 ? (
            <div className="card-warm p-10 text-center text-sm text-ink-muted">
              No hay movimientos de pago registrados.
            </div>
          ) : (
            payments.map((pay) => (
              <div
                key={pay.id}
                className="card-warm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-xs font-bold border ${
                        PAYMENT_STATUS_META[pay.status].className
                      }`}
                    >
                      {PAYMENT_STATUS_META[pay.status].label}
                    </span>
                    <span className="text-xs font-bold text-ink-soft">
                      {pay.receiptFolio}
                    </span>
                    {!isFamily && (
                      <span className="text-xs font-bold text-sage-800">
                        · {pay.residentName}
                      </span>
                    )}
                  </div>

                  <h3 className="text-base font-extrabold text-ink mt-1">
                    {pay.periodLabel} — {pay.concept}
                  </h3>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Vencimiento: {formatDateLong(pay.dueDate)}
                    {pay.paidAt ? ` · Liquidado: ${formatDateTime(pay.paidAt)}` : ''}
                    {pay.referenceNumber ? ` · Ref: ${pay.referenceNumber}` : ''}
                  </p>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <p className="text-xl font-extrabold text-ink">
                    {formatCurrency(pay.amount, pay.currency)}
                  </p>

                  {isAdmin && pay.status !== 'paid' && activeTenantId && (
                    <button
                      type="button"
                      onClick={() =>
                        markPaymentAsPaid(
                          activeTenantId,
                          pay.id,
                          'transfer',
                          'Confirmado Admin'
                        )
                      }
                      className="px-3.5 py-2 rounded-xl bg-sage-600 text-white text-xs font-bold hover:bg-sage-700 inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Marcar Pagado
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setReceiptModal(pay)}
                    className="btn-secondary !min-h-[40px] !px-3.5 !py-2 text-xs"
                  >
                    <Receipt className="w-4 h-4 text-sage-700" />
                    Comprobante
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* MODO 2: LISTA TIPO EXCEL */}
      {displayMode === 'table' && (
        <ExcelTableCard
          title="Libro Contable de Mensualidades y Recibos"
          subtitle="Consulta tabular rápida estilo Excel con ordenamiento y descarga CSV."
          rowCount={sortedPayments.length}
          onExportCsv={handleExportExcel}
        >
          <thead>
            <tr>
              <SortableHeader
                label="Folio"
                sortKey="folio"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Periodo"
                sortKey="period"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              {!isFamily && (
                <SortableHeader
                  label="Residente"
                  sortKey="resident"
                  activeKey={sortKey}
                  direction={sortDir}
                  onSort={handleSort}
                />
              )}
              <th className="px-3 py-2.5 bg-cream-100/90 border-b border-r border-cream-200 font-extrabold text-[11px] uppercase tracking-wider text-ink">
                Concepto / Referencia
              </th>
              <SortableHeader
                label="Vencimiento"
                sortKey="dueDate"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Importe"
                sortKey="amount"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
                align="right"
              />
              <SortableHeader
                label="Estatus"
                sortKey="status"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <th className="px-3 py-2.5 bg-cream-100/90 border-b border-cream-200 font-extrabold text-[11px] uppercase tracking-wider text-ink text-right">
                Recibo
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200/80">
            {sortedPayments.map((p, idx) => (
              <tr
                key={p.id}
                className={idx % 2 === 1 ? 'bg-cream-50/40' : 'bg-white'}
              >
                <td className="px-3 py-2.5 border-r border-cream-100 font-mono font-bold text-ink whitespace-nowrap">
                  {p.receiptFolio}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 font-bold text-ink whitespace-nowrap">
                  {p.periodLabel}
                </td>
                {!isFamily && (
                  <td className="px-3 py-2.5 border-r border-cream-100 font-semibold text-ink whitespace-nowrap">
                    {p.residentName}
                  </td>
                )}
                <td className="px-3 py-2.5 border-r border-cream-100 max-w-[260px]">
                  <p className="truncate text-ink">{p.concept}</p>
                  {p.referenceNumber && (
                    <p className="text-[10px] font-mono text-ink-soft">
                      Ref: {p.referenceNumber}
                    </p>
                  )}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-ink-muted whitespace-nowrap">
                  {p.dueDate}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-right font-extrabold text-ink whitespace-nowrap">
                  {formatCurrency(p.amount, p.currency)}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 whitespace-nowrap">
                  <span
                    className={`px-2 py-0.5 rounded-md font-bold border ${
                      PAYMENT_STATUS_META[p.status].className
                    }`}
                  >
                    {PAYMENT_STATUS_META[p.status].label}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                  {isAdmin && p.status !== 'paid' && activeTenantId && (
                    <button
                      type="button"
                      onClick={() =>
                        markPaymentAsPaid(
                          activeTenantId,
                          p.id,
                          'transfer',
                          'Confirmado Admin'
                        )
                      }
                      className="px-2 py-1 rounded-lg bg-sage-600 text-white font-bold hover:bg-sage-700"
                    >
                      Liquidar
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setReceiptModal(p)}
                    className="px-2 py-1 rounded-lg bg-cream-100 text-ink font-bold hover:bg-cream-200"
                  >
                    Ver
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </ExcelTableCard>
      )}

      {/* MODO 3: MÉTRICOS Y PROYECCIONES FINANCIERAS */}
      {displayMode === 'metrics' && (
        <div className="space-y-5">
          <TimelineProjectionChart
            title="Flujo por Periodo y Proyección Trimestral (Miles MXN)"
            subtitle="Importes facturados registrados y proyección estimada para los próximos 3 meses."
            points={metricsData.series}
            unit="k"
            primaryLabel="Facturado / Registrado"
            projectedLabel="Proyección mensual"
          />
          <DistributionBarsCard
            title="Salud de Cartera por Estatus"
            subtitle="Distribución de recibos liquidados frente a saldos pendientes o vencidos."
            items={metricsData.statusBreakdown}
            unit="recibos"
          />
          <FindingsPanel
            title="Hallazgos Financieros y Proyecciones"
            findings={metricsData.findings}
          />
        </div>
      )}

      {/* Modal de Comprobante Imprimible */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 bg-ink/40 flex items-center justify-center p-4">
          <div className="card-warm max-w-md w-full p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-sage-700">
                  {activeTenant?.name || 'AsiloCare Residencia'}
                </p>
                <h3 className="text-xl font-extrabold text-ink mt-0.5">
                  Comprobante {receiptModal.receiptFolio}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="p-1.5 rounded-xl hover:bg-cream-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-muted">Residente</span>
                <span className="font-bold text-ink">{receiptModal.residentName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Periodo</span>
                <span className="font-bold text-ink">{receiptModal.periodLabel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Concepto</span>
                <span className="font-semibold text-ink text-right max-w-[210px]">
                  {receiptModal.concept}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Estatus</span>
                <span className="font-extrabold text-sage-800">
                  {PAYMENT_STATUS_META[receiptModal.status].label}
                </span>
              </div>
              {receiptModal.referenceNumber && (
                <div className="flex justify-between">
                  <span className="text-ink-muted">Referencia</span>
                  <span className="font-mono text-xs font-bold">
                    {receiptModal.referenceNumber}
                  </span>
                </div>
              )}
              <div className="pt-2.5 border-t border-cream-200 flex justify-between items-baseline">
                <span className="font-bold text-ink">Importe Total</span>
                <span className="text-2xl font-extrabold text-ink">
                  {formatCurrency(receiptModal.amount, receiptModal.currency)}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="btn-primary text-xs"
              >
                <Printer className="w-4 h-4" />
                Imprimir / Guardar PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
