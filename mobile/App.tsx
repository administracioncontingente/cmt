import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  type AppStateStatus,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import * as ExpoLinking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  PORTAL_BASE_URL,
  PORTAL_ENTRY_URL,
  isTrustedPortalUrl,
} from './src/config';
import {
  fetchPendingLocationRequest,
  registerDeviceWithToken,
  unlinkDeviceWithToken,
} from './src/api';
import {
  captureAndSendLocation,
  getLocationPermissionLevel,
  requestForegroundAndBackgroundLocation,
  type LocationPermissionLevel,
} from './src/locationService';
import {
  extractLocationRequestFromNotification,
  registerForExpoPushToken,
} from './src/pushService';
import { ensureBackgroundPushTaskRegistered } from './src/backgroundTasks';
import {
  clearAuthStorage,
  getConsentAcknowledged,
  getDeviceToken,
  getLastSentLocation,
  getLocationSharingEnabled,
  getOrCreateDeviceUid,
  getParticipantMeta,
  setConsentAcknowledged,
  setDeviceToken,
  setLocationSharingEnabled,
  setParticipantMeta,
  type StoredLocationSnapshot,
  type StoredParticipantMeta,
} from './src/storage';
import { LocationConsentModal } from './src/components/LocationConsentModal';
import { LocationDrawer } from './src/components/LocationDrawer';

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = notification.request.content.data as
      | Record<string, unknown>
      | undefined;
    const isSilent = data?.mode === 'SILENT';
    return {
      shouldShowAlert: !isSilent,
      shouldPlaySound: !isSilent,
      shouldSetBadge: false,
    };
  },
});

function MainApp() {
  const webViewRef = useRef<WebView>(null);
  const handledRequestIdsRef = useRef<Set<string>>(new Set());

  const [webUrl, setWebUrl] = useState<string>(PORTAL_ENTRY_URL);
  const [canGoBack, setCanGoBack] = useState(false);
  const [webLoading, setWebLoading] = useState(true);

  const [deviceUid, setDeviceUid] = useState<string>('');
  const [deviceTokenState, setDeviceTokenState] = useState<string | null>(null);
  const [participant, setParticipant] = useState<StoredParticipantMeta | null>(null);
  const [sharingEnabled, setSharingEnabled] = useState<boolean>(true);
  const [permissionLevel, setPermissionLevel] =
    useState<LocationPermissionLevel>('UNKNOWN');
  const [expoPushToken, setExpoPushToken] = useState<string | null>(null);
  const [lastLocation, setLastLocation] = useState<StoredLocationSnapshot | null>(
    null
  );

  const [drawerVisible, setDrawerVisible] = useState(false);
  const [consentVisible, setConsentVisible] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);

  const injectNativeCommand = useCallback(
    (command: { type: string; payload?: Record<string, unknown> }) => {
      if (!webViewRef.current) return;
      const serialized = JSON.stringify(command);
      const js = `
        (function() {
          try {
            var data = ${serialized};
            if (typeof window.__agschHandleNativeMessage === 'function') {
              window.__agschHandleNativeMessage(data);
            } else {
              window.dispatchEvent(new CustomEvent('agsch-native-command', { detail: data }));
            }
          } catch (e) {}
        })();
        true;
      `;
      webViewRef.current.injectJavaScript(js);
    },
    []
  );

  const syncNativeStatusToWebView = useCallback(
    (overrides?: {
      sharingEnabled?: boolean;
      permissionLevel?: LocationPermissionLevel;
      pushReady?: boolean;
      lastLocation?: StoredLocationSnapshot | null;
    }) => {
      const loc =
        overrides?.lastLocation !== undefined
          ? overrides.lastLocation
          : lastLocation;
      injectNativeCommand({
        type: 'NATIVE_LOCATION_STATUS',
        payload: {
          sharingEnabled:
            overrides?.sharingEnabled !== undefined
              ? overrides.sharingEnabled
              : sharingEnabled,
          permissionLevel:
            overrides?.permissionLevel !== undefined
              ? overrides.permissionLevel
              : permissionLevel,
          pushReady:
            overrides?.pushReady !== undefined
              ? overrides.pushReady
              : Boolean(expoPushToken),
          lastSentAt: loc?.timestamp ?? null,
          lat: loc?.lat ?? null,
          lon: loc?.lon ?? null,
        },
      });
    },
    [injectNativeCommand, lastLocation, sharingEnabled, permissionLevel, expoPushToken]
  );

  const syncDeviceWithServer = useCallback(
    async (opts?: {
      tokenOverride?: string | null;
      sharingOverride?: boolean;
      permissionOverride?: LocationPermissionLevel;
      pushTokenOverride?: string | null;
      uidOverride?: string;
    }) => {
      const uid = opts?.uidOverride || deviceUid || (await getOrCreateDeviceUid());
      const token =
        opts?.tokenOverride !== undefined ? opts.tokenOverride : deviceTokenState;
      const nextSharing =
        opts?.sharingOverride !== undefined ? opts.sharingOverride : sharingEnabled;
      const nextPerm =
        opts?.permissionOverride !== undefined
          ? opts.permissionOverride
          : permissionLevel;
      const nextPush =
        opts?.pushTokenOverride !== undefined
          ? opts.pushTokenOverride
          : expoPushToken;

      const platform: 'ANDROID' | 'IOS' =
        Platform.OS === 'ios' ? 'IOS' : 'ANDROID';
      const appVersion = Constants.expoConfig?.version || '1.0.0';
      const deviceName = Device.modelName || `${Platform.OS} Device`;

      if (token) {
        await registerDeviceWithToken(token, {
          deviceUid: uid,
          platform,
          pushProvider: nextPush ? 'EXPO' : 'NONE',
          expoPushToken: nextPush,
          locationSharingEnabled: nextSharing,
          permissionLevel: nextPerm,
          appVersion,
          deviceName,
        }).catch(() => false);
      } else {
        injectNativeCommand({
          type: 'REQUEST_DEVICE_REGISTRATION',
          payload: {
            deviceUid: uid,
            platform,
            pushProvider: nextPush ? 'EXPO' : 'NONE',
            expoPushToken: nextPush,
            locationSharingEnabled: nextSharing,
            permissionLevel: nextPerm,
            appVersion,
            deviceName,
            issueDeviceToken: true,
          },
        });
      }
    },
    [
      deviceUid,
      deviceTokenState,
      sharingEnabled,
      permissionLevel,
      expoPushToken,
      injectNativeCommand,
    ]
  );

  const handleCaptureLocation = useCallback(
    async (params: {
      requestId?: string | null;
      source: string;
      ignoreSharingFlag?: boolean;
      showAlerts?: boolean;
    }) => {
      if (params.showAlerts) setSendingNow(true);
      try {
        const res = await captureAndSendLocation({
          requestId: params.requestId,
          source: params.source,
          ignoreSharingFlag: params.ignoreSharingFlag,
        });

        if (res.ok && res.snapshot) {
          setLastLocation(res.snapshot);
          syncNativeStatusToWebView({ lastLocation: res.snapshot });
          injectNativeCommand({
            type: 'NATIVE_LOCATION_SENT',
            payload: {
              lat: res.snapshot.lat,
              lon: res.snapshot.lon,
              timestamp: res.snapshot.timestamp,
            },
          });
          if (params.showAlerts) {
            Alert.alert(
              'Ubicación enviada',
              'Tus coordenadas se actualizaron correctamente en el portal.'
            );
          }
        } else if (params.showAlerts) {
          const msg =
            res.reason === 'NO_PERMISSION'
              ? 'Debes otorgar permiso de ubicación en tu teléfono.'
              : res.reason === 'NO_DEVICE_TOKEN'
                ? 'Inicia sesión primero en el Portal del Participante.'
                : 'No se pudo obtener la señal GPS en este momento.';
          Alert.alert('No se pudo compartir ubicación', msg);
        }
      } finally {
        if (params.showAlerts) setSendingNow(false);
      }
    },
    [injectNativeCommand, syncNativeStatusToWebView]
  );

  // Boot native services
  useEffect(() => {
    let mounted = true;
    async function boot() {
      const [uid, token, meta, sharing, lastLoc, permLevel, pushTok] =
        await Promise.all([
          getOrCreateDeviceUid(),
          getDeviceToken(),
          getParticipantMeta(),
          getLocationSharingEnabled(),
          getLastSentLocation(),
          getLocationPermissionLevel(),
          registerForExpoPushToken(),
        ]);

      await ensureBackgroundPushTaskRegistered();

      if (!mounted) return;
      setDeviceUid(uid);
      setDeviceTokenState(token);
      setParticipant(meta);
      setSharingEnabled(sharing);
      setLastLocation(lastLoc);
      setPermissionLevel(permLevel);
      setExpoPushToken(pushTok);

      if (token) {
        await syncDeviceWithServer({
          uidOverride: uid,
          tokenOverride: token,
          sharingOverride: sharing,
          permissionOverride: permLevel,
          pushTokenOverride: pushTok,
        });
      }
    }

    void boot();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Handle incoming deep links (agsch://acceso?token=... or agsch://portal?geoRequest=...)
  useEffect(() => {
    const handleDeepLink = (rawUrl: string | null) => {
      if (!rawUrl) return;
      try {
        const parsed = ExpoLinking.parse(rawUrl);
        if (parsed.path?.includes('acceso') && parsed.queryParams?.token) {
          const token = String(parsed.queryParams.token);
          setWebUrl(
            `${PORTAL_BASE_URL}/portal/acceso?token=${encodeURIComponent(token)}`
          );
          return;
        }
        if (parsed.queryParams?.geoRequest) {
          const reqId = String(parsed.queryParams.geoRequest);
          void handleCaptureLocation({
            requestId: reqId,
            source: 'DEEP_LINK',
          });
        }
      } catch {
        // ignore invalid deep link
      }
    };

    void ExpoLinking.getInitialURL().then(handleDeepLink);
    const sub = ExpoLinking.addEventListener('url', (event) => {
      handleDeepLink(event.url);
    });
    return () => {
      sub.remove();
    };
  }, [handleCaptureLocation]);

  // Push notification listeners (foreground + notification tap)
  useEffect(() => {
    const receivedSub = Notifications.addNotificationReceivedListener(
      (notification) => {
        const data = notification.request.content.data as
          | Record<string, unknown>
          | undefined;
        const { isLocationRequest, requestId } =
          extractLocationRequestFromNotification(data);
        if (isLocationRequest) {
          if (requestId) handledRequestIdsRef.current.add(requestId);
          void handleCaptureLocation({
            requestId,
            source: 'ON_DEMAND_FOREGROUND',
          });
        }
      }
    );

    const responseSub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data as
          | Record<string, unknown>
          | undefined;
        const { isLocationRequest, requestId } =
          extractLocationRequestFromNotification(data);
        if (isLocationRequest) {
          if (requestId) handledRequestIdsRef.current.add(requestId);
          void handleCaptureLocation({
            requestId,
            source: 'ON_DEMAND_TAP',
            ignoreSharingFlag: true,
          });
        }
      }
    );

    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (!response) return;
      const data = response.notification.request.content.data as
        | Record<string, unknown>
        | undefined;
      const { isLocationRequest, requestId } =
        extractLocationRequestFromNotification(data);
      if (isLocationRequest && (!requestId || !handledRequestIdsRef.current.has(requestId))) {
        if (requestId) handledRequestIdsRef.current.add(requestId);
        void handleCaptureLocation({
          requestId,
          source: 'ON_DEMAND_COLD_TAP',
          ignoreSharingFlag: true,
        });
      }
    });

    return () => {
      receivedSub.remove();
      responseSub.remove();
    };
  }, [handleCaptureLocation]);

  // Foreground polling for pending location requests every 8s while app is active
  useEffect(() => {
    let active = AppState.currentState === 'active';

    const checkPending = async () => {
      if (!active || !deviceTokenState || !sharingEnabled || !deviceUid) return;
      try {
        const { status, data } = await fetchPendingLocationRequest(
          deviceTokenState,
          deviceUid
        );
        if (status === 401) {
          // Device token expired or revoked -> request fresh registration via WebView
          setDeviceTokenState(null);
          await syncDeviceWithServer({ tokenOverride: null });
          return;
        }
        const reqId = data?.pendingRequest?.requestId;
        if (reqId && !handledRequestIdsRef.current.has(reqId)) {
          handledRequestIdsRef.current.add(reqId);
          await handleCaptureLocation({
            requestId: reqId,
            source: 'FOREGROUND_POLL',
          });
        }
      } catch {
        // ignore transient network errors
      }
    };

    const appSub = AppState.addEventListener(
      'change',
      async (nextState: AppStateStatus) => {
        active = nextState === 'active';
        if (active) {
          const freshPerm = await getLocationPermissionLevel();
          setPermissionLevel(freshPerm);
          syncNativeStatusToWebView({ permissionLevel: freshPerm });
          if (deviceTokenState) {
            await syncDeviceWithServer({ permissionOverride: freshPerm });
          }
          void checkPending();
        }
      }
    );

    void checkPending();
    const timer = setInterval(() => void checkPending(), 8000);

    return () => {
      appSub.remove();
      clearInterval(timer);
    };
  }, [
    deviceTokenState,
    deviceUid,
    sharingEnabled,
    handleCaptureLocation,
    syncDeviceWithServer,
    syncNativeStatusToWebView,
  ]);

  const handleWebViewMessage = async (event: WebViewMessageEvent) => {
    if (!isTrustedPortalUrl(event.nativeEvent.url)) {
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(event.nativeEvent.data) as Record<string, unknown>;
    } catch {
      return;
    }

    if (parsed.type === 'PORTAL_AUTH_STATE') {
      if (!parsed.authenticated) {
        return;
      }

      const nextParticipant = parsed.participant as
        | StoredParticipantMeta
        | undefined;
      if (!nextParticipant?.id) return;

      const prevParticipantId = participant?.id;
      setParticipant(nextParticipant);
      await setParticipantMeta(nextParticipant);

      const uid = deviceUid || (await getOrCreateDeviceUid());
      const currentToken = deviceTokenState || (await getDeviceToken());

      if (!currentToken || prevParticipantId !== nextParticipant.id) {
        await syncDeviceWithServer({
          uidOverride: uid,
          tokenOverride: null,
        });
      } else {
        await syncDeviceWithServer({
          uidOverride: uid,
          tokenOverride: currentToken,
        });
        syncNativeStatusToWebView();
      }

      const consentAck = await getConsentAcknowledged();
      const perm = await getLocationPermissionLevel();
      setPermissionLevel(perm);
      if (!consentAck && perm !== 'ALWAYS') {
        setConsentVisible(true);
      }
      return;
    }

    if (parsed.type === 'PORTAL_DEVICE_REGISTERED') {
      if (parsed.success && typeof parsed.deviceToken === 'string') {
        await setDeviceToken(parsed.deviceToken);
        setDeviceTokenState(parsed.deviceToken);

        const nextMeta = parsed.participant as StoredParticipantMeta | undefined;
        if (nextMeta?.id) {
          await setParticipantMeta(nextMeta);
          setParticipant(nextMeta);
        }

        syncNativeStatusToWebView();
        const perm = await getLocationPermissionLevel();
        if (sharingEnabled && (perm === 'ALWAYS' || perm === 'WHEN_IN_USE')) {
          void handleCaptureLocation({ source: 'LOGIN_SYNC' });
        }
      }
      return;
    }

    if (parsed.type === 'PORTAL_TRIGGER_NATIVE_SHARE') {
      const perm = await getLocationPermissionLevel();
      if (perm === 'DENIED' || perm === 'UNKNOWN') {
        setConsentVisible(true);
        return;
      }
      await handleCaptureLocation({
        source: 'WEBVIEW_BUTTON',
        ignoreSharingFlag: true,
        showAlerts: true,
      });
      return;
    }

    if (parsed.type === 'PORTAL_OPEN_NATIVE_LOCATION_SETTINGS') {
      setDrawerVisible(true);
      return;
    }

    if (parsed.type === 'PORTAL_LOGOUT') {
      const uid = deviceUid || (await getOrCreateDeviceUid());
      if (deviceTokenState) {
        await unlinkDeviceWithToken(deviceTokenState, uid).catch(
          () => undefined
        );
      }
      await clearAuthStorage();
      setDeviceTokenState(null);
      setParticipant(null);
    }
  };

  const handleRequestPermissions = async () => {
    const nextPerm = await requestForegroundAndBackgroundLocation();
    setPermissionLevel(nextPerm);
    syncNativeStatusToWebView({ permissionLevel: nextPerm });

    const nextPush = expoPushToken || (await registerForExpoPushToken());
    if (nextPush && nextPush !== expoPushToken) {
      setExpoPushToken(nextPush);
    }

    if (deviceTokenState) {
      await syncDeviceWithServer({
        permissionOverride: nextPerm,
        pushTokenOverride: nextPush,
      });
    }

    if (nextPerm === 'ALWAYS' || nextPerm === 'WHEN_IN_USE') {
      await handleCaptureLocation({
        source: 'PERMISSION_GRANTED',
        ignoreSharingFlag: true,
      });
    } else {
      Alert.alert(
        'Permiso requerido',
        'Para compartir tu ubicación puedes habilitar el permiso en Ajustes del sistema.'
      );
    }
  };

  const handleToggleSharing = async (nextValue: boolean) => {
    setSharingEnabled(nextValue);
    await setLocationSharingEnabled(nextValue);
    syncNativeStatusToWebView({ sharingEnabled: nextValue });

    if (deviceTokenState) {
      await syncDeviceWithServer({ sharingOverride: nextValue });
    }

    if (nextValue) {
      const perm = await getLocationPermissionLevel();
      if (perm === 'DENIED' || perm === 'UNKNOWN') {
        await handleRequestPermissions();
      } else {
        await handleCaptureLocation({
          source: 'SHARING_ENABLED',
          ignoreSharingFlag: true,
        });
      }
    }
  };

  const gpsActive =
    sharingEnabled &&
    (permissionLevel === 'ALWAYS' || permissionLevel === 'WHEN_IN_USE');

  return (
    <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
      <StatusBar style="light" backgroundColor="#001558" />

      {/* Top Native Toolbar */}
      <View style={styles.toolbar}>
        <View style={styles.toolbarLeft}>
          {canGoBack && (
            <Pressable
              onPress={() => webViewRef.current?.goBack()}
              style={styles.iconBtn}
              accessibilityLabel="Volver atrás"
            >
              <Text style={styles.iconBtnText}>←</Text>
            </Pressable>
          )}
          <View>
            <Text style={styles.brandTitle} numberOfLines={1}>
              {participant
                ? `${participant.firstName} ${participant.lastName}`
                : 'Portal AGSCH'}
            </Text>
            <Text style={styles.brandSub} numberOfLines={1}>
              {participant?.eventName || 'Portal de Participantes'}
            </Text>
          </View>
        </View>

        <View style={styles.toolbarRight}>
          <Pressable
            onPress={() => setDrawerVisible(true)}
            style={[
              styles.gpsPill,
              gpsActive ? styles.gpsPillActive : styles.gpsPillInactive,
            ]}
          >
            <View
              style={[
                styles.gpsDot,
                { backgroundColor: gpsActive ? '#10B981' : '#94A3B8' },
              ]}
            />
            <Text style={styles.gpsPillText}>
              {gpsActive ? 'GPS Activo' : 'GPS'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => webViewRef.current?.reload()}
            style={styles.iconBtn}
            accessibilityLabel="Recargar portal"
          >
            <Text style={styles.iconBtnText}>↻</Text>
          </Pressable>
        </View>
      </View>

      {/* Main WebView */}
      <View style={styles.webWrap}>
        <WebView
          ref={webViewRef}
          source={{ uri: webUrl }}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          domStorageEnabled
          javaScriptEnabled
          onLoadStart={() => setWebLoading(true)}
          onLoadEnd={() => {
            setWebLoading(false);
            syncNativeStatusToWebView();
          }}
          onNavigationStateChange={(navState) => {
            setCanGoBack(navState.canGoBack);
          }}
          onShouldStartLoadWithRequest={(request) => {
            const url = request.url;
            if (url.startsWith('agsch://')) {
              try {
                const parsed = ExpoLinking.parse(url);
                if (parsed.queryParams?.token) {
                  setWebUrl(
                    `${PORTAL_BASE_URL}/portal/acceso?token=${encodeURIComponent(
                      String(parsed.queryParams.token)
                    )}`
                  );
                }
              } catch {
                // ignore malformed deep link
              }
              return false;
            }
            if (isTrustedPortalUrl(url)) {
              return true;
            }
            void Linking.openURL(url).catch(() => undefined);
            return false;
          }}
          onMessage={(e) => void handleWebViewMessage(e)}
        />

        {webLoading && (
          <View style={styles.loadingBar}>
            <ActivityIndicator size="small" color="#001558" />
          </View>
        )}
      </View>

      <LocationConsentModal
        visible={consentVisible}
        onAccept={async () => {
          setConsentVisible(false);
          await setConsentAcknowledged(true);
          await handleRequestPermissions();
        }}
        onDecline={async () => {
          setConsentVisible(false);
          await setConsentAcknowledged(true);
        }}
      />

      <LocationDrawer
        visible={drawerVisible}
        onClose={() => setDrawerVisible(false)}
        participant={participant}
        sharingEnabled={sharingEnabled}
        permissionLevel={permissionLevel}
        pushReady={Boolean(expoPushToken)}
        lastLocation={lastLocation}
        sendingNow={sendingNow}
        onToggleSharing={(next) => void handleToggleSharing(next)}
        onRequestPermissions={() => void handleRequestPermissions()}
        onSendLocationNow={() =>
          void handleCaptureLocation({
            source: 'MANUAL_DRAWER',
            ignoreSharingFlag: true,
            showAlerts: true,
          })
        }
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#001558',
  },
  toolbar: {
    backgroundColor: '#001558',
    borderBottomWidth: 3,
    borderBottomColor: '#FEB135',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  toolbarLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  toolbarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
  },
  brandSub: {
    color: '#CBD5E1',
    fontSize: 10,
    fontWeight: '600',
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnText: {
    color: '#FEB135',
    fontSize: 16,
    fontWeight: '900',
  },
  gpsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  gpsPillActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
    borderColor: '#10B981',
  },
  gpsPillInactive: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  gpsDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  gpsPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  webWrap: {
    flex: 1,
    backgroundColor: '#F5F6F8',
  },
  loadingBar: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: '#FFFFFF',
    padding: 6,
    borderRadius: 999,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
});
