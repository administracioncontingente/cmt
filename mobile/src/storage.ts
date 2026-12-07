import * as SecureStore from 'expo-secure-store';

const KEYS = {
  DEVICE_UID: 'agsch_device_uid',
  DEVICE_TOKEN: 'agsch_device_token',
  PARTICIPANT_META: 'agsch_participant_meta',
  SHARING_ENABLED: 'agsch_location_sharing_enabled',
  LAST_SENT_LOCATION: 'agsch_last_sent_location',
  CONSENT_ACK: 'agsch_consent_acknowledged',
} as const;

export interface StoredParticipantMeta {
  id: string;
  firstName: string;
  lastName: string;
  rut: string;
  cupoCode?: string | null;
  contingentRole?: string;
  eventName?: string;
}

export interface StoredLocationSnapshot {
  lat: number;
  lon: number;
  timestamp: string;
  source?: string;
}

function generateDeviceUid(): string {
  const randA = Math.random().toString(36).slice(2, 10);
  const randB = Math.random().toString(36).slice(2, 10);
  return `mob_${Date.now().toString(36)}_${randA}${randB}`;
}

export async function getOrCreateDeviceUid(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEYS.DEVICE_UID);
  if (existing && existing.length >= 8) {
    return existing;
  }
  const created = generateDeviceUid();
  await SecureStore.setItemAsync(KEYS.DEVICE_UID, created);
  return created;
}

export async function getDeviceToken(): Promise<string | null> {
  return SecureStore.getItemAsync(KEYS.DEVICE_TOKEN);
}

export async function setDeviceToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(KEYS.DEVICE_TOKEN, token);
}

export async function getParticipantMeta(): Promise<StoredParticipantMeta | null> {
  const raw = await SecureStore.getItemAsync(KEYS.PARTICIPANT_META);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredParticipantMeta;
  } catch {
    return null;
  }
}

export async function setParticipantMeta(
  meta: StoredParticipantMeta
): Promise<void> {
  await SecureStore.setItemAsync(KEYS.PARTICIPANT_META, JSON.stringify(meta));
}

export async function getLocationSharingEnabled(): Promise<boolean> {
  const raw = await SecureStore.getItemAsync(KEYS.SHARING_ENABLED);
  if (raw === null) return true;
  return raw === 'true';
}

export async function setLocationSharingEnabled(enabled: boolean): Promise<void> {
  await SecureStore.setItemAsync(
    KEYS.SHARING_ENABLED,
    enabled ? 'true' : 'false'
  );
}

export async function getLastSentLocation(): Promise<StoredLocationSnapshot | null> {
  const raw = await SecureStore.getItemAsync(KEYS.LAST_SENT_LOCATION);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredLocationSnapshot;
  } catch {
    return null;
  }
}

export async function setLastSentLocation(
  snapshot: StoredLocationSnapshot
): Promise<void> {
  await SecureStore.setItemAsync(
    KEYS.LAST_SENT_LOCATION,
    JSON.stringify(snapshot)
  );
}

export async function getConsentAcknowledged(): Promise<boolean> {
  const raw = await SecureStore.getItemAsync(KEYS.CONSENT_ACK);
  return raw === 'true';
}

export async function setConsentAcknowledged(val: boolean): Promise<void> {
  await SecureStore.setItemAsync(KEYS.CONSENT_ACK, val ? 'true' : 'false');
}

export async function clearAuthStorage(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEYS.DEVICE_TOKEN),
    SecureStore.deleteItemAsync(KEYS.PARTICIPANT_META),
  ]);
}
