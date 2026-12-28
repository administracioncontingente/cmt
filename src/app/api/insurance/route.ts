import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { apiErrorResponse, parseOptionalDate } from '@/lib/apiUtils';
import { validateAndStoreFile } from '@/lib/paymentService';

const INSURANCE_STATUSES = [
  'PENDIENTE',
  'EMITIDO',
  'ACTIVO',
  'EXCLUIDO',
  'CANCELADO',
] as const;

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const requestedEventId = searchParams.get('eventId');
  const statusFilter = searchParams.get('status') || 'ALL';
  const search = searchParams.get('search')?.trim() || '';
  const exportFormat = searchParams.get('export');
  const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(10, Number.parseInt(searchParams.get('pageSize') || '50', 10) || 50)
  );

  try {
    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      requestedEventId
    );
    if (forbidden || !eventId) {
      return NextResponse.json({ error: 'Sin acceso al evento' }, { status: 403 });
    }

    const perms = getEventPermissions(user, eventId);
    if (!perms.canView) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    const [event, policies, allActiveParticipantsCount, statusGroups] =
      await Promise.all([
        prisma.event.findUnique({
          where: { id: eventId },
          select: { id: true, code: true, name: true, startDate: true, endDate: true },
        }),
        prisma.eventInsurancePolicy.findMany({
          where: { eventId },
          orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
          include: { _count: { select: { enrollments: true } } },
        }),
        prisma.participant.count({
          where: { eventId, status: { not: 'RETIRADO' } },
        }),
        prisma.participantInsurance.groupBy({
          by: ['status'],
          where: { eventId, participant: { status: { not: 'RETIRADO' } } },
          _count: true,
        }),
      ]);

    if (!event) {
      return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 });
    }

    const counts: Record<string, number> = {
      PENDIENTE: 0,
      EMITIDO: 0,
      ACTIVO: 0,
      EXCLUIDO: 0,
      CANCELADO: 0,
    };
    let enrolledTotal = 0;
    for (const g of statusGroups) {
      counts[g.status] = g._count;
      enrolledTotal += g._count;
    }
    const implicitPending = Math.max(0, allActiveParticipantsCount - enrolledTotal);
    const totalPending = counts.PENDIENTE + implicitPending;
    const coveredCount = counts.EMITIDO + counts.ACTIVO;
    const coveragePct =
      allActiveParticipantsCount > 0
        ? Math.round((coveredCount / allActiveParticipantsCount) * 1000) / 10
        : 0;

    const where: Prisma.ParticipantWhereInput = {
      eventId,
      status: { not: 'RETIRADO' },
    };

    if (search) {
      where.OR = [
        { rut: { contains: search, mode: 'insensitive' } },
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        {
          insurance: {
            is: { certificateNumber: { contains: search, mode: 'insensitive' } },
          },
        },
      ];
    }

    if (statusFilter !== 'ALL') {
      if (statusFilter === 'PENDIENTE') {
        where.OR = [
          { insurance: { is: null } },
          { insurance: { is: { status: 'PENDIENTE' } } },
        ];
      } else {
        where.insurance = { is: { status: statusFilter } };
      }
    }

    if (exportFormat === 'csv') {
      const exportRows = await prisma.participant.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        select: {
          rut: true,
          firstName: true,
          lastName: true,
          secondLastName: true,
          birthDate: true,
          email: true,
          phone: true,
          contingentRole: true,
          unitName: true,
          insurance: {
            select: {
              status: true,
              certificateNumber: true,
              validFrom: true,
              validTo: true,
              policy: { select: { providerName: true, policyNumber: true } },
            },
          },
        },
      });

      const esc = (v: string | null | undefined) =>
        `"${String(v ?? '').replace(/"/g, '""')}"`;

      const lines = [
        [
          'RUT',
          'Nombres',
          'Apellido Paterno',
          'Apellido Materno',
          'Fecha Nacimiento',
          'Email',
          'Teléfono',
          'Rol',
          'Unidad',
          'Estado Seguro',
          'Aseguradora',
          'N° Póliza',
          'N° Voucher / Certificado',
          'Vigencia Desde',
          'Vigencia Hasta',
        ].join(','),
      ];

      for (const p of exportRows) {
        lines.push(
          [
            esc(p.rut),
            esc(p.firstName),
            esc(p.lastName),
            esc(p.secondLastName),
            esc(p.birthDate ? p.birthDate.toISOString().slice(0, 10) : ''),
            esc(p.email),
            esc(p.phone),
            esc(p.contingentRole),
            esc(p.unitName),
            esc(p.insurance?.status || 'PENDIENTE'),
            esc(p.insurance?.policy?.providerName),
            esc(p.insurance?.policy?.policyNumber),
            esc(p.insurance?.certificateNumber),
            esc(
              p.insurance?.validFrom
                ? p.insurance.validFrom.toISOString().slice(0, 10)
                : ''
            ),
            esc(
              p.insurance?.validTo
                ? p.insurance.validTo.toISOString().slice(0, 10)
                : ''
            ),
          ].join(',')
        );
      }

      return new NextResponse(lines.join('\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="seguros_${event.code}.csv"`,
        },
      });
    }

    const [total, participants] = await Promise.all([
      prisma.participant.count({ where }),
      prisma.participant.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          rut: true,
          firstName: true,
          lastName: true,
          secondLastName: true,
          chosenName: true,
          email: true,
          birthDate: true,
          contingentRole: true,
          unitName: true,
          insurance: {
            include: {
              policy: {
                select: { id: true, providerName: true, policyNumber: true, planName: true },
              },
            },
          },
        },
      }),
    ]);

    return NextResponse.json({
      event,
      permissions: {
        canView: perms.canView,
        canManage: perms.canManageFinance || perms.isEventAdmin || perms.canEditParticipants,
        isEventAdmin: perms.isEventAdmin,
      },
      policies,
      summary: {
        activeParticipants: allActiveParticipantsCount,
        coveredCount,
        emitidoCount: counts.EMITIDO,
        activoCount: counts.ACTIVO,
        pendienteCount: totalPending,
        excluidoCount: counts.EXCLUIDO + counts.CANCELADO,
        coveragePct,
      },
      participants,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al cargar el módulo de seguros');
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    let payload: Record<string, string> = {};
    let file: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      for (const [k, v] of form.entries()) {
        if (k === 'certificate' && v instanceof File && v.size > 0) {
          file = v;
        } else if (typeof v === 'string') {
          payload[k] = v;
        }
      }
    } else {
      payload = (await req.json()) as Record<string, string>;
    }

    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      payload.eventId
    );
    if (forbidden || !eventId) {
      return NextResponse.json({ error: 'Sin acceso al evento' }, { status: 403 });
    }

    const perms = getEventPermissions(user, eventId);
    if (!perms.canManageFinance && !perms.isEventAdmin && !perms.canEditParticipants) {
      return NextResponse.json(
        { error: 'No tienes permisos para gestionar seguros' },
        { status: 403 }
      );
    }

    const action = payload.action || 'savePolicy';

    if (action === 'savePolicy') {
      const providerName = payload.providerName?.trim();
      const policyNumber = payload.policyNumber?.trim();
      if (!providerName || !policyNumber) {
        return NextResponse.json(
          { error: 'Aseguradora y N° de póliza son obligatorios' },
          { status: 400 }
        );
      }

      const validFrom = payload.validFrom ? parseOptionalDate(payload.validFrom) : null;
      const validTo = payload.validTo ? parseOptionalDate(payload.validTo) : null;

      let certificateUrl: string | undefined;
      if (file) {
        const stored = await validateAndStoreFile(prisma, eventId, file, 'receipt');
        certificateUrl = stored.url;
      }

      if (payload.policyId) {
        const existing = await prisma.eventInsurancePolicy.findFirst({
          where: { id: payload.policyId, eventId },
          select: { id: true },
        });
        if (!existing) {
          return NextResponse.json({ error: 'Póliza no encontrada' }, { status: 404 });
        }
        const policy = await prisma.eventInsurancePolicy.update({
          where: { id: existing.id },
          data: {
            providerName,
            policyNumber,
            planName: payload.planName?.trim() || null,
            coverageSummary: payload.coverageSummary?.trim() || null,
            emergencyPhone: payload.emergencyPhone?.trim() || null,
            emergencyEmail: payload.emergencyEmail?.trim() || null,
            validFrom,
            validTo,
            notes: payload.notes?.trim() || null,
            ...(certificateUrl ? { certificateUrl } : {}),
          },
        });
        return NextResponse.json({ policy });
      }

      const policy = await prisma.eventInsurancePolicy.create({
        data: {
          eventId,
          providerName,
          policyNumber,
          planName: payload.planName?.trim() || null,
          coverageSummary: payload.coverageSummary?.trim() || null,
          emergencyPhone: payload.emergencyPhone?.trim() || null,
          emergencyEmail: payload.emergencyEmail?.trim() || null,
          validFrom,
          validTo,
          certificateUrl: certificateUrl || null,
          isActive: true,
          notes: payload.notes?.trim() || null,
        },
      });
      return NextResponse.json({ policy }, { status: 201 });
    }

    if (action === 'bulkAssign') {
      const policyId = payload.policyId?.trim();
      if (!policyId) {
        return NextResponse.json({ error: 'Selecciona una póliza' }, { status: 400 });
      }
      const policy = await prisma.eventInsurancePolicy.findFirst({
        where: { id: policyId, eventId },
      });
      if (!policy) {
        return NextResponse.json({ error: 'Póliza no encontrada' }, { status: 404 });
      }

      const nextStatus = (payload.status || 'EMITIDO').toUpperCase();
      if (!INSURANCE_STATUSES.includes(nextStatus as (typeof INSURANCE_STATUSES)[number])) {
        return NextResponse.json({ error: 'Estado inválido' }, { status: 400 });
      }

      const activeParticipants = await prisma.participant.findMany({
        where: { eventId, status: { not: 'RETIRADO' } },
        select: {
          id: true,
          insurance: { select: { id: true, status: true } },
        },
      });

      const toCreate = activeParticipants
        .filter((p) => !p.insurance)
        .map((p) => ({
          eventId,
          participantId: p.id,
          policyId: policy.id,
          status: nextStatus,
          validFrom: policy.validFrom,
          validTo: policy.validTo,
          issuedAt: new Date(),
        }));

      const toUpdateIds = activeParticipants
        .filter((p) => p.insurance && p.insurance.status === 'PENDIENTE')
        .map((p) => p.insurance!.id);

      if (toCreate.length > 0) {
        await prisma.participantInsurance.createMany({
          data: toCreate,
          skipDuplicates: true,
        });
      }
      if (toUpdateIds.length > 0) {
        await prisma.participantInsurance.updateMany({
          where: { id: { in: toUpdateIds } },
          data: {
            policyId: policy.id,
            status: nextStatus,
            validFrom: policy.validFrom,
            validTo: policy.validTo,
            issuedAt: new Date(),
          },
        });
      }

      return NextResponse.json({
        createdCount: toCreate.length,
        updatedCount: toUpdateIds.length,
      });
    }

    if (action === 'upsertParticipant') {
      const participantId = payload.participantId?.trim();
      if (!participantId) {
        return NextResponse.json({ error: 'participantId requerido' }, { status: 400 });
      }
      const participant = await prisma.participant.findFirst({
        where: { id: participantId, eventId },
        select: { id: true },
      });
      if (!participant) {
        return NextResponse.json(
          { error: 'Participante no pertenece a este evento' },
          { status: 404 }
        );
      }

      const status = (payload.status || 'PENDIENTE').toUpperCase();
      if (!INSURANCE_STATUSES.includes(status as (typeof INSURANCE_STATUSES)[number])) {
        return NextResponse.json({ error: 'Estado inválido' }, { status: 400 });
      }

      let policyId: string | null = payload.policyId?.trim() || null;
      if (policyId) {
        const pol = await prisma.eventInsurancePolicy.findFirst({
          where: { id: policyId, eventId },
          select: { id: true },
        });
        if (!pol) policyId = null;
      }

      let certificateUrl: string | undefined;
      if (file) {
        const stored = await validateAndStoreFile(prisma, eventId, file, 'receipt');
        certificateUrl = stored.url;
      }

      const validFrom = payload.validFrom ? parseOptionalDate(payload.validFrom) : null;
      const validTo = payload.validTo ? parseOptionalDate(payload.validTo) : null;

      const record = await prisma.participantInsurance.upsert({
        where: { participantId: participant.id },
        update: {
          policyId,
          status,
          certificateNumber: payload.certificateNumber?.trim() || null,
          validFrom,
          validTo,
          notes: payload.notes?.trim() || null,
          ...(status === 'EMITIDO' || status === 'ACTIVO'
            ? { issuedAt: new Date() }
            : {}),
          ...(certificateUrl ? { certificateUrl } : {}),
        },
        create: {
          eventId,
          participantId: participant.id,
          policyId,
          status,
          certificateNumber: payload.certificateNumber?.trim() || null,
          certificateUrl: certificateUrl || null,
          validFrom,
          validTo,
          issuedAt: status === 'EMITIDO' || status === 'ACTIVO' ? new Date() : null,
          notes: payload.notes?.trim() || null,
        },
      });

      return NextResponse.json({ insurance: record });
    }

    return NextResponse.json({ error: 'Acción no soportada' }, { status: 400 });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al guardar información de seguro');
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const policyId = searchParams.get('policyId');
  if (!policyId) {
    return NextResponse.json({ error: 'policyId requerido' }, { status: 400 });
  }

  try {
    const existing = await prisma.eventInsurancePolicy.findUnique({
      where: { id: policyId },
      select: { id: true, eventId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Póliza no encontrada' }, { status: 404 });
    }
    if (!getEventPermissions(user, existing.eventId).isEventAdmin) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }
    await prisma.eventInsurancePolicy.delete({ where: { id: policyId } });
    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al eliminar póliza');
  }
}
