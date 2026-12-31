import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  BadgeCheck,
  Banknote,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Edit3,
  Eye,
  IdCard,
  Link2,
  LocateFixed,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Trash2,
  Truck,
  UserCheck,
  Warehouse,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSolarMapTheme } from '../hooks/useSolarMapTheme';
import {
  ApiError,
  calculatePrice,
  createShipment,
  fetchMeta,
  geocodeSearch,
  getStoredCurrencySymbol,
  lookupRecipientByPhone,
  submitQuickOrderBatch,
} from '../services/api';
import {
  AreaOption,
  BranchMode,
  GeocodeSearchResult,
  GovernorateOption,
  IntakeType,
  NeighborhoodOption,
  PaymentMethod,
  PriceCalculation,
  QuickOrderDraft,
  ServiceOption,
  TenantBranding,
} from '../types/logistics';
import {
  parseCoordinatesFromInput,
  reverseGeocodeEsri,
  smartCascadeGeocode,
} from '../utils/esriGeocoder';
import {
  buildBatchSummaryWhatsAppUrl,
  buildCustomerWhatsAppUrl,
  formatCleanNumber,
  getCustomerDoorAmount,
  getMerchantShippingDeduction,
  getPaymentShortLabel,
  isPrepaidPayment,
  mergeFullAddress,
  normalizePhoneDigits,
} from '../utils/formatters';
import { VoiceInputButton } from './VoiceInputButton';
import { attachEsriWithOsmFallback } from '../utils/leafletTiles';
import { createPickerPinIcon } from '../utils/mapMarkers';
import {
  clearOrderDraft,
  findLocalRecipient,
  loadMultiOrderCart,
  loadOrderDraft,
  loadSmartChips,
  loadSmartDefaults,
  MultiOrderCartItem,
  recordOrderSmartChips,
  saveLocalRecipient,
  saveMultiOrderCart,
  saveOrderDraft,
  saveSmartDefaults,
  SmartChipsHistory,
} from '../utils/orderStorage';
import { isPositiveId } from '../utils/whatsappParser';
import { BulkOrderFinalItem, BulkSmartPasteModal } from './BulkSmartPasteModal';
import { WaybillPrintModal } from './WaybillPrintModal';

interface CreateOrderScreenProps {
  currencySymbol?: string;
  branding?: TenantBranding | null;
  branchMode?: BranchMode;
  isSingleBranch?: boolean;
  liveMapEnabled?: boolean;
  onShipmentCreated: (result: { id: string; trackingNumber: string }) => void;
  onShowToast: (msg: string) => void;
}

const DEFAULT_CENTER = { lat: 30.0444, lng: 31.2357 };

export const CreateOrderScreen: React.FC<CreateOrderScreenProps> = ({
  currencySymbol,
  branding,
  branchMode,
  isSingleBranch = false,
  liveMapEnabled = true,
  onShipmentCreated,
  onShowToast,
}) => {
  const isSingleMap = (branchMode ?? branding?.branchMode) === 'single_map';

  const [governorates, setGovernorates] = useState<GovernorateOption[]>([]);
  const [areas, setAreas] = useState<AreaOption[]>([]);
  const [neighborhoods, setNeighborhoods] = useState<NeighborhoodOption[]>([]);
  const [neighborhoodsByArea, setNeighborhoodsByArea] = useState<Record<string, NeighborhoodOption[]>>({});
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [metaCurrency, setMetaCurrency] = useState<string | undefined>(undefined);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const initialDefaults = useMemo(() => loadSmartDefaults(), []);
  const initialDraft = useMemo(() => loadOrderDraft(), []);

  const [customerName, setCustomerName] = useState(() => initialDraft?.customerName || '');
  const [customerPhone, setCustomerPhone] = useState(() => initialDraft?.customerPhone || '');
  const [governorateId, setGovernorateId] = useState(
    () => initialDraft?.governorateId || initialDefaults.governorateId || ''
  );
  const [areaId, setAreaId] = useState(
    () => initialDraft?.areaId || initialDefaults.areaId || ''
  );
  const [neighborhoodId, setNeighborhoodId] = useState(() =>
    isSingleMap ? initialDraft?.neighborhoodId || '' : ''
  );
  // Street / map-synced address (separate from building/floor/apt so map NEVER wipes details)
  const [address, setAddress] = useState(() => initialDraft?.streetAddress || '');
  const [addressDetail, setAddressDetail] = useState(() => initialDraft?.addressDetail || '');
  const [intakeType, setIntakeType] = useState<IntakeType>(() =>
    isSingleMap ? 'pickup' : initialDraft?.intakeType || initialDefaults.intakeType || 'pickup'
  );
  const [readyForPickup, setReadyForPickup] = useState(true);
  const [serviceId, setServiceId] = useState(() => initialDraft?.serviceId || '');
  const [weight, setWeight] = useState<number>(
    () => initialDraft?.weight ?? initialDefaults.weight ?? 1
  );
  const [pieces, setPieces] = useState<number>(() => initialDraft?.pieces ?? 1);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    () => initialDraft?.paymentMethod || 'cod'
  );
  const [shipmentValue, setShipmentValue] = useState(() => initialDraft?.shipmentValue || '');
  const [contentDescription, setContentDescription] = useState(
    () => initialDraft?.contentDescription || ''
  );
  const [allowExchange, setAllowExchange] = useState(() => Boolean(initialDraft?.allowExchange));
  const [allowOpen, setAllowOpen] = useState(
    () => initialDraft?.allowOpen ?? Boolean(initialDefaults.allowOpen)
  );
  const [notes, setNotes] = useState(() => initialDraft?.notes || '');

  const [priceCalc, setPriceCalc] = useState<PriceCalculation | null>(null);
  const [priceLoading, setPriceLoading] = useState(false);

  // Repeat Customer Lookup & Smart Chips State
  const [lookupLoading, setLookupLoading] = useState(false);
  const [repeatCustomerBadge, setRepeatCustomerBadge] = useState<string | null>(null);
  const lastLookedUpPhoneRef = useRef<string>('');
  const lookupSkipRef = useRef(false);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const [smartChips, setSmartChips] = useState<SmartChipsHistory>(() => loadSmartChips());

  // Persistent Multi-Order Cart & Bulk Paste State
  const [cartItems, setCartItems] = useState<MultiOrderCartItem[]>(() => loadMultiOrderCart());
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [isSendingCart, setIsSendingCart] = useState(false);

  // 3-Way Recipient Location Picker State
  const [draftCoords, setDraftCoords] = useState<{ lat: number; lng: number }>(
    () => initialDraft?.confirmedCoords || DEFAULT_CENTER
  );
  const [hasMovedPin, setHasMovedPin] = useState(() => Boolean(initialDraft?.confirmedCoords));
  const [confirmedCoords, setConfirmedCoords] = useState<{ lat: number; lng: number } | null>(
    () => initialDraft?.confirmedCoords || null
  );
  const [gpsLoading, setGpsLoading] = useState(false);
  const [mapsLinkInput, setMapsLinkInput] = useState(() => initialDraft?.mapsLinkInput || '');
  const [mapsParseHint, setMapsParseHint] = useState<string | null>(null);
  const [geocodeQuery, setGeocodeQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeocodeSearchResult[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [searchHint, setSearchHint] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [regionLocating, setRegionLocating] = useState(false);
  const [confirmingLocation, setConfirmingLocation] = useState(false);
  const lastSuggestionLabelRef = useRef<string>('');
  const lastRegionKeyRef = useRef<string>('');
  const regionAbortRef = useRef<AbortController | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const solarTheme = useSolarMapTheme(draftCoords.lat, draftCoords.lng);

  const submitLockRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastCreatedBanner, setLastCreatedBanner] = useState<{
    id: string;
    trackingNumber: string;
    customerName: string;
    customerPhone: string;
    governorate: string;
    area: string;
    fullAddress: string;
    contentDescription: string;
    paymentMethod: PaymentMethod;
    codAmount: number;
    shippingFee: number;
    totalCod: number;
    weight: number;
    pieces: number;
    allowExchange: boolean;
    allowOpen: boolean;
    notes: string;
  } | null>(null);
  const [batchResultBanner, setBatchResultBanner] = useState<{
    totalOrders: number;
    succeeded: Array<{
      trackingNumber: string;
      customerName: string;
      customerPhone: string;
      codAmount: number;
      shippingFee?: number;
      paymentMethod: PaymentMethod;
      contentDescription: string;
    }>;
    failed: Array<{ customerName: string; error: string }>;
    totalCod: number;
    summaryText?: string;
  } | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);

  const activeCurrency =
    priceCalc?.currencySymbol || metaCurrency || currencySymbol || getStoredCurrencySymbol();

  const loadMeta = async () => {
    setMetaLoading(true);
    setMetaError(null);
    try {
      const meta = await fetchMeta();
      setGovernorates(meta.governorates);
      setAreas(meta.areas);
      if (isSingleMap) {
        setNeighborhoods(meta.neighborhoods || []);
        setNeighborhoodsByArea(meta.neighborhoodsByArea || {});
      }
      setServices(meta.services);
      if (meta.currencySymbol) {
        setMetaCurrency(meta.currencySymbol);
      }
      if (meta.governorates.length > 0) {
        setGovernorateId((prev) => {
          if (prev && meta.governorates.some((g) => g.id === prev)) {
            setAreaId((prevArea) => {
              if (
                prevArea &&
                meta.areas.some(
                  (a) => a.id === prevArea && (!a.governorateId || a.governorateId === prev)
                )
              ) {
                return prevArea;
              }
              const firstArea = meta.areas.find((a) => a.governorateId === prev);
              return firstArea ? firstArea.id : '';
            });
            return prev;
          }
          const savedGov = initialDefaults.governorateId;
          const validGov =
            savedGov && meta.governorates.some((g) => g.id === savedGov)
              ? savedGov
              : meta.governorates[0].id;
          const savedArea = initialDefaults.areaId;
          const validArea =
            savedArea &&
            meta.areas.some(
              (a) => a.id === savedArea && (!a.governorateId || a.governorateId === validGov)
            )
              ? savedArea
              : meta.areas.find((a) => a.governorateId === validGov)?.id || '';
          setAreaId(validArea);
          return validGov;
        });
      }
      if (meta.services.length > 0) {
        setServiceId((prev) =>
          prev && meta.services.some((s) => s.id === prev) ? prev : meta.services[0].id
        );
      }
    } catch (err) {
      setMetaError(err instanceof ApiError ? err.message : 'تعذر تحميل المحافظات والمناطق');
    } finally {
      setMetaLoading(false);
    }
  };

  useEffect(() => {
    void loadMeta();
  }, []);

  // Persist multi-order cart in localStorage
  useEffect(() => {
    saveMultiOrderCart(cartItems);
  }, [cartItems]);

  // Auto-save current single-order draft in localStorage (cleared ONLY on successful submit)
  useEffect(() => {
    const hasMeaningfulInput =
      customerName.trim().length > 0 ||
      customerPhone.trim().length > 0 ||
      address.trim().length > 0 ||
      addressDetail.trim().length > 0 ||
      shipmentValue.trim().length > 0 ||
      contentDescription.trim().length > 0 ||
      notes.trim().length > 0;
    if (!hasMeaningfulInput) return;
    saveOrderDraft({
      customerName,
      customerPhone,
      governorateId,
      areaId,
      ...(isSingleMap && neighborhoodId ? { neighborhoodId } : {}),
      streetAddress: address,
      addressDetail,
      intakeType,
      serviceId,
      weight,
      pieces,
      paymentMethod,
      shipmentValue,
      contentDescription,
      allowExchange,
      allowOpen,
      notes,
      mapsLinkInput,
      confirmedCoords,
    });
  }, [
    customerName,
    customerPhone,
    governorateId,
    areaId,
    neighborhoodId,
    address,
    addressDetail,
    intakeType,
    serviceId,
    weight,
    pieces,
    paymentMethod,
    shipmentValue,
    contentDescription,
    allowExchange,
    allowOpen,
    notes,
    mapsLinkInput,
    confirmedCoords,
  ]);

  // Non-blocking repeat customer lookup on phone entry (server API + localStorage fallback)
  useEffect(() => {
    if (lookupSkipRef.current) {
      lookupSkipRef.current = false;
      return;
    }
    const cleaned = normalizePhoneDigits(customerPhone).replace(/[^\d+]/g, '').trim();
    if (cleaned.length < 9) {
      setRepeatCustomerBadge(null);
      if (cleaned.length < 6) {
        lastLookedUpPhoneRef.current = '';
      }
      return;
    }
    if (cleaned === lastLookedUpPhoneRef.current) return;

    const matchByName = <T extends { id: string; name: string }>(
      list: T[],
      targetName?: string
    ): T | undefined => {
      if (!targetName) return undefined;
      const clean = (s: string) =>
        s
          .toLowerCase()
          .replace(/[أإآ]/g, 'ا')
          .replace(/ة/g, 'ه')
          .replace(/ى/g, 'ي')
          .replace(/\s+/g, ' ')
          .trim();
      const needle = clean(targetName);
      if (!needle) return undefined;
      return (
        list.find((item) => clean(item.name) === needle) ||
        list.find((item) => clean(item.name).includes(needle) || needle.includes(clean(item.name)))
      );
    };

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLookupLoading(true);
      let applied = false;
      try {
        const res = await lookupRecipientByPhone(cleaned, controller.signal);
        if (controller.signal.aborted) return;
        lastLookedUpPhoneRef.current = cleaned;

        if (res && res.found) {
          applied = true;
          if (res.name) setCustomerName(res.name);
          const street = res.streetAddress || res.address;
          if (street) setAddress(street);
          if (res.addressDetail) {
            setAddressDetail(res.addressDetail);
          }
          if (res.mapsUrl) setMapsLinkInput(res.mapsUrl);
          if (
            liveMapEnabled &&
            typeof res.lat === 'number' &&
            typeof res.lng === 'number' &&
            res.lat !== 0 &&
            res.lng !== 0
          ) {
            const pt = { lat: Number(res.lat.toFixed(6)), lng: Number(res.lng.toFixed(6)) };
            setDraftCoords(pt);
            setConfirmedCoords(pt);
            setHasMovedPin(true);
            if (mapInstanceRef.current) {
              mapInstanceRef.current.flyTo([pt.lat, pt.lng], 15, { duration: 0.5 });
            }
          }
          let resolvedGovId = res.governorateId;
          if (!resolvedGovId && res.governorateName) {
            resolvedGovId = matchByName(governorates, res.governorateName)?.id;
          }
          if (resolvedGovId && governorates.some((g) => g.id === resolvedGovId)) {
            setGovernorateId(resolvedGovId);
          }
          let resolvedAreaId = res.areaId;
          if (!resolvedAreaId && res.areaName) {
            const pool = resolvedGovId
              ? areas.filter((a) => !a.governorateId || a.governorateId === resolvedGovId)
              : areas;
            resolvedAreaId = matchByName(pool, res.areaName)?.id;
          }
          if (resolvedAreaId && areas.some((a) => a.id === resolvedAreaId)) {
            setAreaId(resolvedAreaId);
          }
          setRepeatCustomerBadge('عميل متكرر — تم تحميل بياناته تلقائياً');
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        lastLookedUpPhoneRef.current = cleaned;
      } finally {
        if (!controller.signal.aborted) {
          if (!applied) {
            const localRec = findLocalRecipient(cleaned);
            if (localRec) {
              if (localRec.name) setCustomerName(localRec.name);
              if (localRec.streetAddress) setAddress(localRec.streetAddress);
              if (localRec.addressDetail) setAddressDetail(localRec.addressDetail);
              if (localRec.mapsUrl) setMapsLinkInput(localRec.mapsUrl);
              if (localRec.governorateId && governorates.some((g) => g.id === localRec.governorateId)) {
                setGovernorateId(localRec.governorateId);
              }
              if (localRec.areaId && areas.some((a) => a.id === localRec.areaId)) {
                setAreaId(localRec.areaId);
              }
              if (
                liveMapEnabled &&
                typeof localRec.lat === 'number' &&
                typeof localRec.lng === 'number' &&
                localRec.lat !== 0 &&
                localRec.lng !== 0
              ) {
                const pt = {
                  lat: Number(localRec.lat.toFixed(6)),
                  lng: Number(localRec.lng.toFixed(6)),
                };
                setDraftCoords(pt);
                setConfirmedCoords(pt);
                setHasMovedPin(true);
                if (mapInstanceRef.current) {
                  mapInstanceRef.current.flyTo([pt.lat, pt.lng], 15, { duration: 0.5 });
                }
              }
              setRepeatCustomerBadge('عميل متكرر — تم تحميل بياناته تلقائياً');
            } else {
              setRepeatCustomerBadge(null);
            }
          }
          setLookupLoading(false);
        }
      }
    }, 450);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [customerPhone, governorates, areas, liveMapEnabled]);

  // Strictly restrict areas to the selected governorate within the merchant's package
  const filteredAreas = useMemo(() => {
    if (!governorateId) return areas;
    const hasGovLinks = areas.some((a) => a.governorateId && a.governorateId !== '');
    if (!hasGovLinks) return areas;
    return areas.filter((a) => a.governorateId === governorateId);
  }, [areas, governorateId]);

  const selectedGovernorate = useMemo(
    () => governorates.find((g) => g.id === governorateId) || null,
    [governorates, governorateId]
  );

  const selectedArea = useMemo(
    () => filteredAreas.find((a) => a.id === areaId) || null,
    [filteredAreas, areaId]
  );

  const hasNeighborhoodFeature =
    isSingleMap &&
    (neighborhoods.length > 0 || Object.keys(neighborhoodsByArea).length > 0);

  const areaNeighborhoods = useMemo(() => {
    if (!hasNeighborhoodFeature || !isPositiveId(areaId)) return [];
    const key = String(areaId).trim();
    const mapped = neighborhoodsByArea[key];
    if (Array.isArray(mapped) && mapped.length > 0) {
      return mapped.filter((n) => isPositiveId(n.id));
    }
    return neighborhoods.filter(
      (n) => isPositiveId(n.id) && String(n.areaId).trim() === key
    );
  }, [hasNeighborhoodFeature, areaId, neighborhoodsByArea, neighborhoods]);

  const neighborhoodNameById = useMemo(() => {
    const map = new Map<string, string>();
    if (!hasNeighborhoodFeature) return map;
    neighborhoods.forEach((n) => map.set(n.id, n.name));
    Object.values(neighborhoodsByArea).forEach((list) => {
      list.forEach((n) => map.set(n.id, n.name));
    });
    return map;
  }, [hasNeighborhoodFeature, neighborhoods, neighborhoodsByArea]);

  useEffect(() => {
    if (!neighborhoodId) return;
    if (!hasNeighborhoodFeature || !isPositiveId(areaId) || areaNeighborhoods.length === 0) {
      setNeighborhoodId('');
      return;
    }
    if (!areaNeighborhoods.some((n) => n.id === neighborhoodId)) {
      setNeighborhoodId('');
    }
  }, [hasNeighborhoodFeature, areaId, areaNeighborhoods, neighborhoodId]);

  useEffect(() => {
    if (!governorateId) return;
    const numericVal = paymentMethod === 'cod' ? parseFloat(shipmentValue || '0') || 0 : 0;

    const timer = setTimeout(async () => {
      setPriceLoading(true);
      try {
        const res = await calculatePrice({
          governorate_id: governorateId,
          area_id: areaId || undefined,
          ...(hasNeighborhoodFeature
            ? { neighborhood_id: isPositiveId(neighborhoodId) ? neighborhoodId : null }
            : {}),
          weight,
          shipment_value: numericVal,
          service_id: serviceId || undefined,
        });
        setPriceCalc(res);
      } catch {
        // Keep previous price if transient error occurs
      } finally {
        setPriceLoading(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [
    governorateId,
    areaId,
    neighborhoodId,
    hasNeighborhoodFeature,
    weight,
    shipmentValue,
    paymentMethod,
    serviceId,
  ]);

  // Initialize Leaflet Map for Recipient Location Picker only when liveMapEnabled is true
  useEffect(() => {
    if (!liveMapEnabled) {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        markerRef.current = null;
      }
      return;
    }
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [draftCoords.lat, draftCoords.lng],
      zoom: 12,
      zoomControl: true,
      attributionControl: false,
    });

    const detachTiles = attachEsriWithOsmFallback(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const next = {
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      };
      setDraftCoords(next);
      setHasMovedPin(true);
      setConfirmedCoords(null);
      setFallbackNotice(null);
      lastSuggestionLabelRef.current = '';
    });

    mapInstanceRef.current = map;

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 200);

    return () => {
      window.clearTimeout(resizeTimer);
      detachTiles();
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
  }, [liveMapEnabled]);

  // Sync draggable pin on Leaflet map
  useEffect(() => {
    if (!liveMapEnabled) return;
    const map = mapInstanceRef.current;
    if (!map) return;

    const isConfirmed =
      !!confirmedCoords &&
      confirmedCoords.lat === draftCoords.lat &&
      confirmedCoords.lng === draftCoords.lng;

    const icon = createPickerPinIcon(isConfirmed);

    if (markerRef.current) {
      markerRef.current.setLatLng([draftCoords.lat, draftCoords.lng]);
      markerRef.current.setIcon(icon);
    } else {
      const marker = L.marker([draftCoords.lat, draftCoords.lng], {
        icon,
        draggable: true,
      }).addTo(map);
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        setDraftCoords({
          lat: Number(pos.lat.toFixed(6)),
          lng: Number(pos.lng.toFixed(6)),
        });
        setHasMovedPin(true);
        setConfirmedCoords(null);
        setFallbackNotice(null);
        lastSuggestionLabelRef.current = '';
      });
      markerRef.current = marker;
    }
  }, [liveMapEnabled, draftCoords, confirmedCoords]);

  const focusMapOnPoint = (lat: number, lng: number, zoom = 15, markPinMoved = true) => {
    const clean = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    setDraftCoords(clean);
    if (markPinMoved) {
      setHasMovedPin(true);
    }
    setConfirmedCoords(null);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo([clean.lat, clean.lng], zoom, { duration: 0.65 });
    }
  };

  // Automatically center Leaflet map on selected area (or governorate) coordinates,
  // falling back to smart geocoding if server metadata lacks lat/lng.
  useEffect(() => {
    if (!liveMapEnabled || !governorateId) return;
    const regionKey = `${governorateId}:${areaId || ''}`;
    if (lastRegionKeyRef.current === regionKey) return;

    const isInitialRegion = lastRegionKeyRef.current === '';
    lastRegionKeyRef.current = regionKey;

    if (regionAbortRef.current) {
      regionAbortRef.current.abort();
      regionAbortRef.current = null;
    }

    const hasAreaCoords =
      typeof selectedArea?.lat === 'number' && typeof selectedArea?.lng === 'number';
    const hasGovCoords =
      typeof selectedGovernorate?.lat === 'number' && typeof selectedGovernorate?.lng === 'number';

    const applyRegionPoint = (lat: number, lng: number, zoom: number) => {
      const clean = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
      setDraftCoords(clean);
      setHasMovedPin(false);
      setConfirmedCoords(null);
      setSuggestions([]);
      setSuggestionsOpen(false);
      setSearchHint(null);
      lastSuggestionLabelRef.current = '';
      if (mapInstanceRef.current) {
        if (isInitialRegion) {
          mapInstanceRef.current.setView([clean.lat, clean.lng], zoom);
        } else {
          mapInstanceRef.current.flyTo([clean.lat, clean.lng], zoom, { duration: 0.65 });
        }
      }
    };

    if (hasAreaCoords) {
      setFallbackNotice(null);
      applyRegionPoint(selectedArea!.lat!, selectedArea!.lng!, 14);
      return;
    }

    // Center immediately on governorate coords if available while optionally refining to area
    if (hasGovCoords) {
      setFallbackNotice(null);
      applyRegionPoint(selectedGovernorate!.lat!, selectedGovernorate!.lng!, 12);
      if (!selectedArea?.name) return;
    }

    const govName = selectedGovernorate?.name || '';
    const areaName = selectedArea?.name || '';
    if (!govName && !areaName) return;

    const controller = new AbortController();
    regionAbortRef.current = controller;
    setRegionLocating(true);

    smartCascadeGeocode({
      area: areaName,
      governorate: govName,
      currencySymbol: activeCurrency,
      regionOnly: true,
      signal: controller.signal,
    })
      .then((res) => {
        if (!res || controller.signal.aborted) return;
        applyRegionPoint(res.lat, res.lng, res.zoom);
        if (!isInitialRegion && res.notice) {
          setFallbackNotice(res.notice);
        }
      })
      .catch((err) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          // Keep existing map view silently on transient geocoding failures
        }
      })
      .finally(() => {
        if (regionAbortRef.current === controller) {
          regionAbortRef.current = null;
          setRegionLocating(false);
        }
      });

    return () => {
      controller.abort();
      if (regionAbortRef.current === controller) {
        regionAbortRef.current = null;
      }
    };
  }, [liveMapEnabled, governorateId, areaId, selectedArea, selectedGovernorate, activeCurrency]);

  // Scoped server-side geocode search restricted to selected governorate & area
  useEffect(() => {
    if (!liveMapEnabled) {
      setSuggestions([]);
      setSuggestionsOpen(false);
      setSearchHint(null);
      return;
    }
    const query = geocodeQuery.trim();
    if (query.length < 2 || !governorateId) {
      setSuggestions([]);
      setSuggestionsOpen(false);
      setSearchHint(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSuggestLoading(true);
      setSearchHint(null);
      try {
        const res = await geocodeSearch({
          governorate_id: governorateId,
          area_id: areaId || undefined,
          q: query,
          signal: controller.signal,
        });
        const merged: GeocodeSearchResult[] = [...res.results];
        if (
          res.primary &&
          !merged.some(
            (r) =>
              Math.abs(r.lat - res.primary!.lat) < 0.00001 &&
              Math.abs(r.lng - res.primary!.lng) < 0.00001
          )
        ) {
          merged.unshift(res.primary);
        }
        setSuggestions(merged);
        setSuggestionsOpen(merged.length > 0);
        if (merged.length === 0) {
          setSearchHint('لا توجد نتائج مطابقة داخل المحافظة/المنطقة المحددة');
        }
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setSuggestions([]);
        }
      } finally {
        setSuggestLoading(false);
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [liveMapEnabled, geocodeQuery, governorateId, areaId]);

  const handleRunScopedSearch = async (overrideQuery?: string) => {
    const rawQuery = (overrideQuery !== undefined ? overrideQuery : geocodeQuery || address).trim();
    const govName = selectedGovernorate?.name || '';
    const areaName = selectedArea?.name || '';

    if (!governorateId && !govName && !areaName && rawQuery.length < 2) {
      onShowToast('يرجى اختيار المحافظة أو كتابة العنوان أولاً للبحث على الخريطة');
      return;
    }

    setSuggestLoading(true);
    setSearchHint(null);
    setFallbackNotice(null);
    setSuggestionsOpen(false);

    try {
      const result = await smartCascadeGeocode({
        address: rawQuery,
        area: areaName,
        governorate: govName,
        currencySymbol: activeCurrency,
        regionOnly: rawQuery.length < 2,
        serverSearchFn:
          governorateId && rawQuery.length >= 2
            ? async (q, signal) => {
                const res = await geocodeSearch({
                  governorate_id: governorateId,
                  area_id: areaId || undefined,
                  q,
                  signal,
                });
                const merged: GeocodeSearchResult[] = [...res.results];
                if (
                  res.primary &&
                  !merged.some(
                    (r) =>
                      Math.abs(r.lat - res.primary!.lat) < 0.00001 &&
                      Math.abs(r.lng - res.primary!.lng) < 0.00001
                  )
                ) {
                  merged.unshift(res.primary);
                }
                setSuggestions(merged);
                if (merged.length > 1) {
                  setSuggestionsOpen(true);
                }
                const target = res.primary || merged[0] || null;
                return {
                  primary: target ? { lat: target.lat, lng: target.lng, label: target.label } : null,
                  center: res.center || null,
                };
              }
            : undefined,
      });

      if (result) {
        if (result.matchLevel === 'exact') {
          lastSuggestionLabelRef.current = result.label;
          setFallbackNotice(null);
          if (address.trim() === '' && rawQuery) {
            setAddress(rawQuery);
          }
          onShowToast('تم تحديد الموقع — اسحب الدبوس للتعديل الدقيق ثم اضغط اعتماد');
        } else {
          lastSuggestionLabelRef.current = '';
          const msg =
            result.notice || 'تم تقريب الخريطة إلى المنطقة — اسحب الدبوس لتحديد نقطتك بالضبط';
          setFallbackNotice(msg);
          onShowToast(msg);
        }
        focusMapOnPoint(result.lat, result.lng, result.zoom, true);
      } else {
        setSearchHint('تعذر العثور على الموقع، يمكنك تحريك الخريطة وسحب الدبوس يدوياً');
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        onShowToast(err instanceof ApiError ? err.message : 'تعذر البحث الجغرافي حالياً');
      }
    } finally {
      setSuggestLoading(false);
    }
  };

  const handleAddressInputChange = (val: string) => {
    setAddress(val);
  };

  const handleSelectSuggestion = (item: GeocodeSearchResult) => {
    setSuggestionsOpen(false);
    setSearchHint(null);
    setGeocodeQuery(item.label);
    lastSuggestionLabelRef.current = item.label;
    focusMapOnPoint(item.lat, item.lng, 16, true);
    if (address.trim() === '') {
      setAddress(item.label);
    }
    onShowToast('تم تحريك الدبوس إلى الموقع المختار — يمكنك سحبه أو اعتماده');
  };

  // Method 1: GPS
  const handleGetGps = () => {
    setMapsParseHint(null);
    if (!('geolocation' in navigator)) {
      onShowToast('المتصفح لا يدعم خدمة تحديد الموقع (GPS)');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        setFallbackNotice(null);
        lastSuggestionLabelRef.current = '';
        focusMapOnPoint(pos.coords.latitude, pos.coords.longitude, 16);
        onShowToast('تم تحديد موقعك الحالي — اضغط "✅ اعتماد هذا الموقع" للتثبيت');
      },
      (geoErr) => {
        setGpsLoading(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          onShowToast('تم رفض إذن الوصول للموقع، يمكنك لصق رابط جوجل أو سحب الدبوس');
        } else {
          onShowToast('تعذر التقاط إشارة GPS حالياً');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  // Method 2: Google Maps Link or Direct Coordinates
  const handleMapsLinkChange = (value: string) => {
    setMapsLinkInput(value);
    const extracted = parseCoordinatesFromInput(value);
    if (extracted) {
      setMapsParseHint(null);
      setFallbackNotice(null);
      lastSuggestionLabelRef.current = '';
      focusMapOnPoint(extracted.lat, extracted.lng, 16);
      onShowToast('تم استخراج الإحداثيات — اضغط "✅ اعتماد هذا الموقع" للتثبيت');
      return;
    }
    const trimmed = value.trim().toLowerCase();
    if (trimmed.includes('goo.gl') || trimmed.includes('maps.app')) {
      setMapsParseHint(
        'الروابط المختصرة لا تحتوي على الإحداثيات مباشرة؛ افتح الرابط وانسخ الرابط الكامل أو اكتب: 30.0444, 31.2357'
      );
    } else if (trimmed.length > 6) {
      setMapsParseHint('صيغة غير مكتملة — الصق رابط Google Maps الكامل أو الإحداثيات مثل: 30.0444, 31.2357');
    } else {
      setMapsParseHint(null);
    }
  };

  // Confirm Location Button ("✅ اعتماد هذا الموقع")
  const handleConfirmLocation = async () => {
    setConfirmingLocation(true);
    try {
      const confirmed = { lat: draftCoords.lat, lng: draftCoords.lng };
      setConfirmedCoords(confirmed);
      setHasMovedPin(true);

      // CRITICAL: Never clear or overwrite merchant's manually typed address.
      // Only populate address automatically if the address input is currently empty.
      if (address.trim() === '') {
        if (lastSuggestionLabelRef.current) {
          setAddress(lastSuggestionLabelRef.current);
        } else {
          const rev = await reverseGeocodeEsri(confirmed.lat, confirmed.lng);
          if (rev && address.trim() === '') {
            setAddress(rev);
          }
        }
      }

      onShowToast('تم اعتماد موقع المستلم وتثبيت الإحداثيات بنجاح');
    } finally {
      setConfirmingLocation(false);
    }
  };

  const isPrepaidSelected = isPrepaidPayment(paymentMethod);
  const numericCod =
    paymentMethod === 'cod' ? parseFloat(normalizePhoneDigits(shipmentValue || '0')) || 0 : 0;
  const computedShippingFee = priceCalc ? priceCalc.shippingFee : 0;
  const computedTotalCod = priceCalc
    ? priceCalc.totalCod
    : numericCod + computedShippingFee;
  const customerDoorAmount = isSingleMap
    ? getCustomerDoorAmount({
        paymentMethod,
        codAmount: numericCod,
        shippingFee: computedShippingFee,
        totalCodFromServer: priceCalc?.totalCod,
      })
    : computedTotalCod;
  const merchantShippingDeduction = isSingleMap
    ? getMerchantShippingDeduction({
        paymentMethod,
        shippingFee: computedShippingFee,
      })
    : 0;
  const computedNetAmount = isSingleMap
    ? paymentMethod === 'prepaid_full'
      ? -merchantShippingDeduction
      : paymentMethod === 'prepaid_customer_shipping'
      ? 0
      : priceCalc
      ? priceCalc.netAmount
      : numericCod
    : priceCalc
    ? priceCalc.netAmount
    : numericCod;
  const pricingError =
    priceCalc && priceCalc.found === false && priceCalc.error ? priceCalc.error : null;

  const totalCartCod = useMemo(
    () =>
      cartItems.reduce((sum, item) => {
        if (isSingleMap) {
          return (
            sum +
            getCustomerDoorAmount({
              paymentMethod: item.paymentMethod,
              codAmount: item.codAmount,
              shippingFee: item.shippingFee ?? 0,
            })
          );
        }
        return sum + (isPrepaidPayment(item.paymentMethod) ? 0 : item.codAmount);
      }, 0),
    [cartItems, isSingleMap]
  );

  const areaNameById = useMemo(
    () => new Map(areas.map((a) => [a.id, a.name])),
    [areas]
  );
  const govNameById = useMemo(
    () => new Map(governorates.map((g) => [g.id, g.name])),
    [governorates]
  );

  const validAreaChips = useMemo(
    () => smartChips.areas.filter((chip) => areas.some((a) => a.id === chip.value)).slice(0, 6),
    [smartChips.areas, areas]
  );

  const resetCustomerFieldsKeepDefaults = () => {
    setCustomerName('');
    setCustomerPhone('');
    setAddress('');
    setAddressDetail('');
    setContentDescription('');
    setShipmentValue('');
    setPaymentMethod('cod');
    setAllowExchange(false);
    setPieces(1);
    setNotes('');
    setNeighborhoodId('');
    setConfirmedCoords(null);
    setHasMovedPin(false);
    setGeocodeQuery('');
    setMapsLinkInput('');
    setMapsParseHint(null);
    setSearchHint(null);
    setFallbackNotice(null);
    setRepeatCustomerBadge(null);
    lastLookedUpPhoneRef.current = '';
    lastSuggestionLabelRef.current = '';
    window.setTimeout(() => phoneInputRef.current?.focus(), 60);
  };

  const persistUsedDefaultsAndChips = (params: {
    govId: string;
    aId: string;
    inType: IntakeType;
    w: number;
    open: boolean;
    codAmt: number;
    content: string;
  }) => {
    saveSmartDefaults({
      governorateId: params.govId,
      areaId: params.aId,
      intakeType: isSingleMap ? 'pickup' : params.inType,
      weight: params.w,
      allowOpen: params.open,
    });
    const nextChips = recordOrderSmartChips({
      price: params.codAmt > 0 ? params.codAmt : undefined,
      content: params.content,
      areaId: params.aId,
      areaName: areaNameById.get(params.aId),
    });
    setSmartChips(nextChips);
  };

  const buildCurrentOrderSnapshot = (): MultiOrderCartItem | null => {
    const trimmedReceiverName = customerName.trim();
    const cleanedPhone = normalizePhoneDigits(customerPhone);
    const fullMergedAddress = mergeFullAddress(address, addressDetail);

    if (!trimmedReceiverName) {
      setSubmitError('يرجى إدخال اسم العميل / المستلم.');
      return null;
    }
    if (cleanedPhone.length < 8) {
      setSubmitError('يرجى إدخال رقم موبايل صحيح.');
      phoneInputRef.current?.focus();
      return null;
    }
    if (!governorateId) {
      setSubmitError('يرجى اختيار المحافظة.');
      return null;
    }
    if (fullMergedAddress.length < 3) {
      setSubmitError('يرجى إدخال العنوان أو تفاصيل العمارة/الدور/الشقة.');
      return null;
    }

    const selectedPin = liveMapEnabled
      ? confirmedCoords ?? (hasMovedPin ? draftCoords : null)
      : null;

    setSubmitError(null);
    return {
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      customerName: trimmedReceiverName,
      customerPhone: cleanedPhone,
      governorateId,
      areaId,
      ...(hasNeighborhoodFeature
        ? { neighborhoodId: isPositiveId(neighborhoodId) ? neighborhoodId : '' }
        : {}),
      streetAddress: address.trim(),
      addressDetail: addressDetail.trim(),
      intakeType: isSingleMap ? 'pickup' : intakeType,
      serviceId: serviceId || undefined,
      weight,
      pieces,
      paymentMethod,
      codAmount: numericCod,
      shippingFee: computedShippingFee,
      contentDescription: contentDescription.trim(),
      allowExchange,
      allowOpen,
      notes: notes.trim(),
      mapsUrl: mapsLinkInput.trim() || undefined,
      lat: selectedPin ? Number(selectedPin.lat) : undefined,
      lng: selectedPin ? Number(selectedPin.lng) : undefined,
      isDraft: isSingleMap ? !readyForPickup : false,
    };
  };

  const handleAddToCart = (forceDraft = false) => {
    const baseItem = buildCurrentOrderSnapshot();
    if (!baseItem) return;
    const item: MultiOrderCartItem = forceDraft
      ? { ...baseItem, isDraft: true }
      : baseItem;

    setCartItems((prev) => [...prev, item]);
    persistUsedDefaultsAndChips({
      govId: item.governorateId,
      aId: item.areaId,
      inType: isSingleMap ? 'pickup' : item.intakeType,
      w: item.weight,
      open: item.allowOpen,
      codAmt: item.paymentMethod === 'cod' ? item.codAmount : 0,
      content: item.contentDescription,
    });
    saveLocalRecipient({
      phone: item.customerPhone,
      name: item.customerName,
      governorateId: item.governorateId,
      areaId: item.areaId,
      streetAddress: item.streetAddress,
      addressDetail: item.addressDetail,
      mapsUrl: item.mapsUrl,
      lat: item.lat,
      lng: item.lng,
    });
    clearOrderDraft();
    resetCustomerFieldsKeepDefaults();
    if (isSingleMap) {
      setReadyForPickup(true);
    }
    onShowToast(
      item.isDraft
        ? `تم حفظ الطلب كمسودة (${cartItems.length + 1} طلبات)`
        : `تمت إضافة الطلب للسلة (${cartItems.length + 1} طلبات)`
    );
  };

  const handleToggleCartItemDraft = (localId: string) => {
    setCartItems((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, isDraft: !item.isDraft } : item
      )
    );
  };

  const handleEditCartItem = (item: MultiOrderCartItem) => {
    lookupSkipRef.current = true;
    lastLookedUpPhoneRef.current = item.customerPhone;
    setCustomerName(item.customerName);
    setCustomerPhone(item.customerPhone);
    setGovernorateId(item.governorateId);
    setAreaId(item.areaId);
    setNeighborhoodId(isSingleMap ? item.neighborhoodId || '' : '');
    setAddress(item.streetAddress);
    setAddressDetail(item.addressDetail);
    setIntakeType(isSingleMap ? 'pickup' : item.intakeType);
    if (isSingleMap) {
      setReadyForPickup(!item.isDraft);
    }
    if (item.serviceId) setServiceId(item.serviceId);
    setWeight(item.weight);
    setPieces(item.pieces);
    setPaymentMethod(item.paymentMethod);
    setShipmentValue(isPrepaidPayment(item.paymentMethod) ? '0' : String(item.codAmount || ''));
    setContentDescription(item.contentDescription);
    setAllowExchange(item.allowExchange);
    setAllowOpen(item.allowOpen);
    setNotes(item.notes);
    setMapsLinkInput(item.mapsUrl || '');
    if (typeof item.lat === 'number' && typeof item.lng === 'number') {
      const pt = { lat: item.lat, lng: item.lng };
      setDraftCoords(pt);
      setConfirmedCoords(pt);
      setHasMovedPin(true);
    }
    setCartItems((prev) => prev.filter((x) => x.localId !== item.localId));
    setSubmitError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRemoveCartItem = (localId: string) => {
    setCartItems((prev) => prev.filter((x) => x.localId !== localId));
  };

  const executeBatchSubmission = async (itemsToSend: MultiOrderCartItem[]) => {
    if (itemsToSend.length === 0 || isSendingCart || isSubmitting) return;
    setIsSendingCart(true);
    setSubmitError(null);
    setBatchResultBanner(null);

    const succeeded: Array<{
      trackingNumber: string;
      customerName: string;
      customerPhone: string;
      codAmount: number;
      shippingFee?: number;
      paymentMethod: PaymentMethod;
      contentDescription: string;
    }> = [];
    const failed: Array<{ customerName: string; error: string }> = [];
    const failedIds = new Set<string>();
    let summaryText: string | undefined;

    try {
      const resolveBatchReceiverName = (item: unknown): string => {
        if (!item || typeof item !== 'object') return '';
        const rec = item as Record<string, unknown>;
        const raw =
          rec.receiver_name ??
          rec.recipient_name ??
          rec.customer_name ??
          rec.customerName ??
          rec.name ??
          '';
        return String(raw).trim();
      };

      // If single_map mode with multiple orders, attempt server batch endpoint first to get batches_summary
      if (isSingleMap && itemsToSend.length > 1) {
        try {
          const quickDrafts: QuickOrderDraft[] = itemsToSend.map((it) => {
            const cleanReceiverName = resolveBatchReceiverName(it);
            return {
              localId: it.localId,
              customerPhone: it.customerPhone,
              customerName: cleanReceiverName,
              governorateId: it.governorateId,
              areaId: it.areaId,
              ...(hasNeighborhoodFeature
                ? { neighborhoodId: isPositiveId(it.neighborhoodId) ? it.neighborhoodId : '' }
                : {}),
              address: mergeFullAddress(it.streetAddress, it.addressDetail),
              mapsUrl: it.mapsUrl,
              lat: it.lat,
              lng: it.lng,
              contentDescription: it.contentDescription,
              quantity: Math.max(1, it.pieces || 1),
              paymentMethod: it.paymentMethod,
              codAmount: isPrepaidPayment(it.paymentMethod) ? 0 : it.codAmount,
              shippingFee: it.shippingFee,
              notes: it.notes,
            };
          });
          const batchRes = await submitQuickOrderBatch(quickDrafts);
          summaryText = batchRes.batchesSummary?.message || batchRes.message;
          const partialFailedList = batchRes.failedOrders || [];
          const partialFailedIndices = new Set(
            partialFailedList
              .map((f) => f.index)
              .filter((n): n is number => typeof n === 'number')
          );
          const partialFailedPhones = new Set(
            partialFailedList
              .map((f) => normalizePhoneDigits(f.phone || ''))
              .filter(Boolean)
          );
          let trackCursor = 0;
          itemsToSend.forEach((it, idx) => {
            const normPhone = normalizePhoneDigits(it.customerPhone);
            const serverFail = partialFailedList.find(
              (f) =>
                (typeof f.index === 'number' && f.index === idx) ||
                (f.phone && normalizePhoneDigits(f.phone) === normPhone)
            );
            if (serverFail || partialFailedIndices.has(idx) || partialFailedPhones.has(normPhone)) {
              failedIds.add(it.localId);
              failed.push({
                customerName: it.customerName,
                error: serverFail?.error || 'فشل الإرسال',
              });
              return;
            }
            const awb = batchRes.trackingNumbers[trackCursor] || '';
            trackCursor += 1;
            const doorAmount = getCustomerDoorAmount({
              paymentMethod: it.paymentMethod,
              codAmount: it.codAmount,
              shippingFee: it.shippingFee ?? 0,
            });
            succeeded.push({
              trackingNumber: awb || `#${trackCursor}`,
              customerName: it.customerName,
              customerPhone: it.customerPhone,
              codAmount: doorAmount,
              shippingFee: it.shippingFee,
              paymentMethod: it.paymentMethod,
              contentDescription: it.contentDescription,
            });
            saveLocalRecipient({
              phone: it.customerPhone,
              name: it.customerName,
              governorateId: it.governorateId,
              areaId: it.areaId,
              streetAddress: it.streetAddress,
              addressDetail: it.addressDetail,
              mapsUrl: it.mapsUrl,
              lat: it.lat,
              lng: it.lng,
            });
            persistUsedDefaultsAndChips({
              govId: it.governorateId,
              aId: it.areaId,
              inType: it.intakeType,
              w: it.weight,
              open: it.allowOpen,
              codAmt: it.paymentMethod === 'cod' ? it.codAmount : 0,
              content: it.contentDescription,
            });
          });
          const sentIds = new Set(itemsToSend.map((it) => it.localId));
          setCartItems((prev) =>
            prev.filter((item) => !sentIds.has(item.localId) || failedIds.has(item.localId))
          );
          const totalCod = succeeded.reduce((s, r) => s + r.codAmount, 0);
          setBatchResultBanner({
            totalOrders: itemsToSend.length,
            succeeded,
            failed,
            totalCod,
            summaryText,
          });
          if (failed.length > 0) {
            setSubmitError(`نجح ${succeeded.length} · تعذر ${failed.length}: ${failed[0].error}`);
            onShowToast(`نجح ${succeeded.length} · تعذر ${failed.length} (محفوظة في السلة)`);
          } else {
            onShowToast(`تم إرسال ${succeeded.length} طلبات بنجاح`);
          }
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        } catch (err) {
          if (
            err instanceof ApiError &&
            ([400, 401, 403, 422, 429].includes(err.status) || err.status >= 500)
          ) {
            setSubmitError(err.message);
            onShowToast(err.message);
            return;
          }
          // Fallback to sequential createShipment below only when endpoint is unavailable (e.g., 404/network)
        }
      }

      for (const item of itemsToSend) {
        const cleanReceiverName = resolveBatchReceiverName(item);
        if (!cleanReceiverName) {
          failedIds.add(item.localId);
          failed.push({
            customerName: item.customerPhone || 'طلب بدون اسم',
            error: 'يرجى إدخال اسم المستلم (receiver_name).',
          });
          continue;
        }
        const mergedAddr = mergeFullAddress(item.streetAddress, item.addressDetail);
        try {
          const payload: Parameters<typeof createShipment>[0] = {
            receiver_name: cleanReceiverName,
            customer_name: cleanReceiverName,
            receiver_phone: (item.customerPhone || '').trim(),
            customer_phone: (item.customerPhone || '').trim(),
            phone: (item.customerPhone || '').trim(),
            governorate_id: item.governorateId,
            area_id: item.areaId || undefined,
            ...(hasNeighborhoodFeature
              ? {
                  neighborhood_id: isPositiveId(item.neighborhoodId)
                    ? item.neighborhoodId
                    : null,
                }
              : {}),
            receiver_address: mergedAddr.trim(),
            address: mergedAddr.trim(),
            intake_type: isSingleMap ? 'pickup' : item.intakeType,
            weight: item.weight,
            pieces: item.pieces,
            shipment_value: isPrepaidPayment(item.paymentMethod) ? 0 : item.codAmount,
            service_id: item.serviceId || undefined,
            content_description: item.contentDescription || undefined,
            allow_exchange: item.allowExchange ? 1 : 0,
            allow_open: item.allowOpen ? 1 : 0,
            notes: item.notes || undefined,
          };
          if (isSingleMap) {
            const isPrepaidItem = isPrepaidPayment(item.paymentMethod);
            const merchantPays = item.paymentMethod === 'prepaid_full';
            payload.cod_amount = isPrepaidItem ? 0 : item.codAmount;
            payload.payment_method = item.paymentMethod;
            payload.is_prepaid = isPrepaidItem ? 1 : 0;
            payload.shipping_payer = merchantPays ? 'merchant' : 'customer';
            payload.merchant_pays_shipping = merchantPays ? 1 : 0;
            payload.collect_shipping_from_customer = merchantPays ? 0 : 1;
          }
          if (typeof item.lat === 'number' && typeof item.lng === 'number') {
            payload.dest_lat = item.lat;
            payload.dest_lng = item.lng;
            payload.lat = item.lat;
            payload.lng = item.lng;
            payload.address_lat = item.lat;
            payload.address_lng = item.lng;
            payload.recipient_lat = item.lat;
            payload.recipient_lng = item.lng;
          }
          const res = await createShipment(payload);
          succeeded.push({
            trackingNumber: res.trackingNumber,
            customerName: item.customerName,
            customerPhone: item.customerPhone,
            codAmount: isSingleMap
              ? getCustomerDoorAmount({
                  paymentMethod: item.paymentMethod,
                  codAmount: item.codAmount,
                  shippingFee: item.shippingFee ?? 0,
                })
              : isPrepaidPayment(item.paymentMethod)
              ? 0
              : item.codAmount,
            shippingFee: item.shippingFee,
            paymentMethod: item.paymentMethod,
            contentDescription: item.contentDescription,
          });
          saveLocalRecipient({
            phone: item.customerPhone,
            name: item.customerName,
            governorateId: item.governorateId,
            areaId: item.areaId,
            streetAddress: item.streetAddress,
            addressDetail: item.addressDetail,
            mapsUrl: item.mapsUrl,
            lat: item.lat,
            lng: item.lng,
          });
          persistUsedDefaultsAndChips({
            govId: item.governorateId,
            aId: item.areaId,
            inType: item.intakeType,
            w: item.weight,
            open: item.allowOpen,
            codAmt: item.paymentMethod === 'cod' ? item.codAmount : 0,
            content: item.contentDescription,
          });
        } catch (err) {
          failedIds.add(item.localId);
          failed.push({
            customerName: item.customerName,
            error: err instanceof ApiError ? err.message : 'فشل الإرسال',
          });
        }
      }

      // Retain only failed items in cart so merchant never loses data
      setCartItems((prev) =>
        prev.filter((item) => {
          const wasSentAttempt = itemsToSend.some((s) => s.localId === item.localId);
          if (!wasSentAttempt) return true;
          return failedIds.has(item.localId);
        })
      );

      const totalCod = succeeded.reduce((s, r) => s + r.codAmount, 0);
      setBatchResultBanner({
        totalOrders: itemsToSend.length,
        succeeded,
        failed,
        totalCod,
        summaryText,
      });

      if (failed.length === 0) {
        onShowToast(`تم إصدار جميع الأوردرات بنجاح (${succeeded.length})`);
      } else if (succeeded.length === 0) {
        const firstErr = failed[0]?.error || 'تعذر تسجيل الطلبات';
        setSubmitError(firstErr);
        onShowToast(`تعذر إرسال الطلبات (${failed.length}): ${firstErr}`);
      } else {
        setSubmitError(`نجح ${succeeded.length} · تعذر ${failed.length}: ${failed[0].error}`);
        onShowToast(`نجح ${succeeded.length} · تعذر ${failed.length} (محفوظة في السلة)`);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setIsSendingCart(false);
    }
  };

  const toCartItemsFromBulk = (bulkItems: BulkOrderFinalItem[]): MultiOrderCartItem[] =>
    bulkItems.map((it) => ({
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      customerName: (it.customerName || '').trim() || 'عميل',
      customerPhone: normalizePhoneDigits(it.customerPhone),
      governorateId: it.governorateId || governorateId || governorates[0]?.id || '',
      areaId: it.areaId,
      ...(hasNeighborhoodFeature
        ? { neighborhoodId: isPositiveId(it.neighborhoodId) ? it.neighborhoodId : '' }
        : {}),
      streetAddress: it.address,
      addressDetail: '',
      intakeType: isSingleMap ? 'pickup' : intakeType,
      serviceId: serviceId || undefined,
      weight,
      pieces: Math.max(1, it.quantity || 1),
      paymentMethod: it.paymentMethod,
      codAmount: it.codAmount,
      contentDescription: it.contentDescription,
      allowExchange: false,
      allowOpen,
      notes: it.notes,
      mapsUrl: it.mapsUrl,
      lat: it.lat,
      lng: it.lng,
      isDraft: false,
    }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting || isSendingCart) return;

    // In delivery mode (`single_map`), drafts stay locally until marked ready for pickup
    if (isSingleMap && !readyForPickup) {
      handleAddToCart(true);
      return;
    }

    const item = buildCurrentOrderSnapshot();
    if (!item) return;

    const fullMergedAddress = mergeFullAddress(item.streetAddress, item.addressDetail);
    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const payload: Parameters<typeof createShipment>[0] = {
        receiver_name: item.customerName.trim(),
        customer_name: item.customerName.trim(),
        receiver_phone: item.customerPhone.trim(),
        customer_phone: item.customerPhone.trim(),
        phone: item.customerPhone.trim(),
        governorate_id: item.governorateId,
        area_id: item.areaId || undefined,
        ...(hasNeighborhoodFeature
          ? {
              neighborhood_id: isPositiveId(item.neighborhoodId)
                ? item.neighborhoodId
                : null,
            }
          : {}),
        receiver_address: fullMergedAddress.trim(),
        address: fullMergedAddress.trim(),
        intake_type: isSingleMap ? 'pickup' : item.intakeType,
        weight: item.weight,
        pieces: item.pieces,
        shipment_value: isPrepaidPayment(item.paymentMethod) ? 0 : item.codAmount,
        service_id: item.serviceId || undefined,
        content_description: item.contentDescription || undefined,
        allow_exchange: item.allowExchange ? 1 : 0,
        allow_open: item.allowOpen ? 1 : 0,
        notes: item.notes || undefined,
      };
      if (isSingleMap) {
        const isPrepaidItem = isPrepaidPayment(item.paymentMethod);
        const merchantPays = item.paymentMethod === 'prepaid_full';
        payload.cod_amount = isPrepaidItem ? 0 : item.codAmount;
        payload.payment_method = item.paymentMethod;
        payload.is_prepaid = isPrepaidItem ? 1 : 0;
        payload.shipping_payer = merchantPays ? 'merchant' : 'customer';
        payload.merchant_pays_shipping = merchantPays ? 1 : 0;
        payload.collect_shipping_from_customer = merchantPays ? 0 : 1;
      }

      if (typeof item.lat === 'number' && typeof item.lng === 'number') {
        payload.dest_lat = item.lat;
        payload.dest_lng = item.lng;
        payload.lat = item.lat;
        payload.lng = item.lng;
        payload.address_lat = item.lat;
        payload.address_lng = item.lng;
        payload.recipient_lat = item.lat;
        payload.recipient_lng = item.lng;
      }

      const result = await createShipment(payload);

      saveLocalRecipient({
        phone: item.customerPhone,
        name: item.customerName,
        governorateId: item.governorateId,
        areaId: item.areaId,
        streetAddress: item.streetAddress,
        addressDetail: item.addressDetail,
        mapsUrl: item.mapsUrl,
        lat: item.lat,
        lng: item.lng,
      });
      persistUsedDefaultsAndChips({
        govId: item.governorateId,
        aId: item.areaId,
        inType: item.intakeType,
        w: item.weight,
        open: item.allowOpen,
        codAmt: item.paymentMethod === 'cod' ? item.codAmount : 0,
        content: item.contentDescription,
      });
      clearOrderDraft();

      setLastCreatedBanner({
        id: result.id,
        trackingNumber: result.trackingNumber,
        customerName: item.customerName,
        customerPhone: item.customerPhone,
        governorate: govNameById.get(item.governorateId) || '',
        area: areaNameById.get(item.areaId) || '',
        fullAddress: fullMergedAddress,
        contentDescription: item.contentDescription,
        paymentMethod: item.paymentMethod,
        codAmount: item.codAmount,
        shippingFee: computedShippingFee,
        totalCod: isSingleMap ? customerDoorAmount : computedTotalCod,
        weight: item.weight,
        pieces: item.pieces,
        allowExchange: item.allowExchange,
        allowOpen: item.allowOpen,
        notes: item.notes,
      });

      resetCustomerFieldsKeepDefaults();
      onShowToast(`تم إصدار الشحنة بنجاح: ${result.trackingNumber}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const errMsg =
        err instanceof ApiError ? err.message : 'تعذر إنشاء الشحنة، يرجى المحاولة مرة أخرى';
      setSubmitError(errMsg);
      onShowToast(errMsg);
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col w-full text-right space-y-4 min-w-0 pb-4">
      {/* Sleek Single-Screen Header with Bulk Smart Paste & Cart Count */}
      <div className="bg-surface-container rounded-xl p-3.5 shadow-md flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-secondary/15 text-secondary flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-on-surface truncate">
              إصدار شحنة سريعة (شاشة واحدة)
            </h1>
            <p className="text-[11px] text-on-surface-variant truncate">
              يحفظ اختياراتك ومسودتك تلقائياً ويدعم دفعات 5–30 أوردر
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setBulkModalOpen(true)}
            className="h-9 px-3 rounded-xl bg-primary/15 hover:bg-primary/25 text-primary text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>لصق قائمة واتساب متعددة</span>
          </button>

          {cartItems.length > 0 && (
            <button
              type="button"
              onClick={() =>
                document.getElementById('multi-order-cart-panel')?.scrollIntoView({
                  behavior: 'smooth',
                  block: 'center',
                })
              }
              className="h-9 px-3 rounded-xl bg-secondary text-on-secondary text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
              <span className="font-telemetry">{cartItems.length}</span>
            </button>
          )}
        </div>
      </div>

      {/* Rapid Success Banner for Single Order (form already cleared & ready for next order) */}
      {lastCreatedBanner && (
        <div className="bg-emerald-500/12 border border-emerald-500/35 rounded-2xl p-4 shadow-md space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-on-surface">
                  تم إصدار البوليصة — جاهز للطلب التالي فوراً
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs">
                  <span className="font-telemetry font-bold text-secondary" dir="ltr">
                    {lastCreatedBanner.trackingNumber}
                  </span>
                  <span className="text-on-surface-variant truncate">
                    · {lastCreatedBanner.customerName}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLastCreatedBanner(null)}
              aria-label="إغلاق التنبيه"
              className="w-8 h-8 rounded-lg bg-surface-container-high text-on-surface-variant flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={buildCustomerWhatsAppUrl({
                phone: lastCreatedBanner.customerPhone,
                trackingNumber: lastCreatedBanner.trackingNumber,
                customerName: lastCreatedBanner.customerName,
                contentDescription: lastCreatedBanner.contentDescription,
                paymentMethod: lastCreatedBanner.paymentMethod,
                codAmount: lastCreatedBanner.totalCod,
                shippingFee: lastCreatedBanner.shippingFee,
                currencySymbol: activeCurrency,
                branding,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-w-[160px] h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>ابعت للعميل واتساب</span>
            </a>

            <button
              type="button"
              onClick={() => setPrintModalOpen(true)}
              className="h-10 px-3.5 rounded-xl bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Printer className="w-4 h-4 text-secondary shrink-0" />
              <span>طباعة البوليصة</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onShipmentCreated({
                  id: lastCreatedBanner.id,
                  trackingNumber: lastCreatedBanner.trackingNumber,
                })
              }
              className="h-10 px-3.5 rounded-xl bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Eye className="w-4 h-4 text-primary shrink-0" />
              <span>عرض التفاصيل</span>
            </button>
          </div>
        </div>
      )}

      {/* Batch Submission Result Banner */}
      {batchResultBanner && (
        <div className="bg-surface-container rounded-2xl p-4 border border-secondary/35 shadow-md space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-on-surface flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-secondary shrink-0" />
                <span>
                  نتيجة الدفعة: نجح {batchResultBanner.succeeded.length} من{' '}
                  {batchResultBanner.totalOrders}
                </span>
              </p>
              <p className="text-xs text-on-surface-variant font-telemetry">
                إجمالي تحصيل الدفعة: {formatCleanNumber(batchResultBanner.totalCod)} {activeCurrency}
              </p>
              {batchResultBanner.summaryText && (
                <p className="text-xs text-secondary font-semibold pt-0.5">
                  {batchResultBanner.summaryText}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setBatchResultBanner(null)}
              aria-label="إغلاق"
              className="w-8 h-8 rounded-lg bg-surface-container-high text-on-surface-variant flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {batchResultBanner.succeeded.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {batchResultBanner.succeeded.slice(0, 12).map((row) => (
                <a
                  key={row.trackingNumber}
                  href={buildCustomerWhatsAppUrl({
                    phone: row.customerPhone,
                    trackingNumber: row.trackingNumber,
                    customerName: row.customerName,
                    contentDescription: row.contentDescription,
                    paymentMethod: row.paymentMethod,
                    codAmount: row.codAmount,
                    shippingFee: row.shippingFee,
                    currencySymbol: activeCurrency,
                    branding,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold"
                >
                  <MessageCircle className="w-3 h-3 shrink-0" />
                  <span className="truncate max-w-[90px]">{row.customerName}</span>
                  <span className="font-telemetry" dir="ltr">
                    {row.trackingNumber}
                  </span>
                </a>
              ))}
            </div>
          )}

          {batchResultBanner.failed.length > 0 && (
            <div className="rounded-xl bg-error-container/25 border border-error/25 p-2.5 space-y-1 text-xs text-error">
              <p className="font-bold">أوردرات تعذر إرسالها (محفوظة في السلة):</p>
              {batchResultBanner.failed.map((f, i) => (
                <p key={i}>
                  • {f.customerName}: {f.error}
                </p>
              ))}
            </div>
          )}

          {batchResultBanner.succeeded.length > 0 && (
            <a
              href={buildBatchSummaryWhatsAppUrl({
                ordersCount: batchResultBanner.succeeded.length,
                totalCod: batchResultBanner.totalCod,
                trackingNumbers: batchResultBanner.succeeded.map((s) => s.trackingNumber),
                currencySymbol: activeCurrency,
                branding,
                summaryText: batchResultBanner.summaryText,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <Share2 className="w-4 h-4 shrink-0" />
              <span>مشاركة ملخص الدفعة</span>
            </a>
          )}
        </div>
      )}

      {/* Persistent Multi-Order Cart Panel */}
      {cartItems.length > 0 && (
        <section
          id="multi-order-cart-panel"
          className="bg-surface-container rounded-2xl p-4 border border-secondary/30 shadow-md space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-secondary shrink-0" />
              <span className="text-sm font-bold text-on-surface">
                سلة الأوردرات ({cartItems.length})
              </span>
            </div>
            <span className="text-xs font-telemetry font-bold text-secondary">
              إجمالي COD: {formatCleanNumber(totalCartCod)} {activeCurrency}
            </span>
          </div>

          <div className="space-y-2 max-h-56 overflow-y-auto pl-0.5">
            {cartItems.map((item, idx) => (
              <div
                key={item.localId}
                className={`rounded-xl bg-surface-container-lowest p-2.5 flex items-start justify-between gap-2 border ${
                  isSingleMap && item.isDraft
                    ? 'border-amber-500/40 bg-amber-500/5'
                    : 'border-outline-variant/15'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-on-surface">
                    <span className="font-telemetry text-secondary">#{idx + 1}</span>
                    <span className="truncate">{item.customerName}</span>
                    <span className="font-telemetry text-[11px] text-on-surface-variant" dir="ltr">
                      {item.customerPhone}
                    </span>
                    {isSingleMap && (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          item.isDraft
                            ? 'bg-amber-500/20 text-amber-400'
                            : 'bg-secondary/20 text-secondary'
                        }`}
                      >
                        {item.isDraft ? 'مسودة (غير جاهز بعد)' : 'جاهز للاستلام'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-on-surface-variant truncate">
                    {[
                      govNameById.get(item.governorateId),
                      areaNameById.get(item.areaId),
                      hasNeighborhoodFeature && item.neighborhoodId
                        ? neighborhoodNameById.get(item.neighborhoodId)
                        : undefined,
                      mergeFullAddress(item.streetAddress, item.addressDetail),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-telemetry font-bold text-secondary">
                      {isSingleMap
                        ? item.paymentMethod === 'cod'
                          ? `كاش: ${formatCleanNumber(item.codAmount)} ${activeCurrency}`
                          : item.paymentMethod === 'prepaid_customer_shipping'
                          ? `مدفوع أونلاين — الشحن على العميل${
                              item.shippingFee ? ` (${formatCleanNumber(item.shippingFee)} ${activeCurrency})` : ''
                            }`
                          : getPaymentShortLabel(item.paymentMethod)
                        : isPrepaidPayment(item.paymentMethod)
                        ? 'مدفوع مسبقاً'
                        : `${formatCleanNumber(item.codAmount)} ${activeCurrency}`}
                    </span>
                    {item.contentDescription && (
                      <span className="text-on-surface-variant truncate">
                        · {item.contentDescription}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {isSingleMap && (
                    <button
                      type="button"
                      onClick={() => handleToggleCartItemDraft(item.localId)}
                      className={`h-8 px-2 rounded-lg text-[10px] font-bold transition-colors ${
                        item.isDraft
                          ? 'bg-secondary/20 hover:bg-secondary/30 text-secondary'
                          : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-400'
                      }`}
                    >
                      {item.isDraft ? 'جاهز الآن' : 'لمسودة'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleEditCartItem(item)}
                    aria-label="تعديل الطلب"
                    className="w-8 h-8 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface-variant flex items-center justify-center"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveCartItem(item.localId)}
                    aria-label="حذف الطلب"
                    className="w-8 h-8 rounded-lg bg-error/10 hover:bg-error/20 text-error flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {(() => {
            const readyCartItems = isSingleMap
              ? cartItems.filter((it) => !it.isDraft)
              : cartItems;
            const draftCount = cartItems.length - readyCartItems.length;
            return (
              <button
                type="button"
                disabled={isSendingCart || isSubmitting || readyCartItems.length === 0}
                onClick={() => void executeBatchSubmission(readyCartItems)}
                className="w-full h-11 rounded-xl bg-secondary text-on-secondary text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:opacity-95 disabled:opacity-55"
              >
                {isSendingCart ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                    <span>جاري إرسال الطلبات...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4 shrink-0" />
                    <span>
                      {isSingleMap
                        ? readyCartItems.length > 0
                          ? `اطلب مندوب دليفري الآن (${readyCartItems.length} جاهز${
                              draftCount > 0 ? ` · ${draftCount} مسودة` : ''
                            })`
                          : 'اضغط «جاهز الآن» على الطلب لإرساله للمناديب'
                        : `إصدار جميع الأوردرات (${cartItems.length})`}
                    </span>
                  </>
                )}
              </button>
            );
          })()}
        </section>
      )}

      {metaError && (
        <div className="bg-error-container/25 border border-error/20 rounded-xl p-4 flex items-center justify-between gap-3">
          <span className="text-xs text-error font-semibold">{metaError}</span>
          <button
            type="button"
            onClick={() => void loadMeta()}
            className="px-3 py-1.5 rounded-lg bg-error text-on-error text-xs font-bold shrink-0"
          >
            إعادة التحميل
          </button>
        </div>
      )}

      {/* Form Container */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Section 1: Recipient Profile, Package Governorates/Areas & 3-Way Location Picker */}
        <div className="lg:col-span-6 bg-surface-container rounded-xl p-4 lg:p-5 shadow-md relative space-y-4 min-w-0">
          <div className="flex items-center justify-between pb-1">
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-secondary shrink-0" />
              <h2 className="text-lg font-bold text-on-surface">بيانات العميل والوجهة</h2>
            </div>
            <span className="text-xs text-on-surface-variant font-telemetry">شحنة جديدة</span>
          </div>

          {/* Intake Type Selector — COMPLETELY hidden in single_map delivery mode (always pickup) */}
          {!isSingleMap && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-on-surface-variant">طريقة تسليم الشحنة للشركة</span>
              <div className="grid grid-cols-2 gap-2 bg-surface-container-lowest p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setIntakeType('pickup')}
                  className={`py-2.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    intakeType === 'pickup'
                      ? 'bg-surface-container-high text-secondary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <Truck className="w-4 h-4 shrink-0" />
                  <span className="truncate">طلب مندوب بيك أب</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIntakeType('dropoff')}
                  className={`py-2.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    intakeType === 'dropoff'
                      ? 'bg-surface-container-high text-secondary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <Warehouse className="w-4 h-4 shrink-0" />
                  <span className="truncate">تسليم للمقر</span>
                </button>
              </div>
            </div>
          )}

          {/* Phone Number First for Instant Repeat Customer Lookup */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center justify-between gap-1">
              <span className="flex items-center gap-1">
                <span>رقم الهاتف الجوال</span>
                <span className="text-error font-bold">*</span>
              </span>
              {lookupLoading && (
                <span className="text-[10px] text-primary flex items-center gap-1">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>جاري البحث...</span>
                </span>
              )}
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0 flex items-center" dir="ltr">
                <input
                  ref={phoneInputRef}
                  type="tel"
                  required
                  inputMode="numeric"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full bg-surface-container-lowest text-on-surface font-telemetry text-base rounded-lg px-3 py-2.5 pr-10 outline-none placeholder:text-on-surface-variant/40 focus:bg-surface-container-high transition-colors tracking-wider text-left"
                />
                <Smartphone className="w-4 h-4 absolute right-3 text-on-surface-variant/50 pointer-events-none" />
              </div>
              <VoiceInputButton
                fieldKey="create-phone"
                mode="phone"
                append={false}
                value={customerPhone}
                onValueChange={setCustomerPhone}
                label="إملاء رقم هاتف العميل"
                onError={onShowToast}
              />
            </div>
            {repeatCustomerBadge && (
              <span className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-lg bg-secondary/15 border border-secondary/30 text-secondary text-[11px] font-bold">
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{repeatCustomerBadge}</span>
              </span>
            )}
          </div>

          {/* Recipient Full Name */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
              <span>اسم العميل / المستلم</span>
              <span className="text-error font-bold">*</span>
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0 flex items-center">
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="أدخل اسم العميل / المستلم الكامل"
                  className="w-full bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-2.5 pl-10 outline-none placeholder:text-on-surface-variant/40 focus:bg-surface-container-high transition-colors text-right"
                />
                <IdCard className="w-5 h-5 absolute left-3 text-on-surface-variant/60 pointer-events-none" />
              </div>
              <VoiceInputButton
                fieldKey="create-name"
                append={false}
                value={customerName}
                onValueChange={setCustomerName}
                label="إملاء اسم المستلم"
                onError={onShowToast}
              />
            </div>
          </div>

          {/* Governorate & Area (Merchant Package Restricted from API) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
                <span>المحافظة (حسب باقتك)</span>
                <span className="text-error font-bold">*</span>
              </label>
              <div className="relative">
                <select
                  required
                  disabled={metaLoading}
                  value={governorateId}
                  onChange={(e) => {
                    const nextGov = e.target.value;
                    setGovernorateId(nextGov);
                    const firstArea = areas.find((a) => a.governorateId === nextGov);
                    setAreaId(firstArea ? firstArea.id : '');
                    setNeighborhoodId('');
                  }}
                  className="w-full appearance-none bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-2.5 pl-9 outline-none focus:bg-surface-container-high transition-colors text-right cursor-pointer disabled:opacity-60"
                >
                  {metaLoading ? (
                    <option value="">جاري تحميل المحافظات...</option>
                  ) : governorates.length === 0 ? (
                    <option value="">لا توجد محافظات في باقتك</option>
                  ) : (
                    governorates.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))
                  )}
                </select>
                <ChevronDown className="w-5 h-5 absolute left-3 top-2.5 text-on-surface-variant pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant">المنطقة / المركز</label>
              <div className="relative">
                <select
                  disabled={metaLoading || filteredAreas.length === 0}
                  value={areaId}
                  onChange={(e) => {
                    setAreaId(e.target.value);
                    setNeighborhoodId('');
                  }}
                  className="w-full appearance-none bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-2.5 pl-9 outline-none focus:bg-surface-container-high transition-colors text-right cursor-pointer disabled:opacity-60"
                >
                  {filteredAreas.length === 0 ? (
                    <option value="">كل المناطق</option>
                  ) : (
                    filteredAreas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))
                  )}
                </select>
                <ChevronDown className="w-5 h-5 absolute left-3 top-2.5 text-on-surface-variant pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Optional Neighborhood / Sub-area (single_map only when area has neighborhoods) */}
          {hasNeighborhoodFeature && areaNeighborhoods.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
                <span>الحي / المجاورة</span>
                <span className="text-[10px] font-normal text-outline">(اختياري)</span>
              </label>
              <div className="relative">
                <select
                  value={neighborhoodId}
                  onChange={(e) => setNeighborhoodId(e.target.value)}
                  className="w-full appearance-none bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-2.5 pl-9 outline-none focus:bg-surface-container-high transition-colors text-right cursor-pointer"
                >
                  <option value="">المنطقة كلها / غير محدد</option>
                  {areaNeighborhoods.map((nb) => (
                    <option key={nb.id} value={nb.id}>
                      {nb.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-5 h-5 absolute left-3 top-2.5 text-on-surface-variant pointer-events-none" />
              </div>
            </div>
          )}

          {/* Smart Chips for Merchant's Most-Used Areas */}
          {validAreaChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] text-on-surface-variant">مناطق متكررة:</span>
              {validAreaChips.map((chip) => {
                const areaObj = areas.find((a) => a.id === chip.value);
                const isSelected = areaId === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    onClick={() => {
                      if (areaObj?.governorateId) {
                        setGovernorateId(areaObj.governorateId);
                      }
                      setAreaId(chip.value);
                      setNeighborhoodId('');
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                      isSelected
                        ? 'bg-secondary text-on-secondary'
                        : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {chip.label || areaObj?.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* Street / Map-Synced Address (separate from building/floor/apt) */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
              <span>عنوان الشارع / الموقع من الخريطة</span>
              <span className="text-error font-bold">*</span>
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0 flex items-center">
                <input
                  type="text"
                  required={!addressDetail.trim()}
                  value={address}
                  onChange={(e) => handleAddressInputChange(e.target.value)}
                  placeholder="اسم الشارع أو الموقع العام من الخريطة"
                  className="w-full bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-2.5 pl-10 outline-none placeholder:text-on-surface-variant/40 focus:bg-surface-container-high transition-colors text-right"
                />
                <MapPin className="w-5 h-5 absolute left-3 text-on-surface-variant/60 pointer-events-none" />
              </div>
              <VoiceInputButton
                fieldKey="create-address"
                value={address}
                onValueChange={handleAddressInputChange}
                label="إملاء عنوان الشارع"
                onError={onShowToast}
              />
            </div>
          </div>

          {/* Building / Floor / Apt / Landmark — NEVER cleared or overwritten by map updates */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface-variant">
              العمارة / الدور / الشقة / علامة مميزة
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={addressDetail}
                onChange={(e) => setAddressDetail(e.target.value)}
                placeholder="مثال: عمارة 12، الدور الرابع، شقة 8، بجوار صيدلية..."
                className="flex-1 min-w-0 bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-2.5 outline-none placeholder:text-on-surface-variant/40 focus:bg-surface-container-high transition-colors text-right"
              />
              <VoiceInputButton
                fieldKey="create-address-detail"
                value={addressDetail}
                onValueChange={setAddressDetail}
                label="إملاء تفاصيل العمارة والدور والشقة"
                onError={onShowToast}
              />
            </div>
          </div>

          {/* 3-Way Recipient Location Box + Confirm Button (Hidden when live_map_enabled is false) */}
          {liveMapEnabled && (
          <div className="bg-surface-container-low rounded-xl p-3.5 border border-outline-variant/20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <LocateFixed className="w-4 h-4 text-secondary shrink-0" />
                <span className="text-xs font-bold text-on-surface">
                  تحديد موقع المستلم الدقيق على الخريطة
                </span>
              </div>
              <span
                className={`text-[11px] font-bold ${
                  confirmedCoords ? 'text-secondary' : 'text-on-surface-variant'
                }`}
              >
                {confirmedCoords ? '✅ معتمد' : hasMovedPin ? 'بانتظار الاعتماد' : 'اختياري / موصى به'}
              </span>
            </div>

            {/* Method 1 & Method 2 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleGetGps}
                disabled={gpsLoading}
                className="h-10 px-3 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
              >
                {gpsLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-secondary" />
                ) : (
                  <Navigation className="w-4 h-4 text-secondary" />
                )}
                <span>{gpsLoading ? 'جاري الالتقاط...' : '📍 موقعي الحالي (GPS)'}</span>
              </button>

              <div className="relative flex items-center bg-surface-container-lowest rounded-lg focus-within:ring-1 focus-within:ring-primary/50" dir="ltr">
                <input
                  type="text"
                  value={mapsLinkInput}
                  onChange={(e) => handleMapsLinkChange(e.target.value)}
                  placeholder="🔗 رابط جوجل أو 30.044,31.235"
                  className="w-full h-10 bg-transparent px-2.5 pr-8 text-[11px] font-telemetry text-on-surface placeholder:text-outline focus:outline-none text-left"
                />
                <Link2 className="w-3.5 h-3.5 absolute right-2.5 text-on-surface-variant pointer-events-none" />
              </div>
            </div>

            {mapsParseHint && (
              <p className="text-[11px] text-tertiary leading-relaxed">{mapsParseHint}</p>
            )}

            {/* Method 3A: Synchronized Governorate + Area + Street Address Search */}
            <div className="relative space-y-2 rounded-xl bg-surface-container/70 border border-outline-variant/20 p-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex flex-col gap-1 min-w-0">
                  <label className="text-[11px] font-semibold text-on-surface-variant">
                    المحافظة
                  </label>
                  <div className="relative">
                    <select
                      disabled={metaLoading}
                      value={governorateId}
                      onChange={(e) => {
                        const nextGov = e.target.value;
                        setGovernorateId(nextGov);
                        const firstArea = areas.find((a) => a.governorateId === nextGov);
                        setAreaId(firstArea ? firstArea.id : '');
                        setNeighborhoodId('');
                      }}
                      className="w-full h-9 appearance-none bg-surface-container-lowest text-on-surface text-xs rounded-lg px-2.5 pl-8 outline-none focus:ring-1 focus:ring-primary/50 text-right cursor-pointer disabled:opacity-60"
                    >
                      {metaLoading ? (
                        <option value="">جاري التحميل...</option>
                      ) : governorates.length === 0 ? (
                        <option value="">لا توجد محافظات</option>
                      ) : (
                        governorates.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))
                      )}
                    </select>
                    <ChevronDown className="w-4 h-4 absolute left-2 top-2.5 text-on-surface-variant pointer-events-none" />
                  </div>
                </div>

                <div className="flex flex-col gap-1 min-w-0">
                  <label className="text-[11px] font-semibold text-on-surface-variant">
                    المنطقة
                  </label>
                  <div className="relative">
                    <select
                      disabled={metaLoading || filteredAreas.length === 0}
                      value={areaId}
                      onChange={(e) => {
                        setAreaId(e.target.value);
                        setNeighborhoodId('');
                      }}
                      className="w-full h-9 appearance-none bg-surface-container-lowest text-on-surface text-xs rounded-lg px-2.5 pl-8 outline-none focus:ring-1 focus:ring-primary/50 text-right cursor-pointer disabled:opacity-60"
                    >
                      {filteredAreas.length === 0 ? (
                        <option value="">كل المناطق</option>
                      ) : (
                        filteredAreas.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))
                      )}
                    </select>
                    <ChevronDown className="w-4 h-4 absolute left-2 top-2.5 text-on-surface-variant pointer-events-none" />
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="flex flex-1 min-w-0 items-center gap-1.5">
                  <div className="relative flex-1 min-w-0 flex items-center bg-surface-container-lowest rounded-lg focus-within:ring-1 focus-within:ring-primary/50">
                    <Search className="w-4 h-4 absolute right-3 text-on-surface-variant pointer-events-none" />
                    <input
                      type="text"
                      value={geocodeQuery}
                      onChange={(e) => setGeocodeQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleRunScopedSearch();
                        }
                      }}
                      onFocus={() => {
                        if (suggestions.length > 0) setSuggestionsOpen(true);
                      }}
                      placeholder="اكتب الشارع أو العنوان التفصيلي للبحث..."
                      className="w-full h-10 bg-transparent pr-9 pl-8 text-xs text-on-surface placeholder:text-outline focus:outline-none text-right"
                    />
                    {(suggestLoading || regionLocating) && (
                      <RefreshCw className="w-3.5 h-3.5 absolute left-2.5 text-primary animate-spin" />
                    )}
                  </div>
                  <VoiceInputButton
                    fieldKey="create-geocode-search"
                    size="sm"
                    append={false}
                    value={geocodeQuery}
                    onValueChange={setGeocodeQuery}
                    label="إملاء عنوان البحث على الخريطة"
                    onError={onShowToast}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunScopedSearch()}
                  disabled={suggestLoading}
                  className="h-10 px-3.5 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  <Search className="w-3.5 h-3.5 shrink-0" />
                  <span>{suggestLoading ? 'جاري البحث...' : 'بحث وتحديد على الخريطة'}</span>
                </button>
              </div>

              {fallbackNotice && (
                <p className="text-[11px] font-semibold text-tertiary bg-tertiary-container/30 border border-tertiary/25 rounded-lg px-2.5 py-1.5 leading-relaxed">
                  {fallbackNotice}
                </p>
              )}

              {searchHint && !suggestionsOpen && !fallbackNotice && (
                <p className="text-[11px] text-tertiary">{searchHint}</p>
              )}

              {suggestionsOpen && suggestions.length > 0 && (
                <div className="absolute z-50 inset-x-2.5 mt-1 rounded-xl bg-surface-container-high border border-outline-variant/40 shadow-2xl max-h-48 overflow-y-auto divide-y divide-outline-variant/15">
                  {suggestions.map((sug, idx) => (
                    <button
                      key={`${sug.lat}-${sug.lng}-${idx}`}
                      type="button"
                      onClick={() => {
                        setFallbackNotice(null);
                        handleSelectSuggestion(sug);
                      }}
                      className="w-full px-3 py-2.5 text-right text-xs text-on-surface hover:bg-surface-bright transition-colors flex items-center gap-2"
                    >
                      <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span className="truncate">{sug.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Method 3B: Interactive Esri/OSM Map with Draggable Pin */}
            <div
              className={`relative z-0 isolate w-full h-52 rounded-xl overflow-hidden bg-surface-container-lowest border border-outline-variant/25 ${
                solarTheme.isNight ? 'map-solar-night' : ''
              }`}
            >
              <div
                ref={mapContainerRef}
                aria-label="خريطة تحديد موقع المستلم"
                className="w-full h-full z-10"
              />
              <div className="absolute top-2 right-2 z-[400] pointer-events-none px-2 py-0.5 rounded-md bg-surface-container-lowest/90 border border-outline-variant/30 text-[10px] font-bold text-on-surface shadow">
                {solarTheme.label}
              </div>
              <div className="absolute bottom-2 inset-x-2 z-[400] pointer-events-none flex justify-center">
                <span className="px-2.5 py-1 rounded-lg bg-surface-container-lowest/90 text-[10px] font-telemetry font-bold text-on-surface shadow" dir="ltr">
                  {draftCoords.lat.toFixed(5)}, {draftCoords.lng.toFixed(5)}
                </span>
              </div>
            </div>

            {/* Prominent Confirm Location Button */}
            <button
              type="button"
              onClick={() => void handleConfirmLocation()}
              disabled={confirmingLocation}
              className={`w-full h-11 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-md active:scale-[0.99] ${
                confirmedCoords
                  ? 'bg-secondary text-on-secondary'
                  : 'bg-primary text-on-primary hover:opacity-95'
              }`}
            >
              {confirmingLocation ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <span>✅ اعتماد هذا الموقع</span>
              )}
              {confirmedCoords && (
                <span className="font-telemetry text-[11px] opacity-90" dir="ltr">
                  ({confirmedCoords.lat.toFixed(4)}, {confirmedCoords.lng.toFixed(4)})
                </span>
              )}
            </button>
          </div>
          )}
        </div>

        {/* Right Column: Package Manifest & Pricing Engine */}
        <div className="lg:col-span-6 flex flex-col gap-4 min-w-0">
          <div className="bg-surface-container rounded-xl p-4 lg:p-5 shadow-md relative overflow-hidden space-y-4">
            <div className="flex items-center justify-between pb-1">
              <div className="flex items-center gap-2">
                <Package className="w-5 h-5 text-primary shrink-0" />
                <h2 className="text-lg font-bold text-on-surface">مواصفات الطرد والتحصيل</h2>
              </div>
              <span className="text-xs text-tertiary font-telemetry">حاسبة فورية</span>
            </div>

            {/* Services from meta.php */}
            {services.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-xs text-on-surface-variant font-semibold">نوع الخدمة</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {services.map((srv) => {
                    const active = serviceId === srv.id;
                    return (
                      <button
                        key={srv.id}
                        type="button"
                        onClick={() => setServiceId(srv.id)}
                        className={`flex items-center justify-between gap-2 p-2.5 rounded-lg text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-primary-container text-primary shadow-sm ring-1 ring-primary/30'
                            : 'bg-surface-container-high text-on-surface-variant hover:bg-surface-container-highest'
                        }`}
                      >
                        <span className="truncate">{srv.name}</span>
                        {srv.extraFee ? (
                          <span className="font-telemetry text-[11px] shrink-0">
                            +{srv.extraFee} {activeCurrency}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Weight & Pieces Steppers (Safe on 360px phones) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center justify-between bg-surface-container-lowest p-3 rounded-lg">
                <span className="text-xs font-bold text-on-surface">الوزن (كجم)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setWeight((w) => Math.max(0.5, +(w - 0.5).toFixed(1)))}
                    aria-label="إنقاص الوزن"
                    className="w-8 h-8 rounded-lg bg-surface-container-high text-on-surface flex items-center justify-center"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="font-telemetry text-sm font-bold text-secondary min-w-[28px] text-center">
                    {weight}
                  </span>
                  <button
                    type="button"
                    onClick={() => setWeight((w) => Math.min(50, +(w + 0.5).toFixed(1)))}
                    aria-label="زيادة الوزن"
                    className="w-8 h-8 rounded-lg bg-secondary text-on-secondary flex items-center justify-center"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between bg-surface-container-lowest p-3 rounded-lg">
                <span className="text-xs font-bold text-on-surface">عدد القطع</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPieces((p) => Math.max(1, p - 1))}
                    aria-label="إنقاص القطع"
                    className="w-8 h-8 rounded-lg bg-surface-container-high text-on-surface flex items-center justify-center"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="font-telemetry text-sm font-bold text-secondary min-w-[24px] text-center">
                    {pieces}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPieces((p) => Math.min(20, p + 1))}
                    aria-label="زيادة القطع"
                    className="w-8 h-8 rounded-lg bg-secondary text-on-secondary flex items-center justify-center"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Payment Mode Switcher */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-on-surface-variant">
                {isSingleMap ? 'حالة الدفع' : 'طريقة التحصيل'}
              </span>
              {isSingleMap ? (
                <div className="grid grid-cols-1 gap-2 bg-surface-container-lowest p-1.5 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cod')}
                    className={`py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-between gap-2 border transition-colors text-right ${
                      paymentMethod === 'cod'
                        ? 'bg-secondary/15 border-secondary text-secondary shadow-sm'
                        : 'bg-surface-container-low/60 border-transparent text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Banknote className="w-4 h-4 shrink-0" />
                      <span>كاش عند الاستلام</span>
                    </span>
                    {paymentMethod === 'cod' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('prepaid_customer_shipping');
                      setShipmentValue('0');
                    }}
                    className={`py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-between gap-2 border transition-colors text-right ${
                      paymentMethod === 'prepaid_customer_shipping'
                        ? 'bg-primary/15 border-primary text-primary shadow-sm'
                        : 'bg-surface-container-low/60 border-transparent text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <CreditCard className="w-4 h-4 shrink-0" />
                      <span>مدفوع أونلاين — العميل يدفع الشحن فقط</span>
                    </span>
                    {paymentMethod === 'prepaid_customer_shipping' && (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('prepaid_full');
                      setShipmentValue('0');
                    }}
                    className={`py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-between gap-2 border transition-colors text-right ${
                      paymentMethod === 'prepaid_full'
                        ? 'bg-amber-500/15 border-amber-500 text-amber-400 shadow-sm'
                        : 'bg-surface-container-low/60 border-transparent text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <BadgeCheck className="w-4 h-4 shrink-0" />
                      <span>مدفوع أونلاين بالكامل — زيرو عند الباب (الشحن على حسابي)</span>
                    </span>
                    {paymentMethod === 'prepaid_full' && (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    )}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 bg-surface-container-lowest p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cod')}
                    className={`py-2.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      paymentMethod === 'cod'
                        ? 'bg-surface-container-high text-secondary shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <Banknote className="w-4 h-4 shrink-0" />
                    <span className="truncate">دفع عند الاستلام (COD)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('prepaid')}
                    className={`py-2.5 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      paymentMethod === 'prepaid'
                        ? 'bg-surface-container-high text-secondary shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <BadgeCheck className="w-4 h-4 shrink-0" />
                    <span className="truncate">مدفوع مسبقاً (0 {activeCurrency})</span>
                  </button>
                </div>
              )}
            </div>

            {/* COD Amount Input + Smart Price Chips */}
            <div
              className={`flex flex-col gap-1.5 transition-opacity duration-200 ${
                isPrepaidSelected ? 'opacity-40 pointer-events-none' : 'opacity-100'
              }`}
            >
              <label className="text-xs font-semibold text-on-surface-variant">
                قيمة الشحنة المطلوب تحصيلها من العميل
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0 flex items-center" dir="ltr">
                  <span className="absolute left-3 font-telemetry text-xs text-secondary font-bold">
                    {activeCurrency}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    placeholder="0"
                    value={shipmentValue}
                    onChange={(e) => setShipmentValue(e.target.value)}
                    className="w-full bg-surface-container-lowest text-on-surface font-telemetry text-base font-bold rounded-lg pl-14 pr-3 py-2.5 outline-none focus:bg-surface-container-high transition-colors text-left"
                  />
                </div>
                <VoiceInputButton
                  fieldKey="create-amount"
                  mode="number"
                  append={false}
                  disabled={isPrepaidSelected}
                  value={shipmentValue}
                  onValueChange={(val) => {
                    setPaymentMethod('cod');
                    setShipmentValue(val);
                  }}
                  label="إملاء قيمة الشحنة"
                  onError={onShowToast}
                />
              </div>
              {smartChips.prices.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[10px] text-on-surface-variant">أسعارك المعتادة:</span>
                  {smartChips.prices.slice(0, 6).map((chip) => {
                    const active = shipmentValue === chip.value;
                    return (
                      <button
                        key={chip.value}
                        type="button"
                        onClick={() => {
                          setPaymentMethod('cod');
                          setShipmentValue(chip.value);
                        }}
                        className={`px-2.5 py-1 rounded-lg font-telemetry text-[11px] font-bold transition-colors ${
                          active
                            ? 'bg-secondary text-on-secondary'
                            : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {formatCleanNumber(chip.value)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Content & Smart Description Chips */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant">محتوى الشحنة (اختياري)</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={contentDescription}
                  onChange={(e) => setContentDescription(e.target.value)}
                  placeholder="مثال: ملابس، إلكترونيات، مستحضرات تجميل..."
                  className="flex-1 min-w-0 bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-2.5 outline-none placeholder:text-on-surface-variant/40 focus:bg-surface-container-high transition-colors text-right"
                />
                <VoiceInputButton
                  fieldKey="create-content"
                  value={contentDescription}
                  onValueChange={setContentDescription}
                  label="إملاء محتوى الشحنة"
                  onError={onShowToast}
                />
              </div>
              {smartChips.contents.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[10px] text-on-surface-variant">أوصاف متكررة:</span>
                  {smartChips.contents.slice(0, 5).map((chip) => (
                    <button
                      key={chip.value}
                      type="button"
                      onClick={() => setContentDescription(chip.value)}
                      className="px-2.5 py-1 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface-variant hover:text-on-surface text-[11px] font-medium transition-colors"
                    >
                      {chip.value}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex items-center justify-between gap-2 bg-surface-container-lowest px-3 py-2.5 rounded-lg cursor-pointer select-none">
                <span className="text-xs font-semibold text-on-surface">استبدال الشحنة</span>
                <input
                  type="checkbox"
                  checked={allowExchange}
                  onChange={(e) => setAllowExchange(e.target.checked)}
                  className="w-4 h-4 accent-secondary rounded cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-2 bg-surface-container-lowest px-3 py-2.5 rounded-lg cursor-pointer select-none">
                <span className="text-xs font-semibold text-on-surface">السماح بفتح الشحنة</span>
                <input
                  type="checkbox"
                  checked={allowOpen}
                  onChange={(e) => setAllowOpen(e.target.checked)}
                  className="w-4 h-4 accent-secondary rounded cursor-pointer"
                />
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant">ملاحظات للسائق (اختياري)</label>
              <div className="flex items-start gap-2">
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="تعليمات التوصيل أو أوقات التواجد..."
                  className="flex-1 min-w-0 bg-surface-container-lowest text-on-surface text-sm rounded-lg p-3 outline-none placeholder:text-on-surface-variant/40 focus:bg-surface-container-high transition-colors resize-none text-right"
                />
                <VoiceInputButton
                  fieldKey="create-notes"
                  value={notes}
                  onValueChange={setNotes}
                  label="إملاء ملاحظات للسائق"
                  onError={onShowToast}
                />
              </div>
            </div>
          </div>

          {/* Error Feedback */}
          {(pricingError || submitError) && (
            <div className="space-y-2">
              {pricingError && (
                <div className="p-3 rounded-lg bg-error-container/30 text-error text-xs font-semibold">
                  {pricingError}
                </div>
              )}
              {submitError && (
                <div className="p-3 rounded-lg bg-error-container/30 text-error text-xs font-semibold">
                  {submitError}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Bottom Summary Bar: (تكلفة الشحن | صافي التاجر | إجمالي COD) + (+ أضف للسلة | إصدار الآن) */}
        <div className="lg:col-span-12 sticky bottom-16 lg:bottom-0 z-30 -mx-1 px-1 pt-1">
          <div className="bg-surface-container-high/95 backdrop-blur-md border border-outline-variant/25 rounded-2xl p-3 shadow-2xl space-y-2.5">
            {submitError && (
              <div
                role="alert"
                className="rounded-xl bg-error-container/40 border border-error/30 px-3 py-2 text-xs font-bold text-error leading-relaxed"
              >
                {submitError}
              </div>
            )}
            {isSingleMap ? (
              <div className="space-y-1.5">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div
                    className={`rounded-xl py-1.5 px-2 min-w-0 ${
                      paymentMethod === 'prepaid_full'
                        ? 'bg-amber-500/10 border border-amber-500/30'
                        : 'bg-surface-container-low'
                    }`}
                  >
                    <span className="block text-[10px] text-on-surface-variant truncate">
                      {paymentMethod === 'prepaid_full' ? 'يُخصم من حسابك (شحن)' : 'تكلفة الشحن'}
                    </span>
                    <span
                      className={`font-telemetry text-xs sm:text-sm font-bold whitespace-nowrap ${
                        paymentMethod === 'prepaid_full' ? 'text-amber-400' : 'text-secondary'
                      }`}
                    >
                      {priceLoading
                        ? '...'
                        : priceCalc
                        ? `${formatCleanNumber(computedShippingFee)} ${activeCurrency}`
                        : '—'}
                    </span>
                  </div>

                  <div className="bg-surface-container-low rounded-xl py-1.5 px-2 min-w-0">
                    <span className="block text-[10px] text-on-surface-variant truncate">
                      صافي التاجر
                    </span>
                    <span
                      className={`font-telemetry text-xs sm:text-sm font-bold whitespace-nowrap ${
                        paymentMethod === 'prepaid_full' && merchantShippingDeduction > 0
                          ? 'text-error'
                          : 'text-primary'
                      }`}
                    >
                      {priceLoading
                        ? '...'
                        : `${formatCleanNumber(computedNetAmount)} ${activeCurrency}`}
                    </span>
                  </div>

                  <div className="bg-surface-container-low rounded-xl py-1.5 px-2 min-w-0 border border-secondary/30">
                    <span className="block text-[10px] text-on-surface-variant truncate">
                      المطلوب من العميل
                    </span>
                    <span className="font-telemetry text-xs sm:text-sm font-bold text-on-surface whitespace-nowrap">
                      {priceLoading
                        ? '...'
                        : `${formatCleanNumber(customerDoorAmount)} ${activeCurrency}`}
                    </span>
                  </div>
                </div>

                {paymentMethod === 'prepaid_full' && (
                  <p className="text-[11px] font-bold text-amber-400 text-center">
                    مدفوع أونلاين بالكامل — المطلوب عند الباب: 0 {activeCurrency} · سيُخصم من حسابك للشحن:{' '}
                    {priceLoading ? '...' : `${formatCleanNumber(merchantShippingDeduction)} ${activeCurrency}`}
                  </p>
                )}
                {paymentMethod === 'prepaid_customer_shipping' && (
                  <p className="text-[11px] font-bold text-primary text-center">
                    قيمة الطلب مدفوعة أونلاين — العميل يدفع الشحن فقط عند الباب:{' '}
                    {priceLoading ? '...' : `${formatCleanNumber(computedShippingFee)} ${activeCurrency}`}
                  </p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-surface-container-low rounded-xl py-1.5 px-2 min-w-0">
                  <span className="block text-[10px] text-on-surface-variant truncate">تكلفة الشحن</span>
                  <span className="font-telemetry text-xs sm:text-sm font-bold text-secondary whitespace-nowrap">
                    {priceLoading
                      ? '...'
                      : priceCalc
                      ? `${formatCleanNumber(computedShippingFee)} ${activeCurrency}`
                      : '—'}
                  </span>
                </div>

                <div className="bg-surface-container-low rounded-xl py-1.5 px-2 min-w-0">
                  <span className="block text-[10px] text-on-surface-variant truncate">صافي التاجر</span>
                  <span className="font-telemetry text-xs sm:text-sm font-bold text-primary whitespace-nowrap">
                    {priceLoading ? '...' : `${formatCleanNumber(computedNetAmount)} ${activeCurrency}`}
                  </span>
                </div>

                <div className="bg-surface-container-low rounded-xl py-1.5 px-2 min-w-0">
                  <span className="block text-[10px] text-on-surface-variant truncate">إجمالي COD</span>
                  <span className="font-telemetry text-xs sm:text-sm font-bold text-on-surface whitespace-nowrap">
                    {priceLoading ? '...' : `${formatCleanNumber(computedTotalCod)} ${activeCurrency}`}
                  </span>
                </div>
              </div>
            )}

            {/* Delivery Readiness Toggle (only in single_map delivery mode) */}
            {isSingleMap && (
              <div className="grid grid-cols-2 gap-1.5 bg-surface-container-lowest p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setReadyForPickup(true)}
                  className={`min-h-[40px] py-1.5 px-2 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-colors leading-tight text-center min-w-0 ${
                    readyForPickup
                      ? 'bg-secondary/20 text-secondary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="whitespace-normal">جاهز للاستلام فوراً</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReadyForPickup(false)}
                  className={`min-h-[40px] py-1.5 px-2 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition-colors leading-tight text-center min-w-0 ${
                    !readyForPickup
                      ? 'bg-amber-500/20 text-amber-400 shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="whitespace-normal">تجهيز كمسودة</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-12 gap-2">
              <button
                type="button"
                onClick={() => handleAddToCart(isSingleMap ? true : false)}
                disabled={isSubmitting || isSendingCart || metaLoading}
                className="col-span-5 sm:col-span-4 h-11 px-3 rounded-xl bg-surface-container-lowest hover:bg-surface-container border border-outline-variant/30 text-on-surface text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
              >
                <Plus className="w-4 h-4 text-primary shrink-0" />
                <span className="truncate">
                  {isSingleMap
                    ? `حفظ كمسودة${cartItems.length > 0 ? ` (${cartItems.length})` : ''}`
                    : `أضف للسلة${cartItems.length > 0 ? ` (${cartItems.length})` : ''}`}
                </span>
              </button>

              <button
                type="submit"
                disabled={isSubmitting || isSendingCart || metaLoading}
                className={`col-span-7 sm:col-span-8 h-11 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all hover:opacity-95 disabled:opacity-65 ${
                  isSingleMap && !readyForPickup
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-secondary text-on-secondary'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <span className="w-4 h-4 rounded-full border-2 border-on-secondary border-t-transparent animate-spin shrink-0" />
                    <span>{isSingleMap ? 'جاري طلب المندوب...' : 'جاري الإصدار...'}</span>
                  </>
                ) : isSingleMap ? (
                  readyForPickup ? (
                    <>
                      <Send className="w-4 h-4 shrink-0" />
                      <span>اطلب مندوب دليفري الآن</span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>تجهيز كمسودة (غير جاهز بعد)</span>
                    </>
                  )
                ) : (
                  <>
                    <Send className="w-4 h-4 shrink-0" />
                    <span>إصدار الآن</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Bulk Smart Paste Modal */}
      {bulkModalOpen && (
        <BulkSmartPasteModal
          governorates={governorates}
          areas={areas}
          neighborhoods={hasNeighborhoodFeature ? neighborhoods : undefined}
          neighborhoodsByArea={hasNeighborhoodFeature ? neighborhoodsByArea : undefined}
          defaultGovernorateId={governorateId}
          defaultAreaId={areaId}
          currencySymbol={activeCurrency}
          isSingleMap={isSingleMap}
          onClose={() => setBulkModalOpen(false)}
          onAddAllToCart={(bulkItems, keepOpen) => {
            const mapped = toCartItemsFromBulk(bulkItems);
            setCartItems((prev) => [...prev, ...mapped]);
            if (!keepOpen) {
              setBulkModalOpen(false);
              window.setTimeout(() => {
                document.getElementById('multi-order-cart-panel')?.scrollIntoView({
                  behavior: 'smooth',
                  block: 'center',
                });
              }, 80);
            }
            onShowToast(`تمت إضافة ${mapped.length} طلبات للسلة`);
          }}
          onSubmitAllNow={(bulkItems, keepOpen) => {
            const mapped = toCartItemsFromBulk(bulkItems);
            if (!keepOpen) {
              setBulkModalOpen(false);
            }
            void executeBatchSubmission(mapped);
          }}
        />
      )}

      {/* Print Waybill Modal from Rapid Success Banner */}
      {printModalOpen && lastCreatedBanner && (
        <WaybillPrintModal
          shipmentId={lastCreatedBanner.id}
          branding={branding}
          isSingleBranch={isSingleBranch}
          currencySymbol={activeCurrency}
          fallbackShipment={{
            id: lastCreatedBanner.id,
            trackingNumber: lastCreatedBanner.trackingNumber,
            customerName: lastCreatedBanner.customerName,
            customerPhone: lastCreatedBanner.customerPhone,
            governorate: lastCreatedBanner.governorate,
            area: lastCreatedBanner.area,
            fullAddress: lastCreatedBanner.fullAddress,
            paymentMethod: lastCreatedBanner.paymentMethod,
            shipmentValue: lastCreatedBanner.codAmount,
            shippingFee: lastCreatedBanner.shippingFee,
            totalAmount: lastCreatedBanner.totalCod,
            weight: lastCreatedBanner.weight,
            pieces: lastCreatedBanner.pieces,
            contentDescription: lastCreatedBanner.contentDescription || undefined,
            allowExchange: lastCreatedBanner.allowExchange,
            allowOpen: lastCreatedBanner.allowOpen,
            createdAt: new Date().toISOString(),
            notes: lastCreatedBanner.notes,
            currencySymbol: activeCurrency,
          }}
          onClose={() => setPrintModalOpen(false)}
        />
      )}
    </div>
  );
};
