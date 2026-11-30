'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  MessageSquare,
} from 'lucide-react';
import { formatCurrency } from '@/lib/finance';
import { formatRut, validateRut } from '@/lib/rut';
import { useToast } from '@/components/ui/ToastProvider';

interface PortalRefundRequestCardProps {
  participantName: string;
  participantRut: string;
  currency: string;
  approvedPaid: number;
  overpayment: number;
  onSuccessRefresh: () => Promise<void> | void;
  onGoToTickets: () => void;
}

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-base sm:text-sm text-slate-800 placeholder-slate-400 focus:border-[#001558] focus:ring-2 focus:ring-[#FEB135]/50 focus:outline-none transition-all';

const CAUSES = [
  { value: 'DESISTIMIENTO', label: 'Desistimiento / Retiro' },
  { value: 'ERROR_PAGO', label: 'Error en pago' },
  { value: 'PAGO_EXCESO', label: 'Pago en exceso' },
  { value: 'OTRO', label: 'Otra causa' },
] as const;

export function PortalRefundRequestCard({
  participantName,
  participantRut,
  currency,
  approvedPaid,
  overpayment,
  onSuccessRefresh,
  onGoToTickets,
}: PortalRefundRequestCardProps) {
  const { toast } = useToast();
  const [expanded, setExpanded] = useState(false);

  const [amount, setAmount] = useState(
    overpayment > 0 ? String(overpayment) : ''
  );
  const [reason, setReason] = useState<string>(
    overpayment > 0 ? 'PAGO_EXCESO' : 'DESISTIMIENTO'
  );
  const [reasonDetails, setReasonDetails] = useState('');
  const [refundCurrency, setRefundCurrency] = useState<'CLP' | 'USD'>('CLP');

  // Common bank fields
  const [holderName, setHolderName] = useState(participantName);
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [notes, setNotes] = useState('');

  // CLP specific
  const [holderRut, setHolderRut] = useState(participantRut);
  const [accountType, setAccountType] = useState('Cuenta Corriente');

  // USD specific
  const [holderDocument, setHolderDocument] = useState(participantRut);
  const [bankCountry, setBankCountry] = useState('Chile');
  const [swiftCode, setSwiftCode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedTicket, setSubmittedTicket] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedAmount = Number.parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError(`Ingresa un monto válido mayor a 0 ${currency}.`);
      return;
    }
    if (parsedAmount > approvedPaid + 0.001) {
      setError(
        `El monto solicitado (${formatCurrency(parsedAmount, currency)}) supera tu abonado aprobado (${formatCurrency(approvedPaid, currency)}).`
      );
      return;
    }

    if (reason === 'OTRO' && reasonDetails.trim().length < 5) {
      setError('Especifica la causa de la devolución (mínimo 5 caracteres).');
      return;
    }

    if (refundCurrency === 'CLP' && !validateRut(holderRut)) {
      setError('El RUT del titular de la cuenta bancaria no es válido.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch('/api/portal/refund-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: parsedAmount,
          reason,
          reasonDetails: reasonDetails.trim() || undefined,
          refundCurrency,
          holderName: holderName.trim(),
          bankName: bankName.trim(),
          accountNumber: accountNumber.trim(),
          holderRut: refundCurrency === 'CLP' ? holderRut.trim() : undefined,
          accountType: refundCurrency === 'CLP' ? accountType : undefined,
          holderDocument:
            refundCurrency === 'USD' ? holderDocument.trim() : undefined,
          bankCountry:
            refundCurrency === 'USD' ? bankCountry.trim() : undefined,
          swiftCode: refundCurrency === 'USD' ? swiftCode.trim() : undefined,
          notes: notes.trim() || undefined,
        }),
      });

      const data = (await res.json()) as {
        ticketNumber?: string;
        message?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(
          data.error || 'No se pudo enviar la solicitud de devolución.'
        );
      }

      setSubmittedTicket(data.ticketNumber || 'CRM');
      toast.success(
        data.message || 'Solicitud de devolución enviada correctamente.'
      );
      await onSuccessRefresh();
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Error al enviar la solicitud.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
      <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3 bg-[#FFFBF0]/60 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#001558] text-[#FEB135] flex items-center justify-center shrink-0">
            <ArrowDownLeft className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-[#001558]">
              Solicitar Devolución de Dinero
            </h3>
            <p className="text-xs text-slate-600">
              Abonado aprobado disponible:{' '}
              <strong className="font-mono text-[#001558]">
                {formatCurrency(approvedPaid, currency)}
              </strong>
              {overpayment > 0 && (
                <span className="ml-2 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                  Sobrepago: {formatCurrency(overpayment, currency)}
                </span>
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="px-4 py-2 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <span>{expanded ? 'Ocultar formulario' : 'Solicitar Devolución'}</span>
          {expanded ? (
            <ChevronUp className="w-4 h-4 text-[#FEB135]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#FEB135]" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="p-5 sm:p-6">
          {approvedPaid <= 0 ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              No registras pagos aprobados disponibles para solicitar
              devolución en este evento.
            </div>
          ) : submittedTicket ? (
            <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-sm font-black text-[#001558]">
                    Solicitud registrada bajo el ticket{' '}
                    <span className="font-mono">{submittedTicket}</span>
                  </h4>
                  <p className="text-xs text-slate-700 mt-1">
                    Nuestro equipo de Tesorería revisará tu solicitud y los
                    datos bancarios ingresados. Puedes hacer seguimiento desde
                    la pestaña <strong>Soporte / Tickets</strong>.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pl-9">
                <button
                  type="button"
                  onClick={onGoToTickets}
                  className="px-3.5 py-2 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[#FEB135]" />
                  <span>Ver mis Tickets</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubmittedTicket(null)}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Nueva solicitud
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5 text-xs">
              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-center gap-2 font-semibold"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Amount & Cause */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="refund-amount"
                      className="font-bold text-slate-700"
                    >
                      Monto Solicitado ({currency}) *
                    </label>
                    <div className="flex items-center gap-1.5">
                      {overpayment > 0 && (
                        <button
                          type="button"
                          onClick={() => setAmount(String(overpayment))}
                          className="text-[10px] font-bold text-[#001558] hover:underline cursor-pointer"
                        >
                          Usar sobrepago
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setAmount(String(approvedPaid))}
                        className="text-[10px] font-bold text-[#001558] hover:underline cursor-pointer"
                      >
                        Usar total ({formatCurrency(approvedPaid, currency)})
                      </button>
                    </div>
                  </div>
                  <input
                    id="refund-amount"
                    type="number"
                    step={currency === 'CLP' ? '1' : '0.01'}
                    min={currency === 'CLP' ? '1' : '0.01'}
                    max={approvedPaid}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={currency === 'CLP' ? '50000' : '150.00'}
                    className={`${INPUT_CLASS} font-mono font-bold`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="refund-reason"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Causa de la Devolución *
                  </label>
                  <select
                    id="refund-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    {CAUSES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {reason === 'OTRO' && (
                <div>
                  <label
                    htmlFor="refund-reason-details"
                    className="block font-bold text-slate-700 mb-1"
                  >
                    Especifica la causa *
                  </label>
                  <input
                    id="refund-reason-details"
                    type="text"
                    required
                    value={reasonDetails}
                    onChange={(e) => setReasonDetails(e.target.value)}
                    placeholder="Describe brevemente el motivo de tu solicitud"
                    className={INPUT_CLASS}
                  />
                </div>
              )}

              {/* Refund Currency Toggle */}
              <div className="space-y-2">
                <span className="block font-bold text-slate-700">
                  ¿En qué moneda deseas recibir el reembolso? *
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setRefundCurrency('CLP')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      refundCurrency === 'CLP'
                        ? 'bg-[#EEF2FF] border-[#001558] ring-2 ring-[#001558]/15'
                        : 'bg-[#F5F6F8] border-slate-200 hover:bg-white'
                    }`}
                  >
                    <strong className="text-[#001558] block">
                      Pesos Chilenos (CLP)
                    </strong>
                    <span className="text-[11px] text-slate-600">
                      Transferencia a cuenta bancaria nacional en Chile
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRefundCurrency('USD')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      refundCurrency === 'USD'
                        ? 'bg-[#EEF2FF] border-[#001558] ring-2 ring-[#001558]/15'
                        : 'bg-[#F5F6F8] border-slate-200 hover:bg-white'
                    }`}
                  >
                    <strong className="text-[#001558] block">
                      Dólares Estadounidenses (USD)
                    </strong>
                    <span className="text-[11px] text-slate-600">
                      Transferencia a cuenta en USD / internacional (SWIFT)
                    </span>
                  </button>
                </div>
              </div>

              {/* Dynamic Bank Details */}
              <div className="bg-[#F5F6F8] border border-slate-200 rounded-2xl p-4 space-y-3">
                <h4 className="font-extrabold text-[#001558] uppercase tracking-wider text-[11px]">
                  {refundCurrency === 'CLP'
                    ? 'Datos Bancarios para Transferencia en Pesos (CLP)'
                    : 'Datos Bancarios para Transferencia en Dólares (USD)'}
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="refund-holder-name"
                      className="block font-bold text-slate-700 mb-1"
                    >
                      Nombre Completo del Titular *
                    </label>
                    <input
                      id="refund-holder-name"
                      type="text"
                      required
                      value={holderName}
                      onChange={(e) => setHolderName(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>

                  {refundCurrency === 'CLP' ? (
                    <div>
                      <label
                        htmlFor="refund-holder-rut"
                        className="block font-bold text-slate-700 mb-1"
                      >
                        RUT del Titular *
                      </label>
                      <input
                        id="refund-holder-rut"
                        type="text"
                        required
                        value={holderRut}
                        onChange={(e) => setHolderRut(e.target.value)}
                        onBlur={() => {
                          if (holderRut.trim()) {
                            setHolderRut(formatRut(holderRut));
                          }
                        }}
                        placeholder="12.345.678-9"
                        className={`${INPUT_CLASS} font-mono`}
                      />
                    </div>
                  ) : (
                    <div>
                      <label
                        htmlFor="refund-holder-doc"
                        className="block font-bold text-slate-700 mb-1"
                      >
                        RUT o Pasaporte del Titular *
                      </label>
                      <input
                        id="refund-holder-doc"
                        type="text"
                        required
                        value={holderDocument}
                        onChange={(e) => setHolderDocument(e.target.value)}
                        className={`${INPUT_CLASS} font-mono`}
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="refund-bank"
                      className="block font-bold text-slate-700 mb-1"
                    >
                      {refundCurrency === 'CLP'
                        ? 'Banco *'
                        : 'Banco Beneficiario *'}
                    </label>
                    <input
                      id="refund-bank"
                      type="text"
                      required
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder={
                        refundCurrency === 'CLP'
                          ? 'Ej: Banco de Chile, BancoEstado, Santander'
                          : 'Ej: Banco de Chile, Citibank N.A.'
                      }
                      className={INPUT_CLASS}
                    />
                  </div>

                  {refundCurrency === 'CLP' ? (
                    <div>
                      <label
                        htmlFor="refund-account-type"
                        className="block font-bold text-slate-700 mb-1"
                      >
                        Tipo de Cuenta *
                      </label>
                      <select
                        id="refund-account-type"
                        value={accountType}
                        onChange={(e) => setAccountType(e.target.value)}
                        className={INPUT_CLASS}
                      >
                        <option value="Cuenta Corriente">Cuenta Corriente</option>
                        <option value="Cuenta Vista / RUT">
                          Cuenta Vista / RUT
                        </option>
                        <option value="Cuenta de Ahorro">Cuenta de Ahorro</option>
                      </select>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label
                          htmlFor="refund-bank-country"
                          className="block font-bold text-slate-700 mb-1"
                        >
                          País del Banco *
                        </label>
                        <input
                          id="refund-bank-country"
                          type="text"
                          required
                          value={bankCountry}
                          onChange={(e) => setBankCountry(e.target.value)}
                          placeholder="Ej: Chile, Estados Unidos"
                          className={INPUT_CLASS}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="refund-swift"
                          className="block font-bold text-slate-700 mb-1"
                        >
                          Código SWIFT / BIC / ABA *
                        </label>
                        <input
                          id="refund-swift"
                          type="text"
                          required
                          value={swiftCode}
                          onChange={(e) => setSwiftCode(e.target.value)}
                          placeholder="Ej: BCHICLRM"
                          className={`${INPUT_CLASS} font-mono uppercase`}
                        />
                      </div>
                    </>
                  )}

                  <div className={refundCurrency === 'CLP' ? 'sm:col-span-2' : ''}>
                    <label
                      htmlFor="refund-account-number"
                      className="block font-bold text-slate-700 mb-1"
                    >
                      {refundCurrency === 'CLP'
                        ? 'Número de Cuenta *'
                        : 'Número de Cuenta / IBAN *'}
                    </label>
                    <input
                      id="refund-account-number"
                      type="text"
                      required
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      placeholder="Ingresa el número de cuenta sin espacios"
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="refund-notes"
                  className="block font-bold text-slate-700 mb-1"
                >
                  Comentarios Adicionales (Opcional)
                </label>
                <textarea
                  id="refund-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Información adicional para Tesorería"
                  className={INPUT_CLASS}
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-extrabold flex items-center gap-2 shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Enviando solicitud...</span>
                    </>
                  ) : (
                    <>
                      <ArrowDownLeft className="w-4 h-4 text-[#FEB135]" />
                      <span>Enviar Solicitud de Devolución</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
