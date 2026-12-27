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
  Mic,
  MicOff,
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
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVoiceDictation } from '../hooks/useVoiceDictation';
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
  PaymentMethod,
  PriceCalculation,
  QuickOrderDraft,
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
import { findLocalRecipient, saveLocalRecipient } from '../utils/orderStorage';
import { normalizeDigits, parseWhatsAppOrderText } from '../utils/whatsappParser';
import { BulkOrderFinalItem, BulkSmartPasteModal } from './BulkSmartPasteModal';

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
  const [metaCurrency, setMetaCurrency] = useState<string | undefined>(undefined);
  const [metaLoading, setMetaLoading] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  // Current Draft Order Fields
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [governorateId, setGovernorateId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [address, setAddress] = useState('');
  const [addressDetail, setAddressDetail] = useState('');
  const [mapsUrl, setMapsUrl] = useState('');
  const [showMapsInput, setShowMapsInput] = useState(false);
  const [parsedCoords, setParsedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [contentDescription, setContentDescription] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [codAmountInput, setCodAmountInput] = useState('');
  const [notes, setNotes] = useState('');
  const [priceCalc, setPriceCalc] = useState<PriceCalculation | null>(null);
  const [priceLoading, setPriceLoading] = useState(false);

  // Auto Lookup State
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupMatchedInfo, setLookupMatchedInfo] = useState<string | null>(null);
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
  const voice = useVoiceDictation((msg) => onShowToast(msg));

  const loadMeta = useCallback(async () => {
    setMetaLoading(true);
    setMetaError(null);
    try {
      const meta = await fetchMeta();
      setGovernorates(meta.governorates);
      setAreas(meta.areas);
      if (meta.currencySymbol) setMetaCurrency(meta.currencySymbol);
      if (meta.governorates.length > 0) {
        setGovernorateId((prev) => {
          if (prev) return prev;
          const firstGov = meta.governorates[0].id;
          const firstArea = meta.areas.find((a) => a.governorateId === firstGov);
          if (firstArea) {
            setAreaId((prevArea) => prevArea || firstArea.id);
          }
          return firstGov;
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
  }, [governorateId, areaId, codAmountInput, paymentMethod]);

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

  // Automatic Recipient Lookup on Phone Input
  useEffect(() => {
    if (lookupSkipRef.current) {
      lookupSkipRef.current = false;
      return;
    }

    const cleaned = normalizeDigits(customerPhone).replace(/[^\d+]/g, '').trim();
    if (cleaned.length < 9) {
      setLookupMatchedInfo(null);
      if (cleaned.length < 6) {
        lastLookedUpPhoneRef.current = '';
      }
      return;
    }
    if (cleaned === lastLookedUpPhoneRef.current) return;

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
          if (res.addressDetail) setAddressDetail(res.addressDetail);
          if (res.mapsUrl) {
            setMapsUrl(res.mapsUrl);
            setShowMapsInput(true);
          }
          if (typeof res.lat === 'number' && typeof res.lng === 'number') {
            setParsedCoords({ lat: res.lat, lng: res.lng });
          }
          if (res.contentDescription) {
            setContentDescription((prev) => (prev.trim() ? prev : res.contentDescription!));
          }
          if (res.notes) {
            setNotes((prev) => (prev.trim() ? prev : res.notes!));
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
            const areaPool = resolvedGovId
              ? areas.filter((a) => !a.governorateId || a.governorateId === resolvedGovId)
              : areas;
            resolvedAreaId = matchByName(areaPool, res.areaName)?.id;
          }
          if (resolvedAreaId && areas.some((a) => a.id === resolvedAreaId)) {
            setAreaId(resolvedAreaId);
          }

          setLookupMatchedInfo('عميل متكرر — تم تحميل بياناته تلقائياً');
          onShowToast('عميل متكرر — تم تحميل بياناته تلقائياً');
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
              if (localRec.mapsUrl) {
                setMapsUrl(localRec.mapsUrl);
                setShowMapsInput(true);
              }
              if (typeof localRec.lat === 'number' && typeof localRec.lng === 'number') {
                setParsedCoords({ lat: localRec.lat, lng: localRec.lng });
              }
              if (
                localRec.governorateId &&
                governorates.some((g) => g.id === localRec.governorateId)
              ) {
                setGovernorateId(localRec.governorateId);
              }
              if (localRec.areaId && areas.some((a) => a.id === localRec.areaId)) {
                setAreaId(localRec.areaId);
              }
              setLookupMatchedInfo('عميل متكرر — تم تحميل بياناته تلقائياً');
            } else {
              setLookupMatchedInfo(null);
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
  }, [customerPhone, governorates, areas, onShowToast]);

  // Smart WhatsApp Paste Application (pure JS/Regex, ZERO external API)
  const applyParsedWhatsAppText = (rawText: string) => {
    const clean = rawText.trim();
    if (!clean) {
      onShowToast('الصق رسالة العميل أولاً لاستخراج البيانات');
      return;
    }

    const parsed = parseWhatsAppOrderText(clean, governorates, areas);
    if (parsed.extractedFields.length === 0) {
      setPasteSummary('لم يتم التعرف على حقول واضحة — يمكنك تعديل البيانات يدوياً');
      return;
    }

    if (parsed.phone) {
      lookupSkipRef.current = true;
      lastLookedUpPhoneRef.current = parsed.phone;
      setCustomerPhone(parsed.phone);
      setLookupMatchedInfo(null);
    }
    if (parsed.name) setCustomerName(parsed.name);
    if (parsed.governorateId) {
      setGovernorateId(parsed.governorateId);
      if (parsed.areaId) {
        setAreaId(parsed.areaId);
      } else {
        const firstArea = areas.find((a) => a.governorateId === parsed.governorateId);
        if (firstArea) setAreaId(firstArea.id);
      }
    } else if (parsed.areaId) {
      setAreaId(parsed.areaId);
    }
    if (parsed.address) setAddress(parsed.address);
    if (parsed.contentDescription) setContentDescription(parsed.contentDescription);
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

    setPasteSummary(`تم استخراج: ${parsed.extractedFields.join(' · ')}`);
    setPasteRawText('');
    setPasteBoxOpen(false);
    setFormError(null);
    onShowToast(`تم استخراج البيانات: ${parsed.extractedFields.join('، ')}`);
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
    setPaymentMethod('cod');
    setCodAmountInput('');
    setNotes('');
    setLookupMatchedInfo(null);
    setPasteSummary(null);
    setFormError(null);
    setReadyForPickup(true);
    lastLookedUpPhoneRef.current = '';
    if (!keepRegion && governorates.length > 0) {
      const firstGov = governorates[0].id;
      setGovernorateId(firstGov);
      const firstArea = areas.find((a) => a.governorateId === firstGov);
      setAreaId(firstArea ? firstArea.id : '');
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
    const cleanPhone = normalizeDigits(customerPhone).replace(/[^\d+]/g, '').trim();
    const cleanName = customerName.trim();
    const cleanAddress = mergeFullAddress(address, addressDetail);

    if (cleanPhone.length < 8) {
      setFormError('أدخل رقم موبايل العميل بشكل صحيح');
      phoneInputRef.current?.focus();
      return null;
    }
    if (!cleanName) {
      setFormError('أدخل اسم المستلم');
      return null;
    }
    if (!governorateId && governorates.length > 0) {
      setFormError('اختر المحافظة');
      return null;
    }
    if (!cleanAddress) {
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
      areaId,
      address: cleanAddress,
      mapsUrl: mapsUrl.trim() || undefined,
      lat: parsedCoords?.lat,
      lng: parsedCoords?.lng,
      contentDescription: contentDescription.trim(),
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
    setAddress(order.address);
    setMapsUrl(order.mapsUrl || '');
    setShowMapsInput(Boolean(order.mapsUrl));
    setParsedCoords(
      typeof order.lat === 'number' && typeof order.lng === 'number'
        ? { lat: order.lat, lng: order.lng }
        : null
    );
    setContentDescription(order.contentDescription);
    setPaymentMethod(order.paymentMethod);
    setCodAmountInput(
      isPrepaidPayment(order.paymentMethod) ? '0' : String(order.codAmount || '')
    );
    setNotes(order.notes);
    setReadyForPickup(!order.isDraft);
    setQueuedOrders((prev) => prev.filter((item) => item.localId !== order.localId));
    setFormError(null);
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

  const sendOrdersBatch = async (ordersToSend: QuickOrderDraft[], clearQueue = true) => {
    if (ordersToSend.length === 0 || submitting) return;
    setSubmitting(true);
    setFormError(null);
    setStatusError(null);

    try {
      const res = await submitQuickOrderBatch(ordersToSend);
      const submittedOrders: SubmittedOrderRef[] = ordersToSend.map((order, idx) => ({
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

      ordersToSend.forEach((order) => {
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
      if (clearQueue) {
        const sentIds = new Set(ordersToSend.map((o) => o.localId));
        setQueuedOrders((prev) => prev.filter((o) => !sentIds.has(o.localId)));
        resetDraftForm(true);
      }
      onOrdersSubmitted?.();
      onShowToast(res.message);

      if (res.batchIds.length > 0) {
        void refreshBatchStatus(res.batchIds);
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'تعذر إرسال الطلبات حالياً';
      setFormError(msg);
      onShowToast(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const toQuickDraftsFromBulk = (bulkItems: BulkOrderFinalItem[]): QuickOrderDraft[] =>
    bulkItems.map((it) => ({
      localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      customerPhone: it.customerPhone,
      customerName: it.customerName,
      governorateId: it.governorateId || governorateId || governorates[0]?.id || '',
      areaId: it.areaId,
      address: it.address,
      mapsUrl: it.mapsUrl,
      lat: it.lat,
      lng: it.lng,
      contentDescription: it.contentDescription,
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
            <textarea
              rows={3}
              value={pasteRawText}
              onChange={(e) => setPasteRawText(e.target.value)}
              placeholder={'الصق رسالة العميل من واتساب هنا...\nمثال: أحمد علي 01012345678 مدينة نصر شارع عباس العقاد عمارة 5 - تيشيرت أسود - 250 ج'}
              className="w-full rounded-xl bg-surface-container-lowest text-on-surface text-xs p-3 outline-none focus:ring-1 focus:ring-primary/50 placeholder:text-outline resize-none text-right"
            />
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

      {/* Main Quick Order Form */}
      <form
        onSubmit={handleSubmitBatch}
        className="bg-surface-container rounded-2xl p-4 lg:p-5 shadow-md space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* 1. Customer Phone (First for instant lookup) */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-on-surface-variant flex items-center justify-between gap-1">
              <span className="flex items-center gap-1">
                <span>رقم موبايل العميل</span>
                <span className="text-error font-bold">*</span>
              </span>
              {lookupLoading && (
                <span className="text-[10px] text-primary flex items-center gap-1">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>جاري البحث...</span>
                </span>
              )}
            </label>
            <div className="relative flex items-center" dir="ltr">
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
              <span>اسم المستلم</span>
              <span className="text-error font-bold">*</span>
            </label>
            <input
              type="text"
              required={queuedOrders.length === 0 || hasAnyDraftInput}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="الاسم الكامل للمستلم"
              className="w-full h-11 bg-surface-container-lowest text-on-surface text-sm rounded-xl px-3 outline-none focus:ring-2 focus:ring-secondary/40 placeholder:text-outline text-right"
            />
          </div>
        </div>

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
                onChange={(e) => setAreaId(e.target.value)}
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
            {voice.supported && (
              <button
                type="button"
                onClick={() =>
                  voice.toggleListening('address', (text) => {
                    setAddress((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
                  })
                }
                aria-label="إملاء العنوان صوتياً"
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  voice.listeningField === 'address'
                    ? 'bg-error text-on-error animate-pulse'
                    : 'bg-surface-container-high text-on-surface-variant hover:text-primary'
                }`}
              >
                {voice.listeningField === 'address' ? (
                  <MicOff className="w-5 h-5" />
                ) : (
                  <Mic className="w-5 h-5" />
                )}
              </button>
            )}
          </div>

          <div className="flex flex-col gap-1 pt-0.5">
            <label className="text-[11px] font-semibold text-on-surface-variant">
              العمارة / الدور / الشقة / علامة مميزة
            </label>
            <input
              type="text"
              value={addressDetail}
              onChange={(e) => setAddressDetail(e.target.value)}
              placeholder="مثال: عمارة 5، الدور 3، شقة 7، بجوار..."
              className="w-full h-10 bg-surface-container-lowest text-on-surface text-xs rounded-xl px-3 outline-none focus:ring-2 focus:ring-secondary/40 placeholder:text-outline text-right"
            />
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

        {/* 5. Content Description + Voice Dictation */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5 text-primary" />
            <span>محتوى الطلب / إيه اللي جوه الأوردر</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={contentDescription}
              onChange={(e) => setContentDescription(e.target.value)}
              placeholder="مثال: 2 تيشيرت أسود مقاس L + شنطة جلد"
              className="flex-1 min-w-0 h-11 bg-surface-container-lowest text-on-surface text-sm rounded-xl px-3 outline-none focus:ring-2 focus:ring-secondary/40 placeholder:text-outline text-right"
            />
            {voice.supported && (
              <button
                type="button"
                onClick={() =>
                  voice.toggleListening('content', (text) => {
                    setContentDescription((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
                  })
                }
                aria-label="إملاء محتوى الطلب صوتياً"
                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  voice.listeningField === 'content'
                    ? 'bg-error text-on-error animate-pulse'
                    : 'bg-surface-container-high text-on-surface-variant hover:text-primary'
                }`}
              >
                {voice.listeningField === 'content' ? (
                  <MicOff className="w-5 h-5" />
                ) : (
                  <Mic className="w-5 h-5" />
                )}
              </button>
            )}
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
            <div className="sm:col-span-4 relative flex items-center" dir="ltr">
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
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="مثال: الاتصال قبل الوصول بنصف ساعة، قابل للكسر..."
            className="w-full h-11 bg-surface-container-lowest text-on-surface text-sm rounded-xl px-3 outline-none focus:ring-2 focus:ring-secondary/40 placeholder:text-outline text-right"
          />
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
                      {[govNameMap.get(order.governorateId), areaNameMap.get(order.areaId), order.address]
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
                        </span>
                      )}
                    </div>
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

            {/* Delivery Readiness Toggle */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5 bg-surface-container-lowest p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setReadyForPickup(true)}
                  className={`py-2 px-2.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                    readyForPickup
                      ? 'bg-secondary/20 text-secondary shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">جاهز للاستلام فوراً</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReadyForPickup(false)}
                  className={`py-2 px-2.5 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                    !readyForPickup
                      ? 'bg-amber-500/20 text-amber-400 shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">تجهيز كمسودة (غير جاهز بعد)</span>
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
          defaultGovernorateId={governorateId}
          defaultAreaId={areaId}
          currencySymbol={activeCurrency}
          onClose={() => setBulkModalOpen(false)}
          onAddAllToCart={(bulkItems) => {
            const drafts = toQuickDraftsFromBulk(bulkItems);
            setQueuedOrders((prev) => [...prev, ...drafts]);
            setBulkModalOpen(false);
            onShowToast(`تمت إضافة ${drafts.length} طلبات للسلة`);
          }}
          onSubmitAllNow={(bulkItems) => {
            const drafts = toQuickDraftsFromBulk(bulkItems);
            setBulkModalOpen(false);
            void sendOrdersBatch(drafts, false);
          }}
        />
      )}
    </div>
  );
};
