import { useNavigate } from 'react-router-dom';
import { ArrowRight, BedDouble, HeartHandshake, Phone, ShieldAlert, Stethoscope } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { calculateAge, getInitials, MOBILITY_LABELS } from '../utils/format';

export function ResidentSelectorPage() {
  const { profile, activeTenant, residents, selectedResidentId, selectResident } = useApp();
  const navigate = useNavigate();

  const handlePick = (residentId: string) => {
    selectResident(residentId);
    navigate('/family');
  };

  return (
    <div className="max-w-2xl mx-auto py-4">
      <div className="mb-7">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sage-100 text-sage-800 text-xs font-bold mb-3">
          <HeartHandshake className="w-3.5 h-3.5" />
          Acceso Familiar Protegido
        </span>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
          Hola, {profile?.fullName.split(' ')[0]}
        </h2>
        <p className="text-sm sm:text-base text-ink-muted mt-1">
          Selecciona al adulto mayor del que deseas consultar su bienestar diario, signos vitales y avisos en{' '}
          <strong>{activeTenant?.name}</strong>.
        </p>
      </div>

      {residents.length === 0 ? (
        <div className="card-warm p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-4">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-ink">Aún no tienes residentes vinculados</h3>
          <p className="text-sm text-ink-muted mt-2 max-w-md mx-auto leading-relaxed">
            Por seguridad y privacidad clínica, la dirección de <strong>{activeTenant?.name}</strong> debe vincular a tu familiar con tu cuenta ({profile?.email || profile?.phone}).
          </p>
          {activeTenant?.phone && (
            <a
              href={`tel:${activeTenant.phone}`}
              className="btn-primary mt-6 inline-flex"
            >
              <Phone className="w-4 h-4" />
              Llamar a recepción ({activeTenant.phone})
            </a>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {residents.map((resident) => {
            const isSelected = resident.id === selectedResidentId;
            return (
              <button
                key={resident.id}
                type="button"
                onClick={() => handlePick(resident.id)}
                className={`w-full text-left card-warm p-5 sm:p-6 transition-all hover:shadow-warm-lg active:scale-[0.99] border-2 ${
                  isSelected ? 'border-sage-600 bg-sage-50/40' : 'border-transparent hover:border-sage-200'
                }`}
              >
                <div className="flex items-center gap-4">
                  <div
                    className="w-16 h-16 rounded-3xl text-white font-extrabold text-xl flex items-center justify-center shrink-0 shadow-warm"
                    style={{ backgroundColor: resident.avatarColor || '#466B56' }}
                  >
                    {getInitials(resident.fullName)}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg sm:text-xl font-extrabold text-ink">
                        {resident.preferredName || resident.fullName}
                      </h3>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-sage-100 text-sage-800">
                        {calculateAge(resident.birthDate)} años
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-ink-muted truncate mt-0.5">
                      {resident.fullName}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-ink-muted">
                      <span className="inline-flex items-center gap-1 font-semibold text-ink">
                        <BedDouble className="w-4 h-4 text-sage-600" />
                        Hab. {resident.roomNumber}
                        {resident.bed ? ` · Cama ${resident.bed}` : ''}
                      </span>
                      <span>• {MOBILITY_LABELS[resident.mobilityLevel]}</span>
                      <span className="inline-flex items-center gap-1">
                        <Stethoscope className="w-3.5 h-3.5 text-sage-600" />
                        {resident.primaryDoctor}
                      </span>
                    </div>
                  </div>

                  <div className="w-11 h-11 rounded-2xl bg-sage-600 text-white flex items-center justify-center shrink-0">
                    <ArrowRight className="w-5 h-5" />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
