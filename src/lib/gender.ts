export const STANDARD_GENDER_OPTIONS = [
  'Femenino',
  'Masculino',
  'No Binario',
  'Prefiero no especificar',
  'Otro',
] as const;

export function isStandardGenderOption(value: string): boolean {
  return (STANDARD_GENDER_OPTIONS as readonly string[]).includes(value);
}
