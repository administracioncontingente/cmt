import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { getCurrentUser, getEventPermissions, isValidEventRole } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { getRequestMeta, logAudit } from '@/lib/auditLog';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id: eventId } = await params;
  const permissions = getEventPermissions(user, eventId);

  if (!permissions.canView) {
    return NextResponse.json({ error: 'No tienes acceso a este evento' }, { status: 403 });
  }

  try {
    const memberships = await prisma.eventMembership.findMany({
      where: { eventId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return NextResponse.json({
      members: memberships,
      canManageTeam: permissions.isEventAdmin,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al obtener el equipo del evento', 500);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id: eventId } = await params;
  const permissions = getEventPermissions(user, eventId);

  if (!permissions.isEventAdmin) {
    return NextResponse.json(
      { error: 'Solo los administradores del evento o súper administradores pueden gestionar el equipo.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const { email, name, role, title, password } = body;

    if (typeof email !== 'string' || typeof role !== 'string' || !email.trim() || !role.trim()) {
      return NextResponse.json(
        { error: 'Email y rol requeridos' },
        { status: 400 }
      );
    }

    const normalizedRole = role.trim().toUpperCase();
    if (!isValidEventRole(normalizedRole)) {
      return NextResponse.json(
        { error: 'Rol de evento inválido' },
        { status: 400 }
      );
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true },
    });
    if (!event) {
      return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 });
    }

    const cleanEmail = email.toLowerCase().trim();

    // Buscar o crear usuario
    let targetUser = await prisma.user.findUnique({
      where: { email: cleanEmail },
    });

    if (!targetUser) {
      if (typeof password !== 'string' || password.trim().length < 6) {
        return NextResponse.json(
          { error: 'Para usuarios nuevos, la contraseña es obligatoria y debe tener al menos 6 caracteres' },
          { status: 400 }
        );
      }

      const hash = await bcrypt.hash(password, 10);
      targetUser = await prisma.user.create({
        data: {
          email: cleanEmail,
          name: typeof name === 'string' && name.trim() ? name.trim() : cleanEmail.split('@')[0],
          passwordHash: hash,
          role: 'USER',
        },
      });
    }

    const cleanTitle = typeof title === 'string' && title.trim() ? title.trim() : null;

    // Upsert membresía
    const membership = await prisma.eventMembership.upsert({
      where: {
        userId_eventId: {
          userId: targetUser.id,
          eventId,
        },
      },
      update: {
        role: normalizedRole,
        title: cleanTitle,
      },
      create: {
        userId: targetUser.id,
        eventId,
        role: normalizedRole,
        title: cleanTitle,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });

    const { ipAddress, userAgent } = getRequestMeta(req);
    await logAudit({
      eventId,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      action: 'CREATE',
      entityType: 'EventMembership',
      entityId: targetUser.id,
      source: 'UI',
      changes: {
        before: {},
        after: {
          targetEmail: targetUser.email,
          targetName: targetUser.name,
          role: normalizedRole,
          title: cleanTitle,
        },
      },
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      message: 'Miembro asignado exitosamente',
      membership,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al asignar miembro al equipo', 500);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id: eventId } = await params;
  const permissions = getEventPermissions(user, eventId);

  if (!permissions.isEventAdmin) {
    return NextResponse.json(
      { error: 'Solo los administradores del evento o súper administradores pueden editar usuarios.' },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as {
      userId?: string;
      name?: string;
      email?: string;
      role?: string;
      title?: string | null;
      password?: string;
      globalRole?: string;
    };

    const targetUserId = body.userId?.trim();
    if (!targetUserId) {
      return NextResponse.json({ error: 'ID de usuario requerido' }, { status: 400 });
    }

    const existingUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, email: true, role: true },
    });
    if (!existingUser) {
      return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
    }

    const cleanEmail = body.email?.trim().toLowerCase();
    if (cleanEmail && cleanEmail !== existingUser.email) {
      const emailTaken = await prisma.user.findUnique({
        where: { email: cleanEmail },
        select: { id: true },
      });
      if (emailTaken) {
        return NextResponse.json(
          { error: 'Ya existe otro usuario con ese correo electrónico' },
          { status: 409 }
        );
      }
    }

    let passwordHash: string | undefined;
    if (body.password && body.password.trim().length > 0) {
      if (body.password.trim().length < 6) {
        return NextResponse.json(
          { error: 'La contraseña debe tener al menos 6 caracteres' },
          { status: 400 }
        );
      }
      passwordHash = await bcrypt.hash(body.password.trim(), 10);
    }

    let normalizedGlobalRole: string | undefined;
    if (body.globalRole) {
      const candidate = body.globalRole.trim().toUpperCase();
      if (['USER', 'ADMIN', 'SUPER_ADMIN'].includes(candidate)) {
        if (
          (candidate === 'SUPER_ADMIN' || existingUser.role === 'SUPER_ADMIN') &&
          user.role !== 'SUPER_ADMIN'
        ) {
          return NextResponse.json(
            { error: 'Solo un SUPER_ADMIN puede cambiar roles de nivel SUPER_ADMIN' },
            { status: 403 }
          );
        }
        normalizedGlobalRole = candidate;
      }
    }

    let normalizedEventRole: string | undefined;
    if (body.role) {
      const candidate = body.role.trim().toUpperCase();
      if (!isValidEventRole(candidate)) {
        return NextResponse.json({ error: 'Rol de evento inválido' }, { status: 400 });
      }
      normalizedEventRole = candidate;
    }

    const cleanTitle =
      body.title !== undefined
        ? body.title && body.title.trim()
          ? body.title.trim()
          : null
        : undefined;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: targetUserId },
        data: {
          ...(body.name?.trim() ? { name: body.name.trim() } : {}),
          ...(cleanEmail ? { email: cleanEmail } : {}),
          ...(passwordHash ? { passwordHash } : {}),
          ...(normalizedGlobalRole ? { role: normalizedGlobalRole } : {}),
        },
      });

      if (normalizedEventRole !== undefined || cleanTitle !== undefined) {
        await tx.eventMembership.updateMany({
          where: { userId: targetUserId, eventId },
          data: {
            ...(normalizedEventRole !== undefined ? { role: normalizedEventRole } : {}),
            ...(cleanTitle !== undefined ? { title: cleanTitle } : {}),
          },
        });
      }
    });

    const { ipAddress, userAgent } = getRequestMeta(req);
    await logAudit({
      eventId,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      action: 'UPDATE',
      entityType: 'User',
      entityId: targetUserId,
      source: 'UI',
      changes: {
        before: {},
        after: {
          ...(normalizedEventRole !== undefined ? { eventRole: normalizedEventRole } : {}),
          ...(cleanTitle !== undefined ? { title: cleanTitle } : {}),
        },
      },
      ipAddress,
      userAgent,
    });

    return NextResponse.json({ message: 'Usuario actualizado exitosamente' });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar usuario del sistema', 500);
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

  const { id: eventId } = await params;
  const permissions = getEventPermissions(user, eventId);

  if (!permissions.isEventAdmin) {
    return NextResponse.json(
      { error: 'No tienes permisos para remover miembros de este evento.' },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');

    if (!userId) {
      return NextResponse.json({ error: 'ID de usuario requerido' }, { status: 400 });
    }

    if (userId === user.id) {
      return NextResponse.json(
        { error: 'No puedes removerte a ti mismo del equipo del evento.' },
        { status: 400 }
      );
    }

    await prisma.eventMembership.deleteMany({
      where: {
        userId,
        eventId,
      },
    });

    const { ipAddress, userAgent } = getRequestMeta(req);
    await logAudit({
      eventId,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      action: 'DELETE',
      entityType: 'EventMembership',
      entityId: userId,
      source: 'UI',
      changes: { before: { userId, eventId }, after: {} },
      ipAddress,
      userAgent,
    });

    return NextResponse.json({ message: 'Miembro removido del evento exitosamente' });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al remover miembro del evento', 500);
  }
}
