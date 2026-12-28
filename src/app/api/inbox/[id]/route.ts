import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { fetchGoogleThreadLive } from '@/lib/googleWorkspace';
import { ingestEmailMessage } from '@/lib/inboxSync';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const message = await prisma.emailMessage.findUnique({
      where: { id },
      include: {
        participant: true,
        ticket: {
          include: {
            assignedTo: { select: { id: true, name: true, email: true } },
            comments: true,
          },
        },
      },
    });

    if (!message || message.deletedAt) {
      return NextResponse.json({ error: 'Mensaje no encontrado' }, { status: 404 });
    }

    if (!getEventPermissions(user, message.eventId).canView) {
      return NextResponse.json(
        { error: 'No tienes permisos para ver este mensaje' },
        { status: 403 }
      );
    }

    let liveFromGmail = false;
    let liveError: string | null = null;
    let threadMessages: unknown[] = [];

    const dbThread = message.googleThreadId
      ? await prisma.emailMessage.findMany({
          where: {
            eventId: message.eventId,
            googleThreadId: message.googleThreadId,
            deletedAt: null,
          },
          orderBy: { date: 'asc' },
        })
      : [message];

    const needsBodyHydration =
      Boolean(message.googleThreadId && !message.googleThreadId.startsWith('thread_')) &&
      (dbThread.length === 0 || dbThread.some((m) => !m.bodyText && !m.bodyHtml));

    if (needsBodyHydration && message.googleThreadId) {
      try {
        const live = await fetchGoogleThreadLive(
          message.eventId,
          message.googleThreadId
        );
        // Persist fetched bodies & SENT replies in DB so future opens don't hit Gmail
        await Promise.all(
          live.messages.map((lm) =>
            ingestEmailMessage(message.eventId, message.accountId || null, {
              googleMessageId: lm.googleMessageId,
              googleThreadId: lm.googleThreadId,
              senderEmail: lm.senderEmail,
              senderName: lm.senderName,
              recipientEmail: lm.recipientEmail,
              subject: lm.subject,
              snippet: lm.snippet,
              bodyText: lm.bodyText,
              date: lm.date,
              hasAttachments: lm.hasAttachments,
              labels: lm.labels ? (JSON.parse(lm.labels) as string[]) : undefined,
            })
          )
        );
        threadMessages = live.messages;
        liveFromGmail = true;
      } catch (err: unknown) {
        liveError =
          err instanceof Error
            ? err.message
            : 'No se pudo cargar el hilo en vivo desde Gmail';
      }
    }

    if (!liveFromGmail) {
      threadMessages = (dbThread.length > 0 ? dbThread : [message]).map((m) => ({
        ...m,
        isSent: m.labels ? m.labels.includes('"SENT"') : false,
      }));
    }

    const gmailUrl = message.googleThreadId
      ? `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(message.googleThreadId)}`
      : null;

    return NextResponse.json({
      message,
      threadMessages,
      liveFromGmail,
      liveError,
      gmailUrl,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al obtener el mensaje');
  }
}

// PUT /api/inbox/[id] -> Actualizar asociación manual a participante o ticket existente
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const existingMessage = await prisma.emailMessage.findUnique({
      where: { id },
      select: {
        id: true,
        eventId: true,
        googleThreadId: true,
        subject: true,
        senderEmail: true,
        participantId: true,
        ticketId: true,
      },
    });

    if (!existingMessage) {
      return NextResponse.json({ error: 'Mensaje no encontrado' }, { status: 404 });
    }

    if (!getEventPermissions(user, existingMessage.eventId).canManageCrm) {
      return NextResponse.json(
        { error: 'No tienes permisos para asociar mensajes en este evento' },
        { status: 403 }
      );
    }

    const rawBody = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: 'Cuerpo JSON inválido' }, { status: 400 });
    }

    const hasParticipantField = 'participantId' in rawBody;
    const hasTicketField = 'ticketId' in rawBody;

    if (!hasParticipantField && !hasTicketField) {
      return NextResponse.json(
        { error: 'Debes indicar participantId o ticketId' },
        { status: 400 }
      );
    }

    const requestedParticipantId =
      hasParticipantField &&
      typeof rawBody.participantId === 'string' &&
      rawBody.participantId.trim()
        ? rawBody.participantId.trim()
        : null;

    if (hasParticipantField && requestedParticipantId) {
      const participant = await prisma.participant.findUnique({
        where: { id: requestedParticipantId },
        select: { id: true, eventId: true },
      });

      if (!participant) {
        return NextResponse.json(
          { error: 'Participante no encontrado' },
          { status: 404 }
        );
      }

      if (participant.eventId !== existingMessage.eventId) {
        return NextResponse.json(
          { error: 'El participante no pertenece al evento del mensaje' },
          { status: 400 }
        );
      }
    }

    const requestedTicketId =
      hasTicketField &&
      typeof rawBody.ticketId === 'string' &&
      rawBody.ticketId.trim()
        ? rawBody.ticketId.trim()
        : null;

    let targetIncident: {
      id: string;
      eventId: string;
      ticketNumber: string;
      title: string;
      participantId: string | null;
    } | null = null;

    if (hasTicketField && requestedTicketId) {
      targetIncident = await prisma.incident.findUnique({
        where: { id: requestedTicketId },
        select: {
          id: true,
          eventId: true,
          ticketNumber: true,
          title: true,
          participantId: true,
        },
      });

      if (!targetIncident) {
        return NextResponse.json(
          { error: 'Incidencia no encontrada' },
          { status: 404 }
        );
      }

      if (targetIncident.eventId !== existingMessage.eventId) {
        return NextResponse.json(
          { error: 'La incidencia no pertenece al evento del mensaje' },
          { status: 400 }
        );
      }
    }

    const inheritedParticipantId =
      !hasParticipantField &&
      !existingMessage.participantId &&
      targetIncident?.participantId
        ? targetIncident.participantId
        : null;

    const updated = await prisma.$transaction(async (tx) => {
      const primaryData: Prisma.EmailMessageUncheckedUpdateInput = {};
      if (hasParticipantField) {
        primaryData.participantId = requestedParticipantId;
        primaryData.matchMethod = requestedParticipantId ? 'MANUAL' : null;
      } else if (inheritedParticipantId) {
        primaryData.participantId = inheritedParticipantId;
        primaryData.matchMethod = 'MANUAL';
      }
      if (hasTicketField) {
        primaryData.ticketId = requestedTicketId;
      }

      const updatedMsg = await tx.emailMessage.update({
        where: { id },
        data: primaryData,
        include: {
          participant: {
            select: {
              id: true,
              rut: true,
              firstName: true,
              lastName: true,
              secondLastName: true,
              chosenName: true,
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

      if (existingMessage.googleThreadId) {
        const siblingData: Prisma.EmailMessageUncheckedUpdateManyInput = {};
        if (hasParticipantField) {
          siblingData.participantId = requestedParticipantId;
          siblingData.matchMethod = requestedParticipantId ? 'THREAD_INHERIT' : null;
        }
        if (hasTicketField) {
          siblingData.ticketId = requestedTicketId;
        }

        if (hasParticipantField || hasTicketField) {
          await tx.emailMessage.updateMany({
            where: {
              eventId: existingMessage.eventId,
              googleThreadId: existingMessage.googleThreadId,
              id: { not: id },
            },
            data: siblingData,
          });
        }

        if (inheritedParticipantId) {
          await tx.emailMessage.updateMany({
            where: {
              eventId: existingMessage.eventId,
              googleThreadId: existingMessage.googleThreadId,
              participantId: null,
            },
            data: {
              participantId: inheritedParticipantId,
              matchMethod: 'THREAD_INHERIT',
            },
          });
        }
      }

      if (hasTicketField && requestedTicketId && requestedTicketId !== existingMessage.ticketId) {
        await tx.incidentComment.create({
          data: {
            incidentId: requestedTicketId,
            userId: user.id,
            authorName: user.name,
            content: `Hilo de correo "${existingMessage.subject}" (${existingMessage.senderEmail}) vinculado manualmente a este ticket.`,
            isInternal: true,
          },
        });
      }

      if (
        hasTicketField &&
        existingMessage.ticketId &&
        existingMessage.ticketId !== requestedTicketId
      ) {
        await tx.incidentComment.create({
          data: {
            incidentId: existingMessage.ticketId,
            userId: user.id,
            authorName: user.name,
            content: `Hilo de correo "${existingMessage.subject}" (${existingMessage.senderEmail}) desvinculado de este ticket.`,
            isInternal: true,
          },
        });
      }

      return updatedMsg;
    });

    const responseMessage =
      hasTicketField && !hasParticipantField
        ? targetIncident
          ? `Hilo vinculado al ticket ${targetIncident.ticketNumber} exitosamente`
          : 'Ticket desvinculado del hilo'
        : requestedParticipantId
          ? 'Mensaje asociado al participante exitosamente'
          : 'Asociación removida';

    return NextResponse.json({
      message: responseMessage,
      updated,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar asociación del mensaje');
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const existingMessage = await prisma.emailMessage.findUnique({
      where: { id },
      select: { id: true, eventId: true, googleThreadId: true, deletedAt: true },
    });

    if (!existingMessage || existingMessage.deletedAt) {
      return NextResponse.json({ error: 'Mensaje no encontrado' }, { status: 404 });
    }

    const perms = getEventPermissions(user, existingMessage.eventId);
    if (!perms.canManageCrm && !perms.isEventAdmin) {
      return NextResponse.json(
        { error: 'No tienes permisos para eliminar hilos de correo' },
        { status: 403 }
      );
    }

    const now = new Date();
    const result = existingMessage.googleThreadId
      ? await prisma.emailMessage.updateMany({
          where: {
            eventId: existingMessage.eventId,
            googleThreadId: existingMessage.googleThreadId,
            deletedAt: null,
          },
          data: { deletedAt: now },
        })
      : await prisma.emailMessage.updateMany({
          where: { id, deletedAt: null },
          data: { deletedAt: now },
        });

    return NextResponse.json({
      ok: true,
      deletedCount: result.count,
      message: 'Hilo de correo eliminado de la base de datos',
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al eliminar el hilo de correo');
  }
}
