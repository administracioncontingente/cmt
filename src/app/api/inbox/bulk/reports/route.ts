import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const paramEventId = searchParams.get('eventId');

  try {
    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      paramEventId
    );
    if (forbidden) {
      return NextResponse.json(
        { error: 'No tienes acceso al evento solicitado' },
        { status: 403 }
      );
    }

    if (!eventId) {
      return NextResponse.json({
        campaigns: [],
        summary: {
          totalCampaigns: 0,
          totalSent: 0,
          totalFailed: 0,
          overallSuccessRate: 0,
        },
      });
    }

    if (!getEventPermissions(user, eventId).canManageCrm) {
      return NextResponse.json(
        { error: 'No tienes permisos para ver reportes de envío en este evento' },
        { status: 403 }
      );
    }

    const campaigns = await prisma.bulkEmailCampaign.findMany({
      where: { eventId },
      orderBy: { createdAt: 'desc' },
      include: {
        createdBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    let totalSent = 0;
    let totalFailed = 0;

    const formatted = campaigns.map((c) => {
      totalSent += c.sentCount;
      totalFailed += c.failedCount;
      const attempted = c.sentCount + c.failedCount;
      const successRate =
        attempted > 0 ? Math.round((c.sentCount / attempted) * 1000) / 10 : 0;
      return {
        ...c,
        successRate,
      };
    });

    const totalAttempted = totalSent + totalFailed;
    const overallSuccessRate =
      totalAttempted > 0
        ? Math.round((totalSent / totalAttempted) * 1000) / 10
        : 0;

    return NextResponse.json({
      campaigns: formatted,
      summary: {
        totalCampaigns: campaigns.length,
        totalSent,
        totalFailed,
        overallSuccessRate,
      },
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al obtener reportes de envíos masivos',
      500
    );
  }
}
