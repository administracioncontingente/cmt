'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bus,
  CheckCircle2,
  Download,
  Loader2,
  MapPin,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { AppShell, useAppShell } from '@/components/AppShell';
import { useToast } from '@/components/ui/ToastProvider';
import { formatParticipantDisplayName } from '@/lib/participantName';

interface LogisticsRecordDTO {
  id: string;
  arrivalStatus: string;
  arrivalTransportMode: string | null;
  arrivalLocation: string | null;
  arrivalDateTime: string | null;
  arrivalCarrier: string | null;
  arrivalReference: string | null;
  departureStatus: string;
  departureTransportMode: string | null;
  departureLocation: string | null;
  departureDateTime: string | null;
  departureCarrier: string | null;
  departureReference: string | null;
  needsTransfer: boolean;
  transferGroup: string | null;
  notes: string | null;
}

interface ParticipantLogisticsRow {
  id: string;
  rut: string;
  firstName: string;
  lastName: string;
  secondLastName: string | null;
  chosenName?: string | null;
  contingentRole: string;
  unitName: string | null;
  logistics: LogisticsRecordDTO | null;
}

interface LogisticsResponse {
  event: { id: string; code: string; name: string };
  permissions: { canView: boolean; canManage: boolean };
  units: string[];
  summary: {
    activeParticipants: number;
    arrivalsConfirmed: number;
    arrivedCount: number;
    arrivalsPending: number;
    departuresConfirmed: number;
    needsTransferCount: number;
    arrivalsPct: number;
  };
  participants: ParticipantLogisticsRow[];
  total: number;
  page: number;
  totalPages: number;
}

const MODE_LABELS: Record<string, string> = {
  AVION: 'Avión',
  BUS: 'Bus',
  TREN: 'Tren',
  AUTO: 'Auto / Van',
  BARCO: 'Barco / Ferry',
  TRANSFER_OFICIAL: 'Transfer Oficial',
  OTRO: 'Otro',
};

const STATUS_BADGE: Record<string, string> = {
  PENDIENTE: 'bg-amber-50 text-amber-800 border-amber-200',
  CONFIRMADO: 'bg-blue-50 text-blue-800 border-blue-200',
  EN_TRANSITO: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  LLEGO: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  SALIO: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  NO_APLICA: 'bg-slate-100 text-slate-600 border-slate-200',
};

function toDateTimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function LogisticaContent() {
  const { activeEvent } = useAppShell();
  const activeEventId = activeEvent?.id || null;
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<LogisticsResponse | null>(null);
  const [arrivalFilter, setArrivalFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [modalMode, setModalMode] = useState<'single' | 'bulk' | null>(null);
  const [editingRow, setEditingRow] = useState<ParticipantLogisticsRow | null>(null);
  const [bulkUnit, setBulkUnit] = useState('');

  // Form fields
  const [arrStatus, setArrStatus] = useState('CONFIRMADO');
  const [arrMode, setArrMode] = useState('AVION');
  const [arrLoc, setArrLoc] = useState('');
  const [arrDt, setArrDt] = useState('');
  const [arrCarrier, setArrCarrier] = useState('');
  const [arrRef, setArrRef] = useState('');

  const [depStatus, setDepStatus] = useState('CONFIRMADO');
  const [depMode, setDepMode] = useState('AVION');
  const [depLoc, setDepLoc] = useState('');
  const [depDt, setDepDt] = useState('');
  const [depCarrier, setDepCarrier] = useState('');
  const [depRef, setDepRef] = useState('');

  const [needsTransfer, setNeedsTransfer] = useState(false);
  const [transferGroup, setTransferGroup] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchLogistics = useCallback(
    async (eventId: string, arr: string, mode: string, q: string, pg: number) => {
      const qs = new URLSearchParams({
        eventId,
        arrivalStatus: arr,
        transportMode: mode,
        page: String(pg),
        pageSize: '50',
      });
      if (q.trim()) qs.set('search', q.trim());
      const res = await fetch(`/api/logistics?${qs.toString()}`);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Error cargando logística');
      }
      return (await res.json()) as LogisticsResponse;
    },
    []
  );

  const reload = useCallback(async () => {
    if (!activeEventId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchLogistics(activeEventId, arrivalFilter, modeFilter, search, page);
      setData(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error cargando logística';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [activeEventId, arrivalFilter, modeFilter, search, page, fetchLogistics, toast]);

  useEffect(() => {
    if (!activeEventId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchLogistics(
          activeEventId,
          arrivalFilter,
          modeFilter,
          search,
          page
        );
        if (!cancelled) {
          setLoadError(null);
          setData(res);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Error cargando logística';
          setLoadError(msg);
          toast.error(msg);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeEventId, arrivalFilter, modeFilter, search, page, fetchLogistics, toast]);

  const openSingleModal = (row: ParticipantLogisticsRow) => {
    const l = row.logistics;
    setEditingRow(row);
    setArrStatus(l?.arrivalStatus || 'CONFIRMADO');
    setArrMode(l?.arrivalTransportMode || 'AVION');
    setArrLoc(l?.arrivalLocation || '');
    setArrDt(toDateTimeLocal(l?.arrivalDateTime));
    setArrCarrier(l?.arrivalCarrier || '');
    setArrRef(l?.arrivalReference || '');

    setDepStatus(l?.departureStatus || 'CONFIRMADO');
    setDepMode(l?.departureTransportMode || 'AVION');
    setDepLoc(l?.departureLocation || '');
    setDepDt(toDateTimeLocal(l?.departureDateTime));
    setDepCarrier(l?.departureCarrier || '');
    setDepRef(l?.departureReference || '');

    setNeedsTransfer(Boolean(l?.needsTransfer));
    setTransferGroup(l?.transferGroup || '');
    setNotes(l?.notes || '');
    setModalMode('single');
  };

  const openBulkModal = () => {
    setEditingRow(null);
    setBulkUnit(data?.units[0] || '');
    setArrStatus('CONFIRMADO');
    setArrMode('AVION');
    setArrLoc('');
    setArrDt('');
    setArrCarrier('');
    setArrRef('');
    setDepStatus('CONFIRMADO');
    setDepMode('AVION');
    setDepLoc('');
    setDepDt('');
    setDepCarrier('');
    setDepRef('');
    setNeedsTransfer(true);
    setTransferGroup('');
    setNotes('');
    setModalMode('bulk');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !modalMode) return;
    setSaving(true);
    try {
      const payload = {
        action: modalMode === 'bulk' ? 'bulkAssignByUnit' : 'upsertParticipant',
        eventId: activeEventId,
        participantId: editingRow?.id,
        unitName: bulkUnit,
        arrivalStatus: arrStatus,
        arrivalTransportMode: arrMode || null,
        arrivalLocation: arrLoc || null,
        arrivalDateTime: arrDt ? new Date(arrDt).toISOString() : null,
        arrivalCarrier: arrCarrier || null,
        arrivalReference: arrRef || null,
        departureStatus: depStatus,
        departureTransportMode: depMode || null,
        departureLocation: depLoc || null,
        departureDateTime: depDt ? new Date(depDt).toISOString() : null,
        departureCarrier: depCarrier || null,
        departureReference: depRef || null,
        needsTransfer,
        transferGroup: transferGroup || null,
        notes: notes || null,
      };

      const res = await fetch('/api/logistics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = (await res.json()) as { updatedCount?: number; error?: string };
      if (!res.ok) throw new Error(d.error || 'Error guardando logística');
      toast.success(
        modalMode === 'bulk'
          ? `Itinerario asignado a ${d.updatedCount || 0} participantes`
          : 'Itinerario guardado'
      );
      setModalMode(null);
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const canManage = Boolean(data?.permissions.canManage);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-[#001558]" />
        <span className="text-sm font-semibold">Cargando módulo de logística...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {loadError && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-rose-800 text-xs sm:text-sm">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void reload()}
            className="px-3 py-1.5 rounded-xl bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Plane className="w-6 h-6 text-[#001558]" />
            <h1 className="text-xl sm:text-2xl font-black text-[#001558]">
              Logística: Llegadas y Salidas
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Control de lugares de arribo/salida, medios de transporte (avión, bus, tren,
            transfer), horarios, vuelos y grupos de traslado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeEventId && (
            <a
              href={`/api/logistics?eventId=${encodeURIComponent(activeEventId)}&export=csv`}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#001558] flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Exportar Manifiesto CSV
            </a>
          )}

          {canManage && data && data.units.length > 0 && (
            <button
              type="button"
              onClick={openBulkModal}
              className="px-3.5 py-2 rounded-xl bg-[#001558] hover:bg-[#002080] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Bus className="w-4 h-4" />
              Asignar por Unidad
            </button>
          )}

          <button
            type="button"
            onClick={() => void reload()}
            aria-label="Actualizar logística"
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPIs */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>NÓMINA ACTIVA</span>
              <Users className="w-4 h-4 text-[#001558]" />
            </div>
            <p className="text-2xl font-black text-[#001558] mt-1">
              {data.summary.activeParticipants}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Requieren transfer: {data.summary.needsTransferCount}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>LLEGADAS CONFIRMADAS</span>
              <PlaneLanding className="w-4 h-4 text-blue-600" />
            </div>
            <p className="text-2xl font-black text-blue-700 mt-1">
              {data.summary.arrivalsConfirmed}{' '}
              <span className="text-sm font-bold text-slate-500">
                ({data.summary.arrivalsPct}%)
              </span>
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Pendientes por registrar: {data.summary.arrivalsPending}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>YA LLEGARON AL EVENTO</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-black text-emerald-700 mt-1">
              {data.summary.arrivedCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Check-in logístico en destino
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>SALIDAS CONFIRMADAS</span>
              <PlaneTakeoff className="w-4 h-4 text-indigo-600" />
            </div>
            <p className="text-2xl font-black text-indigo-700 mt-1">
              {data.summary.departuresConfirmed}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Itinerario de retorno registrado
            </p>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Buscar nombre, RUT, lugar, vuelo..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white"
              />
            </div>

            <select
              value={arrivalFilter}
              onChange={(e) => {
                setArrivalFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
            >
              <option value="ALL">Llegada: Todos</option>
              <option value="PENDIENTE">PENDIENTE</option>
              <option value="CONFIRMADO">CONFIRMADO</option>
              <option value="EN_TRANSITO">EN_TRANSITO</option>
              <option value="LLEGO">LLEGO</option>
              <option value="NO_APLICA">NO_APLICA</option>
            </select>

            <select
              value={modeFilter}
              onChange={(e) => {
                setModeFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
            >
              <option value="ALL">Todos los transportes</option>
              {Object.entries(MODE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <span className="text-xs text-slate-500 font-semibold">
            {data?.total || 0} participantes
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-100/80 text-slate-600 text-[11px] uppercase border-b border-slate-200">
                <th className="py-2.5 px-4">Participante</th>
                <th className="py-2.5 px-3">Llegada (Lugar / Medio / Horario)</th>
                <th className="py-2.5 px-3">Salida (Lugar / Medio / Horario)</th>
                <th className="py-2.5 px-3">Transfer</th>
                <th className="py-2.5 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!data || data.participants.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                    No hay registros que coincidan con los filtros.
                  </td>
                </tr>
              ) : (
                data.participants.map((row) => {
                  const l = row.logistics;
                  const arrSt = l?.arrivalStatus || 'PENDIENTE';
                  const depSt = l?.departureStatus || 'PENDIENTE';
                  return (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <p className="font-bold text-[#001558]">
                          {formatParticipantDisplayName(row)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {row.rut} • {row.contingentRole}
                          {row.unitName ? ` • ${row.unitName}` : ''}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              STATUS_BADGE[arrSt] || ''
                            }`}
                          >
                            {arrSt}
                          </span>
                          {l?.arrivalTransportMode && (
                            <span className="font-bold text-slate-700">
                              {MODE_LABELS[l.arrivalTransportMode] ||
                                l.arrivalTransportMode}
                            </span>
                          )}
                        </div>
                        <p className="text-slate-700 mt-0.5 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{l?.arrivalLocation || 'Sin definir'}</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {l?.arrivalDateTime
                            ? new Date(l.arrivalDateTime).toLocaleString('es-CL')
                            : 'Sin horario'}
                          {l?.arrivalReference
                            ? ` • ${l.arrivalCarrier || ''} ${l.arrivalReference}`
                            : ''}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              STATUS_BADGE[depSt] || ''
                            }`}
                          >
                            {depSt}
                          </span>
                          {l?.departureTransportMode && (
                            <span className="font-bold text-slate-700">
                              {MODE_LABELS[l.departureTransportMode] ||
                                l.departureTransportMode}
                            </span>
                          )}
                        </div>
                        <p className="text-slate-700 mt-0.5 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{l?.departureLocation || 'Sin definir'}</span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {l?.departureDateTime
                            ? new Date(l.departureDateTime).toLocaleString('es-CL')
                            : 'Sin horario'}
                          {l?.departureReference
                            ? ` • ${l.departureCarrier || ''} ${l.departureReference}`
                            : ''}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        {l?.needsTransfer ? (
                          <div>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#EEF2FF] text-[#001558]">
                              Requiere Transfer
                            </span>
                            {l.transferGroup && (
                              <p className="text-[11px] text-slate-600 mt-0.5">
                                {l.transferGroup}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px]">No</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openSingleModal(row)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-bold text-[#001558] cursor-pointer"
                          >
                            Gestionar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {data && data.totalPages > 1 && (
          <div className="p-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span>
              Página {data.page} de {data.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg border border-slate-300 disabled:opacity-40 cursor-pointer"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded-lg border border-slate-300 disabled:opacity-40 cursor-pointer"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal: Single or Bulk Itinerary */}
      {modalMode && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl max-w-2xl w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#001558]">
                {modalMode === 'bulk'
                  ? 'Asignar Itinerario por Unidad'
                  : `Itinerario — ${editingRow ? formatParticipantDisplayName(editingRow) : ''}`}
              </h3>
              <button
                type="button"
                aria-label="Cerrar modal"
                onClick={() => setModalMode(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalMode === 'bulk' && (
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Unidad a actualizar
                </label>
                <select
                  value={bulkUnit}
                  onChange={(e) => setBulkUnit(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  {data?.units.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Llegada */}
            <div className="bg-blue-50/50 border border-blue-200/80 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-black text-[#001558]">
                <PlaneLanding className="w-4 h-4 text-blue-600" />
                LLEGADA AL JAMBOREE
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={arrStatus}
                  onChange={(e) => setArrStatus(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white font-bold"
                >
                  <option value="PENDIENTE">PENDIENTE</option>
                  <option value="CONFIRMADO">CONFIRMADO</option>
                  <option value="EN_TRANSITO">EN_TRANSITO</option>
                  <option value="LLEGO">LLEGO</option>
                  <option value="NO_APLICA">NO_APLICA</option>
                </select>
                <select
                  value={arrMode}
                  onChange={(e) => setArrMode(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  {Object.entries(MODE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <input
                  type="datetime-local"
                  value={arrDt}
                  onChange={(e) => setArrDt(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  value={arrLoc}
                  onChange={(e) => setArrLoc(e.target.value)}
                  placeholder="Lugar (ej. Aeropuerto Gdańsk GDN)"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
                <input
                  value={arrCarrier}
                  onChange={(e) => setArrCarrier(e.target.value)}
                  placeholder="Aerolínea / Empresa"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
                <input
                  value={arrRef}
                  onChange={(e) => setArrRef(e.target.value)}
                  placeholder="N° Vuelo / Bus / Reserva"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
              </div>
            </div>

            {/* Salida */}
            <div className="bg-indigo-50/50 border border-indigo-200/80 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-black text-[#001558]">
                <PlaneTakeoff className="w-4 h-4 text-indigo-600" />
                SALIDA DEL JAMBOREE
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={depStatus}
                  onChange={(e) => setDepStatus(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white font-bold"
                >
                  <option value="PENDIENTE">PENDIENTE</option>
                  <option value="CONFIRMADO">CONFIRMADO</option>
                  <option value="EN_TRANSITO">EN_TRANSITO</option>
                  <option value="SALIO">SALIO</option>
                  <option value="NO_APLICA">NO_APLICA</option>
                </select>
                <select
                  value={depMode}
                  onChange={(e) => setDepMode(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  {Object.entries(MODE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <input
                  type="datetime-local"
                  value={depDt}
                  onChange={(e) => setDepDt(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  value={depLoc}
                  onChange={(e) => setDepLoc(e.target.value)}
                  placeholder="Lugar (ej. Aeropuerto Gdańsk GDN)"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
                <input
                  value={depCarrier}
                  onChange={(e) => setDepCarrier(e.target.value)}
                  placeholder="Aerolínea / Empresa"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
                <input
                  value={depRef}
                  onChange={(e) => setDepRef(e.target.value)}
                  placeholder="N° Vuelo / Bus / Reserva"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                />
              </div>
            </div>

            {/* Transfer & Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={needsTransfer}
                  onChange={(e) => setNeedsTransfer(e.target.checked)}
                />
                Requiere traslado / transfer del contingente
              </label>
              <input
                value={transferGroup}
                onChange={(e) => setTransferGroup(e.target.value)}
                placeholder="Grupo / Bus asignado (ej. Bus 1 - 14:30)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notas logísticas (equipaje especial, escalas, acompañamiento...)"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
              >
                {saving ? 'Guardando...' : 'Guardar Itinerario'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function LogisticaPage() {
  return (
    <AppShell>
      <LogisticaContent />
    </AppShell>
  );
}
