import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Link2,
  MapPin,
  Merge,
  Send,
  ShoppingCart,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { AreaOption, GovernorateOption, NeighborhoodOption } from '../types/logistics';
import { formatCleanNumber } from '../utils/formatters';
import { loadSmartDefaults, saveSmartDefaults } from '../utils/orderStorage';
import {
  BulkParsedOrder,
  cleanStandalonePhone,
  isPositiveId,
  parseBulkWhatsAppOrders,
  WHATSAPP_ORDER_TEMPLATE,
} from '../utils/whatsappParser';
import { VoiceInputButton } from './VoiceInputButton';

export interface BulkOrderFinalItem {
  customerName: string;
  customerPhone: string;
  governorateId: string;
  areaId: string;
  neighborhoodId?: string;
  address: string;
  contentDescription: string;
  quantity: number;
  paymentMethod: 'cod' | 'prepaid';
  codAmount: number;
  notes: string;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
}

interface BulkSmartPasteModalProps {
  governorates: GovernorateOption[];
  areas: AreaOption[];
  neighborhoods?: NeighborhoodOption[];
  neighborhoodsByArea?: Record<string, NeighborhoodOption[]>;
  defaultGovernorateId?: string;
  defaultAreaId?: string;
  currencySymbol: string;
  isSingleMap?: boolean;
  onClose: () => void;
  onAddAllToCart: (items: BulkOrderFinalItem[], keepOpen?: boolean) => void;
  onSubmitAllNow: (items: BulkOrderFinalItem[], keepOpen?: boolean) => void;
}

interface EditableBulkRow {
  localId: string;
  customerName: string;
  customerPhone: string;
  governorateId: string;
  areaId: string;
  neighborhoodId?: string;
  regionMatchedFromText: boolean;
  address: string;
  contentDescription: string;
  quantityInput: string;
  paymentMethod: 'cod' | 'prepaid';
  codInput: string;
  prepaidHint?: boolean;
  notes: string;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
  rawBlock?: string;
}

function toEditableRow(
  parsed: BulkParsedOrder,
  validGovs: GovernorateOption[],
  validAreas: AreaOption[],
  fallbackGovId: string,
  fallbackAreaId: string
): EditableBulkRow {
  const singleGovId = validGovs.length === 1 ? validGovs[0].id : '';
  const resolvedGovId = isPositiveId(parsed.governorateId)
    ? parsed.governorateId!
    : isPositiveId(fallbackGovId)
    ? fallbackGovId
    : singleGovId;

  let resolvedAreaId = '';
  const govAreas = resolvedGovId
    ? validAreas.filter((a) => !a.governorateId || a.governorateId === resolvedGovId)
    : validAreas;
  if (isPositiveId(parsed.areaId)) {
    resolvedAreaId = parsed.areaId!;
  } else if (govAreas.length === 1) {
    resolvedAreaId = govAreas[0].id;
  } else if (
    !parsed.regionMatchedFromText &&
    isPositiveId(fallbackAreaId) &&
    govAreas.some((a) => a.id === fallbackAreaId)
  ) {
    resolvedAreaId = fallbackAreaId;
  }

  return {
    localId: parsed.localId,
    customerName: parsed.name || '',
    customerPhone: parsed.phone || '',
    governorateId: resolvedGovId,
    areaId: resolvedAreaId,
    neighborhoodId:
      isPositiveId(parsed.neighborhoodId) && resolvedAreaId === parsed.areaId
        ? parsed.neighborhoodId
        : '',
    regionMatchedFromText: Boolean(parsed.regionMatchedFromText),
    address: parsed.address || '',
    contentDescription: parsed.contentDescription || '',
    quantityInput: String(Math.max(1, parsed.quantity || 1)),
    paymentMethod: parsed.paymentMethod || 'cod',
    codInput:
      parsed.paymentMethod === 'prepaid'
        ? '0'
        : parsed.codAmount !== undefined
        ? String(parsed.codAmount)
        : '',
    prepaidHint: Boolean(parsed.prepaidHint),
    notes: parsed.notes || '',
    mapsUrl: parsed.mapsUrl,
    lat: parsed.lat,
    lng: parsed.lng,
    rawBlock: parsed.rawBlock,
  };
}

function mergeTwoRows(prev: EditableBulkRow, curr: EditableBulkRow): EditableBulkRow {
  const prevPhone = cleanStandalonePhone(prev.customerPhone).replace(/\D/g, '');
  const currPhone = cleanStandalonePhone(curr.customerPhone).replace(/\D/g, '');
  const mergedPhone = prevPhone.length >= 10 ? prev.customerPhone : curr.customerPhone || prev.customerPhone;

  const noteParts: string[] = [];
  if (prev.notes.trim()) noteParts.push(prev.notes.trim());
  if (curr.notes.trim() && !prev.notes.includes(curr.notes.trim())) {
    noteParts.push(curr.notes.trim());
  }
  if (
    prevPhone.length >= 10 &&
    currPhone.length >= 10 &&
    currPhone !== prevPhone &&
    !noteParts.join(' ').includes(currPhone)
  ) {
    noteParts.push(`هاتف بديل: ${currPhone}`);
  }

  const joinUnique = (a: string, b: string, sep = '، ') => {
    const ta = a.trim();
    const tb = b.trim();
    if (!ta) return tb;
    if (!tb) return ta;
    if (ta.includes(tb)) return ta;
    if (tb.includes(ta)) return tb;
    return `${ta}${sep}${tb}`;
  };

  const prevQty = Math.max(1, parseInt(prev.quantityInput || '1', 10) || 1);
  const currQty = Math.max(1, parseInt(curr.quantityInput || '1', 10) || 1);

  const prevCod = parseFloat(prev.codInput.replace(/[^\d.]/g, '') || '0') || 0;
  const currCod = parseFloat(curr.codInput.replace(/[^\d.]/g, '') || '0') || 0;
  const mergedCodInput = prevCod > 0 ? prev.codInput : currCod > 0 ? curr.codInput : prev.codInput;

  const mergedGovId = isPositiveId(prev.governorateId) ? prev.governorateId : curr.governorateId;
  const mergedAreaId = isPositiveId(prev.areaId) ? prev.areaId : curr.areaId;
  const mergedNeighborhoodId =
    mergedAreaId === prev.areaId && isPositiveId(prev.neighborhoodId)
      ? prev.neighborhoodId
      : mergedAreaId === curr.areaId && isPositiveId(curr.neighborhoodId)
      ? curr.neighborhoodId
      : '';

  return {
    ...prev,
    customerName: prev.customerName.trim() || curr.customerName.trim(),
    customerPhone: mergedPhone,
    governorateId: mergedGovId,
    areaId: mergedAreaId,
    neighborhoodId: mergedNeighborhoodId,
    regionMatchedFromText: prev.regionMatchedFromText || curr.regionMatchedFromText,
    address: joinUnique(prev.address, curr.address),
    contentDescription: joinUnique(prev.contentDescription, curr.contentDescription, ' + '),
    quantityInput: String(Math.min(500, prevQty + currQty)),
    paymentMethod: prev.paymentMethod === 'prepaid' || curr.paymentMethod === 'prepaid' ? 'prepaid' : 'cod',
    codInput:
      prev.paymentMethod === 'prepaid' || curr.paymentMethod === 'prepaid' ? '0' : mergedCodInput,
    prepaidHint: Boolean(prev.prepaidHint || curr.prepaidHint),
    notes: noteParts.join(' | '),
    mapsUrl: prev.mapsUrl || curr.mapsUrl,
    lat: prev.lat ?? curr.lat,
    lng: prev.lng ?? curr.lng,
    rawBlock: [prev.rawBlock, curr.rawBlock].filter(Boolean).join('\n'),
  };
}

export const BulkSmartPasteModal: React.FC<BulkSmartPasteModalProps> = ({
  governorates,
  areas,
  neighborhoods = [],
  neighborhoodsByArea = {},
  defaultGovernorateId = '',
  defaultAreaId = '',
  currencySymbol,
  isSingleMap = false,
  onClose,
  onAddAllToCart,
  onSubmitAllNow,
}) => {
  const validGovernorates = useMemo(
    () => governorates.filter((g) => isPositiveId(g.id)),
    [governorates]
  );
  const validAreas = useMemo(() => {
    const govIds = new Set(validGovernorates.map((g) => g.id));
    return areas.filter(
      (a) => isPositiveId(a.id) && (!a.governorateId || govIds.size === 0 || govIds.has(a.governorateId))
    );
  }, [areas, validGovernorates]);

  const savedDefaults = useMemo(() => loadSmartDefaults(), []);

  const [bulkGovId, setBulkGovId] = useState<string>(() => {
    if (isPositiveId(defaultGovernorateId) && validGovernorates.some((g) => g.id === defaultGovernorateId)) {
      return defaultGovernorateId;
    }
    if (
      isPositiveId(savedDefaults.governorateId) &&
      validGovernorates.some((g) => g.id === savedDefaults.governorateId)
    ) {
      return savedDefaults.governorateId!;
    }
    if (validGovernorates.length === 1) {
      return validGovernorates[0].id;
    }
    return '';
  });

  const [bulkAreaId, setBulkAreaId] = useState<string>(() => {
    if (isPositiveId(defaultAreaId) && validAreas.some((a) => a.id === defaultAreaId)) {
      return defaultAreaId;
    }
    if (isPositiveId(savedDefaults.areaId) && validAreas.some((a) => a.id === savedDefaults.areaId)) {
      return savedDefaults.areaId!;
    }
    const targetGovId =
      isPositiveId(defaultGovernorateId) && validGovernorates.some((g) => g.id === defaultGovernorateId)
        ? defaultGovernorateId
        : validGovernorates.length === 1
        ? validGovernorates[0].id
        : '';
    if (targetGovId) {
      const govAreas = validAreas.filter((a) => !a.governorateId || a.governorateId === targetGovId);
      if (govAreas.length === 1) return govAreas[0].id;
    }
    return '';
  });

  // Auto-select single governorate and single area if loaded asynchronously or changed
  useEffect(() => {
    if (validGovernorates.length === 1 && bulkGovId !== validGovernorates[0].id) {
      setBulkGovId(validGovernorates[0].id);
    }
  }, [validGovernorates, bulkGovId]);

  useEffect(() => {
    if (!isPositiveId(bulkGovId)) return;
    const govAreas = validAreas.filter((a) => !a.governorateId || a.governorateId === bulkGovId);
    if (govAreas.length === 1 && bulkAreaId !== govAreas[0].id) {
      setBulkAreaId(govAreas[0].id);
    }
  }, [validAreas, bulkGovId, bulkAreaId]);

  const [rawText, setRawText] = useState('');
  const [rows, setRows] = useState<EditableBulkRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);
  const [actionStatusBanner, setActionStatusBanner] = useState<string | null>(null);
  const [templateCopied, setTemplateCopied] = useState(false);

  const bulkAreaOptions = useMemo(() => {
    if (!bulkGovId) return validAreas;
    return validAreas.filter((a) => !a.governorateId || a.governorateId === bulkGovId);
  }, [validAreas, bulkGovId]);

  const getNeighborhoodsForArea = (targetAreaId: string): NeighborhoodOption[] => {
    if (!isSingleMap || !isPositiveId(targetAreaId)) return [];
    const key = String(targetAreaId).trim();
    const mapped = neighborhoodsByArea[key];
    if (Array.isArray(mapped) && mapped.length > 0) {
      return mapped.filter((n) => isPositiveId(n.id));
    }
    return neighborhoods.filter(
      (n) => isPositiveId(n.id) && String(n.areaId).trim() === key
    );
  };

  const runAnalysis = (textToParse: string) => {
    const parsed = parseBulkWhatsAppOrders(
      textToParse,
      validGovernorates,
      validAreas,
      isSingleMap ? neighborhoods : [],
      isSingleMap ? neighborhoodsByArea : {}
    );
    if (parsed.length === 0) {
      setParseError('لم يتم العثور على طلبات واضحة للتحليل');
      return;
    }
    setParseError(null);
    setActionStatusBanner(null);
    setRows(
      parsed.map((p) =>
        toEditableRow(p, validGovernorates, validAreas, bulkGovId, bulkAreaId)
      )
    );
  };

  const handleAnalyze = () => {
    setAppliedBanner(null);
    setActionStatusBanner(null);
    if (!rawText.trim()) {
      setParseError('الصق رسالة واحدة أو عدة أوردرات أولاً');
      return;
    }
    runAnalysis(rawText);
  };

  const handleCopyTemplate = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(WHATSAPP_ORDER_TEMPLATE);
      } else {
        const el = document.createElement('textarea');
        el.value = WHATSAPP_ORDER_TEMPLATE;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setTemplateCopied(true);
      setParseError(null);
      window.setTimeout(() => setTemplateCopied(false), 2200);
    } catch {
      setParseError('تعذر النسخ التلقائي — يمكنك نسخ القالب يدوياً');
    }
  };

  const handlePasteFromClipboard = async () => {
    setAppliedBanner(null);
    setActionStatusBanner(null);
    try {
      const text = await navigator.clipboard?.readText();
      if (text && text.trim()) {
        setRawText(text);
        runAnalysis(text);
      }
    } catch {
      setParseError('تعذر القراءة من الحافظة تلقائياً — الصق النص في المربع أدناه');
    }
  };

  const handleApplyRegionToAll = () => {
    if (!isPositiveId(bulkGovId)) {
      setParseError('اختر المحافظة الافتراضية من باقتك أولاً');
      return;
    }
    saveSmartDefaults({
      governorateId: bulkGovId,
      areaId: isPositiveId(bulkAreaId) ? bulkAreaId : undefined,
    });
    setRows((prev) =>
      prev.map((row) => {
        const nextAreaId = isPositiveId(bulkAreaId)
          ? bulkAreaId
          : row.governorateId === bulkGovId
          ? row.areaId
          : '';
        return {
          ...row,
          governorateId: bulkGovId,
          areaId: nextAreaId,
          neighborhoodId: nextAreaId === row.areaId ? row.neighborhoodId : '',
          regionMatchedFromText: true,
        };
      })
    );
    setParseError(null);
    const govName = validGovernorates.find((g) => g.id === bulkGovId)?.name || '';
    const areaName = validAreas.find((a) => a.id === bulkAreaId)?.name || '';
    setAppliedBanner(
      `تم تطبيق (${[govName, areaName].filter(Boolean).join(' - ')}) على ${rows.length} طلب`
    );
  };

  const handleApplyRegionToMissing = () => {
    if (!isPositiveId(bulkGovId)) {
      setParseError('اختر المحافظة الافتراضية من باقتك أولاً');
      return;
    }
    saveSmartDefaults({
      governorateId: bulkGovId,
      areaId: isPositiveId(bulkAreaId) ? bulkAreaId : undefined,
    });
    let updatedCount = 0;
    setRows((prev) =>
      prev.map((row) => {
        const hasGov = isPositiveId(row.governorateId);
        const govAreas = hasGov
          ? validAreas.filter((a) => !a.governorateId || a.governorateId === row.governorateId)
          : [];
        const needsGov = !hasGov;
        const needsArea = hasGov && govAreas.length > 0 && !isPositiveId(row.areaId);
        if (!needsGov && !needsArea) return row;
        updatedCount += 1;
        const nextGov = needsGov ? bulkGovId : row.governorateId;
        const canApplyArea =
          isPositiveId(bulkAreaId) &&
          validAreas.some((a) => a.id === bulkAreaId && (!a.governorateId || a.governorateId === nextGov));
        const nextAreaId =
          needsArea || needsGov ? (canApplyArea ? bulkAreaId : row.areaId) : row.areaId;
        return {
          ...row,
          governorateId: nextGov,
          areaId: nextAreaId,
          neighborhoodId: nextAreaId === row.areaId ? row.neighborhoodId : '',
          regionMatchedFromText: true,
        };
      })
    );
    setParseError(null);
    const govName = validGovernorates.find((g) => g.id === bulkGovId)?.name || '';
    const areaName = validAreas.find((a) => a.id === bulkAreaId)?.name || '';
    setAppliedBanner(
      updatedCount > 0
        ? `تم تطبيق (${[govName, areaName].filter(Boolean).join(' - ')}) على ${updatedCount} طلب ناقص فقط`
        : 'جميع الطلبات بها محافظة ومنطقة بالفعل — لم يتغير أي طلب مكتمل'
    );
  };

  const updateRow = (localId: string, patch: Partial<EditableBulkRow>) => {
    setRows((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, ...patch } : row))
    );
  };

  const removeRow = (localId: string) => {
    setRows((prev) => prev.filter((row) => row.localId !== localId));
  };

  const mergeRowWithPrevious = (idx: number) => {
    if (idx <= 0) return;
    setRows((prev) => {
      if (idx >= prev.length) return prev;
      const merged = mergeTwoRows(prev[idx - 1], prev[idx]);
      const next = [...prev];
      next[idx - 1] = merged;
      next.splice(idx, 1);
      return next;
    });
    setActionStatusBanner('تم دمج البطاقة مع الطلب الأعلى بنجاح');
  };

  const analyzed = useMemo(() => {
    let incompleteCount = 0;
    let readyCount = 0;
    let totalCod = 0;
    const flags = rows.map((row) => {
      const cleanPhone = cleanStandalonePhone(row.customerPhone).replace(/\D/g, '');
      const missingPhone = cleanPhone.length < 10;
      const missingAddress = row.address.trim().length < 3;
      const hasValidGov = isPositiveId(row.governorateId);
      const govHasAreas =
        hasValidGov &&
        validAreas.some((a) => !a.governorateId || a.governorateId === row.governorateId);
      const missingGov = !hasValidGov;
      const missingArea = isSingleMap
        ? govHasAreas && !isPositiveId(row.areaId)
        : !row.regionMatchedFromText && govHasAreas && !isPositiveId(row.areaId);
      const missingRegion = missingGov || missingArea;
      const cod =
        row.paymentMethod === 'prepaid'
          ? 0
          : Math.max(0, parseFloat(row.codInput.replace(/[^\d.]/g, '') || '0') || 0);
      const missingAmount = isSingleMap && row.paymentMethod === 'cod' && cod <= 0;
      const isIncomplete = missingPhone || missingAddress || missingRegion || missingAmount;
      const qty = Math.max(1, parseInt(row.quantityInput || '1', 10) || 1);
      if (isIncomplete) {
        incompleteCount += 1;
      } else {
        readyCount += 1;
      }
      totalCod += cod;
      const trimmedName = row.customerName.trim();
      const needsNameReview = !trimmedName || trimmedName === 'عميل';
      return {
        missingPhone,
        missingAddress,
        missingGov,
        missingArea,
        missingRegion,
        missingAmount,
        needsNameReview,
        isIncomplete,
        qty,
        cod,
        cleanPhone,
      };
    });
    return { incompleteCount, readyCount, totalCod, flags };
  }, [rows, validAreas, isSingleMap]);

  const toFinalItem = (row: EditableBulkRow, flag: (typeof analyzed.flags)[number]): BulkOrderFinalItem => ({
    customerName: row.customerName.trim() || 'عميل',
    customerPhone: flag.cleanPhone,
    governorateId: row.governorateId,
    areaId: isPositiveId(row.areaId) ? row.areaId : '',
    neighborhoodId: isPositiveId(row.neighborhoodId) ? row.neighborhoodId : undefined,
    address: row.address.trim(),
    contentDescription: row.contentDescription.trim(),
    quantity: flag.qty,
    paymentMethod: row.paymentMethod,
    codAmount: flag.cod,
    notes: row.notes.trim(),
    mapsUrl: row.mapsUrl,
    lat: row.lat,
    lng: row.lng,
  });

  const buildFinalItems = (): BulkOrderFinalItem[] | null => {
    if (rows.length === 0) return null;
    if (analyzed.incompleteCount > 0) {
      setParseError(
        `يوجد ${analyzed.incompleteCount} طلب غير مكتمل — أكمل الموبايل أو العنوان أو اختر المحافظة/المنطقة من باقتك أولاً`
      );
      return null;
    }
    setParseError(null);
    return rows.map((row, i) => toFinalItem(row, analyzed.flags[i]));
  };

  const handleSingleMapReadyAction = (mode: 'submit' | 'cart') => {
    const readyItems: BulkOrderFinalItem[] = [];
    const remainingRows: EditableBulkRow[] = [];
    rows.forEach((row, i) => {
      const flag = analyzed.flags[i];
      if (!flag.isIncomplete) {
        readyItems.push(toFinalItem(row, flag));
      } else {
        remainingRows.push(row);
      }
    });

    if (readyItems.length === 0) {
      setParseError(
        'لا توجد طلبات جاهزة للإرسال بعد — أكمل الحقول المظللة بالأصفر (محافظة / منطقة / موبايل / عنوان / مبلغ) أولاً'
      );
      return;
    }

    setParseError(null);
    const keepOpen = remainingRows.length > 0;
    if (mode === 'submit') {
      onSubmitAllNow(readyItems, keepOpen);
    } else {
      onAddAllToCart(readyItems, keepOpen);
    }

    if (keepOpen) {
      setRows(remainingRows);
      setActionStatusBanner(
        mode === 'submit'
          ? `تم إرسال ${readyItems.length} طلب جاهز وتبقّى ${remainingRows.length} طلب للمراجعة قبل الإرسال`
          : `تمت إضافة ${readyItems.length} طلب جاهز للسلة وتبقّى ${remainingRows.length} طلب للمراجعة`
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4">
      <div className="w-full sm:max-w-3xl max-h-[92vh] bg-surface-container rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden text-right border border-outline-variant/20">
        {/* Header */}
        <div className="px-3.5 sm:px-4 py-3 border-b border-outline-variant/15 flex items-center justify-between gap-2.5 shrink-0 bg-surface-container-low">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-on-surface leading-snug">
                لصق قائمة واتساب متعددة
              </h2>
              <p className="text-[11px] text-on-surface-variant leading-snug">
                مطابقة تلقائية مع محافظات ومناطق باقتك فقط · مجاني بالكامل داخل المتصفح
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-9 h-9 rounded-xl bg-surface-container-high hover:bg-surface-bright text-on-surface-variant flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
          {/* Default Package Region Quick Bar */}
          {validGovernorates.length > 0 && (
            <div className="rounded-xl bg-surface-container-low border border-outline-variant/20 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-bold text-on-surface">
                <span className="flex items-center gap-1.5 min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-secondary shrink-0" />
                  <span>المحافظة والمنطقة الافتراضية (من باقتك)</span>
                </span>
                {validGovernorates.length === 1 && (
                  <span className="text-[10px] font-semibold text-secondary">
                    تم التحديد تلقائياً
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={bulkGovId}
                  onChange={(e) => {
                    const nextGov = e.target.value;
                    setBulkGovId(nextGov);
                    setBulkAreaId('');
                    saveSmartDefaults({
                      governorateId: isPositiveId(nextGov) ? nextGov : undefined,
                      areaId: undefined,
                    });
                  }}
                  className="h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none text-right w-full min-w-0"
                >
                  <option value="">اختر المحافظة...</option>
                  {validGovernorates.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <select
                  value={bulkAreaId}
                  onChange={(e) => {
                    const nextArea = e.target.value;
                    setBulkAreaId(nextArea);
                    if (isPositiveId(bulkGovId)) {
                      saveSmartDefaults({
                        governorateId: bulkGovId,
                        areaId: isPositiveId(nextArea) ? nextArea : undefined,
                      });
                    }
                  }}
                  className="h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none text-right w-full min-w-0"
                >
                  <option value="">اختر المنطقة...</option>
                  {bulkAreaOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className={`grid gap-2 ${isSingleMap ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                {isSingleMap && (
                  <button
                    type="button"
                    onClick={handleApplyRegionToMissing}
                    disabled={rows.length === 0 || !isPositiveId(bulkGovId)}
                    className="h-9 px-3 rounded-lg bg-secondary text-on-secondary text-xs font-bold transition-opacity hover:opacity-95 disabled:opacity-45"
                  >
                    تطبيق على الناقص فقط
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleApplyRegionToAll}
                  disabled={rows.length === 0 || !isPositiveId(bulkGovId)}
                  className="h-9 px-3 rounded-lg bg-secondary/20 hover:bg-secondary/30 text-secondary text-xs font-bold transition-colors disabled:opacity-45"
                >
                  تطبيق على الكل
                </button>
              </div>
              {appliedBanner && (
                <p className="text-[11px] font-semibold text-secondary leading-snug">{appliedBanner}</p>
              )}
            </div>
          )}

          {/* Input box */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-on-surface">نص الرسائل المنسوخة</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {isSingleMap && (
                  <button
                    type="button"
                    onClick={() => void handleCopyTemplate()}
                    className="px-2.5 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface text-[11px] font-bold flex items-center gap-1 transition-colors"
                  >
                    {templateCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-secondary shrink-0" />
                        <span className="text-secondary">تم نسخ القالب</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span>نسخ قالب واتساب جاهز</span>
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handlePasteFromClipboard()}
                  className="px-2.5 py-1.5 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary text-[11px] font-bold flex items-center gap-1 transition-colors"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                  <span>لصق وتحليل تلقائي</span>
                </button>
              </div>
            </div>
            {isSingleMap && (
              <p className="text-[11px] text-on-surface-variant leading-snug">
                يفضل وضع <span dir="ltr" className="font-telemetry font-bold text-on-surface">---</span> بين كل أوردر وآخر (أو الصق الرسائل كما هي وسيتم فصلها تلقائياً برقم الموبايل).
              </p>
            )}
            <div className="flex items-start gap-2">
              <textarea
                rows={rows.length > 0 ? 3 : 5}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={
                  'مثال:\nأحمد علي 01012345678 مدينة نصر شارع عباس العقاد عمارة 5 - تيشيرت عدد 2 - 450 ج\n---\nسارة محمود 01234567890 العاشر من رمضان مجاورة 3 - 2 برجر + 1 بطاطس - 350 ج'
                }
                className="flex-1 min-w-0 rounded-xl bg-surface-container-lowest text-on-surface text-xs p-3 outline-none focus:ring-2 focus:ring-primary/40 placeholder:text-outline resize-y text-right leading-relaxed"
              />
              <VoiceInputButton
                fieldKey="bulk-raw-text"
                value={rawText}
                onValueChange={setRawText}
                label="إملاء قائمة الطلبات"
              />
            </div>
            <button
              type="button"
              onClick={handleAnalyze}
              className="w-full h-10 rounded-xl bg-primary text-on-primary text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{rows.length > 0 ? 'إعادة تحليل القائمة' : 'تحليل القائمة محلياً الآن'}</span>
            </button>
          </div>

          {actionStatusBanner && (
            <div className="rounded-xl bg-secondary/15 border border-secondary/35 px-3 py-2 text-xs font-semibold text-secondary flex items-start gap-2 leading-snug">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{actionStatusBanner}</span>
            </div>
          )}

          {parseError && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-300 flex items-start gap-2 leading-snug">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Parsed Editable Cards */}
          {rows.length > 0 && (
            <div className="space-y-2.5">
              {isSingleMap ? (
                <div className="rounded-xl bg-surface-container-low border border-outline-variant/20 px-3 py-2.5 space-y-1">
                  <p className="text-xs font-bold text-on-surface leading-relaxed">
                    <span>تم اكتشاف {rows.length} أوردر</span>
                    <span className="mx-1.5 text-outline">•</span>
                    <span className="text-secondary">{analyzed.readyCount} جاهز للإرسال</span>
                    <span className="mx-1.5 text-outline">•</span>
                    <span className={analyzed.incompleteCount > 0 ? 'text-amber-400' : 'text-on-surface-variant'}>
                      {analyzed.incompleteCount} محتاج مراجعة
                    </span>
                  </p>
                  <p className="text-[11px] font-telemetry font-bold text-secondary">
                    إجمالي التحصيل: {formatCleanNumber(analyzed.totalCod)} {currencySymbol}
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-on-surface">
                    تم استخراج {rows.length} طلب
                    {analyzed.incompleteCount > 0 && (
                      <span className="text-amber-400 mr-1.5">
                        ({analyzed.incompleteCount} ناقص)
                      </span>
                    )}
                  </span>
                  <span className="font-telemetry font-bold text-secondary">
                    إجمالي التحصيل: {formatCleanNumber(analyzed.totalCod)} {currencySymbol}
                  </span>
                </div>
              )}

              <div className="space-y-2.5">
                {rows.map((row, idx) => {
                  const flag = analyzed.flags[idx];
                  const isIncomplete = flag.isIncomplete;
                  const rowAreas = row.governorateId
                    ? validAreas.filter(
                        (a) => !a.governorateId || a.governorateId === row.governorateId
                      )
                    : validAreas;

                  const missingParts: string[] = [];
                  if (isSingleMap) {
                    if (flag.missingGov) missingParts.push('محافظة');
                    if (flag.missingArea) missingParts.push('منطقة');
                    if (flag.missingPhone) missingParts.push('موبايل');
                    if (flag.missingAmount) missingParts.push('مبلغ');
                    if (flag.missingAddress) missingParts.push('عنوان');
                  } else {
                    if (flag.missingPhone) missingParts.push('رقم الموبايل');
                    if (flag.missingRegion) missingParts.push('اختر المحافظة/المنطقة من باقتك');
                    if (flag.missingAddress) missingParts.push('العنوان');
                  }

                  return (
                    <div
                      key={row.localId}
                      className={`rounded-xl p-3 border space-y-2 transition-colors ${
                        isIncomplete
                          ? 'bg-amber-500/10 border-amber-500/50'
                          : 'bg-surface-container-low border-outline-variant/20'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold min-w-0 flex-1">
                          <span className="font-telemetry text-secondary shrink-0">#{idx + 1}</span>
                          {isIncomplete ? (
                            <span className="text-amber-300 flex items-center gap-1 text-[11px] leading-snug">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                              <span>
                                {isSingleMap ? `ناقص: ${missingParts.join(' / ')}` : missingParts.join(' · ')}
                              </span>
                            </span>
                          ) : (
                            <span className="text-secondary flex items-center gap-1 text-[11px]">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>جاهز للإرسال</span>
                            </span>
                          )}
                          {row.mapsUrl && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary/15 text-primary text-[10px] font-semibold">
                              <Link2 className="w-3 h-3 shrink-0" />
                              <span>رابط خريطة</span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isSingleMap && idx > 0 && (
                            <button
                              type="button"
                              onClick={() => mergeRowWithPrevious(idx)}
                              className="h-7 px-2 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface text-[10px] font-bold flex items-center gap-1 whitespace-nowrap"
                            >
                              <Merge className="w-3 h-3 text-primary shrink-0" />
                              <span>دمج مع الأعلى</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeRow(row.localId)}
                            aria-label="حذف"
                            className="w-7 h-7 rounded-lg bg-error/10 hover:bg-error/20 text-error flex items-center justify-center shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isSingleMap && row.prepaidHint && (
                        <div className="rounded-lg bg-amber-500/20 border border-amber-400/50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 flex items-start gap-1.5 leading-snug">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-300 mt-0.5" />
                          <span>
                            تم رصد إشارة دفع مسبق/تحويل — راجع طريقة الدفع والمبلغ قبل الإرسال
                          </span>
                        </div>
                      )}

                      {/* Row 1: Name & Phone */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <input
                              type="text"
                              value={row.customerName}
                              onChange={(e) => updateRow(row.localId, { customerName: e.target.value })}
                              placeholder="اسم العميل / المستلم *"
                              className={`h-9 rounded-lg px-2.5 text-xs text-on-surface outline-none text-right flex-1 min-w-0 ${
                                flag.needsNameReview
                                  ? 'bg-amber-500/15 ring-1 ring-amber-400 placeholder:text-amber-300/80'
                                  : 'bg-surface-container-lowest focus:ring-1 focus:ring-primary/50'
                              }`}
                            />
                            <VoiceInputButton
                              fieldKey={`bulk-${row.localId}-name`}
                              size="sm"
                              append={false}
                              value={row.customerName}
                              onValueChange={(val) => updateRow(row.localId, { customerName: val })}
                              label="إملاء اسم المستلم"
                            />
                          </div>
                          {flag.needsNameReview && (
                            <span className="text-[10px] font-semibold text-amber-300 px-1">
                              {row.customerName.trim() === 'عميل'
                                ? 'اسم افتراضي «عميل» — يُفضّل تعديله باسم العميل'
                                : 'سيُرسل باسم «عميل» ما لم تدخل اسم المستلم'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <input
                            type="tel"
                            inputMode="numeric"
                            dir="ltr"
                            value={row.customerPhone}
                            onChange={(e) =>
                              updateRow(row.localId, { customerPhone: e.target.value })
                            }
                            placeholder="01XXXXXXXXX *"
                            className={`h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs font-telemetry text-on-surface outline-none text-left flex-1 min-w-0 ${
                              flag.missingPhone
                                ? 'ring-1 ring-amber-400'
                                : 'focus:ring-1 focus:ring-primary/50'
                            }`}
                          />
                          <VoiceInputButton
                            fieldKey={`bulk-${row.localId}-phone`}
                            size="sm"
                            mode="phone"
                            append={false}
                            value={row.customerPhone}
                            onValueChange={(val) => updateRow(row.localId, { customerPhone: val })}
                            label="إملاء رقم الموبايل"
                          />
                        </div>
                      </div>

                      {/* Row 2: Governorate & Area (strictly from package) */}
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={row.governorateId}
                          onChange={(e) => {
                            const nextGov = e.target.value;
                            updateRow(row.localId, {
                              governorateId: nextGov,
                              areaId: '',
                              neighborhoodId: '',
                              regionMatchedFromText: isPositiveId(nextGov),
                            });
                          }}
                          className={`h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none text-right w-full min-w-0 ${
                            flag.missingGov ? 'ring-1 ring-amber-400' : ''
                          }`}
                        >
                          <option value="">المحافظة *</option>
                          {validGovernorates.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={row.areaId}
                          onChange={(e) => {
                            const nextArea = e.target.value;
                            const parent = validAreas.find((a) => a.id === nextArea)?.governorateId;
                            updateRow(row.localId, {
                              areaId: nextArea,
                              governorateId: parent || row.governorateId,
                              neighborhoodId: '',
                              regionMatchedFromText: isPositiveId(nextArea) || isPositiveId(row.governorateId),
                            });
                          }}
                          className={`h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none text-right w-full min-w-0 ${
                            flag.missingArea ? 'ring-1 ring-amber-400' : ''
                          }`}
                        >
                          <option value="">المنطقة{isSingleMap ? ' *' : ''}</option>
                          {rowAreas.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Optional Neighborhood selector (single_map only when area has neighborhoods) */}
                      {(() => {
                        const rowNeighborhoods = getNeighborhoodsForArea(row.areaId);
                        if (rowNeighborhoods.length === 0) return null;
                        return (
                          <select
                            value={row.neighborhoodId || ''}
                            onChange={(e) =>
                              updateRow(row.localId, { neighborhoodId: e.target.value })
                            }
                            aria-label="الحي / المجاورة"
                            className="w-full h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none focus:ring-1 focus:ring-primary/50 text-right min-w-0"
                          >
                            <option value="">الحي / المجاورة: المنطقة كلها / غير محدد</option>
                            {rowNeighborhoods.map((nb) => (
                              <option key={nb.id} value={nb.id}>
                                {nb.name}
                              </option>
                            ))}
                          </select>
                        );
                      })()}

                      {/* Row 3: Address */}
                      <div className="flex items-center gap-1.5 min-w-0">
                        <input
                          type="text"
                          value={row.address}
                          onChange={(e) => updateRow(row.localId, { address: e.target.value })}
                          placeholder="العنوان التفصيلي / العلامة المميزة *"
                          className={`flex-1 h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs text-on-surface outline-none text-right min-w-0 ${
                            flag.missingAddress
                              ? 'ring-1 ring-amber-400'
                              : 'focus:ring-1 focus:ring-primary/50'
                          }`}
                        />
                        <VoiceInputButton
                          fieldKey={`bulk-${row.localId}-address`}
                          size="sm"
                          value={row.address}
                          onValueChange={(val) => updateRow(row.localId, { address: val })}
                          label="إملاء العنوان التفصيلي"
                        />
                      </div>

                      {/* Row 4: Content + Quantity + COD/Prepaid */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-5 flex items-center gap-1.5 min-w-0">
                          <input
                            type="text"
                            value={row.contentDescription}
                            onChange={(e) =>
                              updateRow(row.localId, { contentDescription: e.target.value })
                            }
                            placeholder="محتوى الطلب"
                            className="flex-1 h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs text-on-surface outline-none focus:ring-1 focus:ring-primary/50 text-right min-w-0"
                          />
                          <VoiceInputButton
                            fieldKey={`bulk-${row.localId}-content`}
                            size="sm"
                            value={row.contentDescription}
                            onValueChange={(val) =>
                              updateRow(row.localId, { contentDescription: val })
                            }
                            label="إملاء محتوى الطلب"
                          />
                        </div>
                        <div className="sm:col-span-2 flex items-center gap-1 bg-surface-container-lowest rounded-lg px-2 h-9 min-w-0">
                          <span className="text-[10px] text-on-surface-variant shrink-0">عدد</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min="1"
                            max="500"
                            value={row.quantityInput}
                            onChange={(e) =>
                              updateRow(row.localId, { quantityInput: e.target.value })
                            }
                            aria-label="العدد"
                            className="w-full min-w-0 bg-transparent text-xs font-telemetry font-bold text-on-surface outline-none text-center"
                          />
                        </div>
                        <div className="sm:col-span-5 flex items-center gap-1.5 min-w-0">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            disabled={row.paymentMethod === 'prepaid'}
                            value={row.paymentMethod === 'prepaid' ? '0' : row.codInput}
                            onChange={(e) =>
                              updateRow(row.localId, {
                                paymentMethod: 'cod',
                                codInput: e.target.value,
                              })
                            }
                            placeholder={`السعر (${currencySymbol})`}
                            className={`flex-1 min-w-0 h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs font-telemetry font-bold text-on-surface outline-none text-left disabled:opacity-55 ${
                              flag.missingAmount ? 'ring-1 ring-amber-400' : ''
                            }`}
                          />
                          <VoiceInputButton
                            fieldKey={`bulk-${row.localId}-price`}
                            size="sm"
                            mode="number"
                            append={false}
                            disabled={row.paymentMethod === 'prepaid'}
                            value={row.codInput}
                            onValueChange={(val) =>
                              updateRow(row.localId, {
                                paymentMethod: 'cod',
                                codInput: val,
                              })
                            }
                            label="إملاء السعر"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.localId, {
                                paymentMethod:
                                  row.paymentMethod === 'prepaid' ? 'cod' : 'prepaid',
                                codInput: row.paymentMethod === 'prepaid' ? '' : '0',
                              })
                            }
                            className={`h-9 px-2 rounded-lg text-[10px] font-bold shrink-0 ${
                              row.paymentMethod === 'prepaid'
                                ? 'bg-primary text-on-primary'
                                : 'bg-surface-container-high text-on-surface-variant'
                            }`}
                          >
                            {row.paymentMethod === 'prepaid' ? 'مدفوع ✓' : 'مدفوع؟'}
                          </button>
                        </div>
                      </div>

                      {/* Row 5: Notes */}
                      <div className="flex items-center gap-1.5 min-w-0">
                        <input
                          type="text"
                          value={row.notes}
                          onChange={(e) => updateRow(row.localId, { notes: e.target.value })}
                          placeholder="ملاحظات للمندوب (مثال: لو مقفول واتساب، قبل المغرب...)"
                          className="flex-1 h-8 bg-surface-container-lowest rounded-lg px-2.5 text-[11px] text-on-surface outline-none focus:ring-1 focus:ring-primary/50 text-right min-w-0"
                        />
                        <VoiceInputButton
                          fieldKey={`bulk-${row.localId}-notes`}
                          size="sm"
                          value={row.notes}
                          onValueChange={(val) => updateRow(row.localId, { notes: val })}
                          label="إملاء ملاحظات للمندوب"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {rows.length > 0 && (
          <div className="p-3 sm:p-3.5 border-t border-outline-variant/15 bg-surface-container-low flex flex-col sm:flex-row gap-2 shrink-0">
            {isSingleMap ? (
              <>
                <button
                  type="button"
                  disabled={analyzed.readyCount === 0}
                  onClick={() => handleSingleMapReadyAction('cart')}
                  className="h-11 px-3.5 rounded-xl bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-bold flex items-center justify-center gap-1.5 sm:flex-1 disabled:opacity-45"
                >
                  <ShoppingCart className="w-4 h-4 text-primary shrink-0" />
                  <span>إضافة الجاهز للسلة ({analyzed.readyCount})</span>
                </button>
                <button
                  type="button"
                  disabled={analyzed.readyCount === 0}
                  onClick={() => handleSingleMapReadyAction('submit')}
                  className="h-11 px-3.5 rounded-xl bg-secondary text-on-secondary text-xs font-bold flex items-center justify-center gap-1.5 shadow-md hover:opacity-95 sm:flex-[1.3] disabled:opacity-45"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span>اطلب مندوب دليفري الآن ({analyzed.readyCount})</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const items = buildFinalItems();
                    if (items) onAddAllToCart(items);
                  }}
                  className="h-11 px-4 rounded-xl bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-bold flex items-center justify-center gap-1.5 sm:flex-1"
                >
                  <ShoppingCart className="w-4 h-4 text-primary shrink-0" />
                  <span>إضافة الكل للسلة ({rows.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const items = buildFinalItems();
                    if (items) onSubmitAllNow(items);
                  }}
                  className="h-11 px-4 rounded-xl bg-secondary text-on-secondary text-xs font-bold flex items-center justify-center gap-1.5 shadow-md hover:opacity-95 sm:flex-[1.2]"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span>إرسال الجميع فوراً ({rows.length})</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
