import {
  CheckCheck,
  FileSpreadsheet,
  LayoutDashboard,
  Map,
  Navigation,
  Package,
  Plus,
  PlusSquare,
  RefreshCw,
  Wallet,
  Zap,
} from 'lucide-react';
import React from 'react';
import {
  BUILD_APP_NAME,
  getStoredCurrencySymbol,
  LOCAL_TENANT_LOGO_URL,
} from '../services/api';
import { MerchantProfile, RouteId, TenantBranding } from '../types/logistics';
import { AnimatedAvatar } from './AnimatedAvatar';
import { OfflineIndicator } from './PWAComponents';
import { SafeImage } from './SafeImage';

interface ShellProps {
  activeRoute: RouteId;
  onNavigate: (route: RouteId) => void;
  merchant: MerchantProfile;
  branding?: TenantBranding | null;
  brandingLoading?: boolean;
  isSingleBranch?: boolean;
  liveMapEnabled?: boolean;
  quickDispatchActive?: boolean;
  onRefresh?: () => void;
  toastMessage: string | null;
  children: React.ReactNode;
}

const NAV_ITEMS: {
  id: RouteId;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  desktopOnly?: boolean;
}[] = [
  { id: 'merchant-dashboard', label: 'الرئيسية', Icon: LayoutDashboard },
  { id: 'shipments-hub', label: 'الشحنات', Icon: Package },
  { id: 'create-dispatch-order', label: 'شحنة جديدة', Icon: PlusSquare },
  { id: 'bulk-import', label: 'استيراد شيت', Icon: FileSpreadsheet, desktopOnly: true },
  { id: 'live-fleet-map', label: 'الخريطة', Icon: Map },
  { id: 'merchant-wallet-account', label: 'المالية', Icon: Wallet },
];

export const Shell: React.FC<ShellProps> = ({
  activeRoute,
  onNavigate,
  merchant,
  branding,
  brandingLoading = false,
  isSingleBranch = false,
  liveMapEnabled = true,
  quickDispatchActive = false,
  onRefresh,
  toastMessage,
  children,
}) => {
  const activeCurrency = merchant?.currencySymbol || getStoredCurrencySymbol();
  const hasBrandName = Boolean(
    branding?.name?.trim() || merchant?.companyName?.trim() || BUILD_APP_NAME
  );
  const brandName =
    branding?.name?.trim() || merchant?.companyName?.trim() || BUILD_APP_NAME || '';
  const brandLogo =
    branding?.logoUrl || merchant?.companyLogoUrl || LOCAL_TENANT_LOGO_URL;
  const visibleNavItems = NAV_ITEMS
    .filter((item) => liveMapEnabled || item.id !== 'live-fleet-map')
    .map((item) =>
      quickDispatchActive && item.id === 'create-dispatch-order'
        ? { ...item, id: 'quick-order' as RouteId, label: 'طلب سريع', Icon: Zap }
        : item
    );
  const primaryCreateRoute: RouteId = quickDispatchActive
    ? 'quick-order'
    : 'create-dispatch-order';

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col lg:flex-row overflow-x-hidden">
      {/* Desktop RTL Right Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:right-0 bg-surface-container-low border-l border-outline-variant/20 z-40">
        <div className="p-5 flex items-center gap-3 border-b border-outline-variant/15">
          <div className="relative shrink-0 w-10 h-10 rounded-xl bg-white p-1.5 flex items-center justify-center ring-1 ring-secondary/40">
            <SafeImage
              src={brandLogo}
              fallbackSrc={LOCAL_TENANT_LOGO_URL}
              alt={brandName || 'شعار الشركة'}
              className="w-full h-full object-contain"
              fallbackIcon="local_shipping"
            />
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-secondary rounded-full ring-2 ring-surface-container-low" />
          </div>
          <div className="flex flex-col text-right min-w-0 flex-1">
            {hasBrandName ? (
              <div className="flex items-center gap-1.5">
                <span className="text-base font-bold text-on-surface truncate">{brandName}</span>
                <span className="text-[11px] text-secondary font-semibold shrink-0">· متصل</span>
              </div>
            ) : brandingLoading ? (
              <div className="h-4 w-28 rounded bg-surface-container-high animate-pulse my-0.5" />
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="text-base font-bold text-on-surface truncate">بوابة التاجر</span>
                <span className="text-[11px] text-secondary font-semibold shrink-0">· متصل</span>
              </div>
            )}
            <span className="text-xs text-on-surface-variant truncate">مركز تحكم التاجر</span>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1.5" aria-label="التنقل الرئيسي">
          {visibleNavItems.map((item) => {
            const isActive =
              activeRoute === item.id ||
              (quickDispatchActive &&
                item.id === 'quick-order' &&
                activeRoute === 'create-dispatch-order');
            const isCreate =
              item.id === 'create-dispatch-order' || item.id === 'quick-order';
            const IconComponent = item.Icon;
            if (isCreate) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl font-semibold text-sm transition-colors my-2 whitespace-nowrap ${
                    isActive
                      ? 'bg-secondary text-on-secondary shadow-md'
                      : 'bg-secondary/15 text-secondary hover:bg-secondary hover:text-on-secondary'
                  }`}
                >
                  <IconComponent className="w-5 h-5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-surface-container-highest text-secondary font-semibold'
                    : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                }`}
              >
                <IconComponent className="w-5 h-5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-outline-variant/15 space-y-3">
          <button
            type="button"
            onClick={() => onNavigate('merchant-wallet-account')}
            className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high transition-colors text-right"
          >
            <AnimatedAvatar variant="merchant" size="sm" label={merchant?.storeName || 'حساب التاجر'} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-on-surface truncate">{merchant?.storeName || 'حساب التاجر'}</div>
              <div className="text-[11px] text-on-surface-variant truncate">
                {merchant?.ownerName || (!isSingleBranch ? merchant?.branchName : '') || ''}
              </div>
            </div>
          </button>
        </div>
      </aside>

      {/* Mobile Fixed Top Header */}
      <header className="lg:hidden fixed top-0 inset-x-0 z-40 pt-safe bg-surface/95 border-b border-outline-variant/10 shadow-[0_1px_8px_rgba(0,0,0,0.25)]">
        <div className="h-16 px-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => onNavigate('merchant-dashboard')}
            className="flex items-center gap-3 text-right min-w-0"
          >
            <div className="relative shrink-0 flex items-center justify-center w-9 h-9 rounded-xl bg-white p-1 ring-1 ring-secondary/40">
              <SafeImage
                src={brandLogo}
                fallbackSrc={LOCAL_TENANT_LOGO_URL}
                alt={brandName || 'شعار الشركة'}
                className="w-full h-full object-contain"
                fallbackIcon="local_shipping"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-secondary rounded-full ring-2 ring-surface" />
            </div>
            <div className="flex flex-col text-right min-w-0">
              {hasBrandName ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-bold text-on-surface truncate">{brandName}</span>
                  <span className="text-[11px] text-secondary font-semibold shrink-0">· متصل</span>
                </div>
              ) : brandingLoading ? (
                <div className="h-4 w-24 rounded bg-surface-container-high animate-pulse my-0.5" />
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-bold text-on-surface truncate">بوابة التاجر</span>
                  <span className="text-[11px] text-secondary font-semibold shrink-0">· متصل</span>
                </div>
              )}
              <span className="text-[10px] text-on-surface-variant font-telemetry tracking-wide">
                مركز تحكم التاجر
              </span>
            </div>
          </button>

          <div className="flex items-center gap-1.5">
            {liveMapEnabled && (
              <button
                type="button"
                onClick={() => onNavigate('live-fleet-map')}
                aria-label="خريطة التتبع المباشر"
                className="relative w-11 h-11 flex items-center justify-center rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors"
              >
                <Navigation className="w-5 h-5 text-secondary" />
              </button>
            )}
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                aria-label="تحديث البيانات"
                className="relative w-11 h-11 flex items-center justify-center rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface transition-colors"
              >
                <RefreshCw className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 lg:pr-64 flex flex-col min-h-screen">
        {/* Desktop Top Utility Bar */}
        <div className="hidden lg:flex items-center justify-between px-8 h-16 border-b border-outline-variant/15 bg-surface/95 sticky top-0 z-30">
          <div className="flex items-center gap-3 text-sm text-on-surface-variant">
            <span className="font-bold text-on-surface">{merchant?.storeName || 'حساب التاجر'}</span>
            {!isSingleBranch && merchant?.branchName && (
              <>
                <span aria-hidden="true">·</span>
                <span>{merchant.branchName}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="text-secondary font-telemetry">
              {(merchant?.availableBalance ?? 0).toLocaleString('en-US')} {activeCurrency}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface text-xs font-semibold transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                <span>تحديث</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('bulk-import')}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container hover:bg-surface-container-high border border-secondary/30 text-secondary text-xs font-bold transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>استيراد شيت</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate(primaryCreateRoute)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-secondary text-on-secondary text-xs font-bold hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <Zap className="w-4 h-4" />
              <span>{quickDispatchActive ? 'طلب سريع' : 'إضافة شحنة سريعة'}</span>
            </button>
          </div>
        </div>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 lg:px-8 pt-20 lg:pt-6 pb-28 lg:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (5 Tabs with Center Floating FAB) */}
      <nav
        aria-label="شريط التنقل السفلي"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 pb-safe bg-surface-container-lowest/95 shadow-[0_-2px_16px_rgba(0,0,0,0.4)] border-t border-outline-variant/10"
      >
        <div className={`grid ${liveMapEnabled ? 'grid-cols-5' : 'grid-cols-4'} items-center h-16 px-1`}>
          {visibleNavItems.filter((item) => !item.desktopOnly).map((item) => {
            const isActive =
              activeRoute === item.id ||
              (quickDispatchActive &&
                item.id === 'quick-order' &&
                activeRoute === 'create-dispatch-order');
            const isCenterFab =
              item.id === 'create-dispatch-order' || item.id === 'quick-order';
            const IconComponent = item.Icon;

            if (isCenterFab) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="flex flex-col items-center justify-center min-w-[44px] min-h-[44px] py-1 transition-colors group relative -top-3.5"
                >
                  <div
                    className={`w-12 h-12 rounded-full flex items-center justify-center shadow-lg active:scale-95 transition-transform ${
                      isActive
                        ? 'bg-primary text-on-primary ring-2 ring-secondary'
                        : 'bg-secondary text-on-secondary'
                    }`}
                  >
                    {quickDispatchActive ? (
                      <Zap className="w-6 h-6" />
                    ) : (
                      <Plus className="w-6 h-6" />
                    )}
                  </div>
                  <span className="text-[10px] font-bold text-secondary mt-0.5 whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            }

            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
                className={`flex flex-col items-center justify-center min-w-[44px] min-h-[44px] py-1 transition-colors gap-0.5 ${
                  isActive
                    ? 'text-secondary font-semibold'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <IconComponent className="w-5 h-5" />
                <span className="text-[10px] font-semibold whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />

      {/* Global Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-24 lg:bottom-8 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-full bg-inverse-surface text-inverse-on-surface shadow-2xl text-xs font-semibold whitespace-nowrap"
        >
          <CheckCheck className="w-4 h-4 text-secondary shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
};
