import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Download,
  LayoutGrid,
  Sparkles,
  Table2,
  TrendingUp,
} from 'lucide-react';

export type ViewDisplayMode = 'cards' | 'table' | 'metrics';

type HeaderViewModeSlot = {
  mode: ViewDisplayMode;
  onChange: (next: ViewDisplayMode) => void;
} | null;

interface HeaderViewModeContextValue {
  slot: HeaderViewModeSlot;
  setSlot: (next: HeaderViewModeSlot) => void;
}

const HeaderViewModeContext = createContext<HeaderViewModeContextValue | null>(null);

export function HeaderViewModeProvider({ children }: { children: React.ReactNode }) {
  const [slot, setSlotState] = useState<HeaderViewModeSlot>(null);
  const setSlot = useCallback((next: HeaderViewModeSlot) => {
    setSlotState(next);
  }, []);
  const value = useMemo(() => ({ slot, setSlot }), [slot, setSlot]);
  return (
    <HeaderViewModeContext.Provider value={value}>{children}</HeaderViewModeContext.Provider>
  );
}

export function useHeaderViewModeSlot() {
  return useContext(HeaderViewModeContext)?.slot ?? null;
}

/** Publica el interruptor de vistas de la página activa en el header global */
export function useRegisterHeaderViewMode(
  mode: ViewDisplayMode,
  onChange: (next: ViewDisplayMode) => void
) {
  const ctx = useContext(HeaderViewModeContext);

  useEffect(() => {
    if (!ctx) return;
    ctx.setSlot({ mode, onChange });
  }, [ctx, mode, onChange]);

  useEffect(() => {
    if (!ctx) return;
    return () => ctx.setSlot(null);
  }, [ctx]);
}

export function useViewDisplayMode(
  storageKey: string,
  defaultMode: ViewDisplayMode = 'table'
): [ViewDisplayMode, (mode: ViewDisplayMode) => void] {
  const fullKey = `asilocare_view_mode_${storageKey}`;
  const [mode, setModeState] = useState<ViewDisplayMode>(() => {
    if (typeof window === 'undefined') return defaultMode;
    const saved = window.localStorage.getItem(fullKey);
    if (saved === 'cards' || saved === 'table' || saved === 'metrics') {
      return saved;
    }
    return defaultMode;
  });

  const setMode = useCallback(
    (next: ViewDisplayMode) => {
      setModeState(next);
      try {
        window.localStorage.setItem(fullKey, next);
      } catch {
        // Ignore storage quota errors
      }
    },
    [fullKey]
  );

  return [mode, setMode];
}

export function DisplayModeToggle({
  mode,
  onChange,
  density = 'default',
}: {
  mode: ViewDisplayMode;
  onChange: (next: ViewDisplayMode) => void;
  /** @deprecated Ya no se usa texto; se mantiene por compatibilidad de llamadas existentes */
  compact?: boolean;
  density?: 'default' | 'header';
}) {
  const options: Array<{
    key: ViewDisplayMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'cards', label: 'Vista de tarjetas', icon: LayoutGrid },
    { key: 'table', label: 'Lista tipo Excel', icon: Table2 },
    { key: 'metrics', label: 'Métricos y proyecciones', icon: TrendingUp },
  ];

  const isHeader = density === 'header';

  return (
    <div
      role="tablist"
      aria-label="Modo de visualización"
      className={`inline-flex items-center gap-0.5 shrink-0 ${
        isHeader
          ? 'bg-white p-0.5 rounded-2xl border border-cream-200 h-11'
          : 'bg-cream-100 p-1 rounded-2xl border border-cream-200 h-11'
      }`}
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const active = mode === opt.key;
        return (
          <button
            key={opt.key}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={opt.label}
            title={opt.label}
            onClick={() => onChange(opt.key)}
            className={`${
              isHeader ? 'w-9 h-9' : 'w-10 h-9'
            } rounded-xl flex items-center justify-center transition ${
              active
                ? 'bg-sage-600 text-white shadow-xs'
                : 'text-ink-muted hover:text-ink hover:bg-cream-100'
            }`}
          >
            <Icon className="w-4 h-4" />
          </button>
        );
      })}
    </div>
  );
}

/**
 * Registra el toggle de vistas en el header global.
 * Solo renderiza la barra de acciones (sin títulos de página).
 */
export function PageHeaderWithViewToggle({
  mode,
  onModeChange,
  actions,
}: {
  /** @deprecated Los títulos se omiten a propósito para limpiar la vista */
  title?: React.ReactNode;
  /** @deprecated Los subtítulos se omiten a propósito para limpiar la vista */
  subtitle?: React.ReactNode;
  mode: ViewDisplayMode;
  onModeChange: (next: ViewDisplayMode) => void;
  actions?: React.ReactNode;
}) {
  useRegisterHeaderViewMode(mode, onModeChange);

  if (!actions) return null;

  return (
    <div className="flex flex-wrap items-center justify-end gap-2.5 min-h-0">{actions}</div>
  );
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
) {
  const escapeCell = (val: string | number | boolean | null | undefined): string => {
    if (val === null || val === undefined) return '';
    const str = String(val).replace(/\r?\n/g, ' ');
    if (str.includes(',') || str.includes('"') || str.includes(';')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ];
  // UTF-8 BOM para apertura directa con acentos en Microsoft Excel
  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ExcelTableCard({
  title,
  subtitle,
  rowCount,
  onExportCsv,
  emptyMessage = 'No hay registros que coincidan con el filtro actual.',
  children,
}: {
  title: string;
  subtitle?: string;
  rowCount: number;
  onExportCsv?: () => void;
  emptyMessage?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="card-warm overflow-hidden border border-cream-200">
      <div className="px-4 sm:px-5 py-3.5 bg-cream-50 border-b border-cream-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-sage-100 text-sage-800 flex items-center justify-center">
            <Table2 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-ink">
              {title}{' '}
              <span className="text-xs font-bold text-sage-700 ml-1">({rowCount} filas)</span>
            </h3>
            {subtitle && <p className="text-[11px] text-ink-muted">{subtitle}</p>}
          </div>
        </div>

        {onExportCsv && rowCount > 0 && (
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-cream-200 text-xs font-extrabold text-sage-800 hover:bg-sage-50 transition"
          >
            <Download className="w-3.5 h-3.5 text-sage-700" />
            Descargar Excel (.csv)
          </button>
        )}
      </div>

      {rowCount === 0 ? (
        <div className="p-10 text-center text-sm text-ink-muted">{emptyMessage}</div>
      ) : (
        <div className="w-full overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">{children}</table>
        </div>
      )}
    </div>
  );
}

export function SortableHeader<K extends string>({
  label,
  sortKey,
  activeKey,
  direction,
  onSort,
  align = 'left',
}: {
  label: string;
  sortKey: K;
  activeKey: K;
  direction: 'asc' | 'desc';
  onSort: (key: K) => void;
  align?: 'left' | 'right' | 'center';
}) {
  const isActive = activeKey === sortKey;
  return (
    <th
      onClick={() => onSort(sortKey)}
      className={`px-3 py-2.5 bg-cream-100/90 border-b border-r last:border-r-0 border-cream-200 font-extrabold text-[11px] uppercase tracking-wider text-ink select-none cursor-pointer hover:bg-cream-200/70 transition whitespace-nowrap ${
        align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
      }`}
    >
      <span
        className={`inline-flex items-center gap-1 ${
          align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : ''
        }`}
      >
        <span>{label}</span>
        {isActive ? (
          direction === 'asc' ? (
            <ArrowUp className="w-3 h-3 text-sage-700" />
          ) : (
            <ArrowDown className="w-3 h-3 text-sage-700" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 text-ink-soft opacity-60" />
        )}
      </span>
    </th>
  );
}

export interface TimePointSeries {
  label: string;
  value: number;
  secondaryValue?: number;
  projected?: boolean;
  hint?: string;
}

export function TimelineProjectionChart({
  title,
  subtitle,
  points,
  unit = '',
  primaryLabel = 'Histórico / Real',
  projectedLabel = 'Proyección estimada',
}: {
  title: string;
  subtitle?: string;
  points: TimePointSeries[];
  unit?: string;
  primaryLabel?: string;
  projectedLabel?: string;
}) {
  const maxVal = Math.max(1, ...points.map((p) => Math.max(p.value, p.secondaryValue || 0)));
  const svgW = 680;
  const svgH = 220;
  const padL = 44;
  const padR = 20;
  const padT = 24;
  const padB = 42;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const hasProjected = points.some((p) => p.projected);

  return (
    <div className="card-warm p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-base font-extrabold text-ink">{title}</h4>
          {subtitle && <p className="text-xs text-ink-muted mt-0.5">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-3 text-[11px] font-bold">
          <span className="inline-flex items-center gap-1.5 text-ink">
            <span className="w-3 h-3 rounded-sm bg-sage-600 inline-block" />
            {primaryLabel}
          </span>
          {hasProjected && (
            <span className="inline-flex items-center gap-1.5 text-amber-900">
              <span className="w-3 h-3 rounded-sm bg-amber-400 border border-amber-600 inline-block" />
              {projectedLabel}
            </span>
          )}
        </div>
      </div>

      {points.length === 0 ? (
        <div className="py-10 text-center text-xs text-ink-muted">
          Sin datos suficientes para graficar evolución temporal.
        </div>
      ) : (
        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full h-auto min-w-[440px]"
            role="img"
            aria-label={title}
          >
            {[0, 0.5, 1].map((step, i) => {
              const val = Math.round(step * maxVal);
              const y = padT + plotH - step * plotH;
              return (
                <g key={i}>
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
                    className="fill-ink-soft text-[10px] font-semibold"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {points.map((pt, idx) => {
              const slotW = plotW / points.length;
              const barW = Math.min(44, Math.max(14, slotW * 0.56));
              const x = padL + idx * slotW + (slotW - barW) / 2;
              const barH = Math.max(3, (pt.value / maxVal) * plotH);
              const y = padT + plotH - barH;

              return (
                <g key={`${pt.label}_${idx}`}>
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={barH}
                    rx="6"
                    fill={pt.projected ? '#F59E0B' : '#466B56'}
                    opacity={pt.projected ? 0.82 : 0.95}
                    stroke={pt.projected ? '#B45309' : 'none'}
                    strokeDasharray={pt.projected ? '3 2' : undefined}
                  />
                  <text
                    x={x + barW / 2}
                    y={Math.max(14, y - 6)}
                    textAnchor="middle"
                    className="fill-ink text-[10px] font-extrabold"
                  >
                    {Number.isInteger(pt.value) ? pt.value : pt.value.toFixed(1)}
                    {unit ? ` ${unit}` : ''}
                  </text>
                  <text
                    x={x + barW / 2}
                    y={padT + plotH + 18}
                    textAnchor="middle"
                    className="fill-ink-muted text-[10px] font-semibold"
                  >
                    {pt.label}
                  </text>
                  {pt.hint && (
                    <text
                      x={x + barW / 2}
                      y={padT + plotH + 31}
                      textAnchor="middle"
                      className="fill-ink-soft text-[9px]"
                    >
                      {pt.hint}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

export interface DistributionItem {
  label: string;
  value: number;
  helper?: string;
  tone?: 'sage' | 'amber' | 'terracotta' | 'slate';
}

export function DistributionBarsCard({
  title,
  subtitle,
  items,
  unit = '',
}: {
  title: string;
  subtitle?: string;
  items: DistributionItem[];
  unit?: string;
}) {
  const total = items.reduce((s, i) => s + i.value, 0) || 1;
  const maxVal = Math.max(1, ...items.map((i) => i.value));

  const barColors: Record<NonNullable<DistributionItem['tone']>, string> = {
    sage: 'bg-sage-600',
    amber: 'bg-amber-500',
    terracotta: 'bg-terracotta-500',
    slate: 'bg-ink-muted',
  };

  return (
    <div className="card-warm p-5 sm:p-6 space-y-4">
      <div>
        <h4 className="text-base font-extrabold text-ink">{title}</h4>
        {subtitle && <p className="text-xs text-ink-muted mt-0.5">{subtitle}</p>}
      </div>

      <div className="space-y-3">
        {items.map((item) => {
          const pct = Math.round((item.value / total) * 100);
          const widthPct = Math.max(4, Math.round((item.value / maxVal) * 100));
          const color = barColors[item.tone || 'sage'];

          return (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-ink">{item.label}</span>
                <span className="text-ink-muted">
                  <strong className="text-ink">
                    {item.value}
                    {unit ? ` ${unit}` : ''}
                  </strong>{' '}
                  ({pct}%)
                  {item.helper ? ` · ${item.helper}` : ''}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-cream-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${color}`}
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface FindingInsight {
  title: string;
  detail: string;
  tone: 'positive' | 'warning' | 'critical' | 'projection';
}

export function FindingsPanel({
  title = 'Hallazgos y Proyecciones en el Tiempo',
  findings,
}: {
  title?: string;
  findings: FindingInsight[];
}) {
  const meta: Record<
    FindingInsight['tone'],
    { bg: string; icon: React.ComponentType<{ className?: string }> }
  > = {
    positive: {
      bg: 'bg-sage-50 border-sage-200 text-sage-900',
      icon: CheckCircle2,
    },
    warning: {
      bg: 'bg-amber-50 border-amber-200 text-amber-950',
      icon: AlertTriangle,
    },
    critical: {
      bg: 'bg-terracotta-50 border-terracotta-200 text-terracotta-800',
      icon: AlertTriangle,
    },
    projection: {
      bg: 'bg-cream-50 border-cream-200 text-ink',
      icon: Sparkles,
    },
  };

  return (
    <div className="card-warm p-5 sm:p-6 space-y-3.5">
      <div className="flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-sage-700" />
        <h4 className="text-base font-extrabold text-ink">{title}</h4>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {findings.map((f, idx) => {
          const m = meta[f.tone];
          const Icon = m.icon;
          return (
            <div
              key={idx}
              className={`p-4 rounded-2xl border flex items-start gap-3 ${m.bg}`}
            >
              <Icon className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-xs font-extrabold">{f.title}</p>
                <p className="text-xs opacity-90 leading-relaxed">{f.detail}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
