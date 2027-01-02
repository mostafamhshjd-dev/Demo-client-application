import {
  AreaOption,
  BatchStatusResponse,
  BatchSummaryInfo,
  BranchMode,
  BranchOption,
  ClientAppVersionInfo,
  DashboardData,
  DispatchBatchItem,
  DispatchBatchStatusKey,
  FinanceResponse,
  FinanceTransaction,
  GeocodeSearchResponse,
  GeocodeSearchResult,
  GovernorateOption,
  ImportBatchRow,
  ImportBatchSummary,
  ImportBuildBatchResponse,
  ImportConfirmResult,
  ImportFieldOption,
  ImportGeoOption,
  ImportPreviewResponse,
  ImportReferences,
  ImportRowStatus,
  ImportSheetInfo,
  IntakeType,
  InvoiceDetail,
  InvoiceSummary,
  LiveMapCourier,
  LiveMapResponse,
  MapLocation,
  MerchantProfile,
  MetaResponse,
  NeighborhoodOption,
  PaymentMethod,
  PriceCalculation,
  QuickBatchSubmitResult,
  QuickOrderDraft,
  RecipientLookupResult,
  RegistrationMetaResponse,
  RegistrationPayload,
  RegistrationResult,
  ServiceOption,
  Shipment,
  ShipmentMapMode,
  ShipmentsListResponse,
  TenantBranding,
  TrackingStep,
  TrackResponse,
} from '../types/logistics';

const rawEnvApiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

const envApiBaseUrl = (() => {
  if (!rawEnvApiBaseUrl) return '';
  if (/^https?:\/\//i.test(rawEnvApiBaseUrl)) {
    try {
      const parsed = new URL(rawEnvApiBaseUrl);
      if (!parsed.pathname || parsed.pathname === '/') {
        return `${parsed.origin}/api/v1`;
      }
    } catch {
      // keep raw value
    }
  }
  return rawEnvApiBaseUrl;
})();

export const API_BASE_URL = envApiBaseUrl || '/api/v1';

export const API_ORIGIN = (() => {
  if (/^https?:\/\//i.test(API_BASE_URL)) {
    try {
      return new URL(API_BASE_URL).origin;
    } catch {
      // fallback below
    }
  }
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return '';
})();

export const PRINT_SHIPMENT_BASE_URL =
  envApiBaseUrl && /^https?:\/\//i.test(envApiBaseUrl)
    ? `${API_ORIGIN}/client/print_shipments.php`
    : '/client/print_shipments.php';

export const BUILD_TENANT_CODE = (
  import.meta.env.VITE_TENANT_CODE ||
  import.meta.env.VITE_TENANT_SLUG ||
  import.meta.env.VITE_DEFAULT_TENANT_SLUG ||
  ''
).trim();

export const DEFAULT_TENANT_SLUG = BUILD_TENANT_CODE;

export const BUILD_APP_NAME = (
  import.meta.env.VITE_APP_NAME ||
  import.meta.env.VITE_COMPANY_NAME ||
  ''
).trim();

const rawBuildVersionCode = parseInt(
  String(import.meta.env.VITE_APP_VERSION_CODE || '').trim(),
  10
);
export const BUILD_APP_VERSION_CODE =
  Number.isFinite(rawBuildVersionCode) && rawBuildVersionCode > 0 ? rawBuildVersionCode : 0;

export const BUILD_APP_VERSION_NAME = (
  import.meta.env.VITE_APP_VERSION_NAME ||
  (BUILD_APP_VERSION_CODE > 0 ? `1.0.${BUILD_APP_VERSION_CODE}` : '1.0.0')
).trim();

export const LOCAL_TENANT_LOGO_URL = `${
  (import.meta.env.BASE_URL || './').endsWith('/')
    ? import.meta.env.BASE_URL || './'
    : `${import.meta.env.BASE_URL}/`
}tenant-logo.png`;

const TOKEN_KEY = 'webstack_client_token';
const MERCHANT_KEY = 'webstack_client_merchant';
const CURRENCY_KEY = 'webstack_client_currency';
const TENANT_KEY = 'webstack_client_tenant';
const BRANDING_KEY_PREFIX = 'webstack_client_branding_';
export const DEFAULT_CURRENCY_SYMBOL = 'ج.م';

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  unauthorizedHandler = handler;
}

export function getStoredTenantSlug(): string {
  try {
    const stored = (localStorage.getItem(TENANT_KEY) || '').trim();
    return stored || DEFAULT_TENANT_SLUG;
  } catch {
    return DEFAULT_TENANT_SLUG;
  }
}

export function setStoredTenantSlug(slug: string) {
  const clean = slug.trim();
  try {
    if (clean) {
      localStorage.setItem(TENANT_KEY, clean);
    } else {
      localStorage.removeItem(TENANT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function syncTenantSlugFromUrl(): string | null {
  if (typeof window === 'undefined') {
    return DEFAULT_TENANT_SLUG || null;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('c')?.trim();
    if (code) {
      let prevSlug = '';
      try {
        prevSlug = (localStorage.getItem(TENANT_KEY) || '').trim();
      } catch {
        prevSlug = '';
      }
      if (prevSlug && prevSlug !== code) {
        clearAuthSession();
      }
      setStoredTenantSlug(code);
      return code;
    }
    if (DEFAULT_TENANT_SLUG) {
      let stored = '';
      try {
        stored = (localStorage.getItem(TENANT_KEY) || '').trim();
      } catch {
        stored = '';
      }
      if (!stored) {
        setStoredTenantSlug(DEFAULT_TENANT_SLUG);
      }
      return stored || DEFAULT_TENANT_SLUG;
    }
  } catch {
    // ignore URL parsing errors
  }
  return null;
}

syncTenantSlugFromUrl();

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export function getStoredCurrencySymbol(): string {
  try {
    return localStorage.getItem(CURRENCY_KEY) || DEFAULT_CURRENCY_SYMBOL;
  } catch {
    return DEFAULT_CURRENCY_SYMBOL;
  }
}

export function setStoredCurrencySymbol(symbol: string) {
  const clean = symbol.trim();
  if (!clean) return;
  try {
    localStorage.setItem(CURRENCY_KEY, clean);
  } catch {
    // ignore storage errors
  }
}

export function getStoredMerchant(): MerchantProfile | null {
  try {
    const raw = localStorage.getItem(MERCHANT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as MerchantProfile;
  } catch {
    return null;
  }
}

export function setStoredMerchant(merchant: MerchantProfile) {
  try {
    localStorage.setItem(MERCHANT_KEY, JSON.stringify(merchant));
    if (merchant.currencySymbol) {
      setStoredCurrencySymbol(merchant.currencySymbol);
    }
    if (merchant.tenantSlug) {
      setStoredTenantSlug(merchant.tenantSlug);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAuthSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(MERCHANT_KEY);
    localStorage.removeItem(CURRENCY_KEY);
  } catch {
    // ignore storage errors
  }
}

function getBrandingStorageKey(slug: string): string {
  return `${BRANDING_KEY_PREFIX}${slug.trim()}`;
}

export function sanitizeExternalAssetUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (/^data:image\/(png|jpe?g|webp|gif|svg\+xml);/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith('/')) {
    return `${API_ORIGIN}${trimmed}`;
  }
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return `${API_ORIGIN}/${trimmed.replace(/^\.?\//, '')}`;
  }
  return undefined;
}

export function getStoredTenantBranding(slug?: string): TenantBranding | null {
  const cleanSlug = (slug ?? getStoredTenantSlug()).trim();
  if (!cleanSlug) return null;
  try {
    const raw =
      localStorage.getItem(getBrandingStorageKey(cleanSlug)) ||
      localStorage.getItem(getBrandingStorageKey(cleanSlug.toLowerCase()));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TenantBranding;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function setStoredTenantBranding(branding: TenantBranding): void {
  const cleanSlug = branding.slug.trim();
  if (!cleanSlug) return;
  const existing = getStoredTenantBranding(cleanSlug);
  const merged: TenantBranding = {
    slug: cleanSlug,
    name: branding.name?.trim() || existing?.name || cleanSlug,
    appName: branding.appName?.trim() || existing?.appName,
    logoUrl: branding.logoUrl || existing?.logoUrl,
    apkUrl: branding.apkUrl || existing?.apkUrl,
    primaryColor: branding.primaryColor || existing?.primaryColor,
    currencySymbol: branding.currencySymbol || existing?.currencySymbol,
    supportPhone: branding.supportPhone || existing?.supportPhone,
    branchMode: branding.branchMode ?? existing?.branchMode,
    isSingleBranch: branding.isSingleBranch ?? existing?.isSingleBranch,
    liveMapEnabled: branding.liveMapEnabled ?? existing?.liveMapEnabled,
    dispatchEnabled: branding.dispatchEnabled ?? existing?.dispatchEnabled,
    clientAppVersion: branding.clientAppVersion ?? existing?.clientAppVersion,
  };
  try {
    localStorage.setItem(getBrandingStorageKey(cleanSlug), JSON.stringify(merged));
    if (cleanSlug.toLowerCase() !== cleanSlug) {
      localStorage.setItem(getBrandingStorageKey(cleanSlug.toLowerCase()), JSON.stringify(merged));
    }
  } catch {
    // ignore storage errors
  }
}

export function patchStoredTenantModeFlags(
  slug: string | undefined,
  flags: {
    branchMode?: BranchMode;
    isSingleBranch?: boolean;
    liveMapEnabled?: boolean;
    dispatchEnabled?: boolean;
  }
): void {
  const cleanSlug = (slug ?? getStoredTenantSlug()).trim();
  if (!cleanSlug) return;
  if (
    flags.branchMode === undefined &&
    flags.isSingleBranch === undefined &&
    flags.liveMapEnabled === undefined &&
    flags.dispatchEnabled === undefined
  ) {
    return;
  }
  const existing = getStoredTenantBranding(cleanSlug);
  const merged: TenantBranding = {
    slug: cleanSlug,
    name: existing?.name || '',
    appName: existing?.appName,
    logoUrl: existing?.logoUrl,
    iconUrl: existing?.iconUrl,
    apkUrl: existing?.apkUrl,
    primaryColor: existing?.primaryColor,
    currencySymbol: existing?.currencySymbol,
    supportPhone: existing?.supportPhone,
    branchMode: flags.branchMode ?? existing?.branchMode,
    isSingleBranch: flags.isSingleBranch ?? existing?.isSingleBranch,
    liveMapEnabled: flags.liveMapEnabled ?? existing?.liveMapEnabled,
    dispatchEnabled: flags.dispatchEnabled ?? existing?.dispatchEnabled,
    clientAppVersion: existing?.clientAppVersion,
  };
  try {
    localStorage.setItem(getBrandingStorageKey(cleanSlug), JSON.stringify(merged));
    if (cleanSlug.toLowerCase() !== cleanSlug) {
      localStorage.setItem(getBrandingStorageKey(cleanSlug.toLowerCase()), JSON.stringify(merged));
    }
  } catch {
    // ignore storage errors
  }
}

const DEFAULT_TENANT_MANIFEST_API_BASE = 'https://shipping-system.codix.uk/api/v1';

export function getTenantManifestUrl(slug?: string): string {
  const cleanSlug = (slug ?? getStoredTenantSlug()).trim();
  if (!cleanSlug) {
    const base = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    return `${base}manifest.json`;
  }
  const manifestApiBase = /^https?:\/\//i.test(API_BASE_URL)
    ? API_BASE_URL
    : DEFAULT_TENANT_MANIFEST_API_BASE;
  return `${manifestApiBase}/tenant/manifest.php?c=${encodeURIComponent(cleanSlug)}&app=client`;
}

export const INSTALL_CLIENT_BASE_URL = 'https://shipping-system.codix.uk/install-client.php';

export function getInstallClientUrl(slug?: string): string {
  const cleanSlug = (slug ?? getStoredTenantSlug()).trim();
  return cleanSlug
    ? `${INSTALL_CLIENT_BASE_URL}?c=${encodeURIComponent(cleanSlug)}`
    : INSTALL_CLIENT_BASE_URL;
}

export function getPrintShipmentUrl(shipmentId: string, tenantSlug?: string): string {
  const slug = (tenantSlug ?? getStoredTenantSlug()).trim();
  const base = `${PRINT_SHIPMENT_BASE_URL}?ids=${encodeURIComponent(shipmentId)}`;
  return slug ? `${base}&c=${encodeURIComponent(slug)}` : base;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function buildGetUrl(
  path: string,
  params?: Record<string, string | number | undefined | null>,
  tenantSlug?: string
): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const fullPath = `${API_BASE_URL}${cleanPath}`;
  const isAbsolute = /^https?:\/\//i.test(fullPath);
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  const url = isAbsolute ? new URL(fullPath) : new URL(fullPath, origin);

  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v) !== '') {
        url.searchParams.set(k, String(v));
      }
    });
  }
  if (tenantSlug && !url.searchParams.get('c')) {
    url.searchParams.set('c', tenantSlug);
  }
  url.searchParams.set('t', String(Date.now()));
  return isAbsolute ? url.toString() : `${url.pathname}${url.search}`;
}

function buildPostUrl(path: string, tenantSlug?: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const fullPath = `${API_BASE_URL}${cleanPath}`;
  if (!tenantSlug) return fullPath;
  const isAbsolute = /^https?:\/\//i.test(fullPath);
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  const url = isAbsolute ? new URL(fullPath) : new URL(fullPath, origin);
  if (!url.searchParams.get('c')) {
    url.searchParams.set('c', tenantSlug);
  }
  return isAbsolute ? url.toString() : `${url.pathname}${url.search}`;
}

async function apiRequest<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    params?: Record<string, string | number | undefined | null>;
    body?: Record<string, unknown>;
    formData?: FormData;
    skipAuth?: boolean;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const { method = 'GET', params, body, formData, skipAuth = false, signal } = options;
  const token = getStoredToken();
  const explicitTenantParam =
    typeof params?.c === 'string' && params.c.trim() ? params.c.trim() : '';
  const tenantSlug = explicitTenantParam || getStoredTenantSlug() || BUILD_TENANT_CODE;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (method === 'POST' && !formData) {
    headers['Content-Type'] = 'application/json';
  }

  if (tenantSlug) {
    headers['X-Tenant-Code'] = tenantSlug;
    headers['X-Tenant-Slug'] = tenantSlug;
  }

  if (!skipAuth && token) {
    headers['Authorization'] = `Bearer ${token}`;
    headers['X-Auth-Token'] = token;
  }

  const url =
    method === 'GET'
      ? buildGetUrl(path, params, tenantSlug)
      : buildPostUrl(path, tenantSlug);

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body:
        method === 'POST'
          ? formData ?? (body ? JSON.stringify(body) : undefined)
          : undefined,
      credentials: 'omit',
      cache: 'no-store',
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiError('تعذر الاتصال بالخادم، يرجى التحقق من اتصال الإنترنت والمحاولة مرة أخرى', 0);
  }

  if (response.status === 401 && !skipAuth) {
    clearAuthSession();
    if (unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new ApiError('انتهت صلاحية الجلسة، يرجى تسجيل الدخول مرة أخرى', 401);
  }

  const rawText = await response.text();
  if (rawText.includes('__test') || rawText.includes('aes.js')) {
    try {
      const lastReload = Number(sessionStorage.getItem('webstack_test_reload') || '0');
      if (typeof window !== 'undefined' && Date.now() - lastReload > 15000) {
        sessionStorage.setItem('webstack_test_reload', String(Date.now()));
        setTimeout(() => window.location.reload(), 1200);
      }
    } catch {
      // ignore storage errors
    }
    throw new ApiError(
      'انتهت جلسة الحماية المؤقتة للخادم، يرجى تحديث الصفحة لتجديد الجلسة تلقائياً.',
      response.status
    );
  }

  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    if (!response.ok) {
      throw new ApiError(`خطأ من الخادم (${response.status})`, response.status);
    }
    throw new ApiError('استجابة غير صالحة من الخادم', response.status);
  }

  const isFailedStatus =
    !response.ok ||
    json.status === 'error' ||
    json.status === 'fail' ||
    json.status === false ||
    json.success === false ||
    json.ok === false;

  if (isFailedStatus) {
    const errorsObj = json.errors as Record<string, unknown> | undefined;
    const firstFieldError = errorsObj
      ? Object.values(errorsObj)
          .flat()
          .find((v) => typeof v === 'string' && v.trim().length > 0)
      : undefined;

    const bodyStatusCode = num(json.code ?? json.status_code, 0);
    const effectiveStatus =
      response.status === 200 && bodyStatusCode >= 400
        ? bodyStatusCode
        : response.status;

    const serverMsg =
      (json.message as string) ||
      (json.error as string) ||
      (json.msg as string) ||
      (typeof firstFieldError === 'string' ? firstFieldError : '') ||
      `فشل تنفيذ الطلب (${effectiveStatus})`;
    throw new ApiError(serverMsg, effectiveStatus);
  }

  return json as T;
}

// Defensive helpers to normalize PHP backend payloads
function num(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val === 'string') {
    const parsed = parseFloat(val.replace(/,/g, ''));
    return Number.isNaN(parsed) ? fallback : parsed;
  }
  return fallback;
}

function firstDefinedNum(...vals: unknown[]): number | undefined {
  for (const val of vals) {
    if (val === null || val === undefined || String(val).trim() === '') continue;
    const parsed = num(val, Number.NaN);
    if (!Number.isNaN(parsed) && Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

function str(val: unknown, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  return String(val);
}

function nonEmptyStr(...vals: unknown[]): string | undefined {
  for (const val of vals) {
    if (val === null || val === undefined) continue;
    const s = String(val).trim();
    if (s.length > 0) return s;
  }
  return undefined;
}

function boolVal(val: unknown): boolean | undefined {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const clean = val.trim().toLowerCase();
    if (['1', 'true', 'yes', 'y', 'نعم', 'مسموح'].includes(clean)) return true;
    if (['0', 'false', 'no', 'n', 'لا', 'غير مسموح'].includes(clean)) return false;
  }
  return undefined;
}

function parseValidCoords(
  latVal: unknown,
  lngVal: unknown
): { lat?: number; lng?: number } {
  const lat = num(latVal, NaN);
  const lng = num(lngVal, NaN);
  if (
    !Number.isNaN(lat) &&
    !Number.isNaN(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    (lat !== 0 || lng !== 0)
  ) {
    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  }
  return {};
}

function extractCurrencySymbol(
  ...containers: Array<Record<string, unknown> | null | undefined>
): string {
  for (const container of containers) {
    if (!container || typeof container !== 'object') continue;
    const direct =
      container.currency_symbol ??
      container.currencySymbol ??
      container.currency_label ??
      (typeof container.currency === 'string' ? container.currency : undefined) ??
      (container.currency && typeof container.currency === 'object'
        ? (container.currency as Record<string, unknown>).symbol ??
          (container.currency as Record<string, unknown>).label
        : undefined) ??
      (container.package && typeof container.package === 'object'
        ? (container.package as Record<string, unknown>).currency_symbol
        : undefined) ??
      (container.plan && typeof container.plan === 'object'
        ? (container.plan as Record<string, unknown>).currency_symbol
        : undefined);

    if (typeof direct === 'string' && direct.trim().length > 0) {
      const symbol = direct.trim();
      setStoredCurrencySymbol(symbol);
      return symbol;
    }
  }
  return getStoredCurrencySymbol();
}

function mapStatusKey(
  statusId: number,
  label: string
): Shipment['statusKey'] {
  const lower = label.toLowerCase();
  if (
    statusId === 1 ||
    statusId === 4 ||
    statusId === 5 ||
    lower.includes('مخزن') ||
    lower.includes('بيك') ||
    lower.includes('warehouse') ||
    lower.includes('جديد') ||
    lower.includes('pickup')
  ) {
    return 'warehouse';
  }
  if (
    statusId === 2 ||
    statusId === 3 ||
    statusId === 7 ||
    lower.includes('توصيل') ||
    lower.includes('طريق') ||
    lower.includes('مندوب') ||
    lower.includes('transit')
  ) {
    return 'in_transit';
  }
  if (
    statusId === 8 ||
    statusId === 10 ||
    lower.includes('تسليم') ||
    lower.includes('delivered')
  ) {
    return 'delivered';
  }
  if (
    statusId === 6 ||
    statusId === 11 ||
    statusId === 12 ||
    statusId === 15 ||
    lower.includes('مرتجع') ||
    lower.includes('فشل') ||
    lower.includes('return')
  ) {
    return 'returned';
  }
  if (statusId === 9 || lower.includes('مؤجل')) {
    return 'other';
  }
  if (lower.includes('ملغ') || lower.includes('cancel')) {
    return 'cancelled';
  }
  return 'other';
}

const TIMELINE_STATUS_FALLBACK: Record<number, string> = {
  1: 'طلب جديد',
  2: 'بانتظار الاستلام',
  3: 'تم التعيين لمندوب',
  4: 'المندوب في طريقه للاستلام',
  5: 'تم الاستلام من التاجر',
  6: 'في طريقه للعميل',
  7: 'خارج للتوصيل',
  8: 'تم التسليم',
  9: 'مؤجل',
  10: 'تسليم جزئي',
  11: 'مرتجع',
  12: 'مرفوض',
  13: 'ملغي',
  14: 'مرتجع للتاجر',
};

function isGenericTimelineTitle(text: string): boolean {
  const clean = text.trim();
  return !clean || clean === 'تحديث حالة الشحنة' || clean === 'تحديث';
}

function mapTimeline(rawList: unknown): TrackingStep[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((item, idx) => {
    const obj = (item || {}) as Record<string, unknown>;
    const statusObj =
      obj.status && typeof obj.status === 'object'
        ? (obj.status as Record<string, unknown>)
        : undefined;
    const isLast = idx === rawList.length - 1;
    const rawState = str(obj.state).toLowerCase();
    const state: TrackingStep['state'] =
      rawState === 'active' || rawState === 'current'
        ? 'active'
        : rawState === 'pending'
        ? 'pending'
        : isLast
        ? 'active'
        : 'completed';

    const rawStatusId = firstDefinedNum(
      obj.status_id,
      obj.new_status_id,
      obj.to_status_id,
      statusObj?.id
    );
    const statusId =
      rawStatusId !== undefined && Number.isFinite(rawStatusId) && rawStatusId > 0
        ? Math.round(rawStatusId)
        : undefined;

    const statusStr = typeof obj.status === 'string' ? obj.status : '';
    const candidateTitle = nonEmptyStr(
      obj.status_name,
      obj.new_status_name,
      obj.to_status_name,
      obj.status_label,
      obj.new_status_label,
      obj.to_status_label,
      obj.status_text,
      obj.status_ar,
      obj.title_ar,
      obj.title,
      obj.label,
      obj.action_label,
      obj.name,
      statusObj?.name_ar,
      statusObj?.name,
      statusObj?.label,
      statusObj?.title,
      statusObj?.status_name,
      statusStr,
      obj.event,
      obj.action
    );

    const rawDescription = nonEmptyStr(
      obj.description,
      obj.notes,
      obj.note,
      obj.details,
      obj.comment,
      obj.reason,
      obj.message
    );

    let title = candidateTitle && !isGenericTimelineTitle(candidateTitle) ? candidateTitle : '';
    if (!title && statusId !== undefined && TIMELINE_STATUS_FALLBACK[statusId]) {
      title = TIMELINE_STATUS_FALLBACK[statusId];
    }
    if (!title && rawDescription) {
      title = rawDescription;
    }
    if (!title) {
      title = candidateTitle || 'تحديث حالة الشحنة';
    }

    const description =
      rawDescription && rawDescription.trim() !== title.trim() ? rawDescription : '';

    return {
      title,
      description,
      time: str(
        obj.time ||
          obj.created_at ||
          obj.event_time ||
          obj.date ||
          obj.timestamp ||
          obj.updated_at,
        ''
      ),
      state,
      statusId,
    };
  });
}

function defaultMapLabel(
  mode: ShipmentMapMode,
  statusKey: Shipment['statusKey'],
  statusLabel: string
): string {
  if (mode === 'live') return 'موقع المندوب المباشر الآن';
  if (mode === 'locked') {
    if (statusKey === 'delivered') return 'موقع التسليم';
    if (statusKey === 'returned') return 'موقع الرفض';
    if (statusKey === 'cancelled') return 'موقع الإلغاء';
    return statusLabel ? `موقع ${statusLabel}` : 'موقع تنفيذ الحالة';
  }
  return 'بانتظار تسجيل إحداثيات المندوب';
}

function parseMapLocation(
  containers: Array<Record<string, unknown> | null | undefined>,
  statusKey: Shipment['statusKey'],
  statusLabel: string,
  statusId?: number
): MapLocation {
  let rawMapLoc: Record<string, unknown> | null = null;
  let fallbackLoc: Record<string, unknown> | null = null;
  let flatLat = NaN;
  let flatLng = NaN;
  let flatContainer: Record<string, unknown> | null = null;

  for (const container of containers) {
    if (!container || typeof container !== 'object') continue;
    if (!rawMapLoc && container.map_location && typeof container.map_location === 'object') {
      rawMapLoc = container.map_location as Record<string, unknown>;
    }
    if (!fallbackLoc) {
      const candidate =
        (container.courier_location && typeof container.courier_location === 'object'
          ? (container.courier_location as Record<string, unknown>)
          : null) ||
        (container.location && typeof container.location === 'object'
          ? (container.location as Record<string, unknown>)
          : null);
      if (candidate) {
        fallbackLoc = candidate;
      }
    }
    if (Number.isNaN(flatLat) || Number.isNaN(flatLng)) {
      const candidateLat = num(
        container.lat ??
          container.latitude ??
          container.courier_lat ??
          container.recipient_lat ??
          container.customer_lat ??
          container.delivery_lat ??
          container.address_lat,
        NaN
      );
      const candidateLng = num(
        container.lng ??
          container.longitude ??
          container.courier_lng ??
          container.recipient_lng ??
          container.customer_lng ??
          container.delivery_lng ??
          container.address_lng,
        NaN
      );
      if (
        !Number.isNaN(candidateLat) &&
        !Number.isNaN(candidateLng) &&
        (candidateLat !== 0 || candidateLng !== 0)
      ) {
        flatLat = candidateLat;
        flatLng = candidateLng;
        flatContainer = container;
      }
    }
  }

  const source = rawMapLoc || fallbackLoc;
  if (!source && (Number.isNaN(flatLat) || Number.isNaN(flatLng))) {
    return { mode: 'none' };
  }

  if (source) {
    const rawMode = str(source.mode).toLowerCase();
    if (rawMode === 'none') {
      return {
        mode: 'none',
        label: str(source.label || source.message || source.status_label, ''),
      };
    }

    const lat = num(source.lat ?? source.latitude, flatLat);
    const lng = num(source.lng ?? source.longitude, flatLng);
    const hasValidCoords =
      !Number.isNaN(lat) && !Number.isNaN(lng) && (lat !== 0 || lng !== 0);

    if (!hasValidCoords) {
      return { mode: 'none' };
    }

    let mode: ShipmentMapMode;
    if (rawMode === 'live' || rawMode === 'locked') {
      mode = rawMode;
    } else {
      mode =
        statusKey === 'delivered' ||
        statusKey === 'returned' ||
        statusKey === 'cancelled' ||
        (statusId !== undefined && [8, 9, 10, 11, 12, 13, 14].includes(statusId))
          ? 'locked'
          : 'live';
    }

    const serverLabel = str(
      source.label || source.status_label || source.title || source.badge || source.address,
      ''
    );

    return {
      mode,
      lat,
      lng,
      label: serverLabel || defaultMapLabel(mode, statusKey, statusLabel),
      updatedAt: str(
        source.updated_at ||
          source.locked_at ||
          source.recorded_at ||
          source.timestamp ||
          source.time,
        ''
      ),
    };
  }

  const mode: ShipmentMapMode =
    statusKey === 'delivered' ||
    statusKey === 'returned' ||
    statusKey === 'cancelled' ||
    (statusId !== undefined && [8, 9, 10, 11, 12, 13, 14].includes(statusId))
      ? 'locked'
      : 'live';

  return {
    mode,
    lat: flatLat,
    lng: flatLng,
    label: defaultMapLabel(mode, statusKey, statusLabel),
    updatedAt: str(
      flatContainer?.location_updated_at || flatContainer?.updated_at || '',
      ''
    ),
  };
}

function mapShipment(raw: Record<string, unknown>, fallbackCurrency?: string): Shipment {
  const id = str(raw.id || raw.shipment_id);
  const trackingNumber = str(
    raw.tracking_number || raw.tracking_no || raw.awb || raw.barcode || raw.code || id
  );
  const statusId = num(raw.status_id ?? raw.status_code ?? raw.state_id, 1);
  const statusLabel = str(
    raw.status_name || raw.status_label || raw.status_text || raw.status,
    statusId === 1 ? 'بالمخزن' : statusId === 2 ? 'قيد التوصيل' : 'نشطة'
  );
  const statusKey = mapStatusKey(statusId, statusLabel);

  const shippingFee = num(raw.shipping_fee ?? raw.delivery_fee ?? raw.shipping_cost, 0);
  const rawOrderAmount = firstDefinedNum(raw.order_amount);
  const rawTotalOrderAmount = firstDefinedNum(raw.total_order_amount);
  const rawCodAmount = firstDefinedNum(raw.cod_amount);
  const rawTotalAmount = firstDefinedNum(raw.total_amount, raw.total, raw.cod_total);
  const rawShipmentValue = firstDefinedNum(
    raw.order_amount,
    raw.shipment_value,
    raw.order_value,
    raw.amount
  );
  const rawTotalDueFromCustomer = firstDefinedNum(
    raw.total_due_from_customer,
    raw.customer_total_due,
    raw.due_from_customer,
    raw.amount_to_collect
  );
  const rawMerchantNet = firstDefinedNum(
    raw.merchant_net,
    raw.merchant_net_amount,
    raw.net_amount,
    raw.merchant_due,
    raw.net_payout,
    raw.store_net,
    raw.seller_net,
    raw.client_net
  );
  const rawShippingPayer = str(
    raw.shipping_payer || raw.shipping_paid_by || raw.who_pays_shipping || ''
  ).toLowerCase();
  const shippingPayer: Shipment['shippingPayer'] =
    boolVal(raw.free_shipping) === true || rawShippingPayer === 'free'
      ? 'free'
      : boolVal(raw.shipping_on_merchant) === true ||
        boolVal(raw.merchant_pays_shipping) === true ||
        rawShippingPayer === 'merchant' ||
        rawShippingPayer === 'sender' ||
        rawShippingPayer === 'store' ||
        rawShippingPayer === 'seller'
      ? 'merchant'
      : rawShippingPayer === 'customer' ||
        rawShippingPayer === 'recipient' ||
        rawShippingPayer === 'receiver' ||
        rawShippingPayer === 'buyer'
      ? 'customer'
      : undefined;
  const collectedAmount = firstDefinedNum(raw.collected_amount);

  const paymentRaw = str(
    raw.payment_mode || raw.payment_method || raw.payment_type
  ).toLowerCase();
  const isPrepaidFlag = boolVal(raw.is_prepaid);

  // Never derive payable order amount from collected_amount (which is 0 until delivered).
  const firstPositiveAmount =
    (rawTotalOrderAmount !== undefined && rawTotalOrderAmount > 0
      ? rawTotalOrderAmount
      : undefined) ??
    (rawCodAmount !== undefined && rawCodAmount > 0 ? rawCodAmount : undefined) ??
    (rawTotalAmount !== undefined && rawTotalAmount > 0 ? rawTotalAmount : undefined);

  const totalAmount =
    paymentRaw === 'prepaid_full'
      ? 0
      : paymentRaw === 'prepaid_customer_shipping'
      ? firstPositiveAmount ?? shippingFee
      : firstPositiveAmount ??
        (rawShipmentValue !== undefined && rawShipmentValue > 0
          ? rawShipmentValue
          : undefined) ??
        rawTotalOrderAmount ??
        rawCodAmount ??
        rawTotalAmount ??
        rawShipmentValue ??
        0;

  const shipmentValue =
    rawShipmentValue !== undefined
      ? rawShipmentValue
      : rawCodAmount !== undefined
      ? rawCodAmount
      : totalAmount;

  const paymentMethod: PaymentMethod =
    paymentRaw === 'prepaid_full'
      ? 'prepaid_full'
      : paymentRaw === 'prepaid_customer_shipping'
      ? 'prepaid_customer_shipping'
      : paymentRaw.includes('prepaid') || paymentRaw === '0' || isPrepaidFlag === true
      ? totalAmount > 0 && shipmentValue === 0 && shippingFee > 0
        ? 'prepaid_customer_shipping'
        : totalAmount > 0 && isPrepaidFlag !== true && !paymentRaw.includes('prepaid')
        ? 'cod'
        : 'prepaid'
      : totalAmount > 0
      ? 'cod'
      : paymentRaw === 'cod' || paymentRaw.includes('cash')
      ? 'cod'
      : totalAmount === 0 &&
        (rawTotalOrderAmount === 0 ||
          (rawTotalOrderAmount === undefined && rawCodAmount === 0)) &&
        (rawCodAmount ?? 0) === 0
      ? 'prepaid'
      : 'cod';

  const merchantNotesRaw = raw.merchant_notes || raw.notes_history;
  const merchantNotes = Array.isArray(merchantNotesRaw)
    ? merchantNotesRaw.map((n) =>
        typeof n === 'string'
          ? n
          : str((n as Record<string, unknown>).note || (n as Record<string, unknown>).text)
      )
    : [];

  const currencySymbol =
    str(raw.currency_symbol || raw.currencySymbol, '') || fallbackCurrency || getStoredCurrencySymbol();

  const merchantObj =
    (raw.merchant as Record<string, unknown> | undefined) ||
    (raw.client as Record<string, unknown> | undefined) ||
    (raw.sender as Record<string, unknown> | undefined);
  const branchObj = raw.branch as Record<string, unknown> | undefined;
  const companyObj = raw.company as Record<string, unknown> | undefined;

  const contentDescription = nonEmptyStr(
    raw.content_description,
    raw.contents,
    raw.content,
    raw.shipment_contents,
    raw.package_contents,
    raw.items_description,
    raw.product_name,
    raw.item_description,
    raw.description
  );

  const piecesRaw = raw.pieces ?? raw.quantity ?? raw.qty ?? raw.items_count ?? raw.packages_count;
  const pieces = piecesRaw !== undefined && piecesRaw !== null ? Math.max(1, num(piecesRaw, 1)) : undefined;

  const allowExchange = boolVal(
    raw.allow_exchange ?? raw.is_exchange ?? raw.exchange_allowed ?? raw.exchange
  );
  const allowOpen = boolVal(
    raw.allow_open ?? raw.can_open ?? raw.open_allowed ?? raw.allow_package_open ?? raw.open_package
  );

  return {
    id,
    trackingNumber,
    customerName: str(raw.customer_name || raw.recipient_name || raw.receiver_name || raw.client_name, 'عميل'),
    customerPhone: str(raw.customer_phone || raw.recipient_phone || raw.phone || raw.mobile, ''),
    governorate: str(raw.governorate_name || raw.governorate || raw.city, ''),
    area: str(raw.area_name || raw.area || raw.district || raw.region, ''),
    neighborhoodId: (() => {
      const nbId = nonEmptyStr(raw.neighborhood_id, raw.sub_area_id);
      return nbId && nbId !== '0' && nbId.toLowerCase() !== 'null' ? nbId : undefined;
    })(),
    neighborhood: str(
      raw.neighborhood_name ||
        raw.neighborhood ||
        raw.sub_area_name ||
        (raw.neighborhood_obj as Record<string, unknown> | undefined)?.name,
      ''
    ) || undefined,
    fullAddress: str(raw.address || raw.full_address || raw.recipient_address, ''),
    statusId,
    statusLabel,
    statusKey,
    paymentMethod,
    shipmentValue,
    shippingFee,
    totalAmount,
    orderAmount: rawOrderAmount,
    totalDueFromCustomer: rawTotalDueFromCustomer,
    merchantNetAmount: rawMerchantNet,
    shippingPayer,
    collectedAmount,
    currencySymbol,
    createdAt: str(raw.created_at || raw.date || raw.created_at_formatted, ''),
    etaLabel: str(raw.eta || raw.expected_delivery || '', ''),
    courierId: (() => {
      const courierObj = raw.courier as Record<string, unknown> | undefined;
      const cId = nonEmptyStr(
        raw.courier_id,
        raw.driver_id,
        raw.delegate_id,
        raw.assigned_courier_id,
        raw.assigned_to,
        courierObj?.id,
        courierObj?.courier_id
      );
      return cId && cId !== '0' && cId.toLowerCase() !== 'null' ? cId : undefined;
    })(),
    courierName: str(raw.courier_name || raw.driver_name || raw.delegate_name, ''),
    courierPhone: str(
      raw.courier_phone ||
        raw.driver_phone ||
        raw.delegate_phone ||
        raw.courier_mobile ||
        (raw.courier as Record<string, unknown> | undefined)?.phone,
      ''
    ),
    weight: num(raw.weight, 1),
    pieces,
    contentDescription,
    allowExchange,
    allowOpen,
    merchantCode: nonEmptyStr(
      raw.merchant_code,
      raw.client_code,
      raw.client_id,
      raw.merchant_id,
      merchantObj?.code,
      merchantObj?.client_code,
      merchantObj?.id
    ),
    merchantName: nonEmptyStr(
      raw.merchant_name,
      raw.sender_name,
      raw.store_name,
      raw.company_name,
      merchantObj?.store_name,
      merchantObj?.company_name,
      merchantObj?.name
    ),
    merchantPhone: nonEmptyStr(
      raw.merchant_phone,
      raw.sender_phone,
      raw.client_phone,
      merchantObj?.phone,
      merchantObj?.mobile
    ),
    branchName: nonEmptyStr(
      raw.branch_name,
      raw.branch,
      raw.hub_name,
      branchObj?.name,
      branchObj?.branch_name,
      merchantObj?.branch_name
    ),
    companyName: nonEmptyStr(
      raw.system_name,
      raw.platform_name,
      raw.carrier_name,
      raw.brand_name,
      companyObj?.name,
      companyObj?.company_name
    ),
    companyLogoUrl: sanitizeExternalAssetUrl(
      nonEmptyStr(
        raw.company_logo,
        raw.company_logo_url,
        raw.logo_url,
        companyObj?.logo_url,
        companyObj?.logo
      )
    ),
    notes: str(raw.notes || raw.merchant_note || raw.delivery_notes, ''),
    merchantNotes,
    timeline: mapTimeline(
      raw.timeline ||
        raw.status_history ||
        raw.shipment_logs ||
        raw.status_logs ||
        raw.history ||
        raw.logs ||
        raw.tracking_history
    ),
    canCancel: statusId === 1 || statusId === 2,
    mapLocation: parseMapLocation([raw], statusKey, statusLabel, statusId),
    ...extractDirectReturnFields(raw, statusId),
  };
}

function formatReturnItemsList(rawItems: unknown): string | undefined {
  if (!rawItems) return undefined;
  if (typeof rawItems === 'string') {
    const clean = rawItems.trim();
    return clean || undefined;
  }
  if (Array.isArray(rawItems)) {
    const parts = rawItems
      .map((entry) => {
        if (typeof entry === 'string') return entry.trim();
        if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          const label = nonEmptyStr(obj.name, obj.title, obj.item, obj.product, obj.description, obj.label);
          const qty = firstDefinedNum(obj.qty, obj.quantity, obj.count, obj.pieces);
          if (label && qty !== undefined && qty > 0) return `${label} (${qty})`;
          if (label) return label;
        }
        return '';
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join('، ') : undefined;
  }
  return undefined;
}

function extractDirectReturnFields(
  raw: Record<string, unknown>,
  statusId: number,
  extraContainers: Array<Record<string, unknown> | undefined> = []
): Pick<
  Shipment,
  | 'returnStatus'
  | 'returnPendingConfirmation'
  | 'returnConfirmed'
  | 'returnType'
  | 'returnDetails'
  | 'deliveredDetails'
  | 'returnRequestedAt'
  | 'returnConfirmedAt'
  | 'canConfirmReturn'
> {
  const containers: Record<string, unknown>[] = [raw];
  for (const c of extraContainers) {
    if (c && typeof c === 'object') containers.push(c);
  }
  for (const c of [...containers]) {
    const nested =
      (c.return_info as Record<string, unknown> | undefined) ||
      (c.return_handover as Record<string, unknown> | undefined) ||
      (c.direct_return as Record<string, unknown> | undefined) ||
      (c.return_request as Record<string, unknown> | undefined);
    if (nested && typeof nested === 'object') {
      containers.push(nested);
    }
  }

  const pickStr = (keys: string[]): string | undefined => firstInOrderedContainers(containers, keys);
  const pickBool = (keys: string[]): boolean | undefined => {
    for (const c of containers) {
      for (const k of keys) {
        if (c[k] !== undefined && c[k] !== null && c[k] !== '') {
          const parsed = boolVal(c[k]);
          if (parsed !== undefined) return parsed;
        }
      }
    }
    return undefined;
  };

  const returnStatusRaw = pickStr([
    'return_status',
    'return_handover_status',
    'merchant_return_status',
    'return_confirmation_status',
    'handover_status',
  ]);
  const statusNorm = (returnStatusRaw || '').trim().toLowerCase();

  const explicitConfirmed = pickBool([
    'return_confirmed',
    'return_received',
    'merchant_return_confirmed',
    'is_return_confirmed',
    'is_return_received',
  ]);
  const returnConfirmedAt = pickStr([
    'return_confirmed_at',
    'return_received_at',
    'merchant_confirmed_return_at',
    'merchant_return_confirmed_at',
    'confirmed_at',
  ]);
  const topStatusNorm = str(
    pickStr(['status_key', 'status_code', 'shipment_status', 'status']) || ''
  )
    .trim()
    .toLowerCase();
  const returnConfirmed =
    explicitConfirmed === true ||
    Boolean(returnConfirmedAt) ||
    statusNorm === 'returned_to_merchant' ||
    topStatusNorm === 'returned_to_merchant' ||
    [
      'confirmed',
      'received',
      'completed',
      'done',
      'accepted',
      'merchant_received',
      'returned_to_merchant',
      'تم الاستلام',
    ].some((tok) => statusNorm === tok || statusNorm.includes(tok));

  const explicitPending = pickBool([
    'return_pending_confirmation',
    'awaiting_return_confirmation',
    'awaiting_merchant_return_confirmation',
    'return_handover_requested',
    'pending_return_confirmation',
    'is_pending_return',
  ]);
  const explicitCanConfirm = pickBool([
    'can_confirm_return',
    'can_confirm_return_receipt',
    'merchant_can_confirm_return',
  ]);
  const returnRequestedAt = pickStr([
    'return_requested_at',
    'return_handover_requested_at',
    'merchant_return_requested_at',
    'handover_requested_at',
    'requested_at',
  ]);

  const statusSaysPending =
    !returnConfirmed &&
    [
      'pending',
      'pending_confirmation',
      'awaiting_confirmation',
      'awaiting_merchant',
      'requested',
      'handover_requested',
      'in_handover',
      'waiting_merchant',
      'بانتظار التأكيد',
      'بانتظار تأكيد',
      'بانتظار الاستلام',
    ].some((tok) => statusNorm === tok || statusNorm.includes(tok));

  const returnPendingConfirmation =
    !returnConfirmed &&
    (explicitPending === true ||
      explicitCanConfirm === true ||
      statusSaysPending ||
      (Boolean(returnRequestedAt) && !returnConfirmed));

  const returnTypeRaw = (
    pickStr(['return_type', 'return_kind', 'handover_type', 'delivery_return_type']) || ''
  )
    .trim()
    .toLowerCase();
  const explicitPartial = pickBool(['is_partial_return', 'is_partial', 'partial_return']);
  let returnType: Shipment['returnType'];
  if (
    explicitPartial === true ||
    returnTypeRaw === 'partial' ||
    returnTypeRaw.includes('جزئ') ||
    statusId === 10
  ) {
    returnType = 'partial';
  } else if (
    explicitPartial === false ||
    returnTypeRaw === 'full' ||
    returnTypeRaw.includes('كل')
  ) {
    returnType = 'full';
  } else if (returnPendingConfirmation || returnConfirmed) {
    returnType = 'full';
  }

  let returnDetails: string | undefined;
  let deliveredDetails: string | undefined;
  for (const c of containers) {
    if (!returnDetails) {
      returnDetails = formatReturnItemsList(
        c.return_details ??
          c.returned_items ??
          c.return_items ??
          c.partial_return_details ??
          c.return_description ??
          c.return_note ??
          c.return_reason
      );
    }
    if (!deliveredDetails) {
      deliveredDetails = formatReturnItemsList(
        c.delivered_items ??
          c.delivered_details ??
          c.partial_delivered_details ??
          c.delivered_description ??
          c.delivered_note
      );
    }
  }

  const canConfirmReturn =
    explicitCanConfirm !== undefined
      ? explicitCanConfirm && !returnConfirmed
      : returnPendingConfirmation;

  const hasAnyReturnInfo =
    Boolean(returnStatusRaw) ||
    returnPendingConfirmation ||
    returnConfirmed ||
    Boolean(returnDetails) ||
    Boolean(deliveredDetails) ||
    Boolean(returnRequestedAt) ||
    Boolean(returnConfirmedAt);

  if (!hasAnyReturnInfo) {
    return {};
  }

  return {
    returnStatus: returnStatusRaw,
    returnPendingConfirmation,
    returnConfirmed,
    returnType,
    returnDetails,
    deliveredDetails,
    returnRequestedAt,
    returnConfirmedAt,
    canConfirmReturn,
  };
}

function extractTenantSlug(
  ...containers: Array<Record<string, unknown> | null | undefined>
): string | undefined {
  for (const container of containers) {
    if (!container || typeof container !== 'object') continue;
    const tenantObj =
      container.tenant && typeof container.tenant === 'object'
        ? (container.tenant as Record<string, unknown>)
        : undefined;
    const slug = nonEmptyStr(
      tenantObj?.slug,
      tenantObj?.tenant_slug,
      tenantObj?.code,
      container.tenant_slug,
      container.tenantSlug
    );
    if (slug) return slug;
  }
  return undefined;
}

function firstInOrderedContainers(
  containers: Array<Record<string, unknown>>,
  keys: string[]
): string | undefined {
  for (const container of containers) {
    for (const key of keys) {
      const val = nonEmptyStr(container[key]);
      if (val) return val;
    }
  }
  return undefined;
}

function normalizeBranchMode(raw: unknown): BranchMode | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().toLowerCase().replace(/-/g, '_');
  if (clean === 'single' || clean === 'single_branch') return 'single';
  if (clean === 'single_map' || clean === 'single_branch_map' || clean === 'single_with_map') {
    return 'single_map';
  }
  if (clean === 'multi' || clean === 'multi_branch' || clean === 'multiple') return 'multi';
  return undefined;
}

function expandModeContainers(
  containers: Array<Record<string, unknown> | null | undefined>
): Array<Record<string, unknown>> {
  const expanded: Array<Record<string, unknown>> = [];
  for (const c of containers) {
    if (!c || typeof c !== 'object') continue;
    if (c.branding && typeof c.branding === 'object') {
      expanded.push(c.branding as Record<string, unknown>);
    }
    if (c.tenant && typeof c.tenant === 'object') {
      expanded.push(c.tenant as Record<string, unknown>);
    }
    if (c.features && typeof c.features === 'object') {
      expanded.push(c.features as Record<string, unknown>);
    }
    if (c.settings && typeof c.settings === 'object') {
      expanded.push(c.settings as Record<string, unknown>);
    }
    if (c.meta && typeof c.meta === 'object') {
      expanded.push(c.meta as Record<string, unknown>);
    }
    expanded.push(c);
  }
  return expanded;
}

export function extractTenantModeFlags(
  ...containers: Array<Record<string, unknown> | null | undefined>
): {
  branchMode?: BranchMode;
  isSingleBranch?: boolean;
  liveMapEnabled?: boolean;
  dispatchEnabled?: boolean;
} {
  const ordered = expandModeContainers(containers);
  let branchMode: BranchMode | undefined;
  let explicitSingle: boolean | undefined;
  let explicitLiveMap: boolean | undefined;
  let explicitDispatch: boolean | undefined;

  for (const obj of ordered) {
    if (branchMode === undefined) {
      branchMode = normalizeBranchMode(obj.branch_mode ?? obj.branchMode);
    }
    if (explicitSingle === undefined) {
      explicitSingle = boolVal(obj.is_single_branch ?? obj.isSingleBranch);
    }
    if (explicitLiveMap === undefined) {
      explicitLiveMap = boolVal(
        obj.live_map_enabled ?? obj.liveMapEnabled ?? obj.map_enabled ?? obj.mapEnabled
      );
    }
    if (explicitDispatch === undefined) {
      explicitDispatch = boolVal(
        obj.dispatch_enabled ??
          obj.dispatchEnabled ??
          obj.smart_dispatch_enabled ??
          obj.auto_dispatch_enabled
      );
    }
  }

  let isSingleBranch = explicitSingle;
  let liveMapEnabled = explicitLiveMap;

  if (branchMode === 'single') {
    if (isSingleBranch === undefined) isSingleBranch = true;
    if (liveMapEnabled === undefined) liveMapEnabled = false;
  } else if (branchMode === 'single_map') {
    if (isSingleBranch === undefined) isSingleBranch = true;
    if (liveMapEnabled === undefined) liveMapEnabled = true;
  } else if (branchMode === 'multi') {
    if (isSingleBranch === undefined) isSingleBranch = false;
    if (liveMapEnabled === undefined) liveMapEnabled = true;
  } else if (isSingleBranch !== undefined && liveMapEnabled !== undefined) {
    branchMode = isSingleBranch ? (liveMapEnabled ? 'single_map' : 'single') : 'multi';
  }

  return { branchMode, isSingleBranch, liveMapEnabled, dispatchEnabled: explicitDispatch };
}

function extractTenantBrandingFromContainers(
  fallbackSlug?: string,
  ...containers: Array<Record<string, unknown> | null | undefined>
): TenantBranding | null {
  let tenantObj: Record<string, unknown> | undefined;
  let brandingObj: Record<string, unknown> | undefined;

  for (const container of containers) {
    if (!container || typeof container !== 'object') continue;
    if (!tenantObj && container.tenant && typeof container.tenant === 'object') {
      tenantObj = container.tenant as Record<string, unknown>;
    }
    if (!brandingObj && container.branding && typeof container.branding === 'object') {
      brandingObj = container.branding as Record<string, unknown>;
    }
  }

  const ordered = [brandingObj, tenantObj, ...containers].filter(
    (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
  );

  const slug =
    firstInOrderedContainers(ordered, ['slug', 'tenant_slug', 'tenantSlug', 'code']) ||
    fallbackSlug ||
    '';

  const name =
    firstInOrderedContainers(ordered, [
      'name',
      'company_name',
      'companyName',
      'display_name',
      'brand_name',
      'app_name',
      'appName',
      'title',
    ]) || '';

  const appName = firstInOrderedContainers(ordered, [
    'app_name',
    'appName',
    'short_name',
    'name',
  ]);

  const rawIconUrl = firstInOrderedContainers(ordered, [
    'client_icon_512_url',
    'client_icon_512',
    'client_icon_url',
    'client_icon',
    'icon_512_url',
    'icon512Url',
    'icon_512',
    'app_icon_512_url',
    'app_icon_url',
    'apple_touch_icon_url',
    'apple_touch_icon',
    'icon_url',
    'iconUrl',
    'icon',
  ]);

  const rawLogoUrl = firstInOrderedContainers(ordered, [
    'logo_url',
    'logoUrl',
    'company_logo_url',
    'company_logo',
    'logo',
    'icon_url',
    'iconUrl',
    'icon',
  ]);

  const rawApkUrl = firstInOrderedContainers(ordered, [
    'apk_url',
    'apkUrl',
    'android_apk_url',
    'androidApkUrl',
    'download_url',
    'downloadUrl',
  ]);

  const primaryColor = firstInOrderedContainers(ordered, [
    'primary_color',
    'primaryColor',
    'theme_color',
    'themeColor',
  ]);
  const currencySymbol = firstInOrderedContainers(ordered, [
    'currency_symbol',
    'currencySymbol',
  ]);
  const supportPhone = firstInOrderedContainers(ordered, [
    'support_phone',
    'supportPhone',
    'hotline',
  ]);

  const modeFlags = extractTenantModeFlags(...ordered);
  const iconUrl = sanitizeExternalAssetUrl(rawIconUrl);
  const logoUrl = sanitizeExternalAssetUrl(rawLogoUrl);
  const apkUrl = sanitizeExternalAssetUrl(rawApkUrl);

  let clientAppVersion: ClientAppVersionInfo | undefined;
  for (const container of ordered) {
    const appVersions =
      container.app_versions && typeof container.app_versions === 'object'
        ? (container.app_versions as Record<string, unknown>)
        : container.appVersions && typeof container.appVersions === 'object'
        ? (container.appVersions as Record<string, unknown>)
        : undefined;
    const candidate =
      (appVersions?.client && typeof appVersions.client === 'object'
        ? (appVersions.client as Record<string, unknown>)
        : undefined) ||
      (container.client_version && typeof container.client_version === 'object'
        ? (container.client_version as Record<string, unknown>)
        : undefined) ||
      (container.latest_client_version && typeof container.latest_client_version === 'object'
        ? (container.latest_client_version as Record<string, unknown>)
        : undefined);
    if (!candidate) continue;
    const parsedCode = num(
      candidate.version_code ?? candidate.versionCode ?? candidate.build_number ?? candidate.code,
      0
    );
    if (parsedCode > 0) {
      const parsedName = str(
        candidate.version_name ?? candidate.versionName ?? candidate.version,
        `1.0.${parsedCode}`
      ).trim();
      const candidateApk = sanitizeExternalAssetUrl(
        str(
          candidate.apk_url ??
            candidate.apkUrl ??
            candidate.download_url ??
            candidate.downloadUrl,
          ''
        )
      );
      const releaseNotes = str(
        candidate.release_notes ??
          candidate.releaseNotes ??
          candidate.notes ??
          candidate.changelog ??
          candidate.message,
        ''
      ).trim();
      const forceUpdate =
        boolVal(
          candidate.force_update ??
            candidate.forceUpdate ??
            candidate.mandatory ??
            candidate.is_forced
        ) === true;
      clientAppVersion = {
        versionCode: Math.floor(parsedCode),
        versionName: parsedName || `1.0.${Math.floor(parsedCode)}`,
        apkUrl: candidateApk || apkUrl,
        releaseNotes: releaseNotes || undefined,
        forceUpdate,
      };
      break;
    }
  }

  const hasModeFlags =
    modeFlags.branchMode !== undefined ||
    modeFlags.isSingleBranch !== undefined ||
    modeFlags.liveMapEnabled !== undefined ||
    modeFlags.dispatchEnabled !== undefined;

  if (!slug || (!name && !logoUrl && !iconUrl && !apkUrl && !hasModeFlags && !clientAppVersion)) {
    return null;
  }

  return {
    slug,
    name: name || '',
    appName,
    logoUrl,
    iconUrl,
    apkUrl,
    primaryColor,
    currencySymbol,
    supportPhone,
    ...modeFlags,
    clientAppVersion,
  };
}

function mapMerchantProfile(
  raw: Record<string, unknown>,
  ...extraContainers: Array<Record<string, unknown> | null | undefined>
): MerchantProfile {
  const currencySymbol = extractCurrencySymbol(raw, ...extraContainers);
  const tenantSlug = extractTenantSlug(raw, ...extraContainers);
  const brandingContainers = [raw, ...extraContainers]
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .flatMap((c) => {
      const list: Array<Record<string, unknown>> = [];
      if (c.branding && typeof c.branding === 'object') {
        list.push(c.branding as Record<string, unknown>);
      }
      if (c.tenant && typeof c.tenant === 'object') {
        list.push(c.tenant as Record<string, unknown>);
      }
      return list;
    });
  const branding = extractTenantBrandingFromContainers(tenantSlug, ...brandingContainers);
  const modeFlags = extractTenantModeFlags(raw, ...extraContainers);
  return {
    storeName: str(
      raw.store_name || raw.company_name || raw.business_name || raw.name || raw.username,
      'حساب التاجر'
    ),
    ownerName: str(raw.owner_name || raw.contact_name || raw.full_name || raw.name, ''),
    branchName: str(raw.branch_name || raw.branch || raw.hub_name || raw.city, 'الفرع الرئيسي'),
    phone: str(raw.phone || raw.mobile || raw.username, ''),
    email: str(raw.email, ''),
    code: str(raw.code || raw.client_code || raw.id, ''),
    tenantSlug,
    companyName: branding?.name || undefined,
    companyLogoUrl: branding?.logoUrl,
    currencySymbol,
    availableBalance: num(raw.available_balance ?? raw.balance ?? raw.wallet_balance),
    pendingBalance: num(raw.pending_balance ?? raw.cod_pending ?? raw.under_collection),
    monthlyCollected: num(raw.monthly_collected ?? raw.total_collected ?? raw.month_sales),
    branchMode: modeFlags.branchMode ?? branding?.branchMode,
    isSingleBranch: modeFlags.isSingleBranch ?? branding?.isSingleBranch,
    liveMapEnabled: modeFlags.liveMapEnabled ?? branding?.liveMapEnabled,
    dispatchEnabled: modeFlags.dispatchEnabled ?? branding?.dispatchEnabled,
  };
}

// 0. Tenant Branding API
export async function fetchTenantBranding(
  slug: string,
  signal?: AbortSignal
): Promise<TenantBranding | null> {
  const cleanSlug = slug.trim();
  if (!cleanSlug) {
    return null;
  }

  const res = await apiRequest<Record<string, unknown>>('/tenant/branding.php', {
    method: 'GET',
    params: { c: cleanSlug },
    skipAuth: true,
    signal,
  });

  const data = (res.data as Record<string, unknown>) || res;
  const branding = extractTenantBrandingFromContainers(cleanSlug, data, res);
  if (!branding) {
    return null;
  }

  if (branding.currencySymbol) {
    setStoredCurrencySymbol(branding.currencySymbol);
  }
  setStoredTenantBranding(branding);
  return branding;
}

// 1. Auth API
export async function loginMerchant(
  username: string,
  password: string,
  tenantSlug?: string
): Promise<{
  token: string;
  merchant: MerchantProfile;
}> {
  const cleanSlug = (tenantSlug ?? getStoredTenantSlug()).trim();
  if (tenantSlug !== undefined) {
    setStoredTenantSlug(cleanSlug);
  }

  const res = await apiRequest<Record<string, unknown>>('/auth/login.php', {
    method: 'POST',
    skipAuth: true,
    body: {
      username,
      password,
      app_type: 'client',
      tenant_slug: cleanSlug,
    },
  });

  const data = (res.data as Record<string, unknown>) || res;
  const token = str(data.token || data.access_token || res.token);
  if (!token) {
    const serverMsg = str(
      res.message || data.message || res.error || data.error,
      'لم يتم استلام رمز الجلسة (Token) من الخادم'
    );
    throw new ApiError(serverMsg, 401);
  }

  const userObj =
    (data.user as Record<string, unknown>) ||
    (data.client as Record<string, unknown>) ||
    (data.merchant as Record<string, unknown>) ||
    data;

  const returnedTenantSlug = extractTenantSlug(res, data, userObj);
  const resolvedSlug = returnedTenantSlug || cleanSlug;
  if (returnedTenantSlug) {
    setStoredTenantSlug(returnedTenantSlug);
  }

  const tenantContainer =
    (res.tenant as Record<string, unknown> | undefined) ||
    (data.tenant as Record<string, unknown> | undefined) ||
    (userObj.tenant as Record<string, unknown> | undefined);
  const brandingContainer =
    (res.branding as Record<string, unknown> | undefined) ||
    (data.branding as Record<string, unknown> | undefined);

  const syncedBranding = extractTenantBrandingFromContainers(
    resolvedSlug,
    brandingContainer,
    tenantContainer,
    res,
    data
  );
  if (syncedBranding) {
    setStoredTenantBranding(syncedBranding);
  }

  const merchant = mapMerchantProfile(userObj, data, res);
  if (resolvedSlug) {
    merchant.tenantSlug = resolvedSlug;
    patchStoredTenantModeFlags(resolvedSlug, {
      branchMode: merchant.branchMode,
      isSingleBranch: merchant.isSingleBranch,
      liveMapEnabled: merchant.liveMapEnabled,
      dispatchEnabled: merchant.dispatchEnabled,
    });
  }
  if (syncedBranding) {
    if (syncedBranding.name) merchant.companyName = syncedBranding.name;
    if (syncedBranding.logoUrl) merchant.companyLogoUrl = syncedBranding.logoUrl;
    merchant.branchMode = merchant.branchMode ?? syncedBranding.branchMode;
    merchant.isSingleBranch = merchant.isSingleBranch ?? syncedBranding.isSingleBranch;
    merchant.liveMapEnabled = merchant.liveMapEnabled ?? syncedBranding.liveMapEnabled;
    merchant.dispatchEnabled = merchant.dispatchEnabled ?? syncedBranding.dispatchEnabled;
  }

  setStoredToken(token);
  setStoredMerchant(merchant);
  return { token, merchant };
}

export async function logoutMerchant(): Promise<void> {
  try {
    await apiRequest('/auth/logout.php', { method: 'POST', body: {} });
  } catch {
    // Always clear local session even if network fails
  } finally {
    clearAuthSession();
  }
}

function parseRegistrationMetaPayload(res: Record<string, unknown>): RegistrationMetaResponse {
  const data = (res.data as Record<string, unknown>) || res;
  const rawGovs = (data.governorates as unknown[]) || (data.cities as unknown[]) || [];
  const rawAreas = (data.areas as unknown[]) || (data.regions as unknown[]) || [];
  const rawBranches = (data.branches as unknown[]) || (data.hubs as unknown[]) || [];

  const governorates: GovernorateOption[] = Array.isArray(rawGovs)
    ? rawGovs
        .map((g) => {
          const obj = (g || {}) as Record<string, unknown>;
          const coords = parseValidCoords(
            obj.lat ?? obj.latitude,
            obj.lng ?? obj.lon ?? obj.longitude
          );
          return {
            id: str(obj.id || obj.governorate_id),
            name: str(obj.name || obj.name_ar || obj.title),
            ...coords,
          };
        })
        .filter((g) => g.id && g.name)
    : [];

  const areaMap = new Map<string, AreaOption>();
  const pushArea = (obj: Record<string, unknown>, fallbackGovId = '') => {
    const id = str(obj.id || obj.area_id);
    const name = str(obj.name || obj.name_ar || obj.title);
    if (!id || !name) return;
    const govId = str(obj.governorate_id || obj.gov_id || obj.city_id, fallbackGovId);
    const coords = parseValidCoords(
      obj.lat ?? obj.latitude,
      obj.lng ?? obj.lon ?? obj.longitude
    );
    const existing = areaMap.get(id);
    areaMap.set(id, {
      id,
      governorateId: govId || existing?.governorateId || '',
      name,
      lat: coords.lat ?? existing?.lat,
      lng: coords.lng ?? existing?.lng,
    });
  };

  if (Array.isArray(rawAreas)) {
    rawAreas.forEach((a) => pushArea((a || {}) as Record<string, unknown>));
  }

  const rawAreasByGov = data.areas_by_governorate ?? res.areas_by_governorate;
  if (rawAreasByGov && typeof rawAreasByGov === 'object' && !Array.isArray(rawAreasByGov)) {
    Object.entries(rawAreasByGov as Record<string, unknown>).forEach(([govKey, list]) => {
      if (Array.isArray(list)) {
        list.forEach((a) => pushArea((a || {}) as Record<string, unknown>, govKey));
      }
    });
  } else if (Array.isArray(rawAreasByGov)) {
    rawAreasByGov.forEach((a) => pushArea((a || {}) as Record<string, unknown>));
  }

  const areas = Array.from(areaMap.values());

  const branches: BranchOption[] = Array.isArray(rawBranches)
    ? rawBranches
        .map((b) => {
          const obj = (b || {}) as Record<string, unknown>;
          return {
            id: str(obj.id || obj.branch_id),
            name: str(obj.name || obj.branch_name || obj.name_ar || obj.title),
            governorateId: str(obj.governorate_id || obj.gov_id, ''),
          };
        })
        .filter((b) => b.id && b.name)
    : [];

  const currencySymbol = extractCurrencySymbol(data, res);
  const modeFlags = extractTenantModeFlags(data, res);
  return { governorates, areas, branches, currencySymbol, ...modeFlags };
}

export async function fetchRegistrationMeta(
  tenantSlug: string,
  signal?: AbortSignal
): Promise<RegistrationMetaResponse> {
  const cleanSlug = tenantSlug.trim();
  if (!cleanSlug) {
    return { governorates: [], branches: [] };
  }

  const res = await apiRequest<Record<string, unknown>>('/auth/register.php', {
    method: 'GET',
    params: { c: cleanSlug },
    skipAuth: true,
    signal,
  });

  const data = (res.data as Record<string, unknown>) || null;
  const returnedSlug = extractTenantSlug(res, data);
  const resolvedSlug = returnedSlug || cleanSlug;
  if (returnedSlug) {
    setStoredTenantSlug(returnedSlug);
  }

  const parsed = parseRegistrationMetaPayload(res);
  patchStoredTenantModeFlags(resolvedSlug, {
    branchMode: parsed.branchMode,
    isSingleBranch: parsed.isSingleBranch,
    liveMapEnabled: parsed.liveMapEnabled,
    dispatchEnabled: parsed.dispatchEnabled,
  });
  return parsed;
}

export async function registerMerchant(
  payload: RegistrationPayload
): Promise<RegistrationResult> {
  const cleanSlug = (payload.tenant_slug || getStoredTenantSlug()).trim();
  const cleanPayload: Record<string, unknown> = {
    tenant_slug: cleanSlug,
    account_type: payload.account_type,
    full_name: payload.full_name,
    company_name: payload.company_name,
    phone: payload.phone,
    username: payload.username,
    password: payload.password,
    address: payload.address,
  };

  if (typeof payload.address_lat === 'number' && !Number.isNaN(payload.address_lat) && payload.address_lat !== 0) {
    cleanPayload.address_lat = payload.address_lat;
  }
  if (typeof payload.address_lng === 'number' && !Number.isNaN(payload.address_lng) && payload.address_lng !== 0) {
    cleanPayload.address_lng = payload.address_lng;
  }

  if (payload.governorate_id) {
    cleanPayload.governorate_id = payload.governorate_id;
  }
  if (payload.requested_branch_id) {
    cleanPayload.requested_branch_id = payload.requested_branch_id;
  }
  if (payload.email) {
    cleanPayload.email = payload.email;
  }

  const res = await apiRequest<Record<string, unknown>>('/auth/register.php', {
    method: 'POST',
    skipAuth: true,
    body: cleanPayload,
  });

  const data = (res.data as Record<string, unknown>) || res;
  const returnedSlug = extractTenantSlug(res, data);
  if (returnedSlug) {
    setStoredTenantSlug(returnedSlug);
  }

  return {
    message: str(
      res.message || data.message,
      'تم استلام طلب التسجيل بنجاح. حسابك الآن قيد المراجعة من قِبل الإدارة / الفرع ولن يعمل إلا بعد الموافقة والتفعيل.'
    ),
    status: str(data.status || res.status, 'pending_approval'),
  };
}

// 2. Dashboard API
export async function fetchDashboard(): Promise<DashboardData> {
  const res = await apiRequest<Record<string, unknown>>('/client/dashboard.php', {
    method: 'GET',
  });
  const data = (res.data as Record<string, unknown>) || res;
  const statsObj = (data.stats as Record<string, unknown>) || (data.counts as Record<string, unknown>) || data;
  const financeObj =
    (data.finance as Record<string, unknown>) ||
    (data.wallet as Record<string, unknown>) ||
    (data.summary as Record<string, unknown>) ||
    data;

  const currencySymbol = extractCurrencySymbol(financeObj, data, res);

  const rawShipments =
    (data.recent_shipments as unknown[]) ||
    (data.latest_shipments as unknown[]) ||
    (data.shipments as unknown[]) ||
    [];

  const inWarehouse = num(statsObj.in_warehouse ?? statsObj.warehouse ?? statsObj.pending ?? statsObj.new_count);
  const inTransit = num(statsObj.in_transit ?? statsObj.out_for_delivery ?? statsObj.shipping ?? statsObj.active);
  const delivered = num(statsObj.delivered ?? statsObj.completed);
  const returned = num(statsObj.returned ?? statsObj.returns);
  const cancelled = num(statsObj.cancelled ?? statsObj.canceled);
  const total = num(
    statsObj.total ?? statsObj.total_shipments,
    inWarehouse + inTransit + delivered + returned + cancelled
  );

  const rawPendingReturns =
    (Array.isArray(data.pending_returns) ? data.pending_returns : null) ||
    (Array.isArray(res.pending_returns) ? res.pending_returns : null) ||
    (Array.isArray(data.pending_return_shipments) ? data.pending_return_shipments : null) ||
    (Array.isArray(res.pending_return_shipments) ? res.pending_return_shipments : null) ||
    (Array.isArray(data.awaiting_return_confirmations)
      ? data.awaiting_return_confirmations
      : null) ||
    (Array.isArray(res.awaiting_return_confirmations)
      ? res.awaiting_return_confirmations
      : null) ||
    (Array.isArray(data.returns_pending_confirmation)
      ? data.returns_pending_confirmation
      : null) ||
    (Array.isArray(res.returns_pending_confirmation)
      ? res.returns_pending_confirmation
      : null);

  const pendingReturns = rawPendingReturns
    ? rawPendingReturns.map((item) => {
        const mapped = mapShipment((item || {}) as Record<string, unknown>, currencySymbol);
        // Items returned explicitly inside pending_returns array are awaiting merchant confirmation
        if (!mapped.returnConfirmed && !mapped.returnPendingConfirmation) {
          mapped.returnPendingConfirmation = true;
          mapped.canConfirmReturn = true;
          if (!mapped.returnType) {
            mapped.returnType = mapped.statusId === 10 ? 'partial' : 'full';
          }
        }
        return mapped;
      })
    : undefined;

  const pendingReturnsCountRaw = firstDefinedNum(
    statsObj.pending_returns_count,
    statsObj.pending_returns,
    data.pending_returns_count,
    res.pending_returns_count
  );

  return {
    stats: {
      total,
      inWarehouse,
      inTransit,
      delivered,
      returned,
      cancelled,
    },
    availableBalance: num(financeObj.available_balance ?? financeObj.balance ?? financeObj.wallet_balance),
    pendingBalance: num(financeObj.pending_balance ?? financeObj.cod_pending ?? financeObj.under_collection),
    currencySymbol,
    recentShipments: Array.isArray(rawShipments)
      ? rawShipments
          .slice(0, 10)
          .map((item) => mapShipment((item || {}) as Record<string, unknown>, currencySymbol))
      : [],
    ...(pendingReturns ? { pendingReturns } : {}),
    ...(pendingReturnsCountRaw !== undefined
      ? { pendingReturnsCount: pendingReturnsCountRaw }
      : pendingReturns
      ? { pendingReturnsCount: pendingReturns.length }
      : {}),
  };
}

// 3. Shipments Hub & Details API
export async function fetchShipments(params: {
  scope?: string;
  search?: string;
  status_id?: string | number;
  page?: number;
}): Promise<ShipmentsListResponse> {
  const res = await apiRequest<Record<string, unknown>>('/client/shipments.php', {
    method: 'GET',
    params: {
      scope: params.scope,
      search: params.search,
      status_id: params.status_id,
      page: params.page || 1,
    },
  });

  const data = (res.data as Record<string, unknown>) || res;
  const currencySymbol = extractCurrencySymbol(
    Array.isArray(data) ? null : data,
    res
  );
  const rawList =
    (Array.isArray(data) ? data : null) ||
    (data.shipments as unknown[]) ||
    (data.items as unknown[]) ||
    (data.rows as unknown[]) ||
    (res.shipments as unknown[]) ||
    [];

  const pagination = (data.pagination as Record<string, unknown>) || data;
  const shipments = rawList.map((item) =>
    mapShipment((item || {}) as Record<string, unknown>, currencySymbol)
  );

  return {
    shipments,
    total: num(pagination.total ?? pagination.total_count, shipments.length),
    page: num(pagination.current_page ?? pagination.page, params.page || 1),
    totalPages: Math.max(1, num(pagination.total_pages ?? pagination.last_page, 1)),
    currencySymbol,
  };
}

export async function fetchShipmentDetails(id: string): Promise<Shipment> {
  const res = await apiRequest<Record<string, unknown>>('/client/shipment_details.php', {
    method: 'GET',
    params: { id },
  });
  const data = (res.data as Record<string, unknown>) || (res.shipment as Record<string, unknown>) || res;
  const shipmentObj = (data.shipment as Record<string, unknown>) || data;
  const currencySymbol = extractCurrencySymbol(shipmentObj, data, res);
  const mapped = mapShipment(shipmentObj, currencySymbol);

  const topMerchant =
    (data.merchant as Record<string, unknown> | undefined) ||
    (data.client as Record<string, unknown> | undefined) ||
    (res.merchant as Record<string, unknown> | undefined);
  const topCompany =
    (data.company as Record<string, unknown> | undefined) ||
    (res.company as Record<string, unknown> | undefined);
  const topBranch =
    (data.branch as Record<string, unknown> | undefined) ||
    (res.branch as Record<string, unknown> | undefined);

  if (!mapped.contentDescription) {
    mapped.contentDescription = nonEmptyStr(
      data.content_description,
      data.contents,
      data.content,
      data.shipment_contents,
      data.package_contents
    );
  }
  if (!mapped.merchantCode) {
    mapped.merchantCode = nonEmptyStr(
      data.merchant_code,
      data.client_code,
      topMerchant?.code,
      topMerchant?.client_code,
      topMerchant?.id
    );
  }
  if (!mapped.merchantName) {
    mapped.merchantName = nonEmptyStr(
      data.merchant_name,
      data.sender_name,
      topMerchant?.store_name,
      topMerchant?.company_name,
      topMerchant?.name
    );
  }
  if (!mapped.merchantPhone) {
    mapped.merchantPhone = nonEmptyStr(
      data.merchant_phone,
      data.sender_phone,
      topMerchant?.phone,
      topMerchant?.mobile
    );
  }
  if (!mapped.branchName) {
    mapped.branchName = nonEmptyStr(
      data.branch_name,
      topBranch?.name,
      topBranch?.branch_name,
      topMerchant?.branch_name
    );
  }
  if (!mapped.companyName) {
    mapped.companyName = nonEmptyStr(
      data.company_name,
      data.system_name,
      topCompany?.name,
      topCompany?.company_name
    );
  }

  // Pick up unified financial fields if returned on top-level data wrapper
  if (mapped.orderAmount === undefined) {
    const topOrderAmount = firstDefinedNum(data.order_amount);
    if (topOrderAmount !== undefined) mapped.orderAmount = topOrderAmount;
  }
  if (mapped.totalDueFromCustomer === undefined) {
    const topTotalDue = firstDefinedNum(
      data.total_due_from_customer,
      data.customer_total_due,
      data.due_from_customer,
      data.amount_to_collect
    );
    if (topTotalDue !== undefined) mapped.totalDueFromCustomer = topTotalDue;
  }
  if (mapped.merchantNetAmount === undefined) {
    const topMerchantNet = firstDefinedNum(
      data.merchant_net,
      data.merchant_net_amount,
      data.net_amount,
      data.merchant_due,
      data.net_payout,
      data.store_net,
      data.seller_net,
      data.client_net
    );
    if (topMerchantNet !== undefined) mapped.merchantNetAmount = topMerchantNet;
  }
  if (!mapped.shippingFee) {
    const topShippingFee = firstDefinedNum(data.shipping_fee, data.delivery_fee, data.shipping_cost);
    if (topShippingFee !== undefined) mapped.shippingFee = topShippingFee;
  }

  // Merge timeline if returned at top level of data or if mapped timeline only has generic titles
  const topRawTimeline =
    data.timeline ||
    data.status_history ||
    data.shipment_logs ||
    data.status_logs ||
    data.history ||
    data.logs ||
    data.tracking_history;
  if (topRawTimeline) {
    const topMapped = mapTimeline(topRawTimeline);
    const mappedAllGeneric =
      mapped.timeline.length > 0 &&
      mapped.timeline.every((step) => isGenericTimelineTitle(step.title));
    const topHasSpecific = topMapped.some((step) => !isGenericTimelineTitle(step.title));
    if (mapped.timeline.length === 0 || (mappedAllGeneric && topHasSpecific)) {
      mapped.timeline = topMapped;
    }
  }
  const topReturnFields = extractDirectReturnFields(shipmentObj, mapped.statusId, [data, res]);
  if (Object.keys(topReturnFields).length > 0) {
    Object.assign(mapped, topReturnFields);
  }
  mapped.mapLocation = parseMapLocation(
    [shipmentObj, data, res],
    mapped.statusKey,
    mapped.statusLabel,
    mapped.statusId
  );
  return mapped;
}

export async function addMerchantNote(shipmentId: string, note: string): Promise<string> {
  const res = await apiRequest<Record<string, unknown>>('/client/shipment_details.php', {
    method: 'POST',
    body: {
      id: shipmentId,
      shipment_id: shipmentId,
      action: 'add_merchant_note',
      note,
    },
  });
  return str(res.message, 'تمت إضافة الملاحظة وحفظها بنجاح');
}

export async function cancelShipment(shipmentId: string): Promise<string> {
  const res = await apiRequest<Record<string, unknown>>('/client/shipment_details.php', {
    method: 'POST',
    body: {
      id: shipmentId,
      shipment_id: shipmentId,
      action: 'cancel_shipment',
    },
  });
  return str(res.message, 'تم إلغاء الشحنة بنجاح');
}

export async function fetchPendingReturns(): Promise<Shipment[]> {
  const res = await apiRequest<Record<string, unknown>>('/client/pending_returns.php', {
    method: 'GET',
  });
  const data = (res.data as Record<string, unknown>) || res;
  const rawList =
    (Array.isArray(data.pending_returns) ? data.pending_returns : null) ||
    (Array.isArray(res.pending_returns) ? res.pending_returns : null) ||
    (Array.isArray(data.returns) ? data.returns : null) ||
    (Array.isArray(res.returns) ? res.returns : null) ||
    (Array.isArray(data.shipments) ? data.shipments : null) ||
    (Array.isArray(res.shipments) ? res.shipments : null) ||
    (Array.isArray(data.items) ? data.items : null) ||
    (Array.isArray(res.items) ? res.items : null) ||
    (Array.isArray(res.data) ? res.data : null) ||
    (Array.isArray(res) ? res : []);

  return rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const mapped = mapShipment(item);
      if (mapped.returnConfirmed) {
        return mapped;
      }
      return {
        ...mapped,
        returnPendingConfirmation: true,
        canConfirmReturn: true,
      };
    })
    .filter((s) => Boolean(s.id) && !s.returnConfirmed);
}

export async function confirmReturnReceipt(
  shipmentId: string
): Promise<{ message: string; shipment?: Shipment }> {
  const res = await apiRequest<Record<string, unknown>>('/client/confirm_return.php', {
    method: 'POST',
    body: {
      id: shipmentId,
      shipment_id: shipmentId,
    },
  });
  const data = (res.data as Record<string, unknown>) || res;
  const shipmentObj =
    data.shipment && typeof data.shipment === 'object'
      ? (data.shipment as Record<string, unknown>)
      : undefined;
  return {
    message: str(
      res.message || data.message,
      'تم تأكيد استلام المرتجع وتحويله إلى returned_to_merchant وإسقاطه من عهدة المندوب'
    ),
    shipment: shipmentObj ? mapShipment(shipmentObj) : undefined,
  };
}

// 4. Meta, Price Calculator, Scoped Geocode Search & Create Shipment API
export async function fetchMeta(): Promise<MetaResponse> {
  const res = await apiRequest<Record<string, unknown>>('/client/meta.php', {
    method: 'GET',
  });
  const data = (res.data as Record<string, unknown>) || res;
  const currencySymbol = extractCurrencySymbol(data, res);
  const returnedTenantSlug = extractTenantSlug(data, res);
  if (returnedTenantSlug) {
    setStoredTenantSlug(returnedTenantSlug);
  }

  const rawGovs =
    (Array.isArray(data.governorates) ? data.governorates : null) ||
    (Array.isArray(res.governorates) ? res.governorates : null) ||
    (Array.isArray(data.cities) ? data.cities : null) ||
    (Array.isArray(res.cities) ? res.cities : null) ||
    [];
  const rawAreasContainer = data.areas ?? res.areas ?? data.regions ?? res.regions;
  const rawServices =
    (Array.isArray(data.services) ? data.services : null) ||
    (Array.isArray(res.services) ? res.services : null) ||
    [];

  const areaMap = new Map<string, AreaOption>();
  const pushArea = (obj: Record<string, unknown>, fallbackGovId = '') => {
    const id = str(obj.id || obj.area_id);
    const name = str(obj.name || obj.name_ar || obj.title);
    if (!id || !name) return;
    const govId = str(obj.governorate_id || obj.gov_id || obj.city_id, fallbackGovId);
    const coords = parseValidCoords(
      obj.lat ?? obj.latitude,
      obj.lng ?? obj.lon ?? obj.longitude
    );
    const existing = areaMap.get(id);
    areaMap.set(id, {
      id,
      governorateId: govId || existing?.governorateId || '',
      name,
      lat: coords.lat ?? existing?.lat,
      lng: coords.lng ?? existing?.lng,
    });
  };

  const ingestAreasPayload = (payload: unknown, fallbackGovId = '') => {
    if (!payload) return;
    if (Array.isArray(payload)) {
      payload.forEach((a) => {
        if (a && typeof a === 'object') {
          pushArea(a as Record<string, unknown>, fallbackGovId);
        }
      });
      return;
    }
    if (typeof payload === 'object') {
      const obj = payload as Record<string, unknown>;
      // Handle wrapper shape like { areas: [...] } or { items: [...] } or { data: [...] }
      const nestedList =
        (Array.isArray(obj.areas) ? obj.areas : null) ||
        (Array.isArray(obj.regions) ? obj.regions : null) ||
        (Array.isArray(obj.items) ? obj.items : null) ||
        (Array.isArray(obj.data) ? obj.data : null);
      if (nestedList) {
        ingestAreasPayload(nestedList, fallbackGovId);
        return;
      }
      // Handle dictionary keyed by governorate ID: { "6": [...] } or { "6": { areas: [...] } }
      Object.entries(obj).forEach(([govKey, list]) => {
        if (Array.isArray(list) || (list && typeof list === 'object')) {
          ingestAreasPayload(list, /^\d+$/.test(govKey) ? govKey : fallbackGovId);
        }
      });
    }
  };

  const governorates: GovernorateOption[] = rawGovs.map((g) => {
    const obj = (g || {}) as Record<string, unknown>;
    const govId = str(obj.id || obj.governorate_id);
    const coords = parseValidCoords(
      obj.lat ?? obj.latitude,
      obj.lng ?? obj.lon ?? obj.longitude
    );
    // Also support nested governorate.areas shape
    if (obj.areas) {
      ingestAreasPayload(obj.areas, govId);
    }
    return {
      id: govId,
      name: str(obj.name || obj.name_ar || obj.title),
      ...coords,
    };
  });

  ingestAreasPayload(rawAreasContainer);
  ingestAreasPayload(data.areas_by_governorate ?? res.areas_by_governorate);

  const areas = Array.from(areaMap.values());

  // Optional neighborhoods (enabled in backend for single_map only)
  const neighborhoodMap = new Map<string, NeighborhoodOption>();
  const pushNeighborhood = (obj: Record<string, unknown>, fallbackAreaId = '') => {
    const id = str(obj.id || obj.neighborhood_id);
    const name = str(obj.name || obj.name_ar || obj.title);
    const nbAreaId = str(obj.area_id, fallbackAreaId);
    if (!id || !name || !nbAreaId) return;
    const govId = str(obj.governorate_id || obj.gov_id || obj.city_id, '');
    const nameEn = str(obj.name_en || obj.en_name, '') || undefined;
    const coords = parseValidCoords(
      obj.lat ?? obj.latitude,
      obj.lng ?? obj.lon ?? obj.longitude
    );
    const existing = neighborhoodMap.get(id);
    neighborhoodMap.set(id, {
      id,
      governorateId: govId || existing?.governorateId || undefined,
      areaId: nbAreaId || existing?.areaId || '',
      name,
      nameEn: nameEn || existing?.nameEn,
      lat: coords.lat ?? existing?.lat,
      lng: coords.lng ?? existing?.lng,
    });
  };

  const ingestNeighborhoodsPayload = (payload: unknown, fallbackAreaId = '') => {
    if (!payload) return;
    if (Array.isArray(payload)) {
      payload.forEach((n) => {
        if (n && typeof n === 'object') {
          pushNeighborhood(n as Record<string, unknown>, fallbackAreaId);
        }
      });
      return;
    }
    if (typeof payload === 'object') {
      const obj = payload as Record<string, unknown>;
      Object.entries(obj).forEach(([areaKey, list]) => {
        if (Array.isArray(list)) {
          ingestNeighborhoodsPayload(list, /^\d+$/.test(areaKey) ? areaKey : fallbackAreaId);
        }
      });
    }
  };

  ingestNeighborhoodsPayload(data.neighborhoods ?? res.neighborhoods);
  ingestNeighborhoodsPayload(data.neighborhoods_by_area ?? res.neighborhoods_by_area);

  const neighborhoods = Array.from(neighborhoodMap.values());
  const neighborhoodsByArea: Record<string, NeighborhoodOption[]> = {};
  neighborhoods.forEach((nb) => {
    const key = String(nb.areaId);
    if (!neighborhoodsByArea[key]) {
      neighborhoodsByArea[key] = [];
    }
    neighborhoodsByArea[key].push(nb);
  });

  const services: ServiceOption[] = rawServices.map((s) => {
    const obj = s as Record<string, unknown>;
    return {
      id: str(obj.id || obj.service_id || obj.code),
      name: str(obj.name || obj.name_ar || obj.title),
      description: str(obj.description, ''),
      extraFee: num(obj.extra_fee ?? obj.price ?? obj.fee, 0),
    };
  });

  const modeFlags = extractTenantModeFlags(data, res);
  if (returnedTenantSlug || getStoredTenantSlug()) {
    patchStoredTenantModeFlags(returnedTenantSlug || getStoredTenantSlug(), modeFlags);
  }
  return {
    governorates,
    areas,
    ...(neighborhoods.length > 0 ? { neighborhoods, neighborhoodsByArea } : {}),
    services,
    currencySymbol,
    ...modeFlags,
  };
}

export async function calculatePrice(params: {
  governorate_id: string;
  area_id?: string;
  neighborhood_id?: string | number | null;
  weight: number;
  shipment_value: number;
  service_id?: string;
  intake_type?: IntakeType;
}): Promise<PriceCalculation> {
  const nbRaw = params.neighborhood_id;
  const nbNum = nbRaw !== undefined && nbRaw !== null && String(nbRaw).trim() !== ''
    ? parseInt(String(nbRaw).trim(), 10)
    : NaN;
  const res = await apiRequest<Record<string, unknown>>('/client/meta.php', {
    method: 'GET',
    params: {
      action: 'calculate_price',
      governorate_id: params.governorate_id,
      area_id: params.area_id,
      ...(nbNum > 0 ? { neighborhood_id: nbNum } : {}),
      weight: params.weight,
      service_id: params.service_id,
      shipment_value: params.shipment_value,
    },
  });
  const data = (res.data as Record<string, unknown>) || res;
  const currencySymbol = extractCurrencySymbol(data, res);
  const found = data.found !== false && res.found !== false;
  const error = !found
    ? str(data.error || res.error || data.message || res.message, 'تعذر احتساب السعر لهذه الوجهة')
    : undefined;

  const totalShipping = num(
    data.total_shipping ?? data.shipping_fee ?? data.price ?? data.delivery_fee ?? data.total_fee,
    0
  );
  const codFee = num(data.cod_fee ?? data.collection_fee, 0);
  const netAmount = num(data.net_merchant ?? data.net_amount, params.shipment_value);
  const totalCod = num(
    data.total_order_amount ?? data.total_cod ?? data.total_amount,
    params.shipment_value + totalShipping
  );
  const returnedNbId = nonEmptyStr(data.neighborhood_id, res.neighborhood_id);

  return {
    shippingFee: totalShipping,
    codFee,
    totalFee: totalShipping,
    netAmount,
    totalCod,
    found,
    error,
    currencySymbol,
    neighborhoodId:
      returnedNbId && returnedNbId !== '0' && returnedNbId.toLowerCase() !== 'null'
        ? returnedNbId
        : undefined,
  };
}

export async function geocodeSearch(params: {
  governorate_id: string;
  area_id?: string;
  q: string;
  signal?: AbortSignal;
}): Promise<GeocodeSearchResponse> {
  const res = await apiRequest<Record<string, unknown>>('/client/meta.php', {
    method: 'GET',
    params: {
      action: 'geocode_search',
      governorate_id: params.governorate_id,
      area_id: params.area_id,
      q: params.q,
    },
    signal: params.signal,
  });

  const data = (res.data as Record<string, unknown>) || res;

  const parsePoint = (raw: unknown): GeocodeSearchResult | null => {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    const coords = parseValidCoords(
      obj.lat ?? obj.latitude,
      obj.lng ?? obj.lon ?? obj.longitude
    );
    if (typeof coords.lat !== 'number' || typeof coords.lng !== 'number') {
      return null;
    }
    return {
      label: str(
        obj.label || obj.display_name || obj.name || obj.address || obj.title,
        `${coords.lat}, ${coords.lng}`
      ),
      lat: coords.lat,
      lng: coords.lng,
      type: str(obj.type || obj.class, '') || undefined,
    };
  };

  const rawResults =
    (Array.isArray(data.results) ? data.results : null) ||
    (Array.isArray(res.results) ? res.results : null) ||
    [];

  const results: GeocodeSearchResult[] = rawResults
    .map(parsePoint)
    .filter((item): item is GeocodeSearchResult => item !== null);

  const primary = parsePoint(data.primary ?? res.primary) || results[0] || null;

  const rawCenter = (data.center ?? res.center) as Record<string, unknown> | undefined;
  const centerCoords = rawCenter
    ? parseValidCoords(
        rawCenter.lat ?? rawCenter.latitude,
        rawCenter.lng ?? rawCenter.lon ?? rawCenter.longitude
      )
    : {};
  const center =
    typeof centerCoords.lat === 'number' && typeof centerCoords.lng === 'number'
      ? { lat: centerCoords.lat, lng: centerCoords.lng }
      : null;

  return { results, primary, center };
}

let createShipmentInFlight = false;

export async function createShipment(payload: {
  receiver_name?: string;
  customer_name?: string;
  receiver_phone?: string;
  customer_phone: string;
  phone?: string;
  governorate_id: string;
  area_id?: string;
  neighborhood_id?: string | number | null;
  address: string;
  receiver_address?: string;
  intake_type: IntakeType;
  weight: number;
  pieces: number;
  shipment_value: number;
  cod_amount?: number;
  payment_method?: PaymentMethod;
  is_prepaid?: boolean | number;
  shipping_payer?: 'customer' | 'merchant';
  merchant_pays_shipping?: boolean | number;
  collect_shipping_from_customer?: boolean | number;
  service_id?: string;
  notes?: string;
  content_description?: string;
  allow_exchange?: boolean | number;
  allow_open?: boolean | number;
  dest_lat?: number;
  dest_lng?: number;
  lat?: number;
  lng?: number;
  address_lat?: number;
  address_lng?: number;
  recipient_lat?: number;
  recipient_lng?: number;
}): Promise<{ id: string; trackingNumber: string; message: string }> {
  const receiverName = (payload.receiver_name ?? payload.customer_name ?? '').trim();
  if (!receiverName) {
    throw new ApiError('يرجى إدخال اسم العميل / المستلم (receiver_name).', 422);
  }
  if (createShipmentInFlight) {
    throw new ApiError('جاري إرسال طلب إنشاء الشحنة بالفعل، يرجى الانتظار...', 429);
  }

  const trimmedPhone = (payload.receiver_phone ?? payload.customer_phone ?? payload.phone ?? '').trim();
  const trimmedAddress = (payload.receiver_address ?? payload.address ?? '').trim();
  const trimmedContent = payload.content_description?.trim();
  const body: Record<string, unknown> = {
    ...payload,
    receiver_name: receiverName,
    customer_name: receiverName,
    receiver_phone: trimmedPhone,
    customer_phone: trimmedPhone,
    phone: trimmedPhone,
    receiver_address: trimmedAddress,
    address: trimmedAddress,
    pieces: payload.pieces,
    quantity: payload.pieces,
  };
  // Never overwrite merchant sender identity with receiver/customer form fields
  delete body.sender_name;
  delete body.sender_phone;
  delete body.sender_address;

  // Preserve explicit neighborhood_id (positive int or null) when provided by single_map
  if (payload.neighborhood_id !== undefined) {
    const nbNum =
      payload.neighborhood_id !== null && String(payload.neighborhood_id).trim() !== ''
        ? parseInt(String(payload.neighborhood_id).trim(), 10)
        : NaN;
    body.neighborhood_id = !Number.isNaN(nbNum) && nbNum > 0 ? nbNum : null;
  }

  if (trimmedContent) {
    body.content_description = trimmedContent;
    body.contents = trimmedContent;
    body.content = trimmedContent;
    body.shipment_contents = trimmedContent;
    body.package_contents = trimmedContent;
    body.items_description = trimmedContent;
  }

  if (payload.allow_exchange !== undefined) {
    body.allow_exchange = payload.allow_exchange ? 1 : 0;
    body.is_exchange = payload.allow_exchange ? 1 : 0;
  }

  if (payload.allow_open !== undefined) {
    body.allow_open = payload.allow_open ? 1 : 0;
    body.can_open = payload.allow_open ? 1 : 0;
  }

  if (typeof payload.dest_lat === 'number' && !Number.isNaN(payload.dest_lat)) {
    body.dest_lat = Number(payload.dest_lat);
  }
  if (typeof payload.dest_lng === 'number' && !Number.isNaN(payload.dest_lng)) {
    body.dest_lng = Number(payload.dest_lng);
  }

  createShipmentInFlight = true;
  try {
    const res = await apiRequest<Record<string, unknown>>('/client/create_shipment.php', {
      method: 'POST',
      body,
    });
    const data = (res.data as Record<string, unknown>) || res;
    const shipment = (data.shipment as Record<string, unknown>) || data;

    const createdId = str(shipment.id || shipment.shipment_id || data.id).trim();
    const createdTracking = str(
      shipment.tracking_number ||
        shipment.tracking_no ||
        shipment.awb ||
        data.tracking_number ||
        res.tracking_number
    ).trim();

    if (!createdId && !createdTracking) {
      throw new ApiError(
        str(res.message || res.error, 'لم يؤكد الخادم تسجيل الشحنة — يرجى المحاولة مرة أخرى'),
        500
      );
    }

    return {
      id: createdId,
      trackingNumber: createdTracking,
      message: str(res.message, 'تم إنشاء الشحنة وإصدار البوليصة بنجاح'),
    };
  } finally {
    createShipmentInFlight = false;
  }
}

// 5. Live Tracking API
export async function trackShipmentByNumber(trackingNumber: string): Promise<TrackResponse> {
  const res = await apiRequest<Record<string, unknown>>('/client/track.php', {
    method: 'GET',
    params: { tracking_number: trackingNumber },
  });
  const data = (res.data as Record<string, unknown>) || res;
  const shipmentObj = (data.shipment as Record<string, unknown>) || data;
  const locObj =
    (data.courier_location as Record<string, unknown>) ||
    (data.location as Record<string, unknown>) ||
    (shipmentObj.location as Record<string, unknown>) ||
    null;

  const statusId = num(shipmentObj.status_id ?? data.status_id, 1);
  const statusLabel = str(
    shipmentObj.status_name || shipmentObj.status_label || data.status_label || shipmentObj.status,
    'قيد المتابعة'
  );
  const statusKey = mapStatusKey(statusId, statusLabel);
  const mapLocation = parseMapLocation([data, shipmentObj, res], statusKey, statusLabel, statusId);

  const lat = locObj ? num(locObj.lat ?? locObj.latitude, NaN) : NaN;
  const lng = locObj ? num(locObj.lng ?? locObj.longitude, NaN) : NaN;
  const legacyLocation =
    !Number.isNaN(lat) && !Number.isNaN(lng) && (lat !== 0 || lng !== 0)
      ? {
          lat,
          lng,
          label: str(locObj?.address || locObj?.label || locObj?.zone, 'الموقع الحالي للمندوب'),
          updatedAt: str(locObj?.updated_at || locObj?.time, ''),
        }
      : mapLocation.mode !== 'none' &&
        typeof mapLocation.lat === 'number' &&
        typeof mapLocation.lng === 'number'
      ? {
          lat: mapLocation.lat,
          lng: mapLocation.lng,
          label: mapLocation.label,
          updatedAt: mapLocation.updatedAt,
        }
      : null;

  return {
    trackingNumber: str(
      shipmentObj.tracking_number || data.tracking_number || trackingNumber
    ),
    statusId,
    statusLabel,
    customerName: str(shipmentObj.customer_name || shipmentObj.recipient_name, ''),
    destination: str(
      shipmentObj.address || shipmentObj.governorate_name || shipmentObj.area_name,
      ''
    ),
    courierName: str(
      shipmentObj.courier_name || data.courier_name || shipmentObj.driver_name,
      ''
    ),
    courierPhone: str(
      shipmentObj.courier_phone ||
        data.courier_phone ||
        shipmentObj.driver_phone ||
        data.driver_phone ||
        shipmentObj.delegate_phone ||
        (data.courier as Record<string, unknown> | undefined)?.phone,
      ''
    ),
    eta: str(shipmentObj.eta || data.eta, ''),
    location: legacyLocation,
    mapLocation,
    timeline: mapTimeline(
      data.timeline ||
        data.status_history ||
        data.shipment_logs ||
        data.status_logs ||
        data.history ||
        data.logs ||
        shipmentObj.timeline ||
        shipmentObj.status_history ||
        shipmentObj.history ||
        shipmentObj.logs ||
        []
    ),
  };
}

export async function fetchLiveMap(): Promise<LiveMapResponse> {
  const res = await apiRequest<Record<string, unknown>>('/client/live_map.php', {
    method: 'GET',
  });
  const data = (res.data as Record<string, unknown>) || res;
  const currencySymbol = extractCurrencySymbol(
    Array.isArray(data) ? null : data,
    res
  );

  const rawCouriers =
    (Array.isArray(data) ? data : null) ||
    (data.couriers as unknown[]) ||
    (data.drivers as unknown[]) ||
    (data.delegates as unknown[]) ||
    (data.markers as unknown[]) ||
    (data.items as unknown[]) ||
    (res.couriers as unknown[]) ||
    [];

  const rawShipments =
    (data.shipments as unknown[]) ||
    (data.orders as unknown[]) ||
    (data.shipment_markers as unknown[]) ||
    (res.shipments as unknown[]) ||
    [];

  const couriers: LiveMapCourier[] = Array.isArray(rawCouriers)
    ? rawCouriers
        .map((item, idx): LiveMapCourier | null => {
          const obj = (item || {}) as Record<string, unknown>;
          const loc = (obj.location as Record<string, unknown>) || obj;
          const lat = num(loc.lat ?? loc.latitude ?? obj.lat ?? obj.latitude, NaN);
          const lng = num(loc.lng ?? loc.longitude ?? obj.lng ?? obj.longitude, NaN);
          if (Number.isNaN(lat) || Number.isNaN(lng) || (lat === 0 && lng === 0)) {
            return null;
          }

          const rawShipList =
            (obj.tracking_numbers as unknown[]) ||
            (obj.shipments as unknown[]) ||
            (obj.orders as unknown[]) ||
            [];

          const trackingNumbers = Array.isArray(rawShipList)
            ? rawShipList
                .map((s) =>
                  typeof s === 'string'
                    ? s
                    : str(
                        (s as Record<string, unknown>).tracking_number ||
                          (s as Record<string, unknown>).tracking_no ||
                          (s as Record<string, unknown>).awb ||
                          (s as Record<string, unknown>).code
                      )
                )
                .filter(Boolean)
            : [];

          const shipmentsCount = num(
            obj.shipments_count ?? obj.orders_count ?? obj.count,
            trackingNumbers.length
          );

          return {
            id: str(obj.id || obj.courier_id || obj.driver_id, `courier-${idx}`),
            name: str(obj.name || obj.courier_name || obj.driver_name || obj.delegate_name, 'مندوب توصيل'),
            courierPhone: str(
              obj.courier_phone ||
                obj.driver_phone ||
                obj.delegate_phone ||
                obj.phone ||
                obj.mobile,
              ''
            ),
            lat,
            lng,
            updatedAt: str(obj.updated_at || obj.last_seen || loc.updated_at, ''),
            statusId: num(obj.status_id, 0) || undefined,
            statusLabel: str(obj.status_label || obj.status, 'نشط'),
            shipmentsCount,
            trackingNumbers,
          };
        })
        .filter((c): c is LiveMapCourier => c !== null)
    : [];

  const shipments: Shipment[] = Array.isArray(rawShipments)
    ? rawShipments.map((item) => mapShipment((item || {}) as Record<string, unknown>, currencySymbol))
    : [];

  return { couriers, shipments, currencySymbol };
}

// 6. Finance, Invoices & Profile API
export async function fetchFinance(): Promise<FinanceResponse> {
  const res = await apiRequest<Record<string, unknown>>('/client/finance.php', {
    method: 'GET',
  });
  const data = (res.data as Record<string, unknown>) || res;
  const summary = (data.summary as Record<string, unknown>) || data;
  const currencySymbol = extractCurrencySymbol(summary, data, res);
  const rawTx =
    (data.transactions as unknown[]) ||
    (data.ledger as unknown[]) ||
    (data.statement as unknown[]) ||
    [];

  const transactions: FinanceTransaction[] = Array.isArray(rawTx)
    ? rawTx.map((item, idx) => {
        const obj = (item || {}) as Record<string, unknown>;
        const amount = num(obj.amount ?? obj.value);
        const typeStr = str(obj.type).toLowerCase();
        const type: FinanceTransaction['type'] =
          typeStr.includes('settlement') || typeStr.includes('payout')
            ? 'settlement'
            : amount < 0 || typeStr.includes('debit')
            ? 'debit'
            : 'credit';
        return {
          id: str(obj.id, `tx-${idx}`),
          title: str(obj.title || obj.description || obj.notes, 'حركة مالية'),
          subtitle: str(obj.status_label || obj.status || obj.reference, ''),
          date: str(obj.created_at || obj.date, ''),
          amount,
          type,
        };
      })
    : [];

  return {
    availableBalance: num(summary.available_balance ?? summary.balance ?? summary.wallet_balance),
    pendingBalance: num(summary.pending_balance ?? summary.cod_pending ?? summary.under_collection),
    totalCollected: num(summary.total_collected ?? summary.monthly_collected ?? summary.total_cod),
    currencySymbol,
    transactions,
  };
}

export async function fetchInvoices(): Promise<InvoiceSummary[]> {
  const res = await apiRequest<Record<string, unknown>>('/client/invoices.php', {
    method: 'GET',
  });
  const data = (res.data as Record<string, unknown>) || res;
  const currencySymbol = extractCurrencySymbol(
    Array.isArray(data) ? null : data,
    res
  );
  const rawList =
    (Array.isArray(data) ? data : null) ||
    (data.invoices as unknown[]) ||
    (data.items as unknown[]) ||
    [];

  return rawList.map((item, idx) => {
    const obj = (item || {}) as Record<string, unknown>;
    return {
      id: str(obj.id || obj.invoice_id, `inv-${idx}`),
      invoiceNumber: str(obj.invoice_number || obj.code || obj.id, `#INV-${idx + 1}`),
      date: str(obj.created_at || obj.date, ''),
      status: str(obj.status_label || obj.status, 'صادرة'),
      totalAmount: num(obj.total_amount ?? obj.net_amount ?? obj.amount),
      shipmentsCount: num(obj.shipments_count ?? obj.items_count, 0),
      currencySymbol: str(obj.currency_symbol || obj.currencySymbol, '') || currencySymbol,
    };
  });
}

export async function fetchInvoiceDetails(invoiceId: string): Promise<InvoiceDetail> {
  const res = await apiRequest<Record<string, unknown>>('/client/invoices.php', {
    method: 'GET',
    params: { id: invoiceId },
  });
  const data = (res.data as Record<string, unknown>) || res;
  const inv = (data.invoice as Record<string, unknown>) || data;
  const currencySymbol = extractCurrencySymbol(inv, data, res);
  const rawItems = (data.items as unknown[]) || (inv.items as unknown[]) || (data.shipments as unknown[]) || [];

  return {
    id: str(inv.id || invoiceId),
    invoiceNumber: str(inv.invoice_number || inv.code || invoiceId),
    date: str(inv.created_at || inv.date, ''),
    status: str(inv.status_label || inv.status, 'صادرة'),
    totalAmount: num(inv.total_amount ?? inv.net_amount ?? inv.amount),
    shipmentsCount: num(inv.shipments_count, rawItems.length),
    currencySymbol,
    notes: str(inv.notes, ''),
    items: rawItems.map((it) => {
      const obj = (it || {}) as Record<string, unknown>;
      return {
        trackingNumber: str(obj.tracking_number || obj.awb || obj.code),
        customerName: str(obj.customer_name || obj.recipient_name),
        codAmount: num(obj.cod_amount ?? obj.shipment_value ?? obj.amount),
        shippingFee: num(obj.shipping_fee ?? obj.delivery_fee),
        netAmount: num(obj.net_amount ?? obj.total),
      };
    }),
  };
}

export async function fetchProfile(): Promise<MerchantProfile> {
  const res = await apiRequest<Record<string, unknown>>('/client/profile.php', {
    method: 'GET',
  });
  const data = (res.data as Record<string, unknown>) || res;
  const profileObj = (data.profile as Record<string, unknown>) || (data.client as Record<string, unknown>) || data;
  const mapped = mapMerchantProfile(profileObj, data, res);
  const resolvedSlug = mapped.tenantSlug || getStoredTenantSlug();
  if (resolvedSlug) {
    const tenantContainer =
      (res.tenant as Record<string, unknown> | undefined) ||
      (data.tenant as Record<string, unknown> | undefined) ||
      (profileObj.tenant as Record<string, unknown> | undefined);
    const brandingContainer =
      (res.branding as Record<string, unknown> | undefined) ||
      (data.branding as Record<string, unknown> | undefined);
    const syncedBranding = extractTenantBrandingFromContainers(
      resolvedSlug,
      brandingContainer,
      tenantContainer
    );
    if (syncedBranding) {
      setStoredTenantBranding(syncedBranding);
      if (syncedBranding.name) mapped.companyName = syncedBranding.name;
      if (syncedBranding.logoUrl) mapped.companyLogoUrl = syncedBranding.logoUrl;
      mapped.branchMode = mapped.branchMode ?? syncedBranding.branchMode;
      mapped.isSingleBranch = mapped.isSingleBranch ?? syncedBranding.isSingleBranch;
      mapped.liveMapEnabled = mapped.liveMapEnabled ?? syncedBranding.liveMapEnabled;
      mapped.dispatchEnabled = mapped.dispatchEnabled ?? syncedBranding.dispatchEnabled;
    }
    patchStoredTenantModeFlags(resolvedSlug, {
      branchMode: mapped.branchMode,
      isSingleBranch: mapped.isSingleBranch,
      liveMapEnabled: mapped.liveMapEnabled,
      dispatchEnabled: mapped.dispatchEnabled,
    });
  }
  setStoredMerchant(mapped);
  return mapped;
}

// 9. Quick Order & Real-time Smart Dispatch API (single_map + dispatch_enabled)
function normalizeDispatchStatusKey(raw: unknown): DispatchBatchStatusKey {
  const s = str(raw).trim().toLowerCase();
  if (!s) return 'other';
  if (
    s === 'offering' ||
    s === 'searching' ||
    s === 'pending_offer' ||
    s === 'broadcasting' ||
    s.includes('offer')
  ) {
    return 'offering';
  }
  if (
    s === 'assigned' ||
    s === 'accepted' ||
    s === 'picked_up' ||
    s === 'in_transit' ||
    s === 'on_the_way' ||
    s.includes('assign') ||
    s.includes('accept')
  ) {
    return 'assigned';
  }
  if (
    s === 'needs_manual' ||
    s === 'manual' ||
    s === 'unassigned' ||
    s === 'pending_manual' ||
    s === 'escalated' ||
    s.includes('manual')
  ) {
    return 'needs_manual';
  }
  if (s === 'completed' || s === 'delivered' || s === 'done') {
    return 'completed';
  }
  if (s === 'cancelled' || s === 'canceled') {
    return 'cancelled';
  }
  return 'other';
}

function parseBatchesSummary(rawSummary: unknown, fallbackBatches?: DispatchBatchItem[]): BatchSummaryInfo | null {
  if (typeof rawSummary === 'string' && rawSummary.trim().length > 0) {
    return { message: rawSummary.trim() };
  }
  if (rawSummary && typeof rawSummary === 'object' && !Array.isArray(rawSummary)) {
    const obj = rawSummary as Record<string, unknown>;
    const ordersCount = num(
      obj.orders_count ?? obj.shipments_count ?? obj.total_orders ?? obj.orders ?? obj.count,
      NaN
    );
    const batchesCount = num(
      obj.batches_count ?? obj.routes_count ?? obj.total_batches ?? obj.routes ?? obj.batches,
      NaN
    );
    const maxDistanceKm = num(
      obj.max_distance_km ?? obj.max_km ?? obj.radius_km ?? obj.cluster_distance_km,
      NaN
    );
    const message = nonEmptyStr(obj.message, obj.summary, obj.label, obj.text);
    const result: BatchSummaryInfo = {
      ordersCount: Number.isNaN(ordersCount) ? undefined : ordersCount,
      batchesCount: Number.isNaN(batchesCount) ? undefined : batchesCount,
      maxDistanceKm: Number.isNaN(maxDistanceKm) ? undefined : maxDistanceKm,
      message,
    };
    if (
      result.ordersCount !== undefined ||
      result.batchesCount !== undefined ||
      result.maxDistanceKm !== undefined ||
      result.message
    ) {
      return result;
    }
  }
  if (Array.isArray(rawSummary) && rawSummary.length > 0) {
    const totalOrders = rawSummary.reduce((acc, item) => {
      const obj = (item || {}) as Record<string, unknown>;
      return acc + num(obj.orders_count ?? obj.shipments_count ?? obj.count, 0);
    }, 0);
    const distances = rawSummary
      .map((item) => {
        const obj = (item || {}) as Record<string, unknown>;
        return num(obj.max_distance_km ?? obj.max_km ?? obj.radius_km, NaN);
      })
      .filter((v) => !Number.isNaN(v) && v > 0);
    return {
      batchesCount: rawSummary.length,
      ordersCount: totalOrders > 0 ? totalOrders : undefined,
      maxDistanceKm: distances.length > 0 ? Math.max(...distances) : undefined,
    };
  }
  if (fallbackBatches && fallbackBatches.length > 0) {
    const totalOrders = fallbackBatches.reduce((acc, b) => acc + (b.ordersCount || 0), 0);
    const distances = fallbackBatches
      .map((b) => b.maxDistanceKm)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    return {
      batchesCount: fallbackBatches.length,
      ordersCount: totalOrders > 0 ? totalOrders : undefined,
      maxDistanceKm: distances.length > 0 ? Math.max(...distances) : undefined,
    };
  }
  return null;
}

function mapDispatchBatchItem(raw: unknown): DispatchBatchItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = str(obj.id || obj.batch_id || obj.dispatch_batch_id || obj.code);
  if (!id) return null;

  const courierObj =
    obj.courier && typeof obj.courier === 'object'
      ? (obj.courier as Record<string, unknown>)
      : obj.driver && typeof obj.driver === 'object'
      ? (obj.driver as Record<string, unknown>)
      : undefined;

  const rawStatus = str(obj.status || obj.dispatch_status || obj.state);
  const status = normalizeDispatchStatusKey(rawStatus);
  const waveVal = num(
    obj.wave ?? obj.current_wave ?? obj.offer_wave ?? obj.wave_number ?? obj.round,
    NaN
  );
  const ordersCountVal = num(
    obj.orders_count ?? obj.shipments_count ?? obj.total_orders ?? obj.count,
    0
  );
  const maxDistanceVal = num(
    obj.max_distance_km ?? obj.max_km ?? obj.cluster_distance_km ?? obj.distance_km,
    NaN
  );

  const rawTracking = obj.tracking_numbers ?? obj.awbs ?? obj.shipments;
  const trackingNumbers: string[] = Array.isArray(rawTracking)
    ? rawTracking
        .map((t) => {
          if (typeof t === 'string' || typeof t === 'number') return String(t);
          if (t && typeof t === 'object') {
            const tObj = t as Record<string, unknown>;
            return str(tObj.tracking_number || tObj.tracking_no || tObj.awb);
          }
          return '';
        })
        .filter(Boolean)
    : [];

  return {
    id,
    code: nonEmptyStr(obj.code, obj.batch_code, obj.batch_number, obj.route_code),
    status,
    statusRaw: rawStatus || undefined,
    statusLabel: nonEmptyStr(obj.status_label, obj.status_ar, obj.message, obj.label),
    wave: !Number.isNaN(waveVal) && waveVal > 0 ? Math.round(waveVal) : undefined,
    courierName: nonEmptyStr(
      obj.courier_name,
      obj.driver_name,
      obj.assigned_courier_name,
      courierObj?.name,
      courierObj?.full_name
    ),
    courierPhone: nonEmptyStr(
      obj.courier_phone,
      obj.driver_phone,
      obj.assigned_courier_phone,
      courierObj?.phone,
      courierObj?.mobile
    ),
    ordersCount: ordersCountVal > 0 ? ordersCountVal : trackingNumbers.length,
    maxDistanceKm: !Number.isNaN(maxDistanceVal) && maxDistanceVal > 0 ? maxDistanceVal : undefined,
    routeLabel: nonEmptyStr(obj.route_name, obj.route_label, obj.zone_name, obj.area_name, obj.title),
    trackingNumbers,
    updatedAt: nonEmptyStr(obj.updated_at, obj.last_updated_at, obj.assigned_at, obj.created_at),
  };
}

export async function lookupRecipientByPhone(
  phone: string,
  signal?: AbortSignal
): Promise<RecipientLookupResult | null> {
  const arabicMap: Record<string, string> = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
    '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  };
  const cleanPhone = phone
    .replace(/[٠-٩۰-۹]/g, (ch) => arabicMap[ch] ?? ch)
    .replace(/[^\d+]/g, '')
    .trim();
  if (cleanPhone.length < 8) return null;

  const tenantSlug = getStoredTenantSlug();
  const res = await apiRequest<Record<string, unknown>>('/client/recipient_lookup.php', {
    method: 'GET',
    params: {
      phone: cleanPhone,
      c: tenantSlug || undefined,
    },
    signal,
  });

  const data = (res.data as Record<string, unknown>) || res;

  const parseOneRecipient = (
    recipientObj: Record<string, unknown>,
    fallbackPhone?: string
  ): RecipientLookupResult | null => {
    const name = nonEmptyStr(
      recipientObj.receiver_name,
      recipientObj.customer_name,
      recipientObj.name,
      recipientObj.full_name
    );
    const address = nonEmptyStr(
      recipientObj.receiver_address,
      recipientObj.address,
      recipientObj.full_address,
      recipientObj.street_address
    );
    const streetAddress = nonEmptyStr(
      recipientObj.street_address,
      recipientObj.map_address,
      recipientObj.street
    );
    const addressDetail = nonEmptyStr(
      recipientObj.address_detail,
      recipientObj.address_details,
      recipientObj.building_details,
      recipientObj.apartment,
      recipientObj.landmark
    );
    const governorateId = nonEmptyStr(recipientObj.governorate_id, recipientObj.gov_id);
    const governorateName = nonEmptyStr(recipientObj.governorate_name, recipientObj.governorate);
    const areaId = nonEmptyStr(recipientObj.area_id, recipientObj.region_id);
    const areaName = nonEmptyStr(recipientObj.area_name, recipientObj.area);
    const hasData = Boolean(name || address || streetAddress || governorateId || areaId);
    if (!hasData) return null;

    const coords = parseValidCoords(
      recipientObj.lat ?? recipientObj.dest_lat ?? recipientObj.address_lat,
      recipientObj.lng ?? recipientObj.lon ?? recipientObj.dest_lng ?? recipientObj.address_lng
    );
    const ordersCountVal = num(recipientObj.orders_count ?? recipientObj.shipments_count, NaN);

    return {
      found: true,
      name,
      phone: nonEmptyStr(
        recipientObj.receiver_phone,
        recipientObj.phone,
        recipientObj.customer_phone,
        fallbackPhone
      ),
      governorateId: governorateId && governorateId !== '0' ? governorateId : undefined,
      governorateName,
      areaId: areaId && areaId !== '0' ? areaId : undefined,
      areaName,
      address,
      streetAddress,
      addressDetail,
      contentDescription: nonEmptyStr(
        recipientObj.content_description,
        recipientObj.contents,
        recipientObj.last_content
      ),
      notes: nonEmptyStr(recipientObj.notes, recipientObj.last_notes),
      mapsUrl: nonEmptyStr(recipientObj.maps_url, recipientObj.google_maps_url, recipientObj.location_url),
      lat: coords.lat,
      lng: coords.lng,
      ordersCount: Number.isNaN(ordersCountVal) ? undefined : ordersCountVal,
    };
  };

  const rawList =
    (Array.isArray(res.data) ? res.data : null) ||
    (Array.isArray(data.matches) ? data.matches : null) ||
    (Array.isArray(res.matches) ? res.matches : null) ||
    (Array.isArray(data.recipients) ? data.recipients : null) ||
    (Array.isArray(res.recipients) ? res.recipients : null) ||
    (Array.isArray(data.customers) ? data.customers : null) ||
    (Array.isArray(res.customers) ? res.customers : null) ||
    (Array.isArray(data.items) ? data.items : null);

  if (rawList) {
    const parsedMatches = rawList
      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
      .map((it) => parseOneRecipient(it))
      .filter((it): it is RecipientLookupResult => it !== null);
    if (parsedMatches.length === 0) {
      return { found: false, matches: [] };
    }
    return {
      ...parsedMatches[0],
      matches: parsedMatches,
    };
  }

  const recipientObj =
    (data.recipient as Record<string, unknown> | undefined) ||
    (data.customer as Record<string, unknown> | undefined) ||
    data;

  const explicitFound = boolVal(res.found ?? data.found ?? recipientObj.found);
  if (explicitFound === false) {
    return { found: false, matches: [] };
  }

  const single = parseOneRecipient(recipientObj, cleanPhone);
  if (!single) {
    return { found: false, matches: [] };
  }
  return {
    ...single,
    matches: [single],
  };
}

function resolveItemReceiverName(item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const rec = item as Record<string, unknown>;
  const raw =
    rec.receiver_name ??
    rec.recipient_name ??
    rec.customer_name ??
    rec.customerName ??
    rec.name ??
    '';
  return String(raw).trim();
}

export async function submitQuickOrderBatch(
  orders: QuickOrderDraft[]
): Promise<QuickBatchSubmitResult> {
  if (!orders.length) {
    throw new ApiError('أضف طلباً واحداً على الأقل قبل الإرسال', 422);
  }
  if (createShipmentInFlight) {
    throw new ApiError('جاري إرسال الطلبات بالفعل، يرجى الانتظار...', 429);
  }

  const tenantSlug = getStoredTenantSlug();
  const localFailedOrders: NonNullable<QuickBatchSubmitResult['failedOrders']> = [];
  const validEntries: Array<{
    originalIndex: number;
    order: QuickOrderDraft;
    formatted: Record<string, unknown>;
  }> = [];

  orders.forEach((order, originalIndex) => {
    const cleanName = resolveItemReceiverName(order);
    const cleanPhone = (order.customerPhone || '').trim();
    if (!cleanName) {
      localFailedOrders.push({
        index: originalIndex,
        phone: cleanPhone,
        customerName: '',
        error: 'يرجى إدخال اسم المستلم (receiver_name).',
      });
      return;
    }

    const cleanAddress = (order.address || '').trim();
    const cleanContent = (order.contentDescription || '').trim();
    const qty = Math.max(1, Math.floor(Number(order.quantity) || 1));
    const finalContent =
      qty > 1 && cleanContent && !cleanContent.includes(`${qty}`)
        ? `${cleanContent} (عدد ${qty})`
        : cleanContent || (qty > 1 ? `عدد ${qty}` : '');
    const cleanNotes = (order.notes || '').trim();
    const cleanMapsUrl = (order.mapsUrl || '').trim();
    const isPrepaid =
      order.paymentMethod === 'prepaid' ||
      order.paymentMethod === 'prepaid_customer_shipping' ||
      order.paymentMethod === 'prepaid_full';
    const isMerchantPaysShipping = order.paymentMethod === 'prepaid_full';
    const codValue = isPrepaid ? 0 : Math.max(0, Number(order.codAmount) || 0);
    const govNum = parseInt(String(order.governorateId || '').trim(), 10);
    const areaNum = parseInt(String(order.areaId || '').trim(), 10);

    const item: Record<string, unknown> = {
      receiver_name: cleanName,
      customer_name: cleanName,
      receiver_phone: cleanPhone,
      customer_phone: cleanPhone,
      phone: cleanPhone,
      governorate_id: !Number.isNaN(govNum) && govNum > 0 ? govNum : undefined,
      area_id: !Number.isNaN(areaNum) && areaNum > 0 ? areaNum : undefined,
      receiver_address: cleanAddress,
      address: cleanAddress,
      intake_type: 'pickup',
      weight: 1,
      pieces: qty,
      quantity: qty,
      shipment_value: codValue,
      cod_amount: codValue,
      payment_method: order.paymentMethod,
      is_prepaid: isPrepaid ? 1 : 0,
      shipping_payer: isMerchantPaysShipping ? 'merchant' : 'customer',
      merchant_pays_shipping: isMerchantPaysShipping ? 1 : 0,
      collect_shipping_from_customer: isMerchantPaysShipping ? 0 : 1,
      quick_order: 1,
      auto_geocode: 1,
    };

    if (order.neighborhoodId !== undefined) {
      const nbNum = parseInt(String(order.neighborhoodId || '').trim(), 10);
      item.neighborhood_id = !Number.isNaN(nbNum) && nbNum > 0 ? nbNum : null;
    }

    if (finalContent) {
      item.content_description = finalContent;
      item.contents = finalContent;
      item.items_description = finalContent;
    }
    if (cleanNotes) {
      item.notes = cleanNotes;
    }
    if (cleanMapsUrl) {
      item.maps_url = cleanMapsUrl;
      item.google_maps_url = cleanMapsUrl;
      item.location_url = cleanMapsUrl;
    }
    if (typeof order.lat === 'number' && !Number.isNaN(order.lat) && order.lat !== 0) {
      item.dest_lat = order.lat;
      item.lat = order.lat;
      item.address_lat = order.lat;
    }
    if (typeof order.lng === 'number' && !Number.isNaN(order.lng) && order.lng !== 0) {
      item.dest_lng = order.lng;
      item.lng = order.lng;
      item.address_lng = order.lng;
    }
    // Never populate sender_name / sender_phone with customer/receiver data
    delete item.sender_name;
    delete item.sender_phone;
    delete item.sender_address;
    validEntries.push({ originalIndex, order, formatted: item });
  });

  if (validEntries.length === 0) {
    throw new ApiError('يرجى إدخال اسم المستلم (receiver_name).', 422);
  }

  const formattedOrders = validEntries.map((e) => e.formatted);

  const body: Record<string, unknown> = {
    ...(formattedOrders.length === 1 ? formattedOrders[0] : {}),
    orders: formattedOrders,
    shipments: formattedOrders,
    batch_mode: formattedOrders.length > 1 ? 1 : 0,
    quick_order: 1,
    auto_dispatch: 1,
    auto_geocode: 1,
    intake_type: 'pickup',
    ...(tenantSlug ? { tenant_slug: tenantSlug, c: tenantSlug } : {}),
  };

  createShipmentInFlight = true;
  try {
    let res: Record<string, unknown>;
    try {
      res = await apiRequest<Record<string, unknown>>('/client/create_shipment.php', {
        method: 'POST',
        body,
      });
    } catch (batchErr) {
      // Live create_shipment.php may validate top-level single-order fields (e.g. receiver_name)
      // when given a multi-order batch array. Fall back to sending each order with top-level
      // receiver_name / receiver_phone / receiver_address so every order is created accurately.
      const errMsg = batchErr instanceof Error ? batchErr.message.toLowerCase() : '';
      const isSingleOrderSchemaRejection =
        formattedOrders.length > 1 &&
        batchErr instanceof ApiError &&
        ([400, 404, 405, 422].includes(batchErr.status) ||
          errMsg.includes('receiver_name') ||
          errMsg.includes('receiver_phone') ||
          errMsg.includes('receiver_address') ||
          errMsg.includes('اسم المستلم'));

      if (!isSingleOrderSchemaRejection) {
        throw batchErr;
      }

      const fallbackBatchIds = new Set<string>();
      const fallbackTracking: string[] = [];
      const fallbackBatches: DispatchBatchItem[] = [];
      const fallbackFailed: NonNullable<QuickBatchSubmitResult['failedOrders']> = [
        ...localFailedOrders,
      ];
      let fallbackCreatedCount = 0;

      for (let i = 0; i < validEntries.length; i += 1) {
        const entry = validEntries[i];
        const singleOrder = entry.formatted;
        const origOrder = entry.order;
        const singleName = resolveItemReceiverName(singleOrder);
        if (!singleName) {
          fallbackFailed.push({
            index: entry.originalIndex,
            phone: origOrder.customerPhone,
            customerName: '',
            error: 'يرجى إدخال اسم المستلم (receiver_name).',
          });
          continue;
        }
        const singleBody: Record<string, unknown> = {
          ...singleOrder,
          receiver_name: singleName,
          customer_name: singleName,
          batch_mode: 0,
          quick_order: 1,
          auto_dispatch: 1,
          auto_geocode: 1,
          intake_type: 'pickup',
          ...(tenantSlug ? { tenant_slug: tenantSlug, c: tenantSlug } : {}),
        };
        delete singleBody.sender_name;
        delete singleBody.sender_phone;
        delete singleBody.sender_address;

        try {
          const singleRes = await apiRequest<Record<string, unknown>>('/client/create_shipment.php', {
            method: 'POST',
            body: singleBody,
          });
          const sData = (singleRes.data as Record<string, unknown>) || singleRes;
          const sObj =
            sData.shipment && typeof sData.shipment === 'object'
              ? (sData.shipment as Record<string, unknown>)
              : sData;
          const awb = nonEmptyStr(
            sObj.tracking_number,
            sObj.tracking_no,
            sObj.awb,
            sData.tracking_number,
            singleRes.tracking_number
          );
          const singleId = nonEmptyStr(
            sObj.id,
            sObj.shipment_id,
            sData.id,
            sData.shipment_id,
            singleRes.id
          );
          const bId = nonEmptyStr(
            sData.batch_id,
            singleRes.batch_id,
            sData.dispatch_batch_id,
            singleRes.dispatch_batch_id
          );
          if (awb || singleId || bId) {
            fallbackCreatedCount += 1;
          }
          if (awb) fallbackTracking.push(awb);
          if (bId) {
            fallbackBatchIds.add(bId);
            fallbackBatches.push({
              id: bId,
              status: normalizeDispatchStatusKey(
                sData.dispatch_status ?? singleRes.dispatch_status ?? 'offering'
              ),
              ordersCount: 1,
              trackingNumbers: awb ? [awb] : [],
            });
          }
        } catch (singleErr) {
          fallbackFailed.push({
            index: entry.originalIndex,
            phone: origOrder.customerPhone,
            customerName: singleName,
            error:
              singleErr instanceof ApiError
                ? singleErr.message
                : 'تعذر تسجيل هذا الطلب',
          });
        }
      }

      if (
        fallbackCreatedCount === 0 &&
        fallbackTracking.length === 0 &&
        fallbackBatchIds.size === 0
      ) {
        const firstReason = fallbackFailed[0]?.error || 'تعذر تسجيل الطلبات';
        throw new ApiError(firstReason, 422);
      }

      const succeededCount = orders.length - fallbackFailed.length;
      return {
        message:
          fallbackFailed.length > 0
            ? `تم إرسال ${succeededCount} طلبات بنجاح وتعذر ${fallbackFailed.length}`
            : `تم إرسال جميع الطلبات بنجاح (${succeededCount})`,
        batchIds: Array.from(fallbackBatchIds),
        trackingNumbers: fallbackTracking,
        ordersCount: succeededCount,
        batchesSummary: {
          ordersCount: succeededCount,
          batchesCount: fallbackBatches.length || 1,
        },
        batches: fallbackBatches,
        failedOrders: fallbackFailed.length > 0 ? fallbackFailed : undefined,
      };
    }
    const data = (res.data as Record<string, unknown>) || res;

    const rawBatchesList =
      (Array.isArray(data.batches) ? data.batches : null) ||
      (Array.isArray(res.batches) ? res.batches : null) ||
      (Array.isArray(data.dispatch_batches) ? data.dispatch_batches : null) ||
      (Array.isArray(res.dispatch_batches) ? res.dispatch_batches : null) ||
      (Array.isArray(data.batches_summary) ? data.batches_summary : null) ||
      (Array.isArray(res.batches_summary) ? res.batches_summary : null) ||
      [];

    const batches: DispatchBatchItem[] = rawBatchesList
      .map(mapDispatchBatchItem)
      .filter((b): b is DispatchBatchItem => Boolean(b));

    const singleBatchId = nonEmptyStr(
      data.batch_id,
      res.batch_id,
      data.dispatch_batch_id,
      res.dispatch_batch_id
    );
    if (singleBatchId && batches.length === 0) {
      batches.push({
        id: singleBatchId,
        status: normalizeDispatchStatusKey(data.dispatch_status ?? res.dispatch_status ?? 'offering'),
        ordersCount: orders.length,
        trackingNumbers: [],
      });
    }

    const rawBatchIds = data.batch_ids ?? res.batch_ids;
    const batchIdsSet = new Set<string>(batches.map((b) => b.id));
    if (Array.isArray(rawBatchIds)) {
      rawBatchIds.forEach((id) => {
        const clean = str(id).trim();
        if (clean) batchIdsSet.add(clean);
      });
    }
    if (singleBatchId) batchIdsSet.add(singleBatchId);

    const trackingSet = new Set<string>();
    const rawCreated =
      (Array.isArray(data.created_shipments) ? data.created_shipments : null) ||
      (Array.isArray(data.shipments) ? data.shipments : null) ||
      (Array.isArray(res.shipments) ? res.shipments : null) ||
      (Array.isArray(data.orders) ? data.orders : null) ||
      [];

    rawCreated.forEach((s) => {
      if (s && typeof s === 'object') {
        const sObj = s as Record<string, unknown>;
        const awb = nonEmptyStr(sObj.tracking_number, sObj.tracking_no, sObj.awb);
        if (awb) trackingSet.add(awb);
      }
    });

    const singleShipmentObj =
      data.shipment && typeof data.shipment === 'object'
        ? (data.shipment as Record<string, unknown>)
        : undefined;
    const singleAwb = nonEmptyStr(
      singleShipmentObj?.tracking_number,
      singleShipmentObj?.tracking_no,
      data.tracking_number,
      data.tracking_no,
      res.tracking_number
    );
    if (singleAwb) trackingSet.add(singleAwb);

    batches.forEach((b) => b.trackingNumbers.forEach((t) => trackingSet.add(t)));

    const batchesSummary = parseBatchesSummary(
      data.batches_summary ?? res.batches_summary ?? data.summary ?? res.summary,
      batches
    );

    if (batchIdsSet.size === 0 && trackingSet.size === 0) {
      throw new ApiError(
        str(
          res.message || data.message || res.error || data.error,
          'لم يؤكد الخادم تسجيل الطلبات — يرجى المحاولة مرة أخرى'
        ),
        500
      );
    }

    const rawFailed =
      (Array.isArray(data.failed) ? data.failed : null) ||
      (Array.isArray(res.failed) ? res.failed : null) ||
      (Array.isArray(data.failed_orders) ? data.failed_orders : null) ||
      (Array.isArray(res.failed_orders) ? res.failed_orders : null) ||
      (Array.isArray(data.orders_errors) ? data.orders_errors : null) ||
      (Array.isArray(res.orders_errors) ? res.orders_errors : null) ||
      [];

    const serverFailedOrders = rawFailed
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const f = entry as Record<string, unknown>;
        const errText = nonEmptyStr(f.error, f.message, f.reason);
        if (!errText) return null;
        const idxVal = num(f.index ?? f.order_index, NaN);
        const mappedIndex =
          !Number.isNaN(idxVal) && validEntries[idxVal]
            ? validEntries[idxVal].originalIndex
            : Number.isNaN(idxVal)
            ? undefined
            : idxVal;
        return {
          index: mappedIndex,
          phone: nonEmptyStr(f.receiver_phone, f.customer_phone, f.phone),
          customerName: nonEmptyStr(f.receiver_name, f.customer_name, f.name),
          error: errText,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const failedOrders = [...localFailedOrders, ...serverFailedOrders];

    return {
      message: str(res.message || data.message, 'تم استلام الطلبات وبدء التوزيع الذكي بنجاح'),
      batchIds: Array.from(batchIdsSet),
      trackingNumbers: Array.from(trackingSet),
      ordersCount: batchesSummary?.ordersCount ?? (trackingSet.size || validEntries.length),
      batchesSummary,
      batches,
      failedOrders: failedOrders.length > 0 ? failedOrders : undefined,
    };
  } finally {
    createShipmentInFlight = false;
  }
}

export async function fetchBatchStatus(
  batchIds?: string[],
  signal?: AbortSignal
): Promise<BatchStatusResponse> {
  const tenantSlug = getStoredTenantSlug();
  const cleanIds = (batchIds || []).map((id) => id.trim()).filter(Boolean);

  const res = await apiRequest<Record<string, unknown>>('/client/batch_status.php', {
    method: 'GET',
    params: {
      batch_ids: cleanIds.length > 0 ? cleanIds.join(',') : undefined,
      batch_id: cleanIds.length === 1 ? cleanIds[0] : undefined,
      c: tenantSlug || undefined,
    },
    signal,
  });

  const data = (res.data as Record<string, unknown>) || res;
  const rawList =
    (Array.isArray(data.batches) ? data.batches : null) ||
    (Array.isArray(res.batches) ? res.batches : null) ||
    (Array.isArray(data.dispatch_batches) ? data.dispatch_batches : null) ||
    (Array.isArray(res.dispatch_batches) ? res.dispatch_batches : null) ||
    (Array.isArray(data.items) ? data.items : null) ||
    (Array.isArray(data) ? data : null);

  let batches: DispatchBatchItem[] = [];
  if (rawList) {
    batches = rawList
      .map(mapDispatchBatchItem)
      .filter((b): b is DispatchBatchItem => Boolean(b));
  } else if (data.batch && typeof data.batch === 'object') {
    const one = mapDispatchBatchItem(data.batch);
    if (one) batches = [one];
  } else {
    const one = mapDispatchBatchItem(data);
    if (one) batches = [one];
  }

  const batchesSummary = parseBatchesSummary(
    data.batches_summary ?? res.batches_summary ?? data.summary ?? res.summary,
    batches
  );

  const hasOffering = batches.some((b) => b.status === 'offering');

  return {
    batches,
    batchesSummary,
    hasOffering,
    message: nonEmptyStr(res.message, data.message),
  };
}

/* ==================== Smart Bulk Shipment Import API ==================== */

const DEFAULT_IMPORT_FIELD_OPTIONS: ImportFieldOption[] = [
  { key: 'receiver_name', label: 'اسم المستلم', required: true },
  { key: 'receiver_phone', label: 'رقم الهاتف', required: true },
  { key: 'cod_amount', label: 'قيمة التحصيل (COD)' },
  { key: 'governorate', label: 'المحافظة' },
  { key: 'area', label: 'المنطقة / المدينة' },
  { key: 'neighborhood', label: 'الحي' },
  { key: 'address', label: 'العنوان التفصيلي' },
  { key: 'content_description', label: 'محتوى الشحنة' },
  { key: 'quantity', label: 'العدد / الكمية' },
  { key: 'notes', label: 'ملاحظات' },
  { key: 'payment_method', label: 'طريقة الدفع' },
];

function unwrapApiData(res: Record<string, unknown>): Record<string, unknown> {
  if (res.data && typeof res.data === 'object' && !Array.isArray(res.data)) {
    return res.data as Record<string, unknown>;
  }
  return res;
}

function normalizeStringArrayList(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          return str(obj.message ?? obj.msg ?? obj.text ?? obj.label ?? obj.error ?? '');
        }
        return '';
      })
      .filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) return [raw.trim()];
  if (typeof raw === 'object') {
    return Object.values(raw as Record<string, unknown>)
      .flatMap((v) => normalizeStringArrayList(v));
  }
  return [];
}

function normalizeImportGeoList(
  raw: unknown,
  parentKey?: 'governorate' | 'area'
): ImportGeoOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item): ImportGeoOption | null => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const id = str(obj.id ?? obj.value ?? obj.code ?? '').trim();
      const name = str(obj.name ?? obj.label ?? obj.title ?? obj.name_ar ?? '').trim();
      if (!id && !name) return null;
      const option: ImportGeoOption = {
        id: id || name,
        name: name || id,
      };
      if (parentKey === 'governorate') {
        const gid = nonEmptyStr(obj.governorate_id, obj.governorateId, obj.gov_id, obj.parent_id);
        if (gid) option.governorateId = gid;
      }
      if (parentKey === 'area') {
        const aid = nonEmptyStr(obj.area_id, obj.areaId, obj.city_id, obj.parent_id);
        if (aid) option.areaId = aid;
        const gid = nonEmptyStr(obj.governorate_id, obj.governorateId, obj.gov_id);
        if (gid) option.governorateId = gid;
      }
      const fee = firstDefinedNum(obj.shipping_fee, obj.shippingFee, obj.price, obj.fee);
      if (fee !== undefined) option.shippingFee = fee;
      return option;
    })
    .filter((x): x is ImportGeoOption => x !== null);
}

function normalizeImportReferences(rawRefs: unknown): ImportReferences {
  const empty: ImportReferences = {
    governorates: [],
    areas: [],
    neighborhoods: [],
    neighborhoodsByArea: {},
  };
  if (!rawRefs || typeof rawRefs !== 'object' || Array.isArray(rawRefs)) return empty;
  const refs = rawRefs as Record<string, unknown>;

  const governorates = normalizeImportGeoList(
    refs.governorates ?? refs.govs ?? refs.governorate_list
  );
  const areas = normalizeImportGeoList(
    refs.areas ?? refs.cities ?? refs.area_list ?? refs.districts,
    'governorate'
  );
  const neighborhoods = normalizeImportGeoList(
    refs.neighborhoods ?? refs.neighborhood_list ?? refs.sub_areas ?? refs.zones,
    'area'
  );

  const neighborhoodsByArea: Record<string, ImportGeoOption[]> = {};
  const rawByArea =
    refs.neighborhoods_by_area ?? refs.neighborhoodsByArea ?? refs.area_neighborhoods;
  if (rawByArea && typeof rawByArea === 'object' && !Array.isArray(rawByArea)) {
    Object.entries(rawByArea as Record<string, unknown>).forEach(([areaId, list]) => {
      neighborhoodsByArea[String(areaId)] = normalizeImportGeoList(list, 'area').map((n) => ({
        ...n,
        areaId: n.areaId || String(areaId),
      }));
    });
  }

  // Also backfill neighborhoodsByArea from flat neighborhoods list if not already populated
  if (Object.keys(neighborhoodsByArea).length === 0 && neighborhoods.length > 0) {
    neighborhoods.forEach((nb) => {
      if (!nb.areaId) return;
      if (!neighborhoodsByArea[nb.areaId]) neighborhoodsByArea[nb.areaId] = [];
      neighborhoodsByArea[nb.areaId].push(nb);
    });
  }

  return {
    governorates,
    areas,
    neighborhoods,
    neighborhoodsByArea,
  };
}

function normalizeImportRowStatus(
  rawStatus: unknown,
  errors: string[],
  warnings: string[]
): ImportRowStatus {
  const s = str(rawStatus).trim().toLowerCase();
  if (['error', 'invalid', 'failed', 'خطأ', 'مرفوض'].includes(s)) return 'error';
  if (['warning', 'warn', 'needs_review', 'review', 'fuzzy', 'تحذير'].includes(s)) return 'warning';
  if (['skipped', 'deleted', 'removed', 'ignored', 'محذوف'].includes(s)) return 'skipped';
  if (['valid', 'ok', 'ready', 'success', 'جاهز'].includes(s)) return 'valid';
  if (errors.length > 0) return 'error';
  if (warnings.length > 0) return 'warning';
  return 'valid';
}

function mapImportBatchRow(raw: unknown, fallbackIndex: number): ImportBatchRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const dataObj =
    obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
      ? (obj.data as Record<string, unknown>)
      : obj.normalized && typeof obj.normalized === 'object' && !Array.isArray(obj.normalized)
      ? (obj.normalized as Record<string, unknown>)
      : null;
  const src = (key: string, ...alts: string[]): unknown => {
    for (const k of [key, ...alts]) {
      if (obj[k] !== undefined && obj[k] !== null && String(obj[k]) !== '') return obj[k];
      if (dataObj && dataObj[k] !== undefined && dataObj[k] !== null && String(dataObj[k]) !== '') {
        return dataObj[k];
      }
    }
    return undefined;
  };

  const errors = normalizeStringArrayList(obj.errors ?? obj.error ?? obj.validation_errors);
  const warnings = normalizeStringArrayList(obj.warnings ?? obj.warning ?? obj.notes_warnings);

  const deleted = boolVal(obj.deleted ?? obj.is_deleted ?? obj.removed ?? obj.skip) === true;
  const status = deleted
    ? 'skipped'
    : normalizeImportRowStatus(obj.status ?? obj.row_status ?? obj.validation_status, errors, warnings);

  const geoConfidence = nonEmptyStr(
    obj.geo_confidence,
    obj.geoConfidence,
    dataObj?.geo_confidence,
    dataObj?.geoConfidence
  )?.toLowerCase();
  const geoMatchSource = nonEmptyStr(
    obj.geo_match_source,
    obj.geoMatchSource,
    dataObj?.geo_match_source,
    dataObj?.geoMatchSource
  )?.toLowerCase();
  const originalGeoText = nonEmptyStr(
    obj.original_geo_text,
    obj.originalGeoText,
    obj.raw_geo_text,
    obj.geo_original,
    obj.area_original,
    obj.original_area,
    dataObj?.original_geo_text
  );
  const originalGovernorateText = nonEmptyStr(
    obj.original_governorate,
    obj.original_governorate_name,
    obj.raw_governorate,
    obj.governorate_original
  );
  const originalAreaText = nonEmptyStr(
    obj.original_area,
    obj.original_area_name,
    obj.raw_area,
    obj.area_original
  );
  const originalNeighborhoodText = nonEmptyStr(
    obj.original_neighborhood,
    obj.original_neighborhood_name,
    obj.raw_neighborhood,
    obj.neighborhood_original
  );

  const isGeoAutoCorrected =
    boolVal(obj.geo_auto_corrected ?? obj.geoAutoCorrected ?? obj.auto_corrected) === true ||
    geoConfidence === 'fuzzy' ||
    geoMatchSource === 'address';

  const rowIndex = Math.round(
    num(obj.row_index ?? obj.rowIndex ?? obj.index ?? obj.row_number ?? obj.line, fallbackIndex)
  );

  return {
    rowIndex,
    status,
    receiverName: str(src('receiver_name', 'customer_name', 'receiverName', 'name')).trim(),
    receiverPhone: str(src('receiver_phone', 'customer_phone', 'receiverPhone', 'phone')).trim(),
    codAmount: Math.max(0, num(src('cod_amount', 'codAmount', 'cod', 'amount', 'price'), 0)),
    shippingFee: Math.max(
      0,
      num(src('shipping_fee', 'shippingFee', 'shipping_price', 'delivery_fee', 'fee'), 0)
    ),
    address: str(src('address', 'full_address', 'street_address', 'receiver_address')).trim(),
    notes: str(src('notes', 'note', 'merchant_notes')).trim(),
    contentDescription: str(
      src('content_description', 'contentDescription', 'product', 'items', 'description')
    ).trim(),
    quantity: Math.max(1, Math.round(num(src('quantity', 'pieces', 'qty'), 1))),
    paymentMethod: str(src('payment_method', 'paymentMethod', 'payment_mode'), 'cod').trim() || 'cod',
    governorateId: str(src('governorate_id', 'governorateId', 'gov_id')).trim(),
    governorateName: str(src('governorate_name', 'governorateName', 'governorate')).trim(),
    areaId: str(src('area_id', 'areaId', 'city_id')).trim(),
    areaName: str(src('area_name', 'areaName', 'area', 'city')).trim(),
    neighborhoodId: str(src('neighborhood_id', 'neighborhoodId', 'sub_area_id')).trim(),
    neighborhoodName: str(src('neighborhood_name', 'neighborhoodName', 'neighborhood')).trim(),
    originalGeoText,
    originalGovernorateText,
    originalAreaText,
    originalNeighborhoodText,
    geoConfidence,
    geoMatchSource,
    isGeoAutoCorrected,
    warnings,
    errors,
    deleted,
    raw: obj,
  };
}

function normalizeImportPreviewResponse(
  res: Record<string, unknown>,
  fallbackSingleMap: boolean
): ImportPreviewResponse {
  const data = unwrapApiData(res);
  const rawSheets = Array.isArray(data.sheets ?? res.sheets)
    ? ((data.sheets ?? res.sheets) as unknown[])
    : [];
  const sheets: ImportSheetInfo[] = rawSheets.map((item, idx) => {
    if (typeof item === 'string') return { index: idx, name: item };
    const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    return {
      index: Math.round(num(s.index ?? s.sheet_index, idx)),
      name: str(s.name ?? s.title ?? `ورقة ${idx + 1}`).trim() || `ورقة ${idx + 1}`,
      rowCount: firstDefinedNum(s.row_count, s.rows_count, s.total_rows, s.rowCount),
    };
  });

  const rawHeaders = Array.isArray(data.headers ?? res.headers)
    ? ((data.headers ?? res.headers) as unknown[])
    : [];
  const headers = rawHeaders.map((h, i) => str(h, `عمود ${i + 1}`).trim() || `عمود ${i + 1}`);

  const rawSamples = Array.isArray(data.sample_rows ?? res.sample_rows ?? data.samples)
    ? ((data.sample_rows ?? res.sample_rows ?? data.samples) as unknown[])
    : [];
  const sampleRows = rawSamples.map((r) => {
    if (Array.isArray(r)) return r.map((cell) => str(cell));
    if (r && typeof r === 'object') {
      const mapped: Record<string, string> = {};
      Object.entries(r as Record<string, unknown>).forEach(([k, v]) => {
        mapped[k] = str(v);
      });
      return mapped;
    }
    return [str(r)];
  });

  const rawSuggested =
    (data.suggested_map ?? res.suggested_map ?? data.suggestedMap) as
      | Record<string, unknown>
      | undefined;
  const suggestedMap: Record<string, string> = {};
  if (rawSuggested && typeof rawSuggested === 'object' && !Array.isArray(rawSuggested)) {
    Object.entries(rawSuggested).forEach(([k, v]) => {
      if (v !== null && v !== undefined && String(v).trim() !== '') {
        suggestedMap[k] = String(v);
      }
    });
  }

  const rawFields = data.field_options ?? res.field_options ?? data.fieldOptions;
  let fieldOptions: ImportFieldOption[] = [];
  if (Array.isArray(rawFields)) {
    fieldOptions = rawFields
      .map((f): ImportFieldOption | null => {
        if (!f || typeof f !== 'object') return null;
        const obj = f as Record<string, unknown>;
        const key = str(obj.key ?? obj.field ?? obj.name ?? obj.value).trim();
        const label = str(obj.label ?? obj.title ?? obj.name_ar ?? key).trim();
        if (!key) return null;
        return {
          key,
          label: label || key,
          required: boolVal(obj.required) === true,
        };
      })
      .filter((x): x is ImportFieldOption => x !== null);
  } else if (rawFields && typeof rawFields === 'object') {
    fieldOptions = Object.entries(rawFields as Record<string, unknown>).map(([key, val]) => {
      if (val && typeof val === 'object') {
        const obj = val as Record<string, unknown>;
        return {
          key,
          label: str(obj.label ?? obj.title ?? key),
          required: boolVal(obj.required) === true,
        };
      }
      return { key, label: str(val, key) };
    });
  }

  const isSingleMapVal = boolVal(
    data.is_single_map ?? res.is_single_map ?? data.isSingleMap
  );
  const isSingleMap = isSingleMapVal ?? fallbackSingleMap;

  const filteredFields = (fieldOptions.length > 0 ? fieldOptions : DEFAULT_IMPORT_FIELD_OPTIONS)
    .filter((f) => isSingleMap || f.key !== 'neighborhood');

  return {
    stageToken: str(data.stage_token ?? res.stage_token ?? data.stageToken).trim(),
    format: str(data.format ?? res.format ?? 'text').trim(),
    sheets,
    activeSheetIndex: Math.round(
      num(data.sheet_index ?? res.sheet_index ?? data.active_sheet_index, 0)
    ),
    headers,
    sampleRows,
    suggestedMap,
    fieldOptions: filteredFields,
    totalRows: Math.round(
      num(data.total_rows ?? res.total_rows ?? data.totalRows, sampleRows.length)
    ),
    isSingleMap,
    message: nonEmptyStr(res.message, data.message),
  };
}

function normalizeImportBatchResponse(
  res: Record<string, unknown>,
  fallbackSingleMap: boolean
): ImportBuildBatchResponse {
  const data = unwrapApiData(res);
  const batchObj =
    data.batch && typeof data.batch === 'object' && !Array.isArray(data.batch)
      ? (data.batch as Record<string, unknown>)
      : data;

  const rawRows = Array.isArray(batchObj.rows ?? data.rows ?? res.rows)
    ? ((batchObj.rows ?? data.rows ?? res.rows) as unknown[])
    : [];
  const rows = rawRows
    .map((r, idx) => mapImportBatchRow(r, idx + 1))
    .filter((r): r is ImportBatchRow => r !== null);

  const activeRows = rows.filter((r) => !r.deleted && r.status !== 'skipped');
  const computedValid = activeRows.filter((r) => r.status === 'valid').length;
  const computedWarning = activeRows.filter((r) => r.status === 'warning').length;
  const computedError = activeRows.filter((r) => r.status === 'error').length;
  const computedAutoCorrected = activeRows.filter((r) => r.isGeoAutoCorrected).length;

  const isSingleMapVal = boolVal(
    batchObj.is_single_map ?? data.is_single_map ?? res.is_single_map ?? data.isSingleMap
  );
  const isSingleMap = isSingleMapVal ?? fallbackSingleMap;

  const currencySymbol = extractCurrencySymbol(batchObj, data, res);
  const references = normalizeImportReferences(
    data.references ?? res.references ?? batchObj.references
  );

  return {
    batchId: nonEmptyStr(batchObj.batch_id, data.batch_id, res.batch_id, batchObj.id),
    batchToken: str(
      batchObj.batch_token ?? data.batch_token ?? res.batch_token ?? batchObj.token
    ).trim(),
    status: nonEmptyStr(batchObj.status, data.status),
    totalRows: Math.round(
      firstDefinedNum(batchObj.total_rows, data.total_rows, res.total_rows) ?? activeRows.length
    ),
    validRows: Math.round(
      firstDefinedNum(batchObj.valid_rows, data.valid_rows, res.valid_rows) ?? computedValid
    ),
    warningRows: Math.round(
      firstDefinedNum(batchObj.warning_rows, data.warning_rows, res.warning_rows) ??
        computedWarning
    ),
    errorRows: Math.round(
      firstDefinedNum(batchObj.error_rows, data.error_rows, res.error_rows) ?? computedError
    ),
    geoAutoCorrectedCount: Math.round(
      firstDefinedNum(
        batchObj.geo_auto_corrected_count,
        data.geo_auto_corrected_count,
        res.geo_auto_corrected_count,
        data.auto_corrected_count
      ) ?? computedAutoCorrected
    ),
    rows,
    references,
    isSingleMap,
    currencySymbol,
    message: nonEmptyStr(res.message, data.message),
  };
}

export async function previewBulkImportFile(params: {
  file?: File;
  sheetIndex?: number;
  reuseStageToken?: string;
  fallbackSingleMap?: boolean;
}): Promise<ImportPreviewResponse> {
  const formData = new FormData();
  if (params.file) {
    formData.append('file', params.file);
  }
  if (params.sheetIndex !== undefined) {
    formData.append('sheet_index', String(params.sheetIndex));
  }
  if (params.reuseStageToken) {
    formData.append('reuse_stage_token', params.reuseStageToken);
  }
  const res = await apiRequest<Record<string, unknown>>('/client/import_preview.php', {
    method: 'POST',
    formData,
  });
  return normalizeImportPreviewResponse(res, Boolean(params.fallbackSingleMap));
}

export async function previewBulkImportText(params: {
  pastedText: string;
  fallbackSingleMap?: boolean;
}): Promise<ImportPreviewResponse> {
  const res = await apiRequest<Record<string, unknown>>('/client/import_preview.php', {
    method: 'POST',
    body: {
      pasted_text: params.pastedText,
    },
  });
  return normalizeImportPreviewResponse(res, Boolean(params.fallbackSingleMap));
}

export async function buildBulkImportBatch(params: {
  stageToken: string;
  colMap: Record<string, string>;
  options?: Record<string, unknown>;
  fallbackSingleMap?: boolean;
}): Promise<ImportBuildBatchResponse> {
  const res = await apiRequest<Record<string, unknown>>('/client/import_build_batch.php', {
    method: 'POST',
    body: {
      stage_token: params.stageToken,
      col_map: params.colMap,
      options: params.options || {},
    },
  });
  return normalizeImportBatchResponse(res, Boolean(params.fallbackSingleMap));
}

export async function fetchBulkImportBatches(
  signal?: AbortSignal
): Promise<ImportBatchSummary[]> {
  const res = await apiRequest<Record<string, unknown>>('/client/import_batch.php', {
    method: 'GET',
    signal,
  });
  const data = unwrapApiData(res);
  const rawList = Array.isArray(data.batches ?? res.batches ?? data.items)
    ? ((data.batches ?? res.batches ?? data.items) as unknown[])
    : Array.isArray(res.data)
    ? (res.data as unknown[])
    : [];

  return rawList
    .map((item): ImportBatchSummary | null => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const batchToken = str(obj.batch_token ?? obj.token ?? obj.id).trim();
      if (!batchToken) return null;
      const status = str(obj.status ?? 'draft').trim();
      return {
        batchId: nonEmptyStr(obj.batch_id, obj.id),
        batchToken,
        status,
        statusLabel: nonEmptyStr(obj.status_label, obj.statusLabel),
        sourceName: nonEmptyStr(obj.source_name, obj.file_name, obj.filename, obj.label),
        format: nonEmptyStr(obj.format),
        totalRows: Math.round(num(obj.total_rows ?? obj.totalRows, 0)),
        validRows: Math.round(num(obj.valid_rows ?? obj.validRows, 0)),
        warningRows: Math.round(num(obj.warning_rows ?? obj.warningRows, 0)),
        errorRows: Math.round(num(obj.error_rows ?? obj.errorRows, 0)),
        importedCount: firstDefinedNum(obj.imported_count, obj.importedCount),
        createdAt: nonEmptyStr(obj.created_at, obj.createdAt),
        updatedAt: nonEmptyStr(obj.updated_at, obj.updatedAt),
      };
    })
    .filter((x): x is ImportBatchSummary => x !== null);
}

export async function fetchBulkImportBatchDetail(params: {
  batchToken: string;
  fallbackSingleMap?: boolean;
  signal?: AbortSignal;
}): Promise<ImportBuildBatchResponse> {
  const res = await apiRequest<Record<string, unknown>>('/client/import_batch.php', {
    method: 'GET',
    params: { batch_token: params.batchToken },
    signal: params.signal,
  });
  return normalizeImportBatchResponse(res, Boolean(params.fallbackSingleMap));
}

export async function updateBulkImportRows(params: {
  batchToken: string;
  batchId?: string;
  rows: Array<{
    row_index: number;
    receiver_name?: string;
    receiver_phone?: string;
    cod_amount?: number;
    address?: string;
    notes?: string;
    content_description?: string;
    quantity?: number;
    payment_method?: string;
    governorate_id?: string | number | null;
    governorate_name?: string;
    area_id?: string | number | null;
    area_name?: string;
    neighborhood_id?: string | number | null;
    neighborhood_name?: string;
    deleted?: boolean;
    skip?: boolean;
  }>;
  fallbackSingleMap?: boolean;
}): Promise<ImportBuildBatchResponse> {
  const res = await apiRequest<Record<string, unknown>>('/client/import_batch.php', {
    method: 'POST',
    body: {
      action: 'update_rows',
      batch_token: params.batchToken,
      batch_id: params.batchId,
      rows: params.rows,
      payload_json: JSON.stringify(params.rows),
    },
  });
  return normalizeImportBatchResponse(res, Boolean(params.fallbackSingleMap));
}

export async function confirmBulkImportBatch(params: {
  batchToken: string;
  batchId?: string;
  includeWarnings?: boolean;
}): Promise<ImportConfirmResult> {
  const res = await apiRequest<Record<string, unknown>>('/client/import_batch.php', {
    method: 'POST',
    body: {
      action: 'confirm',
      batch_token: params.batchToken,
      batch_id: params.batchId,
      include_warnings: params.includeWarnings === true,
    },
  });
  const data = unwrapApiData(res);
  const rawTrackings = data.tracking_numbers ?? res.tracking_numbers ?? data.awbs;
  const trackingNumbers = Array.isArray(rawTrackings)
    ? rawTrackings.map((t) => str(t).trim()).filter(Boolean)
    : [];

  return {
    batchId: nonEmptyStr(data.batch_id, res.batch_id, params.batchId),
    batchToken: nonEmptyStr(data.batch_token, res.batch_token, params.batchToken),
    importedCount: Math.round(
      num(
        data.imported_count ??
          res.imported_count ??
          data.created_count ??
          data.success_count ??
          trackingNumbers.length,
        0
      )
    ),
    skippedCount: Math.round(num(data.skipped_count ?? res.skipped_count, 0)),
    failedCount: Math.round(num(data.failed_count ?? res.failed_count, 0)),
    trackingNumbers,
    message:
      nonEmptyStr(res.message, data.message) || 'تم رفع الشحنات وتأكيد الدفعة بنجاح',
  };
}

export async function cancelBulkImportBatch(params: {
  batchToken: string;
  batchId?: string;
}): Promise<{ message: string }> {
  const res = await apiRequest<Record<string, unknown>>('/client/import_batch.php', {
    method: 'POST',
    body: {
      action: 'cancel',
      batch_token: params.batchToken,
      batch_id: params.batchId,
    },
  });
  const data = unwrapApiData(res);
  return {
    message: nonEmptyStr(res.message, data.message) || 'تم إلغاء الدفعة بنجاح',
  };
}
