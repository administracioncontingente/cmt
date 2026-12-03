import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { computeBaseAmount, TRANSACTION_STATUSES } from '@/lib/budget';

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
    const existing = await prisma.budgetTransaction.findUnique({
      where: { id },
      include: { version: { select: { baseCurrency: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Movimiento no encontrado' }, { status: 404 });
    }

    const perms = getEventPermissions(user, existing.eventId);
    if (!perms.canManageFinance) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    const body = (await req.json()) as {
      status?: string;
      nodeId?: string | null;
      description?: string;
      counterparty?: string | null;
      documentType?: string | null;
      documentNumber?: string | null;
      currency?: string;
      originalAmount?: number;
      exchangeRate?: number;
      date?: string;
      notes?: string | null;
    };

    const data: Record<string, unknown> = {};

    if (body.status) {
      const nextStatus = body.status.toUpperCase();
      if (!TRANSACTION_STATUSES.includes(nextStatus as (typeof TRANSACTION_STATUSES)[number])) {
        return NextResponse.json({ error: 'Estado inválido' }, { status: 400 });
      }
      data.status = nextStatus;
      if ((nextStatus === 'APROBADO' || nextStatus === 'CERRADO') && !existing.approvedAt) {
        data.approvedById = user.id;
        data.approvedAt = new Date();
      }
    }

    if (body.nodeId !== undefined) data.nodeId = body.nodeId || null;
    if (body.description?.trim()) data.description = body.description.trim();
    if (body.counterparty !== undefined) data.counterparty = body.counterparty?.trim() || null;
    if (body.documentType !== undefined) data.documentType = body.documentType?.trim() || null;
    if (body.documentNumber !== undefined) data.documentNumber = body.documentNumber?.trim() || null;
    if (body.date) data.date = new Date(body.date);
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;

    if (
      body.originalAmount !== undefined ||
      body.currency !== undefined ||
      body.exchangeRate !== undefined
    ) {
      const orig =
        body.originalAmount !== undefined
          ? Number(body.originalAmount)
          : existing.originalAmount;
      const cur = (body.currency || existing.currency).toUpperCase();
      const rate =
        body.exchangeRate !== undefined
          ? Number(body.exchangeRate)
          : existing.exchangeRate;
      const baseCurrency = existing.version?.baseCurrency || 'USD';
      const { baseAmount, effectiveRate } = computeBaseAmount(
        orig,
        cur,
        baseCurrency,
        rate
      );
      data.currency = cur;
      data.originalAmount = orig;
      data.exchangeRate = effectiveRate;
      data.baseAmount = baseAmount;
    }

    const updated = await prisma.budgetTransaction.update({
      where: { id },
      data,
      include: {
        node: { select: { id: true, code: true, name: true, kind: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ transaction: updated });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar movimiento');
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
    const existing = await prisma.budgetTransaction.findUnique({
      where: { id },
      select: { id: true, eventId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Movimiento no encontrado' }, { status: 404 });
    }

    const perms = getEventPermissions(user, existing.eventId);
    if (!perms.canManageFinance) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    await prisma.budgetTransaction.delete({ where: { id } });
    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al eliminar movimiento');
  }
}
