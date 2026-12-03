import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const existing = await prisma.budgetVersion.findUnique({
      where: { id },
      select: { id: true, eventId: true, isActive: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Versión no encontrada' }, { status: 404 });
    }

    const perms = getEventPermissions(user, existing.eventId);
    if (!perms.canManageFinance) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    const body = (await req.json()) as {
      name?: string;
      description?: string | null;
      activate?: boolean;
    };

    if (body.activate) {
      if (!perms.isEventAdmin) {
        return NextResponse.json(
          {
            error:
              'Solo un Administrador del Evento o SuperAdmin puede definir el presupuesto vigente',
          },
          { status: 403 }
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        await tx.budgetVersion.updateMany({
          where: { eventId: existing.eventId, isActive: true },
          data: { isActive: false },
        });
        return tx.budgetVersion.update({
          where: { id },
          data: {
            isActive: true,
            activatedAt: new Date(),
            activatedById: user.id,
            ...(body.name?.trim() ? { name: body.name.trim() } : {}),
            ...(body.description !== undefined
              ? { description: body.description?.trim() || null }
              : {}),
          },
        });
      });

      return NextResponse.json({ version: updated });
    }

    const updated = await prisma.budgetVersion.update({
      where: { id },
      data: {
        ...(body.name?.trim() ? { name: body.name.trim() } : {}),
        ...(body.description !== undefined
          ? { description: body.description?.trim() || null }
          : {}),
      },
    });

    return NextResponse.json({ version: updated });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar la versión de presupuesto');
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const existing = await prisma.budgetVersion.findUnique({
      where: { id },
      select: { id: true, eventId: true, isActive: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Versión no encontrada' }, { status: 404 });
    }

    const perms = getEventPermissions(user, existing.eventId);
    if (!perms.isEventAdmin) {
      return NextResponse.json(
        { error: 'Solo un Administrador del Evento puede eliminar versiones' },
        { status: 403 }
      );
    }

    if (existing.isActive) {
      return NextResponse.json(
        {
          error:
            'No puedes eliminar el presupuesto vigente. Activa otra versión primero.',
        },
        { status: 400 }
      );
    }

    await prisma.budgetVersion.delete({ where: { id } });
    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al eliminar la versión de presupuesto');
  }
}
