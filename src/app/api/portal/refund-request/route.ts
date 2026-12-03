import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getParticipantSession } from '@/lib/participantAuth';
import { apiErrorResponse, parseOptionalFloat } from '@/lib/apiUtils';
import { createIncidentWithUniqueTicket } from '@/lib/incidents';
import { PORTAL_TICKET_SELECT, toPortalTicketDTO } from '@/lib/portalTickets';
import { formatRut, validateRut } from '@/lib/rut';
import { TICKET_DAILY_LIMIT } from '@/lib/supportTicketMeta';

const REASON_LABELS: Record<string, string> = {
  DESISTIMIENTO: 'Desistimiento',
  ERROR_PAGO: 'Error en pago',
  PAGO_EXCESO: 'Pago en exceso',
  OTRO: 'Otra causa',
};

const VALID_CLP_ACCOUNT_TYPES = new Set([
  'Cuenta Corriente',
  'Cuenta Vista / RUT',
  'Cuenta de Ahorro',
]);

function optStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

/**
 * POST /api/portal/refund-request
 * Creates a structured FINANZAS support ticket for a participant's refund request,
 * validating approved paid balance and required CLP/USD bank details.
 */
export async function POST(req: NextRequest) {
  const session = await getParticipantSession();
  if (!session) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    const amount = parseOptionalFloat(body.amount);
    if (amount === null || amount <= 0) {
      return NextResponse.json(
        { error: 'El monto solicitado debe ser mayor a 0.' },
        { status: 400 }
      );
    }

    const reason = optStr(body.reason).toUpperCase();
    if (!(reason in REASON_LABELS)) {
      return NextResponse.json(
        { error: 'Selecciona una causa válida para la devolución.' },
        { status: 400 }
      );
    }

    const reasonDetails = optStr(body.reasonDetails);
    if (reason === 'OTRO' && reasonDetails.length < 5) {
      return NextResponse.json(
        { error: 'Describe el motivo de la devolución (mínimo 5 caracteres).' },
        { status: 400 }
      );
    }

    const refundCurrency = optStr(body.refundCurrency).toUpperCase();
    if (refundCurrency !== 'CLP' && refundCurrency !== 'USD') {
      return NextResponse.json(
        { error: 'Selecciona si deseas recibir el reembolso en CLP o USD.' },
        { status: 400 }
      );
    }

    const holderName = optStr(body.holderName);
    const bankName = optStr(body.bankName);
    const accountNumber = optStr(body.accountNumber);
    const notes = optStr(body.notes);

    if (!holderName || !bankName || !accountNumber) {
      return NextResponse.json(
        {
          error:
            'Completa el nombre del titular, banco y número de cuenta para la transferencia.',
        },
        { status: 400 }
      );
    }

    let bankDetailsLines: string[] = [];

    if (refundCurrency === 'CLP') {
      const holderRutRaw = optStr(body.holderRut);
      const accountType = optStr(body.accountType);
      if (!holderRutRaw || !validateRut(holderRutRaw)) {
        return NextResponse.json(
          { error: 'El RUT del titular de la cuenta en pesos no es válido.' },
          { status: 400 }
        );
      }
      if (!VALID_CLP_ACCOUNT_TYPES.has(accountType)) {
        return NextResponse.json(
          { error: 'Selecciona un tipo de cuenta bancaria válido.' },
          { status: 400 }
        );
      }
      bankDetailsLines = [
        `Moneda de reembolso: Pesos Chilenos (CLP)`,
        `Titular: ${holderName}`,
        `RUT Titular: ${formatRut(holderRutRaw)}`,
        `Banco: ${bankName}`,
        `Tipo de Cuenta: ${accountType}`,
        `N° de Cuenta: ${accountNumber}`,
      ];
    } else {
      const holderDocument = optStr(body.holderDocument);
      const bankCountry = optStr(body.bankCountry);
      const swiftCode = optStr(body.swiftCode).toUpperCase();
      if (!holderDocument || !bankCountry || !swiftCode) {
        return NextResponse.json(
          {
            error:
              'Para reembolsos en USD debes indicar documento del titular, país del banco y código SWIFT/ABA.',
          },
          { status: 400 }
        );
      }
      bankDetailsLines = [
        `Moneda de reembolso: Dólares Estadounidenses (USD)`,
        `Titular / Beneficiary: ${holderName}`,
        `RUT / Pasaporte Titular: ${holderDocument}`,
        `Banco Beneficiario: ${bankName}`,
        `País del Banco: ${bankCountry}`,
        `Código SWIFT / BIC / ABA: ${swiftCode}`,
        `N° de Cuenta / IBAN: ${accountNumber}`,
      ];
    }

    const participant = await prisma.participant.findUnique({
      where: { id: session.participantId },
      select: {
        id: true,
        eventId: true,
        rut: true,
        firstName: true,
        lastName: true,
        email: true,
        event: {
          select: { id: true, currency: true, name: true },
        },
        payments: {
          where: { verificationStatus: 'APPROVED' },
          select: { amount: true },
        },
      },
    });

    if (!participant || !participant.eventId) {
      return NextResponse.json(
        { error: 'Participante o evento no encontrado.' },
        { status: 404 }
      );
    }

    const approvedPaid =
      Math.round(
        participant.payments.reduce((sum, p) => sum + p.amount, 0) * 100
      ) / 100;
    const roundedAmount = Math.round(amount * 100) / 100;

    if (Math.round((approvedPaid - roundedAmount) * 100) < 0) {
      return NextResponse.json(
        {
          error: `El monto solicitado (${roundedAmount}) supera tu saldo abonado aprobado disponible (${approvedPaid}).`,
        },
        { status: 400 }
      );
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentCount = await prisma.incident.count({
      where: {
        participantId: participant.id,
        createdAt: { gte: since },
      },
    });
    if (recentCount >= TICKET_DAILY_LIMIT) {
      return NextResponse.json(
        {
          error: `Alcanzaste el máximo de ${TICKET_DAILY_LIMIT} solicitudes en 24 horas.`,
        },
        { status: 429 }
      );
    }

    const eventCurrency = participant.event?.currency || 'USD';
    const reasonLabel = REASON_LABELS[reason];
    const title = `Solicitud de devolución • ${reasonLabel} • ${refundCurrency} (${roundedAmount} ${eventCurrency})`;

    const descriptionLines = [
      `SOLICITUD DE DEVOLUCIÓN DE DINERO`,
      `Participante: ${participant.firstName} ${participant.lastName} (${participant.rut})`,
      `Monto solicitado (moneda evento): ${roundedAmount} ${eventCurrency}`,
      `Saldo abonado aprobado al momento de solicitar: ${approvedPaid} ${eventCurrency}`,
      `Causa: ${reasonLabel}${reasonDetails ? ` — ${reasonDetails}` : ''}`,
      ``,
      `DATOS BANCARIOS PARA REEMBOLSO:`,
      ...bankDetailsLines,
      notes ? `\nObservaciones adicionales: ${notes}` : null,
      `\n— Enviado desde el Portal del Participante (${session.email})`,
    ].filter((line): line is string => line !== null);

    const created = await createIncidentWithUniqueTicket(
      participant.eventId,
      (ticketNumber) =>
        prisma.incident.create({
          data: {
            ticketNumber,
            eventId: participant.eventId!,
            participantId: participant.id,
            title,
            description: descriptionLines.join('\n'),
            category: 'REEMBOLSOS_TESORERIA',
            priority: 'ALTA',
            status: 'ABIERTA',
            comments: {
              create: {
                authorName: `${participant.firstName} ${participant.lastName}`,
                content: `Solicitud de devolución registrada por ${roundedAmount} ${eventCurrency} (reembolso en ${refundCurrency}).`,
                isInternal: false,
              },
            },
          },
          select: PORTAL_TICKET_SELECT,
        })
    );

    return NextResponse.json(
      {
        success: true,
        ticketNumber: created.ticketNumber,
        ticket: toPortalTicketDTO(created),
        message: `Solicitud de devolución ${created.ticketNumber} enviada a Tesorería.`,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al registrar la solicitud de devolución',
      500
    );
  }
}
