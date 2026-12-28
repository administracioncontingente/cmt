import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { verifyMedicalEditToken } from '@/lib/medicalAuth';
import { translateCompleteMedicalRecord } from '@/lib/medicalTranslation';
import { apiErrorResponse, parseOptionalFloat } from '@/lib/apiUtils';
import { generateMedicalQr } from '@/lib/qr';

interface MedicalUpdateBody {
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

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const authHeader = req.headers.get('authorization');

    const adminUser = await getCurrentUser();

    let tokenPayload = null;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      tokenPayload = await verifyMedicalEditToken(token);
    }

    const participant = await prisma.participant.findFirst({
      where: {
        OR: [
          { id },
          { rut: id },
          { medicalRecord: { qrAccessCode: id } },
        ],
      },
      include: {
        medicalRecord: true,
      },
    });

    if (!participant) {
      return NextResponse.json(
        { error: 'Participante o registro médico no encontrado' },
        { status: 404 }
      );
    }

    const hasAdminAccess = adminUser
      ? participant.eventId
        ? getEventPermissions(adminUser, participant.eventId).canView
        : adminUser.role === 'SUPER_ADMIN'
      : false;

    const hasTokenAccess = Boolean(
      tokenPayload && tokenPayload.participantId === participant.id
    );

    const hasQrAccess = Boolean(
      participant.medicalRecord?.qrAccessCode &&
        participant.medicalRecord.qrAccessCode === id
    );

    if (!hasAdminAccess && !hasTokenAccess && !hasQrAccess) {
      return NextResponse.json(
        { error: 'Acceso no autorizado a la ficha médica confidencial' },
        { status: adminUser ? 403 : 401 }
      );
    }

    let medicalRecord = participant.medicalRecord;
    if (!medicalRecord) {
      medicalRecord = await prisma.medicalRecord.create({
        data: {
          participantId: participant.id,
          emergencyContactName: participant.guardianName || null,
          emergencyContactPhone: participant.guardianPhone || null,
          emergencyContactEmail: participant.guardianEmail || null,
          emergencyContactRelation: participant.guardianRelationship || null,
          dietaryRestrictionsES: participant.dietaryRestrictions || null,
          allergiesES: participant.medicalNotes || null,
        },
      });
    }

    const { qrEmergencyUrl, qrDataUrl } = await generateMedicalQr(
      req,
      medicalRecord.qrAccessCode
    );

    const isFullAccess = hasAdminAccess || hasTokenAccess;

    if (!isFullAccess) {
      const { lastUpdatedIp: _ip, declaredByRut: _rut, ...sanitizedRecord } = medicalRecord;
      return NextResponse.json({
        participant: {
          id: participant.id,
          rut: participant.rut,
          firstName: participant.firstName,
          lastName: participant.lastName,
          secondLastName: participant.secondLastName,
          chosenName: participant.chosenName,
          birthDate: participant.birthDate,
          gender: participant.gender,
          guardianName: participant.guardianName,
          guardianPhone: participant.guardianPhone,
          guardianRelationship: participant.guardianRelationship,
          contingentRole: participant.contingentRole,
          cupoCode: participant.cupoCode,
        },
        medicalRecord: sanitizedRecord,
        qrEmergencyUrl,
        qrDataUrl,
      });
    }

    return NextResponse.json({
      participant: {
        id: participant.id,
        rut: participant.rut,
        firstName: participant.firstName,
        lastName: participant.lastName,
        secondLastName: participant.secondLastName,
        chosenName: participant.chosenName,
        email: participant.email,
        phone: participant.phone,
        birthDate: participant.birthDate,
        gender: participant.gender,
        guardianName: participant.guardianName,
        guardianPhone: participant.guardianPhone,
        guardianEmail: participant.guardianEmail,
        guardianRelationship: participant.guardianRelationship,
        scoutZone: participant.scoutZone,
        scoutDistrict: participant.scoutDistrict,
        scoutGroup: participant.scoutGroup,
        contingentRole: participant.contingentRole,
        cupoCode: participant.cupoCode,
      },
      medicalRecord,
      qrEmergencyUrl,
      qrDataUrl,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al procesar la solicitud médica');
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = (await req.json()) as MedicalUpdateBody;
    const authHeader = req.headers.get('authorization');

    const adminUser = await getCurrentUser();
    let tokenPayload = null;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      tokenPayload = await verifyMedicalEditToken(token);
    }

    const participant = await prisma.participant.findFirst({
      where: {
        OR: [
          { id },
          { rut: id },
          { medicalRecord: { qrAccessCode: id } },
        ],
      },
      include: {
        medicalRecord: true,
      },
    });

    if (!participant) {
      return NextResponse.json(
        { error: 'Participante no encontrado' },
        { status: 404 }
      );
    }

    const hasAdminAccess = adminUser
      ? participant.eventId
        ? getEventPermissions(adminUser, participant.eventId).canManageMedical
        : adminUser.role === 'SUPER_ADMIN'
      : false;

    const hasEditTokenAccess = Boolean(
      tokenPayload &&
        tokenPayload.participantId === participant.id &&
        tokenPayload.scope === 'MEDICAL_EDIT'
    );

    if (!hasAdminAccess && !hasEditTokenAccess) {
      return NextResponse.json(
        { error: 'No tienes autorización para editar esta ficha médica.' },
        { status: adminUser || tokenPayload ? 403 : 401 }
      );
    }

    const existingMed = participant.medicalRecord;
    const optStr = (val: unknown, fallback?: string | null) =>
      val === undefined ? (fallback ?? null) : typeof val === 'string' && val.trim() ? val.trim() : null;
    const optBool = (val: unknown, fallback?: boolean) =>
      val === undefined ? Boolean(fallback) : Boolean(val);
    const optNullableBool = (val: unknown, fallback?: boolean | null) =>
      val === undefined ? (fallback ?? null) : val === null ? null : Boolean(val);

    const resolvedDrugAllergiesES = optStr(body.drugAllergiesES, existingMed?.drugAllergiesES);
    const resolvedHasDrugAllergies = optBool(
      body.hasDrugAllergies !== undefined ? body.hasDrugAllergies : undefined,
      existingMed?.hasDrugAllergies || Boolean(resolvedDrugAllergiesES)
    );
    const resolvedNoKnownDrugAllergies = optBool(
      body.noKnownDrugAllergies,
      existingMed?.noKnownDrugAllergies
    );
    const resolvedActionPlanES = optStr(body.emergencyActionPlanES, existingMed?.emergencyActionPlanES);
    const parsedWeight = parseOptionalFloat(body.weightKg);

    const translations = translateCompleteMedicalRecord({
      bloodType: body.bloodType,
      drugAllergiesES: resolvedDrugAllergiesES,
      hasDrugAllergies: resolvedHasDrugAllergies,
      allergiesES: body.allergiesES,
      hasSevereAllergies: Boolean(body.hasSevereAllergies),
      carriesEpiPen: Boolean(body.carriesEpiPen),
      chronicConditionsES: body.chronicConditionsES,
      emergencyActionPlanES: resolvedActionPlanES,
      currentMedicationsES: body.currentMedicationsES,
      requiresColdChainMedication: Boolean(body.requiresColdChainMedication),
      dietaryRestrictionsES: body.dietaryRestrictionsES,
      vaccinationRecordsES: body.vaccinationRecordsES,
      tetanusLastDoseYear: body.tetanusLastDoseYear ? String(body.tetanusLastDoseYear) : null,
      pastSurgeriesInjuriesES: body.pastSurgeriesInjuriesES,
      devicesImplantsES: body.devicesImplantsES,
      physicalLimitationsES: body.physicalLimitationsES,
    });

    const clientIp =
      req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || undefined;

    const medicalData = {
      bloodType: body.bloodType || null,
      bloodTypeVerifiedLab: optBool(body.bloodTypeVerifiedLab, existingMed?.bloodTypeVerifiedLab),
      heightCm: parseOptionalFloat(body.heightCm),
      weightKg: parsedWeight,
      weightRecordedAt:
        parsedWeight !== null && parsedWeight !== existingMed?.weightKg
          ? new Date()
          : existingMed?.weightRecordedAt ?? (parsedWeight !== null ? new Date() : null),

      emergencyContactName: body.emergencyContactName || null,
      emergencyContactPhone: body.emergencyContactPhone || null,
      emergencyContactRelation: body.emergencyContactRelation || null,
      emergencyContactEmail: body.emergencyContactEmail || null,
      emergencyContactLanguage: optStr(body.emergencyContactLanguage, existingMed?.emergencyContactLanguage),
      emergencyContactNationality: optStr(body.emergencyContactNationality, existingMed?.emergencyContactNationality),
      emergencyContactAddress: optStr(body.emergencyContactAddress, existingMed?.emergencyContactAddress),
      emergencyContactCommune: optStr(body.emergencyContactCommune, existingMed?.emergencyContactCommune),

      insuranceCompany: body.insuranceCompany || null,
      insurancePolicyNumber: body.insurancePolicyNumber || null,
      insuranceEmergencyPhone: body.insuranceEmergencyPhone || null,

      hasDrugAllergies: resolvedHasDrugAllergies,
      noKnownDrugAllergies: resolvedHasDrugAllergies ? false : resolvedNoKnownDrugAllergies,
      drugAllergiesES: resolvedDrugAllergiesES,
      drugAllergiesEN: translations.drugAllergiesEN,
      drugAllergiesPL: translations.drugAllergiesPL,

      hasSevereAllergies: Boolean(body.hasSevereAllergies),
      carriesEpiPen: Boolean(body.carriesEpiPen),
      allergiesES: body.allergiesES || null,
      allergiesEN: translations.allergiesEN,
      allergiesPL: translations.allergiesPL,
      foodAllergiesJson: optStr(body.foodAllergiesJson, existingMed?.foodAllergiesJson),
      allergySeverityDetails: optStr(body.allergySeverityDetails, existingMed?.allergySeverityDetails),

      hasChronicConditions: Boolean(body.hasChronicConditions),
      chronicConditionsES: body.chronicConditionsES || null,
      chronicConditionsEN: translations.chronicConditionsEN,
      chronicConditionsPL: translations.chronicConditionsPL,
      emergencyActionPlanES: resolvedActionPlanES,
      emergencyActionPlanEN: translations.emergencyActionPlanEN,
      emergencyActionPlanPL: translations.emergencyActionPlanPL,

      takesRegularMedication: Boolean(body.takesRegularMedication),
      requiresColdChainMedication: Boolean(body.requiresColdChainMedication),
      requiresBatteryCharging: optBool(body.requiresBatteryCharging, existingMed?.requiresBatteryCharging),
      requiresPermanentPower: optBool(body.requiresPermanentPower, existingMed?.requiresPermanentPower),
      currentMedicationsES: body.currentMedicationsES || null,
      currentMedicationsEN: translations.currentMedicationsEN,
      currentMedicationsPL: translations.currentMedicationsPL,

      hasReligiousHealthBeliefs: optBool(body.hasReligiousHealthBeliefs, existingMed?.hasReligiousHealthBeliefs),
      religiousHealthBeliefsNote: optStr(body.religiousHealthBeliefsNote, existingMed?.religiousHealthBeliefsNote),

      dietaryRestrictionsES: body.dietaryRestrictionsES || null,
      dietaryRestrictionsEN: translations.dietaryRestrictionsEN,
      dietaryRestrictionsPL: translations.dietaryRestrictionsPL,

      tetanusVaccinated: optNullableBool(body.tetanusVaccinated, existingMed?.tetanusVaccinated),
      tetanusLastDoseYear: body.tetanusLastDoseYear ? String(body.tetanusLastDoseYear) : null,
      diphtheriaVaccinated: optNullableBool(body.diphtheriaVaccinated, existingMed?.diphtheriaVaccinated),
      diphtheriaLastDoseYear:
        body.diphtheriaLastDoseYear === undefined
          ? existingMed?.diphtheriaLastDoseYear ?? null
          : body.diphtheriaLastDoseYear
          ? String(body.diphtheriaLastDoseYear)
          : null,
      tickBorneEncephalitisVaccinated: optNullableBool(
        body.tickBorneEncephalitisVaccinated,
        existingMed?.tickBorneEncephalitisVaccinated
      ),
      mmrVaccinated: optNullableBool(body.mmrVaccinated, existingMed?.mmrVaccinated),
      vaccinationRecordsES: body.vaccinationRecordsES || null,
      vaccinationRecordsEN: translations.vaccinationRecordsEN,
      vaccinationRecordsPL: translations.vaccinationRecordsPL,

      pastSurgeriesInjuriesES: body.pastSurgeriesInjuriesES || null,
      pastSurgeriesInjuriesEN: translations.pastSurgeriesInjuriesEN,
      pastSurgeriesInjuriesPL: translations.pastSurgeriesInjuriesPL,

      devicesImplantsES: body.devicesImplantsES || null,
      devicesImplantsEN: translations.devicesImplantsEN,
      devicesImplantsPL: translations.devicesImplantsPL,

      physicalLimitationsES: body.physicalLimitationsES || null,
      physicalLimitationsEN: translations.physicalLimitationsEN,
      physicalLimitationsPL: translations.physicalLimitationsPL,
      activityComfortJson: optStr(body.activityComfortJson, existingMed?.activityComfortJson),

      requiresGenderNeutralBathrooms: optBool(body.requiresGenderNeutralBathrooms, existingMed?.requiresGenderNeutralBathrooms),
      hasMobilityLimitations: optBool(body.hasMobilityLimitations, existingMed?.hasMobilityLimitations),
      usesWheelchair: optBool(body.usesWheelchair, existingMed?.usesWheelchair),
      usesWalkingAid: optBool(body.usesWalkingAid, existingMed?.usesWalkingAid),
      hasOtherMobilityNeeds: optBool(body.hasOtherMobilityNeeds, existingMed?.hasOtherMobilityNeeds),
      requiresLargerTent: optBool(body.requiresLargerTent, existingMed?.requiresLargerTent),
      hasVisibleDisability: optBool(body.hasVisibleDisability, existingMed?.hasVisibleDisability),
      hasNonVisibleDisability: optBool(body.hasNonVisibleDisability, existingMed?.hasNonVisibleDisability),
      disabilityAdaptationsNote: optStr(body.disabilityAdaptationsNote, existingMed?.disabilityAdaptationsNote),
      hasBlindness: optBool(body.hasBlindness, existingMed?.hasBlindness),
      hasSignificantVisualImpairment: optBool(body.hasSignificantVisualImpairment, existingMed?.hasSignificantVisualImpairment),
      hasDeafness: optBool(body.hasDeafness, existingMed?.hasDeafness),
      hasSignificantHearingImpairment: optBool(body.hasSignificantHearingImpairment, existingMed?.hasSignificantHearingImpairment),
      hasHandArmLimitation: optBool(body.hasHandArmLimitation, existingMed?.hasHandArmLimitation),
      requiresPersonalCaregiver: optBool(body.requiresPersonalCaregiver, existingMed?.requiresPersonalCaregiver),
      personalCaregiverDetails: optStr(body.personalCaregiverDetails, existingMed?.personalCaregiverDetails),

      emergencyTreatmentConsent: Boolean(body.emergencyTreatmentConsent),
      declaredByName: body.declaredByName || null,
      declaredByRut: body.declaredByRut || null,
      declaredByRole: body.declaredByRole || 'APODERADO',
      declaredAt: new Date(),

      completionStatus: 'COMPLETED',
      lastUpdatedIp: clientIp || null,
    };

    const updatedRecord = await prisma.medicalRecord.upsert({
      where: { participantId: participant.id },
      create: {
        participantId: participant.id,
        ...medicalData,
      },
      update: medicalData,
    });

    await prisma.participant.update({
      where: { id: participant.id },
      data: {
        dietaryRestrictions: body.dietaryRestrictionsES || participant.dietaryRestrictions,
        medicalNotes: body.allergiesES
          ? `Alergias: ${body.allergiesES}`
          : participant.medicalNotes,
      },
    });

    const { qrEmergencyUrl, qrDataUrl } = await generateMedicalQr(
      req,
      updatedRecord.qrAccessCode
    );

    return NextResponse.json({
      success: true,
      message: 'Ficha médica guardada y traducida exitosamente al inglés y polaco.',
      medicalRecord: updatedRecord,
      qrEmergencyUrl,
      qrDataUrl,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error interno al guardar la ficha médica');
  }
}
