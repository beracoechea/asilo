import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BedDouble,
  ChevronRight,
  Plus,
  Search,
  Stethoscope,
  UserPlus,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { saveResident } from '../services/firestore';
import type { MobilityLevel, ResidentStatus } from '../types';
import { MOBILITY_LABELS, calculateAge, getInitials } from '../utils/format';

const AVATAR_COLORS = ['#466B56', '#7A6A53', '#9C6B56', '#4E6E81', '#6E5A7A'];

export function ResidentsDirectoryPage() {
  const { activeTenantId, profile, residents } = useApp();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ResidentStatus>('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [saving, setSaving] = useState(false);

  // Formulario nuevo residente
  const [fullName, setFullName] = useState('');
  const [preferredName, setPreferredName] = useState('');
  const [birthDate, setBirthDate] = useState('1942-05-15');
  const [gender, setGender] = useState<'F' | 'M' | 'Otro'>('F');
  const [roomNumber, setRoomNumber] = useState('');
  const [bed, setBed] = useState('A');
  const [bloodType, setBloodType] = useState('O+');
  const [mobilityLevel, setMobilityLevel] = useState<MobilityLevel>('assisted');
  const [allergiesText, setAllergiesText] = useState('');
  const [diagnosesText, setDiagnosesText] = useState('');
  const [dietNotes, setDietNotes] = useState('Hiposódica balanceada');
  const [primaryDoctor, setPrimaryDoctor] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyRel, setEmergencyRel] = useState('Hijo(a)');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [monthlyFee, setMonthlyFee] = useState('19000');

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

  const handleCreateResident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setSaving(true);
    try {
      const color = AVATAR_COLORS[residents.length % AVATAR_COLORS.length];
      const newId = await saveResident(activeTenantId, {
        fullName: fullName.trim(),
        preferredName: preferredName.trim() || fullName.trim().split(' ')[0],
        birthDate,
        gender,
        roomNumber: roomNumber.trim(),
        bed: bed.trim(),
        admissionDate: new Date().toISOString().slice(0, 10),
        status: 'active',
        mobilityLevel,
        bloodType,
        allergies: allergiesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        diagnoses: diagnosesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        dietNotes: dietNotes.trim(),
        primaryDoctor: primaryDoctor.trim() || 'Médico Geriatra de Guardia',
        insuranceInfo: 'Particular',
        emergencyContacts: emergencyName.trim()
          ? [
              {
                name: emergencyName.trim(),
                relationship: emergencyRel.trim(),
                phone: emergencyPhone.trim(),
                isPrimary: true,
              },
            ]
          : [],
        familyUserIds: [],
        monthlyFee: Number(monthlyFee) || 18500,
        avatarColor: color,
      });
      setShowCreateModal(false);
      navigate(`/residents/${newId}`);
    } finally {
      setSaving(false);
    }
  };

  const activeCount = residents.filter((r) => r.status === 'active').length;
  const hospitalizedCount = residents.filter((r) => r.status === 'hospitalized').length;

  return (
    <div className="space-y-6">
      {/* Encabezado y botón Nuevo Ingreso */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-ink tracking-tight">
            Directorio de Adultos Mayores
          </h2>
          <p className="text-sm text-ink-muted mt-0.5">
            {activeCount} residentes activos en piso
            {hospitalizedCount > 0 ? ` · ${hospitalizedCount} en hospitalización` : ''}
          </p>
        </div>

        {(profile?.role === 'admin' || profile?.role === 'staff') && (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="btn-primary shrink-0"
          >
            <UserPlus className="w-5 h-5" />
            Nuevo Residente
          </button>
        )}
      </div>

      {/* Buscador y Filtros */}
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

      {/* Lista de Residentes */}
      {filteredResidents.length === 0 ? (
        <div className="card-warm p-10 text-center">
          <p className="text-base font-bold text-ink">No se encontraron residentes con ese filtro.</p>
          <p className="text-sm text-ink-muted mt-1">
            Prueba con otro criterio o registra un nuevo ingreso geriátrico.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredResidents.map((res) => (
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
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="text-base font-extrabold text-ink truncate">
                      {res.fullName}
                    </h3>
                  </div>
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

                {res.allergies.length > 0 && res.allergies[0] !== 'Ninguna conocida' && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {res.allergies.map((al) => (
                      <span
                        key={al}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-terracotta-50 text-terracotta-700 text-[11px] font-bold"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        {al}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Modal de Alta de Residente */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl max-h-[92vh] overflow-y-auto p-6 sm:p-7 shadow-warm-lg">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-xl font-extrabold text-ink">Nuevo Ingreso Residencial</h3>
                <p className="text-xs text-ink-muted">Ficha clínica base y contacto familiar</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-2 rounded-xl hover:bg-cream-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateResident} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="label-warm">Nombre completo</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. María Guadalupe Herrera"
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Nombre preferido</label>
                  <input
                    type="text"
                    value={preferredName}
                    onChange={(e) => setPreferredName(e.target.value)}
                    placeholder="Ej. Doña Lupita"
                    className="input-warm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="col-span-2">
                  <label className="label-warm">Fecha de nacimiento</label>
                  <input
                    type="date"
                    required
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Sexo</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as 'F' | 'M' | 'Otro')}
                    className="input-warm"
                  >
                    <option value="F">Femenino</option>
                    <option value="M">Masculino</option>
                    <option value="Otro">Otro</option>
                  </select>
                </div>
                <div>
                  <label className="label-warm">Tipo sangre</label>
                  <input
                    type="text"
                    value={bloodType}
                    onChange={(e) => setBloodType(e.target.value)}
                    className="input-warm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label-warm">Habitación</label>
                  <input
                    type="text"
                    required
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                    placeholder="104"
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Cama</label>
                  <input
                    type="text"
                    value={bed}
                    onChange={(e) => setBed(e.target.value)}
                    className="input-warm"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="label-warm">Movilidad</label>
                  <select
                    value={mobilityLevel}
                    onChange={(e) => setMobilityLevel(e.target.value as MobilityLevel)}
                    className="input-warm"
                  >
                    <option value="independent">Independiente</option>
                    <option value="assisted">Marcha asistida</option>
                    <option value="wheelchair">Silla de ruedas</option>
                    <option value="bedridden">En cama</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-warm">Alergias (separar con coma)</label>
                  <input
                    type="text"
                    value={allergiesText}
                    onChange={(e) => setAllergiesText(e.target.value)}
                    placeholder="Penicilina, Aspirina"
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Diagnósticos principales</label>
                  <input
                    type="text"
                    value={diagnosesText}
                    onChange={(e) => setDiagnosesText(e.target.value)}
                    placeholder="Hipertensión, Diabetes T2"
                    className="input-warm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label-warm">Médico tratante</label>
                  <input
                    type="text"
                    value={primaryDoctor}
                    onChange={(e) => setPrimaryDoctor(e.target.value)}
                    placeholder="Dr. Arturo Méndez"
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">Mensualidad base (MXN)</label>
                  <input
                    type="number"
                    value={monthlyFee}
                    onChange={(e) => setMonthlyFee(e.target.value)}
                    className="input-warm"
                  />
                </div>
              </div>

              <div>
                <label className="label-warm">Indicaciones de dieta</label>
                <input
                  type="text"
                  value={dietNotes}
                  onChange={(e) => setDietNotes(e.target.value)}
                  className="input-warm"
                />
              </div>

              <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200 space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                  Contacto Primario de Emergencia
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    placeholder="Nombre del familiar"
                    value={emergencyName}
                    onChange={(e) => setEmergencyName(e.target.value)}
                    className="input-warm bg-white"
                  />
                  <input
                    type="text"
                    placeholder="Parentesco"
                    value={emergencyRel}
                    onChange={(e) => setEmergencyRel(e.target.value)}
                    className="input-warm bg-white"
                  />
                  <input
                    type="tel"
                    placeholder="Teléfono"
                    value={emergencyPhone}
                    onChange={(e) => setEmergencyPhone(e.target.value)}
                    className="input-warm bg-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={saving} className="btn-primary">
                  <Plus className="w-4 h-4" />
                  {saving ? 'Guardando...' : 'Guardar Ficha Clínica'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
