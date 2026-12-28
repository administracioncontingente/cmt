'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  Mail,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import { AppShell, useAppShell } from '@/components/AppShell';
import { useToast } from '@/components/ui/ToastProvider';
import { formatParticipantDisplayName } from '@/lib/participantName';

interface CampaignSummaryDTO {
  id: string;
  eventId: string;
  senderEmail?: string | null;
  subjectTemplate: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  openedCount: number;
  successRate: number;
  openRate: number;
  status: string;
  createdAt: string;
  completedAt?: string | null;
  createdBy?: { id: string; name: string; email: string } | null;
}

interface DeliveryRowDTO {
  id: string;
  campaignId: string;
  participantId: string;
  recipientEmail: string;
  ccEmail?: string | null;
  renderedSubject: string;
  status: 'SENT' | 'FAILED' | 'SKIPPED' | string;
  provider?: string | null;
  errorMessage?: string | null;
  attempts: number;
  lastAttemptAt: string;
  sentAt?: string | null;
  openedAt?: string | null;
  lastOpenedAt?: string | null;
  openCount?: number;
  participant: {
    id: string;
    rut: string;
    firstName: string;
    lastName: string;
    secondLastName?: string | null;
    chosenName?: string | null;
    contingentRole: string;
  };
}

interface ReportsListResponse {
  campaigns: CampaignSummaryDTO[];
  summary: {
    totalCampaigns: number;
    totalSent: number;
    totalFailed: number;
    totalOpened: number;
    overallSuccessRate: number;
    overallOpenRate: number;
  };
}

function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-CL', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getCampaignStatusBadge(status: string) {
  if (status === 'COMPLETED') {
    return {
      label: 'Completada',
      className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  if (status === 'COMPLETED_WITH_ERRORS') {
    return {
      label: 'Con errores',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    label: 'En progreso',
    className: 'bg-[#EEF2FF] text-[#001558] border-[#001558]/20',
  };
}

function BulkReportsContent() {
  const { activeEvent, permissions, eventVersion } = useAppShell();
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const initialCampaignId = searchParams.get('campaignId')?.trim() || '';

  const [loadingList, setLoadingList] = useState(true);
  const [campaigns, setCampaigns] = useState<CampaignSummaryDTO[]>([]);
  const [summary, setSummary] = useState<ReportsListResponse['summary']>({
    totalCampaigns: 0,
    totalSent: 0,
    totalFailed: 0,
    totalOpened: 0,
    overallSuccessRate: 0,
    overallOpenRate: 0,
  });

  const [selectedCampaignId, setSelectedCampaignId] =
    useState<string>(initialCampaignId);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [selectedCampaign, setSelectedCampaign] =
    useState<CampaignSummaryDTO | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryRowDTO[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const [retryingAll, setRetryingAll] = useState(false);
  const [retryingSingleId, setRetryingSingleId] = useState<string | null>(null);
  const [retryProgress, setRetryProgress] = useState<{
    done: number;
    total: number;
    recovered: number;
    stillFailed: number;
  } | null>(null);

  const activeEventId = activeEvent?.id ?? null;
  const canManageCrm = Boolean(permissions?.canManageCrm);

  const loadCampaigns = useCallback(async () => {
    if (!activeEventId) {
      setCampaigns([]);
      setLoadingList(false);
      return;
    }
    setLoadingList(true);
    try {
      const res = await fetch(
        `/api/inbox/bulk/reports?eventId=${encodeURIComponent(activeEventId)}`
      );
      if (res.ok) {
        const data = (await res.json()) as ReportsListResponse;
        setCampaigns(data.campaigns || []);
        setSummary(
          data.summary || {
            totalCampaigns: 0,
            totalSent: 0,
            totalFailed: 0,
            overallSuccessRate: 0,
          }
        );
      }
    } catch (err) {
      console.error('Error loading bulk email reports:', err);
    } finally {
      setLoadingList(false);
    }
  }, [activeEventId]);

  const loadCampaignDetail = useCallback(async (campaignId: string) => {
    if (!campaignId) {
      setSelectedCampaign(null);
      setDeliveries([]);
      return;
    }
    setLoadingDetail(true);
    try {
      const res = await fetch(
        `/api/inbox/bulk/reports/${encodeURIComponent(campaignId)}`
      );
      if (res.ok) {
        const data = (await res.json()) as {
          campaign: CampaignSummaryDTO;
          deliveries: DeliveryRowDTO[];
        };
        setSelectedCampaign(data.campaign);
        setDeliveries(data.deliveries || []);
      }
    } catch (err) {
      console.error('Error loading campaign detail:', err);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      await Promise.resolve();
      if (cancelled) return;
      const shouldLoadInitial = Boolean(initialCampaignId) && eventVersion === 0;
      setSelectedCampaignId(shouldLoadInitial ? initialCampaignId : '');
      setSelectedCampaign(null);
      setDeliveries([]);
      setStatusFilter('ALL');
      setSearchTerm('');
      setRetryProgress(null);
      await loadCampaigns();
      if (!cancelled && shouldLoadInitial && initialCampaignId) {
        await loadCampaignDetail(initialCampaignId);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [eventVersion, loadCampaigns, loadCampaignDetail, initialCampaignId]);

  const handleSelectCampaign = (campaignId: string) => {
    setSelectedCampaignId(campaignId);
    setStatusFilter('ALL');
    setSearchTerm('');
    setRetryProgress(null);
    void loadCampaignDetail(campaignId);
  };

  const filteredDeliveries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return deliveries.filter((d) => {
      if (statusFilter === 'OPENED') {
        if (d.status !== 'SENT' || !d.openedAt) return false;
      } else if (statusFilter === 'UNOPENED') {
        if (d.status !== 'SENT' || Boolean(d.openedAt)) return false;
      } else if (statusFilter !== 'ALL' && d.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const fullName = formatParticipantDisplayName(d.participant).toLowerCase();
      return (
        fullName.includes(q) ||
        d.participant.rut.toLowerCase().includes(q) ||
        d.recipientEmail.toLowerCase().includes(q) ||
        (d.errorMessage || '').toLowerCase().includes(q)
      );
    });
  }, [deliveries, statusFilter, searchTerm]);

  const handleRetryFailedBatch = async (campaignId: string, singleDeliveryId?: string) => {
    if (!canManageCrm) return;

    if (singleDeliveryId) {
      setRetryingSingleId(singleDeliveryId);
      try {
        const res = await fetch(
          `/api/inbox/bulk/reports/${encodeURIComponent(campaignId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deliveryIds: [singleDeliveryId] }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          sentCount?: number;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Error al reintentar');
        if ((data.sentCount ?? 0) > 0) {
          toast.success('Correo reenviado correctamente');
        } else {
          toast.error('El correo volvió a fallar en este intento');
        }
        await Promise.all([loadCampaignDetail(campaignId), loadCampaigns()]);
      } catch (err: unknown) {
        toast.error(
          err instanceof Error ? err.message : 'No se pudo reintentar'
        );
      } finally {
        setRetryingSingleId(null);
      }
      return;
    }

    // Retry all failed in batches of 10
    setRetryingAll(true);
    const targetCampaign =
      selectedCampaign?.id === campaignId
        ? selectedCampaign
        : campaigns.find((c) => c.id === campaignId);
    const totalToRetry = targetCampaign?.failedCount || 0;
    let done = 0;
    let recovered = 0;
    let stillFailed = 0;

    setRetryProgress({ done: 0, total: totalToRetry, recovered: 0, stillFailed: 0 });

    try {
      // Loop while backend finds FAILED items (up to 50 iterations safety)
      for (let round = 0; round < 50; round++) {
        const res = await fetch(
          `/api/inbox/bulk/reports/${encodeURIComponent(campaignId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          retriedCount?: number;
          sentCount?: number;
          failedCount?: number;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Error reintentando envíos');
        }
        const retried = data.retriedCount ?? 0;
        if (retried === 0) break;

        done += retried;
        recovered += data.sentCount ?? 0;
        stillFailed += data.failedCount ?? 0;
        setRetryProgress({
          done,
          total: Math.max(totalToRetry, done),
          recovered,
          stillFailed,
        });

        // Stop if none succeeded in this round to avoid infinite loop on permanent error (e.g. daily quota)
        if ((data.sentCount ?? 0) === 0 || retried < 10) break;
        await new Promise((resolve) => setTimeout(resolve, 400));
      }

      if (recovered > 0 && stillFailed === 0) {
        toast.success(`Reintento exitoso: ${recovered} correos recuperados`);
      } else if (recovered > 0) {
        toast.success(
          `Reintento completado: ${recovered} recuperados, ${stillFailed} siguen con error`
        );
      } else {
        toast.error('Los correos fallidos no pudieron enviarse aún');
      }

      await Promise.all([loadCampaignDetail(campaignId), loadCampaigns()]);
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : 'Error reintentando fallidos'
      );
    } finally {
      setRetryingAll(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-white border border-slate-200 border-t-4 border-t-[#001558] rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/crm"
            className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#001558] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver al Centro CRM y Envío Masivo
          </Link>
          <h1 className="text-xl sm:text-2xl font-black text-[#001558] flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-[#FEB135]" />
            Reportes de Envíos Masivos
          </h1>
          <p className="text-xs text-slate-600">
            Detalle por campaña, tasa de éxito y reintento de correos fallidos para{' '}
            <strong className="text-[#001558]">
              {activeEvent?.name || 'evento activo'}
            </strong>
            .
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadCampaigns();
            if (selectedCampaignId) void loadCampaignDetail(selectedCampaignId);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F5F6F8] hover:bg-slate-200 border border-slate-200 text-[#001558] text-xs font-extrabold cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Actualizar
        </button>
      </section>

      {/* 5 KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Campañas Enviadas
          </span>
          <p className="text-2xl font-black text-[#001558] mt-1">
            {summary.totalCampaigns}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Correos Entregados
          </span>
          <p className="text-2xl font-black text-emerald-700 mt-1">
            {summary.totalSent.toLocaleString('es-CL')}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Tasa de Apertura
          </span>
          <p className="text-2xl font-black text-sky-700 mt-1">
            {summary.overallOpenRate}%
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {summary.totalOpened.toLocaleString('es-CL')} abiertos únicos
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Correos con Error
          </span>
          <p className="text-2xl font-black text-red-700 mt-1">
            {summary.totalFailed.toLocaleString('es-CL')}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs col-span-2 lg:col-span-1">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Tasa de Éxito Global
          </span>
          <p className="text-2xl font-black text-[#001558] mt-1">
            {summary.overallSuccessRate}%
          </p>
        </div>
      </section>

      {/* Campaigns List */}
      <section className="bg-white border border-slate-200 rounded-3xl shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 bg-[#F5F6F8] border-b border-slate-200 text-xs font-black text-[#001558] uppercase tracking-wider">
          Historial de Campañas ({campaigns.length})
        </div>

        {loadingList ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs font-bold text-[#001558]">
            <Loader2 className="w-5 h-5 animate-spin" />
            Cargando reportes...
          </div>
        ) : campaigns.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Mail className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-extrabold text-[#001558]">
              Aún no hay envíos masivos registrados para este evento
            </p>
            <p className="text-xs text-slate-500">
              Cuando envíes un comunicado desde CRM → Envío Masivo, aparecerá aquí su tasa de éxito y detalle por destinatario.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {campaigns.map((c) => {
              const badge = getCampaignStatusBadge(c.status);
              const isSelected = selectedCampaignId === c.id;
              return (
                <div
                  key={c.id}
                  className={`p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                    isSelected ? 'bg-[#EEF2FF]/60' : 'hover:bg-[#FFFBF0]/50'
                  }`}
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-xs font-extrabold text-[#001558]">
                        Éxito: {c.successRate}%
                      </span>
                      <span className="text-xs font-extrabold text-sky-700">
                        Apertura: {c.openRate}%
                      </span>
                      <span className="text-[11px] text-slate-500 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatDateTime(c.createdAt)}
                      </span>
                    </div>

                    <h2 className="text-sm sm:text-base font-extrabold text-[#001558] truncate">
                      {c.subjectTemplate}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                      <span>
                        Remitente: <strong>{c.senderEmail || 'Sistema'}</strong>
                      </span>
                      {c.createdBy?.name && (
                        <span>Enviado por: {c.createdBy.name}</span>
                      )}
                      <span className="text-emerald-700 font-bold">
                        ✓ {c.sentCount} enviados
                      </span>
                      <span className="text-sky-700 font-bold inline-flex items-center gap-1">
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        {c.openedCount} abiertos
                      </span>
                      {c.failedCount > 0 && (
                        <span className="text-red-700 font-bold">
                          ✕ {c.failedCount} fallidos
                        </span>
                      )}
                      {c.skippedCount > 0 && (
                        <span className="text-slate-500">
                          {c.skippedCount} omitidos
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {c.failedCount > 0 && canManageCrm && (
                      <button
                        type="button"
                        disabled={retryingAll}
                        onClick={() => {
                          setSelectedCampaignId(c.id);
                          void handleRetryFailedBatch(c.id);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FEB135] hover:bg-[#e59c22] text-[#001558] text-xs font-black cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reintentar Fallidos ({c.failedCount})
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleSelectCampaign(c.id)}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold border cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#001558] text-white border-[#001558]'
                          : 'bg-white hover:bg-[#EEF2FF] text-[#001558] border-slate-200'
                      }`}
                    >
                      <Send className="w-3.5 h-3.5" />
                      Ver Detalle ({c.sentCount + c.failedCount + c.skippedCount})
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Campaign Detail Deliveries */}
      {selectedCampaignId && (
        <section className="bg-white border border-slate-200 rounded-3xl shadow-xs overflow-hidden">
          <div className="p-4 sm:p-5 bg-[#F5F6F8] border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-black text-[#001558]">
                Detalle de Destinatarios — {selectedCampaign?.subjectTemplate || '...'}
              </h3>
              {selectedCampaign && (
                <div className="space-y-0.5 mt-0.5">
                  <p className="text-xs text-slate-600">
                    Tasa de éxito:{' '}
                    <strong className="text-[#001558]">
                      {selectedCampaign.successRate}%
                    </strong>{' '}
                    ({selectedCampaign.sentCount} enviados, {selectedCampaign.failedCount} fallidos,{' '}
                    {selectedCampaign.skippedCount} omitidos) • Tasa de apertura:{' '}
                    <strong className="text-sky-700">
                      {selectedCampaign.openRate}%
                    </strong>{' '}
                    ({selectedCampaign.openedCount} / {selectedCampaign.sentCount} entregados)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Las aperturas se registran mediante píxel de lectura; clientes con bloqueo de imágenes pueden figurar sin registro y proxies de correo (como Apple Mail) pueden pre-cargar el píxel.
                  </p>
                </div>
              )}
            </div>

            {selectedCampaign && selectedCampaign.failedCount > 0 && canManageCrm && (
              <button
                type="button"
                disabled={retryingAll}
                onClick={() => void handleRetryFailedBatch(selectedCampaign.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FEB135] hover:bg-[#e59c22] text-[#001558] text-xs font-black cursor-pointer disabled:opacity-50 shrink-0"
              >
                {retryingAll ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RotateCcw className="w-4 h-4" />
                )}
                Reintentar Todos los Fallidos ({selectedCampaign.failedCount})
              </button>
            )}
          </div>

          {retryProgress && (
            <div className="px-5 py-3 bg-[#EEF2FF] border-b border-[#001558]/15 text-xs text-[#001558] flex flex-wrap items-center justify-between gap-2 font-bold">
              <span>
                Reintentando fallidos: {retryProgress.done} / {retryProgress.total} procesados
              </span>
              <span>
                ✓ {retryProgress.recovered} recuperados • ✕ {retryProgress.stillFailed} con error
              </span>
            </div>
          )}

          {/* Filters */}
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" aria-hidden="true" />
              <input
                type="text"
                aria-label="Buscar envíos por nombre, RUT, correo o error"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por nombre, RUT, correo o mensaje de error..."
                className="w-full pl-9 pr-3 py-2 bg-[#F5F6F8] border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:border-[#001558] focus:outline-none"
              />
            </div>

            <select
              aria-label="Filtrar envíos por estado"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="sm:w-48 px-3 py-2 bg-[#F5F6F8] border border-slate-200 rounded-xl text-xs font-bold text-[#001558]"
            >
              <option value="ALL">Todos ({deliveries.length})</option>
              <option value="SENT">
                Enviados ({deliveries.filter((d) => d.status === 'SENT').length})
              </option>
              <option value="OPENED">
                Abiertos (
                {
                  deliveries.filter((d) => d.status === 'SENT' && Boolean(d.openedAt))
                    .length
                }
                )
              </option>
              <option value="UNOPENED">
                Enviados sin abrir (
                {
                  deliveries.filter((d) => d.status === 'SENT' && !d.openedAt)
                    .length
                }
                )
              </option>
              <option value="FAILED">
                Con error ({deliveries.filter((d) => d.status === 'FAILED').length})
              </option>
              <option value="SKIPPED">
                Omitidos ({deliveries.filter((d) => d.status === 'SKIPPED').length})
              </option>
            </select>
          </div>

          {loadingDetail ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs font-bold text-[#001558]">
              <Loader2 className="w-5 h-5 animate-spin" />
              Cargando detalle de destinatarios...
            </div>
          ) : filteredDeliveries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No hay envíos que coincidan con los filtros seleccionados.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F5F6F8] border-b border-slate-200 text-[11px] font-extrabold text-[#001558] uppercase">
                    <th className="py-3 px-4">Participante</th>
                    <th className="py-3 px-4">Correo</th>
                    <th className="py-3 px-4">Estado</th>
                    <th className="py-3 px-4">Apertura</th>
                    <th className="py-3 px-4">Intentos</th>
                    <th className="py-3 px-4">Detalle / Error</th>
                    <th className="py-3 px-4 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDeliveries.map((d) => (
                    <tr key={d.id} className="hover:bg-[#FFFBF0]/40">
                      <td className="py-3 px-4">
                        <p className="font-bold text-[#001558]">
                          {formatParticipantDisplayName(d.participant)}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {d.participant.rut}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="text-slate-700">{d.recipientEmail}</p>
                        {d.ccEmail && (
                          <p className="text-[10px] text-slate-500">
                            CC: {d.ccEmail}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {d.status === 'SENT' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black">
                            <CheckCircle2 className="w-3 h-3" />
                            Enviado
                          </span>
                        ) : d.status === 'FAILED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[10px] font-black">
                            <XCircle className="w-3 h-3" />
                            Error
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">
                            <AlertCircle className="w-3 h-3" />
                            Omitido
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {d.openedAt ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-black">
                              <Eye className="w-3 h-3" aria-hidden="true" />
                              Abierto
                              {(d.openCount ?? 0) > 1 ? ` (${d.openCount}x)` : ''}
                            </span>
                            <p className="text-[10px] text-slate-500">
                              {formatDateTime(d.openedAt)}
                            </p>
                          </div>
                        ) : d.status === 'SENT' ? (
                          <span className="text-[11px] text-slate-500">
                            Sin registro
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {d.attempts}
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        {d.errorMessage ? (
                          <span className="text-red-700 font-medium break-words">
                            {d.errorMessage}
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            {formatDateTime(d.sentAt || d.lastAttemptAt)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {d.status === 'FAILED' && canManageCrm && (
                          <button
                            type="button"
                            disabled={retryingSingleId === d.id || retryingAll}
                            onClick={() =>
                              void handleRetryFailedBatch(d.campaignId, d.id)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFF8E1] hover:bg-[#FEB135] border border-[#FEB135] text-[#001558] text-[11px] font-extrabold cursor-pointer disabled:opacity-50"
                          >
                            {retryingSingleId === d.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3 h-3" />
                            )}
                            Reintentar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default function BulkReportsPage() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="py-16 flex items-center justify-center text-xs font-bold text-[#001558]">
            Cargando reportes de envíos masivos...
          </div>
        }
      >
        <BulkReportsContent />
      </Suspense>
    </AppShell>
  );
}
