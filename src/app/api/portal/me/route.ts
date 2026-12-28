import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getParticipantSession } from '@/lib/participantAuth';
import { ensureDefaultEventKitItems } from '@/lib/kitCatalog';
import {
  calculateFinancialSummary,
  resolveParticipantTargetAmount,
} from '@/lib/finance';
import { generateMedicalQr } from '@/lib/qr';
import {
  buildPortalPatrolMedicalSummary,
  getPatrolMedicalDataset,
  isEligiblePatrolLeader,
} from '@/lib/patrolMedical';
import { apiErrorResponse, parseOptionalDate } from '@/lib/apiUtils';
import { parsePassportFieldsFromBody } from '@/lib/passport';
import { parseHomeCoordinatesFromBody } from '@/lib/homeCoordinates';
import {
  hasTerritorialInput,
  resolveTerritorialSelection,
} from '@/lib/territorial';
import {
  extractEnglishReadingFromEventData,
  mergePortalEventData,
  parseCustomFieldsSchema,
  parseParticipantEventData,
} from '@/lib/eventData';
import type {
  PortalHouseholdMemberDTO,
  PortalMeResponseDTO,
  PortalPatrolMedicalSummaryDTO,
} from '@/types/domain';

const SAFE_STRING_FIELDS = [
  'chosenName',
  'phone',
  'gender',
  'address',
  'commune',
  'city',
  'nationality',
  'secondNationality',
  'birthCountry',
  'birthPlace',
  'religion',
  'motherFirstName',
  'fatherFirstName',
  'motherLastName',
  'englishFluency',
  'otherScoutGroup',
  'dietaryRestrictions',
  'medicalNotes',
  'guardianName',
  'guardianRelationship',
  'guardianPhone',
  'guardianEmail',
  'groupLeaderName',
  'groupLeaderEmail',
  'groupLeaderPhone',
] as const;

type SafeStringField = (typeof SAFE_STRING_FIELDS)[number];

const EMAIL_NORMALIZED_FIELDS = new Set<SafeStringField>([
  'guardianEmail',
  'groupLeaderEmail',
]);

export async function GET(req: NextRequest) {
  const session = await getParticipantSession();
  if (!session) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const participantRecord = await prisma.participant.findUnique({
      where: { id: session.participantId },
      include: {
        event: {
          select: {
            id: true,
            code: true,
            name: true,
            shortName: true,
            flagEmoji: true,
            currency: true,
            country: true,
            city: true,
            isDefault: true,
            customFieldsSchema: true,
          },
        },
        plan: {
          include: {
            installments: {
              orderBy: { installmentNumber: 'asc' },
            },
          },
        },
        payments: {
          orderBy: { paymentDate: 'desc' },
        },
        medicalRecord: true,
        devices: {
          where: { isActive: true },
          select: { locationSharingEnabled: true },
        },
        kitSizes: {
          include: {
            kitItem: {
              select: {
                id: true,
                code: true,
                name: true,
                category: true,
                includedQuantity: true,
              },
            },
          },
          orderBy: {
            kitItem: {
              sortOrder: 'asc',
            },
          },
        },
      },
    });

    if (!participantRecord) {
      return NextResponse.json(
        { error: 'Participante no encontrado' },
        { status: 404 }
      );
    }

    const { event, devices, ...participantData } = participantRecord;

    const totalAmount = resolveParticipantTargetAmount(
      participantRecord.targetFeeUSD,
      participantRecord.plan?.totalAmount
    );

    const financial = calculateFinancialSummary(
      participantRecord.plan?.installments || [],
      participantRecord.payments || [],
      totalAmount
    );

    const [kitItems, eventDocuments] = participantRecord.eventId
      ? await Promise.all([
          ensureDefaultEventKitItems(participantRecord.eventId),
          prisma.eventDocument.findMany({
            where: {
              eventId: participantRecord.eventId,
              isPublished: true,
            },
            orderBy: [
              { isPinned: 'desc' },
              { publishedAt: 'desc' },
              { createdAt: 'desc' },
            ],
            select: {
              id: true,
              eventId: true,
              title: true,
              summary: true,
              category: true,
              documentCode: true,
              audience: true,
              storageType: true,
              externalUrl: true,
              fileName: true,
              mimeType: true,
              sizeBytes: true,
              isPublished: true,
              isPinned: true,
              publishedAt: true,
              downloadCount: true,
              uploadedById: true,
              createdAt: true,
              updatedAt: true,
            },
          }),
        ])
      : [[], []];

    const householdParticipants = await prisma.participant.findMany({
      where: {
        OR: [
          { email: { equals: session.email, mode: 'insensitive' } },
          { guardianEmail: { equals: session.email, mode: 'insensitive' } },
        ],
      },
      orderBy: [{ createdAt: 'desc' }],
      select: {
        id: true,
        rut: true,
        firstName: true,
        lastName: true,
        secondLastName: true,
        chosenName: true,
        contingentRole: true,
        event: {
          select: {
            name: true,
            code: true,
          },
        },
      },
    });

    const household: PortalHouseholdMemberDTO[] = householdParticipants.map(
      (member) => ({
        id: member.id,
        rut: member.rut,
        firstName: member.firstName,
        lastName: member.lastName,
        secondLastName: member.secondLastName,
        chosenName: member.chosenName,
        contingentRole: member.contingentRole,
        eventName: member.event?.name ?? null,
        eventCode: member.event?.code ?? null,
      })
    );

    let qrEmergencyUrl: string | null = null;
    let qrDataUrl: string | null = null;
    if (participantRecord.medicalRecord?.qrAccessCode) {
      const qr = await generateMedicalQr(
        req,
        participantRecord.medicalRecord.qrAccessCode
      );
      qrEmergencyUrl = qr.qrEmergencyUrl;
      qrDataUrl = qr.qrDataUrl;
    }

    let patrolMedical: PortalPatrolMedicalSummaryDTO | null = null;
    if (isEligiblePatrolLeader(participantRecord)) {
      const patrolDataset = await getPatrolMedicalDataset(participantRecord);
      if (patrolDataset && patrolDataset.members.length > 0) {
        patrolMedical = buildPortalPatrolMedicalSummary(patrolDataset);
      }
    }

    const payload: PortalMeResponseDTO = {
      participant: {
        ...participantData,
        eventData: parseParticipantEventData(participantData.eventData),
        activeDeviceCount: devices.length,
        locationSharingEnabled: devices.some((d) => d.locationSharingEnabled),
        financial,
        kitSizes: participantRecord.kitSizes,
      },
      event: event
        ? {
            ...event,
            customFieldsSchema: parseCustomFieldsSchema(event.customFieldsSchema),
          }
        : null,
      household,
      kitItems,
      kitSizes: participantRecord.kitSizes,
      eventDocuments,
      qrEmergencyUrl,
      qrDataUrl,
      patrolMedical,
      sessionEmail: session.email,
    };

    return NextResponse.json(payload);
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al obtener el perfil del participante',
      500
    );
  }
}

export async function PUT(req: NextRequest) {
  const session = await getParticipantSession();
  if (!session) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Cuerpo JSON inválido' },
      { status: 400 }
    );
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: 'Cuerpo JSON inválido' },
      { status: 400 }
    );
  }

  const body = rawBody as Record<string, unknown>;

  try {
    const existing = await prisma.participant.findUnique({
      where: { id: session.participantId },
      select: {
        id: true,
        scoutZone: true,
        scoutZoneId: true,
        scoutDistrict: true,
        scoutDistrictId: true,
        scoutGroup: true,
        scoutGroupId: true,
        passportIssuedAt: true,
        passportExpiresAt: true,
        eventData: true,
        event: {
          select: {
            customFieldsSchema: true,
          },
        },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: 'Participante no encontrado' },
        { status: 404 }
      );
    }

    // Strict allowlist of self-service editable profile fields only.
    const updateData: Prisma.ParticipantUncheckedUpdateInput = {};

    for (const field of SAFE_STRING_FIELDS) {
      const val = body[field];
      if (val === undefined) continue;
      if (val === null) {
        updateData[field] = null;
        continue;
      }
      if (typeof val !== 'string') {
        return NextResponse.json(
          { error: `El campo ${field} debe ser texto` },
          { status: 400 }
        );
      }
      const trimmed = val.trim();
      if (!trimmed) {
        updateData[field] = null;
      } else {
        updateData[field] = EMAIL_NORMALIZED_FIELDS.has(field)
          ? trimmed.toLowerCase()
          : trimmed;
      }
    }

    if (hasTerritorialInput(body)) {
      const territorial = await resolveTerritorialSelection({
        scoutZoneId:
          body.scoutZoneId !== undefined
            ? body.scoutZoneId
            : body.scoutZone !== undefined
              ? undefined
              : existing.scoutZoneId,
        scoutZone:
          body.scoutZone !== undefined
            ? body.scoutZone
            : body.scoutZoneId !== undefined
              ? undefined
              : existing.scoutZone,
        scoutDistrictId:
          body.scoutDistrictId !== undefined
            ? body.scoutDistrictId
            : body.scoutDistrict !== undefined
              ? undefined
              : existing.scoutDistrictId,
        scoutDistrict:
          body.scoutDistrict !== undefined
            ? body.scoutDistrict
            : body.scoutDistrictId !== undefined
              ? undefined
              : existing.scoutDistrict,
        scoutGroupId:
          body.scoutGroupId !== undefined
            ? body.scoutGroupId
            : body.scoutGroup !== undefined
              ? undefined
              : existing.scoutGroupId,
        scoutGroup:
          body.scoutGroup !== undefined
            ? body.scoutGroup
            : body.scoutGroupId !== undefined
              ? undefined
              : existing.scoutGroup,
      });
      updateData.scoutZone = territorial.scoutZone;
      updateData.scoutZoneId = territorial.scoutZoneId;
      updateData.scoutDistrict = territorial.scoutDistrict;
      updateData.scoutDistrictId = territorial.scoutDistrictId;
      updateData.scoutGroup = territorial.scoutGroup;
      updateData.scoutGroupId = territorial.scoutGroupId;
    }

    if (body.birthDate !== undefined) {
      if (
        body.birthDate === null ||
        (typeof body.birthDate === 'string' && !body.birthDate.trim())
      ) {
        updateData.birthDate = null;
      } else {
        const parsedBirthDate = parseOptionalDate(body.birthDate);
        if (!parsedBirthDate) {
          return NextResponse.json(
            { error: 'Fecha de nacimiento inválida' },
            { status: 400 }
          );
        }
        updateData.birthDate = parsedBirthDate;
      }
    }

    const passportResult = parsePassportFieldsFromBody(body, existing);
    if (!passportResult.ok) {
      return NextResponse.json(
        { error: passportResult.error },
        { status: 400 }
      );
    }
    Object.assign(updateData, passportResult.data);

    const coordsResult = parseHomeCoordinatesFromBody(body);
    if (!coordsResult.ok) {
      return NextResponse.json(
        { error: coordsResult.error },
        { status: 400 }
      );
    }
    Object.assign(updateData, coordsResult.data);

    if (body.eventData !== undefined) {
      const eventSchema = parseCustomFieldsSchema(existing.event?.customFieldsSchema);
      const mergedEventData = mergePortalEventData(
        existing.eventData,
        body.eventData,
        eventSchema
      );
      updateData.eventData = mergedEventData
        ? (mergedEventData as unknown as Prisma.InputJsonValue)
        : Prisma.JsonNull;

      if (body.englishFluency === undefined) {
        const syncedReading = extractEnglishReadingFromEventData(mergedEventData);
        if (syncedReading) {
          updateData.englishFluency = syncedReading;
        }
      }
    }

    const updated = await prisma.participant.update({
      where: { id: session.participantId },
      data: updateData,
    });

    return NextResponse.json({ success: true, participant: updated });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al actualizar los datos del participante',
      500
    );
  }
}
