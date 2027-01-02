import { NextRequest, NextResponse } from 'next/server';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { getRequestMeta, logAudit } from '@/lib/auditLog';
import {
  apiErrorResponse,
  parseOptionalDate,
  parseOptionalFloat,
} from '@/lib/apiUtils';
import {
  PaymentValidationError,
  transferPaymentBetweenParticipants,
} from '@/lib/paymentService';

/**
 * POST /api/payments/transfer
 * Atomically transfers an approved paid balance from one participant to another
 * within the same authorized event (creates debit -amount and credit +amount movements).
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const body = await req.json();
    const {
      eventId: requestedEventId,
      fromParticipantId,
      toParticipantId,
      amount: rawAmount,
      paymentDate: rawPaymentDate,
      transactionReference,
      notes,
    } = body || {};

    const { eventId: activeEventId, forbidden } = await resolveAuthorizedEventId(
      user,
      typeof requestedEventId === 'string' ? requestedEventId : null
    );
    if (forbidden || !activeEventId) {
      return NextResponse.json(
        { error: 'Evento no encontrado o sin acceso autorizado' },
        { status: 403 }
      );
    }

    const perms = getEventPermissions(user, activeEventId);
    if (!perms.canManageFinance) {
      return NextResponse.json(
        { error: 'No tienes permisos para realizar traspasos financieros' },
        { status: 403 }
      );
    }

    if (
      typeof fromParticipantId !== 'string' ||
      !fromParticipantId.trim() ||
      typeof toParticipantId !== 'string' ||
      !toParticipantId.trim()
    ) {
      return NextResponse.json(
        { error: 'Debes seleccionar participante de origen y destino' },
        { status: 400 }
      );
    }

    const amount = parseOptionalFloat(rawAmount);
    if (amount === null || amount <= 0) {
      return NextResponse.json(
        { error: 'El monto a transferir debe ser mayor a 0' },
        { status: 400 }
      );
    }

    const parsedDate = parseOptionalDate(rawPaymentDate);
    if (rawPaymentDate && !parsedDate) {
      return NextResponse.json(
        { error: 'Fecha de traspaso inválida' },
        { status: 400 }
      );
    }

    const result = await transferPaymentBetweenParticipants({
      eventId: activeEventId,
      fromParticipantId: fromParticipantId.trim(),
      toParticipantId: toParticipantId.trim(),
      amount,
      paymentDate: parsedDate || new Date(),
      transactionReference:
        typeof transactionReference === 'string' ? transactionReference : null,
      notes: typeof notes === 'string' ? notes : null,
      registeredById: user.id,
    });

    const { ipAddress, userAgent } = getRequestMeta(req);
    await logAudit({
      eventId: activeEventId,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      action: 'TRANSFER',
      entityType: 'Payment',
      entityId: fromParticipantId.trim(),
      source: 'UI',
      changes: {
        before: { fromParticipantId: fromParticipantId.trim() },
        after: {
          toParticipantId: toParticipantId.trim(),
          amount,
          paymentDate: (parsedDate || new Date()).toISOString(),
          transactionReference:
            typeof transactionReference === 'string' ? transactionReference : null,
          notes: typeof notes === 'string' ? notes : null,
        },
      },
      ipAddress,
      userAgent,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof PaymentValidationError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: error.statusCode }
      );
    }
    return apiErrorResponse(
      error,
      'Error al realizar el traspaso entre participantes',
      500
    );
  }
}
