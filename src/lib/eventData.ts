export type EventCustomFieldType =
  | 'text'
  | 'textarea'
  | 'select'
  | 'email'
  | 'date'
  | 'boolean'
  | 'language_matrix';

export type LanguageSkillKey = 'reading' | 'writing' | 'speaking' | 'listening';

export interface LanguageProficiencyMatrix {
  reading?: string;
  writing?: string;
  speaking?: string;
  listening?: string;
}

export interface EventCustomFieldCondition {
  field: string;
  in?: string[];
  notIn?: string[];
}

export interface EventCustomFieldDefinition {
  key: string;
  label: string;
  section: string;
  type: EventCustomFieldType;
  options?: string[];
  allowCustom?: boolean;
  placeholder?: string;
  helpText?: string;
  required?: boolean;
  portalEditable?: boolean;
  showWhen?: EventCustomFieldCondition;
}

export type ParticipantEventDataValue =
  | string
  | boolean
  | LanguageProficiencyMatrix
  | null;

export type ParticipantEventData = Record<string, ParticipantEventDataValue>;

export const VALID_CUSTOM_FIELD_TYPES = new Set<EventCustomFieldType>([
  'text',
  'textarea',
  'select',
  'email',
  'date',
  'boolean',
  'language_matrix',
]);

export const KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*$/;

export const LANGUAGE_SKILL_KEYS: LanguageSkillKey[] = [
  'reading',
  'writing',
  'speaking',
  'listening',
];

export const LANGUAGE_SKILL_LABELS: Record<LanguageSkillKey, string> = {
  reading: 'Comprensión lectora',
  writing: 'Expresión escrita',
  speaking: 'Expresión oral',
  listening: 'Comprensión auditiva',
};

export const MCER_LEVEL_OPTIONS = [
  'No tiene conocimientos',
  'Básico',
  'Conversacional',
  'Competente',
  'Fluido',
  'Nativo',
] as const;

export const RELIGION_OPTIONS = [
  'Católica',
  'Cristiana',
  'Evangélica',
  'Judía',
  'Musulmana',
  'Budista',
  'Testigo de Jehová',
  'Agnóstico',
  'Ninguna',
  'Otro',
] as const;

export const PARTICIPATION_AUTH_OPTIONS = [
  'Sí, autorizo la participación de mi hijo/a en el Jamboree Scout Mundial 2027.',
  'Soy mayor de edad',
] as const;

export const SCHENGEN_VISA_CONDITION: EventCustomFieldCondition = {
  field: 'schengenAuthorization',
  in: [
    'Ya cuento con una visa Schengen vigente',
    'Necesito solicitar una visa Schengen',
  ],
};

export const WSJ_2027_CUSTOM_FIELDS_SCHEMA: EventCustomFieldDefinition[] = [
  // 1. Apoderado (Datos del Evento)
  {
    key: 'guardianNationality',
    label: 'Nacionalidad del apoderado',
    section: 'Apoderado (Datos del Evento)',
    type: 'text',
    placeholder: 'Ej: Chilena',
    portalEditable: true,
  },
  {
    key: 'guardianLanguage',
    label: 'Idioma de contacto de preferencia',
    section: 'Apoderado (Datos del Evento)',
    type: 'select',
    options: ['Español', 'Inglés', 'Otro'],
    allowCustom: true,
    portalEditable: true,
  },
  {
    key: 'guardianAddress',
    label: 'Dirección del apoderado',
    section: 'Apoderado (Datos del Evento)',
    type: 'text',
    placeholder: 'Calle, número, depto.',
    portalEditable: true,
  },
  {
    key: 'guardianCommune',
    label: 'Comuna del apoderado/a',
    section: 'Apoderado (Datos del Evento)',
    type: 'text',
    placeholder: 'Ej: Providencia - Santiago - Metropolitana',
    portalEditable: true,
  },

  // 2. Idiomas (Nivel MCER)
  {
    key: 'englishProficiency',
    label: 'Inglés',
    section: 'Idiomas (Nivel MCER)',
    type: 'language_matrix',
    options: [...MCER_LEVEL_OPTIONS],
    helpText: 'La comprensión lectora se sincroniza con el nivel de inglés de la ficha médica.',
    portalEditable: true,
  },
  {
    key: 'frenchProficiency',
    label: 'Francés',
    section: 'Idiomas (Nivel MCER)',
    type: 'language_matrix',
    options: [...MCER_LEVEL_OPTIONS],
    portalEditable: true,
  },
  {
    key: 'arabicProficiency',
    label: 'Árabe',
    section: 'Idiomas (Nivel MCER)',
    type: 'language_matrix',
    options: [...MCER_LEVEL_OPTIONS],
    portalEditable: true,
  },
  {
    key: 'spanishProficiency',
    label: 'Español',
    section: 'Idiomas (Nivel MCER)',
    type: 'language_matrix',
    options: [...MCER_LEVEL_OPTIONS],
    portalEditable: true,
  },

  // 3. Autorización Schengen y Visa
  {
    key: 'schengenAuthorization',
    label: '¿Qué autorización necesita para ingresar al Espacio Schengen?',
    section: 'Autorización Schengen y Visa',
    type: 'select',
    options: [
      'Necesito obtener una autorización ETIAS',
      'No necesito visa ni ETIAS',
      'Ya cuento con una visa Schengen vigente',
      'Necesito solicitar una visa Schengen',
    ],
    allowCustom: true,
    portalEditable: true,
  },
  {
    key: 'visaEmail',
    label: 'Correo electrónico del participante para visa',
    section: 'Autorización Schengen y Visa',
    type: 'email',
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'visaBirthPlace',
    label: 'Lugar de nacimiento (visa)',
    section: 'Autorización Schengen y Visa',
    type: 'text',
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'nationalityAtBirth',
    label: 'Nacionalidad al nacer',
    section: 'Autorización Schengen y Visa',
    type: 'text',
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'otherNationalities',
    label: 'Otras nacionalidades',
    section: 'Autorización Schengen y Visa',
    type: 'text',
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'travelDocumentGender',
    label: 'Género según el documento de viaje',
    section: 'Autorización Schengen y Visa',
    type: 'select',
    options: ['Masculino', 'Femenino', 'X'],
    allowCustom: true,
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'civilStatus',
    label: 'Estado civil',
    section: 'Autorización Schengen y Visa',
    type: 'select',
    options: [
      'Soltero(a)',
      'Casado(a)',
      'Unión civil registrada',
      'Separado(a)',
      'Divorciado(a)',
      'Viudo(a)',
      'Otro',
    ],
    allowCustom: true,
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'isCurrentStudent',
    label: '¿Es actualmente estudiante?',
    section: 'Autorización Schengen y Visa',
    type: 'select',
    options: ['Sí', 'No'],
    allowCustom: true,
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'employerOrSchoolInfo',
    label: 'Empleador o establecimiento educacional (nombre, dirección y teléfono)',
    section: 'Autorización Schengen y Visa',
    type: 'textarea',
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'euFamilyMemberDetails',
    label: 'Datos personales del familiar ciudadano UE / EEE / Suiza',
    section: 'Autorización Schengen y Visa',
    type: 'textarea',
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'euFamilyRelationship',
    label: 'Relación de parentesco con ciudadano UE / EEE / Suiza',
    section: 'Autorización Schengen y Visa',
    type: 'select',
    options: [
      'No tengo un pariente de la UE, EEE o Suiza, si corresponde',
      'Cónyuge',
      'Hijo(a)',
      'Nieto(a)',
      'Ascendiente dependiente',
      'Pareja registrada',
      'Otro',
    ],
    allowCustom: true,
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'residesOutsideNationality',
    label: '¿Reside en un país distinto al de su nacionalidad actual?',
    section: 'Autorización Schengen y Visa',
    type: 'select',
    options: ['No', 'Sí'],
    allowCustom: true,
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'residencePermitDetails',
    label: 'Número y fecha de vencimiento del permiso de residencia',
    section: 'Autorización Schengen y Visa',
    type: 'text',
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'schengenFirstEntryCountry',
    label: 'Estado miembro del Espacio Schengen de ingreso inicial',
    section: 'Autorización Schengen y Visa',
    type: 'text',
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'previousSchengenFingerprints',
    label: '¿Se le han tomado anteriormente huellas dactilares para visa Schengen?',
    section: 'Autorización Schengen y Visa',
    type: 'select',
    options: ['No', 'Sí'],
    allowCustom: true,
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'previousVisaStickerDetails',
    label: 'Fecha y número de etiqueta (sticker) de visa anterior',
    section: 'Autorización Schengen y Visa',
    type: 'text',
    showWhen: SCHENGEN_VISA_CONDITION,
    portalEditable: false,
  },
  {
    key: 'registrationNumber',
    label: 'Registration Number',
    section: 'Registro del Evento',
    type: 'text',
    placeholder: 'Ej: 12345',
    helpText: 'Número de registro asignado en la plataforma oficial de WSJ Polonia 2027.',
    portalEditable: false,
  },
];

export function isLanguageMatrixValue(
  value: unknown
): value is LanguageProficiencyMatrix {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

export function isEventDataValueEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (typeof value === 'boolean') return false;
  if (isLanguageMatrixValue(value)) {
    return LANGUAGE_SKILL_KEYS.every((k) => {
      const v = value[k];
      return typeof v !== 'string' || v.trim().length === 0;
    });
  }
  return false;
}

function sanitizeCondition(raw: unknown): EventCustomFieldCondition | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const field = typeof obj.field === 'string' ? obj.field.trim() : '';
  if (!field || !KEY_PATTERN.test(field)) return undefined;
  const inValues = Array.isArray(obj.in)
    ? obj.in.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())
    : undefined;
  const notInValues = Array.isArray(obj.notIn)
    ? obj.notIn.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())
    : undefined;
  if ((!inValues || inValues.length === 0) && (!notInValues || notInValues.length === 0)) {
    return undefined;
  }
  const condition: EventCustomFieldCondition = { field };
  if (inValues && inValues.length > 0) condition.in = inValues;
  if (notInValues && notInValues.length > 0) condition.notIn = notInValues;
  return condition;
}

export function sanitizeCustomFieldsSchema(
  raw: unknown
): EventCustomFieldDefinition[] {
  if (!Array.isArray(raw)) return [];
  const seenKeys = new Set<string>();
  const result: EventCustomFieldDefinition[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const key = typeof obj.key === 'string' ? obj.key.trim() : '';
    if (!key || !KEY_PATTERN.test(key) || seenKeys.has(key)) continue;

    const label = typeof obj.label === 'string' ? obj.label.trim() : '';
    if (!label) continue;

    const rawType = typeof obj.type === 'string' ? obj.type.trim() : 'text';
    if (!VALID_CUSTOM_FIELD_TYPES.has(rawType as EventCustomFieldType)) continue;
    const type = rawType as EventCustomFieldType;

    const section =
      typeof obj.section === 'string' && obj.section.trim()
        ? obj.section.trim()
        : 'Otros datos del evento';

    const def: EventCustomFieldDefinition = {
      key,
      label,
      section,
      type,
    };

    if (Array.isArray(obj.options)) {
      const opts = Array.from(
        new Set(
          obj.options
            .filter((o): o is string => typeof o === 'string')
            .map((o) => o.trim())
            .filter(Boolean)
        )
      );
      if (opts.length > 0) def.options = opts;
    } else if (type === 'language_matrix') {
      def.options = [...MCER_LEVEL_OPTIONS];
    }

    if (typeof obj.allowCustom === 'boolean') def.allowCustom = obj.allowCustom;
    if (typeof obj.placeholder === 'string' && obj.placeholder.trim()) {
      def.placeholder = obj.placeholder.trim();
    }
    if (typeof obj.helpText === 'string' && obj.helpText.trim()) {
      def.helpText = obj.helpText.trim();
    }
    if (typeof obj.required === 'boolean') def.required = obj.required;
    if (typeof obj.portalEditable === 'boolean') {
      def.portalEditable = obj.portalEditable;
    }

    const showWhen = sanitizeCondition(obj.showWhen);
    if (showWhen) def.showWhen = showWhen;

    seenKeys.add(key);
    result.push(def);
  }

  return result;
}

export function parseCustomFieldsSchema(raw: unknown): EventCustomFieldDefinition[] {
  if (!raw) return [];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return sanitizeCustomFieldsSchema(parsed);
    } catch {
      return [];
    }
  }
  return sanitizeCustomFieldsSchema(raw);
}

function sanitizeEventDataValue(
  raw: unknown,
  fieldType?: EventCustomFieldType
): ParticipantEventDataValue {
  if (raw === null || raw === undefined) return null;

  if (fieldType === 'boolean' || typeof raw === 'boolean') {
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'string') {
      const lowered = raw.trim().toLowerCase();
      if (lowered === 'true' || lowered === 'sí' || lowered === 'si' || lowered === 'yes') {
        return true;
      }
      if (lowered === 'false' || lowered === 'no') {
        return false;
      }
    }
    return null;
  }

  if (fieldType === 'language_matrix' || isLanguageMatrixValue(raw)) {
    if (!isLanguageMatrixValue(raw)) return null;
    const matrix: LanguageProficiencyMatrix = {};
    for (const skill of LANGUAGE_SKILL_KEYS) {
      const skillVal = raw[skill];
      if (typeof skillVal === 'string' && skillVal.trim()) {
        matrix[skill] = skillVal.trim();
      }
    }
    return Object.keys(matrix).length > 0 ? matrix : null;
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed ? trimmed : null;
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(raw);
  }

  return null;
}

export function parseParticipantEventData(raw: unknown): ParticipantEventData {
  if (!raw) return {};
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw) as unknown;
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};

  const out: ParticipantEventData = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = k.trim();
    if (!key) continue;
    const sanitized = sanitizeEventDataValue(v);
    if (!isEventDataValueEmpty(sanitized)) {
      out[key] = sanitized;
    }
  }
  return out;
}

export function sanitizeParticipantEventData(
  raw: unknown,
  schema?: EventCustomFieldDefinition[] | null
): ParticipantEventData | null {
  if (raw === null || raw === undefined) return null;
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return null;
    try {
      obj = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;

  const schemaByKey = new Map<string, EventCustomFieldDefinition>();
  for (const def of schema || []) {
    schemaByKey.set(def.key, def);
  }

  const out: ParticipantEventData = {};
  for (const [rawKey, rawVal] of Object.entries(obj as Record<string, unknown>)) {
    const key = rawKey.trim();
    if (!key) continue;
    const def = schemaByKey.get(key);
    const sanitized = sanitizeEventDataValue(rawVal, def?.type);
    if (!isEventDataValueEmpty(sanitized)) {
      out[key] = sanitized;
    }
  }

  return Object.keys(out).length > 0 ? out : null;
}

export function mergePortalEventData(
  existingRaw: unknown,
  incomingRaw: unknown,
  schema: EventCustomFieldDefinition[]
): ParticipantEventData | null {
  const existing = parseParticipantEventData(existingRaw);
  const incomingObj =
    incomingRaw && typeof incomingRaw === 'object' && !Array.isArray(incomingRaw)
      ? (incomingRaw as Record<string, unknown>)
      : null;

  if (!incomingObj) {
    return Object.keys(existing).length > 0 ? existing : null;
  }

  const result: ParticipantEventData = { ...existing };

  for (const def of schema) {
    if (def.portalEditable === false) continue;
    if (!(def.key in incomingObj)) continue;
    const sanitized = sanitizeEventDataValue(incomingObj[def.key], def.type);
    if (isEventDataValueEmpty(sanitized)) {
      delete result[def.key];
    } else {
      result[def.key] = sanitized;
    }
  }

  return Object.keys(result).length > 0 ? result : null;
}

export function evaluateFieldCondition(
  condition: EventCustomFieldCondition | undefined,
  data: ParticipantEventData
): boolean {
  if (!condition) return true;
  const rawVal = data[condition.field];
  const valStr =
    typeof rawVal === 'string'
      ? rawVal.trim()
      : typeof rawVal === 'boolean'
        ? String(rawVal)
        : '';

  if (condition.in && condition.in.length > 0) {
    if (!condition.in.includes(valStr)) return false;
  }
  if (condition.notIn && condition.notIn.length > 0) {
    if (condition.notIn.includes(valStr)) return false;
  }
  return true;
}

export function extractEnglishReadingFromEventData(
  eventData: ParticipantEventData | null | undefined
): string | null {
  if (!eventData) return null;
  const english = eventData.englishProficiency;
  if (!isLanguageMatrixValue(english)) return null;
  const reading = english.reading?.trim();
  return reading ? reading : null;
}

export function formatEventDataValue(
  value: unknown,
  field?: EventCustomFieldDefinition
): string {
  if (isEventDataValueEmpty(value)) return '';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (isLanguageMatrixValue(value)) {
    const parts = LANGUAGE_SKILL_KEYS.map((skill) => {
      const level = value[skill]?.trim();
      return level ? `${LANGUAGE_SKILL_LABELS[skill]}: ${level}` : null;
    }).filter(Boolean);
    return parts.join(' | ');
  }
  if (typeof value === 'string') {
    if (field?.type === 'date' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      return value.slice(0, 10);
    }
    return value.trim();
  }
  return String(value);
}

export function groupSchemaBySection(
  schema: EventCustomFieldDefinition[]
): Array<{ section: string; fields: EventCustomFieldDefinition[] }> {
  const groups: Array<{ section: string; fields: EventCustomFieldDefinition[] }> = [];
  const indexBySection = new Map<string, number>();

  for (const field of schema) {
    const sectionName = field.section?.trim() || 'Otros datos del evento';
    const existingIdx = indexBySection.get(sectionName);
    if (existingIdx === undefined) {
      indexBySection.set(sectionName, groups.length);
      groups.push({ section: sectionName, fields: [field] });
    } else {
      groups[existingIdx].fields.push(field);
    }
  }

  return groups;
}
