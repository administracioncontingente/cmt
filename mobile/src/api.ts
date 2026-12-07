import { PORTAL_BASE_URL } from './config';

export interface DeviceRegisterPayload {
  deviceUid: string;
  platform: 'ANDROID' | 'IOS';
  pushProvider: 'EXPO' | 'NONE';
  expoPushToken: string | null;
  locationSharingEnabled: boolean;
  permissionLevel: 'ALWAYS' | 'WHEN_IN_USE' | 'DENIED' | 'UNKNOWN';
  appVersion?: string;
  deviceName?: string;
  issueDeviceToken?: boolean;
}

export interface PendingRequestResponse {
  sharingEnabled: boolean;
  pendingRequest: {
    requestId: string;
    requestedByName?: string | null;
    pushModeSent?: string | null;
    createdAt: string;
    expiresAt: string;
  } | null;
  participant?: {
    id: string;
    firstName: string;
    lastName: string;
    lat: number | null;
    lon: number | null;
    timestamp: string | null;
  };
}

export async function registerDeviceWithToken(
  deviceToken: string,
  payload: DeviceRegisterPayload
): Promise<boolean> {
  const res = await fetch(`${PORTAL_BASE_URL}/api/portal/devices/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${deviceToken}`,
    },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

export async function unlinkDeviceWithToken(
  deviceToken: string,
  deviceUid: string
): Promise<void> {
  await fetch(`${PORTAL_BASE_URL}/api/portal/devices/register`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${deviceToken}`,
    },
    body: JSON.stringify({ deviceUid }),
  });
}

export async function fetchPendingLocationRequest(
  deviceToken: string,
  deviceUid: string
): Promise<{ status: number; data: PendingRequestResponse | null }> {
  const res = await fetch(
    `${PORTAL_BASE_URL}/api/portal/location/pending?deviceUid=${encodeURIComponent(deviceUid)}`,
    {
      headers: {
        Authorization: `Bearer ${deviceToken}`,
      },
    }
  );
  if (!res.ok) {
    return { status: res.status, data: null };
  }
  const data = (await res.json().catch(() => null)) as PendingRequestResponse | null;
  return { status: res.status, data };
}

export async function postLocationUpdate(
  deviceToken: string,
  payload: {
    lat: number;
    lon: number;
    accuracy?: number | null;
    timestamp: string;
    requestId?: string | null;
    deviceUid?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  lat?: number;
  lon?: number;
  timestamp?: string;
  error?: string;
}> {
  const res = await fetch(`${PORTAL_BASE_URL}/api/portal/location`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${deviceToken}`,
    },
    body: JSON.stringify({
      lat: payload.lat,
      lon: payload.lon,
      accuracy: payload.accuracy ?? undefined,
      timestamp: payload.timestamp,
      requestId: payload.requestId || undefined,
      deviceUid: payload.deviceUid || undefined,
    }),
  });

  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    lat?: number;
    lon?: number;
    timestamp?: string;
    error?: string;
  };

  return {
    ok: res.ok && Boolean(body.success),
    status: res.status,
    lat: body.lat,
    lon: body.lon,
    timestamp: body.timestamp,
    error: body.error,
  };
}
