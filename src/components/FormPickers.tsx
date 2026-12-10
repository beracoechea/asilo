import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Search, X } from 'lucide-react';
import type { Resident } from '../types';
import { getInitials } from '../utils/format';

interface SearchableResidentPickerProps {
  residents: Resident[];
  value: string;
  onChange: (residentId: string) => void;
  label?: string;
  disabled?: boolean;
  placeholder?: string;
  required?: boolean;
}

/** Picker buscable estilo Odoo many2one: eficiente con decenas/cientos de adultos mayores */
export function SearchableResidentPicker({
  residents,
  value,
  onChange,
  label = 'Adulto Mayor',
  disabled = false,
  placeholder = 'Buscar por nombre o habitación...',
  required = false,
}: SearchableResidentPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const uniqueResidents = useMemo(() => {
    const seen = new Set<string>();
    return residents.filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
  }, [residents]);

  const selected = uniqueResidents.find((r) => r.id === value) || null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return uniqueResidents;
    return uniqueResidents.filter((r) => {
      return (
        r.fullName.toLowerCase().includes(q) ||
        (r.preferredName || '').toLowerCase().includes(q) ||
        r.roomNumber.toLowerCase().includes(q) ||
        (r.bed || '').toLowerCase().includes(q)
      );
    });
  }, [uniqueResidents, query]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      {label && <label className="label-warm">{label}</label>}
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`input-warm w-full flex items-center justify-between gap-2 text-left font-bold ${
          disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <span className="min-w-0 flex items-center gap-2.5 truncate">
          {selected ? (
            <>
              <span
                className="w-7 h-7 rounded-lg text-white text-[11px] font-extrabold flex items-center justify-center shrink-0"
                style={{ backgroundColor: selected.avatarColor || '#466B56' }}
              >
                {getInitials(selected.fullName)}
              </span>
              <span className="truncate">
                Hab. {selected.roomNumber}
                {selected.bed ? `-${selected.bed}` : ''} · {selected.fullName}
              </span>
            </>
          ) : (
            <span className="text-ink-soft font-semibold">Selecciona un adulto mayor...</span>
          )}
        </span>
        <ChevronsUpDown className="w-4 h-4 text-ink-soft shrink-0" />
      </button>

      {/* Campo oculto para validación HTML required en formularios */}
      {required && (
        <input
          tabIndex={-1}
          aria-hidden
          required
          value={value || ''}
          onChange={() => {}}
          className="sr-only absolute opacity-0 pointer-events-none"
        />
      )}

      {open && (
        <div className="absolute z-50 mt-1.5 left-0 right-0 sm:min-w-[340px] bg-white rounded-2xl border border-cream-200 shadow-warm-lg overflow-hidden">
          <div className="p-2.5 border-b border-cream-100">
            <div className="relative">
              <Search className="w-4 h-4 text-ink-soft absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholder}
                className="w-full pl-9 pr-9 py-2.5 rounded-xl bg-cream-50 border border-cream-200 text-sm font-semibold text-ink focus:outline-none focus:border-sage-600"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-ink-soft hover:text-ink"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <p className="text-[11px] text-ink-soft mt-1.5 px-1">
              {filtered.length} de {uniqueResidents.length} residentes
            </p>
          </div>

          <ul role="listbox" className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-4 py-6 text-center text-xs text-ink-muted">
                Sin coincidencias. Prueba con habitación o apellido.
              </li>
            ) : (
              filtered.map((r) => {
                const active = r.id === value;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onChange(r.id);
                        setOpen(false);
                        setQuery('');
                      }}
                      className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition ${
                        active ? 'bg-sage-50' : 'hover:bg-cream-50'
                      }`}
                    >
                      <span
                        className="w-9 h-9 rounded-xl text-white text-xs font-extrabold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: r.avatarColor || '#466B56' }}
                      >
                        {getInitials(r.fullName)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-extrabold text-ink truncate">
                          {r.fullName}
                        </span>
                        <span className="block text-[11px] text-ink-muted truncate">
                          Hab. {r.roomNumber}
                          {r.bed ? ` · Cama ${r.bed}` : ''}
                          {r.preferredName ? ` · ${r.preferredName}` : ''}
                        </span>
                      </span>
                      {active && <Check className="w-4 h-4 text-sage-700 shrink-0" />}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

interface ScheduleTimesEditorProps {
  value: string[];
  onChange: (times: string[]) => void;
  label?: string;
  hint?: string;
}

/** Horarios individuales (uno por casilla) para evitar confusiones con comas */
export function ScheduleTimesEditor({
  value,
  onChange,
  label = 'Horarios programados',
  hint = 'Cada casilla es un horario distinto en el que se pronostica administrar la dosis.',
}: ScheduleTimesEditorProps) {
  const times = value.length > 0 ? value : [''];

  const updateAt = (idx: number, next: string) => {
    const copy = [...times];
    copy[idx] = next;
    onChange(copy);
  };

  const addSlot = () => {
    onChange([...times.filter((t) => t.trim()), '']);
  };

  const removeAt = (idx: number) => {
    const next = times.filter((_, i) => i !== idx);
    onChange(next.length ? next : ['']);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="label-warm !mb-0">{label}</label>
        <button
          type="button"
          onClick={addSlot}
          className="text-[11px] font-extrabold text-sage-700 hover:underline"
        >
          + Agregar horario
        </button>
      </div>
      {hint && <p className="text-[11px] text-ink-muted -mt-1">{hint}</p>}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {times.map((t, idx) => (
          <div key={idx} className="relative">
            <input
              type="time"
              value={t}
              onChange={(e) => updateAt(idx, e.target.value)}
              className="input-warm !min-h-[44px] pr-9 font-bold"
            />
            {times.length > 1 && (
              <button
                type="button"
                onClick={() => removeAt(idx)}
                title="Quitar horario"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-ink-soft hover:text-terracotta-600 hover:bg-terracotta-50"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
