import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  authenticateParticipantOrDevice,
  issueDeviceToken,
} from '@/lib/participantAuth';
import { isValidExpoPushToken } from '@/lib/pushNotifications';
import { apiErrorResponse } from '@/lib/apiUtils';

const VALID_PLATFORMS = new Set(['ANDROID', 'IOS', 'WEB_PWA']);
const VALID_PUSH_PROVIDERS = new Set(['EXPO', 'WEB_PUSH', 'NONE']);
const VALID_PERMISSION_LEVELS = new Set([
  'ALWAYS',
  'WHEN_IN_USE',
  'DENIED',
  'UNKNOWN',
]);

interface WebPushSubscriptionInput {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

function parseWebPushSubscription(
  raw: unknown
): WebPushSubscriptionInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const endpoint =
    typeof obj.endpoint === 'string' ? obj.endpoint.trim() : '';
  if (
    !endpoint ||
    (!endpoint.startsWith('https://') &&
      !endpoint.startsWith('http://localhost'))
  ) {
    return null;
  }
  const keys = obj.keys;
  if (!keys || typeof keys !== 'object' || Array.isArray(keys)) return null;
  const keysObj = keys as Record<string, unknown>;
  const p256dh =
    typeof keysObj.p256dh === 'string' ? keysObj.p256dh.trim() : '';
  const auth = typeof keysObj.auth === 'string' ? keysObj.auth.trim() : '';
  if (!p256dh || !auth) return null;
  return { endpoint, keys: { p256dh, auth } };
}

export async function POST(req: NextRequest) {
  const auth = await authenticateParticipantOrDevice(req);
  if (!auth) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Solicitud JSON inválida.' },
      { status: 400 }
    );
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: 'Cuerpo de solicitud inválido.' },
      { status: 400 }
    );
  }

  const body = rawBody as Record<string, unknown>;
  const deviceUid =
    typeof body.deviceUid === 'string' ? body.deviceUid.trim() : '';
  if (deviceUid.length < 3 || deviceUid.length > 128) {
    return NextResponse.json(
      { error: 'deviceUid inválido (debe tener entre 3 y 128 caracteres).' },
      { status: 400 }
    );
  }

  const rawPlatform =
    typeof body.platform === 'string'
      ? body.platform.trim().toUpperCase()
      : 'WEB_PWA';
  if (!VALID_PLATFORMS.has(rawPlatform)) {
    return NextResponse.json(
      { error: 'Plataforma inválida (ANDROID, IOS o WEB_PWA).' },
      { status: 400 }
    );
  }

  const rawPushProvider =
    typeof body.pushProvider === 'string'
      ? body.pushProvider.trim().toUpperCase()
      : 'NONE';
  if (!VALID_PUSH_PROVIDERS.has(rawPushProvider)) {
    return NextResponse.json(
      { error: 'Proveedor push inválido.' },
      { status: 400 }
    );
  }

  let expoPushToken: string | null | undefined;
  if (body.expoPushToken !== undefined) {
    if (body.expoPushToken === null || body.expoPushToken === '') {
      expoPushToken = null;
    } else if (
      typeof body.expoPushToken === 'string' &&
      isValidExpoPushToken(body.expoPushToken)
    ) {
      expoPushToken = body.expoPushToken.trim();
    } else {
      return NextResponse.json(
        { error: 'expoPushToken con formato inválido.' },
        { status: 400 }
      );
    }
  }

  let webSub: WebPushSubscriptionInput | null | undefined;
  if (body.webPushSubscription !== undefined) {
    if (body.webPushSubscription === null) {
      webSub = null;
    } else {
      const parsed = parseWebPushSubscription(body.webPushSubscription);
      if (!parsed) {
        return NextResponse.json(
          { error: 'Suscripción Web Push inválida.' },
          { status: 400 }
        );
      }
      webSub = parsed;
    }
  }

  const permissionLevel =
    typeof body.permissionLevel === 'string' &&
    VALID_PERMISSION_LEVELS.has(body.permissionLevel.trim().toUpperCase())
      ? body.permissionLevel.trim().toUpperCase()
      : undefined;

  const locationSharingEnabled =
    typeof body.locationSharingEnabled === 'boolean'
      ? body.locationSharingEnabled
      : undefined;

  const appVersion =
    typeof body.appVersion === 'string'
      ? body.appVersion.trim().slice(0, 32) || null
      : undefined;
  const deviceName =
    typeof body.deviceName === 'string'
      ? body.deviceName.trim().slice(0, 120) || null
      : undefined;
  const wantNewToken = body.issueDeviceToken === true;

  try {
    // Transfer device ownership cleanly when switching household members
    await prisma.participantDevice.updateMany({
      where: {
        deviceUid,
        participantId: { not: auth.participantId },
        isActive: true,
      },
      data: {
        isActive: false,
        tokenHash: null,
        tokenExpiresAt: null,
      },
    });

    const existing = await prisma.participantDevice.findUnique({
      where: {
        participantId_deviceUid: {
          participantId: auth.participantId,
          deviceUid,
        },
      },
      select: {
        id: true,
        tokenHash: true,
        tokenExpiresAt: true,
      },
    });

    const now = new Date();
    const needsToken =
      wantNewToken ||
      !existing?.tokenHash ||
      !existing.tokenExpiresAt ||
      existing.tokenExpiresAt <= now;

    const issued = needsToken ? issueDeviceToken() : null;

    const effectivePushProvider =
      expoPushToken
        ? 'EXPO'
        : webSub
          ? 'WEB_PUSH'
          : rawPushProvider;

    const device = await prisma.participantDevice.upsert({
      where: {
        participantId_deviceUid: {
          participantId: auth.participantId,
          deviceUid,
        },
      },
      create: {
        participantId: auth.participantId,
        deviceUid,
        platform: rawPlatform,
        pushProvider: effectivePushProvider,
        expoPushToken: expoPushToken ?? null,
        webPushEndpoint: webSub?.endpoint ?? null,
        webPushP256dh: webSub?.keys.p256dh ?? null,
        webPushAuth: webSub?.keys.auth ?? null,
        locationSharingEnabled: locationSharingEnabled ?? true,
        permissionLevel: permissionLevel ?? 'UNKNOWN',
        appVersion: appVersion ?? null,
        deviceName: deviceName ?? null,
        tokenHash: issued ? issued.tokenHash : null,
        tokenExpiresAt: issued ? issued.expiresAt : null,
        lastSeenAt: now,
        isActive: true,
      },
      update: {
        platform: rawPlatform,
        pushProvider: effectivePushProvider,
        ...(expoPushToken !== undefined ? { expoPushToken } : {}),
        ...(webSub === null
          ? {
              webPushEndpoint: null,
              webPushP256dh: null,
              webPushAuth: null,
            }
          : webSub !== undefined
            ? {
                webPushEndpoint: webSub.endpoint,
                webPushP256dh: webSub.keys.p256dh,
                webPushAuth: webSub.keys.auth,
              }
            : {}),
        ...(locationSharingEnabled !== undefined
          ? { locationSharingEnabled }
          : {}),
        ...(permissionLevel !== undefined ? { permissionLevel } : {}),
        ...(appVersion !== undefined ? { appVersion } : {}),
        ...(deviceName !== undefined ? { deviceName } : {}),
        ...(issued
          ? {
              tokenHash: issued.tokenHash,
              tokenExpiresAt: issued.expiresAt,
            }
          : {}),
        lastSeenAt: now,
        isActive: true,
      },
      select: {
        id: true,
        deviceUid: true,
        platform: true,
        pushProvider: true,
        locationSharingEnabled: true,
        permissionLevel: true,
        lastSeenAt: true,
      },
    });

    const participant = await prisma.participant.findUnique({
      where: { id: auth.participantId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        secondLastName: true,
        rut: true,
        cupoCode: true,
        contingentRole: true,
        lat: true,
        lon: true,
        timestamp: true,
        event: {
          select: {
            id: true,
            code: true,
            name: true,
            shortName: true,
          },
        },
      },
    });

    return NextResponse.json({
      success: true,
      device,
      participant,
      ...(issued
        ? {
            deviceToken: issued.rawToken,
            deviceTokenExpiresAt: issued.expiresAt.toISOString(),
          }
        : {}),
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al registrar el dispositivo del participante',
      500
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await authenticateParticipantOrDevice(req);
  if (!auth) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let bodyDeviceUid = '';
  try {
    const raw = (await req.json().catch(() => null)) as {
      deviceUid?: unknown;
    } | null;
    if (raw && typeof raw.deviceUid === 'string') {
      bodyDeviceUid = raw.deviceUid.trim();
    }
  } catch {
    bodyDeviceUid = '';
  }

  const queryDeviceUid =
    new URL(req.url).searchParams.get('deviceUid')?.trim() || '';
  const deviceUid = bodyDeviceUid || queryDeviceUid;

  try {
    if (deviceUid) {
      await prisma.participantDevice.updateMany({
        where: {
          participantId: auth.participantId,
          deviceUid,
        },
        data: {
          isActive: false,
          tokenHash: null,
          tokenExpiresAt: null,
          expoPushToken: null,
          webPushEndpoint: null,
          webPushP256dh: null,
          webPushAuth: null,
        },
      });
    } else if (auth.deviceId) {
      await prisma.participantDevice.update({
        where: { id: auth.deviceId },
        data: {
          isActive: false,
          tokenHash: null,
          tokenExpiresAt: null,
          expoPushToken: null,
          webPushEndpoint: null,
          webPushP256dh: null,
          webPushAuth: null,
        },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al desvincular dispositivo', 500);
  }
}
