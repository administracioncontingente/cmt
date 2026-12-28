import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { apiErrorResponse, parseOptionalDate } from '@/lib/apiUtils';

const ARRIVAL_STATUSES = [
  'PENDIENTE',
  'CONFIRMADO',
  'EN_TRANSITO',
  'LLEGO',
  'NO_APLICA',
] as const;

const DEPARTURE_STATUSES = [
  'PENDIENTE',
  'CONFIRMADO',
  'EN_TRANSITO',
  'SALIO',
  'NO_APLICA',
] as const;

const TRANSPORT_MODES = [
  'AVION',
  'BUS',
  'TREN',
  'AUTO',
  'BARCO',
  'TRANSFER_OFICIAL',
  'OTRO',
] as const;

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const requestedEventId = searchParams.get('eventId');
  const arrivalStatus = searchParams.get('arrivalStatus') || 'ALL';
  const transportMode = searchParams.get('transportMode') || 'ALL';
  const search = searchParams.get('search')?.trim() || '';
  const exportFormat = searchParams.get('export');
  const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(10, Number.parseInt(searchParams.get('pageSize') || '50', 10) || 50)
  );

  try {
    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      requestedEventId
    );
    if (forbidden || !eventId) {
      return NextResponse.json({ error: 'Sin acceso al evento' }, { status: 403 });
    }

    const perms = getEventPermissions(user, eventId);
    if (!perms.canView) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    const [
      event,
      activeParticipantsCount,
      arrivalGroups,
      departureGroups,
      transferCount,
      unitRows,
    ] = await Promise.all([
      prisma.event.findUnique({
        where: { id: eventId },
        select: { id: true, code: true, name: true },
      }),
      prisma.participant.count({
        where: { eventId, status: { not: 'RETIRADO' } },
      }),
      prisma.participantLogistics.groupBy({
        by: ['arrivalStatus'],
        where: { eventId, participant: { status: { not: 'RETIRADO' } } },
        _count: true,
      }),
      prisma.participantLogistics.groupBy({
        by: ['departureStatus'],
        where: { eventId, participant: { status: { not: 'RETIRADO' } } },
        _count: true,
      }),
      prisma.participantLogistics.count({
        where: {
          eventId,
          needsTransfer: true,
          participant: { status: { not: 'RETIRADO' } },
        },
      }),
      prisma.participant.findMany({
        where: { eventId, status: { not: 'RETIRADO' }, unitName: { not: null } },
        select: { unitName: true },
        distinct: ['unitName'],
        orderBy: { unitName: 'asc' },
      }),
    ]);

    if (!event) {
      return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 });
    }

    const arrMap: Record<string, number> = {};
    let arrEnrolled = 0;
    for (const g of arrivalGroups) {
      arrMap[g.arrivalStatus] = g._count;
      arrEnrolled += g._count;
    }
    const depMap: Record<string, number> = {};
    for (const g of departureGroups) {
      depMap[g.departureStatus] = g._count;
    }

    const arrivalsConfirmed =
      (arrMap.CONFIRMADO || 0) + (arrMap.EN_TRANSITO || 0) + (arrMap.LLEGO || 0);
    const departuresConfirmed =
      (depMap.CONFIRMADO || 0) + (depMap.EN_TRANSITO || 0) + (depMap.SALIO || 0);
    const arrivalsPending =
      (arrMap.PENDIENTE || 0) + Math.max(0, activeParticipantsCount - arrEnrolled);

    const where: Prisma.ParticipantWhereInput = {
      eventId,
      status: { not: 'RETIRADO' },
    };

    const andConditions: Prisma.ParticipantWhereInput[] = [];

    if (search) {
      andConditions.push({
        OR: [
          { rut: { contains: search, mode: 'insensitive' } },
          { firstName: { contains: search, mode: 'insensitive' } },
          { lastName: { contains: search, mode: 'insensitive' } },
          { unitName: { contains: search, mode: 'insensitive' } },
          {
            logistics: {
              is: {
                OR: [
                  { arrivalLocation: { contains: search, mode: 'insensitive' } },
                  { departureLocation: { contains: search, mode: 'insensitive' } },
                  { arrivalReference: { contains: search, mode: 'insensitive' } },
                  { departureReference: { contains: search, mode: 'insensitive' } },
                  { transferGroup: { contains: search, mode: 'insensitive' } },
                ],
              },
            },
          },
        ],
      });
    }

    if (arrivalStatus !== 'ALL') {
      if (arrivalStatus === 'PENDIENTE') {
        andConditions.push({
          OR: [
            { logistics: { is: null } },
            { logistics: { is: { arrivalStatus: 'PENDIENTE' } } },
          ],
        });
      } else {
        andConditions.push({
          logistics: { is: { arrivalStatus } },
        });
      }
    }

    if (transportMode !== 'ALL') {
      andConditions.push({
        logistics: {
          is: {
            OR: [
              { arrivalTransportMode: transportMode },
              { departureTransportMode: transportMode },
            ],
          },
        },
      });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    if (exportFormat === 'csv') {
      const exportRows = await prisma.participant.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        select: {
          rut: true,
          firstName: true,
          lastName: true,
          secondLastName: true,
          contingentRole: true,
          unitName: true,
          logistics: true,
        },
      });

      const esc = (v: string | null | undefined) =>
        `"${String(v ?? '').replace(/"/g, '""')}"`;

      const lines = [
        [
          'RUT',
          'Nombre Completo',
          'Rol',
          'Unidad',
          'Estado Llegada',
          'Medio Llegada',
          'Lugar Llegada',
          'Horario Llegada',
          'Empresa/Aerolínea Llegada',
          'N° Vuelo/Bus Llegada',
          'Estado Salida',
          'Medio Salida',
          'Lugar Salida',
          'Horario Salida',
          'Empresa/Aerolínea Salida',
          'N° Vuelo/Bus Salida',
          'Requiere Transfer',
          'Grupo Transfer',
          'Notas',
        ].join(','),
      ];

      for (const p of exportRows) {
        const l = p.logistics;
        lines.push(
          [
            esc(p.rut),
            esc(`${p.firstName} ${p.lastName} ${p.secondLastName || ''}`.trim()),
            esc(p.contingentRole),
            esc(p.unitName),
            esc(l?.arrivalStatus || 'PENDIENTE'),
            esc(l?.arrivalTransportMode),
            esc(l?.arrivalLocation),
            esc(l?.arrivalDateTime ? l.arrivalDateTime.toISOString() : ''),
            esc(l?.arrivalCarrier),
            esc(l?.arrivalReference),
            esc(l?.departureStatus || 'PENDIENTE'),
            esc(l?.departureTransportMode),
            esc(l?.departureLocation),
            esc(l?.departureDateTime ? l.departureDateTime.toISOString() : ''),
            esc(l?.departureCarrier),
            esc(l?.departureReference),
            esc(l?.needsTransfer ? 'SI' : 'NO'),
            esc(l?.transferGroup),
            esc(l?.notes),
          ].join(',')
        );
      }

      return new NextResponse(lines.join('\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="logistica_${event.code}.csv"`,
        },
      });
    }

    const [total, participants] = await Promise.all([
      prisma.participant.count({ where }),
      prisma.participant.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          rut: true,
          firstName: true,
          lastName: true,
          secondLastName: true,
          chosenName: true,
          contingentRole: true,
          unitName: true,
          logistics: true,
        },
      }),
    ]);

    return NextResponse.json({
      event,
      permissions: {
        canView: perms.canView,
        canManage: perms.canEditParticipants || perms.isEventAdmin || perms.canManageFinance,
      },
      units: unitRows.map((u) => u.unitName).filter(Boolean),
      summary: {
        activeParticipants: activeParticipantsCount,
        arrivalsConfirmed,
        arrivedCount: arrMap.LLEGO || 0,
        arrivalsPending,
        departuresConfirmed,
        needsTransferCount: transferCount,
        arrivalsPct:
          activeParticipantsCount > 0
            ? Math.round((arrivalsConfirmed / activeParticipantsCount) * 1000) / 10
            : 0,
      },
      participants,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al cargar logística');
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      typeof body.eventId === 'string' ? body.eventId : null
    );
    if (forbidden || !eventId) {
      return NextResponse.json({ error: 'Sin acceso al evento' }, { status: 403 });
    }

    const perms = getEventPermissions(user, eventId);
    if (!perms.canEditParticipants && !perms.isEventAdmin && !perms.canManageFinance) {
      return NextResponse.json(
        { error: 'No tienes permisos para gestionar logística' },
        { status: 403 }
      );
    }

    const action = typeof body.action === 'string' ? body.action : 'upsertParticipant';

    const arrivalStatus = String(body.arrivalStatus || 'PENDIENTE').toUpperCase();
    const departureStatus = String(body.departureStatus || 'PENDIENTE').toUpperCase();
    if (
      !ARRIVAL_STATUSES.includes(arrivalStatus as (typeof ARRIVAL_STATUSES)[number]) ||
      !DEPARTURE_STATUSES.includes(departureStatus as (typeof DEPARTURE_STATUSES)[number])
    ) {
      return NextResponse.json({ error: 'Estado logístico inválido' }, { status: 400 });
    }

    const arrivalMode = body.arrivalTransportMode
      ? String(body.arrivalTransportMode).toUpperCase()
      : null;
    const departureMode = body.departureTransportMode
      ? String(body.departureTransportMode).toUpperCase()
      : null;
    if (
      (arrivalMode && !TRANSPORT_MODES.includes(arrivalMode as (typeof TRANSPORT_MODES)[number])) ||
      (departureMode && !TRANSPORT_MODES.includes(departureMode as (typeof TRANSPORT_MODES)[number]))
    ) {
      return NextResponse.json({ error: 'Medio de transporte inválido' }, { status: 400 });
    }

    const arrivalDateTime = body.arrivalDateTime
      ? parseOptionalDate(String(body.arrivalDateTime))
      : null;
    const departureDateTime = body.departureDateTime
      ? parseOptionalDate(String(body.departureDateTime))
      : null;

    if (action === 'bulkAssignByUnit') {
      const unitName = typeof body.unitName === 'string' ? body.unitName.trim() : '';
      if (!unitName) {
        return NextResponse.json(
          { error: 'Selecciona una unidad para asignación masiva' },
          { status: 400 }
        );
      }

      const targetParticipants = await prisma.participant.findMany({
        where: { eventId, unitName, status: { not: 'RETIRADO' } },
        select: { id: true },
      });

      const sharedData = {
        eventId,
        arrivalStatus,
        arrivalTransportMode: arrivalMode,
        arrivalLocation: body.arrivalLocation ? String(body.arrivalLocation).trim() : null,
        arrivalDateTime,
        arrivalCarrier: body.arrivalCarrier ? String(body.arrivalCarrier).trim() : null,
        arrivalReference: body.arrivalReference ? String(body.arrivalReference).trim() : null,
        departureStatus,
        departureTransportMode: departureMode,
        departureLocation: body.departureLocation ? String(body.departureLocation).trim() : null,
        departureDateTime,
        departureCarrier: body.departureCarrier ? String(body.departureCarrier).trim() : null,
        departureReference: body.departureReference ? String(body.departureReference).trim() : null,
        needsTransfer: Boolean(body.needsTransfer),
        transferGroup: body.transferGroup ? String(body.transferGroup).trim() : null,
        notes: body.notes ? String(body.notes).trim() : null,
      };

      await Promise.all(
        targetParticipants.map((p) =>
          prisma.participantLogistics.upsert({
            where: { participantId: p.id },
            update: sharedData,
            create: { ...sharedData, participantId: p.id },
          })
        )
      );

      return NextResponse.json({ updatedCount: targetParticipants.length });
    }

    const participantId =
      typeof body.participantId === 'string' ? body.participantId.trim() : '';
    if (!participantId) {
      return NextResponse.json({ error: 'participantId requerido' }, { status: 400 });
    }
    const participant = await prisma.participant.findFirst({
      where: { id: participantId, eventId },
      select: { id: true },
    });
    if (!participant) {
      return NextResponse.json(
        { error: 'Participante no pertenece a este evento' },
        { status: 404 }
      );
    }

    const dataPayload = {
      eventId,
      arrivalStatus,
      arrivalTransportMode: arrivalMode,
      arrivalLocation: body.arrivalLocation ? String(body.arrivalLocation).trim() : null,
      arrivalDateTime,
      arrivalCarrier: body.arrivalCarrier ? String(body.arrivalCarrier).trim() : null,
      arrivalReference: body.arrivalReference ? String(body.arrivalReference).trim() : null,
      departureStatus,
      departureTransportMode: departureMode,
      departureLocation: body.departureLocation ? String(body.departureLocation).trim() : null,
      departureDateTime,
      departureCarrier: body.departureCarrier ? String(body.departureCarrier).trim() : null,
      departureReference: body.departureReference ? String(body.departureReference).trim() : null,
      needsTransfer: Boolean(body.needsTransfer),
      transferGroup: body.transferGroup ? String(body.transferGroup).trim() : null,
      notes: body.notes ? String(body.notes).trim() : null,
    };

    const logistics = await prisma.participantLogistics.upsert({
      where: { participantId: participant.id },
      update: dataPayload,
      create: { ...dataPayload, participantId: participant.id },
    });

    return NextResponse.json({ logistics });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al guardar logística');
  }
}
