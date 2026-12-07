import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { authenticateParticipantOrDevice } from '@/lib/participantAuth';
import { apiErrorResponse } from '@/lib/apiUtils';

export async function GET(req: NextRequest) {
  const auth = await authenticateParticipantOrDevice(req);
  if (!auth) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const now = new Date();
    const deviceUid =
      new URL(req.url).searchParams.get('deviceUid')?.trim() || '';

    if (auth.deviceId) {
      await prisma.participantDevice
        .update({
          where: { id: auth.deviceId },
          data: { lastSeenAt: now },
        })
        .catch(() => undefined);
    } else if (deviceUid) {
      await prisma.participantDevice
        .updateMany({
          where: {
            participantId: auth.participantId,
            deviceUid,
            isActive: true,
          },
          data: { lastSeenAt: now },
        })
        .catch(() => undefined);
    }

    const [participant, devices, pendingTarget] = await Promise.all([
      prisma.participant.findUnique({
        where: { id: auth.participantId },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          lat: true,
          lon: true,
          timestamp: true,
        },
      }),
      prisma.participantDevice.findMany({
        where: {
          participantId: auth.participantId,
          isActive: true,
        },
        select: {
          id: true,
          deviceUid: true,
          locationSharingEnabled: true,
          permissionLevel: true,
        },
      }),
      prisma.locationRequestTarget.findFirst({
        where: {
          participantId: auth.participantId,
          status: 'PENDING',
          request: {
            expiresAt: { gt: now },
          },
        },
        orderBy: { createdAt: 'desc' },
        select: {
          requestId: true,
          pushModeSent: true,
          createdAt: true,
          request: {
            select: {
              id: true,
              requestedByName: true,
              createdAt: true,
              expiresAt: true,
            },
          },
        },
      }),
    ]);

    if (!participant) {
      return NextResponse.json(
        { error: 'Participante no encontrado' },
        { status: 404 }
      );
    }

    const currentDevice = auth.deviceId
      ? devices.find((d) => d.id === auth.deviceId)
      : deviceUid
        ? devices.find((d) => d.deviceUid === deviceUid)
        : devices[0];

    const sharingEnabled = currentDevice
      ? currentDevice.locationSharingEnabled
      : devices.some((d) => d.locationSharingEnabled);

    return NextResponse.json({
      participant,
      sharingEnabled,
      pendingRequest: pendingTarget
        ? {
            requestId: pendingTarget.requestId,
            requestedByName: pendingTarget.request.requestedByName,
            pushModeSent: pendingTarget.pushModeSent,
            createdAt: pendingTarget.request.createdAt,
            expiresAt: pendingTarget.request.expiresAt,
          }
        : null,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al consultar solicitudes de ubicación pendientes',
      500
    );
  }
}
