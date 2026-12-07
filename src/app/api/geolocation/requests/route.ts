import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { queryFilteredParticipantsForGeolocation } from '@/lib/participantQuery';
import {
  dispatchLocationPushesForTargets,
  LOCATION_REQUEST_TTL_MS,
  summarizeLocationRequest,
  type ActiveParticipantDeviceRecord,
} from '@/lib/geolocationService';
import { apiErrorResponse } from '@/lib/apiUtils';

interface FilterPayload {
  search?: string;
  role?: string;
  status?: string;
  health?: string;
  medical?: string;
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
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
      { error: 'Datos de solicitud inválidos.' },
      { status: 400 }
    );
  }

  const body = rawBody as {
    eventId?: unknown;
    filters?: unknown;
    participantIds?: unknown;
    mode?: unknown;
  };

  try {
    const requestedEventId =
      typeof body.eventId === 'string' ? body.eventId : null;
    const { eventId: activeEventId, forbidden } = await resolveAuthorizedEventId(
      user,
      requestedEventId
    );

    if (forbidden) {
      return NextResponse.json(
        { error: 'No tienes acceso a este evento' },
        { status: 403 }
      );
    }

    if (!activeEventId) {
      return NextResponse.json(
        { error: 'Se requiere un evento activo para solicitar ubicación.' },
        { status: 400 }
      );
    }

    const permissions = getEventPermissions(user, activeEventId);
    if (!permissions.canGeolocateParticipants) {
      return NextResponse.json(
        { error: 'No tienes permisos para geolocalizar participantes en este evento.' },
        { status: 403 }
      );
    }

    const event = await prisma.event.findUnique({
      where: { id: activeEventId },
      select: { id: true, name: true, shortName: true },
    });

    const mode =
      body.mode === 'VISIBLE_PUSH' ? 'VISIBLE_PUSH' : 'SILENT_FIRST';

    const explicitIds = Array.isArray(body.participantIds)
      ? Array.from(
          new Set(
            body.participantIds
              .filter((id): id is string => typeof id === 'string')
              .map((id) => id.trim())
              .filter(Boolean)
          )
        )
      : [];

    const rawFilters =
      body.filters && typeof body.filters === 'object' && !Array.isArray(body.filters)
        ? (body.filters as Record<string, unknown>)
        : {};

    const filters: FilterPayload = {
      search: typeof rawFilters.search === 'string' ? rawFilters.search.trim() : '',
      role: typeof rawFilters.role === 'string' ? rawFilters.role.trim() : '',
      status: typeof rawFilters.status === 'string' ? rawFilters.status.trim() : '',
      health: typeof rawFilters.health === 'string' ? rawFilters.health.trim() : '',
      medical:
        typeof rawFilters.medical === 'string'
          ? rawFilters.medical.trim().toUpperCase()
          : '',
    };

    let targets: Array<{
      participantId: string;
      devices: ActiveParticipantDeviceRecord[];
    }> = [];

    if (explicitIds.length > 0) {
      const matched = await prisma.participant.findMany({
        where: {
          eventId: activeEventId,
          id: { in: explicitIds },
        },
        select: {
          id: true,
          devices: {
            where: { isActive: true },
            orderBy: { lastSeenAt: 'desc' },
            select: {
              id: true,
              platform: true,
              pushProvider: true,
              expoPushToken: true,
              webPushEndpoint: true,
              webPushP256dh: true,
              webPushAuth: true,
              locationSharingEnabled: true,
              permissionLevel: true,
            },
          },
        },
      });
      targets = matched.map((p) => ({
        participantId: p.id,
        devices: p.devices,
      }));
    } else {
      const filteredParticipants = await queryFilteredParticipantsForGeolocation({
        eventId: activeEventId,
        search: filters.search,
        role: filters.role,
        status: filters.status,
        health: filters.health,
        medical: filters.medical,
      });
      targets = filteredParticipants.map((p) => ({
        participantId: p.id,
        devices: p.devices,
      }));
    }

    if (targets.length === 0) {
      return NextResponse.json(
        { error: 'No hay participantes en la selección o filtro actual.' },
        { status: 400 }
      );
    }

    const expiresAt = new Date(Date.now() + LOCATION_REQUEST_TTL_MS);

    const createdRequest = await prisma.locationRequest.create({
      data: {
        eventId: activeEventId,
        requestedById: user.id,
        requestedByName: user.name || user.email,
        mode,
        filterJson:
          explicitIds.length > 0
            ? JSON.stringify({ participantIds: explicitIds })
            : JSON.stringify(filters),
        totalTargets: targets.length,
        expiresAt,
      },
    });

    await prisma.locationRequestTarget.createMany({
      data: targets.map((t) => ({
        requestId: createdRequest.id,
        participantId: t.participantId,
        status: 'PENDING',
      })),
    });

    const { linkedTargets } = await dispatchLocationPushesForTargets({
      requestId: createdRequest.id,
      eventName: event?.shortName || event?.name || 'AGSCH',
      mode,
      targets,
    });

    await prisma.locationRequest.update({
      where: { id: createdRequest.id },
      data: { linkedTargets },
    });

    const summary = await summarizeLocationRequest(createdRequest.id);

    return NextResponse.json(
      {
        success: true,
        request: summary,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al enviar solicitud on-demand de geolocalización',
      500
    );
  }
}
