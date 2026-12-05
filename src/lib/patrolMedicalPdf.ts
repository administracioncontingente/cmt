import fs from 'fs';
import path from 'path';
import { PDFDocument, PDFFont, PDFPage, rgb, RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import {
  ALLERGY_SEVERITY_LABELS,
  WSJ_ACTIVITY_COMFORT_ITEMS,
  evaluateTetanusBoosterStatus,
  formatBloodTypeShort,
  getAllergenLabel,
  isEuEeaNationality,
  normalizeInternationalPhone,
  parseActivityComfortJson,
  parseFoodAllergiesJson,
} from '@/lib/medicalCatalog';
import { translateMedicalText } from '@/lib/medicalTranslation';
import type {
  PatrolMedicalDataset,
  PatrolMemberMedicalBundle,
} from '@/lib/patrolMedical';

export type PdfLang = 'es' | 'pl' | 'en';

export interface GeneratePatrolPdfOptions {
  dataset: PatrolMedicalDataset;
  leaderName: string;
  leaderPhone?: string | null;
  baseUrl: string;
  lang: PdfLang;
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 34;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;
const MARGIN_BOTTOM = 38;
const TOP_START_Y = A4_HEIGHT - 34;

// Paleta institucional AGSCH + clínica SOR
const COLORS = {
  navy: rgb(0 / 255, 21 / 255, 88 / 255),
  navyLight: rgb(238 / 255, 242 / 255, 255 / 255),
  gold: rgb(254 / 255, 177 / 255, 53 / 255),
  goldBg: rgb(255 / 255, 251 / 255, 240 / 255),
  red: rgb(185 / 255, 28 / 255, 28 / 255),
  redDark: rgb(153 / 255, 27 / 255, 27 / 255),
  redBg: rgb(254 / 255, 242 / 255, 242 / 255),
  redBorder: rgb(252 / 255, 165 / 255, 165 / 255),
  amber: rgb(180 / 255, 83 / 255, 9 / 255),
  amberBg: rgb(255 / 255, 251 / 255, 235 / 255),
  amberBorder: rgb(252 / 255, 211 / 255, 77 / 255),
  green: rgb(4 / 255, 120 / 255, 87 / 255),
  greenBg: rgb(236 / 255, 253 / 255, 245 / 255),
  greenBorder: rgb(167 / 255, 243 / 255, 208 / 255),
  slate900: rgb(15 / 255, 23 / 255, 42 / 255),
  slate700: rgb(51 / 255, 65 / 255, 85 / 255),
  slate500: rgb(100 / 255, 116 / 255, 139 / 255),
  slate200: rgb(226 / 255, 232 / 255, 240 / 255),
  slate100: rgb(241 / 255, 245 / 255, 249 / 255),
  slate50: rgb(248 / 255, 250 / 255, 252 / 255),
  white: rgb(1, 1, 1),
};

const LABELS: Record<
  PdfLang,
  {
    dossierTitle: string;
    dossierSubtitle: string;
    confidentialBadge: string;
    eventLabel: string;
    unitLabel: string;
    patrolLabel: string;
    leaderLabel: string;
    generatedLabel: string;
    emergencyPoland: string;
    cmtPhone: string;
    groupInsurance: string;
    kpiMembers: string;
    kpiCompleted: string;
    kpiCritical: string;
    kpiLogistics: string;
    triageTitle: string;
    colNum: string;
    colName: string;
    colAge: string;
    colBlood: string;
    colWeight: string;
    colAlerts: string;
    colContact: string;
    colStatus: string;
    statusComplete: string;
    statusPending: string;
    noAlerts: string;
    minorTag: string;
    dualConsentNote: string;
    euEkuzTag: string;
    qrCaption: string;
    qrMissing: string;
    passportRut: string;
    dobAge: string;
    bloodType: string;
    bloodUnverified: string;
    heightWeight: string;
    weightMissing: string;
    englishLevel: string;
    criticalAlertsBanner: string;
    pendingRecordBanner: string;
    drugAllergiesTitle: string;
    nkdaConfirmed: string;
    drugAllergiesUndeclared: string;
    allergiesTitle: string;
    chronicTitle: string;
    actionPlanTitle: string;
    medicationsTitle: string;
    vaccinationTitle: string;
    dietSurgeriesTitle: string;
    accessibilityTitle: string;
    emergencyContactTitle: string;
    insuranceTitle: string;
    consentTitle: string;
    consentSigned: string;
    consentPending: string;
    notReported: string;
    pageOf: (page: number, total: number) => string;
    continuationSuffix: string;
    footerConfidential: string;
  }
> = {
  es: {
    dossierTitle: 'DOSSIER MÉDICO DE PATRULLA',
    dossierSubtitle:
      'Asociación de Guías y Scouts de Chile • Fichas Clínicas de Emergencia',
    confidentialBadge: 'CONFIDENCIAL • USO MÉDICO DE EMERGENCIA',
    eventLabel: 'Evento',
    unitLabel: 'Unidad',
    patrolLabel: 'Patrulla',
    leaderLabel: 'Adulto Responsable',
    generatedLabel: 'Generado',
    emergencyPoland: 'Emergencias Polonia: 112 (UE) / 999 (Ambulancia)',
    cmtPhone: 'CMT Chile 24/7',
    groupInsurance: 'Seguro de Viaje',
    kpiMembers: 'Integrantes',
    kpiCompleted: 'Fichas Completas',
    kpiCritical: 'Con Alerta Crítica',
    kpiLogistics: 'Frío / Energía / Apoyo',
    triageTitle: 'RESUMEN DE TRIAGE DE PATRULLA',
    colNum: '#',
    colName: 'Integrante',
    colAge: 'Edad',
    colBlood: 'Sangre',
    colWeight: 'Peso',
    colAlerts: 'Alertas Críticas / Clínicas',
    colContact: 'Contacto Emergencia',
    colStatus: 'Ficha',
    statusComplete: 'COMPLETA',
    statusPending: 'PENDIENTE',
    noAlerts: 'Sin alertas críticas',
    minorTag: 'MENOR <18',
    dualConsentNote: '16-17 años (doble consentimiento en Polonia)',
    euEkuzTag: 'UE/EKUZ',
    qrCaption: 'QR Emergencia ES/EN/PL',
    qrMissing: 'Sin QR aún',
    passportRut: 'Pasaporte / RUT',
    dobAge: 'Nacimiento / Edad',
    bloodType: 'Grupo Sanguíneo',
    bloodUnverified: 'Declarado (verificar antes de transfusión)',
    heightWeight: 'Talla / Peso',
    weightMissing: 'Peso no registrado (crítico para dosis)',
    englishLevel: 'Inglés',
    criticalAlertsBanner: 'ALERTAS CLÍNICAS CRÍTICAS',
    pendingRecordBanner:
      'FICHA MÉDICA PENDIENTE: Este integrante aún no ha completado su ficha médica en el portal. Se muestran datos de identificación, apoderado y seguro.',
    drugAllergiesTitle: 'ALERGIAS A MEDICAMENTOS (FÁRMACOS)',
    nkdaConfirmed: 'NKDA — Sin alergias conocidas a medicamentos (declarado)',
    drugAllergiesUndeclared:
      'No declarado — Consultar siempre antes de administrar medicamentos',
    allergiesTitle: 'ALERGIAS ALIMENTARIAS Y AMBIENTALES',
    chronicTitle: 'CONDICIONES MÉDICAS CRÓNICAS',
    actionPlanTitle: 'PLAN DE ACCIÓN EN EMERGENCIA',
    medicationsTitle: 'MEDICAMENTOS DE USO HABITUAL Y LOGÍSTICA',
    vaccinationTitle: 'VACUNACIÓN Y RIESGOS SANITARIOS (POLONIA)',
    dietSurgeriesTitle: 'DIETA, CIRUGÍAS, DISPOSITIVOS Y LIMITACIONES',
    accessibilityTitle: 'ACCESIBILIDAD, CAMPAMENTO Y SENSIBILIDAD SENSORIAL',
    emergencyContactTitle: 'CONTACTO DE EMERGENCIA Y APODERADO',
    insuranceTitle: 'SEGURO DE VIAJE INTERNACIONAL',
    consentTitle: 'CONSENTIMIENTO DE ATENCIÓN DE EMERGENCIA',
    consentSigned: 'Consentimiento otorgado',
    consentPending: 'Pendiente de firma/consentimiento',
    notReported: 'No informado',
    pageOf: (p, t) => `Página ${p} de ${t}`,
    continuationSuffix: '(continuación)',
    footerConfidential:
      'CONFIDENCIAL — Datos sensibles de salud (Ley 19.628 / RODO-GDPR). Solo para atención de emergencia.',
  },
  pl: {
    dossierTitle: 'KARTA MEDYCZNA PATROLU (DOSSIER SOR)',
    dossierSubtitle:
      'Asociación de Guías y Scouts de Chile • Dokumentacja Ratunkowa',
    confidentialBadge: 'POUFNE • DANE MEDYCZNE / RODO',
    eventLabel: 'Wydarzenie',
    unitLabel: 'Jednostka',
    patrolLabel: 'Patrol',
    leaderLabel: 'Opiekun Patrolu',
    generatedLabel: 'Wygenerowano',
    emergencyPoland: 'Alarmowy Polska: 112 / Pogotowie: 999',
    cmtPhone: 'CMT Chile 24/7',
    groupInsurance: 'Ubezpieczenie',
    kpiMembers: 'Członkowie',
    kpiCompleted: 'Karty Kompletne',
    kpiCritical: 'Alerty Krytyczne',
    kpiLogistics: 'Lodówka / Prąd / Wsparcie',
    triageTitle: 'PODSUMOWANIE TRIAGE PATROLU',
    colNum: '#',
    colName: 'Uczestnik',
    colAge: 'Wiek',
    colBlood: 'Krew',
    colWeight: 'Waga',
    colAlerts: 'Alerty Krytyczne / Kliniczne',
    colContact: 'Kontakt Alarmowy',
    colStatus: 'Karta',
    statusComplete: 'KOMPLETNA',
    statusPending: 'BRAK DANYCH',
    noAlerts: 'Brak alertów krytycznych',
    minorTag: 'MAŁOLETNI <18',
    dualConsentNote: '16-17 lat (podwójna zgoda wymagana w Polsce)',
    euEkuzTag: 'UE/EKUZ',
    qrCaption: 'Kod QR PL/EN/ES',
    qrMissing: 'Brak kodu QR',
    passportRut: 'Paszport / ID (RUT)',
    dobAge: 'Data ur. / Wiek',
    bloodType: 'Grupa krwi',
    bloodUnverified: 'Deklarowana (wymaga badania przed transfuzją)',
    heightWeight: 'Wzrost / Waga',
    weightMissing: 'Brak wagi (istotne dla dawkowania)',
    englishLevel: 'Angielski',
    criticalAlertsBanner: 'KRYTYCZNE ALERTY KLINICZNE',
    pendingRecordBanner:
      'KARTA MEDYCZNA NIEKOMPLETNA: Uczestnik nie wypełnił jeszcze karty w portalu. Poniżej dane identyfikacyjne, opiekun i ubezpieczenie.',
    drugAllergiesTitle: 'ALERGIE NA LEKI',
    nkdaConfirmed: 'NKDA — Brak znanych alergii na leki (zadeklarowano)',
    drugAllergiesUndeclared:
      'Nie zadeklarowano — Zawsze zweryfikować przed podaniem leków',
    allergiesTitle: 'ALERGIE POKARMOWE I ŚRODOWISKOWE',
    chronicTitle: 'CHOROBY PRZEWLEKŁE',
    actionPlanTitle: 'PLAN DZIAŁANIA W NAGŁYM WYPADKU',
    medicationsTitle: 'PRZYJMOWANE LEKI (INN) I LOGISTYKA',
    vaccinationTitle: 'SZCZEPIENIA I RYZYKA (POLSKA)',
    dietSurgeriesTitle: 'DIETA, OPERACJE, SPRZĘT I OGRANICZENIA',
    accessibilityTitle: 'DOSTĘPNOŚĆ, OBÓZ I WRAŻLIWOŚĆ SENSORYCZNA',
    emergencyContactTitle: 'KONTAKT ALARMOWY I OPIEKUN PRAWNY',
    insuranceTitle: 'UBEZPIECZENIE PODRÓŻNE',
    consentTitle: 'ZGODA NA UDZIELENIE POMOCY MEDYCZNEJ',
    consentSigned: 'Zgoda udzielona',
    consentPending: 'Brak podpisanej zgody',
    notReported: 'Nie podano',
    pageOf: (p, t) => `Strona ${p} z ${t}`,
    continuationSuffix: '(ciąg dalszy)',
    footerConfidential:
      'POUFNE — Wrażliwe dane medyczne (RODO/GDPR). Wyłącznie do celów ratunkowych.',
  },
  en: {
    dossierTitle: 'PATROL MEDICAL DOSSIER',
    dossierSubtitle:
      'Asociación de Guías y Scouts de Chile • Emergency Clinical Records',
    confidentialBadge: 'CONFIDENTIAL • EMERGENCY MEDICAL USE',
    eventLabel: 'Event',
    unitLabel: 'Unit',
    patrolLabel: 'Patrol',
    leaderLabel: 'Patrol Adult Leader',
    generatedLabel: 'Generated',
    emergencyPoland: 'Poland Emergency: 112 (EU) / 999 (Ambulance)',
    cmtPhone: 'CMT Chile 24/7',
    groupInsurance: 'Travel Insurance',
    kpiMembers: 'Members',
    kpiCompleted: 'Completed Sheets',
    kpiCritical: 'Critical Alerts',
    kpiLogistics: 'Cold Chain / Power / Aid',
    triageTitle: 'PATROL TRIAGE OVERVIEW',
    colNum: '#',
    colName: 'Member',
    colAge: 'Age',
    colBlood: 'Blood',
    colWeight: 'Weight',
    colAlerts: 'Critical / Clinical Alerts',
    colContact: 'Emergency Contact',
    colStatus: 'Sheet',
    statusComplete: 'COMPLETE',
    statusPending: 'PENDING',
    noAlerts: 'No critical alerts',
    minorTag: 'MINOR <18',
    dualConsentNote: 'Age 16-17 (dual consent required in Poland)',
    euEkuzTag: 'EU/EHIC',
    qrCaption: 'Emergency QR EN/PL/ES',
    qrMissing: 'No QR yet',
    passportRut: 'Passport / National ID',
    dobAge: 'DOB / Age',
    bloodType: 'Blood Group',
    bloodUnverified: 'Self-reported (lab check before transfusion)',
    heightWeight: 'Height / Weight',
    weightMissing: 'Weight missing (needed for dosing)',
    englishLevel: 'English',
    criticalAlertsBanner: 'CRITICAL CLINICAL ALERTS',
    pendingRecordBanner:
      'MEDICAL SHEET PENDING: This member has not completed their medical sheet yet. Identity, legal guardian, and insurance are shown below.',
    drugAllergiesTitle: 'DRUG ALLERGIES',
    nkdaConfirmed: 'NKDA — No Known Drug Allergies (declared)',
    drugAllergiesUndeclared:
      'Not declared — Always verify prior to administering medication',
    allergiesTitle: 'FOOD & ENVIRONMENTAL ALLERGIES',
    chronicTitle: 'CHRONIC MEDICAL CONDITIONS',
    actionPlanTitle: 'EMERGENCY ACTION PLAN',
    medicationsTitle: 'REGULAR MEDICATIONS (INN) & LOGISTICS',
    vaccinationTitle: 'VACCINATIONS & POLAND HEALTH RISKS',
    dietSurgeriesTitle: 'DIET, SURGERIES, DEVICES & LIMITATIONS',
    accessibilityTitle: 'ACCESSIBILITY, CAMP NEEDS & SENSORY PROFILE',
    emergencyContactTitle: 'EMERGENCY CONTACT & GUARDIAN',
    insuranceTitle: 'INTERNATIONAL TRAVEL INSURANCE',
    consentTitle: 'EMERGENCY MEDICAL TREATMENT CONSENT',
    consentSigned: 'Consent signed',
    consentPending: 'Consent pending',
    notReported: 'Not reported',
    pageOf: (p, t) => `Page ${p} of ${t}`,
    continuationSuffix: '(continued)',
    footerConfidential:
      'CONFIDENTIAL — Sensitive medical data (GDPR). For emergency medical care only.',
  },
};

let cachedRegularFont: Uint8Array | null = null;
let cachedBoldFont: Uint8Array | null = null;

function loadFontBytes(): { regular: Uint8Array; bold: Uint8Array } {
  if (!cachedRegularFont || !cachedBoldFont) {
    const fontsDir = path.join(process.cwd(), 'src', 'assets', 'fonts');
    cachedRegularFont = new Uint8Array(
      fs.readFileSync(path.join(fontsDir, 'LiberationSans-Regular.ttf'))
    );
    cachedBoldFont = new Uint8Array(
      fs.readFileSync(path.join(fontsDir, 'LiberationSans-Bold.ttf'))
    );
  }
  return { regular: cachedRegularFont, bold: cachedBoldFont };
}

/**
 * Limpia caracteres de control y cualquier glifo no soportado por la fuente TTF
 * (ej. emojis) para garantizar que pdf-lib jamás falle al codificar texto libre.
 */
function sanitizeForPdf(raw: string | null | undefined, font: PDFFont): string {
  if (!raw) return '';
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

  // Fast path: probar la cadena completa primero
  try {
    font.encodeText(cleaned.replace(/\n/g, ' '));
    return cleaned;
  } catch {
    // Fallback carácter por carácter para descartar emojis u otros glifos fuera de la fuente
    let out = '';
    for (const ch of Array.from(cleaned)) {
      if (ch === '\n') {
        out += '\n';
        continue;
      }
      try {
        font.encodeText(ch);
        out += ch;
      } catch {
        // omit unsupported glyph (e.g. emoji)
      }
    }
    return out.replace(/ {2,}/g, ' ').trim();
  }
}

function wrapText(
  rawText: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safe = sanitizeForPdf(rawText, font);
  if (!safe.trim()) return [];
  const paragraphs = safe.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    const words = trimmed.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Si una palabra suelta excede el ancho, trocearla
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = '';
          for (const ch of Array.from(word)) {
            const nextChunk = chunk + ch;
            if (font.widthOfTextAtSize(nextChunk, fontSize) <= maxWidth) {
              chunk = nextChunk;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function truncateLine(
  rawText: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string {
  const safe = sanitizeForPdf(rawText, font).replace(/\n/g, ' ').trim();
  if (!safe) return '';
  if (font.widthOfTextAtSize(safe, fontSize) <= maxWidth) return safe;
  let out = safe;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}...`, fontSize) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trim()}...`;
}

function formatDateShort(date?: Date | string | null): string {
  if (!date) return '—';
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatTimestampNow(): string {
  const now = new Date();
  try {
    return new Intl.DateTimeFormat('es-CL', {
      timeZone: 'America/Santiago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function fullMemberName(m: PatrolMemberMedicalBundle['member']): string {
  const first = (m.firstName || '').trim();
  const last = (m.lastName || '').trim();
  const second = (m.secondLastName || '').trim();
  const includeSecond =
    second && !last.toLowerCase().includes(second.toLowerCase());
  return [first, last, includeSecond ? second : null]
    .filter((s) => s && s.trim())
    .join(' ');
}

function pickClinicalField(
  lang: PdfLang,
  esVal?: string | null,
  enVal?: string | null,
  plVal?: string | null
): { primary: string | null; esRef: string | null } {
  const esClean = esVal?.trim() || null;
  if (!esClean) {
    return { primary: null, esRef: null };
  }
  if (lang === 'es') {
    return { primary: esClean, esRef: null };
  }
  if (lang === 'pl') {
    const plClean = plVal?.trim() || translateMedicalText(esClean).pl;
    return {
      primary: plClean,
      esRef: plClean.toLowerCase() !== esClean.toLowerCase() ? esClean : null,
    };
  }
  const enClean = enVal?.trim() || translateMedicalText(esClean).en;
  return {
    primary: enClean,
    esRef: enClean.toLowerCase() !== esClean.toLowerCase() ? esClean : null,
  };
}

function collectCriticalAlertTags(
  bundle: PatrolMemberMedicalBundle,
  lang: PdfLang
): string[] {
  const mr = bundle.member.medicalRecord;
  if (!mr) return [];
  const tags: string[] = [];
  if (mr.hasDrugAllergies) {
    tags.push(
      lang === 'pl'
        ? 'ALERGIA NA LEKI'
        : lang === 'en'
          ? 'DRUG ALLERGY'
          : 'ALERGIA FÁRMACOS'
    );
  }
  if (mr.hasSevereAllergies) {
    tags.push(
      lang === 'pl'
        ? 'ANAFILAKSJA / CIĘŻKA ALERGIA'
        : lang === 'en'
          ? 'ANAPHYLAXIS / SEVERE ALLERGY'
          : 'ANAFILAXIA / ALERGIA GRAVE'
    );
  }
  if (mr.carriesEpiPen) {
    tags.push('EPIPEN');
  }
  if (mr.requiresColdChainMedication) {
    tags.push(
      lang === 'pl'
        ? 'CHŁODZENIE 2-8°C'
        : lang === 'en'
          ? 'COLD CHAIN 2-8°C'
          : 'CADENA FRÍO 2-8°C'
    );
  }
  if (mr.requiresPermanentPower) {
    tags.push(
      lang === 'pl'
        ? 'STAŁE ZASILANIE'
        : lang === 'en'
          ? 'PERMANENT POWER'
          : 'ENERGÍA PERMANENTE'
    );
  }
  if (mr.hasReligiousHealthBeliefs) {
    tags.push(
      lang === 'pl'
        ? 'RESTRYKCJA RELIGIJNA'
        : lang === 'en'
          ? 'RELIGIOUS RESTRICTION'
          : 'RESTRICCIÓN RELIGIOSA'
    );
  }
  if (mr.emergencyActionPlanES && mr.emergencyActionPlanES.trim()) {
    tags.push(
      lang === 'pl'
        ? 'PLAN AWARYJNY'
        : lang === 'en'
          ? 'ACTION PLAN'
          : 'PLAN ACCIÓN'
    );
  }
  return tags;
}

/**
 * Genera el PDF binario completo del Dossier Médico de Patrulla:
 * - Página 1 (+ overflow si es necesario): Portada, teléfonos de emergencia, KPIs y Tabla de Triage.
 * - Páginas siguientes: Ficha clínica individual de cada integrante activo con código QR embebido.
 */
export async function generatePatrolMedicalPdf(
  options: GeneratePatrolPdfOptions
): Promise<Uint8Array> {
  const { dataset, leaderName, leaderPhone, baseUrl, lang } = options;
  const t = LABELS[lang];

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  pdfDoc.setTitle(`${t.dossierTitle} — ${dataset.scope.patrolName}`);
  pdfDoc.setAuthor('Asociación de Guías y Scouts de Chile (CMT)');
  pdfDoc.setSubject(
    `Fichas médicas de emergencia - ${dataset.scope.patrolName}`
  );
  pdfDoc.setCreator('Sistema CMT AGSCH');

  const { regular: regularBytes, bold: boldBytes } = loadFontBytes();
  const fontRegular = await pdfDoc.embedFont(regularBytes, { subset: true });
  const fontBold = await pdfDoc.embedFont(boldBytes, { subset: true });

  // Pre-generar QRs en paralelo para los integrantes que ya tienen qrAccessCode
  const qrImageMap = new Map<string, Awaited<ReturnType<typeof pdfDoc.embedPng>>>();
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
  await Promise.all(
    dataset.members.map(async ({ member }) => {
      const code = member.medicalRecord?.qrAccessCode;
      if (!code) return;
      try {
        const url = `${normalizedBaseUrl}/medico/${code}`;
        const pngBuffer = await QRCode.toBuffer(url, {
          type: 'png',
          margin: 1,
          width: 220,
          color: {
            dark: '#001558',
            light: '#FFFFFF',
          },
        });
        const embedded = await pdfDoc.embedPng(pngBuffer);
        qrImageMap.set(member.id, embedded);
      } catch {
        // Si falla la generación de un QR puntual, continuamos sin bloquear el dossier
      }
    })
  );

  // Registro de footers por página para estampar paginación total al final
  const pageFooters: Array<{ page: PDFPage; contextLabel: string }> = [];

  const createPage = (contextLabel: string): PDFPage => {
    const page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
    pageFooters.push({ page, contextLabel });
    return page;
  };

  // =========================================================================
  // PÁGINA 1: PORTADA Y TABLA DE TRIAGE DE PATRULLA
  // =========================================================================
  let coverPage = createPage(dataset.scope.patrolName);
  let y = A4_HEIGHT;

  // Banner institucional superior
  const bannerHeight = 86;
  coverPage.drawRectangle({
    x: 0,
    y: A4_HEIGHT - bannerHeight,
    width: A4_WIDTH,
    height: bannerHeight,
    color: COLORS.navy,
  });
  coverPage.drawRectangle({
    x: 0,
    y: A4_HEIGHT - bannerHeight - 4,
    width: A4_WIDTH,
    height: 4,
    color: COLORS.gold,
  });

  // Badge confidencialidad (derecha)
  const confText = sanitizeForPdf(t.confidentialBadge, fontBold);
  const confW = fontBold.widthOfTextAtSize(confText, 7.2) + 14;
  coverPage.drawRectangle({
    x: A4_WIDTH - MARGIN_X - confW,
    y: A4_HEIGHT - 36,
    width: confW,
    height: 17,
    color: COLORS.red,
  });
  coverPage.drawText(confText, {
    x: A4_WIDTH - MARGIN_X - confW + 7,
    y: A4_HEIGHT - 30,
    size: 7.2,
    font: fontBold,
    color: COLORS.white,
  });

  coverPage.drawText(
    truncateLine(t.dossierTitle, fontBold, 15, CONTENT_WIDTH - confW - 12),
    {
      x: MARGIN_X,
      y: A4_HEIGHT - 32,
      size: 15,
      font: fontBold,
      color: COLORS.white,
    }
  );
  coverPage.drawText(sanitizeForPdf(t.dossierSubtitle, fontRegular), {
    x: MARGIN_X,
    y: A4_HEIGHT - 49,
    size: 9,
    font: fontRegular,
    color: COLORS.gold,
  });

  // Línea meta dentro del banner
  const eventDisplay =
    dataset.event?.name || dataset.event?.shortName || 'Evento AGSCH';
  const patrolHeaderMeta = `${t.eventLabel}: ${eventDisplay}  |  ${t.generatedLabel}: ${formatTimestampNow()}`;
  coverPage.drawText(
    truncateLine(patrolHeaderMeta, fontRegular, 8, CONTENT_WIDTH),
    {
      x: MARGIN_X,
      y: A4_HEIGHT - 72,
      size: 8,
      font: fontRegular,
      color: COLORS.slate200,
    }
  );

  y = A4_HEIGHT - bannerHeight - 18;

  // Bloque de datos de la patrulla + adulto responsable
  const infoBoxH = 54;
  coverPage.drawRectangle({
    x: MARGIN_X,
    y: y - infoBoxH,
    width: CONTENT_WIDTH,
    height: infoBoxH,
    color: COLORS.slate50,
    borderColor: COLORS.slate200,
    borderWidth: 1,
  });

  const colHalf = CONTENT_WIDTH / 2 - 12;
  const leaderPhoneFormatted = leaderPhone
    ? normalizeInternationalPhone(leaderPhone).display || leaderPhone
    : null;

  coverPage.drawText(sanitizeForPdf(t.patrolLabel.toUpperCase(), fontBold), {
    x: MARGIN_X + 10,
    y: y - 14,
    size: 7,
    font: fontBold,
    color: COLORS.slate500,
  });
  coverPage.drawText(
    truncateLine(dataset.scope.patrolName, fontBold, 11.5, colHalf),
    {
      x: MARGIN_X + 10,
      y: y - 28,
      size: 11.5,
      font: fontBold,
      color: COLORS.navy,
    }
  );
  coverPage.drawText(
    truncateLine(
      `${t.unitLabel}: ${dataset.scope.unitName || '—'}`,
      fontRegular,
      8,
      colHalf
    ),
    {
      x: MARGIN_X + 10,
      y: y - 43,
      size: 8,
      font: fontRegular,
      color: COLORS.slate700,
    }
  );

  const rightX = MARGIN_X + CONTENT_WIDTH / 2 + 6;
  coverPage.drawLine({
    start: { x: rightX - 10, y: y - 8 },
    end: { x: rightX - 10, y: y - infoBoxH + 8 },
    thickness: 0.75,
    color: COLORS.slate200,
  });
  coverPage.drawText(sanitizeForPdf(t.leaderLabel.toUpperCase(), fontBold), {
    x: rightX,
    y: y - 14,
    size: 7,
    font: fontBold,
    color: COLORS.slate500,
  });
  coverPage.drawText(truncateLine(leaderName, fontBold, 10.5, colHalf), {
    x: rightX,
    y: y - 28,
    size: 10.5,
    font: fontBold,
    color: COLORS.slate900,
  });
  coverPage.drawText(
    truncateLine(
      leaderPhoneFormatted ? `Tel: ${leaderPhoneFormatted}` : 'Tel: —',
      fontRegular,
      8.5,
      colHalf
    ),
    {
      x: rightX,
      y: y - 43,
      size: 8.5,
      font: fontRegular,
      color: COLORS.slate700,
    }
  );

  y -= infoBoxH + 10;

  // Franja de Emergencias Polonia + CMT + Seguro Colectivo
  const emStripH = 44;
  coverPage.drawRectangle({
    x: MARGIN_X,
    y: y - emStripH,
    width: CONTENT_WIDTH,
    height: emStripH,
    color: COLORS.redBg,
    borderColor: COLORS.redBorder,
    borderWidth: 1,
  });

  const cmtPhoneDisplay = dataset.event?.contactPhone
    ? normalizeInternationalPhone(dataset.event.contactPhone).display ||
      dataset.event.contactPhone
    : '—';
  const insPol = dataset.eventInsurancePolicy;
  const insLine = insPol
    ? `${insPol.providerName}${insPol.policyNumber ? ` | Pol: ${insPol.policyNumber}` : ''}${insPol.emergencyPhone ? ` | Tel: ${normalizeInternationalPhone(insPol.emergencyPhone).display}` : ''}`
    : t.notReported;

  coverPage.drawText(
    truncateLine(
      `${t.emergencyPoland}   •   ${t.cmtPhone}: ${cmtPhoneDisplay}`,
      fontBold,
      8.5,
      CONTENT_WIDTH - 20
    ),
    {
      x: MARGIN_X + 10,
      y: y - 16,
      size: 8.5,
      font: fontBold,
      color: COLORS.redDark,
    }
  );
  coverPage.drawText(
    truncateLine(
      `${t.groupInsurance}: ${insLine}`,
      fontRegular,
      8,
      CONTENT_WIDTH - 20
    ),
    {
      x: MARGIN_X + 10,
      y: y - 32,
      size: 8,
      font: fontRegular,
      color: COLORS.slate900,
    }
  );

  y -= emStripH + 10;

  // 4 Tarjetas KPI de la patrulla
  const totalMembers = dataset.members.length;
  const completedCount = dataset.members.filter(
    (b) => b.member.medicalRecord?.completionStatus === 'COMPLETA'
  ).length;
  const criticalCount = dataset.members.filter((b) => b.hasCriticalAlerts).length;
  const specialLogisticsCount = dataset.members.filter((b) => {
    const mr = b.member.medicalRecord;
    return Boolean(
      mr?.requiresColdChainMedication ||
        mr?.requiresPermanentPower ||
        mr?.requiresBatteryCharging ||
        mr?.requiresLargerTent ||
        mr?.requiresGenderNeutralBathrooms ||
        mr?.requiresPersonalCaregiver
    );
  }).length;

  const kpiGap = 8;
  const kpiW = (CONTENT_WIDTH - kpiGap * 3) / 4;
  const kpiH = 44;
  const kpiItems: Array<{
    label: string;
    value: string;
    bg: RGB;
    border: RGB;
    accent: RGB;
  }> = [
    {
      label: t.kpiMembers,
      value: String(totalMembers),
      bg: COLORS.navyLight,
      border: COLORS.slate200,
      accent: COLORS.navy,
    },
    {
      label: t.kpiCompleted,
      value: `${completedCount} / ${totalMembers}`,
      bg: completedCount === totalMembers ? COLORS.greenBg : COLORS.amberBg,
      border:
        completedCount === totalMembers
          ? COLORS.greenBorder
          : COLORS.amberBorder,
      accent: completedCount === totalMembers ? COLORS.green : COLORS.amber,
    },
    {
      label: t.kpiCritical,
      value: String(criticalCount),
      bg: criticalCount > 0 ? COLORS.redBg : COLORS.slate50,
      border: criticalCount > 0 ? COLORS.redBorder : COLORS.slate200,
      accent: criticalCount > 0 ? COLORS.red : COLORS.slate700,
    },
    {
      label: t.kpiLogistics,
      value: String(specialLogisticsCount),
      bg: specialLogisticsCount > 0 ? COLORS.goldBg : COLORS.slate50,
      border: specialLogisticsCount > 0 ? COLORS.amberBorder : COLORS.slate200,
      accent: specialLogisticsCount > 0 ? COLORS.amber : COLORS.slate700,
    },
  ];

  kpiItems.forEach((kpi, idx) => {
    const kx = MARGIN_X + idx * (kpiW + kpiGap);
    coverPage.drawRectangle({
      x: kx,
      y: y - kpiH,
      width: kpiW,
      height: kpiH,
      color: kpi.bg,
      borderColor: kpi.border,
      borderWidth: 1,
    });
    coverPage.drawText(
      truncateLine(kpi.label.toUpperCase(), fontBold, 6.5, kpiW - 12),
      {
        x: kx + 7,
        y: y - 14,
        size: 6.5,
        font: fontBold,
        color: COLORS.slate500,
      }
    );
    coverPage.drawText(sanitizeForPdf(kpi.value, fontBold), {
      x: kx + 7,
      y: y - 34,
      size: 14,
      font: fontBold,
      color: kpi.accent,
    });
  });

  y -= kpiH + 14;

  // Título Tabla de Triage
  coverPage.drawText(sanitizeForPdf(t.triageTitle, fontBold), {
    x: MARGIN_X,
    y: y - 10,
    size: 9.5,
    font: fontBold,
    color: COLORS.navy,
  });
  y -= 18;

  // Columnas de la tabla de triage (suma = CONTENT_WIDTH = 527.28)
  const cols = [
    { label: t.colNum, x: MARGIN_X, w: 18 },
    { label: t.colName, x: MARGIN_X + 18, w: 132 },
    { label: t.colAge, x: MARGIN_X + 150, w: 30 },
    { label: t.colBlood, x: MARGIN_X + 180, w: 36 },
    { label: t.colWeight, x: MARGIN_X + 216, w: 36 },
    { label: t.colAlerts, x: MARGIN_X + 252, w: 138 },
    { label: t.colContact, x: MARGIN_X + 390, w: 92 },
    { label: t.colStatus, x: MARGIN_X + 482, w: 45.28 },
  ];

  const drawTriageTableHeader = (pg: PDFPage, topY: number): number => {
    const hh = 20;
    pg.drawRectangle({
      x: MARGIN_X,
      y: topY - hh,
      width: CONTENT_WIDTH,
      height: hh,
      color: COLORS.navy,
    });
    for (const c of cols) {
      pg.drawText(truncateLine(c.label, fontBold, 7, c.w - 4), {
        x: c.x + 3,
        y: topY - 13,
        size: 7,
        font: fontBold,
        color: COLORS.white,
      });
    }
    return topY - hh;
  };

  y = drawTriageTableHeader(coverPage, y);

  dataset.members.forEach((bundle, index) => {
    const mr = bundle.member.medicalRecord;
    const alertTags = collectCriticalAlertTags(bundle, lang);
    const alertSummary =
      alertTags.length > 0
        ? alertTags.join(' • ')
        : mr?.hasChronicConditions || mr?.takesRegularMedication
          ? [
              mr.hasChronicConditions
                ? lang === 'pl'
                  ? 'Chor. przewlekłe'
                  : lang === 'en'
                    ? 'Chronic cond.'
                    : 'Cond. crónica'
                : null,
              mr.takesRegularMedication
                ? lang === 'pl'
                  ? 'Leki stałe'
                  : lang === 'en'
                    ? 'Daily meds'
                    : 'Medicación diaria'
                : null,
            ]
              .filter(Boolean)
              .join(' • ')
          : t.noAlerts;

    const alertLines = wrapText(alertSummary, fontBold, 6.8, cols[5].w - 6).slice(
      0,
      3
    );
    const nameStr = fullMemberName(bundle.member);
    const nameSub = bundle.isLeader
      ? lang === 'pl'
        ? 'Opiekun'
        : lang === 'en'
          ? 'Leader'
          : 'Resp. Patrulla'
      : bundle.isMinor
        ? t.minorTag
        : bundle.member.contingentRole;

    const rawContactPhone =
      mr?.emergencyContactPhone || bundle.member.guardianPhone || '';
    const contactPhone = rawContactPhone
      ? normalizeInternationalPhone(rawContactPhone).display || rawContactPhone
      : '—';
    const contactName =
      mr?.emergencyContactName || bundle.member.guardianName || '';

    const rowHeight = Math.max(26, 10 + alertLines.length * 9);

    if (y - rowHeight < MARGIN_BOTTOM + 12) {
      coverPage = createPage(
        `${dataset.scope.patrolName} ${t.continuationSuffix}`
      );
      y = TOP_START_Y;
      coverPage.drawText(
        sanitizeForPdf(
          `${t.triageTitle} ${t.continuationSuffix}`,
          fontBold
        ),
        {
          x: MARGIN_X,
          y: y - 10,
          size: 9.5,
          font: fontBold,
          color: COLORS.navy,
        }
      );
      y -= 18;
      y = drawTriageTableHeader(coverPage, y);
    }

    const rowBg = bundle.hasCriticalAlerts
      ? COLORS.redBg
      : index % 2 === 0
        ? COLORS.white
        : COLORS.slate50;

    coverPage.drawRectangle({
      x: MARGIN_X,
      y: y - rowHeight,
      width: CONTENT_WIDTH,
      height: rowHeight,
      color: rowBg,
      borderColor: COLORS.slate200,
      borderWidth: 0.5,
    });

    if (bundle.hasCriticalAlerts) {
      coverPage.drawRectangle({
        x: MARGIN_X,
        y: y - rowHeight,
        width: 3,
        height: rowHeight,
        color: COLORS.red,
      });
    }

    const rowTopTextY = y - 11;

    // #
    coverPage.drawText(String(index + 1), {
      x: cols[0].x + 5,
      y: rowTopTextY,
      size: 7.5,
      font: fontBold,
      color: COLORS.slate700,
    });

    // Nombre + sub
    coverPage.drawText(truncateLine(nameStr, fontBold, 7.5, cols[1].w - 6), {
      x: cols[1].x + 3,
      y: rowTopTextY,
      size: 7.5,
      font: fontBold,
      color: COLORS.slate900,
    });
    coverPage.drawText(truncateLine(nameSub, fontRegular, 6.5, cols[1].w - 6), {
      x: cols[1].x + 3,
      y: rowTopTextY - 9,
      size: 6.5,
      font: fontRegular,
      color: bundle.isMinor ? COLORS.amber : COLORS.slate500,
    });

    // Edad
    coverPage.drawText(
      bundle.ageYears !== null ? `${bundle.ageYears}a` : '—',
      {
        x: cols[2].x + 3,
        y: rowTopTextY,
        size: 7.5,
        font: fontRegular,
        color: COLORS.slate900,
      }
    );

    // Sangre
    const bloodFmt = formatBloodTypeShort(mr?.bloodType, lang) || '—';
    coverPage.drawText(truncateLine(bloodFmt, fontBold, 7.5, cols[3].w - 4), {
      x: cols[3].x + 3,
      y: rowTopTextY,
      size: 7.5,
      font: fontBold,
      color: bloodFmt === '—' ? COLORS.slate500 : COLORS.redDark,
    });

    // Peso
    const weightStr =
      mr?.weightKg !== null && mr?.weightKg !== undefined
        ? `${mr.weightKg}kg`
        : '—';
    coverPage.drawText(weightStr, {
      x: cols[4].x + 3,
      y: rowTopTextY,
      size: 7.5,
      font: fontRegular,
      color: weightStr === '—' ? COLORS.amber : COLORS.slate900,
    });

    // Alertas
    alertLines.forEach((line, li) => {
      coverPage.drawText(line, {
        x: cols[5].x + 3,
        y: rowTopTextY - li * 8.5,
        size: 6.8,
        font: bundle.hasCriticalAlerts ? fontBold : fontRegular,
        color: bundle.hasCriticalAlerts ? COLORS.redDark : COLORS.slate700,
      });
    });

    // Contacto emergencia
    coverPage.drawText(
      truncateLine(contactPhone, fontBold, 6.8, cols[6].w - 4),
      {
        x: cols[6].x + 3,
        y: rowTopTextY,
        size: 6.8,
        font: fontBold,
        color: COLORS.slate900,
      }
    );
    if (contactName) {
      coverPage.drawText(
        truncateLine(contactName, fontRegular, 6.3, cols[6].w - 4),
        {
          x: cols[6].x + 3,
          y: rowTopTextY - 9,
          size: 6.3,
          font: fontRegular,
          color: COLORS.slate500,
        }
      );
    }

    // Estado
    const isComplete = mr?.completionStatus === 'COMPLETA';
    const shortStatus = isComplete
      ? 'OK'
      : lang === 'pl'
        ? 'W TOKU'
        : 'PEND.';
    coverPage.drawText(
      truncateLine(shortStatus, fontBold, 6.8, cols[7].w - 4),
      {
        x: cols[7].x + 3,
        y: rowTopTextY,
        size: 6.8,
        font: fontBold,
        color: isComplete ? COLORS.green : COLORS.amber,
      }
    );

    y -= rowHeight;
  });

  // =========================================================================
  // PÁGINAS INDIVIDUALES: 1+ FICHA CLÍNICA COMPLETA POR CADA INTEGRANTE
  // =========================================================================
  for (let idx = 0; idx < dataset.members.length; idx += 1) {
    const bundle = dataset.members[idx];
    const m = bundle.member;
    const mr = m.medicalRecord;
    const memberFullName = fullMemberName(m);
    const footerContext = `${dataset.scope.patrolName} • ${memberFullName}`;

    let page = createPage(footerContext);
    let cy = TOP_START_Y;

    const ensureSpace = (neededHeight: number) => {
      if (cy - neededHeight < MARGIN_BOTTOM) {
        page = createPage(`${footerContext} ${t.continuationSuffix}`);
        cy = TOP_START_Y;
        // Mini-header de continuación
        page.drawRectangle({
          x: MARGIN_X,
          y: cy - 22,
          width: CONTENT_WIDTH,
          height: 22,
          color: COLORS.navy,
        });
        page.drawText(
          truncateLine(
            `${idx + 1}/${totalMembers}  ${memberFullName} ${t.continuationSuffix} — ${dataset.scope.patrolName}`,
            fontBold,
            8.5,
            CONTENT_WIDTH - 16
          ),
          {
            x: MARGIN_X + 8,
            y: cy - 15,
            size: 8.5,
            font: fontBold,
            color: COLORS.white,
          }
        );
        cy -= 30;
      }
    };

    // Helper para dibujar una sección clínica con título y bloques de texto
    const drawSectionBox = (opts: {
      title: string;
      lines: Array<{
        text: string;
        bold?: boolean;
        color?: RGB;
        size?: number;
      }>;
      headerBg?: RGB;
      headerColor?: RGB;
      bodyBg?: RGB;
      borderColor?: RGB;
    }) => {
      const {
        title,
        lines,
        headerBg = COLORS.slate100,
        headerColor = COLORS.navy,
        bodyBg = COLORS.white,
        borderColor = COLORS.slate200,
      } = opts;

      const wrappedItems: Array<{
        text: string;
        bold: boolean;
        color: RGB;
        size: number;
      }> = [];
      const padX = 8;
      const maxTextW = CONTENT_WIDTH - padX * 2;

      for (const item of lines) {
        const size = item.size ?? 8.2;
        const font = item.bold ? fontBold : fontRegular;
        const color = item.color ?? COLORS.slate900;
        const wrapped = wrapText(item.text, font, size, maxTextW);
        for (const wLine of wrapped) {
          wrappedItems.push({ text: wLine, bold: Boolean(item.bold), color, size });
        }
      }

      if (wrappedItems.length === 0) return;

      const headerH = 16;
      const lineStep = 10.5;
      const bodyPadTop = 5;
      const bodyPadBottom = 6;
      const totalH =
        headerH + bodyPadTop + wrappedItems.length * lineStep + bodyPadBottom;

      // Si toda la caja cabe en una página pero no en el resto actual, saltar página
      if (totalH < A4_HEIGHT - 120) {
        ensureSpace(totalH + 6);
        page.drawRectangle({
          x: MARGIN_X,
          y: cy - totalH,
          width: CONTENT_WIDTH,
          height: totalH,
          color: bodyBg,
          borderColor,
          borderWidth: 0.9,
        });
        page.drawRectangle({
          x: MARGIN_X,
          y: cy - headerH,
          width: CONTENT_WIDTH,
          height: headerH,
          color: headerBg,
        });
        page.drawText(
          truncateLine(title, fontBold, 7.6, CONTENT_WIDTH - 16),
          {
            x: MARGIN_X + padX,
            y: cy - 11.2,
            size: 7.6,
            font: fontBold,
            color: headerColor,
          }
        );

        let textY = cy - headerH - bodyPadTop - 7.5;
        for (const wl of wrappedItems) {
          page.drawText(wl.text, {
            x: MARGIN_X + padX,
            y: textY,
            size: wl.size,
            font: wl.bold ? fontBold : fontRegular,
            color: wl.color,
          });
          textY -= lineStep;
        }
        cy -= totalH + 6;
      } else {
        // Caso excepcional: nota extremadamente larga -> renderizar por fragmentos
        ensureSpace(44);
        page.drawRectangle({
          x: MARGIN_X,
          y: cy - headerH,
          width: CONTENT_WIDTH,
          height: headerH,
          color: headerBg,
          borderColor,
          borderWidth: 0.9,
        });
        page.drawText(
          truncateLine(title, fontBold, 7.6, CONTENT_WIDTH - 16),
          {
            x: MARGIN_X + padX,
            y: cy - 11.2,
            size: 7.6,
            font: fontBold,
            color: headerColor,
          }
        );
        cy -= headerH + 6;

        for (const wl of wrappedItems) {
          ensureSpace(lineStep + 4);
          page.drawText(wl.text, {
            x: MARGIN_X + padX,
            y: cy - 7,
            size: wl.size,
            font: wl.bold ? fontBold : fontRegular,
            color: wl.color,
          });
          cy -= lineStep;
        }
        cy -= 6;
      }
    };

    // ---- HEADER DE FICHA INDIVIDUAL (con QR embebido) ----
    const cardHeaderH = 82;
    const qrBoxSize = 68;
    const leftAreaW = CONTENT_WIDTH - qrBoxSize - 26;

    page.drawRectangle({
      x: MARGIN_X,
      y: cy - cardHeaderH,
      width: CONTENT_WIDTH,
      height: cardHeaderH,
      color: COLORS.navy,
      borderColor: bundle.hasCriticalAlerts ? COLORS.red : COLORS.navy,
      borderWidth: bundle.hasCriticalAlerts ? 2 : 1,
    });
    page.drawRectangle({
      x: MARGIN_X,
      y: cy - cardHeaderH - 3,
      width: CONTENT_WIDTH,
      height: 3,
      color: bundle.hasCriticalAlerts ? COLORS.red : COLORS.gold,
    });

    // Número + Patrulla
    page.drawText(
      truncateLine(
        `#${idx + 1}/${totalMembers}  •  ${dataset.scope.patrolName}  •  ${dataset.scope.unitName || ''}`,
        fontBold,
        7.5,
        leftAreaW
      ),
      {
        x: MARGIN_X + 10,
        y: cy - 15,
        size: 7.5,
        font: fontBold,
        color: COLORS.gold,
      }
    );

    // Nombre completo
    page.drawText(
      truncateLine(memberFullName.toUpperCase(), fontBold, 13.5, leftAreaW),
      {
        x: MARGIN_X + 10,
        y: cy - 33,
        size: 13.5,
        font: fontBold,
        color: COLORS.white,
      }
    );

    // Subtítulo rol / cupo
    const roleLine = [
      m.contingentRole,
      m.cupoCode ? `Cupo: ${m.cupoCode}` : null,
      m.nationality || null,
      m.secondNationality ? `/ ${m.secondNationality}` : null,
    ]
      .filter(Boolean)
      .join('  •  ');
    page.drawText(truncateLine(roleLine, fontRegular, 8, leftAreaW), {
      x: MARGIN_X + 10,
      y: cy - 48,
      size: 8,
      font: fontRegular,
      color: COLORS.slate200,
    });

    // Badges de estado (Completa/Pendiente, Menor <18, Doble consentimiento 16-17, UE/EKUZ)
    let bx = MARGIN_X + 10;
    const badgeY = cy - 71;
    const drawBadge = (label: string, bg: RGB, fg: RGB) => {
      const safeLabel = sanitizeForPdf(label, fontBold);
      const bw = fontBold.widthOfTextAtSize(safeLabel, 6.8) + 10;
      if (bx + bw > MARGIN_X + leftAreaW + 4) return;
      page.drawRectangle({
        x: bx,
        y: badgeY,
        width: bw,
        height: 14,
        color: bg,
      });
      page.drawText(safeLabel, {
        x: bx + 5,
        y: badgeY + 4.2,
        size: 6.8,
        font: fontBold,
        color: fg,
      });
      bx += bw + 5;
    };

    const isComplete = mr?.completionStatus === 'COMPLETA';
    drawBadge(
      isComplete ? t.statusComplete : t.statusPending,
      isComplete ? COLORS.green : COLORS.amber,
      COLORS.white
    );
    if (bundle.isMinor) {
      drawBadge(
        bundle.ageYears === 16 || bundle.ageYears === 17
          ? `${t.minorTag} • 16-17`
          : t.minorTag,
        COLORS.gold,
        COLORS.navy
      );
    }
    if (
      isEuEeaNationality(m.nationality) ||
      isEuEeaNationality(m.secondNationality)
    ) {
      drawBadge(t.euEkuzTag, COLORS.navyLight, COLORS.navy);
    }

    // QR Code en esquina derecha del header
    const qrX = MARGIN_X + CONTENT_WIDTH - qrBoxSize - 8;
    const qrY = cy - cardHeaderH + 11;
    page.drawRectangle({
      x: qrX - 2,
      y: qrY - 8,
      width: qrBoxSize + 4,
      height: qrBoxSize + 10,
      color: COLORS.white,
    });
    const qrImg = qrImageMap.get(m.id);
    if (qrImg) {
      page.drawImage(qrImg, {
        x: qrX + 2,
        y: qrY + 2,
        width: qrBoxSize - 4,
        height: qrBoxSize - 4,
      });
      page.drawText(truncateLine(t.qrCaption, fontBold, 5.6, qrBoxSize + 2), {
        x: qrX,
        y: qrY - 5.5,
        size: 5.6,
        font: fontBold,
        color: COLORS.navy,
      });
    } else {
      page.drawText(truncateLine(t.qrMissing, fontBold, 6.5, qrBoxSize), {
        x: qrX + 6,
        y: qrY + qrBoxSize / 2 - 4,
        size: 6.5,
        font: fontBold,
        color: COLORS.slate500,
      });
    }

    cy -= cardHeaderH + 10;

    // ---- FRANJA DE IDENTIDAD Y BIOMETRÍA (4 COLUMNAS) ----
    const bioH = 44;
    const bioColW = CONTENT_WIDTH / 4;
    page.drawRectangle({
      x: MARGIN_X,
      y: cy - bioH,
      width: CONTENT_WIDTH,
      height: bioH,
      color: COLORS.slate50,
      borderColor: COLORS.slate200,
      borderWidth: 0.9,
    });

    const bloodFormatted = formatBloodTypeShort(mr?.bloodType, lang) || '—';
    const passportStr = m.passportNumber
      ? `${m.passportNumber}${m.passportCountry ? ` (${m.passportCountry})` : ''}`
      : '—';
    const dobStr = `${formatDateShort(m.birthDate)}${bundle.ageYears !== null ? ` (${bundle.ageYears}a)` : ''}`;
    const heightWeightStr =
      mr?.heightCm || mr?.weightKg
        ? `${mr?.heightCm ? `${mr.heightCm} cm` : '—'} / ${mr?.weightKg ? `${mr.weightKg} kg` : '—'}`
        : '—';

    const bioCols: Array<{
      label: string;
      main: string;
      sub: string;
      mainColor?: RGB;
      subColor?: RGB;
    }> = [
      {
        label: t.passportRut,
        main: passportStr,
        sub: `RUT: ${m.rut || '—'}`,
      },
      {
        label: t.dobAge,
        main: dobStr,
        sub:
          bundle.ageYears === 16 || bundle.ageYears === 17
            ? t.dualConsentNote
            : `${t.englishLevel}: ${m.englishFluency || '—'}`,
        subColor:
          bundle.ageYears === 16 || bundle.ageYears === 17
            ? COLORS.amber
            : COLORS.slate500,
      },
      {
        label: t.bloodType,
        main: bloodFormatted,
        sub:
          bloodFormatted !== '—' && !mr?.bloodTypeVerifiedLab
            ? t.bloodUnverified
            : mr?.bloodTypeVerifiedLab
              ? 'Lab OK'
              : t.notReported,
        mainColor: bloodFormatted !== '—' ? COLORS.redDark : COLORS.slate500,
        subColor:
          bloodFormatted !== '—' && !mr?.bloodTypeVerifiedLab
            ? COLORS.amber
            : COLORS.slate500,
      },
      {
        label: t.heightWeight,
        main: heightWeightStr,
        sub:
          mr?.weightKg === null || mr?.weightKg === undefined
            ? t.weightMissing
            : `${t.englishLevel}: ${m.englishFluency || '—'}`,
        subColor:
          mr?.weightKg === null || mr?.weightKg === undefined
            ? COLORS.amber
            : COLORS.slate500,
      },
    ];

    bioCols.forEach((bc, bi) => {
      const bx0 = MARGIN_X + bi * bioColW;
      if (bi > 0) {
        page.drawLine({
          start: { x: bx0, y: cy - 4 },
          end: { x: bx0, y: cy - bioH + 4 },
          thickness: 0.6,
          color: COLORS.slate200,
        });
      }
      page.drawText(truncateLine(bc.label.toUpperCase(), fontBold, 6.2, bioColW - 10), {
        x: bx0 + 6,
        y: cy - 11,
        size: 6.2,
        font: fontBold,
        color: COLORS.slate500,
      });
      page.drawText(truncateLine(bc.main, fontBold, 9.2, bioColW - 10), {
        x: bx0 + 6,
        y: cy - 24,
        size: 9.2,
        font: fontBold,
        color: bc.mainColor ?? COLORS.slate900,
      });
      page.drawText(truncateLine(bc.sub, fontRegular, 6.2, bioColW - 10), {
        x: bx0 + 6,
        y: cy - 36,
        size: 6.2,
        font: fontRegular,
        color: bc.subColor ?? COLORS.slate500,
      });
    });

    cy -= bioH + 7;

    // ---- BANNER DE FICHA PENDIENTE (si no tiene MedicalRecord) ----
    if (!mr) {
      drawSectionBox({
        title: t.statusPending,
        lines: [{ text: t.pendingRecordBanner, bold: true, color: COLORS.amber }],
        headerBg: COLORS.amberBg,
        headerColor: COLORS.amber,
        bodyBg: COLORS.amberBg,
        borderColor: COLORS.amberBorder,
      });
    } else {
      // ---- BANNER DE ALERTAS CLÍNICAS CRÍTICAS ----
      const criticalTags = collectCriticalAlertTags(bundle, lang);
      if (criticalTags.length > 0) {
        const critLines: Array<{
          text: string;
          bold?: boolean;
          color?: RGB;
          size?: number;
        }> = [
          {
            text: criticalTags.join('   |   '),
            bold: true,
            color: COLORS.redDark,
            size: 8.5,
          },
        ];
        if (mr.hasReligiousHealthBeliefs && mr.religiousHealthBeliefsNote) {
          const relField = pickClinicalField(
            lang,
            mr.religiousHealthBeliefsNote,
            null,
            null
          );
          if (relField.primary) {
            critLines.push({
              text: `${lang === 'pl' ? 'Restrykcja religijna' : lang === 'en' ? 'Religious restriction' : 'Restricción religiosa'}: ${relField.primary}`,
              bold: true,
              color: COLORS.redDark,
            });
          }
        }
        drawSectionBox({
          title: t.criticalAlertsBanner,
          lines: critLines,
          headerBg: COLORS.red,
          headerColor: COLORS.white,
          bodyBg: COLORS.redBg,
          borderColor: COLORS.red,
        });
      }

      // ---- 1. ALERGIAS A MEDICAMENTOS (DEDICADO SOR) ----
      if (mr.hasDrugAllergies) {
        const drugField = pickClinicalField(
          lang,
          mr.drugAllergiesES,
          mr.drugAllergiesEN,
          mr.drugAllergiesPL
        );
        const lines: Array<{ text: string; bold?: boolean; color?: RGB }> = [
          {
            text: drugField.primary || t.notReported,
            bold: true,
            color: COLORS.redDark,
          },
        ];
        if (drugField.esRef) {
          lines.push({
            text: `ES (Original): ${drugField.esRef}`,
            color: COLORS.slate700,
          });
        }
        drawSectionBox({
          title: t.drugAllergiesTitle,
          lines,
          headerBg: COLORS.redBg,
          headerColor: COLORS.redDark,
          bodyBg: COLORS.redBg,
          borderColor: COLORS.redBorder,
        });
      } else if (mr.noKnownDrugAllergies) {
        drawSectionBox({
          title: t.drugAllergiesTitle,
          lines: [{ text: t.nkdaConfirmed, bold: true, color: COLORS.green }],
          headerBg: COLORS.greenBg,
          headerColor: COLORS.green,
          bodyBg: COLORS.greenBg,
          borderColor: COLORS.greenBorder,
        });
      } else {
        drawSectionBox({
          title: t.drugAllergiesTitle,
          lines: [{ text: t.drugAllergiesUndeclared, color: COLORS.amber }],
          headerBg: COLORS.amberBg,
          headerColor: COLORS.amber,
          bodyBg: COLORS.white,
          borderColor: COLORS.amberBorder,
        });
      }

      // ---- 2. ALERGIAS ALIMENTARIAS Y AMBIENTALES ----
      const parsedFoodAllergies = parseFoodAllergiesJson(mr.foodAllergiesJson);
      const allergyLines: Array<{ text: string; bold?: boolean; color?: RGB }> =
        [];
      const foodEntries = Object.entries(parsedFoodAllergies);
      if (foodEntries.length > 0) {
        const formatted = foodEntries
          .map(([key, sev]) => {
            const sevInfo = ALLERGY_SEVERITY_LABELS[sev];
            const sevLabel = sevInfo ? sevInfo[lang] : sev;
            return `${getAllergenLabel(key, lang)} (${sevLabel})`;
          })
          .join(' • ');
        allergyLines.push({
          text: formatted,
          bold: mr.hasSevereAllergies,
          color: mr.hasSevereAllergies ? COLORS.redDark : COLORS.slate900,
        });
      }
      const allergiesText = pickClinicalField(
        lang,
        mr.allergiesES,
        mr.allergiesEN,
        mr.allergiesPL
      );
      if (allergiesText.primary) {
        allergyLines.push({ text: allergiesText.primary });
        if (allergiesText.esRef) {
          allergyLines.push({
            text: `ES: ${allergiesText.esRef}`,
            color: COLORS.slate500,
          });
        }
      }
      if (mr.allergySeverityDetails?.trim()) {
        allergyLines.push({
          text: `${lang === 'pl' ? 'Szczegóły reakcji' : lang === 'en' ? 'Reaction details' : 'Detalle reacción'}: ${mr.allergySeverityDetails.trim()}`,
          color: COLORS.slate700,
        });
      }
      if (allergyLines.length === 0) {
        allergyLines.push({
          text:
            lang === 'pl'
              ? 'Brak zgłoszonych alergii pokarmowych / środowiskowych'
              : lang === 'en'
                ? 'No food or environmental allergies reported'
                : 'Sin alergias alimentarias ni ambientales registradas',
          color: COLORS.slate500,
        });
      }
      drawSectionBox({
        title: t.allergiesTitle,
        lines: allergyLines,
        headerBg: mr.hasSevereAllergies ? COLORS.redBg : COLORS.slate100,
        headerColor: mr.hasSevereAllergies ? COLORS.redDark : COLORS.navy,
        borderColor: mr.hasSevereAllergies ? COLORS.redBorder : COLORS.slate200,
      });

      // ---- 3. CONDICIONES CRÓNICAS Y PLAN DE ACCIÓN ----
      const chronicField = pickClinicalField(
        lang,
        mr.chronicConditionsES,
        mr.chronicConditionsEN,
        mr.chronicConditionsPL
      );
      const planField = pickClinicalField(
        lang,
        mr.emergencyActionPlanES,
        mr.emergencyActionPlanEN,
        mr.emergencyActionPlanPL
      );
      if (mr.hasChronicConditions || chronicField.primary || planField.primary) {
        const condLines: Array<{ text: string; bold?: boolean; color?: RGB }> =
          [];
        if (chronicField.primary) {
          condLines.push({ text: chronicField.primary, bold: true });
          if (chronicField.esRef) {
            condLines.push({
              text: `ES: ${chronicField.esRef}`,
              color: COLORS.slate500,
            });
          }
        }
        if (planField.primary) {
          condLines.push({
            text: `${t.actionPlanTitle}: ${planField.primary}`,
            bold: true,
            color: COLORS.redDark,
          });
          if (planField.esRef) {
            condLines.push({
              text: `ES: ${planField.esRef}`,
              color: COLORS.slate700,
            });
          }
        }
        drawSectionBox({
          title: t.chronicTitle,
          lines: condLines,
          headerBg: planField.primary ? COLORS.amberBg : COLORS.slate100,
          headerColor: planField.primary ? COLORS.amber : COLORS.navy,
          borderColor: planField.primary ? COLORS.amberBorder : COLORS.slate200,
        });
      }

      // ---- 4. MEDICAMENTOS DE USO HABITUAL Y LOGÍSTICA ----
      const medField = pickClinicalField(
        lang,
        mr.currentMedicationsES,
        mr.currentMedicationsEN,
        mr.currentMedicationsPL
      );
      const medLogistics: string[] = [];
      if (mr.requiresColdChainMedication) {
        medLogistics.push(
          lang === 'pl'
            ? 'Wymaga chłodzenia 2-8°C (łańcuch chłodniczy)'
            : lang === 'en'
              ? 'Requires refrigeration 2-8°C (cold chain)'
              : 'Requiere cadena de frío 2-8°C'
        );
      }
      if (mr.requiresPermanentPower) {
        medLogistics.push(
          lang === 'pl'
            ? 'Wymaga stałego zasilania elektrycznego'
            : lang === 'en'
              ? 'Requires permanent electrical power'
              : 'Requiere suministro eléctrico permanente'
        );
      }
      if (mr.requiresBatteryCharging) {
        medLogistics.push(
          lang === 'pl'
            ? 'Wymaga ładowania baterii sprzętu medycznego'
            : lang === 'en'
              ? 'Requires medical equipment battery charging'
              : 'Requiere carga de baterías de equipo médico'
        );
      }
      if (mr.takesRegularMedication || medField.primary || medLogistics.length > 0) {
        const medLines: Array<{ text: string; bold?: boolean; color?: RGB }> =
          [];
        if (medField.primary) {
          medLines.push({ text: medField.primary, bold: true });
          if (medField.esRef) {
            medLines.push({
              text: `ES: ${medField.esRef}`,
              color: COLORS.slate500,
            });
          }
        }
        if (medLogistics.length > 0) {
          medLines.push({
            text: medLogistics.join(' • '),
            bold: true,
            color: COLORS.amber,
          });
        }
        drawSectionBox({
          title: t.medicationsTitle,
          lines: medLines,
        });
      }

      // ---- 5. VACUNACIÓN Y RIESGOS SANITARIOS POLONIA ----
      const tetanusEval = evaluateTetanusBoosterStatus(
        mr.tetanusVaccinated,
        mr.tetanusLastDoseYear
      );
      const yn = (val: boolean | null | undefined) =>
        val === true
          ? lang === 'pl'
            ? 'TAK'
            : lang === 'en'
              ? 'YES'
              : 'SÍ'
          : val === false
            ? lang === 'pl'
              ? 'NIE'
              : 'NO'
            : '—';
      const tetanusWarn =
        tetanusEval.status === 'OVERDUE'
          ? lang === 'pl'
            ? ' [WYMAGA DAWKI PRZYPOMINAJĄCEJ >=10 lat!]'
            : lang === 'en'
              ? ' [BOOSTER OVERDUE >=10 yrs!]'
              : ' [REFUERZO VENCIDO >=10 años]'
          : tetanusEval.status === 'DUE_DIRTY_WOUND'
            ? lang === 'pl'
              ? ' [Dawka przypominająca przy brudnych ranach >=5 lat]'
              : lang === 'en'
                ? ' [Booster needed for dirty wounds >=5 yrs]'
                : ' [Refuerzo en heridas sucias >=5 años]'
            : tetanusEval.status === 'UNVACCINATED'
              ? lang === 'pl'
                ? ' [NIEZASZCZEPIONY!]'
                : lang === 'en'
                  ? ' [UNVACCINATED!]'
                  : ' [NO VACUNADO]'
              : '';

      const vacSummary = [
        `${lang === 'pl' ? 'Tężec' : lang === 'en' ? 'Tetanus' : 'Tétanos'}: ${yn(mr.tetanusVaccinated)}${mr.tetanusLastDoseYear ? ` (${mr.tetanusLastDoseYear})` : ''}${tetanusWarn}`,
        `${lang === 'pl' ? 'Błonica' : lang === 'en' ? 'Diphtheria' : 'Difteria'}: ${yn(mr.diphtheriaVaccinated)}${mr.diphtheriaLastDoseYear ? ` (${mr.diphtheriaLastDoseYear})` : ''}`,
        `${lang === 'pl' ? 'KZM (kleszcze)' : lang === 'en' ? 'TBE (ticks)' : 'KZM (garrapatas)'}: ${yn(mr.tickBorneEncephalitisVaccinated)}`,
        `MMR: ${yn(mr.mmrVaccinated)}`,
      ].join('  |  ');

      const vacLines: Array<{ text: string; bold?: boolean; color?: RGB }> = [
        {
          text: vacSummary,
          bold:
            tetanusEval.status === 'OVERDUE' ||
            tetanusEval.status === 'UNVACCINATED',
          color:
            tetanusEval.status === 'OVERDUE' ||
            tetanusEval.status === 'UNVACCINATED'
              ? COLORS.redDark
              : COLORS.slate900,
        },
      ];
      const vacNotes = pickClinicalField(
        lang,
        mr.vaccinationRecordsES,
        mr.vaccinationRecordsEN,
        mr.vaccinationRecordsPL
      );
      if (vacNotes.primary) {
        vacLines.push({ text: vacNotes.primary, color: COLORS.slate700 });
      }
      drawSectionBox({
        title: t.vaccinationTitle,
        lines: vacLines,
      });

      // ---- 6. DIETA, CIRUGÍAS, DISPOSITIVOS Y LIMITACIONES ----
      const extraClinical: Array<{ text: string; bold?: boolean; color?: RGB }> =
        [];
      const dietField = pickClinicalField(
        lang,
        mr.dietaryRestrictionsES,
        mr.dietaryRestrictionsEN,
        mr.dietaryRestrictionsPL
      );
      if (dietField.primary) {
        extraClinical.push({
          text: `${lang === 'pl' ? 'Dieta' : lang === 'en' ? 'Diet' : 'Dieta'}: ${dietField.primary}`,
        });
      }
      const surgField = pickClinicalField(
        lang,
        mr.pastSurgeriesInjuriesES,
        mr.pastSurgeriesInjuriesEN,
        mr.pastSurgeriesInjuriesPL
      );
      if (surgField.primary) {
        extraClinical.push({
          text: `${lang === 'pl' ? 'Operacje/Urazy' : lang === 'en' ? 'Surgeries/Injuries' : 'Cirugías/Lesiones'}: ${surgField.primary}`,
        });
      }
      const devField = pickClinicalField(
        lang,
        mr.devicesImplantsES,
        mr.devicesImplantsEN,
        mr.devicesImplantsPL
      );
      if (devField.primary) {
        extraClinical.push({
          text: `${lang === 'pl' ? 'Sprzęt/Implanty' : lang === 'en' ? 'Devices/Implants' : 'Dispositivos/Implantes'}: ${devField.primary}`,
        });
      }
      const limField = pickClinicalField(
        lang,
        mr.physicalLimitationsES,
        mr.physicalLimitationsEN,
        mr.physicalLimitationsPL
      );
      if (limField.primary) {
        extraClinical.push({
          text: `${lang === 'pl' ? 'Ograniczenia' : lang === 'en' ? 'Limitations' : 'Limitaciones'}: ${limField.primary}`,
        });
      }
      if (extraClinical.length > 0) {
        drawSectionBox({
          title: t.dietSurgeriesTitle,
          lines: extraClinical,
        });
      }

      // ---- 7. ACCESIBILIDAD, MOVILIDAD, CAMPAMENTO Y SENSIBILIDAD SENSORIAL ----
      const accessFlags: string[] = [];
      if (mr.requiresLargerTent) {
        accessFlags.push(
          lang === 'pl'
            ? 'Wymaga większego namiotu'
            : lang === 'en'
              ? 'Requires larger tent'
              : 'Requiere carpa más grande'
        );
      }
      if (mr.requiresGenderNeutralBathrooms) {
        accessFlags.push(
          lang === 'pl'
            ? 'Łazienki neutralne płciowo'
            : lang === 'en'
              ? 'Gender-neutral bathrooms'
              : 'Baños neutros'
        );
      }
      if (mr.hasMobilityLimitations) {
        accessFlags.push(
          lang === 'pl'
            ? 'Ograniczenie ruchowe'
            : lang === 'en'
              ? 'Mobility limitation'
              : 'Limitación de movilidad'
        );
      }
      if (mr.usesWheelchair) {
        accessFlags.push(
          lang === 'pl'
            ? 'Wózek inwalidzki'
            : lang === 'en'
              ? 'Wheelchair user'
              : 'Silla de ruedas'
        );
      }
      if (mr.usesWalkingAid) {
        accessFlags.push(
          lang === 'pl'
            ? 'Laska / balkonik'
            : lang === 'en'
              ? 'Cane / walker'
              : 'Bastón / andador'
        );
      }
      if (mr.hasBlindness || mr.hasSignificantVisualImpairment) {
        accessFlags.push(
          lang === 'pl'
            ? 'Wada wzroku'
            : lang === 'en'
              ? 'Visual impairment'
              : 'Discapacidad visual'
        );
      }
      if (mr.hasDeafness || mr.hasSignificantHearingImpairment) {
        accessFlags.push(
          lang === 'pl'
            ? 'Ubytek słuchu'
            : lang === 'en'
              ? 'Hearing impairment'
              : 'Discapacidad auditiva'
        );
      }
      if (mr.hasHandArmLimitation) {
        accessFlags.push(
          lang === 'pl'
            ? 'Ograniczenie rąk/ramion'
            : lang === 'en'
              ? 'Hand/arm limitation'
              : 'Limitación manos/brazos'
        );
      }
      if (mr.requiresPersonalCaregiver) {
        accessFlags.push(
          lang === 'pl'
            ? `Osobisty opiekun${mr.personalCaregiverDetails ? `: ${mr.personalCaregiverDetails}` : ''}`
            : lang === 'en'
              ? `Personal caregiver${mr.personalCaregiverDetails ? `: ${mr.personalCaregiverDetails}` : ''}`
              : `Cuidador personal${mr.personalCaregiverDetails ? `: ${mr.personalCaregiverDetails}` : ''}`
        );
      }

      const comfortMap = parseActivityComfortJson(mr.activityComfortJson);
      const uncomfortableItems = WSJ_ACTIVITY_COMFORT_ITEMS.filter(
        (item) => comfortMap[item.key] === false
      ).map((item) => item[lang]);

      if (
        accessFlags.length > 0 ||
        uncomfortableItems.length > 0 ||
        mr.disabilityAdaptationsNote?.trim()
      ) {
        const accLines: Array<{ text: string; bold?: boolean; color?: RGB }> =
          [];
        if (accessFlags.length > 0) {
          accLines.push({
            text: accessFlags.join(' • '),
            bold: true,
            color: COLORS.navy,
          });
        }
        if (mr.disabilityAdaptationsNote?.trim()) {
          accLines.push({
            text: mr.disabilityAdaptationsNote.trim(),
            color: COLORS.slate700,
          });
        }
        if (uncomfortableItems.length > 0) {
          accLines.push({
            text: `${lang === 'pl' ? 'Dyskomfort / Wrażliwość' : lang === 'en' ? 'Activity / Sensory discomfort' : 'Sensibilidad / No cómodo'}: ${uncomfortableItems.join(' • ')}`,
            color: COLORS.slate700,
          });
        }
        drawSectionBox({
          title: t.accessibilityTitle,
          lines: accLines,
        });
      }
    }

    // ---- 8. CONTACTO DE EMERGENCIA + SEGURO DE VIAJE ----
    const emName = mr?.emergencyContactName || m.guardianName || t.notReported;
    const emRel = mr?.emergencyContactRelation || m.guardianRelationship || '';
    const emPhoneRaw = mr?.emergencyContactPhone || m.guardianPhone || '';
    const emPhone = emPhoneRaw
      ? normalizeInternationalPhone(emPhoneRaw).display || emPhoneRaw
      : t.notReported;
    const emLang = mr?.emergencyContactLanguage || '';

    const contactLines: Array<{ text: string; bold?: boolean; color?: RGB }> = [
      {
        text: `${emName}${emRel ? ` (${emRel})` : ''}  •  Tel: ${emPhone}${emLang ? `  •  Idioma: ${emLang}` : ''}`,
        bold: true,
      },
    ];
    if (
      m.guardianName &&
      mr?.emergencyContactName &&
      m.guardianName.trim().toLowerCase() !==
        mr.emergencyContactName.trim().toLowerCase()
    ) {
      const gPhone = m.guardianPhone
        ? normalizeInternationalPhone(m.guardianPhone).display ||
          m.guardianPhone
        : '—';
      contactLines.push({
        text: `${lang === 'pl' ? 'Opiekun prawny' : lang === 'en' ? 'Legal guardian' : 'Apoderado legal'}: ${m.guardianName}${m.guardianRelationship ? ` (${m.guardianRelationship})` : ''}  •  Tel: ${gPhone}`,
        color: COLORS.slate700,
      });
    }

    const ins = bundle.resolvedInsurance;
    const insText = ins.company
      ? `${ins.company}${ins.policyNumber ? `  •  ${lang === 'pl' ? 'Polisa' : lang === 'en' ? 'Policy' : 'Póliza'}: ${ins.policyNumber}` : ''}${ins.emergencyPhone ? `  •  24/7: ${normalizeInternationalPhone(ins.emergencyPhone).display}` : ''}`
      : t.notReported;
    contactLines.push({
      text: `${t.insuranceTitle}: ${insText}`,
      color: COLORS.slate700,
    });

    drawSectionBox({
      title: `${t.emergencyContactTitle} / ${t.insuranceTitle}`,
      lines: contactLines,
      headerBg: COLORS.navyLight,
      headerColor: COLORS.navy,
    });

    // ---- 9. CONSENTIMIENTO ----
    if (mr) {
      const consentText = mr.emergencyTreatmentConsent
        ? `${t.consentSigned}${mr.declaredByName ? ` — ${mr.declaredByName}` : ''}${mr.declaredByRole ? ` (${mr.declaredByRole})` : ''}${mr.declaredAt ? ` • ${formatDateShort(mr.declaredAt)}` : ''}`
        : t.consentPending;
      drawSectionBox({
        title: t.consentTitle,
        lines: [
          {
            text: consentText,
            bold: true,
            color: mr.emergencyTreatmentConsent ? COLORS.green : COLORS.amber,
          },
        ],
        headerBg: mr.emergencyTreatmentConsent
          ? COLORS.greenBg
          : COLORS.amberBg,
        headerColor: mr.emergencyTreatmentConsent
          ? COLORS.green
          : COLORS.amber,
        borderColor: mr.emergencyTreatmentConsent
          ? COLORS.greenBorder
          : COLORS.amberBorder,
      });
    }
  }

  // =========================================================================
  // PIE DE PÁGINA GLOBAL EN TODAS LAS PÁGINAS
  // =========================================================================
  const totalPages = pageFooters.length;
  pageFooters.forEach(({ page, contextLabel }, i) => {
    const pageNumText = t.pageOf(i + 1, totalPages);
    const pageNumW = fontBold.widthOfTextAtSize(pageNumText, 7.2);

    page.drawLine({
      start: { x: MARGIN_X, y: 28 },
      end: { x: A4_WIDTH - MARGIN_X, y: 28 },
      thickness: 0.6,
      color: COLORS.slate200,
    });
    page.drawText(
      truncateLine(
        `${t.footerConfidential}  •  ${contextLabel}`,
        fontRegular,
        6.5,
        CONTENT_WIDTH - pageNumW - 14
      ),
      {
        x: MARGIN_X,
        y: 16,
        size: 6.5,
        font: fontRegular,
        color: COLORS.slate500,
      }
    );
    page.drawText(pageNumText, {
      x: A4_WIDTH - MARGIN_X - pageNumW,
      y: 16,
      size: 7.2,
      font: fontBold,
      color: COLORS.navy,
    });
  });

  return pdfDoc.save();
}
