import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import {
  escalatePendingTargetsToVisiblePush,
  summarizeLocationRequest,
} from '@/lib/geolocationService';
import { apiErrorResponse } from '@/lib/apiUtils';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const reqRecord = await prisma.locationRequest.findUnique({
      where: { id },
      select: {
        id: true,
        eventId: true,
        expiresAt: true,
      },
    });

    if (!reqRecord) {
      return NextResponse.json(
        { error: 'Solicitud de geolocalización no encontrada' },
        { status: 404 }
      );
    }

    const permissions = getEventPermissions(user, reqRecord.eventId);
    if (!permissions.canGeolocateParticipants) {
      return NextResponse.json(
        { error: 'No tienes permisos para geolocalizar participantes en este evento' },
        { status: 403 }
      );
    }

    if (reqRecord.expiresAt <= new Date()) {
      await prisma.locationRequestTarget.updateMany({
        where: {
          requestId: reqRecord.id,
          status: 'PENDING',
        },
        data: { status: 'EXPIRED' },
      });
      return NextResponse.json(
        { error: 'La solicitud ya expiró. Inicia una nueva solicitud de geolocalización.' },
        { status: 400 }
      );
    }

    let participantId: string | undefined;
    const rawBody = (await req.json().catch(() => null)) as {
      participantId?: unknown;
    } | null;
    if (
      rawBody &&
      typeof rawBody.participantId === 'string' &&
      rawBody.participantId.trim()
    ) {
      participantId = rawBody.participantId.trim();
    }

    const { escalatedCount } = await escalatePendingTargetsToVisiblePush({
      requestId: reqRecord.id,
      participantId,
    });

    const summary = await summarizeLocationRequest(reqRecord.id);

    return NextResponse.json({
      success: true,
      escalatedCount,
      request: summary,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al enviar notificación visible a pendientes',
      500
    );
  }
}
