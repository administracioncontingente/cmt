import { NextRequest, NextResponse } from 'next/server';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { recalculateAllParticipantsFinancialSync } from '@/lib/paymentService';

export const maxDuration = 300;

/**
 * Recálculo manual de los campos financieros en caché (equivalente al cron
 * diario). Idempotente: solo actualiza participantes cuyos valores cambian.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      searchParams.get('eventId')
    );
    if (forbidden || !eventId) {
      return NextResponse.json(
        { error: 'No tienes acceso a este evento' },
        { status: 403 }
      );
    }

    const permissions = getEventPermissions(user, eventId);
    if (!permissions.isEventAdmin && !permissions.canManageFinance) {
      return NextResponse.json(
        { error: 'Solo administradores o tesorería pueden recalcular pagos' },
        { status: 403 }
      );
    }

    const result = await recalculateAllParticipantsFinancialSync();
    console.log(
      JSON.stringify({
        event: 'finanzas.recalculate_manual.completed',
        userId: user.id,
        eventId,
        ...result,
      })
    );
    return NextResponse.json(result);
  } catch (error) {
    return apiErrorResponse(error, 'Error al recalcular pagos');
  }
}
