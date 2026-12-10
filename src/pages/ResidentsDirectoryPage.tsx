import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BedDouble,
  ChevronRight,
  Search,
  Stethoscope,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ResidentFormModal } from '../components/ResidentFormModal';
import type { ResidentStatus } from '../types';
import { MOBILITY_LABELS, calculateAge, getInitials } from '../utils/format';

export function ResidentsDirectoryPage() {
  const { residents, activeTenant, canEdit } = useApp();
  const navigate = useNavigate();

  const canCreateResident = canEdit('residents');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ResidentStatus>('all');
  const [showCreateModal, setShowCreateModal] = useState(false);

  const filteredResidents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return residents.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.fullName.toLowerCase().includes(q) ||
        (r.preferredName && r.preferredName.toLowerCase().includes(q)) ||
        r.roomNumber.toLowerCase().includes(q) ||
        r.diagnoses.some((d) => d.toLowerCase().includes(q)) ||
        r.allergies.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [residents, search, statusFilter]);

  const activeCount = residents.filter((r) => r.status === 'active').length;
  const hospitalizedCount = residents.filter((r) => r.status === 'hospitalized').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-ink tracking-tight">
            Directorio de Adultos Mayores
          </h2>
          <p className="text-sm text-ink-muted mt-0.5">
            {activeTenant?.name ? `${activeTenant.name} · ` : ''}
            {activeCount} residentes activos
            {hospitalizedCount > 0 ? ` · ${hospitalizedCount} en hospitalización` : ''}
          </p>
        </div>

        {canCreateResident && (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="btn-primary shrink-0"
          >
            <UserPlus className="w-5 h-5" />
            Registrar Adulto Mayor
          </button>
        )}
      </div>

      <div className="card-warm p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-5 h-5 text-ink-soft absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, habitación, diagnóstico o alergia..."
            className="input-warm pl-12"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
          {(
            [
              { key: 'all', label: 'Todos' },
              { key: 'active', label: 'En Sede' },
              { key: 'hospitalized', label: 'Hospitalizados' },
              { key: 'discharged', label: 'Egresos' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`min-h-[44px] px-4 rounded-2xl text-xs font-bold whitespace-nowrap transition ${
                statusFilter === tab.key
                  ? 'bg-sage-600 text-white shadow-sm'
                  : 'bg-cream-50 text-ink-muted hover:bg-cream-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filteredResidents.length === 0 ? (
        <div className="card-warm p-10 text-center">
          <p className="text-base font-bold text-ink">No se encontraron residentes con ese filtro.</p>
          <p className="text-sm text-ink-muted mt-1">
            Prueba con otro criterio o registra un nuevo adulto mayor.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredResidents.map((res) => {
            const accessCount =
              (res.familyAccessEmails?.length || 0) + (res.familyAccessPhones?.length || 0);
            return (
              <button
                key={res.id}
                type="button"
                onClick={() => navigate(`/residents/${res.id}`)}
                className="text-left card-warm p-5 hover:shadow-warm-lg hover:border-sage-300 transition-all flex items-start gap-4 group"
              >
                <div
                  className="w-14 h-14 rounded-2xl text-white font-extrabold text-lg flex items-center justify-center shrink-0 shadow-sm"
                  style={{ backgroundColor: res.avatarColor || '#466B56' }}
                >
                  {getInitials(res.fullName)}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-extrabold text-ink truncate">{res.fullName}</h3>
                    <ChevronRight className="w-5 h-5 text-ink-soft group-hover:text-sage-600 shrink-0 transition" />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-sage-50 text-sage-800 font-bold">
                      <BedDouble className="w-3.5 h-3.5" />
                      Hab. {res.roomNumber}
                      {res.bed ? `-${res.bed}` : ''}
                    </span>
                    <span>{calculateAge(res.birthDate)} años</span>
                    <span>• {MOBILITY_LABELS[res.mobilityLevel]}</span>
                  </div>

                  {res.diagnoses.length > 0 && (
                    <p className="text-xs text-ink-muted mt-2 truncate">
                      <Stethoscope className="w-3.5 h-3.5 inline mr-1 text-sage-600" />
                      {res.diagnoses.join(' · ')}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {res.allergies.length > 0 &&
                      res.allergies[0] !== 'Ninguna conocida' &&
                      res.allergies.map((al) => (
                        <span
                          key={al}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-terracotta-50 text-terracotta-700 text-[11px] font-bold"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          {al}
                        </span>
                      ))}
                    {accessCount > 0 && (
                      <span className="px-2 py-0.5 rounded-lg bg-cream-100 text-ink-muted text-[11px] font-semibold">
                        {accessCount} acceso(s) familiar(es)
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {showCreateModal && (
        <ResidentFormModal
          onClose={() => setShowCreateModal(false)}
          onSaved={(newId) => navigate(`/residents/${newId}`)}
        />
      )}
    </div>
  );
}
