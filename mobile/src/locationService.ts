import * as Location from 'expo-location';
import { postLocationUpdate } from './api';
import {
  getDeviceToken,
  getLocationSharingEnabled,
  getOrCreateDeviceUid,
  setLastSentLocation,
  type StoredLocationSnapshot,
} from './storage';

export type LocationPermissionLevel =
  | 'ALWAYS'
  | 'WHEN_IN_USE'
  | 'DENIED'
  | 'UNKNOWN';

export async function getLocationPermissionLevel(): Promise<LocationPermissionLevel> {
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted) {
      return fg.status === 'denied' ? 'DENIED' : 'UNKNOWN';
    }
    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.granted) {
      return 'ALWAYS';
    }
    return 'WHEN_IN_USE';
  } catch {
    return 'UNKNOWN';
  }
}

export async function requestForegroundAndBackgroundLocation(): Promise<LocationPermissionLevel> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) {
    return fg.status === 'denied' ? 'DENIED' : 'UNKNOWN';
  }

  try {
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (bg.granted) {
      return 'ALWAYS';
    }
  } catch {
    // Some devices or simulators deny background prompt cleanly
  }

  return 'WHEN_IN_USE';
}

async function captureCurrentCoordinates(): Promise<{
  lat: number;
  lon: number;
  accuracy: number | null;
  timestamp: string;
} | null> {
  try {
    const timeoutPromise = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), 12000);
    });

    const current = await Promise.race([
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }),
      timeoutPromise,
    ]);

    if (current) {
      return {
        lat: current.coords.latitude,
        lon: current.coords.longitude,
        accuracy: current.coords.accuracy ?? null,
        timestamp: new Date(current.timestamp || Date.now()).toISOString(),
      };
    }
  } catch {
    // Fallback to last known location below
  }

  try {
    const lastKnown = await Location.getLastKnownPositionAsync({
      maxAge: 10 * 60 * 1000,
      requiredAccuracy: 500,
    });
    if (lastKnown) {
      return {
        lat: lastKnown.coords.latitude,
        lon: lastKnown.coords.longitude,
        accuracy: lastKnown.coords.accuracy ?? null,
        timestamp: new Date(lastKnown.timestamp || Date.now()).toISOString(),
      };
    }
  } catch {
    // No position available
  }

  return null;
}

export async function captureAndSendLocation(params: {
  requestId?: string | null;
  source: string;
  ignoreSharingFlag?: boolean;
}): Promise<{
  ok: boolean;
  snapshot?: StoredLocationSnapshot;
  reason?: string;
}> {
  const [deviceToken, sharingEnabled, deviceUid] = await Promise.all([
    getDeviceToken(),
    getLocationSharingEnabled(),
    getOrCreateDeviceUid(),
  ]);

  if (!deviceToken) {
    return { ok: false, reason: 'NO_DEVICE_TOKEN' };
  }

  if (!params.ignoreSharingFlag && !sharingEnabled) {
    return { ok: false, reason: 'SHARING_DISABLED' };
  }

  const permission = await getLocationPermissionLevel();
  if (permission === 'DENIED' || permission === 'UNKNOWN') {
    return { ok: false, reason: 'NO_PERMISSION' };
  }

  const coords = await captureCurrentCoordinates();
  if (!coords) {
    return { ok: false, reason: 'GPS_UNAVAILABLE' };
  }

  const res = await postLocationUpdate(deviceToken, {
    lat: coords.lat,
    lon: coords.lon,
    accuracy: coords.accuracy,
    timestamp: coords.timestamp,
    requestId: params.requestId,
    deviceUid,
  });

  if (!res.ok) {
    return { ok: false, reason: res.error || `HTTP_${res.status}` };
  }

  const snapshot: StoredLocationSnapshot = {
    lat: res.lat ?? coords.lat,
    lon: res.lon ?? coords.lon,
    timestamp: res.timestamp ?? coords.timestamp,
    source: params.source,
  };
  await setLastSentLocation(snapshot);

  return { ok: true, snapshot };
}
