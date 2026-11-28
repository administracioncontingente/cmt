import { prisma } from '@/lib/prisma';
import { SignJWT, jwtVerify } from 'jose';
import crypto from 'crypto';
import { getJwtSecret } from '@/lib/jwtConfig';
import { sendMedicalOtpEmail } from '@/lib/mailer';

export const OTP_COOLDOWN_MS = 45 * 1000;
export const MAX_OTP_ATTEMPTS = 5;

export interface MedicalAuthTokenPayload {
  participantId: string;
  rut: string;
  email: string;
  scope: 'MEDICAL_EDIT' | 'MEDICAL_VIEW';
}

export interface OtpChallengePayload {
  challengeId: string;
  participantId: string;
  scope: 'MEDICAL_OTP_CHALLENGE';
}

/**
 * Generates a cryptographically secure 6-digit OTP code (100000 - 999999 inclusive).
 */
export function generateOtpCode(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Hashes a 6-digit OTP bound to its participantId so verification codes are never stored in plaintext.
 */
export function hashOtpCode(participantId: string, code: string): string {
  return crypto
    .createHash('sha256')
    .update(`${participantId}:${code.trim()}`)
    .digest('hex');
}

/**
 * Returns true if an OTP was issued for this participant within the cooldown window.
 */
export async function checkMedicalOtpCooldown(participantId: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - OTP_COOLDOWN_MS);
  const recent = await prisma.medicalVerificationCode.findFirst({
    where: {
      participantId,
      createdAt: { gt: cutoff },
    },
    select: { id: true },
  });
  return Boolean(recent);
}

/**
 * Generates and dispatches a hashed 6-digit OTP for medical record access.
 */
export async function createMedicalVerificationCode(params: {
  participantId: string;
  email: string;
  eventId?: string | null;
  eventName?: string;
  ipAddress?: string;
}): Promise<{ challengeId: string; code: string; expiresAt: Date }> {
  const normalizedEmail = params.email.toLowerCase().trim();

  // Invalidar todos los códigos previos no usados de este participante
  await prisma.medicalVerificationCode.updateMany({
    where: {
      participantId: params.participantId,
      usedAt: null,
    },
    data: {
      usedAt: new Date(),
    },
  });

  const code = generateOtpCode();
  const codeHash = hashOtpCode(params.participantId, code);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutos

  const created = await prisma.medicalVerificationCode.create({
    data: {
      participantId: params.participantId,
      email: normalizedEmail,
      code: codeHash,
      expiresAt,
      ipAddress: params.ipAddress || null,
    },
    select: { id: true },
  });

  await sendMedicalOtpEmail({
    toEmail: normalizedEmail,
    code,
    eventId: params.eventId,
    eventName: params.eventName,
  });

  return { challengeId: created.id, code, expiresAt };
}

/**
 * Validates a 6-digit OTP against a stored hash with attempt locking and atomic single-use consumption.
 */
export async function verifyMedicalCode(params: {
  challengeId: string;
  participantId: string;
  code: string;
}): Promise<{ valid: boolean; email?: string; locked?: boolean }> {
  const now = new Date();
  const record = await prisma.medicalVerificationCode.findFirst({
    where: {
      id: params.challengeId,
      participantId: params.participantId,
      usedAt: null,
      expiresAt: { gt: now },
    },
    select: {
      id: true,
      email: true,
      code: true,
      failedAttempts: true,
    },
  });

  if (!record) {
    return { valid: false };
  }

  if (record.failedAttempts >= MAX_OTP_ATTEMPTS) {
    await prisma.medicalVerificationCode.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: now },
    });
    return { valid: false, locked: true };
  }

  const submittedHash = hashOtpCode(params.participantId, params.code);
  const expectedBuf = Buffer.from(record.code, 'utf8');
  const submittedBuf = Buffer.from(submittedHash, 'utf8');
  const matches =
    expectedBuf.length === submittedBuf.length &&
    crypto.timingSafeEqual(expectedBuf, submittedBuf);

  if (!matches) {
    const nextAttempts = record.failedAttempts + 1;
    const locked = nextAttempts >= MAX_OTP_ATTEMPTS;
    await prisma.medicalVerificationCode.updateMany({
      where: { id: record.id, usedAt: null },
      data: {
        failedAttempts: nextAttempts,
        ...(locked ? { usedAt: now } : {}),
      },
    });
    return { valid: false, locked };
  }

  const result = await prisma.medicalVerificationCode.updateMany({
    where: { id: record.id, usedAt: null },
    data: { usedAt: now },
  });

  if (result.count !== 1) {
    return { valid: false };
  }

  return { valid: true, email: record.email };
}

/**
 * Genera un token firmado de desafío OTP (válido por 15 minutos) sin exponer PII sensible.
 */
export async function createOtpChallengeToken(payload: OtpChallengePayload): Promise<string> {
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(getJwtSecret());
}

/**
 * Verifica un token de desafío OTP.
 */
export async function verifyOtpChallengeToken(token: string): Promise<OtpChallengePayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (
      typeof payload.challengeId !== 'string' ||
      !payload.challengeId.trim() ||
      typeof payload.participantId !== 'string' ||
      !payload.participantId.trim() ||
      payload.scope !== 'MEDICAL_OTP_CHALLENGE'
    ) {
      return null;
    }
    return {
      challengeId: payload.challengeId,
      participantId: payload.participantId,
      scope: 'MEDICAL_OTP_CHALLENGE',
    };
  } catch {
    return null;
  }
}

/**
 * Genera un token firmado para edición de ficha médica
 */
export async function createMedicalEditToken(payload: MedicalAuthTokenPayload): Promise<string> {
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('2h') // Válido por 2 horas para completar la ficha
    .sign(getJwtSecret());
}

/**
 * Verifica un token firmado de edición médica
 */
export async function verifyMedicalEditToken(token: string): Promise<MedicalAuthTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (
      !payload.participantId ||
      (payload.scope !== 'MEDICAL_EDIT' && payload.scope !== 'MEDICAL_VIEW')
    ) {
      return null;
    }
    return {
      participantId: payload.participantId as string,
      rut: payload.rut as string,
      email: payload.email as string,
      scope: payload.scope,
    };
  } catch {
    return null;
  }
}
