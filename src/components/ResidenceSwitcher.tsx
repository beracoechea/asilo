import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, ChevronsUpDown, Search } from 'lucide-react';
import type { Tenant } from '../types';

interface ResidenceSwitcherProps {
  tenants: Tenant[];
  activeTenantId: string | null;
  onSelect: (tenantId: string) => void;
  /** Variante compacta para header móvil / barra superior */
  variant?: 'sidebar' | 'header';
}

/** Selector de residencias estilo Odoo (company switcher): limpio, con búsqueda */
export function ResidenceSwitcher({
  tenants,
  activeTenantId,
  onSelect,
  variant = 'header',
}: ResidenceSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  const active = tenants.find((t) => t.id === activeTenantId) || tenants[0] || null;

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
    if (!active) return null;
    return variant === 'header' ? (
      <div className="flex items-center gap-2 min-w-0">
        <Building2 className="w-4 h-4 text-sage-700 shrink-0" />
        <span className="font-bold text-ink text-sm sm:text-base truncate">{active.name}</span>
      </div>
    ) : (
      <p className="text-xs text-ink-muted mt-1 truncate">{active.name}</p>
    );
  }

  const isHeader = variant === 'header';

  return (
    <div ref={rootRef} className={`relative ${isHeader ? '' : 'w-full'}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Cambiar de residencia"
        className={
          isHeader
            ? 'inline-flex items-center gap-2 max-w-[220px] sm:max-w-xs px-2.5 py-1.5 rounded-xl hover:bg-cream-100 transition text-left'
            : 'w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-cream-50 border border-cream-200 hover:border-sage-300 transition text-left'
        }
      >
        <span className="min-w-0 flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-sage-100 text-sage-800 flex items-center justify-center shrink-0">
            <Building2 className="w-3.5 h-3.5" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-extrabold text-ink truncate leading-tight">
              {active?.name || 'Residencia'}
            </span>
            {!isHeader && active?.code && (
              <span className="block text-[10px] font-bold text-ink-soft uppercase tracking-wider">
                {active.code}
              </span>
            )}
          </span>
        </span>
        <ChevronsUpDown className="w-3.5 h-3.5 text-ink-soft shrink-0" />
      </button>

      {open && (
        <div
          className={`absolute z-50 mt-1.5 bg-white rounded-2xl border border-cream-200 shadow-warm-lg overflow-hidden ${
            isHeader ? 'right-0 w-72 sm:w-80' : 'left-0 right-0'
          }`}
        >
          <div className="px-3 pt-3 pb-2 border-b border-cream-100">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-ink-soft mb-2">
              Cambiar de residencia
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
          <ul role="listbox" className="max-h-64 overflow-y-auto py-1">
            {filtered.map((t) => {
              const activeItem = t.id === activeTenantId;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={activeItem}
                    onClick={() => {
                      onSelect(t.id);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition ${
                      activeItem ? 'bg-sage-50' : 'hover:bg-cream-50'
                    }`}
                  >
                    <span className="w-8 h-8 rounded-xl bg-sage-100 text-sage-800 flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-extrabold text-ink truncate">
                        {t.name}
                      </span>
                      <span className="block text-[11px] text-ink-muted truncate">
                        {t.code}
                        {t.address ? ` · ${t.address}` : ''}
                      </span>
                    </span>
                    {activeItem && <Check className="w-4 h-4 text-sage-700 shrink-0" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
