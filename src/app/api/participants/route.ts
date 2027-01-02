import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, resolveAuthorizedEventId, getEventPermissions } from '@/lib/auth';
import { getRequestMeta, logAudit } from '@/lib/auditLog';
import {
  calculateFinancialSummary,
  computeSheetSyncFields,
  computeSignedBalance,
  derivePlanMetadata,
  resolveParticipantTargetAmount,
  matchesHealthFilter,
} from '@/lib/finance';
import { formatRut, cleanRut } from '@/lib/rut';
import { normalizeRoleKey } from '@/lib/roles';
import { parsePassportFieldsFromBody } from '@/lib/passport';
import { parseHomeCoordinatesFromBody } from '@/lib/homeCoordinates';
import {
  matchesMedicalFilter,
  resolveParticipantWhere,
} from '@/lib/participantQuery';
import {
  apiErrorResponse,
  parseOptionalDate,
  parseOptionalFloat,
  todaySantiagoDateUtc,
} from '@/lib/apiUtils';
import { resolveTerritorialSelection } from '@/lib/territorial';
import {
  extractEnglishReadingFromEventData,
  parseCustomFieldsSchema,
  sanitizeParticipantEventData,
} from '@/lib/eventData';

type ParticipantSortField = 'name' | 'paid' | 'remaining' | 'role';
type SortDirection = 'asc' | 'desc';

function parseSortField(raw: string | null): ParticipantSortField {
  if (raw === 'paid' || raw === 'remaining' || raw === 'role' || raw === 'name') {
    return raw;
  }
  return 'name';
}

function parseSortDirection(raw: string | null): SortDirection {
  return raw === 'desc' ? 'desc' : 'asc';
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const paramEventId = searchParams.get('eventId');
    const { eventId: activeEventId, forbidden } = await resolveAuthorizedEventId(user, paramEventId);

    if (forbidden) {
      return NextResponse.json({ error: 'No tienes acceso a este evento' }, { status: 403 });
    }

    const rawLimit = searchParams.get('limit');
    const rawPage = searchParams.get('page');
    const defaultLimit = rawPage !== null ? 50 : 500;
    const parsedLimit = rawLimit !== null ? Number.parseInt(rawLimit, 10) : defaultLimit;
    const parsedPage = rawPage !== null ? Number.parseInt(rawPage, 10) : 1;
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(1000, Math.max(1, parsedLimit))
      : defaultLimit;
    const page = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1;

    if (!activeEventId) {
      return NextResponse.json({
        participants: [],
        count: 0,
        totalCount: 0,
        page,
        limit,
        totalPages: 1,
      });
    }

    const permissions = getEventPermissions(user, activeEventId);
    if (!permissions.canView) {
      return NextResponse.json({ error: 'No tienes acceso a este evento' }, { status: 403 });
    }

    const search = searchParams.get('search')?.trim() || '';
    const role = searchParams.get('role')?.trim() || '';
    const status = searchParams.get('status')?.trim() || '';
    const health = searchParams.get('health')?.trim() || '';
    const medical = searchParams.get('medical')?.trim().toUpperCase() || '';
    const sortBy = parseSortField(searchParams.get('sortBy')?.trim() || null);
    const sortDir = parseSortDirection(searchParams.get('sortDir')?.trim() || null);

    const { where, isEmpty } = await resolveParticipantWhere({
      eventId: activeEventId,
      search,
      role,
      status,
    });

    if (isEmpty) {
      return NextResponse.json({
        participants: [],
        count: 0,
        totalCount: 0,
        page,
        limit,
        totalPages: 1,
      });
    }

    const participants = await prisma.participant.findMany({
      where,
      include: {
        medicalRecord: {
          select: {
            completionStatus: true,
            hasDrugAllergies: true,
            hasSevereAllergies: true,
            carriesEpiPen: true,
            requiresColdChainMedication: true,
            requiresBatteryCharging: true,
            requiresPermanentPower: true,
            requiresGenderNeutralBathrooms: true,
            requiresLargerTent: true,
            hasMobilityLimitations: true,
            hasVisibleDisability: true,
            hasNonVisibleDisability: true,
            requiresPersonalCaregiver: true,
            bloodType: true,
            qrAccessCode: true,
            emergencyContactName: true,
            emergencyContactPhone: true,
            declaredAt: true,
          },
        },
        devices: {
          where: { isActive: true },
          select: {
            id: true,
            locationSharingEnabled: true,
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
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });

    const enriched = participants.map(({ devices, ...p }) => {
      const totalAmount = resolveParticipantTargetAmount(p.targetFeeUSD, p.plan?.totalAmount);
      const fin = calculateFinancialSummary(
        p.plan?.installments || [],
        p.payments || [],
        totalAmount
      );

      return {
        ...p,
        activeDeviceCount: devices.length,
        locationSharingEnabled: devices.some((d) => d.locationSharingEnabled),
        financial: fin,
      };
    });

    // Filtros en memoria (salud financiera + ficha médica) antes de paginar
    const healthFiltered =
      health && health !== 'ALL'
        ? enriched.filter((p) => matchesHealthFilter(p, health))
        : enriched;

    const medicalFiltered =
      medical && medical !== 'ALL'
        ? healthFiltered.filter((p) => matchesMedicalFilter(p.medicalRecord, medical))
        : healthFiltered;

    const getPaid = (p: (typeof enriched)[number]): number =>
      p.financial?.totalPaid ?? p.totalPaidSheet ?? 0;

    const getRemaining = (p: (typeof enriched)[number]): number => {
      const totalAmount = resolveParticipantTargetAmount(p.targetFeeUSD, p.plan?.totalAmount);
      const paid = getPaid(p);
      const debtFinal = p.debtFinalUSD ?? Math.max(0, totalAmount - paid);
      const overpayment = p.overpaymentUSD ?? Math.max(0, paid - totalAmount);
      return computeSignedBalance(debtFinal, overpayment);
    };

    const compareByName = (a: (typeof enriched)[number], b: (typeof enriched)[number]): number => {
      const lastCmp = (a.lastName || '').localeCompare(b.lastName || '', 'es', {
        sensitivity: 'base',
      });
      if (lastCmp !== 0) return lastCmp;
      return (a.firstName || '').localeCompare(b.firstName || '', 'es', {
        sensitivity: 'base',
      });
    };

    const dir = sortDir === 'desc' ? -1 : 1;
    const sorted = [...medicalFiltered].sort((a, b) => {
      if (sortBy === 'paid') {
        const diff = getPaid(a) - getPaid(b);
        if (diff !== 0) return diff * dir;
        return compareByName(a, b);
      }
      if (sortBy === 'remaining') {
        const diff = getRemaining(a) - getRemaining(b);
        if (diff !== 0) return diff * dir;
        return compareByName(a, b);
      }
      if (sortBy === 'role') {
        const roleCmp = (a.contingentRole || '').localeCompare(b.contingentRole || '', 'es', {
          sensitivity: 'base',
        });
        if (roleCmp !== 0) return roleCmp * dir;
        return compareByName(a, b);
      }
      return compareByName(a, b) * dir;
    });

    const totalCount = sorted.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const paged = sorted.slice((page - 1) * limit, page * limit);

    return NextResponse.json({
      participants: paged,
      count: paged.length,
      totalCount,
      page,
      limit,
      totalPages,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al obtener la lista de participantes', 500);
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const requestedEventId = typeof body.eventId === 'string' ? body.eventId : null;
    const { eventId: activeEventId, forbidden } = await resolveAuthorizedEventId(user, requestedEventId);

    if (forbidden) {
      return NextResponse.json({ error: 'No tienes acceso a este evento' }, { status: 403 });
    }

    if (!activeEventId) {
      return NextResponse.json(
        { error: 'Se requiere un evento activo para registrar un participante' },
        { status: 400 }
      );
    }

    const permissions = getEventPermissions(user, activeEventId);
    if (!permissions.canEditParticipants) {
      return NextResponse.json(
        { error: 'No tienes permisos para registrar participantes en este evento' },
        { status: 403 }
      );
    }

    const rut = typeof body.rut === 'string' ? body.rut : '';
    const firstName = typeof body.firstName === 'string' ? body.firstName : '';
    const lastName = typeof body.lastName === 'string' ? body.lastName : '';
    const email = typeof body.email === 'string' ? body.email : '';

    if (!rut.trim() || !firstName.trim() || !lastName.trim() || !email.trim()) {
      return NextResponse.json(
        { error: 'RUT, nombres, apellidos y correo son obligatorios' },
        { status: 400 }
      );
    }

    const cleanedRut = cleanRut(rut);
    if (cleanedRut.length < 2) {
      return NextResponse.json({ error: 'RUT inválido' }, { status: 400 });
    }
    const formattedRut = formatRut(cleanedRut);

    const existing = await prisma.participant.findUnique({
      where: { rut: formattedRut },
    });
    if (existing) {
      return NextResponse.json(
        { error: `El RUT ${formattedRut} ya se encuentra registrado` },
        { status: 409 }
      );
    }

    let parsedBirthDate: Date | null = null;
    if (body.birthDate !== undefined && body.birthDate !== null && body.birthDate !== '') {
      parsedBirthDate = parseOptionalDate(body.birthDate);
      if (!parsedBirthDate) {
        return NextResponse.json({ error: 'Fecha de nacimiento inválida' }, { status: 400 });
      }
    }

    const rawRole = typeof body.contingentRole === 'string' && body.contingentRole.trim()
      ? body.contingentRole.trim()
      : 'Participante';
    const roleKey = normalizeRoleKey(rawRole);

    const planInclude = {
      installments: {
        orderBy: { installmentNumber: 'asc' as const },
      },
    };

    let plan = null;
    if (typeof body.planId === 'string' && body.planId.trim()) {
      plan = await prisma.paymentPlan.findFirst({
        where: {
          id: body.planId.trim(),
          eventId: activeEventId,
        },
        include: planInclude,
      });
      if (!plan) {
        return NextResponse.json(
          { error: 'El plan de pagos seleccionado no pertenece a este evento' },
          { status: 400 }
        );
      }
    } else if (body.planId === null || body.planId === '') {
      plan = null;
    } else {
      plan = await prisma.paymentPlan.findFirst({
        where: {
          roleKey,
          eventId: activeEventId,
        },
        include: planInclude,
      });
    }

    const optStr = (val: unknown): string | null =>
      typeof val === 'string' && val.trim() ? val.trim() : null;

    const statusValue = optStr(body.status) || 'CONFIRMADO';
    let parsedWithdrawnAt: Date | null = null;
    if (statusValue === 'RETIRADO') {
      if (body.withdrawnAt === undefined) {
        parsedWithdrawnAt = todaySantiagoDateUtc();
      } else if (body.withdrawnAt === null || body.withdrawnAt === '') {
        parsedWithdrawnAt = null;
      } else {
        parsedWithdrawnAt = parseOptionalDate(body.withdrawnAt);
        if (!parsedWithdrawnAt) {
          return NextResponse.json({ error: 'Fecha de baja inválida' }, { status: 400 });
        }
      }
    }

    const parsedTargetFee =
      body.targetFeeUSD !== undefined
        ? parseOptionalFloat(body.targetFeeUSD)
        : plan
          ? plan.totalAmount
          : null;
    const planMeta = derivePlanMetadata(plan);
    const sync = computeSheetSyncFields({
      installments: plan?.installments || [],
      payments: [],
      targetFeeUSD: parsedTargetFee,
      planTotalAmount: plan?.totalAmount,
      currentStatus: statusValue,
    });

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

    const eventRecord = await prisma.event.findUnique({
      where: { id: activeEventId },
      select: { customFieldsSchema: true },
    });
    const eventSchema = parseCustomFieldsSchema(eventRecord?.customFieldsSchema);
    const sanitizedEventData =
      body.eventData !== undefined
        ? sanitizeParticipantEventData(body.eventData, eventSchema)
        : null;
    const syncedEnglishFluency =
      optStr(body.englishFluency) || extractEnglishReadingFromEventData(sanitizedEventData);

    const newParticipant = await prisma.participant.create({
      data: {
        id: `p_${cleanedRut.toLowerCase()}_${Date.now()}`,
        eventId: activeEventId,
        rut: formattedRut,
        rutClean: cleanedRut,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        secondLastName: optStr(body.secondLastName),
        chosenName: optStr(body.chosenName),
        email: email.trim().toLowerCase(),
        phone: optStr(body.phone),
        birthDate: parsedBirthDate,
        gender: optStr(body.gender),
        address: optStr(body.address),
        commune: optStr(body.commune),
        city: optStr(body.city),
        ...coordsResult.data,
        nationality: optStr(body.nationality),
        ...passportResult.data,
        secondNationality: optStr(body.secondNationality),
        englishFluency: syncedEnglishFluency,
        idCardUrl: optStr(body.idCardUrl),
        previousEvents: optStr(body.previousEvents),
        dietaryRestrictions: optStr(body.dietaryRestrictions),
        medicalNotes: optStr(body.medicalNotes),
        guardianName: optStr(body.guardianName),
        guardianRelationship: optStr(body.guardianRelationship),
        guardianPhone: optStr(body.guardianPhone),
        guardianEmail: optStr(body.guardianEmail),
        scoutZone: territorial.scoutZone,
        scoutZoneId: territorial.scoutZoneId,
        scoutDistrict: territorial.scoutDistrict,
        scoutDistrictId: territorial.scoutDistrictId,
        scoutGroup: territorial.scoutGroup,
        scoutGroupId: territorial.scoutGroupId,
        contingentRole: rawRole,
        status: statusValue,
        withdrawnAt: parsedWithdrawnAt,
        unitOrPatrol: optStr(body.unitOrPatrol),
        cupoCode: optStr(body.cupoCode),
        unit: optStr(body.unit),
        unitName: optStr(body.unitName),
        patrol: optStr(body.patrol),
        patrolName: optStr(body.patrolName),
        uniformSize: optStr(body.uniformSize),
        targetFeeUSD: parsedTargetFee,
        planId: plan ? plan.id : null,
        feeType: planMeta.feeType,
        feeEnrollmentType: planMeta.feeEnrollmentType,
        calendarUrl: planMeta.calendarUrl,
        totalPaidSheet: sync.totalPaidSheet,
        dueToDateUSD: sync.dueToDateUSD,
        debtFinalUSD: sync.debtFinalUSD,
        debtToDateUSD: sync.debtToDateUSD,
        overpaymentUSD: sync.overpaymentUSD,
        financialStatusSheet: sync.financialStatusSheet,
        notes: optStr(body.notes),
        birthCountry: optStr(body.birthCountry),
        birthPlace: optStr(body.birthPlace),
        religion: optStr(body.religion),
        motherFirstName: optStr(body.motherFirstName),
        fatherFirstName: optStr(body.fatherFirstName),
        motherLastName: optStr(body.motherLastName),
        otherScoutGroup: optStr(body.otherScoutGroup),
        requestedRole: optStr(body.requestedRole),
        participationAuthorization: optStr(body.participationAuthorization),
        acceptedPublishedInfo: Boolean(body.acceptedPublishedInfo),
        acceptedPersonalDataUse: Boolean(body.acceptedPersonalDataUse),
        acceptedCodeOfConduct: Boolean(body.acceptedCodeOfConduct),
        acceptedTravelRules: Boolean(body.acceptedTravelRules),
        consentSignatureName: optStr(body.consentSignatureName),
        gdprAccepted: Boolean(body.gdprAccepted),
        ...(body.eventData !== undefined
          ? {
              eventData: sanitizedEventData
                ? (sanitizedEventData as unknown as Prisma.InputJsonValue)
                : Prisma.JsonNull,
            }
          : {}),
      },
      include: {
        medicalRecord: {
          select: {
            completionStatus: true,
            hasSevereAllergies: true,
            bloodType: true,
            qrAccessCode: true,
          },
        },
        plan: {
          include: { installments: { orderBy: { installmentNumber: 'asc' } } },
        },
        payments: true,
      },
    });

    const { ipAddress, userAgent } = getRequestMeta(req);
    await logAudit({
      eventId: newParticipant.eventId,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      action: 'CREATE',
      entityType: 'Participant',
      entityId: newParticipant.id,
      source: 'UI',
      changes: {
        before: {},
        after: {
          rut: newParticipant.rut,
          firstName: newParticipant.firstName,
          lastName: newParticipant.lastName,
          email: newParticipant.email,
          status: newParticipant.status,
          contingentRole: newParticipant.contingentRole,
        },
      },
      ipAddress,
      userAgent,
    });

    return NextResponse.json(
      { participant: { ...newParticipant, financial: sync.financial } },
      { status: 201 }
    );
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al registrar participante', 500);
  }
}
