'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { X, UserPlus, Save, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { formatRut, cleanRut, validateRut } from '@/lib/rut';
import { formatCurrency } from '@/lib/finance';
import { normalizeRoleKey } from '@/lib/roles';
import { STANDARD_GENDER_OPTIONS, isStandardGenderOption } from '@/lib/gender';
import { useToast } from '@/components/ui/ToastProvider';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import {
  TerritorialCascadeFields,
  type TerritorialValue,
} from '@/components/TerritorialCascadeFields';
import {
  PassportFields,
  type PassportFormValue,
} from '@/components/PassportFields';
import { toPassportDateInputValue } from '@/lib/passport';
import { toCoordinateInputValue } from '@/lib/homeCoordinates';
import type { EventSummary, ParticipantDTO, PaymentPlanDTO } from '@/types/domain';

export interface ParticipantFormModalProps {
  initialData?: ParticipantDTO | null;
  activeEvent?: EventSummary | null;
  onClose: () => void;
  onSuccess: (participant?: ParticipantDTO) => void;
}

const INPUT_CLASS =
  'w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none transition-all';

function getTodayDateInputValue(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function ParticipantFormModal({
  initialData,
  activeEvent,
  onClose,
  onSuccess,
}: ParticipantFormModalProps) {
  const { toast } = useToast();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const isEditing = !!initialData;

  const [rut, setRut] = useState(initialData?.rut || '');
  const [rutTouched, setRutTouched] = useState(false);
  const [firstName, setFirstName] = useState(initialData?.firstName || '');
  const [lastName, setLastName] = useState(initialData?.lastName || '');
  const [secondLastName, setSecondLastName] = useState(
    initialData?.secondLastName || ''
  );
  const [chosenName, setChosenName] = useState(initialData?.chosenName || '');
  const [email, setEmail] = useState(initialData?.email || '');
  const [phone, setPhone] = useState(initialData?.phone || '');
  const [birthDate, setBirthDate] = useState(
    initialData?.birthDate
      ? new Date(initialData.birthDate).toISOString().split('T')[0]
      : ''
  );
  const initialGender = initialData?.gender?.trim() || '';
  const [gender, setGender] = useState(initialGender);
  const customGenderOptions = useMemo(() => {
    const extras: string[] = [];
    if (initialGender && !isStandardGenderOption(initialGender)) {
      extras.push(initialGender);
    }
    if (gender && !isStandardGenderOption(gender) && !extras.includes(gender)) {
      extras.push(gender);
    }
    return extras;
  }, [initialGender, gender]);
  const rawRole = initialData?.contingentRole?.trim() || 'Participante';
  const normalizedInitialRole =
    rawRole.toUpperCase() === 'DIRIGENTE' || rawRole.toUpperCase() === 'EDUCADOR'
      ? 'RESPONSABLE'
      : rawRole.toUpperCase() === 'JOVEN' || rawRole.toUpperCase() === 'PARTICIPANTE'
        ? 'Participante'
        : rawRole;
  const [contingentRole, setContingentRole] = useState(normalizedInitialRole);
  const [status, setStatus] = useState(initialData?.status || 'CONFIRMADO');
  const [withdrawnAt, setWithdrawnAt] = useState(
    initialData?.withdrawnAt
      ? new Date(initialData.withdrawnAt).toISOString().split('T')[0]
      : ''
  );
  const [planId, setPlanId] = useState(initialData?.planId || '');
  const [plans, setPlans] = useState<PaymentPlanDTO[]>([]);
  const [loadedEventId, setLoadedEventId] = useState<string | null>(null);
  const [targetFeeUSD, setTargetFeeUSD] = useState(
    initialData?.targetFeeUSD !== null && initialData?.targetFeeUSD !== undefined
      ? String(initialData.targetFeeUSD)
      : ''
  );
  const [territorial, setTerritorial] = useState<TerritorialValue>({
    scoutZoneId: initialData?.scoutZoneId || '',
    scoutZone: initialData?.scoutZone || '',
    scoutDistrictId: initialData?.scoutDistrictId || '',
    scoutDistrict: initialData?.scoutDistrict || '',
    scoutGroupId: initialData?.scoutGroupId || '',
    scoutGroup: initialData?.scoutGroup || '',
  });
  const [passport, setPassport] = useState<PassportFormValue>({
    passportType: initialData?.passportType || '',
    passportNumber: initialData?.passportNumber || '',
    passportIssuedAt: toPassportDateInputValue(initialData?.passportIssuedAt),
    passportExpiresAt: toPassportDateInputValue(initialData?.passportExpiresAt),
    passportCountry: initialData?.passportCountry || '',
    passportImageUrl: initialData?.passportImageUrl || '',
  });
  const [unitName, setUnitName] = useState(
    initialData?.unitName || initialData?.unit || ''
  );
  const [patrolName, setPatrolName] = useState(
    initialData?.patrolName || initialData?.patrol || ''
  );
  const [isUnitLeader, setIsUnitLeader] = useState(
    Boolean(initialData?.isUnitLeader)
  );
  const [isPatrolLeaderAdult, setIsPatrolLeaderAdult] = useState(
    Boolean(initialData?.isPatrolLeaderAdult)
  );
  const [cupoCode, setCupoCode] = useState(initialData?.cupoCode || '');
  const [uniformSize, setUniformSize] = useState(initialData?.uniformSize || '');

  // Guardian
  const [guardianName, setGuardianName] = useState(
    initialData?.guardianName || ''
  );
  const [guardianPhone, setGuardianPhone] = useState(
    initialData?.guardianPhone || ''
  );
  const [guardianEmail, setGuardianEmail] = useState(
    initialData?.guardianEmail || ''
  );

  // Address
  const [address, setAddress] = useState(initialData?.address || '');
  const [commune, setCommune] = useState(initialData?.commune || '');
  const [city, setCity] = useState(initialData?.city || '');
  const [homeLatitude, setHomeLatitude] = useState(
    toCoordinateInputValue(initialData?.homeLatitude)
  );
  const [homeLongitude, setHomeLongitude] = useState(
    toCoordinateInputValue(initialData?.homeLongitude)
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resolvedEventId = initialData?.eventId || activeEvent?.id || '';
  const loadingPlans =
    Boolean(resolvedEventId) && loadedEventId !== resolvedEventId;

  useEffect(() => {
    if (!resolvedEventId) return;
    const controller = new AbortController();
    fetch(`/api/plans?eventId=${encodeURIComponent(resolvedEventId)}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { plans?: PaymentPlanDTO[] };
        if (Array.isArray(data.plans)) {
          setPlans(data.plans);
        }
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setPlans([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadedEventId(resolvedEventId);
        }
      });
    return () => controller.abort();
  }, [resolvedEventId]);

  const groupedPlans = useMemo(() => {
    const targetRoleKey = normalizeRoleKey(contingentRole || 'Participante');
    const recommended: PaymentPlanDTO[] = [];
    const others: PaymentPlanDTO[] = [];
    for (const plan of plans) {
      if (plan.roleKey.toUpperCase() === targetRoleKey) {
        recommended.push(plan);
      } else {
        others.push(plan);
      }
    }
    recommended.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    others.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return { recommended, others };
  }, [plans, contingentRole]);

  const handlePlanChange = (nextPlanId: string) => {
    const prevPlan = plans.find((p) => p.id === planId) || null;
    const nextPlan = plans.find((p) => p.id === nextPlanId) || null;
    setPlanId(nextPlanId);
    if (nextPlan) {
      const trimmedFee = targetFeeUSD.trim();
      const currentNum = trimmedFee === '' ? null : Number(trimmedFee);
      const matchesPrevPlan =
        prevPlan !== null &&
        currentNum !== null &&
        currentNum === prevPlan.totalAmount;
      if (trimmedFee === '' || matchesPrevPlan) {
        setTargetFeeUSD(String(nextPlan.totalAmount));
      }
    }
  };

  useDialogA11y({
    isOpen: true,
    onClose,
    containerRef: dialogRef,
    disabled: loading,
  });

  const cleanedRut = cleanRut(rut);
  const shouldShowRutFeedback =
    cleanedRut.length >= 7 || (rutTouched && cleanedRut.length > 0);
  const isRutValid = shouldShowRutFeedback ? validateRut(cleanedRut) : null;

  const handleRutBlur = () => {
    setRutTouched(true);
    if (rut) {
      setRut(formatRut(rut));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!rut.trim() || !firstName.trim() || !lastName.trim() || !email.trim()) {
      setError('RUT, Nombres, Apellidos y Correo son campos obligatorios');
      return;
    }

    const cleaned = cleanRut(rut);
    if (!validateRut(cleaned)) {
      setRutTouched(true);
      setError(
        'El RUT ingresado no es válido (verifique el dígito verificador)'
      );
      return;
    }

    const trimmedTargetFee = targetFeeUSD.trim();
    const parsedTargetFee =
      trimmedTargetFee === '' ? null : parseFloat(trimmedTargetFee);
    const eventCurrency = activeEvent?.currency || 'USD';
    if (
      parsedTargetFee !== null &&
      (Number.isNaN(parsedTargetFee) || parsedTargetFee < 0)
    ) {
      setError(
        `La Cuota Objetivo Personalizada (${eventCurrency}) debe ser un monto válido mayor o igual a 0`
      );
      return;
    }

    try {
      setLoading(true);
      const url = isEditing
        ? `/api/participants/${initialData.id}`
        : '/api/participants';
      const method = isEditing ? 'PUT' : 'POST';

      const payload: Record<string, unknown> = {
        rut,
        firstName,
        lastName,
        secondLastName,
        chosenName: chosenName.trim() || null,
        email,
        phone,
        birthDate: birthDate || null,
        gender: gender.trim() || null,
        address,
        commune,
        city,
        homeLatitude: homeLatitude.trim() || null,
        homeLongitude: homeLongitude.trim() || null,
        passportType: passport.passportType.trim() || null,
        passportNumber: passport.passportNumber.trim().toUpperCase() || null,
        passportIssuedAt: passport.passportIssuedAt || null,
        passportExpiresAt: passport.passportExpiresAt || null,
        passportCountry: passport.passportCountry.trim() || null,
        passportImageUrl: passport.passportImageUrl.trim() || null,
        contingentRole,
        status,
        withdrawnAt: status === 'RETIRADO' ? withdrawnAt || null : null,
        targetFeeUSD: parsedTargetFee,
        scoutZone: territorial.scoutZone || null,
        scoutZoneId: territorial.scoutZoneId || null,
        scoutDistrict: territorial.scoutDistrict || null,
        scoutDistrictId: territorial.scoutDistrictId || null,
        scoutGroup: territorial.scoutGroup || null,
        scoutGroupId: territorial.scoutGroupId || null,
        unitName,
        patrolName,
        isUnitLeader,
        isPatrolLeaderAdult,
        cupoCode,
        uniformSize,
        guardianName,
        guardianPhone,
        guardianEmail,
      };

      if (isEditing) {
        payload.planId = planId || null;
      } else if (planId) {
        payload.planId = planId;
      }

      if (!isEditing && activeEvent?.id) {
        payload.eventId = activeEvent.id;
      }

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error al guardar participante');
      }

      toast.success(
        isEditing
          ? 'Ficha del participante actualizada correctamente'
          : 'Participante inscrito correctamente'
      );
      onSuccess((data as { participant?: ParticipantDTO })?.participant);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#001558]/40 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#001558] text-white border-b-4 border-b-[#FEB135] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/10 border border-[#FEB135]/50 text-[#FEB135] flex items-center justify-center">
              {isEditing ? (
                <Save className="w-5 h-5" />
              ) : (
                <UserPlus className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 id={titleId} className="text-base font-extrabold text-white">
                {isEditing
                  ? 'Editar Ficha Oficial'
                  : 'Inscribir Nuevo Participante'}
              </h2>
              <p className="text-xs text-slate-200">
                {activeEvent?.shortName || activeEvent?.name || 'Sistema Multievento'} •
                Asociación de Guías y Scouts de Chile
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="p-2 rounded-xl text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Form */}
        <form
          onSubmit={handleSubmit}
          className="p-6 overflow-y-auto space-y-5 flex-1 text-xs bg-white"
        >
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Sección 1: Datos Personales y Contacto */}
          <div>
            <h3 className="font-extrabold text-[#001558] uppercase tracking-wider mb-3 border-l-4 border-[#FEB135] pl-2.5">
              1. Datos Personales y Contacto
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="pf-rut"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  RUT Chileno*
                </label>
                <input
                  id="pf-rut"
                  type="text"
                  required
                  value={rut}
                  onChange={(e) => setRut(e.target.value)}
                  onBlur={handleRutBlur}
                  placeholder="12.345.678-5"
                  aria-invalid={isRutValid === false}
                  className={`${INPUT_CLASS} font-mono ${
                    isRutValid === true
                      ? 'border-emerald-400 focus:border-emerald-600'
                      : isRutValid === false
                        ? 'border-red-400 focus:border-red-600'
                        : ''
                  }`}
                />
                {isRutValid !== null && (
                  <p
                    className={`mt-1 text-[11px] font-semibold flex items-center gap-1 ${
                      isRutValid ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {isRutValid ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>RUT válido</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>Dígito verificador inválido</span>
                      </>
                    )}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="pf-first-name"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Nombres*
                </label>
                <input
                  id="pf-first-name"
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="Ej: Sofía Ignacia"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-last-name"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Primer Apellido*
                </label>
                <input
                  id="pf-last-name"
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Ej: Silva"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-second-last-name"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Segundo Apellido
                </label>
                <input
                  id="pf-second-last-name"
                  type="text"
                  value={secondLastName}
                  onChange={(e) => setSecondLastName(e.target.value)}
                  placeholder="Ej: Valenzuela"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-chosen-name"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Nombre Alternativo / Social
                </label>
                <input
                  id="pf-chosen-name"
                  type="text"
                  value={chosenName}
                  onChange={(e) => setChosenName(e.target.value)}
                  placeholder="Ej: Ale (opcional)"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-email"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Correo Electrónico*
                </label>
                <input
                  id="pf-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="sofia@ejemplo.cl"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-phone"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Teléfono / WhatsApp
                </label>
                <input
                  id="pf-phone"
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+56 9 1234 5678"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-birth-date"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Fecha de Nacimiento
                </label>
                <input
                  id="pf-birth-date"
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-gender"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Género
                </label>
                <select
                  id="pf-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className={INPUT_CLASS}
                >
                  <option value="">Sin especificar</option>
                  {STANDARD_GENDER_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  {customGenderOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="pf-contingent-role"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Rol en Contingente*
                </label>
                <select
                  id="pf-contingent-role"
                  value={contingentRole}
                  onChange={(e) => setContingentRole(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FFFBF0] border border-[#FEB135] rounded-lg text-[#001558] font-bold focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                >
                  <option value="Participante">Joven / Participante</option>
                  <option value="Responsable de Patrulla">
                    Responsable de Patrulla
                  </option>
                  <option value="RESPONSABLE">Educador / Dirigente</option>
                  <option value="IST">IST (Servicio)</option>
                  <option value="CMT">CMT (Contingente)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pf-status"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Estado de Inscripción*
                </label>
                <select
                  id="pf-status"
                  value={status}
                  onChange={(e) => {
                    const next = e.target.value;
                    setStatus(next);
                    if (next === 'RETIRADO' && !withdrawnAt) {
                      setWithdrawnAt(getTodayDateInputValue());
                    } else if (next !== 'RETIRADO') {
                      setWithdrawnAt('');
                    }
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="CONFIRMADO">Confirmado</option>
                  <option value="PRE_INSCRITO">Preinscrito</option>
                  <option value="RETIRADO">Baja / Retirado</option>
                </select>
              </div>

              {status === 'RETIRADO' && (
                <div>
                  <label
                    htmlFor="pf-withdrawn-at"
                    className="block text-slate-700 mb-1 font-semibold"
                  >
                    Fecha de Baja
                  </label>
                  <input
                    id="pf-withdrawn-at"
                    type="date"
                    value={withdrawnAt}
                    onChange={(e) => setWithdrawnAt(e.target.value)}
                    className={INPUT_CLASS}
                  />
                  <p className="mt-1 text-[10px] text-slate-500">
                    Se autocompleta con hoy; puedes editarla o dejarla vacía.
                  </p>
                </div>
              )}

              <div>
                <label
                  htmlFor="pf-payment-plan"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Plan de Pagos
                </label>
                <select
                  id="pf-payment-plan"
                  value={planId}
                  onChange={(e) => handlePlanChange(e.target.value)}
                  disabled={loadingPlans || !resolvedEventId}
                  className={INPUT_CLASS}
                >
                  <option value="">
                    {loadingPlans
                      ? 'Cargando planes...'
                      : isEditing
                        ? '— Sin plan asignado —'
                        : '— Sin plan / automático por rol —'}
                  </option>
                  {groupedPlans.recommended.length > 0 && (
                    <optgroup label="Planes recomendados para este rol">
                      {groupedPlans.recommended.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (
                          {formatCurrency(
                            p.totalAmount,
                            p.currency || activeEvent?.currency || 'USD'
                          )}{' '}
                          · {p.installments?.length || 0} cuotas)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {groupedPlans.others.length > 0 && (
                    <optgroup label="Otros planes del evento">
                      {groupedPlans.others.map((p) => (
                        <option key={p.id} value={p.id}>
                          [{p.roleKey}] {p.name} (
                          {formatCurrency(
                            p.totalAmount,
                            p.currency || activeEvent?.currency || 'USD'
                          )}{' '}
                          · {p.installments?.length || 0} cuotas)
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <p className="mt-1 text-[10px] text-slate-500">
                  {isEditing
                    ? 'Al cambiar de plan, se actualizan cuotas, calendario y estado financiero.'
                    : 'Si lo dejas vacío, se asigna el plan por defecto del rol.'}
                </p>
              </div>

              <div>
                <label
                  htmlFor="pf-custom-fee"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Cuota Objetivo Personalizada ({activeEvent?.currency || 'USD'})
                </label>
                <input
                  id="pf-custom-fee"
                  type="number"
                  step={activeEvent?.currency === 'CLP' ? '1' : '0.01'}
                  min="0"
                  value={targetFeeUSD}
                  onChange={(e) => setTargetFeeUSD(e.target.value)}
                  placeholder="Vacío = cuota del plan"
                  className={`${INPUT_CLASS} font-mono`}
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  Opcional. Ajusta por beca/modalidad o deja vacío.
                </p>
              </div>

              <div>
                <label className="block text-slate-700 mb-1 font-semibold">
                  Código de Cupo
                </label>
                <input
                  type="text"
                  value={cupoCode}
                  onChange={(e) => setCupoCode(e.target.value)}
                  placeholder="Ej: IST106 o PAR042"
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-uniform-size"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Talla Indumentaria / Kit
                </label>
                <input
                  id="pf-uniform-size"
                  type="text"
                  value={uniformSize}
                  onChange={(e) => setUniformSize(e.target.value)}
                  placeholder="Ej: M, L, XL, 44"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-address"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Dirección
                </label>
                <input
                  id="pf-address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Ej: Av. Providencia 1234"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-commune"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Comuna
                </label>
                <input
                  id="pf-commune"
                  type="text"
                  value={commune}
                  onChange={(e) => setCommune(e.target.value)}
                  placeholder="Ej: Providencia"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-city"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Ciudad
                </label>
                <input
                  id="pf-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Ej: Santiago"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-home-lat"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Latitud (domicilio)
                </label>
                <input
                  id="pf-home-lat"
                  type="text"
                  inputMode="decimal"
                  value={homeLatitude}
                  onChange={(e) => setHomeLatitude(e.target.value)}
                  placeholder="Ej: -33.4489"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label
                  htmlFor="pf-home-lon"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Longitud (domicilio)
                </label>
                <input
                  id="pf-home-lon"
                  type="text"
                  inputMode="decimal"
                  value={homeLongitude}
                  onChange={(e) => setHomeLongitude(e.target.value)}
                  placeholder="Ej: -70.6693"
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          </div>

          {/* Sección 2: Afiliación Scout */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="font-extrabold text-[#001558] uppercase tracking-wider mb-3 border-l-4 border-[#FEB135] pl-2.5">
              2. Afiliación Scout y Asignación
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <TerritorialCascadeFields
                idPrefix="pf"
                value={territorial}
                onChange={setTerritorial}
                inputClassName={INPUT_CLASS}
                labelClassName="block text-slate-700 mb-1 font-semibold"
                showSocioeconomicBadge
              />
              <div>
                <label
                  htmlFor="pf-unit-name"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Unidad de Contingente
                </label>
                <input
                  id="pf-unit-name"
                  type="text"
                  value={unitName}
                  onChange={(e) => setUnitName(e.target.value)}
                  placeholder="Ej: Tropa Cóndor"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label
                  htmlFor="pf-patrol-name"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Patrulla / Equipo
                </label>
                <input
                  id="pf-patrol-name"
                  type="text"
                  value={patrolName}
                  onChange={(e) => setPatrolName(e.target.value)}
                  placeholder="Ej: Patrulla Albatros"
                  className={INPUT_CLASS}
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={isUnitLeader}
                  onChange={(e) => setIsUnitLeader(e.target.checked)}
                />
                Responsable de Unidad
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={isPatrolLeaderAdult}
                  onChange={(e) => setIsPatrolLeaderAdult(e.target.checked)}
                />
                Adulto Responsable de Patrulla
              </label>
            </div>
          </div>

          {/* Sección: Pasaporte */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="font-extrabold text-[#001558] uppercase tracking-wider mb-3 border-l-4 border-[#FEB135] pl-2.5">
              Información de Pasaporte
            </h3>
            <PassportFields
              idPrefix="pf"
              value={passport}
              onChange={setPassport}
              inputClassName={INPUT_CLASS}
            />
          </div>

          {/* Sección 3: Contacto Apoderado */}
          <div className="pt-4 border-t border-slate-200">
            <h3 className="font-extrabold text-[#001558] uppercase tracking-wider mb-3 border-l-4 border-[#FEB135] pl-2.5">
              3. Contacto de Apoderado / Emergencia
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="pf-guardian-name"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Nombre Apoderado
                </label>
                <input
                  id="pf-guardian-name"
                  type="text"
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  placeholder="Ej: Marcela Silva"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label
                  htmlFor="pf-guardian-phone"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Teléfono Apoderado
                </label>
                <input
                  id="pf-guardian-phone"
                  type="text"
                  value={guardianPhone}
                  onChange={(e) => setGuardianPhone(e.target.value)}
                  placeholder="+56 9 9876 5432"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label
                  htmlFor="pf-guardian-email"
                  className="block text-slate-700 mb-1 font-semibold"
                >
                  Correo Apoderado
                </label>
                <input
                  id="pf-guardian-email"
                  type="email"
                  value={guardianEmail}
                  onChange={(e) => setGuardianEmail(e.target.value)}
                  placeholder="marcela@ejemplo.cl"
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          </div>

          {/* Submit Actions */}
          <div className="pt-4 border-t border-slate-200 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 rounded-xl font-bold transition-colors cursor-pointer border border-slate-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 bg-[#001558] hover:bg-[#0b2370] text-white rounded-xl font-extrabold flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer transition-all uppercase tracking-wider"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Guardando...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  {isEditing ? 'Guardar Cambios' : 'Registrar Participante'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
