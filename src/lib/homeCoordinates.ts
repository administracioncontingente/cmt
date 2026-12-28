export interface HomeCoordinateValues {
  homeLatitude: number | null;
  homeLongitude: number | null;
}

export type HomeCoordinatesParseResult =
  | { ok: true; data: Partial<HomeCoordinateValues> }
  | { ok: false; error: string };

function parseSingleCoordinate(
  value: unknown,
  min: number,
  max: number,
  label: string
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === null) return { ok: true, value: null };

  let numeric: number;
  if (typeof value === 'number') {
    numeric = value;
  } else if (typeof value === 'string') {
    const normalized = value.trim().replace(',', '.');
    if (!normalized) return { ok: true, value: null };
    if (!/^[+-]?\d+(\.\d+)?$/.test(normalized)) {
      return { ok: false, error: `${label} inválida` };
    }
    numeric = Number(normalized);
  } else {
    return { ok: false, error: `${label} debe ser un número` };
  }

  if (!Number.isFinite(numeric) || numeric < min || numeric > max) {
    return {
      ok: false,
      error: `${label} debe estar entre ${min} y ${max}`,
    };
  }

  return { ok: true, value: numeric };
}

/**
 * Parses and validates optional home latitude/longitude fields from a JSON request body.
 * Only includes keys that are present (not undefined) in the body.
 */
export function parseHomeCoordinatesFromBody(
  body: Record<string, unknown>
): HomeCoordinatesParseResult {
  const data: Partial<HomeCoordinateValues> = {};

  if (body.homeLatitude !== undefined) {
    const lat = parseSingleCoordinate(
      body.homeLatitude,
      -90,
      90,
      'La latitud (domicilio)'
    );
    if (!lat.ok) return lat;
    data.homeLatitude = lat.value;
  }

  if (body.homeLongitude !== undefined) {
    const lon = parseSingleCoordinate(
      body.homeLongitude,
      -180,
      180,
      'La longitud (domicilio)'
    );
    if (!lon.ok) return lon;
    data.homeLongitude = lon.value;
  }

  return { ok: true, data };
}

/**
 * Formats a coordinate for input value binding.
 */
export function toCoordinateInputValue(value?: number | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '';
  }
  return String(value);
}

/**
 * Parses a single coordinate from form state string before submitting to API.
 */
export function parseCoordinateInput(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : NaN;
}
