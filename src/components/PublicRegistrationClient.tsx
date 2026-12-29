'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useParams, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  FileText,
  HeartPulse,
  Loader2,
  MapPin,
  ShieldCheck,
  Tent,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { formatRut, validateRut } from '@/lib/rut';
import { formatCurrency } from '@/lib/finance';
import { STANDARD_GENDER_OPTIONS } from '@/lib/gender';
import { prepareReceiptFileForUpload } from '@/lib/imageCompression';
import {
  NATIONALITY_OPTIONS,
  PREVIOUS_EVENTS_OPTIONS,
  REQUESTED_ROLE_OPTIONS,
  SCOUT_CURRENT_ROLE_OPTIONS,
  SCOUT_TRAINING_LEVEL_OPTIONS,
  getParticipationAuthOptions,
  mapRequestedRoleToContingentRole,
} from '@/lib/registrationCatalog';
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

interface PublicEventOption {
  id: string;
  code: string;
  name: string;
  shortName?: string | null;
  country?: string | null;
  city?: string | null;
  flagEmoji?: string | null;
  currency: string;
  startDate?: string | null;
  endDate?: string | null;
  themeColor?: string | null;
  accentColor?: string | null;
}

interface RegistrationSuccessData {
  participant: {
    id: string;
    rut: string;
    firstName: string;
    lastName: string;
    email: string;
    contingentRole: string;
    status: string;
  };
  event: {
    id: string;
    code: string;
    name: string;
    currency: string;
  };
  plan: {
    name: string;
    totalAmount: number;
  } | null;
}

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-base sm:text-sm text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none transition-all';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PublicRegistrationClient() {
  const params = useParams<{ eventCode?: string }>();
  const searchParams = useSearchParams();
  const pathEventCode = params?.eventCode
    ? decodeURIComponent(params.eventCode).trim().toUpperCase()
    : '';
  const queryEventCode = (
    searchParams.get('eventCode') ||
    searchParams.get('event_code') ||
    searchParams.get('evento') ||
    searchParams.get('event') ||
    searchParams.get('codigo') ||
    searchParams.get('code') ||
    ''
  )
    .trim()
    .toUpperCase();
  const resolvedEventParam = pathEventCode || queryEventCode;

  const { toast } = useToast();

  const [events, setEvents] = useState<PublicEventOption[]>([]);
  const [selectedEventCode, setSelectedEventCode] = useState(resolvedEventParam);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [eventError, setEventError] = useState<string | null>(null);
  const [showEventSelectorModal, setShowEventSelectorModal] = useState(false);
  const eventModalRef = useRef<HTMLDivElement>(null);

  // 1. Personal info
  const [rut, setRut] = useState('');
  const [rutTouched, setRutTouched] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [secondLastName, setSecondLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [genderSelect, setGenderSelect] = useState('');
  const [genderCustom, setGenderCustom] = useState('');
  const [nationalitySelect, setNationalitySelect] = useState('Chilena');
  const [nationalityCustom, setNationalityCustom] = useState('');
  const [hasSecondNationality, setHasSecondNationality] = useState<'No' | 'Otro'>('No');
  const [secondNationalityCustom, setSecondNationalityCustom] = useState('');
  const [address, setAddress] = useState('');
  const [commune, setCommune] = useState('');
  const [city, setCity] = useState('');
  const [homeLatitude, setHomeLatitude] = useState('');
  const [homeLongitude, setHomeLongitude] = useState('');

  // Cédula de Identidad (direct file upload)
  const [idCardFile, setIdCardFile] = useState<File | null>(null);
  const [idCardMeta, setIdCardMeta] = useState<{
    originalSize: number;
    compressed: boolean;
  } | null>(null);
  const [idCardProcessing, setIdCardProcessing] = useState(false);
  const [idCardError, setIdCardError] = useState<string | null>(null);
  const idCardInputRef = useRef<HTMLInputElement>(null);

  // Passport (optional)
  const [passport, setPassport] = useState<PassportFormValue>({
    passportType: '',
    passportNumber: '',
    passportIssuedAt: '',
    passportExpiresAt: '',
    passportCountry: '',
    passportImageUrl: '',
  });

  // 2. Scout & contingent role
  const [requestedRole, setRequestedRole] = useState('Participante');
  const [territorial, setTerritorial] = useState<TerritorialValue>({
    scoutZoneId: '',
    scoutZone: '',
    scoutDistrictId: '',
    scoutDistrict: '',
    scoutGroupId: '',
    scoutGroup: '',
  });
  const [otherScoutGroup, setOtherScoutGroup] = useState('');
  const [scoutCurrentRoleSelect, setScoutCurrentRoleSelect] = useState('');
  const [scoutCurrentRoleCustom, setScoutCurrentRoleCustom] = useState('');
  const [scoutTrainingSelect, setScoutTrainingSelect] = useState('');
  const [scoutTrainingCustom, setScoutTrainingCustom] = useState('');
  const [scoutMemberNumber, setScoutMemberNumber] = useState('');
  const [groupLeaderName, setGroupLeaderName] = useState('');
  const [groupLeaderEmail, setGroupLeaderEmail] = useState('');
  const [groupLeaderPhone, setGroupLeaderPhone] = useState('');
  const [previousEventsSelected, setPreviousEventsSelected] = useState<string[]>([]);
  const [previousEventsOtherChecked, setPreviousEventsOtherChecked] = useState(false);
  const [previousEventsOtherText, setPreviousEventsOtherText] = useState('');

  // 3. Guardian, authorization & medical notes
  const [guardianName, setGuardianName] = useState('');
  const [guardianRelationship, setGuardianRelationship] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [participationAuthorization, setParticipationAuthorization] = useState('');
  const [dietaryRestrictions, setDietaryRestrictions] = useState('');
  const [medicalNotes, setMedicalNotes] = useState('');

  // 4. Conditions & consents
  const [acceptedPublishedInfo, setAcceptedPublishedInfo] = useState(false);
  const [acceptedPersonalDataUse, setAcceptedPersonalDataUse] = useState(false);
  const [acceptedCodeOfConduct, setAcceptedCodeOfConduct] = useState(false);
  const [acceptedTravelRules, setAcceptedTravelRules] = useState(false);
  const [consentSignatureName, setConsentSignatureName] = useState('');

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [alreadyRegistered, setAlreadyRegistered] = useState(false);
  const [successData, setSuccessData] =
    useState<RegistrationSuccessData | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadPublicEvents() {
      try {
        const res = await fetch('/api/public/events');
        if (!res.ok) {
          throw new Error('No se pudieron cargar los eventos disponibles.');
        }
        const data = (await res.json()) as {
          events?: PublicEventOption[];
          defaultEventCode?: string | null;
        };
        if (cancelled) return;
        const list = data.events || [];
        setEvents(list);

        if (resolvedEventParam) {
          const match = list.find(
            (ev) => ev.code.toUpperCase() === resolvedEventParam
          );
          if (match) {
            setSelectedEventCode(match.code);
            setShowEventSelectorModal(false);
          } else {
            setEventError(
              `El evento "${resolvedEventParam}" no se encuentra activo para inscripciones.`
            );
          }
        } else if (list.length > 0) {
          setSelectedEventCode('');
          setShowEventSelectorModal(true);
        } else {
          setEventError('No hay eventos activos disponibles para inscripción.');
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setEventError(
            err instanceof Error
              ? err.message
              : 'Error cargando eventos públicos.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingEvents(false);
        }
      }
    }

    void loadPublicEvents();
    return () => {
      cancelled = true;
    };
  }, [resolvedEventParam]);

  const activeEvent =
    events.find(
      (ev) => ev.code.toUpperCase() === selectedEventCode.toUpperCase()
    ) || null;

  useDialogA11y({
    isOpen: showEventSelectorModal,
    onClose: () => {
      if (activeEvent) {
        setShowEventSelectorModal(false);
      }
    },
    containerRef: eventModalRef,
    disabled: !activeEvent,
  });

  const authOptions = getParticipationAuthOptions(
    activeEvent?.code,
    activeEvent?.name
  );
  const isRutValid = rut.trim().length > 0 && validateRut(rut);

  const handleIdCardChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setIdCardError(null);
    if (!file) {
      setIdCardFile(null);
      setIdCardMeta(null);
      return;
    }
    try {
      setIdCardProcessing(true);
      const prepared = await prepareReceiptFileForUpload(file);
      setIdCardFile(prepared.file);
      setIdCardMeta({
        originalSize: prepared.originalSize,
        compressed: prepared.compressed,
      });
    } catch (err: unknown) {
      setIdCardFile(null);
      setIdCardMeta(null);
      if (idCardInputRef.current) idCardInputRef.current.value = '';
      setIdCardError(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el archivo de la Cédula.'
      );
    } finally {
      setIdCardProcessing(false);
    }
  };

  const clearIdCard = () => {
    setIdCardFile(null);
    setIdCardMeta(null);
    setIdCardError(null);
    if (idCardInputRef.current) idCardInputRef.current.value = '';
  };

  const togglePreviousEvent = (evLabel: string) => {
    if (evLabel === 'Ninguno internacional') {
      setPreviousEventsSelected((prev) =>
        prev.includes('Ninguno internacional') ? [] : ['Ninguno internacional']
      );
      setPreviousEventsOtherChecked(false);
      setPreviousEventsOtherText('');
      return;
    }
    setPreviousEventsSelected((prev) => {
      const cleaned = prev.filter((item) => item !== 'Ninguno internacional');
      return cleaned.includes(evLabel)
        ? cleaned.filter((item) => item !== evLabel)
        : [...cleaned, evLabel];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setAlreadyRegistered(false);
    setRutTouched(true);

    if (!activeEvent) {
      setSubmitError('Debes seleccionar un evento activo.');
      return;
    }

    if (!validateRut(rut)) {
      setSubmitError('El RUT ingresado no es válido.');
      return;
    }

    if (!firstName.trim() || !lastName.trim() || !email.trim()) {
      setSubmitError(
        'Completa los campos obligatorios: RUT, nombres, primer apellido y correo electrónico.'
      );
      return;
    }

    if (idCardProcessing) {
      setSubmitError('Espera a que termine de procesarse la imagen de tu Cédula.');
      return;
    }

    if (
      !acceptedPublishedInfo ||
      !acceptedPersonalDataUse ||
      !acceptedCodeOfConduct ||
      !acceptedTravelRules ||
      !consentSignatureName.trim()
    ) {
      setSubmitError(
        'Debes aceptar todas las condiciones y escribir tu nombre en la firma de consentimiento.'
      );
      return;
    }

    const finalGender =
      genderSelect === 'Otro'
        ? genderCustom.trim() || 'Otro'
        : genderSelect || null;
    const finalNationality =
      nationalitySelect === 'Otro'
        ? nationalityCustom.trim() || 'Otro'
        : nationalitySelect || 'Chilena';
    const finalSecondNationality =
      hasSecondNationality === 'No'
        ? 'No'
        : secondNationalityCustom.trim() || 'Otro';
    const finalScoutCurrentRole =
      scoutCurrentRoleSelect === 'Otro'
        ? scoutCurrentRoleCustom.trim() || 'Otro'
        : scoutCurrentRoleSelect || null;
    const finalScoutTrainingLevel =
      scoutTrainingSelect === 'Otro'
        ? scoutTrainingCustom.trim() || 'Otro'
        : scoutTrainingSelect || null;

    const prevList = previousEventsSelected.filter(Boolean);
    if (previousEventsOtherChecked && previousEventsOtherText.trim()) {
      prevList.push(`Otro: ${previousEventsOtherText.trim()}`);
    } else if (previousEventsOtherChecked) {
      prevList.push('Otro');
    }
    const finalPreviousEvents = prevList.length > 0 ? prevList.join(', ') : null;

    const contingentRole = mapRequestedRoleToContingentRole(requestedRole);

    const payload = {
      eventId: activeEvent.id,
      eventCode: activeEvent.code,
      rut,
      firstName,
      lastName,
      secondLastName,
      email,
      phone,
      birthDate: birthDate || null,
      gender: finalGender,
      nationality: finalNationality,
      secondNationality: finalSecondNationality,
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
      requestedRole,
      contingentRole,
      scoutZone: territorial.scoutZone || null,
      scoutZoneId: territorial.scoutZoneId || null,
      scoutDistrict: territorial.scoutDistrict || null,
      scoutDistrictId: territorial.scoutDistrictId || null,
      scoutGroup: territorial.scoutGroup || null,
      scoutGroupId: territorial.scoutGroupId || null,
      otherScoutGroup: otherScoutGroup.trim() || null,
      scoutCurrentRole: finalScoutCurrentRole,
      scoutTrainingLevel: finalScoutTrainingLevel,
      scoutMemberNumber,
      groupLeaderName: groupLeaderName.trim() || null,
      groupLeaderEmail: groupLeaderEmail.trim() || null,
      groupLeaderPhone: groupLeaderPhone.trim() || null,
      previousEvents: finalPreviousEvents,
      guardianName,
      guardianRelationship,
      guardianPhone,
      guardianEmail,
      participationAuthorization: participationAuthorization || null,
      dietaryRestrictions,
      medicalNotes,
      acceptedPublishedInfo,
      acceptedPersonalDataUse,
      acceptedCodeOfConduct,
      acceptedTravelRules,
      consentSignatureName: consentSignatureName.trim(),
    };

    try {
      setSubmitting(true);
      let res: Response;
      if (idCardFile) {
        const formData = new FormData();
        formData.append('payload', JSON.stringify(payload));
        formData.append('idCardFile', idCardFile);
        res = await fetch('/api/public/register', {
          method: 'POST',
          body: formData,
        });
      } else {
        res = await fetch('/api/public/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      const data = (await res.json()) as Partial<RegistrationSuccessData> & {
        error?: string;
        alreadyRegistered?: boolean;
      };

      if (!res.ok) {
        setAlreadyRegistered(Boolean(data.alreadyRegistered));
        throw new Error(
          data.error || 'No se pudo completar tu preinscripción.'
        );
      }

      setSuccessData(data as RegistrationSuccessData);
      toast.success('¡Preinscripción registrada exitosamente!');
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Error al enviar el formulario.';
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const primaryColor = activeEvent?.themeColor || '#001558';
  const accentColor = activeEvent?.accentColor || '#FEB135';
  const encodedCode = activeEvent
    ? encodeURIComponent(activeEvent.code)
    : '';

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-slate-800 font-sans pb-16">
      {/* Header */}
      <header
        className="w-full text-white shadow-md"
        style={{
          backgroundColor: primaryColor,
          borderBottom: `4px solid ${accentColor}`,
        }}
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white p-1 shrink-0 shadow-sm flex items-center justify-center">
              <Image
                src="/logo-agsch.png"
                alt="Guías y Scouts de Chile"
                width={36}
                height={36}
                className="object-contain"
              />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-widest opacity-85">
                Asociación de Guías y Scouts de Chile
              </p>
              <h1 className="text-lg sm:text-xl font-black leading-tight">
                Formulario de Inscripción al Evento
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeEvent && (
              <Link
                href={`/eventos/${encodedCode}`}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 transition-colors text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Ver Evento</span>
              </Link>
            )}
            <Link
              href="/portal/acceso"
              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-white text-[#001558] hover:bg-slate-100 transition-colors"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Ya estoy inscrito</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {loadingEvents ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center shadow-xs">
            <Loader2 className="w-7 h-7 animate-spin text-[#001558] mx-auto mb-3" />
            <p className="text-sm font-bold text-slate-600">
              Cargando formulario de inscripción...
            </p>
          </div>
        ) : eventError ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-red-600 mx-auto" />
            <p className="text-sm font-bold text-red-800">{eventError}</p>
            {events.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setEventError(null);
                  setShowEventSelectorModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold hover:bg-[#0b2370] cursor-pointer"
              >
                <Tent className="w-4 h-4 text-[#FEB135]" />
                <span>Seleccionar un evento disponible</span>
              </button>
            )}
          </div>
        ) : !activeEvent ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-xs space-y-4">
            <Tent className="w-9 h-9 text-[#001558] mx-auto" />
            <div className="space-y-1">
              <h2 className="text-base font-black text-[#001558]">
                Selecciona un evento para inscribirte
              </h2>
              <p className="text-xs text-slate-500">
                Debes elegir el evento al que deseas postular antes de completar tus datos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowEventSelectorModal(true)}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#001558] text-white text-xs font-bold hover:bg-[#0b2370] cursor-pointer"
            >
              <span>Abrir selector de eventos</span>
            </button>
          </div>
        ) : successData ? (
          <div className="bg-white border border-emerald-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 border-b border-slate-200 pb-5">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-8 h-8 text-emerald-600" />
              </div>
              <div>
                <span className="inline-flex items-center text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 uppercase tracking-wider mb-1">
                  Preinscripción Recibida
                </span>
                <h2 className="text-xl font-black text-[#001558]">
                  ¡Bienvenido/a, {successData.participant.firstName}!
                </h2>
                <p className="text-sm text-slate-600">
                  Tu postulación al evento{' '}
                  <strong>{successData.event.name}</strong> quedó registrada en
                  estado <strong>PRE_INSCRITO</strong>.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-4 border border-slate-200">
              <div>
                <span className="text-slate-500 font-semibold block">
                  Participante
                </span>
                <span className="font-bold text-[#001558]">
                  {successData.participant.firstName}{' '}
                  {successData.participant.lastName}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-semibold block">RUT</span>
                <span className="font-mono font-bold text-[#001558]">
                  {successData.participant.rut}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-semibold block">
                  Correo registrado
                </span>
                <span className="font-bold text-slate-800">
                  {successData.participant.email}
                </span>
              </div>
              <div>
                <span className="text-slate-500 font-semibold block">
                  Rol postulado
                </span>
                <span className="font-bold text-slate-800">
                  {successData.participant.contingentRole}
                </span>
              </div>
              {successData.plan && (
                <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                  <span className="text-slate-500 font-semibold block">
                    Plan de Cuota Asignado (Referencial)
                  </span>
                  <span className="font-black text-[#001558] text-sm">
                    {successData.plan.name} —{' '}
                    {formatCurrency(
                      successData.plan.totalAmount,
                      successData.event.currency
                    )}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href={`/pagos/${encodedCode}`}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-bold shadow-xs transition-colors"
              >
                <CreditCard className="w-4 h-4 text-[#FEB135]" />
                <span>Informar Primer Pago</span>
              </Link>
              <Link
                href="/portal/acceso"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-[#001558] border border-slate-300 text-xs font-bold transition-colors"
              >
                <UserCheck className="w-4 h-4" />
                <span>Ingresar al Portal</span>
              </Link>
              <Link
                href={`/eventos/${encodedCode}`}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
              >
                <FileText className="w-4 h-4" />
                <span>Volver al Evento</span>
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Active event banner */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-[11px] font-black px-2 py-0.5 rounded bg-[#001558] text-white">
                    {activeEvent.code}
                  </span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    Moneda: {activeEvent.currency}
                  </span>
                </div>
                <h2 className="text-base sm:text-lg font-black text-[#001558]">
                  {activeEvent.flagEmoji ? `${activeEvent.flagEmoji} ` : ''}
                  {activeEvent.name}
                </h2>
                {(activeEvent.city || activeEvent.country) && (
                  <p className="text-xs text-slate-500 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#FEB135]" />
                    <span>
                      {[activeEvent.city, activeEvent.country]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                    {activeEvent.startDate && (
                      <>
                        <span>•</span>
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>
                          {new Date(activeEvent.startDate).toLocaleDateString(
                            'es-CL'
                          )}
                        </span>
                      </>
                    )}
                  </p>
                )}
              </div>

              {events.length > 1 && (
                <div className="w-full sm:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowEventSelectorModal(true)}
                    className="w-full sm:w-auto px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[#001558] text-xs font-bold cursor-pointer transition-colors"
                  >
                    Cambiar evento
                  </button>
                </div>
              )}
            </div>

            {submitError && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-800 space-y-2">
                <div className="flex items-start gap-2 font-bold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{submitError}</span>
                </div>
                {alreadyRegistered && (
                  <div className="flex flex-wrap gap-2 pl-6 pt-1">
                    <Link
                      href={`/pagos/${encodedCode}`}
                      className="px-3 py-1.5 rounded-lg bg-[#001558] text-white font-bold hover:bg-[#0b2370]"
                    >
                      Informar Pago
                    </Link>
                    <Link
                      href="/portal/acceso"
                      className="px-3 py-1.5 rounded-lg bg-white text-[#001558] border border-slate-300 font-bold hover:bg-slate-50"
                    >
                      Ir al Portal del Participante
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* 1. Datos Personales */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                <ShieldCheck className="w-4 h-4 text-[#001558]" />
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  1. Identificación y Datos Personales
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label
                    htmlFor="pub-reg-rut"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    RUT (Sin puntos, con guión) *
                  </label>
                  <input
                    id="pub-reg-rut"
                    type="text"
                    required
                    value={rut}
                    onChange={(e) => setRut(e.target.value)}
                    onBlur={() => {
                      setRutTouched(true);
                      if (rut.trim()) setRut(formatRut(rut));
                    }}
                    placeholder="12.345.678-9"
                    className={`${INPUT_CLASS} font-mono`}
                  />
                  {rutTouched && rut.trim().length > 0 && (
                    <p
                      className={`text-[11px] mt-1 font-semibold ${
                        isRutValid ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {isRutValid
                        ? '✓ RUT válido'
                        : 'RUT inválido, verifica el dígito verificador'}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-first"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Nombres *
                  </label>
                  <input
                    id="pub-reg-first"
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Ej: Catalina Andrea"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-last"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Primer Apellido *
                  </label>
                  <input
                    id="pub-reg-last"
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Ej: González"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-second-last"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Segundo Apellido *
                  </label>
                  <input
                    id="pub-reg-second-last"
                    type="text"
                    value={secondLastName}
                    onChange={(e) => setSecondLastName(e.target.value)}
                    placeholder="Ej: Muñoz"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-email"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Correo Electrónico del Participante *
                  </label>
                  <input
                    id="pub-reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="participante@correo.cl"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-phone"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Teléfono / WhatsApp *
                  </label>
                  <input
                    id="pub-reg-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+56 9 1234 5678"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-birth"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Fecha de Nacimiento *
                  </label>
                  <input
                    id="pub-reg-birth"
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-gender"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Género *
                  </label>
                  <select
                    id="pub-reg-gender"
                    value={genderSelect}
                    onChange={(e) => setGenderSelect(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">Seleccionar...</option>
                    {STANDARD_GENDER_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  {genderSelect === 'Otro' && (
                    <input
                      id="pub-reg-gender-custom"
                      type="text"
                      value={genderCustom}
                      onChange={(e) => setGenderCustom(e.target.value)}
                      placeholder="Especifica tu género"
                      className={`${INPUT_CLASS} mt-2`}
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-nationality"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Nacionalidad *
                  </label>
                  <select
                    id="pub-reg-nationality"
                    value={nationalitySelect}
                    onChange={(e) => setNationalitySelect(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    {NATIONALITY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  {nationalitySelect === 'Otro' && (
                    <input
                      id="pub-reg-nationality-custom"
                      type="text"
                      value={nationalityCustom}
                      onChange={(e) => setNationalityCustom(e.target.value)}
                      placeholder="Indica tu nacionalidad"
                      className={`${INPUT_CLASS} mt-2`}
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-second-nationality"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    ¿Posees una segunda nacionalidad? *
                  </label>
                  <select
                    id="pub-reg-second-nationality"
                    value={hasSecondNationality}
                    onChange={(e) =>
                      setHasSecondNationality(
                        e.target.value === 'Otro' ? 'Otro' : 'No'
                      )
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="No">No</option>
                    <option value="Otro">Sí, otra nacionalidad</option>
                  </select>
                  {hasSecondNationality === 'Otro' && (
                    <input
                      id="pub-reg-second-nationality-custom"
                      type="text"
                      value={secondNationalityCustom}
                      onChange={(e) =>
                        setSecondNationalityCustom(e.target.value)
                      }
                      placeholder="Indica tu segunda nacionalidad"
                      className={`${INPUT_CLASS} mt-2`}
                    />
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="pub-reg-address"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Dirección del participante *
                  </label>
                  <input
                    id="pub-reg-address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Calle, número, depto."
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-commune"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Comuna *
                  </label>
                  <input
                    id="pub-reg-commune"
                    type="text"
                    value={commune}
                    onChange={(e) => setCommune(e.target.value)}
                    placeholder="Comuna - Provincia - Región"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-city"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Ciudad
                  </label>
                  <input
                    id="pub-reg-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-home-lat"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Latitud (domicilio)
                  </label>
                  <input
                    id="pub-reg-home-lat"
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
                    htmlFor="pub-reg-home-lon"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Longitud (domicilio)
                  </label>
                  <input
                    id="pub-reg-home-lon"
                    type="text"
                    inputMode="decimal"
                    value={homeLongitude}
                    onChange={(e) => setHomeLongitude(e.target.value)}
                    placeholder="Ej: -70.6693"
                    className={INPUT_CLASS}
                  />
                </div>

                {/* Cédula de Identidad — subida directa */}
                <div className="sm:col-span-3 pt-2 border-t border-slate-100">
                  <label
                    htmlFor="pub-reg-id-card"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Sube Cédula de Identidad (imagen o PDF, máx. 4 MB) *
                  </label>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3.5 rounded-xl border border-dashed border-slate-300 bg-slate-50">
                    <input
                      ref={idCardInputRef}
                      id="pub-reg-id-card"
                      type="file"
                      accept="image/*,.heic,.heif,application/pdf"
                      onChange={handleIdCardChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => idCardInputRef.current?.click()}
                      disabled={idCardProcessing}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-[#001558] border border-slate-300 text-xs font-bold shadow-2xs cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {idCardProcessing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Upload className="w-4 h-4 text-[#FEB135]" />
                      )}
                      <span>
                        {idCardProcessing
                          ? 'Procesando archivo...'
                          : idCardFile
                            ? 'Cambiar archivo'
                            : 'Seleccionar Cédula'}
                      </span>
                    </button>

                    <div className="min-w-0 flex-1">
                      {idCardFile ? (
                        <div className="flex items-center justify-between gap-2 bg-white border border-emerald-200 rounded-lg px-3 py-1.5">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-emerald-800 truncate">
                              ✓ {idCardFile.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatBytes(idCardFile.size)}
                              {idCardMeta?.compressed
                                ? ` (comprimida desde ${formatBytes(idCardMeta.originalSize)})`
                                : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={clearIdCard}
                            aria-label="Quitar archivo de cédula"
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          Formatos aceptados: JPG, PNG, WebP, HEIC o PDF. Las
                          fotos grandes se optimizan automáticamente antes de
                          subirse.
                        </p>
                      )}
                      {idCardError && (
                        <p className="text-[11px] font-bold text-red-600 mt-1">
                          {idCardError}
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Por privacidad, este documento queda almacenado de forma
                    protegida y solo es accesible por el equipo autorizado del
                    evento y por el propio participante en su portal.
                  </p>
                </div>
              </div>
            </section>

            {/* Información de Pasaporte (Opcional) */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                <FileText className="w-4 h-4 text-[#FEB135]" />
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  Información de Pasaporte (Opcional)
                </h2>
              </div>
              <PassportFields
                idPrefix="pub-reg"
                value={passport}
                onChange={setPassport}
                inputClassName={INPUT_CLASS}
                labelClassName="block font-bold text-slate-700 mb-1"
              />
            </section>

            {/* 2. Información Scout & Rol */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                <Tent className="w-4 h-4 text-[#FEB135]" />
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  2. Rol en el Evento e Información Scout
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="sm:col-span-3">
                  <label
                    htmlFor="pub-reg-role"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    ¿En qué rol te interesa participar en el evento? *
                  </label>
                  <select
                    id="pub-reg-role"
                    value={requestedRole}
                    onChange={(e) => setRequestedRole(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    {REQUESTED_ROLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label} — {opt.description}
                      </option>
                    ))}
                  </select>
                </div>

                <TerritorialCascadeFields
                  idPrefix="pub-reg"
                  value={territorial}
                  onChange={setTerritorial}
                  inputClassName={INPUT_CLASS}
                  labelClassName="block font-bold text-slate-700 mb-1"
                />

                <div className="sm:col-span-3">
                  <label
                    htmlFor="pub-reg-other-group"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Especificar Grupo si indicó Otro
                  </label>
                  <input
                    id="pub-reg-other-group"
                    type="text"
                    value={otherScoutGroup}
                    onChange={(e) => setOtherScoutGroup(e.target.value)}
                    placeholder="Solo si tu Grupo o estructura no aparece en la lista"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-current-role"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Actualmente estoy participando en: *
                  </label>
                  <select
                    id="pub-reg-current-role"
                    value={scoutCurrentRoleSelect}
                    onChange={(e) => setScoutCurrentRoleSelect(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">Seleccionar...</option>
                    {SCOUT_CURRENT_ROLE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  {scoutCurrentRoleSelect === 'Otro' && (
                    <input
                      id="pub-reg-current-role-custom"
                      type="text"
                      value={scoutCurrentRoleCustom}
                      onChange={(e) =>
                        setScoutCurrentRoleCustom(e.target.value)
                      }
                      placeholder="Indica tu rol o unidad actual"
                      className={`${INPUT_CLASS} mt-2`}
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-training"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Nivel de Formación *
                  </label>
                  <select
                    id="pub-reg-training"
                    value={scoutTrainingSelect}
                    onChange={(e) => setScoutTrainingSelect(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">Seleccionar...</option>
                    {SCOUT_TRAINING_LEVEL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  {scoutTrainingSelect === 'Otro' && (
                    <input
                      id="pub-reg-training-custom"
                      type="text"
                      value={scoutTrainingCustom}
                      onChange={(e) => setScoutTrainingCustom(e.target.value)}
                      placeholder="Especifica tu nivel de formación"
                      className={`${INPUT_CLASS} mt-2`}
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-member"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Número de miembro activo
                  </label>
                  <input
                    id="pub-reg-member"
                    type="text"
                    value={scoutMemberNumber}
                    onChange={(e) => setScoutMemberNumber(e.target.value)}
                    placeholder="Solo mayores de edad y niveles medios o sup."
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-gl-name"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Nombre Contacto Dirigente/Guiadora del Grupo *
                  </label>
                  <input
                    id="pub-reg-gl-name"
                    type="text"
                    value={groupLeaderName}
                    onChange={(e) => setGroupLeaderName(e.target.value)}
                    placeholder="A cargo del contingente del Grupo"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-gl-email"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Correo del Contacto del Grupo *
                  </label>
                  <input
                    id="pub-reg-gl-email"
                    type="email"
                    value={groupLeaderEmail}
                    onChange={(e) => setGroupLeaderEmail(e.target.value)}
                    placeholder="dirigente@grupo.cl"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-gl-phone"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Teléfono del contacto del Grupo *
                  </label>
                  <input
                    id="pub-reg-gl-phone"
                    type="tel"
                    value={groupLeaderPhone}
                    onChange={(e) => setGroupLeaderPhone(e.target.value)}
                    placeholder="+56 9 1234 5678"
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="sm:col-span-3 pt-2 border-t border-slate-100 space-y-2">
                  <p className="font-bold text-slate-700">
                    ¿Has participado de algún evento mundial/interamericano anterior? *
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {PREVIOUS_EVENTS_OPTIONS.map((evLabel) => {
                      const checked = previousEventsSelected.includes(evLabel);
                      return (
                        <label
                          key={evLabel}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors ${
                            checked
                              ? 'bg-[#EEF2FF] border-[#001558] text-[#001558] font-bold'
                              : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePreviousEvent(evLabel)}
                            className="accent-[#001558]"
                          />
                          <span>{evLabel}</span>
                        </label>
                      );
                    })}
                    <label
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors ${
                        previousEventsOtherChecked
                          ? 'bg-[#EEF2FF] border-[#001558] text-[#001558] font-bold'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={previousEventsOtherChecked}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setPreviousEventsOtherChecked(next);
                          if (next) {
                            setPreviousEventsSelected((prev) =>
                              prev.filter(
                                (item) => item !== 'Ninguno internacional'
                              )
                            );
                          } else {
                            setPreviousEventsOtherText('');
                          }
                        }}
                        className="accent-[#001558]"
                      />
                      <span>Otro</span>
                    </label>
                  </div>
                  {previousEventsOtherChecked && (
                    <input
                      id="pub-reg-prev-events-other"
                      type="text"
                      value={previousEventsOtherText}
                      onChange={(e) =>
                        setPreviousEventsOtherText(e.target.value)
                      }
                      placeholder="Indica qué otro evento mundial/interamericano"
                      className={INPUT_CLASS}
                    />
                  )}
                </div>
              </div>
            </section>

            {/* 3. Contacto de Emergencia, Autorización y Notas Médicas */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                <HeartPulse className="w-4 h-4 text-red-600" />
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  3. Apoderado/a, Autorización y Salud
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label
                    htmlFor="pub-reg-gname"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Nombre de apoderado/a (obligatorio menores de 18)
                  </label>
                  <input
                    id="pub-reg-gname"
                    type="text"
                    value={guardianName}
                    onChange={(e) => setGuardianName(e.target.value)}
                    placeholder="Nombre completo"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-grel"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Parentesco
                  </label>
                  <input
                    id="pub-reg-grel"
                    type="text"
                    value={guardianRelationship}
                    onChange={(e) => setGuardianRelationship(e.target.value)}
                    placeholder="Ej: Madre, Padre, Cónyuge"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-gphone"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Teléfono apoderado/a
                  </label>
                  <input
                    id="pub-reg-gphone"
                    type="tel"
                    value={guardianPhone}
                    onChange={(e) => setGuardianPhone(e.target.value)}
                    placeholder="+56 9 ..."
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-gemail"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Correo electrónico de apoderado/a
                  </label>
                  <input
                    id="pub-reg-gemail"
                    type="email"
                    value={guardianEmail}
                    onChange={(e) => setGuardianEmail(e.target.value)}
                    placeholder="apoderado@correo.cl"
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="pub-reg-part-auth"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Autorización de participación *
                  </label>
                  <select
                    id="pub-reg-part-auth"
                    value={participationAuthorization}
                    onChange={(e) =>
                      setParticipationAuthorization(e.target.value)
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="">Seleccionar...</option>
                    {authOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-diet"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Restricciones Alimentarias
                  </label>
                  <input
                    id="pub-reg-diet"
                    type="text"
                    value={dietaryRestrictions}
                    onChange={(e) => setDietaryRestrictions(e.target.value)}
                    placeholder="Ej: Vegetariano, celíaco, ninguna"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-med"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Notas Médicas Relevantes
                  </label>
                  <input
                    id="pub-reg-med"
                    type="text"
                    value={medicalNotes}
                    onChange={(e) => setMedicalNotes(e.target.value)}
                    placeholder="Alergias o condiciones importantes"
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            </section>

            {/* 4. Condiciones y Uso de la Información */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4 text-xs">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                <ShieldCheck className="w-4 h-4 text-[#001558]" />
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  4. Condiciones y Uso de la Información
                </h2>
              </div>

              <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  id="pub-reg-accept-info"
                  type="checkbox"
                  required
                  checked={acceptedPublishedInfo}
                  onChange={(e) => setAcceptedPublishedInfo(e.target.checked)}
                  className="mt-0.5 accent-[#001558]"
                />
                <span className="leading-relaxed text-slate-700">
                  <strong className="text-[#001558] block mb-0.5">
                    Aceptación de la Información Publicada y Futura *
                  </strong>
                  Declaro haber leído y comprendido las circulares oficiales del
                  evento <strong>{activeEvent.name}</strong> y acepto futuras
                  disposiciones sobre costos, procesos administrativos,
                  requisitos de viaje y logística establecidas por el equipo
                  organizador y la Asociación de Guías y Scouts de Chile.
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  id="pub-reg-accept-data"
                  type="checkbox"
                  required
                  checked={acceptedPersonalDataUse}
                  onChange={(e) => setAcceptedPersonalDataUse(e.target.checked)}
                  className="mt-0.5 accent-[#001558]"
                />
                <span className="leading-relaxed text-slate-700">
                  <strong className="text-[#001558] block mb-0.5">
                    Uso de Información Personal *
                  </strong>
                  Autorizo a la Asociación de Guías y Scouts de Chile y al
                  Equipo Organizador del evento a recopilar, almacenar y
                  procesar mis datos personales para gestionar mi participación,
                  incluyendo compartirlos con la OMMS/comité organizador,
                  aerolíneas, aseguradoras, agencia oficial y equipo de
                  coordinación del contingente.
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  id="pub-reg-accept-conduct"
                  type="checkbox"
                  required
                  checked={acceptedCodeOfConduct}
                  onChange={(e) => setAcceptedCodeOfConduct(e.target.checked)}
                  className="mt-0.5 accent-[#001558]"
                />
                <span className="leading-relaxed text-slate-700">
                  <strong className="text-[#001558] block mb-0.5">
                    Compromiso de conducta *
                  </strong>
                  Sí me comprometo (o a mi pupilo/a) a cumplir las normas y
                  reglamentos del evento y de la AGSCH, mantener una conducta
                  responsable y respetuosa, aceptar las decisiones de
                  distribución de patrullas/unidades o labores IST, y respetar
                  las disposiciones de viaje y seguro obligatorio.
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  id="pub-reg-accept-travel"
                  type="checkbox"
                  required
                  checked={acceptedTravelRules}
                  onChange={(e) => setAcceptedTravelRules(e.target.checked)}
                  className="mt-0.5 accent-[#001558]"
                />
                <span className="leading-relaxed text-slate-700">
                  <strong className="text-[#001558] block mb-0.5">
                    Normas de Viaje y Responsabilidad *
                  </strong>
                  Sí acepto las normas de supervisión de menores, coordinación
                  de pasajes y seguro de viaje obligatorio con cobertura médica,
                  hospitalaria, de repatriación y equipaje por la duración
                  completa del viaje.
                </span>
              </label>

              <div>
                <label
                  htmlFor="pub-reg-consent-signature"
                  className="block font-bold text-slate-700 mb-1"
                >
                  Consentimiento (firma) — Escribe el nombre del Participante o
                  Apoderado/a *
                </label>
                <input
                  id="pub-reg-consent-signature"
                  type="text"
                  required
                  value={consentSignatureName}
                  onChange={(e) => setConsentSignatureName(e.target.value)}
                  placeholder="Nombre completo como declaración y firma de aceptación"
                  className={INPUT_CLASS}
                />
              </div>
            </section>

            {/* Submit Bar */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
              <p className="text-xs text-slate-500">
                Tu registro quedará inicialmente en estado{' '}
                <strong className="text-[#001558]">PRE_INSCRITO</strong> sujeto
                a validación del equipo de administración del contingente.
              </p>
              <button
                type="submit"
                disabled={submitting || idCardProcessing}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer shrink-0 transition-colors"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Enviando preinscripción...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4 text-[#FEB135]" />
                    <span>Enviar Preinscripción</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </main>

      {/* Event Selector Modal */}
      {showEventSelectorModal && events.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#001558]/50 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && activeEvent) {
              setShowEventSelectorModal(false);
            }
          }}
        >
          <div
            ref={eventModalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pub-reg-event-modal-title"
            className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
          >
            <div className="px-5 py-4 bg-[#001558] text-white border-b-4 border-b-[#FEB135] flex items-center justify-between gap-3">
              <div>
                <h2
                  id="pub-reg-event-modal-title"
                  className="text-base font-black text-white"
                >
                  Selecciona el evento al que postulas
                </h2>
                <p className="text-xs text-slate-200 mt-0.5">
                  Elige el evento activo para completar tu formulario de inscripción.
                </p>
              </div>
              {activeEvent && (
                <button
                  type="button"
                  onClick={() => setShowEventSelectorModal(false)}
                  aria-label="Cerrar selector de evento"
                  className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="p-5 space-y-2.5 max-h-[65vh] overflow-y-auto">
              {events.map((ev) => {
                const isSelected =
                  ev.code.toUpperCase() === selectedEventCode.toUpperCase();
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => {
                      setSelectedEventCode(ev.code);
                      setShowEventSelectorModal(false);
                      setSubmitError(null);
                    }}
                    className={`w-full text-left p-4 rounded-xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                      isSelected
                        ? 'border-[#001558] bg-[#EEF2FF] ring-2 ring-[#FEB135]/60'
                        : 'border-slate-200 bg-white hover:border-[#001558]/50 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[11px] font-black px-2 py-0.5 rounded bg-[#001558] text-white">
                          {ev.code}
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {ev.currency}
                        </span>
                      </div>
                      <p className="text-sm font-black text-[#001558]">
                        {ev.flagEmoji ? `${ev.flagEmoji} ` : ''}
                        {ev.name}
                      </p>
                      {(ev.city || ev.country || ev.startDate) && (
                        <p className="text-xs text-slate-500">
                          {[ev.city, ev.country].filter(Boolean).join(', ')}
                          {(ev.city || ev.country) && ev.startDate ? ' • ' : ''}
                          {ev.startDate
                            ? new Date(ev.startDate).toLocaleDateString('es-CL')
                            : ''}
                          {ev.endDate
                            ? ` – ${new Date(ev.endDate).toLocaleDateString('es-CL')}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <ChevronRight className="w-5 h-5 text-[#001558] shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
