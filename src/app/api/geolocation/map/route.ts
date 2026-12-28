import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { queryFilteredParticipantsForGeolocation } from '@/lib/participantQuery';
import { summarizeLocationRequest } from '@/lib/geolocationService';
import { apiErrorResponse } from '@/lib/apiUtils';
import type {
  GeolocationMapParticipantDTO,
  GeolocationMapResponseDTO,
  LocationTargetStatus,
} from '@/types/domain';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const paramEventId = searchParams.get('eventId');
    const { eventId: activeEventId, forbidden } = await resolveAuthorizedEventId(
      user,
      paramEventId
    );

    if (forbidden) {
      return NextResponse.json(
        { error: 'No tienes acceso a este evento' },
        { status: 403 }
      );
    }

    if (!activeEventId) {
      const emptyPayload: GeolocationMapResponseDTO = {
        event: null,
        summary: {
          totalFiltered: 0,
          withLocation: 0,
          withLinkedApp: 0,
          sharingEnabled: 0,
        },
        activeRequest: null,
        participants: [],
      };
      return NextResponse.json(emptyPayload);
    }

    const permissions = getEventPermissions(user, activeEventId);
    if (!permissions.canGeolocateParticipants) {
      return NextResponse.json(
        { error: 'No tienes permisos para geolocalizar participantes en este evento' },
        { status: 403 }
      );
    }

    const event = await prisma.event.findUnique({
      where: { id: activeEventId },
      select: {
        id: true,
        code: true,
        name: true,
        shortName: true,
      },
    });

    const participantIdParam = searchParams.get('participantId')?.trim() || '';
    const requestIdParam = searchParams.get('requestId')?.trim() || '';

    const participantsRaw = participantIdParam
      ? await prisma.participant.findMany({
          where: {
            id: participantIdParam,
            eventId: activeEventId,
          },
          select: {
            id: true,
            rut: true,
            firstName: true,
            lastName: true,
            secondLastName: true,
            chosenName: true,
            contingentRole: true,
            status: true,
            cupoCode: true,
            scoutGroup: true,
            scoutZone: true,
            unitName: true,
            patrolName: true,
            phone: true,
            email: true,
            lat: true,
            lon: true,
            timestamp: true,
            devices: {
              where: { isActive: true },
              orderBy: { lastSeenAt: 'desc' },
              select: {
                id: true,
                platform: true,
                pushProvider: true,
                locationSharingEnabled: true,
                permissionLevel: true,
                appVersion: true,
                deviceName: true,
                lastSeenAt: true,
              },
            },
          },
        })
      : await queryFilteredParticipantsForGeolocation({
          eventId: activeEventId,
          search: searchParams.get('search')?.trim() || '',
          role: searchParams.get('role')?.trim() || '',
          status: searchParams.get('status')?.trim() || '',
          health: searchParams.get('health')?.trim() || '',
          medical: searchParams.get('medical')?.trim().toUpperCase() || '',
        });

    const now = new Date();
    const requestRecord = requestIdParam
      ? await prisma.locationRequest.findFirst({
          where: {
            id: requestIdParam,
            eventId: activeEventId,
          },
          select: {
            id: true,
            expiresAt: true,
          },
        })
      : await prisma.locationRequest.findFirst({
          where: {
            eventId: activeEventId,
            expiresAt: { gt: now },
          },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            expiresAt: true,
          },
        });

    if (requestRecord && requestRecord.expiresAt <= now) {
      await prisma.locationRequestTarget.updateMany({
        where: {
          requestId: requestRecord.id,
          status: 'PENDING',
        },
        data: {
          status: 'EXPIRED',
        },
      });
    }

    const targetMap = new Map<
      string,
      {
        status: LocationTargetStatus;
        pushModeSent: string | null;
        respondedAt: Date | null;
        errorMessage: string | null;
      }
    >();

    if (requestRecord) {
      const targetRows = await prisma.locationRequestTarget.findMany({
        where: { requestId: requestRecord.id },
        select: {
          participantId: true,
          status: true,
          pushModeSent: true,
          respondedAt: true,
          errorMessage: true,
        },
      });
      for (const row of targetRows) {
        targetMap.set(row.participantId, {
          status: row.status as LocationTargetStatus,
          pushModeSent: row.pushModeSent,
          respondedAt: row.respondedAt,
          errorMessage: row.errorMessage,
        });
      }
    }

    const activeRequestSummary = requestRecord
      ? await summarizeLocationRequest(requestRecord.id)
      : null;

    let withLocation = 0;
    let withLinkedApp = 0;
    let sharingEnabledCount = 0;

    const participants: GeolocationMapParticipantDTO[] = participantsRaw.map((p) => {
      const hasCoords =
        typeof p.lat === 'number' &&
        Number.isFinite(p.lat) &&
        typeof p.lon === 'number' &&
        Number.isFinite(p.lon);
      if (hasCoords) withLocation += 1;

      const hasLinkedApp = p.devices.length > 0;
      if (hasLinkedApp) withLinkedApp += 1;

      const sharingEnabled = p.devices.some((d) => d.locationSharingEnabled);
      if (sharingEnabled) sharingEnabledCount += 1;

      const targetInfo = targetMap.get(p.id);

      return {
        id: p.id,
        rut: p.rut,
        firstName: p.firstName,
        lastName: p.lastName,
        secondLastName: p.secondLastName,
        chosenName: p.chosenName,
        contingentRole: p.contingentRole,
        status: p.status,
        cupoCode: p.cupoCode,
        scoutGroup: p.scoutGroup,
        scoutZone: p.scoutZone,
        unitName: p.unitName,
        patrolName: p.patrolName,
        phone: p.phone,
        email: p.email,
        lat: p.lat,
        lon: p.lon,
        timestamp: p.timestamp,
        hasLinkedApp,
        locationSharingEnabled: sharingEnabled,
        devices: p.devices.map((d) => ({
          id: d.id,
          platform: d.platform,
          pushProvider: d.pushProvider,
          locationSharingEnabled: d.locationSharingEnabled,
          permissionLevel: d.permissionLevel,
          appVersion: d.appVersion,
          deviceName: d.deviceName,
          lastSeenAt: d.lastSeenAt,
        })),
        targetStatus: targetInfo?.status ?? null,
        pushModeSent: targetInfo?.pushModeSent ?? null,
        respondedAt: targetInfo?.respondedAt ?? null,
        targetErrorMessage: targetInfo?.errorMessage ?? null,
      };
    });

    const payload: GeolocationMapResponseDTO = {
      event,
      summary: {
        totalFiltered: participants.length,
        withLocation,
        withLinkedApp,
        sharingEnabled: sharingEnabledCount,
      },
      activeRequest: activeRequestSummary,
      participants,
    };

    return NextResponse.json(payload);
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al obtener datos del mapa de geolocalización',
      500
    );
  }
}
