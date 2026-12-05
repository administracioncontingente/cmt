import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getParticipantSession } from '@/lib/participantAuth';
import { translateCompleteMedicalRecord } from '@/lib/medicalTranslation';
import { generateMedicalQr } from '@/lib/qr';
import { apiErrorResponse, parseOptionalFloat } from '@/lib/apiUtils';

interface PortalMedicalUpdateBody {
  bloodType?: string | null;
  bloodTypeVerifiedLab?: boolean;
  heightCm?: unknown;
  weightKg?: unknown;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  emergencyContactRelation?: string | null;
  emergencyContactEmail?: string | null;
  emergencyContactLanguage?: string | null;
  emergencyContactNationality?: string | null;
  emergencyContactAddress?: string | null;
  emergencyContactCommune?: string | null;
  insuranceCompany?: string | null;
  insurancePolicyNumber?: string | null;
  insuranceEmergencyPhone?: string | null;
  hasDrugAllergies?: boolean;
  noKnownDrugAllergies?: boolean;
  drugAllergiesES?: string | null;
  hasSevereAllergies?: boolean;
  carriesEpiPen?: boolean;
  allergiesES?: string | null;
  foodAllergiesJson?: string | null;
  allergySeverityDetails?: string | null;
  hasChronicConditions?: boolean;
  chronicConditionsES?: string | null;
  emergencyActionPlanES?: string | null;
  takesRegularMedication?: boolean;
  requiresColdChainMedication?: boolean;
  requiresBatteryCharging?: boolean;
  requiresPermanentPower?: boolean;
  currentMedicationsES?: string | null;
  hasReligiousHealthBeliefs?: boolean;
  religiousHealthBeliefsNote?: string | null;
  dietaryRestrictionsES?: string | null;
  tetanusVaccinated?: boolean | null;
  tetanusLastDoseYear?: string | number | null;
  diphtheriaVaccinated?: boolean | null;
  diphtheriaLastDoseYear?: string | number | null;
  tickBorneEncephalitisVaccinated?: boolean | null;
  mmrVaccinated?: boolean | null;
  vaccinationRecordsES?: string | null;
  pastSurgeriesInjuriesES?: string | null;
  devicesImplantsES?: string | null;
  physicalLimitationsES?: string | null;
  activityComfortJson?: string | null;
  requiresGenderNeutralBathrooms?: boolean;
  hasMobilityLimitations?: boolean;
  usesWheelchair?: boolean;
  usesWalkingAid?: boolean;
  hasOtherMobilityNeeds?: boolean;
  requiresLargerTent?: boolean;
  hasVisibleDisability?: boolean;
  hasNonVisibleDisability?: boolean;
  disabilityAdaptationsNote?: string | null;
  hasBlindness?: boolean;
  hasSignificantVisualImpairment?: boolean;
  hasDeafness?: boolean;
  hasSignificantHearingImpairment?: boolean;
  hasHandArmLimitation?: boolean;
  requiresPersonalCaregiver?: boolean;
  personalCaregiverDetails?: string | null;
  emergencyTreatmentConsent?: boolean;
  declaredByName?: string | null;
  declaredByRut?: string | null;
  declaredByRole?: string | null;
}

function optionalTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * Updates and translates the authenticated participant's medical record,
 * regenerating their emergency QR code payload.
 */
export async function POST(req: NextRequest) {
  const session = await getParticipantSession();
  if (!session) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let body: PortalMedicalUpdateBody;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: 'Cuerpo JSON inválido' },
        { status: 400 }
      );
    }
    body = parsed as PortalMedicalUpdateBody;
  } catch {
    return NextResponse.json(
      { error: 'Cuerpo JSON inválido' },
      { status: 400 }
    );
  }

  if (body.emergencyTreatmentConsent !== true) {
    return NextResponse.json(
      {
        error:
          'Debes aceptar la autorización de tratamiento médico de emergencia para guardar la ficha médica.',
      },
      { status: 400 }
    );
  }

  try {
    const participant = await prisma.participant.findUnique({
      where: { id: session.participantId },
      include: { medicalRecord: true },
    });

    if (!participant) {
      return NextResponse.json(
        { error: 'Participante no encontrado' },
        { status: 404 }
      );
    }

    const tetanusYear =
      body.tetanusLastDoseYear !== null &&
      body.tetanusLastDoseYear !== undefined &&
      String(body.tetanusLastDoseYear).trim()
        ? String(body.tetanusLastDoseYear).trim()
        : null;

    const allergiesES = optionalTrimmedString(body.allergiesES);
    const chronicConditionsES = optionalTrimmedString(body.chronicConditionsES);
    const currentMedicationsES = optionalTrimmedString(body.currentMedicationsES);
    const dietaryRestrictionsES = optionalTrimmedString(body.dietaryRestrictionsES);
    const vaccinationRecordsES = optionalTrimmedString(body.vaccinationRecordsES);
    const pastSurgeriesInjuriesES = optionalTrimmedString(body.pastSurgeriesInjuriesES);
    const devicesImplantsES = optionalTrimmedString(body.devicesImplantsES);
    const physicalLimitationsES = optionalTrimmedString(body.physicalLimitationsES);

    const existingMed = participant.medicalRecord;
    const preserveStr = (val: unknown, fallback?: string | null) =>
      val === undefined ? (fallback ?? null) : optionalTrimmedString(val);
    const preserveBool = (val: unknown, fallback?: boolean) =>
      val === undefined ? Boolean(fallback) : Boolean(val);
    const preserveNullableBool = (val: unknown, fallback?: boolean | null) =>
      val === undefined ? (fallback ?? null) : val === null ? null : Boolean(val);

    const resolvedDrugAllergiesES = preserveStr(body.drugAllergiesES, existingMed?.drugAllergiesES);
    const resolvedHasDrugAllergies = preserveBool(
      body.hasDrugAllergies,
      existingMed?.hasDrugAllergies || Boolean(resolvedDrugAllergiesES)
    );
    const resolvedNoKnownDrugAllergies = preserveBool(
      body.noKnownDrugAllergies,
      existingMed?.noKnownDrugAllergies
    );
    const resolvedActionPlanES = preserveStr(body.emergencyActionPlanES, existingMed?.emergencyActionPlanES);
    const parsedWeight = parseOptionalFloat(body.weightKg);

    const translations = translateCompleteMedicalRecord({
      bloodType: optionalTrimmedString(body.bloodType),
      drugAllergiesES: resolvedDrugAllergiesES,
      hasDrugAllergies: resolvedHasDrugAllergies,
      allergiesES,
      hasSevereAllergies: Boolean(body.hasSevereAllergies),
      carriesEpiPen: Boolean(body.carriesEpiPen),
      chronicConditionsES,
      emergencyActionPlanES: resolvedActionPlanES,
      currentMedicationsES,
      requiresColdChainMedication: Boolean(body.requiresColdChainMedication),
      dietaryRestrictionsES,
      vaccinationRecordsES,
      tetanusLastDoseYear: tetanusYear,
      pastSurgeriesInjuriesES,
      devicesImplantsES,
      physicalLimitationsES,
    });

    const forwardedFor = req.headers.get('x-forwarded-for');
    const clientIp =
      forwardedFor?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip')?.trim() ||
      null;

    const medicalData = {
      bloodType: optionalTrimmedString(body.bloodType),
      bloodTypeVerifiedLab: preserveBool(body.bloodTypeVerifiedLab, existingMed?.bloodTypeVerifiedLab),
      heightCm: parseOptionalFloat(body.heightCm),
      weightKg: parsedWeight,
      weightRecordedAt:
        parsedWeight !== null && parsedWeight !== existingMed?.weightKg
          ? new Date()
          : existingMed?.weightRecordedAt ?? (parsedWeight !== null ? new Date() : null),

      emergencyContactName: optionalTrimmedString(body.emergencyContactName),
      emergencyContactPhone: optionalTrimmedString(body.emergencyContactPhone),
      emergencyContactRelation: optionalTrimmedString(body.emergencyContactRelation),
      emergencyContactEmail: optionalTrimmedString(body.emergencyContactEmail),
      emergencyContactLanguage: preserveStr(body.emergencyContactLanguage, existingMed?.emergencyContactLanguage),
      emergencyContactNationality: preserveStr(body.emergencyContactNationality, existingMed?.emergencyContactNationality),
      emergencyContactAddress: preserveStr(body.emergencyContactAddress, existingMed?.emergencyContactAddress),
      emergencyContactCommune: preserveStr(body.emergencyContactCommune, existingMed?.emergencyContactCommune),

      insuranceCompany: optionalTrimmedString(body.insuranceCompany),
      insurancePolicyNumber: optionalTrimmedString(body.insurancePolicyNumber),
      insuranceEmergencyPhone: optionalTrimmedString(body.insuranceEmergencyPhone),

      hasDrugAllergies: resolvedHasDrugAllergies,
      noKnownDrugAllergies: resolvedHasDrugAllergies ? false : resolvedNoKnownDrugAllergies,
      drugAllergiesES: resolvedDrugAllergiesES,
      drugAllergiesEN: translations.drugAllergiesEN,
      drugAllergiesPL: translations.drugAllergiesPL,

      hasSevereAllergies: Boolean(body.hasSevereAllergies),
      carriesEpiPen: Boolean(body.carriesEpiPen),
      allergiesES,
      allergiesEN: translations.allergiesEN,
      allergiesPL: translations.allergiesPL,
      foodAllergiesJson: preserveStr(body.foodAllergiesJson, existingMed?.foodAllergiesJson),
      allergySeverityDetails: preserveStr(body.allergySeverityDetails, existingMed?.allergySeverityDetails),

      hasChronicConditions: Boolean(body.hasChronicConditions),
      chronicConditionsES,
      chronicConditionsEN: translations.chronicConditionsEN,
      chronicConditionsPL: translations.chronicConditionsPL,
      emergencyActionPlanES: resolvedActionPlanES,
      emergencyActionPlanEN: translations.emergencyActionPlanEN,
      emergencyActionPlanPL: translations.emergencyActionPlanPL,

      takesRegularMedication: Boolean(body.takesRegularMedication),
      requiresColdChainMedication: Boolean(body.requiresColdChainMedication),
      requiresBatteryCharging: preserveBool(body.requiresBatteryCharging, existingMed?.requiresBatteryCharging),
      requiresPermanentPower: preserveBool(body.requiresPermanentPower, existingMed?.requiresPermanentPower),
      currentMedicationsES,
      currentMedicationsEN: translations.currentMedicationsEN,
      currentMedicationsPL: translations.currentMedicationsPL,

      hasReligiousHealthBeliefs: preserveBool(body.hasReligiousHealthBeliefs, existingMed?.hasReligiousHealthBeliefs),
      religiousHealthBeliefsNote: preserveStr(body.religiousHealthBeliefsNote, existingMed?.religiousHealthBeliefsNote),

      dietaryRestrictionsES,
      dietaryRestrictionsEN: translations.dietaryRestrictionsEN,
      dietaryRestrictionsPL: translations.dietaryRestrictionsPL,

      tetanusVaccinated: preserveNullableBool(body.tetanusVaccinated, existingMed?.tetanusVaccinated),
      tetanusLastDoseYear: tetanusYear,
      diphtheriaVaccinated: preserveNullableBool(body.diphtheriaVaccinated, existingMed?.diphtheriaVaccinated),
      diphtheriaLastDoseYear:
        body.diphtheriaLastDoseYear === undefined
          ? existingMed?.diphtheriaLastDoseYear ?? null
          : body.diphtheriaLastDoseYear
          ? String(body.diphtheriaLastDoseYear).trim()
          : null,
      tickBorneEncephalitisVaccinated: preserveNullableBool(
        body.tickBorneEncephalitisVaccinated,
        existingMed?.tickBorneEncephalitisVaccinated
      ),
      mmrVaccinated: preserveNullableBool(body.mmrVaccinated, existingMed?.mmrVaccinated),
      vaccinationRecordsES,
      vaccinationRecordsEN: translations.vaccinationRecordsEN,
      vaccinationRecordsPL: translations.vaccinationRecordsPL,

      pastSurgeriesInjuriesES,
      pastSurgeriesInjuriesEN: translations.pastSurgeriesInjuriesEN,
      pastSurgeriesInjuriesPL: translations.pastSurgeriesInjuriesPL,

      devicesImplantsES,
      devicesImplantsEN: translations.devicesImplantsEN,
      devicesImplantsPL: translations.devicesImplantsPL,

      physicalLimitationsES,
      physicalLimitationsEN: translations.physicalLimitationsEN,
      physicalLimitationsPL: translations.physicalLimitationsPL,
      activityComfortJson: preserveStr(body.activityComfortJson, existingMed?.activityComfortJson),

      requiresGenderNeutralBathrooms: preserveBool(body.requiresGenderNeutralBathrooms, existingMed?.requiresGenderNeutralBathrooms),
      hasMobilityLimitations: preserveBool(body.hasMobilityLimitations, existingMed?.hasMobilityLimitations),
      usesWheelchair: preserveBool(body.usesWheelchair, existingMed?.usesWheelchair),
      usesWalkingAid: preserveBool(body.usesWalkingAid, existingMed?.usesWalkingAid),
      hasOtherMobilityNeeds: preserveBool(body.hasOtherMobilityNeeds, existingMed?.hasOtherMobilityNeeds),
      requiresLargerTent: preserveBool(body.requiresLargerTent, existingMed?.requiresLargerTent),
      hasVisibleDisability: preserveBool(body.hasVisibleDisability, existingMed?.hasVisibleDisability),
      hasNonVisibleDisability: preserveBool(body.hasNonVisibleDisability, existingMed?.hasNonVisibleDisability),
      disabilityAdaptationsNote: preserveStr(body.disabilityAdaptationsNote, existingMed?.disabilityAdaptationsNote),
      hasBlindness: preserveBool(body.hasBlindness, existingMed?.hasBlindness),
      hasSignificantVisualImpairment: preserveBool(body.hasSignificantVisualImpairment, existingMed?.hasSignificantVisualImpairment),
      hasDeafness: preserveBool(body.hasDeafness, existingMed?.hasDeafness),
      hasSignificantHearingImpairment: preserveBool(body.hasSignificantHearingImpairment, existingMed?.hasSignificantHearingImpairment),
      hasHandArmLimitation: preserveBool(body.hasHandArmLimitation, existingMed?.hasHandArmLimitation),
      requiresPersonalCaregiver: preserveBool(body.requiresPersonalCaregiver, existingMed?.requiresPersonalCaregiver),
      personalCaregiverDetails: preserveStr(body.personalCaregiverDetails, existingMed?.personalCaregiverDetails),

      emergencyTreatmentConsent: true,
      declaredByName: optionalTrimmedString(body.declaredByName),
      declaredByRut: optionalTrimmedString(body.declaredByRut),
      declaredByRole: optionalTrimmedString(body.declaredByRole) || 'APODERADO',
      declaredAt: new Date(),

      completionStatus: 'COMPLETED',
      lastUpdatedIp: clientIp,
    };

    const savedRecord = await prisma.$transaction(async (tx) => {
      const upserted = await tx.medicalRecord.upsert({
        where: { participantId: participant.id },
        create: {
          participantId: participant.id,
          ...medicalData,
        },
        update: medicalData,
      });

      const participantUpdates: {
        dietaryRestrictions?: string;
        medicalNotes?: string;
      } = {};

      if (
        dietaryRestrictionsES &&
        dietaryRestrictionsES !== (participant.dietaryRestrictions || '').trim()
      ) {
        participantUpdates.dietaryRestrictions = dietaryRestrictionsES;
      }

      if (allergiesES) {
        const nextMedicalNotes = `Alergias: ${allergiesES}`;
        if (nextMedicalNotes !== (participant.medicalNotes || '').trim()) {
          participantUpdates.medicalNotes = nextMedicalNotes;
        }
      }

      if (Object.keys(participantUpdates).length > 0) {
        await tx.participant.update({
          where: { id: participant.id },
          data: participantUpdates,
        });
      }

      return upserted;
    });

    const { qrEmergencyUrl, qrDataUrl } = await generateMedicalQr(
      req,
      savedRecord.qrAccessCode
    );

    return NextResponse.json({
      success: true,
      message: 'Ficha médica guardada y traducida exitosamente.',
      medicalRecord: savedRecord,
      qrEmergencyUrl,
      qrDataUrl,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error interno al guardar la ficha médica',
      500
    );
  }
}
