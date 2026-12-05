'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  FolderTree,
  History,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { AppShell, useAppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/ToastProvider';
import { formatBudgetMoney } from '@/lib/budget';

interface BudgetVersionDTO {
  id: string;
  eventId: string;
  name: string;
  description: string | null;
  baseCurrency: string;
  isActive: boolean;
  activatedAt: string | null;
  createdAt: string;
  createdBy?: { id: string; name: string } | null;
  _count?: { nodes: number };
}

interface BudgetNodeTreeDTO {
  id: string;
  versionId: string;
  parentId: string | null;
  level: number;
  kind: 'INCOME' | 'EXPENSE' | string;
  code: string | null;
  name: string;
  description: string | null;
  sortOrder: number;
  plannedAmount: number;
  linksParticipantPayments: boolean;
  executedAmount: number;
  committedAmount: number;
  projectedAmount: number;
  variance: number;
  executionPct: number;
  children: BudgetNodeTreeDTO[];
}

interface BudgetTransactionDTO {
  id: string;
  type: 'INCOME' | 'EXPENSE' | string;
  status: string;
  date: string;
  description: string;
  counterparty: string | null;
  documentType: string | null;
  documentNumber: string | null;
  currency: string;
  originalAmount: number;
  exchangeRate: number;
  baseAmount: number;
  receiptUrl: string | null;
  receiptName: string | null;
  notes: string | null;
  nodeId: string | null;
  node?: { id: string; code: string | null; name: string; kind: string } | null;
  createdBy?: { id: string; name: string } | null;
}

interface CashAdvanceItemDTO {
  id: string;
  nodeId: string | null;
  node?: { id: string; code: string | null; name: string } | null;
  date: string;
  description: string;
  merchant: string | null;
  documentType: string;
  documentNumber: string | null;
  currency: string;
  originalAmount: number;
  exchangeRate: number;
  baseAmount: number;
  receiptUrl: string | null;
  receiptName: string | null;
  status: string;
}

interface CashAdvanceDTO {
  id: string;
  code: string;
  title: string;
  recipientName: string;
  recipientEmail: string | null;
  status: string;
  currency: string;
  requestedAmount: number;
  exchangeRate: number;
  baseAmount: number;
  deliveredAt: string | null;
  dueDate: string | null;
  settledAt: string | null;
  returnedAmount: number;
  reimbursedAmount: number;
  deliveryReceiptUrl: string | null;
  notes: string | null;
  renderedOriginal: number;
  renderedBase: number;
  approvedBase: number;
  balanceBase: number;
  items: CashAdvanceItemDTO[];
}

interface RefundRequestLogDTO {
  id: string;
  refundRequestId: string;
  action: string;
  fromStatus: string | null;
  toStatus: string;
  amount: number | null;
  currency: string | null;
  reason: string | null;
  actorId: string | null;
  actorName: string;
  createdAt: string;
}

interface RefundRequestDTO {
  id: string;
  eventId: string;
  participantId: string | null;
  code: string;
  submittedAt: string;
  requesterEmail: string | null;
  participantName: string;
  participantRut: string | null;
  scoutGroup: string | null;
  refundOption: string | null;
  currency: string;
  requestedAmount: number;
  approvedAmount: number;
  exchangeRate: number;
  baseAmount: number;
  accountHolder: string | null;
  accountRut: string | null;
  bankName: string | null;
  accountType: string | null;
  accountNumber: string | null;
  noticeEmail: string | null;
  status: string;
  reviewedById: string | null;
  reviewedBy?: { id: string; name: string; email: string } | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  paidAt: string | null;
  paymentReference: string | null;
  notes: string | null;
  source: string;
  participant?: {
    id: string;
    rut: string;
    firstName: string;
    lastName: string;
    email: string | null;
    status: string;
    totalPaidSheet: number | null;
    targetFeeUSD: number | null;
  } | null;
  logs: RefundRequestLogDTO[];
}

interface BudgetOverviewResponse {
  event: { id: string; code: string; name: string; currency: string };
  permissions: {
    canView: boolean;
    canManageFinance: boolean;
    isEventAdmin: boolean;
    isSuperAdmin: boolean;
  };
  versions: BudgetVersionDTO[];
  selectedVersion: BudgetVersionDTO | null;
  tree: BudgetNodeTreeDTO[];
  participantPaymentsSummary: {
    verifiedTotal: number;
    verifiedCount: number;
    pendingTotal: number;
    pendingCount: number;
    currency: string;
  };
  kpis: {
    totalPlannedIncome: number;
    totalExecutedIncome: number;
    totalCommittedIncome: number;
    totalPendingParticipantIncome: number;
    totalPlannedExpense: number;
    totalExecutedExpense: number;
    totalCommittedExpense: number;
    netPlanned: number;
    netExecuted: number;
    activeAdvancesCount: number;
    activeAdvancesDeliveredBase: number;
  };
}

type BudgetTab = 'tree' | 'transactions' | 'advances' | 'refunds';

const STATUS_BADGE: Record<string, string> = {
  BORRADOR: 'bg-slate-100 text-slate-700 border-slate-200',
  SOLICITADO: 'bg-amber-50 text-amber-800 border-amber-200',
  APROBADO: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  ENTREGADO: 'bg-blue-50 text-blue-800 border-blue-200',
  RENDIDO: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  CERRADO: 'bg-[#001558] text-white border-[#001558]',
  RECHAZADO: 'bg-rose-50 text-rose-700 border-rose-200',
  PENDIENTE: 'bg-amber-50 text-amber-800 border-amber-200',
  PENDING_REVIEW: 'bg-amber-50 text-amber-800 border-amber-200',
  APPROVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  PAID: 'bg-[#001558] text-white border-[#001558]',
};

const REFUND_STATUS_LABEL: Record<string, string> = {
  PENDING_REVIEW: 'Pendiente de Revisión',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada',
  PAID: 'Pagada',
};

const REFUND_LOG_ACTION_LABEL: Record<string, string> = {
  CREATED: 'Creada',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada',
  MARKED_PAID: 'Pagada',
  REOPENED: 'Reabierta',
  UPDATED: 'Actualizada',
};

function flattenLevel3Nodes(tree: BudgetNodeTreeDTO[]): BudgetNodeTreeDTO[] {
  const result: BudgetNodeTreeDTO[] = [];
  for (const l1 of tree) {
    for (const l2 of l1.children) {
      for (const l3 of l2.children) {
        result.push(l3);
      }
    }
  }
  return result;
}

function PresupuestoContent() {
  const { activeEvent } = useAppShell();
  const activeEventId = activeEvent?.id || null;
  const { toast } = useToast();
  const showToast = useCallback(
    (type: 'success' | 'error', msg: string) =>
      type === 'success' ? toast.success(msg) : toast.error(msg),
    [toast]
  );

  const [tab, setTab] = useState<BudgetTab>('tree');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [overview, setOverview] = useState<BudgetOverviewResponse | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState<string>('');
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());

  const [transactions, setTransactions] = useState<BudgetTransactionDTO[]>([]);
  const [txFilterType, setTxFilterType] = useState<'ALL' | 'INCOME' | 'EXPENSE'>('ALL');
  const [txFilterStatus, setTxFilterStatus] = useState<string>('ALL');
  const [txSearch, setTxSearch] = useState('');

  const [advances, setAdvances] = useState<CashAdvanceDTO[]>([]);
  const [selectedAdvanceId, setSelectedAdvanceId] = useState<string | null>(null);

  // Devoluciones state
  const [refunds, setRefunds] = useState<RefundRequestDTO[]>([]);
  const [selectedRefundId, setSelectedRefundId] = useState<string | null>(null);
  const [refundFilterStatus, setRefundFilterStatus] = useState<string>('ALL');
  const [refundSearch, setRefundSearch] = useState('');
  const [refundApproveAmount, setRefundApproveAmount] = useState('');
  const [refundRejectOpen, setRefundRejectOpen] = useState(false);
  const [refundRejectReason, setRefundRejectReason] = useState('');
  const [refundPayRef, setRefundPayRef] = useState('');
  const [refundActionLoading, setRefundActionLoading] = useState(false);
  const [refundEditAmount, setRefundEditAmount] = useState('');
  const [refundEditCurrency, setRefundEditCurrency] = useState<'CLP' | 'USD'>('CLP');
  const [refundEditNotes, setRefundEditNotes] = useState('');
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [newRefundName, setNewRefundName] = useState('');
  const [newRefundRut, setNewRefundRut] = useState('');
  const [newRefundEmail, setNewRefundEmail] = useState('');
  const [newRefundOption, setNewRefundOption] = useState(
    'Transferencia en pesos a cuenta que indique'
  );
  const [newRefundCurrency, setNewRefundCurrency] = useState<'CLP' | 'USD'>('CLP');
  const [newRefundAmount, setNewRefundAmount] = useState('0');
  const [newRefundHolder, setNewRefundHolder] = useState('');
  const [newRefundAccountRut, setNewRefundAccountRut] = useState('');
  const [newRefundBank, setNewRefundBank] = useState('');
  const [newRefundAccountType, setNewRefundAccountType] = useState('Cuenta Corriente');
  const [newRefundAccountNumber, setNewRefundAccountNumber] = useState('');
  const [newRefundNotes, setNewRefundNotes] = useState('');
  const [savingNewRefund, setSavingNewRefund] = useState(false);

  // Modals
  const [showVersionModal, setShowVersionModal] = useState(false);
  const [verName, setVerName] = useState('');
  const [verDesc, setVerDesc] = useState('');
  const [verCurrency, setVerCurrency] = useState<'USD' | 'CLP'>('USD');
  const [verCloneId, setVerCloneId] = useState<string>('');
  const [verUseTemplate, setVerUseTemplate] = useState(true);
  const [savingVersion, setSavingVersion] = useState(false);

  const [nodeModal, setNodeModal] = useState<{
    mode: 'create' | 'edit';
    parentId: string | null;
    level: number;
    kind: string;
    node?: BudgetNodeTreeDTO;
  } | null>(null);
  const [nodeCode, setNodeCode] = useState('');
  const [nodeName, setNodeName] = useState('');
  const [nodeDescription, setNodeDescription] = useState('');
  const [nodePlanned, setNodePlanned] = useState('0');
  const [nodeLinkPayments, setNodeLinkPayments] = useState(false);
  const [savingNode, setSavingNode] = useState(false);

  const [showTxModal, setShowTxModal] = useState(false);
  const [txType, setTxType] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [txNodeId, setTxNodeId] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txDesc, setTxDesc] = useState('');
  const [txCounterparty, setTxCounterparty] = useState('');
  const [txDocType, setTxDocType] = useState('BOLETA');
  const [txDocNum, setTxDocNum] = useState('');
  const [txCurrency, setTxCurrency] = useState<'USD' | 'CLP'>('CLP');
  const [txAmount, setTxAmount] = useState('');
  const [txRate, setTxRate] = useState('950');
  const [txStatus, setTxStatus] = useState('APROBADO');
  const [txFile, setTxFile] = useState<File | null>(null);
  const [savingTx, setSavingTx] = useState(false);

  const [showAdvanceModal, setShowAdvanceModal] = useState(false);
  const [advTitle, setAdvTitle] = useState('');
  const [advRecipient, setAdvRecipient] = useState('');
  const [advEmail, setAdvEmail] = useState('');
  const [advCurrency, setAdvCurrency] = useState<'USD' | 'CLP'>('CLP');
  const [advAmount, setAdvAmount] = useState('');
  const [advRate, setAdvRate] = useState('950');
  const [advDueDate, setAdvDueDate] = useState('');
  const [advStatus, setAdvStatus] = useState('SOLICITADO');
  const [savingAdv, setSavingAdv] = useState(false);

  // Add item to advance
  const [itemNodeId, setItemNodeId] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemMerchant, setItemMerchant] = useState('');
  const [itemDocType, setItemDocType] = useState('BOLETA');
  const [itemDocNum, setItemDocNum] = useState('');
  const [itemAmount, setItemAmount] = useState('');
  const [itemFile, setItemFile] = useState<File | null>(null);
  const [savingItem, setSavingItem] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const fetchBudgetData = useCallback(
    async (eventId: string, versionId?: string) => {
      const qs = new URLSearchParams({ eventId });
      if (versionId) qs.set('versionId', versionId);
      const [ovRes, txRes, advRes, refRes] = await Promise.all([
        fetch(`/api/budget?${qs.toString()}`),
        fetch(`/api/budget/transactions?eventId=${encodeURIComponent(eventId)}`),
        fetch(`/api/budget/advances?eventId=${encodeURIComponent(eventId)}`),
        fetch(`/api/budget/refunds?eventId=${encodeURIComponent(eventId)}`),
      ]);
      if (!ovRes.ok) {
        const errData = (await ovRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'No se pudo cargar el presupuesto');
      }
      const data = (await ovRes.json()) as BudgetOverviewResponse;
      const td = txRes.ok
        ? ((await txRes.json()) as { transactions?: BudgetTransactionDTO[] })
        : { transactions: [] };
      const ad = advRes.ok
        ? ((await advRes.json()) as { advances?: CashAdvanceDTO[] })
        : { advances: [] };
      const rd = refRes.ok
        ? ((await refRes.json()) as { refunds?: RefundRequestDTO[] })
        : { refunds: [] };
      return {
        data,
        transactions: td.transactions || [],
        advances: ad.advances || [],
        refunds: rd.refunds || [],
      };
    },
    []
  );

  const loadBudget = useCallback(
    async (versionOverride?: string) => {
      if (!activeEventId) return;
      setLoading(true);
      setLoadError(null);
      try {
        const vId = versionOverride ?? selectedVersionId;
        const result = await fetchBudgetData(activeEventId, vId);
        setOverview(result.data);
        setTransactions(result.transactions);
        setAdvances(result.advances);
        setRefunds(result.refunds);
        if (result.data.selectedVersion && !vId) {
          setSelectedVersionId(result.data.selectedVersion.id);
        }
        setExpandedNodes((prev) => {
          if (prev.size > 0) return prev;
          const next = new Set<string>();
          for (const l1 of result.data.tree) {
            next.add(l1.id);
            for (const l2 of l1.children) next.add(l2.id);
          }
          return next;
        });
      } catch (err: unknown) {
        console.error('Error loading budget:', err);
        const msg = err instanceof Error ? err.message : 'Error al cargar el presupuesto';
        setLoadError(msg);
        showToast('error', msg);
      } finally {
        setLoading(false);
      }
    },
    [activeEventId, selectedVersionId, fetchBudgetData, showToast]
  );

  useEffect(() => {
    if (!activeEventId) return;
    let cancelled = false;
    (async () => {
      try {
        const result = await fetchBudgetData(activeEventId);
        if (cancelled) return;
        setLoadError(null);
        setOverview(result.data);
        setTransactions(result.transactions);
        setAdvances(result.advances);
        setRefunds(result.refunds);
        setSelectedVersionId(result.data.selectedVersion?.id || '');
        const next = new Set<string>();
        for (const l1 of result.data.tree) {
          next.add(l1.id);
          for (const l2 of l1.children) next.add(l2.id);
        }
        setExpandedNodes(next);
      } catch (err: unknown) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Error al cargar el presupuesto';
        setLoadError(msg);
        showToast('error', msg);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeEventId, fetchBudgetData, showToast]);

  const baseCurrency =
    overview?.selectedVersion?.baseCurrency || overview?.event.currency || 'USD';
  const perms = overview?.permissions;
  const level3Nodes = useMemo(
    () => (overview ? flattenLevel3Nodes(overview.tree) : []),
    [overview]
  );

  const filteredTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (txFilterType !== 'ALL' && t.type !== txFilterType) return false;
      if (txFilterStatus !== 'ALL' && t.status !== txFilterStatus) return false;
      if (txSearch.trim()) {
        const q = txSearch.toLowerCase();
        const hay = `${t.description} ${t.counterparty || ''} ${t.documentNumber || ''} ${t.node?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, txFilterType, txFilterStatus, txSearch]);

  const selectedAdvance = useMemo(
    () => advances.find((a) => a.id === selectedAdvanceId) || null,
    [advances, selectedAdvanceId]
  );

  const selectedRefund = useMemo(
    () => refunds.find((r) => r.id === selectedRefundId) || null,
    [refunds, selectedRefundId]
  );

  const filteredRefunds = useMemo(() => {
    return refunds.filter((r) => {
      if (refundFilterStatus !== 'ALL' && r.status !== refundFilterStatus) return false;
      if (refundSearch.trim()) {
        const q = refundSearch.toLowerCase();
        const hay = `${r.code} ${r.participantName} ${r.participantRut || ''} ${r.requesterEmail || ''} ${r.bankName || ''} ${r.accountHolder || ''} ${r.scoutGroup || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [refunds, refundFilterStatus, refundSearch]);

  const toggleExpand = (id: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreateVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !verName.trim()) return;
    setSavingVersion(true);
    try {
      const res = await fetch('/api/budget', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: activeEventId,
          name: verName.trim(),
          description: verDesc.trim() || null,
          baseCurrency: verCurrency,
          cloneFromVersionId: verCloneId || null,
          useStarterTemplate: verCloneId ? false : verUseTemplate,
        }),
      });
      const data = (await res.json()) as {
        version?: BudgetVersionDTO;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Error al crear versión');
      showToast('success', 'Versión de presupuesto creada');
      setShowVersionModal(false);
      setVerName('');
      setVerDesc('');
      if (data.version?.id) {
        setSelectedVersionId(data.version.id);
        await loadBudget(data.version.id);
      }
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingVersion(false);
    }
  };

  const handleActivateVersion = async (versionId: string) => {
    try {
      const res = await fetch(`/api/budget/versions/${versionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activate: true }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Error al activar versión');
      showToast('success', 'Presupuesto definido como vigente');
      await loadBudget(versionId);
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    }
  };


  const handleSaveNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nodeModal || !overview?.selectedVersion || !nodeName.trim()) return;
    setSavingNode(true);
    try {
      const isEdit = nodeModal.mode === 'edit' && nodeModal.node;
      const url = isEdit
        ? `/api/budget/nodes/${nodeModal.node!.id}`
        : '/api/budget/nodes';
      const method = isEdit ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          versionId: overview.selectedVersion.id,
          parentId: nodeModal.parentId,
          kind: nodeModal.kind,
          code: nodeCode.trim() || null,
          name: nodeName.trim(),
          description: nodeDescription.trim() || null,
          plannedAmount: Number(nodePlanned) || 0,
          linksParticipantPayments: nodeLinkPayments,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Error al guardar partida');
      showToast('success', isEdit ? 'Partida actualizada' : 'Partida creada');
      setNodeModal(null);
      await loadBudget();
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingNode(false);
    }
  };

  const handleCreateTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !txDesc.trim() || !txAmount) return;
    setSavingTx(true);
    try {
      const form = new FormData();
      form.append('eventId', activeEventId);
      if (overview?.selectedVersion?.id) {
        form.append('versionId', overview.selectedVersion.id);
      }
      form.append('type', txType);
      if (txNodeId) form.append('nodeId', txNodeId);
      form.append('date', txDate);
      form.append('description', txDesc.trim());
      if (txCounterparty.trim()) form.append('counterparty', txCounterparty.trim());
      form.append('documentType', txDocType);
      if (txDocNum.trim()) form.append('documentNumber', txDocNum.trim());
      form.append('currency', txCurrency);
      form.append('originalAmount', txAmount);
      form.append('exchangeRate', txCurrency === baseCurrency ? '1' : txRate);
      form.append('status', txStatus);
      if (txFile) form.append('receipt', txFile);

      const res = await fetch('/api/budget/transactions', {
        method: 'POST',
        body: form,
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Error al registrar movimiento');
      showToast('success', 'Movimiento registrado');
      setShowTxModal(false);
      setTxDesc('');
      setTxCounterparty('');
      setTxDocNum('');
      setTxAmount('');
      setTxFile(null);
      await loadBudget();
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingTx(false);
    }
  };

  const handleUpdateTxStatus = async (txId: string, nextStatus: string) => {
    try {
      const res = await fetch(`/api/budget/transactions/${txId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        throw new Error(d.error || 'Error al actualizar estado');
      }
      showToast('success', `Estado actualizado a ${nextStatus}`);
      await loadBudget();
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    }
  };


  const handleCreateAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !advTitle.trim() || !advRecipient.trim() || !advAmount) return;
    setSavingAdv(true);
    try {
      const res = await fetch('/api/budget/advances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: activeEventId,
          title: advTitle.trim(),
          recipientName: advRecipient.trim(),
          recipientEmail: advEmail.trim() || null,
          currency: advCurrency,
          requestedAmount: Number(advAmount),
          exchangeRate: advCurrency === baseCurrency ? 1 : Number(advRate) || 950,
          dueDate: advDueDate || null,
          status: advStatus,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Error al crear fondo');
      showToast('success', 'Fondo por rendir creado');
      setShowAdvanceModal(false);
      setAdvTitle('');
      setAdvRecipient('');
      setAdvEmail('');
      setAdvAmount('');
      await loadBudget();
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingAdv(false);
    }
  };

  const handleAdvanceStatus = async (advId: string, nextStatus: string) => {
    try {
      const res = await fetch(`/api/budget/advances/${advId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        throw new Error(d.error || 'Error');
      }
      showToast('success', `Fondo actualizado a ${nextStatus}`);
      await loadBudget();
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    }
  };


  const handleAddAdvanceItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAdvance || !itemDesc.trim() || !itemAmount) return;
    setSavingItem(true);
    try {
      const form = new FormData();
      form.append('action', 'addItem');
      if (itemNodeId) form.append('nodeId', itemNodeId);
      form.append('description', itemDesc.trim());
      if (itemMerchant.trim()) form.append('merchant', itemMerchant.trim());
      form.append('documentType', itemDocType);
      if (itemDocNum.trim()) form.append('documentNumber', itemDocNum.trim());
      form.append('currency', selectedAdvance.currency);
      form.append('originalAmount', itemAmount);
      form.append('exchangeRate', String(selectedAdvance.exchangeRate || 1));
      if (itemFile) form.append('receipt', itemFile);

      const res = await fetch(`/api/budget/advances/${selectedAdvance.id}`, {
        method: 'PATCH',
        body: form,
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Error al agregar boleta');
      showToast('success', 'Comprobante agregado a la rendición');
      setItemDesc('');
      setItemMerchant('');
      setItemDocNum('');
      setItemAmount('');
      setItemFile(null);
      await loadBudget();
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingItem(false);
    }
  };

  const handleItemStatus = async (
    advId: string,
    itemId: string,
    itemStatus: 'APROBADO' | 'RECHAZADO'
  ) => {
    try {
      const res = await fetch(`/api/budget/advances/${advId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'updateItemStatus', itemId, itemStatus }),
      });
      if (!res.ok) throw new Error('Error al actualizar ítem');
      await loadBudget();
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleSelectRefund = (refund: RefundRequestDTO) => {
    setSelectedRefundId(refund.id);
    setRefundRejectOpen(false);
    setRefundRejectReason('');
    setRefundPayRef(refund.paymentReference || '');
    const defaultAppr =
      refund.approvedAmount > 0
        ? refund.approvedAmount
        : refund.requestedAmount > 0
          ? refund.requestedAmount
          : refund.participant?.totalPaidSheet || 0;
    setRefundApproveAmount(String(defaultAppr));
    setRefundEditAmount(String(refund.requestedAmount || 0));
    setRefundEditCurrency(refund.currency === 'USD' ? 'USD' : 'CLP');
    setRefundEditNotes(refund.notes || '');
  };

  const handleRefundAction = async (
    refundId: string,
    action: 'APPROVE' | 'REJECT' | 'MARK_PAID' | 'REOPEN' | 'UPDATE',
    extra?: Record<string, unknown>
  ) => {
    setRefundActionLoading(true);
    try {
      const res = await fetch(`/api/budget/refunds/${refundId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = (await res.json()) as { refund?: RefundRequestDTO; error?: string };
      if (!res.ok || !data.refund) {
        throw new Error(data.error || 'Error al actualizar la solicitud');
      }
      setRefunds((prev) =>
        prev.map((item) => (item.id === refundId ? data.refund! : item))
      );
      setRefundRejectOpen(false);
      setRefundRejectReason('');
      const msgMap: Record<string, string> = {
        APPROVE: 'Solicitud de devolución aprobada.',
        REJECT: 'Solicitud de devolución rechazada.',
        MARK_PAID: 'Devolución marcada como pagada.',
        REOPEN: 'Solicitud reabierta para revisión.',
        UPDATE: 'Solicitud actualizada.',
      };
      showToast('success', msgMap[action] || 'Actualizado');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error al procesar');
    } finally {
      setRefundActionLoading(false);
    }
  };

  const handleCreateRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEventId || !newRefundName.trim()) return;
    setSavingNewRefund(true);
    try {
      const res = await fetch('/api/budget/refunds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: activeEventId,
          participantName: newRefundName.trim(),
          participantRut: newRefundRut.trim() || null,
          requesterEmail: newRefundEmail.trim() || null,
          refundOption: newRefundOption,
          currency: newRefundCurrency,
          requestedAmount: Number(newRefundAmount) || 0,
          accountHolder: newRefundHolder.trim() || null,
          accountRut: newRefundAccountRut.trim() || null,
          bankName: newRefundBank.trim() || null,
          accountType: newRefundAccountType.trim() || null,
          accountNumber: newRefundAccountNumber.trim() || null,
          notes: newRefundNotes.trim() || null,
        }),
      });
      const data = (await res.json()) as { refund?: RefundRequestDTO; error?: string };
      if (!res.ok || !data.refund) {
        throw new Error(data.error || 'No se pudo crear la solicitud');
      }
      setRefunds((prev) => [data.refund!, ...prev]);
      handleSelectRefund(data.refund);
      setShowRefundModal(false);
      setNewRefundName('');
      setNewRefundRut('');
      setNewRefundEmail('');
      setNewRefundAmount('0');
      setNewRefundHolder('');
      setNewRefundAccountRut('');
      setNewRefundBank('');
      setNewRefundAccountNumber('');
      setNewRefundNotes('');
      showToast('success', 'Solicitud de devolución creada.');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingNewRefund(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-[#001558]" />
        <span className="text-sm font-semibold">Cargando módulo de presupuesto...</span>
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
            onClick={() => void loadBudget()}
            className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      )}
      {/* Header & Version Selector */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-black text-[#001558]">
              Presupuesto y Ejecución
            </h1>
            {overview?.selectedVersion?.isActive && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                <ShieldCheck className="w-3.5 h-3.5" />
                VIGENTE
              </span>
            )}
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
              Moneda base: {baseCurrency}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Estructura de 3 niveles, versiones nombradas, pagos de participantes, gastos,
            ingresos y fondos por rendir.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {overview && overview.versions.length > 0 && (
            <select
              value={overview.selectedVersion?.id || ''}
              onChange={(e) => {
                setSelectedVersionId(e.target.value);
                loadBudget(e.target.value);
              }}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-bold text-[#001558]"
            >
              {overview.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.isActive ? '★ ' : ''}
                  {v.name} ({v.baseCurrency}){v.isActive ? ' — VIGENTE' : ''}
                </option>
              ))}
            </select>
          )}

          {overview?.selectedVersion &&
            !overview.selectedVersion.isActive &&
            perms?.isEventAdmin && (
              <button
                onClick={() =>
                  setConfirmAction({
                    title: 'Definir presupuesto vigente',
                    message: `¿Confirmas que "${overview.selectedVersion!.name}" pasará a ser el único presupuesto vigente del evento?`,
                    onConfirm: () => handleActivateVersion(overview.selectedVersion!.id),
                  })
                }
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Definir Vigente
              </button>
            )}

          {perms?.canManageFinance && (
            <button
              onClick={() => {
                setVerCurrency(
                  (overview?.event.currency === 'CLP' ? 'CLP' : 'USD') as 'USD' | 'CLP'
                );
                setVerCloneId(overview?.selectedVersion?.id || '');
                setShowVersionModal(true);
              }}
              className="px-3.5 py-2 rounded-xl bg-[#001558] hover:bg-[#002080] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nueva Versión
            </button>
          )}

          <Link
            href="/finanzas"
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-[#EEF2FF] text-xs font-bold text-[#001558] flex items-center gap-1.5"
          >
            <Wallet className="w-3.5 h-3.5" />
            Tesorería
          </Link>

          <button
            type="button"
            onClick={() => void loadBudget()}
            aria-label="Actualizar presupuesto"
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
            title="Actualizar"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPIs */}
      {overview && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>INGRESOS EJECUTADOS</span>
              <ArrowUpCircle className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-xl font-black text-[#001558] mt-1">
              {formatBudgetMoney(overview.kpis.totalExecutedIncome, baseCurrency)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Presupuesto: {formatBudgetMoney(overview.kpis.totalPlannedIncome, baseCurrency)}
            </p>
            {overview.participantPaymentsSummary.pendingTotal > 0 && (
              <p className="text-[11px] text-amber-700 font-semibold mt-0.5">
                + {formatBudgetMoney(overview.participantPaymentsSummary.pendingTotal, overview.participantPaymentsSummary.currency)} en pagos por verificar ({overview.participantPaymentsSummary.pendingCount})
              </p>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>EGRESOS EJECUTADOS</span>
              <ArrowDownCircle className="w-4 h-4 text-rose-600" />
            </div>
            <p className="text-xl font-black text-[#001558] mt-1">
              {formatBudgetMoney(overview.kpis.totalExecutedExpense, baseCurrency)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Presupuesto: {formatBudgetMoney(overview.kpis.totalPlannedExpense, baseCurrency)}
            </p>
            {overview.kpis.totalCommittedExpense > 0 && (
              <p className="text-[11px] text-amber-700 font-semibold mt-0.5">
                Comprometido / en trámite:{' '}
                {formatBudgetMoney(overview.kpis.totalCommittedExpense, baseCurrency)}
              </p>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>RESULTADO NETO</span>
              <Wallet className="w-4 h-4 text-[#001558]" />
            </div>
            <p
              className={`text-xl font-black mt-1 ${
                overview.kpis.netExecuted >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatBudgetMoney(overview.kpis.netExecuted, baseCurrency)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Proyectado en versión:{' '}
              {formatBudgetMoney(overview.kpis.netPlanned, baseCurrency)}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500">
              <span>FONDOS POR RENDIR</span>
              <Banknote className="w-4 h-4 text-blue-600" />
            </div>
            <p className="text-xl font-black text-[#001558] mt-1">
              {formatBudgetMoney(overview.kpis.activeAdvancesDeliveredBase, baseCurrency)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {overview.kpis.activeAdvancesCount} fondo(s) entregado(s) pendiente(s) de
              rendición
            </p>
          </div>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setTab('tree')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer transition-colors ${
            tab === 'tree'
              ? 'bg-[#001558] text-white'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <FolderTree className="w-4 h-4" />
          Presupuesto (3 Niveles)
        </button>
        <button
          onClick={() => setTab('transactions')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer transition-colors ${
            tab === 'transactions'
              ? 'bg-[#001558] text-white'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Receipt className="w-4 h-4" />
          Gastos e Ingresos ({transactions.length})
        </button>
        <button
          onClick={() => setTab('advances')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer transition-colors ${
            tab === 'advances'
              ? 'bg-[#001558] text-white'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Banknote className="w-4 h-4" />
          Fondos por Rendir & Rendiciones ({advances.length})
        </button>
        <button
          onClick={() => setTab('refunds')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer transition-colors ${
            tab === 'refunds'
              ? 'bg-[#001558] text-white'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <RotateCcw className="w-4 h-4" />
          Devoluciones ({refunds.length})
        </button>
      </div>

      {/* TAB 1: 3-LEVEL TREE */}
      {tab === 'tree' && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          {!overview?.selectedVersion ? (
            <div className="p-10 text-center space-y-3">
              <Sparkles className="w-8 h-8 text-[#FEB135] mx-auto" />
              <h2 className="text-base font-black text-[#001558]">
                Aún no hay versiones de presupuesto para este evento
              </h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Crea la primera versión con la plantilla de 3 niveles (Ingresos y Egresos)
                vinculando automáticamente los pagos verificados de participantes.
              </p>
              {perms?.canManageFinance && (
                <button
                  onClick={() => setShowVersionModal(true)}
                  className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
                >
                  Crear Primera Versión
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                <div className="text-xs text-slate-600">
                  <strong>{overview.selectedVersion.name}</strong> —{' '}
                  {overview.selectedVersion.description || 'Estructura de 3 niveles'}
                </div>
                {perms?.canManageFinance && (
                  <button
                    onClick={() => {
                      setNodeCode('');
                      setNodeName('');
                      setNodeDescription('');
                      setNodePlanned('0');
                      setNodeLinkPayments(false);
                      setNodeModal({
                        mode: 'create',
                        parentId: null,
                        level: 1,
                        kind: 'EXPENSE',
                      });
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#001558] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Agregar Nivel 1
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-100/80 text-slate-600 text-[11px] uppercase tracking-wider border-b border-slate-200">
                      <th className="py-2.5 px-4">Partida (Nivel 1 / 2 / 3)</th>
                      <th className="py-2.5 px-3 text-right">Presupuestado</th>
                      <th className="py-2.5 px-3 text-right">Ejecutado</th>
                      <th className="py-2.5 px-3 text-right">Comprometido</th>
                      <th className="py-2.5 px-3 text-right">Saldo</th>
                      <th className="py-2.5 px-3 text-right">% Ejec.</th>
                      {perms?.canManageFinance && (
                        <th className="py-2.5 px-3 text-right">Acciones</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {overview.tree.map((l1) => (
                      <React.Fragment key={l1.id}>
                        <tr className="bg-[#001558]/[0.04] font-bold text-[#001558]">
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => toggleExpand(l1.id)}
                                className="p-0.5 rounded hover:bg-slate-200 cursor-pointer"
                              >
                                {expandedNodes.has(l1.id) ? (
                                  <ChevronDown className="w-4 h-4" />
                                ) : (
                                  <ChevronRight className="w-4 h-4" />
                                )}
                              </button>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                                  l1.kind === 'INCOME'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                N1
                              </span>
                              <span>
                                {l1.code ? `${l1.code} ` : ''}
                                {l1.name}
                              </span>
                            </div>
                            {l1.description && (
                              <p className="text-[11px] font-normal text-slate-600 ml-7 mt-0.5">
                                {l1.description}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {formatBudgetMoney(l1.plannedAmount, baseCurrency)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {formatBudgetMoney(l1.executedAmount, baseCurrency)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">
                            {formatBudgetMoney(l1.committedAmount, baseCurrency)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {formatBudgetMoney(l1.variance, baseCurrency)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {l1.executionPct}%
                          </td>
                          {perms?.canManageFinance && (
                            <td className="py-2.5 px-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  onClick={() => {
                                    setNodeCode('');
                                    setNodeName('');
                                    setNodeDescription('');
                                    setNodePlanned('0');
                                    setNodeLinkPayments(false);
                                    setNodeModal({
                                      mode: 'create',
                                      parentId: l1.id,
                                      level: 2,
                                      kind: l1.kind,
                                    });
                                  }}
                                  className="px-2 py-1 rounded bg-white border border-slate-200 text-[11px] font-bold hover:bg-slate-50 cursor-pointer"
                                  title="Agregar Nivel 2"
                                >
                                  + N2
                                </button>
                                <button
                                  onClick={() => {
                                    setNodeCode(l1.code || '');
                                    setNodeName(l1.name);
                                    setNodeDescription(l1.description || '');
                                    setNodeModal({
                                      mode: 'edit',
                                      parentId: null,
                                      level: 1,
                                      kind: l1.kind,
                                      node: l1,
                                    });
                                  }}
                                  className="p-1 text-slate-500 hover:text-[#001558] cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>

                        {expandedNodes.has(l1.id) &&
                          l1.children.map((l2) => (
                            <React.Fragment key={l2.id}>
                              <tr className="bg-slate-50/70 font-semibold text-slate-800">
                                <td className="py-2 px-4 pl-9">
                                  <div className="flex items-center gap-2">
                                    <button
                                      onClick={() => toggleExpand(l2.id)}
                                      className="p-0.5 rounded hover:bg-slate-200 cursor-pointer"
                                    >
                                      {expandedNodes.has(l2.id) ? (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      ) : (
                                        <ChevronRight className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-700">
                                      N2
                                    </span>
                                    <span>
                                      {l2.code ? `${l2.code} ` : ''}
                                      {l2.name}
                                    </span>
                                  </div>
                                  {l2.description && (
                                    <p className="text-[11px] font-normal text-slate-500 ml-6 mt-0.5">
                                      {l2.description}
                                    </p>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums">
                                  {formatBudgetMoney(l2.plannedAmount, baseCurrency)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums">
                                  {formatBudgetMoney(l2.executedAmount, baseCurrency)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums text-amber-700">
                                  {formatBudgetMoney(l2.committedAmount, baseCurrency)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums">
                                  {formatBudgetMoney(l2.variance, baseCurrency)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums">
                                  {l2.executionPct}%
                                </td>
                                {perms?.canManageFinance && (
                                  <td className="py-2 px-3 text-right">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        onClick={() => {
                                          setNodeCode('');
                                          setNodeName('');
                                          setNodeDescription('');
                                          setNodePlanned('0');
                                          setNodeLinkPayments(false);
                                          setNodeModal({
                                            mode: 'create',
                                            parentId: l2.id,
                                            level: 3,
                                            kind: l2.kind,
                                          });
                                        }}
                                        className="px-2 py-1 rounded bg-white border border-slate-200 text-[11px] font-bold hover:bg-slate-50 cursor-pointer"
                                      >
                                        + N3
                                      </button>
                                      <button
                                        onClick={() => {
                                          setNodeCode(l2.code || '');
                                          setNodeName(l2.name);
                                          setNodeDescription(l2.description || '');
                                          setNodeModal({
                                            mode: 'edit',
                                            parentId: l2.parentId,
                                            level: 2,
                                            kind: l2.kind,
                                            node: l2,
                                          });
                                        }}
                                        className="p-1 text-slate-500 hover:text-[#001558] cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        onClick={() =>
                                          setConfirmAction({
                                            title: 'Eliminar categoría',
                                            message: `¿Eliminar "${l2.name}" y sus ítems?`,
                                            onConfirm: async () => {
                                              await fetch(`/api/budget/nodes/${l2.id}`, {
                                                method: 'DELETE',
                                              });
                                              await loadBudget();
                                            },
                                          })
                                        }
                                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>

                              {expandedNodes.has(l2.id) &&
                                l2.children.map((l3) => (
                                  <tr key={l3.id} className="hover:bg-slate-50/90">
                                    <td className="py-2 px-4 pl-16">
                                      <div className="flex flex-col">
                                        <div className="flex items-center gap-2">
                                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#EEF2FF] text-[#001558]">
                                            N3
                                          </span>
                                          <span className="font-medium text-slate-800">
                                            {l3.code ? `${l3.code} ` : ''}
                                            {l3.name}
                                          </span>
                                          {l3.description && (
                                          <span className="text-[11px] text-slate-500 ml-8 mt-0.5">
                                            {l3.description}
                                          </span>
                                        )}
                                        {l3.linksParticipantPayments && (
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                              Pagos Participantes (Auto)
                                            </span>
                                          )}
                                        </div>
                                        {l3.description && (
                                          <span className="text-[11px] text-slate-500 ml-8 mt-0.5">
                                            {l3.description}
                                          </span>
                                        )}
                                        {l3.linksParticipantPayments && (
                                          <span className="text-[11px] text-slate-500 ml-8 mt-0.5">
                                            Verificados:{' '}
                                            {overview.participantPaymentsSummary.verifiedCount}{' '}
                                            ({formatBudgetMoney(overview.participantPaymentsSummary.verifiedTotal, overview.participantPaymentsSummary.currency)})
                                            {' • '}Pendientes:{' '}
                                            {overview.participantPaymentsSummary.pendingCount}{' '}
                                            ({formatBudgetMoney(overview.participantPaymentsSummary.pendingTotal, overview.participantPaymentsSummary.currency)})
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-2 px-3 text-right tabular-nums text-slate-700">
                                      {formatBudgetMoney(l3.plannedAmount, baseCurrency)}
                                    </td>
                                    <td className="py-2 px-3 text-right tabular-nums font-semibold text-[#001558]">
                                      {formatBudgetMoney(l3.executedAmount, baseCurrency)}
                                    </td>
                                    <td className="py-2 px-3 text-right tabular-nums text-amber-700">
                                      {formatBudgetMoney(l3.committedAmount, baseCurrency)}
                                    </td>
                                    <td className="py-2 px-3 text-right tabular-nums">
                                      {formatBudgetMoney(l3.variance, baseCurrency)}
                                    </td>
                                    <td className="py-2 px-3 text-right tabular-nums">
                                      {l3.executionPct}%
                                    </td>
                                    {perms?.canManageFinance && (
                                      <td className="py-2 px-3 text-right">
                                        <div className="inline-flex items-center gap-1">
                                          <button
                                            onClick={() => {
                                              setNodeCode(l3.code || '');
                                              setNodeName(l3.name);
                                              setNodeDescription(l3.description || '');
                                              setNodePlanned(String(l3.plannedAmount || 0));
                                              setNodeLinkPayments(
                                                l3.linksParticipantPayments
                                              );
                                              setNodeModal({
                                                mode: 'edit',
                                                parentId: l3.parentId,
                                                level: 3,
                                                kind: l3.kind,
                                                node: l3,
                                              });
                                            }}
                                            className="p-1 text-slate-500 hover:text-[#001558] cursor-pointer"
                                          >
                                            <Pencil className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            onClick={() =>
                                              setConfirmAction({
                                                title: 'Eliminar partida',
                                                message: `¿Eliminar la partida "${l3.name}"?`,
                                                onConfirm: async () => {
                                                  await fetch(
                                                    `/api/budget/nodes/${l3.id}`,
                                                    { method: 'DELETE' }
                                                  );
                                                  await loadBudget();
                                                },
                                              })
                                            }
                                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </td>
                                    )}
                                  </tr>
                                ))}
                            </React.Fragment>
                          ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: TRANSACTIONS */}
      {tab === 'transactions' && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Buscar descripción, proveedor, doc..."
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white"
                />
              </div>
              <select
                value={txFilterType}
                onChange={(e) =>
                  setTxFilterType(e.target.value as 'ALL' | 'INCOME' | 'EXPENSE')
                }
                className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
              >
                <option value="ALL">Todos los tipos</option>
                <option value="EXPENSE">Egresos / Gastos</option>
                <option value="INCOME">Ingresos</option>
              </select>
              <select
                value={txFilterStatus}
                onChange={(e) => setTxFilterStatus(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
              >
                <option value="ALL">Todos los estados</option>
                <option value="BORRADOR">BORRADOR</option>
                <option value="SOLICITADO">SOLICITADO</option>
                <option value="APROBADO">APROBADO</option>
                <option value="CERRADO">CERRADO</option>
                <option value="RECHAZADO">RECHAZADO</option>
              </select>
            </div>

            {perms?.canManageFinance && (
              <button
                onClick={() => setShowTxModal(true)}
                className="px-3.5 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Registrar Gasto / Ingreso
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-100/80 text-slate-600 text-[11px] uppercase border-b border-slate-200">
                  <th className="py-2.5 px-4">Fecha</th>
                  <th className="py-2.5 px-3">Tipo</th>
                  <th className="py-2.5 px-3">Descripción / Contraparte</th>
                  <th className="py-2.5 px-3">Partida N3</th>
                  <th className="py-2.5 px-3 text-right">Monto Original</th>
                  <th className="py-2.5 px-3 text-right">En {baseCurrency}</th>
                  <th className="py-2.5 px-3">Estado</th>
                  <th className="py-2.5 px-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                      No hay movimientos registrados con estos filtros.
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {new Date(tx.date).toLocaleDateString('es-CL')}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-black ${
                            tx.type === 'INCOME'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {tx.type === 'INCOME' ? 'INGRESO' : 'EGRESO'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-slate-800">{tx.description}</p>
                        <p className="text-[11px] text-slate-500">
                          {tx.counterparty || 'Sin contraparte'}
                          {tx.documentType
                            ? ` • ${tx.documentType} ${tx.documentNumber || ''}`
                            : ''}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {tx.node ? `${tx.node.code || ''} ${tx.node.name}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-xs">
                        {formatBudgetMoney(tx.originalAmount, tx.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#001558]">
                        {formatBudgetMoney(tx.baseAmount, baseCurrency)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            STATUS_BADGE[tx.status] || 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {tx.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {tx.receiptUrl && (
                            <a
                              href={tx.receiptUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1 text-[#001558] hover:underline"
                              title="Ver comprobante"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </a>
                          )}
                          {perms?.canManageFinance && tx.status === 'SOLICITADO' && (
                            <button
                              onClick={() => handleUpdateTxStatus(tx.id, 'APROBADO')}
                              className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                            >
                              Aprobar
                            </button>
                          )}
                          {perms?.canManageFinance && tx.status === 'APROBADO' && (
                            <button
                              onClick={() => handleUpdateTxStatus(tx.id, 'CERRADO')}
                              className="px-2 py-0.5 rounded bg-[#001558] text-white text-[10px] font-bold cursor-pointer"
                            >
                              Cerrar
                            </button>
                          )}
                          {perms?.canManageFinance && (
                            <button
                              onClick={() =>
                                setConfirmAction({
                                  title: 'Eliminar movimiento',
                                  message: `¿Eliminar "${tx.description}"?`,
                                  onConfirm: async () => {
                                    await fetch(`/api/budget/transactions/${tx.id}`, {
                                      method: 'DELETE',
                                    });
                                    await loadBudget();
                                  },
                                })
                              }
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CASH ADVANCES & RENDICIONES */}
      {tab === 'advances' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
              <span className="text-xs font-black text-[#001558] uppercase">
                Fondos por Rendir
              </span>
              {perms?.canManageFinance && (
                <button
                  onClick={() => setShowAdvanceModal(true)}
                  className="px-3 py-1.5 rounded-xl bg-[#001558] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo Fondo
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {advances.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">
                  No hay fondos por rendir registrados.
                </p>
              ) : (
                advances.map((adv) => (
                  <button
                    key={adv.id}
                    onClick={() => setSelectedAdvanceId(adv.id)}
                    className={`w-full text-left p-3.5 hover:bg-slate-50 transition-colors cursor-pointer ${
                      selectedAdvanceId === adv.id ? 'bg-[#EEF2FF]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-[#001558]">
                        {adv.code} • {adv.recipientName}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          STATUS_BADGE[adv.status] || 'bg-slate-100'
                        }`}
                      >
                        {adv.status}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-800 mt-1">{adv.title}</p>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1.5">
                      <span>
                        Entregado: {formatBudgetMoney(adv.requestedAmount, adv.currency)}
                      </span>
                      <span>
                        Rendido: {formatBudgetMoney(adv.renderedOriginal, adv.currency)}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
            {!selectedAdvance ? (
              <div className="py-16 text-center text-xs text-slate-500">
                Selecciona un fondo por rendir para gestionar su estado y cargar sus
                comprobantes / boletas de rendición.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-[#001558]">
                        {selectedAdvance.code}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          STATUS_BADGE[selectedAdvance.status] || ''
                        }`}
                      >
                        {selectedAdvance.status}
                      </span>
                    </div>
                    <h3 className="text-base font-black text-slate-900 mt-1">
                      {selectedAdvance.title}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Responsable: <strong>{selectedAdvance.recipientName}</strong>
                      {selectedAdvance.recipientEmail
                        ? ` (${selectedAdvance.recipientEmail})`
                        : ''}
                    </p>
                  </div>

                  {perms?.canManageFinance && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedAdvance.status === 'SOLICITADO' && (
                        <button
                          onClick={() =>
                            handleAdvanceStatus(selectedAdvance.id, 'APROBADO')
                          }
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Aprobar
                        </button>
                      )}
                      {selectedAdvance.status === 'APROBADO' && (
                        <button
                          onClick={() =>
                            handleAdvanceStatus(selectedAdvance.id, 'ENTREGADO')
                          }
                          className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Marcar Entregado
                        </button>
                      )}
                      {selectedAdvance.status === 'ENTREGADO' && (
                        <button
                          onClick={() =>
                            handleAdvanceStatus(selectedAdvance.id, 'RENDIDO')
                          }
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Marcar Rendido
                        </button>
                      )}
                      {selectedAdvance.status === 'RENDIDO' && (
                        <button
                          onClick={() =>
                            handleAdvanceStatus(selectedAdvance.id, 'CERRADO')
                          }
                          className="px-2.5 py-1 rounded-lg bg-[#001558] text-white text-xs font-bold cursor-pointer"
                        >
                          Cerrar Rendición
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                    <span className="text-slate-500 block">Solicitado/Entregado</span>
                    <strong className="text-[#001558] text-sm">
                      {formatBudgetMoney(
                        selectedAdvance.requestedAmount,
                        selectedAdvance.currency
                      )}
                    </strong>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                    <span className="text-slate-500 block">Total Rendido</span>
                    <strong className="text-emerald-700 text-sm">
                      {formatBudgetMoney(
                        selectedAdvance.renderedOriginal,
                        selectedAdvance.currency
                      )}
                    </strong>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                    <span className="text-slate-500 block">Saldo ({baseCurrency})</span>
                    <strong className="text-slate-900 text-sm">
                      {formatBudgetMoney(selectedAdvance.balanceBase, baseCurrency)}
                    </strong>
                  </div>
                </div>

                {/* Add Rendicion Item */}
                {perms?.canManageFinance && selectedAdvance.status !== 'CERRADO' && (
                  <form
                    onSubmit={handleAddAdvanceItem}
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5"
                  >
                    <p className="text-xs font-bold text-[#001558]">
                      Agregar Boleta / Gasto a Rendición
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={itemNodeId}
                        onChange={(e) => setItemNodeId(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                      >
                        <option value="">Partida presupuestaria N3 (opcional)</option>
                        {level3Nodes
                          .filter((n) => n.kind === 'EXPENSE')
                          .map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.code ? `${n.code} ` : ''}
                              {n.name}
                            </option>
                          ))}
                      </select>
                      <input
                        value={itemDesc}
                        onChange={(e) => setItemDesc(e.target.value)}
                        placeholder="Descripción del gasto *"
                        required
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                      />
                      <input
                        value={itemMerchant}
                        onChange={(e) => setItemMerchant(e.target.value)}
                        placeholder="Comercio / Proveedor"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                      />
                      <div className="flex gap-1.5">
                        <select
                          value={itemDocType}
                          onChange={(e) => setItemDocType(e.target.value)}
                          className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        >
                          <option value="BOLETA">Boleta</option>
                          <option value="FACTURA">Factura</option>
                          <option value="RECIBO">Recibo</option>
                          <option value="OTRO">Otro</option>
                        </select>
                        <input
                          value={itemDocNum}
                          onChange={(e) => setItemDocNum(e.target.value)}
                          placeholder="N° Doc"
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        value={itemAmount}
                        onChange={(e) => setItemAmount(e.target.value)}
                        placeholder={`Monto (${selectedAdvance.currency}) *`}
                        required
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                      />
                      <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 text-xs bg-white cursor-pointer truncate">
                        <Upload className="w-3.5 h-3.5 shrink-0 text-[#001558]" />
                        <span className="truncate">
                          {itemFile ? itemFile.name : 'Adjuntar boleta (PDF/Img)'}
                        </span>
                        <input
                          type="file"
                          accept="image/*,.pdf"
                          className="hidden"
                          onChange={(e) => setItemFile(e.target.files?.[0] || null)}
                        />
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={savingItem}
                      className="px-3 py-1.5 rounded-lg bg-[#001558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {savingItem ? 'Guardando...' : 'Agregar Comprobante'}
                    </button>
                  </form>
                )}

                {/* Items list */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-700">
                    Comprobantes Rendidos ({selectedAdvance.items.length})
                  </p>
                  {selectedAdvance.items.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Aún no se han cargado comprobantes en este fondo.
                    </p>
                  ) : (
                    selectedAdvance.items.map((item) => (
                      <div
                        key={item.id}
                        className="border border-slate-200 rounded-xl p-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <p className="font-bold text-slate-800">{item.description}</p>
                          <p className="text-[11px] text-slate-500">
                            {item.documentType} {item.documentNumber || ''} •{' '}
                            {item.merchant || 'Sin comercio'}
                            {item.node ? ` • Partida: ${item.node.name}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#001558]">
                            {formatBudgetMoney(item.originalAmount, item.currency)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              STATUS_BADGE[item.status] || ''
                            }`}
                          >
                            {item.status}
                          </span>
                          {item.receiptUrl && (
                            <a
                              href={item.receiptUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#001558] hover:underline"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </a>
                          )}
                          {perms?.canManageFinance && item.status === 'PENDIENTE' && (
                            <>
                              <button
                                onClick={() =>
                                  handleItemStatus(
                                    selectedAdvance.id,
                                    item.id,
                                    'APROBADO'
                                  )
                                }
                                className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                              >
                                OK
                              </button>
                              <button
                                onClick={() =>
                                  handleItemStatus(
                                    selectedAdvance.id,
                                    item.id,
                                    'RECHAZADO'
                                  )
                                }
                                className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                              >
                                X
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: SOLICITUDES DE DEVOLUCIÓN */}
      {tab === 'refunds' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 space-y-3 bg-slate-50/70">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-[#001558] uppercase">
                  Solicitudes de Devolución
                </span>
                {perms?.canManageFinance && (
                  <button
                    onClick={() => setShowRefundModal(true)}
                    className="px-3 py-1.5 rounded-xl bg-[#001558] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nueva Solicitud
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={refundSearch}
                    onChange={(e) => setRefundSearch(e.target.value)}
                    placeholder="Buscar nombre, RUT, banco..."
                    className="w-full bg-white border border-slate-300 rounded-lg pl-8 pr-2.5 py-1.5 text-xs focus:border-[#001558] focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Filtrar solicitudes por estado"
                  value={refundFilterStatus}
                  onChange={(e) => setRefundFilterStatus(e.target.value)}
                  className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-[#001558] focus:outline-none"
                >
                  <option value="ALL">Todos ({refunds.length})</option>
                  <option value="PENDING_REVIEW">
                    Pendientes ({refunds.filter((r) => r.status === 'PENDING_REVIEW').length})
                  </option>
                  <option value="APPROVED">
                    Aprobadas ({refunds.filter((r) => r.status === 'APPROVED').length})
                  </option>
                  <option value="PAID">
                    Pagadas ({refunds.filter((r) => r.status === 'PAID').length})
                  </option>
                  <option value="REJECTED">
                    Rechazadas ({refunds.filter((r) => r.status === 'REJECTED').length})
                  </option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
              {filteredRefunds.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">
                  No hay solicitudes de devolución para el filtro seleccionado.
                </p>
              ) : (
                filteredRefunds.map((ref) => (
                  <button
                    key={ref.id}
                    type="button"
                    onClick={() => handleSelectRefund(ref)}
                    className={`w-full text-left p-3.5 hover:bg-slate-50 transition-colors cursor-pointer ${
                      selectedRefundId === ref.id ? 'bg-[#EEF2FF]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-[#001558]">
                        {ref.code} • {ref.participantRut || 'Sin RUT'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          STATUS_BADGE[ref.status] || 'bg-slate-100'
                        }`}
                      >
                        {REFUND_STATUS_LABEL[ref.status] || ref.status}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-800 mt-1">
                      {ref.participantName}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                      <span className="truncate max-w-[60%]">
                        {ref.bankName || ref.refundOption || 'Sin banco'}
                      </span>
                      <span className="font-mono">
                        {new Date(ref.submittedAt).toLocaleDateString('es-CL')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] mt-1">
                      <span className="text-slate-500">
                        {ref.participant?.totalPaidSheet != null
                          ? `Pagado BD: ${formatBudgetMoney(ref.participant.totalPaidSheet, 'USD')}`
                          : 'Sin cruce BD'}
                      </span>
                      <span className="font-bold text-[#001558]">
                        {ref.status === 'APPROVED' || ref.status === 'PAID'
                          ? `Aprobado: ${formatBudgetMoney(ref.approvedAmount, ref.currency)}`
                          : ref.requestedAmount > 0
                            ? `Solic.: ${formatBudgetMoney(ref.requestedAmount, ref.currency)}`
                            : ref.currency}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
            {!selectedRefund ? (
              <div className="py-16 text-center text-xs text-slate-500">
                Selecciona una solicitud de devolución para revisar sus datos bancarios,
                aprobar o rechazar el movimiento y consultar el historial completo.
              </div>
            ) : (
              <div className="space-y-4">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black text-[#001558]">
                        {selectedRefund.code}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          STATUS_BADGE[selectedRefund.status] || ''
                        }`}
                      >
                        {REFUND_STATUS_LABEL[selectedRefund.status] || selectedRefund.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                        {selectedRefund.source}
                      </span>
                    </div>
                    <h3 className="text-base font-black text-slate-900 mt-1">
                      {selectedRefund.participantName}
                    </h3>
                    <p className="text-xs text-slate-500">
                      RUT: <strong>{selectedRefund.participantRut || 'No informado'}</strong>
                      {selectedRefund.requesterEmail
                        ? ` • ${selectedRefund.requesterEmail}`
                        : ''}
                      {selectedRefund.scoutGroup
                        ? ` • Grupo: ${selectedRefund.scoutGroup}`
                        : ''}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Enviada: {new Date(selectedRefund.submittedAt).toLocaleString('es-CL')}
                    </p>
                  </div>

                  {perms?.canManageFinance && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedRefund.status === 'PENDING_REVIEW' && (
                        <>
                          <button
                            type="button"
                            disabled={refundActionLoading}
                            onClick={() =>
                              void handleRefundAction(selectedRefund.id, 'APPROVE', {
                                approvedAmount: Number(refundApproveAmount) || 0,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Aprobar
                          </button>
                          <button
                            type="button"
                            disabled={refundActionLoading}
                            onClick={() => setRefundRejectOpen((v) => !v)}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Rechazar
                          </button>
                        </>
                      )}
                      {selectedRefund.status === 'APPROVED' && (
                        <>
                          <button
                            type="button"
                            disabled={refundActionLoading}
                            onClick={() =>
                              void handleRefundAction(selectedRefund.id, 'MARK_PAID', {
                                paymentReference: refundPayRef.trim() || null,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#001558] hover:bg-[#001e7a] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            Marcar Pagada
                          </button>
                          <button
                            type="button"
                            disabled={refundActionLoading}
                            onClick={() => setRefundRejectOpen((v) => !v)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer"
                          >
                            Rechazar
                          </button>
                        </>
                      )}
                      {(selectedRefund.status === 'REJECTED' ||
                        selectedRefund.status === 'PAID') && (
                        <button
                          type="button"
                          disabled={refundActionLoading}
                          onClick={() =>
                            void handleRefundAction(selectedRefund.id, 'REOPEN')
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          Reabrir a Revisión
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Inline Approve Amount / Payment Ref / Rejection Form */}
                {perms?.canManageFinance && selectedRefund.status === 'PENDING_REVIEW' && (
                  <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3 flex flex-wrap items-center gap-3 text-xs">
                    <label className="font-bold text-emerald-900">
                      Monto a aprobar ({selectedRefund.currency}):
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={refundApproveAmount}
                      onChange={(e) => setRefundApproveAmount(e.target.value)}
                      className="w-36 bg-white border border-emerald-300 rounded-lg px-2.5 py-1 text-xs font-bold text-[#001558]"
                    />
                    {selectedRefund.participant?.totalPaidSheet != null && (
                      <span className="text-[11px] text-emerald-800">
                        Total pagado en BD:{' '}
                        <strong>
                          {formatBudgetMoney(selectedRefund.participant.totalPaidSheet, 'USD')}
                        </strong>
                      </span>
                    )}
                  </div>
                )}

                {perms?.canManageFinance && selectedRefund.status === 'APPROVED' && (
                  <div className="bg-blue-50/60 border border-blue-200 rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs">
                    <label className="font-bold text-blue-900">
                      Referencia de transferencia (opcional):
                    </label>
                    <input
                      type="text"
                      value={refundPayRef}
                      onChange={(e) => setRefundPayRef(e.target.value)}
                      placeholder="N° comprobante o folio..."
                      className="flex-1 min-w-[180px] bg-white border border-blue-300 rounded-lg px-2.5 py-1 text-xs"
                    />
                  </div>
                )}

                {refundRejectOpen && perms?.canManageFinance && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleRefundAction(selectedRefund.id, 'REJECT', {
                        rejectionReason: refundRejectReason,
                      });
                    }}
                    className="bg-rose-50 border border-rose-200 rounded-xl p-3 space-y-2 text-xs"
                  >
                    <label className="block font-bold text-rose-900">
                      Motivo del rechazo (obligatorio para registro contable):
                    </label>
                    <input
                      type="text"
                      required
                      value={refundRejectReason}
                      onChange={(e) => setRefundRejectReason(e.target.value)}
                      placeholder="Ej: Datos bancarios incorrectos, solicitud duplicada, sin saldo a favor..."
                      className="w-full bg-white border border-rose-300 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setRefundRejectOpen(false)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-600 font-bold cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={refundActionLoading}
                        className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer disabled:opacity-50"
                      >
                        Confirmar Rechazo
                      </button>
                    </div>
                  </form>
                )}

                {selectedRefund.status === 'REJECTED' && selectedRefund.rejectionReason && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800">
                    <strong>Motivo de rechazo:</strong> {selectedRefund.rejectionReason}
                    {selectedRefund.reviewedBy && (
                      <span className="block text-[11px] text-rose-700 mt-0.5">
                        Rechazado por {selectedRefund.reviewedBy.name} el{' '}
                        {selectedRefund.reviewedAt
                          ? new Date(selectedRefund.reviewedAt).toLocaleString('es-CL')
                          : ''}
                      </span>
                    )}
                  </div>
                )}

                {/* Summary cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                    <span className="text-slate-500 block">Monto Solicitado</span>
                    <strong className="text-[#001558] text-sm">
                      {formatBudgetMoney(
                        selectedRefund.requestedAmount,
                        selectedRefund.currency
                      )}
                    </strong>
                  </div>
                  <div className="bg-emerald-50/70 rounded-xl p-3 border border-emerald-200">
                    <span className="text-emerald-700 block">Monto Aprobado</span>
                    <strong className="text-emerald-900 text-sm">
                      {formatBudgetMoney(
                        selectedRefund.approvedAmount,
                        selectedRefund.currency
                      )}
                    </strong>
                  </div>
                  <div className="bg-[#FFFBF0] rounded-xl p-3 border border-[#FEB135]/40">
                    <span className="text-slate-600 block">Pagado en BD (WSJ)</span>
                    <strong className="text-[#001558] text-sm">
                      {selectedRefund.participant?.totalPaidSheet != null
                        ? formatBudgetMoney(selectedRefund.participant.totalPaidSheet, 'USD')
                        : 'Sin vincular'}
                    </strong>
                  </div>
                </div>

                {/* Bank details */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs space-y-2">
                  <p className="font-black text-[#001558] uppercase text-[11px]">
                    Datos Bancarios y Opción de Devolución
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
                    <div>
                      <span className="text-slate-500">Opción: </span>
                      <strong className="text-slate-800">
                        {selectedRefund.refundOption || 'No especificada'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Moneda: </span>
                      <strong className="text-slate-800">{selectedRefund.currency}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Titular: </span>
                      <strong className="text-slate-800">
                        {selectedRefund.accountHolder || '—'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">RUT Titular: </span>
                      <strong className="text-slate-800">
                        {selectedRefund.accountRut || '—'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Banco: </span>
                      <strong className="text-slate-800">
                        {selectedRefund.bankName || '—'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Tipo / N° Cuenta: </span>
                      <strong className="text-slate-800">
                        {selectedRefund.accountType || '—'}{' '}
                        {selectedRefund.accountNumber || ''}
                      </strong>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-slate-500">Email aviso transferencia: </span>
                      <strong className="text-slate-800">
                        {selectedRefund.noticeEmail || '—'}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Editable amount & notes */}
                {perms?.canManageFinance && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleRefundAction(selectedRefund.id, 'UPDATE', {
                        requestedAmount: Number(refundEditAmount) || 0,
                        currency: refundEditCurrency,
                        notes: refundEditNotes,
                      });
                    }}
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs"
                  >
                    <p className="font-bold text-[#001558]">
                      Editar Monto Solicitado / Notas
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={refundEditAmount}
                        onChange={(e) => setRefundEditAmount(e.target.value)}
                        placeholder="Monto"
                        className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                      <select
                        aria-label="Moneda de la devolución"
                        value={refundEditCurrency}
                        onChange={(e) =>
                          setRefundEditCurrency(e.target.value === 'USD' ? 'USD' : 'CLP')
                        }
                        className="bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                      >
                        <option value="CLP">CLP</option>
                        <option value="USD">USD</option>
                      </select>
                      <button
                        type="submit"
                        disabled={refundActionLoading}
                        className="px-3 py-1.5 rounded-lg bg-[#001558] text-white font-bold cursor-pointer disabled:opacity-50"
                      >
                        Guardar Cambios
                      </button>
                    </div>
                    <input
                      type="text"
                      value={refundEditNotes}
                      onChange={(e) => setRefundEditNotes(e.target.value)}
                      placeholder="Notas internas de tesorería..."
                      className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </form>
                )}

                {/* Audit Log */}
                <div className="space-y-2">
                  <p className="text-xs font-black text-[#001558] uppercase flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#FEB135]" />
                    Log de Movimientos y Aprobación / Rechazo ({selectedRefund.logs.length})
                  </p>
                  {selectedRefund.logs.length === 0 ? (
                    <p className="text-xs text-slate-500">Sin movimientos registrados.</p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {selectedRefund.logs.map((log) => (
                        <div
                          key={log.id}
                          className="border border-slate-200 rounded-xl p-2.5 text-xs bg-slate-50/70 space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  STATUS_BADGE[log.toStatus] || 'bg-slate-100'
                                }`}
                              >
                                {REFUND_LOG_ACTION_LABEL[log.action] || log.action}
                              </span>
                              <span className="font-bold text-slate-800">
                                {log.actorName}
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-500 font-mono">
                              {new Date(log.createdAt).toLocaleString('es-CL')}
                            </span>
                          </div>
                          {log.fromStatus && log.fromStatus !== log.toStatus && (
                            <p className="text-[11px] text-slate-500">
                              Estado: {REFUND_STATUS_LABEL[log.fromStatus] || log.fromStatus}{' '}
                              →{' '}
                              <strong>
                                {REFUND_STATUS_LABEL[log.toStatus] || log.toStatus}
                              </strong>
                              {log.amount != null && log.currency
                                ? ` • ${formatBudgetMoney(log.amount, log.currency)}`
                                : ''}
                            </p>
                          )}
                          {log.reason && (
                            <p className="text-[11px] text-slate-700">{log.reason}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {showVersionModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateVersion}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#001558]">
                Nueva Versión de Presupuesto
              </h3>
              <button
                type="button"
                onClick={() => setShowVersionModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              value={verName}
              onChange={(e) => setVerName(e.target.value)}
              placeholder="Nombre (ej. Presupuesto Oficial v1)"
              required
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <textarea
              value={verDesc}
              onChange={(e) => setVerDesc(e.target.value)}
              placeholder="Descripción o notas de la versión"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Moneda Base del Presupuesto
              </label>
              <select
                value={verCurrency}
                onChange={(e) => setVerCurrency(e.target.value as 'USD' | 'CLP')}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="USD">USD (Dólares)</option>
                <option value="CLP">CLP (Pesos Chilenos)</option>
              </select>
            </div>
            {overview && overview.versions.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Origen de estructura (3 niveles)
                </label>
                <select
                  value={verCloneId}
                  onChange={(e) => setVerCloneId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">Usar plantilla inicial estándar</option>
                  {overview.versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      Clonar estructura de: {v.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {!verCloneId && (
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={verUseTemplate}
                  onChange={(e) => setVerUseTemplate(e.target.checked)}
                />
                Crear con plantilla inicial de Ingresos y Egresos
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowVersionModal(false)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingVersion}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
              >
                {verCloneId && <Copy className="w-3.5 h-3.5" />}
                {savingVersion ? 'Creando...' : 'Crear Versión'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Node Create/Edit */}
      {nodeModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveNode}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <h3 className="text-base font-black text-[#001558]">
              {nodeModal.mode === 'edit' ? 'Editar' : 'Nueva'} Partida Nivel{' '}
              {nodeModal.level}
            </h3>
            {nodeModal.level === 1 && nodeModal.mode === 'create' && (
              <select
                value={nodeModal.kind}
                onChange={(e) =>
                  setNodeModal({ ...nodeModal, kind: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="INCOME">INGRESO</option>
                <option value="EXPENSE">EGRESO</option>
              </select>
            )}
            <input
              value={nodeCode}
              onChange={(e) => setNodeCode(e.target.value)}
              placeholder="Código (ej. 2.2.3)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <input
              value={nodeName}
              onChange={(e) => setNodeName(e.target.value)}
              placeholder="Nombre de la partida *"
              required
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <textarea
              value={nodeDescription}
              onChange={(e) => setNodeDescription(e.target.value)}
              placeholder="Descripción o glosa de la partida"
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            {nodeModal.level === 3 && (
              <>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Monto Presupuestado ({baseCurrency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={nodePlanned}
                    onChange={(e) => setNodePlanned(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                {nodeModal.kind === 'INCOME' && (
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={nodeLinkPayments}
                      onChange={(e) => setNodeLinkPayments(e.target.checked)}
                    />
                    Vincular automáticamente pagos verificados de participantes
                  </label>
                )}
              </>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNodeModal(null)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingNode}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
              >
                {savingNode ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: New Transaction */}
      {showTxModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateTransaction}
            className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#001558]">
                Registrar Gasto o Ingreso
              </h3>
              <button
                type="button"
                onClick={() => setShowTxModal(false)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={txType}
                onChange={(e) => setTxType(e.target.value as 'EXPENSE' | 'INCOME')}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white font-bold"
              >
                <option value="EXPENSE">Egreso / Gasto</option>
                <option value="INCOME">Ingreso</option>
              </select>
              <input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <select
              value={txNodeId}
              onChange={(e) => setTxNodeId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              <option value="">Seleccionar Partida Nivel 3 (opcional)</option>
              {level3Nodes
                .filter((n) => n.kind === txType)
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.code ? `${n.code} ` : ''}
                    {n.name}
                  </option>
                ))}
            </select>
            <input
              value={txDesc}
              onChange={(e) => setTxDesc(e.target.value)}
              placeholder="Descripción *"
              required
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <input
              value={txCounterparty}
              onChange={(e) => setTxCounterparty(e.target.value)}
              placeholder="Proveedor / Pagador / Contraparte"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={txDocType}
                onChange={(e) => setTxDocType(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="BOLETA">Boleta</option>
                <option value="FACTURA">Factura</option>
                <option value="TRANSFERENCIA">Transferencia</option>
                <option value="COMPROBANTE">Comprobante</option>
                <option value="OTRO">Otro</option>
              </select>
              <input
                value={txDocNum}
                onChange={(e) => setTxDocNum(e.target.value)}
                placeholder="N° Documento"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select
                value={txCurrency}
                onChange={(e) => setTxCurrency(e.target.value as 'USD' | 'CLP')}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="CLP">CLP</option>
                <option value="USD">USD</option>
              </select>
              <input
                type="number"
                step="0.01"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                placeholder="Monto *"
                required
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              {txCurrency !== baseCurrency ? (
                <input
                  type="number"
                  step="0.01"
                  value={txRate}
                  onChange={(e) => setTxRate(e.target.value)}
                  placeholder="TC (CLP/USD)"
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              ) : (
                <select
                  value={txStatus}
                  onChange={(e) => setTxStatus(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="APROBADO">APROBADO</option>
                  <option value="SOLICITADO">SOLICITADO</option>
                  <option value="BORRADOR">BORRADOR</option>
                  <option value="CERRADO">CERRADO</option>
                </select>
              )}
            </div>
            {txCurrency !== baseCurrency && (
              <select
                value={txStatus}
                onChange={(e) => setTxStatus(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="APROBADO">APROBADO</option>
                <option value="SOLICITADO">SOLICITADO</option>
                <option value="BORRADOR">BORRADOR</option>
                <option value="CERRADO">CERRADO</option>
              </select>
            )}
            <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 text-xs cursor-pointer">
              <Upload className="w-4 h-4 text-[#001558]" />
              <span>{txFile ? txFile.name : 'Adjuntar respaldo (PDF / Imagen)'}</span>
              <input
                type="file"
                accept="image/*,.pdf"
                className="hidden"
                onChange={(e) => setTxFile(e.target.files?.[0] || null)}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowTxModal(false)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingTx}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
              >
                {savingTx ? 'Guardando...' : 'Registrar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: New Cash Advance */}
      {showAdvanceModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateAdvance}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#001558]">
                Nuevo Fondo por Rendir
              </h3>
              <button
                type="button"
                onClick={() => setShowAdvanceModal(false)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              value={advTitle}
              onChange={(e) => setAdvTitle(e.target.value)}
              placeholder="Motivo / Concepto *"
              required
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <input
              value={advRecipient}
              onChange={(e) => setAdvRecipient(e.target.value)}
              placeholder="Nombre del responsable *"
              required
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="email"
              value={advEmail}
              onChange={(e) => setAdvEmail(e.target.value)}
              placeholder="Email responsable (opcional)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={advCurrency}
                onChange={(e) => setAdvCurrency(e.target.value as 'USD' | 'CLP')}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="CLP">CLP</option>
                <option value="USD">USD</option>
              </select>
              <input
                type="number"
                step="0.01"
                value={advAmount}
                onChange={(e) => setAdvAmount(e.target.value)}
                placeholder="Monto *"
                required
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              {advCurrency !== baseCurrency ? (
                <input
                  type="number"
                  step="0.01"
                  value={advRate}
                  onChange={(e) => setAdvRate(e.target.value)}
                  placeholder="TC"
                  className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              ) : (
                <select
                  value={advStatus}
                  onChange={(e) => setAdvStatus(e.target.value)}
                  className="px-2 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  <option value="SOLICITADO">SOLICITADO</option>
                  <option value="ENTREGADO">ENTREGADO</option>
                </select>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-0.5">
                  Fecha límite rendición
                </label>
                <input
                  type="date"
                  value={advDueDate}
                  onChange={(e) => setAdvDueDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-0.5">
                  Estado inicial
                </label>
                <select
                  value={advStatus}
                  onChange={(e) => setAdvStatus(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="SOLICITADO">SOLICITADO</option>
                  <option value="APROBADO">APROBADO</option>
                  <option value="ENTREGADO">ENTREGADO</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdvanceModal(false)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingAdv}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer"
              >
                {savingAdv ? 'Creando...' : 'Crear Fondo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Nueva Solicitud de Devolución */}
      {showRefundModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateRefund}
            className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#001558]">
                Nueva Solicitud de Devolución
              </h3>
              <button
                type="button"
                onClick={() => setShowRefundModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Nombre Participante *
                </label>
                <input
                  type="text"
                  required
                  value={newRefundName}
                  onChange={(e) => setNewRefundName(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">RUT Participante</label>
                <input
                  type="text"
                  value={newRefundRut}
                  onChange={(e) => setNewRefundRut(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Correo Solicitante</label>
                <input
                  type="email"
                  value={newRefundEmail}
                  onChange={(e) => setNewRefundEmail(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Opción</label>
                <input
                  type="text"
                  value={newRefundOption}
                  onChange={(e) => setNewRefundOption(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Moneda</label>
                <select
                  value={newRefundCurrency}
                  onChange={(e) =>
                    setNewRefundCurrency(e.target.value === 'USD' ? 'USD' : 'CLP')
                  }
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                >
                  <option value="CLP">CLP</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Monto Solicitado</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={newRefundAmount}
                  onChange={(e) => setNewRefundAmount(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Titular Cuenta</label>
                <input
                  type="text"
                  value={newRefundHolder}
                  onChange={(e) => setNewRefundHolder(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">RUT Titular</label>
                <input
                  type="text"
                  value={newRefundAccountRut}
                  onChange={(e) => setNewRefundAccountRut(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Banco</label>
                <input
                  type="text"
                  value={newRefundBank}
                  onChange={(e) => setNewRefundBank(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Tipo de Cuenta</label>
                <input
                  type="text"
                  value={newRefundAccountType}
                  onChange={(e) => setNewRefundAccountType(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 block mb-1">N° de Cuenta</label>
                <input
                  type="text"
                  value={newRefundAccountNumber}
                  onChange={(e) => setNewRefundAccountNumber(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 block mb-1">Notas</label>
                <textarea
                  rows={2}
                  value={newRefundNotes}
                  onChange={(e) => setNewRefundNotes(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowRefundModal(false)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingNewRefund}
                className="px-4 py-2 rounded-xl bg-[#001558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {savingNewRefund ? 'Creando...' : 'Crear Solicitud'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        description={confirmAction?.message || ''}
        onConfirm={async () => {
          if (confirmAction) {
            await confirmAction.onConfirm();
            setConfirmAction(null);
          }
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}

export default function PresupuestoPage() {
  return (
    <AppShell>
      <PresupuestoContent />
    </AppShell>
  );
}
