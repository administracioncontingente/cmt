import { NextRequest, NextResponse } from 'next/server';

const CANDIDATE_KEYS = ['eventCode', 'event_code', 'evento', 'event', 'codigo', 'code'];

function pickEventCode(record: Record<string, unknown>): string {
  for (const key of CANDIDATE_KEYS) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  const lowerMap = new Map<string, string>();
  for (const [k, v] of Object.entries(record)) {
    if (typeof v === 'string' && v.trim()) {
      lowerMap.set(k.trim().toLowerCase(), v.trim());
    }
  }
  for (const key of CANDIDATE_KEYS) {
    const found = lowerMap.get(key.toLowerCase());
    if (found) return found;
  }
  return '';
}

/**
 * POST /api/public/inscripcion-entry
 * Internal rewrite target for POST requests sent directly to /inscripcion.
 * Extracts eventCode from form data, JSON body, or query string and redirects
 * (303 See Other) to /inscripcion?eventCode=... or /inscripcion.
 */
export async function POST(req: NextRequest) {
  let eventCode = '';

  const { searchParams } = new URL(req.url);
  for (const key of CANDIDATE_KEYS) {
    const val = searchParams.get(key)?.trim();
    if (val) {
      eventCode = val;
      break;
    }
  }

  if (!eventCode) {
    const contentType = (req.headers.get('content-type') || '').toLowerCase();
    try {
      if (contentType.includes('application/json')) {
        const json = (await req.json()) as unknown;
        if (json && typeof json === 'object' && !Array.isArray(json)) {
          eventCode = pickEventCode(json as Record<string, unknown>);
        }
      } else if (
        contentType.includes('application/x-www-form-urlencoded') ||
        contentType.includes('multipart/form-data')
      ) {
        const formData = await req.formData();
        const obj: Record<string, unknown> = {};
        for (const [k, v] of formData.entries()) {
          if (typeof v === 'string') {
            obj[k] = v;
          }
        }
        eventCode = pickEventCode(obj);
      } else {
        const rawText = (await req.text()).trim();
        if (rawText) {
          if (rawText.startsWith('{')) {
            const parsed = JSON.parse(rawText) as Record<string, unknown>;
            eventCode = pickEventCode(parsed);
          } else {
            const params = new URLSearchParams(rawText);
            const obj: Record<string, unknown> = {};
            for (const [k, v] of params.entries()) {
              obj[k] = v;
            }
            eventCode = pickEventCode(obj);
          }
        }
      }
    } catch {
      // Ignore malformed body and fall back to opening /inscripcion without eventCode
    }
  }

  const target = new URL('/inscripcion', req.url);
  if (eventCode) {
    target.searchParams.set('eventCode', eventCode.toUpperCase());
  }

  return NextResponse.redirect(target, 303);
}
