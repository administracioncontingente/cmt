import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import { BACKGROUND_LOCATION_TASK } from './config';
import { captureAndSendLocation } from './locationService';
import { extractLocationRequestFromNotification } from './pushService';

function extractTaskNotificationData(
  taskData: unknown
): Record<string, unknown> | undefined {
  if (!taskData || typeof taskData !== 'object') return undefined;
  const obj = taskData as Record<string, unknown>;

  if (obj.notification && typeof obj.notification === 'object') {
    const notif = obj.notification as {
      request?: { content?: { data?: Record<string, unknown> } };
    };
    if (notif.request?.content?.data) {
      return notif.request.content.data;
    }
  }

  if (obj.data && typeof obj.data === 'object') {
    const inner = obj.data as Record<string, unknown>;
    if (inner.body && typeof inner.body === 'object') {
      return inner.body as Record<string, unknown>;
    }
    return inner;
  }

  return obj;
}

if (!TaskManager.isTaskDefined(BACKGROUND_LOCATION_TASK)) {
  TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
    if (error) {
      return;
    }
    const payload = extractTaskNotificationData(data);
    const { isLocationRequest, requestId } =
      extractLocationRequestFromNotification(payload);
    if (!isLocationRequest) {
      return;
    }

    await captureAndSendLocation({
      requestId,
      source: 'ON_DEMAND_SILENT',
    });
  });
}

export async function ensureBackgroundPushTaskRegistered(): Promise<void> {
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(
      BACKGROUND_LOCATION_TASK
    );
    if (!isRegistered) {
      await Notifications.registerTaskAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch {
    // Graceful no-op in Expo Go or unsupported runtimes
  }
}
