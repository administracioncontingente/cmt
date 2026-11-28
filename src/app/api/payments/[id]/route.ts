import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { recalculateParticipantSync } from '@/lib/paymentService';

/**
 * Approves or rejects a pending payment and recalculates the participant's financial balances.
 */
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
    const body = (await req.json()) as {
      action?: unknown;
      rejectionReason?: unknown;
    };

    const action = typeof body.action === 'string' ? body.action.trim().toUpperCase() : '';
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
        { error: 'Debes indicar el motivo del rechazo para el registro contable.' },
        { status: 400 }
      );
    }

    const existing = await prisma.payment.findUnique({
      where: { id },
      select: {
        id: true,
        participantId: true,
        participant: {
          select: { eventId: true },
        },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Pago no encontrado' }, { status: 404 });
    }

    if (!existing.participant.eventId) {
      if (user.role !== 'SUPER_ADMIN') {
        return NextResponse.json(
          { error: 'No tienes permisos financieros sobre este registro' },
          { status: 403 }
        );
      }
    } else if (!getEventPermissions(user, existing.participant.eventId).canManageFinance) {
      return NextResponse.json(
        { error: 'No tienes permisos financieros en este evento' },
        { status: 403 }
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

    return NextResponse.json({
      success: true,
      payment: updatedPayment,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar el estado del pago', 500);
  }
}
