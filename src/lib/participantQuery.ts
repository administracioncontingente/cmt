import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  calculateFinancialSummary,
  matchesHealthFilter,
  resolveParticipantTargetAmount,
} from '@/lib/finance';
import { buildRoleWhereClause } from '@/lib/roles';
import { cleanRut } from '@/lib/rut';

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

export function buildParticipantBaseWhere(params: {
  eventId: string;
  search?: string;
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

  const search = params.search?.trim() || '';
  if (search) {
    const looksLikeRut = /\d/.test(search) && /^[0-9.\-\skK]+$/.test(search);
    const rutSearchTerm = looksLikeRut ? cleanRut(search) : search;
    where.OR = [
      { firstName: { contains: search, mode: 'insensitive' } },
      { lastName: { contains: search, mode: 'insensitive' } },
      { secondLastName: { contains: search, mode: 'insensitive' } },
      { chosenName: { contains: search, mode: 'insensitive' } },
      { rut: { contains: search, mode: 'insensitive' } },
      { rutClean: { contains: rutSearchTerm || search, mode: 'insensitive' } },
      { scoutGroup: { contains: search, mode: 'insensitive' } },
      { scoutZone: { contains: search, mode: 'insensitive' } },
      { scoutDistrict: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { cupoCode: { contains: search, mode: 'insensitive' } },
      { unitName: { contains: search, mode: 'insensitive' } },
      { patrolName: { contains: search, mode: 'insensitive' } },
      { city: { contains: search, mode: 'insensitive' } },
      { commune: { contains: search, mode: 'insensitive' } },
    ];
  }

  return where;
}

/**
 * Queries participants matching the exact filter set used by /nomina
 * (DB-level search/role/status + in-memory financial health and medical record filters).
 */
export async function queryFilteredParticipantsForGeolocation(
  query: ParticipantFilterQuery
) {
  const where = buildParticipantBaseWhere(query);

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
