import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { apiErrorResponse } from '@/lib/apiUtils';
import {
  checkPasswordResetCooldown,
  createPasswordResetToken,
} from '@/lib/passwordReset';
import { sendPasswordResetEmail } from '@/lib/mailer';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NEUTRAL_SUCCESS_MESSAGE =
  'Si el correo está registrado en el equipo organizador, recibirás un enlace para restablecer tu contraseña válido por 30 minutos.';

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
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const body = rawBody as { email?: unknown };
  const normalizedEmail =
    typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (
    !normalizedEmail ||
    normalizedEmail.length > 254 ||
    !EMAIL_REGEX.test(normalizedEmail)
  ) {
    return NextResponse.json(
      { error: 'Debes ingresar un correo electrónico válido.' },
      { status: 400 }
    );
  }

  try {
    const inCooldown = await checkPasswordResetCooldown(normalizedEmail);
    if (inCooldown) {
      return NextResponse.json(
        {
          error:
            'Por seguridad debes esperar unos segundos (45s) antes de solicitar otro enlace.',
        },
        { status: 429 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        email: true,
        name: true,
        memberships: {
          select: { eventId: true },
          take: 1,
        },
      },
    });

    if (!user) {
      return NextResponse.json({
        success: true,
        message: NEUTRAL_SUCCESS_MESSAGE,
      });
    }

    const forwardedFor = req.headers.get('x-forwarded-for');
    const ipAddress =
      forwardedFor?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip')?.trim() ||
      null;
    const userAgent = req.headers.get('user-agent')?.trim() || null;

    const { rawToken } = await createPasswordResetToken({
      userId: user.id,
      email: user.email,
      ipAddress,
      userAgent,
    });

    const originFallback =
      req.nextUrl.origin && req.nextUrl.origin !== 'null'
        ? req.nextUrl.origin
        : 'http://localhost:3000';
    const baseUrl = (
      process.env.NEXT_PUBLIC_APP_URL?.trim() || originFallback
    ).replace(/\/+$/, '');
    const resetUrl = `${baseUrl}/recuperar-contrasena?token=${encodeURIComponent(rawToken)}`;

    const mailResult = await sendPasswordResetEmail({
      toEmail: user.email,
      recipientName: user.name,
      resetUrl,
      eventId: user.memberships[0]?.eventId || null,
      expiresMinutes: 30,
    });

    const previewAllowed =
      !mailResult.delivered && process.env.NODE_ENV !== 'production';

    return NextResponse.json({
      success: true,
      message: NEUTRAL_SUCCESS_MESSAGE,
      ...(previewAllowed ? { devPreviewUrl: resetUrl } : {}),
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al solicitar recuperación de contraseña',
      500
    );
  }
}
