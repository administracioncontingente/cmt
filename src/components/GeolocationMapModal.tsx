'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { setOptions, importLibrary } from '@googlemaps/js-api-loader';
import { MarkerClusterer } from '@googlemaps/markerclusterer';
import 'leaflet/dist/leaflet.css';
import type * as LeafletNS from 'leaflet';
import Supercluster, { type PointFeature } from 'supercluster';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Clock,
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  User,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { useToast } from '@/components/ui/ToastProvider';
import { getRoleBadgeInfo } from '@/lib/roles';
import { formatParticipantDisplayName } from '@/lib/participantName';
import type {
  CreateLocationRequestResponseDTO,
  GeolocationMapParticipantDTO,
  GeolocationMapResponseDTO,
  LocationRequestSummaryDTO,
} from '@/types/domain';

export interface GeolocationFiltersInput {
  search: string;
  role: string;
  status: string;
  health: string;
  medical: string;
}

export interface GeolocationMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  filters: GeolocationFiltersInput;
  initialParticipantId?: string | null;
  autoRequest?: boolean;
  onSelectParticipant?: (participantId: string) => void;
  onLocationsUpdated?: () => void;
}

type SideTabFilter = 'ALL' | 'ON_MAP' | 'RESPONDED' | 'PENDING' | 'NO_APP';

let googleMapsOptionsSet = false;
const GOOGLE_MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || '';
const LARGE_REQUEST_CONFIRM_THRESHOLD = 250;

function getRelativeTimeLabel(ts?: string | Date | null): string {
  if (!ts) return 'Sin ubicación';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return 'Fecha inválida';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return `hace ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `hace ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `hace ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  return `hace ${diffDays} d`;
}

function getPinColor(p: GeolocationMapParticipantDTO): {
  fill: string;
  stroke: string;
  label: string;
} {
  if (p.targetStatus === 'RESPONDED') {
    return { fill: '#059669', stroke: '#ffffff', label: 'Actualizado ahora' };
  }
  if (p.timestamp) {
    const ageMs = Date.now() - new Date(p.timestamp).getTime();
    if (ageMs >= 0 && ageMs < 15 * 60 * 1000) {
      return { fill: '#059669', stroke: '#ffffff', label: 'Reciente (<15 min)' };
    }
    if (ageMs >= 0 && ageMs < 24 * 60 * 60 * 1000) {
      return { fill: '#001558', stroke: '#FEB135', label: 'Últimas 24h' };
    }
  }
  return { fill: '#64748b', stroke: '#ffffff', label: 'Histórico (>24h)' };
}

function formatFullTimestamp(ts?: string | Date | null): string {
  if (!ts) return 'Sin registro';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Sin registro';
  return d.toLocaleString('es-CL', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function buildQueryParams(
  filters: GeolocationFiltersInput,
  initialParticipantId?: string | null,
  requestId?: string | null
): URLSearchParams {
  const params = new URLSearchParams();
  if (initialParticipantId) {
    params.set('participantId', initialParticipantId);
  } else {
    if (filters.search) params.set('search', filters.search);
    if (filters.role && filters.role !== 'ALL') params.set('role', filters.role);
    if (filters.status && filters.status !== 'ALL') params.set('status', filters.status);
    if (filters.health && filters.health !== 'ALL') params.set('health', filters.health);
    if (filters.medical && filters.medical !== 'ALL') params.set('medical', filters.medical);
  }
  if (requestId) params.set('requestId', requestId);
  return params;
}

export function GeolocationMapModal({
  isOpen,
  onClose,
  filters,
  initialParticipantId = null,
  autoRequest = false,
  onSelectParticipant,
  onLocationsUpdated,
}: GeolocationMapModalProps) {
  const { toast } = useToast();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const osmContainerRef = useRef<HTMLDivElement>(null);

  const mapInstanceRef = useRef<google.maps.Map | null>(null);
  const clustererRef = useRef<MarkerClusterer | null>(null);
  const markersByParticipantRef = useRef<Map<string, google.maps.Marker>>(new Map());
  const markerCtorRef = useRef<typeof google.maps.Marker | null>(null);
  const latLngBoundsCtorRef = useRef<typeof google.maps.LatLngBounds | null>(null);
  const infoWindowRef = useRef<google.maps.InfoWindow | null>(null);

  const leafletLibRef = useRef<typeof LeafletNS | null>(null);
  const leafletMapRef = useRef<LeafletNS.Map | null>(null);
  const leafletLayerGroupRef = useRef<LeafletNS.LayerGroup | null>(null);
  const leafletClusterRef = useRef<Supercluster<{ participantId: string }> | null>(null);
  const leafletParticipantByIdRef = useRef<Map<string, GeolocationMapParticipantDTO>>(new Map());

  const hasAutoFittedRef = useRef(false);
  const prevRespondedRef = useRef<number>(0);

  useDialogA11y({ isOpen, onClose, containerRef: dialogRef });

  const [mapData, setMapData] = useState<GeolocationMapResponseDTO | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [pendingLargeConfirm, setPendingLargeConfirm] = useState(false);
  const [sideTab, setSideTab] = useState<SideTabFilter>('ALL');
  const [sideSearch, setSideSearch] = useState('');
  const [mapEngine, setMapEngine] = useState<'google' | 'osm'>(() =>
    GOOGLE_MAPS_API_KEY ? 'google' : 'osm'
  );
  const [googleFallbackNotice, setGoogleFallbackNotice] = useState<string | null>(null);
  const [mapsReady, setMapsReady] = useState(false);
  const [osmReady, setOsmReady] = useState(false);
  const [requestingSingleId, setRequestingSingleId] = useState<string | null>(null);
  const [isLivePolling, setIsLivePolling] = useState(false);

  const onLocationsUpdatedRef = useRef(onLocationsUpdated);
  const onSelectParticipantRef = useRef(onSelectParticipant);
  useEffect(() => {
    onLocationsUpdatedRef.current = onLocationsUpdated;
  }, [onLocationsUpdated]);
  useEffect(() => {
    onSelectParticipantRef.current = onSelectParticipant;
  }, [onSelectParticipant]);

  const fetchMapState = useCallback(
    async (reqIdOverride?: string | null): Promise<GeolocationMapResponseDTO | null> => {
      const targetReqId = reqIdOverride !== undefined ? reqIdOverride : activeRequestId;
      const params = buildQueryParams(filters, initialParticipantId, targetReqId);
      const res = await fetch(`/api/geolocation/map?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'No se pudo cargar el mapa de ubicaciones');
      }
      const data = (await res.json()) as GeolocationMapResponseDTO;
      setMapData(data);
      setIsLivePolling(
        Boolean(
          data.activeRequest &&
            data.activeRequest.pendingCount > 0 &&
            new Date(data.activeRequest.expiresAt).getTime() > Date.now()
        )
      );
      if (data.activeRequest?.id) {
        setActiveRequestId(data.activeRequest.id);
        const nextResponded = data.activeRequest.respondedCount;
        if (nextResponded > prevRespondedRef.current) {
          prevRespondedRef.current = nextResponded;
          onLocationsUpdatedRef.current?.();
        }
      }
      return data;
    },
    [filters, initialParticipantId, activeRequestId]
  );

  const triggerLocationRequest = useCallback(
    async (options?: {
      participantId?: string;
      mode?: 'SILENT_FIRST' | 'VISIBLE_PUSH';
    }): Promise<LocationRequestSummaryDTO | null> => {
      const isSingle = Boolean(options?.participantId);
      if (isSingle) {
        setRequestingSingleId(options?.participantId || null);
      } else {
        setRequesting(true);
      }

      try {
        const res = await fetch('/api/geolocation/requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(options?.participantId
              ? { participantIds: [options.participantId] }
              : { filters }),
            mode: options?.mode || 'SILENT_FIRST',
          }),
        });
        const data = (await res.json().catch(() => ({}))) as CreateLocationRequestResponseDTO & {
          error?: string;
        };
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'No se pudo enviar la solicitud de ubicación');
        }

        setPendingLargeConfirm(false);
        setActiveRequestId(data.request.id);
        prevRespondedRef.current = data.request.respondedCount;
        await fetchMapState(data.request.id);

        if (data.request.linkedTargets === 0) {
          toast.info(
            'Ninguno de los participantes seleccionados tiene la app vinculada con ubicación habilitada.'
          );
        } else {
          toast.success(
            `Solicitud enviada a ${data.request.linkedTargets} dispositivo(s) vinculado(s).`
          );
        }

        return data.request;
      } catch (err: unknown) {
        toast.error(
          err instanceof Error
            ? err.message
            : 'Error al solicitar geolocalización'
        );
        return null;
      } finally {
        setRequesting(false);
        setRequestingSingleId(null);
      }
    },
    [filters, fetchMapState, toast]
  );

  const handleEscalateVisiblePush = async (participantId?: string) => {
    if (!mapData?.activeRequest?.id) return;
    try {
      setEscalating(true);
      const res = await fetch(
        `/api/geolocation/requests/${encodeURIComponent(mapData.activeRequest.id)}/escalate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(participantId ? { participantId } : {}),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        escalatedCount?: number;
        error?: string;
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudo enviar notificación visible');
      }
      toast.success(
        `Notificación visible enviada a ${data.escalatedCount ?? 0} participante(s) pendiente(s).`
      );
      await fetchMapState(mapData.activeRequest.id);
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : 'Error al enviar notificación visible'
      );
    } finally {
      setEscalating(false);
    }
  };

  // Initial load & optional auto-request
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    hasAutoFittedRef.current = false;
    prevRespondedRef.current = 0;

    async function init() {
      setLoading(true);
      try {
        const data = await fetchMapState(null);
        if (cancelled || !data) return;

        if (autoRequest) {
          if (initialParticipantId) {
            await triggerLocationRequest({
              participantId: initialParticipantId,
              mode: 'SILENT_FIRST',
            });
          } else if (data.summary.totalFiltered > LARGE_REQUEST_CONFIRM_THRESHOLD) {
            setPendingLargeConfirm(true);
          } else if (data.summary.totalFiltered > 0) {
            await triggerLocationRequest({ mode: 'SILENT_FIRST' });
          }
        }
      } catch (err: unknown) {
        if (!cancelled) {
          toast.error(
            err instanceof Error ? err.message : 'Error cargando geolocalización'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void init();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialParticipantId, autoRequest]);

  // Live 3-second polling while an active request still has PENDING targets
  useEffect(() => {
    if (!isOpen || !mapData?.activeRequest) return;
    const req = mapData.activeRequest;
    const msRemaining = new Date(req.expiresAt).getTime() - Date.now();
    if (msRemaining <= 0 || req.pendingCount <= 0) {
      return;
    }

    const timer = setInterval(() => {
      void fetchMapState(req.id).catch(() => undefined);
    }, 3000);

    const expireTimer = setTimeout(() => {
      setIsLivePolling(false);
    }, msRemaining);

    return () => {
      clearInterval(timer);
      clearTimeout(expireTimer);
    };
  }, [isOpen, mapData?.activeRequest, fetchMapState]);

  const buildParticipantPopupElement = useCallback(
    (p: GeolocationMapParticipantDTO): HTMLDivElement => {
      const pinMeta = getPinColor(p);
      const roleInfo = getRoleBadgeInfo(p.contingentRole);

      const container = document.createElement('div');
      container.style.fontFamily = 'system-ui, -apple-system, sans-serif';
      container.style.minWidth = '230px';
      container.style.maxWidth = '290px';
      container.style.color = '#1e293b';

      const header = document.createElement('div');
      header.style.fontWeight = '800';
      header.style.fontSize = '14px';
      header.style.color = '#001558';
      header.textContent = formatParticipantDisplayName(p);
      container.appendChild(header);

      const sub = document.createElement('div');
      sub.style.fontSize = '11px';
      sub.style.color = '#475569';
      sub.style.marginTop = '2px';
      sub.textContent = [p.cupoCode, roleInfo.label, p.rut].filter(Boolean).join(' • ');
      container.appendChild(sub);

      if (p.unitName || p.patrolName || p.scoutGroup) {
        const org = document.createElement('div');
        org.style.fontSize = '11px';
        org.style.marginTop = '6px';
        org.style.padding = '6px 8px';
        org.style.backgroundColor = '#F5F6F8';
        org.style.borderRadius = '8px';
        org.textContent = [
          p.unitName ? `Unidad: ${p.unitName}` : null,
          p.patrolName ? `Patrulla: ${p.patrolName}` : null,
          p.scoutGroup ? `Grupo: ${p.scoutGroup}` : null,
        ]
          .filter(Boolean)
          .join(' | ');
        container.appendChild(org);
      }

      const coordsDiv = document.createElement('div');
      coordsDiv.style.fontSize = '11px';
      coordsDiv.style.marginTop = '8px';
      coordsDiv.style.lineHeight = '1.45';
      const coordsStrong = document.createElement('div');
      coordsStrong.style.fontFamily = 'monospace';
      coordsStrong.style.fontWeight = '700';
      coordsStrong.style.color = '#001558';
      coordsStrong.textContent =
        p.lat !== null && p.lon !== null
          ? `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`
          : 'Sin coordenadas';
      coordsDiv.appendChild(coordsStrong);

      const tsLine = document.createElement('div');
      tsLine.style.color = '#64748b';
      tsLine.textContent = `${formatFullTimestamp(p.timestamp)} (${getRelativeTimeLabel(p.timestamp)}) • ${pinMeta.label}`;
      coordsDiv.appendChild(tsLine);
      container.appendChild(coordsDiv);

      if (p.phone) {
        const phoneWrap = document.createElement('div');
        phoneWrap.style.marginTop = '6px';
        const phoneLink = document.createElement('a');
        phoneLink.href = `tel:${p.phone.replace(/\s+/g, '')}`;
        phoneLink.style.fontSize = '11px';
        phoneLink.style.fontWeight = '700';
        phoneLink.style.color = '#001558';
        phoneLink.style.textDecoration = 'underline';
        phoneLink.textContent = `Tel: ${p.phone}`;
        phoneWrap.appendChild(phoneLink);
        container.appendChild(phoneWrap);
      }

      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.flexWrap = 'wrap';
      actions.style.gap = '6px';
      actions.style.marginTop = '10px';

      const reqBtn = document.createElement('button');
      reqBtn.type = 'button';
      reqBtn.textContent = 'Solicitar ubicación';
      reqBtn.style.backgroundColor = '#001558';
      reqBtn.style.color = '#ffffff';
      reqBtn.style.border = 'none';
      reqBtn.style.borderRadius = '6px';
      reqBtn.style.padding = '5px 8px';
      reqBtn.style.fontSize = '11px';
      reqBtn.style.fontWeight = '700';
      reqBtn.style.cursor = 'pointer';
      reqBtn.addEventListener('click', () => {
        void triggerLocationRequest({ participantId: p.id, mode: 'VISIBLE_PUSH' });
      });
      actions.appendChild(reqBtn);

      if (p.lat !== null && p.lon !== null) {
        const gmapsLink = document.createElement('a');
        gmapsLink.href = `https://www.google.com/maps?q=${encodeURIComponent(`${p.lat},${p.lon}`)}`;
        gmapsLink.target = '_blank';
        gmapsLink.rel = 'noopener noreferrer';
        gmapsLink.textContent = 'Google Maps ↗';
        gmapsLink.style.backgroundColor = '#FFF8E1';
        gmapsLink.style.color = '#001558';
        gmapsLink.style.border = '1px solid #FEB135';
        gmapsLink.style.borderRadius = '6px';
        gmapsLink.style.padding = '5px 8px';
        gmapsLink.style.fontSize = '11px';
        gmapsLink.style.fontWeight = '700';
        gmapsLink.style.textDecoration = 'none';
        actions.appendChild(gmapsLink);
      }

      if (onSelectParticipantRef.current) {
        const detailBtn = document.createElement('button');
        detailBtn.type = 'button';
        detailBtn.textContent = 'Ver ficha';
        detailBtn.style.backgroundColor = '#f1f5f9';
        detailBtn.style.color = '#0f172a';
        detailBtn.style.border = '1px solid #cbd5e1';
        detailBtn.style.borderRadius = '6px';
        detailBtn.style.padding = '5px 8px';
        detailBtn.style.fontSize = '11px';
        detailBtn.style.fontWeight = '700';
        detailBtn.style.cursor = 'pointer';
        detailBtn.addEventListener('click', () => {
          onSelectParticipantRef.current?.(p.id);
        });
        actions.appendChild(detailBtn);
      }

      container.appendChild(actions);
      return container;
    },
    [triggerLocationRequest]
  );

  const openParticipantInfoWindow = useCallback(
    (p: GeolocationMapParticipantDTO, marker: google.maps.Marker) => {
      const map = mapInstanceRef.current;
      const infoWindow = infoWindowRef.current;
      if (!map || !infoWindow) return;

      infoWindow.setContent(buildParticipantPopupElement(p));
      infoWindow.open({ map, anchor: marker });
    },
    [buildParticipantPopupElement]
  );

  const fitAllMarkers = useCallback(() => {
    if (mapEngine === 'osm') {
      const L = leafletLibRef.current;
      const map = leafletMapRef.current;
      if (!L || !map) return;

      const coords: Array<[number, number]> = [];
      leafletParticipantByIdRef.current.forEach((p) => {
        if (
          typeof p.lat === 'number' &&
          Number.isFinite(p.lat) &&
          typeof p.lon === 'number' &&
          Number.isFinite(p.lon)
        ) {
          coords.push([p.lat, p.lon]);
        }
      });

      if (coords.length === 1) {
        map.setView(coords[0], 16, { animate: true });
      } else if (coords.length > 1) {
        map.fitBounds(L.latLngBounds(coords), { padding: [48, 48], maxZoom: 16 });
      }
      return;
    }

    const map = mapInstanceRef.current;
    const BoundsCtor = latLngBoundsCtorRef.current;
    if (!map || !BoundsCtor || markersByParticipantRef.current.size === 0) return;

    const bounds = new BoundsCtor();
    let count = 0;
    markersByParticipantRef.current.forEach((marker) => {
      const pos = marker.getPosition();
      if (pos) {
        bounds.extend(pos);
        count += 1;
      }
    });

    if (count === 1) {
      const first = markersByParticipantRef.current.values().next().value;
      const pos = first?.getPosition();
      if (pos) {
        map.panTo(pos);
        map.setZoom(16);
      }
    } else if (count > 1) {
      map.fitBounds(bounds, 48);
    }
  }, [mapEngine]);

  // Initialize Google Maps instance when API Key is available
  useEffect(() => {
    if (!isOpen || mapEngine !== 'google' || !GOOGLE_MAPS_API_KEY || !mapContainerRef.current) {
      return;
    }
    let cancelled = false;
    const markersMap = markersByParticipantRef.current;
    const win = window as Window & { gm_authFailure?: () => void };
    const prevAuthFailure = win.gm_authFailure;

    win.gm_authFailure = () => {
      if (!cancelled) {
        setGoogleFallbackNotice(
          'Google Maps requirió autorización/facturación; usando OpenStreetMap gratuito.'
        );
        setMapEngine('osm');
      }
    };

    async function initGoogleMaps() {
      try {
        if (!googleMapsOptionsSet) {
          setOptions({ key: GOOGLE_MAPS_API_KEY, v: 'weekly' });
          googleMapsOptionsSet = true;
        }
        const [mapsLib, markerLib, coreLib] = await Promise.all([
          importLibrary('maps'),
          importLibrary('marker'),
          importLibrary('core'),
        ]);
        if (cancelled || !mapContainerRef.current) return;

        const map = new mapsLib.Map(mapContainerRef.current, {
          center: { lat: -33.4489, lng: -70.6693 }, // Santiago default
          zoom: 5,
          mapTypeControl: true,
          streetViewControl: false,
          fullscreenControl: true,
        });

        markerCtorRef.current = markerLib.Marker;
        latLngBoundsCtorRef.current = coreLib.LatLngBounds;
        mapInstanceRef.current = map;
        infoWindowRef.current = new mapsLib.InfoWindow();
        clustererRef.current = new MarkerClusterer({ map });
        setMapsReady(true);
      } catch (err: unknown) {
        if (!cancelled) {
          setGoogleFallbackNotice(
            err instanceof Error
              ? `Google Maps no disponible (${err.message}); usando OpenStreetMap gratuito.`
              : 'Google Maps no disponible; usando OpenStreetMap gratuito.'
          );
          setMapEngine('osm');
        }
      }
    }

    void initGoogleMaps();

    return () => {
      cancelled = true;
      win.gm_authFailure = prevAuthFailure;
      clustererRef.current?.clearMarkers();
      clustererRef.current = null;
      infoWindowRef.current?.close();
      infoWindowRef.current = null;
      markersMap.clear();
      markerCtorRef.current = null;
      latLngBoundsCtorRef.current = null;
      mapInstanceRef.current = null;
      setMapsReady(false);
    };
  }, [isOpen, mapEngine]);

  // Sync Google Maps markers whenever participants coordinates update
  useEffect(() => {
    const MarkerCtor = markerCtorRef.current;
    if (
      mapEngine !== 'google' ||
      !mapsReady ||
      !mapInstanceRef.current ||
      !clustererRef.current ||
      !MarkerCtor ||
      !mapData
    ) {
      return;
    }

    const clusterer = clustererRef.current;
    clusterer.clearMarkers(true);
    markersByParticipantRef.current.clear();

    const newMarkers: google.maps.Marker[] = [];

    for (const p of mapData.participants) {
      if (
        typeof p.lat !== 'number' ||
        !Number.isFinite(p.lat) ||
        typeof p.lon !== 'number' ||
        !Number.isFinite(p.lon)
      ) {
        continue;
      }

      const pinColor = getPinColor(p);
      const marker = new MarkerCtor({
        position: { lat: p.lat, lng: p.lon },
        title: formatParticipantDisplayName(p),
        icon: {
          path: google.maps.SymbolPath?.CIRCLE ?? 0,
          scale: 9,
          fillColor: pinColor.fill,
          fillOpacity: 1,
          strokeColor: pinColor.stroke,
          strokeWeight: 2.5,
        },
      });

      marker.addListener('click', () => {
        openParticipantInfoWindow(p, marker);
      });

      markersByParticipantRef.current.set(p.id, marker);
      newMarkers.push(marker);
    }

    if (newMarkers.length > 0) {
      clusterer.addMarkers(newMarkers);
    } else {
      clusterer.render();
    }

    if (!hasAutoFittedRef.current && newMarkers.length > 0) {
      hasAutoFittedRef.current = true;
      fitAllMarkers();
    }
  }, [mapEngine, mapsReady, mapData, openParticipantInfoWindow, fitAllMarkers]);

  // Initialize Leaflet + OpenStreetMap fallback instance
  useEffect(() => {
    if (!isOpen || mapEngine !== 'osm' || !osmContainerRef.current) return;
    let cancelled = false;
    let map: LeafletNS.Map | null = null;
    let layerGroup: LeafletNS.LayerGroup | null = null;
    const participantMap = leafletParticipantByIdRef.current;

    async function initOsmMap() {
      const leafletMod = await import('leaflet');
      const L = (leafletMod.default ?? leafletMod) as typeof LeafletNS;
      if (cancelled || !osmContainerRef.current) return;

      map = L.map(osmContainerRef.current, {
        center: [-33.4489, -70.6693],
        zoom: 5,
        zoomControl: true,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
      }).addTo(map);

      layerGroup = L.layerGroup().addTo(map);
      leafletLibRef.current = L;
      leafletMapRef.current = map;
      leafletLayerGroupRef.current = layerGroup;

      requestAnimationFrame(() => {
        if (!cancelled) {
          map?.invalidateSize();
        }
      });

      setOsmReady(true);
    }

    void initOsmMap();

    return () => {
      cancelled = true;
      layerGroup?.clearLayers();
      map?.remove();
      leafletLayerGroupRef.current = null;
      leafletMapRef.current = null;
      leafletClusterRef.current = null;
      participantMap.clear();
      setOsmReady(false);
    };
  }, [isOpen, mapEngine]);

  // Sync OpenStreetMap clusters & markers whenever coordinates or viewport change
  useEffect(() => {
    const L = leafletLibRef.current;
    const map = leafletMapRef.current;
    const layerGroup = leafletLayerGroupRef.current;
    if (
      !osmReady ||
      mapEngine !== 'osm' ||
      !L ||
      !map ||
      !layerGroup ||
      !mapData
    ) {
      return;
    }

    const participantMap = leafletParticipantByIdRef.current;
    participantMap.clear();

    const features: Array<PointFeature<{ participantId: string }>> = [];
    let validCount = 0;

    for (const p of mapData.participants) {
      if (
        typeof p.lat !== 'number' ||
        !Number.isFinite(p.lat) ||
        typeof p.lon !== 'number' ||
        !Number.isFinite(p.lon)
      ) {
        continue;
      }
      validCount += 1;
      participantMap.set(p.id, p);
      features.push({
        type: 'Feature',
        properties: { participantId: p.id },
        geometry: {
          type: 'Point',
          coordinates: [p.lon, p.lat],
        },
      });
    }

    const clusterIndex = new Supercluster<{ participantId: string }>({
      radius: 55,
      maxZoom: 15,
    });
    clusterIndex.load(features);
    leafletClusterRef.current = clusterIndex;

    const renderOsmViewport = () => {
      const bounds = map.getBounds();
      const zoom = Math.round(map.getZoom());
      const bbox: [number, number, number, number] = [
        Math.max(-180, bounds.getWest()),
        Math.max(-90, bounds.getSouth()),
        Math.min(180, bounds.getEast()),
        Math.min(90, bounds.getNorth()),
      ];
      const clusters = clusterIndex.getClusters(bbox, zoom);
      layerGroup.clearLayers();

      for (const item of clusters) {
        const [lng, lat] = item.geometry.coordinates;
        if ('cluster' in item.properties && item.properties.cluster) {
          const clusterId = item.properties.cluster_id;
          const countLabel = String(
            item.properties.point_count_abbreviated ?? item.properties.point_count
          );
          const clusterMarker = L.marker([lat, lng], {
            icon: L.divIcon({
              className: '',
              html: `<div style="width:36px;height:36px;border-radius:9999px;background:#001558;color:#ffffff;border:2.5px solid #FEB135;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;box-shadow:0 2px 6px rgba(0,0,0,0.28);">${countLabel}</div>`,
              iconSize: [36, 36],
              iconAnchor: [18, 18],
            }),
          });
          clusterMarker.on('click', () => {
            const nextZoom = Math.min(
              clusterIndex.getClusterExpansionZoom(clusterId),
              17
            );
            map.setView([lat, lng], nextZoom, { animate: true });
          });
          clusterMarker.addTo(layerGroup);
          continue;
        }

        const participantId = item.properties.participantId;
        const p = participantMap.get(participantId);
        if (!p) continue;

        const pinColor = getPinColor(p);
        const pointMarker = L.circleMarker([lat, lng], {
          radius: 9,
          fillColor: pinColor.fill,
          fillOpacity: 1,
          color: pinColor.stroke,
          weight: 2.5,
        });
        pointMarker.bindPopup(() => buildParticipantPopupElement(p), {
          maxWidth: 310,
        });
        pointMarker.addTo(layerGroup);
      }
    };

    map.on('moveend zoomend', renderOsmViewport);
    renderOsmViewport();

    if (!hasAutoFittedRef.current && validCount > 0) {
      hasAutoFittedRef.current = true;
      fitAllMarkers();
    }

    return () => {
      map.off('moveend zoomend', renderOsmViewport);
    };
  }, [osmReady, mapEngine, mapData, buildParticipantPopupElement, fitAllMarkers]);

  const handleFocusParticipant = (p: GeolocationMapParticipantDTO) => {
    if (
      typeof p.lat !== 'number' ||
      !Number.isFinite(p.lat) ||
      typeof p.lon !== 'number' ||
      !Number.isFinite(p.lon)
    ) {
      return;
    }

    if (mapEngine === 'osm') {
      const L = leafletLibRef.current;
      const map = leafletMapRef.current;
      if (L && map) {
        map.setView([p.lat, p.lon], Math.max(map.getZoom(), 16), { animate: true });
        L.popup({ maxWidth: 310, offset: [0, -8] })
          .setLatLng([p.lat, p.lon])
          .setContent(buildParticipantPopupElement(p))
          .openOn(map);
      }
      return;
    }

    const marker = markersByParticipantRef.current.get(p.id);
    const map = mapInstanceRef.current;
    if (marker && map) {
      const pos = marker.getPosition();
      if (pos) {
        map.panTo(pos);
        if ((map.getZoom() ?? 0) < 15) {
          map.setZoom(16);
        }
      }
      openParticipantInfoWindow(p, marker);
    }
  };

  const filteredSideList = useMemo(() => {
    if (!mapData) return [];
    const term = sideSearch.trim().toLowerCase();
    return mapData.participants.filter((p) => {
      const hasCoords =
        typeof p.lat === 'number' &&
        Number.isFinite(p.lat) &&
        typeof p.lon === 'number' &&
        Number.isFinite(p.lon);

      if (sideTab === 'ON_MAP' && !hasCoords) return false;
      if (sideTab === 'RESPONDED' && p.targetStatus !== 'RESPONDED') return false;
      if (sideTab === 'PENDING' && p.targetStatus !== 'PENDING') return false;
      if (
        sideTab === 'NO_APP' &&
        p.targetStatus !== 'NO_APP' &&
        p.targetStatus !== 'SHARING_DISABLED' &&
        p.hasLinkedApp
      ) {
        return false;
      }

      if (!term) return true;
      const fullName = formatParticipantDisplayName(p).toLowerCase();
      return (
        fullName.includes(term) ||
        p.rut.toLowerCase().includes(term) ||
        (p.cupoCode || '').toLowerCase().includes(term) ||
        (p.unitName || '').toLowerCase().includes(term)
      );
    });
  }, [mapData, sideTab, sideSearch]);

  if (!isOpen) return null;

  const summary = mapData?.summary;
  const activeRequest = mapData?.activeRequest;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-7xl h-[92vh] bg-white border border-slate-200 border-t-4 border-t-[#001558] rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <header className="px-4 sm:px-6 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#EEF2FF] border border-[#001558]/20 text-[#001558] flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-base sm:text-lg font-black text-[#001558] truncate"
              >
                Mapa de Geolocalización On-Demand
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {mapData?.event?.name || 'Evento activo'} •{' '}
                {summary
                  ? `${summary.withLocation} en mapa de ${summary.totalFiltered} filtrados (${summary.withLinkedApp} con app)`
                  : 'Cargando participantes...'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {summary && summary.withLocation > 0 && (
              <button
                type="button"
                onClick={fitAllMarkers}
                className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-[#001558] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5 text-[#FEB135]" />
                Encuadrar
              </button>
            )}

            <button
              type="button"
              onClick={() => void fetchMapState()}
              disabled={loading}
              className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-[#001558] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>

            {activeRequest && activeRequest.pendingCount > 0 && (
              <button
                type="button"
                disabled={escalating}
                onClick={() => void handleEscalateVisiblePush()}
                className="px-3 py-2 rounded-xl bg-[#FFFBF0] hover:bg-[#FFF8E1] border border-[#FEB135] text-xs font-black text-[#001558] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {escalating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BellRing className="w-3.5 h-3.5 text-[#FEB135]" />
                )}
                Notificar pendientes ({activeRequest.pendingCount})
              </button>
            )}

            <button
              type="button"
              disabled={requesting || !summary || summary.totalFiltered === 0}
              onClick={() =>
                void triggerLocationRequest(
                  initialParticipantId
                    ? { participantId: initialParticipantId, mode: 'SILENT_FIRST' }
                    : { mode: 'SILENT_FIRST' }
                )
              }
              className="px-3.5 py-2 rounded-xl bg-[#001558] hover:bg-[#0b2370] text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
            >
              {requesting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FEB135]" />
              ) : (
                <Send className="w-3.5 h-3.5 text-[#FEB135]" />
              )}
              Solicitar ubicación ahora
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar mapa de geolocalización"
              className="p-2 rounded-xl text-slate-500 hover:text-[#001558] hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Large filter confirmation banner (> 250 participants) */}
        {pendingLargeConfirm && summary && (
          <div className="px-4 sm:px-6 py-3 bg-[#FFFBF0] border-b border-[#FEB135] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-start gap-2 text-[#001558] font-bold">
              <AlertCircle className="w-4 h-4 text-[#FEB135] shrink-0 mt-0.5" />
              <span>
                El filtro actual incluye <strong>{summary.totalFiltered}</strong> participantes (
                {summary.sharingEnabled} con app y GPS activos). Confirma para enviar la solicitud on-demand a todos ellos.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPendingLargeConfirm(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold cursor-pointer"
              >
                Solo ver mapa
              </button>
              <button
                type="button"
                disabled={requesting}
                onClick={() => void triggerLocationRequest({ mode: 'SILENT_FIRST' })}
                className="px-3.5 py-1.5 rounded-lg bg-[#001558] text-white font-black cursor-pointer"
              >
                Confirmar envío masivo
              </button>
            </div>
          </div>
        )}

        {/* Active Request Status Strip */}
        {activeRequest && (
          <div className="px-4 sm:px-6 py-2.5 bg-[#F5F6F8] border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-black text-[#001558] uppercase tracking-wider">
                Solicitud Activa:
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                ✓ {activeRequest.respondedCount} respondieron
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#FFF8E1] border border-[#FEB135] text-[#001558] font-bold">
                ⏳ {activeRequest.pendingCount} pendientes
              </span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 font-semibold">
                📵 {activeRequest.noAppCount} sin app
              </span>
              {activeRequest.sharingDisabledCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 font-semibold">
                  ⏸️ {activeRequest.sharingDisabledCount} GPS pausado
                </span>
              )}
              {activeRequest.pushFailedCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 font-semibold">
                  ⚠️ {activeRequest.pushFailedCount} push fallido
                </span>
              )}
            </div>
            <span className="text-slate-500 font-medium">
              {isLivePolling && activeRequest.pendingCount > 0
                ? 'Actualizando en vivo cada 3s...'
                : 'Seguimiento completado / expirado'}
            </span>
          </div>
        )}

        {/* Split body: Map (left) + Live Participants Panel (right) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
          {/* Map Area */}
          <div className="lg:col-span-8 relative min-h-[300px] bg-slate-100 border-b lg:border-b-0 lg:border-r border-slate-200 isolate overflow-hidden">
            {mapEngine === 'google' ? (
              <div ref={mapContainerRef} className="w-full h-full" />
            ) : (
              <div ref={osmContainerRef} className="w-full h-full" />
            )}

            {googleFallbackNotice && (
              <div className="absolute top-3 right-3 z-[1100] max-w-xs bg-white/95 backdrop-blur-xs border border-[#FEB135] rounded-xl px-3 py-1.5 shadow-sm flex items-center gap-2 text-[11px] font-semibold text-[#001558]">
                <span className="truncate">{googleFallbackNotice}</span>
                <button
                  type="button"
                  onClick={() => setGoogleFallbackNotice(null)}
                  aria-label="Ocultar aviso de mapa"
                  className="text-slate-400 hover:text-[#001558] shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Legend overlay */}
            <div className="absolute bottom-3 left-3 z-[1100] bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl px-3 py-2 shadow-sm flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-700 pointer-events-none">
              <span className="px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#001558] font-extrabold text-[10px]">
                {mapEngine === 'google' ? 'Google Maps' : 'OpenStreetMap'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#059669] inline-block" />
                Actualizado (&lt;15m)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#001558] border border-[#FEB135] inline-block" />
                Últimas 24h
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#64748b] inline-block" />
                &gt;24h
              </span>
            </div>
          </div>

          {/* Side Panel */}
          <aside className="lg:col-span-4 flex flex-col min-h-0 bg-white">
            <div className="p-3 border-b border-slate-200 space-y-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={sideSearch}
                  onChange={(e) => setSideSearch(e.target.value)}
                  placeholder="Filtrar en mapa por nombre, RUT, cupo..."
                  className="w-full pl-8 pr-3 py-1.5 bg-[#F5F6F8] border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:border-[#001558] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'ALL', label: 'Todos' },
                    { id: 'ON_MAP', label: 'En mapa' },
                    { id: 'RESPONDED', label: 'Respondieron' },
                    { id: 'PENDING', label: 'Pendientes' },
                    { id: 'NO_APP', label: 'Sin app' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSideTab(tab.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      sideTab === tab.id
                        ? 'bg-[#001558] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {loading && !mapData ? (
                <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                  <Loader2 className="w-6 h-6 animate-spin text-[#001558] mx-auto" />
                  <p>Cargando ubicaciones...</p>
                </div>
              ) : filteredSideList.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 space-y-1.5">
                  <Users className="w-6 h-6 text-slate-400 mx-auto" />
                  <p>No hay participantes en esta vista.</p>
                </div>
              ) : (
                filteredSideList.map((p) => {
                  const hasCoords =
                    typeof p.lat === 'number' &&
                    Number.isFinite(p.lat) &&
                    typeof p.lon === 'number' &&
                    Number.isFinite(p.lon);

                  return (
                    <div
                      key={p.id}
                      onClick={() => {
                        if (hasCoords) handleFocusParticipant(p);
                      }}
                      className={`p-3 space-y-1.5 transition-colors ${
                        hasCoords ? 'hover:bg-[#FFFBF0]/70 cursor-pointer' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-extrabold text-xs text-[#001558] truncate">
                              {formatParticipantDisplayName(p)}
                            </span>
                            {p.cupoCode && (
                              <span className="px-1.5 py-0.5 rounded bg-[#FFF8E1] border border-[#FEB135] text-[#001558] font-mono text-[9px] font-bold">
                                {p.cupoCode}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 truncate">
                            {p.unitName || p.scoutGroup || p.rut}
                            {p.patrolName ? ` • ${p.patrolName}` : ''}
                          </p>
                        </div>

                        <span className="shrink-0">
                          {p.targetStatus === 'RESPONDED' ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              OK
                            </span>
                          ) : p.targetStatus === 'PENDING' ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#FFF8E1] border border-[#FEB135] text-[#001558] text-[10px] font-bold">
                              <Clock className="w-2.5 h-2.5" />
                              Pend.
                            </span>
                          ) : !p.hasLinkedApp ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-medium">
                              <WifiOff className="w-2.5 h-2.5" />
                              Sin app
                            </span>
                          ) : !p.locationSharingEnabled ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-medium">
                              GPS off
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#EEF2FF] border border-[#001558]/15 text-[#001558] text-[10px] font-bold">
                              <Smartphone className="w-2.5 h-2.5" />
                              App
                            </span>
                          )}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        {hasCoords ? (
                          <span className="font-mono text-slate-700 truncate">
                            📍 {p.lat?.toFixed(4)}, {p.lon?.toFixed(4)} •{' '}
                            {getRelativeTimeLabel(p.timestamp)}
                          </span>
                        ) : (
                          <span className="text-slate-400">Sin ubicación registrada</span>
                        )}
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-1.5 pt-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={requestingSingleId === p.id}
                          onClick={() =>
                            void triggerLocationRequest({
                              participantId: p.id,
                              mode: 'VISIBLE_PUSH',
                            })
                          }
                          className="px-2 py-1 rounded-lg bg-[#EEF2FF] hover:bg-[#dce4ff] text-[#001558] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {requestingSingleId === p.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Send className="w-3 h-3" />
                          )}
                          Pedir ahora
                        </button>

                        {hasCoords && (
                          <a
                            href={`https://www.google.com/maps?q=${encodeURIComponent(`${p.lat},${p.lon}`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2 py-1 rounded-lg bg-[#FFFBF0] hover:bg-[#FFF8E1] border border-[#FEB135]/60 text-[#001558] text-[10px] font-bold inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            Maps
                          </a>
                        )}

                        {p.phone && (
                          <a
                            href={`tel:${p.phone.replace(/\s+/g, '')}`}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold inline-flex items-center gap-1"
                          >
                            <Phone className="w-3 h-3" />
                            Llamar
                          </a>
                        )}

                        {onSelectParticipant && (
                          <button
                            type="button"
                            onClick={() => onSelectParticipant(p.id)}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <User className="w-3 h-3" />
                            Ficha
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
