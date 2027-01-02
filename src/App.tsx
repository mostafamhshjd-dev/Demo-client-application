import { App as CapacitorApp } from '@capacitor/app';
import { CheckCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppUpdateModal } from './components/AppUpdateModal';
import { BulkImportScreen } from './components/BulkImportScreen';
import { CreateOrderScreen } from './components/CreateOrderScreen';
import { DashboardScreen } from './components/DashboardScreen';
import { LiveFleetMapScreen } from './components/LiveFleetMapScreen';
import { LiveTrackingScreen } from './components/LiveTrackingScreen';
import { LoginScreen } from './components/LoginScreen';
import { QuickOrderScreen } from './components/QuickOrderScreen';
import { RegisterScreen } from './components/RegisterScreen';
import { Shell } from './components/Shell';
import { ShipmentsHubScreen } from './components/ShipmentsHubScreen';
import { VoiceAssistantOverlay } from './components/VoiceInputButton';
import { WalletAccountScreen } from './components/WalletAccountScreen';
import { isAndroidNativePlatform } from './hooks/usePWAInstall';
import {
  ApiError,
  BUILD_APP_VERSION_CODE,
  BUILD_APP_VERSION_NAME,
  fetchDashboard,
  fetchProfile,
  fetchTenantBranding,
  getInstallClientUrl,
  getStoredCurrencySymbol,
  getStoredMerchant,
  getStoredTenantBranding,
  getStoredTenantSlug,
  getStoredToken,
  getTenantManifestUrl,
  setUnauthorizedHandler,
  syncTenantSlugFromUrl,
} from './services/api';
import {
  DashboardData,
  MerchantProfile,
  RouteId,
  Shipment,
  TenantBranding,
} from './types/logistics';
import { announceMerchantAlert, VOICE_ALERT_MESSAGES } from './utils/voiceAlerts';

const EMPTY_MERCHANT: MerchantProfile = {
  storeName: 'حساب التاجر',
  ownerName: '',
  branchName: 'الفرع الرئيسي',
  phone: '',
  availableBalance: 0,
  pendingBalance: 0,
  monthlyCollected: 0,
};

export default function App() {
  const [activeRoute, setActiveRoute] = useState<RouteId>(() =>
    getStoredToken() ? 'merchant-dashboard' : 'merchant-login'
  );
  const [previousRoute, setPreviousRoute] = useState<RouteId>('merchant-dashboard');
  const [shipmentsHubScope, setShipmentsHubScope] = useState<'active' | 'returns'>('active');

  const [isDarkMode, setIsDarkMode] = useState(true);
  const [activeTenantSlug, setActiveTenantSlug] = useState<string>(() => {
    const urlSlug = syncTenantSlugFromUrl();
    return urlSlug || getStoredTenantSlug();
  });
  const [tenantBranding, setTenantBranding] = useState<TenantBranding | null>(() =>
    getStoredTenantBranding(syncTenantSlugFromUrl() || getStoredTenantSlug())
  );
  const [brandingLoading, setBrandingLoading] = useState(false);

  const [merchant, setMerchant] = useState<MerchantProfile>(
    () => getStoredMerchant() || EMPTY_MERCHANT
  );
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [selectedShipment, setSelectedShipment] = useState<Shipment | null>(null);
  const [selectedShipmentId, setSelectedShipmentId] = useState<string | null>(null);
  const [mapTrackingNumber, setMapTrackingNumber] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [dismissedUpdateCode, setDismissedUpdateCode] = useState<number | null>(null);
  const [installedAppVersion, setInstalledAppVersion] = useState<{
    code: number;
    name: string;
  }>(() => ({
    code: BUILD_APP_VERSION_CODE,
    name: BUILD_APP_VERSION_NAME,
  }));

  const lastUpdateCheckRef = useRef<number>(0);
  const dashboardAlertsInitializedRef = useRef<boolean>(false);
  const prevDeliveredCountRef = useRef<number>(0);
  const prevShipmentStatusMapRef = useRef<Map<string, Shipment['statusKey']>>(new Map());
  const prevPendingReturnIdsRef = useRef<Set<string>>(new Set());

  const resetAlertTracking = useCallback(() => {
    dashboardAlertsInitializedRef.current = false;
    prevDeliveredCountRef.current = 0;
    prevShipmentStatusMapRef.current = new Map();
    prevPendingReturnIdsRef.current = new Set();
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  // Fetch and cache dynamic tenant branding immediately on boot (?c=CODE) or slug update
  useEffect(() => {
    const cleanSlug = (activeTenantSlug || '').trim();

    if (!cleanSlug) {
      setTenantBranding(null);
      setBrandingLoading(false);
      return;
    }

    const cached = getStoredTenantBranding(cleanSlug);
    setTenantBranding(cached);
    setBrandingLoading(true);

    const controller = new AbortController();
    let mounted = true;

    (async () => {
      try {
        const fresh = await fetchTenantBranding(cleanSlug, controller.signal);
        if (mounted && fresh) {
          setTenantBranding(fresh);
        }
      } catch {
        // Keep cached branding or fallback gracefully
      } finally {
        if (mounted) {
          setBrandingLoading(false);
        }
      }
    })();

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [activeTenantSlug]);

  // Android Native only: read real installed APK versionCode/versionName via App.getInfo()
  // and re-check branding.php immediately on launch & resume from background
  useEffect(() => {
    if (!isAndroidNativePlatform()) return;

    let mounted = true;
    CapacitorApp.getInfo()
      .then((info) => {
        if (!mounted) return;
        const realBuild = Number(info?.build);
        if (Number.isFinite(realBuild) && realBuild > 0) {
          setInstalledAppVersion({
            code: Math.floor(realBuild),
            name: (info?.version || '').trim() || BUILD_APP_VERSION_NAME,
          });
        }
      })
      .catch(() => {
        // Keep VITE_APP_VERSION_CODE / VITE_APP_VERSION_NAME fallback
      });

    const cleanSlug = (activeTenantSlug || '').trim();
    if (!cleanSlug) {
      return () => {
        mounted = false;
      };
    }

    const checkForUpdateOnResume = (force = false) => {
      const now = Date.now();
      if (!force && now - lastUpdateCheckRef.current < 15_000) return;
      lastUpdateCheckRef.current = now;
      fetchTenantBranding(cleanSlug)
        .then((fresh) => {
          if (mounted && fresh) {
            setTenantBranding(fresh);
          }
        })
        .catch(() => {
          // ignore transient resume fetch errors
        });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdateOnResume();
      }
    };

    const handleFocus = () => checkForUpdateOnResume();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    CapacitorApp.addListener('appStateChange', (state) => {
      if (state?.isActive) {
        checkForUpdateOnResume(true);
      }
    })
      .then((handle) => {
        if (mounted) {
          appStateHandle = handle;
        } else {
          void handle.remove();
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      if (appStateHandle) {
        void appStateHandle.remove().catch(() => {});
      }
    };
  }, [activeTenantSlug]);

  // Dynamically sync document.title, PWA manifest, and apple-touch-icon for active tenant
  useEffect(() => {
    try {
      const cleanSlug = (tenantBranding?.slug || activeTenantSlug || '').trim();
      const rawBase = import.meta.env.BASE_URL || './';
      const baseUrl = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
      const hasTenantName = Boolean(tenantBranding?.name?.trim());
      const preferredIconUrl = (tenantBranding?.iconUrl || tenantBranding?.logoUrl || '').trim();
      const hasTenantIcon = Boolean(preferredIconUrl);

      const nextTitle = hasTenantName
        ? `${tenantBranding!.name} — بوابة التاجر`
        : cleanSlug
        ? 'بوابة التاجر'
        : 'بوابة التاجر اللوجستية';
      document.title = nextTitle;

      const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
      if (ogTitle) {
        ogTitle.content = nextTitle;
      }

      const appleTitle = document.querySelector<HTMLMetaElement>(
        'meta[name="apple-mobile-web-app-title"]'
      );
      if (appleTitle) {
        appleTitle.content =
          tenantBranding?.appName?.trim() ||
          tenantBranding?.name?.trim() ||
          'بوابة التاجر';
      }

      let manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
      if (!manifestLink) {
        manifestLink = document.createElement('link');
        manifestLink.rel = 'manifest';
        document.head.appendChild(manifestLink);
      }
      manifestLink.href = getTenantManifestUrl(cleanSlug);
      if (cleanSlug) {
        manifestLink.removeAttribute('crossorigin');
      } else {
        manifestLink.setAttribute('crossorigin', 'use-credentials');
      }

      let appleTouchIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
      if (!appleTouchIcon) {
        appleTouchIcon = document.createElement('link');
        appleTouchIcon.rel = 'apple-touch-icon';
        document.head.appendChild(appleTouchIcon);
      }
      if (hasTenantIcon) {
        appleTouchIcon.href = preferredIconUrl;
      } else if (!cleanSlug) {
        appleTouchIcon.href = `${baseUrl}apple-touch-icon.png`;
      }

      const faviconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (faviconLink) {
        if (hasTenantIcon) {
          faviconLink.href = preferredIconUrl;
          faviconLink.removeAttribute('type');
        } else if (!cleanSlug) {
          faviconLink.href = `${baseUrl}icon.svg`;
          faviconLink.type = 'image/svg+xml';
        }
      }
    } catch {
      // Ignore DOM head/manifest update failures so UI never crashes
    }
  }, [tenantBranding, activeTenantSlug]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDarkMode]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 2600);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Global 401 Unauthorized redirect handler
  useEffect(() => {
    setUnauthorizedHandler(() => {
      resetAlertTracking();
      setDashboardData(null);
      setSelectedShipment(null);
      setSelectedShipmentId(null);
      setMerchant(EMPTY_MERCHANT);
      setActiveRoute('merchant-login');
      showToast('انتهت صلاحية الجلسة، يرجى تسجيل الدخول مرة أخرى');
    });
    return () => setUnauthorizedHandler(null);
  }, [showToast, resetAlertTracking]);

  const loadDashboardAndProfile = useCallback(async () => {
    if (!getStoredToken()) return;
    setDashboardLoading(true);
    setDashboardError(null);
    try {
      const [dashRes, profRes] = await Promise.allSettled([fetchDashboard(), fetchProfile()]);
      let resolvedBranchMode = merchant.branchMode ?? tenantBranding?.branchMode;

      if (profRes.status === 'fulfilled') {
        setMerchant(profRes.value);
        resolvedBranchMode = profRes.value.branchMode ?? resolvedBranchMode;
        const resolvedSlug = profRes.value.tenantSlug || getStoredTenantSlug();
        if (resolvedSlug) {
          setActiveTenantSlug((prev) => (prev === resolvedSlug ? prev : resolvedSlug));
          const updatedBranding = getStoredTenantBranding(resolvedSlug);
          if (updatedBranding) {
            setTenantBranding(updatedBranding);
            resolvedBranchMode = profRes.value.branchMode ?? updatedBranding.branchMode;
          }
        }
      }

      if (dashRes.status === 'fulfilled') {
        const nextDash = dashRes.value;
        setDashboardData(nextDash);

        const nextStatusMap = new Map<string, Shipment['statusKey']>();
        nextDash.recentShipments.forEach((s) => {
          nextStatusMap.set(s.id, s.statusKey);
        });
        const nextPendingIds = new Set<string>(
          (nextDash.pendingReturns || []).map((r) => r.id)
        );

        if (!dashboardAlertsInitializedRef.current) {
          dashboardAlertsInitializedRef.current = true;
        } else {
          const deliveredIncreased = nextDash.stats.delivered > prevDeliveredCountRef.current;
          const newlyDelivered = nextDash.recentShipments.find((s) => {
            const prevStatus = prevShipmentStatusMapRef.current.get(s.id);
            return prevStatus !== undefined && prevStatus !== 'delivered' && s.statusKey === 'delivered';
          });
          const newlyPickedUp = nextDash.recentShipments.find((s) => {
            const prevStatus = prevShipmentStatusMapRef.current.get(s.id);
            return prevStatus === 'warehouse' && s.statusKey === 'in_transit';
          });
          const newlyPendingReturn =
            resolvedBranchMode === 'single_map'
              ? (nextDash.pendingReturns || []).find(
                  (r) => !prevPendingReturnIdsRef.current.has(r.id)
                )
              : undefined;

          if (newlyPendingReturn) {
            announceMerchantAlert({
              kind: 'pending_return',
              message: VOICE_ALERT_MESSAGES.pending_return,
              dedupeKey: `pending-return-${newlyPendingReturn.id}`,
            });
          } else if (newlyDelivered || deliveredIncreased) {
            announceMerchantAlert({
              kind: 'delivered',
              message: VOICE_ALERT_MESSAGES.delivered,
              dedupeKey: newlyDelivered
                ? `shipment-delivered-${newlyDelivered.id}`
                : `delivered-count-${nextDash.stats.delivered}`,
            });
          } else if (newlyPickedUp) {
            announceMerchantAlert({
              kind: 'accepted',
              message: VOICE_ALERT_MESSAGES.accepted,
              dedupeKey: `shipment-accepted-${newlyPickedUp.id}`,
            });
          }
        }

        prevDeliveredCountRef.current = nextDash.stats.delivered;
        prevShipmentStatusMapRef.current = nextStatusMap;
        prevPendingReturnIdsRef.current = nextPendingIds;
      } else {
        const err = dashRes.reason;
        setDashboardError(err instanceof ApiError ? err.message : 'تعذر تحميل بيانات لوحة التحكم');
      }
    } finally {
      setDashboardLoading(false);
    }
  }, [merchant.branchMode, tenantBranding?.branchMode]);

  const isAuthenticatedView =
    activeRoute !== 'merchant-login' && activeRoute !== 'merchant-register';

  const effectiveBranchMode =
    merchant.branchMode ?? tenantBranding?.branchMode;

  const isSingleBranch =
    merchant.isSingleBranch ??
    tenantBranding?.isSingleBranch ??
    (effectiveBranchMode === 'single' || effectiveBranchMode === 'single_map'
      ? true
      : false);

  // Never hide the map solely because isSingleBranch === true; rely on live_map_enabled
  const liveMapEnabled =
    merchant.liveMapEnabled ??
    tenantBranding?.liveMapEnabled ??
    (effectiveBranchMode === 'single' ? false : true);

  // Strict gate: Quick Order + real-time dispatch ONLY for single_map + dispatch_enabled === true
  const dispatchEnabled =
    merchant.dispatchEnabled ?? tenantBranding?.dispatchEnabled ?? false;
  const quickDispatchActive =
    effectiveBranchMode === 'single_map' && dispatchEnabled === true;

  useEffect(() => {
    if (!liveMapEnabled && activeRoute === 'live-fleet-map') {
      setActiveRoute('merchant-dashboard');
    }
    if (!quickDispatchActive && activeRoute === 'quick-order') {
      setActiveRoute('merchant-dashboard');
    }
  }, [liveMapEnabled, quickDispatchActive, activeRoute]);

  useEffect(() => {
    if (isAuthenticatedView && getStoredToken()) {
      void loadDashboardAndProfile();
    }
  }, [isAuthenticatedView, loadDashboardAndProfile]);

  const navigateTo = (route: RouteId) => {
    let safeRoute: RouteId = route;
    if (!liveMapEnabled && safeRoute === 'live-fleet-map') {
      safeRoute = 'merchant-dashboard';
    }
    if (!quickDispatchActive && safeRoute === 'quick-order') {
      safeRoute = 'create-dispatch-order';
    }
    if (safeRoute !== 'shipment-live-tracking') {
      setPreviousRoute(activeRoute === 'shipment-live-tracking' ? previousRoute : activeRoute);
    }
    if (safeRoute === 'shipments-hub' && activeRoute !== 'merchant-dashboard') {
      setShipmentsHubScope('active');
    }
    setActiveRoute(safeRoute);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopyAwb = (awb: string) => {
    navigator.clipboard?.writeText(awb).catch(() => {});
    showToast(`تم نسخ رقم البوليصة: ${awb}`);
  };

  const handleTrackShipment = (shipment: Shipment) => {
    setPreviousRoute(activeRoute);
    setSelectedShipment(shipment);
    setSelectedShipmentId(shipment.id);
    setActiveRoute('shipment-live-tracking');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleTheme = useCallback(() => {
    setIsDarkMode((d) => !d);
  }, []);

  const handleMerchantLoaded = useCallback((prof: MerchantProfile) => {
    setMerchant(prof);
  }, []);

  const handleWalletLogout = useCallback(() => {
    resetAlertTracking();
    setDashboardData(null);
    setSelectedShipment(null);
    setSelectedShipmentId(null);
    setMerchant(EMPTY_MERCHANT);
    showToast('تم تسجيل الخروج من الجلسة بأمان');
    setActiveRoute('merchant-login');
  }, [showToast, resetAlertTracking]);

  const serverAppVersion = tenantBranding?.clientAppVersion;
  const serverVersionCode = Number(serverAppVersion?.versionCode ?? 0);
  const currentVersionCode = Number(installedAppVersion.code ?? 0);
  const shouldShowUpdateModal = Boolean(
    isAndroidNativePlatform() &&
      serverAppVersion &&
      Number.isFinite(serverVersionCode) &&
      Number.isFinite(currentVersionCode) &&
      currentVersionCode > 0 &&
      serverVersionCode > currentVersionCode &&
      (serverAppVersion.forceUpdate === true ||
        dismissedUpdateCode !== serverVersionCode)
  );

  const updateModalNode =
    shouldShowUpdateModal && serverAppVersion ? (
      <AppUpdateModal
        update={serverAppVersion}
        currentVersionName={installedAppVersion.name}
        currentVersionCode={currentVersionCode}
        fallbackApkUrl={tenantBranding?.apkUrl || getInstallClientUrl(activeTenantSlug)}
        onDismiss={() => {
          if (serverAppVersion.forceUpdate !== true) {
            setDismissedUpdateCode(serverVersionCode);
          }
        }}
      />
    ) : null;

  if (activeRoute === 'merchant-login') {
    return (
      <>
        <LoginScreen
          tenantSlug={activeTenantSlug}
          branding={tenantBranding}
          brandingLoading={brandingLoading}
          onLoginSuccess={(loggedInMerchant) => {
            setMerchant(loggedInMerchant);
            const resolvedSlug = loggedInMerchant.tenantSlug || getStoredTenantSlug();
            if (resolvedSlug) {
              setActiveTenantSlug(resolvedSlug);
              const cachedBranding = getStoredTenantBranding(resolvedSlug);
              if (cachedBranding) {
                setTenantBranding(cachedBranding);
              }
            }
            setActiveRoute('merchant-dashboard');
            void loadDashboardAndProfile();
          }}
          onGoToRegister={() => {
            setActiveRoute('merchant-register');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onShowToast={showToast}
        />
        {toastMessage && (
          <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-full bg-inverse-surface text-inverse-on-surface shadow-2xl text-xs font-semibold whitespace-nowrap">
            <CheckCheck className="w-4 h-4 text-secondary shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}
        {updateModalNode}
        <VoiceAssistantOverlay onShowToast={showToast} />
      </>
    );
  }

  if (activeRoute === 'merchant-register') {
    return (
      <>
        <RegisterScreen
          tenantSlug={activeTenantSlug}
          branding={tenantBranding}
          brandingLoading={brandingLoading}
          onGoToLogin={() => {
            setActiveRoute('merchant-login');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onShowToast={showToast}
        />
        {toastMessage && (
          <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-full bg-inverse-surface text-inverse-on-surface shadow-2xl text-xs font-semibold whitespace-nowrap">
            <CheckCheck className="w-4 h-4 text-secondary shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}
        {updateModalNode}
        <VoiceAssistantOverlay onShowToast={showToast} />
      </>
    );
  }

  const activeCurrency =
    dashboardData?.currencySymbol || merchant.currencySymbol || getStoredCurrencySymbol();

  if (activeRoute === 'shipment-live-tracking' && selectedShipmentId) {
    return (
      <>
        <LiveTrackingScreen
          shipmentId={selectedShipmentId}
          initialShipment={selectedShipment}
          branding={tenantBranding}
          currencySymbol={activeCurrency}
          isSingleBranch={isSingleBranch}
          branchMode={effectiveBranchMode}
          liveMapEnabled={liveMapEnabled}
          onBack={() => setActiveRoute(previousRoute)}
          onCopyAwb={handleCopyAwb}
          onExpandMap={(trackingNumber) => {
            if (!liveMapEnabled) return;
            setMapTrackingNumber(trackingNumber);
            setActiveRoute('live-fleet-map');
          }}
          onShipmentUpdated={() => void loadDashboardAndProfile()}
          onShowToast={showToast}
        />
        {toastMessage && (
          <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-full bg-inverse-surface text-inverse-on-surface shadow-2xl text-xs font-semibold whitespace-nowrap">
            <CheckCheck className="w-4 h-4 text-secondary shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}
        {updateModalNode}
        <VoiceAssistantOverlay onShowToast={showToast} />
      </>
    );
  }

  return (
    <>
    <Shell
      activeRoute={activeRoute}
      onNavigate={navigateTo}
      merchant={merchant}
      branding={tenantBranding}
      brandingLoading={brandingLoading}
      isSingleBranch={isSingleBranch}
      liveMapEnabled={liveMapEnabled}
      quickDispatchActive={quickDispatchActive}
      onRefresh={() => void loadDashboardAndProfile()}
      toastMessage={toastMessage}
    >
      {activeRoute === 'merchant-dashboard' && (
        <DashboardScreen
          merchant={merchant}
          branding={tenantBranding}
          isSingleBranch={isSingleBranch}
          branchMode={effectiveBranchMode}
          liveMapEnabled={liveMapEnabled}
          quickDispatchActive={quickDispatchActive}
          data={dashboardData}
          loading={dashboardLoading}
          error={dashboardError}
          onRetry={() => void loadDashboardAndProfile()}
          onNavigate={navigateTo}
          onTrackShipment={handleTrackShipment}
          onReviewReturns={() => {
            setShipmentsHubScope('returns');
            navigateTo('shipments-hub');
          }}
          onRequestPayout={() => navigateTo('merchant-wallet-account')}
          onShowToast={showToast}
        />
      )}

      {activeRoute === 'shipments-hub' && (
        <ShipmentsHubScreen
          initialScope={shipmentsHubScope}
          branding={tenantBranding}
          isSingleBranch={isSingleBranch}
          branchMode={effectiveBranchMode}
          liveMapEnabled={liveMapEnabled}
          onCopyAwb={handleCopyAwb}
          onTrackShipment={handleTrackShipment}
          onNavigate={navigateTo}
          onShowToast={showToast}
        />
      )}

      {activeRoute === 'quick-order' && quickDispatchActive && (
        <QuickOrderScreen
          currencySymbol={activeCurrency}
          branding={tenantBranding}
          onOpenFullForm={() => navigateTo('create-dispatch-order')}
          onOrdersSubmitted={() => void loadDashboardAndProfile()}
          onShowToast={showToast}
        />
      )}

      {activeRoute === 'bulk-import' && (
        <BulkImportScreen
          currencySymbol={activeCurrency}
          branchMode={effectiveBranchMode}
          onImportCompleted={() => void loadDashboardAndProfile()}
          onNavigate={navigateTo}
          onShowToast={showToast}
        />
      )}

      {activeRoute === 'create-dispatch-order' && (
        <CreateOrderScreen
          currencySymbol={activeCurrency}
          branding={tenantBranding}
          isSingleBranch={isSingleBranch}
          branchMode={effectiveBranchMode}
          liveMapEnabled={liveMapEnabled}
          onShipmentCreated={({ id }) => {
            void loadDashboardAndProfile();
            if (id) {
              setSelectedShipment(null);
              setSelectedShipmentId(id);
              setPreviousRoute('shipments-hub');
              setActiveRoute('shipment-live-tracking');
            } else {
              navigateTo('shipments-hub');
            }
          }}
          onShowToast={showToast}
        />
      )}

      {activeRoute === 'live-fleet-map' && liveMapEnabled && (
        <LiveFleetMapScreen
          recentShipments={dashboardData?.recentShipments || []}
          initialTrackingNumber={mapTrackingNumber}
          currencySymbol={activeCurrency}
          branchMode={effectiveBranchMode}
          onShowToast={showToast}
        />
      )}

      {activeRoute === 'merchant-wallet-account' && (
        <WalletAccountScreen
          merchant={merchant}
          branding={tenantBranding}
          isSingleBranch={isSingleBranch}
          isDarkMode={isDarkMode}
          onToggleTheme={handleToggleTheme}
          onMerchantLoaded={(prof) => {
            handleMerchantLoaded(prof);
            const resolvedSlug = prof.tenantSlug || getStoredTenantSlug();
            if (resolvedSlug) {
              const updatedBranding = getStoredTenantBranding(resolvedSlug);
              if (updatedBranding) setTenantBranding(updatedBranding);
            }
          }}
          onLogout={handleWalletLogout}
          onNavigate={navigateTo}
          onShowToast={showToast}
        />
      )}
    </Shell>
    {updateModalNode}
    <VoiceAssistantOverlay onShowToast={showToast} />
    </>
  );
}
