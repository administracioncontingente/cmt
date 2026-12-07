import { Platform } from 'react-native';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { LOCATION_CHANNEL_ID } from './config';

export async function ensureAndroidNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(LOCATION_CHANNEL_ID, {
    name: 'Solicitudes de ubicación',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: '#FEB135',
    sound: 'default',
  });
}

export async function registerForExpoPushToken(): Promise<string | null> {
  await ensureAndroidNotificationChannel();

  if (!Device.isDevice) {
    // Emulators/simulators do not support APNs/FCM push tokens
    return null;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    return null;
  }

  try {
    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;
    const tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    return tokenResponse.data || null;
  } catch {
    return null;
  }
}

export function extractLocationRequestFromNotification(
  notificationData: Record<string, unknown> | undefined
): { isLocationRequest: boolean; requestId: string | null } {
  if (!notificationData) {
    return { isLocationRequest: false, requestId: null };
  }
  if (notificationData.type !== 'LOCATION_REQUEST') {
    return { isLocationRequest: false, requestId: null };
  }
  const requestId =
    typeof notificationData.requestId === 'string' &&
    notificationData.requestId.trim()
      ? notificationData.requestId.trim()
      : null;
  return { isLocationRequest: true, requestId };
}
