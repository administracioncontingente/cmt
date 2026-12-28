import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { seedSampleInboxMessages } from '@/lib/inboxSync';
import { syncGoogleInboxForEvent } from '@/lib/googleWorkspace';
import { apiErrorResponse } from '@/lib/apiUtils';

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
        { error: 'No tienes acceso al evento solicitado' },
        { status: 403 }
      );
    }

    if (!activeEventId) {
      return NextResponse.json({
        messages: [],
        count: 0,
        metrics: {
          total: 0,
          associated: 0,
          unassociated: 0,
          tickets: 0,
          noTickets: 0,
          totalThreads: 0,
          associatedThreads: 0,
          unassociatedThreads: 0,
          ticketThreads: 0,
          noTicketThreads: 0,
        },
      });
    }

    if (!getEventPermissions(user, activeEventId).canView) {
      return NextResponse.json(
        { error: 'No tienes permisos para ver el inbox de este evento' },
        { status: 403 }
      );
    }

    const participantId = searchParams.get('participantId');
    const filter = searchParams.get('filter'); // 'all', 'associated', 'unassociated', 'tickets', 'no-tickets'
    const search = searchParams.get('search')?.trim().toLowerCase() || '';

    const where: Prisma.EmailMessageWhereInput = {
      eventId: activeEventId,
      deletedAt: null,
    };

    if (participantId) {
      where.participantId = participantId;
    } else if (filter === 'associated') {
      where.participantId = { not: null };
    } else if (filter === 'unassociated') {
      where.participantId = null;
    } else if (filter === 'tickets') {
      where.ticketId = { not: null };
    } else if (filter === 'no-tickets') {
      where.ticketId = null;
    }

    if (search) {
      where.OR = [
        { subject: { contains: search, mode: 'insensitive' } },
        { senderEmail: { contains: search, mode: 'insensitive' } },
        { senderName: { contains: search, mode: 'insensitive' } },
        { googleThreadId: { contains: search, mode: 'insensitive' } },
        {
          participant: {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { rut: { contains: search, mode: 'insensitive' } },
            ],
          },
        },
      ];
    }

    const messages = await prisma.emailMessage.findMany({
      where,
      orderBy: { date: 'desc' },
      include: {
        participant: {
          select: {
            id: true,
            rut: true,
            firstName: true,
            lastName: true,
            secondLastName: true,
            chosenName: true,
            contingentRole: true,
            unitName: true,
            cupoCode: true,
          },
        },
        ticket: {
          select: {
            id: true,
            ticketNumber: true,
            title: true,
            status: true,
            priority: true,
            category: true,
          },
        },
      },
    });

    const metricRows = await prisma.emailMessage.findMany({
      where: { eventId: activeEventId, deletedAt: null },
      select: {
        id: true,
        googleThreadId: true,
        participantId: true,
        ticketId: true,
      },
    });

    const totalThreads = new Set<string>();
    const associatedThreads = new Set<string>();
    const unassociatedThreads = new Set<string>();
    const ticketThreads = new Set<string>();
    const noTicketThreads = new Set<string>();
    let associatedCount = 0;
    let unassociatedCount = 0;
    let ticketCount = 0;
    let noTicketCount = 0;

    for (const row of metricRows) {
      const threadKey = row.googleThreadId?.trim() || `msg:${row.id}`;
      totalThreads.add(threadKey);
      if (row.participantId) {
        associatedCount++;
        associatedThreads.add(threadKey);
      } else {
        unassociatedCount++;
        unassociatedThreads.add(threadKey);
      }
      if (row.ticketId) {
        ticketCount++;
        ticketThreads.add(threadKey);
      } else {
        noTicketCount++;
        noTicketThreads.add(threadKey);
      }
    }

    return NextResponse.json({
      messages,
      metrics: {
        total: metricRows.length,
        associated: associatedCount,
        unassociated: unassociatedCount,
        tickets: ticketCount,
        noTickets: noTicketCount,
        totalThreads: totalThreads.size,
        associatedThreads: associatedThreads.size,
        unassociatedThreads: unassociatedThreads.size,
        ticketThreads: ticketThreads.size,
        noTicketThreads: noTicketThreads.size,
      },
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al obtener mensajes del inbox');
  }
}

// POST /api/inbox -> Sincronizar o inyectar correos
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      eventId?: unknown;
      mode?: unknown;
      pageToken?: unknown;
    };
    const paramEventId =
      typeof body.eventId === 'string' && body.eventId.trim()
        ? body.eventId.trim()
        : undefined;
    const requestedMode =
      typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : 'auto';
    const pageToken =
      typeof body.pageToken === 'string' && body.pageToken.trim()
        ? body.pageToken.trim()
        : null;

    const { eventId: activeEventId, forbidden } = await resolveAuthorizedEventId(
      user,
      paramEventId
    );

    if (forbidden) {
      return NextResponse.json(
        { error: 'No tienes acceso al evento solicitado' },
        { status: 403 }
      );
    }

    if (!activeEventId) {
      return NextResponse.json(
        { error: 'No hay evento activo seleccionado' },
        { status: 400 }
      );
    }

    if (!getEventPermissions(user, activeEventId).canManageCrm) {
      return NextResponse.json(
        { error: 'No tienes permisos para sincronizar el inbox en este evento' },
        { status: 403 }
      );
    }

    if (requestedMode === 'sample') {
      const synced = await seedSampleInboxMessages(activeEventId);
      return NextResponse.json({
        mode: 'sample',
        message: `Muestra cargada. ${synced.length} correos de ejemplo procesados.`,
        syncedCount: synced.length,
        messages: synced,
      });
    }

    const connectedGoogle = await prisma.emailAccount.findFirst({
      where: { eventId: activeEventId, provider: 'GOOGLE' },
      select: { id: true, email: true },
    });

    if (connectedGoogle) {
      const result = await syncGoogleInboxForEvent(activeEventId, {
        maxResults: 50,
        pageToken,
      });
      return NextResponse.json({
        mode: 'google',
        accountEmail: result.accountEmail,
        message: `Gmail (${result.accountEmail}): ${result.syncedCount} correos nuevos, ${result.skippedCount} ya existentes.`,
        syncedCount: result.syncedCount,
        skippedCount: result.skippedCount,
        totalListed: result.totalListed,
        nextPageToken: result.nextPageToken,
        hasMore: result.hasMore,
      });
    }

    return NextResponse.json(
      {
        error:
          'No hay una cuenta de Google Workspace conectada para este evento. Conéctala en el panel superior o usa "Cargar Muestra".',
        needsConnection: true,
      },
      { status: 400 }
    );
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al sincronizar el inbox');
  }
}
