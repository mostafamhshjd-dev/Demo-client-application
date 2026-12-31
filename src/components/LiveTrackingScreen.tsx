import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Bike,
  Check,
  CheckCircle2,
  Copy,
  Lock,
  Map,
  MapPin,
  MapPinOff,
  Maximize2,
  MessageCircle,
  MessageSquarePlus,
  Package,
  PackageCheck,
  Phone,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
  Share2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CLIENT_POLL_MS,
  CLIENT_POLL_SECONDS,
  SINGLE_MAP_LIVE_POLL_MS,
  SINGLE_MAP_LIVE_POLL_SECONDS,
} from '../config/polling';
import { useRefreshCooldown } from '../hooks/useRefreshCooldown';
import { useSolarMapTheme } from '../hooks/useSolarMapTheme';
import { useVisibilityPolling } from '../hooks/useVisibilityPolling';
import {
  addMerchantNote,
  ApiError,
  cancelShipment,
  confirmReturnReceipt,
  fetchShipmentDetails,
  getStoredCurrencySymbol,
  getStoredTenantBranding,
  trackShipmentByNumber,
} from '../services/api';
import {
  BranchMode,
  MapLocation,
  Shipment,
  ShipmentMapMode,
  TenantBranding,
  TrackResponse,
} from '../types/logistics';
import {
  buildCustomerWhatsAppMessage,
  buildCustomerWhatsAppUrl,
  computeSingleMapFinancials,
  formatCleanNumber,
  formatMerchantStatusLabel,
  formatTimelineDateTime,
} from '../utils/formatters';
import { VoiceInputButton } from './VoiceInputButton';
import {
  attachDualBaseLayers,
  attachEsriWithOsmFallback,
  BaseMapStyle,
} from '../utils/leafletTiles';
import { createShipmentPinIcon, getShipmentPinVisual } from '../utils/mapMarkers';
import { formatTelHref, formatWhatsAppHref } from '../utils/phone';
import { AnimatedAvatar } from './AnimatedAvatar';
import { ReturnConfirmModal } from './ReturnConfirmModal';
import { SafeImage } from './SafeImage';
import { WaybillPrintModal } from './WaybillPrintModal';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface ShipmentLeafletCanvasProps {
  lat: number;
  lng: number;
  mode: Extract<ShipmentMapMode, 'live' | 'locked'>;
  statusId: number;
  statusKey: Shipment['statusKey'];
  label: string;
  updatedAt?: string;
  courierName?: string;
  courierPhone?: string;
  zoom?: number;
  className?: string;
  enableLayerToggle?: boolean;
}

const ShipmentLeafletCanvas: React.FC<ShipmentLeafletCanvasProps> = ({
  lat,
  lng,
  mode,
  statusId,
  statusKey,
  label,
  updatedAt,
  courierName,
  courierPhone,
  zoom = 14,
  className = 'w-full h-56',
  enableLayerToggle = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const layerControllerRef = useRef<{ setStyle: (style: BaseMapStyle) => void; detach: () => void } | null>(null);
  const [mapStyle, setMapStyle] = useState<BaseMapStyle>('streets');
  const solarTheme = useSolarMapTheme(lat, lng);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [lat, lng],
      zoom,
      zoomControl: true,
      attributionControl: false,
    });

    let detachTiles: () => void;
    if (enableLayerToggle) {
      const controller = attachDualBaseLayers(map, 'streets');
      layerControllerRef.current = controller;
      detachTiles = controller.detach;
    } else {
      detachTiles = attachEsriWithOsmFallback(map);
    }

    mapRef.current = map;

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 180);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        map.invalidateSize();
      });
      observer.observe(container);
    }

    return () => {
      window.clearTimeout(resizeTimer);
      observer?.disconnect();
      detachTiles();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      layerControllerRef.current = null;
    };
  }, [enableLayerToggle]);

  useEffect(() => {
    layerControllerRef.current?.setStyle(mapStyle);
  }, [mapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const visual = getShipmentPinVisual(statusId, statusKey);
    const icon = createShipmentPinIcon(statusId, statusKey, mode === 'live');
    const titleColor = mode === 'live' ? '#0EA5E9' : visual.color;

    const popupHtml = `
      <div dir="rtl" style="text-align:right;min-width:170px;font-family:'Cairo','Tajawal',system-ui,sans-serif;">
        <div style="font-weight:800;font-size:13px;color:${titleColor};margin-bottom:4px;">${
          mode === 'live' ? '🛵' : visual.emoji
        } ${escapeHtml(label)}</div>
        ${
          courierName && mode === 'live'
            ? `<div style="font-size:11px;color:#dae2fd;margin-bottom:3px;">المندوب: ${escapeHtml(courierName)}</div>`
            : ''
        }
        ${
          courierPhone && mode === 'live'
            ? `<div style="font-size:11px;font-family:monospace;color:#38bdf8;margin-bottom:3px;" dir="ltr">${escapeHtml(
                courierPhone
              )}</div>`
            : ''
        }
        ${
          updatedAt
            ? `<div style="font-size:11px;color:#94a3b8;margin-bottom:3px;">${
                mode === 'locked' ? 'وقت التثبيت' : 'آخر تحديث'
              }: <span dir="ltr" style="display:inline-block;">${escapeHtml(
                formatTimelineDateTime(updatedAt)
              )}</span></div>`
            : ''
        }
        <div style="font-size:10px;color:#94a3b8;direction:ltr;text-align:right;">${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
      </div>
    `;

    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng]);
      markerRef.current.setIcon(icon);
      markerRef.current.setPopupContent(popupHtml);
    } else {
      markerRef.current = L.marker([lat, lng], { icon }).addTo(map).bindPopup(popupHtml);
    }

    map.setView([lat, lng], map.getZoom() || zoom, { animate: true });
  }, [lat, lng, mode, statusId, statusKey, label, updatedAt, courierName, courierPhone, zoom]);

  return (
    <div
      className={`relative w-full h-full ${
        solarTheme.isNight && mapStyle === 'streets' ? 'map-solar-night' : ''
      }`}
    >
      <div ref={containerRef} className={className} />
      <div className="absolute top-2.5 right-2.5 z-[400] pointer-events-none px-2 py-0.5 rounded-md bg-surface-container-lowest/90 border border-outline-variant/30 text-[10px] font-bold text-on-surface shadow-md">
        {mapStyle === 'satellite' ? 'قمر صناعي' : solarTheme.label}
      </div>
      {enableLayerToggle && (
        <div
          className="absolute bottom-2.5 right-2.5 z-[400] inline-flex items-center gap-1 p-1 rounded-lg bg-surface-container-lowest/92 border border-outline-variant/30 shadow-md"
          role="group"
          aria-label="نوع خريطة التتبع"
        >
          <button
            type="button"
            onClick={() => setMapStyle('streets')}
            className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors ${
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
            className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors ${
              mapStyle === 'satellite'
                ? 'bg-secondary text-on-secondary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            قمر صناعي
          </button>
        </div>
      )}
    </div>
  );
};

interface LiveTrackingScreenProps {
  shipmentId: string;
  initialShipment?: Shipment | null;
  branding?: TenantBranding | null;
  currencySymbol?: string;
  isSingleBranch?: boolean;
  branchMode?: BranchMode;
  liveMapEnabled?: boolean;
  onBack: () => void;
  onCopyAwb: (awb: string) => void;
  onExpandMap: (trackingNumber: string) => void;
  onShipmentUpdated: () => void;
  onShowToast: (msg: string) => void;
}

export const LiveTrackingScreen: React.FC<LiveTrackingScreenProps> = ({
  shipmentId,
  initialShipment,
  branding,
  currencySymbol,
  isSingleBranch = false,
  branchMode,
  liveMapEnabled = true,
  onBack,
  onCopyAwb,
  onExpandMap,
  onShipmentUpdated,
  onShowToast,
}) => {
  const activeBranding = branding ?? getStoredTenantBranding();
  const isSingleMap = (branchMode ?? activeBranding?.branchMode) === 'single_map';
  const [shipment, setShipment] = useState<Shipment | null>(initialShipment || null);
  const [liveTrack, setLiveTrack] = useState<TrackResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [noteInput, setNoteInput] = useState('');
  const [isAddingNote, setIsAddingNote] = useState(false);

  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [returnConfirmOpen, setReturnConfirmOpen] = useState(false);
  const [isConfirmingReturn, setIsConfirmingReturn] = useState(false);
  const [returnConfirmError, setReturnConfirmError] = useState<string | null>(null);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);

  const inFlightRef = useRef(false);
  const lastFetchAtRef = useRef<number>(0);
  const { isCoolingDown, cooldownSeconds, runWithCooldown } = useRefreshCooldown();

  const activeCurrency =
    shipment?.currencySymbol || currencySymbol || getStoredCurrencySymbol();

  const loadDetails = useCallback(
    async (options: { showSkeleton?: boolean } = {}) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      lastFetchAtRef.current = Date.now();
      if (options.showSkeleton !== false) {
        setLoading(true);
      }
      setError(null);
      try {
        const detail = await fetchShipmentDetails(shipmentId);
        setShipment(detail);

        if (detail.trackingNumber) {
          try {
            const track = await trackShipmentByNumber(detail.trackingNumber);
            setLiveTrack(track);
          } catch {
            // Track location enrichment is optional
          }
        }
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'تعذر تحميل تفاصيل الشحنة';
        setError(msg);
      } finally {
        inFlightRef.current = false;
        lastFetchAtRef.current = Date.now();
        setLoading(false);
      }
    },
    [shipmentId]
  );

  const refreshLiveLocation = useCallback(
    async (trackingNumber: string) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      lastFetchAtRef.current = Date.now();
      try {
        const [trackResult, detailResult] = await Promise.allSettled([
          trackShipmentByNumber(trackingNumber),
          fetchShipmentDetails(shipmentId),
        ]);
        if (trackResult.status === 'fulfilled') {
          setLiveTrack(trackResult.value);
        }
        if (detailResult.status === 'fulfilled') {
          setShipment(detailResult.value);
        }
      } catch {
        // Silent background refresh
      } finally {
        inFlightRef.current = false;
        lastFetchAtRef.current = Date.now();
      }
    },
    [shipmentId]
  );

  const handleManualRefresh = useCallback(() => {
    if (inFlightRef.current) return;
    runWithCooldown(async () => {
      setIsManualRefreshing(true);
      try {
        await loadDetails({ showSkeleton: false });
      } finally {
        setIsManualRefreshing(false);
      }
    });
  }, [loadDetails, runWithCooldown]);

  useEffect(() => {
    void loadDetails({ showSkeleton: true });
  }, [loadDetails]);

  const effectiveMapLocation: MapLocation = useMemo(() => {
    if (liveTrack?.mapLocation && liveTrack.mapLocation.mode !== 'none') {
      return liveTrack.mapLocation;
    }
    if (shipment?.mapLocation && shipment.mapLocation.mode !== 'none') {
      return shipment.mapLocation;
    }
    return liveTrack?.mapLocation || shipment?.mapLocation || { mode: 'none' };
  }, [liveTrack, shipment]);

  const effectiveMapMode = effectiveMapLocation.mode;
  const trackingNumberForRefresh = shipment?.trackingNumber || '';

  const isShipmentTransit = shipment
    ? isSingleMap
      ? [5, 6, 7].includes(shipment.statusId)
      : shipment.statusKey === 'in_transit'
    : false;
  const isShipmentDelivered = shipment
    ? isSingleMap
      ? [8, 10].includes(shipment.statusId)
      : shipment.statusKey === 'delivered'
    : false;
  const isShipmentReturnedOrCancelled = shipment
    ? isSingleMap
      ? [9, 11, 12, 13, 14].includes(shipment.statusId) || shipment.statusKey === 'cancelled'
      : shipment.statusKey === 'returned' || shipment.statusKey === 'cancelled'
    : false;

  const isTerminalState = isShipmentDelivered || isShipmentReturnedOrCancelled;
  const activePollSeconds = isSingleMap ? SINGLE_MAP_LIVE_POLL_SECONDS : CLIENT_POLL_SECONDS;
  const activePollMs = isSingleMap ? SINGLE_MAP_LIVE_POLL_MS : CLIENT_POLL_MS;

  useVisibilityPolling({
    enabled:
      liveMapEnabled &&
      effectiveMapMode === 'live' &&
      Boolean(trackingNumberForRefresh) &&
      (!isSingleMap || !isTerminalState),
    onPoll: () => refreshLiveLocation(trackingNumberForRefresh),
    lastFetchAtRef,
    intervalMs: activePollMs,
  });

  const singleMapFinancials = useMemo(
    () => (isSingleMap && shipment ? computeSingleMapFinancials(shipment) : null),
    [isSingleMap, shipment]
  );

  const effectiveCustomerDue = singleMapFinancials
    ? singleMapFinancials.totalDue
    : shipment?.totalAmount ?? 0;

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shipment || !noteInput.trim()) return;
    setIsAddingNote(true);
    try {
      const msg = await addMerchantNote(shipment.id, noteInput.trim());
      setNoteInput('');
      onShowToast(msg);
      await loadDetails();
      onShipmentUpdated();
    } catch (err) {
      onShowToast(err instanceof ApiError ? err.message : 'تعذر حفظ الملاحظة');
    } finally {
      setIsAddingNote(false);
    }
  };

  const handleCancelShipment = async () => {
    if (!shipment) return;
    setIsCancelling(true);
    try {
      const msg = await cancelShipment(shipment.id);
      setCancelConfirmOpen(false);
      onShowToast(msg);
      await loadDetails();
      onShipmentUpdated();
    } catch (err) {
      onShowToast(err instanceof ApiError ? err.message : 'تعذر إلغاء الشحنة');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleConfirmReturnReceipt = async () => {
    if (!shipment) return;
    setIsConfirmingReturn(true);
    setReturnConfirmError(null);
    try {
      const res = await confirmReturnReceipt(shipment.id);
      setReturnConfirmOpen(false);
      setShipment((prev) =>
        prev
          ? res.shipment
            ? { ...prev, ...res.shipment, returnPendingConfirmation: false, returnConfirmed: true, canConfirmReturn: false }
            : {
                ...prev,
                returnPendingConfirmation: false,
                returnConfirmed: true,
                canConfirmReturn: false,
                returnConfirmedAt: new Date().toISOString(),
              }
          : prev
      );
      onShowToast(res.message);
      await loadDetails({ showSkeleton: false });
      onShipmentUpdated();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'تعذر تأكيد استلام المرتجع، يرجى المحاولة مرة أخرى';
      setReturnConfirmError(msg);
      onShowToast(msg);
    } finally {
      setIsConfirmingReturn(false);
    }
  };

  const handleShare = () => {
    if (!shipment) return;
    const shareText = buildCustomerWhatsAppMessage({
      phone: shipment.customerPhone || '',
      trackingNumber: shipment.trackingNumber,
      customerName: shipment.customerName,
      contentDescription: shipment.contentDescription,
      paymentMethod: shipment.paymentMethod,
      codAmount: effectiveCustomerDue,
      shippingFee: shipment.shippingFee,
      currencySymbol: activeCurrency,
      branding: activeBranding,
      companyName: shipment.companyName,
      isSingleMap,
    });
    if (navigator.share) {
      navigator
        .share({
          title: `تتبع شحنتك - ${shipment.trackingNumber}`,
          text: shareText,
        })
        .catch(() => {
          navigator.clipboard?.writeText(shareText).catch(() => {});
          onShowToast('تم نسخ بيانات التتبع إلى الحافظة');
        });
    } else {
      navigator.clipboard?.writeText(shareText).catch(() => {});
      onShowToast('تم نسخ بيانات التتبع إلى الحافظة');
    }
  };

  const canCancel = shipment ? shipment.statusId === 1 || shipment.statusId === 2 : false;
  const shipmentTimeline = shipment?.timeline || [];
  const trackTimeline = liveTrack?.timeline || [];
  const shipmentTimelineAllGeneric =
    shipmentTimeline.length > 0 &&
    shipmentTimeline.every((s) => !s.title || s.title.trim() === 'تحديث حالة الشحنة');
  const trackTimelineHasReal = trackTimeline.some(
    (s) => s.title && s.title.trim() !== 'تحديث حالة الشحنة'
  );
  const timeline =
    shipmentTimeline.length > 0 && !(shipmentTimelineAllGeneric && trackTimelineHasReal)
      ? shipmentTimeline
      : trackTimeline;
  const courierName = shipment?.courierName || liveTrack?.courierName;
  const courierPhone = shipment?.courierPhone || liveTrack?.courierPhone;

  const progressWidth = isShipmentDelivered
    ? 'w-full'
    : isShipmentTransit
    ? 'w-3/4'
    : isShipmentReturnedOrCancelled
    ? 'w-1/2'
    : isSingleMap && shipment && (shipment.courierId || courierName)
    ? 'w-2/4'
    : 'w-1/4';

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col">
      {/* Stack Header */}
      <header className="fixed top-0 inset-x-0 z-40 pt-safe bg-surface/95 border-b border-outline-variant/10 shadow-[0_1px_8px_rgba(0,0,0,0.25)]">
        <div className="max-w-5xl mx-auto h-16 px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="رجوع"
              className="w-11 h-11 flex items-center justify-center rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors shrink-0"
            >
              <ArrowRight className="w-5 h-5" />
            </button>
            <div className="flex flex-col text-right min-w-0">
              <h1 className="text-base font-bold text-on-surface leading-tight truncate">
                تفاصيل الشحنة والتتبع
              </h1>
              <span className="text-[11px] text-secondary font-telemetry">مسار العمليات المباشرة</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={loading || isManualRefreshing || isCoolingDown}
              aria-label="تحديث الآن"
              className="h-9 px-3 flex items-center justify-center gap-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-secondary text-xs font-bold transition-colors disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading || isManualRefreshing ? 'animate-spin' : ''}`}
              />
              <span>{isCoolingDown ? `تحديث الآن (${cooldownSeconds}ث)` : 'تحديث الآن'}</span>
            </button>
            <div className="w-8 h-8 rounded-lg bg-white p-1 flex items-center justify-center ring-1 ring-secondary/30">
              <SafeImage
                src={shipment?.companyLogoUrl || activeBranding?.logoUrl || ''}
                alt={shipment?.companyName || activeBranding?.name || 'بوابة التاجر'}
                className="w-full h-full object-contain"
                fallbackIcon="local_shipping"
              />
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-20 pb-10 space-y-4 text-right">
        {error && (
          <div className="bg-error-container/25 border border-error/20 rounded-xl p-4 flex items-center justify-between gap-3">
            <span className="text-xs text-error font-semibold">{error}</span>
            <button
              type="button"
              onClick={() => void loadDetails()}
              className="px-3 py-1.5 rounded-lg bg-error text-on-error text-xs font-bold shrink-0"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {loading && !shipment ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-20 bg-surface-container rounded-xl" />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="h-64 bg-surface-container rounded-xl" />
              <div className="h-64 bg-surface-container rounded-xl" />
            </div>
          </div>
        ) : !shipment ? (
          <div className="bg-surface-container rounded-xl p-8 text-center space-y-3 flex flex-col items-center">
            <Package className="w-9 h-9 text-outline" />
            <p className="text-sm font-bold text-on-surface">لم يتم العثور على بيانات الشحنة</p>
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2 rounded-lg bg-secondary text-on-secondary text-xs font-bold"
            >
              العودة
            </button>
          </div>
        ) : (
          <>
            {/* AWB Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-surface-container rounded-xl p-4 shadow-md">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-surface-container-high text-primary shrink-0">
                  <Package className="w-5 h-5" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-[11px] text-on-surface-variant">رقم البوليصة المرجعي</span>
                  <div className="flex items-center gap-1.5" dir="ltr">
                    <span className="font-telemetry text-base font-bold text-primary tracking-wider truncate">
                      {shipment.trackingNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => onCopyAwb(shipment.trackingNumber)}
                      title="نسخ رقم البوليصة"
                      className="p-1 rounded bg-surface-container-highest hover:bg-surface-bright text-on-surface-variant transition-colors shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPrintModalOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-semibold transition-colors shadow-sm"
                >
                  <Printer className="w-4 h-4 text-tertiary" />
                  <span>طباعة البوليصة</span>
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  aria-label="مشاركة"
                  className="w-10 h-10 flex items-center justify-center rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Direct Merchant Return Handover Card (single_map ONLY) */}
            {isSingleMap &&
              (shipment.returnPendingConfirmation && !shipment.returnConfirmed ? (
                <section className="bg-amber-500/10 border border-amber-500/35 rounded-2xl p-4 shadow-md space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                        <RotateCcw className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="text-sm sm:text-base font-bold text-on-surface">
                          مرتجعات بانتظار تأكيد الاستلام
                        </h2>
                        <p className="text-[11px] text-on-surface-variant">
                          طلب المندوب تسليم هذا المرتجع إليك مباشرة — أكّد الاستلام لإسقاطه من عهدته.
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                        shipment.returnType === 'partial'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-error/15 text-error'
                      }`}
                    >
                      {shipment.returnType === 'partial' ? 'مرتجع جزئي' : 'مرتجع كلي'}
                    </span>
                  </div>

                  <div className="bg-surface-container rounded-xl p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-on-surface-variant">رقم الشحنة:</span>
                      <span className="font-telemetry font-bold text-primary" dir="ltr">
                        {shipment.trackingNumber}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-on-surface-variant">المندوب:</span>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-on-surface">
                          {courierName || 'غير محدد'}
                        </span>
                        {courierPhone && (
                          <a
                            href={formatTelHref(courierPhone)}
                            className="inline-flex items-center gap-1 text-[11px] font-telemetry font-bold text-primary hover:underline"
                            dir="ltr"
                          >
                            <Phone className="w-3 h-3" />
                            <span>{courierPhone}</span>
                          </a>
                        )}
                      </div>
                    </div>
                    {shipment.returnDetails && (
                      <div className="pt-2 border-t border-outline-variant/15">
                        <span className="text-[11px] font-semibold text-error">
                          الجزء المرتجع:{' '}
                        </span>
                        <span className="text-on-surface leading-relaxed">
                          {shipment.returnDetails}
                        </span>
                      </div>
                    )}
                    {shipment.returnType === 'partial' && shipment.deliveredDetails && (
                      <div className="pt-1.5">
                        <span className="text-[11px] font-semibold text-secondary">
                          الجزء المُسلّم للعميل:{' '}
                        </span>
                        <span className="text-on-surface leading-relaxed">
                          {shipment.deliveredDetails}
                        </span>
                      </div>
                    )}
                    {shipment.returnRequestedAt && (
                      <div className="pt-1.5 text-[11px] text-on-surface-variant font-telemetry">
                        وقت طلب تسليم المرتجع:{' '}
                        <span dir="ltr" className="inline-block">
                          {formatTimelineDateTime(shipment.returnRequestedAt)}
                        </span>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setReturnConfirmError(null);
                      setReturnConfirmOpen(true);
                    }}
                    className="w-full h-11 rounded-xl bg-secondary hover:bg-secondary/90 text-on-secondary text-sm font-bold flex items-center justify-center gap-2 shadow-md transition-colors"
                  >
                    <PackageCheck className="w-5 h-5" />
                    <span>تأكيد استلام المرتجع</span>
                  </button>
                </section>
              ) : shipment.returnConfirmed ? (
                <section className="bg-secondary/10 border border-secondary/30 rounded-2xl p-4 shadow-sm space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-secondary">
                      <PackageCheck className="w-5 h-5 shrink-0" />
                      <h2 className="text-sm font-bold">تم تأكيد استلام المرتجع</h2>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-secondary/15 text-secondary text-[11px] font-bold">
                      {shipment.returnType === 'partial' ? 'مرتجع جزئي' : 'مرتجع كلي'}
                    </span>
                  </div>
                  {(shipment.returnDetails || shipment.deliveredDetails || shipment.returnConfirmedAt) && (
                    <div className="text-xs text-on-surface-variant space-y-1">
                      {shipment.returnDetails && (
                        <p>
                          <span className="font-semibold text-on-surface">الجزء المرتجع: </span>
                          {shipment.returnDetails}
                        </p>
                      )}
                      {shipment.returnType === 'partial' && shipment.deliveredDetails && (
                        <p>
                          <span className="font-semibold text-on-surface">الجزء المُسلّم: </span>
                          {shipment.deliveredDetails}
                        </p>
                      )}
                      {shipment.returnConfirmedAt && (
                        <p className="font-telemetry text-[11px]">
                          وقت التأكيد:{' '}
                          <span dir="ltr" className="inline-block">
                            {formatTimelineDateTime(shipment.returnConfirmedAt)}
                          </span>
                        </p>
                      )}
                    </div>
                  )}
                </section>
              ) : null)}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left Column on Desktop */}
              <div className="lg:col-span-6 space-y-4">
                {/* Live Status Hero Banner */}
                <div className="relative overflow-hidden rounded-xl bg-surface-container-low p-5 shadow-xl">
                  <div className="relative z-10 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-bold flex items-center gap-1.5 ${
                          isShipmentReturnedOrCancelled
                            ? 'text-error'
                            : isShipmentTransit
                            ? 'text-tertiary'
                            : isShipmentDelivered
                            ? 'text-secondary'
                            : 'text-primary'
                        }`}
                      >
                        {isShipmentReturnedOrCancelled ? (
                          <AlertTriangle className="w-4 h-4" />
                        ) : isShipmentDelivered ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : (
                          <Truck className="w-4 h-4" />
                        )}
                        {formatMerchantStatusLabel({
                          isSingleMap,
                          statusKey: shipment.statusKey,
                          statusLabel: shipment.statusLabel,
                          statusId: shipment.statusId,
                          hasCourier: Boolean(shipment.courierId || courierName),
                        })}
                      </span>
                      <span className="text-[11px] text-on-surface-variant font-telemetry">
                        #{shipment.statusId}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between mt-1">
                      <div>
                        <span className="text-xs text-on-surface-variant block">تاريخ تسجيل الشحنة</span>
                        <p className="text-sm font-bold text-on-surface mt-0.5 font-telemetry">
                          {shipment.etaLabel || shipment.createdAt || '—'}
                        </p>
                      </div>
                      {shipment.weight ? (
                        <div className="text-left">
                          <span className="text-xs text-secondary font-telemetry font-semibold">
                            {shipment.weight} كجم
                          </span>
                        </div>
                      ) : null}
                    </div>

                    <div className="w-full bg-surface-container-highest h-1.5 rounded-full overflow-hidden mt-1">
                      <div className={`bg-secondary h-full rounded-full transition-all duration-500 ${progressWidth}`} />
                    </div>
                  </div>
                </div>

                {/* Live Field Tracking Card (Hidden when live_map_enabled is false) */}
                {liveMapEnabled && (() => {
                  const hasValidCoords =
                    (effectiveMapLocation.mode === 'live' ||
                      effectiveMapLocation.mode === 'locked') &&
                    typeof effectiveMapLocation.lat === 'number' &&
                    typeof effectiveMapLocation.lng === 'number';
                  const isLiveMode = effectiveMapLocation.mode === 'live' && hasValidCoords;
                  const isLockedMode = effectiveMapLocation.mode === 'locked' && hasValidCoords;
                  const isLockedError =
                    isLockedMode &&
                    (shipment.statusKey === 'returned' || shipment.statusKey === 'cancelled');
                  const modeBadgeLabel =
                    effectiveMapLocation.label ||
                    (isLiveMode
                      ? 'موقع المندوب المباشر الآن'
                      : shipment.statusKey === 'delivered'
                      ? 'موقع التسليم'
                      : shipment.statusKey === 'returned'
                      ? 'موقع الرفض'
                      : 'موقع تنفيذ الحالة');

                  return (
                    <div className="bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
                      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 bg-surface-container-low/70">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              isLiveMode
                                ? 'bg-secondary/15 text-secondary'
                                : isLockedError
                                ? 'bg-error/15 text-error'
                                : isLockedMode
                                ? 'bg-tertiary/15 text-tertiary'
                                : 'bg-surface-container-high text-on-surface-variant'
                            }`}
                          >
                            {isLiveMode ? (
                              <Bike className="w-4 h-4" />
                            ) : isLockedMode ? (
                              <Lock className="w-4 h-4" />
                            ) : (
                              <MapPin className="w-4 h-4" />
                            )}
                          </div>
                          <div className="flex flex-col text-right">
                            <span className="text-xs font-bold text-on-surface">
                              التتبع الميداني المباشر
                            </span>
                            <span className="text-[11px] text-on-surface-variant">
                              {[shipment.governorate, shipment.area, shipment.neighborhood]
                                .filter(Boolean)
                                .join(' - ') || 'متابعة خط السير'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {isLiveMode && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-secondary/15 border border-secondary/30 text-secondary text-[11px] font-bold">
                              <span className="w-2 h-2 rounded-full bg-secondary" />
                              <span>{modeBadgeLabel}</span>
                            </span>
                          )}
                          {isLockedMode && (
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-bold ${
                                isLockedError
                                  ? 'bg-error/15 border-error/30 text-error'
                                  : shipment.statusKey === 'delivered'
                                  ? 'bg-secondary/15 border-secondary/30 text-secondary'
                                  : 'bg-tertiary/15 border-tertiary/30 text-tertiary'
                              }`}
                            >
                              <Lock className="w-3 h-3" />
                              <span>{modeBadgeLabel}</span>
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={handleManualRefresh}
                            disabled={loading || isManualRefreshing || isCoolingDown}
                            className="px-2.5 py-1.5 rounded-lg bg-surface-container-high text-secondary text-[11px] font-bold flex items-center gap-1 hover:bg-surface-bright transition-colors disabled:opacity-60"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                loading || isManualRefreshing ? 'animate-spin' : ''
                              }`}
                            />
                            <span>
                              {isCoolingDown ? `تحديث الآن (${cooldownSeconds}ث)` : 'تحديث الآن'}
                            </span>
                          </button>
                          {hasValidCoords && (
                            <button
                              type="button"
                              onClick={() => setIsMapExpanded(true)}
                              className="px-2.5 py-1.5 rounded-lg bg-surface-container-high text-primary text-[11px] font-semibold flex items-center gap-1 hover:bg-surface-bright transition-colors"
                            >
                              <Maximize2 className="w-3.5 h-3.5" />
                              <span>توسيع الخريطة</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {hasValidCoords ? (
                        <>
                          <div className="relative z-0 isolate w-full h-56 bg-surface-container-lowest">
                            <ShipmentLeafletCanvas
                              lat={effectiveMapLocation.lat!}
                              lng={effectiveMapLocation.lng!}
                              mode={effectiveMapLocation.mode as 'live' | 'locked'}
                              statusId={shipment.statusId}
                              statusKey={shipment.statusKey}
                              label={modeBadgeLabel}
                              updatedAt={effectiveMapLocation.updatedAt}
                              courierName={courierName}
                              courierPhone={courierPhone}
                              enableLayerToggle={isSingleMap}
                              className="w-full h-full"
                            />
                          </div>
                          <div className="px-4 py-2.5 bg-surface-container-low/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-variant">
                            <span className="font-telemetry" dir="ltr">
                              {effectiveMapLocation.lat!.toFixed(5)},{' '}
                              {effectiveMapLocation.lng!.toFixed(5)}
                            </span>
                            <div className="flex items-center gap-2">
                              {effectiveMapLocation.updatedAt && (
                                <span className="font-telemetry">
                                  {isLockedMode ? 'وقت التثبيت:' : 'آخر تحديث:'}{' '}
                                  <span dir="ltr" className="inline-block">
                                    {formatTimelineDateTime(effectiveMapLocation.updatedAt)}
                                  </span>
                                </span>
                              )}
                              {isLiveMode && (!isSingleMap || !isTerminalState) && (
                                <span className="text-secondary font-semibold">
                                  تحديث تلقائي كل {activePollSeconds} ث
                                </span>
                              )}
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="h-44 px-5 flex flex-col items-center justify-center text-center gap-2.5 bg-surface-container-lowest/60">
                          <div className="w-11 h-11 rounded-full bg-surface-container-high text-on-surface-variant flex items-center justify-center">
                            <MapPinOff className="w-5 h-5" />
                          </div>
                          <p className="text-xs font-bold text-on-surface">
                            بانتظار تسجيل إحداثيات المندوب
                          </p>
                          <p className="text-[11px] text-on-surface-variant max-w-xs leading-relaxed">
                            سيظهر موقع المندوب المباشر أو موقع تنفيذ الحالة على الخريطة التفاعلية فور
                            تسجيل الإحداثيات من التطبيق الميداني.
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Courier Info Card */}
                <div className="bg-surface-container rounded-xl p-4 shadow-md space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        <AnimatedAvatar
                          variant="courier"
                          size="md"
                          label={courierName || 'مندوب التوصيل'}
                        />
                        {courierName && (
                          <span className="absolute bottom-0 left-0 w-3 h-3 bg-secondary rounded-full border-2 border-surface" />
                        )}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <h3 className="text-sm font-bold text-on-surface truncate">
                          {courierName || 'لم يتم إسناد مندوب بعد'}
                        </h3>
                        {courierPhone ? (
                          <span
                            className="text-xs font-telemetry text-secondary font-semibold mt-0.5"
                            dir="ltr"
                          >
                            {courierPhone}
                          </span>
                        ) : (
                          <span className="text-xs text-on-surface-variant">
                            {courierName
                              ? 'مندوب التوصيل المخصص للشحنة'
                              : 'سيتم تعيين المندوب عند خروج الشحنة للتوزيع'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {courierPhone && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-outline-variant/10">
                      <a
                        href={formatTelHref(courierPhone)}
                        className="flex-1 min-w-[120px] py-2.5 px-3 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Phone className="w-4 h-4" />
                        <span>اتصال بالمندوب</span>
                      </a>
                      <a
                        href={formatWhatsAppHref(courierPhone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-w-[120px] py-2.5 px-3 rounded-lg bg-secondary/15 hover:bg-secondary/25 text-secondary text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>مراسلة واتساب</span>
                      </a>
                    </div>
                  )}
                </div>

                {/* Merchant Note Section */}
                <div className="bg-surface-container rounded-xl p-4 shadow-md space-y-3">
                  <div className="flex items-center gap-1.5">
                    <MessageSquarePlus className="w-5 h-5 text-primary" />
                    <h3 className="text-sm font-bold text-on-surface">ملاحظات التاجر</h3>
                  </div>

                  {(shipment.notes || (shipment.merchantNotes && shipment.merchantNotes.length > 0)) && (
                    <div className="space-y-1.5">
                      {shipment.notes && (
                        <div className="bg-surface-container-low rounded-lg p-2.5 text-xs text-on-surface">
                          {shipment.notes}
                        </div>
                      )}
                      {shipment.merchantNotes?.map((mNote, idx) => (
                        <div
                          key={idx}
                          className="bg-surface-container-low rounded-lg p-2.5 text-xs text-on-surface"
                        >
                          {mNote}
                        </div>
                      ))}
                    </div>
                  )}

                  <form onSubmit={handleAddNote} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="أضف ملاحظة لإدارة العمليات أو المندوب..."
                      className="flex-1 min-w-0 bg-surface-container-lowest text-on-surface text-xs rounded-lg px-3 py-2.5 outline-none focus:ring-1 focus:ring-primary/40 text-right"
                    />
                    <VoiceInputButton
                      fieldKey="tracking-note"
                      size="sm"
                      value={noteInput}
                      onValueChange={setNoteInput}
                      label="إملاء ملاحظة للشحنة"
                      onError={onShowToast}
                    />
                    <button
                      type="submit"
                      disabled={isAddingNote || !noteInput.trim()}
                      className="px-3.5 sm:px-4 py-2.5 rounded-lg bg-primary text-on-primary text-xs font-bold shrink-0 disabled:opacity-50"
                    >
                      {isAddingNote ? 'جاري الحفظ...' : 'إضافة ملاحظة'}
                    </button>
                  </form>
                </div>
              </div>

              {/* Right Column on Desktop */}
              <div className="lg:col-span-6 space-y-4">
                {/* Interactive Detailed Tracking Timeline */}
                <div className="bg-surface-container rounded-xl p-4 shadow-md flex flex-col">
                  <div className="flex items-center justify-between pb-3 mb-2">
                    <h3 className="text-sm font-bold text-on-surface">سجل التحركات والحالات</h3>
                    <span className="text-xs text-primary font-telemetry">
                      {timeline.length} محطات
                    </span>
                  </div>

                  {timeline.length === 0 ? (
                    <div className="py-4 text-center text-xs text-on-surface-variant">
                      تم تسجيل الشحنة ولا توجد تحديثات إضافية حتى الآن.
                    </div>
                  ) : (
                    <div className="relative flex flex-col space-y-4 pr-3">
                      <div className="absolute right-[19px] top-3 bottom-3 w-0.5 bg-surface-container-highest" />
                      {timeline.map((step, idx) => (
                        <div
                          key={idx}
                          className={`relative flex items-start gap-3 ${
                            step.state === 'pending' ? 'opacity-45' : ''
                          }`}
                        >
                          {step.state === 'completed' ? (
                            <div className="relative z-10 flex items-center justify-center w-4 h-4 mt-1 rounded-full bg-secondary text-on-secondary shrink-0">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </div>
                          ) : step.state === 'active' ? (
                            <div className="relative z-10 flex items-center justify-center w-4 h-4 mt-1 shrink-0">
                              <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-primary ring-4 ring-primary/25" />
                            </div>
                          ) : (
                            <div className="relative z-10 flex items-center justify-center w-4 h-4 mt-1 rounded-full bg-surface-container-highest shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-on-surface-variant" />
                            </div>
                          )}

                          <div
                            className={`flex-1 flex flex-col min-w-0 ${
                              step.state === 'active' ? 'p-2.5 rounded-lg bg-surface-container-high' : ''
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`text-xs font-bold ${
                                  step.state === 'active' ? 'text-primary' : 'text-on-surface'
                                }`}
                              >
                                {isSingleMap &&
                                step.statusId !== undefined &&
                                (!step.title || step.title.trim() === 'تحديث حالة الشحنة')
                                  ? formatMerchantStatusLabel({
                                      isSingleMap: true,
                                      statusId: step.statusId,
                                      statusLabel: step.title,
                                    })
                                  : step.title}
                              </span>
                              <span
                                dir="ltr"
                                className={`text-[11px] font-telemetry shrink-0 ${
                                  step.state === 'active' ? 'text-secondary font-bold' : 'text-on-surface-variant'
                                }`}
                              >
                                {isSingleMap ? formatTimelineDateTime(step.time) : step.time}
                              </span>
                            </div>
                            {step.description && (
                              <span className="text-xs text-on-surface-variant mt-0.5">{step.description}</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Customer & Destination Card */}
                <div className="bg-surface-container rounded-xl p-4 shadow-md flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-5 h-5 text-primary shrink-0" />
                      <h3 className="text-sm font-bold text-on-surface">بيانات المستلم والوجهة</h3>
                    </div>
                    <span className="text-xs text-on-surface-variant truncate">
                      {[shipment.governorate, shipment.area, shipment.neighborhood]
                        .filter(Boolean)
                        .join(' - ') || 'توصيل للعميل'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1 gap-2">
                    <span className="text-sm font-bold text-on-surface truncate">{shipment.customerName}</span>
                    {shipment.customerPhone && (
                      <span className="font-telemetry text-xs text-secondary font-semibold shrink-0" dir="ltr">
                        {shipment.customerPhone}
                      </span>
                    )}
                  </div>
                  {shipment.fullAddress && (
                    <div className="flex items-start gap-2 text-on-surface-variant">
                      <MapPin className="w-4 h-4 text-tertiary shrink-0 mt-0.5" />
                      <span className="text-xs leading-relaxed">{shipment.fullAddress}</span>
                    </div>
                  )}
                </div>

                {/* Financial Breakdown Card (Dynamic Currency) */}
                <div className="bg-surface-container rounded-xl p-4 shadow-md flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Banknote className="w-5 h-5 text-tertiary shrink-0" />
                      <h3 className="text-sm font-bold text-on-surface">المبالغ والتحصيل</h3>
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        isSingleMap && singleMapFinancials
                          ? singleMapFinancials.totalDue > 0
                            ? 'text-tertiary'
                            : 'text-secondary'
                          : shipment.paymentMethod === 'cod' || shipment.totalAmount > 0
                          ? 'text-tertiary'
                          : 'text-secondary'
                      }`}
                    >
                      {isSingleMap && singleMapFinancials
                        ? singleMapFinancials.paymentLabel
                        : shipment.paymentMethod === 'prepaid_full'
                        ? 'مدفوع مسبقاً بالكامل'
                        : shipment.paymentMethod === 'prepaid_customer_shipping'
                        ? 'مدفوع مسبقاً (الشحن فقط)'
                        : shipment.paymentMethod === 'prepaid' && shipment.totalAmount <= 0
                        ? 'مدفوع إلكترونياً'
                        : 'الدفع عند الاستلام (COD)'}
                    </span>
                  </div>

                  {isSingleMap && singleMapFinancials ? (
                    <div className="flex flex-col gap-2 pt-1 text-xs">
                      <div className="flex items-center justify-between text-on-surface-variant gap-2">
                        <span>قيمة الشحنة:</span>
                        <span className="font-telemetry font-semibold text-on-surface">
                          {formatCleanNumber(singleMapFinancials.orderAmount)} {activeCurrency}
                          {(shipment.paymentMethod === 'prepaid_customer_shipping' ||
                            shipment.paymentMethod === 'prepaid_full') && (
                            <span className="text-[11px] text-secondary mr-1">(مدفوع مسبقاً)</span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-on-surface-variant gap-2">
                        <span>رسوم الشحن:</span>
                        <span className="font-telemetry font-semibold text-on-surface">
                          {formatCleanNumber(singleMapFinancials.shippingFee)} {activeCurrency}
                          {singleMapFinancials.isShippingOnMerchant &&
                            shipment.paymentMethod !== 'prepaid_full' && (
                              <span className="text-[11px] text-amber-300 mr-1">
                                ({shipment.shippingPayer === 'free' ? 'مجاني' : 'على المتجر'})
                              </span>
                            )}
                        </span>
                      </div>
                      <div className="h-[1px] bg-surface-container-highest my-0.5" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-on-surface">
                          الإجمالي المطلوب تحصيله من العميل:
                        </span>
                        <span className="font-telemetry text-base text-secondary font-bold">
                          {formatCleanNumber(singleMapFinancials.totalDue)} {activeCurrency}
                          {singleMapFinancials.dueSubtitle && (
                            <span className="text-[11px] font-semibold text-on-surface-variant mr-1">
                              ({singleMapFinancials.dueSubtitle})
                            </span>
                          )}
                        </span>
                      </div>
                      {typeof singleMapFinancials.merchantNet === 'number' && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-on-surface-variant pt-1.5 border-t border-outline-variant/10">
                          <span>صافي مستحقات المتجر:</span>
                          <span
                            className={`font-telemetry font-bold ${
                              singleMapFinancials.merchantNet < 0 ? 'text-amber-300' : 'text-primary'
                            }`}
                          >
                            {formatCleanNumber(singleMapFinancials.merchantNet)} {activeCurrency}
                            {shipment.paymentMethod === 'prepaid_full' &&
                              singleMapFinancials.merchantNet < 0 && (
                                <span className="text-[11px] font-normal text-on-surface-variant mr-1">
                                  (يُخصم الشحن)
                                </span>
                              )}
                          </span>
                        </div>
                      )}
                      {[8, 10].includes(shipment.statusId) &&
                        typeof shipment.collectedAmount === 'number' && (
                          <div className="flex items-center justify-between text-on-surface-variant pt-1 border-t border-outline-variant/10">
                            <span>المحصّل فعلياً:</span>
                            <span className="font-telemetry font-bold text-secondary">
                              {formatCleanNumber(shipment.collectedAmount)} {activeCurrency}
                            </span>
                          </div>
                        )}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 pt-1 text-xs">
                      <div className="flex items-center justify-between text-on-surface-variant">
                        <span>قيمة الشحنة:</span>
                        <span className="font-telemetry font-semibold text-on-surface">
                          {formatCleanNumber(shipment.shipmentValue)} {activeCurrency}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-on-surface-variant">
                        <span>رسوم الشحن:</span>
                        <span className="font-telemetry font-semibold text-on-surface">
                          {formatCleanNumber(shipment.shippingFee)} {activeCurrency}
                        </span>
                      </div>
                      <div className="h-[1px] bg-surface-container-highest my-0.5" />
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-on-surface">الإجمالي المطلوب تحصيله:</span>
                        <span className="font-telemetry text-base text-secondary font-bold">
                          {formatCleanNumber(shipment.totalAmount)} {activeCurrency}
                        </span>
                      </div>
                      {[8, 10].includes(shipment.statusId) &&
                        typeof shipment.collectedAmount === 'number' && (
                          <div className="flex items-center justify-between text-on-surface-variant pt-1 border-t border-outline-variant/10">
                            <span>المحصّل فعلياً:</span>
                            <span className="font-telemetry font-bold text-secondary">
                              {formatCleanNumber(shipment.collectedAmount)} {activeCurrency}
                            </span>
                          </div>
                        )}
                    </div>
                  )}
                </div>

                {/* Bottom Action Triggers */}
                <div className="flex flex-col gap-2.5 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <a
                      href={buildCustomerWhatsAppUrl({
                        phone: shipment.customerPhone || '',
                        trackingNumber: shipment.trackingNumber,
                        customerName: shipment.customerName,
                        contentDescription: shipment.contentDescription,
                        paymentMethod: shipment.paymentMethod,
                        codAmount: effectiveCustomerDue,
                        shippingFee: shipment.shippingFee,
                        currencySymbol: activeCurrency,
                        branding: activeBranding,
                        companyName: shipment.companyName,
                        isSingleMap,
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold transition-all shadow-lg active:scale-[0.99]"
                    >
                      <MessageCircle className="w-5 h-5 shrink-0" />
                      <span>ابعت للعميل واتساب</span>
                    </a>

                    <button
                      type="button"
                      onClick={handleShare}
                      className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-primary hover:bg-primary-fixed-dim text-on-primary text-sm font-bold transition-all shadow-lg active:scale-[0.99]"
                    >
                      <Send className="w-5 h-5 shrink-0" />
                      <span>مشاركة بيانات التتبع مع العميل</span>
                    </button>
                  </div>

                  {canCancel && (
                    <button
                      type="button"
                      onClick={() => setCancelConfirmOpen(true)}
                      className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-error-container/25 hover:bg-error-container/40 text-error text-xs font-bold transition-colors"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>إلغاء الشحنة</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </main>

      {/* Cancel Shipment Confirmation Modal */}
      {cancelConfirmOpen && shipment && (
        <div className="fixed inset-0 z-50 flex items-end lg:items-center justify-center p-4 bg-surface-container-lowest/90">
          <div className="w-full max-w-md bg-surface-container-high rounded-2xl p-5 shadow-2xl flex flex-col gap-4 text-right">
            <div className="w-12 h-12 rounded-full bg-error/15 text-error flex items-center justify-center self-center">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="text-base font-bold text-on-surface">تأكيد إلغاء الشحنة</h3>
              <p className="text-xs text-on-surface-variant leading-relaxed">
                هل أنت متأكد من إلغاء الشحنة رقم{' '}
                <span className="font-telemetry font-bold text-primary" dir="ltr">
                  {shipment.trackingNumber}
                </span>
                ؟
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => void handleCancelShipment()}
                className="flex-1 h-11 rounded-lg bg-error text-on-error text-xs font-bold disabled:opacity-60"
              >
                {isCancelling ? 'جاري الإلغاء...' : 'تأكيد الإلغاء'}
              </button>
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => setCancelConfirmOpen(false)}
                className="flex-1 h-11 rounded-lg bg-surface-container text-on-surface text-xs font-semibold"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Interactive Leaflet Map Modal */}
      {liveMapEnabled &&
        isMapExpanded &&
        shipment &&
        (effectiveMapLocation.mode === 'live' || effectiveMapLocation.mode === 'locked') &&
        typeof effectiveMapLocation.lat === 'number' &&
        typeof effectiveMapLocation.lng === 'number' && (
          <div className="fixed inset-0 z-50 bg-surface flex flex-col">
            <header className="pt-safe bg-surface-container-low/95 px-4 py-3 flex items-center justify-between gap-3 border-b border-surface-container-highest shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setIsMapExpanded(false)}
                  aria-label="إغلاق الخريطة"
                  className="w-10 h-10 flex items-center justify-center rounded-xl bg-surface-container-high hover:bg-surface-bright text-on-surface transition-colors shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
                <div className="flex flex-col text-right min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-on-surface">
                      التتبع الميداني المباشر
                    </span>
                    <span className="font-telemetry text-xs text-primary font-bold" dir="ltr">
                      {shipment.trackingNumber}
                    </span>
                  </div>
                  <span className="text-[11px] text-on-surface-variant truncate">
                    {effectiveMapLocation.label ||
                      (effectiveMapLocation.mode === 'live'
                        ? 'موقع المندوب المباشر الآن'
                        : 'موقع تنفيذ الحالة')}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {effectiveMapLocation.mode === 'live' ? (
                  <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-secondary/15 border border-secondary/30 text-secondary text-xs font-bold">
                    <span className="w-2 h-2 rounded-full bg-secondary" />
                    <span>موقع المندوب المباشر الآن</span>
                  </span>
                ) : (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-tertiary/15 border border-tertiary/30 text-tertiary text-xs font-bold">
                    <Lock className="w-3.5 h-3.5" />
                    <span>{effectiveMapLocation.label || 'موقع مثبت'}</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={loading || isManualRefreshing || isCoolingDown}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container-high hover:bg-surface-bright text-xs font-bold text-secondary disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      loading || isManualRefreshing ? 'animate-spin' : ''
                    }`}
                  />
                  <span>{isCoolingDown ? `تحديث الآن (${cooldownSeconds}ث)` : 'تحديث الآن'}</span>
                </button>
                {effectiveMapLocation.mode === 'live' && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMapExpanded(false);
                      onExpandMap(shipment.trackingNumber);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-surface-container-high hover:bg-surface-bright text-xs font-semibold text-primary"
                  >
                    <Map className="w-4 h-4" />
                    <span>خريطة الأسطول</span>
                  </button>
                )}
              </div>
            </header>

            <div className="flex-1 min-h-0 relative bg-surface-container-lowest">
              <ShipmentLeafletCanvas
                lat={effectiveMapLocation.lat}
                lng={effectiveMapLocation.lng}
                mode={effectiveMapLocation.mode}
                statusId={shipment.statusId}
                statusKey={shipment.statusKey}
                label={
                  effectiveMapLocation.label ||
                  (effectiveMapLocation.mode === 'live'
                    ? 'موقع المندوب المباشر الآن'
                    : 'موقع تنفيذ الحالة')
                }
                updatedAt={effectiveMapLocation.updatedAt}
                courierName={courierName}
                courierPhone={courierPhone}
                zoom={15}
                enableLayerToggle={isSingleMap}
                className="w-full h-full"
              />
            </div>

            <footer className="bg-surface-container-low/95 px-4 py-3 border-t border-surface-container-highest flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant shrink-0">
              <div className="flex flex-wrap items-center gap-3">
                {courierName && effectiveMapLocation.mode === 'live' && (
                  <span className="text-on-surface font-semibold">المندوب: {courierName}</span>
                )}
                {courierPhone && effectiveMapLocation.mode === 'live' && (
                  <div className="flex items-center gap-1.5">
                    <a
                      href={formatTelHref(courierPhone)}
                      className="px-2.5 py-1 rounded-lg bg-primary/15 text-primary font-bold inline-flex items-center gap-1"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span dir="ltr" className="font-telemetry">
                        {courierPhone}
                      </span>
                    </a>
                    <a
                      href={formatWhatsAppHref(courierPhone)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-lg bg-secondary/15 text-secondary font-bold inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>واتساب</span>
                    </a>
                  </div>
                )}
                {effectiveMapLocation.updatedAt && (
                  <span className="font-telemetry">
                    {effectiveMapLocation.mode === 'locked' ? 'وقت التثبيت:' : 'آخر تحديث:'}{' '}
                    <span dir="ltr" className="inline-block">
                      {formatTimelineDateTime(effectiveMapLocation.updatedAt)}
                    </span>
                  </span>
                )}
              </div>
              <span className="font-telemetry text-primary" dir="ltr">
                {effectiveMapLocation.lat.toFixed(5)}, {effectiveMapLocation.lng.toFixed(5)}
              </span>
            </footer>
          </div>
        )}
      {printModalOpen && shipment && (
        <WaybillPrintModal
          shipmentId={shipment.id}
          fallbackShipment={shipment}
          branding={activeBranding}
          isSingleBranch={isSingleBranch}
          currencySymbol={activeCurrency}
          onClose={() => setPrintModalOpen(false)}
        />
      )}

      {isSingleMap && returnConfirmOpen && shipment && (
        <ReturnConfirmModal
          shipment={shipment}
          isSubmitting={isConfirmingReturn}
          error={returnConfirmError}
          onConfirm={() => void handleConfirmReturnReceipt()}
          onClose={() => {
            if (isConfirmingReturn) return;
            setReturnConfirmOpen(false);
            setReturnConfirmError(null);
          }}
        />
      )}
    </div>
  );
};
