import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { validateAndStoreFile } from '@/lib/paymentService';
import {
  BUDGET_CURRENCIES,
  computeBaseAmount,
  TRANSACTION_STATUSES,
} from '@/lib/budget';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const requestedEventId = searchParams.get('eventId');
  const type = searchParams.get('type');
  const status = searchParams.get('status');
  const nodeId = searchParams.get('nodeId');
  const search = searchParams.get('search')?.trim();

  try {
    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      requestedEventId
    );
    if (forbidden || !eventId) {
      return NextResponse.json({ error: 'Sin acceso al evento' }, { status: 403 });
    }

    if (!getEventPermissions(user, eventId).canView) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    const where: Prisma.BudgetTransactionWhereInput = { eventId };
    if (type === 'INCOME' || type === 'EXPENSE') where.type = type;
    if (status && status !== 'ALL') where.status = status;
    if (nodeId) where.nodeId = nodeId;
    if (search) {
      where.OR = [
        { description: { contains: search, mode: 'insensitive' } },
        { counterparty: { contains: search, mode: 'insensitive' } },
        { documentNumber: { contains: search, mode: 'insensitive' } },
      ];
    }

    const transactions = await prisma.budgetTransaction.findMany({
      where,
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      include: {
        node: { select: { id: true, code: true, name: true, kind: true } },
        createdBy: { select: { id: true, name: true } },
        cashAdvance: { select: { id: true, code: true, title: true } },
      },
      take: 300,
    });

    return NextResponse.json({ transactions });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al listar movimientos presupuestarios');
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    let payload: Record<string, string | null> = {};
    let receiptFile: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      for (const [key, val] of form.entries()) {
        if (key === 'receipt' && val instanceof File && val.size > 0) {
          receiptFile = val;
        } else if (typeof val === 'string') {
          payload[key] = val;
        }
      }
    } else {
      payload = (await req.json()) as Record<string, string | null>;
    }

    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      payload.eventId
    );
    if (forbidden || !eventId) {
      return NextResponse.json({ error: 'Sin acceso al evento' }, { status: 403 });
    }

    const perms = getEventPermissions(user, eventId);
    if (!perms.canManageFinance) {
      return NextResponse.json(
        { error: 'No tienes permisos para registrar movimientos' },
        { status: 403 }
      );
    }

    const type = (payload.type || 'EXPENSE').toUpperCase();
    if (type !== 'INCOME' && type !== 'EXPENSE') {
      return NextResponse.json({ error: 'Tipo inválido' }, { status: 400 });
    }

    const description = payload.description?.trim();
    if (!description) {
      return NextResponse.json(
        { error: 'La descripción es obligatoria' },
        { status: 400 }
      );
    }

    const originalAmount = Number(payload.originalAmount);
    if (!Number.isFinite(originalAmount) || originalAmount <= 0) {
      return NextResponse.json(
        { error: 'El monto debe ser mayor a 0' },
        { status: 400 }
      );
    }

    const currency = (payload.currency || 'USD').toUpperCase();
    if (!BUDGET_CURRENCIES.includes(currency as 'USD' | 'CLP')) {
      return NextResponse.json({ error: 'Moneda inválida' }, { status: 400 });
    }

    const activeVersion =
      (payload.versionId
        ? await prisma.budgetVersion.findFirst({
            where: { id: payload.versionId, eventId },
            select: { id: true, baseCurrency: true },
          })
        : null) ||
      (await prisma.budgetVersion.findFirst({
        where: { eventId, isActive: true },
        select: { id: true, baseCurrency: true },
      }));

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { currency: true },
    });

    const baseCurrency = activeVersion?.baseCurrency || event?.currency || 'USD';
    let baseAmount: number;
    let effectiveRate: number;
    try {
      const computed = computeBaseAmount(
        originalAmount,
        currency,
        baseCurrency,
        payload.exchangeRate ? Number(payload.exchangeRate) : null
      );
      baseAmount = computed.baseAmount;
      effectiveRate = computed.effectiveRate;
    } catch (err: unknown) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Tipo de cambio inválido' },
        { status: 400 }
      );
    }

    const rawNodeId = payload.nodeId?.trim() || null;
    if (rawNodeId) {
      const targetNode = await prisma.budgetNode.findFirst({
        where: { id: rawNodeId, version: { eventId } },
        select: { id: true },
      });
      if (!targetNode) {
        return NextResponse.json(
          { error: 'La partida presupuestaria no pertenece a este evento' },
          { status: 400 }
        );
      }
    }

    const status = (payload.status || 'APROBADO').toUpperCase();
    if (!TRANSACTION_STATUSES.includes(status as (typeof TRANSACTION_STATUSES)[number])) {
      return NextResponse.json({ error: 'Estado inválido' }, { status: 400 });
    }

    let receiptUrl: string | null = null;
    let receiptName: string | null = null;
    if (receiptFile) {
      const stored = await validateAndStoreFile(prisma, eventId, receiptFile, 'receipt');
      receiptUrl = stored.url;
      receiptName = stored.fileName;
    }

    const isApproved = status === 'APROBADO' || status === 'CERRADO';

    const created = await prisma.budgetTransaction.create({
      data: {
        eventId,
        versionId: activeVersion?.id || null,
        nodeId: rawNodeId,
        type,
        status,
        date: payload.date ? new Date(payload.date) : new Date(),
        description,
        counterparty: payload.counterparty?.trim() || null,
        documentType: payload.documentType?.trim() || null,
        documentNumber: payload.documentNumber?.trim() || null,
        currency,
        originalAmount,
        exchangeRate: effectiveRate,
        baseAmount,
        receiptUrl,
        receiptName,
        notes: payload.notes?.trim() || null,
        createdById: user.id,
        approvedById: isApproved ? user.id : null,
        approvedAt: isApproved ? new Date() : null,
      },
      include: {
        node: { select: { id: true, code: true, name: true, kind: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ transaction: created }, { status: 201 });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al crear el movimiento');
  }
}
