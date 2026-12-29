export const NATIONALITY_OPTIONS = [
  'Chilena',
  'Ecuatoriana',
  'Venezolana',
  'Colombiana',
  'Argentina',
  'Haitiana',
  'Otro',
] as const;

export const SCOUT_CURRENT_ROLE_OPTIONS = [
  'Guiadora o Dirigente',
  'Manada o Bandada (participante)',
  'Tropa o Compañía (participante)',
  'Avanzada (participante)',
  'Clan (participante)',
  'Otro',
] as const;

export const SCOUT_TRAINING_LEVEL_OPTIONS = [
  'No aplica (menor de edad / beneficiario)',
  'Sin formación',
  'Nivel Inicial',
  'Nivel Medio',
  'Nivel Avanzado (Insignia de Madera)',
  'Formador/a',
  'Otro',
] as const;

export interface RequestedRoleOption {
  value: string;
  label: string;
  description: string;
  contingentRole: 'JOVEN' | 'DIRIGENTE' | 'IST' | 'CMT';
}

export const REQUESTED_ROLE_OPTIONS: readonly RequestedRoleOption[] = [
  {
    value: 'Participante',
    label: 'PAX — Participante',
    description: 'Joven participante según rango de edad del evento',
    contingentRole: 'JOVEN',
  },
  {
    value: 'Responsable de Patrulla',
    label: 'APL — Responsable de Patrulla / Unidad',
    description: 'Adulto responsable a cargo de patrulla o unidad',
    contingentRole: 'DIRIGENTE',
  },
  {
    value: 'IST',
    label: 'IST — Equipo Internacional de Servicio',
    description: 'Adultos voluntarios de apoyo internacional',
    contingentRole: 'IST',
  },
  {
    value: 'CMT',
    label: 'CMT — Equipo Organizador del Contingente',
    description: 'Miembro del equipo organizador del contingente chileno',
    contingentRole: 'CMT',
  },
] as const;

export const PREVIOUS_EVENTS_OPTIONS = [
  'Ninguno internacional',
  'Moot Portugal 2025',
  'Jamboree Mundial Corea del Sur 2023',
  'Jamcam Brasil 2020',
  'Jamboree Mundial Norteamérica 2019',
  'Moot Perú 2018',
  'Jamcam Ecuador 2017',
  'Moot Mundial Islandia 2017',
  'Jamboree Mundial Japón 2015',
  'Moot Brasil 2014',
  'Jamboree Mundial Suecia 2011',
  'Jamboree Mundial Inglaterra 2007',
  'Jamboree Mundial Tailandia 2003',
  'Jamboree Mundial Chile 1998/99',
  'Jamboree Mundial Holanda 1994',
] as const;

export function mapRequestedRoleToContingentRole(
  requestedRole: string
): 'JOVEN' | 'DIRIGENTE' | 'IST' | 'CMT' {
  const match = REQUESTED_ROLE_OPTIONS.find(
    (opt) => opt.value.toLowerCase() === requestedRole.trim().toLowerCase()
  );
  if (match) return match.contingentRole;
  const upper = requestedRole.trim().toUpperCase();
  if (upper === 'APL' || upper === 'DIRIGENTE' || upper === 'RESPONSABLE') {
    return 'DIRIGENTE';
  }
  if (upper === 'IST') return 'IST';
  if (upper === 'CMT') return 'CMT';
  return 'JOVEN';
}

export function getParticipationAuthOptions(
  eventCode?: string | null,
  eventName?: string | null
): readonly [string, string] {
  if ((eventCode || '').toUpperCase() === 'WSJ-2027') {
    return [
      'Sí, autorizo la participación de mi hijo/a en el Jamboree Scout Mundial 2027.',
      'Soy mayor de edad',
    ];
  }
  const label = eventName?.trim() || 'este evento';
  return [
    `Sí, autorizo la participación de mi hijo/a en ${label}.`,
    'Soy mayor de edad',
  ];
}
