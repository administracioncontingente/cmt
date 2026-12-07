'use client';

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Download,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { useToast } from '@/components/ui/ToastProvider';
import type { ParticipantDTO } from '@/types/domain';

interface ReactNativeWebViewBridge {
  postMessage: (message: string) => void;
}

declare global {
  interface Window {
    ReactNativeWebView?: ReactNativeWebViewBridge;
    __agschHandleNativeMessage?: (payload: unknown) => void;
  }
}

interface NativeLocationStatus {
  sharingEnabled: boolean;
  permissionLevel: string;
  pushReady?: boolean;
  lastSentAt?: string | null;
  lat?: number | null;
  lon?: number | null;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface PortalLocationCardProps {
  participant: ParticipantDTO;
  eventName: string;
  geoRequestFromUrl?: string | null;
  onLocationUpdated?: () => Promise<void> | void;
  renderCard?: boolean;
}

const DEVICE_UID_STORAGE_KEY = 'agsch_pwa_device_uid';
const ENV_VAPID_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;
const emptySubscribe = () => () => {};

async function waitForActiveServiceWorker(
  registration: ServiceWorkerRegistration,
  timeoutMs = 6000
): Promise<ServiceWorkerRegistration> {
  if (registration.active) return registration;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return registration;
  }
  return Promise.race([
    navigator.serviceWorker.ready.catch(() => registration),
    new Promise<ServiceWorkerRegistration>((resolve) => {
      setTimeout(() => resolve(registration), timeoutMs);
    }),
  ]);
}

function subscribeStandalone(callback: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(display-mode: standalone)');
  mq.addEventListener('change', callback);
  return () => mq.removeEventListener('change', callback);
}

function getStandaloneSnapshot(): boolean {
  if (typeof window === 'undefined') return true;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as { standalone?: boolean }).standalone)
  );
}

function getOrCreateWebDeviceUid(): string {
  if (typeof window === 'undefined') return '';
  const existing = window.localStorage.getItem(DEVICE_UID_STORAGE_KEY);
  if (existing && existing.length >= 8) return existing;
  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `pwa_${crypto.randomUUID()}`
      : `pwa_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  window.localStorage.setItem(DEVICE_UID_STORAGE_KEY, generated);
  return generated;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function formatLocationTimestamp(ts?: string | Date | null): string {
  if (!ts) return 'Sin registros aún';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Sin registros aún';
  return d.toLocaleString('es-CL', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function postToNativeWebView(payload: Record<string, unknown>): void {
  if (typeof window === 'undefined' || !window.ReactNativeWebView) return;
  try {
    window.ReactNativeWebView.postMessage(JSON.stringify(payload));
  } catch {
    // ignore bridge errors
  }
}

export function PortalLocationCard({
  participant,
  eventName,
  geoRequestFromUrl,
  onLocationUpdated,
  renderCard = true,
}: PortalLocationCardProps) {
  const { toast } = useToast();

  const isNativeWebView = useSyncExternalStore(
    emptySubscribe,
    () => Boolean(window.ReactNativeWebView),
    () => false
  );
  const isStandalone = useSyncExternalStore(
    subscribeStandalone,
    getStandaloneSnapshot,
    () => true
  );
  const isIos = useSyncExternalStore(
    emptySubscribe,
    () => /iPad|iPhone|iPod/.test(navigator.userAgent),
    () => false
  );

  const [nativeStatus, setNativeStatus] = useState<NativeLocationStatus | null>(null);

  // PWA / Web states
  const [sharingEnabled, setSharingEnabled] = useState<boolean>(
    Boolean(participant.locationSharingEnabled)
  );
  const [deviceRegistered, setDeviceRegistered] = useState<boolean>(
    Boolean(participant.activeDeviceCount && participant.activeDeviceCount > 0)
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(
    ENV_VAPID_PUBLIC_KEY
  );
  const [geoPermission, setGeoPermission] = useState<
    'granted' | 'prompt' | 'denied' | 'unknown'
  >('unknown');
  const [pushDiagnostic, setPushDiagnostic] = useState<string | null>(null);
  const [enablingPush, setEnablingPush] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<{
    requestId: string;
    requestedByName?: string | null;
  } | null>(null);
  const [sendingLocation, setSendingLocation] = useState(false);
  const [togglingSharing, setTogglingSharing] = useState(false);
  const [localLocationOverride, setLocalLocationOverride] = useState<{
    lat?: number | null;
    lon?: number | null;
    timestamp?: string | null;
  } | null>(null);
  const [installedManually, setInstalledManually] = useState(false);

  // PWA install prompt state
  const [installPromptEvent, setInstallPromptEvent] =
    useState<BeforeInstallPromptEvent | null>(null);

  const sendingRef = useRef(false);
  const autoAttemptedRequestsRef = useRef<Set<string>>(new Set());
  const handledRequestsRef = useRef<Set<string>>(new Set());
  const onLocationUpdatedRef = useRef(onLocationUpdated);

  useEffect(() => {
    onLocationUpdatedRef.current = onLocationUpdated;
  }, [onLocationUpdated]);

  const effectiveLat =
    localLocationOverride?.lat !== undefined
      ? localLocationOverride.lat
      : participant.lat;
  const effectiveLon =
    localLocationOverride?.lon !== undefined
      ? localLocationOverride.lon
      : participant.lon;
  const effectiveTimestamp =
    localLocationOverride?.timestamp !== undefined
      ? localLocationOverride.timestamp
      : participant.timestamp;

  const lastCoords =
    typeof effectiveLat === 'number' && typeof effectiveLon === 'number'
      ? { lat: effectiveLat, lon: effectiveLon }
      : null;
  const lastUpdatedLabel = formatLocationTimestamp(effectiveTimestamp);

  // Listen for browser beforeinstallprompt event when in browser/PWA mode
  useEffect(() => {
    if (isNativeWebView || typeof window === 'undefined') return;
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, [isNativeWebView]);

  // Notify Native WebView of authenticated participant state
  useEffect(() => {
    if (!isNativeWebView) return;
    postToNativeWebView({
      type: 'PORTAL_AUTH_STATE',
      authenticated: true,
      participant: {
        id: participant.id,
        firstName: participant.firstName,
        lastName: participant.lastName,
        rut: participant.rut,
        cupoCode: participant.cupoCode ?? null,
        contingentRole: participant.contingentRole ?? 'Participante',
        eventName,
        lat: participant.lat ?? null,
        lon: participant.lon ?? null,
        timestamp: participant.timestamp ?? null,
      },
    });
  }, [
    isNativeWebView,
    participant.id,
    participant.firstName,
    participant.lastName,
    participant.rut,
    participant.cupoCode,
    participant.contingentRole,
    participant.lat,
    participant.lon,
    participant.timestamp,
    eventName,
  ]);

  // Native WebView bridge command handler
  useEffect(() => {
    if (!isNativeWebView) return;

    const handleNativePayload = async (rawPayload: unknown) => {
      if (!rawPayload || typeof rawPayload !== 'object') return;
      const msg = rawPayload as { type?: string; payload?: Record<string, unknown> };

      if (msg.type === 'REQUEST_DEVICE_REGISTRATION' && msg.payload) {
        try {
          const res = await fetch('/api/portal/devices/register', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...msg.payload,
              issueDeviceToken: true,
            }),
          });
          const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
          if (res.ok && data.success) {
            postToNativeWebView({
              type: 'PORTAL_DEVICE_REGISTERED',
              success: true,
              deviceToken: data.deviceToken ?? null,
              deviceTokenExpiresAt: data.deviceTokenExpiresAt ?? null,
              device: data.device ?? null,
              participant: data.participant ?? null,
            });
          } else {
            postToNativeWebView({
              type: 'PORTAL_DEVICE_REGISTERED',
              success: false,
              error: typeof data.error === 'string' ? data.error : 'Error registrando dispositivo',
            });
          }
        } catch {
          postToNativeWebView({
            type: 'PORTAL_DEVICE_REGISTERED',
            success: false,
            error: 'Error de red registrando dispositivo',
          });
        }
        return;
      }

      if (msg.type === 'NATIVE_LOCATION_STATUS' && msg.payload) {
        const p = msg.payload;
        setNativeStatus({
          sharingEnabled: Boolean(p.sharingEnabled),
          permissionLevel:
            typeof p.permissionLevel === 'string' ? p.permissionLevel : 'UNKNOWN',
          pushReady: Boolean(p.pushReady),
          lastSentAt: typeof p.lastSentAt === 'string' ? p.lastSentAt : null,
          lat: typeof p.lat === 'number' ? p.lat : null,
          lon: typeof p.lon === 'number' ? p.lon : null,
        });
        if (typeof p.lat === 'number' || typeof p.lastSentAt === 'string') {
          setLocalLocationOverride({
            lat: typeof p.lat === 'number' ? p.lat : undefined,
            lon: typeof p.lon === 'number' ? p.lon : undefined,
            timestamp: typeof p.lastSentAt === 'string' ? p.lastSentAt : undefined,
          });
        }
        return;
      }

      if (msg.type === 'NATIVE_LOCATION_SENT') {
        void onLocationUpdatedRef.current?.();
      }
    };

    window.__agschHandleNativeMessage = (payload: unknown) => {
      void handleNativePayload(payload);
    };

    const handleCustomEvent = (e: Event) => {
      const custom = e as CustomEvent<unknown>;
      void handleNativePayload(custom.detail);
    };
    window.addEventListener('agsch-native-command', handleCustomEvent);

    return () => {
      delete window.__agschHandleNativeMessage;
      window.removeEventListener('agsch-native-command', handleCustomEvent);
    };
  }, [isNativeWebView]);

  // Observe browser geolocation permission status
  useEffect(() => {
    if (
      isNativeWebView ||
      typeof navigator === 'undefined' ||
      !navigator.permissions?.query
    ) {
      return;
    }
    let cancelled = false;
    let permStatus: PermissionStatus | null = null;

    const syncState = () => {
      if (cancelled || !permStatus) return;
      if (
        permStatus.state === 'granted' ||
        permStatus.state === 'prompt' ||
        permStatus.state === 'denied'
      ) {
        setGeoPermission(permStatus.state);
      }
    };

    void navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (cancelled) return;
        permStatus = status;
        syncState();
        status.addEventListener('change', syncState);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      permStatus?.removeEventListener('change', syncState);
    };
  }, [isNativeWebView]);

  const sendBrowserLocation = useCallback(
    async (requestId?: string | null, silentToast = false): Promise<boolean> => {
      if (isNativeWebView) return false;
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        if (!silentToast) {
          toast.error('Este navegador no soporta geolocalización GPS.');
        }
        return false;
      }
      if (sendingRef.current) return false;
      sendingRef.current = true;
      setSendingLocation(true);

      try {
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 30000,
          });
        });

        const deviceUid = getOrCreateWebDeviceUid();
        const res = await fetch('/api/portal/location', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: position.coords.latitude,
            lon: position.coords.longitude,
            accuracy: position.coords.accuracy,
            timestamp: new Date(position.timestamp).toISOString(),
            requestId: requestId || undefined,
            deviceUid,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          lat?: number;
          lon?: number;
          timestamp?: string;
          resolvedRequestIds?: string[];
          error?: string;
        };

        if (!res.ok || !data.success) {
          throw new Error(data.error || 'No se pudo enviar la ubicación');
        }

        setGeoPermission('granted');
        setDeviceRegistered(true);
        setSharingEnabled(true);
        window.localStorage.setItem(`agsch_pwa_sharing_${participant.id}`, 'true');

        if (requestId) {
          handledRequestsRef.current.add(requestId);
          setPendingPrompt((prev) => (prev?.requestId === requestId ? null : prev));
        }
        if (Array.isArray(data.resolvedRequestIds)) {
          data.resolvedRequestIds.forEach((id) => handledRequestsRef.current.add(id));
          setPendingPrompt((prev) =>
            prev && data.resolvedRequestIds?.includes(prev.requestId) ? null : prev
          );
        }

        if (typeof data.lat === 'number' || data.timestamp) {
          setLocalLocationOverride({
            lat: typeof data.lat === 'number' ? data.lat : undefined,
            lon: typeof data.lon === 'number' ? data.lon : undefined,
            timestamp: data.timestamp ?? undefined,
          });
        }

        if (!silentToast) {
          toast.success('Ubicación actualizada correctamente');
        } else if (requestId) {
          toast.success('Ubicación enviada al equipo del contingente');
        }
        await onLocationUpdatedRef.current?.();
        return true;
      } catch (err: unknown) {
        if (err && typeof err === 'object' && 'code' in err) {
          const geoCode = Number((err as { code: unknown }).code);
          if (geoCode === 1) {
            setGeoPermission('denied');
          }
        }

        if (!silentToast) {
          let message = 'No se pudo obtener tu ubicación actual.';
          if (err && typeof err === 'object' && 'code' in err) {
            const geoCode = Number((err as { code: unknown }).code);
            if (geoCode === 1) {
              message = 'Permiso de ubicación denegado. Habilítalo en tu navegador.';
            } else if (geoCode === 2) {
              message = 'Señal GPS no disponible en este momento.';
            } else if (geoCode === 3) {
              message = 'Tiempo de espera agotado al obtener GPS.';
            }
          } else if (err instanceof Error) {
            message = err.message;
          }
          toast.error(message);
        }
        return false;
      } finally {
        sendingRef.current = false;
        setSendingLocation(false);
      }
    },
    [isNativeWebView, participant.id, toast]
  );

  const registerPwaDevice = useCallback(
    async (
      enabled: boolean,
      vapidKey: string | null,
      options?: {
        preGrantedNotificationPermission?: NotificationPermission;
        askNotificationPermission?: boolean;
      }
    ) => {
      if (isNativeWebView || typeof window === 'undefined') return;
      const deviceUid = getOrCreateWebDeviceUid();
      let subJson: PushSubscriptionJSON | null = null;
      let nextDiagnostic: string | null = null;

      if (enabled) {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
          nextDiagnostic = isIos
            ? 'En iOS las notificaciones Push requieren abrir la app instalada desde la pantalla de inicio (Safari → Compartir → Agregar a pantalla de inicio).'
            : 'Este navegador no soporta Push en segundo plano; las solicitudes funcionarán mientras tengas el portal abierto.';
        } else if (!vapidKey) {
          nextDiagnostic =
            'Notificaciones Push no configuradas en el servidor; funciona con el portal abierto.';
        } else {
          try {
            const rawReg = await navigator.serviceWorker.register('/sw.js', {
              scope: '/',
              updateViaCache: 'none',
            });
            const registration = await waitForActiveServiceWorker(rawReg);
            let sub = await registration.pushManager.getSubscription();

            let perm: NotificationPermission =
              options?.preGrantedNotificationPermission ??
              ('Notification' in window ? Notification.permission : 'denied');

            if (
              !sub &&
              perm === 'default' &&
              options?.askNotificationPermission &&
              'Notification' in window
            ) {
              perm = await Notification.requestPermission();
            }

            if (!sub) {
              if (perm === 'granted') {
                sub = await registration.pushManager.subscribe({
                  userVisibleOnly: true,
                  applicationServerKey: urlBase64ToUint8Array(vapidKey),
                });
              } else if (perm === 'denied') {
                nextDiagnostic =
                  'Notificaciones Push bloqueadas en la configuración del navegador o teléfono.';
              }
            }

            if (sub) {
              subJson = sub.toJSON();
              setPushSubscribed(true);
              nextDiagnostic = null;
            }
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : '';
            nextDiagnostic = msg
              ? `No se pudo activar Push en este navegador (${msg}).`
              : 'No se pudo activar Push en este navegador.';
          }
        }
      } else {
        nextDiagnostic = null;
        setPushSubscribed(false);
      }

      setPushDiagnostic(nextDiagnostic);

      const res = await fetch('/api/portal/devices/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceUid,
          platform: 'WEB_PWA',
          pushProvider: subJson ? 'WEB_PUSH' : 'NONE',
          webPushSubscription: subJson,
          locationSharingEnabled: enabled,
          permissionLevel: enabled ? 'WHEN_IN_USE' : 'UNKNOWN',
          deviceName: navigator.userAgent.slice(0, 100),
          issueDeviceToken: false,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo registrar este dispositivo');
      }

      setDeviceRegistered(true);
      setSharingEnabled(enabled);
      window.localStorage.setItem(
        `agsch_pwa_sharing_${participant.id}`,
        enabled ? 'true' : 'false'
      );
    },
    [isIos, isNativeWebView, participant.id]
  );

  // Initialize PWA service worker, VAPID config, and auto-register device
  useEffect(() => {
    if (isNativeWebView || typeof window === 'undefined') return;
    let cancelled = false;

    async function initPwa() {
      let effectiveKey: string | null = ENV_VAPID_PUBLIC_KEY;
      try {
        const res = await fetch('/api/portal/config', { cache: 'no-store' });
        if (res.ok) {
          const cfg = (await res.json()) as { vapidPublicKey?: string | null };
          effectiveKey = cfg.vapidPublicKey?.trim() || ENV_VAPID_PUBLIC_KEY;
          if (!cancelled) setVapidPublicKey(effectiveKey);
        }
      } catch {
        // ignore config fetch error and rely on build-time ENV_VAPID_PUBLIC_KEY
      }

      if ('serviceWorker' in navigator) {
        try {
          const rawReg = await navigator.serviceWorker.register('/sw.js', {
            scope: '/',
            updateViaCache: 'none',
          });
          const registration = await waitForActiveServiceWorker(rawReg);
          if ('PushManager' in window) {
            const existingSub = await registration.pushManager.getSubscription();
            if (!cancelled && existingSub) {
              setPushSubscribed(true);
            }
          }
        } catch {
          // ignore SW error in unsupported contexts
        }
      }

      const savedPref = window.localStorage.getItem(
        `agsch_pwa_sharing_${participant.id}`
      );
      if (savedPref !== 'false' && !cancelled) {
        try {
          await registerPwaDevice(true, effectiveKey, {
            askNotificationPermission: false,
          });
        } catch {
          // ignore silent background auto-registration failure
        }
      }
    }

    void initPwa();

    return () => {
      cancelled = true;
    };
  }, [isNativeWebView, participant.id, registerPwaDevice]);

  // Handle ?geoRequest= query param, SW push messages, and 5s foreground polling
  useEffect(() => {
    if (isNativeWebView || typeof window === 'undefined') return;

    const triggerRequest = (
      reqId: string,
      requestedByName?: string | null,
      showFeedbackToast = false
    ) => {
      if (handledRequestsRef.current.has(reqId)) return;
      setPendingPrompt({ requestId: reqId, requestedByName });
      if (!autoAttemptedRequestsRef.current.has(reqId)) {
        autoAttemptedRequestsRef.current.add(reqId);
        void sendBrowserLocation(reqId, !showFeedbackToast);
      }
    };

    if (geoRequestFromUrl && !handledRequestsRef.current.has(geoRequestFromUrl)) {
      triggerRequest(geoRequestFromUrl, null, true);
    }

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; requestId?: string | null } | undefined;
      if (data?.type === 'AGSCH_PUSH_LOCATION_REQUEST' && data.requestId) {
        triggerRequest(data.requestId, null, false);
      } else if (data?.type === 'AGSCH_PUSH_LOCATION_REQUEST') {
        void sendBrowserLocation(null, true);
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    let timer: ReturnType<typeof setInterval> | null = null;
    const checkPending = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const deviceUid = getOrCreateWebDeviceUid();
        const res = await fetch(
          `/api/portal/location/pending?deviceUid=${encodeURIComponent(deviceUid)}`,
          { credentials: 'include', cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          pendingRequest?: {
            requestId: string;
            requestedByName?: string | null;
          } | null;
        };
        const reqId = data.pendingRequest?.requestId;
        if (reqId) {
          triggerRequest(reqId, data.pendingRequest?.requestedByName ?? null, false);
        }
      } catch {
        // ignore transient polling failure
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkPending();
      }
    };

    if (sharingEnabled) {
      void checkPending();
      timer = setInterval(() => void checkPending(), 5000);
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
      window.addEventListener('focus', handleVisibilityOrFocus);
    }

    return () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [
    isNativeWebView,
    geoRequestFromUrl,
    sharingEnabled,
    sendBrowserLocation,
  ]);

  const handleToggleSharingPwa = async () => {
    const next = !sharingEnabled;
    setTogglingSharing(true);
    try {
      let preGranted: NotificationPermission | undefined;
      if (
        next &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        preGranted = await Notification.requestPermission();
      }
      await registerPwaDevice(next, vapidPublicKey, {
        preGrantedNotificationPermission: preGranted,
        askNotificationPermission: false,
      });
      if (next) {
        await sendBrowserLocation(pendingPrompt?.requestId ?? null, false);
        toast.success('Ubicación compartida activada para este dispositivo');
      } else {
        toast.info('Compartir ubicación pausado en este dispositivo');
      }
    } catch (err: unknown) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar la preferencia de ubicación'
      );
    } finally {
      setTogglingSharing(false);
    }
  };

  const handleEnablePushPwa = async () => {
    setEnablingPush(true);
    try {
      let preGranted: NotificationPermission | undefined;
      if (typeof window !== 'undefined' && 'Notification' in window) {
        preGranted =
          Notification.permission === 'default'
            ? await Notification.requestPermission()
            : Notification.permission;
      }
      await registerPwaDevice(true, vapidPublicKey, {
        preGrantedNotificationPermission: preGranted,
        askNotificationPermission: false,
      });
      if (preGranted === 'granted') {
        toast.success('Notificaciones Push activadas en este dispositivo');
      } else if (preGranted === 'denied') {
        toast.error(
          'Debes permitir notificaciones en la configuración del navegador o teléfono.'
        );
      }
    } catch (err: unknown) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'No se pudieron activar las notificaciones Push'
      );
    } finally {
      setEnablingPush(false);
    }
  };

  const handleInstallPwa = async () => {
    if (!installPromptEvent) return;
    await installPromptEvent.prompt();
    const choice = await installPromptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPromptEvent(null);
      setInstalledManually(true);
    }
  };

  if (!renderCard && !pendingPrompt) {
    return null;
  }

  const activeSharing = isNativeWebView
    ? Boolean(nativeStatus?.sharingEnabled)
    : sharingEnabled;

  return (
    <div className="mb-6 space-y-3">
      {pendingPrompt && (
        <div className="bg-[#FFFBF0] border-2 border-[#FEB135] rounded-3xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#001558] text-[#FEB135] flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div className="space-y-0.5 text-xs">
              <p className="font-black text-[#001558] text-sm">
                Solicitud urgente de ubicación
              </p>
              <p className="text-slate-700 leading-relaxed">
                {pendingPrompt.requestedByName
                  ? `${pendingPrompt.requestedByName} solicita`
                  : 'El equipo organizador solicita'}{' '}
                tus coordenadas actuales ahora.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={sendingLocation}
            onClick={() =>
              isNativeWebView
                ? postToNativeWebView({ type: 'PORTAL_TRIGGER_NATIVE_SHARE' })
                : void sendBrowserLocation(pendingPrompt.requestId, false)
            }
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-black cursor-pointer shadow-xs shrink-0 disabled:opacity-60"
          >
            {sendingLocation ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FEB135]" />
            ) : (
              <Navigation className="w-3.5 h-3.5 text-[#FEB135]" />
            )}
            Compartir mi ubicación ahora
          </button>
        </div>
      )}

      {renderCard && (
        <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#EEF2FF] border border-[#001558]/15 text-[#001558] flex items-center justify-center shrink-0">
                <MapPin className="w-5 h-5 text-[#001558]" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm font-black text-[#001558] uppercase tracking-wider">
                    Ubicación del Participante
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                      activeSharing
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {activeSharing ? (
                      <>
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        Compartir Activo
                      </>
                    ) : (
                      <>
                        <WifiOff className="w-3 h-3 text-slate-500" />
                        Pausado
                      </>
                    )}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  {isNativeWebView
                    ? 'Conectado a la app nativa Portal AGSCH (soporta solicitudes on-demand del equipo del contingente).'
                    : 'Comparte tu ubicación con el equipo organizador cuando la soliciten o de forma manual.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isNativeWebView ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      postToNativeWebView({ type: 'PORTAL_OPEN_NATIVE_LOCATION_SETTINGS' })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#001558] text-xs font-bold cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#FEB135]" />
                    Configurar GPS App
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      postToNativeWebView({ type: 'PORTAL_TRIGGER_NATIVE_SHARE' })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-black cursor-pointer shadow-xs"
                  >
                    <Navigation className="w-3.5 h-3.5 text-[#FEB135]" />
                    Compartir Ubicación Ahora
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={togglingSharing}
                    onClick={() => void handleToggleSharingPwa()}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors disabled:opacity-60 ${
                      sharingEnabled
                        ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-900'
                        : 'bg-white hover:bg-slate-50 border-slate-300 text-[#001558]'
                    }`}
                  >
                    {togglingSharing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Smartphone className="w-3.5 h-3.5" />
                    )}
                    {sharingEnabled ? 'Desactivar GPS' : 'Activar Ubicación'}
                  </button>

                  {sharingEnabled && !pushSubscribed && vapidPublicKey && (
                    <button
                      type="button"
                      disabled={enablingPush}
                      onClick={() => void handleEnablePushPwa()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FFFBF0] hover:bg-[#FFF8E1] border border-[#FEB135] text-[#001558] text-xs font-black cursor-pointer disabled:opacity-60"
                    >
                      {enablingPush ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <BellRing className="w-3.5 h-3.5 text-[#FEB135]" />
                      )}
                      Activar Push
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={sendingLocation}
                    onClick={() =>
                      void sendBrowserLocation(pendingPrompt?.requestId ?? null, false)
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-black cursor-pointer shadow-xs disabled:opacity-60"
                  >
                    {sendingLocation ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FEB135]" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 text-[#FEB135]" />
                    )}
                    Enviar Ubicación Ahora
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="bg-[#F5F6F8] border border-slate-200 rounded-2xl p-3.5">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">
                Últimas Coordenadas
              </span>
              <span className="font-mono font-bold text-[#001558] text-xs mt-0.5 block">
                {lastCoords
                  ? `${lastCoords.lat.toFixed(5)}, ${lastCoords.lon.toFixed(5)}`
                  : 'No compartida aún'}
              </span>
            </div>

            <div className="bg-[#F5F6F8] border border-slate-200 rounded-2xl p-3.5">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">
                Última Actualización
              </span>
              <span className="font-bold text-slate-800 text-xs mt-0.5 block">
                {lastUpdatedLabel}
              </span>
            </div>

            <div className="bg-[#F5F6F8] border border-slate-200 rounded-2xl p-3.5">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">
                Canal On-Demand
              </span>
              <span className="font-bold text-slate-800 text-xs mt-0.5 block">
                {isNativeWebView
                  ? nativeStatus?.permissionLevel === 'ALWAYS'
                    ? 'App Nativa (Segundo plano)'
                    : nativeStatus?.pushReady
                      ? 'App Nativa (Push + App abierta)'
                      : 'App Nativa vinculada'
                  : pushSubscribed
                    ? 'PWA + Push Activo'
                    : deviceRegistered && sharingEnabled
                      ? geoPermission === 'denied'
                        ? 'GPS bloqueado en navegador'
                        : 'PWA vinculada (App abierta)'
                      : sharingEnabled
                        ? 'Vinculando dispositivo...'
                        : 'Inactivo'}
              </span>
            </div>
          </div>

          {!isNativeWebView && (geoPermission === 'denied' || pushDiagnostic) && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 flex items-start gap-2.5 text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                {geoPermission === 'denied' && (
                  <p className="font-bold">
                    Permiso GPS denegado: habilita Ubicación para este sitio en la configuración de tu navegador o teléfono y vuelve a tocar &quot;Enviar Ubicación Ahora&quot;.
                  </p>
                )}
                {pushDiagnostic && <p className="text-[11px]">{pushDiagnostic}</p>}
              </div>
            </div>
          )}

          {!isNativeWebView && !isStandalone && !installedManually && (
            <div className="bg-[#FFFBF0] border border-[#FEB135]/70 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-black text-[#001558]">
                  Instala el Portal AGSCH en tu pantalla de inicio
                </p>
                <p className="text-slate-700 text-[11px]">
                  {isIos
                    ? 'En Safari iOS toca el botón Compartir (⎋) y selecciona "Agregar a pantalla de inicio" para recibir notificaciones.'
                    : 'Instala la app web para acceder en un toque y recibir avisos de ubicación del contingente.'}
                </p>
              </div>
              {installPromptEvent && (
                <button
                  type="button"
                  onClick={() => void handleInstallPwa()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FEB135] hover:bg-[#e59c22] text-[#001558] font-black text-xs cursor-pointer shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Instalar App
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
