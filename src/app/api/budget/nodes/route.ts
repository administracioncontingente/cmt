import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      versionId?: string;
      parentId?: string | null;
      kind?: string;
      code?: string | null;
      name?: string;
      description?: string | null;
      plannedAmount?: number;
      linksParticipantPayments?: boolean;
      sortOrder?: number;
    };

    if (!body.versionId || !body.name?.trim()) {
      return NextResponse.json(
        { error: 'versionId y name son obligatorios' },
        { status: 400 }
      );
    }

    const version = await prisma.budgetVersion.findUnique({
      where: { id: body.versionId },
      select: { id: true, eventId: true },
    });
    if (!version) {
      return NextResponse.json({ error: 'Versión no encontrada' }, { status: 404 });
    }

    const perms = getEventPermissions(user, version.eventId);
    if (!perms.canManageFinance) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    let level = 1;
    let kind = (body.kind || 'EXPENSE').toUpperCase();
    if (kind !== 'INCOME' && kind !== 'EXPENSE') {
      return NextResponse.json({ error: 'kind debe ser INCOME o EXPENSE' }, { status: 400 });
    }

    if (body.parentId) {
      const parent = await prisma.budgetNode.findUnique({
        where: { id: body.parentId },
        select: { id: true, versionId: true, level: true, kind: true },
      });
      if (!parent || parent.versionId !== version.id) {
        return NextResponse.json({ error: 'Nodo padre inválido' }, { status: 400 });
      }
      if (parent.level >= 3) {
        return NextResponse.json(
          { error: 'El presupuesto admite máximo 3 niveles' },
          { status: 400 }
        );
      }
      level = parent.level + 1;
      kind = parent.kind;
    }

    const node = await prisma.budgetNode.create({
      data: {
        versionId: version.id,
        parentId: body.parentId || null,
        level,
        kind,
        code: body.code?.trim() || null,
        name: body.name.trim(),
        description: body.description?.trim() || null,
        plannedAmount: level === 3 ? Number(body.plannedAmount || 0) : 0,
        linksParticipantPayments:
          level === 3 && kind === 'INCOME' ? Boolean(body.linksParticipantPayments) : false,
        sortOrder: Number(body.sortOrder || 0),
      },
    });

    return NextResponse.json({ node }, { status: 201 });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al crear partida presupuestaria');
  }
}
