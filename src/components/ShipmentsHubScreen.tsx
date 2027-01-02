import {
  AlertCircle,
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FileSpreadsheet,
  MessageCircle,
  Package,
  Phone,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Truck,
  User,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CLIENT_POLL_MS } from '../config/polling';
import { useRefreshCooldown } from '../hooks/useRefreshCooldown';
import { useVisibilityPolling } from '../hooks/useVisibilityPolling';
import {
  ApiError,
  fetchShipments,
  getStoredCurrencySymbol,
} from '../services/api';
import { BranchMode, RouteId, Shipment, TenantBranding } from '../types/logistics';
import {
  buildCustomerWhatsAppUrl,
  computeSingleMapFinancials,
  formatCleanNumber,
  formatMerchantStatusLabel,
} from '../utils/formatters';
import { VoiceInputButton } from './VoiceInputButton';
import { WaybillPrintModal } from './WaybillPrintModal';

interface ShipmentsHubScreenProps {
  initialScope?: 'active' | 'returns' | 'all';
  branding?: TenantBranding | null;
  isSingleBranch?: boolean;
  branchMode?: BranchMode;
  liveMapEnabled?: boolean;
  onCopyAwb: (awb: string) => void;
  onTrackShipment: (shipment: Shipment) => void;
  onNavigate: (route: RouteId) => void;
  onShowToast: (msg: string) => void;
}

const STATUS_CHIPS: { id: string; label: string; statusId: string }[] = [
  { id: 'all', label: 'الكل', statusId: '' },
  { id: '1', label: 'بالمخزن', statusId: '1' },
  { id: '2', label: 'قيد التوصيل', statusId: '2' },
  { id: '4', label: 'تم التسليم', statusId: '4' },
  { id: '5', label: 'المرتجعات', statusId: '5' },
  { id: '7', label: 'الملغاة', statusId: '7' },
];

export const ShipmentsHubScreen: React.FC<ShipmentsHubScreenProps> = ({
  initialScope = 'active',
  branding,
  isSingleBranch = false,
  branchMode,
  liveMapEnabled = true,
  onCopyAwb,
  onTrackShipment,
  onNavigate,
  onShowToast,
}) => {
  const isSingleMap = (branchMode ?? branding?.branchMode) === 'single_map';
  const statusChips = isSingleMap
    ? STATUS_CHIPS.map((chip) => {
        if (chip.id === '1') return { ...chip, label: 'بانتظار مندوب' };
        if (chip.id === '2') return { ...chip, label: 'في طريقه للعميل' };
        if (chip.id === '4') return { ...chip, label: 'تم التسليم' };
        return chip;
      })
    : STATUS_CHIPS;
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'active' | 'returns'>(
    initialScope === 'returns' ? 'returns' : 'active'
  );
  const [statusId, setStatusId] = useState<string>(initialScope === 'returns' ? '5' : '');
  const [page, setPage] = useState(1);

  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [listCurrency, setListCurrency] = useState<string>(() => getStoredCurrencySymbol());
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printShipment, setPrintShipment] = useState<Shipment | null>(null);

  const inFlightRef = useRef(false);
  const pendingReloadRef = useRef(false);
  const lastFetchAtRef = useRef<number>(0);
  const { isCoolingDown, cooldownSeconds, runWithCooldown } = useRefreshCooldown();

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setDebouncedSearch(searchInput.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadShipments = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (inFlightRef.current) {
        if (!options.silent) {
          pendingReloadRef.current = true;
        }
        return;
      }
      inFlightRef.current = true;
      lastFetchAtRef.current = Date.now();
      if (options.silent) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const scope = statusId ? 'all' : activeTab;
        const res = await fetchShipments({
          scope,
          search: debouncedSearch,
          status_id: statusId,
          page,
        });
        setShipments(res.shipments);
        setTotal(res.total);
        setTotalPages(res.totalPages);
        if (res.currencySymbol) {
          setListCurrency(res.currencySymbol);
        }
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'تعذر تحميل قائمة الشحنات';
        setError(msg);
      } finally {
        inFlightRef.current = false;
        lastFetchAtRef.current = Date.now();
        setLoading(false);
        setIsRefreshing(false);
        if (pendingReloadRef.current) {
          pendingReloadRef.current = false;
          void loadShipments({ silent: false });
        }
      }
    },
    [activeTab, statusId, debouncedSearch, page]
  );

  useEffect(() => {
    void loadShipments({ silent: false });
  }, [loadShipments]);

  useVisibilityPolling({
    enabled: true,
    onPoll: () => loadShipments({ silent: true }),
    lastFetchAtRef,
    intervalMs: CLIENT_POLL_MS,
  });

  const handleManualRefresh = useCallback(() => {
    if (inFlightRef.current) return;
    runWithCooldown(() => loadShipments({ silent: true }));
  }, [loadShipments, runWithCooldown]);

  const handleTabSwitch = (tab: 'active' | 'returns') => {
    setActiveTab(tab);
    setStatusId(tab === 'returns' ? '5' : '');
    setPage(1);
  };

  return (
    <div className="flex flex-col w-full gap-4 text-right">
      {/* Operational Telemetry Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-container-low px-4 py-2.5 rounded-xl shadow-sm">
        <div className="flex items-center gap-2 text-xs text-on-surface-variant font-telemetry">
          <span className="font-semibold text-secondary">إجمالي النتائج: {total} شحنة</span>
          <span aria-hidden="true">·</span>
          <span>صفحة {page} من {totalPages}</span>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('bulk-import')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-secondary/15 hover:bg-secondary/25 text-secondary text-xs font-bold transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>استيراد شيت</span>
          </button>
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={loading || isRefreshing || isCoolingDown}
            className="flex items-center gap-1.5 text-xs text-tertiary font-semibold hover:underline disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isCoolingDown ? `تحديث الآن (${cooldownSeconds}ث)` : 'تحديث الآن'}</span>
          </button>
        </div>
      </div>

      {/* Smart Search Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-on-surface-variant">
            <Search className="w-5 h-5" />
          </div>
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="ابحث برقم التتبع، اسم المستلم، أو الجوال..."
            className="w-full h-11 bg-surface-container-low text-on-surface placeholder:text-outline text-right pr-10 pl-12 rounded-xl focus:outline-none focus:bg-surface-container focus:ring-1 focus:ring-primary/40 transition-colors text-xs"
          />
          <button
            type="button"
            onClick={() => {
              if (shipments[0]) {
                setSearchInput(shipments[0].trackingNumber);
                onShowToast(`بحث عن البوليصة: ${shipments[0].trackingNumber}`);
              }
            }}
            aria-label="مسح الباركود السريع"
            className="absolute inset-y-1 left-1 px-2.5 flex items-center justify-center rounded-lg bg-surface-container hover:bg-surface-container-high text-primary hover:text-secondary transition-all active:scale-95"
          >
            <QrCode className="w-5 h-5" />
          </button>
        </div>
        <VoiceInputButton
          fieldKey="shipments-search"
          append={false}
          value={searchInput}
          onValueChange={setSearchInput}
          label="البحث الصوتي عن الشحنات"
          onError={onShowToast}
        />
        <button
          type="button"
          onClick={() => {
            setSearchInput('');
            setStatusId('');
            setPage(1);
            void loadShipments();
          }}
          aria-label="إعادة تعيين الفلاتر"
          className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl bg-surface-container-low hover:bg-surface-container text-on-surface-variant hover:text-on-surface active:scale-95 transition-all"
        >
          <SlidersHorizontal className="w-5 h-5" />
        </button>
      </div>

      {/* Horizontal Scrollable Interactive Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
        {statusChips.map((chip) => {
          const isSelected = statusId === chip.statusId;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                setStatusId(chip.statusId);
                if (chip.statusId === '5') setActiveTab('returns');
                else setActiveTab('active');
                setPage(1);
              }}
              className={`shrink-0 flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                isSelected
                  ? 'bg-secondary-container text-on-secondary-container shadow-sm'
                  : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span>{chip.label}</span>
            </button>
          );
        })}
      </div>

      {/* Primary Sub-Tabs Matrix */}
      <div className="grid grid-cols-2 p-1 bg-surface-container-lowest rounded-xl shadow-inner">
        <button
          type="button"
          onClick={() => handleTabSwitch('active')}
          className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-all ${
            activeTab === 'active'
              ? 'bg-surface-container-high text-on-surface shadow-sm'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <Truck className="w-4 h-4 text-secondary" />
          <span>الشحنات الحالية</span>
        </button>
        <button
          type="button"
          onClick={() => handleTabSwitch('returns')}
          className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-all ${
            activeTab === 'returns'
              ? 'bg-surface-container-high text-on-surface shadow-sm'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <RotateCcw className="w-4 h-4 text-error" />
          <span>سجل المرتجعات</span>
        </button>
      </div>

      {/* Fleet Map Link Banner */}
      {liveMapEnabled && (
        <div className="flex items-center justify-between p-3 bg-gradient-to-r from-primary-container via-surface-container-low to-surface-container-low rounded-xl shadow-sm gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center text-primary shrink-0">
              <BadgeCheck className="w-5 h-5" />
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-bold text-on-surface leading-tight">
                متابعة الشحنات عبر الخريطة
              </span>
              <span className="text-xs text-on-surface-variant">
                تتبع حي برقم البوليصة لمعرفة المسار وموقع التوصيل
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('live-fleet-map')}
            className="px-3.5 py-2 rounded-lg bg-primary-container hover:bg-surface-container-high text-primary text-xs font-bold active:scale-95 transition-all whitespace-nowrap shrink-0"
          >
            الخريطة
          </button>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="bg-error-container/25 border border-error/20 rounded-xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-error font-semibold">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadShipments()}
            className="px-3 py-1.5 rounded-lg bg-error text-on-error text-xs font-bold shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Loading / Empty / Data List */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-44 bg-surface-container-low rounded-xl" />
          ))}
        </div>
      ) : shipments.length === 0 ? (
        <div className="bg-surface-container-low rounded-xl p-8 text-center flex flex-col items-center gap-3">
          <Package className="w-9 h-9 text-outline" />
          <div className="text-sm font-bold text-on-surface">لا توجد شحنات مطابقة</div>
          <p className="text-xs text-on-surface-variant">
            لم يتم العثور على شحنات وفق الفلاتر الحالية.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setStatusId('');
              setActiveTab('active');
              setPage(1);
            }}
            className="px-4 py-2 rounded-lg bg-secondary text-on-secondary text-xs font-bold"
          >
            عرض جميع الشحنات
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {shipments.map((s) => {
              const isTransit = isSingleMap
                ? [5, 6, 7].includes(s.statusId)
                : s.statusKey === 'in_transit';
              const isDelivered = isSingleMap
                ? [8, 10].includes(s.statusId)
                : s.statusKey === 'delivered';
              const isReturned = isSingleMap
                ? [9, 11, 12, 13, 14].includes(s.statusId) || s.statusKey === 'cancelled'
                : s.statusKey === 'returned' || s.statusKey === 'cancelled';
              const hasAssignedCourier = Boolean(s.courierId || s.courierName);

              return (
                <article
                  key={s.id}
                  className="relative flex flex-col justify-between bg-surface-container-low rounded-xl p-4 shadow-md overflow-hidden transition-colors hover:bg-surface-container border border-outline-variant/10"
                >
                  {/* Card Header */}
                  <div className="flex items-center justify-between gap-2 pb-3">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      {isTransit ? (
                        <Truck className="w-4 h-4 text-tertiary" />
                      ) : isDelivered ? (
                        <CheckCircle2 className="w-4 h-4 text-secondary" />
                      ) : isReturned ? (
                        <AlertTriangle className="w-4 h-4 text-error" />
                      ) : isSingleMap && hasAssignedCourier ? (
                        <Truck className="w-4 h-4 text-primary" />
                      ) : (
                        <Package className="w-4 h-4 text-primary" />
                      )}
                      <span
                        className={
                          isTransit
                            ? 'text-tertiary'
                            : isDelivered
                            ? 'text-secondary'
                            : isReturned
                            ? 'text-error'
                            : 'text-primary'
                        }
                      >
                        {formatMerchantStatusLabel({
                          isSingleMap,
                          statusKey: s.statusKey,
                          statusLabel: s.statusLabel,
                          statusId: s.statusId,
                          hasCourier: hasAssignedCourier,
                        })}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <span className="font-telemetry text-xs font-bold text-primary tracking-wider" dir="ltr">
                        {s.trackingNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() => onCopyAwb(s.trackingNumber)}
                        title="نسخ رقم البوليصة"
                        className="text-on-surface-variant hover:text-primary transition-colors p-1 rounded"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="flex flex-col gap-2 bg-surface-container-lowest/60 rounded-lg p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-surface-container-high text-on-surface">
                          <User className="w-4 h-4" />
                        </div>
                        <div className="flex flex-col">
                          <span className="text-sm font-bold text-on-surface">{s.customerName}</span>
                          <span className="text-xs text-on-surface-variant">
                            {[s.governorate, s.area, s.neighborhood].filter(Boolean).join(' - ') ||
                              s.fullAddress}
                          </span>
                          {isSingleMap && s.returnPendingConfirmation && !s.returnConfirmed && (
                            <span className="mt-1 inline-flex items-center gap-1 self-start px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-400 text-[10px] font-bold">
                              <RotateCcw className="w-3 h-3 shrink-0" />
                              <span>
                                مرتجع بانتظار تأكيد الاستلام
                                {s.returnType === 'partial' ? ' (جزئي)' : ' (كلي)'}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      {(() => {
                        const fin = isSingleMap ? computeSingleMapFinancials(s) : null;
                        const displayAmount = fin ? fin.totalDue : s.totalAmount;
                        return (
                          <div className="flex flex-col items-end shrink-0">
                            <div className="flex items-baseline gap-1">
                              <span className="font-telemetry text-lg font-bold text-secondary">
                                {formatCleanNumber(displayAmount)}
                              </span>
                              <span className="text-[11px] text-on-surface-variant">
                                {s.currencySymbol || listCurrency}
                              </span>
                            </div>
                            <span className="text-[11px] text-on-surface-variant">
                              {fin
                                ? fin.paymentLabel
                                : s.paymentMethod === 'prepaid_full'
                                ? 'مدفوع مسبقاً بالكامل'
                                : s.paymentMethod === 'prepaid_customer_shipping'
                                ? 'مدفوع مسبقاً (الشحن فقط)'
                                : s.paymentMethod === 'prepaid' && s.totalAmount <= 0
                                ? 'مدفوع مسبقاً'
                                : 'الدفع عند الاستلام'}
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                    <div className="flex items-center justify-between pt-1.5 text-on-surface-variant text-xs border-t border-outline-variant/10">
                      <div className="flex items-center gap-1 font-telemetry" dir="ltr">
                        <Phone className="w-3.5 h-3.5" />
                        <span>{s.customerPhone || '—'}</span>
                      </div>
                      <div className="flex items-center gap-1 font-telemetry">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{s.createdAt}</span>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
                    <button
                      type="button"
                      onClick={() => onTrackShipment(s)}
                      className="flex-1 min-w-[110px] flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface text-xs font-semibold transition-colors active:scale-95"
                    >
                      <Eye className="w-4 h-4 text-primary shrink-0" />
                      <span>التفاصيل والتتبع</span>
                    </button>
                    <a
                      href={buildCustomerWhatsAppUrl({
                        phone: s.customerPhone || '',
                        trackingNumber: s.trackingNumber,
                        customerName: s.customerName,
                        contentDescription: s.contentDescription,
                        paymentMethod: s.paymentMethod,
                        codAmount: isSingleMap
                          ? computeSingleMapFinancials(s).totalDue
                          : s.totalAmount,
                        shippingFee: s.shippingFee,
                        currencySymbol: s.currencySymbol || listCurrency,
                        branding,
                        companyName: s.companyName,
                        isSingleMap,
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="ابعت للعميل واتساب"
                      className="flex items-center justify-center gap-1 py-2.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors active:scale-95"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>واتساب</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => setPrintShipment(s)}
                      className="flex items-center justify-center gap-1 py-2.5 px-3 rounded-lg bg-secondary/15 hover:bg-secondary/25 text-secondary text-xs font-semibold transition-colors active:scale-95"
                    >
                      <Printer className="w-4 h-4 shrink-0" />
                      <span>طباعة</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-4 py-2 rounded-lg bg-surface-container text-on-surface text-xs font-semibold disabled:opacity-40"
              >
                السابق
              </button>
              <span className="font-telemetry text-xs text-on-surface-variant">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-4 py-2 rounded-lg bg-surface-container text-on-surface text-xs font-semibold disabled:opacity-40"
              >
                التالي
              </button>
            </div>
          )}
        </>
      )}

      {printShipment && (
        <WaybillPrintModal
          shipmentId={printShipment.id}
          fallbackShipment={printShipment}
          branding={branding}
          isSingleBranch={isSingleBranch}
          currencySymbol={printShipment.currencySymbol || listCurrency}
          onClose={() => setPrintShipment(null)}
        />
      )}
    </div>
  );
};
