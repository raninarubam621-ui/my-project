import {
  AuthorizationStatus,
  getMessaging,
  getToken,
  onMessage,
  onTokenRefresh,
  requestPermission,
  setBackgroundMessageHandler,
  type RemoteMessage,
} from '@react-native-firebase/messaging';
import {Alert, PermissionsAndroid, Platform} from 'react-native';
import {apiRequest, getSessionToken} from './api';

async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    if (typeof Platform.Version === 'number' && Platform.Version >= 33) {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      return result === PermissionsAndroid.RESULTS.GRANTED;
    }
    return true;
  }
  const status = await requestPermission(getMessaging());
  return (
    status === AuthorizationStatus.AUTHORIZED ||
    status === AuthorizationStatus.PROVISIONAL
  );
}

async function sendTokenToBackend(token: string) {
  if (!token || !getSessionToken()) return;
  await apiRequest<{ok: boolean; pushEnabled: boolean}>(
    '/api/devices/token',
    {
      token,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
    },
    'POST',
  );
}

export function registerBackgroundMessageHandler() {
  try {
    setBackgroundMessageHandler(getMessaging(), async () => {
      // Android automatically displays FCM notification payloads in background/quit states.
    });
  } catch {
    // Ignore when Firebase native modules are unavailable (e.g. unit tests).
  }
}

export async function unregisterPushToken() {
  if (!getSessionToken()) return;
  try {
    const token = await getToken(getMessaging());
    if (!token) return;
    await apiRequest<{ok: boolean}>('/api/devices/token', {token}, 'DELETE');
  } catch {
    // Best effort: logout should continue even if FCM or the network is unavailable.
  }
}

export function subscribePushNotifications(
  onForegroundMessage?: (message: RemoteMessage) => void,
): () => void {
  let cancelled = false;
  let unsubscribeMessage: (() => void) | null = null;
  let unsubscribeRefresh: (() => void) | null = null;

  const setup = async () => {
    try {
      const granted = await ensureNotificationPermission();
      if (cancelled || !granted || !getSessionToken()) return;

      const messaging = getMessaging();
      const token = await getToken(messaging);
      if (cancelled || !token) return;

      await sendTokenToBackend(token);
      if (cancelled) return;

      unsubscribeRefresh = onTokenRefresh(messaging, nextToken => {
        sendTokenToBackend(nextToken).catch(() => undefined);
      });

      unsubscribeMessage = onMessage(messaging, message => {
        if (onForegroundMessage) {
          onForegroundMessage(message);
          return;
        }
        const title = message.notification?.title;
        const body = message.notification?.body;
        if (title || body) {
          Alert.alert(title || 'ACHAPOT', body || 'You have a new update.');
        }
      });
    } catch {
      // Keep the app functional when Play Services or FCM setup is incomplete.
    }
  };

  setup().catch(() => undefined);

  return () => {
    cancelled = true;
    unsubscribeMessage?.();
    unsubscribeRefresh?.();
  };
}
