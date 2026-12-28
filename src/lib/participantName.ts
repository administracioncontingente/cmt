export interface ParticipantNameFields {
  chosenName?: string | null;
  firstName: string;
  lastName: string;
  secondLastName?: string | null;
}

/**
 * Formats a participant's legal name ("firstName lastName secondLastName").
 */
export function formatParticipantLegalName(p: ParticipantNameFields): string {
  return [p.firstName, p.lastName, p.secondLastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * Formats a participant's display name for UI interfaces:
 * "chosenName / firstName lastName secondLastName" when chosenName is present,
 * or "firstName lastName secondLastName" when chosenName is null/empty.
 */
export function formatParticipantDisplayName(p: ParticipantNameFields): string {
  const legalName = formatParticipantLegalName(p);
  const chosen = p.chosenName?.trim();
  if (chosen) {
    return `${chosen} / ${legalName}`;
  }
  return legalName;
}
