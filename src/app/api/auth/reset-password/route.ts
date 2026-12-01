import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiUtils';
import {
  consumePasswordResetTokenAndUpdatePassword,
  validateNewPassword,
  validatePasswordResetToken,
} from '@/lib/passwordReset';

export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get('token') || '';
    const check = await validatePasswordResetToken(token);

    if (!check.valid) {
      return NextResponse.json(
        {
          valid: false,
          error:
            'El enlace de recuperación es inválido, ya fue utilizado o expiró.',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      valid: true,
      maskedEmail: check.maskedEmail,
    });
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al validar el enlace de recuperación',
      500
    );
  }
}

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

  const body = rawBody as {
    token?: unknown;
    password?: unknown;
    confirmPassword?: unknown;
  };

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const confirmPassword =
    typeof body.confirmPassword === 'string' ? body.confirmPassword : undefined;

  if (!token) {
    return NextResponse.json(
      { error: 'El token de recuperación es obligatorio.' },
      { status: 400 }
    );
  }

  if (confirmPassword !== undefined && password !== confirmPassword) {
    return NextResponse.json(
      { error: 'Las contraseñas ingresadas no coinciden.' },
      { status: 400 }
    );
  }

  const strengthError = validateNewPassword(password);
  if (strengthError) {
    return NextResponse.json({ error: strengthError }, { status: 400 });
  }

  try {
    const result = await consumePasswordResetTokenAndUpdatePassword({
      rawToken: token,
      newPassword: password,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      message:
        'Tu contraseña ha sido actualizada correctamente. Ya puedes iniciar sesión.',
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al restablecer la contraseña', 500);
  }
}
