'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  History,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import { AppShell, useAppShell } from '@/components/AppShell';

interface AuditDiffPayload {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  [key: string]: unknown;
}

interface AuditLogItem {
  id: string;
  eventId: string | null;
  eventName: string | null;
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  source: string;
  changes: AuditDiffPayload | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

interface AuditFacets {
  actions: string[];
  entityTypes: string[];
  sources: string[];
  events: Array<{ id: string; code: string; name: string }>;
}

interface FiltersState {
  eventId: string;
  userName: string;
  userEmail: string;
  userId: string;
  action: string;
  entityType: string;
  entityId: string;
  source: string;
  ipAddress: string;
  userAgent: string;
  dateFrom: string;
  dateTo: string;
  search: string;
}

const EMPTY_FILTERS: FiltersState = {
  eventId: '',
  userName: '',
  userEmail: '',
  userId: '',
  action: '',
  entityType: '',
  entityId: '',
  source: '',
  ipAddress: '',
  userAgent: '',
  dateFrom: '',
  dateTo: '',
  search: '',
};

const ACTION_BADGE_CLASS: Record<string, string> = {
  CREATE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  UPDATE: 'bg-blue-50 text-blue-800 border-blue-200',
  DELETE: 'bg-red-50 text-red-800 border-red-200',
  VERIFY: 'bg-amber-50 text-amber-900 border-amber-200',
  TRANSFER: 'bg-purple-50 text-purple-800 border-purple-200',
  BULK_RECALC: 'bg-indigo-50 text-indigo-800 border-indigo-200',
};

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value || '""';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function formatDateTimeCL(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-CL', {
      dateStyle: 'short',
      timeStyle: 'medium',
      timeZone: 'America/Santiago',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function AuditLogContent() {
  const { user } = useAppShell();
  const isAdmin =
    Boolean(user) &&
    (user?.role === 'SUPER_ADMIN' ||
      Boolean(user?.eventRoles?.some((er) => er.role === 'EVENT_ADMIN')));

  const [draftFilters, setDraftFilters] = useState<FiltersState>(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<FiltersState>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(30);
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [facets, setFacets] = useState<AuditFacets>({
    actions: [],
    entityTypes: [],
    sources: [],
    events: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const handleRefresh = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    const run = async () => {
      try {
        const params = new URLSearchParams();
        params.set('page', String(page));
        params.set('limit', String(limit));
        for (const [k, v] of Object.entries(appliedFilters)) {
          if (v.trim()) params.set(k, v.trim());
        }
        const res = await fetch(`/api/auditlog?${params.toString()}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || 'Error al cargar registros de auditoría');
        }
        if (cancelled) return;
        setItems(data.items || []);
        setTotal(data.total || 0);
        setTotalPages(data.totalPages || 1);
        if (data.facets) setFacets(data.facets);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error al cargar auditoría');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, page, limit, appliedFilters, reloadTick]);

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedFilters({ ...draftFilters });
  };

  const handleResetFilters = () => {
    setDraftFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const activeFilterCount = Object.values(appliedFilters).filter((v) =>
    v.trim()
  ).length;

  const updateDraft = (key: keyof FiltersState, value: string) => {
    setDraftFilters((prev) => ({ ...prev, [key]: value }));
  };

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto my-16 bg-white border border-red-200 rounded-2xl p-8 text-center shadow-xs">
        <div className="w-12 h-12 mx-auto mb-3 rounded-xl bg-red-50 text-red-700 flex items-center justify-center">
          <Lock className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-black text-[#001558]">Acceso restringido</h1>
        <p className="text-sm text-slate-600 mt-1">
          El registro de auditoría está disponible únicamente para administradores.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#001558] text-[#FEB135] flex items-center justify-center shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-[#001558] tracking-tight">
              Registro de Auditoría
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Historial de cambios en la base de datos • {total} registro
              {total === 1 ? '' : 's'}
              {activeFilterCount > 0 ? ` (${activeFilterCount} filtro${activeFilterCount === 1 ? '' : 's'} activo${activeFilterCount === 1 ? '' : 's'})` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setLoading(true);
            handleRefresh();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-[#FFFBF0] border border-slate-200 hover:border-[#FEB135] text-xs font-bold text-[#001558] transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar</span>
        </button>
      </div>

      {/* Filters Form (every field) */}
      <form
        onSubmit={handleApplyFilters}
        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Búsqueda en cambios / texto
            </span>
            <input
              type="text"
              value={draftFilters.search}
              onChange={(e) => updateDraft('search', e.target.value)}
              placeholder="Ej: teléfono, pasaporte, valor..."
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Evento
            </span>
            <select
              value={draftFilters.eventId}
              onChange={(e) => updateDraft('eventId', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            >
              <option value="">Todos</option>
              {facets.events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.code} — {ev.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Acción
            </span>
            <select
              value={draftFilters.action}
              onChange={(e) => updateDraft('action', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            >
              <option value="">Todas</option>
              {facets.actions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Entidad (entityType)
            </span>
            <select
              value={draftFilters.entityType}
              onChange={(e) => updateDraft('entityType', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            >
              <option value="">Todas</option>
              {facets.entityTypes.map((et) => (
                <option key={et} value={et}>
                  {et}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              ID Entidad (entityId)
            </span>
            <input
              type="text"
              value={draftFilters.entityId}
              onChange={(e) => updateDraft('entityId', e.target.value)}
              placeholder="Ej: p_123456789"
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Usuario (nombre)
            </span>
            <input
              type="text"
              value={draftFilters.userName}
              onChange={(e) => updateDraft('userName', e.target.value)}
              placeholder="Nombre del usuario"
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Usuario (email)
            </span>
            <input
              type="text"
              value={draftFilters.userEmail}
              onChange={(e) => updateDraft('userEmail', e.target.value)}
              placeholder="correo@dominio.cl"
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Usuario (ID)
            </span>
            <input
              type="text"
              value={draftFilters.userId}
              onChange={(e) => updateDraft('userId', e.target.value)}
              placeholder="userId"
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Origen (source)
            </span>
            <select
              value={draftFilters.source}
              onChange={(e) => updateDraft('source', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            >
              <option value="">Todos</option>
              {facets.sources.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Dirección IP
            </span>
            <input
              type="text"
              value={draftFilters.ipAddress}
              onChange={(e) => updateDraft('ipAddress', e.target.value)}
              placeholder="Ej: 190.160."
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Desde (fecha)
            </span>
            <input
              type="date"
              value={draftFilters.dateFrom}
              onChange={(e) => updateDraft('dateFrom', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Hasta (fecha)
            </span>
            <input
              type="date"
              value={draftFilters.dateTo}
              onChange={(e) => updateDraft('dateTo', e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            />
          </label>

          <label className="block space-y-1 sm:col-span-2 lg:col-span-2">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Navegador / User-Agent
            </span>
            <input
              type="text"
              value={draftFilters.userAgent}
              onChange={(e) => updateDraft('userAgent', e.target.value)}
              placeholder="Ej: Chrome, Safari, Mobile..."
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#FEB135]/60"
            />
          </label>

          <div className="sm:col-span-2 lg:col-span-2 flex items-end justify-end gap-2">
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Limpiar</span>
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#001558] hover:bg-[#001d7a] text-white text-xs font-extrabold cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Filtrar</span>
            </button>
          </div>
        </div>
      </form>

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold text-red-800">
          {error}
        </div>
      )}

      {/* Results Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] border-b border-slate-200 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2.5 w-8" />
                <th className="px-3 py-2.5">Fecha (CL)</th>
                <th className="px-3 py-2.5">Usuario</th>
                <th className="px-3 py-2.5">Acción</th>
                <th className="px-3 py-2.5">Entidad</th>
                <th className="px-3 py-2.5">ID Entidad</th>
                <th className="px-3 py-2.5">Evento</th>
                <th className="px-3 py-2.5">Origen</th>
                <th className="px-3 py-2.5">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                    Cargando registros...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                    No se encontraron registros de auditoría para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const isExpanded = expandedId === item.id;
                  const diffBefore =
                    item.changes &&
                    typeof item.changes.before === 'object' &&
                    item.changes.before !== null
                      ? (item.changes.before as Record<string, unknown>)
                      : null;
                  const diffAfter =
                    item.changes &&
                    typeof item.changes.after === 'object' &&
                    item.changes.after !== null
                      ? (item.changes.after as Record<string, unknown>)
                      : null;
                  const diffKeys =
                    diffBefore || diffAfter
                      ? Array.from(
                          new Set([
                            ...Object.keys(diffBefore || {}),
                            ...Object.keys(diffAfter || {}),
                          ])
                        )
                      : [];
                  const badgeClass =
                    ACTION_BADGE_CLASS[item.action.toUpperCase()] ||
                    'bg-slate-50 text-slate-700 border-slate-200';

                  return (
                    <React.Fragment key={item.id}>
                      <tr
                        onClick={() =>
                          setExpandedId(isExpanded ? null : item.id)
                        }
                        className="hover:bg-[#FFFBF0] cursor-pointer transition-colors"
                      >
                        <td className="px-3 py-2.5 text-slate-400">
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-slate-700">
                          {formatDateTimeCL(item.createdAt)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-[#001558]">
                            {item.userName || '—'}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            {item.userEmail || item.userId || '—'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${badgeClass}`}
                          >
                            {item.action}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                          {item.entityType}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 max-w-[160px] truncate">
                          {item.entityId || '—'}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {item.eventName || '—'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                            {item.source}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {item.ipAddress || '—'}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={9} className="px-4 py-3 space-y-2.5">
                            <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-slate-600">
                              <span>
                                <strong>ID Log:</strong>{' '}
                                <code className="font-mono">{item.id}</code>
                              </span>
                              <span>
                                <strong>User ID:</strong>{' '}
                                <code className="font-mono">{item.userId || '—'}</code>
                              </span>
                              <span>
                                <strong>Event ID:</strong>{' '}
                                <code className="font-mono">{item.eventId || '—'}</code>
                              </span>
                              <span>
                                <strong>User-Agent:</strong>{' '}
                                <code className="font-mono break-all">
                                  {item.userAgent || '—'}
                                </code>
                              </span>
                            </div>

                            {diffKeys.length > 0 ? (
                              <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                                <table className="w-full text-[11px]">
                                  <thead className="bg-slate-100 text-slate-600">
                                    <tr>
                                      <th className="px-3 py-1.5 text-left w-1/4">
                                        Campo
                                      </th>
                                      <th className="px-3 py-1.5 text-left w-3/8">
                                        Antes
                                      </th>
                                      <th className="px-3 py-1.5 text-left w-3/8">
                                        Después
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {diffKeys.map((k) => (
                                      <tr key={k}>
                                        <td className="px-3 py-1.5 font-mono font-bold text-[#001558] align-top">
                                          {k}
                                        </td>
                                        <td className="px-3 py-1.5 font-mono text-red-700 bg-red-50/40 whitespace-pre-wrap break-all align-top">
                                          {formatValue(diffBefore?.[k])}
                                        </td>
                                        <td className="px-3 py-1.5 font-mono text-emerald-800 bg-emerald-50/40 whitespace-pre-wrap break-all align-top">
                                          {formatValue(diffAfter?.[k])}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : item.changes ? (
                              <pre className="p-3 rounded-xl bg-white border border-slate-200 text-[11px] font-mono overflow-x-auto max-h-60">
                                {JSON.stringify(item.changes, null, 2)}
                              </pre>
                            ) : (
                              <p className="text-[11px] text-slate-500">
                                Sin detalle de cambios registrado.
                              </p>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-600">
            <span>
              Página <strong>{page}</strong> de <strong>{totalPages}</strong> ({total} total)
            </span>
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs"
            >
              <option value={20}>20 / pág</option>
              <option value={30}>30 / pág</option>
              <option value={50}>50 / pág</option>
              <option value={100}>100 / pág</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Anterior</span>
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
            >
              <span>Siguiente</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AuditLogPage() {
  return (
    <AppShell>
      <AuditLogContent />
    </AppShell>
  );
}
