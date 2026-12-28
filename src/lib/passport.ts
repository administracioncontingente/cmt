function parsePassportDateInput(value: unknown): Date | null {
  if (typeof value !== 'string') {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) return null;
    if (parsed.toISOString().slice(0, 10) !== trimmed) return null;
    return parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export const STANDARD_PASSPORT_TYPES = [
  'Ordinario',
  'Oficial',
  'Diplomático',
  'Servicio',
  'Emergencia',
  'Otro',
] as const;

export function isStandardPassportType(value: string): boolean {
  return (STANDARD_PASSPORT_TYPES as readonly string[]).includes(value);
}

/**
 * Validates that a passport image URL uses http or https protocol only.
 */
export function isValidPassportImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Converts a Date or ISO string to an HTML <input type="date"> value (YYYY-MM-DD) in UTC.
 */
export function toPassportDateInputValue(value?: string | Date | null): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}

/**
 * Formats a passport date for display in es-CL using UTC to avoid timezone day shifts.
 */
export function formatPassportDate(value?: string | Date | null): string {
  if (!value) return 'No registrada';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'No registrada';
  return parsed.toLocaleDateString('es-CL', { timeZone: 'UTC' });
}

export interface PassportFieldValues {
  passportType: string | null;
  passportNumber: string | null;
  passportIssuedAt: Date | null;
  passportExpiresAt: Date | null;
  passportCountry: string | null;
  passportImageUrl: string | null;
}

export type PassportParseResult =
  | { ok: true; data: Partial<PassportFieldValues> }
  | { ok: false; error: string };

/**
 * Parses and validates optional passport fields from an incoming JSON request body.
 * Only includes keys that are present (not undefined) in the body.
 */
export function parsePassportFieldsFromBody(
  body: Record<string, unknown>,
  existing?: Partial<PassportFieldValues>
): PassportParseResult {
  const data: Partial<PassportFieldValues> = {};

  const parseOptStr = (key: 'passportType' | 'passportNumber' | 'passportCountry') => {
    const val = body[key];
    if (val === undefined) return;
    if (val === null) {
      data[key] = null;
      return;
    }
    if (typeof val !== 'string') {
      throw new Error(`El campo ${key} debe ser texto`);
    }
    const trimmed = val.trim();
    data[key] = trimmed
      ? key === 'passportNumber'
        ? trimmed.toUpperCase()
        : trimmed
      : null;
  };

  try {
    parseOptStr('passportType');
    parseOptStr('passportNumber');
    parseOptStr('passportCountry');
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Datos de pasaporte inválidos',
    };
  }

  if (body.passportImageUrl !== undefined) {
    if (body.passportImageUrl === null) {
      data.passportImageUrl = null;
    } else if (typeof body.passportImageUrl !== 'string') {
      return { ok: false, error: 'La URL de imagen de pasaporte debe ser texto' };
    } else {
      const trimmed = body.passportImageUrl.trim();
      if (!trimmed) {
        data.passportImageUrl = null;
      } else if (!isValidPassportImageUrl(trimmed)) {
        return {
          ok: false,
          error: 'La URL de imagen de pasaporte debe comenzar con http:// o https://',
        };
      } else {
        data.passportImageUrl = trimmed;
      }
    }
  }

  for (const [key, label] of [
    ['passportIssuedAt', 'emisión'],
    ['passportExpiresAt', 'vencimiento'],
  ] as const) {
    const val = body[key];
    if (val === undefined) continue;
    if (val === null || (typeof val === 'string' && !val.trim())) {
      data[key] = null;
    } else {
      const parsed = parsePassportDateInput(val);
      if (!parsed) {
        return { ok: false, error: `Fecha de ${label} de pasaporte inválida` };
      }
      data[key] = parsed;
    }
  }

  const effectiveIssued =
    data.passportIssuedAt !== undefined
      ? data.passportIssuedAt
      : (existing?.passportIssuedAt ?? null);
  const effectiveExpires =
    data.passportExpiresAt !== undefined
      ? data.passportExpiresAt
      : (existing?.passportExpiresAt ?? null);

  if (
    effectiveIssued &&
    effectiveExpires &&
    effectiveIssued.getTime() > effectiveExpires.getTime()
  ) {
    return {
      ok: false,
      error: 'La fecha de emisión del pasaporte no puede ser posterior a la fecha de vencimiento',
    };
  }

  return { ok: true, data };
}
