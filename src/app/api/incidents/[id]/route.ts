import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { fetchGoogleThreadLive, LiveThreadMessageDTO } from '@/lib/googleWorkspace';
import { ingestEmailMessage } from '@/lib/inboxSync';
import {
  isValidIncidentCategory,
  isValidIncidentPriority,
  isValidIncidentStatus,
} from '@/lib/incidents';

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
    const incident = await prisma.incident.findUnique({
      where: { id },
      include: {
        participant: {
          include: {
            plan: true,
            payments: { take: 5, orderBy: { paymentDate: 'desc' } },
            medicalRecord: {
              select: {
                completionStatus: true,
                bloodType: true,
                hasSevereAllergies: true,
                carriesEpiPen: true,
              },
            },
          },
        },
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
        createdBy: {
          select: { id: true, name: true, email: true },
        },
        supervisor: {
          select: { id: true, name: true, email: true },
        },
        messages: {
          orderBy: { date: 'asc' },
        },
        comments: {
          orderBy: { createdAt: 'asc' },
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });

    if (!incident) {
      return NextResponse.json({ error: 'Incidencia no encontrada' }, { status: 404 });
    }

    if (!getEventPermissions(user, incident.eventId).canView) {
      return NextResponse.json(
        { error: 'No tienes permisos para ver esta incidencia' },
        { status: 403 }
      );
    }

    // Only fetch from Gmail for threads that don't yet have stored bodies in DB
    const threadIdsNeedingHydration = Array.from(
      new Set(
        incident.messages
          .filter((m) => !m.bodyText && !m.bodyHtml)
          .map((m) => m.googleThreadId?.trim())
          .filter((tid): tid is string => Boolean(tid && !tid.startsWith('thread_')))
      )
    );

    let mergedMessages: Array<Record<string, unknown>> = incident.messages.map((m) => ({
      ...m,
      isSent: m.labels ? m.labels.includes('"SENT"') : false,
    }));

    if (threadIdsNeedingHydration.length > 0) {
      const liveResults = await Promise.allSettled(
        threadIdsNeedingHydration.map((tid) => fetchGoogleThreadLive(incident.eventId, tid))
      );

      const liveByThread = new Map<string, LiveThreadMessageDTO[]>();
      const persistOps: Promise<unknown>[] = [];
      liveResults.forEach((res, idx) => {
        if (res.status === 'fulfilled' && res.value.messages.length > 0) {
          liveByThread.set(threadIdsNeedingHydration[idx], res.value.messages);
          for (const lm of res.value.messages) {
            persistOps.push(
              ingestEmailMessage(incident.eventId, null, {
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
            );
          }
        }
      });
      if (persistOps.length > 0) {
        await Promise.allSettled(persistOps);
      }

      if (liveByThread.size > 0) {
        const seenKeys = new Set<string>();
        const combined: Array<Record<string, unknown>> = [];

        for (const liveMsgs of liveByThread.values()) {
          for (const lm of liveMsgs) {
            const key = lm.googleMessageId || lm.id;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              combined.push({ ...lm, ticketId: incident.id, eventId: incident.eventId });
            }
          }
        }

        for (const dbMsg of incident.messages) {
          const tid = dbMsg.googleThreadId?.trim();
          if (tid && liveByThread.has(tid)) continue;
          const key = dbMsg.googleMessageId || dbMsg.id;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            combined.push({
              ...dbMsg,
              isSent: dbMsg.labels ? dbMsg.labels.includes('"SENT"') : false,
            });
          }
        }

        combined.sort(
          (a, b) =>
            new Date(a.date as string | Date).getTime() -
            new Date(b.date as string | Date).getTime()
        );
        mergedMessages = combined;
      }
    }

    return NextResponse.json({
      incident: {
        ...incident,
        messages: mergedMessages,
      },
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al obtener la incidencia');
  }
}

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
    const existing = await prisma.incident.findUnique({
      where: { id },
      select: { id: true, eventId: true, supervisorId: true },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Incidencia no encontrada' }, { status: 404 });
    }

    if (!getEventPermissions(user, existing.eventId).canManageCrm) {
      return NextResponse.json(
        { error: 'No tienes permisos para actualizar esta incidencia' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      status?: unknown;
      priority?: unknown;
      category?: unknown;
      assignedToId?: unknown;
      supervisorId?: unknown;
      escalate?: unknown;
      escalatedReason?: unknown;
      resolutionNotes?: unknown;
    };

    const data: Prisma.IncidentUpdateInput = {};

    let validatedStatus: string | null = null;
    if (body.status !== undefined && body.status !== null && body.status !== '') {
      if (typeof body.status !== 'string' || !isValidIncidentStatus(body.status)) {
        return NextResponse.json(
          { error: 'Estado de incidencia inválido' },
          { status: 400 }
        );
      }
      validatedStatus = body.status;
      data.status = validatedStatus;
      data.resolvedAt =
        validatedStatus === 'RESUELTA' || validatedStatus === 'CERRADA'
          ? new Date()
          : null;
    }

    if (body.priority !== undefined && body.priority !== null && body.priority !== '') {
      if (typeof body.priority !== 'string' || !isValidIncidentPriority(body.priority)) {
        return NextResponse.json(
          { error: 'Prioridad de incidencia inválida' },
          { status: 400 }
        );
      }
      data.priority = body.priority;
    }

    if (body.category !== undefined && body.category !== null && body.category !== '') {
      if (typeof body.category !== 'string' || !isValidIncidentCategory(body.category)) {
        return NextResponse.json(
          { error: 'Categoría de incidencia inválida' },
          { status: 400 }
        );
      }
      data.category = body.category;
    }

    const findValidEventUser = async (rawId: unknown, errorMessage: string) => {
      if (typeof rawId !== 'string' || !rawId.trim()) return { user: null };
      const validUser = await prisma.user.findFirst({
        where: {
          id: rawId.trim(),
          OR: [
            { role: 'SUPER_ADMIN' },
            { memberships: { some: { eventId: existing.eventId } } },
          ],
        },
        select: { id: true, name: true },
      });
      if (!validUser) {
        return { error: NextResponse.json({ error: errorMessage }, { status: 400 }) };
      }
      return { user: validUser };
    };

    if (body.assignedToId !== undefined) {
      const res = await findValidEventUser(
        body.assignedToId,
        'El usuario asignado no tiene acceso a este evento'
      );
      if (res.error) return res.error;
      data.assignedTo = res.user ? { connect: { id: res.user.id } } : { disconnect: true };
    }

    let nextSupervisorId: string | null | undefined = undefined;
    let nextSupervisorName: string | null = null;
    if (body.supervisorId !== undefined) {
      const res = await findValidEventUser(
        body.supervisorId,
        'El supervisor seleccionado no tiene acceso a este evento'
      );
      if (res.error) return res.error;
      nextSupervisorId = res.user ? res.user.id : null;
      nextSupervisorName = res.user ? res.user.name : null;
      data.supervisor = res.user ? { connect: { id: res.user.id } } : { disconnect: true };
    }

    let escalationComment: string | null = null;
    if (body.escalate === true) {
      const targetSupervisorId =
        nextSupervisorId !== undefined ? nextSupervisorId : existing.supervisorId;
      if (!targetSupervisorId) {
        return NextResponse.json(
          { error: 'Debes definir un supervisor antes de escalar el ticket' },
          { status: 400 }
        );
      }
      let supervisorLabel = nextSupervisorName;
      if (!supervisorLabel) {
        const sup = await prisma.user.findUnique({
          where: { id: targetSupervisorId },
          select: { name: true },
        });
        supervisorLabel = sup?.name || 'Supervisor';
      }
      const reason =
        typeof body.escalatedReason === 'string' && body.escalatedReason.trim()
          ? body.escalatedReason.trim()
          : null;
      data.escalatedAt = new Date();
      data.escalatedReason = reason;
      escalationComment = `Ticket escalado al supervisor ${supervisorLabel} por ${user.name}.${
        reason ? ` Motivo: ${reason}` : ''
      }`;
    } else if (body.escalate === false) {
      data.escalatedAt = null;
      data.escalatedReason = null;
    }

    const resolutionNotesText =
      typeof body.resolutionNotes === 'string'
        ? body.resolutionNotes.trim()
        : body.resolutionNotes === null
          ? null
          : undefined;

    if (resolutionNotesText !== undefined) {
      data.resolutionNotes = resolutionNotesText;
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (validatedStatus) {
        await tx.incidentComment.create({
          data: {
            incidentId: id,
            userId: user.id,
            authorName: user.name,
            content: `Estado actualizado a "${validatedStatus}" por ${user.name}.${
              resolutionNotesText ? ` Notas: ${resolutionNotesText}` : ''
            }`,
            isInternal: true,
          },
        });
      }

      if (escalationComment) {
        await tx.incidentComment.create({
          data: {
            incidentId: id,
            userId: user.id,
            authorName: user.name,
            content: escalationComment,
            isInternal: true,
          },
        });
      }

      return tx.incident.update({
        where: { id },
        data,
        include: {
          participant: {
            select: {
              id: true,
              rut: true,
              firstName: true,
              lastName: true,
              contingentRole: true,
              unitName: true,
              cupoCode: true,
              email: true,
              phone: true,
            },
          },
          assignedTo: {
            select: { id: true, name: true, email: true },
          },
          createdBy: {
            select: { id: true, name: true, email: true },
          },
          supervisor: {
            select: { id: true, name: true, email: true },
          },
          messages: {
            orderBy: { date: 'asc' },
          },
          comments: {
            orderBy: { createdAt: 'asc' },
            include: {
              user: { select: { id: true, name: true, email: true } },
            },
          },
        },
      });
    });

    return NextResponse.json({
      message: 'Incidencia actualizada con éxito',
      incident: updated,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar la incidencia');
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
    const existing = await prisma.incident.findUnique({
      where: { id },
      select: { id: true, eventId: true, supervisorId: true },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Incidencia no encontrada' }, { status: 404 });
    }

    if (!getEventPermissions(user, existing.eventId).isEventAdmin) {
      return NextResponse.json(
        { error: 'Solo administradores del evento pueden eliminar incidencias' },
        { status: 403 }
      );
    }

    await prisma.incident.delete({ where: { id } });
    return NextResponse.json({ message: 'Incidencia eliminada con éxito' });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al eliminar la incidencia');
  }
}
