import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiErrorResponse, parseOptionalDate } from '@/lib/apiUtils';
import { parsePassportFieldsFromBody } from '@/lib/passport';
import { parseHomeCoordinatesFromBody } from '@/lib/homeCoordinates';
import { cleanRut, formatRut, validateRut } from '@/lib/rut';
import { normalizeRoleKey } from '@/lib/roles';
import { resolveTerritorialSelection } from '@/lib/territorial';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_ROLES = new Set([
  'JOVEN',
  'DIRIGENTE',
  'IST',
  'CMT',
  'PARTICIPANTE',
  'RESPONSABLE',
]);

function optStr(val: unknown): string | null {
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

/**
 * POST /api/public/register
 * Public self-registration endpoint for new participants in an active event.
 * Always creates participants with status 'PRE_INSCRITO' and resolves the
 * matching PaymentPlan for the selected contingent role.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;

    const rawEventId = optStr(body.eventId);
    const rawEventCode = optStr(body.eventCode);

    if (!rawEventId && !rawEventCode) {
      return NextResponse.json(
        { error: 'Debes seleccionar un evento para inscribirte.' },
        { status: 400 }
      );
    }

    const event = await prisma.event.findFirst({
      where: {
        isActive: true,
        ...(rawEventId
          ? { id: rawEventId }
          : { code: { equals: rawEventCode!, mode: 'insensitive' } }),
      },
      select: {
        id: true,
        code: true,
        name: true,
        currency: true,
      },
    });

    if (!event) {
      return NextResponse.json(
        { error: 'El evento seleccionado no existe o no está activo.' },
        { status: 404 }
      );
    }

    const rawRut = optStr(body.rut) || '';
    if (!rawRut || !validateRut(rawRut)) {
      return NextResponse.json(
        { error: 'El RUT ingresado no es válido.' },
        { status: 400 }
      );
    }

    const formattedRut = formatRut(rawRut);
    const cleanedRut = cleanRut(rawRut);

    const existing = await prisma.participant.findFirst({
      where: {
        OR: [{ rut: formattedRut }, { rutClean: cleanedRut }],
      },
      select: { id: true, eventId: true },
    });

    if (existing) {
      return NextResponse.json(
        {
          error:
            'Este RUT ya se encuentra registrado en el sistema. Si ya estás inscrito, puedes informar pagos o ingresar al Portal del Participante.',
          alreadyRegistered: true,
        },
        { status: 409 }
      );
    }

    const firstName = optStr(body.firstName);
    const lastName = optStr(body.lastName);
    const email = optStr(body.email)?.toLowerCase() || '';

    if (!firstName || !lastName) {
      return NextResponse.json(
        { error: 'Nombres y primer apellido son obligatorios.' },
        { status: 400 }
      );
    }

    if (!email || !EMAIL_REGEX.test(email)) {
      return NextResponse.json(
        { error: 'Ingresa un correo electrónico válido.' },
        { status: 400 }
      );
    }

    const rawBirthDate = optStr(body.birthDate);
    let parsedBirthDate: Date | null = null;
    if (rawBirthDate) {
      parsedBirthDate = parseOptionalDate(rawBirthDate);
      if (!parsedBirthDate) {
        return NextResponse.json(
          { error: 'La fecha de nacimiento ingresada no es válida.' },
          { status: 400 }
        );
      }
    }

    const rawRoleInput = (optStr(body.contingentRole) || 'JOVEN').toUpperCase();
    const contingentRole = ALLOWED_ROLES.has(rawRoleInput)
      ? rawRoleInput
      : 'JOVEN';
    const roleKey = normalizeRoleKey(contingentRole);

    const plan = await prisma.paymentPlan.findFirst({
      where: {
        eventId: event.id,
        roleKey,
      },
      select: {
        id: true,
        name: true,
        totalAmount: true,
      },
    });

    const targetAmount = plan ? plan.totalAmount : null;
    const territorial = await resolveTerritorialSelection(body);

    const passportResult = parsePassportFieldsFromBody(body);
    if (!passportResult.ok) {
      return NextResponse.json(
        { error: passportResult.error },
        { status: 400 }
      );
    }

    const coordsResult = parseHomeCoordinatesFromBody(body);
    if (!coordsResult.ok) {
      return NextResponse.json(
        { error: coordsResult.error },
        { status: 400 }
      );
    }

    const created = await prisma.participant.create({
      data: {
        id: `p_${cleanedRut.toLowerCase()}_${Date.now()}`,
        eventId: event.id,
        rut: formattedRut,
        rutClean: cleanedRut,
        firstName,
        lastName,
        secondLastName: optStr(body.secondLastName),
        email,
        phone: optStr(body.phone),
        birthDate: parsedBirthDate,
        gender: optStr(body.gender),
        address: optStr(body.address),
        commune: optStr(body.commune),
        city: optStr(body.city),
        ...coordsResult.data,
        nationality: optStr(body.nationality) || 'Chilena',
        ...passportResult.data,
        dietaryRestrictions: optStr(body.dietaryRestrictions),
        medicalNotes: optStr(body.medicalNotes),
        guardianName: optStr(body.guardianName),
        guardianRelationship: optStr(body.guardianRelationship),
        guardianPhone: optStr(body.guardianPhone),
        guardianEmail: optStr(body.guardianEmail)?.toLowerCase() || null,
        scoutZone: territorial.scoutZone,
        scoutZoneId: territorial.scoutZoneId,
        scoutDistrict: territorial.scoutDistrict,
        scoutDistrictId: territorial.scoutDistrictId,
        scoutGroup: territorial.scoutGroup,
        scoutGroupId: territorial.scoutGroupId,
        scoutCurrentRole: optStr(body.scoutCurrentRole),
        scoutMemberNumber: optStr(body.scoutMemberNumber),
        contingentRole,
        status: 'PRE_INSCRITO',
        planId: plan ? plan.id : null,
        targetFeeUSD: targetAmount,
        debtFinalUSD: targetAmount,
        financialStatusSheet: 'Al Día',
      },
      select: {
        id: true,
        rut: true,
        firstName: true,
        lastName: true,
        email: true,
        contingentRole: true,
        status: true,
      },
    });

    return NextResponse.json(
      {
        success: true,
        participant: created,
        event,
        plan: plan
          ? { name: plan.name, totalAmount: plan.totalAmount }
          : null,
      },
      { status: 201 }
    );
  } catch (error) {
    return apiErrorResponse(
      error,
      'Error al procesar la inscripción pública',
      500
    );
  }
}
