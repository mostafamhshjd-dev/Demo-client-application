import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Bike,
  Crosshair,
  MessageCircle,
  Package,
  Phone,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CLIENT_POLL_MS,
  SINGLE_MAP_LIVE_POLL_MS,
  SINGLE_MAP_LIVE_POLL_SECONDS,
} from '../config/polling';
import { useRefreshCooldown } from '../hooks/useRefreshCooldown';
import { useSolarMapTheme } from '../hooks/useSolarMapTheme';
import { useVisibilityPolling } from '../hooks/useVisibilityPolling';
import {
  ApiError,
  fetchLiveMap,
  fetchShipments,
  getStoredCurrencySymbol,
  trackShipmentByNumber,
} from '../services/api';
import { BranchMode, LiveMapCourier, Shipment, TrackResponse } from '../types/logistics';
import { computeSingleMapFinancials, formatCleanNumber } from '../utils/formatters';
import { ClusterableItem, ClusterSpiderfyController } from '../utils/leafletCluster';
import {
  attachDualBaseLayers,
  attachEsriWithOsmFallback,
  BaseMapStyle,
} from '../utils/leafletTiles';
import {
  createLiveCourierIcon,
  createShipmentPinIcon,
  getShipmentPinVisual,
} from '../utils/mapMarkers';
import { formatTelHref, formatWhatsAppHref } from '../utils/phone';
import { AnimatedAvatar } from './AnimatedAvatar';
import { VoiceInputButton } from './VoiceInputButton';

interface LiveFleetMapScreenProps {
  recentShipments: Shipment[];
  initialTrackingNumber?: string;
  currencySymbol?: string;
  branchMode?: BranchMode;
  onShowToast: (msg: string) => void;
}

const DEFAULT_CENTER: [number, number] = [30.0444, 31.2357];
const MAX_SHIPMENT_PAGES = 15;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const LiveFleetMapScreen: React.FC<LiveFleetMapScreenProps> = ({
  recentShipments,
  initialTrackingNumber,
  currencySymbol,
  branchMode,
  onShowToast,
}) => {
  const isSingleMap = branchMode === 'single_map';
  const activeCurrency = currencySymbol || getStoredCurrencySymbol();

  const [trackingQuery, setTrackingQuery] = useState(
    initialTrackingNumber || recentShipments[0]?.trackingNumber || ''
  );
  const [trackingResult, setTrackingResult] = useState<TrackResponse | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);

  const [couriers, setCouriers] = useState<LiveMapCourier[]>([]);
  const [allShipments, setAllShipments] = useState<Shipment[]>(recentShipments);
  const [selectedCourier, setSelectedCourier] = useState<LiveMapCourier | null>(null);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState<string | null>(null);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>('');
  const [mapStyle, setMapStyle] = useState<BaseMapStyle>('streets');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerControllerRef = useRef<{ setStyle: (style: BaseMapStyle) => void; detach: () => void } | null>(null);
  const clusterControllerRef = useRef<ClusterSpiderfyController | null>(null);
  const hasFittedBoundsRef = useRef(false);

  const inFlightMapRef = useRef(false);
  const inFlightTrackRef = useRef(false);
  const lastFetchAtRef = useRef<number>(0);
  const recentShipmentsRef = useRef(recentShipments);
  recentShipmentsRef.current = recentShipments;
  const trackingResultRef = useRef(trackingResult);
  trackingResultRef.current = trackingResult;

  const { isCoolingDown, cooldownSeconds, runWithCooldown } = useRefreshCooldown();

  const onShowToastRef = useRef(onShowToast);
  onShowToastRef.current = onShowToast;

  const solarTheme = useSolarMapTheme(DEFAULT_CENTER[0], DEFAULT_CENTER[1]);

  const fetchAllMerchantShipments = useCallback(async (): Promise<Shipment[]> => {
    const firstPage = await fetchShipments({ scope: 'all', page: 1 });
    const collected: Shipment[] = [...firstPage.shipments];
    const totalPages = Math.min(firstPage.totalPages || 1, MAX_SHIPMENT_PAGES);

    if (totalPages > 1) {
      const pagePromises: Promise<Shipment[]>[] = [];
      for (let p = 2; p <= totalPages; p += 1) {
        pagePromises.push(
          fetchShipments({ scope: 'all', page: p })
            .then((r) => r.shipments)
            .catch(() => [])
        );
      }
      const rest = await Promise.all(pagePromises);
      rest.forEach((items) => collected.push(...items));
    }

    return collected;
  }, []);

  const loadLiveMap = useCallback(
    async (isSilent = false) => {
      if (inFlightMapRef.current) return;
      inFlightMapRef.current = true;
      lastFetchAtRef.current = Date.now();
      if (!isSilent) {
        setMapLoading(true);
      }
      setMapError(null);
      try {
        const [liveRes, shipmentsRes] = await Promise.allSettled([
          fetchLiveMap(),
          fetchAllMerchantShipments(),
        ]);

        if (liveRes.status === 'fulfilled') {
          setCouriers(liveRes.value.couriers);
          setSelectedCourier((prev) =>
            prev ? liveRes.value.couriers.find((c) => c.id === prev.id) || prev : null
          );
        } else if (shipmentsRes.status === 'rejected') {
          throw liveRes.reason;
        }

        // Merge shipments from live_map.php + 100% of shipments.php + recentShipments
        const mergedMap = new Map<string, Shipment>();
        const ingest = (list?: Shipment[]) => {
          if (!list) return;
          list.forEach((s) => {
            const key = s.id || s.trackingNumber;
            if (!key) return;
            const prev = mergedMap.get(key);
            if (
              !prev ||
              (prev.mapLocation?.mode === 'none' && s.mapLocation?.mode !== 'none')
            ) {
              mergedMap.set(key, s);
            }
          });
        };

        ingest(recentShipmentsRef.current);
        if (shipmentsRes.status === 'fulfilled') ingest(shipmentsRes.value);
        if (liveRes.status === 'fulfilled') ingest(liveRes.value.shipments);

        setAllShipments(Array.from(mergedMap.values()));

        const now = new Date();
        setLastUpdatedLabel(
          now.toLocaleTimeString('ar-EG', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'تعذر تحميل بيانات الخريطة والشحنات';
        setMapError(msg);
      } finally {
        inFlightMapRef.current = false;
        lastFetchAtRef.current = Date.now();
        setMapLoading(false);
      }
    },
    [fetchAllMerchantShipments]
  );

  // Fetch active couriers & 100% of shipments once on mount
  useEffect(() => {
    void loadLiveMap(false);
  }, [loadLiveMap]);

  const hasActiveFleetActivity = useMemo(() => {
    if (couriers.length > 0) return true;
    return allShipments.some(
      (s) =>
        ![8, 9, 10, 11, 12, 13, 14].includes(s.statusId) &&
        s.statusKey !== 'delivered' &&
        s.statusKey !== 'returned' &&
        s.statusKey !== 'cancelled'
    );
  }, [couriers.length, allShipments]);

  const activePollMs =
    isSingleMap && hasActiveFleetActivity ? SINGLE_MAP_LIVE_POLL_MS : CLIENT_POLL_MS;

  // Visibility-aware polling (stops completely when document.hidden === true)
  useVisibilityPolling({
    enabled: true,
    onPoll: () => loadLiveMap(true),
    lastFetchAtRef,
    intervalMs: activePollMs,
  });

  const handleTrack = useCallback(
    async (numToTrack?: string) => {
      const query = (numToTrack ?? trackingQuery).trim();
      if (!query) {
        onShowToastRef.current('يرجى إدخال رقم التتبع للبحث');
        return;
      }
      if (inFlightTrackRef.current) return;
      inFlightTrackRef.current = true;
      setTrackingQuery(query);
      setTrackLoading(true);
      setTrackError(null);
      try {
        const res = await trackShipmentByNumber(query);
        setTrackingResult(res);
        if (res.location && mapInstanceRef.current) {
          mapInstanceRef.current.flyTo([res.location.lat, res.location.lng], 15, {
            duration: 0.7,
          });
        }
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'تعذر تتبع الشحنة المطلوبة';
        setTrackError(msg);
        setTrackingResult(null);
      } finally {
        inFlightTrackRef.current = false;
        setTrackLoading(false);
      }
    },
    [trackingQuery]
  );

  const handleManualRefresh = useCallback(() => {
    if (inFlightMapRef.current) return;
    runWithCooldown(async () => {
      const tracked = trackingResultRef.current?.trackingNumber;
      await Promise.all([
        loadLiveMap(false),
        tracked ? handleTrack(tracked) : Promise.resolve(),
      ]);
    });
  }, [handleTrack, loadLiveMap, runWithCooldown]);

  // Auto-track if navigated from shipment details screen
  useEffect(() => {
    if (initialTrackingNumber) {
      void handleTrack(initialTrackingNumber);
    }
  }, [initialTrackingNumber]);

  // Initialize Leaflet map once with Esri ArcGIS + OSM fallback + attributionControl: false
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: DEFAULT_CENTER,
      zoom: 11,
      zoomControl: true,
      attributionControl: false,
    });

    let detachTiles: () => void;
    if (isSingleMap) {
      const controller = attachDualBaseLayers(map, 'streets');
      layerControllerRef.current = controller;
      detachTiles = controller.detach;
    } else {
      detachTiles = attachEsriWithOsmFallback(map);
    }
    const clusterController = new ClusterSpiderfyController(map);

    mapInstanceRef.current = map;
    clusterControllerRef.current = clusterController;

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 200);

    return () => {
      window.clearTimeout(resizeTimer);
      clusterController.destroy();
      detachTiles();
      map.remove();
      mapInstanceRef.current = null;
      layerControllerRef.current = null;
      clusterControllerRef.current = null;
      hasFittedBoundsRef.current = false;
    };
  }, [isSingleMap]);

  useEffect(() => {
    layerControllerRef.current?.setStyle(mapStyle);
  }, [mapStyle]);

  const mappedShipments = useMemo(() => {
    return allShipments.filter(
      (s) =>
        s.mapLocation &&
        s.mapLocation.mode !== 'none' &&
        typeof s.mapLocation.lat === 'number' &&
        typeof s.mapLocation.lng === 'number' &&
        (s.mapLocation.lat !== 0 || s.mapLocation.lng !== 0)
    );
  }, [allShipments]);

  // Sync couriers + 100% of merchant shipments + tracked shipment into ClusterSpiderfyController
  useEffect(() => {
    const map = mapInstanceRef.current;
    const controller = clusterControllerRef.current;
    if (!map || !controller) return;

    const items: ClusterableItem[] = [];
    const boundsPoints: [number, number][] = [];

    // 1. Live Couriers (🛵 sky-blue pulsing circle)
    couriers.forEach((courier) => {
      boundsPoints.push([courier.lat, courier.lng]);

      const shipmentsHtml =
        courier.trackingNumbers.length > 0
          ? `<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:4px;">${courier.trackingNumbers
              .slice(0, 6)
              .map(
                (tn) =>
                  `<span style="font-family:monospace;font-size:10px;padding:2px 6px;border-radius:6px;background:rgba(14,165,233,0.16);color:#38bdf8;" dir="ltr">${escapeHtml(
                    tn
                  )}</span>`
              )
              .join('')}</div>`
          : '';

      const phoneHtml = courier.courierPhone
        ? `<div style="margin-top:5px;">
            <a href="${escapeHtml(formatTelHref(courier.courierPhone))}" style="font-family:monospace;font-size:11px;font-weight:700;color:#38bdf8;text-decoration:none;" dir="ltr">${escapeHtml(
              courier.courierPhone
            )}</a>
          </div>`
        : '';

      const popupHtml = `
        <div dir="rtl" style="min-width:185px;text-align:right;font-family:'Cairo','Tajawal',system-ui,sans-serif;">
          <div style="font-weight:800;font-size:13px;margin-bottom:4px;">🛵 ${escapeHtml(courier.name)}</div>
          <div style="font-size:11px;color:#38bdf8;font-weight:700;">
            معه ${courier.shipmentsCount} شحنة نشطة
          </div>
          ${phoneHtml}
          ${shipmentsHtml}
          ${
            courier.updatedAt
              ? `<div style="margin-top:6px;font-size:10px;opacity:0.75;">آخر تحديث: ${escapeHtml(
                  courier.updatedAt
                )}</div>`
              : ''
          }
        </div>
      `;

      items.push({
        id: `courier-${courier.id}`,
        lat: courier.lat,
        lng: courier.lng,
        icon: createLiveCourierIcon(courier.shipmentsCount),
        popupHtml,
        onClick: () => setSelectedCourier(courier),
      });
    });

    // 2. 100% of Merchant Shipments with Coordinates
    mappedShipments.forEach((s) => {
      const lat = s.mapLocation!.lat!;
      const lng = s.mapLocation!.lng!;
      boundsPoints.push([lat, lng]);

      const visual = getShipmentPinVisual(s.statusId, s.statusKey);
      const isLivePin = s.mapLocation?.mode === 'live' && (s.statusId === 2 || s.statusId === 3);
      const shipCurr = s.currencySymbol || activeCurrency;

      const shipDisplayAmount = isSingleMap
        ? computeSingleMapFinancials(s).totalDue
        : s.totalAmount;

      const popupHtml = `
        <div dir="rtl" style="min-width:190px;text-align:right;font-family:'Cairo','Tajawal',system-ui,sans-serif;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
            <span style="font-family:monospace;font-weight:800;font-size:12px;color:#38bdf8;" dir="ltr">${escapeHtml(
              s.trackingNumber
            )}</span>
            <span style="font-size:11px;font-weight:700;color:${visual.color};">${visual.emoji} ${escapeHtml(
              s.statusLabel
            )}</span>
          </div>
          <div style="font-size:12px;font-weight:700;">${escapeHtml(s.customerName)}</div>
          ${
            s.fullAddress || s.governorate
              ? `<div style="font-size:11px;opacity:0.8;margin-top:2px;">${escapeHtml(
                  [s.governorate, s.area, s.fullAddress].filter(Boolean).join(' - ')
                )}</div>`
              : ''
          }
          <div style="font-size:11px;font-weight:700;margin-top:4px;color:#4edea3;" dir="ltr">
            ${formatCleanNumber(shipDisplayAmount)} ${escapeHtml(shipCurr)}
          </div>
          ${
            s.courierName
              ? `<div style="font-size:10px;opacity:0.8;margin-top:3px;">المندوب: ${escapeHtml(
                  s.courierName
                )}</div>`
              : ''
          }
        </div>
      `;

      items.push({
        id: `ship-${s.id || s.trackingNumber}`,
        lat,
        lng,
        icon: createShipmentPinIcon(s.statusId, s.statusKey, isLivePin),
        popupHtml,
      });
    });

    // 3. Explicit Searched / Tracked Shipment if not already in mappedShipments
    if (
      trackingResult?.location &&
      !mappedShipments.some((s) => s.trackingNumber === trackingResult.trackingNumber)
    ) {
      const { lat, lng, label } = trackingResult.location;
      boundsPoints.push([lat, lng]);
      const isLive = trackingResult.mapLocation?.mode === 'live';
      const visual = getShipmentPinVisual(trackingResult.statusId, 'other');

      items.push({
        id: `track-${trackingResult.trackingNumber}`,
        lat,
        lng,
        icon: createShipmentPinIcon(trackingResult.statusId, 'other', isLive),
        popupHtml: `
          <div style="min-width:175px;">
            <div style="font-family:monospace;font-weight:800;font-size:12px;color:#38bdf8;" dir="ltr">${escapeHtml(
              trackingResult.trackingNumber
            )}</div>
            <div style="font-size:12px;font-weight:700;margin-top:2px;color:${visual.color};">${
              isLive ? '🛵' : visual.emoji
            } ${escapeHtml(trackingResult.statusLabel)}</div>
            ${
              trackingResult.courierName
                ? `<div style="font-size:11px;color:#4edea3;margin-top:2px;">المندوب: ${escapeHtml(
                    trackingResult.courierName
                  )}</div>`
                : ''
            }
            ${
              label
                ? `<div style="font-size:10px;opacity:0.8;margin-top:4px;">${escapeHtml(label)}</div>`
                : ''
            }
          </div>
        `,
      });
    }

    controller.setItems(items);

    if (boundsPoints.length > 0 && !hasFittedBoundsRef.current) {
      hasFittedBoundsRef.current = true;
      if (boundsPoints.length === 1) {
        map.setView(boundsPoints[0], 13);
      } else {
        map.fitBounds(L.latLngBounds(boundsPoints), { padding: [44, 44], maxZoom: 14 });
      }
    }
  }, [couriers, mappedShipments, trackingResult, activeCurrency]);

  const handleFocusCourier = (courier: LiveMapCourier) => {
    setSelectedCourier(courier);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo([courier.lat, courier.lng], 15, { duration: 0.7 });
    }
  };

  const handleRecenter = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const pts: [number, number][] = [
      ...couriers.map((c) => [c.lat, c.lng] as [number, number]),
      ...mappedShipments.map(
        (s) => [s.mapLocation!.lat!, s.mapLocation!.lng!] as [number, number]
      ),
    ];
    if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [44, 44], maxZoom: 14 });
    } else if (pts.length === 1) {
      map.flyTo(pts[0], 13, { duration: 0.6 });
    } else {
      map.flyTo(DEFAULT_CENTER, 11, { duration: 0.6 });
    }
  };

  return (
    <div className="flex flex-col w-full gap-4 text-right min-w-0">
      {/* Search Bar (GET /client/track.php) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleTrack();
        }}
        className="w-full flex items-center gap-2 min-w-0"
      >
        <div className="relative flex-1 min-w-0">
          <input
            type="search"
            value={trackingQuery}
            onChange={(e) => setTrackingQuery(e.target.value)}
            placeholder="أدخل رقم التتبع للاستعلام المباشر عن الموقع والمسار..."
            className="w-full h-11 pr-10 pl-3 rounded-xl bg-surface-container text-on-surface placeholder:text-outline text-xs focus:outline-none focus:ring-1 focus:ring-primary text-right"
          />
          <Search className="w-5 h-5 absolute right-3 top-3 text-on-surface-variant" />
        </div>
        <VoiceInputButton
          fieldKey="fleet-map-search"
          append={false}
          value={trackingQuery}
          onValueChange={setTrackingQuery}
          label="إملاء رقم التتبع"
          onError={onShowToast}
        />
        <button
          type="submit"
          disabled={trackLoading}
          className="h-11 px-3.5 sm:px-4 rounded-xl bg-secondary text-on-secondary text-xs font-bold whitespace-nowrap disabled:opacity-60 shrink-0"
        >
          {trackLoading ? 'جاري البحث...' : 'تتبع الآن'}
        </button>
      </form>

      {/* Quick Select from Recent Shipments */}
      {recentShipments.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {recentShipments.slice(0, 6).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => void handleTrack(s.trackingNumber)}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-telemetry font-semibold transition-colors ${
                trackingResult?.trackingNumber === s.trackingNumber
                  ? 'bg-secondary-container text-on-secondary-container'
                  : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
              }`}
              dir="ltr"
            >
              {s.trackingNumber}
            </button>
          ))}
        </div>
      )}

      {/* Live Map Status Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-container px-3.5 sm:px-4 py-2.5 rounded-xl shadow-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs min-w-0">
          <span className="inline-flex items-center gap-1.5 font-bold text-on-surface">
            <span className="w-2.5 h-2.5 rounded-full bg-[#0EA5E9] shrink-0" />
            <span>المناديب: {couriers.length}</span>
          </span>
          <span className="inline-flex items-center gap-1 font-bold text-primary">
            <Package className="w-3.5 h-3.5 shrink-0" />
            <span>شحنات على الخريطة: {mappedShipments.length}</span>
          </span>
          {lastUpdatedLabel && (
            <span className="text-[11px] text-on-surface-variant font-telemetry">
              · {lastUpdatedLabel}
            </span>
          )}
          {isSingleMap && hasActiveFleetActivity && (
            <span className="text-[11px] font-semibold text-secondary">
              · تحديث كل {SINGLE_MAP_LIVE_POLL_SECONDS} ث
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRecenter}
            className="px-2.5 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-semibold flex items-center gap-1 transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>توسيط</span>
          </button>
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={mapLoading || isCoolingDown}
            className="px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-bright text-secondary text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${mapLoading ? 'animate-spin' : ''}`} />
            <span>{isCoolingDown ? `تحديث الآن (${cooldownSeconds}ث)` : 'تحديث الآن'}</span>
          </button>
        </div>
      </div>

      {mapError && (
        <div className="bg-error-container/25 border border-error/20 rounded-xl p-3.5 flex items-center justify-between gap-3">
          <span className="text-xs text-error font-semibold">{mapError}</span>
          <button
            type="button"
            onClick={() => void loadLiveMap(false)}
            className="px-3 py-1.5 rounded-lg bg-error text-on-error text-xs font-bold shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Upgraded Esri ArcGIS + OSM Fallback + Satellite Map Canvas */}
      <div
        className={`relative z-0 isolate w-full rounded-2xl overflow-hidden bg-surface-container-lowest shadow-2xl border border-outline-variant/15 ${
          solarTheme.isNight && mapStyle === 'streets' ? 'map-solar-night' : ''
        }`}
      >
        <div
          ref={mapContainerRef}
          className="w-full h-[380px] lg:h-[440px] z-10"
          aria-label="خريطة المناديب والشحنات الحية"
        />

        {/* Independent Solar Day/Night Badge */}
        <div className="absolute top-2.5 right-2.5 z-[400] pointer-events-none px-2.5 py-1 rounded-lg bg-surface-container-lowest/90 border border-outline-variant/30 text-[11px] font-bold text-on-surface shadow-md backdrop-blur-xs">
          {mapStyle === 'satellite' ? 'قمر صناعي' : solarTheme.label}
        </div>

        {/* Streets / Satellite Switcher (single_map) */}
        {isSingleMap && (
          <div
            className="absolute bottom-2.5 right-2.5 z-[400] inline-flex items-center gap-1 p-1 rounded-lg bg-surface-container-lowest/92 border border-outline-variant/30 shadow-md"
            role="group"
            aria-label="نوع خريطة الأسطول"
          >
            <button
              type="button"
              onClick={() => setMapStyle('streets')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                mapStyle === 'streets'
                  ? 'bg-secondary text-on-secondary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              الشوارع
            </button>
            <button
              type="button"
              onClick={() => setMapStyle('satellite')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                mapStyle === 'satellite'
                  ? 'bg-secondary text-on-secondary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              قمر صناعي
            </button>
          </div>
        )}

        {mapLoading && couriers.length === 0 && mappedShipments.length === 0 && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-surface-container-lowest/80 pointer-events-none">
            <div className="px-4 py-2.5 rounded-xl bg-surface-container-high text-xs font-bold text-secondary flex items-center gap-2 shadow-xl">
              <span className="w-4 h-4 rounded-full border-2 border-secondary border-t-transparent animate-spin" />
              <span>جاري تحميل مواقع المناديب والشحنات...</span>
            </div>
          </div>
        )}
      </div>

      {/* Compact Approved Status Emoji Legend */}
      <div className="bg-surface-container rounded-xl px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-on-surface-variant">
        <span>🛵 مندوب لايف</span>
        <span>🏪 بيك أب</span>
        <span>🚚 قيد التوصيل</span>
        <span>↩️ مرتجع للتاجر</span>
        <span>✅ تسليم كامل</span>
        <span>🌓 تسليم جزئي</span>
        <span>⏳ مؤجل</span>
        <span>❌ مرتجع/فشل</span>
        <span>🏁 منتهية</span>
        <span>📦 تجميع متراكب</span>
      </div>

      {/* Selected Courier Details */}
      {selectedCourier && (
        <div className="bg-surface-container rounded-2xl p-4 shadow-md space-y-3 border border-secondary/25">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <AnimatedAvatar variant="courier" size="md" label={selectedCourier.name} />
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-on-surface truncate">{selectedCourier.name}</h3>
                <span className="text-xs text-secondary font-semibold block">
                  معه {selectedCourier.shipmentsCount} شحنة نشطة للتاجر
                </span>
                {selectedCourier.courierPhone && (
                  <span
                    className="text-xs font-telemetry text-on-surface-variant font-semibold block mt-0.5"
                    dir="ltr"
                  >
                    {selectedCourier.courierPhone}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCourier(null)}
              aria-label="إغلاق تفاصيل المندوب"
              className="w-8 h-8 rounded-lg bg-surface-container-high text-on-surface-variant flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {selectedCourier.courierPhone && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={formatTelHref(selectedCourier.courierPhone)}
                className="flex-1 min-w-[120px] py-2 px-3 rounded-xl bg-primary/15 hover:bg-primary/25 text-primary text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Phone className="w-4 h-4" />
                <span>اتصال بالمندوب</span>
              </a>
              <a
                href={formatWhatsAppHref(selectedCourier.courierPhone)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[120px] py-2 px-3 rounded-xl bg-secondary/15 hover:bg-secondary/25 text-secondary text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>واتساب</span>
              </a>
            </div>
          )}

          {selectedCourier.trackingNumbers.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-outline-variant/10">
              <span className="text-[11px] text-on-surface-variant block">
                أرقام الشحنات التي يحملها المندوب (اضغط للتتبع التفصيلي):
              </span>
              <div className="flex flex-wrap gap-1.5">
                {selectedCourier.trackingNumbers.map((tn) => (
                  <button
                    key={tn}
                    type="button"
                    onClick={() => void handleTrack(tn)}
                    className="px-2.5 py-1 rounded-lg bg-surface-container-high hover:bg-surface-bright text-primary font-telemetry text-xs font-semibold transition-colors"
                    dir="ltr"
                  >
                    {tn}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active Couriers Strip */}
      {couriers.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {couriers.map((courier) => {
            const isSelected = selectedCourier?.id === courier.id;
            return (
              <button
                key={courier.id}
                type="button"
                onClick={() => handleFocusCourier(courier)}
                className={`p-3.5 rounded-xl text-right transition-colors flex items-center justify-between gap-3 shadow-sm ${
                  isSelected
                    ? 'bg-surface-container-high ring-1 ring-secondary/50'
                    : 'bg-surface-container hover:bg-surface-container-high'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-secondary/15 text-secondary flex items-center justify-center shrink-0">
                    <Bike className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-on-surface truncate">{courier.name}</div>
                    <div className="text-[11px] text-on-surface-variant truncate">
                      {courier.courierPhone ? (
                        <span className="font-telemetry" dir="ltr">
                          {courier.courierPhone}
                        </span>
                      ) : courier.trackingNumbers.length > 0 ? (
                        courier.trackingNumbers.slice(0, 2).join(' · ')
                      ) : (
                        `${courier.shipmentsCount} شحنة`
                      )}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 font-telemetry text-xs font-bold text-secondary">
                  {courier.shipmentsCount} شحنة
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        !mapLoading &&
        !mapError && (
          <div className="bg-surface-container rounded-xl p-5 text-center text-xs text-on-surface-variant">
            لا يوجد مناديب نشطون على الخريطة حالياً. يمكنك البحث مباشرة برقم التتبع أعلاه.
          </div>
        )
      )}

      {/* Track Search Error State */}
      {trackError && (
        <div className="bg-error-container/25 border border-error/20 rounded-xl p-4 flex items-center justify-between gap-3">
          <span className="text-xs text-error font-semibold">{trackError}</span>
          <button
            type="button"
            onClick={() => void handleTrack()}
            className="px-3 py-1.5 rounded-lg bg-error text-on-error text-xs font-bold shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Tracking Result Card */}
      {trackingResult && (
        <div className="bg-surface-container rounded-2xl p-4 shadow-lg space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <span className="text-xs text-on-surface-variant block">حالة الشحنة الحالية</span>
              <h3 className="text-base font-bold text-secondary">{trackingResult.statusLabel}</h3>
            </div>
            <span className="font-telemetry text-sm font-bold text-primary" dir="ltr">
              {trackingResult.trackingNumber}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="bg-surface-container-low p-3 rounded-xl space-y-1">
              <span className="text-on-surface-variant block">المستلم والوجهة</span>
              <span className="font-bold text-on-surface block">
                {trackingResult.customerName || 'بيانات المستلم'}
              </span>
              {trackingResult.destination && (
                <span className="text-on-surface-variant block">{trackingResult.destination}</span>
              )}
            </div>

            <div className="bg-surface-container-low p-3 rounded-xl space-y-2">
              <div className="space-y-1">
                <span className="text-on-surface-variant block">بيانات المندوب والتوصيل</span>
                <span className="font-bold text-on-surface block">
                  {trackingResult.courierName || 'لم يتم إسناد مندوب بعد'}
                </span>
                {trackingResult.courierPhone && (
                  <span className="font-telemetry text-secondary font-semibold block" dir="ltr">
                    {trackingResult.courierPhone}
                  </span>
                )}
                <span className="text-on-surface-variant block">
                  {trackingResult.location
                    ? trackingResult.location.label
                    : 'الموقع المباشر غير متاح لهذه الحالة حالياً'}
                </span>
              </div>

              {trackingResult.courierPhone && (
                <div className="flex items-center gap-2 pt-1">
                  <a
                    href={formatTelHref(trackingResult.courierPhone)}
                    className="px-3 py-1.5 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>اتصال</span>
                  </a>
                  <a
                    href={formatWhatsAppHref(trackingResult.courierPhone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-secondary/15 hover:bg-secondary/25 text-secondary text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>واتساب</span>
                  </a>
                </div>
              )}
            </div>
          </div>

          {trackingResult.timeline.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-outline-variant/15">
              <h4 className="text-xs font-bold text-on-surface">سجل التحركات</h4>
              <div className="space-y-3">
                {trackingResult.timeline.map((step, i) => (
                  <div key={i} className="flex items-start justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold text-on-surface">{step.title}</div>
                      {step.description && (
                        <div className="text-on-surface-variant mt-0.5">{step.description}</div>
                      )}
                    </div>
                    <span className="font-telemetry text-[11px] text-on-surface-variant shrink-0">
                      {step.time}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
