import { prisma } from '@/lib/prisma';
import {
  buildSilentLocationExpoMessage,
  buildVisibleLocationExpoMessage,
  isValidExpoPushToken,
  sendExpoPushMessages,
  sendWebPushNotifications,
  type ExpoPushMessage,
  type WebPushDeviceTarget,
} from '@/lib/pushNotifications';
import type { LocationRequestSummaryDTO } from '@/types/domain';

export const LOCATION_REQUEST_TTL_MS = 15 * 60 * 1000;

export interface ActiveParticipantDeviceRecord {
  id: string;
  platform: string;
  pushProvider: string;
  expoPushToken: string | null;
  webPushEndpoint: string | null;
  webPushP256dh: string | null;
  webPushAuth: string | null;
  locationSharingEnabled: boolean;
  permissionLevel: string;
}

/**
 * Validates geographic latitude and longitude coordinates within WGS-84 bounds.
 */
export function validateCoordinates(
  lat: unknown,
  lon: unknown
): { valid: true; lat: number; lon: number } | { valid: false; error: string } {
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { valid: false, error: 'Latitud inválida (debe estar entre -90 y 90).' };
  }
  if (typeof lon !== 'number' || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    return { valid: false, error: 'Longitud inválida (debe estar entre -180 y 180).' };
  }
  return { valid: true, lat, lon };
}

/**
 * Dispatches silent-first or visible location requests to each target participant's active devices,
 * updating LocationRequestTarget statuses and push tracking timestamps.
 */
export async function dispatchLocationPushesForTargets(params: {
  requestId: string;
  eventName?: string | null;
  mode: 'SILENT_FIRST' | 'VISIBLE_PUSH';
  targets: Array<{
    participantId: string;
    devices: ActiveParticipantDeviceRecord[];
  }>;
}): Promise<{ linkedTargets: number }> {
  const now = new Date();
  const expoMessages: ExpoPushMessage[] = [];
  const expoDispatchMeta: Array<{
    participantId: string;
    token: string;
    kind: 'SILENT' | 'VISIBLE';
  }> = [];

  const webPushTargets: Array<{
    participantId: string;
    device: WebPushDeviceTarget;
  }> = [];

  const immediateUpdates: Array<{
    participantId: string;
    status: 'NO_APP' | 'SHARING_DISABLED';
    pushModeSent: 'NONE';
  }> = [];

  const pendingParticipantIds = new Set<string>();

  for (const target of params.targets) {
    if (target.devices.length === 0) {
      immediateUpdates.push({
        participantId: target.participantId,
        status: 'NO_APP',
        pushModeSent: 'NONE',
      });
      continue;
    }

    const sharingDevices = target.devices.filter((d) => d.locationSharingEnabled);
    if (sharingDevices.length === 0) {
      immediateUpdates.push({
        participantId: target.participantId,
        status: 'SHARING_DISABLED',
        pushModeSent: 'NONE',
      });
      continue;
    }

    pendingParticipantIds.add(target.participantId);

    for (const device of sharingDevices) {
      if (
        (device.platform === 'ANDROID' || device.platform === 'IOS') &&
        isValidExpoPushToken(device.expoPushToken)
      ) {
        const useVisible =
          params.mode === 'VISIBLE_PUSH' || device.permissionLevel !== 'ALWAYS';
        const kind: 'SILENT' | 'VISIBLE' = useVisible ? 'VISIBLE' : 'SILENT';

        expoMessages.push(
          useVisible
            ? buildVisibleLocationExpoMessage(device.expoPushToken, {
                requestId: params.requestId,
                participantId: target.participantId,
                eventName: params.eventName,
              })
            : buildSilentLocationExpoMessage(device.expoPushToken, {
                requestId: params.requestId,
                participantId: target.participantId,
              })
        );
        expoDispatchMeta.push({
          participantId: target.participantId,
          token: device.expoPushToken,
          kind,
        });
      } else if (
        device.platform === 'WEB_PWA' &&
        device.webPushEndpoint &&
        device.webPushP256dh &&
        device.webPushAuth
      ) {
        webPushTargets.push({
          participantId: target.participantId,
          device: {
            id: device.id,
            webPushEndpoint: device.webPushEndpoint,
            webPushP256dh: device.webPushP256dh,
            webPushAuth: device.webPushAuth,
          },
        });
      }
    }
  }

  // Batch update NO_APP and SHARING_DISABLED targets first
  const noAppIds = immediateUpdates
    .filter((u) => u.status === 'NO_APP')
    .map((u) => u.participantId);
  const disabledIds = immediateUpdates
    .filter((u) => u.status === 'SHARING_DISABLED')
    .map((u) => u.participantId);

  if (noAppIds.length > 0) {
    await prisma.locationRequestTarget.updateMany({
      where: {
        requestId: params.requestId,
        participantId: { in: noAppIds },
      },
      data: {
        status: 'NO_APP',
        pushModeSent: 'NONE',
      },
    });
  }

  if (disabledIds.length > 0) {
    await prisma.locationRequestTarget.updateMany({
      where: {
        requestId: params.requestId,
        participantId: { in: disabledIds },
      },
      data: {
        status: 'SHARING_DISABLED',
        pushModeSent: 'NONE',
      },
    });
  }

  // Send Expo Push and Web Push in parallel
  const [expoResult, webResult] = await Promise.all([
    sendExpoPushMessages(expoMessages),
    sendWebPushNotifications(
      webPushTargets.map((w) => w.device),
      {
        title: 'Solicitud de ubicación • AGSCH',
        body: params.eventName
          ? `El equipo de ${params.eventName} solicita tu ubicación actual. Toca para compartirla.`
          : 'El equipo del contingente solicita tu ubicación actual. Toca para compartirla.',
        requestId: params.requestId,
        participantId: '',
        url: `/portal?geoRequest=${encodeURIComponent(params.requestId)}`,
      }
    ),
  ]);

  const perParticipantStatus = new Map<
    string,
    {
      sentSilent: boolean;
      sentVisible: boolean;
      unregisteredOnly: boolean;
      errors: string[];
    }
  >();

  for (const pid of pendingParticipantIds) {
    perParticipantStatus.set(pid, {
      sentSilent: false,
      sentVisible: false,
      unregisteredOnly: false,
      errors: [],
    });
  }

  for (const meta of expoDispatchMeta) {
    const entry = perParticipantStatus.get(meta.participantId);
    if (!entry) continue;
    if (expoResult.sentTokens.has(meta.token)) {
      if (meta.kind === 'VISIBLE') entry.sentVisible = true;
      else entry.sentSilent = true;
    } else if (expoResult.failedTokens.has(meta.token)) {
      entry.errors.push(expoResult.failedTokens.get(meta.token) || 'Error Expo Push');
      if (expoResult.unregisteredTokens.has(meta.token)) {
        entry.unregisteredOnly = true;
      }
    }
  }

  for (const item of webPushTargets) {
    const entry = perParticipantStatus.get(item.participantId);
    if (!entry) continue;
    if (webResult.sentDeviceIds.has(item.device.id)) {
      entry.sentVisible = true;
    } else if (webResult.failedDeviceIds.has(item.device.id)) {
      entry.errors.push(webResult.failedDeviceIds.get(item.device.id) || 'Error Web Push');
    }
  }

  const silentSentIds: string[] = [];
  const visibleSentIds: string[] = [];
  const pollOnlyIds: string[] = [];
  const failedToUpdate: Array<{ participantId: string; errorMessage: string }> = [];

  for (const [participantId, entry] of perParticipantStatus.entries()) {
    if (entry.sentVisible) {
      visibleSentIds.push(participantId);
    } else if (entry.sentSilent) {
      silentSentIds.push(participantId);
    } else if (entry.errors.length > 0 && entry.unregisteredOnly) {
      failedToUpdate.push({
        participantId,
        errorMessage: entry.errors[0].slice(0, 200),
      });
    } else {
      pollOnlyIds.push(participantId);
    }
  }

  if (visibleSentIds.length > 0) {
    await prisma.locationRequestTarget.updateMany({
      where: {
        requestId: params.requestId,
        participantId: { in: visibleSentIds },
        status: 'PENDING',
      },
      data: {
        pushModeSent: 'VISIBLE',
        pushSentAt: now,
        visibleSentAt: now,
      },
    });
  }

  if (silentSentIds.length > 0) {
    await prisma.locationRequestTarget.updateMany({
      where: {
        requestId: params.requestId,
        participantId: { in: silentSentIds },
        status: 'PENDING',
      },
      data: {
        pushModeSent: 'SILENT',
        pushSentAt: now,
      },
    });
  }

  if (pollOnlyIds.length > 0) {
    await prisma.locationRequestTarget.updateMany({
      where: {
        requestId: params.requestId,
        participantId: { in: pollOnlyIds },
        status: 'PENDING',
      },
      data: {
        pushModeSent: 'POLL_ONLY',
      },
    });
  }

  for (const failed of failedToUpdate) {
    await prisma.locationRequestTarget.updateMany({
      where: {
        requestId: params.requestId,
        participantId: failed.participantId,
        status: 'PENDING',
      },
      data: {
        status: 'PUSH_FAILED',
        pushModeSent: 'NONE',
        errorMessage: failed.errorMessage,
      },
    });
  }

  return { linkedTargets: pendingParticipantIds.size };
}

/**
 * Escalates PENDING targets of an active LocationRequest to a visible push notification.
 */
export async function escalatePendingTargetsToVisiblePush(params: {
  requestId: string;
  participantId?: string;
}): Promise<{ escalatedCount: number }> {
  const locationRequest = await prisma.locationRequest.findUnique({
    where: { id: params.requestId },
    select: {
      id: true,
      expiresAt: true,
      event: { select: { name: true, shortName: true } },
    },
  });

  if (!locationRequest) {
    return { escalatedCount: 0 };
  }

  const targets = await prisma.locationRequestTarget.findMany({
    where: {
      requestId: params.requestId,
      status: 'PENDING',
      ...(params.participantId ? { participantId: params.participantId } : {}),
    },
    select: {
      participantId: true,
      participant: {
        select: {
          devices: {
            where: { isActive: true, locationSharingEnabled: true },
            select: {
              id: true,
              platform: true,
              pushProvider: true,
              expoPushToken: true,
              webPushEndpoint: true,
              webPushP256dh: true,
              webPushAuth: true,
              locationSharingEnabled: true,
              permissionLevel: true,
            },
          },
        },
      },
    },
  });

  if (targets.length === 0) {
    return { escalatedCount: 0 };
  }

  const eventLabel =
    locationRequest.event.shortName || locationRequest.event.name || 'AGSCH';

  await dispatchLocationPushesForTargets({
    requestId: params.requestId,
    eventName: eventLabel,
    mode: 'VISIBLE_PUSH',
    targets: targets.map((t) => ({
      participantId: t.participantId,
      devices: t.participant.devices,
    })),
  });

  return { escalatedCount: targets.length };
}

/**
 * Computes an aggregated status summary for a LocationRequest.
 */
export async function summarizeLocationRequest(
  requestId: string
): Promise<LocationRequestSummaryDTO | null> {
  const reqRecord = await prisma.locationRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      eventId: true,
      requestedByName: true,
      mode: true,
      totalTargets: true,
      linkedTargets: true,
      respondedCount: true,
      expiresAt: true,
      createdAt: true,
    },
  });

  if (!reqRecord) return null;

  const grouped = await prisma.locationRequestTarget.groupBy({
    by: ['status'],
    where: { requestId },
    _count: { _all: true },
  });

  const countMap = new Map<string, number>();
  for (const row of grouped) {
    countMap.set(row.status, row._count._all);
  }

  const respondedCount = countMap.get('RESPONDED') ?? 0;

  return {
    id: reqRecord.id,
    eventId: reqRecord.eventId,
    requestedByName: reqRecord.requestedByName,
    mode: reqRecord.mode,
    totalTargets: reqRecord.totalTargets,
    linkedTargets: reqRecord.linkedTargets,
    respondedCount,
    pendingCount: countMap.get('PENDING') ?? 0,
    noAppCount: countMap.get('NO_APP') ?? 0,
    sharingDisabledCount: countMap.get('SHARING_DISABLED') ?? 0,
    pushFailedCount: countMap.get('PUSH_FAILED') ?? 0,
    expiredCount: countMap.get('EXPIRED') ?? 0,
    expiresAt: reqRecord.expiresAt,
    createdAt: reqRecord.createdAt,
  };
}
