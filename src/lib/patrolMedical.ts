import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { normalizeRoleKey } from '@/lib/roles';
import { normalizeInternationalPhone } from '@/lib/medicalCatalog';
import type {
  PortalPatrolMedicalMemberSummaryDTO,
  PortalPatrolMedicalSummaryDTO,
} from '@/types/domain';

const PLACEHOLDER_PATROL_VALUES = new Set([
  '',
  'N/A',
  'NA',
  'BAJA',
  'SIN PATRULLA',
  'NO APLICA',
  'NINGUNA',
  'NINGUNO',
  'NONE',
  'NULL',
  '-',
  '--',
  'IST',
  'CMT',
  'PENDIENTE',
]);

const PLACEHOLDER_UNIT_VALUES = new Set([
  'IST',
  'CMT',
  'BAJA',
  'N/A',
  'NA',
  'SIN UNIDAD',
  'NO APLICA',
  'NINGUNA',
  'NONE',
  'NULL',
  '-',
  '--',
]);

export interface PatrolLeaderCandidate {
  id: string;
  eventId?: string | null;
  status?: string | null;
  contingentRole?: string | null;
  isPatrolLeaderAdult?: boolean | null;
  unitName?: string | null;
  patrolName?: string | null;
  unit?: string | null;
  patrol?: string | null;
}

export interface PatrolScope {
  mode: 'PATROL_NAME' | 'UNIT_PATROL';
  eventId: string;
  unitName: string | null;
  patrolName: string;
  unit?: string | null;
  patrol?: string | null;
}

function cleanLabel(value?: string | null): string {
  return (value || '').trim();
}

function isPlaceholderPatrol(value?: string | null): boolean {
  const norm = cleanLabel(value).toUpperCase();
  return !norm || PLACEHOLDER_PATROL_VALUES.has(norm);
}

function isPlaceholderUnit(value?: string | null): boolean {
  const norm = cleanLabel(value).toUpperCase();
  return !norm || PLACEHOLDER_UNIT_VALUES.has(norm);
}

/**
 * Resuelve el ámbito válido de patrulla para un participante.
 * Rechaza explícitamente valores genéricos o no-patrulla (N/A, IST, CMT, BAJA)
 * para evitar agrupar accidentalmente a miembros sin patrulla real.
 */
export function resolvePatrolScope(
  participant: PatrolLeaderCandidate
): PatrolScope | null {
  if (!participant.eventId) return null;

  const unitNameClean = cleanLabel(participant.unitName);
  const patrolNameClean = cleanLabel(participant.patrolName);

  if (unitNameClean && isPlaceholderUnit(unitNameClean)) {
    return null;
  }

  if (!isPlaceholderPatrol(patrolNameClean)) {
    return {
      mode: 'PATROL_NAME',
      eventId: participant.eventId,
      unitName: unitNameClean || null,
      patrolName: patrolNameClean,
    };
  }

  const unitClean = cleanLabel(participant.unit);
  const patrolClean = cleanLabel(participant.patrol);
  if (
    !isPlaceholderUnit(unitClean) &&
    !isPlaceholderPatrol(patrolClean)
  ) {
    return {
      mode: 'UNIT_PATROL',
      eventId: participant.eventId,
      unitName: unitClean,
      patrolName: patrolClean,
      unit: unitClean,
      patrol: patrolClean,
    };
  }

  return null;
}

/**
 * Determina si un participante autenticado en el portal está autorizado
 * como Adulto Responsable de Patrulla para consultar y descargar el dossier
 * médico de los integrantes activos de su patrulla.
 */
export function isEligiblePatrolLeader(
  participant: PatrolLeaderCandidate
): boolean {
  if (!participant) return false;
  if ((participant.status || '').toUpperCase() === 'RETIRADO') {
    return false;
  }

  const isAdultLeaderRole =
    participant.isPatrolLeaderAdult === true ||
    normalizeRoleKey(participant.contingentRole) === 'DIRIGENTE';

  if (!isAdultLeaderRole) {
    return false;
  }

  return resolvePatrolScope(participant) !== null;
}

export function calculateAgeYears(
  birthDate?: Date | string | null,
  referenceDate: Date = new Date()
): number | null {
  if (!birthDate) return null;
  const dob = birthDate instanceof Date ? birthDate : new Date(birthDate);
  if (Number.isNaN(dob.getTime())) return null;
  let age = referenceDate.getFullYear() - dob.getFullYear();
  const monthDiff = referenceDate.getMonth() - dob.getMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && referenceDate.getDate() < dob.getDate())
  ) {
    age -= 1;
  }
  return age >= 0 && age <= 120 ? age : null;
}

const PATROL_MEMBER_SELECT = {
  id: true,
  eventId: true,
  rut: true,
  firstName: true,
  lastName: true,
  secondLastName: true,
  chosenName: true,
  contingentRole: true,
  isPatrolLeaderAdult: true,
  status: true,
  birthDate: true,
  gender: true,
  phone: true,
  email: true,
  nationality: true,
  secondNationality: true,
  passportType: true,
  passportNumber: true,
  passportIssuedAt: true,
  passportExpiresAt: true,
  passportCountry: true,
  passportImageUrl: true,
  englishFluency: true,
  cupoCode: true,
  unitName: true,
  patrolName: true,
  guardianName: true,
  guardianPhone: true,
  guardianRelationship: true,
  medicalRecord: true,
  insurance: {
    select: {
      status: true,
      certificateNumber: true,
      validFrom: true,
      validTo: true,
      policy: {
        select: {
          providerName: true,
          policyNumber: true,
          planName: true,
          emergencyPhone: true,
          emergencyEmail: true,
        },
      },
    },
  },
} satisfies Prisma.ParticipantSelect;

export type RawPatrolMemberRecord = Prisma.ParticipantGetPayload<{
  select: typeof PATROL_MEMBER_SELECT;
}>;

export interface ResolvedInsuranceInfo {
  company: string | null;
  policyNumber: string | null;
  emergencyPhone: string | null;
  source: 'MEDICAL_RECORD' | 'PARTICIPANT_INSURANCE' | 'EVENT_POLICY' | null;
}

export interface PatrolMemberMedicalBundle {
  member: RawPatrolMemberRecord;
  ageYears: number | null;
  isMinor: boolean;
  isLeader: boolean;
  resolvedInsurance: ResolvedInsuranceInfo;
  hasCriticalAlerts: boolean;
}

export interface PatrolMedicalDataset {
  scope: PatrolScope;
  event: {
    id: string;
    code: string;
    name: string;
    shortName: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
  } | null;
  eventInsurancePolicy: {
    providerName: string;
    policyNumber: string | null;
    planName: string | null;
    emergencyPhone: string | null;
    emergencyEmail: string | null;
  } | null;
  members: PatrolMemberMedicalBundle[];
}

export function hasCriticalMedicalAlerts(
  mr: RawPatrolMemberRecord['medicalRecord']
): boolean {
  if (!mr) return false;
  return Boolean(
    mr.hasDrugAllergies ||
      mr.hasSevereAllergies ||
      mr.carriesEpiPen ||
      mr.requiresColdChainMedication ||
      mr.requiresPermanentPower ||
      mr.hasReligiousHealthBeliefs ||
      (mr.emergencyActionPlanES && mr.emergencyActionPlanES.trim().length > 0)
  );
}

/**
 * Obtiene todos los integrantes activos (status != RETIRADO) de la patrulla del
 * adulto responsable autenticado, junto a sus fichas médicas y cobertura de seguro.
 */
export async function getPatrolMedicalDataset(
  leader: PatrolLeaderCandidate
): Promise<PatrolMedicalDataset | null> {
  if (!isEligiblePatrolLeader(leader)) {
    return null;
  }
  const scope = resolvePatrolScope(leader);
  if (!scope) {
    return null;
  }

  const whereClause: Prisma.ParticipantWhereInput =
    scope.mode === 'PATROL_NAME'
      ? {
          eventId: scope.eventId,
          status: { not: 'RETIRADO' },
          patrolName: scope.patrolName,
          ...(scope.unitName ? { unitName: scope.unitName } : {}),
        }
      : {
          eventId: scope.eventId,
          status: { not: 'RETIRADO' },
          unit: scope.unit!,
          patrol: scope.patrol!,
        };

  const [rawMembers, event, activeEventPolicy] = await Promise.all([
    prisma.participant.findMany({
      where: whereClause,
      select: PATROL_MEMBER_SELECT,
    }),
    prisma.event.findUnique({
      where: { id: scope.eventId },
      select: {
        id: true,
        code: true,
        name: true,
        shortName: true,
        contactPhone: true,
        contactEmail: true,
      },
    }),
    prisma.eventInsurancePolicy.findFirst({
      where: { eventId: scope.eventId, isActive: true },
      orderBy: { createdAt: 'desc' },
      select: {
        providerName: true,
        policyNumber: true,
        planName: true,
        emergencyPhone: true,
        emergencyEmail: true,
      },
    }),
  ]);

  const now = new Date();
  const bundles: PatrolMemberMedicalBundle[] = rawMembers.map((member) => {
    const mr = member.medicalRecord;
    const pIns = member.insurance;

    let company = mr?.insuranceCompany || null;
    let policyNumber = mr?.insurancePolicyNumber || null;
    let emergencyPhone = mr?.insuranceEmergencyPhone || null;
    let source: ResolvedInsuranceInfo['source'] =
      company || policyNumber ? 'MEDICAL_RECORD' : null;

    if (
      !company &&
      pIns &&
      pIns.status !== 'EXCLUIDO' &&
      pIns.status !== 'CANCELADO' &&
      pIns.policy
    ) {
      company = pIns.policy.providerName;
      policyNumber =
        pIns.certificateNumber || pIns.policy.policyNumber || policyNumber;
      emergencyPhone = pIns.policy.emergencyPhone || emergencyPhone;
      source = 'PARTICIPANT_INSURANCE';
    }

    if (!company && activeEventPolicy) {
      company = activeEventPolicy.providerName;
      policyNumber =
        pIns?.certificateNumber || activeEventPolicy.policyNumber || policyNumber;
      emergencyPhone = activeEventPolicy.emergencyPhone || emergencyPhone;
      source = 'EVENT_POLICY';
    }

    const ageYears = calculateAgeYears(member.birthDate, now);
    const isLeader =
      member.isPatrolLeaderAdult === true ||
      normalizeRoleKey(member.contingentRole) === 'DIRIGENTE';
    const isMinor = ageYears !== null ? ageYears < 18 : !isLeader;

    return {
      member,
      ageYears,
      isMinor,
      isLeader,
      resolvedInsurance: {
        company,
        policyNumber,
        emergencyPhone,
        source,
      },
      hasCriticalAlerts: hasCriticalMedicalAlerts(mr),
    };
  });

  // Orden: Responsable autenticado primero, luego otros responsables, luego jóvenes por apellido/nombre
  bundles.sort((a, b) => {
    if (a.member.id === leader.id && b.member.id !== leader.id) return -1;
    if (b.member.id === leader.id && a.member.id !== leader.id) return 1;
    if (a.isLeader !== b.isLeader) return a.isLeader ? -1 : 1;
    const lastCmp = (a.member.lastName || '').localeCompare(
      b.member.lastName || '',
      'es'
    );
    if (lastCmp !== 0) return lastCmp;
    return (a.member.firstName || '').localeCompare(
      b.member.firstName || '',
      'es'
    );
  });

  return {
    scope,
    event,
    eventInsurancePolicy: activeEventPolicy,
    members: bundles,
  };
}

/**
 * Construye el resumen liviano que se incluye en /api/portal/me para mostrar la
 * tarjeta de descarga de PDF de patrulla y alertas rápidas en el portal.
 */
export function buildPortalPatrolMedicalSummary(
  dataset: PatrolMedicalDataset
): PortalPatrolMedicalSummaryDTO {
  let completedCount = 0;
  let criticalAlertsCount = 0;
  let drugAllergyCount = 0;
  let severeAllergyCount = 0;
  let epiPenCount = 0;
  let coldChainCount = 0;

  const members: PortalPatrolMedicalMemberSummaryDTO[] = dataset.members.map(
    ({ member, ageYears, isMinor, hasCriticalAlerts }) => {
      const mr = member.medicalRecord;
      const completionStatus = mr?.completionStatus || 'PENDIENTE';
      if (completionStatus === 'COMPLETA') completedCount += 1;
      if (hasCriticalAlerts) criticalAlertsCount += 1;
      if (mr?.hasDrugAllergies) drugAllergyCount += 1;
      if (mr?.hasSevereAllergies) severeAllergyCount += 1;
      if (mr?.carriesEpiPen) epiPenCount += 1;
      if (mr?.requiresColdChainMedication) coldChainCount += 1;

      const rawPhone = mr?.emergencyContactPhone || member.guardianPhone || null;
      const formattedPhone = rawPhone
        ? normalizeInternationalPhone(rawPhone).display || rawPhone
        : null;

      return {
        id: member.id,
        firstName: member.firstName,
        lastName: member.lastName,
        secondLastName: member.secondLastName,
        chosenName: member.chosenName,
        contingentRole: member.contingentRole,
        cupoCode: member.cupoCode,
        bloodType: mr?.bloodType || null,
        weightKg: mr?.weightKg ?? null,
        isMinor,
        ageYears,
        completionStatus,
        qrAccessCode: mr?.qrAccessCode || null,
        hasDrugAllergies: Boolean(mr?.hasDrugAllergies),
        hasSevereAllergies: Boolean(mr?.hasSevereAllergies),
        carriesEpiPen: Boolean(mr?.carriesEpiPen),
        requiresColdChainMedication: Boolean(mr?.requiresColdChainMedication),
        requiresPermanentPower: Boolean(mr?.requiresPermanentPower),
        hasChronicConditions: Boolean(mr?.hasChronicConditions),
        takesRegularMedication: Boolean(mr?.takesRegularMedication),
        hasReligiousHealthBeliefs: Boolean(mr?.hasReligiousHealthBeliefs),
        hasEmergencyActionPlan: Boolean(
          mr?.emergencyActionPlanES && mr.emergencyActionPlanES.trim().length > 0
        ),
        requiresLargerTent: Boolean(mr?.requiresLargerTent),
        requiresGenderNeutralBathrooms: Boolean(
          mr?.requiresGenderNeutralBathrooms
        ),
        requiresPersonalCaregiver: Boolean(mr?.requiresPersonalCaregiver),
        emergencyContactName:
          mr?.emergencyContactName || member.guardianName || null,
        emergencyContactPhone: formattedPhone,
      };
    }
  );

  return {
    unitName: dataset.scope.unitName,
    patrolName: dataset.scope.patrolName,
    memberCount: members.length,
    completedCount,
    criticalAlertsCount,
    drugAllergyCount,
    severeAllergyCount,
    epiPenCount,
    coldChainCount,
    members,
  };
}
