import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, ChevronsUpDown, Layers, Search } from 'lucide-react';
import type { Tenant } from '../types';

interface ResidenceSwitcherProps {
  tenants: Tenant[];
  /** Residencias activas en el concentrado (selección múltiple) */
  activeTenantIds: string[];
  onToggle: (tenantId: string) => void;
  onSelectAll?: () => void;
  onSelectOnly?: (tenantId: string) => void;
  /** Variante compacta para header móvil / barra superior */
  variant?: 'sidebar' | 'header';
}

/** Selector multi-residencia estilo Odoo: varias sedes activas a la vez con checkbox */
export function ResidenceSwitcher({
  tenants,
  activeTenantIds,
  onToggle,
  onSelectAll,
  onSelectOnly,
  variant = 'header',
}: ResidenceSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  const selectedSet = useMemo(() => new Set(activeTenantIds), [activeTenantIds]);
  const selectedTenants = useMemo(
    () => tenants.filter((t) => selectedSet.has(t.id)),
    [tenants, selectedSet]
  );
  const allSelected = tenants.length > 1 && selectedTenants.length === tenants.length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tenants;
    return tenants.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q) ||
        (t.address || '').toLowerCase().includes(q)
    );
  }, [tenants, query]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  if (tenants.length <= 1) {
    const only = tenants[0];
    if (!only) return null;
    return variant === 'header' ? (
      <div className="flex items-center gap-2 min-w-0">
        <Building2 className="w-4 h-4 text-sage-700 shrink-0" />
        <span className="font-bold text-ink text-sm sm:text-base truncate">{only.name}</span>
      </div>
    ) : (
      <p className="text-xs text-ink-muted mt-1 truncate">{only.name}</p>
    );
  }

  const isHeader = variant === 'header';
  const label =
    selectedTenants.length === 0
      ? 'Residencias'
      : selectedTenants.length === 1
        ? selectedTenants[0].name
        : allSelected
          ? 'Todas las residencias'
          : `${selectedTenants.length} residencias`;
  const subLabel =
    selectedTenants.length <= 1
      ? selectedTenants[0]?.code
      : selectedTenants.map((t) => t.code).join(' · ');

  return (
    <div ref={rootRef} className={`relative ${isHeader ? '' : 'w-full'}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Seleccionar residencias activas"
        className={
          isHeader
            ? 'inline-flex items-center gap-2 max-w-[260px] sm:max-w-sm px-2.5 py-1.5 rounded-xl hover:bg-cream-100 transition text-left'
            : 'w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-cream-50 border border-cream-200 hover:border-sage-300 transition text-left'
        }
      >
        <span className="min-w-0 flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-sage-100 text-sage-800 flex items-center justify-center shrink-0">
            {selectedTenants.length > 1 ? (
              <Layers className="w-3.5 h-3.5" />
            ) : (
              <Building2 className="w-3.5 h-3.5" />
            )}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-extrabold text-ink truncate leading-tight">
              {label}
            </span>
            {!isHeader && subLabel && (
              <span className="block text-[10px] font-bold text-ink-soft uppercase tracking-wider truncate">
                {subLabel}
              </span>
            )}
          </span>
        </span>
        <ChevronsUpDown className="w-3.5 h-3.5 text-ink-soft shrink-0" />
      </button>

      {open && (
        <div
          className={`absolute z-50 mt-1.5 bg-white rounded-2xl border border-cream-200 shadow-warm-lg overflow-hidden ${
            isHeader ? 'right-0 w-80 sm:w-[22rem]' : 'left-0 right-0'
          }`}
        >
          <div className="px-3 pt-3 pb-2 border-b border-cream-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-ink-soft">
                Residencias activas
              </p>
              {onSelectAll && (
                <button
                  type="button"
                  onClick={onSelectAll}
                  className="text-[11px] font-extrabold text-sage-700 hover:text-sage-900"
                >
                  {allSelected ? 'Todas activas' : 'Activar todas'}
                </button>
              )}
            </div>
            <p className="text-[11px] text-ink-muted leading-snug">
              Marca varias sedes para ver el concentrado. Debe quedar al menos una activa.
            </p>
            {tenants.length > 4 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-soft absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar residencia..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-cream-50 border border-cream-200 text-xs font-semibold focus:outline-none focus:border-sage-600"
                />
              </div>
            )}
          </div>

          <ul role="listbox" aria-multiselectable="true" className="max-h-72 overflow-y-auto py-1">
            {filtered.map((t) => {
              const checked = selectedSet.has(t.id);
              return (
                <li key={t.id} role="option" aria-selected={checked}>
                  <button
                    type="button"
                    onClick={() => onToggle(t.id)}
                    onDoubleClick={() => onSelectOnly?.(t.id)}
                    title="Clic: activar/desactivar · Doble clic: solo esta"
                    className={`w-full flex items-stretch text-left transition ${
                      checked ? 'bg-sage-50/80' : 'hover:bg-cream-50'
                    }`}
                  >
                    <span className="w-11 shrink-0 flex items-center justify-center border-r border-cream-100">
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center transition ${
                          checked
                            ? 'bg-sage-600 border-sage-600 text-white'
                            : 'bg-white border-cream-300 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={3} />
                      </span>
                    </span>
                    <span className="min-w-0 flex-1 px-3 py-2.5">
                      <span className="block text-sm font-extrabold text-ink truncate">
                        {t.name}
                      </span>
                      <span className="block text-[11px] text-ink-muted truncate">
                        {t.code}
                        {t.address ? ` · ${t.address}` : ''}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 && (
              <li className="px-3 py-4 text-xs text-ink-muted text-center">
                Sin coincidencias
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
