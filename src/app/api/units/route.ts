import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';

function isAdultMember(p: {
  contingentRole: string;
  birthDate: Date | null;
}): boolean {
  const role = (p.contingentRole || '').toLowerCase();
  if (
    role.includes('responsable') ||
    role.includes('dirigente') ||
    role.includes('ist') ||
    role.includes('cmt') ||
    role.includes('adulto') ||
    role.includes('lider') ||
    role.includes('líder')
  ) {
    return true;
  }
  if (p.birthDate) {
    const age =
      (new Date('2027-07-30').getTime() - p.birthDate.getTime()) /
      (365.25 * 24 * 60 * 60 * 1000);
    if (age >= 18) return true;
  }
  return false;
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const requestedEventId = searchParams.get('eventId');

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

    const participants = await prisma.participant.findMany({
      where: { eventId, status: { not: 'RETIRADO' } },
      orderBy: [{ unitName: 'asc' }, { patrolName: 'asc' }, { lastName: 'asc' }],
      select: {
        id: true,
        rut: true,
        firstName: true,
        lastName: true,
        secondLastName: true,
        email: true,
        phone: true,
        birthDate: true,
        contingentRole: true,
        unit: true,
        unitName: true,
        patrol: true,
        patrolName: true,
        patrolCode: true,
        isPatrolLeaderAdult: true,
        isUnitLeader: true,
      },
    });

    interface PatrolBucket {
      patrolName: string;
      patrolCode: string | null;
      members: Array<{
        id: string;
        rut: string;
        fullName: string;
        contingentRole: string;
        isAdult: boolean;
        isPatrolLeaderAdult: boolean;
        isUnitLeader: boolean;
        email: string | null;
        phone: string | null;
      }>;
    }

    interface UnitBucket {
      unitName: string;
      members: PatrolBucket['members'];
      patrols: Map<string, PatrolBucket>;
    }

    const unitMap = new Map<string, UnitBucket>();

    for (const p of participants) {
      const uName = p.unitName?.trim() || p.unit?.trim() || 'Sin Unidad Asignada';
      const pName = p.patrolName?.trim() || p.patrol?.trim() || 'Sin Patrulla';

      if (!unitMap.has(uName)) {
        unitMap.set(uName, { unitName: uName, members: [], patrols: new Map() });
      }
      const uBucket = unitMap.get(uName)!;

      const memberObj = {
        id: p.id,
        rut: p.rut,
        fullName: `${p.firstName} ${p.lastName} ${p.secondLastName || ''}`.trim(),
        contingentRole: p.contingentRole,
        isAdult: isAdultMember(p),
        isPatrolLeaderAdult: p.isPatrolLeaderAdult,
        isUnitLeader: p.isUnitLeader,
        email: p.email,
        phone: p.phone,
      };
      uBucket.members.push(memberObj);

      if (!uBucket.patrols.has(pName)) {
        uBucket.patrols.set(pName, {
          patrolName: pName,
          patrolCode: p.patrolCode || null,
          members: [],
        });
      }
      uBucket.patrols.get(pName)!.members.push(memberObj);
    }

    let unitsWithoutLeader = 0;
    let totalPatrols = 0;
    let patrolsMultiAdultPending = 0;
    let patrolsWithMultiAdults = 0;

    const units = [...unitMap.values()].map((u) => {
      const isAssignedUnit = u.unitName !== 'Sin Unidad Asignada';
      const unitLeader = u.members.find((m) => m.isUnitLeader) || null;
      const unitAdults = u.members.filter((m) => m.isAdult);
      if (isAssignedUnit && !unitLeader) unitsWithoutLeader++;

      const patrols = [...u.patrols.values()].map((pt) => {
        const isAssignedPatrol = pt.patrolName !== 'Sin Patrulla';
        if (isAssignedPatrol) totalPatrols++;
        const adults = pt.members.filter((m) => m.isAdult);
        const patrolLeaderAdult = pt.members.find((m) => m.isPatrolLeaderAdult) || null;
        const hasMultipleAdults = isAssignedPatrol && adults.length > 1;
        const needsPatrolLeaderSelection = hasMultipleAdults && !patrolLeaderAdult;
        if (hasMultipleAdults) patrolsWithMultiAdults++;
        if (needsPatrolLeaderSelection) patrolsMultiAdultPending++;

        return {
          patrolName: pt.patrolName,
          patrolCode: pt.patrolCode,
          memberCount: pt.members.length,
          adultCount: adults.length,
          hasMultipleAdults,
          needsPatrolLeaderSelection,
          patrolLeaderAdult,
          adults,
          members: pt.members,
        };
      });

      return {
        unitName: u.unitName,
        isAssignedUnit,
        memberCount: u.members.length,
        adultCount: unitAdults.length,
        unitLeader,
        unitAdults,
        patrols,
      };
    });

    return NextResponse.json({
      permissions: {
        canView: perms.canView,
        canManage: perms.canEditParticipants || perms.isEventAdmin,
      },
      summary: {
        totalUnits: units.filter((u) => u.isAssignedUnit).length,
        unitsWithoutLeader,
        totalPatrols,
        patrolsWithMultiAdults,
        patrolsMultiAdultPending,
      },
      units,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al cargar unidades y patrullas');
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      eventId?: string;
      action?: 'setUnitLeader' | 'setPatrolLeaderAdult';
      unitName?: string;
      patrolName?: string;
      participantId?: string | null;
    };

    const { eventId, forbidden } = await resolveAuthorizedEventId(user, body.eventId);
    if (forbidden || !eventId) {
      return NextResponse.json({ error: 'Sin acceso al evento' }, { status: 403 });
    }

    const perms = getEventPermissions(user, eventId);
    if (!perms.canEditParticipants && !perms.isEventAdmin) {
      return NextResponse.json(
        { error: 'No tienes permisos para asignar responsables' },
        { status: 403 }
      );
    }

    if (body.action === 'setUnitLeader') {
      const unitName = body.unitName?.trim();
      if (!unitName) {
        return NextResponse.json({ error: 'unitName requerido' }, { status: 400 });
      }

      await prisma.$transaction(async (tx) => {
        await tx.participant.updateMany({
          where: {
            eventId,
            OR: [{ unitName }, { unit: unitName }],
            isUnitLeader: true,
          },
          data: { isUnitLeader: false },
        });
        if (body.participantId) {
          await tx.participant.updateMany({
            where: { id: body.participantId, eventId },
            data: { isUnitLeader: true },
          });
        }
      });

      return NextResponse.json({ ok: true });
    }

    if (body.action === 'setPatrolLeaderAdult') {
      const patrolName = body.patrolName?.trim();
      if (!patrolName) {
        return NextResponse.json({ error: 'patrolName requerido' }, { status: 400 });
      }

      await prisma.$transaction(async (tx) => {
        await tx.participant.updateMany({
          where: {
            eventId,
            OR: [{ patrolName }, { patrol: patrolName }],
            ...(body.unitName?.trim() ? { unitName: body.unitName.trim() } : {}),
            isPatrolLeaderAdult: true,
          },
          data: { isPatrolLeaderAdult: false },
        });
        if (body.participantId) {
          await tx.participant.updateMany({
            where: { id: body.participantId, eventId },
            data: { isPatrolLeaderAdult: true },
          });
        }
      });

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Acción no soportada' }, { status: 400 });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al actualizar responsable');
  }
}
