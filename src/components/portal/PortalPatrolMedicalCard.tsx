'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileDown,
  Loader2,
  Phone,
  ShieldAlert,
  Snowflake,
  Syringe,
  Users,
} from 'lucide-react';
import type { PortalPatrolMedicalSummaryDTO } from '@/types/domain';

type PdfLangOption = 'es' | 'pl' | 'en';

const LANG_OPTIONS: Array<{
  id: PdfLangOption;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    id: 'es',
    label: 'Español',
    shortLabel: 'ES',
    hint: 'Uso en campamento por responsables de patrulla',
  },
  {
    id: 'pl',
    label: 'Polaco + ES (SOR)',
    shortLabel: 'PL + ES',
    hint: 'Ideal para entregar en ambulancias y urgencias en Polonia',
  },
  {
    id: 'en',
    label: 'Inglés + ES (WSJ)',
    shortLabel: 'EN + ES',
    hint: 'Formato internacional para equipo médico del Jamboree',
  },
];

interface PortalPatrolMedicalCardProps {
  patrolMedical: PortalPatrolMedicalSummaryDTO;
  variant?: 'full' | 'compact';
  onGoToMedicalTab?: () => void;
}

export default function PortalPatrolMedicalCard({
  patrolMedical,
  variant = 'full',
  onGoToMedicalTab,
}: PortalPatrolMedicalCardProps) {
  const [selectedLang, setSelectedLang] = useState<PdfLangOption>('es');
  const [downloading, setDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showMembers, setShowMembers] = useState(true);

  const handleDownloadPdf = async (langToUse: PdfLangOption = selectedLang) => {
    setDownloading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/portal/patrol-medical-pdf?lang=${encodeURIComponent(langToUse)}`,
        {
          method: 'GET',
          credentials: 'include',
        }
      );

      if (!res.ok) {
        let message = 'No se pudo generar el PDF médico de la patrulla.';
        try {
          const data = (await res.json()) as { error?: string };
          if (data?.error) message = data.error;
        } catch {
          // ignore non-json error body
        }
        setErrorMsg(message);
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/i);
      const filename =
        match?.[1] ||
        `fichas-medicas-patrulla-${langToUse}-${new Date().toISOString().slice(0, 10)}.pdf`;

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    } catch {
      setErrorMsg(
        'Error de conexión al descargar el PDF. Verifica tu internet e intenta nuevamente.'
      );
    } finally {
      setDownloading(false);
    }
  };

  if (variant === 'compact') {
    return (
      <section className="bg-white border border-slate-200 border-l-4 border-l-[#001558] rounded-3xl p-5 shadow-xs space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFF8E1] border border-[#FEB135] text-[#001558] text-[11px] font-extrabold">
                <Users className="w-3.5 h-3.5 text-[#001558]" />
                Adulto Responsable de Patrulla
              </span>
              {patrolMedical.criticalAlertsCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-[11px] font-extrabold">
                  <AlertTriangle className="w-3 h-3" />
                  {patrolMedical.criticalAlertsCount}{' '}
                  {patrolMedical.criticalAlertsCount === 1
                    ? 'alerta crítica'
                    : 'alertas críticas'}
                </span>
              )}
            </div>
            <h2 className="text-base font-black text-[#001558] truncate">
              Dossier Médico de Patrulla — {patrolMedical.patrolName}
            </h2>
            <p className="text-xs text-slate-600">
              {patrolMedical.unitName ? `${patrolMedical.unitName} • ` : ''}
              <strong>{patrolMedical.memberCount}</strong> integrantes activos (
              <strong>{patrolMedical.completedCount}</strong> fichas completas).
              Descarga el PDF con tabla de triage y fichas individuales con QR.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Idioma del PDF médico"
              className="inline-flex items-center rounded-xl bg-[#F5F6F8] border border-slate-200 p-0.5"
            >
              {LANG_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedLang(opt.id)}
                  title={opt.hint}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition-colors cursor-pointer ${
                    selectedLang === opt.id
                      ? 'bg-[#001558] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-[#001558]'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-black transition-colors shadow-xs cursor-pointer disabled:opacity-60"
            >
              {downloading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#FEB135]" />
              ) : (
                <FileDown className="w-4 h-4 text-[#FEB135]" />
              )}
              <span>
                {downloading ? 'Generando PDF...' : 'Descargar PDF Patrulla'}
              </span>
            </button>

            {onGoToMedicalTab && (
              <button
                type="button"
                onClick={onGoToMedicalTab}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#EEF2FF] border border-slate-300 text-[#001558] text-xs font-extrabold transition-colors cursor-pointer"
              >
                Ver detalle
              </button>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>
    );
  }

  const activeLangMeta =
    LANG_OPTIONS.find((o) => o.id === selectedLang) || LANG_OPTIONS[0];

  return (
    <section className="bg-white border border-slate-200 border-t-4 border-t-[#001558] rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
      {/* Encabezado */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFF8E1] border border-[#FEB135] text-[#001558] text-[11px] font-extrabold">
              <Users className="w-3.5 h-3.5" />
              Acceso Adulto Responsable de Patrulla
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-[11px] font-extrabold">
              <ShieldAlert className="w-3 h-3" />
              Confidencial • Emergencias
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-black text-[#001558]">
            Fichas Médicas de tu Patrulla — {patrolMedical.patrolName}
          </h2>
          <p className="text-xs text-slate-600">
            {patrolMedical.unitName
              ? `Unidad ${patrolMedical.unitName}. `
              : ''}
            Descarga en un solo archivo PDF la portada de triage rápido y la
            ficha clínica completa con código QR de cada integrante activo de tu
            patrulla (ideal para llevar impreso o en el teléfono sin conexión).
          </p>
        </div>

        {/* Selector de idioma + botón de descarga */}
        <div className="flex flex-col sm:items-end gap-2 shrink-0">
          <div
            role="group"
            aria-label="Seleccionar idioma del PDF de patrulla"
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-[#F5F6F8] border border-slate-200"
          >
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedLang(opt.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
                  selectedLang === opt.id
                    ? 'bg-[#001558] text-white shadow-2xs'
                    : 'text-slate-600 hover:text-[#001558] hover:bg-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadPdf()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs sm:text-sm font-black transition-colors shadow-xs cursor-pointer disabled:opacity-60"
          >
            {downloading ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#FEB135]" />
            ) : (
              <Download className="w-4 h-4 text-[#FEB135]" />
            )}
            <span>
              {downloading
                ? 'Generando PDF de Patrulla...'
                : `Descargar PDF (${activeLangMeta.shortLabel})`}
            </span>
          </button>
          <span className="text-[11px] text-slate-500">
            {activeLangMeta.hint}
          </span>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 4 KPIs de la patrulla */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#EEF2FF]/60 border border-[#001558]/15 rounded-2xl p-3.5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
            Integrantes Activos
          </span>
          <p className="text-xl font-black text-[#001558] mt-0.5">
            {patrolMedical.memberCount}
          </p>
          <p className="text-[11px] text-slate-600">Incluidos en el PDF</p>
        </div>

        <div
          className={`rounded-2xl p-3.5 border ${
            patrolMedical.completedCount === patrolMedical.memberCount
              ? 'bg-emerald-50 border-emerald-200'
              : 'bg-amber-50 border-amber-200'
          }`}
        >
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
            Fichas Completadas
          </span>
          <p
            className={`text-xl font-black mt-0.5 ${
              patrolMedical.completedCount === patrolMedical.memberCount
                ? 'text-emerald-800'
                : 'text-amber-800'
            }`}
          >
            {patrolMedical.completedCount} / {patrolMedical.memberCount}
          </p>
          <p className="text-[11px] text-slate-600">
            {patrolMedical.memberCount - patrolMedical.completedCount === 0
              ? 'Patrulla 100% completa'
              : `${patrolMedical.memberCount - patrolMedical.completedCount} pendiente(s)`}
          </p>
        </div>

        <div
          className={`rounded-2xl p-3.5 border ${
            patrolMedical.criticalAlertsCount > 0
              ? 'bg-red-50 border-red-200'
              : 'bg-[#F5F6F8] border-slate-200'
          }`}
        >
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
            Con Alerta Crítica
          </span>
          <p
            className={`text-xl font-black mt-0.5 ${
              patrolMedical.criticalAlertsCount > 0
                ? 'text-red-700'
                : 'text-slate-700'
            }`}
          >
            {patrolMedical.criticalAlertsCount}
          </p>
          <p className="text-[11px] text-slate-600">
            {patrolMedical.drugAllergyCount} fármacos •{' '}
            {patrolMedical.severeAllergyCount} graves
          </p>
        </div>

        <div className="bg-[#FFFBF0] border border-[#FEB135]/60 rounded-2xl p-3.5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
            EpiPen y Cadena Frío
          </span>
          <div className="flex items-center gap-3 mt-1 text-sm font-black text-[#001558]">
            <span className="inline-flex items-center gap-1">
              <Syringe className="w-4 h-4 text-red-600" />
              {patrolMedical.epiPenCount}
            </span>
            <span className="inline-flex items-center gap-1">
              <Snowflake className="w-4 h-4 text-sky-600" />
              {patrolMedical.coldChainCount}
            </span>
          </div>
          <p className="text-[11px] text-slate-600 mt-0.5">
            EpiPen • Refrigeración 2–8°C
          </p>
        </div>
      </div>

      {/* Lista desplegable de integrantes */}
      <div className="border border-slate-200 rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowMembers((prev) => !prev)}
          className="w-full px-4 py-3 bg-[#F5F6F8] hover:bg-slate-100 flex items-center justify-between text-left transition-colors cursor-pointer"
        >
          <span className="text-xs font-black text-[#001558] uppercase tracking-wider">
            Integrantes de la Patrulla ({patrolMedical.members.length})
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-600">
            {showMembers ? 'Ocultar lista' : 'Ver lista'}
            {showMembers ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </span>
        </button>

        {showMembers && (
          <div className="divide-y divide-slate-200 bg-white">
            {patrolMedical.members.map((m) => {
              const isComplete = m.completionStatus === 'COMPLETA';
              const hasCritical =
                m.hasDrugAllergies ||
                m.hasSevereAllergies ||
                m.carriesEpiPen ||
                m.requiresColdChainMedication ||
                m.requiresPermanentPower ||
                m.hasReligiousHealthBeliefs ||
                m.hasEmergencyActionPlan;

              return (
                <div
                  key={m.id}
                  className={`p-3.5 sm:px-4 flex flex-col md:flex-row md:items-center justify-between gap-2.5 ${
                    hasCritical ? 'bg-red-50/40' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs sm:text-sm font-black text-[#001558]">
                        {m.firstName} {m.lastName}
                        {m.secondLastName &&
                        !m.lastName
                          .toLowerCase()
                          .includes(m.secondLastName.toLowerCase())
                          ? ` ${m.secondLastName}`
                          : ''}
                      </span>
                      {m.isMinor && (
                        <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                          &lt;18{m.ageYears !== null && m.ageYears !== undefined ? ` (${m.ageYears}a)` : ''}
                        </span>
                      )}
                      {m.bloodType && (
                        <span className="text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200">
                          {m.bloodType}
                        </span>
                      )}
                      {m.weightKg !== null && m.weightKg !== undefined && (
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                          {m.weightKg} kg
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                          isComplete
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {isComplete && <CheckCircle2 className="w-3 h-3" />}
                        {isComplete ? 'Completa' : 'Pendiente'}
                      </span>
                    </div>

                    {/* Alertas clínicas chips */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold">
                      {m.hasDrugAllergies && (
                        <span className="px-2 py-0.5 rounded-md bg-red-600 text-white">
                          Alergia Fármacos
                        </span>
                      )}
                      {m.hasSevereAllergies && (
                        <span className="px-2 py-0.5 rounded-md bg-red-600 text-white">
                          Alergia Grave / Anafilaxia
                        </span>
                      )}
                      {m.carriesEpiPen && (
                        <span className="px-2 py-0.5 rounded-md bg-red-100 text-red-800 border border-red-300">
                          EpiPen
                        </span>
                      )}
                      {m.requiresColdChainMedication && (
                        <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-900 border border-sky-300">
                          Cadena Frío 2-8°C
                        </span>
                      )}
                      {m.requiresPermanentPower && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                          Energía Permanente
                        </span>
                      )}
                      {m.hasEmergencyActionPlan && (
                        <span className="px-2 py-0.5 rounded-md bg-orange-100 text-orange-900 border border-orange-300">
                          Plan de Acción
                        </span>
                      )}
                      {m.hasReligiousHealthBeliefs && (
                        <span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-900 border border-purple-300">
                          Restricción Religiosa
                        </span>
                      )}
                      {m.takesRegularMedication && (
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200">
                          Medicación Diaria
                        </span>
                      )}
                      {m.requiresLargerTent && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                          Carpa Grande
                        </span>
                      )}
                      {m.requiresPersonalCaregiver && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                          Cuidador
                        </span>
                      )}
                      {!hasCritical &&
                        !m.takesRegularMedication &&
                        !m.hasChronicConditions && (
                          <span className="text-slate-500 font-medium">
                            Sin alertas críticas registradas
                          </span>
                        )}
                    </div>
                  </div>

                  {/* Contacto emergencia + enlace a QR en vivo */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {m.emergencyContactPhone && (
                      <a
                        href={`tel:${m.emergencyContactPhone.replace(/\s+/g, '')}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#F5F6F8] hover:bg-slate-200 border border-slate-200 text-[11px] font-bold text-slate-700 transition-colors"
                        title={
                          m.emergencyContactName
                            ? `Contacto: ${m.emergencyContactName}`
                            : 'Teléfono de emergencia'
                        }
                      >
                        <Phone className="w-3 h-3 text-[#001558]" />
                        <span>{m.emergencyContactPhone}</span>
                      </a>
                    )}
                    {m.qrAccessCode && (
                      <Link
                        href={`/medico/${m.qrAccessCode}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#EEF2FF] hover:bg-[#001558] text-[#001558] hover:text-white border border-[#001558]/20 text-[11px] font-extrabold transition-colors"
                      >
                        <span>Ficha QR</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Nota de confidencialidad */}
      <p className="text-[11px] text-slate-500 leading-relaxed">
        <strong>Uso confidencial (Ley 19.628 / RODO-GDPR):</strong> Este
        documento contiene datos sensibles de salud de tu patrulla. Compártelo
        únicamente con personal médico, emergencias (112/999) o el equipo de
        salud del contingente en caso necesario, y resguarda las copias
        impresas o descargadas.
      </p>
    </section>
  );
}
