import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { apiErrorResponse, parseOptionalDate } from '@/lib/apiUtils';
import { cleanRut, formatRut } from '@/lib/rut';
import { createIncidentWithUniqueTicket } from '@/lib/incidents';
import { resolveTerritorialSelection } from '@/lib/territorial';

function verifyWebhookSecret(req: NextRequest): boolean {
  const expected =
    process.env.GOOGLE_FORMS_WEBHOOK_SECRET?.trim() ||
    process.env.FILLOUT_WEBHOOK_SECRET?.trim();
  if (!expected) {
    return process.env.NODE_ENV !== 'production';
  }

  const headerSecret = req.headers.get('x-webhook-secret')?.trim();
  const authHeader = req.headers.get('authorization')?.trim();
  const bearerSecret = authHeader?.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : null;
  const provided = headerSecret || bearerSecret;

  if (!provided) return false;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function pickField(
  obj: Record<string, unknown>,
  candidates: string[]
): string {
  // Direct key or case-insensitive / accent-insensitive match
  const entries = Object.entries(obj);
  for (const key of candidates) {
    const direct = obj[key];
    if (direct !== undefined && direct !== null) {
      const val = Array.isArray(direct) ? String(direct[0] ?? '') : String(direct);
      if (val.trim()) return val.trim();
    }
  }
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  const normCandidates = candidates.map(norm);
  for (const [k, v] of entries) {
    const nk = norm(k);
    if (normCandidates.some((c) => nk === c || nk.includes(c))) {
      const val = Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '');
      if (val.trim()) return val.trim();
    }
  }
  return '';
}

function splitFullName(fullName: string): {
  firstName: string;
  lastName: string;
  secondLastName: string | null;
} {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return { firstName: parts[0] || 'Sin Nombre', lastName: '-', secondLastName: null };
  }
  if (parts.length === 2) {
    return { firstName: parts[0], lastName: parts[1], secondLastName: null };
  }
  if (parts.length === 3) {
    return { firstName: parts[0], lastName: parts[1], secondLastName: parts[2] };
  }
  return {
    firstName: parts.slice(0, parts.length - 2).join(' '),
    lastName: parts[parts.length - 2],
    secondLastName: parts[parts.length - 1],
  };
}

/**
 * POST /api/webhooks/google-forms?eventCode=WSJ-2027&formType=INSCRIPCION|DEVOLUCION
 * Receives real-time submissions from Google Forms via Google Apps Script onFormSubmit.
 */
export async function POST(req: NextRequest) {
  if (!verifyWebhookSecret(req)) {
    return NextResponse.json({ error: 'Webhook no autorizado' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const rawBody = (await req.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: 'Cuerpo JSON inválido' }, { status: 400 });
    }

    // Support Google Apps Script e.namedValues wrapper or flat key-value object
    const data: Record<string, unknown> =
      rawBody.namedValues && typeof rawBody.namedValues === 'object'
        ? (rawBody.namedValues as Record<string, unknown>)
        : rawBody;

    const eventCode =
      searchParams.get('eventCode')?.trim() ||
      pickField(data, ['eventCode', 'evento']) ||
      'WSJ-2027';

    const event = await prisma.event.findFirst({
      where: {
        OR: [{ code: eventCode }, { isDefault: true }],
      },
      orderBy: [{ code: 'asc' }],
      select: { id: true, code: true, currency: true },
    });

    if (!event) {
      return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 });
    }

    const explicitType = (
      searchParams.get('formType') ||
      pickField(data, ['formType', 'tipoFormulario']) ||
      ''
    ).toUpperCase();

    const isRefundForm =
      explicitType === 'DEVOLUCION' ||
      Boolean(pickField(data, ['Opciones de devolución', 'Banco', 'Titular cuenta']));

    if (isRefundForm) {
      const rutRaw = pickField(data, [
        'rut',
        'RUT Participante evento',
        'RUT Participante',
        'RUN',
      ]);
      const fullName = pickField(data, [
        'Nombre completo participante evento',
        'Nombre completo',
        'fullName',
      ]);
      const email = pickField(data, [
        'Dirección de correo electrónico',
        'email',
        'correo',
      ]);
      const scoutGroup = pickField(data, ['Nombre de Grupo Guía Scout', 'grupo']);
      const option = pickField(data, ['Opciones de devolución', 'opcion']);
      const accountHolder = pickField(data, ['Titular cuenta para depósito', 'titular']);
      const accountRut = pickField(data, ['RUT para cuenta depósito', 'rutCuenta']);
      const bank = pickField(data, ['Banco', 'banco']);
      const accountType = pickField(data, ['Tipo de cuenta', 'tipoCuenta']);
      const accountNumberClp = pickField(data, ['Número de cuenta en pesos', 'cuentaPesos']);
      const accountNumberUsd = pickField(data, ['Número de cuenta en dólares', 'cuentaDolares']);
      const noticeEmail = pickField(data, ['Mail de aviso de la cuenta', 'mailAviso']);

      const rc = cleanRut(rutRaw);
      const participant = rc
        ? await prisma.participant.findFirst({
            where: { eventId: event.id, rutClean: rc },
            select: {
              id: true,
              firstName: true,
              lastName: true,
              rut: true,
              totalPaidSheet: true,
            },
          })
        : email
          ? await prisma.participant.findFirst({
              where: {
                eventId: event.id,
                email: { equals: email, mode: 'insensitive' },
              },
              select: {
                id: true,
                firstName: true,
                lastName: true,
                rut: true,
                totalPaidSheet: true,
              },
            })
          : null;

      const displayName =
        participant
          ? `${participant.firstName} ${participant.lastName}`
          : fullName || email || 'Participante';

      const descriptionLines = [
        `Solicitud de devolución recibida vía Google Forms.`,
        `Participante: ${displayName} (${rutRaw || participant?.rut || 'Sin RUT'})`,
        email ? `Correo solicitante: ${email}` : null,
        scoutGroup ? `Grupo: ${scoutGroup}` : null,
        participant?.totalPaidSheet != null
          ? `Total pagado registrado en BD: ${participant.totalPaidSheet} ${event.currency}`
          : null,
        option ? `Opción de devolución: ${option}` : null,
        `--- Datos bancarios ---`,
        accountHolder ? `Titular: ${accountHolder}` : null,
        accountRut ? `RUT Titular: ${accountRut}` : null,
        bank ? `Banco: ${bank}` : null,
        accountType ? `Tipo de cuenta: ${accountType}` : null,
        accountNumberClp ? `N° Cuenta CLP: ${accountNumberClp}` : null,
        accountNumberUsd ? `N° Cuenta USD: ${accountNumberUsd}` : null,
        noticeEmail ? `Email de aviso: ${noticeEmail}` : null,
      ].filter(Boolean);

      const incident = await createIncidentWithUniqueTicket(
        event.id,
        async (ticketNumber) =>
          prisma.incident.create({
            data: {
              ticketNumber,
              eventId: event.id,
              participantId: participant?.id || null,
              title: `Solicitud de devolución — ${displayName}`,
              description: descriptionLines.join('\n'),
              category: 'REEMBOLSOS_TESORERIA',
              priority: 'ALTA',
              status: 'ABIERTA',
              comments: {
                create: {
                  authorName: 'Google Forms Webhook',
                  content:
                    'Solicitud recibida automáticamente desde el formulario de devoluciones. Próximo paso recomendado: validar total pagado en Tesorería, verificar retenciones aplicables y programar transferencia.',
                  isInternal: true,
                },
              },
            },
            select: { id: true, ticketNumber: true },
          })
      );

      const refundCount = await prisma.refundRequest.count({
        where: { eventId: event.id },
      });
      const refundCode = `DEV-${String(refundCount + 1).padStart(3, '0')}`;
      const isUsd = Boolean(accountNumberUsd && !accountNumberClp);

      await prisma.refundRequest.create({
        data: {
          eventId: event.id,
          participantId: participant?.id || null,
          code: refundCode,
          submittedAt: new Date(),
          requesterEmail: email || null,
          participantName: displayName,
          participantRut: rutRaw || participant?.rut || null,
          scoutGroup: scoutGroup || null,
          refundOption: option || null,
          currency: isUsd ? 'USD' : 'CLP',
          requestedAmount: 0,
          approvedAmount: 0,
          exchangeRate: 1,
          baseAmount: 0,
          accountHolder: accountHolder || null,
          accountRut: accountRut || null,
          bankName: bank || null,
          accountType: accountType || null,
          accountNumber: (isUsd ? accountNumberUsd : accountNumberClp) || null,
          noticeEmail: noticeEmail || null,
          status: 'PENDING_REVIEW',
          source: 'GOOGLE_FORMS',
          logs: {
            create: {
              action: 'CREATED',
              fromStatus: null,
              toStatus: 'PENDING_REVIEW',
              amount: 0,
              currency: isUsd ? 'USD' : 'CLP',
              reason: `Solicitud recibida vía Google Forms (${incident.ticketNumber}).`,
              actorName: 'Google Forms Webhook',
            },
          },
        },
      });

      return NextResponse.json({
        ok: true,
        formType: 'DEVOLUCION',
        incidentId: incident.id,
        ticketNumber: incident.ticketNumber,
        participantId: participant?.id || null,
      });
    }

    // INSCRIPCION flow
    const rutRaw = pickField(data, ['rut', 'RUN', 'RUT Participante']);
    const rc = cleanRut(rutRaw);
    if (!rc || rc.length < 7) {
      return NextResponse.json(
        { error: 'RUT/RUN válido es obligatorio para inscripción' },
        { status: 400 }
      );
    }

    const formattedRut = formatRut(rc);
    const firstNameInput = pickField(data, ['firstName', 'Nombres', 'Nombre']);
    const lastNameInput = pickField(data, ['lastName', 'Apellido Paterno', 'Apellidos']);
    const secondLastNameInput = pickField(data, ['secondLastName', 'Apellido Materno']);
    const fullNameInput = pickField(data, ['Nombre Completo', 'fullName']);

    let firstName = firstNameInput;
    let lastName = lastNameInput;
    let secondLastName: string | null = secondLastNameInput || null;

    if (!firstName || !lastName) {
      const split = splitFullName(fullNameInput || `${firstNameInput} ${lastNameInput}`);
      firstName = firstName || split.firstName;
      lastName = lastName || split.lastName;
      secondLastName = secondLastName || split.secondLastName;
    }

    const email = pickField(data, ['email', 'Dirección de correo electrónico', 'Correo']);
    const phone = pickField(data, ['phone', 'Teléfono', 'Celular']);
    const birthDateRaw = pickField(data, ['birthDate', 'Fecha de nacimiento']);
    const birthDate = birthDateRaw ? parseOptionalDate(birthDateRaw) : null;
    const gender = pickField(data, ['gender', 'Género', 'Sexo']);
    const scoutZone = pickField(data, ['scoutZone', 'Zona']);
    const scoutDistrict = pickField(data, ['scoutDistrict', 'Distrito']);
    const scoutGroup = pickField(data, ['scoutGroup', 'Grupo']);
    const contingentRole =
      pickField(data, ['contingentRole', 'Rol', 'Estamento']) || 'Participante';
    const guardianName = pickField(data, ['guardianName', 'Nombre Apoderado']);
    const guardianPhone = pickField(data, ['guardianPhone', 'Teléfono Apoderado']);
    const guardianEmail = pickField(data, ['guardianEmail', 'Email Apoderado']);
    const participationAuthorization = pickField(data, [
      'participationAuthorization',
      'Autorización de participación',
    ]);
    const otherScoutGroup = pickField(data, [
      'otherScoutGroup',
      'Especificar Grupo si indicó Otro',
    ]);
    const requestedRole = pickField(data, [
      'requestedRole',
      '¿En qué rol te interesa participar en el evento?',
      'Rol',
      'Estamento',
    ]);
    const publishedInfoRaw = pickField(data, [
      'acceptedPublishedInfo',
      'Aceptación de la Información Publicada y Futura',
    ]).toLowerCase();
    const personalDataRaw = pickField(data, [
      'acceptedPersonalDataUse',
      'Uso de Información Personal',
    ]).toLowerCase();
    const conductRaw = pickField(data, [
      'acceptedCodeOfConduct',
      'Compromiso de conducta',
    ]).toLowerCase();
    const travelRulesRaw = pickField(data, [
      'acceptedTravelRules',
      'Normas de Viaje y Responsabilidad',
    ]).toLowerCase();
    const consentSignatureName = pickField(data, [
      'consentSignatureName',
      'Consentimiento',
    ]);
    const acceptedPublishedInfo =
      publishedInfoRaw.startsWith('estoy de acuerdo') ||
      publishedInfoRaw.startsWith('sí') ||
      publishedInfoRaw.startsWith('si') ||
      publishedInfoRaw === 'true';
    const acceptedPersonalDataUse =
      personalDataRaw.includes('sí') ||
      personalDataRaw.includes('si ') ||
      personalDataRaw.includes('autorizo') ||
      personalDataRaw === 'true';
    const acceptedCodeOfConduct =
      conductRaw.includes('sí') ||
      conductRaw.includes('si ') ||
      conductRaw.includes('comprometo') ||
      conductRaw === 'true';
    const acceptedTravelRules =
      travelRulesRaw.includes('sí') ||
      travelRulesRaw.includes('si ') ||
      travelRulesRaw.includes('acepto') ||
      travelRulesRaw === 'true';

    const territorial = await resolveTerritorialSelection({
      scoutZone,
      scoutDistrict,
      scoutGroup,
    });

    const existing = await prisma.participant.findFirst({
      where: { eventId: event.id, rutClean: rc },
      select: { id: true, status: true },
    });

    if (existing) {
      const updated = await prisma.participant.update({
        where: { id: existing.id },
        data: {
          firstName,
          lastName,
          ...(secondLastName ? { secondLastName } : {}),
          ...(email ? { email } : {}),
          ...(phone ? { phone } : {}),
          ...(birthDate ? { birthDate } : {}),
          ...(gender ? { gender } : {}),
          ...(scoutZone
            ? {
                scoutZone: territorial.scoutZone,
                scoutZoneId: territorial.scoutZoneId,
              }
            : {}),
          ...(scoutDistrict
            ? {
                scoutDistrict: territorial.scoutDistrict,
                scoutDistrictId: territorial.scoutDistrictId,
              }
            : {}),
          ...(scoutGroup
            ? {
                scoutGroup: territorial.scoutGroup,
                scoutGroupId: territorial.scoutGroupId,
              }
            : {}),
          ...(guardianName ? { guardianName } : {}),
          ...(guardianPhone ? { guardianPhone } : {}),
          ...(guardianEmail ? { guardianEmail } : {}),
          ...(participationAuthorization ? { participationAuthorization } : {}),
          ...(otherScoutGroup ? { otherScoutGroup } : {}),
          ...(requestedRole ? { requestedRole } : {}),
          ...(publishedInfoRaw ? { acceptedPublishedInfo } : {}),
          ...(personalDataRaw ? { acceptedPersonalDataUse } : {}),
          ...(conductRaw ? { acceptedCodeOfConduct } : {}),
          ...(travelRulesRaw ? { acceptedTravelRules } : {}),
          ...(consentSignatureName ? { consentSignatureName } : {}),
        },
        select: { id: true, rut: true },
      });
      return NextResponse.json({
        ok: true,
        formType: 'INSCRIPCION',
        action: 'updated',
        participantId: updated.id,
        rut: updated.rut,
      });
    }

    const created = await prisma.participant.create({
      data: {
        eventId: event.id,
        rut: formattedRut,
        rutClean: rc,
        firstName,
        lastName,
        secondLastName,
        email: email || guardianEmail || '',
        phone: phone || null,
        birthDate,
        gender: gender || null,
        scoutZone: territorial.scoutZone,
        scoutZoneId: territorial.scoutZoneId,
        scoutDistrict: territorial.scoutDistrict,
        scoutDistrictId: territorial.scoutDistrictId,
        scoutGroup: territorial.scoutGroup,
        scoutGroupId: territorial.scoutGroupId,
        contingentRole,
        status: 'PRE_INSCRITO',
        guardianName: guardianName || null,
        guardianPhone: guardianPhone || null,
        guardianEmail: guardianEmail || null,
        participationAuthorization: participationAuthorization || null,
        otherScoutGroup: otherScoutGroup || null,
        requestedRole: requestedRole || null,
        acceptedPublishedInfo,
        acceptedPersonalDataUse,
        acceptedCodeOfConduct,
        acceptedTravelRules,
        consentSignatureName: consentSignatureName || null,
      },
      select: { id: true, rut: true },
    });

    return NextResponse.json(
      {
        ok: true,
        formType: 'INSCRIPCION',
        action: 'created',
        participantId: created.id,
        rut: created.rut,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error procesando webhook de Google Forms', 500);
  }
}
