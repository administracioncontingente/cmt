/**
 * Catálogo estructurado de alergias alimentarias (17 alérgenos oficiales WSJ Polonia 2027)
 * y comodidad en actividades / sensibilidad sensorial.
 */

export type AllergySeverity = 'Leve' | 'Moderada' | 'Grave' | 'Anafilaxia';

export type FoodAllergiesMap = Record<string, AllergySeverity>;

export interface ActivityComfortMap {
  onWater?: boolean;
  swimming?: boolean;
  balanceLoss?: boolean;
  largeCrowds?: boolean;
  flashingLights?: boolean;
  loudNoises?: boolean;
  confinedSpaces?: boolean;
}

export interface WsjAllergenDef {
  key: string;
  sheetColIndex: number;
  es: string;
  en: string;
  pl: string;
}

export const WSJ_ALLERGENS: WsjAllergenDef[] = [
  { key: 'milk', sheetColIndex: 39, es: 'Leche (leche de vaca)', en: "Milk (Cow's milk)", pl: 'Mleko krowie' },
  { key: 'casein', sheetColIndex: 40, es: 'Caseína', en: 'Casein', pl: 'Kazeina' },
  { key: 'egg', sheetColIndex: 41, es: 'Huevo', en: 'Egg', pl: 'Jaja' },
  { key: 'gluten', sheetColIndex: 42, es: 'Cereales con gluten', en: 'Cereals containing gluten', pl: 'Zboża zawierające gluten' },
  { key: 'peanuts', sheetColIndex: 43, es: 'Maní (cacahuate)', en: 'Peanuts', pl: 'Orzeszki ziemne' },
  { key: 'treeNuts', sheetColIndex: 44, es: 'Frutos secos de árbol', en: 'Tree nuts', pl: 'Orzechy' },
  { key: 'soy', sheetColIndex: 45, es: 'Soya', en: 'Soybeans', pl: 'Soja' },
  { key: 'lupin', sheetColIndex: 46, es: 'Altramuces (lupino)', en: 'Lupin', pl: 'Łubin' },
  { key: 'mustard', sheetColIndex: 47, es: 'Mostaza', en: 'Mustard', pl: 'Gorczyca' },
  { key: 'fish', sheetColIndex: 48, es: 'Pescado', en: 'Fish', pl: 'Ryby' },
  { key: 'shellfish', sheetColIndex: 49, es: 'Mariscos', en: 'Shellfish', pl: 'Owoce morza' },
  { key: 'crustaceans', sheetColIndex: 50, es: 'Crustáceos', en: 'Crustaceans', pl: 'Skorupiaki' },
  { key: 'sesame', sheetColIndex: 51, es: 'Sésamo', en: 'Sesame', pl: 'Sezam' },
  { key: 'molluscs', sheetColIndex: 52, es: 'Moluscos', en: 'Molluscs', pl: 'Mięczaki' },
  { key: 'sulphites', sheetColIndex: 53, es: 'Dióxido de azufre y sulfitos', en: 'Sulphur dioxide & sulphites', pl: 'Dwutlenek siarki i siarczyny' },
  { key: 'fruits', sheetColIndex: 54, es: 'Frutas', en: 'Fruits', pl: 'Owoce' },
  { key: 'alliums', sheetColIndex: 55, es: 'Aliáceas (cebolla/ajo)', en: 'Alliums (onion/garlic)', pl: 'Cebula / czosnek' },
];

export const ALLERGY_SEVERITY_LABELS: Record<
  AllergySeverity,
  { es: string; en: string; pl: string; isSevere: boolean }
> = {
  Leve: { es: 'Leve', en: 'Mild', pl: 'Łagodna', isSevere: false },
  Moderada: { es: 'Moderada', en: 'Moderate', pl: 'Umiarkowana', isSevere: false },
  Grave: { es: 'Grave', en: 'Severe', pl: 'Ciężka', isSevere: true },
  Anafilaxia: { es: 'Anafilaxia', en: 'Anaphylaxis', pl: 'Anafilaksja', isSevere: true },
};

export interface ActivityComfortDef {
  key: keyof ActivityComfortMap;
  sheetColIndex: number;
  es: string;
  en: string;
  pl: string;
}

export const WSJ_ACTIVITY_COMFORT_ITEMS: ActivityComfortDef[] = [
  {
    key: 'onWater',
    sheetColIndex: 30,
    es: 'Actividades sobre el agua (vela/kayak)',
    en: 'Activities on water (sailing/kayak)',
    pl: 'Zajęcia na wodzie (żeglarstwo/kajak)',
  },
  {
    key: 'swimming',
    sheetColIndex: 31,
    es: 'Actividades en el agua (nadar)',
    en: 'In water (swimming)',
    pl: 'W wodzie (pływanie)',
  },
  {
    key: 'balanceLoss',
    sheetColIndex: 32,
    es: 'Actividades con pérdida de equilibrio',
    en: 'Activities involving loss of balance',
    pl: 'Zajęcia z utratą równowagi',
  },
  {
    key: 'largeCrowds',
    sheetColIndex: 33,
    es: 'Grandes aglomeraciones de personas',
    en: 'Large crowds',
    pl: 'Duże tłumy',
  },
  {
    key: 'flashingLights',
    sheetColIndex: 34,
    es: 'Luces intermitentes o destellantes',
    en: 'Flashing / bright lights',
    pl: 'Migające światła',
  },
  {
    key: 'loudNoises',
    sheetColIndex: 35,
    es: 'Ruidos fuertes',
    en: 'Loud noises',
    pl: 'Głośne dźwięki',
  },
  {
    key: 'confinedSpaces',
    sheetColIndex: 36,
    es: 'Espacios reducidos o confinados',
    en: 'Confined spaces',
    pl: 'Zamknięte przestrzenie',
  },
];

export function parseFoodAllergiesJson(raw?: string | null): FoodAllergiesMap {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: FoodAllergiesMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v === 'Leve' || v === 'Moderada' || v === 'Grave' || v === 'Anafilaxia') {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function parseActivityComfortJson(raw?: string | null): ActivityComfortMap {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const src = parsed as Record<string, unknown>;
    const out: ActivityComfortMap = {};
    for (const item of WSJ_ACTIVITY_COMFORT_ITEMS) {
      if (typeof src[item.key] === 'boolean') {
        out[item.key] = src[item.key] as boolean;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function getAllergenLabel(key: string, lang: 'es' | 'en' | 'pl'): string {
  const def = WSJ_ALLERGENS.find((a) => a.key === key);
  return def ? def[lang] : key;
}

/**
 * Formatea el grupo sanguíneo según la convención del idioma:
 * en Polonia el grupo "O" se escribe oficialmente como "0" (0+, 0-).
 */
export function formatBloodTypeShort(
  bloodType: string | null | undefined,
  lang: 'es' | 'en' | 'pl'
): string {
  const raw = (bloodType || '').trim().toUpperCase();
  if (!raw || raw === 'DESCONOCIDO') return '';
  if (lang === 'pl' && raw.startsWith('O')) {
    return `0${raw.slice(1)}`;
  }
  return raw;
}

/**
 * Normaliza teléfonos chilenos o internacionales a formato E.164 válido desde Polonia
 * (ej: "56994381004" -> "+56994381004", "994381004" -> "+56994381004").
 */
export function normalizeInternationalPhone(raw?: string | null): {
  display: string;
  telHref: string | null;
} {
  const trimmed = raw?.trim() || '';
  if (!trimmed || !/\d{6,}/.test(trimmed)) {
    return { display: trimmed, telHref: null };
  }
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6) {
    return { display: trimmed, telHref: null };
  }

  let e164: string;
  if (hasPlus) {
    e164 = `+${digits}`;
  } else if (digits.startsWith('00') && digits.length >= 10) {
    e164 = `+${digits.slice(2)}`;
  } else if (digits.startsWith('56') && digits.length >= 10 && digits.length <= 11) {
    e164 = `+${digits}`;
  } else if (digits.length === 9 && digits.startsWith('9')) {
    e164 = `+56${digits}`;
  } else if (digits.length === 8) {
    e164 = `+569${digits}`;
  } else {
    e164 = `+${digits}`;
  }

  // Formato legible para números chilenos +56 9 XXXX XXXX
  let display = e164;
  if (e164.startsWith('+569') && e164.length === 12) {
    display = `+56 9 ${e164.slice(4, 8)} ${e164.slice(8)}`;
  }
  return { display, telHref: `tel:${e164}` };
}

const EU_EEA_CH_KEYWORDS = [
  'alem', 'german', 'españ', 'espan', 'spain', 'spanish', 'itali', 'franc',
  'portug', 'polac', 'polon', 'poland', 'polish', 'croat', 'croac', 'suiz',
  'switz', 'swiss', 'belg', 'holand', 'neerland', 'netherland', 'suec', 'swed',
  'norueg', 'norway', 'dinamar', 'danes', 'denmark', 'finland', 'irland', 'ireland',
  'austr', 'grieg', 'grecia', 'greek', 'checa', 'czech', 'hungar', 'ruman', 'bulgar',
  'eslovac', 'esloven', 'estoni', 'leton', 'lituan', 'luxemb', 'malta', 'chipr', 'island',
];

export function isEuEeaNationality(nationality?: string | null): boolean {
  if (!nationality) return false;
  const n = nationality
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return EU_EEA_CH_KEYWORDS.some((kw) => n.includes(kw));
}

export type TetanusBoosterStatus =
  | 'UP_TO_DATE'
  | 'DUE_DIRTY_WOUND'
  | 'OVERDUE'
  | 'UNVACCINATED'
  | 'UNKNOWN';

/**
 * Evalúa necesidad de refuerzo antitetánico en campamento (referencia año evento = 2027 por defecto):
 * - >= 10 años: vencida (requiere refuerzo para cualquier herida)
 * - >= 5 años: requiere refuerzo en heridas sucias/de campamento
 */
export function evaluateTetanusBoosterStatus(
  tetanusVaccinated?: boolean | null,
  tetanusLastDoseYear?: string | null,
  referenceYear = 2027
): { status: TetanusBoosterStatus; yearsSinceDose: number | null } {
  if (tetanusVaccinated === false) {
    return { status: 'UNVACCINATED', yearsSinceDose: null };
  }
  const parsedYear = tetanusLastDoseYear ? Number.parseInt(tetanusLastDoseYear, 10) : NaN;
  if (!Number.isFinite(parsedYear) || parsedYear < 1950 || parsedYear > referenceYear + 1) {
    return { status: 'UNKNOWN', yearsSinceDose: null };
  }
  const diff = Math.max(0, referenceYear - parsedYear);
  if (diff >= 10) return { status: 'OVERDUE', yearsSinceDose: diff };
  if (diff >= 5) return { status: 'DUE_DIRTY_WOUND', yearsSinceDose: diff };
  return { status: 'UP_TO_DATE', yearsSinceDose: diff };
}

