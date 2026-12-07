import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { authenticateParticipantOrDevice } from '@/lib/participantAuth';
import { validateCoordinates } from '@/lib/geolocationService';
import { apiErrorResponse, parseOptionalDate } from '@/lib/apiUtils';

export async function POST(req: NextRequest) {
  const auth = await authenticateParticipantOrDevice(req);
  if (!auth) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Solicitud JSON inválida.' },
      { status: 400 }
    );
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: 'Datos de ubicación inválidos.' },
      { status: 400 }
    );
  }

  const body = rawBody as {
    lat?: unknown;
    lon?: unknown;
    accuracy?: unknown;
    timestamp?: unknown;
    requestId?: unknown;
    deviceUid?: unknown;
  };

  const coordCheck = validateCoordinates(body.lat, body.lon);
  if (!coordCheck.valid) {
    return NextResponse.json({ error: coordCheck.error }, { status: 400 });
  }

  const accuracy =
    typeof body.accuracy === 'number' &&
    Number.isFinite(body.accuracy) &&
    body.accuracy >= 0
      ? body.accuracy
      : null;

  const now = new Date();
  let recordedAt = now;
  if (body.timestamp !== undefined && body.timestamp !== null && body.timestamp !== '') {
    const parsed = parseOptionalDate(body.timestamp);
    if (parsed) {
      const diffMs = parsed.getTime() - now.getTime();
      if (diffMs <= 5 * 60 * 1000 && diffMs >= -24 * 60 * 60 * 1000) {
        recordedAt = parsed;
      }
    }
  }

  const requestId =
    typeof body.requestId === 'string' && body.requestId.trim()
      ? body.requestId.trim()
      : null;
  const deviceUid =
    typeof body.deviceUid === 'string' && body.deviceUid.trim()
      ? body.deviceUid.trim()
      : null;

  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.participant.update({
        where: { id: auth.participantId },
        data: {
          lat: coordCheck.lat,
          lon: coordCheck.lon,
          timestamp: recordedAt,
        },
      });

      const openTargets = await tx.locationRequestTarget.findMany({
        where: {
          participantId: auth.participantId,
          status: { in: ['PENDING', 'NO_APP', 'SHARING_DISABLED'] },
          request: {
            expiresAt: { gt: now },
          },
        },
        select: {
          id: true,
          requestId: true,
        },
      });

      const affectedRequestIds = Array.from(
        new Set(
          [
            ...openTargets.map((t) => t.requestId),
            ...(requestId ? [requestId] : []),
          ].filter(Boolean)
        )
      );

      if (openTargets.length > 0) {
        await tx.locationRequestTarget.updateMany({
          where: {
            id: { in: openTargets.map((t) => t.id) },
          },
          data: {
            status: 'RESPONDED',
            respondedAt: now,
            lat: coordCheck.lat,
            lon: coordCheck.lon,
            accuracy,
          },
        });
      }

      if (requestId && !openTargets.some((t) => t.requestId === requestId)) {
        await tx.locationRequestTarget.updateMany({
          where: {
            requestId,
            participantId: auth.participantId,
            status: { in: ['PENDING', 'NO_APP', 'SHARING_DISABLED', 'EXPIRED'] },
          },
          data: {
            status: 'RESPONDED',
            respondedAt: now,
            lat: coordCheck.lat,
            lon: coordCheck.lon,
            accuracy,
          },
        });
      }

      for (const reqId of affectedRequestIds) {
        const respondedCount = await tx.locationRequestTarget.count({
          where: {
            requestId: reqId,
            status: 'RESPONDED',
          },
        });
        await tx.locationRequest
          .update({
            where: { id: reqId },
            data: { respondedCount },
          })
          .catch(() => undefined);
      }

      if (auth.deviceId) {
        await tx.participantDevice
          .update({
            where: { id: auth.deviceId },
            data: { lastSeenAt: now },
          })
          .catch(() => undefined);
      } else if (deviceUid) {
        await tx.participantDevice
          .updateMany({
            where: {
              deviceUid,
              participantId: { not: auth.participantId },
              isActive: true,
            },
            data: {
              isActive: false,
              tokenHash: null,
              tokenExpiresAt: null,
            },
          })
          .catch(() => undefined);

        await tx.participantDevice
          .upsert({
            where: {
              participantId_deviceUid: {
                participantId: auth.participantId,
                deviceUid,
              },
            },
            create: {
              participantId: auth.participantId,
              deviceUid,
              platform: 'WEB_PWA',
              pushProvider: 'NONE',
              locationSharingEnabled: true,
              permissionLevel: 'WHEN_IN_USE',
              lastSeenAt: now,
              isActive: true,
            },
            update: {
              lastSeenAt: now,
              isActive: true,
              locationSharingEnabled: true,
              permissionLevel: 'WHEN_IN_USE',
            },
          })
          .catch(() => undefined);
      }

      return { resolvedRequestIds: affectedRequestIds };
    });

    return NextResponse.json({
      success: true,
      lat: coordCheck.lat,
      lon: coordCheck.lon,
      timestamp: recordedAt.toISOString(),
      resolvedRequestIds: result.resolvedRequestIds,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al actualizar la ubicación del participante',
      500
    );
  }
}
