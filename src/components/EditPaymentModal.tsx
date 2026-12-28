'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import {
  AlertTriangle,
  Calendar,
  ExternalLink,
  Link2,
  Loader2,
  Pencil,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/ToastProvider';
import { formatCurrency } from '@/lib/finance';
import { formatParticipantDisplayName } from '@/lib/participantName';
import { prepareReceiptFileForUpload } from '@/lib/imageCompression';
import type {
  EventSummary,
  ParticipantDTO,
  PaymentLedgerItemDTO,
} from '@/types/domain';

interface EditPaymentModalProps {
  payment: PaymentLedgerItemDTO;
  activeEvent: EventSummary | null;
  currency: string;
  onClose: () => void;
  onSuccess: () => void;
}

const INPUT_CLASS =
  'w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none transition-all';

function toDateInputValue(raw: string | Date): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().split('T')[0];
  }
  return d.toISOString().split('T')[0];
}

export function EditPaymentModal({
  payment,
  activeEvent,
  currency,
  onClose,
  onSuccess,
}: EditPaymentModalProps) {
  const { toast } = useToast();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const receiptInputRef = useRef<HTMLInputElement>(null);

  const [amount, setAmount] = useState(String(payment.amount));
  const [paymentDate, setPaymentDate] = useState(() =>
    toDateInputValue(payment.paymentDate)
  );
  const [paymentMethod, setPaymentMethod] = useState(
    payment.paymentMethod || 'TRANSFERENCIA'
  );
  const [transactionReference, setTransactionReference] = useState(
    payment.transactionReference || ''
  );
  const [notes, setNotes] = useState(payment.notes || '');
  const [verificationStatus, setVerificationStatus] = useState(
    (payment.verificationStatus || 'APPROVED').toUpperCase()
  );
  const [rejectionReason, setRejectionReason] = useState(
    payment.rejectionReason || ''
  );

  // Participant reassignment
  const [selectedParticipant, setSelectedParticipant] = useState<{
    id: string;
    firstName: string;
    lastName: string;
    secondLastName?: string | null;
    chosenName?: string | null;
    rut: string;
    cupoCode?: string | null;
  }>({
    id: payment.participant.id,
    firstName: payment.participant.firstName,
    lastName: payment.participant.lastName,
    secondLastName: payment.participant.secondLastName,
    chosenName: payment.participant.chosenName,
    rut: payment.participant.rut,
    cupoCode: payment.participant.cupoCode,
  });
  const [changingParticipant, setChangingParticipant] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [candidates, setCandidates] = useState<ParticipantDTO[]>([]);
  const [searching, setSearching] = useState(false);

  // Receipt editing
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(
    null
  );
  const [compressingReceipt, setCompressingReceipt] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState(payment.receiptUrl || '');
  const [clearReceipt, setClearReceipt] = useState(false);
  const [showUrlField, setShowUrlField] = useState(false);

  // Submission / Delete state
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useDialogA11y({
    isOpen: true,
    onClose,
    containerRef: dialogRef,
    disabled: submitting || deleting || confirmDelete,
  });

  useEffect(() => {
    return () => {
      if (receiptPreviewUrl) {
        URL.revokeObjectURL(receiptPreviewUrl);
      }
    };
  }, [receiptPreviewUrl]);

  const activeEventId = activeEvent?.id;

  useEffect(() => {
    if (!changingParticipant || !activeEventId) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) return;

    const controller = new AbortController();
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/participants?eventId=${encodeURIComponent(activeEventId)}&search=${encodeURIComponent(trimmed)}&limit=6`,
          { signal: controller.signal }
        );
        if (!cancelled && res.ok) {
          const data = (await res.json()) as {
            participants?: ParticipantDTO[];
          };
          setCandidates(data.participants || []);
        }
      } catch (err: unknown) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          console.error(err);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [changingParticipant, activeEventId, searchQuery]);

  const handlePickFile = async (file: File) => {
    try {
      setCompressingReceipt(true);
      const prepared = await prepareReceiptFileForUpload(file);
      if (receiptPreviewUrl) {
        URL.revokeObjectURL(receiptPreviewUrl);
      }
      const nextPreview = prepared.file.type.startsWith('image/')
        ? URL.createObjectURL(prepared.file)
        : null;
      setReceiptPreviewUrl(nextPreview);
      setReceiptFile(prepared.file);
      setClearReceipt(false);
      if (prepared.compressed) {
        toast.info(
          `Imagen optimizada (${Math.max(1, Math.round(prepared.file.size / 1024))} KB).`
        );
      }
    } catch (err: unknown) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el comprobante.'
      );
    } finally {
      setCompressingReceipt(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedAmount = Number.parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount === 0) {
      setError(`El monto debe ser un número distinto de 0 (${currency}).`);
      return;
    }

    if (verificationStatus === 'REJECTED' && !rejectionReason.trim()) {
      setError(
        'Debes indicar el motivo del rechazo para guardar el estado Rechazado.'
      );
      return;
    }

    try {
      setSubmitting(true);
      const fd = new FormData();
      fd.set('amount', String(parsedAmount));
      fd.set('paymentDate', paymentDate);
      fd.set('paymentMethod', paymentMethod);
      fd.set('transactionReference', transactionReference.trim());
      fd.set('notes', notes.trim());
      fd.set('verificationStatus', verificationStatus);
      fd.set('rejectionReason', rejectionReason.trim());
      fd.set('participantId', selectedParticipant.id);

      if (receiptFile) {
        fd.set('receiptFile', receiptFile);
      } else if (clearReceipt) {
        fd.set('clearReceipt', 'true');
      } else if (receiptUrl.trim()) {
        fd.set('receiptUrl', receiptUrl.trim());
      }

      const res = await fetch(`/api/payments/${payment.id}`, {
        method: 'PUT',
        body: fd,
      });
      const data = (await res.json()) as { error?: string };

      if (!res.ok) {
        setError(data.error || 'No se pudo guardar los cambios del pago.');
        return;
      }

      toast.success('Registro de pago actualizado y saldos recalculados.');
      onSuccess();
    } catch (err) {
      console.error(err);
      setError('Error de conexión al guardar los cambios.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    try {
      setDeleting(true);
      const res = await fetch(`/api/payments/${payment.id}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(data.error || 'No se pudo eliminar el registro.');
        return;
      }
      toast.success('Registro eliminado y saldos del participante recalculados.');
      onSuccess();
    } catch (err) {
      console.error(err);
      toast.error('Error de conexión al eliminar el registro.');
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#001558]/40 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto"
      onClick={(e) => {
        if (
          e.target === e.currentTarget &&
          !submitting &&
          !deleting &&
          !confirmDelete
        ) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#001558] text-white border-b-4 border-b-[#FEB135] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#FEB135] text-[#001558] flex items-center justify-center shrink-0">
              <Pencil className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-extrabold truncate">
                Editar Registro de Pago
              </h2>
              <p className="text-xs text-slate-200 truncate">
                {formatParticipantDisplayName(selectedParticipant)} •{' '}
                {selectedParticipant.rut}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !submitting && !deleting && onClose()}
            className="p-2 rounded-xl text-white/75 hover:text-white hover:bg-white/10 transition cursor-pointer"
            aria-label="Cerrar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={handleSave}
          className="p-6 overflow-y-auto space-y-4 flex-1 text-xs"
        >
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span className="font-bold">{error}</span>
            </div>
          )}

          {/* Participant Block */}
          <div className="bg-[#F5F6F8] border border-slate-200 rounded-xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block">
                  Participante Asociado
                </span>
                <strong className="text-[#001558] text-xs">
                  {formatParticipantDisplayName(selectedParticipant)}
                </strong>{' '}
                <span className="font-mono text-[11px] text-slate-500">
                  ({selectedParticipant.rut})
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setChangingParticipant((v) => !v);
                  setSearchQuery('');
                  setCandidates([]);
                }}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#FFFBF0] border border-slate-300 text-[#001558] text-[11px] font-bold cursor-pointer"
              >
                {changingParticipant ? 'Cancelar cambio' : 'Cambiar participante'}
              </button>
            </div>

            {changingParticipant && (
              <div className="space-y-2">
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSearchQuery(val);
                      if (val.trim().length < 2) setCandidates([]);
                    }}
                    placeholder="Buscar participante por nombre o RUT..."
                    className={`${INPUT_CLASS} pl-9`}
                  />
                  {searching && (
                    <Loader2 className="w-4 h-4 animate-spin text-[#001558] absolute right-3 top-2.5" />
                  )}
                </div>
                {candidates.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-40 overflow-y-auto">
                    {candidates.map((c) => (
                      <button
                        type="button"
                        key={c.id}
                        onClick={() => {
                          setSelectedParticipant({
                            id: c.id,
                            firstName: c.firstName,
                            lastName: c.lastName,
                            secondLastName: c.secondLastName,
                            chosenName: c.chosenName,
                            rut: c.rut,
                            cupoCode: c.cupoCode,
                          });
                          setChangingParticipant(false);
                          setSearchQuery('');
                          setCandidates([]);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-[#FFFBF0] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-bold text-[#001558] truncate">
                          {formatParticipantDisplayName(c)}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 shrink-0">
                          {c.rut}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Core Payment Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="ep-amount"
                className="block font-bold text-slate-700 mb-1"
              >
                Monto ({currency}) *
              </label>
              <input
                id="ep-amount"
                type="number"
                step={currency === 'CLP' ? '1' : '0.01'}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={`${INPUT_CLASS} font-mono font-bold`}
              />
              <span className="text-[10px] text-slate-500 mt-0.5 block">
                Usa monto negativo solo para devoluciones o débitos de traspaso.
              </span>
            </div>

            <div>
              <label
                htmlFor="ep-date"
                className="block font-bold text-slate-700 mb-1"
              >
                Fecha del Movimiento *
              </label>
              <div className="relative">
                <Calendar
                  className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="ep-date"
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className={`${INPUT_CLASS} pl-8`}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="ep-method"
                className="block font-bold text-slate-700 mb-1"
              >
                Método de Pago
              </label>
              <select
                id="ep-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="TRANSFERENCIA">Transferencia</option>
                <option value="DEPOSITO">Depósito</option>
                <option value="TARJETA">Tarjeta / Webpay</option>
                <option value="EFECTIVO">Efectivo</option>
                <option value="TRASPASO">Traspaso</option>
                <option value="DEVOLUCION">Devolución</option>
                <option value="OTRO">Otro</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="ep-ref"
                className="block font-bold text-slate-700 mb-1"
              >
                N° Operación / Referencia
              </label>
              <input
                id="ep-ref"
                type="text"
                value={transactionReference}
                onChange={(e) => setTransactionReference(e.target.value)}
                placeholder="Ej: 546936"
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>

            <div>
              <label
                htmlFor="ep-status"
                className="block font-bold text-slate-700 mb-1"
              >
                Estado de Validación
              </label>
              <select
                id="ep-status"
                value={verificationStatus}
                onChange={(e) => setVerificationStatus(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="APPROVED">Aprobado (Acredita saldo)</option>
                <option value="PENDING_REVIEW">Pendiente de validación</option>
                <option value="REJECTED">Rechazado</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="ep-notes"
                className="block font-bold text-slate-700 mb-1"
              >
                Notas / Observaciones
              </label>
              <input
                id="ep-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Observaciones del movimiento"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {verificationStatus === 'REJECTED' && (
            <div>
              <label
                htmlFor="ep-rejection-reason"
                className="block font-bold text-red-700 mb-1"
              >
                Motivo del rechazo *
              </label>
              <textarea
                id="ep-rejection-reason"
                rows={2}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Indica la razón del rechazo contable..."
                className={INPUT_CLASS}
              />
            </div>
          )}

          {/* Receipt Section */}
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-700">
                Comprobante Adjunto (Máx. 4 MB)
              </span>
              <button
                type="button"
                onClick={() => setShowUrlField((v) => !v)}
                className="text-[11px] font-bold text-[#001558] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Link2 className="w-3 h-3" />
                {showUrlField ? 'Ocultar enlace' : 'Editar enlace HTTPS'}
              </button>
            </div>

            {payment.receiptUrl && !clearReceipt && !receiptFile && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#EEF2FF]/60 border border-[#001558]/20 rounded-xl px-3 py-2">
                <a
                  href={payment.receiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#001558] hover:underline"
                >
                  <span>Ver comprobante actual</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setClearReceipt(true);
                    setReceiptUrl('');
                  }}
                  className="text-[11px] font-bold text-red-700 hover:underline cursor-pointer"
                >
                  Quitar comprobante
                </button>
              </div>
            )}

            <div className="border-2 border-dashed border-slate-300 rounded-xl p-3 bg-[#F5F6F8] text-center">
              <input
                ref={receiptInputRef}
                id="ep-receipt-upload"
                type="file"
                accept="image/*,.pdf,.heic,.heif"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handlePickFile(f);
                }}
                className="sr-only"
              />
              <label
                htmlFor="ep-receipt-upload"
                className="cursor-pointer inline-flex flex-col items-center gap-1.5 text-xs font-bold text-[#001558]"
              >
                {receiptPreviewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={receiptPreviewUrl}
                    alt="Vista previa comprobante"
                    className="max-h-24 rounded-lg border border-slate-200 object-contain bg-white"
                  />
                ) : (
                  <Upload className="w-4 h-4 text-[#FEB135]" />
                )}
                <span>
                  {compressingReceipt
                    ? 'Optimizando imagen...'
                    : receiptFile
                      ? `${receiptFile.name} (${Math.max(1, Math.round(receiptFile.size / 1024))} KB)`
                      : 'Reemplazar o subir comprobante (JPG, PNG, HEIC, PDF)'}
                </span>
              </label>
              {receiptFile && (
                <button
                  type="button"
                  onClick={() => {
                    if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
                    setReceiptPreviewUrl(null);
                    setReceiptFile(null);
                    if (receiptInputRef.current) {
                      receiptInputRef.current.value = '';
                    }
                  }}
                  className="ml-3 text-[11px] font-bold text-red-700 hover:underline cursor-pointer"
                >
                  Quitar nuevo archivo
                </button>
              )}
            </div>

            {showUrlField && (
              <input
                type="url"
                value={receiptUrl}
                onChange={(e) => {
                  setReceiptUrl(e.target.value);
                  setClearReceipt(false);
                }}
                placeholder="https://..."
                className={INPUT_CLASS}
              />
            )}
          </div>

          {/* Footer */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              disabled={submitting || deleting}
              onClick={() => setConfirmDelete(true)}
              className="px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Eliminar</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting || deleting}
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || deleting}
                className="px-5 py-2 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Guardando...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4 text-[#FEB135]" />
                    <span>Guardar Cambios</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>

      <ConfirmDialog
        isOpen={confirmDelete}
        title="Eliminar registro de pago"
        description={`¿Confirmas eliminar permanentemente el movimiento de ${formatCurrency(payment.amount, currency)} de ${formatParticipantDisplayName(payment.participant)}? Esto recalculará sus saldos inmediatamente.`}
        confirmLabel="Sí, eliminar"
        cancelLabel="Cancelar"
        variant="danger"
        loading={deleting}
        onCancel={() => {
          if (!deleting) setConfirmDelete(false);
        }}
        onConfirm={() => {
          void handleConfirmDelete();
        }}
      />
    </div>
  );
}
