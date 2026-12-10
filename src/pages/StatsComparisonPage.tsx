import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, Droplets, Heart, Thermometer, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DEFAULT_TENANT_SETTINGS, subscribeVitals } from '../services/firestore';
import type { ComparisonPeriod, VitalMetricKey, VitalRecord } from '../types';
import { formatDateTime } from '../utils/format';

const PERIOD_OPTIONS: Array<{ key: ComparisonPeriod; label: string; englishHint: string; hours: number }> = [
  { key: '1d', label: 'Día', englishHint: 'Day', hours: 24 },
  { key: '3d', label: '3 Días', englishHint: '3 Days', hours: 72 },
  { key: '7d', label: 'Semana', englishHint: 'Week', hours: 24 * 7 },
  { key: '30d', label: 'Mes', englishHint: 'Month', hours: 24 * 30 },
  { key: '180d', label: '6 Meses', englishHint: '6 Months', hours: 24 * 180 },
];

export function StatsComparisonPage() {
  const { activeTenant, activeTenantId, profile, residents, selectedResident, selectResident } =
    useApp();
  const [searchParams] = useSearchParams();

  const paramResId = searchParams.get('residentId');
  const activeResId =
    profile?.role === 'family'
      ? selectedResident?.id || residents[0]?.id || ''
      : paramResId || selectedResident?.id || residents[0]?.id || '';

  const [currentResId, setCurrentResId] = useState<string>(activeResId);
  const [period, setPeriod] = useState<ComparisonPeriod>('7d');
  const [metric, setMetric] = useState<VitalMetricKey>('bloodPressure');
  const [allVitals, setAllVitals] = useState<VitalRecord[]>([]);
  const [selectedPointIdx, setSelectedPointIdx] = useState<number | null>(null);

  useEffect(() => {
    if (activeResId && !currentResId) {
      setCurrentResId(activeResId);
    }
  }, [activeResId, currentResId]);

  useEffect(() => {
    if (!activeTenantId || !currentResId) return;
    setSelectedPointIdx(null);
    return subscribeVitals(activeTenantId, currentResId, setAllVitals);
  }, [activeTenantId, currentResId]);

  const ranges = activeTenant?.settings?.vitalRanges || DEFAULT_TENANT_SETTINGS.vitalRanges;

  const periodHours = PERIOD_OPTIONS.find((p) => p.key === period)?.hours || 168;
  const now = Date.now();
  const cutoff = now - periodHours * 3600 * 1000;
  const prevCutoff = cutoff - periodHours * 3600 * 1000;

  const currentWindowVitals = useMemo(() => {
    return allVitals
      .filter((v) => v.recordedAt >= cutoff)
      .sort((a, b) => a.recordedAt - b.recordedAt);
  }, [allVitals, cutoff]);

  const previousWindowVitals = useMemo(() => {
    return allVitals.filter((v) => v.recordedAt >= prevCutoff && v.recordedAt < cutoff);
  }, [allVitals, prevCutoff, cutoff]);

  const metricConfig = useMemo(() => {
    switch (metric) {
      case 'bloodPressure':
        return {
          title: 'Presión Arterial (Sistólica / Diastólica)',
          unit: 'mmHg',
          refMin: ranges.systolic.min,
          refMax: ranges.systolic.max,
          secondaryRefMin: ranges.diastolic.min,
          secondaryRefMax: ranges.diastolic.max,
          getValue: (v: VitalRecord) => v.systolic,
          getSecondary: (v: VitalRecord) => v.diastolic,
        };
      case 'glucose':
        return {
          title: 'Glucosa Capilar',
          unit: 'mg/dL',
          refMin: ranges.glucose.min,
          refMax: ranges.glucose.max,
          getValue: (v: VitalRecord) => v.glucose ?? null,
          getSecondary: undefined,
        };
      case 'heartRate':
        return {
          title: 'Frecuencia Cardíaca',
          unit: 'lpm',
          refMin: ranges.heartRate.min,
          refMax: ranges.heartRate.max,
          getValue: (v: VitalRecord) => v.heartRate,
          getSecondary: undefined,
        };
      case 'temperature':
        return {
          title: 'Temperatura Corporal',
          unit: '°C',
          refMin: ranges.temperature.min,
          refMax: ranges.temperature.max,
          getValue: (v: VitalRecord) => v.temperature,
          getSecondary: undefined,
        };
    }
  }, [metric, ranges]);

  const points = useMemo(() => {
    return currentWindowVitals
      .map((v) => {
        const val = metricConfig.getValue(v);
        if (val == null) return null;
        return {
          record: v,
          primary: val,
          secondary: metricConfig.getSecondary ? metricConfig.getSecondary(v) : null,
          outOfRange:
            val < metricConfig.refMin ||
            val > metricConfig.refMax ||
            (metric === 'bloodPressure' &&
              (v.diastolic < ranges.diastolic.min || v.diastolic > ranges.diastolic.max)),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [currentWindowVitals, metricConfig, metric, ranges.diastolic]);

  const statsSummary = useMemo(() => {
    if (!points.length) {
      return { min: 0, avg: 0, max: 0, secAvg: null as number | null, inRangePct: 100, deltaAvg: null as number | null };
    }
    const vals = points.map((p) => p.primary);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;

    const secVals = points.map((p) => p.secondary).filter((s): s is number => s != null);
    const secAvg = secVals.length ? secVals.reduce((a, b) => a + b, 0) / secVals.length : null;

    const inRangeCount = points.filter((p) => !p.outOfRange).length;
    const inRangePct = Math.round((inRangeCount / points.length) * 100);

    const prevVals = previousWindowVitals
      .map((v) => metricConfig.getValue(v))
      .filter((x): x is number => x != null);
    const prevAvg = prevVals.length ? prevVals.reduce((a, b) => a + b, 0) / prevVals.length : null;
    const deltaAvg = prevAvg != null ? avg - prevAvg : null;

    return { min, avg, max, secAvg, inRangePct, deltaAvg };
  }, [points, previousWindowVitals, metricConfig]);

  const formatMetricVal = (n: number) =>
    metric === 'temperature' ? n.toFixed(1) : Math.round(n).toString();

  // Geometría SVG para gráfica de tendencia con banda de referencia
  const svgW = 760;
  const svgH = 260;
  const padL = 46;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const allNumericForScale = [
    metricConfig.refMin,
    metricConfig.refMax,
    ...(metric === 'bloodPressure' ? [ranges.diastolic.min, ranges.diastolic.max] : []),
    ...points.map((p) => p.primary),
    ...points.map((p) => p.secondary).filter((s): s is number => s != null),
  ];
  const rawMin = Math.min(...allNumericForScale);
  const rawMax = Math.max(...allNumericForScale);
  const margin = (rawMax - rawMin || 10) * 0.15;
  const yMin = rawMin - margin;
  const yMax = rawMax + margin;

  const toX = (idx: number) =>
    points.length <= 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
  const toY = (val: number) => padT + plotH - ((val - yMin) / (yMax - yMin || 1)) * plotH;

  const primaryPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.primary).toFixed(1)}`)
    .join(' ');
  const secondaryPath =
    metric === 'bloodPressure'
      ? points
          .map(
            (p, i) =>
              `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.secondary || 0).toFixed(1)}`
          )
          .join(' ')
      : '';

  const bandTop = toY(metricConfig.refMax);
  const bandBottom = toY(metricConfig.refMin);
  const activePoint =
    selectedPointIdx != null && points[selectedPointIdx]
      ? points[selectedPointIdx]
      : points[points.length - 1] || null;

  return (
    <div className="space-y-6">
      {/* Encabezado y Selector de Adulto Mayor */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-ink tracking-tight">
            Estadísticas Clínicas Comparativas
          </h2>
          <p className="text-sm text-ink-muted mt-0.5">
            Tendencias históricas, rangos de referencia y métricas Mín / Prom / Máx.
          </p>
        </div>

        {residents.length > 0 && (
          <select
            value={currentResId}
            onChange={(e) => {
              setCurrentResId(e.target.value);
              selectResident(e.target.value);
            }}
            className="input-warm sm:w-72 font-bold"
          >
            {residents.map((r) => (
              <option key={r.id} value={r.id}>
                Hab. {r.roomNumber} · {r.fullName}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Selector de Periodo (Day, 3 Days, Week, Month, 6 Months) */}
      <div className="bg-cream-100 p-1.5 rounded-2xl grid grid-cols-5 gap-1 border border-cream-200">
        {PERIOD_OPTIONS.map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={() => setPeriod(opt.key)}
            className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-extrabold transition flex flex-col items-center justify-center ${
              period === opt.key
                ? 'bg-sage-600 text-white shadow-sm'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <span>{opt.label}</span>
          </button>
        ))}
      </div>

      {/* Selector de Signo Vital */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {(
          [
            { key: 'bloodPressure', label: 'Presión Arterial', icon: Activity },
            { key: 'glucose', label: 'Glucosa Capilar', icon: Droplets },
            { key: 'heartRate', label: 'Frec. Cardíaca', icon: Heart },
            { key: 'temperature', label: 'Temperatura', icon: Thermometer },
          ] as const
        ).map((m) => {
          const Icon = m.icon;
          const active = metric === m.key;
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => setMetric(m.key)}
              className={`p-4 rounded-2xl border text-left transition flex items-center gap-3 ${
                active
                  ? 'bg-white border-sage-600 shadow-warm ring-2 ring-sage-500/20'
                  : 'bg-white/70 border-cream-200 hover:bg-white'
              }`}
            >
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  active ? 'bg-sage-600 text-white' : 'bg-cream-100 text-ink-muted'
                }`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <span className="text-xs sm:text-sm font-extrabold text-ink">{m.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tarjetas Mínimo / Promedio / Máximo / Estabilidad */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="card-warm p-4">
          <p className="text-xs font-semibold text-ink-muted">Mínimo del periodo</p>
          <p className="text-2xl font-extrabold text-ink mt-1">
            {points.length ? formatMetricVal(statsSummary.min) : '—'}{' '}
            <span className="text-xs font-normal text-ink-muted">{metricConfig.unit}</span>
          </p>
        </div>

        <div className="card-warm p-4 border-sage-200 bg-sage-50/40">
          <p className="text-xs font-semibold text-sage-800">Promedio</p>
          <p className="text-2xl font-extrabold text-ink mt-1">
            {points.length
              ? statsSummary.secAvg != null
                ? `${formatMetricVal(statsSummary.avg)}/${Math.round(statsSummary.secAvg)}`
                : formatMetricVal(statsSummary.avg)
              : '—'}{' '}
            <span className="text-xs font-normal text-ink-muted">{metricConfig.unit}</span>
          </p>
          {statsSummary.deltaAvg != null && (
            <p className="text-[11px] text-ink-muted mt-1">
              {statsSummary.deltaAvg >= 0 ? '+' : ''}
              {statsSummary.deltaAvg.toFixed(1)} vs periodo previo
            </p>
          )}
        </div>

        <div className="card-warm p-4">
          <p className="text-xs font-semibold text-ink-muted">Máximo del periodo</p>
          <p className="text-2xl font-extrabold text-ink mt-1">
            {points.length ? formatMetricVal(statsSummary.max) : '—'}{' '}
            <span className="text-xs font-normal text-ink-muted">{metricConfig.unit}</span>
          </p>
        </div>

        <div className="card-warm p-4">
          <p className="text-xs font-semibold text-ink-muted">Tomas en rango meta</p>
          <div className="flex items-center gap-2 mt-1">
            <p className="text-2xl font-extrabold text-ink">{statsSummary.inRangePct}%</p>
            {statsSummary.inRangePct >= 80 ? (
              <CheckCircle2 className="w-5 h-5 text-sage-600" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-terracotta-500" />
            )}
          </div>
          <p className="text-[11px] text-ink-muted mt-1">
            Ref: {metricConfig.refMin}–{metricConfig.refMax} {metricConfig.unit}
          </p>
        </div>
      </div>

      {/* Gráfica de Tendencias con Banda de Referencia */}
      <section className="card-warm p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-base font-extrabold text-ink">{metricConfig.title}</h3>
            <p className="text-xs text-ink-muted">
              Banda verde = Rango clínico de referencia ({metricConfig.refMin} a {metricConfig.refMax}{' '}
              {metricConfig.unit}) · {points.length} mediciones en el periodo
            </p>
          </div>

          {activePoint && (
            <div className="px-3.5 py-2 rounded-2xl bg-cream-50 border border-cream-200 text-xs">
              <span className="font-extrabold text-ink">
                {activePoint.secondary != null
                  ? `${activePoint.primary}/${activePoint.secondary}`
                  : formatMetricVal(activePoint.primary)}{' '}
                {metricConfig.unit}
              </span>
              <span className="text-ink-muted ml-2">
                · {formatDateTime(activePoint.record.recordedAt)}
              </span>
            </div>
          )}
        </div>

        {points.length === 0 ? (
          <div className="py-12 text-center text-sm text-ink-muted">
            No hay mediciones en este rango temporal. Selecciona un periodo más amplio (ej. Mes o 6 Meses).
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto min-w-[480px]"
              role="img"
              aria-label={`Gráfica de tendencia de ${metricConfig.title}`}
            >
              {/* Banda de referencia clínica */}
              <rect
                x={padL}
                y={bandTop}
                width={plotW}
                height={Math.max(4, bandBottom - bandTop)}
                fill="#E0EDE5"
                opacity="0.7"
                rx="6"
              />

              {/* Líneas guía horizontales */}
              {[0, 0.5, 1].map((t, idx) => {
                const val = yMin + t * (yMax - yMin);
                const y = toY(val);
                return (
                  <g key={idx}>
                    <line
                      x1={padL}
                      x2={svgW - padR}
                      y1={y}
                      y2={y}
                      stroke="#E9E0D1"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-ink-soft text-[11px] font-semibold"
                    >
                      {formatMetricVal(val)}
                    </text>
                  </g>
                );
              })}

              {/* Serie secundaria (Diastólica) */}
              {secondaryPath && (
                <path
                  d={secondaryPath}
                  fill="none"
                  stroke="#9BBFA9"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Serie primaria */}
              <path
                d={primaryPath}
                fill="none"
                stroke="#466B56"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Puntos interactivos */}
              {points.map((p, i) => {
                const cx = toX(i);
                const cy = toY(p.primary);
                const isSelected = selectedPointIdx === i;
                return (
                  <g
                    key={p.record.id}
                    onClick={() => setSelectedPointIdx(i)}
                    className="cursor-pointer"
                  >
                    <circle cx={cx} cy={cy} r={12} fill="transparent" />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSelected ? 7 : 5}
                      fill={p.outOfRange ? '#C9644A' : '#466B56'}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                    {p.secondary != null && (
                      <circle
                        cx={cx}
                        cy={toY(p.secondary)}
                        r={4}
                        fill="#74A087"
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                    )}
                  </g>
                );
              })}

              {/* Etiquetas de inicio y fin en eje X */}
              <text x={padL} y={svgH - 8} className="fill-ink-soft text-[11px] font-medium">
                {formatDateTime(points[0].record.recordedAt)}
              </text>
              {points.length > 1 && (
                <text
                  x={svgW - padR}
                  y={svgH - 8}
                  textAnchor="end"
                  className="fill-ink-soft text-[11px] font-medium"
                >
                  {formatDateTime(points[points.length - 1].record.recordedAt)}
                </text>
              )}
            </svg>
          </div>
        )}
      </section>
    </div>
  );
}
