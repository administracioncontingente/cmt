import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { computeAuditDiff, getRequestMeta, logAudit } from '@/lib/auditLog';
import {
  calculateFinancialSummary,
  computeSheetSyncFields,
  derivePlanMetadata,
  resolveParticipantTargetAmount,
} from '@/lib/finance';
import { formatRut, cleanRut } from '@/lib/rut';
import {
  apiErrorResponse,
  parseOptionalDate,
  parseOptionalFloat,
  todaySantiagoDateUtc,
} from '@/lib/apiUtils';
import {
  hasTerritorialInput,
  resolveTerritorialSelection,
} from '@/lib/territorial';
import { parsePassportFieldsFromBody } from '@/lib/passport';
import { parseHomeCoordinatesFromBody } from '@/lib/homeCoordinates';
import {
  extractEnglishReadingFromEventData,
  parseCustomFieldsSchema,
  sanitizeParticipantEventData,
} from '@/lib/eventData';

const participantDetailInclude = {
  event: {
    select: {
      id: true,
      code: true,
      name: true,
      shortName: true,
      customFieldsSchema: true,
    },
  },
  medicalRecord: true,
  plan: {
    include: {
      installments: {
        orderBy: { installmentNumber: 'asc' as const },
      },
    },
  },
  payments: {
    include: {
      registeredBy: {
        select: { id: true, name: true, email: true },
      },
    },
    orderBy: { paymentDate: 'desc' as const },
  },
  emailMessages: {
    where: { deletedAt: null },
    orderBy: { date: 'desc' as const },
  },
  incidents: {
    orderBy: { createdAt: 'desc' as const },
    include: {
      assignedTo: { select: { id: true, name: true } },
      comments: true,
    },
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
    orderBy: { kitItem: { sortOrder: 'asc' as const } },
  },
};

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const participant = await prisma.participant.findUnique({
      where: { id },
      include: participantDetailInclude,
    });

    if (!participant) {
      return NextResponse.json(
        { error: 'Participante no encontrado' },
        { status: 404 }
      );
    }

    if (!participant.eventId) {
      if (user.role !== 'SUPER_ADMIN') {
        return NextResponse.json(
          { error: 'No tienes acceso a participantes sin evento asignado' },
          { status: 403 }
        );
      }
    } else if (!getEventPermissions(user, participant.eventId).canView) {
      return NextResponse.json(
        { error: 'No tienes acceso a este evento' },
        { status: 403 }
      );
    }

    const totalAmount = resolveParticipantTargetAmount(
      participant.targetFeeUSD,
      participant.plan?.totalAmount
    );

    const financial = calculateFinancialSummary(
      participant.plan?.installments || [],
      participant.payments || [],
      totalAmount
    );

    return NextResponse.json({ participant: { ...participant, financial } });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al obtener detalle del participante', 500);
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const existing = await prisma.participant.findUnique({
      where: { id },
      include: {
        event: {
          select: { customFieldsSchema: true },
        },
      },
    });
    if (!existing) {
      return NextResponse.json(
        { error: 'Participante no encontrado' },
        { status: 404 }
      );
    }

    if (existing.eventId) {
      if (!getEventPermissions(user, existing.eventId).canEditParticipants) {
        return NextResponse.json(
          { error: 'No tienes permisos para editar participantes en este evento' },
          { status: 403 }
        );
      }
    } else if (user.role !== 'SUPER_ADMIN') {
      return NextResponse.json(
        { error: 'No tienes acceso a este participante' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as Record<string, unknown>;

    let formattedRut = existing.rut;
    let cleanR = existing.rutClean;
    if (typeof body.rut === 'string' && body.rut.trim()) {
      cleanR = cleanRut(body.rut);
      if (cleanR.length < 2) {
        return NextResponse.json({ error: 'RUT inválido' }, { status: 400 });
      }
      formattedRut = formatRut(cleanR);
      if (formattedRut !== existing.rut) {
        const checkDupl = await prisma.participant.findUnique({
          where: { rut: formattedRut },
        });
        if (checkDupl) {
          return NextResponse.json(
            { error: `El RUT ${formattedRut} ya pertenece a otro participante` },
            { status: 409 }
          );
        }
      }
    }

    let birthDateUpdate = existing.birthDate;
    if (body.birthDate !== undefined) {
      if (body.birthDate === null || body.birthDate === '') {
        birthDateUpdate = null;
      } else {
        const parsed = parseOptionalDate(body.birthDate);
        if (!parsed) {
          return NextResponse.json({ error: 'Fecha de nacimiento inválida' }, { status: 400 });
        }
        birthDateUpdate = parsed;
      }
    }

    const optUpdate = (val: unknown, fallback: string | null): string | null => {
      if (val === undefined) return fallback;
      if (val === null) return null;
      if (typeof val === 'string') return val.trim() || null;
      return fallback;
    };

    const nextStatus =
      typeof body.status === 'string' && body.status.trim()
        ? body.status.trim()
        : existing.status;

    let withdrawnAtUpdate: Date | null = existing.withdrawnAt;
    if (nextStatus !== 'RETIRADO') {
      withdrawnAtUpdate = null;
    } else if (body.withdrawnAt !== undefined) {
      if (body.withdrawnAt === null || body.withdrawnAt === '') {
        withdrawnAtUpdate = null;
      } else {
        const parsed = parseOptionalDate(body.withdrawnAt);
        if (!parsed) {
          return NextResponse.json({ error: 'Fecha de baja inválida' }, { status: 400 });
        }
        withdrawnAtUpdate = parsed;
      }
    } else if (existing.status !== 'RETIRADO' && !existing.withdrawnAt) {
      withdrawnAtUpdate = todaySantiagoDateUtc();
    }

    let planUpdateData: {
      planId?: string | null;
      feeType?: string | null;
      feeEnrollmentType?: string | null;
      calendarUrl?: string | null;
    } = {};

    if (body.planId !== undefined) {
      let resolvedPlan = null;
      if (body.planId === null || body.planId === '') {
        resolvedPlan = null;
      } else if (typeof body.planId === 'string' && body.planId.trim()) {
        resolvedPlan = await prisma.paymentPlan.findFirst({
          where: {
            id: body.planId.trim(),
            ...(existing.eventId ? { eventId: existing.eventId } : {}),
          },
          include: {
            installments: { orderBy: { installmentNumber: 'asc' } },
          },
        });
        if (!resolvedPlan) {
          return NextResponse.json(
            { error: 'Plan de pagos no encontrado para este evento' },
            { status: 400 }
          );
        }
      } else {
        return NextResponse.json(
          { error: 'Identificador de plan de pagos inválido' },
          { status: 400 }
        );
      }

      const nextPlanId = resolvedPlan ? resolvedPlan.id : null;
      if (nextPlanId !== existing.planId) {
        const planMeta = derivePlanMetadata(resolvedPlan);
        planUpdateData = {
          planId: nextPlanId,
          feeType: planMeta.feeType,
          feeEnrollmentType: planMeta.feeEnrollmentType,
          calendarUrl: planMeta.calendarUrl,
        };
      }
    }

    const nextTargetFee =
      body.targetFeeUSD !== undefined
        ? parseOptionalFloat(body.targetFeeUSD)
        : existing.targetFeeUSD;

    const territorialUpdate = hasTerritorialInput(body)
      ? await resolveTerritorialSelection({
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
        })
      : {
          scoutZone: existing.scoutZone,
          scoutZoneId: existing.scoutZoneId,
          scoutDistrict: existing.scoutDistrict,
          scoutDistrictId: existing.scoutDistrictId,
          scoutGroup: existing.scoutGroup,
          scoutGroupId: existing.scoutGroupId,
        };

    const passportResult = parsePassportFieldsFromBody(body, existing);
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

    const eventSchema = parseCustomFieldsSchema(existing.event?.customFieldsSchema);
    const hasEventDataUpdate = body.eventData !== undefined;
    const sanitizedEventData = hasEventDataUpdate
      ? sanitizeParticipantEventData(body.eventData, eventSchema)
      : undefined;

    const nextEnglishFluency =
      body.englishFluency !== undefined
        ? optUpdate(body.englishFluency, existing.englishFluency)
        : hasEventDataUpdate
          ? extractEnglishReadingFromEventData(sanitizedEventData) ?? existing.englishFluency
          : existing.englishFluency;

    const { finalParticipant, sync } = await prisma.$transaction(async (tx) => {
      const updated = await tx.participant.update({
        where: { id },
        data: {
          rut: formattedRut,
          rutClean: cleanR,
          firstName: typeof body.firstName === 'string' && body.firstName.trim() ? body.firstName.trim() : existing.firstName,
          lastName: typeof body.lastName === 'string' && body.lastName.trim() ? body.lastName.trim() : existing.lastName,
          secondLastName: optUpdate(body.secondLastName, existing.secondLastName),
          chosenName: optUpdate(body.chosenName, existing.chosenName),
          email: typeof body.email === 'string' && body.email.trim() ? body.email.trim().toLowerCase() : existing.email,
          phone: optUpdate(body.phone, existing.phone),
          birthDate: birthDateUpdate,
          gender: optUpdate(body.gender, existing.gender),
          address: optUpdate(body.address, existing.address),
          commune: optUpdate(body.commune, existing.commune),
          city: optUpdate(body.city, existing.city),
          ...coordsResult.data,
          nationality: optUpdate(body.nationality, existing.nationality),
          ...passportResult.data,
          secondNationality: optUpdate(body.secondNationality, existing.secondNationality),
          englishFluency: nextEnglishFluency,
          idCardUrl: optUpdate(body.idCardUrl, existing.idCardUrl),
          previousEvents: optUpdate(body.previousEvents, existing.previousEvents),
          dietaryRestrictions: optUpdate(body.dietaryRestrictions, existing.dietaryRestrictions),
          medicalNotes: optUpdate(body.medicalNotes, existing.medicalNotes),
          guardianName: optUpdate(body.guardianName, existing.guardianName),
          guardianRelationship: optUpdate(body.guardianRelationship, existing.guardianRelationship),
          guardianPhone: optUpdate(body.guardianPhone, existing.guardianPhone),
          guardianEmail: optUpdate(body.guardianEmail, existing.guardianEmail),
          scoutZone: territorialUpdate.scoutZone,
          scoutZoneId: territorialUpdate.scoutZoneId,
          scoutDistrict: territorialUpdate.scoutDistrict,
          scoutDistrictId: territorialUpdate.scoutDistrictId,
          scoutGroup: territorialUpdate.scoutGroup,
          scoutGroupId: territorialUpdate.scoutGroupId,
          contingentRole: typeof body.contingentRole === 'string' && body.contingentRole.trim() ? body.contingentRole.trim() : existing.contingentRole,
          status: nextStatus,
          withdrawnAt: withdrawnAtUpdate,
          unitOrPatrol: optUpdate(body.unitOrPatrol, existing.unitOrPatrol),
          cupoCode: optUpdate(body.cupoCode, existing.cupoCode),
          unit: optUpdate(body.unit, existing.unit),
          unitName: optUpdate(body.unitName, existing.unitName),
          patrol: optUpdate(body.patrol, existing.patrol),
          patrolName: optUpdate(body.patrolName, existing.patrolName),
          isPatrolLeaderAdult:
            typeof body.isPatrolLeaderAdult === 'boolean'
              ? body.isPatrolLeaderAdult
              : existing.isPatrolLeaderAdult,
          isUnitLeader:
            typeof body.isUnitLeader === 'boolean'
              ? body.isUnitLeader
              : existing.isUnitLeader,
          uniformSize: optUpdate(body.uniformSize, existing.uniformSize),
          polandRegistered: optUpdate(body.polandRegistered, existing.polandRegistered),
          targetFeeUSD: nextTargetFee,
          ...planUpdateData,
          notes: optUpdate(body.notes, existing.notes),
          birthCountry: optUpdate(body.birthCountry, existing.birthCountry),
          birthPlace: optUpdate(body.birthPlace, existing.birthPlace),
          religion: optUpdate(body.religion, existing.religion),
          motherFirstName: optUpdate(body.motherFirstName, existing.motherFirstName),
          fatherFirstName: optUpdate(body.fatherFirstName, existing.fatherFirstName),
          motherLastName: optUpdate(body.motherLastName, existing.motherLastName),
          otherScoutGroup: optUpdate(body.otherScoutGroup, existing.otherScoutGroup),
          requestedRole: optUpdate(body.requestedRole, existing.requestedRole),
          participationAuthorization: optUpdate(body.participationAuthorization, existing.participationAuthorization),
          acceptedPublishedInfo:
            typeof body.acceptedPublishedInfo === 'boolean'
              ? body.acceptedPublishedInfo
              : existing.acceptedPublishedInfo,
          acceptedPersonalDataUse:
            typeof body.acceptedPersonalDataUse === 'boolean'
              ? body.acceptedPersonalDataUse
              : existing.acceptedPersonalDataUse,
          acceptedCodeOfConduct:
            typeof body.acceptedCodeOfConduct === 'boolean'
              ? body.acceptedCodeOfConduct
              : existing.acceptedCodeOfConduct,
          acceptedTravelRules:
            typeof body.acceptedTravelRules === 'boolean'
              ? body.acceptedTravelRules
              : existing.acceptedTravelRules,
          consentSignatureName: optUpdate(body.consentSignatureName, existing.consentSignatureName),
          gdprAccepted:
            typeof body.gdprAccepted === 'boolean'
              ? body.gdprAccepted
              : existing.gdprAccepted,
          ...(hasEventDataUpdate
            ? {
                eventData: sanitizedEventData
                  ? (sanitizedEventData as unknown as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
              }
            : {}),
        },
        include: participantDetailInclude,
      });

      const computed = computeSheetSyncFields({
        installments: updated.plan?.installments || [],
        payments: updated.payments || [],
        targetFeeUSD: updated.targetFeeUSD,
        planTotalAmount: updated.plan?.totalAmount,
        currentStatus: updated.status,
      });

      const synced = await tx.participant.update({
        where: { id },
        data: {
          totalPaidSheet: computed.totalPaidSheet,
          dueToDateUSD: computed.dueToDateUSD,
          debtFinalUSD: computed.debtFinalUSD,
          debtToDateUSD: computed.debtToDateUSD,
          overpaymentUSD: computed.overpaymentUSD,
          financialStatusSheet: computed.financialStatusSheet,
        },
        include: participantDetailInclude,
      });

      return { finalParticipant: synced, sync: computed };
    });

    const diff = computeAuditDiff(
      existing as unknown as Record<string, unknown>,
      finalParticipant as unknown as Record<string, unknown>,
      new Set(['updatedAt', 'createdAt', 'rutClean', 'payments', 'plan', 'unit', 'patrol', 'medicalRecord', 'kitSizes', 'event', 'scoutZoneRef', 'scoutDistrictRef', 'scoutGroupRef', 'refundRequests', 'incidents', 'idCards', 'logistics'])
    );
    if (diff) {
      const { ipAddress, userAgent } = getRequestMeta(req);
      await logAudit({
        eventId: finalParticipant.eventId ?? existing.eventId,
        userId: user.id,
        userEmail: user.email,
        userName: user.name,
        action: 'UPDATE',
        entityType: 'Participant',
        entityId: id,
        source: 'UI',
        changes: diff,
        ipAddress,
        userAgent,
      });
    }

    return NextResponse.json({
      participant: { ...finalParticipant, financial: sync.financial },
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar participante', 500);
  }
}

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
    const existing = await prisma.participant.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: 'Participante no encontrado' },
        { status: 404 }
      );
    }

    if (existing.eventId) {
      const perms = getEventPermissions(user, existing.eventId);
      if (
        !perms.canManageFinance &&
        !perms.canEditParticipants &&
        !perms.isEventAdmin
      ) {
        return NextResponse.json(
          { error: 'No tienes permisos para modificar el plan de pagos en este evento' },
          { status: 403 }
        );
      }
    } else if (user.role !== 'SUPER_ADMIN') {
      return NextResponse.json(
        { error: 'No tienes acceso a este participante' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as Record<string, unknown>;
    const updateData: {
      planId?: string | null;
      feeType?: string | null;
      feeEnrollmentType?: string | null;
      calendarUrl?: string | null;
      targetFeeUSD?: number | null;
    } = {};

    let selectedPlan: {
      id: string;
      name: string;
      description: string | null;
      roleKey: string;
      totalAmount: number;
    } | null = null;

    if (body.planId !== undefined) {
      if (body.planId === null || body.planId === '') {
        selectedPlan = null;
      } else if (typeof body.planId === 'string' && body.planId.trim()) {
        const foundPlan = await prisma.paymentPlan.findFirst({
          where: {
            id: body.planId.trim(),
            ...(existing.eventId ? { eventId: existing.eventId } : {}),
          },
          select: {
            id: true,
            name: true,
            description: true,
            roleKey: true,
            totalAmount: true,
          },
        });
        if (!foundPlan) {
          return NextResponse.json(
            { error: 'Plan de pagos no encontrado para este evento' },
            { status: 400 }
          );
        }
        selectedPlan = foundPlan;
      } else {
        return NextResponse.json(
          { error: 'Identificador de plan de pagos inválido' },
          { status: 400 }
        );
      }

      const planMeta = derivePlanMetadata(selectedPlan);
      updateData.planId = selectedPlan ? selectedPlan.id : null;
      updateData.feeType = planMeta.feeType;
      updateData.feeEnrollmentType = planMeta.feeEnrollmentType;
      updateData.calendarUrl = planMeta.calendarUrl;
    }

    const syncTargetFeeToPlan = Boolean(body.syncTargetFeeToPlan);
    if (syncTargetFeeToPlan && selectedPlan) {
      updateData.targetFeeUSD = selectedPlan.totalAmount;
    } else if (body.targetFeeUSD !== undefined) {
      if (body.targetFeeUSD === null || body.targetFeeUSD === '') {
        updateData.targetFeeUSD = null;
      } else {
        const parsed = parseOptionalFloat(body.targetFeeUSD);
        if (parsed === null || Number.isNaN(parsed) || parsed < 0) {
          return NextResponse.json(
            { error: 'La cuota objetivo debe ser un número válido mayor o igual a 0' },
            { status: 400 }
          );
        }
        updateData.targetFeeUSD = parsed;
      }
    }

    const { finalParticipant, sync } = await prisma.$transaction(async (tx) => {
      const updated = await tx.participant.update({
        where: { id },
        data: updateData,
        include: participantDetailInclude,
      });

      const computed = computeSheetSyncFields({
        installments: updated.plan?.installments || [],
        payments: updated.payments || [],
        targetFeeUSD: updated.targetFeeUSD,
        planTotalAmount: updated.plan?.totalAmount,
        currentStatus: updated.status,
      });

      const synced = await tx.participant.update({
        where: { id },
        data: {
          totalPaidSheet: computed.totalPaidSheet,
          dueToDateUSD: computed.dueToDateUSD,
          debtFinalUSD: computed.debtFinalUSD,
          debtToDateUSD: computed.debtToDateUSD,
          overpaymentUSD: computed.overpaymentUSD,
          financialStatusSheet: computed.financialStatusSheet,
        },
        include: participantDetailInclude,
      });

      return { finalParticipant: synced, sync: computed };
    });

    const diff = computeAuditDiff(
      existing as unknown as Record<string, unknown>,
      finalParticipant as unknown as Record<string, unknown>,
      new Set(['updatedAt', 'createdAt', 'rutClean', 'payments', 'plan', 'unit', 'patrol', 'medicalRecord', 'kitSizes', 'event', 'scoutZoneRef', 'scoutDistrictRef', 'scoutGroupRef', 'refundRequests', 'incidents', 'idCards', 'logistics'])
    );
    if (diff) {
      const { ipAddress, userAgent } = getRequestMeta(req);
      await logAudit({
        eventId: finalParticipant.eventId ?? existing.eventId,
        userId: user.id,
        userEmail: user.email,
        userName: user.name,
        action: 'UPDATE',
        entityType: 'Participant',
        entityId: id,
        source: 'UI',
        changes: diff,
        ipAddress,
        userAgent,
      });
    }

    return NextResponse.json({
      participant: { ...finalParticipant, financial: sync.financial },
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar el plan de pagos', 500);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { id } = await params;

  try {
    const existing = await prisma.participant.findUnique({
      where: { id },
      select: { id: true, eventId: true, rut: true, firstName: true, lastName: true, email: true, status: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: 'Participante no encontrado' },
        { status: 404 }
      );
    }

    if (existing.eventId) {
      if (!getEventPermissions(user, existing.eventId).canDeleteParticipants) {
        return NextResponse.json(
          { error: 'Solo los administradores del evento pueden eliminar participantes' },
          { status: 403 }
        );
      }
    } else if (user.role !== 'SUPER_ADMIN') {
      return NextResponse.json(
        { error: 'No tienes permisos para eliminar este participante' },
        { status: 403 }
      );
    }

    await prisma.participant.delete({ where: { id } });
    const { ipAddress, userAgent } = getRequestMeta(req);
    await logAudit({
      eventId: existing.eventId,
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      action: 'DELETE',
      entityType: 'Participant',
      entityId: id,
      source: 'UI',
      changes: { before: existing, after: {} },
      ipAddress,
      userAgent,
    });
    return NextResponse.json({ success: true, message: 'Participante eliminado' });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al eliminar participante', 500);
  }
}
