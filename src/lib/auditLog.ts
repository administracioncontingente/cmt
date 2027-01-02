import type { NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

const REDACTED_KEY_PATTERN =
  /(password|secret|token|jwt|apikey|api_key|authorization|cookie|hash)/i;

const DEFAULT_IGNORED_KEYS = new Set([
  'updatedAt',
  'createdAt',
  'rutClean',
]);

export interface AuditDiff {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface LogAuditInput {
  eventId?: string | null;
  userId?: string | null;
  userEmail?: string | null;
  userName?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  source?: string;
  changes?: AuditDiff | Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

function normalizeForCompare(value: unknown): unknown {
  if (value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  return value;
}

function isEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * Returns only the fields that changed between `before` and `after`,
 * automatically skipping metadata timestamps and redacting sensitive keys.
 */
export function computeAuditDiff(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
  ignoreKeys: Set<string> = DEFAULT_IGNORED_KEYS
): AuditDiff | null {
  const prev = before || {};
  const next = after || {};
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  const diffBefore: Record<string, unknown> = {};
  const diffAfter: Record<string, unknown> = {};
  let hasChange = false;

  for (const key of keys) {
    if (ignoreKeys.has(key)) continue;
    const rawBefore = normalizeForCompare(prev[key]);
    const rawAfter = normalizeForCompare(next[key]);
    if (isEqual(rawBefore, rawAfter)) continue;

    if (REDACTED_KEY_PATTERN.test(key)) {
      diffBefore[key] = '[REDACTED]';
      diffAfter[key] = '[REDACTED]';
    } else {
      diffBefore[key] = rawBefore;
      diffAfter[key] = rawAfter;
    }
    hasChange = true;
  }

  return hasChange ? { before: diffBefore, after: diffAfter } : null;
}

export function getRequestMeta(req: NextRequest): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  const forwardedFor = req.headers.get('x-forwarded-for');
  const ipAddress =
    forwardedFor?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip')?.trim() ||
    null;
  const rawUa = req.headers.get('user-agent')?.trim() || null;
  const userAgent = rawUa ? rawUa.slice(0, 280) : null;
  return { ipAddress, userAgent };
}

/**
 * Persists an audit log entry. Never throws so a logging error cannot break
 * the primary user operation.
 */
export async function logAudit(input: LogAuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        eventId: input.eventId ?? null,
        userId: input.userId ?? null,
        userEmail: input.userEmail ?? null,
        userName: input.userName ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        source: input.source || 'UI',
        changes: (input.changes ?? undefined) as Prisma.InputJsonValue | undefined,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
      },
    });
  } catch (err) {
    console.error('[auditLog] Failed to write audit log:', err);
  }
}
