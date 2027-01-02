import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const isSuperAdmin = user.role === 'SUPER_ADMIN';
  const adminEventIds = (user.eventRoles || [])
    .filter((er) => er.role === 'EVENT_ADMIN')
    .map((er) => er.eventId);

  if (!isSuperAdmin && adminEventIds.length === 0) {
    return NextResponse.json(
      { error: 'Solo los administradores pueden consultar el registro de auditoría' },
      { status: 403 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(
      100,
      Math.max(10, Number.parseInt(searchParams.get('limit') || '30', 10) || 30)
    );

    const eventId = searchParams.get('eventId')?.trim() || '';
    const userId = searchParams.get('userId')?.trim() || '';
    const userEmail = searchParams.get('userEmail')?.trim() || '';
    const userName = searchParams.get('userName')?.trim() || '';
    const action = searchParams.get('action')?.trim() || '';
    const entityType = searchParams.get('entityType')?.trim() || '';
    const entityId = searchParams.get('entityId')?.trim() || '';
    const source = searchParams.get('source')?.trim() || '';
    const ipAddress = searchParams.get('ipAddress')?.trim() || '';
    const userAgent = searchParams.get('userAgent')?.trim() || '';
    const dateFrom = searchParams.get('dateFrom')?.trim() || '';
    const dateTo = searchParams.get('dateTo')?.trim() || '';
    const search = searchParams.get('search')?.trim() || '';

    const andConditions: Prisma.AuditLogWhereInput[] = [];

    // Scope non-super-admins strictly to events where they are EVENT_ADMIN
    if (!isSuperAdmin) {
      andConditions.push({ eventId: { in: adminEventIds } });
    }

    if (eventId) {
      if (!isSuperAdmin && !adminEventIds.includes(eventId)) {
        return NextResponse.json(
          { error: 'No tienes permisos de administrador en este evento' },
          { status: 403 }
        );
      }
      andConditions.push({ eventId });
    }
    if (userId) {
      andConditions.push({ userId: { contains: userId, mode: 'insensitive' } });
    }
    if (userEmail) {
      andConditions.push({ userEmail: { contains: userEmail, mode: 'insensitive' } });
    }
    if (userName) {
      andConditions.push({ userName: { contains: userName, mode: 'insensitive' } });
    }
    if (action) {
      andConditions.push({ action: { equals: action, mode: 'insensitive' } });
    }
    if (entityType) {
      andConditions.push({ entityType: { equals: entityType, mode: 'insensitive' } });
    }
    if (entityId) {
      andConditions.push({ entityId: { contains: entityId, mode: 'insensitive' } });
    }
    if (source) {
      andConditions.push({ source: { equals: source, mode: 'insensitive' } });
    }
    if (ipAddress) {
      andConditions.push({ ipAddress: { contains: ipAddress, mode: 'insensitive' } });
    }
    if (userAgent) {
      andConditions.push({ userAgent: { contains: userAgent, mode: 'insensitive' } });
    }

    if (dateFrom || dateTo) {
      const createdAt: Prisma.DateTimeFilter = {};
      if (dateFrom) {
        const d = new Date(`${dateFrom}T00:00:00.000Z`);
        if (!Number.isNaN(d.getTime())) createdAt.gte = d;
      }
      if (dateTo) {
        const d = new Date(`${dateTo}T23:59:59.999Z`);
        if (!Number.isNaN(d.getTime())) createdAt.lte = d;
      }
      if (Object.keys(createdAt).length > 0) {
        andConditions.push({ createdAt });
      }
    }

    if (search) {
      // Search inside common text columns and JSON changes via parameterized query
      const matchingRows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT "id"
        FROM "AuditLog"
        WHERE CAST("changes" AS TEXT) ILIKE ${`%${search}%`}
           OR COALESCE("userEmail", '') ILIKE ${`%${search}%`}
           OR COALESCE("userName", '') ILIKE ${`%${search}%`}
           OR COALESCE("entityId", '') ILIKE ${`%${search}%`}
           OR COALESCE("entityType", '') ILIKE ${`%${search}%`}
           OR COALESCE("action", '') ILIKE ${`%${search}%`}
        ORDER BY "createdAt" DESC
        LIMIT 500
      `;
      andConditions.push({ id: { in: matchingRows.map((r) => r.id) } });
    }

    const where: Prisma.AuditLogWhereInput =
      andConditions.length > 0 ? { AND: andConditions } : {};

    const scopeWhere: Prisma.AuditLogWhereInput = isSuperAdmin
      ? {}
      : { eventId: { in: adminEventIds } };

    const [total, items, distinctActions, distinctEntities, distinctSources, events] =
      await Promise.all([
        prisma.auditLog.count({ where }),
        prisma.auditLog.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.auditLog.findMany({
          where: scopeWhere,
          distinct: ['action'],
          select: { action: true },
          orderBy: { action: 'asc' },
        }),
        prisma.auditLog.findMany({
          where: scopeWhere,
          distinct: ['entityType'],
          select: { entityType: true },
          orderBy: { entityType: 'asc' },
        }),
        prisma.auditLog.findMany({
          where: scopeWhere,
          distinct: ['source'],
          select: { source: true },
          orderBy: { source: 'asc' },
        }),
        prisma.event.findMany({
          where: isSuperAdmin ? {} : { id: { in: adminEventIds } },
          select: { id: true, code: true, name: true },
          orderBy: { name: 'asc' },
        }),
      ]);

    const eventMap = new Map(events.map((e) => [e.id, e]));

    return NextResponse.json({
      items: items.map((item) => ({
        ...item,
        eventName: item.eventId ? eventMap.get(item.eventId)?.code || item.eventId : null,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      facets: {
        actions: distinctActions.map((x) => x.action),
        entityTypes: distinctEntities.map((x) => x.entityType),
        sources: distinctSources.map((x) => x.source),
        events,
      },
    });
  } catch (error) {
    return apiErrorResponse(error, 'Error al consultar el registro de auditoría');
  }
}
