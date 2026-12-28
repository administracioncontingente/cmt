'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { AppShell, useAppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/ToastProvider';
import { formatParticipantDisplayName } from '@/lib/participantName';

interface PolicyDTO {
  id: string;
  providerName: string;
  policyNumber: string;
  planName: string | null;
  coverageSummary: string | null;
  emergencyPhone: string | null;
  emergencyEmail: string | null;
  validFrom: string | null;
  validTo: string | null;
  certificateUrl: string | null;
  isActive: boolean;
  notes: string | null;
  _count?: { enrollments: number };
}

interface ParticipantInsuranceRow {
  id: string;
  rut: string;
  firstName: string;
  lastName: string;
  secondLastName: string | null;
  chosenName?: string | null;
  email: string | null;
  birthDate: string | null;
  contingentRole: string;
  unitName: string | null;
  insurance: {
    id: string;
    policyId: string | null;
    status: string;
    certificateNumber: string | null;
    certificateUrl: string | null;
    validFrom: string | null;
    validTo: string | null;
    notes: string | null;
    policy?: {
      id: string;
      providerName: string;
      policyNumber: string;
      planName: string | null;
    } | null;
  } | null;
}

interface InsuranceResponse {
  event: { id: string; code: string; name: string };
  permissions: { canView: boolean; canManage: boolean; isEventAdmin: boolean };
  policies: PolicyDTO[];
  summary: {
    activeParticipants: number;
    coveredCount: number;
    emitidoCount: number;
    activoCount: number;
    pendienteCount: number;
    excluidoCount: number;
    coveragePct: number;
  };
  participants: ParticipantInsuranceRow[];
  total: number;
  page: number;
  totalPages: number;
}

const STATUS_BADGE: Record<string, string> = {
  PENDIENTE: 'bg-amber-50 text-amber-800 border-amber-200',
  EMITIDO: 'bg-blue-50 text-blue-800 border-blue-200',
  ACTIVO: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  EXCLUIDO: 'bg-slate-100 text-slate-600 border-slate-200',
  CANCELADO: 'bg-rose-50 text-rose-700 border-rose-200',
};

function SegurosContent() {
  const { activeEvent } = useAppShell();
  const activeEventId = activeEvent?.id || null;
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<InsuranceResponse | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<PolicyDTO | null>(null);
  const [providerName, setProviderName] = useState('');
  const [policyNumber, setPolicyNumber] = useState('');
  const [planName, setPlanName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [emergencyEmail, setEmergencyEmail] = useState('');
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  const [coverageSummary, setCoverageSummary] = useState('');
  const [policyFile, setPolicyFile] = useState<File | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const [editingRow, setEditingRow] = useState<ParticipantInsuranceRow | null>(null);
  const [rowStatus, setRowStatus] = useState('EMITIDO');
  const [rowPolicyId, setRowPolicyId] = useState('');
  const [rowCertNum, setRowCertNum] = useState('');
  const [rowNotes, setRowNotes] = useState('');
  const [rowFile, setRowFile] = useState<File | null>(null);
  const [savingRow, setSavingRow] = useState(false);

  const [confirmBulk, setConfirmBulk] = useState(false);
  const [bulking, setBulking] = useState(false);

  const fetchInsurance = useCallback(
    async (eventId: string, st: string, q: string, pg: number) => {
      const qs = new URLSearchParams({
        eventId,
        status: st,
        page: String(pg),
        pageSize: '50',
      });
      if (q.trim()) qs.set('search', q.trim());
      const res = await fetch(`/api/insurance?${qs.toString()}`);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Error cargando seguros');
      }
      return (await res.json()) as InsuranceResponse;
    },
    []
  );

  const reload = useCallback(async () => {
    if (!activeEventId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchInsurance(activeEventId, statusFilter, search, page);
      setData(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error cargando seguros';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [activeEventId, statusFilter, search, page, fetchInsurance, toast]);

  useEffect(() => {
    if (!activeEventId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchInsurance(activeEventId, statusFilter, search, page);
        if (!cancelled) {
          setLoadError(null);
          setData(res);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Error cargando seguros';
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
  }, [activeEventId, statusFilter, search, page, fetchInsurance, toast]);

  const activePolicy = data?.policies.find((p) => p.isActive) || data?.policies[0] || null;
  const canManage = Boolean(data?.permissions.canManage);

  const openPolicyModal = (pol?: PolicyDTO | null) => {
    setEditingPolicy(pol || null);
    setProviderName(pol?.providerName || '');
    setPolicyNumber(pol?.policyNumber || '');
    setPlanName(pol?.planName || '');
    setEmergencyPhone(pol?.emergencyPhone || '');
    setEmergencyEmail(pol?.emergencyEmail || '');
    setValidFrom(pol?.validFrom ? pol.validFrom.slice(0, 10) : '');
    setValidTo(pol?.validTo ? pol.validTo.slice(0, 10) : '');
    setCoverageSummary(pol?.coverageSummary || '');
    setPolicyFile(null);
    setShowPolicyModal(true);
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !providerName.trim() || !policyNumber.trim()) return;
    setSavingPolicy(true);
    try {
      const form = new FormData();
      form.append('action', 'savePolicy');
      form.append('eventId', activeEventId);
      if (editingPolicy) form.append('policyId', editingPolicy.id);
      form.append('providerName', providerName.trim());
      form.append('policyNumber', policyNumber.trim());
      if (planName.trim()) form.append('planName', planName.trim());
      if (emergencyPhone.trim()) form.append('emergencyPhone', emergencyPhone.trim());
      if (emergencyEmail.trim()) form.append('emergencyEmail', emergencyEmail.trim());
      if (validFrom) form.append('validFrom', validFrom);
      if (validTo) form.append('validTo', validTo);
      if (coverageSummary.trim()) form.append('coverageSummary', coverageSummary.trim());
      if (policyFile) form.append('certificate', policyFile);

      const res = await fetch('/api/insurance', { method: 'POST', body: form });
      const resData = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(resData.error || 'Error guardando póliza');
      toast.success('Póliza guardada correctamente');
      setShowPolicyModal(false);
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleBulkAssign = async () => {
    if (!activeEventId || !activePolicy) return;
    setBulking(true);
    try {
      const res = await fetch('/api/insurance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulkAssign',
          eventId: activeEventId,
          policyId: activePolicy.id,
          status: 'EMITIDO',
        }),
      });
      const d = (await res.json()) as {
        createdCount?: number;
        updatedCount?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(d.error || 'Error en asignación masiva');
      toast.success(
        `Seguro emitido: ${d.createdCount || 0} nuevos y ${d.updatedCount || 0} actualizados`
      );
      setConfirmBulk(false);
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setBulking(false);
    }
  };

  const openEditRow = (row: ParticipantInsuranceRow) => {
    setEditingRow(row);
    setRowStatus(row.insurance?.status || 'EMITIDO');
    setRowPolicyId(row.insurance?.policyId || activePolicy?.id || '');
    setRowCertNum(row.insurance?.certificateNumber || '');
    setRowNotes(row.insurance?.notes || '');
    setRowFile(null);
  };

  const handleSaveRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !editingRow) return;
    setSavingRow(true);
    try {
      const form = new FormData();
      form.append('action', 'upsertParticipant');
      form.append('eventId', activeEventId);
      form.append('participantId', editingRow.id);
      form.append('status', rowStatus);
      if (rowPolicyId) form.append('policyId', rowPolicyId);
      if (rowCertNum.trim()) form.append('certificateNumber', rowCertNum.trim());
      if (rowNotes.trim()) form.append('notes', rowNotes.trim());
      if (rowFile) form.append('certificate', rowFile);

      const res = await fetch('/api/insurance', { method: 'POST', body: form });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(d.error || 'Error guardando certificado');
      toast.success('Seguro del participante actualizado');
      setEditingRow(null);
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingRow(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-[#001558]" />
        <span className="text-sm font-semibold">Cargando módulo de seguros...</span>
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
            <ShieldCheck className="w-6 h-6 text-[#001558]" />
            <h1 className="text-xl sm:text-2xl font-black text-[#001558]">
              Seguro de Asistencia en Viaje
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Gestión de la póliza grupal del contingente, emisión masiva, números de
            voucher y nómina para la aseguradora.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeEventId && (
            <a
              href={`/api/insurance?eventId=${encodeURIComponent(activeEventId)}&export=csv`}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-[#001558] flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Exportar Nómina CSV
            </a>
          )}

          {canManage && activePolicy && (
            <button
              type="button"
              onClick={() => setConfirmBulk(true)}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              Emitir Masivo a Nómina
            </button>
          )}

          {canManage && (
            <button
              type="button"
              onClick={() => openPolicyModal(activePolicy)}
              className="px-3.5 py-2 rounded-xl bg-[#001558] hover:bg-[#002080] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {activePolicy ? <Pencil className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {activePolicy ? 'Editar Póliza' : 'Configurar Póliza'}
            </button>
          )}

          <button
            type="button"
            onClick={() => void reload()}
            aria-label="Actualizar seguros"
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
              Participantes vigentes (excluye retirados)
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>ASEGURADOS (EMITIDO / ACTIVO)</span>
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-black text-emerald-700 mt-1">
              {data.summary.coveredCount}{' '}
              <span className="text-sm font-bold text-slate-500">
                ({data.summary.coveragePct}%)
              </span>
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Emitidos: {data.summary.emitidoCount} • Activos: {data.summary.activoCount}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>PENDIENTES DE EMISIÓN</span>
              <Sparkles className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-black text-amber-700 mt-1">
              {data.summary.pendienteCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Sin póliza o voucher emitido aún
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>EXCLUIDOS / CANCELADOS</span>
              <AlertTriangle className="w-4 h-4 text-slate-400" />
            </div>
            <p className="text-2xl font-black text-slate-700 mt-1">
              {data.summary.excluidoCount}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Con seguro propio o dado de baja
            </p>
          </div>
        </div>
      )}

      {/* Active Policy Banner */}
      {activePolicy ? (
        <div className="bg-[#EEF2FF]/60 border border-[#001558]/15 rounded-2xl p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#001558] text-white">
                PÓLIZA MAESTRA ACTIVA
              </span>
              <strong className="text-sm font-black text-[#001558]">
                {activePolicy.providerName} — Póliza {activePolicy.policyNumber}
              </strong>
              {activePolicy.planName && (
                <span className="text-xs font-semibold text-slate-600">
                  ({activePolicy.planName})
                </span>
              )}
            </div>
            {activePolicy.coverageSummary && (
              <p className="text-xs text-slate-700">{activePolicy.coverageSummary}</p>
            )}
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 pt-1">
              {(activePolicy.validFrom || activePolicy.validTo) && (
                <span>
                  Vigencia:{' '}
                  <strong>
                    {activePolicy.validFrom
                      ? new Date(activePolicy.validFrom).toLocaleDateString('es-CL')
                      : '—'}{' '}
                    al{' '}
                    {activePolicy.validTo
                      ? new Date(activePolicy.validTo).toLocaleDateString('es-CL')
                      : '—'}
                  </strong>
                </span>
              )}
              {activePolicy.emergencyPhone && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-[#001558]" />
                  Asistencia 24/7: <strong>{activePolicy.emergencyPhone}</strong>
                </span>
              )}
              {activePolicy.emergencyEmail && (
                <span>Email: {activePolicy.emergencyEmail}</span>
              )}
            </div>
          </div>

          {activePolicy.certificateUrl && (
            <a
              href={activePolicy.certificateUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-xl bg-white border border-[#001558]/20 text-xs font-bold text-[#001558] hover:bg-[#001558] hover:text-white transition-colors inline-flex items-center gap-1.5 shrink-0"
            >
              <FileText className="w-4 h-4" />
              Ver Póliza PDF
            </a>
          )}
        </div>
      ) : (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            Aún no hay una póliza maestra configurada para este evento. Configúrala para
            emitir seguros a la nómina.
          </span>
          {canManage && (
            <button
              type="button"
              onClick={() => openPolicyModal(null)}
              className="px-3 py-1.5 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
            >
              Configurar Póliza
            </button>
          )}
        </div>
      )}

      {/* Participant Insurance Table */}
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
                placeholder="Buscar nombre, RUT o voucher..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
            >
              <option value="ALL">Todos los estados</option>
              <option value="PENDIENTE">PENDIENTE</option>
              <option value="EMITIDO">EMITIDO</option>
              <option value="ACTIVO">ACTIVO</option>
              <option value="EXCLUIDO">EXCLUIDO</option>
              <option value="CANCELADO">CANCELADO</option>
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
                <th className="py-2.5 px-3">RUT</th>
                <th className="py-2.5 px-3">Rol / Unidad</th>
                <th className="py-2.5 px-3">Póliza</th>
                <th className="py-2.5 px-3">N° Voucher</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!data || data.participants.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                    No se encontraron participantes con estos filtros.
                  </td>
                </tr>
              ) : (
                data.participants.map((row) => {
                  const st = row.insurance?.status || 'PENDIENTE';
                  return (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <p className="font-bold text-[#001558]">
                          {formatParticipantDisplayName(row)}
                        </p>
                        <p className="text-[11px] text-slate-500">{row.email || '—'}</p>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs">{row.rut}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {row.contingentRole}
                        {row.unitName ? ` • ${row.unitName}` : ''}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {row.insurance?.policy
                          ? `${row.insurance.policy.providerName} (${row.insurance.policy.policyNumber})`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs font-bold text-slate-800">
                        {row.insurance?.certificateNumber || '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            STATUS_BADGE[st] || 'bg-slate-100'
                          }`}
                        >
                          {st}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {row.insurance?.certificateUrl && (
                            <a
                              href={row.insurance.certificateUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Ver voucher de ${row.firstName}`}
                              className="p-1 text-[#001558] hover:underline"
                              title="Ver voucher PDF"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </a>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openEditRow(row)}
                              aria-label={`Editar seguro de ${row.firstName}`}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-bold text-[#001558] cursor-pointer"
                            >
                              Gestionar
                            </button>
                          )}
                        </div>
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

      {/* Modal: Save Policy */}
      {showPolicyModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSavePolicy}
            className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#001558]">
                {editingPolicy ? 'Editar Póliza Maestra' : 'Nueva Póliza de Asistencia'}
              </h3>
              <button
                type="button"
                aria-label="Cerrar modal"
                onClick={() => setShowPolicyModal(false)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                value={providerName}
                onChange={(e) => setProviderName(e.target.value)}
                placeholder="Aseguradora (ej. Assist Card) *"
                required
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <input
                value={policyNumber}
                onChange={(e) => setPolicyNumber(e.target.value)}
                placeholder="N° de Póliza / Contrato *"
                required
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <input
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
              placeholder="Nombre del Plan (ej. Plan Contingente USD 150k)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                value={emergencyPhone}
                onChange={(e) => setEmergencyPhone(e.target.value)}
                placeholder="Teléfono Asistencia 24/7"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="email"
                value={emergencyEmail}
                onChange={(e) => setEmergencyEmail(e.target.value)}
                placeholder="Email Asistencia"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-0.5">
                  Vigencia desde
                </label>
                <input
                  type="date"
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-0.5">
                  Vigencia hasta
                </label>
                <input
                  type="date"
                  value={validTo}
                  onChange={(e) => setValidTo(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>
            <textarea
              value={coverageSummary}
              onChange={(e) => setCoverageSummary(e.target.value)}
              placeholder="Resumen de coberturas (ej. Asistencia médica USD 150.000, repatriación, equipaje...)"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 text-xs cursor-pointer">
              <Upload className="w-4 h-4 text-[#001558]" />
              <span>
                {policyFile ? policyFile.name : 'Adjuntar Póliza / Condiciones (PDF)'}
              </span>
              <input
                type="file"
                accept=".pdf,image/*"
                className="hidden"
                onChange={(e) => setPolicyFile(e.target.files?.[0] || null)}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPolicy}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
              >
                {savingPolicy ? 'Guardando...' : 'Guardar Póliza'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Edit Participant Insurance */}
      {editingRow && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveRow}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#001558]">
                Seguro — {formatParticipantDisplayName(editingRow)}
              </h3>
              <button
                type="button"
                aria-label="Cerrar modal"
                onClick={() => setEditingRow(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={rowPolicyId}
              onChange={(e) => setRowPolicyId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="">Sin póliza asignada</option>
              {data?.policies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.providerName} — {p.policyNumber}
                </option>
              ))}
            </select>
            <select
              value={rowStatus}
              onChange={(e) => setRowStatus(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white font-bold"
            >
              <option value="PENDIENTE">PENDIENTE</option>
              <option value="EMITIDO">EMITIDO</option>
              <option value="ACTIVO">ACTIVO</option>
              <option value="EXCLUIDO">EXCLUIDO</option>
              <option value="CANCELADO">CANCELADO</option>
            </select>
            <input
              value={rowCertNum}
              onChange={(e) => setRowCertNum(e.target.value)}
              placeholder="N° de Voucher / Certificado individual"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <textarea
              value={rowNotes}
              onChange={(e) => setRowNotes(e.target.value)}
              placeholder="Observaciones (ej. seguro propio, cobertura adicional)"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 text-xs cursor-pointer">
              <Upload className="w-4 h-4 text-[#001558]" />
              <span>{rowFile ? rowFile.name : 'Adjuntar Voucher PDF / Imagen'}</span>
              <input
                type="file"
                accept=".pdf,image/*"
                className="hidden"
                onChange={(e) => setRowFile(e.target.files?.[0] || null)}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingRow}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
              >
                {savingRow ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmBulk}
        title="Emitir seguro masivo a la nómina"
        description={
          activePolicy
            ? `Se asignará la póliza ${activePolicy.providerName} (${activePolicy.policyNumber}) en estado EMITIDO a todos los participantes activos que aún estén pendientes.`
            : ''
        }
        loading={bulking}
        onConfirm={handleBulkAssign}
        onCancel={() => setConfirmBulk(false)}
      />
    </div>
  );
}

export default function SegurosPage() {
  return (
    <AppShell>
      <SegurosContent />
    </AppShell>
  );
}
