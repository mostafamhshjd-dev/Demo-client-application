import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Send,
  ShoppingCart,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { AreaOption, GovernorateOption } from '../types/logistics';
import { formatCleanNumber, normalizePhoneDigits } from '../utils/formatters';
import { BulkParsedOrder, parseBulkWhatsAppOrders } from '../utils/whatsappParser';

export interface BulkOrderFinalItem {
  customerName: string;
  customerPhone: string;
  governorateId: string;
  areaId: string;
  address: string;
  contentDescription: string;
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
  address: string;
  contentDescription: string;
  paymentMethod: 'cod' | 'prepaid';
  codInput: string;
  notes: string;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
}

function toEditableRow(
  parsed: BulkParsedOrder,
  defaultGovId: string,
  defaultAreaId: string
): EditableBulkRow {
  return {
    localId: parsed.localId,
    customerName: parsed.name || '',
    customerPhone: parsed.phone || '',
    governorateId: parsed.governorateId || defaultGovId || '',
    areaId: parsed.areaId || (parsed.governorateId ? '' : defaultAreaId || ''),
    address: parsed.address || '',
    contentDescription: parsed.contentDescription || '',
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
  const [rawText, setRawText] = useState('');
  const [rows, setRows] = useState<EditableBulkRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);

  const handleAnalyze = () => {
    setParseError(null);
    if (!rawText.trim()) {
      setParseError('الصق رسالة واحدة أو عدة أوردرات أولاً');
      return;
    }
    const parsed = parseBulkWhatsAppOrders(rawText, governorates, areas);
    if (parsed.length === 0) {
      setParseError('لم يتم العثور على طلبات واضحة للتحليل');
      return;
    }
    setRows(parsed.map((p) => toEditableRow(p, defaultGovernorateId, defaultAreaId)));
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard?.readText();
      if (text && text.trim()) {
        setRawText(text);
        const parsed = parseBulkWhatsAppOrders(text, governorates, areas);
        if (parsed.length > 0) {
          setRows(parsed.map((p) => toEditableRow(p, defaultGovernorateId, defaultAreaId)));
          setParseError(null);
        }
      }
    } catch {
      setParseError('تعذر القراءة من الحافظة تلقائياً — الصق النص في المربع أدناه');
    }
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
      const cleanPhone = normalizePhoneDigits(row.customerPhone).replace(/\D/g, '');
      const missingPhone = cleanPhone.length < 8;
      const missingAddress = row.address.trim().length < 3;
      const missingName = row.customerName.trim().length === 0;
      if (missingPhone || missingAddress) incompleteCount += 1;
      const cod =
        row.paymentMethod === 'prepaid'
          ? 0
          : Math.max(0, parseFloat(normalizePhoneDigits(row.codInput || '0')) || 0);
      totalCod += cod;
      return { missingPhone, missingAddress, missingName, cod };
    });
    return { incompleteCount, totalCod, flags };
  }, [rows]);

  const buildFinalItems = (): BulkOrderFinalItem[] | null => {
    if (rows.length === 0) return null;
    if (analyzed.incompleteCount > 0) {
      setParseError(
        `يوجد ${analyzed.incompleteCount} طلب ينقصه رقم الموبايل أو العنوان — أكمل الحقول المميزة باللون الأصفر أولاً`
      );
      return null;
    }
    setParseError(null);
    return rows.map((row, i) => ({
      customerName: row.customerName.trim() || 'عميل',
      customerPhone: normalizePhoneDigits(row.customerPhone),
      governorateId: row.governorateId || defaultGovernorateId || governorates[0]?.id || '',
      areaId: row.areaId,
      address: row.address.trim(),
      contentDescription: row.contentDescription.trim(),
      paymentMethod: row.paymentMethod,
      codAmount: analyzed.flags[i].cod,
      notes: row.notes.trim(),
      mapsUrl: row.mapsUrl,
      lat: row.lat,
      lng: row.lng,
    }));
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
                الصق رسالة واحدة أو 5–30 طلب (سطر لكل طلب أو مفصولة بسطر فارغ / ---)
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
                'مثال:\nأحمد علي 01012345678 مدينة نصر شارع عباس العقاد عمارة 5 - تيشيرت - 250 ج\nسارة محمود 01234567890 المعادي شارع 9 شقة 3 - شنطة - 350 ج'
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
                  const isIncomplete = flag.missingPhone || flag.missingAddress;
                  const rowAreas = row.governorateId
                    ? areas.filter(
                        (a) => !a.governorateId || a.governorateId === row.governorateId
                      )
                    : areas;

                  return (
                    <div
                      key={row.localId}
                      className={`rounded-xl p-3 border space-y-2 transition-colors ${
                        isIncomplete
                          ? 'bg-amber-500/10 border-amber-500/50'
                          : 'bg-surface-container-low border-outline-variant/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          <span className="font-telemetry text-secondary">#{idx + 1}</span>
                          {isIncomplete ? (
                            <span className="text-amber-400 flex items-center gap-1 text-[11px]">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>
                                ناقص:{' '}
                                {[
                                  flag.missingPhone ? 'رقم الموبايل' : '',
                                  flag.missingAddress ? 'العنوان' : '',
                                ]
                                  .filter(Boolean)
                                  .join(' و ')}
                              </span>
                            </span>
                          ) : (
                            <span className="text-secondary flex items-center gap-1 text-[11px]">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>جاهز</span>
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeRow(row.localId)}
                          aria-label="حذف"
                          className="w-7 h-7 rounded-lg bg-error/10 hover:bg-error/20 text-error flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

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

                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={row.governorateId}
                          onChange={(e) => {
                            const nextGov = e.target.value;
                            const firstArea = areas.find((a) => a.governorateId === nextGov);
                            updateRow(row.localId, {
                              governorateId: nextGov,
                              areaId: firstArea ? firstArea.id : '',
                            });
                          }}
                          className="h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none text-right"
                        >
                          <option value="">المحافظة</option>
                          {governorates.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={row.areaId}
                          onChange={(e) => updateRow(row.localId, { areaId: e.target.value })}
                          className="h-9 bg-surface-container-lowest rounded-lg px-2 text-xs text-on-surface outline-none text-right"
                        >
                          <option value="">المنطقة</option>
                          {rowAreas.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <input
                        type="text"
                        value={row.address}
                        onChange={(e) => updateRow(row.localId, { address: e.target.value })}
                        placeholder="العنوان التفصيلي *"
                        className={`w-full h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs text-on-surface outline-none text-right ${
                          flag.missingAddress
                            ? 'ring-1 ring-amber-400'
                            : 'focus:ring-1 focus:ring-primary/50'
                        }`}
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={row.contentDescription}
                          onChange={(e) =>
                            updateRow(row.localId, { contentDescription: e.target.value })
                          }
                          placeholder="محتوى الطلب"
                          className="sm:col-span-7 h-9 bg-surface-container-lowest rounded-lg px-2.5 text-xs text-on-surface outline-none focus:ring-1 focus:ring-primary/50 text-right"
                        />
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
                            placeholder={`المبلغ (${currencySymbol})`}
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
