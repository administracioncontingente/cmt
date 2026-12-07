import { sendEmailViaGoogleWorkspace } from '@/lib/googleWorkspace';

export interface SendMagicLinkEmailParams {
  toEmail: string;
  recipientName: string;
  eventName: string;
  eventId?: string | null;
  accessUrl: string;
  expiresMinutes?: number;
}

export interface SendMagicLinkEmailResult {
  delivered: boolean;
  provider: 'google' | 'resend' | 'console';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return '#';
}

function logMagicLinkToConsole(params: {
  toEmail: string;
  recipientName: string;
  eventName: string;
  accessUrl: string;
  expiresMinutes: number;
}): void {
  if (process.env.NODE_ENV === 'production') {
    console.warn('[AGSCH Mailer] No se pudo entregar magic link por proveedor externo.');
    return;
  }
  const logMessage = `
======================================================
📧 [AGSCH] ENLACE MÁGICO - PORTAL DEL PARTICIPANTE
Para: ${params.recipientName} <${params.toEmail}>
Evento: ${params.eventName}
Enlace de acceso: ${params.accessUrl}
Vigencia: ${params.expiresMinutes} minutos (un solo uso)
======================================================
  `;
  console.log(logMessage);
}

/**
 * Sends a participant portal magic-link email via Resend when RESEND_API_KEY is configured,
 * or falls back to structured console logging in development/unconfigured environments.
 */
export async function sendMagicLinkEmail(
  params: SendMagicLinkEmailParams
): Promise<SendMagicLinkEmailResult> {
  const expiresMinutes =
    typeof params.expiresMinutes === 'number' && params.expiresMinutes > 0
      ? Math.round(params.expiresMinutes)
      : 15;

  const cleanEventName = params.eventName.replace(/[\r\n]+/g, ' ').trim() || 'AGSCH Eventos';
  const cleanRecipientName = params.recipientName.replace(/[\r\n]+/g, ' ').trim() || 'Participante';
  const safeHref = escapeHtml(sanitizeHttpUrl(params.accessUrl));
  const safeUrlText = escapeHtml(params.accessUrl.trim());
  const safeRecipient = escapeHtml(cleanRecipientName);
  const safeEvent = escapeHtml(cleanEventName);

  const subject = `Enlace de acceso al Portal del Participante • ${cleanEventName}`;

  const html = `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F5F6F8;font-family:'Nunito Sans',Arial,Helvetica,sans-serif;color:#1E293B;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F5F6F8;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
            <tr>
              <td style="background-color:#001558;padding:24px 32px;border-bottom:4px solid #FEB135;">
                <p style="margin:0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#FEB135;font-weight:700;">
                  Asociación de Guías y Scouts de Chile
                </p>
                <h1 style="margin:6px 0 0 0;font-size:20px;line-height:1.3;color:#FFFFFF;font-weight:700;">
                  Portal del Participante • ${safeEvent}
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 16px 0;font-size:16px;line-height:1.5;color:#0F172A;">
                  Hola <strong>${safeRecipient}</strong>,
                </p>
                <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#334155;">
                  Recibimos una solicitud para ingresar de forma segura a tu <strong>Portal del Participante</strong> en <strong>${safeEvent}</strong>. Desde ahí podrás revisar tu estado de inscripción, completar tu ficha médica, confirmar tallas de kit y gestionar tus cuotas.
                </p>
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
                  <tr>
                    <td align="center" style="border-radius:8px;background-color:#FEB135;">
                      <a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#001558;text-decoration:none;border-radius:8px;">
                        Ingresar al Portal del Participante
                      </a>
                    </td>
                  </tr>
                </table>
                <div style="margin:0 0 24px 0;padding:14px 16px;background-color:#FFFBF0;border:1px solid #FDE68A;border-radius:8px;">
                  <p style="margin:0;font-size:13px;line-height:1.5;color:#78350F;">
                    <strong>Importante:</strong> Este enlace es personal, de un solo uso y vence en <strong>${expiresMinutes} minutos</strong>. Si no solicitaste este acceso, puedes ignorar este correo con tranquilidad.
                  </p>
                </div>
                <p style="margin:0 0 8px 0;font-size:13px;line-height:1.5;color:#64748B;">
                  Si el botón no funciona, copia y pega el siguiente enlace en tu navegador:
                </p>
                <p style="margin:0;font-size:12px;line-height:1.5;word-break:break-all;color:#001558;background-color:#F8FAFC;padding:12px;border-radius:6px;border:1px solid #E2E8F0;">
                  ${safeUrlText}
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;">
                <p style="margin:0;font-size:12px;line-height:1.5;color:#64748B;">
                  AGSCH Eventos • Portal Oficial de Participantes y Contingentes
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `Asociación de Guías y Scouts de Chile — Portal del Participante`,
    `Evento: ${cleanEventName}`,
    '',
    `Hola ${cleanRecipientName},`,
    '',
    `Solicitaste acceso al Portal del Participante para ${cleanEventName}.`,
    `Ingresa usando el siguiente enlace (válido por ${expiresMinutes} minutos, un solo uso):`,
    params.accessUrl.trim(),
    '',
    'Si no solicitaste este acceso, puedes ignorar este mensaje.',
  ].join('\n');

  const googleResult = await sendEmailViaGoogleWorkspace({
    eventId: params.eventId,
    toEmail: params.toEmail,
    subject,
    html,
    text,
  });
  if (googleResult.delivered) {
    return { delivered: true, provider: 'google' };
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    logMagicLinkToConsole({
      toEmail: params.toEmail,
      recipientName: cleanRecipientName,
      eventName: cleanEventName,
      accessUrl: params.accessUrl.trim(),
      expiresMinutes,
    });
    return { delivered: false, provider: 'console' };
  }

  const from = process.env.MAIL_FROM?.trim() || 'AGSCH Eventos <onboarding@resend.dev>';

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.toEmail],
        subject,
        html,
        text,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (res.ok) {
      return { delivered: true, provider: 'resend' };
    }

    const errorBody = await res.text().catch(() => '');
    console.error(
      `[AGSCH Mailer] Error enviando magic link con Resend (HTTP ${res.status}): ${errorBody.slice(0, 200)}`
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error de red desconocido';
    console.error(`[AGSCH Mailer] Excepción enviando magic link con Resend: ${message}`);
  }

  logMagicLinkToConsole({
    toEmail: params.toEmail,
    recipientName: cleanRecipientName,
    eventName: cleanEventName,
    accessUrl: params.accessUrl.trim(),
    expiresMinutes,
  });
  return { delivered: false, provider: 'console' };
}

/**
 * Sends a 6-digit medical OTP verification email via Google Workspace or Resend.
 * Never prints plaintext OTP codes when running in production.
 */
export async function sendMedicalOtpEmail(params: {
  toEmail: string;
  code: string;
  eventId?: string | null;
  eventName?: string;
}): Promise<{ delivered: boolean; provider: 'google' | 'resend' | 'console' }> {
  const cleanEventName =
    (params.eventName || 'AGSCH Eventos').replace(/[\r\n]+/g, ' ').trim() || 'AGSCH Eventos';
  const safeCode = escapeHtml(params.code.trim());
  const safeEvent = escapeHtml(cleanEventName);
  const subject = `Código de verificación Ficha Médica (${params.code.trim()}) • ${cleanEventName}`;

  const html = `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F5F6F8;font-family:'Nunito Sans',Arial,Helvetica,sans-serif;color:#1E293B;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F5F6F8;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
            <tr>
              <td style="background-color:#001558;padding:20px 28px;border-bottom:4px solid #FEB135;">
                <p style="margin:0;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#FEB135;font-weight:700;">
                  Asociación de Guías y Scouts de Chile
                </p>
                <h1 style="margin:6px 0 0 0;font-size:18px;line-height:1.3;color:#FFFFFF;font-weight:700;">
                  Verificación Ficha Médica • ${safeEvent}
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 16px 0;font-size:15px;line-height:1.5;color:#334155;">
                  Usa el siguiente código de validación para acceder y firmar la <strong>Ficha Médica Oficial</strong>:
                </p>
                <div style="margin:0 0 20px 0;padding:16px;text-align:center;background-color:#FFFBF0;border:2px solid #FEB135;border-radius:10px;">
                  <span style="font-family:monospace;font-size:28px;font-weight:900;letter-spacing:0.25em;color:#001558;">
                    ${safeCode}
                  </span>
                </div>
                <p style="margin:0;font-size:13px;line-height:1.5;color:#64748B;">
                  Este código es válido por <strong>15 minutos</strong> y tiene un máximo de 5 intentos. Si no solicitaste esta verificación, ignora este mensaje.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `AGSCH — Verificación Ficha Médica (${cleanEventName})`,
    '',
    `Tu código de verificación es: ${params.code.trim()}`,
    'Válido por 15 minutos (máximo 5 intentos).',
  ].join('\n');

  const googleResult = await sendEmailViaGoogleWorkspace({
    eventId: params.eventId,
    toEmail: params.toEmail,
    subject,
    html,
    text,
  });
  if (googleResult.delivered) {
    return { delivered: true, provider: 'google' };
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (apiKey) {
    const from = process.env.MAIL_FROM?.trim() || 'AGSCH Eventos <onboarding@resend.dev>';
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [params.toEmail],
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        return { delivered: true, provider: 'resend' };
      }
      const errorBody = await res.text().catch(() => '');
      console.error(
        `[AGSCH Mailer] Error enviando OTP médico con Resend (HTTP ${res.status}): ${errorBody.slice(0, 200)}`
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error de red desconocido';
      console.error(`[AGSCH Mailer] Excepción enviando OTP médico con Resend: ${message}`);
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    console.log(
      `\n[AGSCH DEV] OTP Médico para ${params.toEmail}: ${params.code}\n`
    );
  } else {
    console.warn('[AGSCH Mailer] No se pudo entregar código OTP médico.');
  }
  return { delivered: false, provider: 'console' };
}

/**
 * Sends a single-use organizer password reset link via Google Workspace OAuth
 * (trying the member's event first, then the default event account), Resend fallback,
 * or non-production console logging.
 */
export async function sendPasswordResetEmail(params: {
  toEmail: string;
  recipientName: string;
  resetUrl: string;
  eventId?: string | null;
  expiresMinutes?: number;
}): Promise<{ delivered: boolean; provider: 'google' | 'resend' | 'console' }> {
  const expiresMinutes =
    typeof params.expiresMinutes === 'number' && params.expiresMinutes > 0
      ? Math.round(params.expiresMinutes)
      : 30;

  const cleanRecipientName =
    params.recipientName.replace(/[\r\n]+/g, ' ').trim() || 'Integrante';
  const safeHref = escapeHtml(sanitizeHttpUrl(params.resetUrl));
  const safeUrlText = escapeHtml(params.resetUrl.trim());
  const safeRecipient = escapeHtml(cleanRecipientName);

  const subject = 'Recuperación de contraseña • Equipo Organizador AGSCH';

  const html = `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F5F6F8;font-family:'Nunito Sans',Arial,Helvetica,sans-serif;color:#1E293B;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F5F6F8;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
            <tr>
              <td style="background-color:#001558;padding:24px 32px;border-bottom:4px solid #FEB135;">
                <p style="margin:0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#FEB135;font-weight:700;">
                  Asociación de Guías y Scouts de Chile
                </p>
                <h1 style="margin:6px 0 0 0;font-size:20px;line-height:1.3;color:#FFFFFF;font-weight:700;">
                  Recuperación de Contraseña • Equipo Organizador
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 16px 0;font-size:16px;line-height:1.5;color:#0F172A;">
                  Hola <strong>${safeRecipient}</strong>,
                </p>
                <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#334155;">
                  Recibimos una solicitud para restablecer la contraseña de tu cuenta de administración en la plataforma de <strong>Gestión de Contingentes AGSCH</strong>.
                </p>
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
                  <tr>
                    <td align="center" style="border-radius:8px;background-color:#FEB135;">
                      <a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#001558;text-decoration:none;border-radius:8px;">
                        Restablecer Contraseña
                      </a>
                    </td>
                  </tr>
                </table>
                <div style="margin:0 0 24px 0;padding:14px 16px;background-color:#FFFBF0;border:1px solid #FDE68A;border-radius:8px;">
                  <p style="margin:0;font-size:13px;line-height:1.5;color:#78350F;">
                    <strong>Importante:</strong> Este enlace es personal, de un solo uso y vence en <strong>${expiresMinutes} minutos</strong>. Si no solicitaste este cambio, puedes ignorar este correo y tu contraseña actual seguirá activa.
                  </p>
                </div>
                <p style="margin:0 0 8px 0;font-size:13px;line-height:1.5;color:#64748B;">
                  Si el botón no funciona, copia y pega el siguiente enlace en tu navegador:
                </p>
                <p style="margin:0;font-size:12px;line-height:1.5;word-break:break-all;color:#001558;background-color:#F8FAFC;padding:12px;border-radius:6px;border:1px solid #E2E8F0;">
                  ${safeUrlText}
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;">
                <p style="margin:0;font-size:12px;line-height:1.5;color:#64748B;">
                  AGSCH Eventos • Plataforma de Equipo Organizador
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    'Asociación de Guías y Scouts de Chile — Recuperación de Contraseña',
    '',
    `Hola ${cleanRecipientName},`,
    '',
    'Recibimos una solicitud para restablecer la contraseña de tu cuenta de equipo organizador.',
    `Ingresa al siguiente enlace para definir una nueva contraseña (válido por ${expiresMinutes} minutos, un solo uso):`,
    params.resetUrl.trim(),
    '',
    'Si no solicitaste este cambio, puedes ignorar este mensaje.',
  ].join('\n');

  if (params.eventId) {
    const scopedGoogle = await sendEmailViaGoogleWorkspace({
      eventId: params.eventId,
      toEmail: params.toEmail,
      subject,
      html,
      text,
    });
    if (scopedGoogle.delivered) {
      return { delivered: true, provider: 'google' };
    }
  }

  const defaultGoogle = await sendEmailViaGoogleWorkspace({
    eventId: null,
    toEmail: params.toEmail,
    subject,
    html,
    text,
  });
  if (defaultGoogle.delivered) {
    return { delivered: true, provider: 'google' };
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (apiKey) {
    const from =
      process.env.MAIL_FROM?.trim() || 'AGSCH Eventos <onboarding@resend.dev>';
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [params.toEmail],
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        return { delivered: true, provider: 'resend' };
      }
      const errorBody = await res.text().catch(() => '');
      console.error(
        `[AGSCH Mailer] Error enviando recuperación con Resend (HTTP ${res.status}): ${errorBody.slice(0, 200)}`
      );
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Error de red desconocido';
      console.error(
        `[AGSCH Mailer] Excepción enviando recuperación con Resend: ${message}`
      );
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    console.log(`
======================================================
🔐 [AGSCH DEV] RECUPERACIÓN DE CONTRASEÑA EQUIPO ORGANIZADOR
Para: ${cleanRecipientName} <${params.toEmail}>
Enlace: ${params.resetUrl.trim()}
Vigencia: ${expiresMinutes} minutos (un solo uso)
======================================================
    `);
  } else {
    console.warn(
      '[AGSCH Mailer] No se pudo entregar correo de recuperación por proveedor externo.'
    );
  }
  return { delivered: false, provider: 'console' };
}

/**
 * Sends a 6-digit OTP access code for the Participant Portal / Mobile App via Google Workspace or Resend.
 */
export async function sendPortalOtpEmail(params: {
  toEmail: string;
  recipientName: string;
  code: string;
  eventName: string;
  eventId?: string | null;
  expiresMinutes?: number;
}): Promise<{ delivered: boolean; provider: 'google' | 'resend' | 'console' }> {
  const expiresMinutes =
    typeof params.expiresMinutes === 'number' && params.expiresMinutes > 0
      ? Math.round(params.expiresMinutes)
      : 15;

  const cleanEventName =
    (params.eventName || 'AGSCH Eventos').replace(/[\r\n]+/g, ' ').trim() || 'AGSCH Eventos';
  const cleanRecipientName =
    params.recipientName.replace(/[\r\n]+/g, ' ').trim() || 'Participante';
  const safeCode = escapeHtml(params.code.trim());
  const safeRecipient = escapeHtml(cleanRecipientName);
  const safeEvent = escapeHtml(cleanEventName);

  const subject = `Código de ingreso (${params.code.trim()}) • Portal del Participante ${cleanEventName}`;

  const html = `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F5F6F8;font-family:'Nunito Sans',Arial,Helvetica,sans-serif;color:#1E293B;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F5F6F8;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background-color:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
            <tr>
              <td style="background-color:#001558;padding:22px 28px;border-bottom:4px solid #FEB135;">
                <p style="margin:0;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#FEB135;font-weight:700;">
                  Asociación de Guías y Scouts de Chile
                </p>
                <h1 style="margin:6px 0 0 0;font-size:19px;line-height:1.3;color:#FFFFFF;font-weight:700;">
                  Portal del Participante • ${safeEvent}
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 14px 0;font-size:15px;line-height:1.5;color:#0F172A;">
                  Hola <strong>${safeRecipient}</strong>,
                </p>
                <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#334155;">
                  Usa el siguiente código de 6 dígitos para iniciar sesión en el <strong>Portal del Participante</strong> o en la app móvil <strong>Portal AGSCH</strong>:
                </p>
                <div style="margin:0 0 20px 0;padding:18px;text-align:center;background-color:#FFFBF0;border:2px solid #FEB135;border-radius:10px;">
                  <span style="font-family:monospace;font-size:30px;font-weight:900;letter-spacing:0.25em;color:#001558;">
                    ${safeCode}
                  </span>
                </div>
                <p style="margin:0;font-size:13px;line-height:1.5;color:#64748B;">
                  Este código es personal, válido por <strong>${expiresMinutes} minutos</strong> (máximo 5 intentos). Si no solicitaste este acceso, puedes ignorar este correo.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;">
                <p style="margin:0;font-size:12px;line-height:1.5;color:#64748B;">
                  AGSCH Eventos • Portal Oficial de Participantes y Contingentes
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `Asociación de Guías y Scouts de Chile — Portal del Participante`,
    `Evento: ${cleanEventName}`,
    '',
    `Hola ${cleanRecipientName},`,
    '',
    `Tu código de acceso de 6 dígitos es: ${params.code.trim()}`,
    `Válido por ${expiresMinutes} minutos (máximo 5 intentos).`,
    '',
    'Si no solicitaste este acceso, ignora este mensaje.',
  ].join('\n');

  const googleResult = await sendEmailViaGoogleWorkspace({
    eventId: params.eventId,
    toEmail: params.toEmail,
    subject,
    html,
    text,
  });
  if (googleResult.delivered) {
    return { delivered: true, provider: 'google' };
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (apiKey) {
    const from = process.env.MAIL_FROM?.trim() || 'AGSCH Eventos <onboarding@resend.dev>';
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [params.toEmail],
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        return { delivered: true, provider: 'resend' };
      }
      const errorBody = await res.text().catch(() => '');
      console.error(
        `[AGSCH Mailer] Error enviando OTP de portal con Resend (HTTP ${res.status}): ${errorBody.slice(0, 200)}`
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error de red desconocido';
      console.error(`[AGSCH Mailer] Excepción enviando OTP de portal con Resend: ${message}`);
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    console.log(
      `\n[AGSCH DEV] OTP Portal para ${params.toEmail}: ${params.code}\n`
    );
  } else {
    console.warn('[AGSCH Mailer] No se pudo entregar código OTP del portal.');
  }
  return { delivered: false, provider: 'console' };
}
