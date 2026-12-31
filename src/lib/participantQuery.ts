import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  calculateFinancialSummary,
  matchesHealthFilter,
  resolveParticipantTargetAmount,
} from '@/lib/finance';
import { buildRoleWhereClause } from '@/lib/roles';
import { cleanRut } from '@/lib/rut';
import {
  PARTICIPANT_SEARCH_SELECT,
  looksLikeRutQuery,
  matchesPreparedParticipantSearch,
  prepareParticipantSearch,
  tokenizeSearchQuery,
} from '@/lib/participantSearch';

export interface ParticipantMedicalFilterFlags {
  completionStatus?: string | null;
  hasDrugAllergies?: boolean | null;
  hasSevereAllergies?: boolean | null;
  carriesEpiPen?: boolean | null;
  requiresColdChainMedication?: boolean | null;
  requiresBatteryCharging?: boolean | null;
  requiresPermanentPower?: boolean | null;
  requiresGenderNeutralBathrooms?: boolean | null;
  requiresLargerTent?: boolean | null;
  hasMobilityLimitations?: boolean | null;
  hasVisibleDisability?: boolean | null;
  hasNonVisibleDisability?: boolean | null;
  requiresPersonalCaregiver?: boolean | null;
}

export interface ParticipantFilterQuery {
  eventId: string;
  search?: string;
  role?: string;
  status?: string;
  health?: string;
  medical?: string;
}

export function matchesMedicalFilter(
  medicalRecord: ParticipantMedicalFilterFlags | null | undefined,
  medicalFilter: string
): boolean {
  if (!medicalFilter || medicalFilter === 'ALL') return true;
  const status = medicalRecord?.completionStatus;
  switch (medicalFilter) {
    case 'COMPLETED':
      return status === 'COMPLETED' || status === 'VERIFIED';
    case 'PENDING':
      return status !== 'COMPLETED' && status !== 'VERIFIED';
    case 'DRUG_ALLERGY':
      return Boolean(medicalRecord?.hasDrugAllergies);
    case 'SEVERE_ALLERGY':
      return Boolean(medicalRecord?.hasSevereAllergies);
    case 'EPIPEN':
      return Boolean(medicalRecord?.carriesEpiPen);
    case 'COLD_CHAIN':
      return Boolean(medicalRecord?.requiresColdChainMedication);
    case 'MEDICAL_POWER':
      return Boolean(
        medicalRecord?.requiresBatteryCharging ||
          medicalRecord?.requiresPermanentPower
      );
    case 'GENDER_NEUTRAL':
      return Boolean(medicalRecord?.requiresGenderNeutralBathrooms);
    case 'LARGER_TENT':
      return Boolean(medicalRecord?.requiresLargerTent);
    case 'MOBILITY_DISABILITY':
      return Boolean(
        medicalRecord?.hasMobilityLimitations ||
          medicalRecord?.hasVisibleDisability ||
          medicalRecord?.hasNonVisibleDisability
      );
    case 'CAREGIVER':
      return Boolean(medicalRecord?.requiresPersonalCaregiver);
    default:
      return true;
  }
}

function buildNonSearchWhere(params: {
  eventId: string;
  role?: string;
  status?: string;
}): Prisma.ParticipantWhereInput {
  const where: Prisma.ParticipantWhereInput = { eventId: params.eventId };

  const role = params.role?.trim() || '';
  if (role && role !== 'ALL') {
    const roleFilter = buildRoleWhereClause(role);
    if (roleFilter.contingentRole !== undefined) {
      where.contingentRole = roleFilter.contingentRole;
    }
  }

  const status = params.status?.trim() || '';
  if (status && status !== 'ALL') {
    where.status = status;
  }

  return where;
}

export function buildParticipantBaseWhere(params: {
  eventId: string;
  search?: string;
  role?: string;
  status?: string;
}): Prisma.ParticipantWhereInput {
  const where = buildNonSearchWhere(params);

  const search = params.search?.trim() || '';
  if (search) {
    const parsedTokens = tokenizeSearchQuery(search);
    const tokens = parsedTokens.length > 0 ? parsedTokens : [search];
    where.AND = tokens.map((token) => {
      const orClauses: Prisma.ParticipantWhereInput[] = [
        { firstName: { contains: token, mode: 'insensitive' } },
        { lastName: { contains: token, mode: 'insensitive' } },
        { secondLastName: { contains: token, mode: 'insensitive' } },
        { chosenName: { contains: token, mode: 'insensitive' } },
        { scoutGroup: { contains: token, mode: 'insensitive' } },
        { otherScoutGroup: { contains: token, mode: 'insensitive' } },
        { scoutZone: { contains: token, mode: 'insensitive' } },
        { scoutDistrict: { contains: token, mode: 'insensitive' } },
        { email: { contains: token, mode: 'insensitive' } },
        { passportNumber: { contains: token, mode: 'insensitive' } },
        { cupoCode: { contains: token, mode: 'insensitive' } },
        { unit: { contains: token, mode: 'insensitive' } },
        { unitName: { contains: token, mode: 'insensitive' } },
        { patrol: { contains: token, mode: 'insensitive' } },
        { patrolName: { contains: token, mode: 'insensitive' } },
        { patrolCode: { contains: token, mode: 'insensitive' } },
        { unitOrPatrol: { contains: token, mode: 'insensitive' } },
        { territorium: { contains: token, mode: 'insensitive' } },
        { city: { contains: token, mode: 'insensitive' } },
        { commune: { contains: token, mode: 'insensitive' } },
      ];
      if (looksLikeRutQuery(token)) {
        const rutSearchTerm = cleanRut(token);
        orClauses.push({ rut: { contains: token, mode: 'insensitive' } });
        if (rutSearchTerm) {
          orClauses.push({ rutClean: { contains: rutSearchTerm, mode: 'insensitive' } });
        }
      }
      return { OR: orClauses };
    });
  }

  return where;
}

export async function resolveParticipantWhere(params: {
  eventId: string;
  search?: string;
  role?: string;
  status?: string;
}): Promise<{ where: Prisma.ParticipantWhereInput; isEmpty: boolean }> {
  const baseWhere = buildNonSearchWhere(params);
  const prepared = prepareParticipantSearch(params.search || '');
  if (!prepared) {
    return { where: baseWhere, isEmpty: false };
  }

  const candidates = await prisma.participant.findMany({
    where: baseWhere,
    select: PARTICIPANT_SEARCH_SELECT,
  });

  const matchedIds = candidates
    .filter((candidate) => matchesPreparedParticipantSearch(candidate, prepared))
    .map((candidate) => candidate.id);

  if (matchedIds.length === 0) {
    return { where: baseWhere, isEmpty: true };
  }

  if (matchedIds.length === candidates.length) {
    return { where: baseWhere, isEmpty: false };
  }

  return {
    where: {
      ...baseWhere,
      id: { in: matchedIds },
    },
    isEmpty: false,
  };
}

/**
 * Queries participants matching the exact filter set used by /nomina
 * (DB-level search/role/status + in-memory financial health and medical record filters).
 */
export async function queryFilteredParticipantsForGeolocation(
  query: ParticipantFilterQuery
) {
  const { where, isEmpty } = await resolveParticipantWhere(query);
  if (isEmpty) {
    return [];
  }

  const participants = await prisma.participant.findMany({
    where,
    select: {
      id: true,
      rut: true,
      firstName: true,
      lastName: true,
      secondLastName: true,
      chosenName: true,
      contingentRole: true,
      status: true,
      cupoCode: true,
      scoutGroup: true,
      scoutZone: true,
      unitName: true,
      patrolName: true,
      phone: true,
      email: true,
      lat: true,
      lon: true,
      timestamp: true,
      targetFeeUSD: true,
      totalPaidSheet: true,
      debtToDateUSD: true,
      financialStatusSheet: true,
      plan: {
        select: {
          totalAmount: true,
          installments: {
            orderBy: { installmentNumber: 'asc' },
          },
        },
      },
      payments: {
        select: {
          id: true,
          amount: true,
          paymentDate: true,
          paymentMethod: true,
          verificationStatus: true,
        },
      },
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
        },
      },
      devices: {
        where: { isActive: true },
        orderBy: { lastSeenAt: 'desc' },
        select: {
          id: true,
          platform: true,
          pushProvider: true,
          expoPushToken: true,
          webPushEndpoint: true,
          webPushP256dh: true,
          webPushAuth: true,
          locationSharingEnabled: true,
          permissionLevel: true,
          appVersion: true,
          deviceName: true,
          lastSeenAt: true,
        },
      },
    },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });

  const health = query.health?.trim() || '';
  const medical = query.medical?.trim().toUpperCase() || '';

  return participants.filter((p) => {
    if (health && health !== 'ALL') {
      const totalAmount = resolveParticipantTargetAmount(
        p.targetFeeUSD,
        p.plan?.totalAmount
      );
      const financial = calculateFinancialSummary(
        p.plan?.installments || [],
        p.payments || [],
        totalAmount
      );
      if (!matchesHealthFilter({ ...p, financial }, health)) {
        return false;
      }
    }

    if (medical && medical !== 'ALL') {
      if (!matchesMedicalFilter(p.medicalRecord, medical)) {
        return false;
      }
    }

    return true;
  });
}
