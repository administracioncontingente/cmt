'use client';

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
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
const emptySubscribe = () => () => {};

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
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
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
          error?: string;
        };

        if (!res.ok || !data.success) {
          throw new Error(data.error || 'No se pudo enviar la ubicación');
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
        }
        await onLocationUpdatedRef.current?.();
        return true;
      } catch (err: unknown) {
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
    [isNativeWebView, toast]
  );

  const registerPwaDevice = useCallback(
    async (enabled: boolean, vapidKey: string | null) => {
      if (isNativeWebView || typeof window === 'undefined') return;
      const deviceUid = getOrCreateWebDeviceUid();
      let subJson: PushSubscriptionJSON | null = null;

      if (enabled && 'serviceWorker' in navigator && 'PushManager' in window) {
        try {
          const registration = await navigator.serviceWorker.register('/sw.js', {
            scope: '/',
            updateViaCache: 'none',
          });
          let sub = await registration.pushManager.getSubscription();
          if (!sub && vapidKey && 'Notification' in window) {
            const perm =
              Notification.permission === 'default'
                ? await Notification.requestPermission()
                : Notification.permission;
            if (perm === 'granted') {
              sub = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(vapidKey),
              });
            }
          }
          if (sub) {
            subJson = sub.toJSON();
            setPushSubscribed(true);
          }
        } catch {
          // Push optional in PWA; polling still works
        }
      }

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

      if (res.ok) {
        setSharingEnabled(enabled);
        window.localStorage.setItem(
          `agsch_pwa_sharing_${participant.id}`,
          enabled ? 'true' : 'false'
        );
      }
    },
    [isNativeWebView, participant.id]
  );

  // Initialize PWA service worker & VAPID config
  useEffect(() => {
    if (isNativeWebView || typeof window === 'undefined') return;
    let cancelled = false;

    async function initPwa() {
      let key: string | null = null;
      try {
        const res = await fetch('/api/portal/config');
        if (res.ok) {
          const cfg = (await res.json()) as { vapidPublicKey?: string | null };
          key = cfg.vapidPublicKey ?? null;
          if (!cancelled) setVapidPublicKey(key);
        }
      } catch {
        // ignore config fetch error
      }

      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.register('/sw.js', {
            scope: '/',
            updateViaCache: 'none',
          });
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
      if (savedPref === 'true' && !cancelled) {
        setSharingEnabled(true);
        await registerPwaDevice(true, key);
      }
    }

    void initPwa();

    return () => {
      cancelled = true;
    };
  }, [isNativeWebView, participant.id, registerPwaDevice]);

  // Handle ?geoRequest= query param or SW push messages + foreground polling in PWA
  useEffect(() => {
    if (isNativeWebView || typeof window === 'undefined') return;

    if (
      geoRequestFromUrl &&
      !handledRequestsRef.current.has(geoRequestFromUrl)
    ) {
      handledRequestsRef.current.add(geoRequestFromUrl);
      void sendBrowserLocation(geoRequestFromUrl, false);
    }

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; requestId?: string | null } | undefined;
      if (data?.type === 'AGSCH_PUSH_LOCATION_REQUEST') {
        const reqId = data.requestId || 'sw-push';
        if (!handledRequestsRef.current.has(reqId)) {
          handledRequestsRef.current.add(reqId);
          void sendBrowserLocation(data.requestId || null, true);
        }
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    let timer: ReturnType<typeof setInterval> | null = null;
    if (sharingEnabled) {
      const checkPending = async () => {
        if (document.visibilityState !== 'visible') return;
        try {
          const deviceUid = getOrCreateWebDeviceUid();
          const res = await fetch(
            `/api/portal/location/pending?deviceUid=${encodeURIComponent(deviceUid)}`,
            { credentials: 'include' }
          );
          if (!res.ok) return;
          const data = (await res.json()) as {
            pendingRequest?: { requestId: string } | null;
          };
          const reqId = data.pendingRequest?.requestId;
          if (reqId && !handledRequestsRef.current.has(reqId)) {
            handledRequestsRef.current.add(reqId);
            await sendBrowserLocation(reqId, true);
          }
        } catch {
          // ignore transient polling failure
        }
      };

      void checkPending();
      timer = setInterval(() => void checkPending(), 10000);
    }

    return () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
      if (timer) clearInterval(timer);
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
      await registerPwaDevice(next, vapidPublicKey);
      if (next) {
        await sendBrowserLocation(null, false);
        toast.success('Ubicación compartida activada para este dispositivo');
      } else {
        toast.info('Compartir ubicación pausado en este dispositivo');
      }
    } catch {
      toast.error('No se pudo actualizar la preferencia de ubicación');
    } finally {
      setTogglingSharing(false);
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

  if (!renderCard) {
    return null;
  }

  const activeSharing = isNativeWebView
    ? Boolean(nativeStatus?.sharingEnabled)
    : sharingEnabled;

  return (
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

              <button
                type="button"
                disabled={sendingLocation}
                onClick={() => void sendBrowserLocation(null, false)}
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
                ? 'PWA + Notificaciones Push'
                : sharingEnabled
                  ? 'Navegador (App abierta)'
                  : 'Inactivo'}
          </span>
        </div>
      </div>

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
  );
}
