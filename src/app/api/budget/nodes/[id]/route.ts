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
    const existing = await prisma.budgetNode.findUnique({
      where: { id },
      include: { version: { select: { eventId: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Partida no encontrada' }, { status: 404 });
    }

    const perms = getEventPermissions(user, existing.version.eventId);
    if (!perms.canManageFinance) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    const body = (await req.json()) as {
      code?: string | null;
      name?: string;
      description?: string | null;
      plannedAmount?: number;
      linksParticipantPayments?: boolean;
      sortOrder?: number;
    };

    const updated = await prisma.budgetNode.update({
      where: { id },
      data: {
        ...(body.code !== undefined ? { code: body.code?.trim() || null } : {}),
        ...(body.name?.trim() ? { name: body.name.trim() } : {}),
        ...(body.description !== undefined
          ? { description: body.description?.trim() || null }
          : {}),
        ...(body.plannedAmount !== undefined && existing.level === 3
          ? { plannedAmount: Math.max(0, Number(body.plannedAmount) || 0) }
          : {}),
        ...(body.linksParticipantPayments !== undefined &&
        existing.level === 3 &&
        existing.kind === 'INCOME'
          ? { linksParticipantPayments: Boolean(body.linksParticipantPayments) }
          : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: Number(body.sortOrder) || 0 } : {}),
      },
    });

    return NextResponse.json({ node: updated });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar partida presupuestaria');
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
    const existing = await prisma.budgetNode.findUnique({
      where: { id },
      include: { version: { select: { eventId: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Partida no encontrada' }, { status: 404 });
    }

    const perms = getEventPermissions(user, existing.version.eventId);
    if (!perms.canManageFinance) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    await prisma.budgetNode.delete({ where: { id } });
    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al eliminar partida presupuestaria');
  }
}
