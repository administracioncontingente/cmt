'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  Phone,
  PhoneOff,
  RefreshCw,
  Shield,
  Heart,
  Droplet,
  Pill,
  Syringe,
  FileText,
  UserCheck,
  CheckCircle2,
  Printer,
  Loader2,
} from 'lucide-react';
import { BLOOD_TYPES_MAP } from '@/lib/medicalTranslation';
import {
  ALLERGY_SEVERITY_LABELS,
  WSJ_ACTIVITY_COMFORT_ITEMS,
  evaluateTetanusBoosterStatus,
  formatBloodTypeShort,
  getAllergenLabel,
  isEuEeaNationality,
  normalizeInternationalPhone,
  parseActivityComfortJson,
  parseFoodAllergiesJson,
} from '@/lib/medicalCatalog';
import { formatParticipantDisplayName } from '@/lib/participantName';
import { formatPassportDate } from '@/lib/passport';
import type { ParticipantDTO, MedicalRecordDTO } from '@/types/domain';

interface EmergencyParticipantDTO extends Omit<ParticipantDTO, 'event'> {
  event?: {
    name?: string | null;
    shortName?: string | null;
    contactPhone?: string | null;
    contactEmail?: string | null;
  } | null;
}

interface EmergencyMedicalResponse {
  success: boolean;
  participant: EmergencyParticipantDTO;
  medicalRecord: MedicalRecordDTO;
  qrEmergencyUrl?: string;
  qrDataUrl?: string;
  error?: string;
}

function calculateAgeYears(birthDate?: string | Date | null): number | null {
  if (!birthDate) return null;
  const parsed = new Date(birthDate);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - parsed.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - parsed.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < parsed.getUTCDate())) {
    age--;
  }
  return age >= 0 && age < 120 ? age : null;
}

function MedicalContent() {
  const params = useParams<{ code?: string }>();
  const code = params?.code;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<EmergencyMedicalResponse | null>(null);
  const [lang, setLang] = useState<'en' | 'pl' | 'es'>('en'); // Default English for international paramedics
  const [reloadTick, setReloadTick] = useState(0);

  const handleRetry = useCallback(() => {
    setReloadTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!code) return;
    const controller = new AbortController();
    let cancelled = false;

    async function loadRecord() {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/medical/qr/${code}`, { signal: controller.signal });
        if (!res.ok) {
          const errData = (await res.json()) as { error?: string };
          throw new Error(errData.error || 'Medical record not found');
        }
        const json = (await res.json()) as EmergencyMedicalResponse;
        if (!cancelled) {
          setData(json);
        }
      } catch (err: unknown) {
        if (!cancelled && !(err instanceof DOMException && err.name === 'AbortError')) {
          setError(err instanceof Error ? err.message : 'Error loading medical record');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadRecord();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [code, reloadTick]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex flex-col items-center justify-center p-4 text-center">
        <Loader2 className="w-10 h-10 text-[#001558] animate-spin mb-4" />
        <h2 className="text-[#001558] font-bold text-lg">Loading AGSCH Medical Profile...</h2>
        <p className="text-slate-500 text-xs mt-1">
          Ładowanie karty medycznej / Cargando ficha médica...
        </p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex flex-col items-center justify-center p-4 text-center">
        <div className="bg-white border-2 border-red-300 rounded-2xl p-6 max-w-md w-full shadow-lg space-y-3">
          <AlertTriangle className="w-12 h-12 text-red-600 mx-auto" />
          <h2 className="text-[#001558] font-black text-lg">Medical Record Error</h2>
          <p className="text-red-700 text-xs font-semibold">
            {error || 'Invalid or expired medical QR code'}
          </p>
          <p className="text-slate-500 text-[11px]">
            Nie znaleziono danych medycznych / Ficha no encontrada
          </p>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry / Ponów / Reintentar</span>
          </button>
        </div>
      </div>
    );
  }

  const { participant, medicalRecord, qrDataUrl } = data;

  const t = {
    en: {
      emergencyTitle: 'EMERGENCY MEDICAL PROFILE',
      eventBadge: 'AGSCH CHILE',
      subtitle: 'Chilean Contingent • Asociación de Guías y Scouts de Chile',
      criticalAlert: 'CRITICAL MEDICAL ALERT / HIGH RISK',
      allergies: 'Allergies & Hypersensitivities',
      epipen: 'PATIENT CARRIES EPINEPHRINE AUTO-INJECTOR (EpiPen)',
      bloodType: 'Blood Type / Rh Group',
      rutPassport: 'RUT / Passport ID',
      contingentRole: 'Contingent Role',
      genderBirth: 'Gender / Birth',
      notReported: 'Not reported',
      notSpecified: 'N/A',
      ageUnit: 'yrs',
      unitPatrol: 'Unit / Patrol',
      contingentEmergency: 'Contingent Emergency Phone',
      heightLabel: 'Height',
      weightLabel: 'Weight',
      heightNotReported: 'Height N/R',
      weightNotReported: 'Weight N/R',
      emergencyContact: 'Emergency Contact Person',
      defaultContactName: 'Guardian / Emergency Contact (N/R)',
      relationship: 'Relationship',
      defaultRelationship: 'Not reported',
      callEmergencyAction: 'Call Emergency',
      noPhoneRegistered: 'No Phone Registered',
      travelInsurance: 'International Travel Insurance',
      defaultInsuranceCompany: 'Not reported',
      policyNumber: 'Policy Number',
      defaultPolicyNumber: 'Not reported',
      insuranceEmergencyLine: 'Insurance Emergency Line',
      chronicConditions: 'Chronic Medical Conditions',
      currentMedications: 'Current Daily Medications',
      coldChain: 'COLD CHAIN REFRIGERATION REQUIRED (2-8°C)',
      dietary: 'Dietary Restrictions & Intolerances',
      vaccinations: 'Vaccinations & Tetanus Booster',
      surgeries: 'Past Surgeries & Major Trauma',
      devices: 'Medical Devices & Implants',
      physicalLimits: 'Physical & Water Activity Limitations',
      consent: 'Emergency Medical Treatment Authorization Granted',
      consentPendingTitle: 'WARNING: Medical Declaration NOT Completed or Signed',
      consentPendingDesc: 'Guardian has not yet signed emergency medical treatment authorization.',
      print: 'Print Medical Sheet',
      verified: 'Medical declaration recorded & signed by guardian',
      guardianFallback: 'Guardian',
      activeStatus: 'Active',
      qrCodeId: 'QR Code ID',
      qrCodeAlt: 'Emergency QR Code',
    },
    pl: {
      emergencyTitle: 'KARTA MEDYCZNA RATUNKOWA',
      eventBadge: 'AGSCH CHILE',
      subtitle: 'Kontyngent Chile • Asociación de Guías y Scouts de Chile',
      criticalAlert: 'KRYTYCZNE OSTRZEŻENIE MEDYCZNE / WYSOKIE RYZYKO',
      allergies: 'Alergie i Nadwrażliwości',
      epipen: 'PACJENT POSIADA AUTOWSTRZYKIWACZ Z ADRENALINĄ (EpiPen)',
      bloodType: 'Grupa Krwi / Czynnik Rh',
      rutPassport: 'RUT / Nr Paszportu',
      contingentRole: 'Rola w Kontyngencie',
      genderBirth: 'Płeć / Data ur.',
      notReported: 'Nie podano',
      notSpecified: 'B/D',
      ageUnit: 'lat',
      unitPatrol: 'Jednostka / Patrol',
      contingentEmergency: 'Telefon Alarmowy Kontyngentu',
      heightLabel: 'Wzrost',
      weightLabel: 'Waga',
      heightNotReported: 'Wzrost: B/D',
      weightNotReported: 'Waga: B/D',
      emergencyContact: 'Osoba do Kontaktu w Nagłych Wypadkach',
      defaultContactName: 'Opiekun / Kontakt Alarmowy (B/D)',
      relationship: 'Relacja',
      defaultRelationship: 'Nie podano',
      callEmergencyAction: 'Zadzwoń teraz',
      noPhoneRegistered: 'Brak zarejestrowanego numeru',
      travelInsurance: 'Międzynarodowe Ubezpieczenie Podróżne',
      defaultInsuranceCompany: 'Nie podano',
      policyNumber: 'Numer Polisy',
      defaultPolicyNumber: 'Nie podano',
      insuranceEmergencyLine: 'Linia Alarmowa Ubezpieczyciela',
      chronicConditions: 'Choroby Przewlekłe',
      currentMedications: 'Aktualnie Przyjmowane Leki',
      coldChain: 'WYMAGANE PRZECHOWYWANIE W LODÓWCE (2-8°C)',
      dietary: 'Ograniczenia Dietetyczne i Nietolerancje',
      vaccinations: 'Szczepienia i Dawka Przypominająca Przeciw Tężcowi',
      surgeries: 'Przebyte Operacje i Ciężkie Urazy',
      devices: 'Urządzenia Medyczne i Protezy',
      physicalLimits: 'Ograniczenia Aktywności Fizycznej i Wodnej',
      consent: 'Zgoda na Ratunkowe Leczenie Medyczne podczas Wydarzenia',
      consentPendingTitle: 'UWAGA: Karta Medyczna NIE została jeszcze podpisana',
      consentPendingDesc: 'Opiekun prawny nie podpisał jeszcze zgody na leczenie ratunkowe.',
      print: 'Drukuj Kartę Medyczną',
      verified: 'Deklaracja medyczna podpisana przez opiekuna',
      guardianFallback: 'Opiekun',
      activeStatus: 'Aktywna',
      qrCodeId: 'ID Kodu QR',
      qrCodeAlt: 'Ratunkowy Kod QR',
    },
    es: {
      emergencyTitle: 'FICHA MÉDICA DE EMERGENCIA',
      eventBadge: 'AGSCH CHILE',
      subtitle: 'Contingente Nacional • Asociación de Guías y Scouts de Chile',
      criticalAlert: 'ALERTA MÉDICA CRÍTICA / ALTO RIESGO',
      allergies: 'Alergias e Hipersensibilidades',
      epipen: 'EL PARTICIPANTE PORTA AUTOINYECTOR DE EPINEFRINA (EpiPen)',
      bloodType: 'Grupo Sanguíneo / Factor Rh',
      rutPassport: 'RUT / Pasaporte',
      contingentRole: 'Rol en el Contingente',
      genderBirth: 'Género / Nacimiento',
      notReported: 'No informado',
      notSpecified: 'N/A',
      ageUnit: 'años',
      unitPatrol: 'Unidad / Patrulla',
      contingentEmergency: 'Teléfono Emergencia Contingente',
      heightLabel: 'Estatura',
      weightLabel: 'Peso',
      heightNotReported: 'Estatura N/R',
      weightNotReported: 'Peso N/R',
      emergencyContact: 'Contacto de Emergencia',
      defaultContactName: 'Apoderado / Contacto (No informado)',
      relationship: 'Parentesco',
      defaultRelationship: 'No informado',
      callEmergencyAction: 'Llamar a Emergencia',
      noPhoneRegistered: 'Sin teléfono registrado',
      travelInsurance: 'Seguro de Asistencia en Viaje',
      defaultInsuranceCompany: 'No informado',
      policyNumber: 'N° de Póliza',
      defaultPolicyNumber: 'No informado',
      insuranceEmergencyLine: 'Línea de Emergencia del Seguro',
      chronicConditions: 'Condiciones Médicas Crónicas',
      currentMedications: 'Medicamentos Habituales',
      coldChain: 'REQUIERE CADENA DE FRÍO (Refrigeración 2-8°C)',
      dietary: 'Restricciones Alimentarias y Dietas',
      vaccinations: 'Vacunas y Refuerzo Antitetánico',
      surgeries: 'Cirugías y Traumatismos Previos',
      devices: 'Dispositivos Médicos e Implantes',
      physicalLimits: 'Limitaciones Físicas y Acuáticas',
      consent: 'Consentimiento para Tratamiento Médico de Emergencia en el Evento',
      consentPendingTitle: 'ATENCIÓN: Ficha médica aún no completada ni firmada',
      consentPendingDesc: 'El apoderado o participante aún no firma la declaración ni autorización médica de emergencia.',
      print: 'Imprimir Ficha',
      verified: 'Declaración médica completada y firmada por apoderado',
      guardianFallback: 'Apoderado',
      activeStatus: 'Vigente',
      qrCodeId: 'ID Código QR',
      qrCodeAlt: 'Código QR de Emergencia',
    },
  }[lang];

  const dateLocale = lang === 'pl' ? 'pl-PL' : lang === 'es' ? 'es-CL' : 'en-GB';

  const emergencyPhoneParsed = normalizeInternationalPhone(
    medicalRecord.emergencyContactPhone?.trim() || participant.guardianPhone?.trim() || ''
  );
  const emergencyPhoneDisplay = emergencyPhoneParsed.display;
  const emergencyTelHref = emergencyPhoneParsed.telHref;

  const insurancePhoneParsed = normalizeInternationalPhone(
    medicalRecord.insuranceEmergencyPhone?.trim() || ''
  );
  const insurancePhoneDisplay = insurancePhoneParsed.display;
  const insuranceTelHref = insurancePhoneParsed.telHref;

  const eventEmergencyParsed = normalizeInternationalPhone(
    participant.event?.contactPhone?.trim() || ''
  );
  const eventEmergencyPhone = eventEmergencyParsed.display;
  const eventEmergencyTelHref = eventEmergencyParsed.telHref;

  const getDrugAllergies = () => {
    if (lang === 'pl') return medicalRecord.drugAllergiesPL || medicalRecord.drugAllergiesES || '';
    if (lang === 'en') return medicalRecord.drugAllergiesEN || medicalRecord.drugAllergiesES || '';
    return medicalRecord.drugAllergiesES || '';
  };

  const getActionPlan = () => {
    if (lang === 'pl') return medicalRecord.emergencyActionPlanPL || medicalRecord.emergencyActionPlanES || '';
    if (lang === 'en') return medicalRecord.emergencyActionPlanEN || medicalRecord.emergencyActionPlanES || '';
    return medicalRecord.emergencyActionPlanES || '';
  };

  const getAllergies = () => {
    if (lang === 'pl') return medicalRecord.allergiesPL || medicalRecord.allergiesES || 'Brak zgłoszonych alergii';
    if (lang === 'en') return medicalRecord.allergiesEN || medicalRecord.allergiesES || 'No known allergies reported';
    return medicalRecord.allergiesES || 'Sin alergias conocidas';
  };

  const getConditions = () => {
    if (lang === 'pl')
      return medicalRecord.chronicConditionsPL || medicalRecord.chronicConditionsES || 'Brak chorób przewlekłych';
    if (lang === 'en')
      return medicalRecord.chronicConditionsEN || medicalRecord.chronicConditionsES || 'No chronic conditions reported';
    return medicalRecord.chronicConditionsES || 'Sin enfermedades crónicas reportadas';
  };

  const getMedications = () => {
    if (lang === 'pl')
      return medicalRecord.currentMedicationsPL || medicalRecord.currentMedicationsES || 'Brak stałych leków';
    if (lang === 'en')
      return medicalRecord.currentMedicationsEN || medicalRecord.currentMedicationsES || 'No regular medications taken';
    return medicalRecord.currentMedicationsES || 'No toma medicamentos habituales';
  };

  const getDietary = () => {
    if (lang === 'pl')
      return medicalRecord.dietaryRestrictionsPL || medicalRecord.dietaryRestrictionsES || 'Dieta standardowa';
    if (lang === 'en')
      return medicalRecord.dietaryRestrictionsEN || medicalRecord.dietaryRestrictionsES || 'Standard diet';
    return medicalRecord.dietaryRestrictionsES || 'Dieta estándar sin restricciones';
  };

  const getVaccinations = () => {
    if (lang === 'pl')
      return medicalRecord.vaccinationRecordsPL || medicalRecord.vaccinationRecordsES || t.notReported;
    if (lang === 'en')
      return medicalRecord.vaccinationRecordsEN || medicalRecord.vaccinationRecordsES || t.notReported;
    return medicalRecord.vaccinationRecordsES || t.notReported;
  };

  const getSurgeries = () => {
    if (lang === 'pl')
      return (
        medicalRecord.pastSurgeriesInjuriesPL ||
        medicalRecord.pastSurgeriesInjuriesES ||
        'Brak istotnych zabiegów w wywiadzie'
      );
    if (lang === 'en')
      return (
        medicalRecord.pastSurgeriesInjuriesEN ||
        medicalRecord.pastSurgeriesInjuriesES ||
        'No significant surgical history'
      );
    return medicalRecord.pastSurgeriesInjuriesES || 'Sin antecedentes quirúrgicos relevantes';
  };

  const getDevices = () => {
    if (lang === 'pl')
      return medicalRecord.devicesImplantsPL || medicalRecord.devicesImplantsES || 'Brak aparatów ani protez';
    if (lang === 'en') return medicalRecord.devicesImplantsEN || medicalRecord.devicesImplantsES || 'None';
    return medicalRecord.devicesImplantsES || 'No utiliza';
  };

  const getPhysicalLimits = () => {
    if (lang === 'pl')
      return (
        medicalRecord.physicalLimitationsPL ||
        medicalRecord.physicalLimitationsES ||
        t.notReported
      );
    if (lang === 'en')
      return (
        medicalRecord.physicalLimitationsEN ||
        medicalRecord.physicalLimitationsES ||
        t.notReported
      );
    return medicalRecord.physicalLimitationsES || t.notReported;
  };

  const ageYears = calculateAgeYears(participant.birthDate);
  const isMinor = ageYears !== null && ageYears < 18;
  const isDualConsentMinor = ageYears !== null && ageYears >= 16 && ageYears < 18;
  const hasEuNationality =
    isEuEeaNationality(participant.nationality) ||
    isEuEeaNationality(participant.secondNationality);

  const rawBloodType = medicalRecord.bloodType?.trim() || '';
  const bloodTypeShort = formatBloodTypeShort(rawBloodType, lang);
  const bloodTypeDisplay = rawBloodType
    ? BLOOD_TYPES_MAP[rawBloodType]?.[lang] || rawBloodType
    : t.notReported;
  const isBloodTypeKnown = Boolean(rawBloodType && rawBloodType !== 'DESCONOCIDO');

  const tetanusEval = evaluateTetanusBoosterStatus(
    medicalRecord.tetanusVaccinated,
    medicalRecord.tetanusLastDoseYear
  );

  // Banner rojo reservado ESTRICTAMENTE a riesgo vital real (evita fatiga de alertas en urgencias)
  const hasLifeThreateningAlerts =
    Boolean(medicalRecord.hasDrugAllergies) ||
    Boolean(medicalRecord.hasSevereAllergies) ||
    Boolean(medicalRecord.carriesEpiPen) ||
    Boolean(medicalRecord.requiresColdChainMedication) ||
    Boolean(medicalRecord.requiresPermanentPower) ||
    Boolean(medicalRecord.hasReligiousHealthBeliefs) ||
    Boolean(medicalRecord.emergencyActionPlanES?.trim());

  const isConsentSigned =
    medicalRecord.emergencyTreatmentConsent === true &&
    (medicalRecord.completionStatus === 'COMPLETED' ||
      medicalRecord.completionStatus === 'VERIFIED');

  const unitPatrolText = [participant.unitName, participant.patrolName]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' / ');

  return (
    <div
      lang={lang}
      className="min-h-screen bg-[#F5F6F8] text-slate-800 p-3 sm:p-6 print:bg-white print:text-black print:p-0"
    >
      <div className="max-w-4xl mx-auto space-y-4">
        {/* Top Header / Language Switcher */}
        <header className="flex flex-wrap items-center justify-between gap-3 bg-[#001558] border-b-4 border-b-[#FEB135] rounded-2xl p-4 shadow-md text-white print:rounded-none print:shadow-none">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-red-600 text-white flex items-center justify-center font-black text-2xl shadow-sm shrink-0">
              +
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-sm sm:text-base text-white tracking-tight">
                  {t.emergencyTitle}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-black bg-[#FEB135] text-[#001558] uppercase">
                  {participant.event?.shortName || participant.event?.name || t.eventBadge}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-black bg-red-600 text-white">
                  PL 112 / 999
                </span>
              </div>
              <p className="text-xs text-slate-200">{t.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 print:hidden">
            <div className="flex bg-white/10 border border-white/20 rounded-xl p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  lang === 'en' ? 'bg-[#FEB135] text-[#001558]' : 'text-slate-100 hover:text-white'
                }`}
              >
                🇬🇧 English
              </button>
              <button
                type="button"
                onClick={() => setLang('pl')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  lang === 'pl' ? 'bg-[#FEB135] text-[#001558]' : 'text-slate-100 hover:text-white'
                }`}
              >
                🇵🇱 Polski
              </button>
              <button
                type="button"
                onClick={() => setLang('es')}
                className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  lang === 'es' ? 'bg-[#FEB135] text-[#001558]' : 'text-slate-100 hover:text-white'
                }`}
              >
                🇨🇱 Español
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="p-2 rounded-xl bg-white/10 border border-white/20 text-white hover:bg-white/20 transition-colors cursor-pointer"
              title={t.print}
              aria-label={t.print}
            >
              <Printer className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Life-Threatening Critical Alerts Banner (Zero Alert Fatigue) */}
        {hasLifeThreateningAlerts && (
          <section
            aria-label={t.criticalAlert}
            className="bg-red-50 border-2 border-red-600 rounded-2xl overflow-hidden shadow-md text-red-950 print:shadow-none print:break-inside-avoid"
          >
            <div className="bg-red-600 text-white px-4 py-2.5 flex items-center gap-2 font-black text-xs sm:text-sm uppercase tracking-wider">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{t.criticalAlert}</span>
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
              {medicalRecord.hasDrugAllergies && (
                <div className="bg-white p-3.5 rounded-xl border-2 border-red-500 text-red-900 font-black shadow-2xs sm:col-span-2">
                  <span className="block text-[10px] uppercase tracking-wider text-red-700 mb-1">
                    {lang === 'pl'
                      ? 'UWAGA: ALERGIA NA LEKI (DRUG ALLERGY)'
                      : lang === 'en'
                      ? 'WARNING: DRUG / MEDICATION ALLERGY'
                      : 'ALERTA: ALERGIA A MEDICAMENTOS'}
                  </span>
                  <span>{getDrugAllergies()}</span>
                </div>
              )}
              {medicalRecord.hasSevereAllergies && (
                <div className="bg-white p-3.5 rounded-xl border-2 border-red-300 text-red-900 font-bold shadow-2xs">
                  <span className="block text-[10px] uppercase tracking-wider text-red-700 mb-1">
                    {t.allergies}
                  </span>
                  <span>{getAllergies()}</span>
                </div>
              )}
              {medicalRecord.carriesEpiPen && (
                <div className="bg-[#FFFBF0] p-3.5 rounded-xl border-2 border-[#FEB135] text-[#001558] font-black flex items-center gap-2.5 shadow-2xs">
                  <Syringe className="w-5 h-5 text-red-600 shrink-0" />
                  <span>{t.epipen}</span>
                </div>
              )}
              {medicalRecord.requiresColdChainMedication && (
                <div className="bg-sky-50 p-3.5 rounded-xl border-2 border-sky-300 text-sky-950 font-bold">
                  ❄️ {t.coldChain}
                </div>
              )}
              {medicalRecord.requiresPermanentPower && (
                <div className="bg-orange-50 p-3.5 rounded-xl border-2 border-orange-300 text-orange-950 font-bold">
                  🔌{' '}
                  {lang === 'pl'
                    ? 'WYMAGANE STAŁE ZASILANIE ELEKTRYCZNE SPRZĘTU MEDYCZNEGO'
                    : lang === 'en'
                    ? 'PERMANENT ELECTRICAL POWER REQUIRED FOR MEDICAL DEVICE'
                    : 'REQUIERE SUMINISTRO ELÉCTRICO PERMANENTE PARA EQUIPO MÉDICO'}
                </div>
              )}
              {medicalRecord.hasReligiousHealthBeliefs && (
                <div className="bg-amber-50 p-3.5 rounded-xl border-2 border-amber-400 text-amber-950 font-bold sm:col-span-2">
                  {lang === 'pl'
                    ? 'Uwaga religijna dotycząca leczenia: '
                    : lang === 'en'
                    ? 'Religious / Healthcare Restriction: '
                    : 'Restricción religiosa en atención de salud: '}
                  {medicalRecord.religiousHealthBeliefsNote || 'Declared'}
                </div>
              )}
              {medicalRecord.emergencyActionPlanES && (
                <div className="bg-white p-3.5 rounded-xl border-2 border-red-400 text-[#001558] font-bold sm:col-span-2">
                  <span className="block text-[10px] uppercase tracking-wider text-red-700 mb-1">
                    {lang === 'pl'
                      ? 'PLAN POSTĘPOWANIA W NAGŁYM WYPADKU (EMERGENCY ACTION PLAN)'
                      : lang === 'en'
                      ? 'EMERGENCY ACTION PLAN'
                      : 'PROTOCOLO / PLAN DE ACCIÓN ANTE CRISIS'}
                  </span>
                  <span>{getActionPlan()}</span>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Patient Identity & Prominent Blood Type */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs grid grid-cols-1 md:grid-cols-3 gap-4 print:shadow-none print:border-slate-300 print:break-inside-avoid">
          {/* Blood Type & Biometrics first on mobile for rapid emergency scanning */}
          <div
            className={`order-1 md:order-2 rounded-2xl p-4 flex flex-col items-center justify-center text-center shadow-2xs print:shadow-none border-2 ${
              isBloodTypeKnown
                ? 'bg-red-50 border-red-300'
                : 'bg-slate-50 border-slate-300'
            }`}
          >
            <span
              className={`text-[11px] font-black uppercase tracking-wider mb-1 ${
                isBloodTypeKnown ? 'text-red-800' : 'text-slate-600'
              }`}
            >
              {t.bloodType}
            </span>
            <div
              className={`flex items-center gap-2 text-2xl sm:text-3xl font-black leading-tight py-1 ${
                isBloodTypeKnown ? 'text-red-700' : 'text-slate-600 text-lg sm:text-xl'
              }`}
            >
              <Droplet
                className={`w-7 h-7 shrink-0 ${
                  isBloodTypeKnown ? 'text-red-600 fill-red-600' : 'text-slate-400'
                }`}
              />
              <span>{isBloodTypeKnown ? bloodTypeShort : bloodTypeDisplay}</span>
            </div>
            {isBloodTypeKnown && (
              <>
                <span className="text-[11px] font-bold text-red-900">{bloodTypeDisplay}</span>
                <span className="text-[10px] font-semibold text-slate-600 mt-1">
                  {medicalRecord.bloodTypeVerifiedLab
                    ? lang === 'pl'
                      ? '✓ Potwierdzona dokumentem laboratoryjnym'
                      : lang === 'en'
                      ? '✓ Lab-verified blood card'
                      : '✓ Confirmado por laboratorio'
                    : lang === 'pl'
                    ? 'Deklarowana — wymaga próby krzyżowej / potwierdzenia'
                    : lang === 'en'
                    ? 'Self-reported — confirm via lab crossmatch'
                    : 'Declarado — requiere confirmación de laboratorio'}
                </span>
              </>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-800 font-bold mt-2.5">
              <span className="px-2.5 py-0.5 rounded-lg bg-white border border-slate-200">
                {medicalRecord.heightCm
                  ? `${t.heightLabel}: ${medicalRecord.heightCm} cm`
                  : t.heightNotReported}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-lg border ${
                  medicalRecord.weightKg
                    ? 'bg-white border-slate-200'
                    : 'bg-amber-50 border-amber-300 text-amber-900'
                }`}
              >
                {medicalRecord.weightKg
                  ? `${t.weightLabel}: ${medicalRecord.weightKg} kg`
                  : lang === 'pl'
                  ? 'Waga: B/D (sprawdź przed dawkowaniem)'
                  : lang === 'en'
                  ? 'Weight: N/R (verify for dosing)'
                  : 'Peso: N/R (verificar para dosis)'}
              </span>
            </div>
          </div>

          <div className="order-2 md:order-1 md:col-span-2 flex flex-col justify-center space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-[#001558]">
                {formatParticipantDisplayName(participant)}
              </h1>
              {participant.cupoCode && (
                <span className="px-2.5 py-0.5 rounded-lg bg-[#FFF8E1] border border-[#FEB135] text-[#001558] text-xs font-mono font-bold">
                  {participant.cupoCode}
                </span>
              )}
              {isMinor && (
                <span className="px-2.5 py-0.5 rounded-lg bg-amber-100 border border-amber-400 text-amber-950 text-[11px] font-black uppercase">
                  {lang === 'pl'
                    ? `OSOBA MAŁOLETNIA (<18)${isDualConsentMinor ? ' • Zgoda podwójna 16-17' : ''}`
                    : lang === 'en'
                    ? `MINOR (<18)${isDualConsentMinor ? ' • Dual consent 16-17 PL' : ''}`
                    : `MENOR DE EDAD (<18)${isDualConsentMinor ? ' • Doble consentimiento 16-17' : ''}`}
                </span>
              )}
              {hasEuNationality && (
                <span className="px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-300 text-blue-900 text-[10px] font-black">
                  EU/EEA (EKUZ/EHIC)
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs text-slate-600">
              <div className="bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200">
                <span className="text-slate-500 block text-[10px] uppercase font-bold">
                  {lang === 'pl'
                    ? 'Paszport / ID (RUT)'
                    : lang === 'en'
                    ? 'Passport / National ID'
                    : 'Pasaporte / RUT'}
                </span>
                {participant.passportNumber ? (
                  <div className="space-y-0.5">
                    <span className="font-mono font-black text-[#001558] block">
                      {participant.passportNumber}
                      {participant.passportCountry ? ` (${participant.passportCountry})` : ''}
                    </span>
                    {(participant.passportType || participant.passportExpiresAt) && (
                      <span className="text-[10px] text-slate-600 block">
                        {[
                          participant.passportType,
                          participant.passportExpiresAt
                            ? `${lang === 'en' ? 'Exp.' : lang === 'pl' ? 'Ważny' : 'Vence'} ${formatPassportDate(participant.passportExpiresAt)}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-slate-500 block">
                      RUT: {participant.rut}
                    </span>
                  </div>
                ) : (
                  <span className="font-mono font-bold text-[#001558]">{participant.rut}</span>
                )}
              </div>

              <div className="bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200">
                <span className="text-slate-500 block text-[10px] uppercase font-bold">
                  {lang === 'pl'
                    ? 'Obywatelstwo / Język'
                    : lang === 'en'
                    ? 'Nationality / English'
                    : 'Nacionalidad / Inglés'}
                </span>
                <span className="font-bold text-[#001558] block">
                  {[participant.nationality, participant.secondNationality].filter(Boolean).join(' / ') || 'Chile'}
                </span>
                {participant.englishFluency && (
                  <span className="text-[10px] text-slate-600 block">
                    EN: {participant.englishFluency}
                  </span>
                )}
              </div>

              <div className="bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200 col-span-2 sm:col-span-1">
                <span className="text-slate-500 block text-[10px] uppercase font-bold">
                  {t.genderBirth}
                </span>
                <span className="font-medium text-slate-800">
                  {participant.gender || t.notReported} •{' '}
                  {participant.birthDate
                    ? `${new Date(participant.birthDate).toLocaleDateString(dateLocale)}${ageYears !== null ? ` (${ageYears} ${t.ageUnit})` : ''}`
                    : t.notReported}
                </span>
              </div>

              <div className="bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200">
                <span className="text-slate-500 block text-[10px] uppercase font-bold">
                  {t.contingentRole}
                </span>
                <span className="font-bold text-[#001558]">
                  {participant.contingentRole || t.notSpecified}
                </span>
              </div>

              {unitPatrolText && (
                <div className="bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200 col-span-2">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">
                    {t.unitPatrol}
                  </span>
                  <span className="font-bold text-[#001558]">{unitPatrolText}</span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Emergency Contacts & Insurance (with E.164 dialing + 24/7 CMT Poland) */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4 print:break-inside-avoid">
          {/* Emergency Contact */}
          <div className="bg-white border-2 border-[#001558]/15 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-3 print:shadow-none print:border-slate-300">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-black text-[#001558] uppercase tracking-wider">
                  <Phone className="w-4 h-4 text-[#FEB135]" />
                  <span>{t.emergencyContact}</span>
                </div>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                  {medicalRecord.emergencyContactLanguage || 'ES (Español)'}
                </span>
              </div>
              <p className="font-black text-[#001558] text-base">
                {medicalRecord.emergencyContactName ||
                  participant.guardianName ||
                  t.defaultContactName}
              </p>
              <p className="text-xs text-slate-600">
                {t.relationship}:{' '}
                <span className="font-bold text-slate-800">
                  {medicalRecord.emergencyContactRelation ||
                    participant.guardianRelationship ||
                    t.defaultRelationship}
                </span>
                {medicalRecord.emergencyContactNationality && (
                  <span className="text-slate-500"> • {medicalRecord.emergencyContactNationality}</span>
                )}
              </p>
            </div>

            <div className="space-y-2 pt-1">
              {emergencyTelHref ? (
                <a
                  href={emergencyTelHref}
                  className="w-full flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-black text-sm transition-colors shadow-sm print:bg-white print:text-black print:border print:border-slate-400"
                >
                  <Phone className="w-4 h-4 shrink-0" />
                  <span>{t.callEmergencyAction}:</span>
                  <span className="font-mono">{emergencyPhoneDisplay}</span>
                </a>
              ) : (
                <div
                  aria-disabled="true"
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-500 font-bold text-xs"
                >
                  <PhoneOff className="w-4 h-4 shrink-0" />
                  <span>{t.noPhoneRegistered}</span>
                </div>
              )}

              {eventEmergencyPhone && (
                <div className="bg-[#FFFBF0] border border-[#FEB135] rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#001558]">
                    {lang === 'pl'
                      ? 'CMT Chile 24/7 (EN/ES):'
                      : lang === 'en'
                      ? 'CMT Chile 24/7 (EN/ES):'
                      : 'CMT Chile 24/7:'}
                  </span>
                  {eventEmergencyTelHref ? (
                    <a
                      href={eventEmergencyTelHref}
                      className="font-mono font-black text-[#001558] underline"
                    >
                      {eventEmergencyPhone}
                    </a>
                  ) : (
                    <span className="font-mono font-bold text-[#001558]">
                      {eventEmergencyPhone}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Travel Insurance */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-3 print:shadow-none print:border-slate-300">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-black text-[#001558] uppercase tracking-wider">
                  <Shield className="w-4 h-4 text-[#FEB135]" />
                  <span>{t.travelInsurance}</span>
                </div>
                {medicalRecord.insuranceSource === 'EVENT_POLICY' && (
                  <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold">
                    {lang === 'pl' ? 'Polisa grupowa' : lang === 'en' ? 'Group policy' : 'Póliza colectiva'}
                  </span>
                )}
              </div>
              <p className="font-black text-[#001558] text-base">
                {medicalRecord.insuranceCompany || t.defaultInsuranceCompany}
              </p>
              <p className="text-xs text-slate-600">
                {t.policyNumber}:{' '}
                <span className="font-mono font-bold text-slate-900">
                  {medicalRecord.insurancePolicyNumber || t.defaultPolicyNumber}
                </span>
              </p>
            </div>

            <div className="pt-1">
              {insuranceTelHref ? (
                <a
                  href={insuranceTelHref}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#EEF2FF] hover:bg-[#dfe6ff] border border-[#001558]/25 text-[#001558] text-xs sm:text-sm font-black transition-colors print:bg-white print:border-slate-400"
                >
                  <Phone className="w-4 h-4 shrink-0" />
                  <span>{t.insuranceEmergencyLine}:</span>
                  <span className="font-mono">{insurancePhoneDisplay}</span>
                </a>
              ) : (
                <div
                  aria-disabled="true"
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-500 font-bold text-xs"
                >
                  <PhoneOff className="w-4 h-4 shrink-0" />
                  <span>{t.noPhoneRegistered}</span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Dedicated Drug Allergies (NKDA) Card — First Question of Any Polish ER Doctor */}
        <section
          className={`rounded-2xl p-4 border-2 text-xs shadow-xs print:shadow-none print:break-inside-avoid ${
            medicalRecord.hasDrugAllergies
              ? 'bg-red-50 border-red-500 text-red-950'
              : medicalRecord.noKnownDrugAllergies
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <span className="text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5">
              <Pill className="w-4 h-4" />
              {lang === 'pl'
                ? 'Alergie na Leki / Antybiotyki / NLPZ (Drug Allergies)'
                : lang === 'en'
                ? 'Drug / Medication Allergies (NKDA Check)'
                : 'Alergias a Medicamentos (Penicilina, AINEs, Látex)'}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                medicalRecord.hasDrugAllergies
                  ? 'bg-red-600 text-white'
                  : medicalRecord.noKnownDrugAllergies
                  ? 'bg-emerald-600 text-white'
                  : 'bg-amber-200 text-amber-950'
              }`}
            >
              {medicalRecord.hasDrugAllergies
                ? lang === 'pl'
                  ? 'ALERGIA NA LEKI'
                  : lang === 'en'
                  ? 'DRUG ALLERGY'
                  : 'ALERGIA A FÁRMACOS'
                : medicalRecord.noKnownDrugAllergies
                ? lang === 'pl'
                  ? 'NKDA — Brak znanych alergii na leki'
                  : lang === 'en'
                  ? 'NKDA — No Known Drug Allergies'
                  : 'NKDA — Sin alergias a medicamentos'
                : lang === 'pl'
                ? 'Nie potwierdzono — zapytaj przed podaniem leku'
                : lang === 'en'
                ? 'Not confirmed — verify before prescribing'
                : 'No declarado — confirmar antes de medicar'}
            </span>
          </div>
          {medicalRecord.hasDrugAllergies && (
            <div className="bg-white/90 rounded-xl p-2.5 border border-red-200 font-bold text-red-900">
              <p>{getDrugAllergies()}</p>
              {lang !== 'es' && medicalRecord.drugAllergiesES && (
                <p className="text-[10px] text-slate-500 font-normal mt-1">
                  Original (ES): {medicalRecord.drugAllergiesES}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Detailed Medical Information Cards */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* Food & Environmental Allergies */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2 shadow-xs print:shadow-none print:border-slate-300 print:break-inside-avoid">
            <span className="text-[10px] font-bold text-red-700 uppercase tracking-wider flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
              {t.allergies}
            </span>
            {(() => {
              const entries = Object.entries(parseFoodAllergiesJson(medicalRecord.foodAllergiesJson));
              if (entries.length === 0) return null;
              return (
                <div className="flex flex-wrap gap-1.5">
                  {entries.map(([key, sev]) => {
                    const sevInfo = ALLERGY_SEVERITY_LABELS[sev];
                    return (
                      <span
                        key={key}
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                          sevInfo.isSevere
                            ? 'bg-red-50 text-red-800 border-red-300'
                            : sev === 'Moderada'
                            ? 'bg-amber-50 text-amber-900 border-amber-300'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {getAllergenLabel(key, lang)}: {sevInfo[lang]}
                      </span>
                    );
                  })}
                </div>
              );
            })()}
            <div className="text-slate-900 font-medium bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200 space-y-1">
              <p>{getAllergies()}</p>
              {lang !== 'es' && medicalRecord.allergiesES && (
                <p className="text-[10px] text-slate-500 font-normal">
                  ES: {medicalRecord.allergiesES}
                </p>
              )}
            </div>
          </div>

          {/* Chronic Conditions */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5 shadow-xs print:shadow-none print:border-slate-300 print:break-inside-avoid">
            <span className="text-[10px] font-bold text-[#001558] uppercase tracking-wider flex items-center gap-1.5">
              <Heart className="w-3.5 h-3.5 text-[#FEB135]" />
              {t.chronicConditions}
            </span>
            <div className="text-slate-900 font-medium bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200 space-y-1">
              <p>{getConditions()}</p>
              {lang !== 'es' && medicalRecord.chronicConditionsES && (
                <p className="text-[10px] text-slate-500 font-normal">
                  ES: {medicalRecord.chronicConditionsES}
                </p>
              )}
            </div>
          </div>

          {/* Current Medications */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5 shadow-xs print:shadow-none print:border-slate-300 print:break-inside-avoid">
            <span className="text-[10px] font-bold text-[#001558] uppercase tracking-wider flex items-center gap-1.5">
              <Pill className="w-3.5 h-3.5 text-indigo-600" />
              {t.currentMedications}
            </span>
            <div className="text-slate-900 font-medium bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200 space-y-1">
              <p>{getMedications()}</p>
              {lang !== 'es' && medicalRecord.currentMedicationsES && (
                <p className="text-[10px] text-slate-500 font-normal">
                  ES: {medicalRecord.currentMedicationsES}
                </p>
              )}
            </div>
          </div>

          {/* Dietary Restrictions */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5 shadow-xs print:shadow-none print:border-slate-300 print:break-inside-avoid">
            <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-emerald-600" />
              {t.dietary}
            </span>
            <div className="text-slate-900 font-medium bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200 space-y-1">
              <p>{getDietary()}</p>
              {lang !== 'es' && medicalRecord.dietaryRestrictionsES && (
                <p className="text-[10px] text-slate-500 font-normal">
                  ES: {medicalRecord.dietaryRestrictionsES}
                </p>
              )}
            </div>
          </div>

          {/* Vaccinations with Tetanus >5/>10 yr clinical warning & KZM/MMR */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2 shadow-xs print:shadow-none print:border-slate-300 print:break-inside-avoid">
            <span className="text-[10px] font-bold text-[#001558] uppercase tracking-wider flex items-center gap-1.5">
              <Syringe className="w-3.5 h-3.5 text-sky-600" />
              {t.vaccinations}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {medicalRecord.tetanusVaccinated !== null && medicalRecord.tetanusVaccinated !== undefined && (
                <span
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                    tetanusEval.status === 'UP_TO_DATE'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-900 border-amber-300'
                  }`}
                >
                  {lang === 'pl' ? 'Tężec' : lang === 'en' ? 'Tetanus' : 'Tétanos'}:{' '}
                  {medicalRecord.tetanusVaccinated
                    ? medicalRecord.tetanusLastDoseYear || 'OK'
                    : lang === 'pl'
                    ? 'Brak'
                    : 'No'}
                </span>
              )}
              {medicalRecord.diphtheriaVaccinated !== null && medicalRecord.diphtheriaVaccinated !== undefined && (
                <span
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                    medicalRecord.diphtheriaVaccinated
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  {lang === 'pl' ? 'Błonica' : lang === 'en' ? 'Diphtheria' : 'Difteria'}:{' '}
                  {medicalRecord.diphtheriaVaccinated
                    ? medicalRecord.diphtheriaLastDoseYear || 'OK'
                    : lang === 'pl'
                    ? 'Brak'
                    : 'No'}
                </span>
              )}
              {medicalRecord.tickBorneEncephalitisVaccinated !== null &&
                medicalRecord.tickBorneEncephalitisVaccinated !== undefined && (
                  <span className="px-2 py-0.5 rounded-md border bg-sky-50 text-sky-900 border-sky-200 text-[10px] font-bold">
                    KZM (TBE): {medicalRecord.tickBorneEncephalitisVaccinated ? '✓' : 'No'}
                  </span>
                )}
              {medicalRecord.mmrVaccinated !== null && medicalRecord.mmrVaccinated !== undefined && (
                <span className="px-2 py-0.5 rounded-md border bg-sky-50 text-sky-900 border-sky-200 text-[10px] font-bold">
                  MMR: {medicalRecord.mmrVaccinated ? '✓' : 'No'}
                </span>
              )}
            </div>
            {(tetanusEval.status === 'UNVACCINATED' ||
              tetanusEval.status === 'OVERDUE' ||
              tetanusEval.status === 'DUE_DIRTY_WOUND') && (
              <p className="text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-2.5 py-1.5">
                ⚠️{' '}
                {tetanusEval.status === 'UNVACCINATED'
                  ? lang === 'pl'
                    ? 'Brak szczepienia przeciw tężcowi — przy ranie rozważ Td/Tdap + TIG.'
                    : lang === 'en'
                    ? 'Unvaccinated for Tetanus — evaluate Td/Tdap + TIG for wounds.'
                    : 'Sin vacuna antitetánica — evaluar refuerzo/TIG ante heridas.'
                  : tetanusEval.status === 'OVERDUE'
                  ? lang === 'pl'
                    ? `Ostatnia dawka tężca ≥10 lat temu (${medicalRecord.tetanusLastDoseYear}) — wymagane przypomnienie.`
                    : lang === 'en'
                    ? `Last tetanus dose ≥10 yrs ago (${medicalRecord.tetanusLastDoseYear}) — booster due.`
                    : `Última dosis de tétanos hace ≥10 años (${medicalRecord.tetanusLastDoseYear}) — requiere refuerzo.`
                  : lang === 'pl'
                  ? `Ostatnia dawka tężca ≥5 lat temu (${medicalRecord.tetanusLastDoseYear}) — rozważ dawkę przy ranie brudnej.`
                  : lang === 'en'
                  ? `Last tetanus dose ≥5 yrs ago (${medicalRecord.tetanusLastDoseYear}) — booster needed for dirty camp wounds.`
                  : `Última dosis de tétanos hace ≥5 años (${medicalRecord.tetanusLastDoseYear}) — evaluar refuerzo en heridas sucias.`}
              </p>
            )}
            <p className="text-slate-900 font-medium bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200">
              {getVaccinations()}
            </p>
          </div>

          {/* Surgeries & Trauma */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5 shadow-xs print:shadow-none print:border-slate-300 print:break-inside-avoid">
            <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-500" />
              {t.surgeries}
            </span>
            <p className="text-slate-900 font-medium bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200">
              {getSurgeries()}
            </p>
          </div>

          {/* Devices & Implants */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5 shadow-xs print:shadow-none print:border-slate-300 print:break-inside-avoid">
            <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-slate-500" />
              {t.devices}
            </span>
            {(medicalRecord.requiresBatteryCharging || medicalRecord.requiresPermanentPower) && (
              <div className="flex flex-wrap gap-1.5">
                {medicalRecord.requiresBatteryCharging && (
                  <span className="px-2 py-0.5 rounded-md bg-yellow-50 text-yellow-900 border border-yellow-300 text-[10px] font-bold">
                    {lang === 'en'
                      ? '⚡ Medical Battery Charging (CPAP)'
                      : lang === 'pl'
                      ? '⚡ Ładowanie sprzętu medycznego (CPAP)'
                      : '⚡ Carga de baterías (CPAP / equipos)'}
                  </span>
                )}
                {medicalRecord.requiresPermanentPower && (
                  <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-900 border border-orange-300 text-[10px] font-bold">
                    {lang === 'en'
                      ? '🔌 Permanent Power Supply Needed'
                      : lang === 'pl'
                      ? '🔌 Wymagane stałe zasilanie elektryczne'
                      : '🔌 Suministro eléctrico permanente'}
                  </span>
                )}
              </div>
            )}
            <p className="text-slate-900 font-medium bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200">
              {getDevices()}
            </p>
          </div>

          {/* Physical Limitations & Sensory Comfort */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5 shadow-xs print:shadow-none print:border-slate-300 print:break-inside-avoid">
            <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              {t.physicalLimits}
            </span>
            {(() => {
              const comfort = parseActivityComfortJson(medicalRecord.activityComfortJson);
              const uncomfortable = WSJ_ACTIVITY_COMFORT_ITEMS.filter(
                (item) => comfort[item.key] === false
              );
              const flags: string[] = [];
              if (medicalRecord.usesWheelchair)
                flags.push(lang === 'en' ? 'Wheelchair' : lang === 'pl' ? 'Wózek inwalidzki' : 'Silla de ruedas');
              if (medicalRecord.usesWalkingAid)
                flags.push(lang === 'en' ? 'Walking aid' : lang === 'pl' ? 'Pomoc w poruszaniu' : 'Bastón / andador');
              if (medicalRecord.requiresLargerTent)
                flags.push(lang === 'en' ? 'Larger tent' : lang === 'pl' ? 'Większy namiot' : 'Carpa más grande');
              if (medicalRecord.requiresGenderNeutralBathrooms)
                flags.push(lang === 'en' ? 'Gender-neutral facilities' : lang === 'pl' ? 'Toalety neutralne płciowo' : 'Baños género neutro');
              if (medicalRecord.requiresPersonalCaregiver)
                flags.push(
                  `${lang === 'en' ? 'Personal caregiver' : lang === 'pl' ? 'Opiekun osobisty' : 'Cuidador personal'}${
                    medicalRecord.personalCaregiverDetails ? `: ${medicalRecord.personalCaregiverDetails}` : ''
                  }`
                );
              if (flags.length === 0 && uncomfortable.length === 0) return null;
              return (
                <div className="flex flex-wrap gap-1.5">
                  {flags.map((flag) => (
                    <span
                      key={flag}
                      className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-900 border border-indigo-200 text-[10px] font-bold"
                    >
                      {flag}
                    </span>
                  ))}
                  {uncomfortable.map((item) => (
                    <span
                      key={item.key}
                      className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-semibold"
                    >
                      {item[lang]}
                    </span>
                  ))}
                </div>
              );
            })()}
            <p className="text-slate-900 font-medium bg-[#F5F6F8] p-2.5 rounded-xl border border-slate-200">
              {getPhysicalLimits()}
            </p>
          </div>
        </section>

        {/* Legal Consent & Verification Footer */}
        <footer
          className={`rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs shadow-xs print:shadow-none print:break-inside-avoid border ${
            isConsentSigned
              ? 'bg-white border-slate-200 print:border-slate-300'
              : 'bg-amber-50 border-2 border-amber-400'
          }`}
        >
          {isConsentSigned ? (
            <div className="flex items-center gap-2.5 text-emerald-700">
              <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
              <div>
                <p className="font-bold text-[#001558]">{t.consent}</p>
                <p className="text-[11px] text-slate-600">
                  {t.verified} ({medicalRecord.declaredByName || t.guardianFallback} •{' '}
                  {medicalRecord.declaredAt
                    ? new Date(medicalRecord.declaredAt).toLocaleDateString(dateLocale)
                    : t.activeStatus}
                  )
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 text-amber-900">
              <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600" />
              <div>
                <p className="font-black text-amber-950">{t.consentPendingTitle}</p>
                <p className="text-[11px] text-amber-900">{t.consentPendingDesc}</p>
              </div>
            </div>
          )}

          {qrDataUrl && (
            <div className="flex items-center gap-3 shrink-0">
              <div className="p-1 bg-white rounded-lg border border-slate-200">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrDataUrl} alt={t.qrCodeAlt} className="w-16 h-16" />
              </div>
              <span className="text-[10px] text-slate-500 font-mono">
                {t.qrCodeId}:
                <br />
                {medicalRecord.qrAccessCode}
              </span>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}

export default function EmergencyMedicalPage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F6F8] flex flex-col items-center justify-center p-4 text-center">
          <Loader2 className="w-10 h-10 text-[#001558] animate-spin mb-4" />
          <h2 className="text-[#001558] font-bold text-lg">Loading Emergency Medical Profile...</h2>
        </div>
      }
    >
      <MedicalContent />
    </React.Suspense>
  );
}
