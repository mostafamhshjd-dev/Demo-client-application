import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertCircle,
  AtSign,
  BadgeCheck,
  ChevronDown,
  ChevronRight,
  Clock,
  Crosshair,
  Eye,
  EyeOff,
  IdCard,
  Link2,
  LocateFixed,
  Lock,
  LogIn,
  Mail,
  MousePointerClick,
  Navigation,
  Phone,
  RefreshCw,
  Search,
  Store,
  User,
  UserPlus,
  Warehouse,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSolarMapTheme } from '../hooks/useSolarMapTheme';
import {
  ApiError,
  BUILD_APP_NAME,
  fetchRegistrationMeta,
  getStoredTenantSlug,
  LOCAL_TENANT_LOGO_URL,
  registerMerchant,
} from '../services/api';
import {
  AreaOption,
  BranchMode,
  BranchOption,
  GovernorateOption,
  RegistrationResult,
  TenantBranding,
} from '../types/logistics';
import { smartCascadeGeocode } from '../utils/esriGeocoder';
import { attachEsriWithOsmFallback } from '../utils/leafletTiles';
import { createPickerPinIcon } from '../utils/mapMarkers';
import { SafeImage } from './SafeImage';
import { VoiceInputButton } from './VoiceInputButton';

interface RegisterScreenProps {
  tenantSlug?: string;
  branding?: TenantBranding | null;
  brandingLoading?: boolean;
  onGoToLogin: () => void;
  onShowToast: (msg: string) => void;
}

// Default map center (Cairo, Egypt) for interactive pin selection
const DEFAULT_MAP_CENTER = { lat: 30.0444, lng: 31.2357 };

function parseCoordinatesFromInput(raw: string): { lat: number; lng: number } | null {
  const input = raw.trim();
  if (!input) return null;

  // Match @lat,lng or q=lat,lng or query=lat,lng or ll=lat,lng or direct "lat, lng"
  const patterns = [
    /@(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/,
    /[?&](?:q|query|ll|center|destination)=(-?\d{1,3}(?:\.\d+)?)(?:,|%2C)\s*(-?\d{1,3}(?:\.\d+)?)/i,
    /!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/,
    /^(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/,
  ];

  for (const regex of patterns) {
    const match = input.match(regex);
    if (match) {
      const lat = parseFloat(match[1]);
      const lng = parseFloat(match[2]);
      if (
        !Number.isNaN(lat) &&
        !Number.isNaN(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180 &&
        (lat !== 0 || lng !== 0)
      ) {
        return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
      }
    }
  }

  return null;
}

function getPasswordStrength(pw: string): {
  level: 0 | 1 | 2 | 3 | 4;
  label: string;
  colorClass: string;
} {
  if (!pw) return { level: 0, label: '', colorClass: 'text-on-surface-variant' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 8) score += 1;
  if (/[A-Za-z]/.test(pw) && /\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score += 1;

  if (score <= 1) return { level: 1, label: 'ضعيفة', colorClass: 'text-error' };
  if (score === 2) return { level: 2, label: 'متوسطة', colorClass: 'text-tertiary' };
  if (score === 3) return { level: 3, label: 'جيدة', colorClass: 'text-secondary' };
  return { level: 4, label: 'قوية وجيدة', colorClass: 'text-secondary' };
}

export const RegisterScreen: React.FC<RegisterScreenProps> = ({
  tenantSlug,
  branding,
  brandingLoading = false,
  onGoToLogin,
  onShowToast,
}) => {
  // Silent company code & scoped metadata from server
  const activeTenantSlug = (tenantSlug || branding?.slug || getStoredTenantSlug() || '').trim();
  const hasBrandName = Boolean(branding?.name?.trim() || BUILD_APP_NAME);
  const displayBrandName =
    branding?.name?.trim() || BUILD_APP_NAME || (activeTenantSlug ? '' : 'بوابة التاجر');
  const brandLogoSrc = branding?.logoUrl || LOCAL_TENANT_LOGO_URL;
  const [governorates, setGovernorates] = useState<GovernorateOption[]>([]);
  const [areas, setAreas] = useState<AreaOption[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [metaCurrency, setMetaCurrency] = useState<string | undefined>(undefined);
  const [metaMode, setMetaMode] = useState<{
    branchMode?: BranchMode;
    isSingleBranch?: boolean;
    liveMapEnabled?: boolean;
  }>({});
  const [metaLoading, setMetaLoading] = useState(false);

  const effectiveBranchMode = metaMode.branchMode ?? branding?.branchMode;
  const isSingleBranch =
    metaMode.isSingleBranch ??
    branding?.isSingleBranch ??
    (effectiveBranchMode === 'single' || effectiveBranchMode === 'single_map'
      ? true
      : false);
  // Rely solely on live_map_enabled (never hide map solely because isSingleBranch === true)
  const liveMapEnabled =
    metaMode.liveMapEnabled ??
    branding?.liveMapEnabled ??
    (effectiveBranchMode === 'single' ? false : true);

  // Required Fields
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [address, setAddress] = useState('');

  // Optional Fields
  const [email, setEmail] = useState('');
  const [governorateId, setGovernorateId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [requestedBranchId, setRequestedBranchId] = useState('');

  // Required Precise Location (address_lat & address_lng — must not be 0)
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [mapsLinkInput, setMapsLinkInput] = useState('');
  const [mapsParseHint, setMapsParseHint] = useState<string | null>(null);
  const [searchAddressInput, setSearchAddressInput] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [regionLocating, setRegionLocating] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [searchHint, setSearchHint] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [mapCenter, setMapCenter] = useState(DEFAULT_MAP_CENTER);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const lastRegionKeyRef = useRef<string>('');
  const regionAbortRef = useRef<AbortController | null>(null);
  const solarTheme = useSolarMapTheme(mapCenter.lat, mapCenter.lng);

  // Terms & Submission State
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [registrationResult, setRegistrationResult] = useState<RegistrationResult | null>(null);

  useEffect(() => {
    if (!activeTenantSlug) {
      setGovernorates([]);
      setAreas([]);
      setBranches([]);
      setGovernorateId('');
      setAreaId('');
      setRequestedBranchId('');
      setMetaLoading(false);
      return;
    }

    const controller = new AbortController();
    let mounted = true;
    setMetaLoading(true);

    fetchRegistrationMeta(activeTenantSlug, controller.signal)
      .then((meta) => {
        if (!mounted) return;
        setGovernorates(meta.governorates);
        setAreas(meta.areas || []);
        setBranches(meta.branches);
        if (meta.currencySymbol) {
          setMetaCurrency(meta.currencySymbol);
        }
        setMetaMode({
          branchMode: meta.branchMode,
          isSingleBranch: meta.isSingleBranch,
          liveMapEnabled: meta.liveMapEnabled,
        });
      })
      .catch((err) => {
        if (!mounted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setGovernorates([]);
        setAreas([]);
        setBranches([]);
        setGovernorateId('');
        setAreaId('');
        setRequestedBranchId('');
      })
      .finally(() => {
        if (mounted) setMetaLoading(false);
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [activeTenantSlug]);

  const parsedLat = parseFloat(latInput);
  const parsedLng = parseFloat(lngInput);
  const hasValidCoords =
    latInput.trim() !== '' &&
    lngInput.trim() !== '' &&
    !Number.isNaN(parsedLat) &&
    !Number.isNaN(parsedLng) &&
    parsedLat !== 0 &&
    parsedLng !== 0 &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;

  const passwordStrength = useMemo(() => getPasswordStrength(password), [password]);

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

  const activeCurrency = metaCurrency || branding?.currencySymbol;

  const filteredBranches = useMemo(() => {
    if (!governorateId) return branches;
    const matching = branches.filter(
      (b) => !b.governorateId || b.governorateId === governorateId
    );
    return matching.length > 0 ? matching : branches;
  }, [branches, governorateId]);

  const applyCoordinates = (lat: number, lng: number, recenter = true, zoom?: number) => {
    const cleanLat = Number(lat.toFixed(6));
    const cleanLng = Number(lng.toFixed(6));
    setLatInput(String(cleanLat));
    setLngInput(String(cleanLng));
    if (recenter) {
      setMapCenter({ lat: cleanLat, lng: cleanLng });
      if (mapInstanceRef.current) {
        const targetZoom = zoom ?? Math.max(mapInstanceRef.current.getZoom(), 15);
        mapInstanceRef.current.flyTo([cleanLat, cleanLng], targetZoom, {
          duration: 0.6,
        });
      }
    }
    setMapsParseHint(null);
    setErrorMsg(null);
  };

  // Initialize Leaflet Esri/OSM map picker only when map feature is enabled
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
      center: [DEFAULT_MAP_CENTER.lat, DEFAULT_MAP_CENTER.lng],
      zoom: 12,
      zoomControl: true,
      attributionControl: false,
    });

    const detachTiles = attachEsriWithOsmFallback(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      if (lat !== 0 && lng !== 0) {
        setFallbackNotice(null);
        applyCoordinates(lat, lng, false);
      }
    });

    mapInstanceRef.current = map;

    const timer = window.setTimeout(() => map.invalidateSize(), 200);
    return () => {
      window.clearTimeout(timer);
      detachTiles();
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
  }, [liveMapEnabled]);

  // Sync draggable pin marker on Leaflet map
  useEffect(() => {
    if (!liveMapEnabled) return;
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!hasValidCoords) {
      if (markerRef.current) {
        map.removeLayer(markerRef.current);
        markerRef.current = null;
      }
      return;
    }

    const icon = createPickerPinIcon(true);
    if (markerRef.current) {
      markerRef.current.setLatLng([parsedLat, parsedLng]);
      markerRef.current.setIcon(icon);
    } else {
      const marker = L.marker([parsedLat, parsedLng], {
        icon,
        draggable: true,
      }).addTo(map);
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        setFallbackNotice(null);
        applyCoordinates(pos.lat, pos.lng, false);
      });
      markerRef.current = marker;
    }
  }, [liveMapEnabled, hasValidCoords, parsedLat, parsedLng]);

  // Auto-center map & place draggable pin when Governorate or Area changes
  useEffect(() => {
    if (!liveMapEnabled || !governorateId) return;
    const regionKey = `${governorateId}:${areaId || ''}`;
    if (lastRegionKeyRef.current === regionKey) return;
    lastRegionKeyRef.current = regionKey;

    if (regionAbortRef.current) {
      regionAbortRef.current.abort();
      regionAbortRef.current = null;
    }

    setSearchHint(null);
    setFallbackNotice(null);

    const hasAreaCoords =
      typeof selectedArea?.lat === 'number' && typeof selectedArea?.lng === 'number';
    const hasGovCoords =
      typeof selectedGovernorate?.lat === 'number' && typeof selectedGovernorate?.lng === 'number';

    if (hasAreaCoords) {
      applyCoordinates(selectedArea!.lat!, selectedArea!.lng!, true, 14);
      return;
    }

    if (hasGovCoords) {
      applyCoordinates(selectedGovernorate!.lat!, selectedGovernorate!.lng!, true, 12);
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
        applyCoordinates(res.lat, res.lng, true, res.zoom);
        if (res.notice) {
          setFallbackNotice(res.notice);
        }
      })
      .catch((err) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          // Ignore transient geocoding errors while browsing dropdowns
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

  const handleCascadeMapSearch = async () => {
    const query = (searchAddressInput || address).trim();
    const govName = selectedGovernorate?.name || '';
    const areaName = selectedArea?.name || '';

    if (query.length < 2 && !areaName && !govName) {
      setSearchHint('اختر المحافظة أو اكتب اسم الشارع أولاً للبحث على الخريطة');
      return;
    }

    setSearchLoading(true);
    setSearchHint(null);
    setFallbackNotice(null);
    setErrorMsg(null);

    try {
      const result = await smartCascadeGeocode({
        address: query,
        area: areaName,
        governorate: govName,
        currencySymbol: activeCurrency,
        regionOnly: query.length < 2,
      });

      if (result) {
        applyCoordinates(result.lat, result.lng, true, result.zoom);
        if (result.matchLevel === 'exact') {
          setFallbackNotice(null);
          onShowToast('تم تحديد الموقع على الخريطة — اسحب الدبوس لتثبيت النقطة بدقة');
        } else {
          const msg =
            result.notice || 'تم تقريب الخريطة إلى المنطقة — اسحب الدبوس لتحديد نقطتك بالضبط';
          setFallbackNotice(msg);
          onShowToast(msg);
        }
      } else {
        setSearchHint('لم نتمكن من العثور على العنوان — حرّك الخريطة وانقر لتثبيت الدبوس يدوياً');
      }
    } catch {
      setSearchHint('تعذر البحث الجغرافي حالياً — يمكنك استخدام GPS أو النقر على الخريطة');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleGetGps = () => {
    setErrorMsg(null);
    setMapsParseHint(null);
    if (!('geolocation' in navigator)) {
      setErrorMsg('المتصفح أو الجهاز لا يدعم خدمة تحديد الموقع (GPS)');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        setFallbackNotice(null);
        applyCoordinates(pos.coords.latitude, pos.coords.longitude, true, 16);
        onShowToast('تم تحديد موقعك الجغرافي الحالي بنجاح');
      },
      (geoErr) => {
        setGpsLoading(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setErrorMsg('تم رفض إذن الوصول للموقع. يرجى السماح بالوصول للموقع أو اختيار النقطة على الخريطة.');
        } else {
          setErrorMsg('تعذر التقاط إشارة GPS حالياً. يمكنك لصق رابط خرائط جوجل أو تحديد النقطة على الخريطة.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleMapsLinkChange = (value: string) => {
    setMapsLinkInput(value);
    const extracted = parseCoordinatesFromInput(value);
    if (extracted) {
      setFallbackNotice(null);
      applyCoordinates(extracted.lat, extracted.lng, true, 16);
      onShowToast('تم استخراج الإحداثيات من الرابط بنجاح');
      return;
    }
    const trimmed = value.trim().toLowerCase();
    if (trimmed.includes('goo.gl') || trimmed.includes('maps.app')) {
      setMapsParseHint(
        'الروابط المختصرة لا تحتوي على الإحداثيات مباشرة؛ افتح الرابط وانسخ الرابط الكامل أو الإحداثيات (مثال: 30.0444, 31.2357) أو انقر على الخريطة أدناه.'
      );
    } else if (trimmed.length > 6) {
      setMapsParseHint('صيغة غير مكتملة — الصق رابط Google Maps الكامل أو الإحداثيات بصيغة: 30.0444, 31.2357');
    } else {
      setMapsParseHint(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!activeTenantSlug) {
      setErrorMsg('يرجى فتح التطبيق من الرابط الرسمي المُرسل من الشركة.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (!fullName.trim() || !companyName.trim() || !phone.trim() || !username.trim() || !password || !address.trim()) {
      setErrorMsg('يرجى تعبئة جميع الحقول الإجبارية المطلوبة (*)');
      return;
    }

    if (liveMapEnabled && !hasValidCoords) {
      setErrorMsg('الموقع الجغرافي الدقيق (خط العرض وخط الطول) إجباري ولا يُقبل بقيمة صفر أو غير محددة.');
      return;
    }

    if (!acceptedTerms) {
      setErrorMsg('يرجى الموافقة على شروط الاستخدام وسياسة الخصوصية للمتابعة.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await registerMerchant({
        tenant_slug: activeTenantSlug,
        account_type: 'client',
        full_name: fullName.trim(),
        company_name: companyName.trim(),
        phone: phone.trim(),
        username: username.trim(),
        password,
        address: address.trim(),
        address_lat: liveMapEnabled && hasValidCoords ? parsedLat : undefined,
        address_lng: liveMapEnabled && hasValidCoords ? parsedLng : undefined,
        governorate_id: governorateId || undefined,
        requested_branch_id: !isSingleBranch && requestedBranchId ? requestedBranchId : undefined,
        email: email.trim() || undefined,
      });

      setRegistrationResult(res);
      onShowToast('تم إرسال طلب تسجيل التاجر بنجاح');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'تعذر إرسال طلب التسجيل، يرجى مراجعة البيانات والمحاولة مرة أخرى';
      setErrorMsg(msg);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Pending Review Success Screen
  if (registrationResult) {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex flex-col justify-center px-4 py-8">
        <div className="w-full max-w-md mx-auto bg-surface-container rounded-2xl p-6 shadow-xl text-center space-y-5">
          <div className="flex items-center justify-center">
            <div className="w-20 h-20 rounded-2xl bg-tertiary/15 text-tertiary flex items-center justify-center ring-1 ring-tertiary/30">
              <Clock className="w-10 h-10" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-secondary">
              <BadgeCheck className="w-4 h-4" />
              <span>{branding?.name || 'بوابة التاجر'}</span>
            </div>
            <h1 className="text-xl font-bold text-on-surface">
              تم استلام طلبك — الحساب قيد المراجعة
            </h1>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              {registrationResult.message}
            </p>
          </div>

          <div className="bg-surface-container-low rounded-xl p-4 text-right space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-on-surface-variant">اسم المتجر:</span>
              <span className="font-bold text-on-surface">{companyName}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-on-surface-variant">اسم المستخدم:</span>
              <span className="font-telemetry font-bold text-primary" dir="ltr">
                {username}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-on-surface-variant">حالة الطلب:</span>
              <span className="font-bold text-tertiary">قيد المراجعة من قِبل الإدارة / الفرع</span>
            </div>
          </div>

          <p className="text-[11px] text-on-surface-variant leading-relaxed">
            لن يتمكن الحساب من تسجيل الدخول إلا بعد موافقة الإدارة التشغيلية وتفعيل المتجر رسمياً.
          </p>

          <button
            type="button"
            onClick={onGoToLogin}
            className="w-full h-12 rounded-xl bg-secondary text-on-secondary text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:opacity-95 active:scale-[0.98] transition-all"
          >
            <LogIn className="w-5 h-5" />
            <span>العودة إلى شاشة تسجيل الدخول</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 pt-safe bg-surface/95 border-b border-outline-variant/15">
        <div className="max-w-3xl mx-auto h-16 px-4 flex items-center justify-between">
          <button
            type="button"
            onClick={onGoToLogin}
            aria-label="العودة إلى تسجيل الدخول"
            className="w-11 h-11 flex items-center justify-center rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2.5 bg-surface-container px-3.5 py-1.5 rounded-xl shadow-sm">
            <SafeImage
              src={brandLogoSrc}
              fallbackSrc={LOCAL_TENANT_LOGO_URL}
              alt={displayBrandName || 'شعار الشركة'}
              className="w-6 h-6 rounded-md object-contain bg-white p-0.5"
              fallbackIcon="local_shipping"
            />
            {hasBrandName ? (
              <span className="text-xs font-bold text-on-surface">
                {displayBrandName}
              </span>
            ) : activeTenantSlug && brandingLoading ? (
              <div className="h-3.5 w-20 rounded bg-surface-container-high animate-pulse" />
            ) : (
              <span className="text-xs font-bold text-on-surface">
                بوابة التاجر
              </span>
            )}
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-secondary/15 text-secondary">
              بوابة التاجر
            </span>
          </div>

          <div className="w-11 h-11 flex items-center justify-center rounded-xl bg-surface-container text-tertiary">
            <Store className="w-5 h-5" />
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 py-6 space-y-5 text-right">
        {/* Screen Title */}
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-on-surface text-balance">
            إنشاء حساب تاجر جديد
          </h1>
          <p className="text-xs text-on-surface-variant leading-relaxed">
            سجّل بيانات متجرك وسنقوم بتفعيل حسابك فور مراجعة واعتماد الإدارة التشغيلية والفرع المختص.
          </p>
        </div>

        {!activeTenantSlug ? (
          <div className="bg-surface-container rounded-2xl p-6 shadow-md space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-tertiary/15 text-tertiary shrink-0">
                <Link2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-on-surface">
                  الرابط الرسمي للشركة مطلوب
                </h2>
                <p className="text-xs text-on-surface-variant leading-relaxed">
                  يرجى فتح التطبيق من الرابط الرسمي المُرسل من الشركة الخاصة بك لإتمام تسجيل حساب التاجر.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onGoToLogin}
              className="w-full h-11 rounded-xl bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>العودة إلى صفحة الدخول</span>
            </button>
          </div>
        ) : (
          <>
        {/* Server / Validation Error Banner */}
        {errorMsg && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-error-container/30 border border-error/25 text-error text-xs font-semibold flex items-start gap-2.5"
          >
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span className="leading-relaxed">{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Card 1: Basic Merchant Information */}
          <section className="bg-surface-container rounded-2xl p-4 lg:p-5 shadow-md space-y-4">
            <div className="flex items-center justify-between pb-1">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-primary-container text-primary flex items-center justify-center">
                  <IdCard className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-on-surface">البيانات الأساسية للمتجر</h2>
              </div>
              <span className="text-xs font-semibold text-secondary">مطلوب *</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

              {/* Full Name */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
                  <span>الاسم الكامل</span>
                  <span className="text-error font-bold">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0 flex items-center bg-surface-container-lowest rounded-lg focus-within:ring-2 focus-within:ring-primary/40">
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="الاسم الثلاثي لصاحب المتجر"
                      className="w-full bg-transparent px-3 py-3 pl-10 text-sm text-on-surface placeholder:text-outline focus:outline-none text-right"
                    />
                    <User className="w-4 h-4 absolute left-3 text-on-surface-variant/60 pointer-events-none" />
                  </div>
                  <VoiceInputButton
                    fieldKey="register-fullname"
                    append={false}
                    value={fullName}
                    onValueChange={setFullName}
                    label="إملاء الاسم الكامل"
                    onError={onShowToast}
                  />
                </div>
              </div>

              {/* Company / Store Name */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
                  <span>اسم الشركة / المتجر</span>
                  <span className="text-error font-bold">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0 flex items-center bg-surface-container-lowest rounded-lg focus-within:ring-2 focus-within:ring-primary/40">
                    <input
                      type="text"
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="مثال: متجر النخبة للتجارة"
                      className="w-full bg-transparent px-3 py-3 pl-10 text-sm text-on-surface placeholder:text-outline focus:outline-none text-right"
                    />
                    <Store className="w-4 h-4 absolute left-3 text-on-surface-variant/60 pointer-events-none" />
                  </div>
                  <VoiceInputButton
                    fieldKey="register-company"
                    append={false}
                    value={companyName}
                    onValueChange={setCompanyName}
                    label="إملاء اسم المتجر"
                    onError={onShowToast}
                  />
                </div>
              </div>

              {/* Phone */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
                  <span>رقم الهاتف (واتساب مفعل)</span>
                  <span className="text-error font-bold">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0 flex items-center bg-surface-container-lowest rounded-lg focus-within:ring-2 focus-within:ring-primary/40" dir="ltr">
                    <input
                      type="tel"
                      required
                      inputMode="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full bg-transparent px-3 py-3 pr-10 text-sm font-telemetry text-on-surface placeholder:text-outline focus:outline-none text-left tracking-wider"
                    />
                    <Phone className="w-4 h-4 absolute right-3 text-secondary pointer-events-none" />
                  </div>
                  <VoiceInputButton
                    fieldKey="register-phone"
                    mode="phone"
                    append={false}
                    value={phone}
                    onValueChange={setPhone}
                    label="إملاء رقم الهاتف"
                    onError={onShowToast}
                  />
                </div>
              </div>

              {/* Email (Optional) */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-on-surface-variant">
                  البريد الإلكتروني (اختياري)
                </label>
                <div className="relative flex items-center bg-surface-container-lowest rounded-lg focus-within:ring-2 focus-within:ring-primary/40" dir="ltr">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="merchant@example.com"
                    className="w-full bg-transparent px-3 py-3 pr-10 text-sm font-telemetry text-on-surface placeholder:text-outline focus:outline-none text-left"
                  />
                  <Mail className="w-4 h-4 absolute right-3 text-on-surface-variant/60 pointer-events-none" />
                </div>
              </div>

              {/* Username */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
                  <span>اسم المستخدم للتطبيق</span>
                  <span className="text-error font-bold">*</span>
                </label>
                <div className="relative flex items-center bg-surface-container-lowest rounded-lg focus-within:ring-2 focus-within:ring-primary/40" dir="ltr">
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="merchant_store"
                    className="w-full bg-transparent px-3 py-3 pr-10 text-sm font-telemetry text-on-surface placeholder:text-outline focus:outline-none text-left"
                  />
                  <AtSign className="w-4 h-4 absolute right-3 text-on-surface-variant/60 pointer-events-none" />
                </div>
              </div>

              {/* Password */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
                  <span>كلمة المرور</span>
                  <span className="text-error font-bold">*</span>
                </label>
                <div className="relative flex items-center bg-surface-container-lowest rounded-lg focus-within:ring-2 focus-within:ring-primary/40" dir="ltr">
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    aria-label="إظهار أو إخفاء كلمة المرور"
                    className="px-3 py-3 text-on-surface-variant hover:text-on-surface transition-colors flex items-center"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full bg-transparent px-2 py-3 pr-10 text-sm text-on-surface placeholder:text-outline focus:outline-none text-left"
                  />
                  <Lock className="w-4 h-4 absolute right-3 text-on-surface-variant/60 pointer-events-none" />
                </div>
                {password && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className={`text-[11px] font-semibold shrink-0 ${passwordStrength.colorClass}`}>
                      {passwordStrength.label}
                    </span>
                    <div className="flex-1 grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4].map((seg) => (
                        <div
                          key={seg}
                          className={`h-1 rounded-full transition-colors ${
                            passwordStrength.level >= seg
                              ? passwordStrength.level <= 1
                                ? 'bg-error'
                                : passwordStrength.level === 2
                                ? 'bg-tertiary'
                                : 'bg-secondary'
                              : 'bg-surface-container-highest'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Card 2: Address, Governorate & Preferred Branch */}
          <section className="bg-surface-container rounded-2xl p-4 lg:p-5 shadow-md space-y-4">
            <div className="flex items-center gap-2 pb-1">
              <div className="w-8 h-8 rounded-lg bg-tertiary-container text-tertiary flex items-center justify-center">
                <Warehouse className="w-4 h-4" />
              </div>
              <h2 className="text-base font-bold text-on-surface">
                {isSingleBranch ? 'بيانات العنوان' : 'بيانات العنوان والفرع'}
              </h2>
            </div>

            {(metaLoading || governorates.length > 0 || (!isSingleBranch && branches.length > 0)) && (
              <div className={`grid grid-cols-1 ${isSingleBranch ? '' : 'md:grid-cols-2'} gap-4`}>
                {/* Governorate (Optional, fetched from API) */}
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-on-surface-variant">
                    المحافظة / المنطقة (اختياري)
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
                        setRequestedBranchId('');
                      }}
                      className="w-full appearance-none bg-surface-container-lowest text-on-surface text-sm rounded-lg px-3 py-3 pl-9 outline-none focus:ring-2 focus:ring-primary/40 text-right cursor-pointer disabled:opacity-60"
                    >
                      <option value="">
                        {metaLoading
                          ? 'جاري تحميل المحافظات...'
                          : governorates.length === 0
                          ? 'اختر تلقائياً حسب العنوان'
                          : 'بدون تحديد (اختياري)'}
                      </option>
                      {governorates.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-5 h-5 absolute left-3 top-3 text-on-surface-variant pointer-events-none" />
                  </div>
                </div>

                {/* Preferred Branch (Hidden in single-branch modes) */}
                {!isSingleBranch && (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-on-surface-variant">
                      الفرع المفضل للتسليم (اختياري)
                    </label>
                    <div className="relative">
                      <select
                        disabled={metaLoading}
                        value={requestedBranchId}
                        onChange={(e) => setRequestedBranchId(e.target.value)}
                        className="w-full appearance-none bg-surface-container-lowest text-secondary font-semibold text-sm rounded-lg px-3 py-3 pl-9 outline-none focus:ring-2 focus:ring-primary/40 text-right cursor-pointer disabled:opacity-60"
                      >
                        <option value="">أي فرع / أقرب فرع (تحديد تلقائي)</option>
                        {filteredBranches.map((b) => (
                          <option key={b.id} value={b.id} className="text-on-surface">
                            {b.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-5 h-5 absolute left-3 top-3 text-on-surface-variant pointer-events-none" />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Detailed Address */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
                <span>العنوان التفصيلي للاستلام</span>
                <span className="text-error font-bold">*</span>
              </label>
              <div className="flex items-start gap-2">
                <textarea
                  rows={3}
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="اسم الشارع، المنطقة، رقم العقار، الدور، أو أقرب علامة مميزة..."
                  className="flex-1 min-w-0 bg-surface-container-lowest text-on-surface text-sm rounded-lg p-3 outline-none placeholder:text-outline focus:ring-2 focus:ring-primary/40 resize-none text-right"
                />
                <VoiceInputButton
                  fieldKey="register-address"
                  value={address}
                  onValueChange={setAddress}
                  label="إملاء العنوان التفصيلي للاستلام"
                  onError={onShowToast}
                />
              </div>
            </div>
          </section>

          {/* Card 3: Required Precise Geolocation (Hidden when live_map_enabled is false) */}
          {liveMapEnabled && (
          <section className="bg-surface-container rounded-2xl p-4 lg:p-5 shadow-md space-y-4">
            <div className="flex items-center justify-between pb-1">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-secondary/15 text-secondary flex items-center justify-center">
                  <Crosshair className="w-4 h-4" />
                </div>
                <div className="flex items-center gap-1">
                  <h2 className="text-base font-bold text-on-surface">الموقع الجغرافي الدقيق للمتجر</h2>
                  <span className="text-error font-bold">*</span>
                </div>
              </div>
              <span
                className={`text-xs font-semibold ${
                  hasValidCoords ? 'text-secondary' : 'text-tertiary'
                }`}
              >
                {hasValidCoords ? 'تم التحديد' : 'إجباري'}
              </span>
            </div>

            {/* Method 1: One-Click GPS */}
            <button
              type="button"
              onClick={handleGetGps}
              disabled={gpsLoading}
              className="w-full p-3.5 rounded-xl bg-surface-container-high hover:bg-surface-bright transition-colors flex items-center justify-between gap-3 text-right disabled:opacity-70"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-secondary/15 text-secondary flex items-center justify-center shrink-0">
                  {gpsLoading ? (
                    <RefreshCw className="w-5 h-5 animate-spin" />
                  ) : (
                    <Navigation className="w-5 h-5" />
                  )}
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-bold text-on-surface">
                    {gpsLoading ? 'جاري تحديد إحداثيات GPS...' : 'تحديد موقعي الحالي عبر الـ GPS'}
                  </span>
                  <span className="text-[11px] text-on-surface-variant">
                    نقرة واحدة لتثبيت نقطة استلام المتجر بدقة عالية
                  </span>
                </div>
              </div>
              <LocateFixed className="w-5 h-5 text-on-surface-variant shrink-0" />
            </button>

            {/* Method 2: Paste Google Maps Link or Coordinates */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant">
                أو الصق رابط الموقع من خرائط Google Maps أو الإحداثيات
              </label>
              <div className="relative flex items-center bg-surface-container-lowest rounded-lg focus-within:ring-2 focus-within:ring-primary/40" dir="ltr">
                <input
                  type="text"
                  value={mapsLinkInput}
                  onChange={(e) => handleMapsLinkChange(e.target.value)}
                  placeholder="https://maps.google.com/?q=30.0444,31.2357  أو  30.0444, 31.2357"
                  className="w-full bg-transparent px-3 py-2.5 pr-10 text-xs font-telemetry text-on-surface placeholder:text-outline focus:outline-none text-left"
                />
                <Link2 className="w-4 h-4 absolute right-3 text-on-surface-variant/60 pointer-events-none" />
              </div>
              {mapsParseHint && (
                <span className="text-[11px] text-tertiary leading-relaxed">{mapsParseHint}</span>
              )}
            </div>

            {/* Method 3: Smart Governorate + Area + Address Search & Interactive Map Picker */}
            <div className="space-y-2.5">
              <div className="rounded-xl bg-surface-container-low border border-outline-variant/20 p-2.5 space-y-2">
                {(metaLoading || governorates.length > 0 || filteredAreas.length > 0) && (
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
                            setRequestedBranchId('');
                          }}
                          className="w-full h-9 appearance-none bg-surface-container-lowest text-on-surface text-xs rounded-lg px-2.5 pl-8 outline-none focus:ring-1 focus:ring-primary/50 text-right cursor-pointer disabled:opacity-60"
                        >
                          <option value="">
                            {metaLoading ? 'جاري التحميل...' : 'اختر المحافظة'}
                          </option>
                          {governorates.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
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
                          <option value="">
                            {filteredAreas.length === 0 ? 'لا توجد مناطق مسجلة' : 'اختر المنطقة'}
                          </option>
                          {filteredAreas.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-4 h-4 absolute left-2 top-2.5 text-on-surface-variant pointer-events-none" />
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div className="flex flex-1 min-w-0 items-center gap-1.5">
                    <div className="relative flex-1 min-w-0 flex items-center bg-surface-container-lowest rounded-lg focus-within:ring-1 focus-within:ring-primary/50">
                      <Search className="w-4 h-4 absolute right-3 text-on-surface-variant pointer-events-none" />
                      <input
                        type="text"
                        value={searchAddressInput}
                        onChange={(e) => setSearchAddressInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleCascadeMapSearch();
                          }
                        }}
                        placeholder="اكتب الشارع أو العنوان التفصيلي للبحث..."
                        className="w-full h-10 bg-transparent pr-9 pl-8 text-xs text-on-surface placeholder:text-outline focus:outline-none text-right"
                      />
                      {(searchLoading || regionLocating) && (
                        <RefreshCw className="w-3.5 h-3.5 absolute left-2.5 text-primary animate-spin" />
                      )}
                    </div>
                    <VoiceInputButton
                      fieldKey="register-map-search"
                      size="sm"
                      append={false}
                      value={searchAddressInput}
                      onValueChange={setSearchAddressInput}
                      label="إملاء عنوان البحث على الخريطة"
                      onError={onShowToast}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCascadeMapSearch()}
                    disabled={searchLoading}
                    className="h-10 px-3.5 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    <Search className="w-3.5 h-3.5 shrink-0" />
                    <span>{searchLoading ? 'جاري البحث...' : 'بحث وتحديد على الخريطة'}</span>
                  </button>
                </div>

                {fallbackNotice && (
                  <p className="text-[11px] font-semibold text-tertiary bg-tertiary-container/30 border border-tertiary/25 rounded-lg px-2.5 py-1.5 leading-relaxed">
                    {fallbackNotice}
                  </p>
                )}

                {searchHint && !fallbackNotice && (
                  <p className="text-[11px] text-tertiary leading-relaxed">{searchHint}</p>
                )}
              </div>

              <div className="flex items-center justify-between text-xs text-on-surface-variant">
                <span>أو انقر على الخريطة واسحب الدبوس لتحديد الموقع الدقيق:</span>
              </div>

              <div
                className={`relative z-0 isolate w-full h-56 rounded-xl overflow-hidden bg-surface-container-lowest shadow-inner border border-outline-variant/20 ${
                  solarTheme.isNight ? 'map-solar-night' : ''
                }`}
              >
                <div
                  ref={mapContainerRef}
                  aria-label="خريطة تحديد موقع المتجر"
                  className="w-full h-full z-10"
                />

                {/* Solar Day/Night Badge */}
                <div className="absolute top-2.5 right-2.5 z-[400] pointer-events-none px-2 py-0.5 rounded-md bg-surface-container-lowest/90 border border-outline-variant/30 text-[10px] font-bold text-on-surface shadow">
                  {solarTheme.label}
                </div>

                {/* Coordinates Status Pill Bar */}
                <div className="absolute bottom-2.5 inset-x-2.5 z-[400] flex items-center justify-center pointer-events-none">
                  <div
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 shadow-lg ${
                      hasValidCoords
                        ? 'bg-surface-container-lowest/95 text-secondary'
                        : 'bg-surface-container-lowest/95 text-tertiary'
                    }`}
                  >
                    {hasValidCoords ? (
                      <BadgeCheck className="w-4 h-4" />
                    ) : (
                      <MousePointerClick className="w-4 h-4" />
                    )}
                    <span className="font-telemetry" dir="ltr">
                      {hasValidCoords
                        ? `${parsedLat.toFixed(5)}° N, ${parsedLng.toFixed(5)}° E`
                        : 'انقر على الخريطة لتثبيت الدبوس'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Direct numeric lat / lng verification inputs */}
              <div className="grid grid-cols-2 gap-3 pt-1" dir="ltr">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] text-on-surface-variant text-right">
                    خط العرض (address_lat) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={latInput}
                    onChange={(e) => {
                      setLatInput(e.target.value);
                      const v = parseFloat(e.target.value);
                      if (!Number.isNaN(v) && v !== 0 && !Number.isNaN(parsedLng) && parsedLng !== 0) {
                        setMapCenter({ lat: v, lng: parsedLng });
                      }
                    }}
                    placeholder="30.0444"
                    className="w-full bg-surface-container-lowest text-on-surface font-telemetry text-xs rounded-lg px-3 py-2 outline-none focus:ring-1 focus:ring-primary/40 text-left"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] text-on-surface-variant text-right">
                    خط الطول (address_lng) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={lngInput}
                    onChange={(e) => {
                      setLngInput(e.target.value);
                      const v = parseFloat(e.target.value);
                      if (!Number.isNaN(v) && v !== 0 && !Number.isNaN(parsedLat) && parsedLat !== 0) {
                        setMapCenter({ lat: parsedLat, lng: v });
                      }
                    }}
                    placeholder="31.2357"
                    className="w-full bg-surface-container-lowest text-on-surface font-telemetry text-xs rounded-lg px-3 py-2 outline-none focus:ring-1 focus:ring-primary/40 text-left"
                  />
                </div>
              </div>
            </div>
          </section>
          )}

          {/* Terms Acceptance */}
          <label className="flex items-start gap-3 px-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-0.5 w-5 h-5 rounded accent-secondary shrink-0 cursor-pointer"
            />
            <span className="text-xs text-on-surface-variant leading-relaxed">
              أوافق على شروط الاستخدام وميثاق الخدمة وسياسة الخصوصية المعتمدة لدى{' '}
              <strong className="text-on-surface">
                {branding?.name || 'الشركة'}
              </strong>
              ، وأقر بصحة بيانات المتجر{liveMapEnabled ? ' والموقع الجغرافي' : ''}.
            </span>
          </label>

          {/* Submit CTA */}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full h-12 rounded-xl bg-secondary text-on-secondary text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:opacity-95 active:scale-[0.98] transition-all disabled:opacity-65"
          >
            {isSubmitting ? (
              <>
                <span className="w-4 h-4 rounded-full border-2 border-on-secondary border-t-transparent animate-spin" />
                <span>جاري إرسال طلب التسجيل...</span>
              </>
            ) : (
              <>
                <UserPlus className="w-5 h-5" />
                <span>إرسال طلب التسجيل</span>
              </>
            )}
          </button>

          {/* Switch back to Login */}
          <div className="pt-1 pb-4 text-center">
            <button
              type="button"
              onClick={onGoToLogin}
              className="text-xs text-on-surface-variant hover:text-on-surface transition-colors"
            >
              لديك حساب تاجر مفعل بالفعل؟{' '}
              <span className="text-primary font-bold hover:underline">تسجيل الدخول</span>
            </button>
          </div>
        </form>
          </>
        )}
      </main>
    </div>
  );
};
