import { cleanRut } from './rut';

export interface ParticipantSearchableRecord {
  id: string;
  firstName: string;
  lastName: string;
  secondLastName: string | null;
  chosenName: string | null;
  rut: string;
  rutClean: string | null;
  email: string;
  phone: string | null;
  passportNumber: string | null;
  cupoCode: string | null;
  scoutGroup: string | null;
  otherScoutGroup: string | null;
  scoutDistrict: string | null;
  scoutZone: string | null;
  unit: string | null;
  unitName: string | null;
  patrol: string | null;
  patrolName: string | null;
  patrolCode: string | null;
  unitOrPatrol: string | null;
  territorium: string | null;
  city: string | null;
  commune: string | null;
}

export const PARTICIPANT_SEARCH_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  secondLastName: true,
  chosenName: true,
  rut: true,
  rutClean: true,
  email: true,
  phone: true,
  passportNumber: true,
  cupoCode: true,
  scoutGroup: true,
  otherScoutGroup: true,
  scoutDistrict: true,
  scoutZone: true,
  unit: true,
  unitName: true,
  patrol: true,
  patrolName: true,
  patrolCode: true,
  unitOrPatrol: true,
  territorium: true,
  city: true,
  commune: true,
} as const;

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
const DIACRITICS_RE = /[\u0300-\u036f]/g;
const TOKEN_SPLIT_RE = /[\s,;/|•·–—]+/;
const EDGE_PUNCTUATION_RE = /^[:()[\]"'¿?¡!-]+|[:()[\]"'¿?¡!-]+$/g;
const APOSTROPHE_RE = /['’]/g;

export function normalizeSearchText(value: string): string {
  return value
    .replace(ZERO_WIDTH_RE, '')
    .normalize('NFD')
    .replace(DIACRITICS_RE, '')
    .toLowerCase()
    .trim();
}

export function looksLikeRutQuery(value: string): boolean {
  const trimmed = value.trim();
  return /\d/.test(trimmed) && /^[0-9.\skK-]+$/.test(trimmed);
}

export function extractDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function looksLikePhoneToken(value: string): boolean {
  const trimmed = value.trim();
  return /^[+\d().\s-]+$/.test(trimmed) && extractDigits(trimmed).length >= 7;
}

export function tokenizeSearchQuery(rawSearch: string): string[] {
  const normalized = normalizeSearchText(rawSearch);
  if (!normalized) return [];

  return normalized
    .split(TOKEN_SPLIT_RE)
    .map((part) => part.replace(EDGE_PUNCTUATION_RE, '').trim())
    .filter(Boolean);
}

export interface PreparedParticipantSearch {
  normalizedFull: string;
  tokens: string[];
  wholeQueryRutClean: string | null;
  isWholeQueryStructuredRut: boolean;
  wholeQueryPhoneDigits: string | null;
}

export function prepareParticipantSearch(
  rawSearch: string
): PreparedParticipantSearch | null {
  const rawTrimmed = rawSearch.replace(ZERO_WIDTH_RE, '').trim();
  if (!rawTrimmed) return null;

  const normalizedFull = normalizeSearchText(rawTrimmed);
  if (!normalizedFull) return null;

  const parsedTokens = tokenizeSearchQuery(rawTrimmed);
  const tokens = parsedTokens.length > 0 ? parsedTokens : [normalizedFull];

  const wholeQueryRutClean = looksLikeRutQuery(rawTrimmed)
    ? cleanRut(rawTrimmed) || null
    : null;
  const isWholeQueryStructuredRut = Boolean(
    wholeQueryRutClean && (/[.-]/.test(rawTrimmed) || wholeQueryRutClean.length >= 7)
  );
  const wholeQueryPhoneDigits = looksLikePhoneToken(rawTrimmed)
    ? extractDigits(rawTrimmed)
    : null;

  return {
    normalizedFull,
    tokens,
    wholeQueryRutClean,
    isWholeQueryStructuredRut,
    wholeQueryPhoneDigits,
  };
}

export function matchesPreparedParticipantSearch(
  p: ParticipantSearchableRecord,
  q: PreparedParticipantSearch
): boolean {
  const rutCleanNorm = (p.rutClean || cleanRut(p.rut || '')).toUpperCase();
  const rutFormattedNorm = normalizeSearchText(p.rut || '');
  const phoneDigits = extractDigits(p.phone || '');

  const textNorm = normalizeSearchText(
    [
      p.firstName,
      p.lastName,
      p.secondLastName,
      p.chosenName,
      p.email,
      p.passportNumber,
      p.cupoCode,
      p.scoutGroup,
      p.otherScoutGroup,
      p.scoutDistrict,
      p.scoutZone,
      p.unit,
      p.unitName,
      p.patrol,
      p.patrolName,
      p.patrolCode,
      p.unitOrPatrol,
      p.territorium,
      p.city,
      p.commune,
    ]
      .filter(Boolean)
      .join(' ')
  );

  if (q.wholeQueryRutClean && rutCleanNorm.includes(q.wholeQueryRutClean)) {
    return true;
  }

  if (q.wholeQueryPhoneDigits && phoneDigits.includes(q.wholeQueryPhoneDigits)) {
    return true;
  }

  if (q.isWholeQueryStructuredRut) {
    return textNorm.includes(q.normalizedFull);
  }

  const textNoApostrophe = textNorm.replace(APOSTROPHE_RE, '');
  const textHyphenSpaced = textNorm.replace(/[-–—_/]+/g, ' ').replace(/\s+/g, ' ');

  return q.tokens.every((token) => {
    if (textNorm.includes(token)) {
      return true;
    }

    const tokenNoApos = token.replace(APOSTROPHE_RE, '');
    if (
      tokenNoApos &&
      (tokenNoApos !== token || textNoApostrophe !== textNorm) &&
      textNoApostrophe.includes(tokenNoApos)
    ) {
      return true;
    }

    if (!token.includes('@') && /[-_]/.test(token)) {
      const tokenSpaced = token.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (tokenSpaced && textHyphenSpaced.includes(tokenSpaced)) {
        return true;
      }
    }

    if (looksLikeRutQuery(token)) {
      const cleaned = cleanRut(token);
      if (
        (cleaned && rutCleanNorm.includes(cleaned)) ||
        rutFormattedNorm.includes(token)
      ) {
        return true;
      }
    }

    if (looksLikePhoneToken(token)) {
      const digits = extractDigits(token);
      if (digits && phoneDigits.includes(digits)) {
        return true;
      }
    }

    return false;
  });
}

export function matchesParticipantSearch(
  p: ParticipantSearchableRecord,
  rawSearch: string
): boolean {
  const prepared = prepareParticipantSearch(rawSearch);
  if (!prepared) return true;
  return matchesPreparedParticipantSearch(p, prepared);
}
