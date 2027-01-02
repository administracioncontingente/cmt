import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { getRequestMeta, logAudit } from '@/lib/auditLog';
import { formatParticipantDisplayName } from '@/lib/participantName';
import { normalizeRoleKey } from '@/lib/roles';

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

    const [eventUnits, participants] = await Promise.all([
      prisma.eventUnit.findMany({
        where: { eventId },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: {
          patrols: {
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          },
        },
      }),
      prisma.participant.findMany({
        where: {
          eventId,
          status: { not: 'RETIRADO' },
          contingentRole: { notIn: ['IST', 'CMT'] },
        },
        orderBy: [{ unitName: 'asc' }, { patrolName: 'asc' }, { lastName: 'asc' }],
        select: {
          id: true,
          rut: true,
          firstName: true,
          lastName: true,
          secondLastName: true,
          chosenName: true,
          email: true,
          phone: true,
          birthDate: true,
          contingentRole: true,
          territorium: true,
          unit: true,
          unitName: true,
          patrol: true,
          patrolName: true,
          patrolCode: true,
          isPatrolLeaderAdult: true,
          isUnitLeader: true,
          scoutGroup: true,
          scoutDistrict: true,
          scoutDistrictRef: { select: { name: true } },
          scoutGroupRef: {
            select: {
              name: true,
              district: { select: { name: true } },
            },
          },
        },
      }),
    ]);

    const visibleEventUnits = eventUnits.filter((eu) => {
      const name = (eu.name || '').trim().toUpperCase();
      return name !== 'IST' && name !== 'CMT';
    });

    const visibleParticipants = participants.filter((p) => {
      const roleKey = normalizeRoleKey(p.contingentRole);
      if (roleKey === 'IST' || roleKey === 'CMT') return false;
      const unitVal = (p.unitName || p.unit || '').trim().toUpperCase();
      return unitVal !== 'IST' && unitVal !== 'CMT';
    });

    interface MemberItem {
      id: string;
      rut: string;
      fullName: string;
      lastName: string;
      contingentRole: string;
      isAdult: boolean;
      isPatrolLeaderAdult: boolean;
      isUnitLeader: boolean;
      email: string | null;
      phone: string | null;
      scoutGroup: string | null;
      scoutDistrict: string | null;
    }

    interface PatrolBucket {
      patrolId: string | null;
      patrolName: string;
      patrolCode: string | null;
      maxCapacity: number;
      notes: string | null;
      members: MemberItem[];
    }

    interface UnitBucket {
      unitId: string | null;
      unitName: string;
      code: string | null;
      territorium: string | null;
      notes: string | null;
      members: MemberItem[];
      patrols: Map<string, PatrolBucket>;
    }

    const unitMap = new Map<string, UnitBucket>();

    // 1. Seed from EventUnit & EventPatrol catalog first (so empty units/patrols appear too)
    for (const eu of visibleEventUnits) {
      const patrolMap = new Map<string, PatrolBucket>();
      for (const ep of eu.patrols) {
        patrolMap.set(ep.name, {
          patrolId: ep.id,
          patrolName: ep.name,
          patrolCode: ep.code,
          maxCapacity: ep.maxCapacity,
          notes: ep.notes,
          members: [],
        });
      }
      unitMap.set(eu.name, {
        unitId: eu.id,
        unitName: eu.name,
        code: eu.code,
        territorium: eu.territorium,
        notes: eu.notes,
        members: [],
        patrols: patrolMap,
      });
    }

    // 2. Merge active participants
    for (const p of visibleParticipants) {
      const uName = p.unitName?.trim() || p.unit?.trim() || 'Sin Unidad Asignada';
      const pName = p.patrolName?.trim() || p.patrol?.trim() || 'Sin Patrulla';

      if (!unitMap.has(uName)) {
        unitMap.set(uName, {
          unitId: null,
          unitName: uName,
          code: null,
          territorium: p.territorium || null,
          notes: null,
          members: [],
          patrols: new Map(),
        });
      }
      const uBucket = unitMap.get(uName)!;

      const resolvedDistrict =
        p.scoutDistrictRef?.name?.trim() ||
        p.scoutGroupRef?.district?.name?.trim() ||
        p.scoutDistrict?.trim() ||
        null;
      const resolvedGroup =
        p.scoutGroupRef?.name?.trim() || p.scoutGroup?.trim() || null;

      const memberObj: MemberItem = {
        id: p.id,
        rut: p.rut,
        fullName: formatParticipantDisplayName(p),
        lastName: (p.lastName || '').trim(),
        contingentRole: p.contingentRole,
        isAdult: isAdultMember(p),
        isPatrolLeaderAdult: p.isPatrolLeaderAdult,
        isUnitLeader: p.isUnitLeader,
        email: p.email,
        phone: p.phone,
        scoutGroup: resolvedGroup,
        scoutDistrict: resolvedDistrict,
      };
      uBucket.members.push(memberObj);

      if (!uBucket.patrols.has(pName)) {
        uBucket.patrols.set(pName, {
          patrolId: null,
          patrolName: pName,
          patrolCode: p.patrolCode || null,
          maxCapacity: 10,
          notes: null,
          members: [],
        });
      }
      const ptBucket = uBucket.patrols.get(pName)!;
      if (!ptBucket.patrolCode && p.patrolCode) ptBucket.patrolCode = p.patrolCode;
      ptBucket.members.push(memberObj);
    }

    const compareByLastName = (a: MemberItem, b: MemberItem) => {
      const lnCmp = a.lastName.localeCompare(b.lastName, 'es', {
        sensitivity: 'base',
      });
      if (lnCmp !== 0) return lnCmp;
      return a.fullName.localeCompare(b.fullName, 'es', {
        sensitivity: 'base',
      });
    };

    const getPatrolSortTier = (m: MemberItem) => {
      if (m.isPatrolLeaderAdult) return 0;
      if (m.isAdult) return 1;
      return 2;
    };

    const comparePatrolMembers = (a: MemberItem, b: MemberItem) => {
      const tierDiff = getPatrolSortTier(a) - getPatrolSortTier(b);
      if (tierDiff !== 0) return tierDiff;
      return compareByLastName(a, b);
    };

    let unitsWithoutLeader = 0;
    let totalPatrols = 0;
    let patrolsMultiAdultPending = 0;
    let patrolsWithMultiAdults = 0;
    let unassignedMembers = 0;

    const units = [...unitMap.values()].map((u) => {
      const isAssignedUnit = u.unitName !== 'Sin Unidad Asignada';
      const unitLeader = u.members.find((m) => m.isUnitLeader) || null;
      const unitAdults = u.members.filter((m) => m.isAdult).sort(compareByLastName);
      if (isAssignedUnit && !unitLeader) unitsWithoutLeader++;

      const patrols = [...u.patrols.values()].map((pt) => {
        const isAssignedPatrol = pt.patrolName !== 'Sin Patrulla';
        if (isAssignedPatrol) totalPatrols++;
        if (!isAssignedUnit || !isAssignedPatrol) {
          unassignedMembers += pt.members.length;
        }
        const sortedMembers = [...pt.members].sort(comparePatrolMembers);
        const adults = sortedMembers.filter((m) => m.isAdult);
        const patrolLeaderAdult =
          sortedMembers.find((m) => m.isPatrolLeaderAdult) || null;
        const hasMultipleAdults = isAssignedPatrol && adults.length > 1;
        const needsPatrolLeaderSelection = hasMultipleAdults && !patrolLeaderAdult;
        if (hasMultipleAdults) patrolsWithMultiAdults++;
        if (needsPatrolLeaderSelection) patrolsMultiAdultPending++;

        return {
          patrolId: pt.patrolId,
          patrolName: pt.patrolName,
          patrolCode: pt.patrolCode,
          maxCapacity: pt.maxCapacity,
          notes: pt.notes,
          isAssignedPatrol,
          memberCount: sortedMembers.length,
          adultCount: adults.length,
          hasMultipleAdults,
          needsPatrolLeaderSelection,
          patrolLeaderAdult,
          adults,
          members: sortedMembers,
        };
      });

      return {
        unitId: u.unitId,
        unitName: u.unitName,
        code: u.code,
        territorium: u.territorium,
        notes: u.notes,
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
        unassignedMembers,
      },
      units,
      allMembers: visibleParticipants.map((p) => ({
        id: p.id,
        rut: p.rut,
        fullName: formatParticipantDisplayName(p),
        contingentRole: p.contingentRole,
        scoutGroup: p.scoutGroupRef?.name?.trim() || p.scoutGroup?.trim() || null,
        scoutDistrict:
          p.scoutDistrictRef?.name?.trim() ||
          p.scoutGroupRef?.district?.name?.trim() ||
          p.scoutDistrict?.trim() ||
          null,
        unitName: p.unitName || p.unit || null,
        patrolName: p.patrolName || p.patrol || null,
        isUnitLeader: p.isUnitLeader,
        isPatrolLeaderAdult: p.isPatrolLeaderAdult,
      })),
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
    const body = (await req.json()) as Record<string, unknown>;
    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      typeof body.eventId === 'string' ? body.eventId : null
    );
    if (forbidden || !eventId) {
      return NextResponse.json({ error: 'Sin acceso al evento' }, { status: 403 });
    }

    const perms = getEventPermissions(user, eventId);
    if (!perms.canEditParticipants && !perms.isEventAdmin) {
      return NextResponse.json(
        { error: 'No tienes permisos para gestionar unidades y patrullas' },
        { status: 403 }
      );
    }

    const action = typeof body.action === 'string' ? body.action : '';
    const { ipAddress, userAgent } = getRequestMeta(req);
    const logUnitAudit = (
      auditAction: string,
      entityType: string,
      entityId: string | null,
      changes: Record<string, unknown>
    ) =>
      logAudit({
        eventId,
        userId: user.id,
        userEmail: user.email,
        userName: user.name,
        action: auditAction,
        entityType,
        entityId,
        source: 'UI',
        changes,
        ipAddress,
        userAgent,
      });

    // 1. Set Unit Leader
    if (action === 'setUnitLeader') {
      const unitName = typeof body.unitName === 'string' ? body.unitName.trim() : '';
      if (!unitName) {
        return NextResponse.json({ error: 'unitName requerido' }, { status: 400 });
      }
      const participantId =
        typeof body.participantId === 'string' ? body.participantId.trim() : null;

      await prisma.$transaction(async (tx) => {
        await tx.participant.updateMany({
          where: {
            eventId,
            OR: [{ unitName }, { unit: unitName }],
            isUnitLeader: true,
          },
          data: { isUnitLeader: false },
        });
        if (participantId) {
          await tx.participant.updateMany({
            where: { id: participantId, eventId },
            data: { isUnitLeader: true },
          });
        }
      });

      await logUnitAudit('UPDATE', 'EventUnit', typeof body.id === 'string' ? body.id : typeof body.participantId === 'string' ? body.participantId : null, { action: 'setUnitLeader', unitName: body.unitName ?? null, patrolName: body.patrolName ?? null, name: body.name ?? null });
      return NextResponse.json({ ok: true });
    }

    // 2. Set Patrol Leader Adult
    if (action === 'setPatrolLeaderAdult') {
      const patrolName =
        typeof body.patrolName === 'string' ? body.patrolName.trim() : '';
      const unitName = typeof body.unitName === 'string' ? body.unitName.trim() : '';
      if (!patrolName) {
        return NextResponse.json({ error: 'patrolName requerido' }, { status: 400 });
      }
      const participantId =
        typeof body.participantId === 'string' ? body.participantId.trim() : null;

      await prisma.$transaction(async (tx) => {
        await tx.participant.updateMany({
          where: {
            eventId,
            OR: [{ patrolName }, { patrol: patrolName }],
            ...(unitName ? { unitName } : {}),
            isPatrolLeaderAdult: true,
          },
          data: { isPatrolLeaderAdult: false },
        });
        if (participantId) {
          await tx.participant.updateMany({
            where: { id: participantId, eventId },
            data: { isPatrolLeaderAdult: true },
          });
        }
      });

      await logUnitAudit('UPDATE', 'EventPatrol', typeof body.id === 'string' ? body.id : typeof body.participantId === 'string' ? body.participantId : null, { action: 'setPatrolLeaderAdult', unitName: body.unitName ?? null, patrolName: body.patrolName ?? null, name: body.name ?? null });
      return NextResponse.json({ ok: true });
    }

    // 3. Create Unit
    if (action === 'createUnit') {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) {
        return NextResponse.json(
          { error: 'El nombre de la unidad es obligatorio' },
          { status: 400 }
        );
      }
      const unit = await prisma.eventUnit.create({
        data: {
          eventId,
          code: typeof body.code === 'string' ? body.code.trim() || null : null,
          name,
          territorium:
            typeof body.territorium === 'string'
              ? body.territorium.trim() || null
              : null,
          notes: typeof body.notes === 'string' ? body.notes.trim() || null : null,
        },
      });
      await logUnitAudit('CREATE', 'EventUnit', unit.id, { before: {}, after: { name: unit.name } });
      return NextResponse.json({ unit }, { status: 201 });
    }

    // 4. Update Unit (and rename participants' unitName if changed)
    if (action === 'updateUnit') {
      const unitId = typeof body.unitId === 'string' ? body.unitId.trim() : '';
      const oldName = typeof body.oldName === 'string' ? body.oldName.trim() : '';
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) {
        return NextResponse.json(
          { error: 'El nombre de la unidad es obligatorio' },
          { status: 400 }
        );
      }
      const code = typeof body.code === 'string' ? body.code.trim() || null : null;
      const territorium =
        typeof body.territorium === 'string' ? body.territorium.trim() || null : null;
      const notes = typeof body.notes === 'string' ? body.notes.trim() || null : null;

      await prisma.$transaction(async (tx) => {
        if (unitId) {
          await tx.eventUnit.updateMany({
            where: { id: unitId, eventId },
            data: { code, name, territorium, notes },
          });
        } else {
          await tx.eventUnit.upsert({
            where: { eventId_name: { eventId, name } },
            update: { code, territorium, notes },
            create: { eventId, code, name, territorium, notes },
          });
        }
        const sourceName = oldName || name;
        await tx.participant.updateMany({
          where: {
            eventId,
            OR: [{ unitName: sourceName }, { unit: sourceName }],
          },
          data: {
            unitName: name,
            ...(territorium !== null ? { territorium } : {}),
          },
        });
      });

      await logUnitAudit('UPDATE', 'EventUnit', typeof body.id === 'string' ? body.id : typeof body.participantId === 'string' ? body.participantId : null, { action: 'updateUnit', unitName: body.unitName ?? null, patrolName: body.patrolName ?? null, name: body.name ?? null });
      return NextResponse.json({ ok: true });
    }

    // 5. Delete Unit
    if (action === 'deleteUnit') {
      const unitId = typeof body.unitId === 'string' ? body.unitId.trim() : '';
      const unitName = typeof body.unitName === 'string' ? body.unitName.trim() : '';

      await prisma.$transaction(async (tx) => {
        if (unitId) {
          await tx.eventUnit.deleteMany({ where: { id: unitId, eventId } });
        }
        if (unitName && unitName !== 'Sin Unidad Asignada') {
          await tx.participant.updateMany({
            where: { eventId, OR: [{ unitName }, { unit: unitName }] },
            data: {
              unitName: null,
              unit: null,
              patrolName: null,
              patrol: null,
              patrolCode: null,
              isUnitLeader: false,
              isPatrolLeaderAdult: false,
            },
          });
        }
      });

      await logUnitAudit('DELETE', 'EventUnit', typeof body.id === 'string' ? body.id : typeof body.participantId === 'string' ? body.participantId : null, { action: 'deleteUnit', unitName: body.unitName ?? null, patrolName: body.patrolName ?? null, name: body.name ?? null });
      return NextResponse.json({ ok: true });
    }

    // 6. Create Patrol
    if (action === 'createPatrol') {
      const unitName = typeof body.unitName === 'string' ? body.unitName.trim() : '';
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!unitName || !name) {
        return NextResponse.json(
          { error: 'Unidad y nombre de patrulla son obligatorios' },
          { status: 400 }
        );
      }

      const unitRecord = await prisma.eventUnit.upsert({
        where: { eventId_name: { eventId, name: unitName } },
        update: {},
        create: { eventId, name: unitName },
      });

      const patrol = await prisma.eventPatrol.create({
        data: {
          unitId: unitRecord.id,
          code: typeof body.code === 'string' ? body.code.trim() || null : null,
          name,
          maxCapacity: Math.max(1, Number(body.maxCapacity) || 10),
          notes: typeof body.notes === 'string' ? body.notes.trim() || null : null,
        },
      });
      await logUnitAudit('CREATE', 'EventPatrol', patrol.id, { before: {}, after: { name: patrol.name } });
      return NextResponse.json({ patrol }, { status: 201 });
    }

    // 7. Update Patrol
    if (action === 'updatePatrol') {
      const patrolId = typeof body.patrolId === 'string' ? body.patrolId.trim() : '';
      const unitName = typeof body.unitName === 'string' ? body.unitName.trim() : '';
      const oldName = typeof body.oldName === 'string' ? body.oldName.trim() : '';
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!unitName || !name) {
        return NextResponse.json(
          { error: 'Unidad y nombre de patrulla son obligatorios' },
          { status: 400 }
        );
      }
      const code = typeof body.code === 'string' ? body.code.trim() || null : null;
      const maxCapacity = Math.max(1, Number(body.maxCapacity) || 10);
      const notes = typeof body.notes === 'string' ? body.notes.trim() || null : null;

      const unitRecord = await prisma.eventUnit.upsert({
        where: { eventId_name: { eventId, name: unitName } },
        update: {},
        create: { eventId, name: unitName },
      });

      await prisma.$transaction(async (tx) => {
        if (patrolId) {
          await tx.eventPatrol.updateMany({
            where: { id: patrolId, unit: { eventId } },
            data: { code, name, maxCapacity, notes },
          });
        } else {
          await tx.eventPatrol.upsert({
            where: { unitId_name: { unitId: unitRecord.id, name } },
            update: { code, maxCapacity, notes },
            create: { unitId: unitRecord.id, code, name, maxCapacity, notes },
          });
        }
        const sourceName = oldName || name;
        await tx.participant.updateMany({
          where: {
            eventId,
            unitName,
            OR: [{ patrolName: sourceName }, { patrol: sourceName }],
          },
          data: {
            patrolName: name,
            ...(code !== null ? { patrolCode: code } : {}),
          },
        });
      });

      await logUnitAudit('UPDATE', 'EventPatrol', typeof body.id === 'string' ? body.id : typeof body.participantId === 'string' ? body.participantId : null, { action: 'updatePatrol', unitName: body.unitName ?? null, patrolName: body.patrolName ?? null, name: body.name ?? null });
      return NextResponse.json({ ok: true });
    }

    // 8. Delete Patrol
    if (action === 'deletePatrol') {
      const patrolId = typeof body.patrolId === 'string' ? body.patrolId.trim() : '';
      const unitName = typeof body.unitName === 'string' ? body.unitName.trim() : '';
      const patrolName =
        typeof body.patrolName === 'string' ? body.patrolName.trim() : '';

      await prisma.$transaction(async (tx) => {
        if (patrolId) {
          await tx.eventPatrol.deleteMany({
            where: { id: patrolId, unit: { eventId } },
          });
        }
        if (patrolName && patrolName !== 'Sin Patrulla') {
          await tx.participant.updateMany({
            where: {
              eventId,
              ...(unitName && unitName !== 'Sin Unidad Asignada' ? { unitName } : {}),
              OR: [{ patrolName }, { patrol: patrolName }],
            },
            data: {
              patrolName: null,
              patrol: null,
              patrolCode: null,
              isPatrolLeaderAdult: false,
            },
          });
        }
      });

      await logUnitAudit('DELETE', 'EventPatrol', typeof body.id === 'string' ? body.id : typeof body.participantId === 'string' ? body.participantId : null, { action: 'deletePatrol', unitName: body.unitName ?? null, patrolName: body.patrolName ?? null, name: body.name ?? null });
      return NextResponse.json({ ok: true });
    }

    // 9. Assign / Move Member(s) to Unit & Patrol
    const buildMoveData = (
      unitName: string,
      patrolName: string,
      patrolCode: string | null
    ) => {
      const resolvedUnitName =
        unitName === 'Sin Unidad Asignada' ? null : unitName;
      const resolvedPatrolName =
        !resolvedUnitName || !patrolName || patrolName === 'Sin Patrulla'
          ? null
          : patrolName;
      const resolvedPatrolCode = resolvedPatrolName ? patrolCode : null;
      const resolvedUnitOrPatrol =
        resolvedUnitName && resolvedPatrolName
          ? `${resolvedUnitName} - ${resolvedPatrolName}`
          : resolvedUnitName;

      return {
        unitName: resolvedUnitName,
        ...(resolvedUnitName === null ? { unit: null } : {}),
        patrolName: resolvedPatrolName,
        ...(resolvedPatrolName === null ? { patrol: null } : {}),
        patrolCode: resolvedPatrolCode,
        unitOrPatrol: resolvedUnitOrPatrol,
        isUnitLeader: false,
        isPatrolLeaderAdult: false,
      };
    };

    if (action === 'assignMember') {
      const participantId =
        typeof body.participantId === 'string' ? body.participantId.trim() : '';
      const unitName = typeof body.unitName === 'string' ? body.unitName.trim() : '';
      const patrolName =
        typeof body.patrolName === 'string' ? body.patrolName.trim() : '';
      const patrolCode =
        typeof body.patrolCode === 'string' ? body.patrolCode.trim() || null : null;
      if (!participantId || !unitName) {
        return NextResponse.json(
          { error: 'Participante y unidad son obligatorios' },
          { status: 400 }
        );
      }

      await prisma.participant.updateMany({
        where: { id: participantId, eventId },
        data: buildMoveData(unitName, patrolName, patrolCode),
      });

      await logUnitAudit('UPDATE', 'Participant', typeof body.id === 'string' ? body.id : typeof body.participantId === 'string' ? body.participantId : null, { action: 'assignMember', unitName: body.unitName ?? null, patrolName: body.patrolName ?? null, name: body.name ?? null });
      return NextResponse.json({ ok: true });
    }

    if (action === 'assignMembers') {
      const rawIds = Array.isArray(body.participantIds) ? body.participantIds : [];
      const participantIds = Array.from(
        new Set(
          rawIds
            .filter((v): v is string => typeof v === 'string')
            .map((v) => v.trim())
            .filter(Boolean)
        )
      );
      const unitName = typeof body.unitName === 'string' ? body.unitName.trim() : '';
      const patrolName =
        typeof body.patrolName === 'string' ? body.patrolName.trim() : '';
      const patrolCode =
        typeof body.patrolCode === 'string' ? body.patrolCode.trim() || null : null;

      if (participantIds.length === 0 || !unitName) {
        return NextResponse.json(
          { error: 'Participantes y unidad son obligatorios' },
          { status: 400 }
        );
      }

      const result = await prisma.participant.updateMany({
        where: { id: { in: participantIds }, eventId },
        data: buildMoveData(unitName, patrolName, patrolCode),
      });

      await logUnitAudit('UPDATE', 'Participant', null, { action: 'assignMembers', movedCount: result.count, unitName: body.unitName ?? null, patrolName: body.patrolName ?? null });
      return NextResponse.json({ ok: true, movedCount: result.count });
    }

    if (action === 'swapMembers') {
      const participantIdA =
        typeof body.participantIdA === 'string' ? body.participantIdA.trim() : '';
      const participantIdB =
        typeof body.participantIdB === 'string' ? body.participantIdB.trim() : '';

      if (!participantIdA || !participantIdB) {
        return NextResponse.json(
          { error: 'Se requieren dos participantes para intercambiar' },
          { status: 400 }
        );
      }

      if (participantIdA === participantIdB) {
        return NextResponse.json(
          { error: 'Debes seleccionar dos participantes distintos para intercambiar' },
          { status: 400 }
        );
      }

      const normalizePlacement = (p: {
        territorium: string | null;
        unit: string | null;
        unitName: string | null;
        patrol: string | null;
        patrolName: string | null;
        patrolCode: string | null;
        unitOrPatrol: string | null;
      }) => {
        const resolvedUnitName = p.unitName?.trim() || p.unit?.trim() || null;
        const resolvedPatrolName = resolvedUnitName
          ? p.patrolName?.trim() || p.patrol?.trim() || null
          : null;
        const resolvedUnitOrPatrol =
          resolvedUnitName && resolvedPatrolName
            ? `${resolvedUnitName} - ${resolvedPatrolName}`
            : resolvedUnitName;

        return {
          territorium: p.territorium?.trim() || null,
          unit: resolvedUnitName ? p.unit?.trim() || null : null,
          unitName: resolvedUnitName,
          patrol: resolvedPatrolName ? p.patrol?.trim() || null : null,
          patrolName: resolvedPatrolName,
          patrolCode: resolvedPatrolName ? p.patrolCode?.trim() || null : null,
          unitOrPatrol: resolvedUnitOrPatrol,
          isUnitLeader: false,
          isPatrolLeaderAdult: false,
        };
      };

      const txResult = await prisma.$transaction(async (tx) => {
        const rows = await tx.participant.findMany({
          where: { id: { in: [participantIdA, participantIdB] }, eventId },
          select: {
            id: true,
            territorium: true,
            unit: true,
            unitName: true,
            patrol: true,
            patrolName: true,
            patrolCode: true,
            unitOrPatrol: true,
          },
        });

        const recordA = rows.find((r) => r.id === participantIdA);
        const recordB = rows.find((r) => r.id === participantIdB);
        if (!recordA || !recordB) {
          return null;
        }

        const placementOfA = normalizePlacement(recordA);
        const placementOfB = normalizePlacement(recordB);

        if (
          placementOfA.unitName === placementOfB.unitName &&
          placementOfA.patrolName === placementOfB.patrolName
        ) {
          return { samePatrol: true as const };
        }

        await Promise.all([
          tx.participant.update({
            where: { id: participantIdA },
            data: placementOfB,
          }),
          tx.participant.update({
            where: { id: participantIdB },
            data: placementOfA,
          }),
        ]);

        return { samePatrol: false as const };
      });

      if (!txResult) {
        return NextResponse.json(
          { error: 'Uno o ambos participantes no pertenecen a este evento' },
          { status: 404 }
        );
      }

      if (txResult.samePatrol) {
        return NextResponse.json(
          { error: 'Ambos participantes ya pertenecen a la misma unidad y patrulla' },
          { status: 400 }
        );
      }

      await logUnitAudit('SWAP', 'Participant', typeof body.id === 'string' ? body.id : typeof body.participantId === 'string' ? body.participantId : null, { action: 'swapMembers', unitName: body.unitName ?? null, patrolName: body.patrolName ?? null, name: body.name ?? null });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Acción no soportada' }, { status: 400 });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al gestionar unidades y patrullas');
  }
}
