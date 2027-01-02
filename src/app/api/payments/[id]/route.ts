import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { computeAuditDiff, getRequestMeta, logAudit } from '@/lib/auditLog';
import {
  apiErrorResponse,
  parseOptionalDate,
  parseOptionalFloat,
} from '@/lib/apiUtils';
import {
  isValidHttpsUrl,
  PaymentValidationError,
  recalculateParticipantSync,
  sanitizePaymentMethod,
  validateAndStoreFile,
  validatePaymentDateNotFuture,
} from '@/lib/paymentService';

const ALLOWED_VERIFICATION_STATUSES = new Set([
  'APPROVED',
  'PENDING_REVIEW',
  'REJECTED',
]);

async function resolveAuthorizedPayment(id: string) {
  const user = await getCurrentUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      ),
    };
  }

  const existing = await prisma.payment.findUnique({
    where: { id },
    select: {
      id: true,
      participantId: true,
      amount: true,
      paymentDate: true,
      paymentMethod: true,
      receiptUrl: true,
      verificationStatus: true,
      participant: {
        select: { eventId: true },
      },
    },
  });

  if (!existing) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Pago no encontrado' },
        { status: 404 }
      ),
    };
  }

  const eventId = existing.participant.eventId;
  const allowed = eventId
    ? getEventPermissions(user, eventId).canManageFinance
    : user.role === 'SUPER_ADMIN';

  if (!allowed) {
    return {
      errorResponse: NextResponse.json(
        { error: 'No tienes permisos financieros en este evento' },
        { status: 403 }
      ),
    };
  }

  return { user, existing };
}

/**
 * Approves or rejects a pending payment and recalculates the participant's financial balances.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const auth = await resolveAuthorizedPayment(id);
    if ('errorResponse' in auth) return auth.errorResponse;
    const { user, existing } = auth;

    const body = (await req.json()) as {
      action?: unknown;
      rejectionReason?: unknown;
    };

    const action =
      typeof body.action === 'string' ? body.action.trim().toUpperCase() : '';
    if (action !== 'APPROVE' && action !== 'REJECT') {
      return NextResponse.json(
        { error: 'Acción inválida. Debe ser APPROVE o REJECT.' },
        { status: 400 }
      );
    }

    const rejectionReason =
      typeof body.rejectionReason === 'string' && body.rejectionReason.trim()
        ? body.rejectionReason.trim().slice(0, 500)
        : null;

    if (action === 'REJECT' && !rejectionReason) {
      return NextResponse.json(
        {
          error:
            'Debes indicar el motivo del rechazo para el registro contable.',
        },
        { status: 400 }
      );
    }

    const nextStatus = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';

    const updatedPayment = await prisma.$transaction(async (tx) => {
      const updated = await tx.payment.update({
        where: { id },
        data: {
          verificationStatus: nextStatus,
          verifiedById: user.id,
          verifiedAt: new Date(),
          rejectionReason: action === 'REJECT' ? rejectionReason : null,
        },
        include: {
          registeredBy: {
            select: { id: true, name: true, email: true },
          },
        },
      });

      await recalculateParticipantSync(tx, existing.participantId);
      return updated;
    });

    const diff = computeAuditDiff(
      existing as unknown as Record<string, unknown>,
      updatedPayment as unknown as Record<string, unknown>,
      new Set(['updatedAt', 'createdAt', 'registeredBy', 'participant'])
    );
    const { ipAddress, userAgent } = getRequestMeta(req);
    await logAudit({
      eventId: existing.participant.eventId ?? null,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      action: 'VERIFY',
      entityType: 'Payment',
      entityId: id,
      source: 'UI',
      changes: diff ?? { action },
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      success: true,
      payment: updatedPayment,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al actualizar el estado del pago',
      500
    );
  }
}

/**
 * Edits any field of an existing payment record (amount, date, method, reference,
 * participant, verification status, notes, or receipt) and recalculates affected balances.
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const auth = await resolveAuthorizedPayment(id);
    if ('errorResponse' in auth) return auth.errorResponse;
    const { user, existing } = auth;

    const contentType = req.headers.get('content-type') || '';
    let rawAmount: unknown;
    let rawDate: unknown;
    let rawMethod: unknown;
    let rawRef: unknown;
    let rawNotes: unknown;
    let rawStatus: unknown;
    let rawRejectionReason: unknown;
    let rawParticipantId: unknown;
    let rawReceiptUrl: unknown;
    let clearReceipt = false;
    let receiptFile: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const fd = await req.formData();
      rawAmount = fd.get('amount');
      rawDate = fd.get('paymentDate');
      rawMethod = fd.get('paymentMethod');
      rawRef = fd.get('transactionReference');
      rawNotes = fd.get('notes');
      rawStatus = fd.get('verificationStatus');
      rawRejectionReason = fd.get('rejectionReason');
      rawParticipantId = fd.get('participantId');
      rawReceiptUrl = fd.get('receiptUrl');
      clearReceipt = fd.get('clearReceipt') === 'true';
      const f = fd.get('receiptFile');
      if (f instanceof File && f.size > 0) {
        receiptFile = f;
      }
    } else {
      const body = (await req.json()) as Record<string, unknown>;
      rawAmount = body.amount;
      rawDate = body.paymentDate;
      rawMethod = body.paymentMethod;
      rawRef = body.transactionReference;
      rawNotes = body.notes;
      rawStatus = body.verificationStatus;
      rawRejectionReason = body.rejectionReason;
      rawParticipantId = body.participantId;
      rawReceiptUrl = body.receiptUrl;
      clearReceipt =
        body.clearReceipt === true || body.clearReceipt === 'true';
    }

    const parsedAmount = parseOptionalFloat(rawAmount);
    if (
      parsedAmount === null ||
      !Number.isFinite(parsedAmount) ||
      parsedAmount === 0
    ) {
      throw new PaymentValidationError(
        'El monto del pago debe ser un número válido distinto de 0.',
        400
      );
    }
    const roundedAmount = Math.round(parsedAmount * 100) / 100;

    const parsedDate = parseOptionalDate(rawDate);
    if (!parsedDate) {
      throw new PaymentValidationError('La fecha del pago es inválida.', 400);
    }
    validatePaymentDateNotFuture(parsedDate);

    const paymentMethod = sanitizePaymentMethod(
      typeof rawMethod === 'string' ? rawMethod : undefined
    );
    const transactionReference =
      typeof rawRef === 'string' && rawRef.trim() ? rawRef.trim() : null;
    const notes =
      typeof rawNotes === 'string' && rawNotes.trim() ? rawNotes.trim() : null;

    const requestedStatus =
      typeof rawStatus === 'string' && rawStatus.trim()
        ? rawStatus.trim().toUpperCase()
        : (existing.verificationStatus || 'APPROVED').toUpperCase();

    if (!ALLOWED_VERIFICATION_STATUSES.has(requestedStatus)) {
      throw new PaymentValidationError(
        'Estado de verificación inválido.',
        400
      );
    }

    const rejectionReason =
      requestedStatus === 'REJECTED'
        ? typeof rawRejectionReason === 'string' && rawRejectionReason.trim()
          ? rawRejectionReason.trim().slice(0, 500)
          : null
        : null;

    if (requestedStatus === 'REJECTED' && !rejectionReason) {
      throw new PaymentValidationError(
        'Debes indicar el motivo del rechazo para guardar el estado Rechazado.',
        400
      );
    }

    const requestedParticipantId =
      typeof rawParticipantId === 'string' && rawParticipantId.trim()
        ? rawParticipantId.trim()
        : existing.participantId;

    if (requestedParticipantId !== existing.participantId) {
      const targetParticipant = await prisma.participant.findUnique({
        where: { id: requestedParticipantId },
        select: { id: true, eventId: true },
      });
      if (!targetParticipant) {
        throw new PaymentValidationError(
          'El participante seleccionado no existe.',
          404
        );
      }
      if (targetParticipant.eventId !== existing.participant.eventId) {
        throw new PaymentValidationError(
          'El participante seleccionado no pertenece a este evento.',
          400
        );
      }
    }

    let nextReceiptUrl = existing.receiptUrl;
    if (!receiptFile) {
      if (clearReceipt) {
        nextReceiptUrl = null;
      } else if (typeof rawReceiptUrl === 'string' && rawReceiptUrl.trim()) {
        const trimmedUrl = rawReceiptUrl.trim();
        if (
          !trimmedUrl.startsWith('/api/receipts/') &&
          !isValidHttpsUrl(trimmedUrl)
        ) {
          throw new PaymentValidationError(
            'El enlace del comprobante debe ser una URL HTTPS válida.',
            400
          );
        }
        nextReceiptUrl = trimmedUrl;
      }
    }

    const statusChanged = requestedStatus !== existing.verificationStatus;

    const updatedPayment = await prisma.$transaction(async (tx) => {
      if (receiptFile) {
        if (!existing.participant.eventId) {
          throw new PaymentValidationError(
            'El pago no está asociado a un evento para almacenar archivos.',
            400
          );
        }
        const stored = await validateAndStoreFile(
          tx,
          existing.participant.eventId,
          receiptFile,
          'receipt'
        );
        nextReceiptUrl = stored.url;
      }

      const updated = await tx.payment.update({
        where: { id },
        data: {
          participantId: requestedParticipantId,
          amount: roundedAmount,
          paymentDate: parsedDate,
          paymentMethod,
          transactionReference,
          notes,
          receiptUrl: nextReceiptUrl,
          verificationStatus: requestedStatus,
          rejectionReason,
          ...(statusChanged
            ? {
                verifiedById: user.id,
                verifiedAt: new Date(),
              }
            : {}),
        },
        include: {
          participant: {
            select: {
              id: true,
              rut: true,
              firstName: true,
              lastName: true,
              secondLastName: true,
              chosenName: true,
              cupoCode: true,
              contingentRole: true,
              scoutGroup: true,
              unitName: true,
            },
          },
          registeredBy: {
            select: { id: true, name: true, email: true },
          },
        },
      });

      await recalculateParticipantSync(tx, existing.participantId);
      if (requestedParticipantId !== existing.participantId) {
        await recalculateParticipantSync(tx, requestedParticipantId);
      }

      return updated;
    });

    const diff = computeAuditDiff(
      existing as unknown as Record<string, unknown>,
      updatedPayment as unknown as Record<string, unknown>,
      new Set(['updatedAt', 'createdAt', 'registeredBy', 'participant'])
    );
    if (diff) {
      const { ipAddress, userAgent } = getRequestMeta(req);
      await logAudit({
        eventId: existing.participant.eventId ?? null,
        userId: user.id,
        userEmail: user.email,
        userName: user.name,
        action: 'UPDATE',
        entityType: 'Payment',
        entityId: id,
        source: 'UI',
        changes: diff,
        ipAddress,
        userAgent,
      });
    }

    return NextResponse.json({
      success: true,
      payment: updatedPayment,
    });
  } catch (error: unknown) {
    if (error instanceof PaymentValidationError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: error.statusCode }
      );
    }
    return apiErrorResponse(error, 'Error al editar el registro de pago', 500);
  }
}

/**
 * Deletes a payment record and recalculates the participant's financial balances.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const auth = await resolveAuthorizedPayment(id);
    if ('errorResponse' in auth) return auth.errorResponse;
    const { user, existing } = auth;

    await prisma.$transaction(async (tx) => {
      await tx.payment.delete({ where: { id } });
      await recalculateParticipantSync(tx, existing.participantId);
    });

    const { ipAddress, userAgent } = getRequestMeta(req);
    await logAudit({
      eventId: existing.participant.eventId ?? null,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      action: 'DELETE',
      entityType: 'Payment',
      entityId: id,
      source: 'UI',
      changes: {
        before: {
          participantId: existing.participantId,
          amount: existing.amount,
          paymentDate: existing.paymentDate,
          paymentMethod: existing.paymentMethod,
          verificationStatus: existing.verificationStatus,
        },
        after: {},
      },
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      success: true,
      deletedId: id,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al eliminar el registro de pago', 500);
  }
}
