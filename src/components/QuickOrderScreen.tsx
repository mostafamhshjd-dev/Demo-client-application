import {
  AlertCircle,
  BadgeCheck,
  Banknote,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Clock,
  CreditCard,
  Edit3,
  Link2,
  MapPin,
  MessageCircle,
  Package,
  PhoneCall,
  Plus,
  RefreshCw,
  Route,
  Send,
  Share2,
  Smartphone,
  Sparkles,
  Trash2,
  Truck,
  UserCheck,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  calculatePrice,
  fetchBatchStatus,
  fetchMeta,
  getStoredCurrencySymbol,
  getStoredTenantSlug,
  lookupRecipientByPhone,
  submitQuickOrderBatch,
} from '../services/api';
import {
  AreaOption,
  BatchSummaryInfo,
  DispatchBatchItem,
  GovernorateOption,
  NeighborhoodOption,
  PaymentMethod,
  PriceCalculation,
  QuickOrderDraft,
  RecipientLookupResult,
  TenantBranding,
} from '../types/logistics';
import { parseCoordinatesFromInput } from '../utils/esriGeocoder';
import {
  buildBatchSummaryWhatsAppUrl,
  buildCustomerWhatsAppUrl,
  formatCleanNumber,
  formatMerchantStatusLabel,
  getCustomerDoorAmount,
  getMerchantShippingDeduction,
  getPaymentShortLabel,
  isPrepaidPayment,
  mergeFullAddress,
} from '../utils/formatters';
import {
  findLocalRecipient,
  loadAllLocalRecipients,
  saveLocalRecipient,
  searchLocalRecipients,
} from '../utils/orderStorage';
import { announceMerchantAlert, VOICE_ALERT_MESSAGES } from '../utils/voiceAlerts';
import {
  cleanStandalonePhone,
  isPositiveId,
  normalizeDigits,
  parseWhatsAppOrderText,
} from '../utils/whatsappParser';
import { BulkOrderFinalItem, BulkSmartPasteModal } from './BulkSmartPasteModal';
import { VoiceInputButton } from './VoiceInputButton';

interface QuickOrderScreenProps {
  currencySymbol?: string;
  branding?: TenantBranding | null;
  onOpenFullForm: () => void;
  onOrdersSubmitted?: () => void;
  onShowToast: (msg: string) => void;
}

const QUICK_COD_PRESETS = [100, 150, 200, 300];
const POLL_INTERVAL_MS = 9000;

interface SubmittedOrderRef {
  trackingNumber: string;
  customerName: string;
  customerPhone: string;
  contentDescription: string;
  paymentMethod: PaymentMethod;
  codAmount: number;
  shippingFee?: number;
}

interface StoredActiveDispatch {
  batchIds: string[];
  batchesSummary: BatchSummaryInfo | null;
  batches: DispatchBatchItem[];
  trackingNumbers: string[];
  submittedOrders?: SubmittedOrderRef[];
  totalCod?: number;
  submittedAt: number;
}

function getQuickCartStorageKey(): string {
  const slug = getStoredTenantSlug().trim().toLowerCase() || 'default';
  return `webstack_quick_cart_${slug}`;
}

function loadQuickCart(): QuickOrderDraft[] {
  try {
    const raw = localStorage.getItem(getQuickCartStorageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QuickOrderDraft[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveQuickCart(items: QuickOrderDraft[]): void {
  try {
    if (items.length === 0) {
      localStorage.removeItem(getQuickCartStorageKey());
      return;
    }
    localStorage.setItem(getQuickCartStorageKey(), JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function getDispatchStorageKey(): string {
  const slug = getStoredTenantSlug().trim().toLowerCase() || 'default';
  return `webstack_quick_dispatch_${slug}`;
}

function loadStoredDispatch(): StoredActiveDispatch | null {
  try {
    const raw = localStorage.getItem(getDispatchStorageKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredActiveDispatch;
    if (!parsed || !Array.isArray(parsed.batchIds)) return null;
    // Expire stale local references older than 24h
    if (Date.now() - (parsed.submittedAt || 0) > 24 * 60 * 60 * 1000) {
      localStorage.removeItem(getDispatchStorageKey());
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function saveStoredDispatch(data: StoredActiveDispatch | null): void {
  try {
    if (!data) {
      localStorage.removeItem(getDispatchStorageKey());
      return;
    }
    localStorage.setItem(getDispatchStorageKey(), JSON.stringify(data));
  } catch {
    // ignore storage quota issues
  }
}

function formatArabicOrdersCount(count: number): string {
  if (count === 1) return 'طلب واحد';
  if (count === 2) return 'طلبين';
  if (count >= 3 && count <= 10) return `${count} طلبات`;
  return `${count} طلب`;
}

function formatArabicRoutesCount(count: number): string {
  if (count === 1) return 'خط سير ذكي واحد';
  if (count === 2) return '2 خط سير ذكي';
  if (count >= 3 && count <= 10) return `${count} خطوط سير ذكية`;
  return `${count} خط سير ذكي`;
}

function buildSummaryText(summary: BatchSummaryInfo | null, fallbackBatches: DispatchBatchItem[]): string {
  if (summary?.message) return summary.message;
  const batchesCount = summary?.batchesCount ?? fallbackBatches.length;
  const ordersCount =
    summary?.ordersCount ??
    fallbackBatches.reduce((acc, b) => acc + (b.ordersCount || 0), 0);
  const maxKm = summary?.maxDistanceKm;

  if (ordersCount > 0 && batchesCount > 0) {
    const base = `تم توزيع ${formatArabicOrdersCount(ordersCount)} على ${formatArabicRoutesCount(batchesCount)}`;
    return maxKm && maxKm > 0 ? `${base} — بحد أقصى ${maxKm} كم بين كل طلب والتاني` : base;
  }
  if (batchesCount > 0) {
    return `تم إنشاء ${formatArabicRoutesCount(batchesCount)} وجارٍ بدء التوزيع`;
  }
  return 'تم استلام الطلبات وجارٍ تحديد أقرب مندوب تلقائياً';
}

function matchByName<T extends { id: string; name: string }>(
  list: T[],
  targetName?: string
): T | undefined {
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
}

export const QuickOrderScreen: React.FC<QuickOrderScreenProps> = ({
  currencySymbol,
  branding,
  onOpenFullForm,
  onOrdersSubmitted,
  onShowToast,
}) => {
  const [governorates, setGovernorates] = useState<GovernorateOption[]>([]);
  const [areas, setAreas] = useState<AreaOption[]>([]);
  const [neighborhoods, setNeighborhoods] = useState<NeighborhoodOption[]>([]);
  const [neighborhoodsByArea, setNeighborhoodsByArea] = useState<Record<string, NeighborhoodOption[]>>({});
  const [metaCurrency, setMetaCurrency] = useState<string | undefined>(undefined);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  // Current Draft Order Fields
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [governorateId, setGovernorateId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [neighborhoodId, setNeighborhoodId] = useState('');
  const [address, setAddress] = useState('');
  const [addressDetail, setAddressDetail] = useState('');
  const [mapsUrl, setMapsUrl] = useState('');
  const [showMapsInput, setShowMapsInput] = useState(false);
  const [parsedCoords, setParsedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [contentDescription, setContentDescription] = useState('');
  const [quantityInput, setQuantityInput] = useState('1');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [codAmountInput, setCodAmountInput] = useState('');
  const [notes, setNotes] = useState('');
  const [priceCalc, setPriceCalc] = useState<PriceCalculation | null>(null);
  const [priceLoading, setPriceLoading] = useState(false);

  // Auto Lookup & Multi-Match Customer Picker State
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupMatchedInfo, setLookupMatchedInfo] = useState<string | null>(null);
  const [recipientMatches, setRecipientMatches] = useState<RecipientLookupResult[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const lastLookedUpPhoneRef = useRef<string>('');
  const lookupSkipRef = useRef(false);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  // Smart WhatsApp Paste State
  const [pasteBoxOpen, setPasteBoxOpen] = useState(false);
  const [pasteRawText, setPasteRawText] = useState('');
  const [pasteSummary, setPasteSummary] = useState<string | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  // Persistent Batch Queue State
  const [queuedOrders, setQueuedOrders] = useState<QuickOrderDraft[]>(() => loadQuickCart());
  const [formError, setFormError] = useState<string | null>(null);
  const [batchResultBanner, setBatchResultBanner] = useState<{
    succeededCount: number;
    failedCount: number;
    failedItems: Array<{ label: string; reason: string }>;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [readyForPickup, setReadyForPickup] = useState(true);

  useEffect(() => {
    saveQuickCart(queuedOrders);
  }, [queuedOrders]);

  // Live Dispatch Tracking State
  const [activeDispatch, setActiveDispatch] = useState<StoredActiveDispatch | null>(() =>
    loadStoredDispatch()
  );
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string | null>(null);

  const activeCurrency = metaCurrency || currencySymbol || getStoredCurrencySymbol();

  const loadMeta = useCallback(async () => {
    setMetaLoading(true);
    setMetaError(null);
    try {
      const meta = await fetchMeta();
      setGovernorates(meta.governorates);
      setAreas(meta.areas);
      setNeighborhoods(meta.neighborhoods || []);
      setNeighborhoodsByArea(meta.neighborhoodsByArea || {});
      if (meta.currencySymbol) setMetaCurrency(meta.currencySymbol);
      if (meta.governorates.length === 1) {
        const soleGovId = meta.governorates[0].id;
        setGovernorateId(soleGovId);
        const govAreas = meta.areas.filter((a) => !a.governorateId || a.governorateId === soleGovId);
        if (govAreas.length === 1) {
          setAreaId(govAreas[0].id);
        } else if (govAreas.length > 0) {
          setAreaId((prevArea) =>
            govAreas.some((a) => a.id === prevArea) ? prevArea : govAreas[0].id
          );
        }
      } else if (meta.governorates.length > 0) {
        setGovernorateId((prev) => {
          const resolvedGov = meta.governorates.some((g) => g.id === prev)
            ? prev
            : meta.governorates[0].id;
          const govAreas = meta.areas.filter((a) => !a.governorateId || a.governorateId === resolvedGov);
          if (govAreas.length === 1) {
            setAreaId(govAreas[0].id);
          } else if (govAreas.length > 0) {
            setAreaId((prevArea) =>
              govAreas.some((a) => a.id === prevArea) ? prevArea : govAreas[0].id
            );
          }
          return resolvedGov;
        });
      }
    } catch (err) {
      setMetaError(err instanceof ApiError ? err.message : 'تعذر تحميل المحافظات والمناطق');
    } finally {
      setMetaLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  // Keep single governorate / single area auto-selected after edits or resets
  useEffect(() => {
    if (governorates.length === 1 && governorateId !== governorates[0].id) {
      setGovernorateId(governorates[0].id);
    }
  }, [governorates, governorateId]);

  useEffect(() => {
    if (!governorateId) return;
    const govAreas = areas.filter((a) => !a.governorateId || a.governorateId === governorateId);
    if (govAreas.length === 1 && areaId !== govAreas[0].id) {
      setAreaId(govAreas[0].id);
    }
  }, [areas, governorateId, areaId]);

  const hasNeighborhoodFeature =
    neighborhoods.length > 0 || Object.keys(neighborhoodsByArea).length > 0;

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

  useEffect(() => {
    if (!neighborhoodId) return;
    if (!isPositiveId(areaId) || areaNeighborhoods.length === 0) {
      setNeighborhoodId('');
      return;
    }
    if (!areaNeighborhoods.some((n) => n.id === neighborhoodId)) {
      setNeighborhoodId('');
    }
  }, [areaId, areaNeighborhoods, neighborhoodId]);

  useEffect(() => {
    if (!governorateId) return;
    const numericVal =
      paymentMethod === 'cod'
        ? Math.max(0, parseFloat(normalizeDigits(codAmountInput || '0')) || 0)
        : 0;

    const timer = window.setTimeout(async () => {
      setPriceLoading(true);
      try {
        const res = await calculatePrice({
          governorate_id: governorateId,
          area_id: areaId || undefined,
          neighborhood_id: hasNeighborhoodFeature
            ? isPositiveId(neighborhoodId)
              ? neighborhoodId
              : null
            : undefined,
          weight: 1,
          shipment_value: numericVal,
          intake_type: 'pickup',
        });
        setPriceCalc(res);
      } catch {
        // Keep previous calculation if transient error occurs
      } finally {
        setPriceLoading(false);
      }
    }, 250);

    return () => window.clearTimeout(timer);
  }, [governorateId, areaId, neighborhoodId, hasNeighborhoodFeature, codAmountInput, paymentMethod]);

  const filteredAreas = useMemo(() => {
    if (!governorateId) return areas;
    const hasLinks = areas.some((a) => a.governorateId && a.governorateId !== '');
    if (!hasLinks) return areas;
    return areas.filter((a) => a.governorateId === governorateId);
  }, [areas, governorateId]);

  const govNameMap = useMemo(
    () => new Map(governorates.map((g) => [g.id, g.name])),
    [governorates]
  );
  const areaNameMap = useMemo(() => new Map(areas.map((a) => [a.id, a.name])), [areas]);
  const neighborhoodNameMap = useMemo(() => {
    const map = new Map<string, string>();
    neighborhoods.forEach((n) => map.set(n.id, n.name));
    Object.values(neighborhoodsByArea).forEach((list) => {
      list.forEach((n) => map.set(n.id, n.name));
    });
    return map;
  }, [neighborhoods, neighborhoodsByArea]);

  const applyRecipientCandidate = useCallback(
    (rec: RecipientLookupResult, showBadge = true) => {
      const normalizedPhone = cleanStandalonePhone(rec.phone || '');
      if (normalizedPhone) {
        lookupSkipRef.current = true;
        lastLookedUpPhoneRef.current = normalizedPhone;
        setCustomerPhone(normalizedPhone);
      }
      if (rec.name) setCustomerName(rec.name);
      const street = rec.streetAddress || rec.address;
      if (street) setAddress(street);
      if (rec.addressDetail) setAddressDetail(rec.addressDetail);
      if (rec.mapsUrl) {
        setMapsUrl(rec.mapsUrl);
        setShowMapsInput(true);
      }
      if (typeof rec.lat === 'number' && typeof rec.lng === 'number' && rec.lat !== 0 && rec.lng !== 0) {
        setParsedCoords({ lat: rec.lat, lng: rec.lng });
      }
      if (rec.contentDescription) {
        setContentDescription((prev) => (prev.trim() ? prev : rec.contentDescription!));
      }
      if (rec.notes) {
        setNotes((prev) => (prev.trim() ? prev : rec.notes!));
      }

      let resolvedGovId = isPositiveId(rec.governorateId) ? rec.governorateId : undefined;
      if (!resolvedGovId && rec.governorateName) {
        resolvedGovId = matchByName(governorates, rec.governorateName)?.id;
      }
      if (resolvedGovId && governorates.some((g) => g.id === resolvedGovId)) {
        setGovernorateId(resolvedGovId);
      }

      let resolvedAreaId = isPositiveId(rec.areaId) ? rec.areaId : undefined;
      if (!resolvedAreaId && rec.areaName) {
        const areaPool = resolvedGovId
          ? areas.filter((a) => !a.governorateId || a.governorateId === resolvedGovId)
          : areas;
        resolvedAreaId = matchByName(areaPool, rec.areaName)?.id;
      }
      if (resolvedAreaId && areas.some((a) => a.id === resolvedAreaId)) {
        const parentGov = areas.find((a) => a.id === resolvedAreaId)?.governorateId;
        if (parentGov && governorates.some((g) => g.id === parentGov)) {
          setGovernorateId(parentGov);
        }
        setAreaId(resolvedAreaId);
        if (resolvedAreaId !== areaId) {
          setNeighborhoodId('');
        }
      }

      setPickerOpen(false);
      setRecipientMatches([]);
      if (showBadge) {
        setLookupMatchedInfo('عميل متكرر — تم تحميل بياناته');
        onShowToast('عميل متكرر — تم تحميل بياناته');
      }
    },
    [governorates, areas, areaId, onShowToast]
  );

  const localToCandidate = (rec: ReturnType<typeof searchLocalRecipients>[number]): RecipientLookupResult => ({
    found: true,
    name: rec.name,
    phone: rec.phone,
    governorateId: rec.governorateId,
    areaId: rec.areaId,
    streetAddress: rec.streetAddress,
    address: rec.streetAddress,
    addressDetail: rec.addressDetail,
    mapsUrl: rec.mapsUrl,
    lat: rec.lat,
    lng: rec.lng,
    ordersCount: rec.ordersCount,
  });

  const handleOpenCustomerPicker = () => {
    if (pickerOpen) {
      setPickerOpen(false);
      return;
    }
    const localList = loadAllLocalRecipients().map(localToCandidate);
    setRecipientMatches(localList);
    setPickerOpen(true);
  };

  const mergeUniqueCandidates = (
    primary: RecipientLookupResult[],
    secondary: RecipientLookupResult[]
  ): RecipientLookupResult[] => {
    const map = new Map<string, RecipientLookupResult>();
    [...primary, ...secondary].forEach((cand) => {
      const key = cleanStandalonePhone(cand.phone || '').replace(/\D/g, '') || `${cand.name}-${cand.address}`;
      if (!key) return;
      if (!map.has(key)) {
        map.set(key, cand);
      }
    });
    return Array.from(map.values());
  };

  // Automatic Recipient Lookup on Phone Input (partial multi-match picker OR exact 11-digit auto-fill)
  useEffect(() => {
    if (lookupSkipRef.current) {
      lookupSkipRef.current = false;
      return;
    }

    const cleaned = cleanStandalonePhone(customerPhone).replace(/[^\d+]/g, '').trim();
    const digitsOnly = cleaned.replace(/\D/g, '');

    if (digitsOnly.length < 3) {
      setLookupMatchedInfo(null);
      setRecipientMatches([]);
      setPickerOpen(false);
      if (digitsOnly.length === 0) lastLookedUpPhoneRef.current = '';
      return;
    }

    // Show local multi-match suggestions while typing partial phone (3-10 digits)
    if (digitsOnly.length < 10) {
      const localMatches = searchLocalRecipients(digitsOnly, 10).map(localToCandidate);
      if (localMatches.length >= 1) {
        setRecipientMatches(localMatches);
        setPickerOpen(true);
      } else {
        setRecipientMatches([]);
        setPickerOpen(false);
      }
      setLookupMatchedInfo(null);
      return;
    }

    if (digitsOnly === lastLookedUpPhoneRef.current) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLookupLoading(true);
      let serverMatches: RecipientLookupResult[] = [];
      try {
        const res = await lookupRecipientByPhone(digitsOnly, controller.signal);
        if (controller.signal.aborted) return;
        lastLookedUpPhoneRef.current = digitsOnly;
        if (res && res.found) {
          serverMatches = res.matches && res.matches.length > 0 ? res.matches : [res];
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        lastLookedUpPhoneRef.current = digitsOnly;
      } finally {
        if (!controller.signal.aborted) {
          const exactLocal = findLocalRecipient(digitsOnly);
          const partialLocal = searchLocalRecipients(digitsOnly, 10).map(localToCandidate);
          const merged = mergeUniqueCandidates(
            serverMatches,
            exactLocal ? [localToCandidate(exactLocal), ...partialLocal] : partialLocal
          );

          if (merged.length > 1) {
            // Multiple matches: NEVER auto-fill randomly — let merchant choose cleanly
            setRecipientMatches(merged);
            setPickerOpen(true);
            setLookupMatchedInfo(null);
          } else if (merged.length === 1 && digitsOnly.length >= 10) {
            applyRecipientCandidate(merged[0], true);
          } else {
            setLookupMatchedInfo(null);
            setRecipientMatches([]);
            setPickerOpen(false);
          }
          setLookupLoading(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [customerPhone, applyRecipientCandidate]);

  // Partial customer name search -> show multi-match picker without auto-filling randomly
  useEffect(() => {
    const q = customerName.trim();
    if (q.length < 2 || lookupSkipRef.current) return;
    if (customerPhone.replace(/\D/g, '').length >= 10) return;
    const matches = searchLocalRecipients(q, 8).map(localToCandidate);
    if (matches.length > 1 || (matches.length === 1 && q.length >= 3)) {
      setRecipientMatches(matches);
      setPickerOpen(true);
    }
  }, [customerName, customerPhone]);

  // Smart WhatsApp Paste Application (pure JS/Regex, ZERO external API)
  const applyParsedWhatsAppText = (rawText: string) => {
    const clean = rawText.trim();
    if (!clean) {
      onShowToast('الصق رسالة العميل أولاً لاستخراج البيانات');
      return;
    }

    const parsed = parseWhatsAppOrderText(
      clean,
      governorates,
      areas,
      neighborhoods,
      neighborhoodsByArea
    );
    if (parsed.extractedFields.length === 0) {
      setPasteSummary('لم يتم التعرف على حقول واضحة — يمكنك تعديل البيانات يدوياً');
      return;
    }

    if (parsed.phone) {
      lookupSkipRef.current = true;
      lastLookedUpPhoneRef.current = parsed.phone;
      setCustomerPhone(parsed.phone);
      setLookupMatchedInfo(null);
      setPickerOpen(false);
    }
    if (parsed.name) setCustomerName(parsed.name);
    if (isPositiveId(parsed.governorateId)) {
      setGovernorateId(parsed.governorateId!);
      if (isPositiveId(parsed.areaId)) {
        setAreaId(parsed.areaId!);
      } else {
        const firstArea = areas.find((a) => a.governorateId === parsed.governorateId);
        if (firstArea) setAreaId(firstArea.id);
      }
    } else if (isPositiveId(parsed.areaId)) {
      setAreaId(parsed.areaId!);
    }
    if (isPositiveId(parsed.neighborhoodId)) {
      setNeighborhoodId(parsed.neighborhoodId!);
    } else {
      setNeighborhoodId('');
    }
    if (parsed.address) setAddress(parsed.address);
    if (parsed.contentDescription) setContentDescription(parsed.contentDescription);
    if (parsed.quantity && parsed.quantity >= 1) setQuantityInput(String(parsed.quantity));
    if (parsed.paymentMethod === 'prepaid') {
      setPaymentMethod('prepaid_full');
      setCodAmountInput('0');
    } else if (parsed.codAmount !== undefined) {
      setPaymentMethod('cod');
      setCodAmountInput(String(parsed.codAmount));
    }
    if (parsed.notes) setNotes(parsed.notes);
    if (parsed.mapsUrl) {
      setMapsUrl(parsed.mapsUrl);
      setShowMapsInput(true);
    }
    if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
      setParsedCoords({ lat: parsed.lat, lng: parsed.lng });
    }

    const regionWarn =
      governorates.length > 1 && !parsed.regionMatchedFromText
        ? ' — اختر المحافظة/المنطقة من باقتك'
        : '';
    setPasteSummary(`تم استخراج: ${parsed.extractedFields.join(' · ')}${regionWarn}`);
    setPasteRawText('');
    setPasteBoxOpen(false);
    setFormError(null);
    onShowToast(`تم استخراج البيانات: ${parsed.extractedFields.join('، ')}${regionWarn}`);
  };

  const handleSmartPasteClick = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const text = await navigator.clipboard.readText();
        if (text && text.trim().length > 3) {
          applyParsedWhatsAppText(text);
          return;
        }
      }
    } catch {
      // Clipboard API blocked inside iframe or permission denied — open manual paste box seamlessly
    }
    setPasteBoxOpen((prev) => !prev);
  };

  const handleMapsUrlChange = (value: string) => {
    setMapsUrl(value);
    const coords = parseCoordinatesFromInput(value);
    setParsedCoords(coords);
  };

  const resetDraftForm = (keepRegion = true) => {
    setCustomerPhone('');
    setCustomerName('');
    setAddress('');
    setAddressDetail('');
    setMapsUrl('');
    setShowMapsInput(false);
    setParsedCoords(null);
    setContentDescription('');
    setQuantityInput('1');
    setPaymentMethod('cod');
    setCodAmountInput('');
    setNotes('');
    setLookupMatchedInfo(null);
    setRecipientMatches([]);
    setPickerOpen(false);
    setPasteSummary(null);
    setFormError(null);
    setReadyForPickup(true);
    lastLookedUpPhoneRef.current = '';
    if (!keepRegion && governorates.length > 0) {
      const firstGov = governorates[0].id;
      setGovernorateId(firstGov);
      const firstArea = areas.find((a) => a.governorateId === firstGov);
      setAreaId(firstArea ? firstArea.id : '');
      setNeighborhoodId('');
    } else if (!keepRegion) {
      setNeighborhoodId('');
    }
    window.setTimeout(() => phoneInputRef.current?.focus(), 60);
  };

  const hasAnyDraftInput =
    customerPhone.trim().length > 0 ||
    customerName.trim().length > 0 ||
    address.trim().length > 0 ||
    addressDetail.trim().length > 0 ||
    contentDescription.trim().length > 0;

  const buildValidatedDraft = (forceDraft?: boolean): QuickOrderDraft | null => {
    const cleanPhone = cleanStandalonePhone(customerPhone).replace(/\D/g, '');
    const cleanName = customerName.trim();
    const cleanAddress = mergeFullAddress(address, addressDetail);
    const qty = Math.max(1, parseInt(quantityInput || '1', 10) || 1);

    if (cleanPhone.length < 10) {
      setFormError('أدخل رقم موبايل العميل بشكل صحيح (10-11 رقم)');
      phoneInputRef.current?.focus();
      return null;
    }
    if (!cleanName) {
      setFormError('أدخل اسم العميل / المستلم');
      return null;
    }
    if (governorates.length > 0 && !isPositiveId(governorateId)) {
      setFormError('اختر المحافظة/المنطقة من باقتك');
      return null;
    }
    if (cleanAddress.length < 3) {
      setFormError('اكتب العنوان التفصيلي (السيرفر سيحدد اللوكيشن أوتوماتيك)');
      return null;
    }

    const numericCod = isPrepaidPayment(paymentMethod)
      ? 0
      : Math.max(0, parseFloat(normalizeDigits(codAmountInput || '0')) || 0);

    setFormError(null);
    return {
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      customerPhone: cleanPhone,
      customerName: cleanName,
      governorateId,
      areaId: isPositiveId(areaId) ? areaId : '',
      neighborhoodId: hasNeighborhoodFeature
        ? isPositiveId(neighborhoodId)
          ? neighborhoodId
          : ''
        : undefined,
      address: cleanAddress,
      mapsUrl: mapsUrl.trim() || undefined,
      lat: parsedCoords?.lat,
      lng: parsedCoords?.lng,
      contentDescription: contentDescription.trim(),
      quantity: qty,
      paymentMethod,
      codAmount: numericCod,
      shippingFee: computedShippingFee,
      notes: notes.trim(),
      isDraft: forceDraft !== undefined ? forceDraft : !readyForPickup,
    };
  };

  const handleAddAnotherOrder = (forceDraft?: boolean) => {
    const draft = buildValidatedDraft(forceDraft);
    if (!draft) return;
    saveLocalRecipient({
      phone: draft.customerPhone,
      name: draft.customerName,
      governorateId: draft.governorateId,
      areaId: draft.areaId,
      streetAddress: address.trim(),
      addressDetail: addressDetail.trim(),
      mapsUrl: draft.mapsUrl,
      lat: draft.lat,
      lng: draft.lng,
    });
    setQueuedOrders((prev) => [...prev, draft]);
    resetDraftForm(true);
    onShowToast(
      draft.isDraft
        ? 'تم تجهيز الطلب كمسودة — لن يُرسل للمناديب حتى تحدده جاهزاً'
        : `تمت إضافة الطلب الجاهز للدفعة (${queuedOrders.filter((o) => !o.isDraft).length + 1} جاهز)`
    );
  };

  const handleToggleQueuedDraft = (localId: string) => {
    setQueuedOrders((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, isDraft: !item.isDraft } : item
      )
    );
  };

  const handleEditQueuedOrder = (order: QuickOrderDraft) => {
    lookupSkipRef.current = true;
    lastLookedUpPhoneRef.current = order.customerPhone;
    setCustomerPhone(order.customerPhone);
    setCustomerName(order.customerName);
    setGovernorateId(order.governorateId);
    setAreaId(order.areaId);
    setNeighborhoodId(order.neighborhoodId || '');
    setAddress(order.address);
    setMapsUrl(order.mapsUrl || '');
    setShowMapsInput(Boolean(order.mapsUrl));
    setParsedCoords(
      typeof order.lat === 'number' && typeof order.lng === 'number'
        ? { lat: order.lat, lng: order.lng }
        : null
    );
    setContentDescription(order.contentDescription);
    setQuantityInput(String(Math.max(1, order.quantity || 1)));
    setPaymentMethod(order.paymentMethod);
    setCodAmountInput(
      isPrepaidPayment(order.paymentMethod) ? '0' : String(order.codAmount || '')
    );
    setNotes(order.notes);
    setReadyForPickup(!order.isDraft);
    setQueuedOrders((prev) => prev.filter((item) => item.localId !== order.localId));
    setFormError(order.lastError || null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRemoveQueuedOrder = (localId: string) => {
    setQueuedOrders((prev) => prev.filter((item) => item.localId !== localId));
  };

  const isPrepaidSelected = isPrepaidPayment(paymentMethod);
  const currentNumericCod =
    paymentMethod === 'cod'
      ? Math.max(0, parseFloat(normalizeDigits(codAmountInput || '0')) || 0)
      : 0;
  const computedShippingFee = priceCalc ? priceCalc.shippingFee : 0;
  const customerDoorAmount = getCustomerDoorAmount({
    paymentMethod,
    codAmount: currentNumericCod,
    shippingFee: computedShippingFee,
    totalCodFromServer: priceCalc?.totalCod,
  });
  const merchantShippingDeduction = getMerchantShippingDeduction({
    paymentMethod,
    shippingFee: computedShippingFee,
  });

  const readyQueuedOrders = useMemo(
    () => queuedOrders.filter((order) => !order.isDraft),
    [queuedOrders]
  );

  const draftQueuedCount = queuedOrders.length - readyQueuedOrders.length;

  const totalQueuedCod = useMemo(
    () =>
      queuedOrders.reduce(
        (sum, order) =>
          sum +
          getCustomerDoorAmount({
            paymentMethod: order.paymentMethod,
            codAmount: order.codAmount,
            shippingFee: order.shippingFee ?? 0,
          }),
        0
      ),
    [queuedOrders]
  );

  // Refresh Batch Dispatch Status from server
  const refreshBatchStatus = useCallback(
    async (batchIdsOverride?: string[], signal?: AbortSignal) => {
      const ids = batchIdsOverride ?? activeDispatch?.batchIds ?? [];
      setStatusLoading(true);
      setStatusError(null);
      try {
        const statusRes = await fetchBatchStatus(ids, signal);
        if (signal?.aborted) return;

        setActiveDispatch((prev) => {
          const prevStatusMap = new Map<string, string>();
          (prev?.batches || []).forEach((b) => prevStatusMap.set(b.id, b.status));
          for (const nextBatch of statusRes.batches) {
            const prevStatus = prevStatusMap.get(nextBatch.id);
            const isNowAccepted =
              nextBatch.status === 'assigned' ||
              nextBatch.statusRaw?.toLowerCase() === 'accepted' ||
              nextBatch.statusRaw?.toLowerCase() === 'on_the_way' ||
              nextBatch.statusRaw?.toLowerCase() === 'picked_up';
            if (prevStatus === 'offering' && isNowAccepted) {
              announceMerchantAlert({
                kind: 'accepted',
                message: VOICE_ALERT_MESSAGES.accepted,
                dedupeKey: `batch-accepted-${nextBatch.id}`,
              });
              break;
            }
          }

          const nextBatchIds =
            statusRes.batches.length > 0
              ? Array.from(new Set([...ids, ...statusRes.batches.map((b) => b.id)]))
              : ids;
          const next: StoredActiveDispatch = {
            batchIds: nextBatchIds,
            batchesSummary: statusRes.batchesSummary ?? prev?.batchesSummary ?? null,
            batches: statusRes.batches.length > 0 ? statusRes.batches : prev?.batches || [],
            trackingNumbers: prev?.trackingNumbers || [],
            submittedOrders: prev?.submittedOrders,
            totalCod: prev?.totalCod,
            submittedAt: prev?.submittedAt || Date.now(),
          };
          saveStoredDispatch(next);
          return next;
        });

        setLastUpdatedLabel(
          new Date().toLocaleTimeString('ar-EG', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setStatusError(
            err instanceof ApiError ? err.message : 'تعذر تحديث حالة التوزيع حالياً'
          );
        }
      } finally {
        if (!signal?.aborted) {
          setStatusLoading(false);
        }
      }
    },
    [activeDispatch?.batchIds]
  );

  const hasOfferingBatch = Boolean(
    activeDispatch?.batches?.some((b) => b.status === 'offering')
  );

  // Initial sync once when mounting with a stored active dispatch
  const initialSyncDoneRef = useRef(false);
  useEffect(() => {
    if (initialSyncDoneRef.current) return;
    if (activeDispatch && activeDispatch.batchIds.length > 0) {
      initialSyncDoneRef.current = true;
      void refreshBatchStatus(activeDispatch.batchIds);
    }
  }, [activeDispatch, refreshBatchStatus]);

  // Poll every 9 seconds STRICTLY while at least one batch has status === 'offering'
  useEffect(() => {
    if (!hasOfferingBatch || !activeDispatch) return;

    const controller = new AbortController();
    const timer = window.setInterval(() => {
      void refreshBatchStatus(activeDispatch.batchIds, controller.signal);
    }, POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [hasOfferingBatch, activeDispatch?.batchIds.join(','), refreshBatchStatus]);

  const resolveOrderReceiverName = (order: unknown): string => {
    if (!order || typeof order !== 'object') return '';
    const rec = order as Record<string, unknown>;
    const raw =
      rec.receiver_name ??
      rec.recipient_name ??
      rec.customer_name ??
      rec.customerName ??
      rec.name ??
      '';
    return String(raw).trim();
  };

  const validateOrderBeforeSend = (order: QuickOrderDraft): string | null => {
    const cleanName = resolveOrderReceiverName(order);
    if (!cleanName) return 'يرجى إدخال اسم المستلم (receiver_name).';
    const cleanPhone = cleanStandalonePhone(order.customerPhone).replace(/\D/g, '');
    if (cleanPhone.length < 10) return 'رقم الموبايل غير صالح';
    if (governorates.length > 0 && !isPositiveId(order.governorateId)) {
      return 'اختر المحافظة/المنطقة من باقتك';
    }
    if (!order.address || order.address.trim().length < 3) {
      return 'العنوان التفصيلي مطلوب';
    }
    return null;
  };

  const sendOrdersBatch = async (ordersToSend: QuickOrderDraft[], clearQueue = true) => {
    if (ordersToSend.length === 0 || submitting) return;

    // 1. Pre-send strict client validation (prevents 422 from incomplete orders)
    const validOrders: QuickOrderDraft[] = [];
    const invalidEntries: Array<{ order: QuickOrderDraft; reason: string }> = [];
    ordersToSend.forEach((order) => {
      const err = validateOrderBeforeSend(order);
      if (err) {
        invalidEntries.push({ order: { ...order, lastError: err }, reason: err });
      } else {
        const cleanName = resolveOrderReceiverName(order);
        validOrders.push({
          ...order,
          customerName: cleanName,
          customerPhone: cleanStandalonePhone(order.customerPhone).replace(/\D/g, ''),
          lastError: undefined,
        });
      }
    });

    if (invalidEntries.length > 0 && validOrders.length === 0) {
      const firstErr = invalidEntries[0].reason;
      setFormError(`لا يمكن إرسال طلب غير مكتمل: ${firstErr}`);
      setBatchResultBanner({
        succeededCount: 0,
        failedCount: invalidEntries.length,
        failedItems: invalidEntries.map((x) => ({
          label: x.order.customerName || x.order.customerPhone || 'طلب غير مكتمل',
          reason: x.reason,
        })),
      });
      setQueuedOrders((prev) =>
        prev.map((item) => {
          const inv = invalidEntries.find((x) => x.order.localId === item.localId);
          return inv ? inv.order : item;
        })
      );
      onShowToast(`يوجد ${invalidEntries.length} طلب غير مكتمل — أكمل البيانات أولاً`);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    setStatusError(null);
    setBatchResultBanner(null);

    try {
      const res = await submitQuickOrderBatch(validOrders);

      // Identify any partial failures returned by server
      const failedList = res.failedOrders || [];
      const failedPhones = new Set(
        failedList.map((f) => cleanStandalonePhone(f.phone || '').replace(/\D/g, '')).filter(Boolean)
      );
      const failedIndices = new Set(
        failedList.map((f) => f.index).filter((n): n is number => typeof n === 'number')
      );

      const failedEntries: Array<{ order: QuickOrderDraft; reason: string }> = [...invalidEntries];
      const succeededOrders: QuickOrderDraft[] = [];

      validOrders.forEach((order, idx) => {
        const phoneKey = cleanStandalonePhone(order.customerPhone).replace(/\D/g, '');
        const serverFail = failedList.find(
          (f) =>
            (typeof f.index === 'number' && f.index === idx) ||
            (f.phone && cleanStandalonePhone(f.phone).replace(/\D/g, '') === phoneKey)
        );
        if (serverFail || failedIndices.has(idx) || failedPhones.has(phoneKey)) {
          failedEntries.push({
            order: { ...order, lastError: serverFail?.error || 'فشل تسجيل هذا الطلب' },
            reason: serverFail?.error || 'فشل تسجيل هذا الطلب',
          });
        } else {
          succeededOrders.push(order);
        }
      });

      const submittedOrders: SubmittedOrderRef[] = succeededOrders.map((order, idx) => ({
        trackingNumber: res.trackingNumbers[idx] || '',
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        contentDescription: order.contentDescription,
        paymentMethod: order.paymentMethod,
        codAmount: getCustomerDoorAmount({
          paymentMethod: order.paymentMethod,
          codAmount: order.codAmount,
          shippingFee: order.shippingFee ?? 0,
        }),
        shippingFee: order.shippingFee,
      }));
      const totalCod = submittedOrders.reduce((s, r) => s + r.codAmount, 0);

      succeededOrders.forEach((order) => {
        saveLocalRecipient({
          phone: order.customerPhone,
          name: order.customerName,
          governorateId: order.governorateId,
          areaId: order.areaId,
          streetAddress: order.address,
          mapsUrl: order.mapsUrl,
          lat: order.lat,
          lng: order.lng,
        });
      });

      const nextDispatch: StoredActiveDispatch = {
        batchIds: res.batchIds,
        batchesSummary:
          res.batchesSummary || {
            ordersCount: res.ordersCount,
            batchesCount: res.batches.length || 1,
          },
        batches:
          res.batches.length > 0
            ? res.batches
            : [
                {
                  id: res.batchIds[0] || `batch-${Date.now()}`,
                  status: 'offering',
                  ordersCount: res.ordersCount,
                  trackingNumbers: res.trackingNumbers,
                },
              ],
        trackingNumbers: res.trackingNumbers,
        submittedOrders,
        totalCod,
        submittedAt: Date.now(),
      };

      setActiveDispatch(nextDispatch);
      saveStoredDispatch(nextDispatch);

      const failedMap = new Map(failedEntries.map((x) => [x.order.localId, x.order]));
      const succeededIds = new Set(succeededOrders.map((o) => o.localId));

      if (clearQueue) {
        setQueuedOrders((prev) => {
          const updated = prev
            .filter((o) => !succeededIds.has(o.localId))
            .map((o) => failedMap.get(o.localId) || o);
          // Also keep failed orders that came from the current draft form
          failedEntries.forEach((fe) => {
            if (!updated.some((u) => u.localId === fe.order.localId)) {
              updated.push(fe.order);
            }
          });
          return updated;
        });
        resetDraftForm(true);
      } else if (failedEntries.length > 0) {
        setQueuedOrders((prev) => {
          const next = [...prev];
          failedEntries.forEach((fe) => {
            const idx = next.findIndex((u) => u.localId === fe.order.localId);
            if (idx >= 0) next[idx] = fe.order;
            else next.push(fe.order);
          });
          return next;
        });
      }

      if (failedEntries.length > 0) {
        setBatchResultBanner({
          succeededCount: succeededOrders.length,
          failedCount: failedEntries.length,
          failedItems: failedEntries.map((x) => ({
            label: x.order.customerName || x.order.customerPhone || 'طلب',
            reason: x.reason,
          })),
        });
        onShowToast(`نجح ${succeededOrders.length} / فشل ${failedEntries.length} (الفاشلة محفوظة للتعديل)`);
      } else {
        setBatchResultBanner({
          succeededCount: succeededOrders.length,
          failedCount: 0,
          failedItems: [],
        });
        onShowToast(res.message);
      }

      onOrdersSubmitted?.();

      if (res.batchIds.length > 0) {
        void refreshBatchStatus(res.batchIds);
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'تعذر إرسال الطلبات حالياً';
      setFormError(msg);
      const allFailed = [
        ...validOrders.map((o) => ({ order: { ...o, lastError: msg }, reason: msg })),
        ...invalidEntries,
      ];
      setBatchResultBanner({
        succeededCount: 0,
        failedCount: allFailed.length,
        failedItems: allFailed.map((x) => ({
          label: x.order.customerName || x.order.customerPhone || 'طلب',
          reason: x.reason,
        })),
      });
      if (!clearQueue) {
        setQueuedOrders((prev) => {
          const next = [...prev];
          allFailed.forEach((fe) => {
            const idx = next.findIndex((u) => u.localId === fe.order.localId);
            if (idx >= 0) next[idx] = fe.order;
            else next.push(fe.order);
          });
          return next;
        });
      } else {
        setQueuedOrders((prev) =>
          prev.map((item) => {
            const f = allFailed.find((x) => x.order.localId === item.localId);
            return f ? f.order : item;
          })
        );
      }
      onShowToast(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const toQuickDraftsFromBulk = (bulkItems: BulkOrderFinalItem[]): QuickOrderDraft[] =>
    bulkItems.map((it) => ({
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      customerPhone: cleanStandalonePhone(it.customerPhone).replace(/\D/g, ''),
      customerName: (it.customerName || '').trim() || 'عميل',
      governorateId: it.governorateId || governorateId || governorates[0]?.id || '',
      areaId: it.areaId,
      neighborhoodId: hasNeighborhoodFeature
        ? isPositiveId(it.neighborhoodId)
          ? it.neighborhoodId
          : ''
        : undefined,
      address: it.address,
      mapsUrl: it.mapsUrl,
      lat: it.lat,
      lng: it.lng,
      contentDescription: it.contentDescription,
      quantity: Math.max(1, it.quantity || 1),
      paymentMethod: it.paymentMethod,
      codAmount: it.codAmount,
      notes: it.notes,
      isDraft: !readyForPickup,
    }));

  const handleSubmitBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (!readyForPickup) {
      if (hasAnyDraftInput || queuedOrders.length === 0) {
        handleAddAnotherOrder(true);
        return;
      }
      if (readyQueuedOrders.length === 0) {
        onShowToast('لا توجد طلبات جاهزة للاستلام — فعّل خيار «جاهز للاستلام فوراً» أولاً');
        return;
      }
      await sendOrdersBatch(readyQueuedOrders, true);
      return;
    }

    let ordersToSend = [...readyQueuedOrders];
    if (hasAnyDraftInput || ordersToSend.length === 0) {
      const draft = buildValidatedDraft(false);
      if (!draft) return;
      ordersToSend = [...ordersToSend, draft];
    }

    await sendOrdersBatch(ordersToSend, true);
  };

  const handleDismissDispatch = () => {
    setActiveDispatch(null);
    saveStoredDispatch(null);
    setLastUpdatedLabel(null);
    setStatusError(null);
  };

  const totalPendingOrdersCount =
    readyQueuedOrders.length +
    (readyForPickup && (hasAnyDraftInput || readyQueuedOrders.length === 0) ? 1 : 0);

  return (
    <div className="flex flex-col w-full space-y-4 text-right max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-secondary/15 text-secondary flex items-center justify-center shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg lg:text-xl font-bold text-on-surface truncate">
              طلب سريع — أسهل من الورقة والقلم
            </h1>
            <p className="text-xs text-on-surface-variant">
              بدون إجبار على اللوكيشن — السيرفر يحدد الإحداثيات ويوزع أقرب مندوب فوراً
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenFullForm}
          className="px-3 py-2 rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
        >
          <MapPin className="w-3.5 h-3.5 text-primary" />
          <span>النموذج الكامل بالخريطة</span>
        </button>
      </div>

      {/* Live Batch Dispatch Summary & Real-time Polling Panel */}
      {activeDispatch && (
        <section className="bg-surface-container rounded-2xl p-4 border border-secondary/30 shadow-lg space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-secondary/15 text-secondary flex items-center justify-center shrink-0">
                <Route className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-on-surface">متابعة التوزيع الفوري</h2>
                {hasOfferingBatch ? (
                  <p className="text-[11px] text-secondary font-semibold flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-secondary animate-pulse" />
                    <span>تحديث تلقائي كل 9 ثوانٍ</span>
                  </p>
                ) : (
                  lastUpdatedLabel && (
                    <p className="text-[11px] text-on-surface-variant font-telemetry">
                      آخر تحديث: {lastUpdatedLabel}
                    </p>
                  )
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void refreshBatchStatus()}
                disabled={statusLoading}
                className="h-9 px-3 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${statusLoading ? 'animate-spin' : ''}`} />
                <span>تحديث</span>
              </button>
              {!hasOfferingBatch && (
                <button
                  type="button"
                  onClick={handleDismissDispatch}
                  aria-label="إغلاق لوحة المتابعة"
                  className="h-9 w-9 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface-variant flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* batches_summary Banner */}
          <div className="rounded-xl bg-secondary/10 border border-secondary/25 px-3.5 py-2.5 flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-secondary shrink-0 mt-0.5" />
            <p className="text-xs font-bold text-on-surface leading-relaxed">
              {buildSummaryText(activeDispatch.batchesSummary, activeDispatch.batches)}
            </p>
          </div>

          {statusError && (
            <p className="text-[11px] font-semibold text-error flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{statusError}</span>
            </p>
          )}

          {/* Individual Dispatch Batches */}
          <div className="space-y-2.5">
            {activeDispatch.batches.map((batch, idx) => {
              const isOffering = batch.status === 'offering';
              const isAssigned = batch.status === 'assigned';
              const isManual = batch.status === 'needs_manual';

              const statusText = isOffering
                ? batch.wave
                  ? `بانتظار مندوب (جاري البحث عن الأقرب) — الموجة ${batch.wave}`
                  : 'بانتظار مندوب (جاري البحث عن الأقرب)'
                : isAssigned
                ? batch.courierName
                  ? `المندوب في طريقه إليك — ${batch.courierName}`
                  : 'المندوب في طريقه إليك'
                : isManual
                ? 'بانتظار مندوب (جاري البحث عن الأقرب) — متابعة الإدارة'
                : batch.status === 'completed'
                ? 'تم التسليم'
                : formatMerchantStatusLabel({
                    isSingleMap: true,
                    statusLabel: batch.statusLabel || 'بانتظار مندوب (جاري البحث عن الأقرب)',
                    hasCourier: Boolean(batch.courierName),
                  });

              return (
                <div
                  key={batch.id}
                  className={`rounded-xl p-3.5 border space-y-2.5 ${
                    isAssigned
                      ? 'bg-secondary/10 border-secondary/35'
                      : isOffering
                      ? 'bg-primary-container/25 border-primary/30'
                      : isManual
                      ? 'bg-tertiary-container/25 border-tertiary/30'
                      : 'bg-surface-container-low border-outline-variant/20'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {isOffering ? (
                        <RefreshCw className="w-4 h-4 text-primary animate-spin shrink-0" />
                      ) : isAssigned ? (
                        <Truck className="w-4 h-4 text-secondary shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-tertiary shrink-0" />
                      )}
                      <span className="text-xs font-bold text-on-surface">
                        {batch.routeLabel || `خط سير #${idx + 1}`}
                        {batch.code ? ` (${batch.code})` : ''}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[11px] font-telemetry text-on-surface-variant">
                      <span>{formatArabicOrdersCount(batch.ordersCount || 1)}</span>
                      {batch.maxDistanceKm ? <span>· بحد أقصى {batch.maxDistanceKm} كم</span> : null}
                    </div>
                  </div>

                  <p
                    className={`text-xs font-bold leading-relaxed ${
                      isAssigned
                        ? 'text-secondary'
                        : isOffering
                        ? 'text-primary'
                        : isManual
                        ? 'text-tertiary'
                        : 'text-on-surface'
                    }`}
                  >
                    {statusText}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {isAssigned && batch.courierPhone && (
                      <a
                        href={`tel:${batch.courierPhone}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-secondary text-on-secondary text-xs font-bold hover:opacity-95 transition-opacity"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        <span>اتصال بالمندوب</span>
                      </a>
                    )}

                    {batch.trackingNumbers.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 text-[10px] font-telemetry text-on-surface-variant">
                        {batch.trackingNumbers.slice(0, 6).map((awb) => (
                          <span
                            key={awb}
                            className="px-2 py-0.5 rounded bg-surface-container-lowest border border-outline-variant/20"
                          >
                            {awb}
                          </span>
                        ))}
                        {batch.trackingNumbers.length > 6 && (
                          <span>+{batch.trackingNumbers.length - 6}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* WhatsApp Customer Links & Batch Summary Share */}
          {activeDispatch.submittedOrders && activeDispatch.submittedOrders.length > 0 && (
            <div className="space-y-2 pt-1 border-t border-outline-variant/15">
              <div className="flex flex-wrap gap-1.5">
                {activeDispatch.submittedOrders.slice(0, 10).map((ord, i) => (
                  <a
                    key={`${ord.trackingNumber}-${i}`}
                    href={buildCustomerWhatsAppUrl({
                      phone: ord.customerPhone,
                      trackingNumber: ord.trackingNumber,
                      customerName: ord.customerName,
                      contentDescription: ord.contentDescription,
                      paymentMethod: ord.paymentMethod,
                      codAmount: ord.codAmount,
                      shippingFee: ord.shippingFee,
                      currencySymbol: activeCurrency,
                      branding,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold"
                  >
                    <MessageCircle className="w-3 h-3 shrink-0" />
                    <span className="truncate max-w-[90px]">{ord.customerName}</span>
                    {ord.trackingNumber && (
                      <span className="font-telemetry" dir="ltr">
                        {ord.trackingNumber}
                      </span>
                    )}
                  </a>
                ))}
              </div>
              <a
                href={buildBatchSummaryWhatsAppUrl({
                  ordersCount: activeDispatch.submittedOrders.length,
                  totalCod: activeDispatch.totalCod ?? 0,
                  trackingNumbers: activeDispatch.trackingNumbers.filter(Boolean),
                  currencySymbol: activeCurrency,
                  branding,
                  summaryText: buildSummaryText(
                    activeDispatch.batchesSummary,
                    activeDispatch.batches
                  ),
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>مشاركة ملخص الدفعة</span>
              </a>
            </div>
          )}
        </section>
      )}

      {/* Meta Error Banner */}
      {metaError && (
        <div className="rounded-xl bg-error-container/25 border border-error/25 p-3 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-error">{metaError}</span>
          <button
            type="button"
            onClick={() => void loadMeta()}
            className="px-3 py-1 rounded-lg bg-error text-on-error text-xs font-bold shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Smart WhatsApp Paste Card */}
      <section className="bg-surface-container rounded-2xl p-3.5 border border-primary/20 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handleSmartPasteClick()}
            className="flex-1 min-w-[160px] h-11 px-3.5 rounded-xl bg-primary text-on-primary text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm hover:opacity-95 active:scale-[0.99] transition-all"
          >
            <ClipboardPaste className="w-4 h-4 shrink-0" />
            <span>لصق ذكي من واتساب</span>
          </button>

          <button
            type="button"
            onClick={() => setBulkModalOpen(true)}
            className="h-11 px-3.5 rounded-xl bg-primary/15 hover:bg-primary/25 text-primary text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>لصق قائمة متعددة</span>
          </button>

          <button
            type="button"
            onClick={() => setPasteBoxOpen((prev) => !prev)}
            className="h-11 px-3 rounded-xl bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-semibold transition-colors shrink-0"
          >
            {pasteBoxOpen ? 'إخفاء المربع' : 'لصق يدوي'}
          </button>
        </div>

        {pasteSummary && (
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-secondary">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{pasteSummary}</span>
          </div>
        )}

        {pasteBoxOpen && (
          <div className="space-y-2 pt-1">
            <div className="flex items-start gap-2">
              <textarea
                rows={3}
                value={pasteRawText}
                onChange={(e) => setPasteRawText(e.target.value)}
                placeholder={'الصق رسالة العميل من واتساب هنا...\nمثال: أحمد علي 01012345678 مدينة نصر شارع عباس العقاد عمارة 5 - تيشيرت أسود - 250 ج'}
                className="flex-1 min-w-0 rounded-xl bg-surface-container-lowest text-on-surface text-xs p-3 outline-none focus:ring-1 focus:ring-primary/50 placeholder:text-outline resize-none text-right"
              />
              <VoiceInputButton
                fieldKey="quick-paste-raw"
                value={pasteRawText}
                onValueChange={setPasteRawText}
                label="إملاء رسالة الطلب"
                onError={onShowToast}
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPasteRawText('');
                  setPasteBoxOpen(false);
                }}
                className="px-3 py-2 rounded-lg bg-surface-container-high text-on-surface-variant text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => applyParsedWhatsAppText(pasteRawText)}
                className="px-4 py-2 rounded-lg bg-secondary text-on-secondary text-xs font-bold flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>استخراج وتعبئة تلقائية</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Batch Result Summary Banner (Succeeded X / Failed Y + server reason) */}
      {batchResultBanner && (
        <section
          className={`rounded-2xl p-3.5 border space-y-2 ${
            batchResultBanner.failedCount > 0
              ? 'bg-amber-500/10 border-amber-500/45'
              : 'bg-secondary/10 border-secondary/35'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="text-secondary">نجح {batchResultBanner.succeededCount}</span>
              <span className="text-on-surface-variant">/</span>
              <span
                className={
                  batchResultBanner.failedCount > 0 ? 'text-error' : 'text-on-surface-variant'
                }
              >
                فشل {batchResultBanner.failedCount}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setBatchResultBanner(null)}
              aria-label="إغلاق الملخص"
              className="w-7 h-7 rounded-lg bg-surface-container-high text-on-surface-variant flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {batchResultBanner.failedItems.length > 0 && (
            <ul className="space-y-1 text-[11px] text-amber-200">
              {batchResultBanner.failedItems.map((fi, i) => (
                <li key={`${fi.label}-${i}`} className="flex items-start gap-1.5 leading-snug">
                  <AlertCircle className="w-3.5 h-3.5 text-error shrink-0 mt-0.5" />
                  <span>
                    <strong>{fi.label}:</strong> {fi.reason}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Main Quick Order Form */}
      <form
        onSubmit={handleSubmitBatch}
        className="bg-surface-container rounded-2xl p-4 lg:p-5 shadow-md space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* 1. Customer Phone (First for instant lookup + Saved Customer Picker) */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center justify-between gap-1">
              <span className="flex items-center gap-1">
                <span>رقم موبايل العميل</span>
                <span className="text-error font-bold">*</span>
              </span>
              <div className="flex items-center gap-2">
                {lookupLoading && (
                  <span className="text-[10px] text-primary flex items-center gap-1">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    <span>بحث...</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleOpenCustomerPicker}
                  className="px-2 py-0.5 rounded-md bg-primary/15 hover:bg-primary/25 text-primary text-[10px] font-bold flex items-center gap-1 transition-colors"
                >
                  <Users className="w-3 h-3 shrink-0" />
                  <span>عميل سابق</span>
                </button>
              </div>
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0 flex items-center" dir="ltr">
                <input
                  ref={phoneInputRef}
                  type="tel"
                  inputMode="numeric"
                  required={queuedOrders.length === 0 || hasAnyDraftInput}
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full h-11 bg-surface-container-lowest text-on-surface font-telemetry text-base rounded-xl px-3 pr-10 outline-none focus:ring-2 focus:ring-secondary/40 placeholder:text-outline text-left"
                />
                <Smartphone className="w-4 h-4 absolute right-3 text-on-surface-variant pointer-events-none" />
              </div>
              <VoiceInputButton
                fieldKey="quick-phone"
                mode="phone"
                append={false}
                value={customerPhone}
                onValueChange={setCustomerPhone}
                label="إملاء رقم موبايل العميل"
                onError={onShowToast}
              />
            </div>
            {lookupMatchedInfo && (
              <span className="text-[11px] font-bold text-secondary flex items-center gap-1">
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{lookupMatchedInfo}</span>
              </span>
            )}
          </div>

          {/* 2. Customer Name */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
              <span>اسم العميل / المستلم</span>
              <span className="text-error font-bold">*</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                required={queuedOrders.length === 0 || hasAnyDraftInput}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="الاسم الكامل للعميل / المستلم"
                className="flex-1 min-w-0 h-11 bg-surface-container-lowest text-on-surface text-sm rounded-xl px-3 outline-none focus:ring-2 focus:ring-secondary/40 placeholder:text-outline text-right"
              />
              <VoiceInputButton
                fieldKey="quick-name"
                append={false}
                value={customerName}
                onValueChange={setCustomerName}
                label="إملاء اسم العميل"
                onError={onShowToast}
              />
            </div>
          </div>
        </div>

        {/* Multi-Match Saved Customer Picker */}
        {pickerOpen && (
          <div className="rounded-xl bg-surface-container-low border border-primary/30 p-3 space-y-2 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {recipientMatches.length > 0
                    ? `اختر العميل المطلوب (${recipientMatches.length})`
                    : 'لا يوجد عملاء سابقون محفوظون بعد'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                aria-label="إغلاق القائمة"
                className="w-6 h-6 rounded-md bg-surface-container-high text-on-surface-variant flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {recipientMatches.length > 0 && (
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {recipientMatches.map((cand, idx) => {
                  const regionLabel = [
                    cand.areaName || (cand.areaId ? areaNameMap.get(cand.areaId) : ''),
                    cand.governorateName ||
                      (cand.governorateId ? govNameMap.get(cand.governorateId) : ''),
                  ]
                    .filter(Boolean)
                    .join(' - ');
                  const shortAddr = (cand.streetAddress || cand.address || '').slice(0, 48);
                  return (
                    <button
                      key={`${cand.phone || idx}-${idx}`}
                      type="button"
                      onClick={() => applyRecipientCandidate(cand, true)}
                      className="w-full text-right rounded-lg bg-surface-container-lowest hover:bg-primary/10 border border-outline-variant/15 hover:border-primary/40 px-3 py-2 transition-colors flex flex-col gap-0.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-on-surface">
                        <span className="truncate">{cand.name || 'عميل سابق'}</span>
                        <span className="font-telemetry text-secondary shrink-0" dir="ltr">
                          {cand.phone || '—'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-on-surface-variant">
                        {regionLabel && <span className="text-primary font-semibold">{regionLabel}</span>}
                        {shortAddr && <span className="truncate">{shortAddr}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 3. Governorate & Area */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5 min-w-0">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
              <span>المحافظة</span>
              <span className="text-error font-bold">*</span>
            </label>
            <div className="relative">
              <select
                disabled={metaLoading}
                required={(queuedOrders.length === 0 || hasAnyDraftInput) && governorates.length > 0}
                value={governorateId}
                onChange={(e) => {
                  const nextGov = e.target.value;
                  setGovernorateId(nextGov);
                  const firstArea = areas.find((a) => a.governorateId === nextGov);
                  setAreaId(firstArea ? firstArea.id : '');
                  setNeighborhoodId('');
                }}
                className="w-full h-11 appearance-none bg-surface-container-lowest text-on-surface text-sm rounded-xl px-3 pl-9 outline-none focus:ring-2 focus:ring-secondary/40 text-right cursor-pointer disabled:opacity-60"
              >
                {metaLoading ? (
                  <option value="">جاري تحميل المحافظات...</option>
                ) : governorates.length === 0 ? (
                  <option value="">غير محددة</option>
                ) : (
                  governorates.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="w-4 h-4 absolute left-3 top-3.5 text-on-surface-variant pointer-events-none" />
            </div>
          </div>

          <div className="flex flex-col gap-1.5 min-w-0">
            <label className="text-xs font-semibold text-on-surface-variant">المنطقة</label>
            <div className="relative">
              <select
                disabled={metaLoading || filteredAreas.length === 0}
                value={areaId}
                onChange={(e) => {
                  setAreaId(e.target.value);
                  setNeighborhoodId('');
                }}
                className="w-full h-11 appearance-none bg-surface-container-lowest text-on-surface text-sm rounded-xl px-3 pl-9 outline-none focus:ring-2 focus:ring-secondary/40 text-right cursor-pointer disabled:opacity-60"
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
              <ChevronDown className="w-4 h-4 absolute left-3 top-3.5 text-on-surface-variant pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Optional Neighborhood / Sub-area (shown only when meta.php provides neighborhoods for selected area) */}
        {areaNeighborhoods.length > 0 && (
          <div className="flex flex-col gap-1.5 min-w-0">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
              <span>الحي / المجاورة</span>
              <span className="text-[10px] font-normal text-outline">(اختياري)</span>
            </label>
            <div className="relative">
              <select
                value={neighborhoodId}
                onChange={(e) => setNeighborhoodId(e.target.value)}
                className="w-full h-11 appearance-none bg-surface-container-lowest text-on-surface text-sm rounded-xl px-3 pl-9 outline-none focus:ring-2 focus:ring-secondary/40 text-right cursor-pointer"
              >
                <option value="">المنطقة كلها / غير محدد</option>
                {areaNeighborhoods.map((nb) => (
                  <option key={nb.id} value={nb.id}>
                    {nb.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 absolute left-3 top-3.5 text-on-surface-variant pointer-events-none" />
            </div>
          </div>
        )}

        {/* 4. Address + Voice Dictation + Optional Google Maps URL */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1">
              <span>العنوان التفصيلي</span>
              <span className="text-error font-bold">*</span>
            </label>
            <button
              type="button"
              onClick={() => setShowMapsInput((prev) => !prev)}
              className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-1"
            >
              <Link2 className="w-3 h-3" />
              <span>{showMapsInput ? 'إخفاء رابط جوجل' : 'إرفاق رابط خريطة (اختياري)'}</span>
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              required={(queuedOrders.length === 0 || hasAnyDraftInput) && !addressDetail.trim()}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="عنوان الشارع / المنطقة..."
              className="flex-1 min-w-0 h-11 bg-surface-container-lowest text-on-surface text-sm rounded-xl px-3 outline-none focus:ring-2 focus:ring-secondary/40 placeholder:text-outline text-right"
            />
            <VoiceInputButton
              fieldKey="quick-address"
              value={address}
              onValueChange={setAddress}
              label="إملاء العنوان التفصيلي"
              onError={onShowToast}
            />
          </div>

          <div className="flex flex-col gap-1 pt-0.5">
            <label className="text-[11px] font-semibold text-on-surface-variant">
              العمارة / الدور / الشقة / علامة مميزة
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={addressDetail}
                onChange={(e) => setAddressDetail(e.target.value)}
                placeholder="مثال: عمارة 5، الدور 3، شقة 7، بجوار..."
                className="flex-1 min-w-0 h-10 bg-surface-container-lowest text-on-surface text-xs rounded-xl px-3 outline-none focus:ring-2 focus:ring-secondary/40 placeholder:text-outline text-right"
              />
              <VoiceInputButton
                fieldKey="quick-address-detail"
                size="sm"
                value={addressDetail}
                onValueChange={setAddressDetail}
                label="إملاء تفاصيل العمارة والشقة"
                onError={onShowToast}
              />
            </div>
          </div>

          {showMapsInput && (
            <div className="relative flex items-center pt-1" dir="ltr">
              <input
                type="url"
                value={mapsUrl}
                onChange={(e) => handleMapsUrlChange(e.target.value)}
                placeholder="https://maps.google.com/?q=..."
                className="w-full h-10 bg-surface-container-lowest text-on-surface text-xs font-telemetry rounded-xl px-3 pr-9 outline-none focus:ring-1 focus:ring-primary/50 placeholder:text-outline text-left"
              />
              <Link2 className="w-3.5 h-3.5 absolute right-3 text-on-surface-variant pointer-events-none" />
            </div>
          )}
        </div>

        {/* 5. Content Description + Quantity + Voice Dictation */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5 text-primary" />
            <span>محتوى الطلب والعدد</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={contentDescription}
              onChange={(e) => setContentDescription(e.target.value)}
              placeholder="مثال: تيشيرت أسود مقاس L + شنطة جلد"
              className="flex-1 min-w-0 h-11 bg-surface-container-lowest text-on-surface text-sm rounded-xl px-3 outline-none focus:ring-2 focus:ring-secondary/40 placeholder:text-outline text-right"
            />
            <div className="w-20 h-11 bg-surface-container-lowest rounded-xl px-2 flex items-center gap-1 shrink-0">
              <span className="text-[10px] font-semibold text-on-surface-variant shrink-0">عدد</span>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="500"
                value={quantityInput}
                onChange={(e) => setQuantityInput(e.target.value)}
                aria-label="الكمية"
                className="w-full min-w-0 bg-transparent text-sm font-telemetry font-bold text-on-surface outline-none text-center"
              />
            </div>
            <VoiceInputButton
              fieldKey="quick-content"
              value={contentDescription}
              onValueChange={setContentDescription}
              label="إملاء محتوى الطلب"
              onError={onShowToast}
            />
          </div>
        </div>

        {/* 6. Payment Mode (3 clear options for single_map) + COD Amount */}
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-secondary" />
              <span>حالة الدفع والمبلغ المطلوب</span>
            </label>
            <span className="text-[11px] font-bold text-secondary">
              {getPaymentShortLabel(paymentMethod)}
            </span>
          </div>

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
                setCodAmountInput('0');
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
                setCodAmountInput('0');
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

          <div
            className={`grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center transition-opacity ${
              isPrepaidSelected ? 'opacity-45' : 'opacity-100'
            }`}
          >
            <div className="sm:col-span-4 flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0 flex items-center" dir="ltr">
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  disabled={isPrepaidSelected}
                  value={isPrepaidSelected ? '0' : codAmountInput}
                  onChange={(e) => {
                    setPaymentMethod('cod');
                    setCodAmountInput(e.target.value);
                  }}
                  placeholder="0"
                  className="w-full h-11 bg-surface-container-lowest text-on-surface font-telemetry text-base font-bold rounded-xl px-3 pl-12 outline-none focus:ring-2 focus:ring-secondary/40 text-right disabled:opacity-55"
                />
                <span className="absolute left-3 text-xs font-semibold text-on-surface-variant pointer-events-none">
                  {activeCurrency}
                </span>
              </div>
              <VoiceInputButton
                fieldKey="quick-amount"
                mode="number"
                append={false}
                disabled={isPrepaidSelected}
                value={codAmountInput}
                onValueChange={(val) => {
                  setPaymentMethod('cod');
                  setCodAmountInput(val);
                }}
                label="إملاء المبلغ أو السعر"
                onError={onShowToast}
              />
            </div>

            <div className="sm:col-span-8 flex flex-wrap items-center gap-1.5">
              {QUICK_COD_PRESETS.map((amount) => {
                const active =
                  paymentMethod === 'cod' && Number(codAmountInput) === amount;
                return (
                  <button
                    key={amount}
                    type="button"
                    onClick={() => {
                      setPaymentMethod('cod');
                      setCodAmountInput(String(amount));
                    }}
                    className={`h-9 px-3 rounded-lg text-xs font-telemetry font-bold transition-colors ${
                      active
                        ? 'bg-secondary text-on-secondary shadow-sm'
                        : 'bg-surface-container-high text-on-surface hover:bg-surface-bright'
                    }`}
                  >
                    {amount}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 7. Notes */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-on-surface-variant">
            ملاحظات للمندوب (اختياري)
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: الاتصال قبل الوصول بنصف ساعة، قابل للكسر..."
              className="flex-1 min-w-0 h-11 bg-surface-container-lowest text-on-surface text-sm rounded-xl px-3 outline-none focus:ring-2 focus:ring-secondary/40 placeholder:text-outline text-right"
            />
            <VoiceInputButton
              fieldKey="quick-notes"
              value={notes}
              onValueChange={setNotes}
              label="إملاء ملاحظات للمندوب"
              onError={onShowToast}
            />
          </div>
        </div>

        {formError && (
          <div className="rounded-xl bg-error-container/25 border border-error/25 px-3 py-2 text-xs font-semibold text-error flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* Queued Orders List (Multi-order Batch) */}
        {queuedOrders.length > 0 && (
          <div className="rounded-xl bg-surface-container-low border border-outline-variant/20 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-on-surface">
                  طلبات الدفعة ({formatArabicOrdersCount(queuedOrders.length)})
                </span>
                {readyQueuedOrders.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-secondary/15 text-secondary text-[10px] font-bold">
                    {readyQueuedOrders.length} جاهز للاستلام
                  </span>
                )}
                {draftQueuedCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[10px] font-bold">
                    {draftQueuedCount} مسودة
                  </span>
                )}
              </div>
              <span className="text-xs font-telemetry font-bold text-secondary">
                إجمالي التحصيل: {formatCleanNumber(totalQueuedCod)} {activeCurrency}
              </span>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pl-0.5">
              {queuedOrders.map((order, index) => (
                <div
                  key={order.localId}
                  className={`rounded-lg bg-surface-container-lowest p-2.5 flex items-start justify-between gap-2 border ${
                    order.isDraft ? 'border-amber-500/35' : 'border-outline-variant/15'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-on-surface">
                      <span className="text-secondary font-telemetry">#{index + 1}</span>
                      <span className="truncate">{order.customerName}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          order.isDraft
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-secondary/15 text-secondary'
                        }`}
                      >
                        {order.isDraft ? 'مسودة (غير جاهز)' : 'جاهز للاستلام'}
                      </span>
                      <span className="text-[11px] font-telemetry text-on-surface-variant" dir="ltr">
                        {order.customerPhone}
                      </span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant truncate">
                      {[
                        govNameMap.get(order.governorateId),
                        areaNameMap.get(order.areaId),
                        order.neighborhoodId ? neighborhoodNameMap.get(order.neighborhoodId) : undefined,
                        order.address,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-telemetry font-bold text-secondary">
                        {order.paymentMethod === 'cod'
                          ? `${formatCleanNumber(order.codAmount)} ${activeCurrency}`
                          : order.paymentMethod === 'prepaid_customer_shipping'
                          ? `مدفوع أونلاين — الشحن على العميل${
                              order.shippingFee
                                ? ` (${formatCleanNumber(order.shippingFee)} ${activeCurrency})`
                                : ''
                            }`
                          : getPaymentShortLabel(order.paymentMethod)}
                      </span>
                      {order.contentDescription && (
                        <span className="text-on-surface-variant truncate">
                          · {order.contentDescription}
                          {order.quantity && order.quantity > 1 ? ` (عدد ${order.quantity})` : ''}
                        </span>
                      )}
                    </div>
                    {order.lastError && (
                      <p className="text-[10px] font-bold text-error leading-snug pt-0.5">
                        سبب الفشل: {order.lastError}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleQueuedDraft(order.localId)}
                      className={`h-8 px-2 rounded-lg text-[10px] font-bold transition-colors whitespace-nowrap ${
                        order.isDraft
                          ? 'bg-secondary/15 hover:bg-secondary/25 text-secondary'
                          : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-400'
                      }`}
                    >
                      {order.isDraft ? 'جاهز الآن' : 'لمسودة'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEditQueuedOrder(order)}
                      aria-label="تعديل الطلب"
                      className="w-8 h-8 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface-variant flex items-center justify-center"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveQueuedOrder(order.localId)}
                      aria-label="حذف الطلب"
                      className="w-8 h-8 rounded-lg bg-error/10 hover:bg-error/20 text-error flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Sticky Bottom Summary Bar + Readiness Toggle + Actions */}
        <div className="sticky bottom-16 lg:bottom-0 z-30 -mx-1 px-1 pt-1">
          <div className="bg-surface-container-high/95 backdrop-blur-md border border-outline-variant/25 rounded-2xl p-3 shadow-2xl space-y-2.5">
            {formError && (
              <div
                role="alert"
                className="rounded-xl bg-error-container/40 border border-error/30 px-3 py-2 text-xs font-bold text-error leading-relaxed"
              >
                {formError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 text-center">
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
                {priceLoading
                  ? '...'
                  : `${formatCleanNumber(merchantShippingDeduction)} ${activeCurrency}`}
              </p>
            )}
            {paymentMethod === 'prepaid_customer_shipping' && (
              <p className="text-[11px] font-bold text-primary text-center">
                قيمة الطلب مدفوعة أونلاين — العميل يدفع الشحن فقط عند الباب:{' '}
                {priceLoading
                  ? '...'
                  : `${formatCleanNumber(computedShippingFee)} ${activeCurrency}`}
              </p>
            )}

            {/* Delivery Readiness Toggle (optimized for narrow 334px screens without ellipsis) */}
            <div className="space-y-1.5">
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
              {!readyForPickup && (
                <p className="text-[11px] font-semibold text-amber-400 text-center">
                  الطلبات المحفوظة كمسودة لن تُرسل للمناديب إلا بعد تحديدها «جاهز للاستلام فوراً».
                </p>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => handleAddAnotherOrder(true)}
                disabled={submitting}
                className="h-11 px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 sm:flex-1"
              >
                <Clock className="w-4 h-4 shrink-0" />
                <span>حفظ كمسودة</span>
              </button>

              <button
                type="button"
                onClick={() => handleAddAnotherOrder(false)}
                disabled={submitting}
                className="h-11 px-3.5 rounded-xl bg-surface-container-lowest hover:bg-surface-container border border-outline-variant/30 text-on-surface text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 sm:flex-1"
              >
                <Plus className="w-4 h-4 text-secondary shrink-0" />
                <span>إضافة طلب آخر</span>
              </button>

              <button
                type="submit"
                disabled={submitting}
                className={`h-11 px-5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:opacity-95 active:scale-[0.99] transition-all disabled:opacity-60 sm:flex-[1.5] ${
                  readyForPickup
                    ? 'bg-secondary text-on-secondary'
                    : 'bg-amber-500 text-slate-950'
                }`}
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                    <span>جاري طلب المندوب...</span>
                  </>
                ) : !readyForPickup ? (
                  <>
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>تجهيز كمسودة (غير جاهز بعد)</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4 shrink-0" />
                    <span>
                      {totalPendingOrdersCount > 1
                        ? `اطلب مندوب دليفري الآن (${totalPendingOrdersCount} جاهز)`
                        : 'اطلب مندوب دليفري الآن'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </form>

      {bulkModalOpen && (
        <BulkSmartPasteModal
          governorates={governorates}
          areas={areas}
          neighborhoods={neighborhoods}
          neighborhoodsByArea={neighborhoodsByArea}
          defaultGovernorateId={governorateId}
          defaultAreaId={areaId}
          currencySymbol={activeCurrency}
          isSingleMap={true}
          onClose={() => setBulkModalOpen(false)}
          onAddAllToCart={(bulkItems, keepOpen) => {
            const drafts = toQuickDraftsFromBulk(bulkItems);
            setQueuedOrders((prev) => [...prev, ...drafts]);
            if (!keepOpen) {
              setBulkModalOpen(false);
            }
            onShowToast(`تمت إضافة ${drafts.length} طلبات للسلة`);
          }}
          onSubmitAllNow={(bulkItems, keepOpen) => {
            const drafts = toQuickDraftsFromBulk(bulkItems);
            if (!keepOpen) {
              setBulkModalOpen(false);
            }
            void sendOrdersBatch(drafts, false);
          }}
        />
      )}
    </div>
  );
};
