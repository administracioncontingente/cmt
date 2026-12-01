import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';

export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
export const PASSWORD_RESET_COOLDOWN_MS = 45 * 1000;
export const MIN_PASSWORD_LENGTH = 8;

/**
 * Computes the SHA-256 hex digest for a raw password reset token.
 */
export function hashResetToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Masks the local part of an email address for safe UI confirmation.
 */
export function maskEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  const [local, domain] = normalized.split('@');
  if (!local || !domain) return '***';
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

/**
 * Validates organizer password strength rules (8-128 chars, at least one letter and one digit).
 */
export function validateNewPassword(password: string): string | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  }
  if (password.length > 128) {
    return 'La contraseña no puede superar los 128 caracteres.';
  }
  if (!/[A-Za-zÀ-ÿ]/.test(password) || !/\d/.test(password)) {
    return 'La contraseña debe incluir al menos una letra y un número.';
  }
  return null;
}

/**
 * Returns true if a reset token was recently created for this email within the cooldown window.
 */
export async function checkPasswordResetCooldown(email: string): Promise<boolean> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return false;

  const cutoff = new Date(Date.now() - PASSWORD_RESET_COOLDOWN_MS);
  const recent = await prisma.passwordResetToken.findFirst({
    where: {
      email: normalizedEmail,
      createdAt: { gt: cutoff },
    },
    select: { id: true },
  });

  return Boolean(recent);
}

/**
 * Invalidates prior unused reset tokens for the user and stores a newly hashed single-use token.
 */
export async function createPasswordResetToken(params: {
  userId: string;
  email: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<{ rawToken: string; expiresAt: Date }> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const now = new Date();

  await prisma.passwordResetToken.updateMany({
    where: {
      userId: params.userId,
      usedAt: null,
    },
    data: {
      usedAt: now,
    },
  });

  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashResetToken(rawToken);
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

  await prisma.passwordResetToken.create({
    data: {
      userId: params.userId,
      email: normalizedEmail,
      tokenHash,
      expiresAt,
      ipAddress: params.ipAddress || null,
      userAgent: params.userAgent ? params.userAgent.slice(0, 250) : null,
    },
  });

  return { rawToken, expiresAt };
}

/**
 * Validates whether a password reset token exists, has not been used, and is not expired.
 */
export async function validatePasswordResetToken(rawToken: string): Promise<
  | {
      valid: true;
      id: string;
      userId: string;
      email: string;
      maskedEmail: string;
    }
  | { valid: false }
> {
  const cleanToken = rawToken.trim();
  if (!cleanToken) return { valid: false };

  const tokenHash = hashResetToken(cleanToken);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      userId: true,
      email: true,
      expiresAt: true,
      usedAt: true,
    },
  });

  if (!record || record.usedAt !== null || record.expiresAt <= new Date()) {
    return { valid: false };
  }

  return {
    valid: true,
    id: record.id,
    userId: record.userId,
    email: record.email,
    maskedEmail: maskEmail(record.email),
  };
}

/**
 * Atomically consumes a valid single-use reset token, updates the user's password hash,
 * and revokes any remaining unused reset tokens for that user.
 */
export async function consumePasswordResetTokenAndUpdatePassword(params: {
  rawToken: string;
  newPassword: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const validationError = validateNewPassword(params.newPassword);
  if (validationError) {
    return { ok: false, error: validationError };
  }

  const cleanToken = params.rawToken.trim();
  if (!cleanToken) {
    return {
      ok: false,
      error: 'El enlace de recuperación es inválido, ya fue utilizado o expiró.',
    };
  }

  const tokenHash = hashResetToken(cleanToken);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      userId: true,
      expiresAt: true,
      usedAt: true,
    },
  });

  if (!record || record.usedAt !== null || record.expiresAt <= new Date()) {
    return {
      ok: false,
      error: 'El enlace de recuperación es inválido, ya fue utilizado o expiró.',
    };
  }

  const passwordHash = await bcrypt.hash(params.newPassword, 12);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: {
        tokenHash,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        usedAt: now,
      },
    });

    if (claimed.count !== 1) {
      return false;
    }

    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash },
    });

    await tx.passwordResetToken.updateMany({
      where: {
        userId: record.userId,
        usedAt: null,
      },
      data: {
        usedAt: now,
      },
    });

    return true;
  });

  if (!updated) {
    return {
      ok: false,
      error: 'El enlace de recuperación es inválido, ya fue utilizado o expiró.',
    };
  }

  return { ok: true };
}
