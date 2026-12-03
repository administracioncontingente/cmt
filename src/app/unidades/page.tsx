'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  Users,
} from 'lucide-react';
import { AppShell, useAppShell } from '@/components/AppShell';
import { useToast } from '@/components/ui/ToastProvider';

interface UnitMemberDTO {
  id: string;
  rut: string;
  fullName: string;
  contingentRole: string;
  isAdult: boolean;
  isPatrolLeaderAdult: boolean;
  isUnitLeader: boolean;
  email: string | null;
  phone: string | null;
}

interface PatrolDTO {
  patrolName: string;
  patrolCode: string | null;
  memberCount: number;
  adultCount: number;
  hasMultipleAdults: boolean;
  needsPatrolLeaderSelection: boolean;
  patrolLeaderAdult: UnitMemberDTO | null;
  adults: UnitMemberDTO[];
  members: UnitMemberDTO[];
}

interface UnitDTO {
  unitName: string;
  isAssignedUnit: boolean;
  memberCount: number;
  adultCount: number;
  unitLeader: UnitMemberDTO | null;
  unitAdults: UnitMemberDTO[];
  patrols: PatrolDTO[];
}

interface UnitsResponse {
  permissions: { canView: boolean; canManage: boolean };
  summary: {
    totalUnits: number;
    unitsWithoutLeader: number;
    totalPatrols: number;
    patrolsWithMultiAdults: number;
    patrolsMultiAdultPending: number;
  };
  units: UnitDTO[];
}

function UnidadesContent() {
  const { activeEvent } = useAppShell();
  const activeEventId = activeEvent?.id || null;
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<UnitsResponse | null>(null);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'PENDING' | 'MULTI_ADULT'>('ALL');
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const fetchUnits = useCallback(async (eventId: string) => {
    const res = await fetch(`/api/units?eventId=${encodeURIComponent(eventId)}`);
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'Error cargando unidades y patrullas');
    }
    return (await res.json()) as UnitsResponse;
  }, []);

  const reload = useCallback(async () => {
    if (!activeEventId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchUnits(activeEventId);
      setData(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [activeEventId, fetchUnits, toast]);

  useEffect(() => {
    if (!activeEventId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchUnits(activeEventId);
        if (!cancelled) {
          setLoadError(null);
          setData(res);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Error';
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
  }, [activeEventId, fetchUnits, toast]);

  const handleSetUnitLeader = async (unitName: string, participantId: string) => {
    if (!activeEventId) return;
    setSavingKey(`unit:${unitName}`);
    try {
      const res = await fetch('/api/units', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'setUnitLeader',
          eventId: activeEventId,
          unitName,
          participantId: participantId || null,
        }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        throw new Error(d.error || 'Error al asignar responsable de unidad');
      }
      toast.success('Responsable de unidad actualizado');
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleSetPatrolLeader = async (
    unitName: string,
    patrolName: string,
    participantId: string
  ) => {
    if (!activeEventId) return;
    setSavingKey(`patrol:${unitName}:${patrolName}`);
    try {
      const res = await fetch('/api/units', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'setPatrolLeaderAdult',
          eventId: activeEventId,
          unitName,
          patrolName,
          participantId: participantId || null,
        }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        throw new Error(d.error || 'Error al asignar adulto responsable');
      }
      toast.success('Adulto responsable de patrulla actualizado');
      await reload();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingKey(null);
    }
  };

  const filteredUnits = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.units.filter((u) => {
      if (filterMode === 'PENDING') {
        const hasPending =
          (u.isAssignedUnit && !u.unitLeader) ||
          u.patrols.some((p) => p.needsPatrolLeaderSelection);
        if (!hasPending) return false;
      } else if (filterMode === 'MULTI_ADULT') {
        if (!u.patrols.some((p) => p.hasMultipleAdults)) return false;
      }
      if (!q) return true;
      return (
        u.unitName.toLowerCase().includes(q) ||
        u.patrols.some(
          (p) =>
            p.patrolName.toLowerCase().includes(q) ||
            p.members.some(
              (m) =>
                m.fullName.toLowerCase().includes(q) ||
                m.rut.toLowerCase().includes(q)
            )
        )
      );
    });
  }, [data, search, filterMode]);

  const canManage = Boolean(data?.permissions.canManage);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-[#001558]" />
        <span className="text-sm font-semibold">Cargando unidades y patrullas...</span>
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
            <Flag className="w-6 h-6 text-[#001558]" />
            <h1 className="text-xl sm:text-2xl font-black text-[#001558]">
              Unidades, Patrullas y Responsables
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Designa al responsable de cada Unidad y al adulto responsable de cada Patrulla
            (especialmente en patrullas donde viaja más de un adulto).
          </p>
        </div>

        <button
          type="button"
          onClick={() => void reload()}
          aria-label="Actualizar unidades"
          className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer self-start"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {/* KPIs */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>UNIDADES</span>
              <Flag className="w-4 h-4 text-[#001558]" />
            </div>
            <p className="text-2xl font-black text-[#001558] mt-1">
              {data.summary.totalUnits}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Sin responsable designado: {data.summary.unitsWithoutLeader}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>PATRULLAS</span>
              <Users className="w-4 h-4 text-[#001558]" />
            </div>
            <p className="text-2xl font-black text-[#001558] mt-1">
              {data.summary.totalPatrols}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Con más de 1 adulto: {data.summary.patrolsWithMultiAdults}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>PATRULLAS &gt;1 ADULTO SIN RESP.</span>
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-black text-amber-700 mt-1">
              {data.summary.patrolsMultiAdultPending}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Requieren identificar adulto responsable
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>UNIDADES CON RESPONSABLE</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-black text-emerald-700 mt-1">
              {Math.max(0, data.summary.totalUnits - data.summary.unitsWithoutLeader)} /{' '}
              {data.summary.totalUnits}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Cobertura de jefatura de unidad
            </p>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar unidad, patrulla o persona..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white"
            />
          </div>

          <select
            value={filterMode}
            onChange={(e) =>
              setFilterMode(e.target.value as 'ALL' | 'PENDING' | 'MULTI_ADULT')
            }
            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
          >
            <option value="ALL">Todas las Unidades</option>
            <option value="PENDING">Con Responsables Pendientes</option>
            <option value="MULTI_ADULT">Con Patrullas de +1 Adulto</option>
          </select>
        </div>

        <span className="text-xs text-slate-500 font-semibold">
          Mostrando {filteredUnits.length} unidad(es)
        </span>
      </div>

      {/* Units List */}
      <div className="space-y-4">
        {filteredUnits.map((unit) => (
          <div
            key={unit.unitName}
            className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden"
          >
            <div className="p-4 bg-[#001558]/[0.03] border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-black text-[#001558]">
                    {unit.unitName}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                    {unit.memberCount} integrantes ({unit.adultCount} adultos)
                  </span>
                  {unit.isAssignedUnit && !unit.unitLeader && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                      Sin Responsable de Unidad
                    </span>
                  )}
                </div>
                {unit.unitLeader && (
                  <p className="text-xs text-emerald-800 font-semibold mt-1 flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5" />
                    Responsable de Unidad: <strong>{unit.unitLeader.fullName}</strong> (
                    {unit.unitLeader.rut})
                  </p>
                )}
              </div>

              {canManage && unit.isAssignedUnit && (
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-bold text-slate-600 shrink-0">
                    Responsable Unidad:
                  </label>
                  <select
                    disabled={savingKey === `unit:${unit.unitName}`}
                    value={unit.unitLeader?.id || ''}
                    onChange={(e) =>
                      void handleSetUnitLeader(unit.unitName, e.target.value)
                    }
                    className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-semibold max-w-xs"
                  >
                    <option value="">-- Sin designar --</option>
                    {(unit.unitAdults.length > 0 ? unit.unitAdults : unit.patrols.flatMap((p) => p.members)).map(
                      (m) => (
                        <option key={m.id} value={m.id}>
                          {m.fullName} ({m.contingentRole})
                        </option>
                      )
                    )}
                  </select>
                </div>
              )}
            </div>

            <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
              {unit.patrols.map((pt) => (
                <div
                  key={pt.patrolName}
                  className={`rounded-xl border p-3.5 space-y-2.5 ${
                    pt.needsPatrolLeaderSelection
                      ? 'border-amber-300 bg-amber-50/40'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-black text-[#001558]">
                        {pt.patrolName}
                      </span>
                      {pt.patrolCode && (
                        <span className="ml-1.5 font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                          {pt.patrolCode}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-500">
                        {pt.memberCount} miemb. • {pt.adultCount} adult.
                      </span>
                      {pt.needsPatrolLeaderSelection && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                          Elegir Adulto Resp.
                        </span>
                      )}
                    </div>
                  </div>

                  {pt.adults.length > 0 && canManage && (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-600 shrink-0">
                        Adulto Resp.:
                      </span>
                      <select
                        disabled={
                          savingKey === `patrol:${unit.unitName}:${pt.patrolName}`
                        }
                        value={pt.patrolLeaderAdult?.id || ''}
                        onChange={(e) =>
                          void handleSetPatrolLeader(
                            unit.unitName,
                            pt.patrolName,
                            e.target.value
                          )
                        }
                        className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                      >
                        <option value="">-- Seleccionar adulto responsable --</option>
                        {pt.adults.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.fullName} ({a.contingentRole})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="space-y-1 text-[11px]">
                    {pt.members.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 py-0.5 border-b border-slate-200/60 last:border-0"
                      >
                        <span className="text-slate-800 truncate">
                          {m.fullName}
                          <span className="text-slate-400 ml-1">({m.contingentRole})</span>
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {m.isUnitLeader && (
                            <span className="px-1.5 py-0.5 rounded bg-[#001558] text-white text-[9px] font-black">
                              RESP. UNIDAD
                            </span>
                          )}
                          {m.isPatrolLeaderAdult && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black">
                              ADULTO RESP.
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function UnidadesPage() {
  return (
    <AppShell>
      <UnidadesContent />
    </AppShell>
  );
}
