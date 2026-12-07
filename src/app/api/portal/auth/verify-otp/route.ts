import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  createParticipantSessionToken,
  issueDeviceToken,
  setParticipantSessionCookie,
  verifyPortalOtpCode,
} from '@/lib/participantAuth';
import { cleanRut, formatRut } from '@/lib/rut';
import { apiErrorResponse } from '@/lib/apiUtils';

const VALID_PLATFORMS = new Set(['ANDROID', 'IOS', 'WEB_PWA']);

export async function POST(req: NextRequest) {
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
      { error: 'Datos de verificación inválidos.' },
      { status: 400 }
    );
  }

  const body = rawBody as {
    email?: unknown;
    code?: unknown;
    rut?: unknown;
    deviceUid?: unknown;
    platform?: unknown;
    deviceName?: unknown;
    appVersion?: unknown;
    issueDeviceToken?: unknown;
  };

  const normalizedEmail =
    typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const cleanCode = typeof body.code === 'string' ? body.code.trim() : '';

  if (!normalizedEmail || !/^\d{6}$/.test(cleanCode)) {
    return NextResponse.json(
      { error: 'Debes ingresar tu correo y el código de 6 dígitos.' },
      { status: 400 }
    );
  }

  try {
    const verification = await verifyPortalOtpCode({
      email: normalizedEmail,
      code: cleanCode,
    });

    if (!verification.valid || !verification.participantId || !verification.email) {
      return NextResponse.json(
        {
          error: verification.locked
            ? 'Superaste el máximo de intentos. Solicita un nuevo código.'
            : 'Código inválido o expirado. Solicita un nuevo código.',
        },
        { status: verification.locked ? 429 : 401 }
      );
    }

    let resolvedParticipantId = verification.participantId;
    const rawRut = typeof body.rut === 'string' ? body.rut.trim() : '';
    const cleanedRut = rawRut ? cleanRut(rawRut) : '';

    if (cleanedRut) {
      const matchedMember = await prisma.participant.findFirst({
        where: {
          AND: [
            {
              OR: [
                { email: { equals: normalizedEmail, mode: 'insensitive' } },
                { guardianEmail: { equals: normalizedEmail, mode: 'insensitive' } },
              ],
            },
            {
              OR: [
                { rutClean: cleanedRut },
                { rut: formatRut(cleanedRut) },
                { rut: cleanedRut },
              ],
            },
          ],
        },
        select: { id: true },
      });
      if (matchedMember) {
        resolvedParticipantId = matchedMember.id;
      }
    }

    const participant = await prisma.participant.findUnique({
      where: { id: resolvedParticipantId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        rut: true,
        eventId: true,
      },
    });

    if (!participant) {
      return NextResponse.json(
        { error: 'Participante no encontrado.' },
        { status: 404 }
      );
    }

    const jwt = await createParticipantSessionToken({
      participantId: participant.id,
      email: verification.email,
    });

    let rawDeviceToken: string | undefined;
    let deviceTokenExpiresAt: string | undefined;

    const deviceUid =
      typeof body.deviceUid === 'string' ? body.deviceUid.trim() : '';
    if (deviceUid && deviceUid.length >= 3 && deviceUid.length <= 128 && body.issueDeviceToken) {
      const rawPlatform =
        typeof body.platform === 'string' ? body.platform.toUpperCase().trim() : 'WEB_PWA';
      const platform = VALID_PLATFORMS.has(rawPlatform) ? rawPlatform : 'WEB_PWA';
      const issued = issueDeviceToken();
      rawDeviceToken = issued.rawToken;
      deviceTokenExpiresAt = issued.expiresAt.toISOString();

      await prisma.participantDevice.updateMany({
        where: {
          deviceUid,
          participantId: { not: participant.id },
          isActive: true,
        },
        data: {
          isActive: false,
          tokenHash: null,
          tokenExpiresAt: null,
        },
      });

      await prisma.participantDevice.upsert({
        where: {
          participantId_deviceUid: {
            participantId: participant.id,
            deviceUid,
          },
        },
        create: {
          participantId: participant.id,
          deviceUid,
          platform,
          pushProvider: 'NONE',
          appVersion:
            typeof body.appVersion === 'string' ? body.appVersion.trim().slice(0, 32) : null,
          deviceName:
            typeof body.deviceName === 'string' ? body.deviceName.trim().slice(0, 120) : null,
          tokenHash: issued.tokenHash,
          tokenExpiresAt: issued.expiresAt,
          isActive: true,
          lastSeenAt: new Date(),
        },
        update: {
          platform,
          appVersion:
            typeof body.appVersion === 'string' ? body.appVersion.trim().slice(0, 32) : undefined,
          deviceName:
            typeof body.deviceName === 'string' ? body.deviceName.trim().slice(0, 120) : undefined,
          tokenHash: issued.tokenHash,
          tokenExpiresAt: issued.expiresAt,
          isActive: true,
          lastSeenAt: new Date(),
        },
      });
    }

    const res = NextResponse.json({
      success: true,
      participant,
      ...(rawDeviceToken ? { deviceToken: rawDeviceToken, deviceTokenExpiresAt } : {}),
    });
    setParticipantSessionCookie(res, jwt);
    return res;
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al verificar código de ingreso', 500);
  }
}
