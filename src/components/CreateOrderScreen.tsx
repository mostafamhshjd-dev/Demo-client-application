import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  BadgeCheck,
  Banknote,
  CheckCircle2,
  ChevronDown,
  Eye,
  IdCard,
  Link2,
  LocateFixed,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Package,
  Printer,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Truck,
  UserCheck,
  Warehouse,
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
} from '../services/api';
import {
  AreaOption,
  GeocodeSearchResult,
  GovernorateOption,
  IntakeType,
  PriceCalculation,
  ServiceOption,
  TenantBranding,
} from '../types/logistics';
import {
  parseCoordinatesFromInput,
  reverseGeocodeEsri,
  smartCascadeGeocode,
} from '../utils/esriGeocoder';
import { attachEsriWithOsmFallback } from '../utils/leafletTiles';
import { createPickerPinIcon } from '../utils/mapMarkers';
import { WaybillPrintModal } from './WaybillPrintModal';

interface CreateOrderScreenProps {
  currencySymbol?: string;
  branding?: TenantBranding | null;
  isSingleBranch?: boolean;
  liveMapEnabled?: boolean;
  onShipmentCreated: (result: { id: string; trackingNumber: string }) => void;
  onShowToast: (msg: string) => void;
}

const DEFAULT_CENTER = { lat: 30.0444, lng: 31.2357 };

export const CreateOrderScreen: React.FC<CreateOrderScreenProps> = ({
  currencySymbol,
  branding,
  isSingleBranch = false,
  liveMapEnabled = true,
  onShipmentCreated,
  onShowToast,
}) => {
  const [governorates, setGovernorates] = useState<GovernorateOption[]>([]);
  const [areas, setAreas] = useState<AreaOption[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [metaCurrency, setMetaCurrency] = useState<string | undefined>(undefined);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [governorateId, setGovernorateId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [address, setAddress] = useState('');
  const [intakeType, setIntakeType] = useState<IntakeType>('pickup');
  const [serviceId, setServiceId] = useState('');
  const [weight, setWeight] = useState(1);
  const [pieces, setPieces] = useState(1);
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'prepaid'>('cod');
  const [shipmentValue, setShipmentValue] = useState('250');
  const [contentDescription, setContentDescription] = useState('');
  const [allowExchange, setAllowExchange] = useState(false);
  const [allowOpen, setAllowOpen] = useState(false);
  const [notes, setNotes] = useState('');

  const [priceCalc, setPriceCalc] = useState<PriceCalculation | null>(null);
  const [priceLoading, setPriceLoading] = useState(false);

  // 3-Way Recipient Location Picker State
  const [draftCoords, setDraftCoords] = useState<{ lat: number; lng: number }>(DEFAULT_CENTER);
  const [hasMovedPin, setHasMovedPin] = useState(false);
  const [confirmedCoords, setConfirmedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [mapsLinkInput, setMapsLinkInput] = useState('');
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
  const [createdResult, setCreatedResult] = useState<{
    id: string;
    trackingNumber: string;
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
      setServices(meta.services);
      if (meta.currencySymbol) {
        setMetaCurrency(meta.currencySymbol);
      }
      if (meta.governorates.length > 0 && !governorateId) {
        const firstGov = meta.governorates[0].id;
        setGovernorateId(firstGov);
        const firstArea = meta.areas.find((a) => a.governorateId === firstGov);
        setAreaId(firstArea ? firstArea.id : '');
      }
      if (meta.services.length > 0 && !serviceId) {
        setServiceId(meta.services[0].id);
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

  useEffect(() => {
    if (!governorateId) return;
    const numericVal = paymentMethod === 'cod' ? parseFloat(shipmentValue || '0') || 0 : 0;

    const timer = setTimeout(async () => {
      setPriceLoading(true);
      try {
        const res = await calculatePrice({
          governorate_id: governorateId,
          area_id: areaId || undefined,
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
  }, [governorateId, areaId, weight, shipmentValue, paymentMethod, serviceId]);

  // Initialize Leaflet Map for Recipient Location Picker only when liveMapEnabled is true
  useEffect(() => {
    if (createdResult || !liveMapEnabled) {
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
  }, [createdResult, liveMapEnabled]);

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
    if (!liveMapEnabled || createdResult || !governorateId) return;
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
  }, [liveMapEnabled, governorateId, areaId, selectedArea, selectedGovernorate, createdResult, activeCurrency]);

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

  const isSection1Ready =
    customerName.trim().length > 1 &&
    customerPhone.trim().length >= 8 &&
    governorateId !== '' &&
    address.trim().length > 3;

  const numericCod = paymentMethod === 'cod' ? parseFloat(shipmentValue || '0') || 0 : 0;
  const computedShippingFee = priceCalc ? priceCalc.shippingFee : 0;
  const computedNetAmount = priceCalc ? priceCalc.netAmount : numericCod;
  const computedTotalCod = priceCalc
    ? priceCalc.totalCod
    : numericCod + computedShippingFee;
  const pricingError =
    priceCalc && priceCalc.found === false && priceCalc.error ? priceCalc.error : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;

    setSubmitError(null);

    const trimmedReceiverName = customerName.trim();
    const trimmedPhone = customerPhone.trim();
    const trimmedAddress = address.trim();

    if (!trimmedReceiverName) {
      setSubmitError('يرجى إدخال اسم المستلم (receiver_name).');
      return;
    }

    if (!trimmedPhone || !governorateId || !trimmedAddress) {
      setSubmitError('يرجى إكمال بيانات المستلم والمحافظة والعنوان التفصيلي');
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const payload: Parameters<typeof createShipment>[0] = {
        receiver_name: trimmedReceiverName,
        customer_name: trimmedReceiverName,
        customer_phone: trimmedPhone,
        governorate_id: governorateId,
        area_id: areaId || undefined,
        address: trimmedAddress,
        intake_type: intakeType,
        weight,
        pieces,
        shipment_value: numericCod,
        service_id: serviceId || undefined,
        content_description: contentDescription.trim() || undefined,
        allow_exchange: allowExchange ? 1 : 0,
        allow_open: allowOpen ? 1 : 0,
        notes: notes.trim() || undefined,
      };

      const selectedPin = liveMapEnabled ? (confirmedCoords ?? (hasMovedPin ? draftCoords : null)) : null;
      if (selectedPin) {
        const destLat = Number(selectedPin.lat);
        const destLng = Number(selectedPin.lng);
        payload.dest_lat = destLat;
        payload.dest_lng = destLng;
        payload.lat = destLat;
        payload.lng = destLng;
        payload.address_lat = destLat;
        payload.address_lng = destLng;
        payload.recipient_lat = destLat;
        payload.recipient_lng = destLng;
      }

      const result = await createShipment(payload);

      setCreatedResult({ id: result.id, trackingNumber: result.trackingNumber });
      onShowToast(`تم إصدار الشحنة بنجاح: ${result.trackingNumber}`);
    } catch (err) {
      setSubmitError(
        err instanceof ApiError ? err.message : 'تعذر إنشاء الشحنة، يرجى المحاولة مرة أخرى'
      );
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (createdResult) {
    return (
      <div className="max-w-lg mx-auto bg-surface-container rounded-2xl p-6 shadow-xl text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-secondary/15 text-secondary flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-9 h-9" />
        </div>
        <h2 className="text-xl font-bold text-on-surface">تم إصدار بوليصة الشحن بنجاح</h2>
        <p className="text-xs text-on-surface-variant">رقم التتبع المرجعي المسجل على الخادم:</p>
        <div
          className="py-3 px-4 rounded-xl bg-surface-container-lowest font-telemetry text-xl font-bold text-primary tracking-wider"
          dir="ltr"
        >
          {createdResult.trackingNumber}
        </div>
        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            onClick={() => setPrintModalOpen(true)}
            className="py-3 px-4 rounded-xl bg-secondary text-on-secondary text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة البوليصة</span>
          </button>
          <button
            type="button"
            onClick={() => onShipmentCreated(createdResult)}
            className="py-3 px-4 rounded-xl bg-surface-container-high text-on-surface text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Eye className="w-4 h-4" />
            <span>عرض التفاصيل</span>
          </button>
        </div>
        {printModalOpen && (
          <WaybillPrintModal
            shipmentId={createdResult.id}
            branding={branding}
            isSingleBranch={isSingleBranch}
            currencySymbol={activeCurrency}
            fallbackShipment={{
              id: createdResult.id,
              trackingNumber: createdResult.trackingNumber,
              customerName: customerName.trim(),
              customerPhone: customerPhone.trim(),
              governorate: selectedGovernorate?.name || '',
              area: selectedArea?.name || '',
              fullAddress: address.trim(),
              paymentMethod,
              shipmentValue: numericCod,
              shippingFee: computedShippingFee,
              totalAmount: computedTotalCod,
              weight,
              pieces,
              contentDescription: contentDescription.trim() || undefined,
              allowExchange,
              allowOpen,
              createdAt: new Date().toISOString(),
              notes: notes.trim(),
              currencySymbol: activeCurrency,
            }}
            onClose={() => setPrintModalOpen(false)}
          />
        )}
        <button
          type="button"
          onClick={() => {
            setCreatedResult(null);
            setCustomerName('');
            setCustomerPhone('');
            setAddress('');
            setContentDescription('');
            setAllowExchange(false);
            setAllowOpen(false);
            setPieces(1);
            setWeight(1);
            setNotes('');
            setConfirmedCoords(null);
            setHasMovedPin(false);
            setGeocodeQuery('');
            setMapsLinkInput('');
            setSearchHint(null);
            lastRegionKeyRef.current = '';
          }}
          className="w-full py-2.5 text-xs text-primary font-semibold hover:underline"
        >
          إضافة شحنة جديدة أخرى
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full text-right space-y-5 min-w-0">
      {/* Progress & Stepper Bar */}
      <div className="bg-surface-container rounded-xl p-4 shadow-md">
        <div className="flex items-center justify-between mb-2.5 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-full bg-secondary text-on-secondary flex items-center justify-center font-telemetry text-xs font-bold shrink-0">
              {isSection1Ready ? '2' : '1'}
            </span>
            <span className="text-sm font-bold text-on-surface truncate">
              {isSection1Ready ? 'مواصفات الطرد وتسوية الدفع' : 'بيانات المستلم وتوجيه الشحنة'}
            </span>
          </div>
          <span className="text-xs font-semibold text-secondary shrink-0">
            {isSection1Ready ? 'جاهز للإصدار' : 'بيانات الوجهة'}
          </span>
        </div>

        <div className="relative w-full h-1.5 bg-surface-container-high rounded-full overflow-hidden">
          <div
            className={`absolute right-0 top-0 h-full bg-gradient-to-l from-secondary to-primary rounded-full transition-all duration-300 ${
              isSection1Ready ? 'w-full' : 'w-1/2'
            }`}
          />
        </div>
        <div className="flex justify-between items-center mt-2 px-0.5 text-[11px] gap-2">
          <span className="text-on-surface font-medium truncate">1. جهة الاستلام والمحافظة</span>
          <span
            className={`truncate ${
              isSection1Ready ? 'text-secondary font-medium' : 'text-on-surface-variant'
            }`}
          >
            2. الوزن والتحصيل وحساب التكلفة
          </span>
        </div>
      </div>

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

          {/* Intake Type Selector */}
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

          {/* Recipient Full Name */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
              <span>اسم المستلم</span>
              <span className="text-error font-bold">*</span>
            </label>
            <div className="relative flex items-center">
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="أدخل اسم المستلم الكامل"
                className="w-full bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-2.5 pl-10 outline-none placeholder:text-on-surface-variant/40 focus:bg-surface-container-high transition-colors text-right"
              />
              <IdCard className="w-5 h-5 absolute left-3 text-on-surface-variant/60 pointer-events-none" />
            </div>
          </div>

          {/* Phone Number */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
              <span>رقم الهاتف الجوال</span>
              <span className="text-error font-bold">*</span>
            </label>
            <div className="relative flex items-center" dir="ltr">
              <input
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
                  onChange={(e) => setAreaId(e.target.value)}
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

          {/* Detailed Street Address (Manual text NEVER overwritten unless empty) */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
              <span>العنوان التفصيلي</span>
              <span className="text-error font-bold">*</span>
            </label>
            <div className="relative flex items-center">
              <input
                type="text"
                required
                value={address}
                onChange={(e) => handleAddressInputChange(e.target.value)}
                placeholder="اسم الشارع، رقم العقار، الدور، علامة مميزة"
                className="w-full bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-2.5 pl-10 outline-none placeholder:text-on-surface-variant/40 focus:bg-surface-container-high transition-colors text-right"
              />
              <MapPin className="w-5 h-5 absolute left-3 text-on-surface-variant/60 pointer-events-none" />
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
                      onChange={(e) => setAreaId(e.target.value)}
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
              <span className="text-xs font-semibold text-on-surface-variant">طريقة التحصيل</span>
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
            </div>

            {/* COD Amount Input */}
            <div
              className={`flex flex-col gap-1.5 transition-opacity duration-200 ${
                paymentMethod === 'prepaid' ? 'opacity-40 pointer-events-none' : 'opacity-100'
              }`}
            >
              <label className="text-xs font-semibold text-on-surface-variant">
                قيمة الشحنة المطلوب تحصيلها من العميل
              </label>
              <div className="relative flex items-center" dir="ltr">
                <span className="absolute left-3 font-telemetry text-xs text-secondary font-bold">
                  {activeCurrency}
                </span>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={shipmentValue}
                  onChange={(e) => setShipmentValue(e.target.value)}
                  className="w-full bg-surface-container-lowest text-on-surface font-telemetry text-base font-bold rounded-lg pl-14 pr-3 py-2.5 outline-none focus:bg-surface-container-high transition-colors text-left"
                />
              </div>
            </div>

            {/* Content & Notes */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant">محتوى الشحنة (اختياري)</label>
              <input
                type="text"
                value={contentDescription}
                onChange={(e) => setContentDescription(e.target.value)}
                placeholder="مثال: ملابس، إلكترونيات، مستحضرات تجميل..."
                className="w-full bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-2.5 outline-none placeholder:text-on-surface-variant/40 focus:bg-surface-container-high transition-colors text-right"
              />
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
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="تعليمات التوصيل أو أوقات التواجد..."
                className="w-full bg-surface-container-lowest text-on-surface text-sm rounded-lg p-3 outline-none placeholder:text-on-surface-variant/40 focus:bg-surface-container-high transition-colors resize-none text-right"
              />
            </div>
          </div>

          {/* Operational Dispatch Summary (Shipping Cost, Merchant Net, Total COD) */}
          <div className="bg-surface-container-high rounded-xl p-4 shadow-xl flex flex-col gap-3">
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pb-1">
              <div className="bg-surface-container-low rounded-lg p-2.5 flex sm:flex-col items-center sm:items-start justify-between gap-1">
                <span className="text-[11px] text-on-surface-variant">تكلفة الشحن</span>
                <div className="flex items-baseline gap-1" dir="ltr">
                  <span className="text-[11px] text-secondary font-semibold">{activeCurrency}</span>
                  <span className="font-telemetry text-lg font-bold text-secondary">
                    {priceLoading ? '...' : priceCalc ? computedShippingFee.toFixed(2) : '—'}
                  </span>
                </div>
              </div>

              <div className="bg-surface-container-low rounded-lg p-2.5 flex sm:flex-col items-center sm:items-start justify-between gap-1">
                <span className="text-[11px] text-on-surface-variant">صافي التاجر</span>
                <div className="flex items-baseline gap-1" dir="ltr">
                  <span className="text-[11px] text-primary font-semibold">{activeCurrency}</span>
                  <span className="font-telemetry text-lg font-bold text-primary">
                    {priceLoading ? '...' : computedNetAmount.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="bg-surface-container-low rounded-lg p-2.5 flex sm:flex-col items-center sm:items-start justify-between gap-1">
                <span className="text-[11px] text-on-surface-variant">إجمالي COD</span>
                <div className="flex items-baseline gap-1" dir="ltr">
                  <span className="text-[11px] text-on-surface font-semibold">{activeCurrency}</span>
                  <span className="font-telemetry text-lg font-bold text-on-surface">
                    {priceLoading ? '...' : computedTotalCod.toFixed(2)}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || metaLoading}
              className="w-full py-3.5 px-4 rounded-xl bg-secondary text-on-secondary text-sm font-bold flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all hover:bg-secondary-container disabled:opacity-65"
            >
              {isSubmitting ? (
                <>
                  <span className="w-4 h-4 rounded-full border-2 border-on-secondary border-t-transparent animate-spin" />
                  <span>جاري إنشاء الشحنة على الخادم...</span>
                </>
              ) : (
                <>
                  <Send className="w-5 h-5" />
                  <span>حفظ وإصدار بوليصة الشحن فوراً</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
