import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Banknote,
  CheckCircle2,
  ChevronLeft,
  MapPin,
  Navigation,
  Package,
  Printer,
  ReceiptText,
  RotateCcw,
  Store,
  Truck,
  Wallet,
  Zap,
} from 'lucide-react';
import React, { useState } from 'react';
import { getStoredCurrencySymbol } from '../services/api';
import {
  BranchMode,
  DashboardData,
  MerchantProfile,
  RouteId,
  Shipment,
  TenantBranding,
} from '../types/logistics';
import {
  computeSingleMapFinancials,
  formatCleanNumber,
  formatMerchantStatusLabel,
} from '../utils/formatters';
import { WaybillPrintModal } from './WaybillPrintModal';

interface DashboardScreenProps {
  merchant: MerchantProfile;
  branding?: TenantBranding | null;
  isSingleBranch?: boolean;
  branchMode?: BranchMode;
  liveMapEnabled?: boolean;
  quickDispatchActive?: boolean;
  data: DashboardData | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNavigate: (route: RouteId) => void;
  onTrackShipment: (shipment: Shipment) => void;
  onReviewReturns: () => void;
  onRequestPayout: () => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  merchant,
  branding,
  isSingleBranch = false,
  branchMode,
  liveMapEnabled = true,
  quickDispatchActive = false,
  data,
  loading,
  error,
  onRetry,
  onNavigate,
  onTrackShipment,
  onReviewReturns,
  onRequestPayout,
}) => {
  const isSingleMap = (branchMode ?? branding?.branchMode) === 'single_map';
  const [printShipment, setPrintShipment] = useState<Shipment | null>(null);
  const stats = data?.stats || {
    total: 0,
    inWarehouse: 0,
    inTransit: 0,
    delivered: 0,
    returned: 0,
    cancelled: 0,
  };
  const availableBalance = data?.availableBalance ?? merchant.availableBalance;
  const pendingBalance = data?.pendingBalance ?? merchant.pendingBalance;
  const recentOrders = data?.recentShipments || [];
  const activeCurrency =
    data?.currencySymbol || merchant.currencySymbol || getStoredCurrencySymbol();

  return (
    <div className="flex flex-col w-full space-y-5 text-right">
      {/* Top 2-Column Split on Desktop: Greeting Command Header + Financial Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Greeting & Merchant Profile Command Header */}
        <section className="lg:col-span-7 bg-surface-container rounded-xl p-4 lg:p-5 shadow-lg relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-start justify-between relative z-10 gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-secondary">متصل · الخدمة نشطة</span>
              <h1 className="text-xl lg:text-2xl font-bold text-on-surface mt-0.5 text-balance">
                أهلاً بك، {merchant.storeName}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-on-surface-variant text-xs mt-1">
                {merchant.ownerName && (
                  <span className="text-on-surface font-medium">{merchant.ownerName}</span>
                )}
                {!isSingleBranch && (
                  <>
                    {merchant.ownerName && <span aria-hidden="true">·</span>}
                    <span className="inline-flex items-center gap-1">
                      <Store className="w-3.5 h-3.5 text-secondary" />
                      {merchant.branchName || 'الفرع الرئيسي'}
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className="w-11 h-11 rounded-lg bg-surface-container-high flex items-center justify-center text-primary shadow-sm shrink-0">
              <BadgeCheck className="w-6 h-6" />
            </div>
          </div>

          <div className="mt-5 pt-2 relative z-10">
            <button
              type="button"
              onClick={() =>
                onNavigate(quickDispatchActive ? 'quick-order' : 'create-dispatch-order')
              }
              className="w-full flex items-center justify-between px-4 py-3 rounded-lg bg-secondary text-on-secondary text-sm font-bold shadow-md active:scale-[0.98] transition-all group"
            >
              <span className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-on-secondary/15 flex items-center justify-center">
                  <Zap className="w-4 h-4" />
                </span>
                <span>
                  {quickDispatchActive
                    ? 'طلب سريع — أسهل من الورقة والقلم'
                    : 'إضافة شحنة جديدة ومستعجلة'}
                </span>
              </span>
              <ArrowLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
            </button>
          </div>
        </section>

        {/* Merchant Financial Snapshot Card */}
        <section className="lg:col-span-5 bg-surface-container rounded-xl p-4 lg:p-5 shadow-md flex flex-col justify-between space-y-4 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-surface-container-highest text-secondary flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
              <span className="text-base font-bold text-on-surface">الملخص المالي الفوري</span>
            </div>
            <span className="text-xs font-semibold text-secondary">محفظة معتمدة</span>
          </div>

          {loading && !data ? (
            <div className="grid grid-cols-2 gap-3 animate-pulse">
              <div className="h-20 bg-surface-container-low rounded-lg" />
              <div className="h-20 bg-surface-container-low rounded-lg" />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-surface-container-low p-3 rounded-lg flex flex-col justify-between">
                <span className="text-xs text-on-surface-variant">الرصيد المتاح</span>
                <div className="mt-2">
                  <span className="text-xl font-bold text-secondary font-telemetry">
                    {availableBalance.toLocaleString('en-US')}
                  </span>
                  <span className="text-[11px] text-on-surface-variant mr-1">{activeCurrency}</span>
                </div>
              </div>
              <div className="bg-surface-container-low p-3 rounded-lg flex flex-col justify-between">
                <span className="text-xs text-on-surface-variant">قيد التحصيل (COD)</span>
                <div className="mt-2">
                  <span className="text-xl font-bold text-tertiary font-telemetry">
                    {pendingBalance.toLocaleString('en-US')}
                  </span>
                  <span className="text-[11px] text-on-surface-variant mr-1">{activeCurrency}</span>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onRequestPayout}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-surface-container-highest text-on-surface hover:bg-surface-bright transition-colors text-xs font-semibold active:scale-[0.99]"
          >
            <Banknote className="w-4 h-4 text-secondary" />
            <span>عرض المحفظة وفواتير التسوية</span>
          </button>
        </section>
      </div>

      {/* Error State Banner */}
      {error && (
        <div className="bg-error-container/25 border border-error/20 rounded-xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-error font-semibold">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded-lg bg-error text-on-error text-xs font-bold shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Visual Metrics Grid (Operational Stats: بالمخزن، قيد التوصيل، تم التسليم، مرتجعات، ملغي) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-secondary" />
            <h2 className="text-base font-bold text-on-surface">إحصائيات الشحن الحية</h2>
          </div>
          <span className="text-xs text-on-surface-variant font-telemetry">
            ملغي: {stats.cancelled.toLocaleString('en-US')} · إجمالي: {stats.total.toLocaleString('en-US')}
          </span>
        </div>

        {loading && !data ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 bg-surface-container rounded-lg" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {/* In Warehouse */}
            <button
              type="button"
              onClick={() => onNavigate('shipments-hub')}
              className="bg-surface-container rounded-lg p-3.5 flex flex-col justify-between shadow-sm text-right hover:bg-surface-container-high transition-colors"
            >
              <div className="flex items-start justify-between w-full">
                <div className="w-9 h-9 rounded-md bg-primary-container text-primary flex items-center justify-center">
                  <Package className="w-5 h-5" />
                </div>
                <span className="text-xs font-semibold text-primary">
                  {isSingleMap ? 'بانتظار مندوب' : 'بالمخزن'}
                </span>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-bold text-on-surface font-telemetry">
                  {stats.inWarehouse.toLocaleString('en-US')}
                </div>
                <span className="text-xs text-on-surface-variant">
                  {isSingleMap ? 'جاري البحث عن الأقرب' : 'جاهز للخروج'}
                </span>
              </div>
            </button>

            {/* In Transit */}
            <button
              type="button"
              onClick={() => onNavigate(liveMapEnabled ? 'live-fleet-map' : 'shipments-hub')}
              className="bg-surface-container rounded-lg p-3.5 flex flex-col justify-between shadow-sm text-right hover:bg-surface-container-high transition-colors"
            >
              <div className="flex items-start justify-between w-full">
                <div className="w-9 h-9 rounded-md bg-tertiary-container text-tertiary flex items-center justify-center">
                  <Truck className="w-5 h-5" />
                </div>
                <span className="text-xs font-semibold text-tertiary">
                  {isSingleMap ? 'مع المندوب' : 'نشط'}
                </span>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-bold text-tertiary font-telemetry">
                  {stats.inTransit.toLocaleString('en-US')}
                </div>
                <span className="text-xs text-on-surface-variant">
                  {isSingleMap ? 'تم الاستلام — في طريقه للعميل' : 'قيد التوصيل'}
                </span>
              </div>
            </button>

            {/* Delivered */}
            <button
              type="button"
              onClick={() => onNavigate('shipments-hub')}
              className="bg-surface-container rounded-lg p-3.5 flex flex-col justify-between shadow-sm text-right hover:bg-surface-container-high transition-colors"
            >
              <div className="flex items-start justify-between w-full">
                <div className="w-9 h-9 rounded-md bg-secondary-container text-on-secondary-container flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <span className="text-xs font-semibold text-secondary">مكتمل</span>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-bold text-secondary font-telemetry">
                  {stats.delivered.toLocaleString('en-US')}
                </div>
                <span className="text-xs text-on-surface-variant">
                  {isSingleMap ? 'تم التسليم' : 'تم التسليم بنجاح'}
                </span>
              </div>
            </button>

            {/* Returns */}
            <div className="bg-surface-container rounded-lg p-3.5 flex flex-col justify-between shadow-sm hover:bg-surface-container-high transition-colors">
              <div className="flex items-start justify-between">
                <div className="w-9 h-9 rounded-md bg-error-container text-on-error-container flex items-center justify-center">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <button
                  type="button"
                  onClick={onReviewReturns}
                  className="text-xs font-bold text-error bg-error/10 hover:bg-error/20 px-2.5 py-1 rounded transition-colors"
                >
                  مراجعة
                </button>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-bold text-error font-telemetry">
                  {stats.returned.toLocaleString('en-US')}
                </div>
                <span className="text-xs text-on-surface-variant">مرتجعات</span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Latest 10 Shipments Section */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5">
            <ReceiptText className="w-4 h-4 text-primary" />
            <h2 className="text-base font-bold text-on-surface">أحدث الشحنات اليومية</h2>
          </div>
          <span className="text-xs text-on-surface-variant">آخر 10 شحنات</span>
        </div>

        {loading && !data ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-36 bg-surface-container rounded-lg" />
            ))}
          </div>
        ) : recentOrders.length === 0 ? (
          <div className="bg-surface-container rounded-xl p-8 text-center space-y-3 flex flex-col items-center">
            <Package className="w-9 h-9 text-outline" />
            <div className="text-sm font-bold text-on-surface">لا توجد شحنات مسجلة حتى الآن</div>
            <p className="text-xs text-on-surface-variant">
              ابدأ بإضافة شحنتك الأولى الآن لمتابعتها مباشرة من لوحة التحكم.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('create-dispatch-order')}
              className="px-4 py-2 rounded-lg bg-secondary text-on-secondary text-xs font-bold"
            >
              إضافة شحنة جديدة
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {recentOrders.map((shipment) => (
              <div
                key={shipment.id}
                className="bg-surface-container rounded-lg p-4 shadow-sm space-y-3 relative flex flex-col justify-between"
              >
                <div className="flex items-center justify-between">
                  <span
                    className="text-xs font-bold text-on-surface font-telemetry tracking-wider"
                    dir="ltr"
                  >
                    {shipment.trackingNumber}
                  </span>
                  <span
                    className={`text-xs font-semibold flex items-center gap-1 ${
                      (isSingleMap ? [5, 6, 7].includes(shipment.statusId) : shipment.statusKey === 'in_transit')
                        ? 'text-tertiary'
                        : (isSingleMap ? [8, 10].includes(shipment.statusId) : shipment.statusKey === 'delivered')
                        ? 'text-secondary'
                        : (isSingleMap
                            ? [9, 11, 12, 13, 14].includes(shipment.statusId) || shipment.statusKey === 'cancelled'
                            : shipment.statusKey === 'returned' || shipment.statusKey === 'cancelled')
                        ? 'text-error'
                        : 'text-primary'
                    }`}
                  >
                    {(isSingleMap ? [5, 6, 7].includes(shipment.statusId) : shipment.statusKey === 'in_transit') ? (
                      <Truck className="w-3.5 h-3.5" />
                    ) : (isSingleMap ? [8, 10].includes(shipment.statusId) : shipment.statusKey === 'delivered') ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (isSingleMap
                        ? [9, 11, 12, 13, 14].includes(shipment.statusId) || shipment.statusKey === 'cancelled'
                        : shipment.statusKey === 'returned' || shipment.statusKey === 'cancelled') ? (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    ) : isSingleMap && (shipment.courierId || shipment.courierName) ? (
                      <Truck className="w-3.5 h-3.5" />
                    ) : (
                      <Package className="w-3.5 h-3.5" />
                    )}
                    {formatMerchantStatusLabel({
                      isSingleMap,
                      statusKey: shipment.statusKey,
                      statusLabel: shipment.statusLabel,
                      statusId: shipment.statusId,
                      hasCourier: Boolean(shipment.courierId || shipment.courierName),
                    })}
                  </span>
                </div>

                <div className="flex items-start justify-between pt-1">
                  <div className="space-y-0.5">
                    <div className="text-base font-bold text-on-surface">{shipment.customerName}</div>
                    <div className="flex items-center gap-1 text-on-surface-variant text-xs">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {[shipment.governorate, shipment.area, shipment.neighborhood]
                          .filter(Boolean)
                          .join('، ') ||
                          shipment.fullAddress ||
                          'عنوان العميل'}
                      </span>
                    </div>
                  </div>

                  {(() => {
                    const fin = isSingleMap ? computeSingleMapFinancials(shipment) : null;
                    const displayAmount = fin ? fin.totalDue : shipment.totalAmount;
                    return (
                      <div className="text-left">
                        <div className="font-telemetry text-lg font-bold text-on-surface">
                          {fin
                            ? formatCleanNumber(displayAmount)
                            : shipment.totalAmount.toLocaleString('en-US')}{' '}
                          <span className="text-[11px] font-normal text-on-surface-variant">
                            {shipment.currencySymbol || activeCurrency}
                          </span>
                        </div>
                        <span
                          className={`text-[11px] font-semibold ${
                            fin
                              ? fin.totalDue > 0
                                ? 'text-tertiary'
                                : 'text-secondary'
                              : shipment.paymentMethod === 'cod' || shipment.totalAmount > 0
                              ? 'text-tertiary'
                              : 'text-secondary'
                          }`}
                        >
                          {fin
                            ? fin.paymentLabel
                            : shipment.paymentMethod === 'prepaid_full'
                            ? 'مدفوع مسبقاً بالكامل'
                            : shipment.paymentMethod === 'prepaid_customer_shipping'
                            ? 'مدفوع مسبقاً (الشحن فقط)'
                            : shipment.paymentMethod === 'prepaid' && shipment.totalAmount <= 0
                            ? 'مدفوع إلكترونياً'
                            : 'COD الدفع عند الاستلام'}
                        </span>
                      </div>
                    );
                  })()}
                </div>

                <div className="pt-2 flex items-center justify-between border-t border-outline-variant/10">
                  <span className="text-xs text-on-surface-variant font-telemetry">
                    {shipment.createdAt}
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPrintShipment(shipment)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-surface-container-high hover:bg-surface-container-highest text-on-surface text-xs font-semibold transition-colors"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>البوليصة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onTrackShipment(shipment)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded bg-surface-container-high hover:bg-surface-container-highest text-primary text-xs font-semibold transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>التفاصيل</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* View All Action Button */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => onNavigate('shipments-hub')}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-surface-container-high text-on-surface hover:bg-surface-container-highest text-sm font-semibold transition-colors shadow-sm"
          >
            <span>عرض جميع الشحنات والسجلات</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      </section>

      {printShipment && (
        <WaybillPrintModal
          shipmentId={printShipment.id}
          fallbackShipment={printShipment}
          merchant={merchant}
          branding={branding}
          isSingleBranch={isSingleBranch}
          currencySymbol={printShipment.currencySymbol || activeCurrency}
          onClose={() => setPrintShipment(null)}
        />
      )}
    </div>
  );
};
