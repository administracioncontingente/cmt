import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { apiErrorResponse, parseOptionalFloat } from '@/lib/apiUtils';
import { cleanRut } from '@/lib/rut';
import { BUDGET_CURRENCIES, type BudgetCurrency, computeBaseAmount } from '@/lib/budget';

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

    const refunds = await prisma.refundRequest.findMany({
      where: {
        eventId,
        ...(status && status !== 'ALL' ? { status } : {}),
      },
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        participant: {
          select: {
            id: true,
            rut: true,
            firstName: true,
            lastName: true,
            email: true,
            status: true,
            totalPaidSheet: true,
            targetFeeUSD: true,
          },
        },
        reviewedBy: { select: { id: true, name: true, email: true } },
        createdBy: { select: { id: true, name: true, email: true } },
        logs: {
          orderBy: [{ createdAt: 'desc' }],
          include: {
            actor: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });

    return NextResponse.json({ refunds });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al listar solicitudes de devolución');
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      typeof body.eventId === 'string' ? body.eventId : undefined
    );
    if (forbidden || !eventId) {
      return NextResponse.json({ error: 'Sin acceso al evento' }, { status: 403 });
    }

    if (!getEventPermissions(user, eventId).canManageFinance) {
      return NextResponse.json(
        { error: 'Sin permisos para crear solicitudes de devolución' },
        { status: 403 }
      );
    }

    const optStr = (v: unknown) =>
      typeof v === 'string' && v.trim() ? v.trim() : null;

    const participantName = optStr(body.participantName);
    if (!participantName) {
      return NextResponse.json(
        { error: 'El nombre del participante es obligatorio.' },
        { status: 400 }
      );
    }

    const currency = (optStr(body.currency) || 'CLP').toUpperCase();
    if (!BUDGET_CURRENCIES.includes(currency as BudgetCurrency)) {
      return NextResponse.json({ error: 'Moneda inválida' }, { status: 400 });
    }

    const requestedAmount = parseOptionalFloat(body.requestedAmount) ?? 0;
    if (requestedAmount < 0) {
      return NextResponse.json(
        { error: 'El monto solicitado no puede ser negativo.' },
        { status: 400 }
      );
    }
    const exchangeRate = parseOptionalFloat(body.exchangeRate) || 1;
    const { baseAmount } = computeBaseAmount(
      requestedAmount,
      currency,
      currency,
      exchangeRate
    );

    const participantRut = optStr(body.participantRut);
    const requesterEmail = optStr(body.requesterEmail);
    let participantId = optStr(body.participantId);

    if (!participantId && participantRut) {
      const rc = cleanRut(participantRut);
      if (rc) {
        const found = await prisma.participant.findFirst({
          where: { eventId, rutClean: rc },
          select: { id: true },
        });
        participantId = found?.id ?? null;
      }
    }
    if (!participantId && requesterEmail) {
      const found = await prisma.participant.findFirst({
        where: { eventId, email: { equals: requesterEmail, mode: 'insensitive' } },
        select: { id: true },
      });
      participantId = found?.id ?? null;
    }

    const count = await prisma.refundRequest.count({ where: { eventId } });
    const code = `DEV-${String(count + 1).padStart(3, '0')}`;

    const created = await prisma.refundRequest.create({
      data: {
        eventId,
        participantId,
        code,
        submittedAt: new Date(),
        requesterEmail,
        participantName,
        participantRut,
        scoutGroup: optStr(body.scoutGroup),
        refundOption: optStr(body.refundOption),
        currency,
        requestedAmount,
        approvedAmount: 0,
        exchangeRate,
        baseAmount,
        accountHolder: optStr(body.accountHolder),
        accountRut: optStr(body.accountRut),
        bankName: optStr(body.bankName),
        accountType: optStr(body.accountType),
        accountNumber: optStr(body.accountNumber),
        noticeEmail: optStr(body.noticeEmail),
        status: 'PENDING_REVIEW',
        notes: optStr(body.notes),
        source: 'MANUAL',
        createdById: user.id,
        logs: {
          create: {
            action: 'CREATED',
            fromStatus: null,
            toStatus: 'PENDING_REVIEW',
            amount: requestedAmount,
            currency,
            reason: optStr(body.notes) || 'Solicitud creada manualmente en Presupuesto.',
            actorId: user.id,
            actorName: user.name,
          },
        },
      },
      include: {
        participant: {
          select: {
            id: true,
            rut: true,
            firstName: true,
            lastName: true,
            email: true,
            status: true,
            totalPaidSheet: true,
            targetFeeUSD: true,
          },
        },
        reviewedBy: { select: { id: true, name: true, email: true } },
        createdBy: { select: { id: true, name: true, email: true } },
        logs: {
          orderBy: [{ createdAt: 'desc' }],
          include: {
            actor: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });

    return NextResponse.json({ refund: created }, { status: 201 });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al crear solicitud de devolución');
  }
}
