import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, resolveAuthorizedEventId, getEventPermissions } from '@/lib/auth';
import {
  calculateFinancialSummary,
  resolveParticipantTargetAmount,
  matchesHealthFilter,
} from '@/lib/finance';
import {
  matchesMedicalFilter,
  resolveParticipantWhere,
} from '@/lib/participantQuery';
import { apiErrorResponse } from '@/lib/apiUtils';
import {
  LANGUAGE_SKILL_KEYS,
  LANGUAGE_SKILL_LABELS,
  formatEventDataValue,
  isLanguageMatrixValue,
  parseCustomFieldsSchema,
  parseParticipantEventData,
} from '@/lib/eventData';
import * as XLSX from 'xlsx';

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

    if (!activeEventId) {
      return NextResponse.json(
        { error: 'No hay un evento activo seleccionado para exportar' },
        { status: 400 }
      );
    }

    const permissions = getEventPermissions(user, activeEventId);
    if (!permissions.canView) {
      return NextResponse.json({ error: 'No tienes acceso a este evento' }, { status: 403 });
    }

    const event = await prisma.event.findUnique({
      where: { id: activeEventId },
      select: { id: true, code: true, currency: true, customFieldsSchema: true },
    });

    const currency = event?.currency || 'USD';
    const eventCode = (event?.code || 'EVENTO').replace(/[^a-zA-Z0-9_-]/g, '_');
    const eventSchema = parseCustomFieldsSchema(event?.customFieldsSchema);
    const schemaKeys = new Set(eventSchema.map((f) => f.key));

    const search = searchParams.get('search')?.trim() || '';
    const role = searchParams.get('role')?.trim() || '';
    const status = searchParams.get('status')?.trim() || '';
    const health = searchParams.get('health')?.trim() || '';
    const medical = searchParams.get('medical')?.trim().toUpperCase() || '';

    const { where, isEmpty } = await resolveParticipantWhere({
      eventId: activeEventId,
      search,
      role,
      status,
    });

    const participants = isEmpty
      ? []
      : await prisma.participant.findMany({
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
              },
            },
            plan: {
              include: {
                installments: { orderBy: { installmentNumber: 'asc' } },
              },
            },
            payments: true,
          },
          orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        });

    const enriched = participants.map((p) => {
      const totalAmount = resolveParticipantTargetAmount(p.targetFeeUSD, p.plan?.totalAmount);
      const fin = calculateFinancialSummary(
        p.plan?.installments || [],
        p.payments || [],
        totalAmount
      );
      return { ...p, financial: fin, totalAmount };
    });

    const filtered = enriched.filter((p) => {
      if (health && health !== 'ALL' && !matchesHealthFilter(p, health)) {
        return false;
      }
      if (medical && medical !== 'ALL' && !matchesMedicalFilter(p.medicalRecord, medical)) {
        return false;
      }
      return true;
    });

    // Discover extra dynamic JSON keys not listed in customFieldsSchema
    const extraEventDataKeys = Array.from(
      new Set(
        filtered.flatMap((p) =>
          Object.keys(parseParticipantEventData(p.eventData)).filter((k) => !schemaKeys.has(k))
        )
      )
    ).sort();

    const dataRows = filtered.map((p) => {
      const remaining = Math.max(0, p.totalAmount - p.financial.totalPaid);
      const parsedEventData = parseParticipantEventData(p.eventData);

      const dynamicCols: Record<string, string> = {};
      for (const field of eventSchema) {
        const val = parsedEventData[field.key];
        if (field.type === 'language_matrix') {
          const matrix = isLanguageMatrixValue(val) ? val : {};
          for (const skill of LANGUAGE_SKILL_KEYS) {
            dynamicCols[`${field.label} - ${LANGUAGE_SKILL_LABELS[skill]}`] =
              matrix[skill]?.trim() || '';
          }
        } else {
          dynamicCols[field.label] = formatEventDataValue(val, field);
        }
      }
      for (const extraKey of extraEventDataKeys) {
        dynamicCols[`Evento JSON: ${extraKey}`] = formatEventDataValue(parsedEventData[extraKey]);
      }

      return {
        'Código Cupo': p.cupoCode || '',
        'RUT': p.rut,
        'Nombres': p.firstName,
        'Primer Apellido': p.lastName,
        'Segundo Apellido': p.secondLastName || '',
        'Nombre Alternativo': p.chosenName || '',
        'Rol Contingente': p.contingentRole,
        'Rol Postulado': p.requestedRole || '',
        'Estado': p.status,
        'Fecha de Baja': p.withdrawnAt
          ? new Date(p.withdrawnAt).toISOString().split('T')[0]
          : '',
        'Correo': p.email,
        'Teléfono': p.phone || '',
        'Nacionalidad': p.nationality || '',
        'Segunda Nacionalidad': p.secondNationality || '',
        'País de Nacimiento': p.birthCountry || '',
        'Lugar de Nacimiento': p.birthPlace || '',
        'Religión': p.religion || '',
        'Nombre de Pila Madre': p.motherFirstName || '',
        'Nombre de Pila Padre': p.fatherFirstName || '',
        'Apellido Madre': p.motherLastName || '',
        'Comuna': p.commune || '',
        'Ciudad': p.city || '',
        'Latitud (Domicilio)': p.homeLatitude ?? '',
        'Longitud (Domicilio)': p.homeLongitude ?? '',
        'Zona Scout': p.scoutZone || '',
        'Distrito Scout': p.scoutDistrict || '',
        'Grupo Scout': p.scoutGroup || '',
        'Grupo Otro (Especificar)': p.otherScoutGroup || '',
        'Territorium': p.territorium || '',
        'Unidad': p.unitName || p.unit || '',
        'Patrulla': p.patrolName || p.patrol || '',
        'Talla Indumentaria': p.uniformSize || '',
        'Registro Polonia': p.polandRegistered || '',
        [`Cuota Final (${currency})`]: p.totalAmount,
        [`Abonado Real (${currency})`]: p.financial.totalPaid,
        [`Saldo Restante (${currency})`]: remaining,
        [`Deuda a Fecha (${currency})`]: p.debtToDateUSD ?? p.financial.overdueAmount,
        'Situación Financiera': p.financialStatusSheet || (p.financial.isFullyPaid ? 'Total Pagado' : 'Al Día'),
        'Nombre Apoderado': p.guardianName || '',
        'Parentesco Apoderado': p.guardianRelationship || '',
        'Teléfono Apoderado': p.guardianPhone || '',
        'Correo Apoderado': p.guardianEmail || '',
        'Tipo Pasaporte': p.passportType || '',
        'Número Pasaporte': p.passportNumber || '',
        'Fecha Emisión Pasaporte': p.passportIssuedAt
          ? new Date(p.passportIssuedAt).toISOString().split('T')[0]
          : '',
        'Fecha Vencimiento Pasaporte': p.passportExpiresAt
          ? new Date(p.passportExpiresAt).toISOString().split('T')[0]
          : '',
        'País Emisor Pasaporte': p.passportCountry || '',
        'Imagen Pasaporte URL': p.passportImageUrl || '',
        'Autorización Participación': p.participationAuthorization || '',
        'Acepta Info Publicada': p.acceptedPublishedInfo ? 'Sí' : 'No',
        'Autoriza Uso Datos': p.acceptedPersonalDataUse ? 'Sí' : 'No',
        'Compromiso Conducta': p.acceptedCodeOfConduct ? 'Sí' : 'No',
        'Acepta Normas Viaje': p.acceptedTravelRules ? 'Sí' : 'No',
        'Firma Consentimiento': p.consentSignatureName || '',
        'Acepta GDPR UE': p.gdprAccepted ? 'Sí' : 'No',
        'Cédula Drive URL': p.idCardUrl || '',
        ...dynamicCols,
        ...(permissions.canGeolocateParticipants
          ? {
              'Latitud': p.lat ?? '',
              'Longitud': p.lon ?? '',
              'Última Ubicación': p.timestamp
                ? new Date(p.timestamp).toISOString()
                : '',
            }
          : {}),
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(dataRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Nómina Contingente AGSCH');

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    const date = new Date().toISOString().split('T')[0];
    const filename = `Contingente_AGSCH_${eventCode}_${date}.xlsx`;

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al exportar los datos', 500);
  }
}
