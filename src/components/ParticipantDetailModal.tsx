'use client';

import React, { useState, useEffect, useCallback, useMemo, useId, useRef } from 'react';
import Link from 'next/link';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { getTicketCategoryLabel } from '@/lib/supportTicketMeta';
import { formatParticipantDisplayName } from '@/lib/participantName';
import { formatPassportDate, isValidPassportImageUrl } from '@/lib/passport';
import {
  X,
  CreditCard,
  User,
  Calendar,
  Clock,
  PlusCircle,
  Trash2,
  Phone,
  Mail,
  Shield,
  Loader2,
  ExternalLink,
  Tent,
  Award,
  Heart,
  Share2,
  Droplet,
  Pill,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Ticket,
  Pencil,
  ChevronDown,
  ChevronUp,
  Layers,
  Shirt,
  Syringe,
  XCircle,
  MapPin,
} from 'lucide-react';
import { formatCurrency, FinancialSummary } from '@/lib/finance';
import {
  ALLERGY_SEVERITY_LABELS,
  WSJ_ACTIVITY_COMFORT_ITEMS,
  evaluateTetanusBoosterStatus,
  getAllergenLabel,
  parseActivityComfortJson,
  parseFoodAllergiesJson,
} from '@/lib/medicalCatalog';
import { normalizeRoleKey } from '@/lib/roles';
import { EventDataViewer } from '@/components/EventDataFields';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/ToastProvider';
import type {
  DetailTab,
  ParticipantDTO,
  PaymentDTO,
  PaymentPlanDTO,
  EmailMessageDTO,
  IncidentDTO,
  EventPermissions,
} from '@/types/domain';

export interface ParticipantDetailModalProps {
  participantId: string;
  currency?: string;
  permissions?: EventPermissions | null;
  initialTab?: DetailTab;
  onClose: () => void;
  onParticipantUpdated: () => void;
  onEditParticipant?: (participant: ParticipantDTO) => void;
}

function getPaymentSourceMeta(source?: string | null): {
  label: string;
  className: string;
} {
  switch (source) {
    case 'PORTAL_FORM':
      return {
        label: 'Formulario Web',
        className: 'bg-[#FFF8E1] text-[#001558] border-[#FEB135]',
      };
    case 'PORTAL_GROUP_FORM':
      return {
        label: 'Formulario Grupal',
        className: 'bg-sky-50 text-sky-900 border-sky-200',
      };
    case 'MANUAL_GROUP':
      return {
        label: 'Manual Grupal',
        className: 'bg-purple-50 text-purple-800 border-purple-200',
      };
    case 'FILLOUT_MAIN':
      return {
        label: 'Fillout Principal',
        className: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      };
    case 'FILLOUT_SUBFORM':
      return {
        label: 'Fillout Grupal',
        className: 'bg-purple-50 text-purple-800 border-purple-200',
      };
    case 'CSV_SHEET':
      return {
        label: 'Planilla / Sheet',
        className: 'bg-sky-50 text-sky-800 border-sky-200',
      };
    case 'MANUAL':
    default:
      return {
        label: 'Registro Manual',
        className: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

function getInstallmentStatusBadge(
  status: 'PAGADA' | 'PARCIAL' | 'VENCIDA' | 'PENDIENTE'
): string {
  switch (status) {
    case 'PAGADA':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'PARCIAL':
      return 'bg-[#FFF8E1] text-[#001558] border-[#FEB135]';
    case 'VENCIDA':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'PENDIENTE':
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export function ParticipantDetailModal({
  participantId,
  currency = 'USD',
  permissions,
  initialTab,
  onClose,
  onParticipantUpdated,
  onEditParticipant,
}: ParticipantDetailModalProps) {
  const { toast } = useToast();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const rejectDialogRef = useRef<HTMLDivElement>(null);

  const [activeTab, setActiveTab] = useState<DetailTab>(initialTab ?? 'finance');
  const [medLang, setMedLang] = useState<'es' | 'en' | 'pl'>('es');
  const [copiedLink, setCopiedLink] = useState(false);
  const [data, setData] = useState<ParticipantDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCalendarPreview, setShowCalendarPreview] = useState(false);
  const [showInstallments, setShowInstallments] = useState(true);

  // Form states for new payment
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [paymentMethod, setPaymentMethod] = useState('TRANSFERENCIA');
  const [transactionReference, setTransactionReference] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [deletingPaymentId, setDeletingPaymentId] = useState<string | null>(null);
  const [paymentToDeleteId, setPaymentToDeleteId] = useState<string | null>(null);
  const [verifyingPaymentId, setVerifyingPaymentId] = useState<string | null>(null);
  const [rejectingPaymentId, setRejectingPaymentId] = useState<string | null>(null);
  const [rejectionReasonInput, setRejectionReasonInput] = useState('');

  // Inline payment plan editor state
  const [editingPlan, setEditingPlan] = useState(false);
  const [availablePlans, setAvailablePlans] = useState<PaymentPlanDTO[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [planTargetFeeInput, setPlanTargetFeeInput] = useState('');
  const [syncTargetFeeToPlan, setSyncTargetFeeToPlan] = useState(true);
  const [savingPlan, setSavingPlan] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const canManageFinance = Boolean(
    permissions?.canManageFinance || permissions?.isEventAdmin
  );
  const canAssignPlan = Boolean(
    permissions?.canManageFinance ||
      permissions?.canEditParticipants ||
      permissions?.isEventAdmin
  );
  const isBusy =
    submittingPayment ||
    deletingPaymentId !== null ||
    verifyingPaymentId !== null ||
    savingPlan;
  const isConfirmOpen = paymentToDeleteId !== null || rejectingPaymentId !== null;

  useDialogA11y({
    isOpen: true,
    onClose,
    containerRef: dialogRef,
    disabled: isBusy || isConfirmOpen,
  });

  useDialogA11y({
    isOpen: rejectingPaymentId !== null,
    onClose: () => {
      setRejectingPaymentId(null);
      setRejectionReasonInput('');
    },
    containerRef: rejectDialogRef,
    disabled: verifyingPaymentId !== null,
  });

  const loadDetail = useCallback(async (id: string, signal?: AbortSignal) => {
    const res = await fetch(`/api/participants/${id}`, { signal });
    if (!res.ok) {
      throw new Error('Error al cargar datos del participante');
    }
    const json = (await res.json()) as { participant: ParticipantDTO };
    return json.participant;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const run = async () => {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      setError(null);
      try {
        const participant = await loadDetail(participantId, controller.signal);
        if (!cancelled) {
          setData(participant);
        }
      } catch (err: unknown) {
        if (!cancelled && !(err instanceof DOMException && err.name === 'AbortError')) {
          setError(err instanceof Error ? err.message : 'Error inesperado');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [participantId, loadDetail]);

  const handleRegisterPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentError(null);

    const numAmount = parseFloat(amount);
    if (Number.isNaN(numAmount) || numAmount <= 0) {
      setPaymentError(`Por favor ingresa un monto válido mayor a 0 ${currency}`);
      return;
    }

    try {
      setSubmittingPayment(true);
      const res = await fetch(`/api/participants/${participantId}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: numAmount,
          paymentDate,
          paymentMethod,
          transactionReference,
          notes: paymentNotes,
        }),
      });

      const resData = (await res.json()) as { participant?: ParticipantDTO; error?: string };
      if (!res.ok || !resData.participant) {
        throw new Error(resData.error || 'Error al registrar el abono');
      }

      setAmount('');
      setTransactionReference('');
      setPaymentNotes('');
      setData(resData.participant);
      onParticipantUpdated();
      toast.success('Abono registrado correctamente');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al procesar el abono';
      setPaymentError(msg);
      toast.error(msg);
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleDeletePayment = (paymentId: string) => {
    setPaymentToDeleteId(paymentId);
  };

  const confirmDeletePayment = async () => {
    if (!paymentToDeleteId) return;
    const targetId = paymentToDeleteId;

    try {
      setDeletingPaymentId(targetId);
      const res = await fetch(
        `/api/participants/${participantId}/payments?paymentId=${targetId}`,
        { method: 'DELETE' }
      );
      const resData = (await res.json()) as { participant?: ParticipantDTO; error?: string };
      if (!res.ok || !resData.participant) {
        throw new Error(resData.error || 'Error al anular abono');
      }
      setData(resData.participant);
      setPaymentToDeleteId(null);
      onParticipantUpdated();
      toast.success('Abono anulado correctamente');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error al anular el abono');
    } finally {
      setDeletingPaymentId(null);
    }
  };

  const handleVerifyPayment = async (
    targetId: string,
    action: 'APPROVE' | 'REJECT',
    reason?: string
  ) => {
    try {
      setVerifyingPaymentId(targetId);
      const res = await fetch(`/api/payments/${targetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'REJECT' ? { rejectionReason: reason } : {}),
        }),
      });
      const resData = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(resData.error || 'No se pudo actualizar el estado del abono');
      }

      const refreshed = await loadDetail(participantId);
      setData(refreshed);
      setRejectingPaymentId(null);
      setRejectionReasonInput('');
      onParticipantUpdated();
      toast.success(
        action === 'APPROVE'
          ? 'Comprobante aprobado y saldo actualizado'
          : 'Comprobante rechazado'
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error al validar comprobante');
    } finally {
      setVerifyingPaymentId(null);
    }
  };

  const groupedPlans = useMemo(() => {
    const targetRoleKey = normalizeRoleKey(data?.contingentRole || 'Participante');
    const recommended: PaymentPlanDTO[] = [];
    const others: PaymentPlanDTO[] = [];
    for (const plan of availablePlans) {
      if (plan.roleKey.toUpperCase() === targetRoleKey) {
        recommended.push(plan);
      } else {
        others.push(plan);
      }
    }
    recommended.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    others.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return { recommended, others };
  }, [availablePlans, data?.contingentRole]);

  const selectedPlanOption = useMemo(
    () => availablePlans.find((p) => p.id === selectedPlanId) || null,
    [availablePlans, selectedPlanId]
  );

  const handleOpenPlanEditor = async () => {
    if (!data) return;
    setSelectedPlanId(data.planId || '');
    setPlanTargetFeeInput(
      data.targetFeeUSD !== null && data.targetFeeUSD !== undefined
        ? String(data.targetFeeUSD)
        : ''
    );
    setSyncTargetFeeToPlan(true);
    setPlanError(null);
    setEditingPlan(true);

    if (availablePlans.length === 0 && data.eventId) {
      setLoadingPlans(true);
      try {
        const res = await fetch(
          `/api/plans?eventId=${encodeURIComponent(data.eventId)}`
        );
        const json = (await res.json()) as {
          plans?: PaymentPlanDTO[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(json.error || 'No se pudieron cargar los planes de pago');
        }
        setAvailablePlans(json.plans || []);
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Error al cargar los planes de pago';
        setPlanError(msg);
      } finally {
        setLoadingPlans(false);
      }
    }
  };

  const handleSavePlan = async () => {
    if (!data) return;
    setPlanError(null);

    const shouldUseCustomFee = !selectedPlanId || !syncTargetFeeToPlan;
    const trimmedCustom = planTargetFeeInput.trim();
    let parsedCustomFee: number | null | undefined = undefined;
    if (shouldUseCustomFee) {
      if (trimmedCustom === '') {
        parsedCustomFee = null;
      } else {
        const num = Number(trimmedCustom);
        if (!Number.isFinite(num) || num < 0) {
          setPlanError(
            `La cuota objetivo (${currency}) debe ser un monto válido mayor o igual a 0`
          );
          return;
        }
        parsedCustomFee = num;
      }
    }

    setSavingPlan(true);
    try {
      const payload: Record<string, unknown> = {
        planId: selectedPlanId || null,
        syncTargetFeeToPlan: Boolean(selectedPlanId && syncTargetFeeToPlan),
      };
      if (shouldUseCustomFee) {
        payload.targetFeeUSD = parsedCustomFee;
      }

      const res = await fetch(`/api/participants/${data.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        participant?: ParticipantDTO;
        error?: string;
      };
      if (!res.ok || !json.participant) {
        throw new Error(json.error || 'No se pudo actualizar el plan de pagos');
      }

      setData(json.participant);
      setEditingPlan(false);
      toast.success('Plan de pagos actualizado y saldos recalculados');
      onParticipantUpdated();
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Error al actualizar el plan de pagos';
      setPlanError(msg);
      toast.error(msg);
    } finally {
      setSavingPlan(false);
    }
  };

  if (loading) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#001558]/40 backdrop-blur-xs p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cargando ficha del participante"
          className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center shadow-2xl"
        >
          <Loader2 className="w-8 h-8 text-[#001558] animate-spin mx-auto mb-3" />
          <p className="text-[#001558] text-sm font-bold">Cargando ficha oficial del participante...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#001558]/40 backdrop-blur-xs p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Error al cargar participante"
          className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full text-center shadow-2xl space-y-4"
        >
          <div className="w-11 h-11 rounded-xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <p className="text-red-700 text-sm font-semibold">{error || 'No se encontró el participante'}</p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#001558] hover:bg-[#0b2370] text-white rounded-xl text-xs font-bold cursor-pointer transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>
    );
  }

  const fin: FinancialSummary = data.financial ?? {
    totalRequired: data.targetFeeUSD ?? 3600,
    totalPaid: data.totalPaidSheet || 0,
    balanceRemaining: data.debtFinalUSD || 0,
    isFullyPaid: false,
    dueToDate: data.dueToDateUSD || 0,
    overdueAmount: data.debtToDateUSD || 0,
    isOverdue: (data.debtToDateUSD || 0) > 0,
    overdueCount: 0,
    health: 'AL_DIA',
    breakdown: [],
  };
  const targetFee =
    data.targetFeeUSD !== null && data.targetFeeUSD !== undefined
      ? data.targetFeeUSD
      : fin.totalRequired;
  const remainingFee = Math.max(0, targetFee - fin.totalPaid);

  const getFinancialBadgeClass = (status?: string | null) => {
    if (status === 'Sobrepago') {
      return 'bg-sky-50 text-sky-800 border-sky-300';
    }
    if (status === 'Total Pagado') {
      return 'bg-[#FFF8E1] text-[#001558] border-[#FEB135]';
    }
    if (status === 'Moroso') {
      return 'bg-red-50 text-red-700 border-red-200';
    }
    if (status === 'Adeuda') {
      return 'bg-amber-50 text-amber-800 border-amber-300';
    }
    if (status === 'BAJA') {
      return 'bg-slate-100 text-slate-600 border-slate-200';
    }
    return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  };

  const getIncidentStatusBadge = (status: string) => {
    if (status === 'ABIERTA') {
      return 'bg-amber-50 text-amber-800 border-amber-200';
    }
    if (status === 'EN_PROCESO') {
      return 'bg-[#EEF2FF] text-[#001558] border-[#001558]/20';
    }
    if (status === 'ESPERANDO_RESPUESTA') {
      return 'bg-purple-50 text-purple-800 border-purple-200';
    }
    if (status === 'RESUELTA') {
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    }
    return 'bg-slate-100 text-slate-600 border-slate-200';
  };

  const participantEmailCount = data.emailMessages?.length || 0;
  const participantThreadCount = new Set(
    (data.emailMessages || []).map(
      (m) => m.googleThreadId?.trim() || `msg:${m.id}`
    )
  ).size;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#001558]/40 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy && !isConfirmOpen) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#001558] border-b-4 border-b-[#FEB135] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#FEB135] text-[#001558] flex items-center justify-center font-black text-lg shadow-sm shrink-0">
              {data.firstName?.[0] || ''}
              {data.lastName?.[0] || ''}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id={titleId} className="text-lg font-black text-white tracking-tight truncate">
                  {formatParticipantDisplayName(data)}
                </h2>
                {data.cupoCode && (
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#FEB135] text-[#001558] font-bold">
                    Cupo: {data.cupoCode}
                  </span>
                )}
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-white/10 text-white border border-white/20">
                  {data.rut}
                </span>
                {data.contingentRole && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/15 text-white border border-white/25">
                    {data.contingentRole}
                  </span>
                )}
                {data.financialStatusSheet && (
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${getFinancialBadgeClass(
                      data.financialStatusSheet
                    )}`}
                  >
                    {data.financialStatusSheet}
                  </span>
                )}
                {data.withdrawnAt && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-300">
                    Baja: {new Date(data.withdrawnAt).toLocaleDateString('es-CL', { timeZone: 'UTC' })}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-200 mt-0.5 truncate">
                {data.scoutGroup ? `${data.scoutGroup} • ` : ''}
                {data.scoutDistrict ? `Distrito ${data.scoutDistrict} • ` : ''}
                {data.scoutZone ? `Zona ${data.scoutZone}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {permissions?.canEditParticipants && onEditParticipant && (
              <button
                type="button"
                onClick={() => onEditParticipant(data)}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-[#FEB135]" />
                <span>Editar Ficha</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              aria-label="Cerrar modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab navigation (scrollable horizontally without vertical squish) */}
        <div className="flex shrink-0 border-b border-slate-200 px-4 sm:px-6 bg-[#F5F6F8] overflow-x-auto whitespace-nowrap">
          <button
            onClick={() => setActiveTab('finance')}
            className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition-colors cursor-pointer shrink-0 ${
              activeTab === 'finance'
                ? 'border-[#001558] text-[#001558] bg-white'
                : 'border-transparent text-slate-600 hover:text-[#001558]'
            }`}
          >
            <CreditCard className="w-4 h-4" />
            Finanzas y Abonos ({formatCurrency(fin.totalPaid, currency)} / {formatCurrency(targetFee, currency)})
          </button>

          <button
            onClick={() => setActiveTab('profile')}
            className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition-colors cursor-pointer shrink-0 ${
              activeTab === 'profile'
                ? 'border-[#001558] text-[#001558] bg-white'
                : 'border-transparent text-slate-600 hover:text-[#001558]'
            }`}
          >
            <User className="w-4 h-4" />
            Ficha Personal y Apoderado
          </button>

          <button
            onClick={() => setActiveTab('logistics')}
            className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition-colors cursor-pointer shrink-0 ${
              activeTab === 'logistics'
                ? 'border-[#001558] text-[#001558] bg-white'
                : 'border-transparent text-slate-600 hover:text-[#001558]'
            }`}
          >
            <Tent className="w-4 h-4" />
            Logística & Asignación
          </button>

          <button
            onClick={() => setActiveTab('medical')}
            className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition-colors cursor-pointer shrink-0 ${
              activeTab === 'medical'
                ? 'border-[#001558] text-[#001558] bg-white'
                : 'border-transparent text-slate-600 hover:text-[#001558]'
            }`}
          >
            <Heart className="w-4 h-4 text-red-600" />
            Ficha Médica
            {data.medicalRecord?.completionStatus === 'COMPLETED' ||
            data.medicalRecord?.completionStatus === 'VERIFIED' ? (
              <span className="w-2 h-2 rounded-full bg-emerald-500" title="Ficha completada" />
            ) : (
              <span className="w-2 h-2 rounded-full bg-amber-500" title="Ficha pendiente" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('communications')}
            title="Conversaciones (hilos) / Correos individuales"
            className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition-colors cursor-pointer shrink-0 ${
              activeTab === 'communications'
                ? 'border-[#001558] text-[#001558] bg-white'
                : 'border-transparent text-slate-600 hover:text-[#001558]'
            }`}
          >
            <Mail className="w-4 h-4 text-[#001558]" />
            Conversaciones/Correos (
            {participantThreadCount.toLocaleString('es-CL')}/
            {participantEmailCount.toLocaleString('es-CL')})
          </button>

          <button
            onClick={() => setActiveTab('incidents')}
            className={`py-3 px-4 text-xs font-bold flex items-center gap-2 border-b-2 transition-colors cursor-pointer shrink-0 ${
              activeTab === 'incidents'
                ? 'border-[#001558] text-[#001558] bg-white'
                : 'border-transparent text-slate-600 hover:text-[#001558]'
            }`}
          >
            <Ticket className="w-4 h-4 text-purple-700" />
            Incidencias CRM ({data.incidents?.length || 0})
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-xs bg-[#F5F6F8]">
          {/* TAB 1: FINANZAS */}
          {activeTab === 'finance' && (
            <>
              {/* Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    Cuota Oficial Final
                  </span>
                  <p className="text-xl font-black text-[#001558] mt-1">
                    {formatCurrency(targetFee, currency)}
                  </p>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    {data.feeType || 'Cuota asignada'}
                  </p>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    Total Abonado Real
                  </span>
                  <p className="text-xl font-black text-emerald-700 mt-1">
                    {formatCurrency(fin.totalPaid, currency)}
                  </p>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    {targetFee > 0
                      ? `${Math.round((fin.totalPaid / targetFee) * 100)}% de la meta`
                      : data.status === 'RETIRADO'
                        ? data.withdrawnAt
                          ? `Dado de baja el ${new Date(data.withdrawnAt).toLocaleDateString('es-CL', { timeZone: 'UTC' })}`
                          : 'Participante dado de baja'
                        : '100% (Exento / Becado)'}
                  </p>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    Saldo Restante
                  </span>
                  <p className="text-xl font-black text-slate-800 mt-1">
                    {formatCurrency(remainingFee, currency)}
                  </p>
                  <p className="text-[10px] text-slate-500 mt-0.5">Por recaudar</p>
                </div>

                <div
                  className={`p-3.5 rounded-xl border shadow-xs ${
                    data.financialStatusSheet === 'Moroso'
                      ? 'bg-red-50 border-red-200 border-l-4 border-l-red-500'
                      : data.financialStatusSheet === 'Adeuda'
                        ? 'bg-amber-50 border-amber-200 border-l-4 border-l-amber-500'
                        : 'bg-white border-slate-200'
                  }`}
                >
                  <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider">
                    Situación en Planilla
                  </span>
                  <div className="flex items-center gap-1.5 mt-1">
                    <span
                      className={`text-base font-black ${
                        data.financialStatusSheet === 'Moroso'
                          ? 'text-red-700'
                          : data.financialStatusSheet === 'Adeuda'
                            ? 'text-amber-800'
                            : 'text-[#001558]'
                      }`}
                    >
                      {data.financialStatusSheet || (fin.isFullyPaid ? 'Total Pagado' : 'Al Día')}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-600 mt-0.5">
                    {data.debtToDateUSD && data.debtToDateUSD > 0
                      ? `Deuda a fecha: ${formatCurrency(data.debtToDateUSD, currency)}`
                      : 'Sin deudas vencidas'}
                  </p>
                </div>
              </div>

              {/* Payment Plan, Fee Information & Calendar */}
              <div className="space-y-3">
                <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                        Plan de Pagos y Modalidad de Inscripción
                      </span>
                      <p className="text-[#001558] font-bold text-sm truncate">
                        {data.plan?.name ||
                          data.feeEnrollmentType ||
                          data.feeType ||
                          'Sin plan de pagos asignado'}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                        {data.plan ? (
                          <>
                            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-semibold text-slate-700">
                              {data.plan.installments?.length || 0} cuota
                              {(data.plan.installments?.length || 0) === 1 ? '' : 's'}
                            </span>
                            <span className="font-mono font-semibold text-slate-700">
                              Total estándar: {formatCurrency(data.plan.totalAmount, currency)}
                            </span>
                          </>
                        ) : (
                          <span className="text-amber-700 font-medium">
                            No vinculado a un plan del evento
                          </span>
                        )}
                        {(data.overpaymentUSD ?? 0) > 0 && (
                          <span className="px-2.5 py-0.5 rounded bg-[#FFFBF0] border border-[#FEB135]/40 text-[#001558] text-xs font-bold">
                            Sobrepago registrado: {formatCurrency(data.overpaymentUSD || 0, currency)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canAssignPlan && !editingPlan && (
                        <button
                          type="button"
                          onClick={() => void handleOpenPlanEditor()}
                          className="px-3 py-1.5 bg-[#001558] hover:bg-[#002080] text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          {data.planId ? 'Cambiar Plan' : 'Asignar Plan'}
                        </button>
                      )}
                      {data.calendarUrl && (
                        <>
                          <button
                            type="button"
                            onClick={() => setShowCalendarPreview(!showCalendarPreview)}
                            className="px-3.5 py-1.5 bg-[#FEB135] hover:bg-[#e59c22] text-[#001558] rounded-lg text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
                          >
                            <Calendar className="w-3.5 h-3.5" />
                            {showCalendarPreview ? 'Ocultar Calendario' : 'Ver Calendario Oficial'}
                          </button>
                          <a
                            href={data.calendarUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 bg-white hover:bg-slate-100 text-[#001558] rounded-lg border border-slate-200 transition-colors"
                            title="Abrir imagen local en pestaña nueva"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </>
                      )}
                    </div>
                  </div>

                  {editingPlan && (
                    <div className="pt-3 border-t border-slate-200 space-y-3 bg-[#F8FAFC] -mx-4 -mb-4 px-4 pb-4 rounded-b-xl">
                      <div>
                        <label
                          htmlFor="detail-plan-select"
                          className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
                        >
                          Seleccionar Plan de Pagos
                        </label>
                        {loadingPlans ? (
                          <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                            <Loader2 className="w-4 h-4 animate-spin text-[#001558]" />
                            Cargando planes del evento...
                          </div>
                        ) : (
                          <select
                            id="detail-plan-select"
                            value={selectedPlanId}
                            onChange={(e) => setSelectedPlanId(e.target.value)}
                            disabled={savingPlan}
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                          >
                            <option value="">— Sin plan de pagos asignado —</option>
                            {groupedPlans.recommended.length > 0 && (
                              <optgroup label="Planes recomendados para este rol">
                                {groupedPlans.recommended.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({formatCurrency(p.totalAmount, p.currency || currency)} ·{' '}
                                    {p.installments?.length || 0} cuotas)
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {groupedPlans.others.length > 0 && (
                              <optgroup label="Otros planes del evento">
                                {groupedPlans.others.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    [{p.roleKey}] {p.name} (
                                    {formatCurrency(p.totalAmount, p.currency || currency)} ·{' '}
                                    {p.installments?.length || 0} cuotas)
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        )}
                      </div>

                      {selectedPlanOption && (
                        <div className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#001558]">
                            {selectedPlanOption.name}
                          </span>
                          <span className="text-slate-600 font-mono">
                            Total:{' '}
                            {formatCurrency(
                              selectedPlanOption.totalAmount,
                              selectedPlanOption.currency || currency
                            )}{' '}
                            · {selectedPlanOption.installments?.length || 0} cuotas
                          </span>
                        </div>
                      )}

                      {selectedPlanId && (
                        <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={syncTargetFeeToPlan}
                            onChange={(e) => setSyncTargetFeeToPlan(e.target.checked)}
                            disabled={savingPlan}
                            className="mt-0.5 rounded border-slate-300 text-[#001558] focus:ring-[#FEB135]"
                          />
                          <span>
                            Actualizar cuota objetivo al monto del plan
                            {selectedPlanOption
                              ? ` (${formatCurrency(
                                  selectedPlanOption.totalAmount,
                                  selectedPlanOption.currency || currency
                                )})`
                              : ''}
                          </span>
                        </label>
                      )}

                      {(!selectedPlanId || !syncTargetFeeToPlan) && (
                        <div>
                          <label
                            htmlFor="detail-plan-target-fee"
                            className="block text-[11px] font-bold text-slate-700 mb-1"
                          >
                            Cuota Objetivo Personalizada ({currency})
                          </label>
                          <input
                            id="detail-plan-target-fee"
                            type="number"
                            min="0"
                            step={currency === 'CLP' ? '1' : '0.01'}
                            value={planTargetFeeInput}
                            onChange={(e) => setPlanTargetFeeInput(e.target.value)}
                            disabled={savingPlan}
                            placeholder={
                              selectedPlanOption
                                ? `Vacío = ${selectedPlanOption.totalAmount}`
                                : 'Ej: 1800'
                            }
                            className="w-full sm:w-56 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-800 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                          />
                        </div>
                      )}

                      {planError && (
                        <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{planError}</span>
                        </div>
                      )}

                      <p className="text-[11px] text-slate-500">
                        Al guardar, los saldos, la deuda vencida y el estado financiero se
                        recalcularán automáticamente.
                      </p>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlan(false);
                            setPlanError(null);
                          }}
                          disabled={savingPlan}
                          className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSavePlan()}
                          disabled={savingPlan || loadingPlans}
                          className="px-3.5 py-1.5 bg-[#001558] hover:bg-[#002080] text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {savingPlan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Guardar Plan
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {showCalendarPreview && data.calendarUrl && (
                  <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs animate-in fade-in zoom-in-95 duration-150">
                    <div className="flex justify-between items-center mb-3 pb-2 border-b border-slate-200">
                      <span className="text-xs font-bold text-[#001558] flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-[#FEB135]" />
                        Calendario Oficial de Cuotas ({data.feeEnrollmentType || data.feeType || 'Participante'})
                      </span>
                      <div className="flex items-center gap-2">
                        <a
                          href={data.calendarUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-[#001558] font-bold hover:underline flex items-center gap-1 mr-2"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Pantalla completa
                        </a>
                        <button
                          type="button"
                          onClick={() => setShowCalendarPreview(false)}
                          className="text-slate-600 hover:text-[#001558] text-xs px-2 py-0.5 rounded bg-slate-100 cursor-pointer font-semibold"
                        >
                          Cerrar ✕
                        </button>
                      </div>
                    </div>
                    <div className="flex justify-center p-2 bg-[#F5F6F8] rounded-lg border border-slate-200">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={data.calendarUrl}
                        alt="Calendario de Cuotas Oficial"
                        className="max-h-96 w-auto rounded object-contain shadow-sm"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Plan de Cuotas e Imputación */}
              {fin.breakdown.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowInstallments((prev) => !prev)}
                    className="w-full px-4 py-3 bg-[#F5F6F8] border-b border-slate-200 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-slate-100/70 transition-colors"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Layers className="w-4 h-4 text-[#FEB135]" />
                      <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider">
                        Plan de Cuotas e Imputación ({fin.breakdown.length})
                      </h3>
                      {fin.overdueCount > 0 && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                          {fin.overdueCount} vencida{fin.overdueCount > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                    <span className="text-slate-500 flex items-center gap-1 text-[11px] font-semibold">
                      {showInstallments ? (
                        <>
                          Ocultar
                          <ChevronUp className="w-4 h-4" />
                        </>
                      ) : (
                        <>
                          Ver detalle
                          <ChevronDown className="w-4 h-4" />
                        </>
                      )}
                    </span>
                  </button>

                  {showInstallments && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                            <th className="py-2.5 px-3">Cuota</th>
                            <th className="py-2.5 px-3">Vencimiento</th>
                            <th className="py-2.5 px-3 text-right">Monto</th>
                            <th className="py-2.5 px-3 text-right">Cubierto</th>
                            <th className="py-2.5 px-3 text-right">Pendiente</th>
                            <th className="py-2.5 px-3 text-center">Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {fin.breakdown.map((inst) => (
                            <tr key={inst.id} className="hover:bg-[#FFFBF0]/40 transition-colors">
                              <td className="py-2.5 px-3">
                                <span className="font-mono font-bold text-[#001558] mr-1.5">
                                  #{inst.installmentNumber}
                                </span>
                                <span className="font-semibold text-slate-800">{inst.title}</span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                                {new Date(inst.dueDate).toLocaleDateString('es-CL', {
                                  year: 'numeric',
                                  month: 'short',
                                  day: '2-digit',
                                })}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-700 whitespace-nowrap">
                                {formatCurrency(inst.amount, currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                                {formatCurrency(inst.coveredAmount, currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                                {formatCurrency(inst.remainingAmount, currency)}
                              </td>
                              <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                <span
                                  className={`inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${getInstallmentStatusBadge(
                                    inst.status
                                  )}`}
                                >
                                  {inst.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Form to Register New Payment (hidden when !canManageFinance) */}
              {canManageFinance && (
                <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                  <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider mb-3 flex items-center gap-2">
                    <PlusCircle className="w-4 h-4 text-[#FEB135]" />
                    Registrar Nuevo Abono / Pago Bancario
                  </h3>

                  {paymentError && (
                    <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                      {paymentError}
                    </div>
                  )}

                  <form onSubmit={handleRegisterPayment} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label
                        htmlFor="pdm-amount"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Monto Abono ({currency})*
                      </label>
                      <div className="relative">
                        <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center text-slate-400 font-bold" aria-hidden="true">
                          $
                        </span>
                        <input
                          id="pdm-amount"
                          type="number"
                          step={currency === 'CLP' ? '1' : '0.01'}
                          min={currency === 'CLP' ? '1' : '0.01'}
                          required
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                          placeholder={currency === 'CLP' ? '50000' : '150.00'}
                          className="w-full pl-6 pr-2 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 placeholder-slate-400 font-mono text-xs focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="pdm-date"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Fecha del Pago*
                      </label>
                      <input
                        id="pdm-date"
                        type="date"
                        required
                        value={paymentDate}
                        onChange={(e) => setPaymentDate(e.target.value)}
                        className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 text-xs focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="pdm-method"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Método de Pago
                      </label>
                      <select
                        id="pdm-method"
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 text-xs focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none font-medium"
                      >
                        <option value="TRANSFERENCIA">Transferencia Bancaria</option>
                        <option value="TARJETA">Tarjeta / Webpay</option>
                        <option value="DEPOSITO">Depósito</option>
                        <option value="EFECTIVO">Efectivo</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="pdm-ref"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        N° Operación / Transf.
                      </label>
                      <input
                        id="pdm-ref"
                        type="text"
                        value={transactionReference}
                        onChange={(e) => setTransactionReference(e.target.value)}
                        placeholder="Ej: 546936"
                        className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 placeholder-slate-400 text-xs focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label
                        htmlFor="pdm-notes"
                        className="block text-[11px] font-bold text-slate-700 mb-1"
                      >
                        Notas / Observaciones
                      </label>
                      <input
                        id="pdm-notes"
                        type="text"
                        value={paymentNotes}
                        onChange={(e) => setPaymentNotes(e.target.value)}
                        placeholder="Observaciones de comprobante bancario"
                        className="w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 placeholder-slate-400 text-xs focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none"
                      />
                    </div>

                    <div className="flex items-end">
                      <button
                        type="submit"
                        disabled={submittingPayment}
                        className="w-full py-2 px-4 rounded-lg bg-[#001558] hover:bg-[#0b2370] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors shadow-xs disabled:opacity-50 cursor-pointer uppercase tracking-wider"
                      >
                        {submittingPayment ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Guardando...
                          </>
                        ) : (
                          <>
                            <PlusCircle className="w-3.5 h-3.5" />
                            Ingresar Abono
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Payments History List */}
              <div>
                <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider mb-2 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#FEB135]" />
                  Historial de Abonos Registrados ({data.payments?.length || 0})
                </h3>

                {!data.payments || data.payments.length === 0 ? (
                  <div className="bg-white rounded-xl p-4 text-center border border-slate-200 text-xs text-slate-500">
                    No se han registrado abonos para este participante aún.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {data.payments.map((p: PaymentDTO) => {
                      const isNegative = p.amount < 0;
                      const sourceMeta = getPaymentSourceMeta(p.source);
                      const vStatus = (p.verificationStatus || 'APPROVED').toUpperCase();
                      const isPendingReview = vStatus === 'PENDING_REVIEW';
                      const vBadge = isPendingReview
                        ? {
                            label: 'Pendiente validación',
                            className: 'bg-amber-50 text-amber-900 border-amber-300',
                          }
                        : vStatus === 'REJECTED'
                          ? {
                              label: 'Rechazado',
                              className: 'bg-red-50 text-red-700 border-red-200',
                            }
                          : {
                              label: 'Aprobado',
                              className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                            };
                      return (
                        <div
                          key={p.id}
                          className={`bg-white border rounded-xl p-3 flex items-center justify-between hover:border-[#FEB135] transition-colors shadow-2xs ${
                            isPendingReview ? 'border-amber-300 bg-amber-50/30' : 'border-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs border ${
                                isNegative
                                  ? 'bg-red-50 border-red-200 text-red-700'
                                  : 'bg-[#FFF8E1] border-[#FEB135] text-[#001558]'
                              }`}
                            >
                              {isNegative ? '-' : '$'}
                            </div>
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`font-black text-sm font-mono ${
                                    vStatus === 'REJECTED'
                                      ? 'text-slate-500 line-through'
                                      : isNegative
                                        ? 'text-red-700'
                                        : 'text-[#001558]'
                                  }`}
                                >
                                  {isNegative ? formatCurrency(p.amount, currency) : `+${formatCurrency(p.amount, currency)}`}
                                </span>
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded font-semibold border ${vBadge.className}`}
                                >
                                  {vBadge.label}
                                </span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#001558] font-semibold border border-[#001558]/20">
                                  {p.paymentMethod}
                                </span>
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded font-semibold border ${sourceMeta.className}`}
                                  title={`Origen: ${sourceMeta.label}`}
                                >
                                  {sourceMeta.label}
                                </span>
                                {p.transactionReference && (
                                  <span className="text-[10px] font-mono text-[#001558] bg-[#FFFBF0] px-1.5 py-0.5 rounded border border-[#FEB135]/40">
                                    Doc: {p.transactionReference}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                                <span>
                                  {new Date(p.paymentDate).toLocaleDateString('es-CL', {
                                    year: 'numeric',
                                    month: 'short',
                                    day: 'numeric',
                                  })}
                                </span>
                                {p.notes && <span>• {p.notes}</span>}
                                {p.rejectionReason && (
                                  <span className="text-red-700 font-semibold">
                                    • Rechazo: {p.rejectionReason}
                                  </span>
                                )}
                                {p.receiptUrl && (
                                  <a
                                    href={p.receiptUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[#001558] hover:underline font-bold"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    Ver Comprobante
                                  </a>
                                )}
                                {p.filloutSubmissionId && (
                                  <span
                                    title={`ID de envío Fillout: ${p.filloutSubmissionId}`}
                                    className="text-[10px] font-mono text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200"
                                  >
                                    Fillout ID: {p.filloutSubmissionId.slice(0, 8)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {canManageFinance && (
                            <div className="flex items-center gap-1 shrink-0">
                              {isPendingReview && (
                                <>
                                  <button
                                    type="button"
                                    disabled={verifyingPaymentId === p.id}
                                    onClick={() => void handleVerifyPayment(p.id, 'APPROVE')}
                                    title="Aprobar comprobante"
                                    aria-label="Aprobar comprobante"
                                    className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                  >
                                    {verifyingPaymentId === p.id ? (
                                      <Loader2 className="w-4 h-4 animate-spin" />
                                    ) : (
                                      <CheckCircle2 className="w-4 h-4" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={verifyingPaymentId === p.id}
                                    onClick={() => {
                                      setRejectionReasonInput('');
                                      setRejectingPaymentId(p.id);
                                    }}
                                    title="Rechazar comprobante"
                                    aria-label="Rechazar comprobante"
                                    className="p-1.5 text-amber-700 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                                  >
                                    <XCircle className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeletePayment(p.id)}
                                disabled={deletingPaymentId === p.id}
                                title="Anular abono"
                                aria-label="Anular abono"
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                              >
                                {deletingPaymentId === p.id ? (
                                  <Loader2 className="w-4 h-4 animate-spin text-red-600" />
                                ) : (
                                  <Trash2 className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: PERFIL PERSONAL */}
          {activeTab === 'profile' && (
            <div className="space-y-4">
              {/* Personal Data */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider mb-3 pb-2 border-b border-slate-200 flex items-center gap-2">
                  <User className="w-4 h-4 text-[#FEB135]" />
                  Datos Personales
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-slate-500 block text-[11px]">RUT</span>
                    <span className="font-mono text-[#001558] font-bold">{data.rut}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Nombres y Apellidos</span>
                    <span className="text-[#001558] font-bold">
                      {data.firstName} {data.lastName} {data.secondLastName || ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Nombre Alternativo / Social</span>
                    <span className="text-[#001558] font-semibold">
                      {data.chosenName?.trim() || 'No registrado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Correo Electrónico</span>
                    <span className="text-slate-700 flex items-center gap-1 font-medium">
                      <Mail className="w-3 h-3 text-slate-400" /> {data.email || 'No registrado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Teléfono / WhatsApp</span>
                    <span className="text-slate-700 flex items-center gap-1 font-medium">
                      <Phone className="w-3 h-3 text-slate-400" /> {data.phone || 'No registrado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Fecha de Nacimiento</span>
                    <span className="text-slate-700 font-medium">
                      {data.birthDate
                        ? new Date(data.birthDate).toLocaleDateString('es-CL')
                        : 'No registrada'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Género</span>
                    <span className="text-slate-700 font-medium">{data.gender || 'No registrado'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Dirección</span>
                    <span className="text-slate-700 font-medium">{data.address || 'No registrada'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Comuna / Ciudad</span>
                    <span className="text-slate-700 font-medium">
                      {data.commune ? data.commune : 'No registrada'}
                      {data.city ? ` - ${data.city}` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Latitud / Longitud (domicilio)</span>
                    {data.homeLatitude !== null &&
                    data.homeLatitude !== undefined &&
                    data.homeLongitude !== null &&
                    data.homeLongitude !== undefined ? (
                      <a
                        href={`https://www.google.com/maps?q=${data.homeLatitude},${data.homeLongitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-700 hover:underline font-medium font-mono text-[11px]"
                      >
                        {data.homeLatitude}, {data.homeLongitude}
                      </a>
                    ) : data.homeLatitude !== null && data.homeLatitude !== undefined ? (
                      <span className="text-slate-700 font-medium font-mono text-[11px]">
                        Lat: {data.homeLatitude} (sin longitud)
                      </span>
                    ) : data.homeLongitude !== null && data.homeLongitude !== undefined ? (
                      <span className="text-slate-700 font-medium font-mono text-[11px]">
                        Lon: {data.homeLongitude} (sin latitud)
                      </span>
                    ) : (
                      <span className="text-slate-700 font-medium">No registradas</span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Nacionalidad</span>
                    <span className="text-slate-700 font-medium">{data.nationality || 'Chilena'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Segunda Nacionalidad</span>
                    <span className="text-slate-700 font-medium">{data.secondNationality || 'No registrada'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">País de Nacimiento</span>
                    <span className="text-slate-700 font-medium">{data.birthCountry || 'No registrado'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Lugar de Nacimiento</span>
                    <span className="text-slate-700 font-medium">{data.birthPlace || 'No registrado'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Religión</span>
                    <span className="text-slate-700 font-medium">{data.religion || 'No registrada'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Nombre de Pila Madre</span>
                    <span className="text-slate-700 font-medium">{data.motherFirstName || 'No registrado'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Nombre de Pila Padre</span>
                    <span className="text-slate-700 font-medium">{data.fatherFirstName || 'No registrado'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Apellido Madre</span>
                    <span className="text-slate-700 font-medium">{data.motherLastName || 'No registrado'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Rol Postulado (Inscripción)</span>
                    <span className="text-slate-700 font-medium">{data.requestedRole || 'No registrado'}</span>
                  </div>
                  {data.otherScoutGroup && (
                    <div>
                      <span className="text-slate-500 block text-[11px]">Grupo Scout (Otro)</span>
                      <span className="text-slate-700 font-medium">{data.otherScoutGroup}</span>
                    </div>
                  )}
                  {(data.status === 'RETIRADO' || data.withdrawnAt) && (
                    <div>
                      <span className="text-slate-500 block text-[11px]">Fecha de Baja</span>
                      <span className="text-red-700 font-semibold">
                        {data.withdrawnAt
                          ? new Date(data.withdrawnAt).toLocaleDateString('es-CL', { timeZone: 'UTC' })
                          : 'Sin fecha registrada'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200 space-y-2.5">
                  <span className="text-[11px] font-extrabold text-[#001558] uppercase tracking-wider flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#FEB135]" />
                    Pasaporte
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5">
                    <div>
                      <span className="text-slate-500 block text-[11px]">Tipo de Pasaporte</span>
                      <span className="text-slate-700 font-medium">
                        {data.passportType || 'No registrado'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Número de Pasaporte</span>
                      <span className="font-mono text-[#001558] font-bold">
                        {data.passportNumber || 'No registrado'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">País Emisor</span>
                      <span className="text-slate-700 font-medium">
                        {data.passportCountry || 'No registrado'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Fecha de Emisión</span>
                      <span className="text-slate-700 font-medium">
                        {formatPassportDate(data.passportIssuedAt)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Fecha de Vencimiento</span>
                      <span className="text-slate-700 font-medium">
                        {formatPassportDate(data.passportExpiresAt)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Imagen de Pasaporte</span>
                      {data.passportImageUrl && isValidPassportImageUrl(data.passportImageUrl) ? (
                        <a
                          href={data.passportImageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#001558] font-bold hover:underline"
                        >
                          Ver documento <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-slate-500 font-medium">No adjunta</span>
                      )}
                    </div>
                  </div>
                </div>

                {data.idCardUrl && (
                  <div className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Cédula de Identidad en Google Drive:</span>
                    <a
                      href={data.idCardUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 bg-[#001558] hover:bg-[#0b2370] text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Ver Cédula Digital
                    </a>
                  </div>
                )}
              </div>

              {/* Authorizations & Consents */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider mb-3 pb-2 border-b border-slate-200 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#FEB135]" />
                  Autorizaciones y Consentimientos
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <div className="sm:col-span-2 lg:col-span-3">
                    <span className="text-slate-500 block text-[11px]">Autorización de Participación</span>
                    <span className="text-slate-800 font-medium">
                      {data.participationAuthorization || 'No registrada'}
                    </span>
                  </div>
                  {[
                    { label: 'Información Publicada y Futura', ok: Boolean(data.acceptedPublishedInfo) },
                    { label: 'Uso de Información Personal', ok: Boolean(data.acceptedPersonalDataUse) },
                    { label: 'Compromiso de Conducta', ok: Boolean(data.acceptedCodeOfConduct) },
                    { label: 'Normas de Viaje y Responsabilidad', ok: Boolean(data.acceptedTravelRules) },
                    { label: 'Tratamiento de Datos GDPR (UE)', ok: Boolean(data.gdprAccepted) },
                  ].map((item) => (
                    <div key={item.label} className="flex items-center justify-between gap-2 bg-[#F5F6F8] border border-slate-200 rounded-lg px-3 py-2">
                      <span className="text-slate-700 font-medium">{item.label}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                          item.ok
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {item.ok ? 'Aceptado' : 'Pendiente'}
                      </span>
                    </div>
                  ))}
                  <div>
                    <span className="text-slate-500 block text-[11px]">Firma de Consentimiento</span>
                    <span className="text-[#001558] font-semibold">
                      {data.consentSignatureName || 'No registrada'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Guardian Info */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider mb-3 pb-2 border-b border-slate-200 flex items-center gap-2">
                  <Phone className="w-4 h-4 text-[#FEB135]" />
                  Apoderado / Contacto de Emergencia
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Nombre del Apoderado</span>
                    <span className="text-[#001558] font-bold">
                      {data.guardianName || 'No registrado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Parentesco</span>
                    <span className="text-slate-700 font-medium">
                      {data.guardianRelationship || 'No registrado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Teléfono Apoderado</span>
                    <span className="text-slate-700 font-medium">
                      {data.guardianPhone || 'No registrado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Correo Apoderado</span>
                    <span className="text-slate-700 font-medium">
                      {data.guardianEmail || 'No registrado'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Event-specific JSONB fields */}
              <EventDataViewer
                schema={data.event?.customFieldsSchema}
                data={data.eventData}
                eventName={data.event?.shortName || data.event?.name}
              />

              {/* Latest Geolocation (if authorized and recorded) */}
              {permissions?.canGeolocateParticipants &&
                typeof data.lat === 'number' &&
                typeof data.lon === 'number' && (
                  <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2 border-b border-slate-200">
                      <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-[#FEB135]" />
                        Última Ubicación Compartida
                      </h3>
                      <a
                        href={`https://www.google.com/maps?q=${encodeURIComponent(`${data.lat},${data.lon}`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-[#FFF8E1] hover:bg-[#FEB135]/20 border border-[#FEB135] text-[#001558] text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Ver en Google Maps
                      </a>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <span className="text-slate-500 block text-[11px]">Latitud</span>
                        <span className="font-mono font-bold text-[#001558]">
                          {data.lat.toFixed(6)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Longitud</span>
                        <span className="font-mono font-bold text-[#001558]">
                          {data.lon.toFixed(6)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Timestamp</span>
                        <span className="text-slate-700 font-medium">
                          {data.timestamp
                            ? new Date(data.timestamp).toLocaleString('es-CL')
                            : 'Sin fecha'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

              {/* Previous Events */}
              {data.previousEvents && (
                <div className="bg-[#FFFBF0] border border-[#FEB135]/40 border-l-4 border-l-[#FEB135] rounded-xl p-4 text-[#001558]">
                  <h3 className="text-xs font-bold uppercase tracking-wider mb-1.5 flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#FEB135]" />
                    Eventos Anteriores
                  </h3>
                  <p className="text-slate-700">{data.previousEvents}</p>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: LOGÍSTICA & ASIGNACIÓN */}
          {activeTab === 'logistics' && (
            <div className="space-y-4">
              {/* Contingent and Unit Allocation */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider mb-3 pb-2 border-b border-slate-200 flex items-center gap-2">
                  <Tent className="w-4 h-4 text-[#FEB135]" />
                  Asignación en el Contingente
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Código Único de Cupo</span>
                    <span className="font-mono text-[#001558] font-black text-sm">
                      {data.cupoCode || 'Sin cupo asignado'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Territorio (Macro-zona)</span>
                    <span className="text-slate-800 font-bold">
                      {data.territorium || 'Por asignar'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Talla de Indumentaria / Kit</span>
                    <span className="text-[#001558] font-black text-sm">
                      {data.uniformSize || 'No registrada'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Unidad de Contingente</span>
                    <span className="text-slate-800 font-bold">
                      {data.unitName || data.unit || 'Por asignar'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Patrulla de Contingente</span>
                    <span className="text-slate-800 font-bold">
                      {data.patrolName || data.patrol || 'Por asignar'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Registro Oficial del Evento</span>
                    <span className="text-slate-700 font-bold">
                      {data.polandRegistered || 'En proceso'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Confirmed Kit Garment Sizes */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2 border-b border-slate-200">
                  <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider flex items-center gap-2">
                    <Shirt className="w-4 h-4 text-[#FEB135]" />
                    Tallas de Prendas del Kit Confirmadas
                  </h3>
                  {data.kitSizes && data.kitSizes.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                      {data.kitSizes.length}{' '}
                      {data.kitSizes.length === 1
                        ? 'prenda registrada'
                        : 'prendas registradas'}
                    </span>
                  )}
                </div>

                {data.kitSizes && data.kitSizes.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {data.kitSizes.map((sel) => (
                      <div
                        key={sel.id || sel.kitItemId}
                        className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#001558] leading-snug">
                              {sel.kitItem?.name || sel.kitItemId}
                            </p>
                            {sel.kitItem?.code && (
                              <span className="text-[10px] font-mono text-slate-500">
                                {sel.kitItem.code}
                              </span>
                            )}
                          </div>
                          <span className="px-1.5 py-0.5 rounded bg-[#FFF8E1] border border-[#FEB135] text-[#001558] font-mono font-black text-[10px] shrink-0">
                            x{sel.kitItem?.includedQuantity || 1}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="px-2 py-0.5 rounded-md bg-[#001558] text-white font-bold text-[11px]">
                            Talla {sel.size}
                          </span>
                          {sel.fit && (
                            <span className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-700 font-semibold text-[11px]">
                              {sel.fit}
                            </span>
                          )}
                        </div>

                        {sel.notes && (
                          <p className="text-[11px] text-slate-600 italic leading-snug pt-0.5">
                            Nota: {sel.notes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600 flex flex-col gap-1">
                    <p className="font-semibold text-slate-700">
                      Aún no registra tallas detalladas por prenda en el Portal.
                    </p>
                    {data.uniformSize && (
                      <p className="text-[11px] text-slate-500">
                        Referencia heredada registrada:{' '}
                        <span className="font-bold text-[#001558]">
                          {data.uniformSize}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Scout Structure */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <h3 className="text-xs font-bold text-[#001558] uppercase tracking-wider mb-3 pb-2 border-b border-slate-200 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#FEB135]" />
                  Afiliación Institucional AGSCH
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Zona Scout</span>
                    <span className="text-slate-800 font-bold">{data.scoutZone || 'Sin asignar'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Distrito Scout</span>
                    <span className="text-slate-800 font-bold">{data.scoutDistrict || 'Sin asignar'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Grupo Guía y Scout</span>
                    <span className="text-slate-800 font-bold">{data.scoutGroup || 'Sin asignar'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Cargo Actual en el Grupo</span>
                    <span className="text-slate-700 font-medium">{data.scoutCurrentRole || 'No especificado'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Nivel de Formación</span>
                    <span className="text-slate-700 font-medium">{data.scoutTrainingLevel || 'Sin nivel'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Registro Nacional Vigente</span>
                    <span className="text-slate-700 font-medium">{data.activeRegistrations || 'No registrado'}</span>
                  </div>
                  <div className="sm:col-span-3 pt-2 border-t border-slate-200">
                    <span className="text-slate-500 block text-[11px]">Contacto de Guiadora / Dirigente a cargo:</span>
                    <p className="text-slate-800 font-medium mt-0.5">
                      {data.groupLeaderName || 'No indicado'}
                      {data.groupLeaderEmail ? ` • ${data.groupLeaderEmail}` : ''}
                      {data.groupLeaderPhone ? ` • ${data.groupLeaderPhone}` : ''}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: FICHA MÉDICA OFICIAL */}
          {activeTab === 'medical' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              {/* Banner de estado y acciones rápidas */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
                    <Heart className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-[#001558] text-sm">Ficha Médica Oficial</h3>
                      {data.medicalRecord?.completionStatus === 'VERIFIED' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                          ✓ Verificada por Salud
                        </span>
                      ) : data.medicalRecord?.completionStatus === 'COMPLETED' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                          ✓ Completada y Traducida
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          ⏳ Pendiente de Llenar
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {data.medicalRecord?.completionStatus === 'COMPLETED' ||
                      data.medicalRecord?.completionStatus === 'VERIFIED'
                        ? `Declarada por ${data.medicalRecord.declaredByName || 'Apoderado'} el ${
                            data.medicalRecord.declaredAt
                              ? new Date(data.medicalRecord.declaredAt).toLocaleDateString('es-CL')
                              : 'recientemente'
                          }`
                        : 'El apoderado o participante aún no completa la ficha médica oficial'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      const url =
                        typeof window !== 'undefined'
                          ? `${window.location.origin}/ficha-medica`
                          : '/ficha-medica';
                      const text = `Hola, te enviamos el enlace para completar la Ficha Médica Oficial del Contingente AGSCH de ${data.firstName}. Ingresa con el RUT ${data.rut} aquí: ${url}`;
                      try {
                        await navigator.clipboard.writeText(text);
                        setCopiedLink(true);
                        toast.success('Enlace copiado para WhatsApp');
                        setTimeout(() => setCopiedLink(false), 3000);
                      } catch {
                        toast.error('No se pudo copiar el enlace al portapapeles');
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#FFFBF0] hover:bg-[#FFF8E1] text-[#001558] text-xs font-bold border border-[#FEB135] flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    {copiedLink ? '¡Mensaje Copiado!' : 'Copiar Enlace WhatsApp'}
                  </button>

                  {data.medicalRecord?.qrAccessCode ? (
                    <a
                      href={`/medico/${data.medicalRecord.qrAccessCode}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Ver QR de Emergencia
                    </a>
                  ) : (
                    <a
                      href={`/ficha-medica/${encodeURIComponent(data.rut)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-[#FEB135] hover:bg-[#e59c22] text-[#001558] text-xs font-black flex items-center gap-1.5 shadow-xs transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Llenar Ficha Ahora
                    </a>
                  )}
                </div>
              </div>

              {data.medicalRecord ? (
                <>
                  {/* Selector de idioma */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <div className="flex bg-white border border-slate-200 rounded-lg p-1 text-xs font-bold">
                      <button
                        type="button"
                        onClick={() => setMedLang('es')}
                        className={`px-3 py-1 rounded transition-all cursor-pointer ${
                          medLang === 'es'
                            ? 'bg-[#001558] text-white'
                            : 'text-slate-600 hover:text-[#001558]'
                        }`}
                      >
                        🇨🇱 Español
                      </button>
                      <button
                        type="button"
                        onClick={() => setMedLang('en')}
                        className={`px-3 py-1 rounded transition-all cursor-pointer ${
                          medLang === 'en'
                            ? 'bg-[#001558] text-white'
                            : 'text-slate-600 hover:text-[#001558]'
                        }`}
                      >
                        🇬🇧 English (Medical)
                      </button>
                      <button
                        type="button"
                        onClick={() => setMedLang('pl')}
                        className={`px-3 py-1 rounded transition-all cursor-pointer ${
                          medLang === 'pl'
                            ? 'bg-[#001558] text-white'
                            : 'text-slate-600 hover:text-[#001558]'
                        }`}
                      >
                        🇵🇱 Polski (Medyczny)
                      </button>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <span className="font-bold text-[#001558] bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5">
                        <Droplet className="w-3.5 h-3.5 text-red-600" />
                        Grupo Sanguíneo: {data.medicalRecord.bloodType || 'No informado'}
                      </span>
                    </div>
                  </div>

                  {/* Resumen clínico en el idioma seleccionado */}
                  {(() => {
                    const m = data.medicalRecord;
                    const foodAllergies = parseFoodAllergiesJson(m.foodAllergiesJson);
                    const allergenEntries = Object.entries(foodAllergies);
                    const comfort = parseActivityComfortJson(m.activityComfortJson);
                    const uncomfortableItems = WSJ_ACTIVITY_COMFORT_ITEMS.filter(
                      (item) => comfort[item.key] === false
                    );
                    const accessibilityBadges: string[] = [];
                    if (m.requiresGenderNeutralBathrooms) accessibilityBadges.push('Baños/duchas género neutro');
                    if (m.requiresLargerTent) accessibilityBadges.push('Carpa de mayor tamaño');
                    if (m.hasMobilityLimitations) accessibilityBadges.push('Limitación de movilidad');
                    if (m.usesWheelchair) accessibilityBadges.push('Silla de ruedas');
                    if (m.usesWalkingAid) accessibilityBadges.push('Bastón / andador');
                    if (m.hasOtherMobilityNeeds) accessibilityBadges.push('Otra necesidad de movilidad');
                    if (m.hasVisibleDisability) accessibilityBadges.push('Discapacidad visible');
                    if (m.hasNonVisibleDisability) accessibilityBadges.push('Discapacidad no visible');
                    if (m.hasBlindness) accessibilityBadges.push('Ceguera');
                    if (m.hasSignificantVisualImpairment) accessibilityBadges.push('Discapacidad visual significativa');
                    if (m.hasDeafness) accessibilityBadges.push('Sordera');
                    if (m.hasSignificantHearingImpairment) accessibilityBadges.push('Discapacidad auditiva significativa');
                    if (m.hasHandArmLimitation) accessibilityBadges.push('Limitación en manos/brazos');

                    const tetanusEval = evaluateTetanusBoosterStatus(
                      m.tetanusVaccinated,
                      m.tetanusLastDoseYear
                    );

                    return (
                      <>
                        {/* Alergia a Medicamentos (NKDA) + Plan de Acción ante Crisis */}
                        <div
                          className={`rounded-xl p-3 border text-xs flex flex-wrap items-center justify-between gap-2 ${
                            m.hasDrugAllergies
                              ? 'bg-red-50 border-red-400 text-red-950'
                              : m.noKnownDrugAllergies
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-amber-50 border-amber-200 text-amber-900'
                          }`}
                        >
                          <div className="space-y-0.5">
                            <span className="text-[10px] font-black uppercase tracking-wider block">
                              Alergias a Medicamentos (Penicilina, AINEs, Látex)
                            </span>
                            {m.hasDrugAllergies ? (
                              <p className="font-bold text-red-900">
                                {medLang === 'en'
                                  ? m.drugAllergiesEN || m.drugAllergiesES
                                  : medLang === 'pl'
                                  ? m.drugAllergiesPL || m.drugAllergiesES
                                  : m.drugAllergiesES}
                              </p>
                            ) : m.noKnownDrugAllergies ? (
                              <p className="font-semibold">NKDA — Sin alergias conocidas a medicamentos</p>
                            ) : (
                              <p className="font-medium">No confirmado explícitamente — verificar antes de medicar</p>
                            )}
                          </div>
                          {data.passportNumber && (
                            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[#001558] font-mono text-[11px] font-bold">
                              Pasaporte: {data.passportNumber}
                              {data.passportCountry ? ` (${data.passportCountry})` : ''}
                              {data.passportType ? ` • ${data.passportType}` : ''}
                              {data.passportExpiresAt
                                ? ` • Vence ${formatPassportDate(data.passportExpiresAt)}`
                                : ''}
                            </span>
                          )}
                        </div>

                        {m.emergencyActionPlanES && (
                          <div className="bg-red-50 border-2 border-red-300 rounded-xl p-3.5 text-xs space-y-1">
                            <span className="text-[10px] font-black text-red-800 uppercase">
                              Protocolo / Plan de Acción ante Crisis
                            </span>
                            <p className="text-slate-900 font-semibold">
                              {medLang === 'en'
                                ? m.emergencyActionPlanEN || m.emergencyActionPlanES
                                : medLang === 'pl'
                                ? m.emergencyActionPlanPL || m.emergencyActionPlanES
                                : m.emergencyActionPlanES}
                            </p>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2 shadow-2xs">
                            <span className="text-[10px] font-bold text-red-700 uppercase flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 text-red-600" />
                              {medLang === 'en'
                                ? 'Allergies & Anaphylaxis'
                                : medLang === 'pl'
                                ? 'Alergie i Anafilaksja'
                                : 'Alergias y Anafilaxia'}
                            </span>
                            {allergenEntries.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {allergenEntries.map(([key, sev]) => {
                                  const sevInfo = ALLERGY_SEVERITY_LABELS[sev];
                                  return (
                                    <span
                                      key={key}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                                        sevInfo.isSevere
                                          ? 'bg-red-50 text-red-800 border-red-300'
                                          : sev === 'Moderada'
                                          ? 'bg-amber-50 text-amber-900 border-amber-300'
                                          : 'bg-slate-50 text-slate-700 border-slate-200'
                                      }`}
                                    >
                                      {getAllergenLabel(key, medLang)}: {sevInfo[medLang]}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                            <p className="text-slate-800 font-medium">
                              {medLang === 'en'
                                ? m.allergiesEN || 'None reported'
                                : medLang === 'pl'
                                ? m.allergiesPL || 'Brak'
                                : m.allergySeverityDetails || m.allergiesES || 'Sin alergias registradas'}
                            </p>
                          </div>

                          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1 shadow-2xs">
                            <span className="text-[10px] font-bold text-[#001558] uppercase flex items-center gap-1">
                              <Heart className="w-3 h-3 text-[#FEB135]" />
                              {medLang === 'en'
                                ? 'Chronic Conditions & Disabilities'
                                : medLang === 'pl'
                                ? 'Choroby Przewlekłe'
                                : 'Condiciones Crónicas y Discapacidad'}
                            </span>
                            <p className="text-slate-800 font-medium">
                              {medLang === 'en'
                                ? m.chronicConditionsEN || 'None reported'
                                : medLang === 'pl'
                                ? m.chronicConditionsPL || 'Brak'
                                : m.disabilityAdaptationsNote || m.chronicConditionsES || 'Sin condiciones crónicas'}
                            </p>
                          </div>

                          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1 shadow-2xs">
                            <span className="text-[10px] font-bold text-[#001558] uppercase flex items-center gap-1">
                              <Pill className="w-3 h-3 text-indigo-600" />
                              {medLang === 'en'
                                ? 'Medications'
                                : medLang === 'pl'
                                ? 'Leki'
                                : 'Medicamentos Habituales'}
                            </span>
                            <p className="text-slate-800 font-medium">
                              {medLang === 'en'
                                ? m.currentMedicationsEN || 'None'
                                : medLang === 'pl'
                                ? m.currentMedicationsPL || 'Brak'
                                : m.currentMedicationsES || 'Sin medicamentos habituales'}
                            </p>
                          </div>

                          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1 shadow-2xs">
                            <span className="text-[10px] font-bold text-emerald-700 uppercase flex items-center gap-1">
                              <FileText className="w-3 h-3 text-emerald-600" />
                              {medLang === 'en'
                                ? 'Dietary Restrictions'
                                : medLang === 'pl'
                                ? 'Dieta'
                                : 'Régimen Alimentario'}
                            </span>
                            <p className="text-slate-800 font-medium">
                              {medLang === 'en'
                                ? m.dietaryRestrictionsEN || 'Standard'
                                : medLang === 'pl'
                                ? m.dietaryRestrictionsPL || 'Standardowa'
                                : m.dietaryRestrictionsES || data.dietaryRestrictions || 'Normal'}
                            </p>
                          </div>

                          {/* Vacunación estructurada */}
                          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1.5 shadow-2xs">
                            <span className="text-[10px] font-bold text-sky-800 uppercase flex items-center gap-1">
                              <Syringe className="w-3 h-3 text-sky-600" />
                              {medLang === 'en'
                                ? 'Vaccinations (Tetanus & Diphtheria)'
                                : medLang === 'pl'
                                ? 'Szczepienia (Tężec i Błonica)'
                                : 'Vacunación (Tétanos, Difteria, KZM, MMR)'}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {m.tetanusVaccinated !== null && m.tetanusVaccinated !== undefined && (
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                                    tetanusEval.status === 'UP_TO_DATE'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-300'
                                  }`}
                                >
                                  Tétanos: {m.tetanusVaccinated ? `Sí${m.tetanusLastDoseYear ? ` (${m.tetanusLastDoseYear})` : ''}` : 'No'}
                                </span>
                              )}
                              {m.diphtheriaVaccinated !== null && m.diphtheriaVaccinated !== undefined && (
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                                    m.diphtheriaVaccinated
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  Difteria: {m.diphtheriaVaccinated ? `Sí${m.diphtheriaLastDoseYear ? ` (${m.diphtheriaLastDoseYear})` : ''}` : 'No'}
                                </span>
                              )}
                              {m.tickBorneEncephalitisVaccinated !== null && m.tickBorneEncephalitisVaccinated !== undefined && (
                                <span className="px-2 py-0.5 rounded-md border bg-sky-50 text-sky-800 border-sky-200 text-[10px] font-bold">
                                  KZM (Garrapatas): {m.tickBorneEncephalitisVaccinated ? 'Sí' : 'No'}
                                </span>
                              )}
                              {m.mmrVaccinated !== null && m.mmrVaccinated !== undefined && (
                                <span className="px-2 py-0.5 rounded-md border bg-sky-50 text-sky-800 border-sky-200 text-[10px] font-bold">
                                  MMR: {m.mmrVaccinated ? 'Sí' : 'No'}
                                </span>
                              )}
                            </div>
                            {(tetanusEval.status === 'UNVACCINATED' ||
                              tetanusEval.status === 'OVERDUE' ||
                              tetanusEval.status === 'DUE_DIRTY_WOUND') && (
                              <p className="text-[10px] font-bold text-amber-800">
                                ⚠️{' '}
                                {tetanusEval.status === 'UNVACCINATED'
                                  ? 'Sin vacuna antitetánica registrada'
                                  : tetanusEval.status === 'OVERDUE'
                                  ? `Refuerzo tétanos vencido (≥10 años desde ${m.tetanusLastDoseYear})`
                                  : `Evaluar refuerzo tétanos para heridas de campamento (≥5 años desde ${m.tetanusLastDoseYear})`}
                              </p>
                            )}
                            {m.vaccinationRecordsES && (
                              <p className="text-slate-700 font-medium">
                                {medLang === 'en'
                                  ? m.vaccinationRecordsEN || m.vaccinationRecordsES
                                  : medLang === 'pl'
                                  ? m.vaccinationRecordsPL || m.vaccinationRecordsES
                                  : m.vaccinationRecordsES}
                              </p>
                            )}
                          </div>

                          {/* Equipos médicos y dispositivos */}
                          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1.5 shadow-2xs">
                            <span className="text-[10px] font-bold text-[#001558] uppercase flex items-center gap-1">
                              <Shield className="w-3 h-3 text-indigo-600" />
                              {medLang === 'en'
                                ? 'Medical Equipment & Devices'
                                : medLang === 'pl'
                                ? 'Sprzęt Medyczny'
                                : 'Equipos Médicos y Dispositivos'}
                            </span>
                            <p className="text-slate-800 font-medium">
                              {medLang === 'en'
                                ? m.devicesImplantsEN || 'None reported'
                                : medLang === 'pl'
                                ? m.devicesImplantsPL || 'Brak'
                                : m.devicesImplantsES || 'Sin requerimientos de equipos médicos'}
                            </p>
                            {m.hasReligiousHealthBeliefs && (
                              <p className="text-[11px] text-amber-800 font-semibold">
                                Creencias religiosas en salud: {m.religiousHealthBeliefsNote || 'Declaradas'}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Alertas críticas de seguridad, energía y cuidador */}
                        {(m.carriesEpiPen ||
                          m.requiresColdChainMedication ||
                          m.requiresBatteryCharging ||
                          m.requiresPermanentPower ||
                          m.requiresPersonalCaregiver) && (
                          <div className="flex flex-wrap gap-2">
                            {m.carriesEpiPen && (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-[#001558] text-xs font-extrabold">
                                <Syringe className="w-3.5 h-3.5 text-red-600" />
                                Porta Autoinyector EpiPen
                              </span>
                            )}
                            {m.requiresColdChainMedication && (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-50 border border-sky-300 text-sky-900 text-xs font-bold">
                                ❄️ Medicación requiere cadena de frío (2-8°C)
                              </span>
                            )}
                            {m.requiresBatteryCharging && (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-yellow-50 border border-yellow-300 text-yellow-900 text-xs font-bold">
                                ⚡ Requiere carga de baterías (equipos médicos / CPAP)
                              </span>
                            )}
                            {m.requiresPermanentPower && (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-50 border border-orange-300 text-orange-900 text-xs font-bold">
                                🔌 Requiere suministro eléctrico permanente
                              </span>
                            )}
                            {m.requiresPersonalCaregiver && (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-50 border border-purple-300 text-purple-900 text-xs font-bold">
                                👤 Requiere adulto cuidador/asistente{m.personalCaregiverDetails ? `: ${m.personalCaregiverDetails}` : ''}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Accesibilidad, movilidad y sensibilidad sensorial */}
                        {(accessibilityBadges.length > 0 || uncomfortableItems.length > 0) && (
                          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5 text-xs shadow-2xs">
                            {accessibilityBadges.length > 0 && (
                              <div className="space-y-1.5">
                                <span className="text-[10px] font-bold text-indigo-800 uppercase">
                                  Accesibilidad, Movilidad y Logística de Campamento
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {accessibilityBadges.map((label) => (
                                    <span
                                      key={label}
                                      className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-900 border border-indigo-200 text-[11px] font-bold"
                                    >
                                      {label}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {uncomfortableItems.length > 0 && (
                              <div className="space-y-1.5">
                                <span className="text-[10px] font-bold text-amber-800 uppercase">
                                  {medLang === 'en'
                                    ? 'Activity & Sensory Discomfort'
                                    : medLang === 'pl'
                                    ? 'Dyskomfort podczas zajęć / bodźców'
                                    : 'Incomodidad en Actividades y Sensibilidad Sensorial'}
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {uncomfortableItems.map((item) => (
                                    <span
                                      key={item.key}
                                      className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-semibold"
                                    >
                                      {item[medLang]}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1 shadow-2xs">
                            <span className="text-[10px] font-bold text-[#001558] uppercase flex items-center gap-1">
                              <Phone className="w-3 h-3 text-emerald-600" />
                              Contacto de Emergencia Médico
                            </span>
                            <p className="font-bold text-slate-800">
                              {m.emergencyContactName ||
                                data.guardianName ||
                                'No informado'}{' '}
                              {(m.emergencyContactRelation ||
                                data.guardianRelationship) && (
                                <span className="text-slate-500 font-normal">
                                  ({m.emergencyContactRelation || data.guardianRelationship})
                                </span>
                              )}
                            </p>
                            <p className="font-mono text-[#001558]">
                              {m.emergencyContactPhone ||
                                data.guardianPhone ||
                                'Sin teléfono'}
                            </p>
                            {m.emergencyContactEmail && (
                              <p className="text-slate-600 truncate">{m.emergencyContactEmail}</p>
                            )}
                            {(m.emergencyContactAddress || m.emergencyContactCommune || m.emergencyContactNationality) && (
                              <p className="text-[11px] text-slate-500 pt-0.5">
                                {[
                                  m.emergencyContactAddress,
                                  m.emergencyContactCommune,
                                  m.emergencyContactNationality ? `Nac.: ${m.emergencyContactNationality}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' • ')}
                              </p>
                            )}
                          </div>

                          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1 shadow-2xs">
                            <span className="text-[10px] font-bold text-[#001558] uppercase flex items-center gap-1">
                              <Shield className="w-3 h-3 text-[#FEB135]" />
                              Seguro Internacional / Póliza
                            </span>
                            <p className="font-bold text-slate-800">
                              {m.insuranceCompany || 'No informado'}
                            </p>
                            <p className="text-slate-600">
                              Póliza:{' '}
                              <span className="font-mono font-semibold text-slate-800">
                                {m.insurancePolicyNumber || 'No informada'}
                              </span>
                              {m.insuranceEmergencyPhone && (
                                <span> • Tel: {m.insuranceEmergencyPhone}</span>
                              )}
                            </p>
                          </div>
                        </div>
                      </>
                    );
                  })()}

                  <div
                    className={`rounded-xl p-3 border text-xs flex items-center gap-2 ${
                      data.medicalRecord.emergencyTreatmentConsent
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-300 text-amber-900'
                    }`}
                  >
                    {data.medicalRecord.emergencyTreatmentConsent ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="font-semibold">
                          Consentimiento de atención médica de emergencia firmado.
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span className="font-semibold">
                          Consentimiento de emergencia aún no firmado por apoderado/participante.
                        </span>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <div className="bg-[#FFFBF0] border border-[#FEB135]/40 border-l-4 border-l-[#FEB135] rounded-xl p-6 text-center space-y-3 text-[#001558]">
                  <Heart className="w-8 h-8 text-[#FEB135] mx-auto" />
                  <h4 className="text-sm font-bold text-[#001558]">Sin Ficha Médica Registrada Aún</h4>
                  <p className="text-xs text-slate-600 max-w-md mx-auto">
                    El apoderado puede ingresar al portal público con el RUT del participante y solicitar su código de verificación al correo para completarla y firmarla digitalmente.
                  </p>
                  <a
                    href={`/ficha-medica/${encodeURIComponent(data.rut)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white font-bold text-xs shadow-xs transition-colors"
                  >
                    Abrir Portal Ficha Médica
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: COMUNICACIONES & CORREOS (ÚNICA INSTANCIA) */}
          {activeTab === 'communications' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-[#001558] flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[#001558]" />
                    Historial de Correos e Hilos de Gmail Asociados
                  </h4>
                  <p className="text-xs text-slate-600">
                    Mensajes vinculados automáticamente por correo, apoderado o RUT detectado
                  </p>
                </div>
              </div>

              {!data.emailMessages || data.emailMessages.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2 shadow-xs">
                  <Mail className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-500">
                    No hay correos asociados a este participante todavía.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {data.emailMessages.map((msg: EmailMessageDTO) => (
                    <div
                      key={msg.id}
                      className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 text-left shadow-xs"
                    >
                      <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-200">
                        <div>
                          <strong className="text-[#001558] block">
                            {msg.senderName || msg.senderEmail}
                          </strong>
                          <span className="text-[11px] text-slate-500">&lt;{msg.senderEmail}&gt;</span>
                        </div>
                        <div className="text-right">
                          <span className="text-[11px] text-slate-500 block">
                            {new Date(msg.date).toLocaleDateString('es-CL', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {msg.googleMessageId && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#001558] font-mono border border-[#001558]/20">
                              ID: {msg.googleMessageId.slice(0, 16)}...
                            </span>
                          )}
                        </div>
                      </div>

                      <h5 className="text-xs font-bold text-[#001558]">{msg.subject}</h5>
                      <p className="text-[11px] text-slate-500 italic">
                        Solo referencia almacenada; el contenido se consulta en vivo desde Google Workspace.
                      </p>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[10px]">
                        <span className="text-emerald-700 font-semibold">
                          ✓ Método de match: {msg.matchMethod || 'AUTOMATICO'}
                        </span>
                        {msg.googleThreadId && (
                          <Link
                            href={`/crm?messageId=${encodeURIComponent(msg.id)}&threadId=${encodeURIComponent(msg.googleThreadId)}`}
                            onClick={onClose}
                            title={`Abrir hilo ${msg.googleThreadId} en módulo CRM`}
                            className="inline-flex items-center gap-1 font-mono font-semibold text-[#001558] bg-[#EEF2FF] hover:bg-[#E0E7FF] border border-[#001558]/20 px-2 py-0.5 rounded transition-colors underline decoration-[#001558]/40 underline-offset-2"
                          >
                            Hilo Google: {msg.googleThreadId}
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 6: INCIDENCIAS & TICKETS CRM (ÚNICA INSTANCIA) */}
          {activeTab === 'incidents' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-[#001558] flex items-center gap-2">
                    <Ticket className="w-4 h-4 text-purple-700" />
                    Casos e Incidencias Registradas para el Participante
                  </h4>
                  <p className="text-xs text-slate-600">
                    Seguimiento de problemas financieros, médicos, de visado o logística
                  </p>
                </div>
              </div>

              {!data.incidents || data.incidents.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2 shadow-xs">
                  <Ticket className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-500">
                    No hay incidencias abiertas o históricas registradas para este participante.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {data.incidents.map((inc: IncidentDTO) => (
                    <div
                      key={inc.id}
                      className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 text-left shadow-xs"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/crm?ticketId=${encodeURIComponent(inc.id)}`}
                            onClick={onClose}
                            title={`Abrir ticket ${inc.ticketNumber} en módulo CRM`}
                            className={`inline-flex items-center gap-1 font-mono font-black text-xs px-2 py-0.5 rounded transition-colors underline underline-offset-2 border ${
                              inc.status === 'RESUELTA' || inc.status === 'CERRADA'
                                ? 'text-emerald-900 bg-emerald-100 hover:bg-emerald-200 border-emerald-400 decoration-emerald-400'
                                : 'text-[#001558] bg-[#FFF8E1] hover:bg-[#FFE9B3] border-[#FEB135] decoration-[#FEB135]'
                            }`}
                          >
                            {inc.ticketNumber}
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-[#EEF2FF] text-[#001558] font-bold border border-[#001558]/20">
                            {getTicketCategoryLabel(inc.category)}
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded border ${getIncidentStatusBadge(
                            inc.status
                          )}`}
                        >
                          {inc.status}
                        </span>
                      </div>

                      <h5 className="text-xs font-bold text-[#001558]">{inc.title}</h5>
                      <p className="text-xs text-slate-700 whitespace-pre-wrap">{inc.description}</p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[10px] text-slate-500">
                        <span>
                          Asignado a:{' '}
                          <strong className="text-[#001558]">
                            {inc.assignedTo?.name || 'Equipo General'}
                          </strong>
                        </span>
                        <span>
                          Prioridad:{' '}
                          <strong className="text-red-700">{inc.priority}</strong>
                        </span>
                        <span>Creado: {new Date(inc.createdAt).toLocaleDateString('es-CL')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-200 flex justify-end bg-white">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#001558] hover:bg-[#0b2370] text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            Cerrar Ficha
          </button>
        </div>
      </div>

      <ConfirmDialog
        isOpen={paymentToDeleteId !== null}
        title="Anular abono registrado"
        description="¿Estás seguro de anular este abono? El saldo y el estado financiero del participante se actualizarán automáticamente."
        confirmLabel="Sí, anular abono"
        cancelLabel="Cancelar"
        variant="danger"
        loading={deletingPaymentId !== null}
        onCancel={() => setPaymentToDeleteId(null)}
        onConfirm={confirmDeletePayment}
      />

      {rejectingPaymentId && (
        <div
          className="fixed inset-0 z-[60] bg-[#001558]/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            ref={rejectDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Rechazar comprobante de pago"
            className="bg-white border border-slate-200 border-t-4 border-t-red-600 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4"
          >
            <h3 className="text-base font-extrabold text-[#001558]">
              Motivo del rechazo
            </h3>
            <div>
              <label
                htmlFor="detail-payment-reject-reason"
                className="block text-xs font-bold text-slate-700 mb-1"
              >
                Indica el motivo del rechazo <span className="text-red-600">*</span>
              </label>
              <textarea
                id="detail-payment-reject-reason"
                rows={3}
                value={rejectionReasonInput}
                onChange={(e) => setRejectionReasonInput(e.target.value)}
                placeholder="Ej: Comprobante duplicado o ilegible..."
                className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:border-[#001558] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={verifyingPaymentId !== null}
                onClick={() => {
                  setRejectingPaymentId(null);
                  setRejectionReasonInput('');
                }}
                className="px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={verifyingPaymentId !== null || !rejectionReasonInput.trim()}
                onClick={() =>
                  void handleVerifyPayment(
                    rejectingPaymentId,
                    'REJECT',
                    rejectionReasonInput.trim()
                  )
                }
                className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                Confirmar rechazo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
