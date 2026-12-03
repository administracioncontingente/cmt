import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { validateAndStoreFile } from '@/lib/paymentService';
import {
  BUDGET_CURRENCIES,
  CASH_ADVANCE_STATUSES,
  computeBaseAmount,
} from '@/lib/budget';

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
    const existing = await prisma.cashAdvance.findUnique({
      where: { id },
      include: { version: { select: { baseCurrency: true } } },
    });
    if (!existing) {
      return NextResponse.json(
        { error: 'Fondo por rendir no encontrado' },
        { status: 404 }
      );
    }

    const perms = getEventPermissions(user, existing.eventId);
    if (!perms.canManageFinance) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    const contentType = req.headers.get('content-type') || '';
    let payload: Record<string, unknown> = {};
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
      payload = (await req.json()) as Record<string, unknown>;
    }

    const baseCurrency = existing.version?.baseCurrency || 'USD';
    const action = typeof payload.action === 'string' ? payload.action : 'updateAdvance';

    if (action === 'addItem') {
      const description = String(payload.description || '').trim();
      const originalAmount = Number(payload.originalAmount);
      if (!description || !Number.isFinite(originalAmount) || originalAmount <= 0) {
        return NextResponse.json(
          { error: 'Descripción y monto válido son obligatorios' },
          { status: 400 }
        );
      }

      const currency = String(payload.currency || existing.currency).toUpperCase();
      if (!BUDGET_CURRENCIES.includes(currency as 'USD' | 'CLP')) {
        return NextResponse.json({ error: 'Moneda inválida' }, { status: 400 });
      }

      const { baseAmount, effectiveRate } = computeBaseAmount(
        originalAmount,
        currency,
        baseCurrency,
        payload.exchangeRate ? Number(payload.exchangeRate) : existing.exchangeRate
      );

      let receiptUrl: string | null = null;
      let receiptName: string | null = null;
      if (receiptFile) {
        const stored = await validateAndStoreFile(
          prisma,
          existing.eventId,
          receiptFile,
          'receipt'
        );
        receiptUrl = stored.url;
        receiptName = stored.fileName;
      }

      const item = await prisma.cashAdvanceItem.create({
        data: {
          cashAdvanceId: id,
          nodeId: payload.nodeId ? String(payload.nodeId) : null,
          date: payload.date ? new Date(String(payload.date)) : new Date(),
          description,
          merchant: payload.merchant ? String(payload.merchant).trim() : null,
          documentType: String(payload.documentType || 'BOLETA').toUpperCase(),
          documentNumber: payload.documentNumber
            ? String(payload.documentNumber).trim()
            : null,
          currency,
          originalAmount,
          exchangeRate: effectiveRate,
          baseAmount,
          receiptUrl,
          receiptName,
          status: payload.status ? String(payload.status).toUpperCase() : 'PENDIENTE',
        },
        include: { node: { select: { id: true, code: true, name: true } } },
      });

      return NextResponse.json({ item }, { status: 201 });
    }

    if (action === 'updateItemStatus') {
      const itemId = String(payload.itemId || '');
      const status = String(payload.itemStatus || '').toUpperCase();
      if (!itemId || !['PENDIENTE', 'APROBADO', 'RECHAZADO'].includes(status)) {
        return NextResponse.json({ error: 'Datos de ítem inválidos' }, { status: 400 });
      }
      const item = await prisma.cashAdvanceItem.update({
        where: { id: itemId },
        data: { status },
      });
      return NextResponse.json({ item });
    }

    if (action === 'deleteItem') {
      const itemId = String(payload.itemId || '');
      if (!itemId) {
        return NextResponse.json({ error: 'itemId requerido' }, { status: 400 });
      }
      await prisma.cashAdvanceItem.delete({ where: { id: itemId } });
      return NextResponse.json({ deleted: true });
    }

    // Default: update advance status or fields
    const data: Record<string, unknown> = {};
    if (payload.status) {
      const nextStatus = String(payload.status).toUpperCase();
      if (
        !CASH_ADVANCE_STATUSES.includes(
          nextStatus as (typeof CASH_ADVANCE_STATUSES)[number]
        )
      ) {
        return NextResponse.json({ error: 'Estado inválido' }, { status: 400 });
      }
      data.status = nextStatus;
      if (
        (nextStatus === 'APROBADO' || nextStatus === 'ENTREGADO') &&
        !existing.approvedAt
      ) {
        data.approvedById = user.id;
        data.approvedAt = new Date();
      }
      if (nextStatus === 'ENTREGADO' && !existing.deliveredAt) {
        data.deliveredAt = new Date();
      }
      if (nextStatus === 'CERRADO') {
        data.settledAt = new Date();
        // Auto-approve pending items on close unless explicitly rejected
        await prisma.cashAdvanceItem.updateMany({
          where: { cashAdvanceId: id, status: 'PENDIENTE' },
          data: { status: 'APROBADO' },
        });
      }
    }

    if (payload.returnedAmount !== undefined) {
      data.returnedAmount = Math.max(0, Number(payload.returnedAmount) || 0);
    }
    if (payload.reimbursedAmount !== undefined) {
      data.reimbursedAmount = Math.max(0, Number(payload.reimbursedAmount) || 0);
    }
    if (payload.notes !== undefined) {
      data.notes = payload.notes ? String(payload.notes).trim() : null;
    }

    if (receiptFile) {
      const stored = await validateAndStoreFile(
        prisma,
        existing.eventId,
        receiptFile,
        'receipt'
      );
      data.deliveryReceiptUrl = stored.url;
    }

    const updated = await prisma.cashAdvance.update({
      where: { id },
      data,
      include: {
        items: {
          orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
          include: { node: { select: { id: true, code: true, name: true } } },
        },
        createdBy: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ advance: updated });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar fondo por rendir');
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
    const existing = await prisma.cashAdvance.findUnique({
      where: { id },
      select: { id: true, eventId: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: 'Fondo por rendir no encontrado' },
        { status: 404 }
      );
    }

    const perms = getEventPermissions(user, existing.eventId);
    if (!perms.canManageFinance) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    await prisma.cashAdvance.delete({ where: { id } });
    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al eliminar fondo por rendir');
  }
}
