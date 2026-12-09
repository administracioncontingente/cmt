'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  FileText,
  Globe,
  HeartPulse,
  LayoutDashboard,
  Loader2,
  Mail,
  MapPin,
  RefreshCw,
  Send,
  ShieldCheck,
  Shirt,
  Tent,
  Ticket,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useAppShell } from '@/components/AppShell';
import { formatCurrency } from '@/lib/finance';
import type { PanelCrmStatusCounts, PanelDashboardDTO } from '@/types/domain';

const CRM_STATUS_META: Array<{
  key: keyof PanelCrmStatusCounts;
  label: string;
  barClass: string;
  badgeClass: string;
}> = [
  {
    key: 'ABIERTA',
    label: 'Abierta',
    barClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    key: 'EN_PROCESO',
    label: 'En Proceso',
    barClass: 'bg-[#001558]',
    badgeClass: 'bg-[#EEF2FF] text-[#001558] border-[#001558]/20',
  },
  {
    key: 'ESPERANDO_RESPUESTA',
    label: 'Esperando Resp.',
    barClass: 'bg-indigo-400',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  {
    key: 'RESUELTA',
    label: 'Resuelta',
    barClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  {
    key: 'CERRADA',
    label: 'Cerrada',
    barClass: 'bg-slate-400',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
];

const ROLE_META = [
  { key: 'JOVEN', label: 'Jóvenes / Participantes', barClass: 'bg-[#001558]' },
  { key: 'DIRIGENTE', label: 'Dirigentes / Responsables', barClass: 'bg-[#FEB135]' },
  { key: 'IST', label: 'Equipo de Servicio (IST)', barClass: 'bg-emerald-600' },
  { key: 'CMT', label: 'Equipo Contingente (CMT)', barClass: 'bg-indigo-600' },
] as const;

const CATEGORY_LABELS: Record<string, string> = {
  FINANZAS: 'Finanzas / Pagos',
  CUOTAS_PAGOS: 'Cuotas y Pagos',
  REEMBOLSOS_TESORERIA: 'Reembolsos y Tesorería',
  FICHA_MEDICA: 'Ficha Médica',
  PASAJES_LOGISTICA: 'Pasajes / Logística',
  PATRULLAS_UNIDADES: 'Patrullas y Unidades',
  KIT_INDUMENTARIA: 'Kit e Indumentaria',
  SEGURO: 'Seguro',
  TRASPASO_CUPO: 'Traspaso cupo',
  CEDULA_LEGAL: 'Cédula / Documentos',
  SOPORTE_PLATAFORMA: 'Soporte y Plataforma',
  ROSTERFY: 'Rosterfy',
  CONSULTA_GENERAL: 'Consulta General',
};

export function ExecutiveDashboard() {
  const { activeEvent, eventVersion, user } = useAppShell();
  const [data, setData] = useState<PanelDashboardDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeEventId = activeEvent?.id;

  const handleRefresh = async () => {
    if (!activeEventId) return;
    setRefreshing(true);
    try {
      const res = await fetch(
        `/api/panel?eventId=${encodeURIComponent(activeEventId)}`
      );
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errBody.error || 'No se pudieron cargar los indicadores del panel.'
        );
      }
      const json = (await res.json()) as PanelDashboardDTO;
      setData(json);
      setError(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Error cargando el panel.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!activeEventId) return;
    const eventId = activeEventId;
    const controller = new AbortController();
    let cancelled = false;

    async function fetchPanel() {
      try {
        const res = await fetch(
          `/api/panel?eventId=${encodeURIComponent(eventId)}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errBody.error || 'No se pudieron cargar los indicadores del panel.'
          );
        }
        const json = (await res.json()) as PanelDashboardDTO;
        if (!cancelled) {
          setData(json);
          setError(null);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Error cargando el panel.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void fetchPanel();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeEventId, eventVersion]);

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 className="w-8 h-8 animate-spin text-[#001558]" />
        <p className="text-sm font-bold">
          Calculando indicadores estratégicos del contingente...
        </p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-red-800 text-sm flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 font-bold">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
        {activeEvent?.id && (
          <button
            type="button"
            onClick={() => void handleRefresh()}
            className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
          >
            Reintentar
          </button>
        )}
      </div>
    );
  }

  if (!data || !data.event) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-600 text-sm">
        No hay un evento activo seleccionado para mostrar en el panel.
      </div>
    );
  }

  const ev = data.event;
  const currency = data.finance.currency || 'USD';
  const maxUnitTotal = Math.max(
    40,
    ...data.organization.units.map((u) => u.total)
  );
  const maxCrmUserTotal = Math.max(
    1,
    ...data.crm.byUser.map((u) => u.total)
  );
  const maxTerrCount = Math.max(
    1,
    ...data.strategic.byTerritorium.map((t) => t.count)
  );
  const maxZoneCount = Math.max(
    1,
    ...data.strategic.topScoutZones.map((z) => z.count)
  );

  const readinessPillars = [
    {
      label: 'Recaudación',
      pct: data.finance.collectionPct,
      detail: `${formatCurrency(data.finance.totalCollected, currency)}`,
      href: '/finanzas',
      color: 'bg-[#FEB135]',
    },
    {
      label: 'Unidades Asignadas',
      pct: data.organization.unitCoveragePct,
      detail: `${data.organization.assignedToUnitCount}/${data.organization.unitEligibleCount}`,
      href: '/nomina',
      color: 'bg-[#001558]',
    },
    {
      label: 'Registro Oficial',
      pct: data.strategic.polandRegistration.pct,
      detail: `${data.strategic.polandRegistration.registered}/${data.participants.activeNonBaja}`,
      href: '/nomina',
      color: 'bg-sky-600',
    },
    {
      label: 'Tallas Uniforme / Kit',
      pct:
        data.kit.completionPct > 0
          ? data.kit.completionPct
          : data.kit.uniformSheet.informedPct,
      detail:
        data.kit.completionPct > 0
          ? `${data.kit.completedParticipants} kit completo`
          : `${data.kit.uniformSheet.informedCount} planilla`,
      href: '/kit',
      color: 'bg-indigo-600',
    },
    {
      label: 'Fichas Médicas',
      pct: data.medical.completionPct,
      detail: `${data.medical.verified + data.medical.completed}/${data.medical.totalActive}`,
      href: '/salud',
      color: 'bg-emerald-600',
    },
  ];

  const financeTotalClassified =
    data.finance.counts.completado +
    data.finance.counts.alDia +
    data.finance.counts.enMora;

  return (
    <div className="space-y-6">
      {/* 1. Executive Header + 5-Pillar Readiness Strip */}
      <section className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-6 py-5 bg-[#001558] text-white border-b-4 border-b-[#FEB135] flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/20 text-[11px] font-extrabold text-[#FEB135] uppercase tracking-wider">
                <LayoutDashboard className="w-3.5 h-3.5" />
                Panel Ejecutivo del Contingente
              </span>
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-white/10 border border-white/20">
                {ev.code}
              </span>
              {ev.daysToStart !== null && (
                <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#FEB135] text-[#001558]">
                  {ev.daysToStart > 0
                    ? `Faltan ${ev.daysToStart} días`
                    : ev.daysToStart === 0
                      ? '¡Inicia hoy!'
                      : `Iniciado hace ${Math.abs(ev.daysToStart)} días`}
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight truncate">
              {ev.name}
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
              {(ev.city || ev.country) && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#FEB135]" />
                  {[ev.city, ev.country].filter(Boolean).join(', ')}{' '}
                  {ev.flagEmoji || ''}
                </span>
              )}
              {ev.startDate && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#FEB135]" />
                  {new Date(ev.startDate).toLocaleDateString('es-CL')}
                  {ev.endDate
                    ? ` – ${new Date(ev.endDate).toLocaleDateString('es-CL')}`
                    : ''}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-[#FEB135] ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>Actualizar Panel</span>
          </button>
        </div>

        {/* 5-Pillar Readiness Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
          {readinessPillars.map((pillar) => (
            <Link
              key={pillar.label}
              href={pillar.href}
              className="p-4 hover:bg-[#F5F6F8] transition-colors space-y-2 block"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider truncate">
                  {pillar.label}
                </span>
                <span className="text-sm font-black text-[#001558]">
                  {pillar.pct}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden border border-slate-200/70">
                <div
                  className={`h-full rounded-full ${pillar.color}`}
                  style={{ width: `${Math.min(100, pillar.pct)}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-600 font-medium truncate">
                {pillar.detail}
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* 2. Participantes (Apertura por Tipo) & Situación de Pago de Cuotas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Participantes */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#001558] flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  Participantes y Apertura por Tipo
                </h2>
                <p className="text-xs text-slate-500">
                  Sobre contingente activo ({data.participants.activeNonBaja}{' '}
                  personas)
                </p>
              </div>
            </div>
            <Link
              href="/nomina"
              className="text-xs font-bold text-[#001558] hover:underline inline-flex items-center gap-1 shrink-0"
            >
              <span>Ver Nómina</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">
                Activos Confirmados
              </span>
              <strong className="text-2xl font-black text-[#001558]">
                {data.participants.activeConfirmed.toLocaleString('es-CL')}
              </strong>
            </div>
            <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">
                Total Hist. Padrón
              </span>
              <strong className="text-2xl font-black text-slate-800">
                {data.participants.totalRegistered.toLocaleString('es-CL')}
              </strong>
            </div>
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-amber-800 uppercase block">
                Preinscritos / Espera
              </span>
              <strong className="text-2xl font-black text-amber-900">
                {(
                  data.participants.preInscritos +
                  data.participants.listaEspera
                ).toLocaleString('es-CL')}
              </strong>
            </div>
            <div className="bg-red-50/60 border border-red-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-red-700 uppercase block">
                Bajas / Retirados
              </span>
              <strong className="text-2xl font-black text-red-700">
                {data.participants.bajas.toLocaleString('es-CL')}
              </strong>
              <span className="text-[10px] text-slate-500 block">
                Retención {data.participants.retentionRatePct}%
              </span>
            </div>
          </div>

          {/* Horizontal bars by role */}
          <div className="space-y-3">
            {ROLE_META.map((role) => {
              const count = data.participants.byRole[role.key] || 0;
              const pct =
                data.participants.activeNonBaja > 0
                  ? Math.round((count / data.participants.activeNonBaja) * 1000) /
                    10
                  : 0;
              return (
                <div key={role.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700">
                      {role.label}
                    </span>
                    <span className="font-mono font-extrabold text-[#001558]">
                      {count.toLocaleString('es-CL')}{' '}
                      <span className="text-slate-400 font-normal">
                        ({pct}%)
                      </span>
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${role.barClass}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Situación de Pago de Cuotas */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#FFFBF0] border border-[#FEB135]/40 text-[#001558] flex items-center justify-center">
                <Wallet className="w-5 h-5 text-[#FEB135]" />
              </div>
              <div>
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  Situación de Pago de Cuotas
                </h2>
                <p className="text-xs text-slate-500">
                  Recaudación, morosidad y flujo de pagos en {currency}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <Link
                href="/presupuesto"
                className="text-xs font-bold text-[#001558] hover:underline inline-flex items-center gap-1"
              >
                <span>Presupuesto</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                href="/finanzas"
                className="text-xs font-bold text-[#001558] hover:underline inline-flex items-center gap-1"
              >
                <span>Ir a Tesorería</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-[#EEF2FF]/60 border border-[#001558]/15 rounded-xl p-3">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">
                Recaudación Real
              </span>
              <strong className="text-lg font-black text-[#001558] block">
                {formatCurrency(data.finance.totalCollected, currency)}
              </strong>
              <span className="text-[10px] text-slate-500">
                Meta: {formatCurrency(data.finance.totalProjected, currency)} (
                {data.finance.collectionPct}%)
              </span>
            </div>
            <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">
                Saldo por Recaudar
              </span>
              <strong className="text-lg font-black text-slate-800 block">
                {formatCurrency(data.finance.totalOutstanding, currency)}
              </strong>
              <span className="text-[10px] text-slate-500">
                Activos no-baja
              </span>
            </div>
            <div className="bg-red-50/70 border border-red-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-red-700 uppercase block">
                Mora Vencida a Hoy
              </span>
              <strong className="text-lg font-black text-red-700 block">
                {formatCurrency(data.finance.totalOverdue, currency)}
              </strong>
              <span className="text-[10px] text-red-600">
                {data.finance.counts.enMora} participantes adeudan
              </span>
            </div>
          </div>

          {/* Stacked Bar by Financial Status */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-700">
                Distribución por Estado de Cuota ({financeTotalClassified}{' '}
                activos)
              </span>
              {data.finance.bajaCollected > 0 && (
                <span className="text-[11px] text-slate-500">
                  En bajas: {formatCurrency(data.finance.bajaCollected, currency)}
                </span>
              )}
            </div>
            <div className="w-full h-4 rounded-full bg-slate-100 overflow-hidden flex border border-slate-200">
              {financeTotalClassified > 0 && (
                <>
                  <div
                    className="bg-emerald-500 h-full"
                    title={`Total Pagado: ${data.finance.counts.completado}`}
                    style={{
                      width: `${(data.finance.counts.completado / financeTotalClassified) * 100}%`,
                    }}
                  />
                  <div
                    className="bg-[#001558] h-full"
                    title={`Al Día: ${data.finance.counts.alDia}`}
                    style={{
                      width: `${(data.finance.counts.alDia / financeTotalClassified) * 100}%`,
                    }}
                  />
                  <div
                    className="bg-red-500 h-full"
                    title={`En Mora / Adeuda: ${data.finance.counts.enMora}`}
                    style={{
                      width: `${(data.finance.counts.enMora / financeTotalClassified) * 100}%`,
                    }}
                  />
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] font-bold">
              <span className="inline-flex items-center gap-1.5 text-emerald-800">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                Total Pagado: {data.finance.counts.completado}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#001558]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#001558]" />
                Al Día: {data.finance.counts.alDia}
              </span>
              <span className="inline-flex items-center gap-1.5 text-red-700">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                Adeuda: {data.finance.counts.enMora}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-100 text-xs">
            <div className="flex items-center justify-between bg-[#F8FAFC] px-3 py-2 rounded-xl border border-slate-200">
              <span className="text-slate-600 font-semibold">
                Pagos últimos 30 días:
              </span>
              <strong className="font-mono text-[#001558]">
                {data.finance.paymentsLast30DaysCount} (
                {formatCurrency(data.finance.paymentsLast30DaysAmount, currency)})
              </strong>
            </div>
            <div
              className={`flex items-center justify-between px-3 py-2 rounded-xl border ${
                data.finance.pendingReviewCount > 0
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-[#F8FAFC] border-slate-200 text-slate-600'
              }`}
            >
              <span className="font-semibold">Pendientes de aprobación:</span>
              <strong className="font-mono">
                {data.finance.pendingReviewCount} (
                {formatCurrency(data.finance.pendingReviewAmount, currency)})
              </strong>
            </div>
          </div>
        </section>
      </div>

      {/* 3. Conformación de Unidades y Patrullas */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#FFFBF0] border border-[#FEB135]/40 text-[#001558] flex items-center justify-center">
              <Tent className="w-5 h-5 text-[#FEB135]" />
            </div>
            <div>
              <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                Conformación de Unidades y Patrullas
              </h2>
              <p className="text-xs text-slate-500">
                Distribución de jóvenes y dirigentes en unidades operativas y
                patrullas activas
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
            <span className="inline-flex items-center gap-1.5 text-[#001558]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#001558]" />
              Jóvenes
            </span>
            <span className="inline-flex items-center gap-1.5 text-amber-700">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FEB135]" />
              Dirigentes / Responsables
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">
              Unidades Conformadas
            </span>
            <strong className="text-xl font-black text-[#001558]">
              {data.organization.totalUnits}
            </strong>
            <span className="text-[10px] text-slate-500 block">
              Prom. {data.organization.avgPerUnit} pers./unidad
            </span>
          </div>
          <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">
              Patrullas Activas
            </span>
            <strong className="text-xl font-black text-[#001558]">
              {data.organization.totalPatrols}
            </strong>
            <span className="text-[10px] text-slate-500 block">
              Prom. {data.organization.avgPerPatrol} jóv./patrulla
            </span>
          </div>
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
            <span className="text-[10px] font-bold text-emerald-800 uppercase block">
              Cobertura de Unidad
            </span>
            <strong className="text-xl font-black text-emerald-800">
              {data.organization.unitCoveragePct}%
            </strong>
            <span className="text-[10px] text-emerald-700 block">
              {data.organization.assignedToUnitCount}/
              {data.organization.unitEligibleCount} asignados
            </span>
          </div>
          <div className="bg-[#EEF2FF]/70 border border-[#001558]/20 rounded-xl p-3">
            <span className="text-[10px] font-bold text-[#001558] uppercase block">
              Cobertura de Patrulla
            </span>
            <strong className="text-xl font-black text-[#001558]">
              {data.organization.patrolCoveragePct}%
            </strong>
            <span className="text-[10px] text-slate-600 block">
              {data.organization.assignedToPatrolCount}/
              {data.organization.youthCount} jóvenes
            </span>
          </div>
          <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3">
            <span className="text-[10px] font-bold text-amber-800 uppercase block">
              Sin Unidad (Jóv/Dir)
            </span>
            <strong className="text-xl font-black text-amber-900">
              {data.organization.unassignedUnitCount}
            </strong>
          </div>
          <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3">
            <span className="text-[10px] font-bold text-amber-800 uppercase block">
              Jóvenes sin Patrulla
            </span>
            <strong className="text-xl font-black text-amber-900">
              {data.organization.unassignedPatrolCount}
            </strong>
          </div>
        </div>

        {data.organization.units.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No hay unidades asignadas registradas todavía en este evento.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3 max-h-96 overflow-y-auto pr-1">
            {data.organization.units.map((unit) => {
              const youthWidth = (unit.jovenes / maxUnitTotal) * 100;
              const leaderWidth = (unit.dirigentes / maxUnitTotal) * 100;
              const otherWidth = (unit.otros / maxUnitTotal) * 100;
              return (
                <div key={unit.name} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#001558] truncate">
                      {unit.name}
                    </span>
                    <div className="flex items-center gap-2 shrink-0 text-[11px]">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                        {unit.patrolsCount} pat.
                      </span>
                      <span className="font-mono font-extrabold text-[#001558]">
                        {unit.total} ({unit.jovenes}J + {unit.dirigentes}D)
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden flex border border-slate-200/70">
                    <div
                      className="bg-[#001558] h-full"
                      title={`Jóvenes: ${unit.jovenes}`}
                      style={{ width: `${youthWidth}%` }}
                    />
                    <div
                      className="bg-[#FEB135] h-full"
                      title={`Dirigentes: ${unit.dirigentes}`}
                      style={{ width: `${leaderWidth}%` }}
                    />
                    {unit.otros > 0 && (
                      <div
                        className="bg-emerald-500 h-full"
                        title={`Otros: ${unit.otros}`}
                        style={{ width: `${otherWidth}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Avance Tallas de Kit & Avance Fichas Médicas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Kit & Tallas */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#001558] flex items-center justify-center">
                <Shirt className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  Avance de Tallas de Kit
                </h2>
                <p className="text-xs text-slate-500">
                  Registro por prenda en Portal y tallaje oficial de planilla
                </p>
              </div>
            </div>
            <Link
              href="/kit"
              className="text-xs font-bold text-[#001558] hover:underline inline-flex items-center gap-1 shrink-0"
            >
              <span>Ver Kit & Tallas</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-emerald-800 uppercase block">
                Kit Completo
              </span>
              <strong className="text-xl font-black text-emerald-800">
                {data.kit.completedParticipants}
              </strong>
              <span className="text-[10px] text-emerald-700 block">
                {data.kit.completionPct}% de activos
              </span>
            </div>
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-amber-800 uppercase block">
                Kit Parcial
              </span>
              <strong className="text-xl font-black text-amber-900">
                {data.kit.partialParticipants}
              </strong>
            </div>
            <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">
                Kit Pendiente
              </span>
              <strong className="text-xl font-black text-slate-700">
                {data.kit.pendingParticipants}
              </strong>
            </div>
            <div className="bg-[#EEF2FF]/70 border border-[#001558]/20 rounded-xl p-3">
              <span className="text-[10px] font-bold text-[#001558] uppercase block">
                Talla Planilla
              </span>
              <strong className="text-xl font-black text-[#001558]">
                {data.kit.uniformSheet.informedPct}%
              </strong>
              <span className="text-[10px] text-slate-600 block">
                {data.kit.uniformSheet.informedCount}/
                {data.kit.totalActiveParticipants} informadas
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            {data.kit.itemsProgress.map((item) => (
              <div key={item.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700 truncate">
                    {item.name}
                    {item.isRequired && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-500 font-semibold">
                        Oblig.
                      </span>
                    )}
                  </span>
                  <span className="font-mono font-bold text-[#001558] shrink-0">
                    {item.confirmedCount}/{data.kit.totalActiveParticipants} (
                    {item.completionPct}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#001558]"
                    style={{ width: `${Math.min(100, item.completionPct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Fichas Médicas */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center">
                <HeartPulse className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  Formación de Fichas Médicas
                </h2>
                <p className="text-xs text-slate-500">
                  Avance clínico y alertas críticas para atención en terreno
                </p>
              </div>
            </div>
            <Link
              href="/salud"
              className="text-xs font-bold text-[#001558] hover:underline inline-flex items-center gap-1 shrink-0"
            >
              <span>Ver Salud</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-700">
                Progreso Global de Ficha Médica
              </span>
              <span className="font-mono font-black text-[#001558]">
                {data.medical.verified + data.medical.completed}/
                {data.medical.totalActive} ({data.medical.completionPct}%)
              </span>
            </div>
            <div className="w-full h-4 rounded-full bg-slate-100 overflow-hidden flex border border-slate-200">
              {data.medical.totalActive > 0 && (
                <>
                  <div
                    className="bg-emerald-600 h-full"
                    title={`Verificadas: ${data.medical.verified}`}
                    style={{
                      width: `${(data.medical.verified / data.medical.totalActive) * 100}%`,
                    }}
                  />
                  <div
                    className="bg-sky-500 h-full"
                    title={`Completadas: ${data.medical.completed}`}
                    style={{
                      width: `${(data.medical.completed / data.medical.totalActive) * 100}%`,
                    }}
                  />
                  <div
                    className="bg-amber-400 h-full"
                    title={`Pendientes: ${data.medical.pending}`}
                    style={{
                      width: `${(data.medical.pending / data.medical.totalActive) * 100}%`,
                    }}
                  />
                </>
              )}
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs pt-1">
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
                <span className="text-[10px] font-bold text-emerald-800 uppercase block">
                  Verificadas
                </span>
                <strong className="text-xl font-black text-emerald-800">
                  {data.medical.verified}
                </strong>
              </div>
              <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3">
                <span className="text-[10px] font-bold text-sky-800 uppercase block">
                  Completadas
                </span>
                <strong className="text-xl font-black text-sky-800">
                  {data.medical.completed}
                </strong>
              </div>
              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3">
                <span className="text-[10px] font-bold text-amber-800 uppercase block">
                  Pendientes
                </span>
                <strong className="text-xl font-black text-amber-900">
                  {data.medical.pending}
                </strong>
              </div>
            </div>
          </div>

          {/* Clinical Alerts */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">
              Alertas Clínicas Declaradas
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="px-3 py-2 rounded-xl bg-red-50/70 border border-red-200 flex items-center justify-between">
                <span className="font-semibold text-red-800">Alergia Severa</span>
                <strong className="font-mono text-red-900">
                  {data.medical.alerts.severeAllergies}
                </strong>
              </div>
              <div className="px-3 py-2 rounded-xl bg-red-50/70 border border-red-200 flex items-center justify-between">
                <span className="font-semibold text-red-800">Porta EpiPen</span>
                <strong className="font-mono text-red-900">
                  {data.medical.alerts.epiPen}
                </strong>
              </div>
              <div className="px-3 py-2 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center justify-between">
                <span className="font-semibold text-amber-900">Cadena de Frío</span>
                <strong className="font-mono text-amber-900">
                  {data.medical.alerts.coldChain}
                </strong>
              </div>
              <div className="px-3 py-2 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center justify-between">
                <span className="font-semibold text-slate-700">Crónicos</span>
                <strong className="font-mono text-[#001558]">
                  {data.medical.alerts.chronicConditions}
                </strong>
              </div>
              <div className="px-3 py-2 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center justify-between">
                <span className="font-semibold text-slate-700">Medicación</span>
                <strong className="font-mono text-[#001558]">
                  {data.medical.alerts.regularMedication}
                </strong>
              </div>
              <div className="px-3 py-2 rounded-xl bg-[#F8FAFC] border border-slate-200 flex items-center justify-between">
                <span className="font-semibold text-slate-700">Sin Cons.</span>
                <strong className="font-mono text-[#001558]">
                  {data.medical.alerts.missingConsent}
                </strong>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* 5. Tickets CRM por Estado y por Usuario (Barras Horizontales Acumuladas) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#001558] flex items-center justify-center">
              <Ticket className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                Tickets de CRM por Estado y por Usuario
              </h2>
              <p className="text-xs text-slate-500">
                Barras horizontales acumuladas por estado de resolución
              </p>
            </div>
          </div>
          <Link
            href="/crm"
            className="text-xs font-bold text-[#001558] hover:underline inline-flex items-center gap-1 shrink-0"
          >
            <span>Abrir CRM & Casos</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* CRM Summary KPIs + Status Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">
              Total Tickets
            </span>
            <strong className="text-xl font-black text-[#001558]">
              {data.crm.total}
            </strong>
          </div>
          <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3">
            <span className="text-[10px] font-bold text-amber-800 uppercase block">
              Pendientes Activos
            </span>
            <strong className="text-xl font-black text-amber-900">
              {data.crm.openTotal}
            </strong>
          </div>
          <div className="bg-red-50/60 border border-red-200 rounded-xl p-3">
            <span className="text-[10px] font-bold text-red-700 uppercase block">
              Abiertos sin Asignar
            </span>
            <strong className="text-xl font-black text-red-700">
              {data.crm.unassignedOpen}
            </strong>
          </div>
          <div className="bg-[#EEF2FF]/70 border border-[#001558]/20 rounded-xl p-3">
            <span className="text-[10px] font-bold text-[#001558] uppercase block">
              Mis Pendientes
            </span>
            <strong className="text-xl font-black text-[#001558]">
              {data.crm.myPending}
            </strong>
          </div>
          <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3 col-span-2 sm:col-span-1">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">
              Correos sin Asociar
            </span>
            <strong className="text-xl font-black text-slate-800">
              {data.crm.unassociatedEmailsCount}
            </strong>
          </div>
        </div>

        {/* Global Status Breakdown */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC] px-4 py-3 rounded-xl border border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            {CRM_STATUS_META.map((st) => (
              <span
                key={st.key}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${st.badgeClass}`}
              >
                <span className={`w-2 h-2 rounded-full ${st.barClass}`} />
                {st.label}: {data.crm.byStatus[st.key]}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(data.crm.byCategory).map(([cat, count]) => (
              <span
                key={cat}
                className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-600"
              >
                {CATEGORY_LABELS[cat] || cat}: <strong>{count}</strong>
              </span>
            ))}
          </div>
        </div>

        {/* Horizontal Stacked Bar Chart per User */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold text-[#001558] uppercase tracking-wider">
              Carga y Estado de Tickets por Usuario (Barras Acumuladas)
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-600">
              {CRM_STATUS_META.map((st) => (
                <span key={st.key} className="inline-flex items-center gap-1">
                  <span className={`w-2.5 h-2.5 rounded-xs ${st.barClass}`} />
                  {st.label}
                </span>
              ))}
            </div>
          </div>

          {data.crm.byUser.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#F5F6F8] border border-slate-200 text-center text-xs text-slate-500">
              No hay tickets CRM registrados en este evento todavía.
            </div>
          ) : (
            <div className="space-y-3">
              {data.crm.byUser.map((uRow) => {
                const rowWidthPct = (uRow.total / maxCrmUserTotal) * 100;
                const isMe = Boolean(user?.id && uRow.userId === user.id);
                return (
                  <div
                    key={uRow.userId || '__UNASSIGNED__'}
                    className="p-3 rounded-xl border border-slate-200 bg-[#F8FAFC]/70 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`font-extrabold truncate ${
                            uRow.isUnassigned ? 'text-amber-800' : 'text-[#001558]'
                          }`}
                        >
                          {uRow.userName}
                        </span>
                        {isMe && (
                          <span className="px-1.5 py-0.2 rounded bg-[#FEB135] text-[#001558] text-[10px] font-black">
                            TÚ
                          </span>
                        )}
                        {uRow.isUnassigned && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                            Requiere asignación
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[11px]">
                        <span className="text-slate-600 font-semibold">
                          Pendientes:{' '}
                          <strong className="text-amber-800">
                            {uRow.openCount}
                          </strong>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#001558] text-white font-mono font-bold">
                          Total: {uRow.total}
                        </span>
                      </div>
                    </div>

                    {/* Horizontal stacked bar */}
                    <div className="w-full h-5 rounded-lg bg-slate-200/70 overflow-hidden p-0.5">
                      <div
                        className="h-full rounded-md overflow-hidden flex transition-all duration-300"
                        style={{ width: `${Math.max(4, rowWidthPct)}%` }}
                      >
                        {CRM_STATUS_META.map((st) => {
                          const count = uRow.counts[st.key];
                          if (!count) return null;
                          const segPct = (count / uRow.total) * 100;
                          return (
                            <div
                              key={st.key}
                              title={`${uRow.userName} • ${st.label}: ${count}`}
                              className={`${st.barClass} h-full flex items-center justify-center text-[10px] font-extrabold text-white border-r border-white/25 last:border-r-0`}
                              style={{ width: `${segPct}%` }}
                            >
                              {segPct >= 14 ? count : ''}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 text-[10px] text-slate-600 font-semibold">
                      {CRM_STATUS_META.filter((st) => uRow.counts[st.key] > 0).map(
                        (st) => (
                          <span key={st.key}>
                            {st.label}: <strong>{uRow.counts[st.key]}</strong>
                          </span>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 6. Envíos Masivos de Emails & Indicadores Estratégicos Adicionales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Bulk Emails */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#FFFBF0] border border-[#FEB135]/40 text-[#001558] flex items-center justify-center">
                <Send className="w-5 h-5 text-[#FEB135]" />
              </div>
              <div>
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  Envíos Masivos de Emails
                </h2>
                <p className="text-xs text-slate-500">
                  Campañas ejecutadas, entregabilidad y tasa de apertura
                </p>
              </div>
            </div>
            <Link
              href="/crm/reportes-envios"
              className="text-xs font-bold text-[#001558] hover:underline inline-flex items-center gap-1 shrink-0"
            >
              <span>Ver Reportes</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">
                Campañas
              </span>
              <strong className="text-xl font-black text-[#001558]">
                {data.bulkEmail.totalCampaigns}
              </strong>
            </div>
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-emerald-800 uppercase block">
                Enviados
              </span>
              <strong className="text-xl font-black text-emerald-800">
                {data.bulkEmail.totalSent.toLocaleString('es-CL')}
              </strong>
              <span className="text-[10px] text-emerald-700 block">
                Entrega {data.bulkEmail.overallSuccessRate}%
              </span>
            </div>
            <div className="bg-[#EEF2FF]/70 border border-[#001558]/20 rounded-xl p-3">
              <span className="text-[10px] font-bold text-[#001558] uppercase block">
                Aperturas Únicas
              </span>
              <strong className="text-xl font-black text-[#001558]">
                {data.bulkEmail.totalOpened.toLocaleString('es-CL')}
              </strong>
              <span className="text-[10px] text-[#001558] block">
                Tasa {data.bulkEmail.overallOpenRate}%
              </span>
            </div>
            <div className="bg-red-50/60 border border-red-200 rounded-xl p-3">
              <span className="text-[10px] font-bold text-red-700 uppercase block">
                Fallidos
              </span>
              <strong className="text-xl font-black text-red-700">
                {data.bulkEmail.totalFailed.toLocaleString('es-CL')}
              </strong>
            </div>
          </div>

          {data.bulkEmail.recentCampaigns.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#F5F6F8] border border-slate-200 text-center text-xs text-slate-500 space-y-2">
              <Mail className="w-6 h-6 text-slate-400 mx-auto" />
              <p>Aún no se han ejecutado campañas de envío masivo en este evento.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {data.bulkEmail.recentCampaigns.map((camp) => (
                <Link
                  key={camp.id}
                  href={`/crm/reportes-envios?campaignId=${encodeURIComponent(camp.id)}`}
                  className="px-3.5 py-2.5 bg-white hover:bg-[#FFFBF0] flex items-center justify-between gap-3 text-xs transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[#001558] truncate">
                      {camp.subjectTemplate}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {new Date(camp.createdAt).toLocaleDateString('es-CL')}
                      {camp.createdByName ? ` • ${camp.createdByName}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                      {camp.sentCount} env.
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#EEF2FF] text-[#001558] border border-[#001558]/20 font-bold">
                      {camp.openRate}% ap.
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Indicadores Estratégicos Adicionales */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#001558] flex items-center justify-center">
                <Globe className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                  Otros Indicadores Estratégicos
                </h2>
                <p className="text-xs text-slate-500">
                  Registro oficial internacional, portal, documentación y
                  despliegue territorial
                </p>
              </div>
            </div>
            <Link
              href="/documentos"
              className="text-xs font-bold text-[#001558] hover:underline inline-flex items-center gap-1 shrink-0"
            >
              <span>Docs & Evento</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-sky-800 uppercase">
                <ShieldCheck className="w-3.5 h-3.5" />
                Registro Oficial / Polonia
              </div>
              <strong className="text-xl font-black text-[#001558] block">
                {data.strategic.polandRegistration.pct}%
              </strong>
              <span className="text-[10px] text-slate-600 block">
                {data.strategic.polandRegistration.registered} sí /{' '}
                {data.strategic.polandRegistration.notRegistered} pend.
              </span>
            </div>

            <div className="bg-[#EEF2FF]/70 border border-[#001558]/20 rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#001558] uppercase">
                <UserCheck className="w-3.5 h-3.5" />
                Adopción del Portal
              </div>
              <strong className="text-xl font-black text-[#001558] block">
                {data.strategic.portalAdoption.activeUsersCount}
              </strong>
              <span className="text-[10px] text-slate-600 block">
                {data.strategic.portalAdoption.pct}% de activos ingresó
              </span>
            </div>

            <div className="bg-[#FFFBF0] border border-[#FEB135]/50 rounded-xl p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#001558] uppercase">
                <FileText className="w-3.5 h-3.5 text-[#FEB135]" />
                Docs Publicados
              </div>
              <strong className="text-xl font-black text-[#001558] block">
                {data.strategic.documents.publishedCount}
              </strong>
              <span className="text-[10px] text-slate-600 block">
                {data.strategic.documents.totalDownloads.toLocaleString('es-CL')}{' '}
                descargas totales
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            {/* Territorium */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">
                Distribución por Territorium
              </h3>
              <div className="space-y-1.5">
                {data.strategic.byTerritorium.map((row) => (
                  <div key={row.name} className="space-y-0.5 text-xs">
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700 truncate">
                        {row.name}
                      </span>
                      <span className="font-mono font-bold text-[#001558]">
                        {row.count} ({row.pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#001558]"
                        style={{
                          width: `${Math.min(100, (row.count / maxTerrCount) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Top Zonas Scout */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">
                Top Zonas Scout (Activos)
              </h3>
              <div className="space-y-1.5">
                {data.strategic.topScoutZones.map((zone) => (
                  <div key={zone.name} className="space-y-0.5 text-xs">
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700 truncate">
                        {zone.name}
                      </span>
                      <span className="font-mono font-bold text-[#001558]">
                        {zone.count} ({zone.pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#FEB135]"
                        style={{
                          width: `${Math.min(100, (zone.count / maxZoneCount) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
