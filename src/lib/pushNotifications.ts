import * as webpush from 'web-push';
import { prisma } from '@/lib/prisma';

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const EXPO_BATCH_SIZE = 100;

export interface ExpoPushMessage {
  to: string;
  sound?: 'default' | null;
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
  priority?: 'default' | 'normal' | 'high';
  channelId?: string;
  _contentAvailable?: boolean;
  ttl?: number;
}

export interface ExpoPushDispatchResult {
  sentTokens: Set<string>;
  failedTokens: Map<string, string>;
  unregisteredTokens: Set<string>;
}

export interface WebPushDeviceTarget {
  id: string;
  webPushEndpoint: string;
  webPushP256dh: string;
  webPushAuth: string;
}

export interface WebPushDispatchResult {
  configured: boolean;
  sentDeviceIds: Set<string>;
  failedDeviceIds: Map<string, string>;
}

/**
 * Checks whether a token matches the ExponentPushToken[...] or ExpoPushToken[...] format.
 */
export function isValidExpoPushToken(token?: string | null): token is string {
  if (typeof token !== 'string') return false;
  const trimmed = token.trim();
  return /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(trimmed);
}

/**
 * Splits an array into fixed-size chunks.
 */
export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Builds a silent data-only Expo Push notification for background wake-up on iOS and Android.
 */
export function buildSilentLocationExpoMessage(
  token: string,
  params: { requestId: string; participantId: string }
): ExpoPushMessage {
  return {
    to: token,
    priority: 'high',
    _contentAvailable: true,
    ttl: 900,
    data: {
      type: 'LOCATION_REQUEST',
      requestId: params.requestId,
      participantId: params.participantId,
      mode: 'SILENT',
    },
  };
}

/**
 * Builds a visible high-priority Expo Push notification as fallback / escalation.
 */
export function buildVisibleLocationExpoMessage(
  token: string,
  params: {
    requestId: string;
    participantId: string;
    eventName?: string | null;
  }
): ExpoPushMessage {
  const cleanEvent = params.eventName?.trim();
  return {
    to: token,
    sound: 'default',
    priority: 'high',
    channelId: 'location-requests',
    ttl: 900,
    title: 'Solicitud de ubicación • AGSCH',
    body: cleanEvent
      ? `El equipo de ${cleanEvent} solicita tu ubicación actual. Toca para compartirla.`
      : 'El equipo del contingente solicita tu ubicación actual. Toca para compartirla.',
    data: {
      type: 'LOCATION_REQUEST',
      requestId: params.requestId,
      participantId: params.participantId,
      mode: 'VISIBLE',
    },
  };
}

/**
 * Dispatches notifications via Expo Push API in batches of 100 and cleans up DeviceNotRegistered tokens.
 */
export async function sendExpoPushMessages(
  messages: ExpoPushMessage[]
): Promise<ExpoPushDispatchResult> {
  const sentTokens = new Set<string>();
  const failedTokens = new Map<string, string>();
  const unregisteredTokens = new Set<string>();

  const validMessages = messages.filter((msg) => isValidExpoPushToken(msg.to));
  if (validMessages.length === 0) {
    return { sentTokens, failedTokens, unregisteredTokens };
  }

  const expoAccessToken = process.env.EXPO_ACCESS_TOKEN?.trim();
  const batches = chunkArray(validMessages, EXPO_BATCH_SIZE);

  for (const batch of batches) {
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      };
      if (expoAccessToken) {
        headers.Authorization = `Bearer ${expoAccessToken}`;
      }

      const res = await fetch(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers,
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        const errorText = await res.text().catch(() => '');
        const reason = `Expo Push HTTP ${res.status}: ${errorText.slice(0, 140)}`;
        for (const msg of batch) {
          failedTokens.set(msg.to, reason);
        }
        continue;
      }

      const json = (await res.json().catch(() => ({}))) as {
        data?: Array<{
          status?: 'ok' | 'error';
          message?: string;
          details?: { error?: string };
        }>;
      };

      const tickets = Array.isArray(json.data) ? json.data : [];
      batch.forEach((msg, idx) => {
        const ticket = tickets[idx];
        if (!ticket || ticket.status === 'ok') {
          sentTokens.add(msg.to);
          return;
        }
        const errCode = ticket.details?.error || ticket.message || 'ExpoPushError';
        failedTokens.set(msg.to, errCode);
        if (ticket.details?.error === 'DeviceNotRegistered') {
          unregisteredTokens.add(msg.to);
        }
      });
    } catch (err: unknown) {
      const reason =
        err instanceof Error ? err.message : 'Error de red enviando Expo Push';
      for (const msg of batch) {
        failedTokens.set(msg.to, reason);
      }
    }
  }

  if (unregisteredTokens.size > 0) {
    await prisma.participantDevice
      .updateMany({
        where: { expoPushToken: { in: Array.from(unregisteredTokens) } },
        data: { isActive: false, expoPushToken: null },
      })
      .catch((err) => {
        console.error('[Push] Error limpiando tokens DeviceNotRegistered:', err);
      });
  }

  return { sentTokens, failedTokens, unregisteredTokens };
}

/**
 * Dispatches visible Web Push notifications to PWA subscriptions using VAPID keys.
 * Fails gracefully as a no-op if VAPID env vars are not configured.
 */
export async function sendWebPushNotifications(
  devices: WebPushDeviceTarget[],
  payload: {
    title: string;
    body: string;
    requestId: string;
    participantId: string;
    url?: string;
  }
): Promise<WebPushDispatchResult> {
  const sentDeviceIds = new Set<string>();
  const failedDeviceIds = new Map<string, string>();

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject =
    process.env.VAPID_SUBJECT?.trim() ||
    'mailto:administracioncontingente@guiasyscoutschile.cl';

  if (!publicKey || !privateKey) {
    return { configured: false, sentDeviceIds, failedDeviceIds };
  }

  if (devices.length === 0) {
    return { configured: true, sentDeviceIds, failedDeviceIds };
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
  } catch (err: unknown) {
    console.error('[WebPush] Error configurando credenciales VAPID:', err);
    return { configured: false, sentDeviceIds, failedDeviceIds };
  }

  const serializedPayload = JSON.stringify({
    type: 'LOCATION_REQUEST',
    title: payload.title,
    body: payload.body,
    requestId: payload.requestId,
    participantId: payload.participantId,
    url: payload.url || `/portal?geoRequest=${encodeURIComponent(payload.requestId)}`,
  });

  const expiredDeviceIds: string[] = [];

  await Promise.allSettled(
    devices.map(async (device) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: device.webPushEndpoint,
            keys: {
              p256dh: device.webPushP256dh,
              auth: device.webPushAuth,
            },
          },
          serializedPayload,
          { TTL: 900 }
        );
        sentDeviceIds.add(device.id);
      } catch (err: unknown) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode: unknown }).statusCode)
            : undefined;
        const message =
          err instanceof Error ? err.message : 'Error enviando Web Push';
        failedDeviceIds.set(device.id, message);
        if (statusCode === 404 || statusCode === 410) {
          expiredDeviceIds.push(device.id);
        }
      }
    })
  );

  if (expiredDeviceIds.length > 0) {
    await prisma.participantDevice
      .updateMany({
        where: { id: { in: expiredDeviceIds } },
        data: {
          pushProvider: 'NONE',
          webPushEndpoint: null,
          webPushP256dh: null,
          webPushAuth: null,
        },
      })
      .catch((err) => {
        console.error('[WebPush] Error limpiando suscripciones expiradas:', err);
      });
  }

  return { configured: true, sentDeviceIds, failedDeviceIds };
}
