import React, { useState } from 'react';
import { Building2, Check, Mail, Plus, Smartphone, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { normalizePhoneE164, saveResident } from '../services/firestore';
import type { MobilityLevel, Resident } from '../types';

const AVATAR_COLORS = ['#466B56', '#7A6A53', '#9C6B56', '#4E6E81', '#6E5A7A'];

interface ResidentFormModalProps {
  existingResident?: Resident;
  onClose: () => void;
  onSaved?: (residentId: string, assignedTenantId: string) => void;
}

export function ResidentFormModal({
  existingResident,
  onClose,
  onSaved,
}: ResidentFormModalProps) {
  const { tenants, activeTenantId, profile, residents, selectTenant } = useApp();

  const defaultTenantId =
    existingResident?.tenantId ||
    (tenants.length === 1 ? tenants[0].id : activeTenantId || tenants[0]?.id || '');

  const [assignedTenantId, setAssignedTenantId] = useState<string>(defaultTenantId);
  const [fullName, setFullName] = useState(existingResident?.fullName || '');
  const [preferredName, setPreferredName] = useState(existingResident?.preferredName || '');
  const [birthDate, setBirthDate] = useState(existingResident?.birthDate || '1942-05-15');
  const [gender, setGender] = useState<'F' | 'M' | 'Otro'>(existingResident?.gender || 'F');
  const [roomNumber, setRoomNumber] = useState(existingResident?.roomNumber || '');
  const [bed, setBed] = useState(existingResident?.bed || 'A');
  const [bloodType, setBloodType] = useState(existingResident?.bloodType || 'O+');
  const [mobilityLevel, setMobilityLevel] = useState<MobilityLevel>(
    existingResident?.mobilityLevel || 'assisted'
  );
  const [allergiesText, setAllergiesText] = useState(
    existingResident?.allergies?.join(', ') || ''
  );
  const [diagnosesText, setDiagnosesText] = useState(
    existingResident?.diagnoses?.join(', ') || ''
  );
  const [dietNotes, setDietNotes] = useState(
    existingResident?.dietNotes || 'Hiposódica balanceada'
  );
  const [primaryDoctor, setPrimaryDoctor] = useState(existingResident?.primaryDoctor || '');
  const [monthlyFee, setMonthlyFee] = useState(String(existingResident?.monthlyFee || 19000));

  const primaryContact = existingResident?.emergencyContacts?.[0];
  const [emergencyName, setEmergencyName] = useState(primaryContact?.name || '');
  const [emergencyRel, setEmergencyRel] = useState(primaryContact?.relationship || 'Hijo(a)');
  const [emergencyPhone, setEmergencyPhone] = useState(primaryContact?.phone || '');

  // Correos y Teléfonos autorizados para el Apartado del Paciente
  const [familyEmails, setFamilyEmails] = useState<string[]>(
    existingResident?.familyAccessEmails || []
  );
  const [emailDraft, setEmailDraft] = useState('');

  const [familyPhones, setFamilyPhones] = useState<string[]>(
    existingResident?.familyAccessPhones || []
  );
  const [phoneCountry, setPhoneCountry] = useState('+52');
  const [phoneDraft, setPhoneDraft] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addEmailChip = () => {
    const clean = emailDraft.trim().toLowerCase();
    if (!clean) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setError('Ingresa un correo electrónico válido (ej. familiar@gmail.com).');
      return;
    }
    setError(null);
    if (!familyEmails.includes(clean)) {
      setFamilyEmails((prev) => [...prev, clean]);
    }
    setEmailDraft('');
  };

  const addPhoneChip = () => {
    const normalized = normalizePhoneE164(phoneCountry, phoneDraft);
    if (!normalized || normalized.length < 11) {
      setError('Ingresa un número celular válido de al menos 10 dígitos.');
      return;
    }
    setError(null);
    if (!familyPhones.includes(normalized)) {
      setFamilyPhones((prev) => [...prev, normalized]);
    }
    setPhoneDraft('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !assignedTenantId) return;

    // Capturar también cualquier correo o teléfono escrito que no se haya pulsado "+ Agregar"
    const finalEmails = [...familyEmails];
    if (emailDraft.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailDraft.trim())) {
      const ce = emailDraft.trim().toLowerCase();
      if (!finalEmails.includes(ce)) finalEmails.push(ce);
    }

    const finalPhones = [...familyPhones];
    if (phoneDraft.trim()) {
      const cp = normalizePhoneE164(phoneCountry, phoneDraft);
      if (cp.length >= 11 && !finalPhones.includes(cp)) finalPhones.push(cp);
    }

    setSaving(true);
    setError(null);
    try {
      const targetTenant = tenants.find((t) => t.id === assignedTenantId);
      const color =
        existingResident?.avatarColor ||
        AVATAR_COLORS[residents.length % AVATAR_COLORS.length];

      const savedId = await saveResident({
        tenantId: assignedTenantId,
        tenantName: targetTenant?.name || 'Residencia',
        authorUid: profile.uid,
        existingResident,
        data: {
          fullName: fullName.trim(),
          preferredName: preferredName.trim() || fullName.trim().split(' ')[0],
          birthDate,
          gender,
          roomNumber: roomNumber.trim(),
          bed: bed.trim(),
          admissionDate:
            existingResident?.admissionDate || new Date().toISOString().slice(0, 10),
          status: existingResident?.status || 'active',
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
          insuranceInfo: existingResident?.insuranceInfo || 'Particular',
          emergencyContacts: emergencyName.trim()
            ? [
                {
                  name: emergencyName.trim(),
                  relationship: emergencyRel.trim(),
                  phone: emergencyPhone.trim(),
                  isPrimary: true,
                },
                ...(existingResident?.emergencyContacts?.slice(1) || []),
              ]
            : existingResident?.emergencyContacts || [],
          familyUserIds: existingResident?.familyUserIds || [],
          familyAccessEmails: finalEmails,
          familyAccessPhones: finalPhones,
          monthlyFee: Number(monthlyFee) || 18500,
          avatarColor: color,
        },
      });

      if (assignedTenantId !== activeTenantId) {
        selectTenant(assignedTenantId);
      }

      onSaved?.(savedId, assignedTenantId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar expediente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-2xl rounded-t-3xl sm:rounded-3xl max-h-[92vh] overflow-y-auto p-6 sm:p-7 shadow-warm-lg">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="text-xl font-extrabold text-ink">
              {existingResident ? 'Editar Expediente y Accesos' : 'Registro de Adulto Mayor'}
            </h3>
            <p className="text-xs text-ink-muted">
              Datos clínicos, residencia asignada y correos/teléfonos con acceso al apartado del paciente.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-cream-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3.5 rounded-2xl bg-terracotta-50 border border-terracotta-100 text-xs font-bold text-terracotta-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Residencia por defecto (si solo tiene 1) o selector (si tiene acceso a varias) */}
          {tenants.length > 1 ? (
            <div className="p-4 rounded-2xl bg-sage-50/70 border border-sage-200">
              <label className="label-warm flex items-center gap-1.5 text-sage-900">
                <Building2 className="w-4 h-4 text-sage-700" />
                Residencia Asignada al Adulto Mayor
              </label>
              <select
                value={assignedTenantId}
                onChange={(e) => setAssignedTenantId(e.target.value)}
                className="input-warm bg-white font-bold"
              >
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.code})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            tenants[0] && (
              <div className="px-4 py-3 rounded-2xl bg-cream-50 border border-cream-200 flex items-center justify-between text-xs">
                <span className="text-ink-muted font-semibold flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-sage-600" />
                  Residencia asignada por defecto:
                </span>
                <strong className="text-ink">
                  {tenants[0].name} ({tenants[0].code})
                </strong>
              </div>
            )
          )}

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

          {/* SECCIÓN CLAVE: Correos y Teléfonos con Acceso al Apartado del Paciente */}
          <div className="p-4 sm:p-5 rounded-2xl bg-sage-50/70 border-2 border-sage-200 space-y-4">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-sage-900">
                Accesos al Apartado del Paciente (Familiares Autorizados)
              </p>
              <p className="text-xs text-ink-muted mt-0.5">
                Quienes ingresen a la app con estos correos de Google o celulares SMS verán automáticamente el seguimiento exclusivo de este adulto mayor.
              </p>
            </div>

            {/* Correos de Google */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-ink flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-sage-700" />
                Correos Google con acceso
              </label>
              <div className="flex gap-2">
                <input
                  type="email"
                  value={emailDraft}
                  onChange={(e) => setEmailDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addEmailChip();
                    }
                  }}
                  placeholder="familiar@gmail.com"
                  className="input-warm bg-white flex-1 !min-h-[42px] !py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={addEmailChip}
                  className="btn-secondary !min-h-[42px] !py-2 !px-3.5 text-xs shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Agregar
                </button>
              </div>
              {familyEmails.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {familyEmails.map((em) => (
                    <span
                      key={em}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white border border-sage-200 text-xs font-bold text-sage-900"
                    >
                      {em}
                      <button
                        type="button"
                        onClick={() =>
                          setFamilyEmails((prev) => prev.filter((x) => x !== em))
                        }
                        className="text-ink-soft hover:text-terracotta-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Teléfonos Móviles SMS */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-ink flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-sage-700" />
                Teléfonos móviles con acceso (SMS)
              </label>
              <div className="flex gap-2">
                <select
                  value={phoneCountry}
                  onChange={(e) => setPhoneCountry(e.target.value)}
                  className="input-warm bg-white !w-24 !min-h-[42px] !py-2 px-2.5 text-xs font-bold shrink-0"
                >
                  <option value="+52">🇲🇽 +52</option>
                  <option value="+1">🇺🇸 +1</option>
                  <option value="+34">🇪🇸 +34</option>
                  <option value="+57">🇨🇴 +57</option>
                </select>
                <input
                  type="tel"
                  value={phoneDraft}
                  onChange={(e) => setPhoneDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addPhoneChip();
                    }
                  }}
                  placeholder="55 1234 5678"
                  className="input-warm bg-white flex-1 !min-h-[42px] !py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={addPhoneChip}
                  className="btn-secondary !min-h-[42px] !py-2 !px-3.5 text-xs shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Agregar
                </button>
              </div>
              {familyPhones.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {familyPhones.map((ph) => (
                    <span
                      key={ph}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white border border-sage-200 text-xs font-bold text-sage-900"
                    >
                      {ph}
                      <button
                        type="button"
                        onClick={() =>
                          setFamilyPhones((prev) => prev.filter((x) => x !== ph))
                        }
                        className="text-ink-soft hover:text-terracotta-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Contacto telefónico de urgencia */}
          <div className="p-4 rounded-2xl bg-cream-50 border border-cream-200 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
              Contacto Telefónico de Emergencia en Expediente
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="Nombre del contacto"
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
                placeholder="Teléfono directo"
                value={emergencyPhone}
                onChange={(e) => setEmergencyPhone(e.target.value)}
                className="input-warm bg-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              <Check className="w-4 h-4" />
              {saving ? 'Guardando y vinculando...' : 'Guardar Adulto Mayor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
