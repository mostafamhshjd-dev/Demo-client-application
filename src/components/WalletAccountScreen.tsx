import {
  AlertCircle,
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronLeft,
  Download,
  FileText,
  LogOut,
  Moon,
  Play,
  PlusCircle,
  Receipt,
  ReceiptText,
  RefreshCw,
  Server,
  Sun,
  Truck,
  Volume2,
  VolumeX,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  fetchFinance,
  fetchInvoiceDetails,
  fetchInvoices,
  fetchProfile,
  getInstallClientUrl,
  getStoredCurrencySymbol,
  getStoredTenantBranding,
  getStoredTenantSlug,
  logoutMerchant,
} from '../services/api';
import {
  FinanceResponse,
  InvoiceDetail,
  InvoiceSummary,
  MerchantProfile,
  RouteId,
  TenantBranding,
} from '../types/logistics';
import {
  announceMerchantAlert,
  isVoiceAlertsEnabled,
  setVoiceAlertsEnabled,
  VOICE_ALERT_MESSAGES,
} from '../utils/voiceAlerts';
import { AnimatedAvatar } from './AnimatedAvatar';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { PWAInstallRow } from './PWAComponents';

interface WalletAccountScreenProps {
  merchant: MerchantProfile;
  branding?: TenantBranding | null;
  isSingleBranch?: boolean;
  isDarkMode: boolean;
  onToggleTheme: () => void;
  onMerchantLoaded: (profile: MerchantProfile) => void;
  onLogout: () => void;
  onNavigate: (route: RouteId) => void;
  onShowToast: (msg: string) => void;
}

export const WalletAccountScreen: React.FC<WalletAccountScreenProps> = ({
  merchant,
  branding,
  isSingleBranch = false,
  isDarkMode,
  onToggleTheme,
  onMerchantLoaded,
  onLogout,
  onShowToast,
}) => {
  const { isInstalled, isNative } = usePWAInstall();
  const activeSlug = (merchant.tenantSlug || getStoredTenantSlug()).trim();
  const activeBranding = branding ?? getStoredTenantBranding(activeSlug);
  const brandName = activeBranding?.name || merchant.companyName || 'بوابة التاجر';
  const [finance, setFinance] = useState<FinanceResponse | null>(null);
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [profile, setProfile] = useState<MerchantProfile>(merchant);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showAllTx, setShowAllTx] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [voiceAlertsOn, setVoiceAlertsOn] = useState<boolean>(() => isVoiceAlertsEnabled());

  // Invoice Details Modal
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceDetail | null>(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);

  const onMerchantLoadedRef = useRef(onMerchantLoaded);
  onMerchantLoadedRef.current = onMerchantLoaded;

  const loadAccountData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [finRes, invRes, profRes] = await Promise.allSettled([
        fetchFinance(),
        fetchInvoices(),
        fetchProfile(),
      ]);

      if (finRes.status === 'fulfilled') {
        setFinance(finRes.value);
      }
      if (invRes.status === 'fulfilled') {
        setInvoices(invRes.value);
      }
      if (profRes.status === 'fulfilled') {
        setProfile(profRes.value);
        onMerchantLoadedRef.current(profRes.value);
      }

      if (
        finRes.status === 'rejected' &&
        invRes.status === 'rejected' &&
        profRes.status === 'rejected'
      ) {
        const reason = finRes.reason;
        setError(
          reason instanceof ApiError ? reason.message : 'تعذر تحميل البيانات المالية وملف التاجر'
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccountData();
  }, [loadAccountData]);

  const handleOpenInvoice = async (inv: InvoiceSummary) => {
    setInvoiceModalOpen(true);
    setInvoiceLoading(true);
    setSelectedInvoice(null);
    try {
      const detail = await fetchInvoiceDetails(inv.id);
      setSelectedInvoice(detail);
    } catch (err) {
      setInvoiceModalOpen(false);
      onShowToast(err instanceof ApiError ? err.message : 'تعذر تحميل تفاصيل الفاتورة');
    } finally {
      setInvoiceLoading(false);
    }
  };

  const handleLogoutClick = async () => {
    setIsLoggingOut(true);
    try {
      await logoutMerchant();
      onLogout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const availableBalance = finance?.availableBalance ?? profile.availableBalance;
  const pendingBalance = finance?.pendingBalance ?? profile.pendingBalance;
  const totalCollected = finance?.totalCollected ?? profile.monthlyCollected;
  const activeCurrency =
    finance?.currencySymbol || profile.currencySymbol || getStoredCurrencySymbol();
  const transactions = finance?.transactions || [];
  const displayedTx = showAllTx ? transactions : transactions.slice(0, 5);

  return (
    <div className="flex flex-col w-full gap-5 text-right">
      {error && (
        <div className="bg-error-container/25 border border-error/20 rounded-xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-error font-semibold">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadAccountData()}
            className="px-3 py-1.5 rounded-lg bg-error text-on-error text-xs font-bold shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Right/Top Column: Merchant Identity & Financial Wallet */}
        <div className="lg:col-span-6 flex flex-col gap-4">
          {/* Merchant Identity Card (GET /client/profile.php) */}
          <section className="bg-surface-container rounded-xl p-4 shadow-md relative overflow-hidden">
            <div className="flex items-start justify-between gap-3 relative z-10">
              <div className="flex items-center gap-3">
                <div className="relative shrink-0 flex flex-col items-center">
                  <AnimatedAvatar
                    variant="merchant"
                    size="lg"
                    label={profile.ownerName || profile.storeName}
                  />
                  <span className="mt-1 px-2 py-0.5 rounded bg-secondary/15 text-secondary text-[9px] font-bold">
                    موثق
                  </span>
                </div>
                <div className="flex flex-col">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-base font-bold text-on-surface">{profile.storeName}</h1>
                    {profile.ownerName && (
                      <span className="inline-flex items-center text-tertiary text-xs font-semibold gap-0.5">
                        <Award className="w-3.5 h-3.5" />
                        {profile.ownerName}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-on-surface-variant text-xs">
                    {!isSingleBranch && (
                      <span>الفرع: {profile.branchName || 'الفرع الرئيسي'}</span>
                    )}
                    {profile.code && (
                      <>
                        {!isSingleBranch && <span aria-hidden="true">·</span>}
                        <span className="font-telemetry text-primary" dir="ltr">
                          #{profile.code}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void loadAccountData()}
                aria-label="تحديث البيانات"
                className="w-10 h-10 rounded-lg bg-surface-container-high text-on-surface flex items-center justify-center hover:bg-surface-container-highest transition-colors shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="mt-4 bg-surface-container-lowest/60 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-secondary font-semibold">
                حساب تاجر نشط · العملة: {activeCurrency}
              </span>
              {profile.phone && (
                <span className="text-on-surface-variant font-telemetry" dir="ltr">
                  {profile.phone}
                </span>
              )}
            </div>
          </section>

          {/* Digital Financial Wallet Card (GET /client/finance.php) */}
          <section className="bg-surface-container-high rounded-xl p-5 relative overflow-hidden shadow-xl">
            <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-l from-primary via-secondary to-tertiary opacity-90" />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-primary-container text-on-primary-container flex items-center justify-center">
                  <Wallet className="w-4 h-4" />
                </div>
                <span className="text-xs font-semibold text-on-surface-variant">محفظة التاجر المالية</span>
              </div>
              {transactions.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllTx(true)}
                  className="flex items-center gap-1 text-primary hover:underline text-xs font-semibold"
                >
                  <span>كشف تفصيلي</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {loading && !finance ? (
              <div className="mt-4 space-y-3 animate-pulse">
                <div className="h-10 w-44 bg-surface-container rounded-lg" />
                <div className="grid grid-cols-2 gap-3">
                  <div className="h-18 bg-surface-container rounded-lg" />
                  <div className="h-18 bg-surface-container rounded-lg" />
                </div>
              </div>
            ) : (
              <>
                <div className="mt-4 flex flex-col">
                  <span className="text-xs text-on-surface-variant">الرصيد الصافي المتاح</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-3xl font-extrabold text-on-surface font-telemetry tracking-tight">
                      {availableBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                    <span className="text-xs text-secondary font-bold">{activeCurrency}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 mt-5">
                  <div className="bg-surface-container-lowest/80 rounded-lg p-3 flex flex-col">
                    <span className="text-[11px] text-on-surface-variant">قيد التحصيل / معلق</span>
                    <div className="flex items-baseline gap-1 mt-1">
                      <span className="font-telemetry text-base text-tertiary font-bold">
                        {pendingBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                      <span className="text-[10px] text-on-surface-variant">{activeCurrency}</span>
                    </div>
                  </div>
                  <div className="bg-surface-container-lowest/80 rounded-lg p-3 flex flex-col">
                    <span className="text-[11px] text-on-surface-variant">إجمالي التحصيلات</span>
                    <div className="flex items-baseline gap-1 mt-1">
                      <span className="font-telemetry text-base text-on-surface font-bold">
                        {totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                      <span className="text-[10px] text-on-surface-variant">{activeCurrency}</span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* Settlement Invoices Section (GET /client/invoices.php) */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-secondary" />
                <h2 className="text-base font-bold text-on-surface">فواتير التسوية</h2>
              </div>
              <span className="text-xs text-on-surface-variant font-telemetry">
                {invoices.length} فاتورة
              </span>
            </div>

            {loading && invoices.length === 0 ? (
              <div className="space-y-2.5 animate-pulse">
                {[1, 2].map((i) => (
                  <div key={i} className="h-16 bg-surface-container rounded-xl" />
                ))}
              </div>
            ) : invoices.length === 0 ? (
              <div className="bg-surface-container rounded-xl p-6 text-center text-xs text-on-surface-variant">
                لا توجد فواتير تسوية صادرة حتى الآن.
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {invoices.map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => void handleOpenInvoice(inv)}
                    className="w-full bg-surface-container rounded-xl p-3.5 flex items-center justify-between shadow-sm hover:bg-surface-container-high transition-colors text-right"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                        <Receipt className="w-5 h-5" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-xs font-bold text-on-surface font-telemetry" dir="ltr">
                          {inv.invoiceNumber}
                        </span>
                        <div className="flex items-center gap-2 mt-0.5 text-[11px] text-on-surface-variant">
                          <span className="text-secondary font-semibold">{inv.status}</span>
                          {inv.shipmentsCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{inv.shipmentsCount} شحنة</span>
                            </>
                          )}
                          {inv.date && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-telemetry">{inv.date}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex flex-col items-end">
                        <span className="font-telemetry text-base font-bold text-secondary" dir="ltr">
                          {inv.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                        <span className="text-[11px] text-on-surface-variant">
                          {inv.currencySymbol || activeCurrency}
                        </span>
                      </div>
                      <ChevronLeft className="w-4 h-4 text-on-surface-variant" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Left/Bottom Column: Transactions Ledger & Account Settings */}
        <div className="lg:col-span-6 flex flex-col gap-5">
          {/* Ledger (GET /client/finance.php) */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ReceiptText className="w-5 h-5 text-primary" />
                <h2 className="text-base font-bold text-on-surface">كشف الحساب والحركات المالية</h2>
              </div>
              {transactions.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllTx((prev) => !prev)}
                  className="text-on-surface-variant hover:text-on-surface text-xs flex items-center gap-0.5 transition-colors"
                >
                  <span>{showAllTx ? 'إظهار أقل' : 'عرض الكل'}</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}
            </div>

            {loading && !finance ? (
              <div className="space-y-2.5 animate-pulse">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 bg-surface-container rounded-xl" />
                ))}
              </div>
            ) : displayedTx.length === 0 ? (
              <div className="bg-surface-container rounded-xl p-6 text-center text-xs text-on-surface-variant">
                لا توجد حركات مالية مسجلة في كشف الحساب حتى الآن.
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {displayedTx.map((tx) => {
                  const isCredit = tx.amount >= 0 && tx.type !== 'debit';
                  return (
                    <div
                      key={tx.id}
                      className="bg-surface-container rounded-xl p-3.5 flex items-center justify-between shadow-sm hover:bg-surface-container-high transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            tx.type === 'settlement'
                              ? 'bg-secondary/15 text-secondary'
                              : isCredit
                              ? 'bg-primary/15 text-primary'
                              : 'bg-error/15 text-error'
                          }`}
                        >
                          {tx.type === 'settlement' ? (
                            <CheckCircle2 className="w-5 h-5" />
                          ) : isCredit ? (
                            <PlusCircle className="w-5 h-5" />
                          ) : (
                            <Truck className="w-5 h-5" />
                          )}
                        </div>
                        <div className="flex flex-col">
                          <span className="text-xs font-bold text-on-surface">{tx.title}</span>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-on-surface-variant">
                            {tx.subtitle && (
                              <span
                                className={
                                  tx.type === 'settlement'
                                    ? 'text-secondary'
                                    : isCredit
                                    ? 'text-primary'
                                    : 'text-error'
                                }
                              >
                                {tx.subtitle}
                              </span>
                            )}
                            {tx.subtitle && tx.date && <span aria-hidden="true">·</span>}
                            {tx.date && <span className="font-telemetry">{tx.date}</span>}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-end">
                        <span
                          className={`font-telemetry text-base font-bold ${
                            isCredit ? 'text-secondary' : 'text-on-surface'
                          }`}
                          dir="ltr"
                        >
                          {tx.amount > 0 ? `+${tx.amount.toLocaleString('en-US')}` : tx.amount.toLocaleString('en-US')}
                        </span>
                        <span className="text-[11px] text-on-surface-variant">{activeCurrency}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Store Operations & System Configuration */}
          <section className="flex flex-col gap-2.5">
            <h2 className="text-base font-bold text-on-surface">إعدادات الحساب والتطبيق</h2>
            <div className="bg-surface-container rounded-xl overflow-hidden shadow-sm divide-y divide-outline-variant/10">
              {/* Branch Info (Hidden in single-branch modes) */}
              {!isSingleBranch && (
                <div className="w-full p-3.5 flex items-center justify-between text-right">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-surface-container-highest text-primary flex items-center justify-center shrink-0">
                      <Warehouse className="w-5 h-5" />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-on-surface">الفرع المعتمد للتاجر</span>
                      <span className="text-[11px] text-on-surface-variant">
                        {profile.branchName || 'الفرع الرئيسي'}
                      </span>
                    </div>
                  </div>
                  <span className="text-xs text-secondary font-semibold">نشط</span>
                </div>
              )}

              {/* PWA Install Row */}
              <PWAInstallRow appName={brandName} />

              {/* Mobile APK & iOS Download Page Link (visible in browser only) */}
              {!isNative && !isInstalled && (
                <a
                  href={getInstallClientUrl(activeSlug)}
                  className="w-full p-3.5 flex items-center justify-between text-right hover:bg-surface-container-high transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-surface-container-highest text-secondary flex items-center justify-center shrink-0">
                      <Download className="w-5 h-5" />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-on-surface">
                        تحميل تطبيق الجوال (APK / آيفون)
                      </span>
                      <span className="text-[11px] text-on-surface-variant">
                        تنزيل ملف الأندرويد المباشر أو التثبيت على الآيفون
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-secondary">صفحة التحميل</span>
                </a>
              )}

              {/* Appearance & Theme Toggle */}
              <div className="w-full p-3.5 flex items-center justify-between text-right bg-surface-container">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-surface-container-highest text-on-surface flex items-center justify-center shrink-0">
                    {isDarkMode ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
                  </div>
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-on-surface">المظهر وواجهة التحكم</span>
                    <span className="text-[11px] text-on-surface-variant">
                      {isDarkMode ? 'الوضع الليلي عالي التباين مفعل' : 'وضع الإضاءة النهارية مفعل'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isDarkMode}
                  aria-label="تبديل المظهر"
                  onClick={onToggleTheme}
                  className={`w-12 h-6 rounded-full p-0.5 flex items-center transition-colors ${
                    isDarkMode ? 'bg-primary-container justify-start' : 'bg-surface-container-highest justify-end'
                  }`}
                >
                  <div className="w-5 h-5 rounded-full bg-primary shadow-sm transition-transform" />
                </button>
              </div>

              {/* Voice Alerts & Arabic TTS Toggle + Quick Test */}
              <div className="w-full p-3.5 flex flex-wrap items-center justify-between gap-3 text-right bg-surface-container border-t border-outline-variant/10">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      voiceAlertsOn
                        ? 'bg-secondary/15 text-secondary'
                        : 'bg-surface-container-highest text-on-surface-variant'
                    }`}
                  >
                    {voiceAlertsOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-bold text-on-surface">
                      التنبيهات الصوتية والنطق العربي
                    </span>
                    <span className="text-[11px] text-on-surface-variant">
                      {voiceAlertsOn
                        ? 'مفعل · نغمة عالية + اهتزاز + قراءة عربية'
                        : 'مكتوم · لن تصدر نغمات أو رسائل صوتية'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      announceMerchantAlert({
                        kind: 'test',
                        message: VOICE_ALERT_MESSAGES.test,
                        force: true,
                      });
                      onShowToast('جاري اختبار نغمة التنبيه والنطق العربي...');
                    }}
                    className="h-8 px-2.5 rounded-lg bg-secondary/15 hover:bg-secondary/25 text-secondary text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>اختبار</span>
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={voiceAlertsOn}
                    aria-label="تفعيل أو كتم التنبيهات الصوتية"
                    onClick={() => {
                      const next = !voiceAlertsOn;
                      setVoiceAlertsOn(next);
                      setVoiceAlertsEnabled(next);
                      onShowToast(
                        next
                          ? 'تم تفعيل التنبيهات الصوتية والنطق العربي'
                          : 'تم كتم التنبيهات الصوتية'
                      );
                    }}
                    className={`w-12 h-6 rounded-full p-0.5 flex items-center transition-colors ${
                      voiceAlertsOn
                        ? 'bg-secondary justify-start'
                        : 'bg-surface-container-highest justify-end'
                    }`}
                  >
                    <div className="w-5 h-5 rounded-full bg-white shadow-sm transition-transform" />
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Server Connectivity Card (Clean Vector Icon instead of mock hub photo) */}
          <section className="rounded-xl bg-surface-container-low p-3.5 flex items-center gap-3.5 shadow-inner">
            <div className="w-12 h-12 rounded-xl shrink-0 bg-secondary/15 text-secondary flex items-center justify-center border border-secondary/25">
              <Server className="w-6 h-6" />
            </div>
            <div className="flex flex-col text-right">
              <span className="text-xs font-bold text-on-surface">{brandName} متصل بالخادم</span>
              <span className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                مزامنة مباشرة مع بوابة العمليات وإصدار بوالص الشحن وفواتير التسوية.
              </span>
            </div>
          </section>

          {/* Logout Action (POST /auth/logout.php) */}
          <section className="pt-1 pb-2">
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => void handleLogoutClick()}
              className="w-full h-12 rounded-xl bg-error-container/25 hover:bg-error-container/40 text-error flex items-center justify-center gap-2 text-sm font-bold transition-all active:scale-[0.98] disabled:opacity-60"
            >
              <LogOut className="w-5 h-5" />
              <span>{isLoggingOut ? 'جاري تسجيل الخروج...' : 'تسجيل الخروج من الحساب'}</span>
            </button>
          </section>
        </div>
      </div>

      {/* Invoice Details Modal (GET /client/invoices.php?id=...) */}
      {invoiceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end lg:items-center justify-center p-4 bg-surface-container-lowest/90">
          <div className="w-full max-w-lg bg-surface-container-high rounded-2xl p-5 shadow-2xl flex flex-col gap-4 text-right max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-outline-variant/15 pb-3">
              <div className="flex items-center gap-2">
                <ReceiptText className="w-5 h-5 text-primary" />
                <h3 className="text-base font-bold text-on-surface">تفاصيل فاتورة التسوية</h3>
              </div>
              <button
                type="button"
                onClick={() => setInvoiceModalOpen(false)}
                className="w-8 h-8 rounded-lg bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-on-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {invoiceLoading || !selectedInvoice ? (
              <div className="py-8 text-center space-y-2">
                <span className="inline-block w-6 h-6 rounded-full border-2 border-secondary border-t-transparent animate-spin" />
                <p className="text-xs text-on-surface-variant">جاري تحميل بنود الفاتورة...</p>
              </div>
            ) : (
              <>
                <div className="bg-surface-container rounded-xl p-3.5 flex items-center justify-between">
                  <div>
                    <span className="text-[11px] text-on-surface-variant block">رقم الفاتورة</span>
                    <span className="font-telemetry text-sm font-bold text-primary" dir="ltr">
                      {selectedInvoice.invoiceNumber}
                    </span>
                    {selectedInvoice.date && (
                      <span className="text-[11px] text-on-surface-variant block mt-0.5 font-telemetry">
                        {selectedInvoice.date}
                      </span>
                    )}
                  </div>
                  <div className="text-left">
                    <span className="text-[11px] text-on-surface-variant block">صافي الفاتورة</span>
                    <span className="font-telemetry text-lg font-bold text-secondary" dir="ltr">
                      {selectedInvoice.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}{' '}
                      {selectedInvoice.currencySymbol || activeCurrency}
                    </span>
                    <span className="text-[11px] text-secondary font-semibold block">
                      {selectedInvoice.status}
                    </span>
                  </div>
                </div>

                {selectedInvoice.notes && (
                  <div className="bg-surface-container-low rounded-lg p-3 text-xs text-on-surface-variant">
                    {selectedInvoice.notes}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-on-surface">
                    <span>الشحنات المدرجة</span>
                    <span className="font-telemetry text-on-surface-variant">
                      {selectedInvoice.items.length} شحنة
                    </span>
                  </div>
                  {selectedInvoice.items.length === 0 ? (
                    <div className="bg-surface-container rounded-lg p-4 text-center text-xs text-on-surface-variant">
                      لا توجد تفاصيل شحنات منفصلة لهذه الفاتورة.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {selectedInvoice.items.map((item, idx) => (
                        <div
                          key={`${item.trackingNumber}-${idx}`}
                          className="bg-surface-container rounded-lg p-3 flex items-center justify-between text-xs"
                        >
                          <div>
                            <div className="font-telemetry font-bold text-primary" dir="ltr">
                              {item.trackingNumber}
                            </div>
                            <div className="text-on-surface-variant mt-0.5">{item.customerName || 'عميل'}</div>
                          </div>
                          <div className="text-left font-telemetry">
                            <div className="font-bold text-secondary" dir="ltr">
                              {item.netAmount.toLocaleString('en-US')}{' '}
                              {selectedInvoice.currencySymbol || activeCurrency}
                            </div>
                            <div className="text-[10px] text-on-surface-variant" dir="ltr">
                              تحصيل: {item.codAmount} · شحن: {item.shippingFee}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
