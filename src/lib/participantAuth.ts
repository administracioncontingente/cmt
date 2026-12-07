import crypto from 'crypto';
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getJwtSecret } from '@/lib/jwtConfig';

export const PARTICIPANT_SESSION_COOKIE = 'agsch_participant_session';
export const MAGIC_LINK_TTL_MS = 15 * 60 * 1000;
export const MAGIC_LINK_COOLDOWN_MS = 45 * 1000;
export const PORTAL_OTP_TTL_MS = 15 * 60 * 1000;
export const PORTAL_OTP_COOLDOWN_MS = 45 * 1000;
export const MAX_PORTAL_OTP_ATTEMPTS = 5;
export const PARTICIPANT_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 días
export const DEVICE_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 días

export interface ParticipantSession {
  participantId: string;
  email: string;
  scope: 'PARTICIPANT_PORTAL';
}

export interface AuthenticatedParticipantContext {
  participantId: string;
  email: string;
  deviceId: string | null;
  via: 'device_token' | 'cookie';
}

/**
 * Computes the SHA-256 hex digest for a raw magic-link token.
 */
export function hashMagicToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Computes the SHA-256 hex digest for a 6-digit portal OTP bound to participantId.
 */
export function hashPortalOtpCode(participantId: string, code: string): string {
  return crypto
    .createHash('sha256')
    .update(`${participantId}:${code.trim()}`)
    .digest('hex');
}

/**
 * Computes the SHA-256 hex digest for a persistent participant device bearer token.
 */
export function hashDeviceToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

/**
 * Generates a cryptographically secure 90-day bearer token for linked native/PWA devices.
 */
export function issueDeviceToken(): {
  rawToken: string;
  tokenHash: string;
  expiresAt: Date;
} {
  const rawToken = `agsch_dev_${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = hashDeviceToken(rawToken);
  const expiresAt = new Date(Date.now() + DEVICE_TOKEN_TTL_MS);
  return { rawToken, tokenHash, expiresAt };
}

/**
 * Returns true if a magic link was recently issued for the given email within the cooldown window.
 */
export async function checkMagicLinkCooldown(email: string): Promise<boolean> {
  const normalizedEmail = email.toLowerCase().trim();
  if (!normalizedEmail) return false;

  const cutoff = new Date(Date.now() - MAGIC_LINK_COOLDOWN_MS);
  const recent = await prisma.participantMagicLink.findFirst({
    where: {
      email: normalizedEmail,
      createdAt: { gt: cutoff },
    },
    select: { id: true },
  });

  return Boolean(recent);
}

/**
 * Returns true if a portal OTP was recently issued for the given email within the cooldown window.
 */
export async function checkPortalOtpCooldown(email: string): Promise<boolean> {
  const normalizedEmail = email.toLowerCase().trim();
  if (!normalizedEmail) return false;

  const cutoff = new Date(Date.now() - PORTAL_OTP_COOLDOWN_MS);
  const recent = await prisma.participantOtpCode.findFirst({
    where: {
      email: normalizedEmail,
      createdAt: { gt: cutoff },
    },
    select: { id: true },
  });

  return Boolean(recent);
}

/**
 * Invalidates prior unused portal OTP codes for the email and stores a hashed 6-digit OTP.
 */
export async function createPortalOtpCode(params: {
  participantId: string;
  email: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<{ code: string; expiresAt: Date }> {
  const normalizedEmail = params.email.toLowerCase().trim();
  const now = new Date();

  await prisma.participantOtpCode.updateMany({
    where: {
      email: normalizedEmail,
      usedAt: null,
    },
    data: {
      usedAt: now,
    },
  });

  const code = crypto.randomInt(100000, 1000000).toString();
  const codeHash = hashPortalOtpCode(params.participantId, code);
  const expiresAt = new Date(Date.now() + PORTAL_OTP_TTL_MS);

  await prisma.participantOtpCode.create({
    data: {
      participantId: params.participantId,
      email: normalizedEmail,
      codeHash,
      expiresAt,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
    },
  });

  return { code, expiresAt };
}

/**
 * Verifies a 6-digit portal OTP against the latest active code for the email,
 * enforcing attempt locking and atomic single-use consumption.
 */
export async function verifyPortalOtpCode(params: {
  email: string;
  code: string;
}): Promise<{
  valid: boolean;
  participantId?: string;
  email?: string;
  locked?: boolean;
}> {
  const normalizedEmail = params.email.toLowerCase().trim();
  const cleanCode = params.code.trim();
  if (!normalizedEmail || !/^\d{6}$/.test(cleanCode)) {
    return { valid: false };
  }

  const now = new Date();
  const record = await prisma.participantOtpCode.findFirst({
    where: {
      email: normalizedEmail,
      usedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      participantId: true,
      email: true,
      codeHash: true,
      failedAttempts: true,
    },
  });

  if (!record) {
    return { valid: false };
  }

  if (record.failedAttempts >= MAX_PORTAL_OTP_ATTEMPTS) {
    await prisma.participantOtpCode.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: now },
    });
    return { valid: false, locked: true };
  }

  const submittedHash = hashPortalOtpCode(record.participantId, cleanCode);
  const expectedBuf = Buffer.from(record.codeHash, 'utf8');
  const submittedBuf = Buffer.from(submittedHash, 'utf8');
  const matches =
    expectedBuf.length === submittedBuf.length &&
    crypto.timingSafeEqual(expectedBuf, submittedBuf);

  if (!matches) {
    const nextAttempts = record.failedAttempts + 1;
    const locked = nextAttempts >= MAX_PORTAL_OTP_ATTEMPTS;
    await prisma.participantOtpCode.updateMany({
      where: { id: record.id, usedAt: null },
      data: {
        failedAttempts: nextAttempts,
        ...(locked ? { usedAt: now } : {}),
      },
    });
    return { valid: false, locked };
  }

  const consumed = await prisma.participantOtpCode.updateMany({
    where: { id: record.id, usedAt: null },
    data: { usedAt: new Date() },
  });

  if (consumed.count !== 1) {
    return { valid: false };
  }

  return {
    valid: true,
    participantId: record.participantId,
    email: record.email,
  };
}

/**
 * Invalidates prior unused magic links for the participant and stores a hashed single-use token.
 */
export async function createParticipantMagicLink(params: {
  participantId: string;
  email: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<{ rawToken: string; expiresAt: Date }> {
  const normalizedEmail = params.email.toLowerCase().trim();
  const now = new Date();

  await prisma.participantMagicLink.updateMany({
    where: {
      participantId: params.participantId,
      usedAt: null,
    },
    data: {
      usedAt: now,
    },
  });

  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashMagicToken(rawToken);
  const expiresAt = new Date(Date.now() + MAGIC_LINK_TTL_MS);

  await prisma.participantMagicLink.create({
    data: {
      participantId: params.participantId,
      email: normalizedEmail,
      tokenHash,
      expiresAt,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
    },
  });

  return { rawToken, expiresAt };
}

/**
 * Atomically consumes a valid, unexpired, unused magic-link token and returns the participant identity.
 */
export async function consumeParticipantMagicLink(
  rawToken: string
): Promise<{ participantId: string; email: string } | null> {
  const trimmed = rawToken.trim();
  if (!trimmed) return null;

  const tokenHash = hashMagicToken(trimmed);
  const now = new Date();

  const record = await prisma.participantMagicLink.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      participantId: true,
      email: true,
      usedAt: true,
      expiresAt: true,
    },
  });

  if (!record || record.usedAt !== null || record.expiresAt <= now) {
    return null;
  }

  const result = await prisma.participantMagicLink.updateMany({
    where: {
      id: record.id,
      usedAt: null,
    },
    data: {
      usedAt: new Date(),
    },
  });

  if (result.count !== 1) {
    return null;
  }

  return {
    participantId: record.participantId,
    email: record.email,
  };
}

/**
 * Signs a 30-day JWT for an authenticated participant portal session.
 */
export async function createParticipantSessionToken(payload: {
  participantId: string;
  email: string;
}): Promise<string> {
  const sessionPayload: ParticipantSession = {
    participantId: payload.participantId,
    email: payload.email.toLowerCase().trim(),
    scope: 'PARTICIPANT_PORTAL',
  };

  return await new SignJWT({ ...sessionPayload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(getJwtSecret());
}

/**
 * Verifies a participant portal JWT and enforces the PARTICIPANT_PORTAL scope.
 */
export async function verifyParticipantSessionToken(
  token: string
): Promise<ParticipantSession | null> {
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (
      typeof payload.participantId !== 'string' ||
      !payload.participantId ||
      typeof payload.email !== 'string' ||
      !payload.email ||
      payload.scope !== 'PARTICIPANT_PORTAL'
    ) {
      return null;
    }

    return {
      participantId: payload.participantId,
      email: payload.email,
      scope: 'PARTICIPANT_PORTAL',
    };
  } catch {
    return null;
  }
}

/**
 * Reads and verifies the current participant portal session from Next.js request cookies.
 */
export async function getParticipantSession(): Promise<ParticipantSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(PARTICIPANT_SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifyParticipantSessionToken(token);
}

/**
 * Authenticates either via persistent device Bearer token (for native background tasks)
 * or via the participant portal HTTP-only cookie.
 */
export async function authenticateParticipantOrDevice(
  req: NextRequest
): Promise<AuthenticatedParticipantContext | null> {
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const rawToken = authHeader.slice(7).trim();
    if (!rawToken) return null;
    const tokenHash = hashDeviceToken(rawToken);
    const now = new Date();
    const device = await prisma.participantDevice.findFirst({
      where: {
        tokenHash,
        isActive: true,
        tokenExpiresAt: { gt: now },
      },
      select: {
        id: true,
        participantId: true,
        participant: {
          select: {
            email: true,
          },
        },
      },
    });
    if (!device) return null;
    return {
      participantId: device.participantId,
      email: device.participant.email,
      deviceId: device.id,
      via: 'device_token',
    };
  }

  const session = await getParticipantSession();
  if (!session) return null;

  return {
    participantId: session.participantId,
    email: session.email,
    deviceId: null,
    via: 'cookie',
  };
}

/**
 * Attaches the participant portal session cookie (30 days) to an outgoing NextResponse.
 */
export function setParticipantSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set(PARTICIPANT_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: PARTICIPANT_SESSION_MAX_AGE_SECONDS,
  });
}

/**
 * Clears the participant portal session cookie on an outgoing NextResponse.
 */
export function clearParticipantSessionCookie(response: NextResponse): void {
  response.cookies.set(PARTICIPANT_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}
