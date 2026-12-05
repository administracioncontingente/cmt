import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { apiErrorResponse, parseOptionalFloat } from '@/lib/apiUtils';
import { BUDGET_CURRENCIES, type BudgetCurrency, computeBaseAmount } from '@/lib/budget';

const VALID_ACTIONS = new Set([
  'APPROVE',
  'REJECT',
  'MARK_PAID',
  'REOPEN',
  'UPDATE',
]);

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const existing = await prisma.refundRequest.findUnique({
      where: { id },
    });
    if (!existing) {
      return NextResponse.json(
        { error: 'Solicitud de devolución no encontrada' },
        { status: 404 }
      );
    }

    if (!getEventPermissions(user, existing.eventId).canManageFinance) {
      return NextResponse.json(
        { error: 'No tienes permisos financieros en este evento' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as Record<string, unknown>;
    const action =
      typeof body.action === 'string' ? body.action.trim().toUpperCase() : '';
    if (!VALID_ACTIONS.has(action)) {
      return NextResponse.json(
        {
          error:
            'Acción inválida. Debe ser APPROVE, REJECT, MARK_PAID, REOPEN o UPDATE.',
        },
        { status: 400 }
      );
    }

    const reasonText =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 500)
        : typeof body.rejectionReason === 'string' && body.rejectionReason.trim()
          ? body.rejectionReason.trim().slice(0, 500)
          : null;

    if (action === 'REJECT' && !reasonText) {
      return NextResponse.json(
        {
          error:
            'Debes indicar el motivo del rechazo para el registro contable.',
        },
        { status: 400 }
      );
    }

    const optStr = (v: unknown) =>
      typeof v === 'string' && v.trim() ? v.trim() : null;

    const updated = await prisma.$transaction(async (tx) => {
      let nextStatus = existing.status;
      let logAction = action;
      let logAmount: number | null = existing.approvedAmount || existing.requestedAmount;
      let logCurrency: string | null = existing.currency;
      let logReason = reasonText;

      const updateData: Record<string, unknown> = {};

      if (action === 'APPROVE') {
        const parsedApproved = parseOptionalFloat(body.approvedAmount);
        const finalApproved =
          parsedApproved !== null
            ? Math.max(0, parsedApproved)
            : existing.approvedAmount > 0
              ? existing.approvedAmount
              : existing.requestedAmount;

        nextStatus = 'APPROVED';
        logAction = 'APPROVED';
        logAmount = finalApproved;
        updateData.status = 'APPROVED';
        updateData.approvedAmount = finalApproved;
        updateData.baseAmount = computeBaseAmount(
          finalApproved,
          existing.currency,
          existing.currency,
          existing.exchangeRate || 1
        ).baseAmount;
        updateData.reviewedById = user.id;
        updateData.reviewedAt = new Date();
        updateData.rejectionReason = null;
        if (!logReason) {
          logReason = `Solicitud aprobada por ${user.name}.`;
        }
      } else if (action === 'REJECT') {
        nextStatus = 'REJECTED';
        logAction = 'REJECTED';
        logAmount = existing.requestedAmount;
        updateData.status = 'REJECTED';
        updateData.approvedAmount = 0;
        updateData.reviewedById = user.id;
        updateData.reviewedAt = new Date();
        updateData.rejectionReason = reasonText;
      } else if (action === 'MARK_PAID') {
        if (existing.status !== 'APPROVED') {
          throw new Error('Solo se pueden marcar como pagadas las solicitudes aprobadas.');
        }
        nextStatus = 'PAID';
        logAction = 'MARKED_PAID';
        logAmount = existing.approvedAmount || existing.requestedAmount;
        const paymentRef = optStr(body.paymentReference);
        updateData.status = 'PAID';
        updateData.paidAt = new Date();
        updateData.paymentReference = paymentRef ?? existing.paymentReference;
        if (!logReason) {
          logReason = paymentRef
            ? `Devolución pagada (Ref: ${paymentRef}).`
            : `Devolución marcada como pagada por ${user.name}.`;
        }
      } else if (action === 'REOPEN') {
        nextStatus = 'PENDING_REVIEW';
        logAction = 'REOPENED';
        logAmount = existing.requestedAmount;
        updateData.status = 'PENDING_REVIEW';
        updateData.rejectionReason = null;
        updateData.paidAt = null;
        if (!logReason) {
          logReason = `Solicitud reabierta para revisión por ${user.name}.`;
        }
      } else if (action === 'UPDATE') {
        logAction = 'UPDATED';
        const nextCurrency = optStr(body.currency)?.toUpperCase();
        if (nextCurrency && BUDGET_CURRENCIES.includes(nextCurrency as BudgetCurrency)) {
          updateData.currency = nextCurrency;
          logCurrency = nextCurrency;
        }
        const nextReqAmount = parseOptionalFloat(body.requestedAmount);
        if (nextReqAmount !== null && nextReqAmount >= 0) {
          updateData.requestedAmount = nextReqAmount;
          logAmount = nextReqAmount;
        }
        const nextApprAmount = parseOptionalFloat(body.approvedAmount);
        if (nextApprAmount !== null && nextApprAmount >= 0) {
          updateData.approvedAmount = nextApprAmount;
          updateData.baseAmount = computeBaseAmount(
            nextApprAmount,
            logCurrency || existing.currency,
            logCurrency || existing.currency,
            existing.exchangeRate || 1
          ).baseAmount;
          logAmount = nextApprAmount;
        }
        if (body.notes !== undefined) updateData.notes = optStr(body.notes);
        if (body.accountHolder !== undefined)
          updateData.accountHolder = optStr(body.accountHolder);
        if (body.accountRut !== undefined)
          updateData.accountRut = optStr(body.accountRut);
        if (body.bankName !== undefined)
          updateData.bankName = optStr(body.bankName);
        if (body.accountType !== undefined)
          updateData.accountType = optStr(body.accountType);
        if (body.accountNumber !== undefined)
          updateData.accountNumber = optStr(body.accountNumber);
        if (body.noticeEmail !== undefined)
          updateData.noticeEmail = optStr(body.noticeEmail);
        if (!logReason) {
          logReason = `Datos de la solicitud actualizados por ${user.name}.`;
        }
      }

      const refund = await tx.refundRequest.update({
        where: { id },
        data: updateData,
        include: {
          participant: {
            select: {
              id: true,
              rut: true,
              firstName: true,
              lastName: true,
              email: true,
              status: true,
              totalPaidSheet: true,
              targetFeeUSD: true,
            },
          },
          reviewedBy: { select: { id: true, name: true, email: true } },
          createdBy: { select: { id: true, name: true, email: true } },
          logs: {
            orderBy: [{ createdAt: 'desc' }],
            include: {
              actor: { select: { id: true, name: true, email: true } },
            },
          },
        },
      });

      const createdLog = await tx.refundRequestLog.create({
        data: {
          refundRequestId: id,
          action: logAction,
          fromStatus: existing.status,
          toStatus: nextStatus,
          amount: logAmount,
          currency: logCurrency,
          reason: logReason,
          actorId: user.id,
          actorName: user.name,
        },
        include: {
          actor: { select: { id: true, name: true, email: true } },
        },
      });

      return {
        ...refund,
        logs: [createdLog, ...refund.logs],
      };
    });

    return NextResponse.json({ success: true, refund: updated });
  } catch (error: unknown) {
    if (error instanceof Error && error.message.includes('Solo se pueden marcar')) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return apiErrorResponse(error, 'Error al actualizar solicitud de devolución');
  }
}
