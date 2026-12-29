import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiErrorResponse, parseOptionalDate } from '@/lib/apiUtils';
import { parsePassportFieldsFromBody } from '@/lib/passport';
import { parseHomeCoordinatesFromBody } from '@/lib/homeCoordinates';
import { cleanRut, formatRut, validateRut } from '@/lib/rut';
import { normalizeRoleKey } from '@/lib/roles';
import { resolveTerritorialSelection } from '@/lib/territorial';
import { mapRequestedRoleToContingentRole } from '@/lib/registrationCatalog';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_ROLES = new Set([
  'JOVEN',
  'DIRIGENTE',
  'IST',
  'CMT',
  'PARTICIPANTE',
  'RESPONSABLE',
]);
const MAX_ID_CARD_BYTES = 4 * 1024 * 1024;
const ALLOWED_ID_CARD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

function optStr(val: unknown): string | null {
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

function parseBool(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const low = val.trim().toLowerCase();
    return low === 'true' || low === '1' || low === 'on' || low === 'si' || low === 'sí';
  }
  return false;
}

function inferIdCardMime(file: File): string {
  const rawType = (file.type || '').toLowerCase();
  if (rawType === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_ID_CARD_MIMES.has(rawType)) return rawType;
  const ext = (file.name || '').toLowerCase().split('.').pop() || '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'pdf') return 'application/pdf';
  return rawType || 'application/octet-stream';
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * POST /api/public/register
 * Public self-registration endpoint for new participants in an active event.
 * Accepts multipart/form-data (for direct Cédula de Identidad upload) or JSON.
 * Always creates participants with status 'PRE_INSCRITO' and resolves the
 * matching PaymentPlan for the selected contingent role.
 */
export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get('content-type') || '';
    let body: Record<string, unknown> = {};
    let idCardFile: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const payloadRaw = formData.get('payload');
      if (typeof payloadRaw === 'string' && payloadRaw.trim()) {
        body = JSON.parse(payloadRaw) as Record<string, unknown>;
      } else {
        for (const [k, v] of formData.entries()) {
          if (typeof v === 'string') body[k] = v;
        }
      }
      const maybeFile = formData.get('idCardFile');
      if (maybeFile && typeof maybeFile === 'object' && 'arrayBuffer' in maybeFile) {
        const f = maybeFile as File;
        if (f.size > 0) idCardFile = f;
      }
    } else {
      body = (await req.json()) as Record<string, unknown>;
    }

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

    const groupLeaderEmail = optStr(body.groupLeaderEmail)?.toLowerCase() || null;
    if (groupLeaderEmail && !EMAIL_REGEX.test(groupLeaderEmail)) {
      return NextResponse.json(
        { error: 'El correo del contacto de Grupo no es válido.' },
        { status: 400 }
      );
    }

    const guardianEmail = optStr(body.guardianEmail)?.toLowerCase() || null;
    if (guardianEmail && !EMAIL_REGEX.test(guardianEmail)) {
      return NextResponse.json(
        { error: 'El correo del apoderado/a no es válido.' },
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

    // Validate optional Cédula file upload before opening transaction
    let idCardMeta: {
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      content: Buffer;
    } | null = null;
    let idCardUrlValue: string | null = null;

    if (idCardFile) {
      if (idCardFile.size > MAX_ID_CARD_BYTES) {
        return NextResponse.json(
          {
            error:
              'La imagen o PDF de la Cédula de Identidad supera el límite de 4 MB permitido.',
          },
          { status: 400 }
        );
      }
      const mimeType = inferIdCardMime(idCardFile);
      if (!ALLOWED_ID_CARD_MIMES.has(mimeType)) {
        return NextResponse.json(
          {
            error:
              'Formato de Cédula no soportado. Usa una imagen JPG, PNG, WebP o un archivo PDF.',
          },
          { status: 400 }
        );
      }
      const cleanFileName = (idCardFile.name || 'cedula.bin')
        .replace(/[\r\n"\\/]/g, '_')
        .slice(0, 180);
      idCardMeta = {
        fileName: cleanFileName,
        mimeType,
        sizeBytes: idCardFile.size,
        content: Buffer.from(await idCardFile.arrayBuffer()),
      };
    } else {
      const rawIdCardUrl = optStr(body.idCardUrl);
      if (rawIdCardUrl) {
        if (!isValidHttpUrl(rawIdCardUrl)) {
          return NextResponse.json(
            {
              error:
                'La URL de la Cédula de Identidad debe comenzar con http:// o https://',
            },
            { status: 400 }
          );
        }
        idCardUrlValue = rawIdCardUrl;
      }
    }

    const requestedRole = optStr(body.requestedRole);
    const rawRoleInput = (
      optStr(body.contingentRole) ||
      (requestedRole ? mapRequestedRoleToContingentRole(requestedRole) : 'JOVEN')
    ).toUpperCase();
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

    const participantId = `p_${cleanedRut.toLowerCase()}_${Date.now()}`;
    if (idCardMeta) {
      idCardUrlValue = `/api/participants/${participantId}/id-card`;
    }

    const created = await prisma.$transaction(async (tx) => {
      const participant = await tx.participant.create({
        data: {
          id: participantId,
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
          secondNationality: optStr(body.secondNationality),
          idCardUrl: idCardUrlValue,
          ...passportResult.data,
          previousEvents: optStr(body.previousEvents),
          dietaryRestrictions: optStr(body.dietaryRestrictions),
          medicalNotes: optStr(body.medicalNotes),
          guardianName: optStr(body.guardianName),
          guardianRelationship: optStr(body.guardianRelationship),
          guardianPhone: optStr(body.guardianPhone),
          guardianEmail,
          participationAuthorization: optStr(body.participationAuthorization),
          scoutZone: territorial.scoutZone,
          scoutZoneId: territorial.scoutZoneId,
          scoutDistrict: territorial.scoutDistrict,
          scoutDistrictId: territorial.scoutDistrictId,
          scoutGroup: territorial.scoutGroup,
          scoutGroupId: territorial.scoutGroupId,
          otherScoutGroup: optStr(body.otherScoutGroup),
          scoutCurrentRole: optStr(body.scoutCurrentRole),
          scoutTrainingLevel: optStr(body.scoutTrainingLevel),
          scoutMemberNumber: optStr(body.scoutMemberNumber),
          groupLeaderName: optStr(body.groupLeaderName),
          groupLeaderEmail,
          groupLeaderPhone: optStr(body.groupLeaderPhone),
          requestedRole: requestedRole || contingentRole,
          contingentRole,
          acceptedPublishedInfo: parseBool(body.acceptedPublishedInfo),
          acceptedPersonalDataUse: parseBool(body.acceptedPersonalDataUse),
          acceptedCodeOfConduct: parseBool(body.acceptedCodeOfConduct),
          acceptedTravelRules: parseBool(body.acceptedTravelRules),
          consentSignatureName: optStr(body.consentSignatureName),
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

      if (idCardMeta) {
        await tx.participantIdCard.create({
          data: {
            eventId: event.id,
            participantId: participant.id,
            fileName: idCardMeta.fileName,
            mimeType: idCardMeta.mimeType,
            sizeBytes: idCardMeta.sizeBytes,
            content: idCardMeta.content,
          },
        });
      }

      return participant;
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
