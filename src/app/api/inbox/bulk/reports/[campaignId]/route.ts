import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getEventPermissions } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { BULK_EMAIL_BATCH_SIZE } from '@/lib/bulkEmail';
import {
  BULK_PARTICIPANT_SELECT,
  buildAppBaseUrl,
  executeBulkDeliveryBatch,
} from '@/lib/bulkEmailServer';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ campaignId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { campaignId } = await params;
  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get('status')?.trim().toUpperCase();

  try {
    const campaign = await prisma.bulkEmailCampaign.findUnique({
      where: { id: campaignId },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        event: { select: { id: true, code: true, name: true, currency: true } },
      },
    });

    if (!campaign) {
      return NextResponse.json(
        { error: 'Campaña no encontrada' },
        { status: 404 }
      );
    }

    if (!getEventPermissions(user, campaign.eventId).canManageCrm) {
      return NextResponse.json(
        { error: 'No tienes permisos para ver este reporte' },
        { status: 403 }
      );
    }

    const deliveries = await prisma.bulkEmailDelivery.findMany({
      where: {
        campaignId,
        ...(statusFilter === 'OPENED'
          ? { status: 'SENT', openedAt: { not: null } }
          : statusFilter === 'UNOPENED'
            ? { status: 'SENT', openedAt: null }
            : statusFilter && statusFilter !== 'ALL'
              ? { status: statusFilter }
              : {}),
      },
      orderBy: [{ status: 'asc' }, { lastAttemptAt: 'desc' }],
      include: {
        participant: {
          select: {
            id: true,
            rut: true,
            firstName: true,
            lastName: true,
            secondLastName: true,
            chosenName: true,
            contingentRole: true,
          },
        },
      },
    });

    const attempted = campaign.sentCount + campaign.failedCount;
    const successRate =
      attempted > 0
        ? Math.round((campaign.sentCount / attempted) * 1000) / 10
        : 0;
    const openRate =
      campaign.sentCount > 0
        ? Math.round((campaign.openedCount / campaign.sentCount) * 1000) / 10
        : 0;

    return NextResponse.json({
      campaign: {
        ...campaign,
        successRate,
        openRate,
      },
      deliveries,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al obtener el detalle de la campaña',
      500
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ campaignId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { campaignId } = await params;

  try {
    const campaign = await prisma.bulkEmailCampaign.findUnique({
      where: { id: campaignId },
      include: {
        event: { select: { id: true, code: true, name: true, currency: true } },
      },
    });

    if (!campaign) {
      return NextResponse.json(
        { error: 'Campaña no encontrada' },
        { status: 404 }
      );
    }

    if (!getEventPermissions(user, campaign.eventId).canManageCrm) {
      return NextResponse.json(
        { error: 'No tienes permisos para reintentar envíos en este evento' },
        { status: 403 }
      );
    }

    const [googleAccount] = await Promise.all([
      prisma.emailAccount.findFirst({
        where: {
          eventId: campaign.eventId,
          provider: 'GOOGLE',
          refreshToken: { not: null },
        },
        orderBy: { updatedAt: 'desc' },
        select: { id: true, email: true },
      }),
    ]);

    const resendConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
    if (!googleAccount && !resendConfigured) {
      return NextResponse.json(
        {
          error:
            'No hay cuenta de Google Workspace conectada ni proveedor SMTP configurado para reintentar.',
        },
        { status: 400 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      deliveryIds?: unknown;
    };

    const requestedDeliveryIds = Array.isArray(body.deliveryIds)
      ? body.deliveryIds
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .slice(0, BULK_EMAIL_BATCH_SIZE)
      : null;

    const failedDeliveries = await prisma.bulkEmailDelivery.findMany({
      where: {
        campaignId,
        status: 'FAILED',
        ...(requestedDeliveryIds && requestedDeliveryIds.length > 0
          ? { id: { in: requestedDeliveryIds } }
          : {}),
      },
      take: BULK_EMAIL_BATCH_SIZE,
      orderBy: { lastAttemptAt: 'asc' },
      select: { participantId: true },
    });

    if (failedDeliveries.length === 0) {
      return NextResponse.json({
        retriedCount: 0,
        sentCount: 0,
        failedCount: 0,
        skippedCount: 0,
        campaign,
        results: [],
      });
    }

    const participants = await prisma.participant.findMany({
      where: {
        eventId: campaign.eventId,
        id: { in: failedDeliveries.map((d) => d.participantId) },
      },
      select: BULK_PARTICIPANT_SELECT,
    });

    const batchResult = await executeBulkDeliveryBatch({
      eventId: campaign.eventId,
      eventName: campaign.event.name,
      eventCode: campaign.event.code,
      currency: campaign.event.currency,
      baseUrl: buildAppBaseUrl(req),
      campaignId: campaign.id,
      participants,
      subjectTemplate: campaign.subjectTemplate,
      bodyTemplate: campaign.bodyTemplate,
      includeGuardian: campaign.includeGuardian,
      includePortalCta: campaign.includePortalCta,
      hasGoogleAccount: Boolean(googleAccount),
      resendConfigured,
    });

    return NextResponse.json({
      retriedCount: participants.length,
      ...batchResult,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al reintentar los correos fallidos',
      500
    );
  }
}
