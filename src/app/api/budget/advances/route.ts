import { NextRequest, NextResponse } from 'next/server';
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
  CASH_ADVANCE_STATUSES,
  computeBaseAmount,
} from '@/lib/budget';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const requestedEventId = searchParams.get('eventId');
  const status = searchParams.get('status');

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

    const advances = await prisma.cashAdvance.findMany({
      where: {
        eventId,
        ...(status && status !== 'ALL' ? { status } : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      include: {
        createdBy: { select: { id: true, name: true } },
        items: {
          orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
          include: {
            node: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    const enriched = advances.map((adv) => {
      const renderedOriginal = adv.items
        .filter((i) => i.status !== 'RECHAZADO')
        .reduce((s, i) => s + Number(i.originalAmount || 0), 0);
      const renderedBase = adv.items
        .filter((i) => i.status !== 'RECHAZADO')
        .reduce((s, i) => s + Number(i.baseAmount || 0), 0);
      const approvedBase = adv.items
        .filter((i) => i.status === 'APROBADO')
        .reduce((s, i) => s + Number(i.baseAmount || 0), 0);

      return {
        ...adv,
        renderedOriginal,
        renderedBase,
        approvedBase,
        balanceBase:
          Number(adv.baseAmount || 0) -
          renderedBase -
          Number(adv.returnedAmount || 0) +
          Number(adv.reimbursedAmount || 0),
      };
    });

    return NextResponse.json({ advances: enriched });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al listar fondos por rendir');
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
        { error: 'No tienes permisos para crear fondos por rendir' },
        { status: 403 }
      );
    }

    const title = payload.title?.trim();
    const recipientName = payload.recipientName?.trim();
    if (!title || !recipientName) {
      return NextResponse.json(
        { error: 'Motivo y responsable son obligatorios' },
        { status: 400 }
      );
    }

    const requestedAmount = Number(payload.requestedAmount);
    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
      return NextResponse.json(
        { error: 'El monto solicitado debe ser mayor a 0' },
        { status: 400 }
      );
    }

    const currency = (payload.currency || 'CLP').toUpperCase();
    if (!BUDGET_CURRENCIES.includes(currency as 'USD' | 'CLP')) {
      return NextResponse.json({ error: 'Moneda inválida' }, { status: 400 });
    }

    const status = (payload.status || 'SOLICITADO').toUpperCase();
    if (!CASH_ADVANCE_STATUSES.includes(status as (typeof CASH_ADVANCE_STATUSES)[number])) {
      return NextResponse.json({ error: 'Estado inválido' }, { status: 400 });
    }

    const activeVersion = await prisma.budgetVersion.findFirst({
      where: { eventId, isActive: true },
      select: { id: true, baseCurrency: true },
    });
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { currency: true },
    });

    const baseCurrency = activeVersion?.baseCurrency || event?.currency || 'USD';
    const { baseAmount, effectiveRate } = computeBaseAmount(
      requestedAmount,
      currency,
      baseCurrency,
      payload.exchangeRate ? Number(payload.exchangeRate) : null
    );

    let deliveryReceiptUrl: string | null = null;
    if (receiptFile) {
      const stored = await validateAndStoreFile(prisma, eventId, receiptFile, 'receipt');
      deliveryReceiptUrl = stored.url;
    }

    const existingCount = await prisma.cashAdvance.count({ where: { eventId } });
    const code = `FXR-${String(existingCount + 1).padStart(4, '0')}`;
    const isApproved =
      status === 'APROBADO' ||
      status === 'ENTREGADO' ||
      status === 'RENDIDO' ||
      status === 'CERRADO';

    const created = await prisma.cashAdvance.create({
      data: {
        eventId,
        versionId: activeVersion?.id || null,
        code,
        title,
        recipientName,
        recipientEmail: payload.recipientEmail?.trim() || null,
        status,
        currency,
        requestedAmount,
        exchangeRate: effectiveRate,
        baseAmount,
        deliveredAt:
          status === 'ENTREGADO' || status === 'RENDIDO' || status === 'CERRADO'
            ? new Date()
            : null,
        dueDate: payload.dueDate ? new Date(payload.dueDate) : null,
        deliveryReceiptUrl,
        notes: payload.notes?.trim() || null,
        createdById: user.id,
        approvedById: isApproved ? user.id : null,
        approvedAt: isApproved ? new Date() : null,
      },
      include: {
        items: true,
        createdBy: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ advance: created }, { status: 201 });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al crear fondo por rendir');
  }
}
