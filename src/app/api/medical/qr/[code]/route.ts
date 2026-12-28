import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiErrorResponse } from '@/lib/apiUtils';
import { generateMedicalQr } from '@/lib/qr';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await params;

    const medicalRecord = await prisma.medicalRecord.findUnique({
      where: { qrAccessCode: code },
      include: {
        participant: {
          select: {
            id: true,
            eventId: true,
            rut: true,
            firstName: true,
            lastName: true,
            secondLastName: true,
            chosenName: true,
            contingentRole: true,
            birthDate: true,
            gender: true,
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
            event: {
              select: {
                name: true,
                shortName: true,
                contactPhone: true,
                contactEmail: true,
              },
            },
          },
        },
      },
    });

    if (!medicalRecord) {
      return NextResponse.json(
        { error: 'Ficha médica no encontrada o código QR no válido.' },
        {
          status: 404,
          headers: {
            'Cache-Control': 'no-store, private',
            'Referrer-Policy': 'no-referrer',
            'X-Robots-Tag': 'noindex, nofollow, noarchive',
          },
        }
      );
    }

    // Herencia automática de seguro de viaje: MedicalRecord -> ParticipantInsurance -> póliza colectiva activa del evento
    let resolvedInsuranceCompany = medicalRecord.insuranceCompany;
    let resolvedInsurancePolicyNumber = medicalRecord.insurancePolicyNumber;
    let resolvedInsuranceEmergencyPhone = medicalRecord.insuranceEmergencyPhone;
    let resolvedInsuranceSource: 'MEDICAL_RECORD' | 'PARTICIPANT_INSURANCE' | 'EVENT_POLICY' | null =
      resolvedInsuranceCompany || resolvedInsurancePolicyNumber ? 'MEDICAL_RECORD' : null;

    const pIns = medicalRecord.participant.insurance;
    if (!resolvedInsuranceCompany && pIns && pIns.status !== 'EXCLUIDO' && pIns.status !== 'CANCELADO') {
      if (pIns.policy) {
        resolvedInsuranceCompany = pIns.policy.providerName;
        resolvedInsurancePolicyNumber =
          pIns.certificateNumber || pIns.policy.policyNumber || resolvedInsurancePolicyNumber;
        resolvedInsuranceEmergencyPhone =
          pIns.policy.emergencyPhone || resolvedInsuranceEmergencyPhone;
        resolvedInsuranceSource = 'PARTICIPANT_INSURANCE';
      }
    }

    if (!resolvedInsuranceCompany && medicalRecord.participant.eventId) {
      const activePolicy = await prisma.eventInsurancePolicy.findFirst({
        where: { eventId: medicalRecord.participant.eventId, isActive: true },
        orderBy: { createdAt: 'desc' },
        select: {
          providerName: true,
          policyNumber: true,
          emergencyPhone: true,
        },
      });
      if (activePolicy) {
        resolvedInsuranceCompany = activePolicy.providerName;
        resolvedInsurancePolicyNumber =
          pIns?.certificateNumber || activePolicy.policyNumber || resolvedInsurancePolicyNumber;
        resolvedInsuranceEmergencyPhone =
          activePolicy.emergencyPhone || resolvedInsuranceEmergencyPhone;
        resolvedInsuranceSource = 'EVENT_POLICY';
      }
    }

    const { qrEmergencyUrl, qrDataUrl } = await generateMedicalQr(
      req,
      medicalRecord.qrAccessCode
    );

    // Minimización RODO/GDPR: omitimos IP, RUT del firmante y dirección domiciliaria privada chilena del contacto en el endpoint público QR
    const {
      participant: rawParticipant,
      lastUpdatedIp: _omittedIp,
      declaredByRut: _omittedRut,
      emergencyContactAddress: _omittedAddr,
      emergencyContactCommune: _omittedCommune,
      ...restMedicalRecord
    } = medicalRecord;
    void _omittedIp;
    void _omittedRut;
    void _omittedAddr;
    void _omittedCommune;

    const { insurance: _omittedIns, eventId: _omittedEventId, ...participantInfo } = rawParticipant;
    void _omittedIns;
    void _omittedEventId;

    const sanitizedMedicalRecord = {
      ...restMedicalRecord,
      insuranceCompany: resolvedInsuranceCompany,
      insurancePolicyNumber: resolvedInsurancePolicyNumber,
      insuranceEmergencyPhone: resolvedInsuranceEmergencyPhone,
      insuranceSource: resolvedInsuranceSource,
    };

    return NextResponse.json(
      {
        success: true,
        participant: participantInfo,
        medicalRecord: sanitizedMedicalRecord,
        qrEmergencyUrl,
        qrDataUrl,
      },
      {
        headers: {
          'Cache-Control': 'no-store, private',
          'Referrer-Policy': 'no-referrer',
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
        },
      }
    );
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al procesar consulta de emergencia');
  }
}
