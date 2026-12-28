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
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { formatRut, validateRut } from '@/lib/rut';
import { formatCurrency } from '@/lib/finance';
import { STANDARD_GENDER_OPTIONS } from '@/lib/gender';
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

  // Personal info
  const [rut, setRut] = useState('');
  const [rutTouched, setRutTouched] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [secondLastName, setSecondLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState('');
  const [nationality, setNationality] = useState('Chilena');
  const [address, setAddress] = useState('');
  const [commune, setCommune] = useState('');
  const [city, setCity] = useState('');
  const [homeLatitude, setHomeLatitude] = useState('');
  const [homeLongitude, setHomeLongitude] = useState('');
  const [passport, setPassport] = useState<PassportFormValue>({
    passportType: '',
    passportNumber: '',
    passportIssuedAt: '',
    passportExpiresAt: '',
    passportCountry: '',
    passportImageUrl: '',
  });

  // Scout & contingent role
  const [contingentRole, setContingentRole] = useState('JOVEN');
  const [territorial, setTerritorial] = useState<TerritorialValue>({
    scoutZoneId: '',
    scoutZone: '',
    scoutDistrictId: '',
    scoutDistrict: '',
    scoutGroupId: '',
    scoutGroup: '',
  });
  const [scoutCurrentRole, setScoutCurrentRole] = useState('');
  const [scoutMemberNumber, setScoutMemberNumber] = useState('');

  // Guardian & medical notes
  const [guardianName, setGuardianName] = useState('');
  const [guardianRelationship, setGuardianRelationship] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [dietaryRestrictions, setDietaryRestrictions] = useState('');
  const [medicalNotes, setMedicalNotes] = useState('');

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

  const isRutValid = rut.trim().length > 0 && validateRut(rut);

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

    try {
      setSubmitting(true);
      const res = await fetch('/api/public/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: activeEvent.id,
          eventCode: activeEvent.code,
          rut,
          firstName,
          lastName,
          secondLastName,
          email,
          phone,
          birthDate: birthDate || null,
          gender: gender || null,
          nationality,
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
          scoutZone: territorial.scoutZone || null,
          scoutZoneId: territorial.scoutZoneId || null,
          scoutDistrict: territorial.scoutDistrict || null,
          scoutDistrictId: territorial.scoutDistrictId || null,
          scoutGroup: territorial.scoutGroup || null,
          scoutGroupId: territorial.scoutGroupId || null,
          scoutCurrentRole,
          scoutMemberNumber,
          guardianName,
          guardianRelationship,
          guardianPhone,
          guardianEmail,
          dietaryRestrictions,
          medicalNotes,
        }),
      });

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
    <div className="min-h-screen bg-[#F5F6F8] text-slate-800 flex flex-col font-sans">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 border-t-4 border-t-[#001558] shadow-xs">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/eventos"
              className="relative w-32 sm:w-36 h-9 block shrink-0"
              aria-label="Inicio Eventos AGSCH"
            >
              <Image
                src="/agsch-logo-color.svg"
                alt="Guías y Scouts de Chile"
                fill
                priority
                className="object-contain object-left"
              />
            </Link>
            {activeEvent && (
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500">
                <span>/</span>
                <Link
                  href={`/eventos/${encodedCode}`}
                  className="font-mono font-extrabold text-[#001558] hover:underline"
                >
                  {activeEvent.code}
                </Link>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeEvent && (
              <Link
                href={`/eventos/${encodedCode}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F5F6F8] hover:bg-slate-200 border border-slate-200 text-[#001558] text-xs font-bold transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Ver Evento</span>
              </Link>
            )}
            <Link
              href={activeEvent ? `/pagos/${encodedCode}` : '/pagos'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFFBF0] hover:bg-[#FFF8E1] border border-[#FEB135] text-[#001558] text-xs font-extrabold transition-colors"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Informar Pago</span>
            </Link>
            <Link
              href="/portal"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-extrabold transition-colors"
            >
              <UserCheck className="w-3.5 h-3.5 text-[#FEB135]" />
              <span>Portal</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section
        className="text-white border-b-4 py-8 sm:py-10 px-4 sm:px-6"
        style={{
          backgroundColor: primaryColor,
          borderBottomColor: accentColor,
        }}
      >
        <div className="max-w-5xl mx-auto space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-xs font-bold text-[#FEB135]">
            <UserPlus className="w-3.5 h-3.5" />
            Formulario Público de Preinscripción
          </span>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
            {activeEvent ? activeEvent.name : 'Inscripción de Participantes'}
          </h1>
          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-200">
            {(activeEvent?.city || activeEvent?.country) && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#FEB135]" />
                {[activeEvent.city, activeEvent.country]
                  .filter(Boolean)
                  .join(', ')}{' '}
                {activeEvent.flagEmoji || ''}
              </span>
            )}
            {activeEvent?.startDate && (
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#FEB135]" />
                {new Date(activeEvent.startDate).toLocaleDateString('es-CL')}
                {activeEvent.endDate
                  ? ` – ${new Date(activeEvent.endDate).toLocaleDateString('es-CL')}`
                  : ''}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8">
        {loadingEvents ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center flex flex-col items-center gap-3 shadow-xs">
            <Loader2 className="w-7 h-7 animate-spin text-[#001558]" />
            <p className="text-sm font-bold text-slate-600">
              Cargando formulario de inscripción...
            </p>
          </div>
        ) : eventError ? (
          <div className="bg-white border border-red-200 rounded-2xl p-8 text-center space-y-3 shadow-xs">
            <AlertCircle className="w-10 h-10 text-red-600 mx-auto" />
            <h2 className="text-lg font-black text-[#001558]">
              Evento no disponible
            </h2>
            <p className="text-sm text-slate-600">{eventError}</p>
            <Link
              href="/eventos"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold"
            >
              Ver eventos disponibles
            </Link>
          </div>
        ) : successData ? (
          <div className="bg-white border border-emerald-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-7 h-7 text-emerald-600" />
              </div>
              <div className="space-y-1">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-extrabold uppercase tracking-wider">
                  Estado: {successData.participant.status}
                </span>
                <h2 className="text-xl font-black text-[#001558]">
                  ¡Preinscripción recibida con éxito!
                </h2>
                <p className="text-sm text-slate-600">
                  Tus datos quedaron registrados en{' '}
                  <strong className="text-[#001558]">
                    {successData.event.name}
                  </strong>
                  . El equipo de administración revisará tu postulación para
                  confirmar tu cupo.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[#F5F6F8] p-4 rounded-xl border border-slate-200 text-xs">
              <div>
                <span className="text-slate-500 block">Participante</span>
                <strong className="text-[#001558] text-sm">
                  {successData.participant.firstName}{' '}
                  {successData.participant.lastName}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">RUT</span>
                <strong className="font-mono text-[#001558] text-sm">
                  {successData.participant.rut}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">Rol en Contingente</span>
                <strong className="text-[#001558] text-sm">
                  {successData.participant.contingentRole}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">Plan Referencial</span>
                <strong className="text-[#001558] text-sm">
                  {successData.plan
                    ? `${successData.plan.name} (${formatCurrency(
                        successData.plan.totalAmount,
                        successData.event.currency
                      )})`
                    : 'Por asignar'}
                </strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href={`/pagos/${encodeURIComponent(successData.event.code)}`}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-extrabold shadow-xs transition-colors"
              >
                <CreditCard className="w-4 h-4 text-[#FEB135]" />
                <span>Informar Pago Inicial</span>
              </Link>
              <Link
                href="/portal"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FFFBF0] hover:bg-[#FFF8E1] border border-[#FEB135] text-[#001558] text-xs font-extrabold transition-colors"
              >
                <UserCheck className="w-4 h-4" />
                <span>Ir al Portal del Participante</span>
              </Link>
              <Link
                href={`/eventos/${encodeURIComponent(successData.event.code)}`}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-bold transition-colors"
              >
                <span>Volver al Evento</span>
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Event Selector Bar (when accessing /inscripcion without locked event param) */}
            {!resolvedEventParam && events.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    Evento seleccionado para inscripción
                  </span>
                  <p className="text-sm font-black text-[#001558]">
                    {activeEvent
                      ? `${activeEvent.flagEmoji ? `${activeEvent.flagEmoji} ` : ''}${activeEvent.name} (${activeEvent.code})`
                      : 'Ningún evento seleccionado'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEventSelectorModal(true)}
                  className="px-4 py-2 rounded-xl bg-[#EEF2FF] hover:bg-[#dfe6ff] border border-[#001558]/20 text-[#001558] text-xs font-extrabold cursor-pointer shrink-0 transition-colors"
                >
                  {activeEvent ? 'Cambiar evento' : 'Seleccionar evento'}
                </button>
              </div>
            )}

            {submitError && (
              <div
                role="alert"
                className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs space-y-2"
              >
                <div className="flex items-start gap-2 font-bold">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
                {alreadyRegistered && activeEvent && (
                  <div className="flex flex-wrap gap-2 pl-6 pt-1">
                    <Link
                      href={`/pagos/${encodedCode}`}
                      className="px-3 py-1 rounded-lg bg-white border border-red-300 text-[#001558] font-bold hover:bg-slate-50"
                    >
                      Informar un Pago
                    </Link>
                    <Link
                      href="/portal"
                      className="px-3 py-1 rounded-lg bg-[#001558] text-white font-bold hover:bg-[#0b2370]"
                    >
                      Ingresar al Portal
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
                    Segundo Apellido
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
                    Correo Electrónico *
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
                    Teléfono / WhatsApp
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
                    Fecha de Nacimiento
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
                    Género
                  </label>
                  <select
                    id="pub-reg-gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">Seleccionar...</option>
                    {STANDARD_GENDER_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-nationality"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Nacionalidad
                  </label>
                  <input
                    id="pub-reg-nationality"
                    type="text"
                    value={nationality}
                    onChange={(e) => setNationality(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-address"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Dirección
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
                    Comuna
                  </label>
                  <input
                    id="pub-reg-commune"
                    type="text"
                    value={commune}
                    onChange={(e) => setCommune(e.target.value)}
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
                  2. Rol en el Contingente e Información Scout
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label
                    htmlFor="pub-reg-role"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Rol de Postulación *
                  </label>
                  <select
                    id="pub-reg-role"
                    value={contingentRole}
                    onChange={(e) => setContingentRole(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="JOVEN">Joven Participante</option>
                    <option value="DIRIGENTE">Dirigente / Guiadora</option>
                    <option value="IST">Equipo Internacional (IST)</option>
                    <option value="CMT">Equipo Contingente (CMT)</option>
                  </select>
                </div>

                <TerritorialCascadeFields
                  idPrefix="pub-reg"
                  value={territorial}
                  onChange={setTerritorial}
                  inputClassName={INPUT_CLASS}
                  labelClassName="block font-bold text-slate-700 mb-1"
                />

                <div>
                  <label
                    htmlFor="pub-reg-current-role"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Rama / Cargo Actual
                  </label>
                  <input
                    id="pub-reg-current-role"
                    type="text"
                    value={scoutCurrentRole}
                    onChange={(e) => setScoutCurrentRole(e.target.value)}
                    placeholder="Ej: Pionero, Caminante, Dirigente"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-reg-member"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    N° Miembro Activo (Opcional)
                  </label>
                  <input
                    id="pub-reg-member"
                    type="text"
                    value={scoutMemberNumber}
                    onChange={(e) => setScoutMemberNumber(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            </section>

            {/* 3. Contacto de Emergencia y Notas Médicas */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
                <HeartPulse className="w-4 h-4 text-red-600" />
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  3. Contacto de Emergencia / Apoderado y Salud
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label
                    htmlFor="pub-reg-gname"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Nombre Apoderado / Contacto de Emergencia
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
                    Teléfono de Emergencia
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
                    Correo Apoderado / Emergencia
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

            {/* Submit Bar */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
              <p className="text-xs text-slate-500">
                Tu registro quedará inicialmente en estado{' '}
                <strong className="text-[#001558]">PRE_INSCRITO</strong> sujeto
                a validación del equipo de administración del contingente.
              </p>
              <button
                type="submit"
                disabled={submitting}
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
