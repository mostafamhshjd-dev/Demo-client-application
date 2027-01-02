import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Edit3,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  MapPin,
  Package,
  Phone,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  buildBulkImportBatch,
  cancelBulkImportBatch,
  confirmBulkImportBatch,
  fetchBulkImportBatchDetail,
  fetchBulkImportBatches,
  previewBulkImportFile,
  previewBulkImportText,
  updateBulkImportRows,
} from '../services/api';
import {
  BranchMode,
  ImportBatchRow,
  ImportBatchSummary,
  ImportBuildBatchResponse,
  ImportConfirmResult,
  ImportPreviewResponse,
  RouteId,
} from '../types/logistics';
import { formatCleanNumber, formatTimelineDateTime } from '../utils/formatters';
import { VoiceInputButton } from './VoiceInputButton';

interface BulkImportScreenProps {
  currencySymbol: string;
  branchMode?: BranchMode;
  onImportCompleted: () => void;
  onNavigate: (route: RouteId) => void;
  onShowToast: (msg: string) => void;
}

type ImportStep = 1 | 2 | 3 | 'success';
type SourceTab = 'file' | 'paste';
type ReviewFilter = 'all' | 'auto_corrected' | 'errors' | 'ready';

const ACCEPTED_FILE_EXTENSIONS =
  '.xlsx,.xlsm,.xls,.ods,.csv,.tsv,.txt,.docx,.json,.html';

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getBatchStatusBadge(status: string): { label: string; className: string } {
  const s = (status || '').toLowerCase();
  if (['confirmed', 'completed', 'imported', 'done'].includes(s)) {
    return { label: 'مؤكدة', className: 'bg-secondary/15 text-secondary' };
  }
  if (['cancelled', 'canceled', 'expired'].includes(s)) {
    return { label: 'ملغاة', className: 'bg-error-container/30 text-error' };
  }
  return { label: 'مسودة قيد المراجعة', className: 'bg-amber-500/15 text-amber-300' };
}

function isBatchResumable(status: string): boolean {
  const s = (status || '').toLowerCase();
  return !['confirmed', 'completed', 'imported', 'done', 'cancelled', 'canceled', 'expired'].includes(
    s
  );
}

function resolveSampleCell(
  row: Record<string, string> | string[],
  headers: string[],
  headerKey: string,
  headerIdx: number
): string {
  if (Array.isArray(row)) {
    return row[headerIdx] ?? '';
  }
  if (row[headerKey] !== undefined) return row[headerKey];
  if (row[String(headerIdx)] !== undefined) return row[String(headerIdx)];
  const fallbackKey = headers[headerIdx];
  return fallbackKey && row[fallbackKey] !== undefined ? row[fallbackKey] : '';
}

function resolveInitialMappedHeader(
  suggestedMap: Record<string, string>,
  fieldKey: string,
  headers: string[]
): string {
  const raw = suggestedMap[fieldKey];
  if (!raw) return '';
  if (headers.includes(raw)) return raw;
  const idx = Number(raw);
  if (Number.isInteger(idx) && idx >= 0 && idx < headers.length) {
    return headers[idx];
  }
  // Sometimes backend maps { headerName: fieldKey }
  const reverseEntry = Object.entries(suggestedMap).find(([, val]) => val === fieldKey);
  if (reverseEntry && headers.includes(reverseEntry[0])) {
    return reverseEntry[0];
  }
  return '';
}

function buildInitialColMap(preview: ImportPreviewResponse): Record<string, string> {
  const result: Record<string, string> = {};
  preview.fieldOptions.forEach((field) => {
    const matched = resolveInitialMappedHeader(
      preview.suggestedMap,
      field.key,
      preview.headers
    );
    if (matched) result[field.key] = matched;
  });
  return result;
}

export const BulkImportScreen: React.FC<BulkImportScreenProps> = ({
  currencySymbol,
  branchMode,
  onImportCompleted,
  onNavigate,
  onShowToast,
}) => {
  const fallbackSingleMap = branchMode === 'single_map';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<ImportStep>(1);
  const [sourceTab, setSourceTab] = useState<SourceTab>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [switchingSheet, setSwitchingSheet] = useState(false);
  const [buildingBatch, setBuildingBatch] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  // Recent batches history
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [recentBatches, setRecentBatches] = useState<ImportBatchSummary[]>([]);
  const [resumingToken, setResumingToken] = useState<string | null>(null);

  // Preview & Column mapping state
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [colMap, setColMap] = useState<Record<string, string>>({});

  // Review batch state
  const [batch, setBatch] = useState<ImportBuildBatchResponse | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [includeWarnings, setIncludeWarnings] = useState(true);
  const [confirmResult, setConfirmResult] = useState<ImportConfirmResult | null>(null);

  // Inline edit modal state
  const [editingRow, setEditingRow] = useState<ImportBatchRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCod, setEditCod] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editGovId, setEditGovId] = useState('');
  const [editAreaId, setEditAreaId] = useState('');
  const [editNeighborhoodId, setEditNeighborhoodId] = useState('');
  const [savingRow, setSavingRow] = useState(false);
  const [deletingRow, setDeletingRow] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const isSingleMap =
    batch?.isSingleMap ?? preview?.isSingleMap ?? fallbackSingleMap;
  const activeCurrency = batch?.currencySymbol || currencySymbol;

  const loadRecentBatches = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const list = await fetchBulkImportBatches();
      setRecentBatches(list);
    } catch {
      // Non-blocking history load
      setRecentBatches([]);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (historyOpen && recentBatches.length === 0) {
      void loadRecentBatches();
    }
  }, [historyOpen, recentBatches.length, loadRecentBatches]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
    setError(null);
  };

  const handlePasteFromClipboard = async () => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      onShowToast('اضغط مطولاً داخل خانة النص واختر «لصق»');
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        onShowToast('الحافظة فارغة حالياً');
        return;
      }
      setPastedText((prev) => (prev.trim() ? `${prev.trim()}\n${clipText.trim()}` : clipText.trim()));
      onShowToast('تم لصق النص من الحافظة');
    } catch {
      onShowToast('تعذر قراءة الحافظة تلقائياً — اضغط مطولاً داخل الخانة واختر «لصق»');
    }
  };

  const handleAnalyze = async () => {
    setError(null);
    if (sourceTab === 'file') {
      if (!selectedFile) {
        setError('يرجى اختيار ملف شيت أو مستند أولاً');
        return;
      }
      setAnalyzing(true);
      try {
        const res = await previewBulkImportFile({
          file: selectedFile,
          fallbackSingleMap,
        });
        setPreview(res);
        setColMap(buildInitialColMap(res));
        setStep(2);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : 'تعذر تحليل الملف، يرجى التأكد من صيغة الملف والمحاولة مرة أخرى'
        );
      } finally {
        setAnalyzing(false);
      }
    } else {
      if (!pastedText.trim()) {
        setError('يرجى لصق بيانات الطلبات أو رسائل الواتساب أولاً');
        return;
      }
      setAnalyzing(true);
      try {
        const res = await previewBulkImportText({
          pastedText: pastedText.trim(),
          fallbackSingleMap,
        });
        setPreview(res);
        setColMap(buildInitialColMap(res));
        setStep(2);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : 'تعذر تحليل النص، يرجى مراجعة البيانات والمحاولة مرة أخرى'
        );
      } finally {
        setAnalyzing(false);
      }
    }
  };

  const handleSwitchSheet = async (sheetIndex: number) => {
    if (!preview || sheetIndex === preview.activeSheetIndex) return;
    setError(null);
    setSwitchingSheet(true);
    try {
      const res = await previewBulkImportFile({
        file: selectedFile ?? undefined,
        sheetIndex,
        reuseStageToken: preview.stageToken,
        fallbackSingleMap,
      });
      setPreview(res);
      setColMap(buildInitialColMap(res));
      onShowToast('تم تحديث معاينة الورقة بنجاح');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'تعذر قراءة الورقة المختارة من الملف'
      );
    } finally {
      setSwitchingSheet(false);
    }
  };

  const handleBuildBatch = async () => {
    if (!preview) return;
    setError(null);
    if (!preview.stageToken) {
      setError('انتهت صلاحية المعاينة المؤقتة، يرجى إعادة تحليل البيانات');
      return;
    }
    setBuildingBatch(true);
    try {
      const res = await buildBulkImportBatch({
        stageToken: preview.stageToken,
        colMap,
        fallbackSingleMap,
      });
      setBatch(res);
      setReviewFilter('all');
      setIncludeWarnings(true);
      setStep(3);
      if (res.geoAutoCorrectedCount > 0) {
        onShowToast(
          `تم تصحيح ${formatCleanNumber(res.geoAutoCorrectedCount)} منطقة تلقائياً — يرجى مراجعتها`
        );
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'تعذر تجهيز الدفعة وحساب الأسعار، يرجى مراجعة ربط الأعمدة'
      );
    } finally {
      setBuildingBatch(false);
    }
  };

  const handleResumeBatch = async (summary: ImportBatchSummary) => {
    setError(null);
    setResumingToken(summary.batchToken);
    try {
      const detail = await fetchBulkImportBatchDetail({
        batchToken: summary.batchToken,
        fallbackSingleMap,
      });
      setBatch(detail);
      setReviewFilter('all');
      setIncludeWarnings(true);
      setStep(3);
      onShowToast('تم استكمال مراجعة الدفعة السابقة');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'تعذر تحميل تفاصيل الدفعة السابقة'
      );
    } finally {
      setResumingToken(null);
    }
  };

  const activeRows = useMemo(
    () => (batch?.rows || []).filter((r) => !r.deleted && r.status !== 'skipped'),
    [batch?.rows]
  );

  const counts = useMemo(() => {
    const valid = activeRows.filter((r) => r.status === 'valid').length;
    const warning = activeRows.filter((r) => r.status === 'warning').length;
    const err = activeRows.filter((r) => r.status === 'error').length;
    const autoCorrected = activeRows.filter((r) => r.isGeoAutoCorrected).length;
    return {
      total: batch?.totalRows ?? activeRows.length,
      valid: batch?.validRows ?? valid,
      warning: batch?.warningRows ?? warning,
      error: batch?.errorRows ?? err,
      autoCorrected: batch?.geoAutoCorrectedCount ?? autoCorrected,
    };
  }, [activeRows, batch]);

  const filteredRows = useMemo(() => {
    if (reviewFilter === 'auto_corrected') {
      return activeRows.filter((r) => r.isGeoAutoCorrected);
    }
    if (reviewFilter === 'errors') {
      return activeRows.filter((r) => r.status === 'error');
    }
    if (reviewFilter === 'ready') {
      return activeRows.filter((r) => r.status === 'valid');
    }
    return activeRows;
  }, [activeRows, reviewFilter]);

  const confirmableCount = includeWarnings
    ? counts.valid + counts.warning
    : counts.valid;

  const openEditRow = (row: ImportBatchRow) => {
    setEditingRow(row);
    setEditName(row.receiverName);
    setEditPhone(row.receiverPhone);
    setEditCod(String(Math.round(row.codAmount || 0)));
    setEditAddress(row.address);
    setEditNotes(row.notes);
    setEditGovId(row.governorateId);
    setEditAreaId(row.areaId);
    setEditNeighborhoodId(row.neighborhoodId);
    setEditError(null);
  };

  const editAreas = useMemo(() => {
    const allAreas = batch?.references.areas || [];
    if (!editGovId) return allAreas;
    return allAreas.filter((a) => !a.governorateId || a.governorateId === editGovId);
  }, [batch?.references.areas, editGovId]);

  const editNeighborhoods = useMemo(() => {
    if (!isSingleMap || !editAreaId) return [];
    const byArea = batch?.references.neighborhoodsByArea?.[editAreaId];
    if (byArea && byArea.length > 0) return byArea;
    return (batch?.references.neighborhoods || []).filter((n) => n.areaId === editAreaId);
  }, [batch?.references.neighborhoods, batch?.references.neighborhoodsByArea, editAreaId, isSingleMap]);

  const handleSaveRowEdit = async () => {
    if (!batch || !editingRow) return;
    setEditError(null);
    if (!editName.trim()) {
      setEditError('يرجى إدخال اسم المستلم');
      return;
    }
    if (!editPhone.trim()) {
      setEditError('يرجى إدخال رقم هاتف المستلم');
      return;
    }
    const parsedCod = Math.max(0, Math.round(Number(editCod.replace(/,/g, '')) || 0));
    const govObj = batch.references.governorates.find((g) => g.id === editGovId);
    const areaObj = batch.references.areas.find((a) => a.id === editAreaId);
    const nbObj = isSingleMap
      ? editNeighborhoods.find((n) => n.id === editNeighborhoodId)
      : undefined;

    setSavingRow(true);
    try {
      const updated = await updateBulkImportRows({
        batchToken: batch.batchToken,
        batchId: batch.batchId,
        fallbackSingleMap,
        rows: [
          {
            row_index: editingRow.rowIndex,
            receiver_name: editName.trim(),
            receiver_phone: editPhone.trim(),
            cod_amount: parsedCod,
            address: editAddress.trim(),
            notes: editNotes.trim(),
            governorate_id: editGovId || null,
            governorate_name: govObj?.name || undefined,
            area_id: editAreaId || null,
            area_name: areaObj?.name || undefined,
            ...(isSingleMap
              ? {
                  neighborhood_id: editNeighborhoodId || null,
                  neighborhood_name: nbObj?.name || undefined,
                }
              : {}),
          },
        ],
      });
      setBatch(updated);
      setEditingRow(null);
      onShowToast('تم حفظ التعديلات وإعادة حساب السعر');
    } catch (err) {
      setEditError(
        err instanceof ApiError ? err.message : 'تعذر حفظ تعديلات الصف'
      );
    } finally {
      setSavingRow(false);
    }
  };

  const handleDeleteRow = async () => {
    if (!batch || !editingRow) return;
    setEditError(null);
    setDeletingRow(true);
    try {
      const updated = await updateBulkImportRows({
        batchToken: batch.batchToken,
        batchId: batch.batchId,
        fallbackSingleMap,
        rows: [
          {
            row_index: editingRow.rowIndex,
            deleted: true,
            skip: true,
          },
        ],
      });
      setBatch(updated);
      setEditingRow(null);
      onShowToast('تم حذف الصف من الدفعة');
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : 'تعذر حذف الصف');
    } finally {
      setDeletingRow(false);
    }
  };

  const handleConfirmBatch = async () => {
    if (!batch || confirmableCount <= 0) return;
    setError(null);
    setConfirming(true);
    try {
      const result = await confirmBulkImportBatch({
        batchToken: batch.batchToken,
        batchId: batch.batchId,
        includeWarnings,
      });
      setConfirmResult(result);
      setStep('success');
      onImportCompleted();
      onShowToast(
        `تم رفع ${formatCleanNumber(result.importedCount)} أوردر بنجاح`
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'تعذر تأكيد ورفع الدفعة، يرجى المحاولة مرة أخرى'
      );
    } finally {
      setConfirming(false);
    }
  };

  const handleCancelBatch = async () => {
    if (!batch) return;
    setCancelling(true);
    setError(null);
    try {
      await cancelBulkImportBatch({
        batchToken: batch.batchToken,
        batchId: batch.batchId,
      });
      setShowCancelConfirm(false);
      setBatch(null);
      setPreview(null);
      setColMap({});
      setStep(1);
      onShowToast('تم إلغاء الدفعة');
      void loadRecentBatches();
    } catch (err) {
      setShowCancelConfirm(false);
      setError(err instanceof ApiError ? err.message : 'تعذر إلغاء الدفعة');
    } finally {
      setCancelling(false);
    }
  };

  const handleResetAll = () => {
    setStep(1);
    setError(null);
    setSelectedFile(null);
    setPastedText('');
    setPreview(null);
    setColMap({});
    setBatch(null);
    setConfirmResult(null);
    setReviewFilter('all');
    if (fileInputRef.current) fileInputRef.current.value = '';
    void loadRecentBatches();
  };

  return (
    <div className="flex flex-col w-full space-y-4 text-right pb-24 lg:pb-8">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (step === 2) setStep(1);
              else if (step === 3 && preview) setStep(2);
              else onNavigate('merchant-dashboard');
            }}
            aria-label="رجوع"
            className="w-10 h-10 shrink-0 rounded-xl bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface transition-colors"
          >
            <ArrowRight className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg lg:text-xl font-bold text-on-surface truncate">
              استيراد شيت ورفع أوردرات
            </h1>
            <p className="text-xs text-on-surface-variant truncate">
              ارفع Excel / CSV / DOCX أو الصق رسائل واتساب لمراجعتها ورفعها دفعة واحدة
            </p>
          </div>
        </div>
        {step !== 1 && step !== 'success' && (
          <button
            type="button"
            onClick={handleResetAll}
            className="px-3 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-xs font-semibold text-on-surface-variant shrink-0"
          >
            بدء جديد
          </button>
        )}
      </div>

      {/* Stepper Indicator */}
      {step !== 'success' && (
        <div className="grid grid-cols-3 gap-2">
          {[
            { num: 1 as const, label: 'البيانات' },
            { num: 2 as const, label: 'ربط الأعمدة' },
            { num: 3 as const, label: 'مراجعة وتأكيد' },
          ].map((item) => {
            const active = step === item.num;
            const done = step > item.num;
            return (
              <div
                key={item.num}
                className={`rounded-xl px-2.5 py-2 flex items-center gap-2 border transition-colors ${
                  active
                    ? 'bg-secondary/15 border-secondary/40 text-secondary'
                    : done
                    ? 'bg-surface-container border-secondary/20 text-on-surface'
                    : 'bg-surface-container-low border-outline-variant/15 text-on-surface-variant'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 font-telemetry ${
                    active
                      ? 'bg-secondary text-on-secondary'
                      : done
                      ? 'bg-secondary/25 text-secondary'
                      : 'bg-surface-container-high text-on-surface-variant'
                  }`}
                >
                  {done ? <CheckCircle2 className="w-4 h-4" /> : item.num}
                </span>
                <span className="text-xs font-bold truncate">{item.label}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Global Error Banner */}
      {error && (
        <div className="bg-error-container/25 border border-error/30 rounded-xl p-3.5 flex items-start gap-2.5 text-error text-xs font-semibold">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1 leading-relaxed">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="إغلاق الرسالة"
            className="p-0.5 rounded hover:bg-error/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ==================== STEP 1: FILE OR WHATSAPP PASTE ==================== */}
      {step === 1 && (
        <div className="space-y-4">
          <section className="bg-surface-container rounded-2xl p-4 space-y-4 shadow-md border border-outline-variant/15">
            {/* Source Switch Tabs */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-surface-container-low">
              <button
                type="button"
                onClick={() => {
                  setSourceTab('file');
                  setError(null);
                }}
                className={`py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                  sourceTab === 'file'
                    ? 'bg-secondary text-on-secondary shadow'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>رفع ملف</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceTab('paste');
                  setError(null);
                }}
                className={`py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                  sourceTab === 'paste'
                    ? 'bg-secondary text-on-secondary shadow'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <ClipboardPaste className="w-4 h-4" />
                <span>لصق واتساب / نص</span>
              </button>
            </div>

            {sourceTab === 'file' ? (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_FILE_EXTENSIONS}
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full rounded-2xl border-2 border-dashed border-secondary/35 bg-surface-container-low hover:bg-surface-container-high transition-colors p-6 flex flex-col items-center justify-center gap-2.5 text-center"
                >
                  <div className="w-12 h-12 rounded-2xl bg-secondary/15 text-secondary flex items-center justify-center">
                    <Upload className="w-6 h-6" />
                  </div>
                  <div className="text-sm font-bold text-on-surface">
                    {selectedFile ? 'تغيير الملف المختار' : 'اضغط لاختيار ملف الشحنات'}
                  </div>
                  <div className="text-[11px] text-on-surface-variant leading-relaxed">
                    يدعم: Excel (.xlsx / .xls)، CSV، TSV، TXT، DOCX، ODS، JSON، HTML
                  </div>
                </button>

                {selectedFile && (
                  <div className="flex items-center justify-between gap-3 bg-secondary/10 border border-secondary/25 rounded-xl px-3.5 py-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-5 h-5 text-secondary shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-on-surface truncate">
                          {selectedFile.name}
                        </div>
                        <div className="text-[11px] text-on-surface-variant font-telemetry">
                          {formatFileSize(selectedFile.size)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      aria-label="إزالة الملف"
                      className="p-1.5 rounded-lg hover:bg-surface-container text-on-surface-variant hover:text-error"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-on-surface">
                    الصق رسائل واتساب أو بيانات الأوردرات
                  </label>
                  <div className="flex items-center gap-1.5">
                    <VoiceInputButton
                      fieldKey="bulk-import-paste"
                      value={pastedText}
                      onValueChange={setPastedText}
                      mode="text"
                      append
                      size="sm"
                      label="إملاء بيانات الأوردرات"
                      onError={onShowToast}
                    />
                    <button
                      type="button"
                      onClick={() => void handlePasteFromClipboard()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-bright text-xs font-semibold text-secondary transition-colors"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>لصق من الحافظة</span>
                    </button>
                  </div>
                </div>
                <textarea
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  rows={7}
                  placeholder={`مثال:\nأحمد محمد - 01012345678 - مدينة نصر - 450\nسارة علي - 01198765432 - المعادي - 300`}
                  className="w-full rounded-xl bg-surface-container-low border border-outline-variant/20 focus:border-secondary/60 focus:outline-none p-3.5 text-sm text-on-surface placeholder:text-outline leading-relaxed"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleAnalyze()}
              disabled={analyzing || (sourceTab === 'file' ? !selectedFile : !pastedText.trim())}
              className="w-full py-3.5 rounded-xl bg-secondary text-on-secondary text-sm font-bold flex items-center justify-center gap-2 shadow-md active:scale-[0.99] transition-all disabled:opacity-50"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>جاري تحليل البيانات...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-5 h-5" />
                  <span>تحليل البيانات</span>
                </>
              )}
            </button>
          </section>

          {/* Collapsible Recent Batches */}
          <section className="bg-surface-container rounded-2xl border border-outline-variant/15 overflow-hidden">
            <button
              type="button"
              onClick={() => setHistoryOpen((prev) => !prev)}
              className="w-full px-4 py-3.5 flex items-center justify-between text-right hover:bg-surface-container-high/50 transition-colors"
            >
              <span className="flex items-center gap-2 text-sm font-bold text-on-surface">
                <History className="w-4 h-4 text-secondary" />
                <span>الرفعات السابقة</span>
              </span>
              {historyOpen ? (
                <ChevronUp className="w-4 h-4 text-on-surface-variant" />
              ) : (
                <ChevronDown className="w-4 h-4 text-on-surface-variant" />
              )}
            </button>

            {historyOpen && (
              <div className="px-4 pb-4 space-y-2 border-t border-outline-variant/10 pt-3">
                {historyLoading ? (
                  <div className="py-4 flex items-center justify-center gap-2 text-xs text-on-surface-variant">
                    <Loader2 className="w-4 h-4 animate-spin text-secondary" />
                    <span>جاري تحميل الرفعات السابقة...</span>
                  </div>
                ) : recentBatches.length === 0 ? (
                  <div className="py-4 text-center text-xs text-on-surface-variant">
                    لا توجد رفعات سابقة حالياً
                  </div>
                ) : (
                  recentBatches.map((item) => {
                    const badge = getBatchStatusBadge(item.status);
                    const resumable = isBatchResumable(item.status);
                    const isResuming = resumingToken === item.batchToken;
                    return (
                      <div
                        key={item.batchToken}
                        className="rounded-xl bg-surface-container-low p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-on-surface truncate">
                              {item.sourceName || `دفعة #${item.batchId || item.batchToken.slice(0, 6)}`}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${badge.className}`}>
                              {item.statusLabel || badge.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-on-surface-variant font-telemetry flex items-center gap-2 flex-wrap">
                            <span>الإجمالي: {formatCleanNumber(item.totalRows)}</span>
                            <span>·</span>
                            <span>جاهز: {formatCleanNumber(item.validRows)}</span>
                            {item.createdAt && (
                              <>
                                <span>·</span>
                                <span dir="ltr">{formatTimelineDateTime(item.createdAt)}</span>
                              </>
                            )}
                          </div>
                        </div>
                        {resumable && (
                          <button
                            type="button"
                            onClick={() => void handleResumeBatch(item)}
                            disabled={isResuming}
                            className="px-3 py-1.5 rounded-lg bg-secondary/15 hover:bg-secondary/25 text-secondary text-xs font-bold shrink-0 flex items-center gap-1"
                          >
                            {isResuming && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>استكمال</span>
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== STEP 2: COLUMN MAPPING ==================== */}
      {step === 2 && preview && (
        <div className="space-y-4">
          {/* Summary Bar & Sheet Selector */}
          <section className="bg-surface-container rounded-2xl p-4 space-y-3 border border-outline-variant/15">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-sm font-bold text-on-surface">
                <FileSpreadsheet className="w-4 h-4 text-secondary" />
                <span>تم العثور على {formatCleanNumber(preview.totalRows)} صف</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-surface-container-high text-[11px] font-bold text-on-surface-variant uppercase">
                {preview.format}
              </span>
            </div>

            {preview.sheets.length > 1 && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-on-surface-variant block">
                  اختر ورقة العمل (Sheet):
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={preview.activeSheetIndex}
                    onChange={(e) => void handleSwitchSheet(Number(e.target.value))}
                    disabled={switchingSheet}
                    className="flex-1 h-11 rounded-xl bg-surface-container-low border border-outline-variant/25 px-3 text-sm text-on-surface focus:outline-none focus:border-secondary"
                  >
                    {preview.sheets.map((s) => (
                      <option key={s.index} value={s.index}>
                        {s.name}
                        {s.rowCount !== undefined ? ` (${formatCleanNumber(s.rowCount)} صف)` : ''}
                      </option>
                    ))}
                  </select>
                  {switchingSheet && <Loader2 className="w-5 h-5 animate-spin text-secondary shrink-0" />}
                </div>
              </div>
            )}
          </section>

          {/* Auto Column Mapping Selectors */}
          <section className="bg-surface-container rounded-2xl p-4 space-y-3 border border-outline-variant/15">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-on-surface">ربط الأعمدة تلقائياً</h2>
              <span className="text-[11px] text-secondary font-semibold">عدّل فقط عند الحاجة</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {preview.fieldOptions.map((field) => (
                <div key={field.key} className="space-y-1">
                  <label className="text-xs font-semibold text-on-surface flex items-center gap-1">
                    <span>{field.label}</span>
                    {field.required && <span className="text-error">*</span>}
                  </label>
                  <select
                    value={colMap[field.key] || ''}
                    onChange={(e) =>
                      setColMap((prev) => ({
                        ...prev,
                        [field.key]: e.target.value,
                      }))
                    }
                    className="w-full h-11 rounded-xl bg-surface-container-low border border-outline-variant/20 focus:border-secondary focus:outline-none px-3 text-xs font-medium text-on-surface"
                  >
                    <option value="">— غير مرتبط —</option>
                    {preview.headers.map((header, idx) => (
                      <option key={`${header}-${idx}`} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </section>

          {/* Sample Rows Cards (Mobile-Friendly, no wide table) */}
          {preview.sampleRows.length > 0 && (
            <section className="bg-surface-container rounded-2xl p-4 space-y-3 border border-outline-variant/15">
              <h2 className="text-sm font-bold text-on-surface">
                معاينة أول {formatCleanNumber(Math.min(3, preview.sampleRows.length))} صفوف
              </h2>
              <div className="space-y-2.5">
                {preview.sampleRows.slice(0, 3).map((row, rIdx) => (
                  <div
                    key={rIdx}
                    className="rounded-xl bg-surface-container-low p-3 space-y-1.5 border border-outline-variant/10"
                  >
                    <div className="text-[11px] font-bold text-secondary font-telemetry">
                      صف #{rIdx + 1}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {preview.headers.slice(0, 6).map((header, hIdx) => {
                        const cell = resolveSampleCell(row, preview.headers, header, hIdx);
                        if (!cell) return null;
                        return (
                          <div key={`${header}-${hIdx}`} className="text-xs flex items-start gap-1.5">
                            <span className="text-on-surface-variant shrink-0">{header}:</span>
                            <span className="text-on-surface font-medium break-words">{cell}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Actions */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-4 py-3.5 rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface text-sm font-bold shrink-0"
            >
              رجوع
            </button>
            <button
              type="button"
              onClick={() => void handleBuildBatch()}
              disabled={buildingBatch}
              className="flex-1 py-3.5 rounded-xl bg-secondary text-on-secondary text-sm font-bold flex items-center justify-center gap-2 shadow-md active:scale-[0.99] disabled:opacity-50"
            >
              {buildingBatch ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>جاري حساب الأسعار وتجهيز المراجعة...</span>
                </>
              ) : (
                <>
                  <span>حساب الأسعار والمراجعة</span>
                  <ArrowLeft className="w-5 h-5" />
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ==================== STEP 3: REVIEW & CONFIRM ==================== */}
      {step === 3 && batch && (
        <div className="space-y-4">
          {/* Whole-Number Counters */}
          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-xl bg-surface-container p-3 text-center border border-outline-variant/15">
              <div className="text-lg font-bold text-on-surface font-telemetry">
                {formatCleanNumber(counts.total)}
              </div>
              <div className="text-[11px] text-on-surface-variant">الإجمالي</div>
            </div>
            <div className="rounded-xl bg-secondary/10 p-3 text-center border border-secondary/25">
              <div className="text-lg font-bold text-secondary font-telemetry">
                {formatCleanNumber(counts.valid)}
              </div>
              <div className="text-[11px] text-secondary/90">جاهز</div>
            </div>
            <div className="rounded-xl bg-amber-500/10 p-3 text-center border border-amber-400/25">
              <div className="text-lg font-bold text-amber-300 font-telemetry">
                {formatCleanNumber(Math.max(counts.warning, counts.autoCorrected))}
              </div>
              <div className="text-[11px] text-amber-200">تعديل/تحذير</div>
            </div>
            <div className="rounded-xl bg-error-container/25 p-3 text-center border border-error/25">
              <div className="text-lg font-bold text-error font-telemetry">
                {formatCleanNumber(counts.error)}
              </div>
              <div className="text-[11px] text-error/90">خطأ</div>
            </div>
          </div>

          {/* Filter Chips */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {[
              { id: 'all' as const, label: `الكل (${formatCleanNumber(activeRows.length)})` },
              {
                id: 'auto_corrected' as const,
                label: `تم التصحيح تلقائياً — راجعها (${formatCleanNumber(counts.autoCorrected)})`,
              },
              { id: 'errors' as const, label: `أخطاء (${formatCleanNumber(counts.error)})` },
              { id: 'ready' as const, label: `جاهز (${formatCleanNumber(counts.valid)})` },
            ].map((chip) => {
              const active = reviewFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setReviewFilter(chip.id)}
                  className={`px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all shrink-0 ${
                    active
                      ? chip.id === 'auto_corrected'
                        ? 'bg-amber-400 text-slate-950 shadow'
                        : chip.id === 'errors'
                        ? 'bg-error text-on-error shadow'
                        : 'bg-secondary text-on-secondary shadow'
                      : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {/* Mobile Row Cards */}
          {filteredRows.length === 0 ? (
            <div className="rounded-2xl bg-surface-container p-8 text-center text-xs text-on-surface-variant border border-outline-variant/15">
              لا توجد صفوف مطابقة للتصفية الحالية
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRows.map((row) => {
                const isErr = row.status === 'error';
                const isWarn = row.status === 'warning';
                const showCorrected = row.isGeoAutoCorrected;
                const origGeoLabel =
                  row.originalGeoText ||
                  [row.originalGovernorateText, row.originalAreaText, isSingleMap ? row.originalNeighborhoodText : '']
                    .filter(Boolean)
                    .join(' / ');
                const resolvedGeoLabel = [
                  row.governorateName,
                  row.areaName,
                  isSingleMap ? row.neighborhoodName : '',
                ]
                  .filter(Boolean)
                  .join(' / ');

                return (
                  <article
                    key={row.rowIndex}
                    className={`rounded-2xl p-4 space-y-3 border transition-colors ${
                      isErr
                        ? 'bg-error-container/15 border-error/40'
                        : showCorrected
                        ? 'bg-amber-500/10 border-amber-400/45'
                        : isWarn
                        ? 'bg-amber-500/5 border-amber-400/30'
                        : 'bg-surface-container border-outline-variant/15'
                    }`}
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-bold text-on-surface-variant font-telemetry">
                            #{row.rowIndex}
                          </span>
                          <h3 className="text-sm font-bold text-on-surface truncate">
                            {row.receiverName || 'بدون اسم مستلم'}
                          </h3>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-on-surface-variant font-telemetry" dir="ltr">
                          <Phone className="w-3.5 h-3.5 text-secondary shrink-0" />
                          <span>{row.receiverPhone || '—'}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isErr
                              ? 'bg-error text-on-error'
                              : isWarn
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-secondary/20 text-secondary'
                          }`}
                        >
                          {isErr ? 'خطأ' : isWarn ? 'تحذير' : 'جاهز'}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditRow(row)}
                          className="p-2 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface transition-colors"
                          aria-label={`تعديل الصف ${row.rowIndex}`}
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Auto-correction Highlight Badge */}
                    {showCorrected && (
                      <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 px-3 py-2 space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span>تم التصحيح تلقائياً — راجعها</span>
                        </div>
                        {origGeoLabel && resolvedGeoLabel && (
                          <div className="text-[11px] text-amber-100 leading-relaxed">
                            <span>{origGeoLabel}</span>
                            <span className="mx-1.5 text-amber-300">←</span>
                            <span className="font-bold">{resolvedGeoLabel}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Amounts & Geo Grid */}
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-surface-container-low px-3 py-2">
                        <div className="text-[10px] text-on-surface-variant">التحصيل (COD)</div>
                        <div className="font-bold text-on-surface font-telemetry mt-0.5">
                          {formatCleanNumber(Math.round(row.codAmount))} {activeCurrency}
                        </div>
                      </div>
                      <div className="rounded-xl bg-surface-container-low px-3 py-2">
                        <div className="text-[10px] text-on-surface-variant">سعر الشحن</div>
                        <div className="font-bold text-secondary font-telemetry mt-0.5">
                          {formatCleanNumber(Math.round(row.shippingFee))} {activeCurrency}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-1.5 text-xs text-on-surface-variant">
                      <MapPin className="w-3.5 h-3.5 text-secondary shrink-0 mt-0.5" />
                      <div className="min-w-0 leading-relaxed">
                        <span className="font-semibold text-on-surface">
                          {resolvedGeoLabel || 'لم تُحدد المنطقة بعد'}
                        </span>
                        {row.address && (
                          <span className="text-on-surface-variant"> — {row.address}</span>
                        )}
                      </div>
                    </div>

                    {/* Errors & Warnings */}
                    {row.errors.length > 0 && (
                      <div className="rounded-lg bg-error-container/30 px-2.5 py-2 space-y-0.5 text-[11px] text-error font-semibold">
                        {row.errors.map((e, i) => (
                          <div key={i} className="flex items-start gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{e}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {row.warnings.length > 0 && (
                      <div className="rounded-lg bg-amber-500/10 px-2.5 py-2 space-y-0.5 text-[11px] text-amber-200 font-medium">
                        {row.warnings.map((w, i) => (
                          <div key={i} className="flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-300" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Sticky Bottom Confirm Bar */}
          <div className="sticky bottom-20 lg:bottom-4 z-30 rounded-2xl bg-surface-container-highest/95 backdrop-blur border border-outline-variant/25 p-3.5 shadow-2xl space-y-3">
            {counts.warning > 0 && (
              <label className="flex items-center justify-between gap-2 text-xs text-on-surface cursor-pointer select-none">
                <span className="font-semibold">
                  تضمين الصفوف ذات التحذيرات ({formatCleanNumber(counts.warning)})
                </span>
                <input
                  type="checkbox"
                  checked={includeWarnings}
                  onChange={(e) => setIncludeWarnings(e.target.checked)}
                  className="w-4 h-4 accent-secondary"
                />
              </label>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCancelConfirm(true)}
                className="px-3.5 py-3 rounded-xl bg-surface-container hover:bg-error-container/30 text-error text-xs font-bold shrink-0 transition-colors"
              >
                إلغاء الدفعة
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmBatch()}
                disabled={confirming || confirmableCount <= 0}
                className="flex-1 py-3 rounded-xl bg-secondary text-on-secondary text-sm font-bold flex items-center justify-center gap-2 shadow-md active:scale-[0.99] disabled:opacity-50"
              >
                {confirming ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>جاري رفع الأوردرات...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    <span>تأكيد ورفع ({formatCleanNumber(confirmableCount)}) أوردر</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUCCESS STATE ==================== */}
      {step === 'success' && confirmResult && (
        <section className="bg-surface-container rounded-2xl p-6 text-center space-y-4 border border-secondary/30 shadow-lg">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-secondary/15 text-secondary flex items-center justify-center">
            <CheckCircle2 className="w-9 h-9" />
          </div>
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-on-surface">
              تم رفع {formatCleanNumber(confirmResult.importedCount)} أوردر بنجاح
            </h2>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              {confirmResult.message}
            </p>
          </div>

          {(confirmResult.skippedCount > 0 || confirmResult.failedCount > 0) && (
            <div className="flex items-center justify-center gap-3 text-xs font-telemetry">
              {confirmResult.skippedCount > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 font-bold">
                  تم تخطي: {formatCleanNumber(confirmResult.skippedCount)}
                </span>
              )}
              {confirmResult.failedCount > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-error-container/30 text-error font-bold">
                  فشل: {formatCleanNumber(confirmResult.failedCount)}
                </span>
              )}
            </div>
          )}

          {confirmResult.trackingNumbers.length > 0 && (
            <div className="rounded-xl bg-surface-container-low p-3 text-right space-y-1.5">
              <div className="text-[11px] font-bold text-on-surface-variant">
                عينة من أرقام البوالص المُنشأة:
              </div>
              <div className="flex flex-wrap gap-1.5" dir="ltr">
                {confirmResult.trackingNumbers.slice(0, 8).map((awb) => (
                  <span
                    key={awb}
                    className="px-2 py-0.5 rounded-md bg-surface-container-high text-secondary text-xs font-telemetry font-semibold"
                  >
                    {awb}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('shipments-hub')}
              className="py-3 rounded-xl bg-secondary text-on-secondary text-sm font-bold flex items-center justify-center gap-2"
            >
              <Package className="w-4 h-4" />
              <span>عرض الشحنات</span>
            </button>
            <button
              type="button"
              onClick={handleResetAll}
              className="py-3 rounded-xl bg-surface-container-high hover:bg-surface-bright text-on-surface text-sm font-bold flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" />
              <span>استيراد شيت جديد</span>
            </button>
          </div>
        </section>
      )}

      {/* ==================== INLINE EDIT BOTTOM SHEET / MODAL ==================== */}
      {editingRow && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
          onClick={() => !savingRow && !deletingRow && setEditingRow(null)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-surface-container border border-outline-variant/25 max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-outline-variant/15 flex items-center justify-between">
              <h3 className="text-sm font-bold text-on-surface">
                تعديل بيانات الصف #{editingRow.rowIndex}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                disabled={savingRow || deletingRow}
                className="p-1.5 rounded-lg hover:bg-surface-container-high text-on-surface-variant"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto">
              {editError && (
                <div className="rounded-xl bg-error-container/25 border border-error/30 p-2.5 text-xs font-semibold text-error flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-semibold text-on-surface">اسم المستلم *</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="flex-1 h-11 rounded-xl bg-surface-container-low border border-outline-variant/20 focus:border-secondary focus:outline-none px-3 text-sm text-on-surface"
                  />
                  <VoiceInputButton
                    fieldKey="bulk-edit-name"
                    value={editName}
                    onValueChange={setEditName}
                    append={false}
                    size="sm"
                    label="إملاء اسم المستلم"
                    onError={onShowToast}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-on-surface">رقم الهاتف *</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="tel"
                      dir="ltr"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="flex-1 h-11 rounded-xl bg-surface-container-low border border-outline-variant/20 focus:border-secondary focus:outline-none px-3 text-sm text-on-surface font-telemetry text-right"
                    />
                    <VoiceInputButton
                      fieldKey="bulk-edit-phone"
                      value={editPhone}
                      onValueChange={setEditPhone}
                      mode="phone"
                      size="sm"
                      label="إملاء رقم الهاتف"
                      onError={onShowToast}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-on-surface">
                    التحصيل ({activeCurrency})
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={editCod}
                      onChange={(e) => setEditCod(e.target.value)}
                      className="flex-1 h-11 rounded-xl bg-surface-container-low border border-outline-variant/20 focus:border-secondary focus:outline-none px-3 text-sm text-on-surface font-telemetry"
                    />
                    <VoiceInputButton
                      fieldKey="bulk-edit-cod"
                      value={editCod}
                      onValueChange={setEditCod}
                      mode="number"
                      size="sm"
                      label="إملاء مبلغ التحصيل"
                      onError={onShowToast}
                    />
                  </div>
                </div>
              </div>

              {/* Cascading Geo Dropdowns */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-on-surface">المحافظة</label>
                  <select
                    value={editGovId}
                    onChange={(e) => {
                      const nextGov = e.target.value;
                      setEditGovId(nextGov);
                      setEditAreaId('');
                      setEditNeighborhoodId('');
                    }}
                    className="w-full h-11 rounded-xl bg-surface-container-low border border-outline-variant/20 focus:border-secondary focus:outline-none px-3 text-xs text-on-surface"
                  >
                    <option value="">— اختر المحافظة —</option>
                    {(batch?.references.governorates || []).map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-on-surface">المنطقة / المدينة</label>
                  <select
                    value={editAreaId}
                    onChange={(e) => {
                      setEditAreaId(e.target.value);
                      setEditNeighborhoodId('');
                    }}
                    className="w-full h-11 rounded-xl bg-surface-container-low border border-outline-variant/20 focus:border-secondary focus:outline-none px-3 text-xs text-on-surface"
                  >
                    <option value="">— اختر المنطقة —</option>
                    {editAreas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Neighborhood ONLY in single_map */}
              {isSingleMap && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-on-surface">الحي</label>
                  <select
                    value={editNeighborhoodId}
                    onChange={(e) => setEditNeighborhoodId(e.target.value)}
                    disabled={!editAreaId || editNeighborhoods.length === 0}
                    className="w-full h-11 rounded-xl bg-surface-container-low border border-outline-variant/20 focus:border-secondary focus:outline-none px-3 text-xs text-on-surface disabled:opacity-50"
                  >
                    <option value="">
                      {!editAreaId
                        ? '— اختر المنطقة أولاً —'
                        : editNeighborhoods.length === 0
                        ? '— لا توجد أحياء مضافة —'
                        : '— اختر الحي —'}
                    </option>
                    {editNeighborhoods.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-semibold text-on-surface">العنوان التفصيلي</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    className="flex-1 h-11 rounded-xl bg-surface-container-low border border-outline-variant/20 focus:border-secondary focus:outline-none px-3 text-sm text-on-surface"
                  />
                  <VoiceInputButton
                    fieldKey="bulk-edit-address"
                    value={editAddress}
                    onValueChange={setEditAddress}
                    size="sm"
                    label="إملاء العنوان"
                    onError={onShowToast}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-on-surface">ملاحظات</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="flex-1 h-11 rounded-xl bg-surface-container-low border border-outline-variant/20 focus:border-secondary focus:outline-none px-3 text-sm text-on-surface"
                  />
                  <VoiceInputButton
                    fieldKey="bulk-edit-notes"
                    value={editNotes}
                    onValueChange={setEditNotes}
                    size="sm"
                    label="إملاء الملاحظات"
                    onError={onShowToast}
                  />
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-outline-variant/15 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleDeleteRow()}
                disabled={deletingRow || savingRow}
                className="px-3.5 py-2.5 rounded-xl bg-error-container/25 hover:bg-error-container/40 text-error text-xs font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                {deletingRow ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                <span>حذف الصف</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveRowEdit()}
                disabled={savingRow || deletingRow}
                className="flex-1 py-2.5 rounded-xl bg-secondary text-on-secondary text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {savingRow ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري الحفظ...</span>
                  </>
                ) : (
                  <span>حفظ وإعادة حساب السعر</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== CANCEL BATCH CONFIRM MODAL ==================== */}
      {showCancelConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => !cancelling && setShowCancelConfirm(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-surface-container border border-outline-variant/25 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-on-surface">إلغاء الدفعة الحالية؟</h3>
              <p className="text-xs text-on-surface-variant leading-relaxed">
                سيتم إلغاء هذه الدفعة وعدم رفع أي أوردرات منها. يمكنك دائماً رفع الملف مرة أخرى.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCancelConfirm(false)}
                disabled={cancelling}
                className="flex-1 py-2.5 rounded-xl bg-surface-container-high text-on-surface text-xs font-bold"
              >
                الاحتفاظ بها
              </button>
              <button
                type="button"
                onClick={() => void handleCancelBatch()}
                disabled={cancelling}
                className="flex-1 py-2.5 rounded-xl bg-error text-on-error text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {cancelling && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>تأكيد الإلغاء</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
