import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Link2,
  MapPin,
  Send,
  ShoppingCart,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { AreaOption, GovernorateOption } from '../types/logistics';
import { formatCleanNumber } from '../utils/formatters';
import { loadSmartDefaults, saveSmartDefaults } from '../utils/orderStorage';
import {
  BulkParsedOrder,
  cleanStandalonePhone,
  isPositiveId,
  parseBulkWhatsAppOrders,
} from '../utils/whatsappParser';

export interface BulkOrderFinalItem {
  customerName: string;
  customerPhone: string;
  governorateId: string;
  areaId: string;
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
  defaultGovernorateId?: string;
  defaultAreaId?: string;
  currencySymbol: string;
  onClose: () => void;
  onAddAllToCart: (items: BulkOrderFinalItem[]) => void;
  onSubmitAllNow: (items: BulkOrderFinalItem[]) => void;
}

interface EditableBulkRow {
  localId: string;
  customerName: string;
  customerPhone: string;
  governorateId: string;
  areaId: string;
  regionMatchedFromText: boolean;
  address: string;
  contentDescription: string;
  quantityInput: string;
  paymentMethod: 'cod' | 'prepaid';
  codInput: string;
  notes: string;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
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
    notes: parsed.notes || '',
    mapsUrl: parsed.mapsUrl,
    lat: parsed.lat,
    lng: parsed.lng,
  };
}

export const BulkSmartPasteModal: React.FC<BulkSmartPasteModalProps> = ({
  governorates,
  areas,
  defaultGovernorateId = '',
  defaultAreaId = '',
  currencySymbol,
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

  const bulkAreaOptions = useMemo(() => {
    if (!bulkGovId) return validAreas;
    return validAreas.filter((a) => !a.governorateId || a.governorateId === bulkGovId);
  }, [validAreas, bulkGovId]);

  const runAnalysis = (textToParse: string) => {
    const parsed = parseBulkWhatsAppOrders(textToParse, validGovernorates, validAreas);
    if (parsed.length === 0) {
      setParseError('لم يتم العثور على طلبات واضحة للتحليل');
      return;
    }
    setParseError(null);
    setRows(
      parsed.map((p) =>
        toEditableRow(p, validGovernorates, validAreas, bulkGovId, bulkAreaId)
      )
    );
  };

  const handleAnalyze = () => {
    setAppliedBanner(null);
    if (!rawText.trim()) {
      setParseError('الصق رسالة واحدة أو عدة أوردرات أولاً');
      return;
    }
    runAnalysis(rawText);
  };

  const handlePasteFromClipboard = async () => {
    setAppliedBanner(null);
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
      prev.map((row) => ({
        ...row,
        governorateId: bulkGovId,
        areaId: isPositiveId(bulkAreaId) ? bulkAreaId : row.governorateId === bulkGovId ? row.areaId : '',
        regionMatchedFromText: true,
      }))
    );
    setParseError(null);
    const govName = validGovernorates.find((g) => g.id === bulkGovId)?.name || '';
    const areaName = validAreas.find((a) => a.id === bulkAreaId)?.name || '';
    setAppliedBanner(
      `تم تطبيق (${[govName, areaName].filter(Boolean).join(' - ')}) على ${rows.length} طلب`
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

  const analyzed = useMemo(() => {
    let incompleteCount = 0;
    let totalCod = 0;
    const flags = rows.map((row) => {
      const cleanPhone = cleanStandalonePhone(row.customerPhone).replace(/\D/g, '');
      const missingPhone = cleanPhone.length < 10;
      const missingAddress = row.address.trim().length < 3;
      const hasValidGov = isPositiveId(row.governorateId);
      const govHasAreas =
        hasValidGov &&
        validAreas.some((a) => !a.governorateId || a.governorateId === row.governorateId);
      const missingRegion =
        !hasValidGov ||
        (!row.regionMatchedFromText && govHasAreas && !isPositiveId(row.areaId));
      const qty = Math.max(1, parseInt(row.quantityInput || '1', 10) || 1);
      if (missingPhone || missingAddress || missingRegion) incompleteCount += 1;
      const cod =
        row.paymentMethod === 'prepaid'
          ? 0
          : Math.max(0, parseFloat(row.codInput.replace(/[^\d.]/g, '') || '0') || 0);
      totalCod += cod;
      return { missingPhone, missingAddress, missingRegion, qty, cod, cleanPhone };
    });
    return { incompleteCount, totalCod, flags };
  }, [rows, validAreas]);

  const buildFinalItems = (): BulkOrderFinalItem[] | null => {
    if (rows.length === 0) return null;
    if (analyzed.incompleteCount > 0) {
      setParseError(
        `يوجد ${analyzed.incompleteCount} طلب غير مكتمل — أكمل الموبايل أو العنوان أو اختر المحافظة/المنطقة من باقتك أولاً`
      );
      return null;
    }
    setParseError(null);
    return rows.map((row, i) => {
      const flag = analyzed.flags[i];
      const baseContent = row.contentDescription.trim();
      return {
        customerName: row.customerName.trim() || 'عميل',
        customerPhone: flag.cleanPhone,
        governorateId: row.governorateId,
        areaId: isPositiveId(row.areaId) ? row.areaId : '',
        address: row.address.trim(),
        contentDescription: baseContent,
        quantity: flag.qty,
        paymentMethod: row.paymentMethod,
        codAmount: flag.cod,
        notes: row.notes.trim(),
        mapsUrl: row.mapsUrl,
        lat: row.lat,
        lng: row.lng,
      };
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4">
      <div className="w-full sm:max-w-3xl max-h-[92vh] bg-surface-container rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden text-right border border-outline-variant/20">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-outline-variant/15 flex items-center justify-between gap-3 shrink-0 bg-surface-container-low">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-on-surface truncate">
                لصق قائمة واتساب متعددة
              </h2>
              <p className="text-[11px] text-on-surface-variant truncate">
                مطابقة تلقائية مع محافظات ومناطق باقتك فقط · استخراج الاسم والعدد والسعر والملاحظات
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
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Default Package Region Quick Bar */}
          {validGovernorates.length > 0 && (
            <div className="rounded-xl bg-surface-container-low border border-outline-variant/20 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-on-surface">
                <span className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-secondary" />
                  <span>المحافظة والمنطقة الافتراضية (من باقتك)</span>
                </span>
                {validGovernorates.length === 1 && (
                  <span className="text-[10px] font-semibold text-secondary">
                    تم التحديد تلقائياً
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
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
                  className="sm:col-span-4 h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none text-right"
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
                  className="sm:col-span-4 h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none text-right"
                >
                  <option value="">اختر المنطقة (اختياري)...</option>
                  {bulkAreaOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleApplyRegionToAll}
                  disabled={rows.length === 0 || !isPositiveId(bulkGovId)}
                  className="sm:col-span-4 h-9 px-3 rounded-lg bg-secondary/20 hover:bg-secondary/30 text-secondary text-xs font-bold transition-colors disabled:opacity-45 whitespace-nowrap"
                >
                  تطبيق على الكل
                </button>
              </div>
              {appliedBanner && (
                <p className="text-[11px] font-semibold text-secondary">{appliedBanner}</p>
              )}
            </div>
          )}

          {/* Input box */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-on-surface">نص الرسائل المنسوخة</span>
              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                className="px-3 py-1.5 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>لصق وتحليل تلقائي</span>
              </button>
            </div>
            <textarea
              rows={rows.length > 0 ? 3 : 5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={
                'مثال:\nأحمد علي 01012345678 مدينة نصر شارع عباس العقاد عمارة 5 - تيشيرت عدد 2 - 450 ج - لو مقفول واتساب\nسارة محمود 01234567890 العاشر من رمضان مجاورة 3 - شنطة - 350 ج'
              }
              className="w-full rounded-xl bg-surface-container-lowest text-on-surface text-xs p-3 outline-none focus:ring-2 focus:ring-primary/40 placeholder:text-outline resize-y text-right leading-relaxed"
            />
            <button
              type="button"
              onClick={handleAnalyze}
              className="w-full h-10 rounded-xl bg-primary text-on-primary text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity"
            >
              <Sparkles className="w-4 h-4" />
              <span>{rows.length > 0 ? 'إعادة تحليل القائمة' : 'تحليل القائمة محلياً الآن'}</span>
            </button>
          </div>

          {parseError && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Parsed Editable Cards */}
          {rows.length > 0 && (
            <div className="space-y-2.5">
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

              <div className="space-y-2.5">
                {rows.map((row, idx) => {
                  const flag = analyzed.flags[idx];
                  const isIncomplete = flag.missingPhone || flag.missingAddress || flag.missingRegion;
                  const rowAreas = row.governorateId
                    ? validAreas.filter(
                        (a) => !a.governorateId || a.governorateId === row.governorateId
                      )
                    : validAreas;

                  const missingParts: string[] = [];
                  if (flag.missingPhone) missingParts.push('رقم الموبايل');
                  if (flag.missingRegion) missingParts.push('اختر المحافظة/المنطقة من باقتك');
                  if (flag.missingAddress) missingParts.push('العنوان');

                  return (
                    <div
                      key={row.localId}
                      className={`rounded-xl p-3 border space-y-2 transition-colors ${
                        isIncomplete
                          ? 'bg-amber-500/10 border-amber-500/50'
                          : 'bg-surface-container-low border-outline-variant/20'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold min-w-0">
                          <span className="font-telemetry text-secondary">#{idx + 1}</span>
                          {isIncomplete ? (
                            <span className="text-amber-300 flex items-center gap-1 text-[11px] leading-snug">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                              <span>{missingParts.join(' · ')}</span>
                            </span>
                          ) : (
                            <span className="text-secondary flex items-center gap-1 text-[11px]">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>جاهز</span>
                            </span>
                          )}
                          {row.mapsUrl && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary/15 text-primary text-[10px] font-semibold">
                              <Link2 className="w-3 h-3" />
                              <span>رابط خريطة</span>
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeRow(row.localId)}
                          aria-label="حذف"
                          className="w-7 h-7 rounded-lg bg-error/10 hover:bg-error/20 text-error flex items-center justify-center shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Row 1: Name & Phone */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={row.customerName}
                          onChange={(e) => updateRow(row.localId, { customerName: e.target.value })}
                          placeholder="اسم المستلم"
                          className="h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs text-on-surface outline-none focus:ring-1 focus:ring-primary/50 text-right"
                        />
                        <input
                          type="tel"
                          inputMode="numeric"
                          dir="ltr"
                          value={row.customerPhone}
                          onChange={(e) =>
                            updateRow(row.localId, { customerPhone: e.target.value })
                          }
                          placeholder="01XXXXXXXXX *"
                          className={`h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs font-telemetry text-on-surface outline-none text-left ${
                            flag.missingPhone
                              ? 'ring-1 ring-amber-400'
                              : 'focus:ring-1 focus:ring-primary/50'
                          }`}
                        />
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
                              regionMatchedFromText: isPositiveId(nextGov),
                            });
                          }}
                          className={`h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none text-right ${
                            flag.missingRegion && !isPositiveId(row.governorateId)
                              ? 'ring-1 ring-amber-400'
                              : ''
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
                              regionMatchedFromText: isPositiveId(nextArea) || isPositiveId(row.governorateId),
                            });
                          }}
                          className={`h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none text-right ${
                            flag.missingRegion ? 'ring-1 ring-amber-400' : ''
                          }`}
                        >
                          <option value="">المنطقة</option>
                          {rowAreas.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Row 3: Address */}
                      <input
                        type="text"
                        value={row.address}
                        onChange={(e) => updateRow(row.localId, { address: e.target.value })}
                        placeholder="العنوان التفصيلي / العلامة المميزة *"
                        className={`w-full h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs text-on-surface outline-none text-right ${
                          flag.missingAddress
                            ? 'ring-1 ring-amber-400'
                            : 'focus:ring-1 focus:ring-primary/50'
                        }`}
                      />

                      {/* Row 4: Content + Quantity + COD/Prepaid */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={row.contentDescription}
                          onChange={(e) =>
                            updateRow(row.localId, { contentDescription: e.target.value })
                          }
                          placeholder="محتوى الطلب"
                          className="sm:col-span-5 h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs text-on-surface outline-none focus:ring-1 focus:ring-primary/50 text-right"
                        />
                        <div className="sm:col-span-2 flex items-center gap-1 bg-surface-container-lowest rounded-lg px-2 h-9">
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
                        <div className="sm:col-span-5 flex items-center gap-1.5">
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
                            className="flex-1 min-w-0 h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs font-telemetry font-bold text-on-surface outline-none text-left disabled:opacity-55"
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
                      <input
                        type="text"
                        value={row.notes}
                        onChange={(e) => updateRow(row.localId, { notes: e.target.value })}
                        placeholder="ملاحظات للمندوب (مثال: لو مقفول واتساب، قبل المغرب...)"
                        className="w-full h-8 bg-surface-container-lowest rounded-lg px-2.5 text-[11px] text-on-surface outline-none focus:ring-1 focus:ring-primary/50 text-right"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {rows.length > 0 && (
          <div className="p-3.5 border-t border-outline-variant/15 bg-surface-container-low flex flex-col sm:flex-row gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const items = buildFinalItems();
                if (items) onAddAllToCart(items);
              }}
              className="h-11 px-4 rounded-xl bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-bold flex items-center justify-center gap-1.5 sm:flex-1"
            >
              <ShoppingCart className="w-4 h-4 text-primary" />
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
              <Send className="w-4 h-4" />
              <span>إرسال الجميع فوراً ({rows.length})</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
