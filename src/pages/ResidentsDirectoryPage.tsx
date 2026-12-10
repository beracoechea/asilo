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
import { ResidentFormModal } from '../components/ResidentFormModal';
import type { ResidentStatus } from '../types';
import {
  MOBILITY_LABELS,
  calculateAge,
  formatCurrency,
  getInitials,
} from '../utils/format';

type ResidentSortKey =
  | 'room'
  | 'name'
  | 'age'
  | 'mobility'
  | 'doctor'
  | 'fee'
  | 'admission'
  | 'status';

const STATUS_LABELS: Record<ResidentStatus, string> = {
  active: 'En Sede',
  hospitalized: 'Hospitalizado',
  discharged: 'Egreso',
};

export function ResidentsDirectoryPage() {
  const { residents, activeTenant, canEdit } = useApp();
  const navigate = useNavigate();

  const canCreateResident = canEdit('residents');
  const [displayMode, setDisplayMode] = useViewDisplayMode('residents_directory', 'cards');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ResidentStatus>('all');
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [sortKey, setSortKey] = useState<ResidentSortKey>('room');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const handleSort = (key: ResidentSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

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

  const sortedResidents = useMemo(() => {
    const factor = sortDir === 'asc' ? 1 : -1;
    return [...filteredResidents].sort((a, b) => {
      switch (sortKey) {
        case 'room':
          return (
            factor *
            a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true })
          );
        case 'name':
          return factor * a.fullName.localeCompare(b.fullName);
        case 'age':
          return factor * (calculateAge(a.birthDate) - calculateAge(b.birthDate));
        case 'mobility':
          return factor * MOBILITY_LABELS[a.mobilityLevel].localeCompare(MOBILITY_LABELS[b.mobilityLevel]);
        case 'doctor':
          return factor * (a.primaryDoctor || '').localeCompare(b.primaryDoctor || '');
        case 'fee':
          return factor * ((a.monthlyFee || 0) - (b.monthlyFee || 0));
        case 'admission':
          return factor * (a.admissionDate || '').localeCompare(b.admissionDate || '');
        case 'status':
          return factor * a.status.localeCompare(b.status);
      }
    });
  }, [filteredResidents, sortKey, sortDir]);

  const activeCount = residents.filter((r) => r.status === 'active').length;
  const hospitalizedCount = residents.filter((r) => r.status === 'hospitalized').length;

  // Métricos, distribuciones y proyecciones en el tiempo
  const metricsData = useMemo(() => {
    const capacity = activeTenant?.capacity || 32;
    const activeList = residents.filter((r) => r.status !== 'discharged');

    // Serie histórica de ocupación por trimestre/mes de ingreso + 3 meses proyectados
    const now = new Date();
    const timeline: TimePointSeries[] = [];
    for (let offset = -3; offset <= 2; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const label = d.toLocaleDateString('es-MX', { month: 'short', year: '2-digit' });
      if (offset <= 0) {
        const endOfMonthIso = new Date(d.getFullYear(), d.getMonth() + 1, 0)
          .toISOString()
          .slice(0, 10);
        const countUntilMonth = activeList.filter(
          (r) => !r.admissionDate || r.admissionDate <= endOfMonthIso
        ).length;
        timeline.push({
          label,
          value: countUntilMonth,
          projected: false,
          hint: `${Math.round((countUntilMonth / capacity) * 100)}% cap.`,
        });
      } else {
        // Proyección conservadora de crecimiento neto (+1 ingreso/mes hasta tope de capacidad)
        const projectedVal = Math.min(capacity, activeList.length + offset);
        timeline.push({
          label,
          value: projectedVal,
          projected: true,
          hint: `Proy. ${Math.round((projectedVal / capacity) * 100)}%`,
        });
      }
    }

    const mobilityItems = [
      {
        label: 'Marcha independiente',
        value: filteredResidents.filter((r) => r.mobilityLevel === 'independent').length,
        tone: 'sage' as const,
      },
      {
        label: 'Marcha asistida / bastón / andadera',
        value: filteredResidents.filter((r) => r.mobilityLevel === 'assisted').length,
        tone: 'amber' as const,
      },
      {
        label: 'Silla de ruedas',
        value: filteredResidents.filter((r) => r.mobilityLevel === 'wheelchair').length,
        tone: 'amber' as const,
      },
      {
        label: 'Cuidados en cama',
        value: filteredResidents.filter((r) => r.mobilityLevel === 'bedridden').length,
        tone: 'terracotta' as const,
      },
    ];

    const ageBuckets = [
      {
        label: 'Menores de 75 años',
        value: filteredResidents.filter((r) => calculateAge(r.birthDate) < 75).length,
        tone: 'sage' as const,
      },
      {
        label: '75 a 84 años',
        value: filteredResidents.filter((r) => {
          const a = calculateAge(r.birthDate);
          return a >= 75 && a <= 84;
        }).length,
        tone: 'sage' as const,
      },
      {
        label: '85 a 94 años',
        value: filteredResidents.filter((r) => {
          const a = calculateAge(r.birthDate);
          return a >= 85 && a <= 94;
        }).length,
        tone: 'amber' as const,
      },
      {
        label: '95 años o más',
        value: filteredResidents.filter((r) => calculateAge(r.birthDate) >= 95).length,
        tone: 'terracotta' as const,
      },
    ];

    const avgAge = filteredResidents.length
      ? Math.round(
          filteredResidents.reduce((s, r) => s + calculateAge(r.birthDate), 0) /
            filteredResidents.length
        )
      : 0;

    const withoutFamilyAccess = activeList.filter(
      (r) =>
        (r.familyAccessEmails?.length || 0) === 0 &&
        (r.familyAccessPhones?.length || 0) === 0 &&
        (r.familyUserIds?.length || 0) === 0
    );

    const withAllergies = activeList.filter(
      (r) => r.allergies.length > 0 && r.allergies[0] !== 'Ninguna conocida'
    );

    const monthlyPadrónRevenue = activeList.reduce((s, r) => s + (r.monthlyFee || 0), 0);

    const findings: FindingInsight[] = [
      {
        title: `Ocupación actual: ${activeList.length} de ${capacity} plazas (${Math.round(
          (activeList.length / capacity) * 100
        )}%)`,
        detail: `Quedan ${Math.max(
          0,
          capacity - activeList.length
        )} habitaciones/camas disponibles en ${
          activeTenant?.name || 'la residencia'
        }. Edad promedio del padrón: ${avgAge} años.`,
        tone: activeList.length / capacity >= 0.9 ? 'warning' : 'positive',
      },
      {
        title: `Proyección financiera mensual del padrón: ${formatCurrency(
          monthlyPadrónRevenue,
          activeTenant?.settings?.currency
        )}`,
        detail: `Proyección trimestral estimada a padrón constante: ${formatCurrency(
          monthlyPadrónRevenue * 3,
          activeTenant?.settings?.currency
        )}.`,
        tone: 'projection',
      },
      {
        title:
          withoutFamilyAccess.length === 0
            ? '100% de residentes con familiar vinculado'
            : `${withoutFamilyAccess.length} residente(s) sin correo/celular familiar registrado`,
        detail:
          withoutFamilyAccess.length === 0
            ? 'Todos los adultos mayores activos cuentan con acceso configurado al Apartado del Paciente.'
            : `Pendientes de vincular: ${withoutFamilyAccess
                .slice(0, 3)
                .map((r) => r.preferredName || r.fullName)
                .join(', ')}.`,
        tone: withoutFamilyAccess.length > 0 ? 'warning' : 'positive',
      },
      {
        title: `Vigilancia de alergias farmacológicas: ${withAllergies.length} residente(s)`,
        detail:
          withAllergies.length > 0
            ? `${Math.round(
                (withAllergies.length / Math.max(1, activeList.length)) * 100
              )}% de la población presenta alergias documentadas que requieren doble verificación en Kardex.`
            : 'Sin alergias medicamentosas críticas reportadas actualmente.',
        tone: withAllergies.length > 0 ? 'critical' : 'positive',
      },
    ];

    return { timeline, mobilityItems, ageBuckets, findings };
  }, [residents, filteredResidents, activeTenant]);

  const handleExportExcel = () => {
    exportRowsToCsv(
      `residentes_${activeTenant?.code || 'asilo'}_${new Date().toISOString().slice(0, 10)}`,
      [
        'Habitación',
        'Cama',
        'Nombre Completo',
        'Nombre Preferido',
        'Edad',
        'Sexo',
        'Tipo Sangre',
        'Movilidad',
        'Diagnósticos',
        'Alergias',
        'Médico Tratante',
        'Mensualidad MXN',
        'Correos Familiares',
        'Teléfonos Familiares',
        'Fecha Ingreso',
        'Estatus',
      ],
      sortedResidents.map((r) => [
        r.roomNumber,
        r.bed || '',
        r.fullName,
        r.preferredName || '',
        calculateAge(r.birthDate),
        r.gender,
        r.bloodType,
        MOBILITY_LABELS[r.mobilityLevel],
        r.diagnoses.join('; '),
        r.allergies.join('; '),
        r.primaryDoctor,
        r.monthlyFee,
        (r.familyAccessEmails || []).join('; '),
        (r.familyAccessPhones || []).join('; '),
        r.admissionDate,
        STATUS_LABELS[r.status],
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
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

        <div className="flex flex-wrap items-center gap-2.5">
          <DisplayModeToggle mode={displayMode} onChange={setDisplayMode} />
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
      </div>

      {/* Barra de búsqueda y filtro de estatus */}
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

      {/* MODO 1: TARJETAS (CARDS) */}
      {displayMode === 'cards' &&
        (filteredResidents.length === 0 ? (
          <div className="card-warm p-10 text-center">
            <p className="text-base font-bold text-ink">
              No se encontraron residentes con ese filtro.
            </p>
            <p className="text-sm text-ink-muted mt-1">
              Prueba con otro criterio o registra un nuevo adulto mayor.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredResidents.map((res) => {
              const accessCount =
                (res.familyAccessEmails?.length || 0) +
                (res.familyAccessPhones?.length || 0);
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
                      <h3 className="text-base font-extrabold text-ink truncate">
                        {res.fullName}
                      </h3>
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
        ))}

      {/* MODO 2: LISTA RÁPIDA TIPO EXCEL */}
      {displayMode === 'table' && (
        <ExcelTableCard
          title="Padrón General de Adultos Mayores"
          subtitle="Haz clic en cualquier columna para ordenar o en una fila para abrir el expediente clínico."
          rowCount={sortedResidents.length}
          onExportCsv={handleExportExcel}
        >
          <thead>
            <tr>
              <SortableHeader
                label="Hab."
                sortKey="room"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Adulto Mayor"
                sortKey="name"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Edad / Sangre"
                sortKey="age"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Movilidad"
                sortKey="mobility"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <th className="px-3 py-2.5 bg-cream-100/90 border-b border-r border-cream-200 font-extrabold text-[11px] uppercase tracking-wider text-ink">
                Diagnósticos / Alergias
              </th>
              <SortableHeader
                label="Médico"
                sortKey="doctor"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Mensualidad"
                sortKey="fee"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
                align="right"
              />
              <SortableHeader
                label="Ingreso"
                sortKey="admission"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Estatus"
                sortKey="status"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200/80">
            {sortedResidents.map((r, idx) => (
              <tr
                key={r.id}
                onClick={() => navigate(`/residents/${r.id}`)}
                className={`cursor-pointer transition hover:bg-sage-50/70 ${
                  idx % 2 === 1 ? 'bg-cream-50/40' : 'bg-white'
                }`}
              >
                <td className="px-3 py-2.5 border-r border-cream-100 font-extrabold text-sage-800 whitespace-nowrap">
                  {r.roomNumber}
                  {r.bed ? `-${r.bed}` : ''}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 font-bold text-ink whitespace-nowrap">
                  {r.fullName}
                  {r.preferredName ? (
                    <span className="text-ink-muted font-normal ml-1">
                      ({r.preferredName})
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-ink whitespace-nowrap">
                  {calculateAge(r.birthDate)} años · <strong>{r.bloodType}</strong>
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-ink-muted whitespace-nowrap">
                  {MOBILITY_LABELS[r.mobilityLevel]}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 max-w-[260px]">
                  <p className="truncate text-ink">{r.diagnoses.join(', ') || '—'}</p>
                  {r.allergies.length > 0 && r.allergies[0] !== 'Ninguna conocida' && (
                    <p className="text-[11px] font-bold text-terracotta-600 truncate">
                      Alergia: {r.allergies.join(', ')}
                    </p>
                  )}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-ink-muted whitespace-nowrap">
                  {r.primaryDoctor}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-right font-bold text-ink whitespace-nowrap">
                  {formatCurrency(r.monthlyFee, activeTenant?.settings?.currency)}
                </td>
                <td className="px-3 py-2.5 border-r border-cream-100 text-ink-muted whitespace-nowrap">
                  {r.admissionDate}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                      r.status === 'active'
                        ? 'bg-sage-100 text-sage-800'
                        : r.status === 'hospitalized'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-cream-200 text-ink-muted'
                    }`}
                  >
                    {STATUS_LABELS[r.status]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </ExcelTableCard>
      )}

      {/* MODO 3: MÉTRICOS, HALLAZGOS Y PROYECCIONES EN EL TIEMPO */}
      {displayMode === 'metrics' && (
        <div className="space-y-5">
          <TimelineProjectionChart
            title="Evolución de Ocupación y Proyección de Plazas"
            subtitle="Censo histórico acumulado por mes de ingreso y proyección de ocupación a próximos meses."
            points={metricsData.timeline}
            unit="res."
            primaryLabel="Censo registrado"
            projectedLabel="Proyección estimada"
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <DistributionBarsCard
              title="Grado de Movilidad y Dependencia Funcional"
              subtitle="Carga asistencial de enfermería según autonomía motora."
              items={metricsData.mobilityItems}
              unit="res."
            />
            <DistributionBarsCard
              title="Pirámide Etaria de Residentes"
              subtitle="Distribución demográfica por rangos de edad."
              items={metricsData.ageBuckets}
              unit="res."
            />
          </div>

          <FindingsPanel
            title="Hallazgos Clínicos y Proyecciones del Padrón"
            findings={metricsData.findings}
          />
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
