import { API_ORIGIN, getStoredTenantSlug } from '../services/api';
import { PaymentMethod, Shipment, TenantBranding } from '../types/logistics';

/**
 * Formats numbers cleanly without trailing `.00`, keeping decimals only when real.
 * Example: 500 -> "500", 500.5 -> "500.5", 1250.25 -> "1,250.25"
 */
export function formatCleanNumber(value: number | string | undefined | null): string {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? '0').replace(/,/g, ''));
  if (Number.isNaN(n) || !Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  const isInt = Math.abs(rounded - Math.round(rounded)) < 0.0001;
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: isInt ? 0 : 2,
  });
}

/**
 * Formats numeric value cleanly without thousands separators or trailing `.00`.
 */
export function formatCleanRaw(value: number | string | undefined | null): string {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? '0').replace(/,/g, ''));
  if (Number.isNaN(n) || !Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/**
 * Normalizes Arabic-Indic digits to English digits and cleans whitespace/symbols.
 */
export function normalizePhoneDigits(raw: string): string {
  const map: Record<string, string> = {
    '٠': '0',
    '١': '1',
    '٢': '2',
    '٣': '3',
    '٤': '4',
    '٥': '5',
    '٦': '6',
    '٧': '7',
    '٨': '8',
    '٩': '9',
    '۰': '0',
    '۱': '1',
    '۲': '2',
    '۳': '3',
    '۴': '4',
    '۵': '5',
    '۶': '6',
    '۷': '7',
    '۸': '8',
    '۹': '9',
  };
  return (raw || '')
    .replace(/[٠-٩۰-۹]/g, (ch) => map[ch] ?? ch)
    .replace(/[\s\-().]/g, '')
    .trim();
}

/**
 * Normalizes Egyptian local mobile numbers (01xxxxxxxxx -> 201xxxxxxxxx) for wa.me links.
 */
export function normalizeWhatsAppPhone(phone: string): string {
  let digits = normalizePhoneDigits(phone).replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('01') && digits.length === 11) {
    digits = `2${digits}`;
  } else if (/^1[0125]\d{8}$/.test(digits)) {
    digits = `20${digits}`;
  }
  return digits;
}

/**
 * Joins street address and building/floor/apt detail cleanly without duplicating.
 */
export function mergeFullAddress(streetAddress: string, addressDetail: string): string {
  const street = (streetAddress || '').trim();
  const detail = (addressDetail || '').trim();
  if (!street && !detail) return '';
  if (!detail) return street;
  if (!street) return detail;
  if (street.includes(detail)) return street;
  return `${street} — ${detail}`;
}

/**
 * Resolves the tracking origin from VITE_API_BASE_URL (via API_ORIGIN),
 * falling back to window.location.origin when unset or relative.
 */
function resolveTrackOrigin(): string {
  const rawEnv = (import.meta.env.VITE_API_BASE_URL || '').trim();
  if (rawEnv && /^https?:\/\//i.test(rawEnv)) {
    try {
      return new URL(rawEnv).origin;
    } catch {
      // fall through
    }
  }
  if (API_ORIGIN) {
    return API_ORIGIN.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    return window.location.origin.replace(/\/+$/, '');
  }
  return '';
}

/**
 * Builds direct tracking URL (`${origin}/track.php?c=...&t=...`) and dynamic app URL (`?c=CODE`).
 * Never hardcodes an external domain.
 */
export function buildTenantLinks(
  tenantSlug?: string,
  trackingNumber?: string
): { appUrl: string; trackUrl: string } {
  const cleanSlug = (tenantSlug || getStoredTenantSlug() || '').trim();
  const cleanTrack = (trackingNumber || '').trim();
  const trackOrigin = resolveTrackOrigin();

  let trackUrl = '';
  if (cleanSlug && cleanTrack) {
    trackUrl = `${trackOrigin}/track.php?c=${encodeURIComponent(cleanSlug)}&t=${encodeURIComponent(cleanTrack)}`;
  } else if (cleanTrack) {
    trackUrl = `${trackOrigin}/track.php?t=${encodeURIComponent(cleanTrack)}`;
  } else if (cleanSlug) {
    trackUrl = `${trackOrigin}/track.php?c=${encodeURIComponent(cleanSlug)}`;
  } else {
    trackUrl = `${trackOrigin}/track.php`;
  }

  if (typeof window === 'undefined') {
    const query = cleanSlug ? `?c=${encodeURIComponent(cleanSlug)}` : '';
    return {
      appUrl: `/${query}`,
      trackUrl,
    };
  }

  const origin = window.location.origin;
  const rawBase = (import.meta.env.BASE_URL || './').trim();
  let appBasePath = '/';

  if (rawBase && rawBase !== './' && rawBase !== '.') {
    appBasePath = rawBase.startsWith('/') ? rawBase : `/${rawBase}`;
  } else {
    const pathname = window.location.pathname || '/';
    appBasePath = pathname.endsWith('/')
      ? pathname
      : pathname.replace(/\/[^/]*$/, '/') || '/';
  }

  if (!appBasePath.endsWith('/')) {
    appBasePath = `${appBasePath}/`;
  }

  const appUrlObj = new URL(appBasePath, origin);
  if (cleanSlug) {
    appUrlObj.searchParams.set('c', cleanSlug);
  }
  const appUrl = appUrlObj.toString();

  return { appUrl, trackUrl };
}

export function isPrepaidPayment(method?: PaymentMethod | string): boolean {
  return (
    method === 'prepaid' ||
    method === 'prepaid_customer_shipping' ||
    method === 'prepaid_full'
  );
}

export function getPaymentShortLabel(method?: PaymentMethod): string {
  switch (method) {
    case 'prepaid_customer_shipping':
      return 'مدفوع أونلاين — العميل يدفع الشحن فقط';
    case 'prepaid_full':
      return 'مدفوع أونلاين بالكامل — زيرو عند الباب';
    case 'prepaid':
      return 'مدفوع مسبقاً';
    default:
      return 'كاش عند الاستلام';
  }
}

export function getCustomerDoorAmount(params: {
  paymentMethod?: PaymentMethod;
  codAmount?: number;
  shippingFee?: number;
  totalCodFromServer?: number;
}): number {
  const shipping = Math.max(0, Number(params.shippingFee) || 0);
  const cod = Math.max(0, Number(params.codAmount) || 0);
  if (params.paymentMethod === 'prepaid_full' || params.paymentMethod === 'prepaid') {
    return 0;
  }
  if (params.paymentMethod === 'prepaid_customer_shipping') {
    return shipping;
  }
  if (typeof params.totalCodFromServer === 'number' && !Number.isNaN(params.totalCodFromServer)) {
    return Math.max(0, params.totalCodFromServer);
  }
  return cod + shipping;
}

export function getMerchantShippingDeduction(params: {
  paymentMethod?: PaymentMethod;
  shippingFee?: number;
}): number {
  if (params.paymentMethod === 'prepaid_full') {
    return Math.max(0, Number(params.shippingFee) || 0);
  }
  return 0;
}

export interface SingleMapFinancialBreakdown {
  orderAmount: number;
  shippingFee: number;
  totalDue: number;
  merchantNet?: number;
  paymentLabel: string;
  dueSubtitle: string;
  isShippingOnMerchant: boolean;
}

/**
 * Computes authoritative financial breakdown for `single_map` delivery mode using unified
 * server fields (`order_amount`, `shipping_fee`, `total_due_from_customer`, `payment_mode`).
 */
export function computeSingleMapFinancials(shipment: Shipment): SingleMapFinancialBreakdown {
  const shippingFee = Math.max(0, Number(shipment.shippingFee) || 0);
  const rawOrderAmount =
    typeof shipment.orderAmount === 'number' && !Number.isNaN(shipment.orderAmount)
      ? Math.max(0, shipment.orderAmount)
      : Math.max(0, Number(shipment.shipmentValue) || 0);
  const serverTotalDue =
    typeof shipment.totalDueFromCustomer === 'number' && !Number.isNaN(shipment.totalDueFromCustomer)
      ? Math.max(0, shipment.totalDueFromCustomer)
      : undefined;
  const serverMerchantNet =
    typeof shipment.merchantNetAmount === 'number' && !Number.isNaN(shipment.merchantNetAmount)
      ? shipment.merchantNetAmount
      : undefined;
  const payer = shipment.shippingPayer;
  const method = shipment.paymentMethod;

  if (method === 'prepaid_full') {
    return {
      orderAmount: rawOrderAmount,
      shippingFee,
      totalDue: 0,
      merchantNet:
        serverMerchantNet !== undefined
          ? serverMerchantNet
          : shippingFee > 0
          ? -shippingFee
          : 0,
      paymentLabel: 'مدفوع بالكامل',
      dueSubtitle: 'مدفوع بالكامل',
      isShippingOnMerchant: true,
    };
  }

  if (method === 'prepaid_customer_shipping') {
    return {
      orderAmount: rawOrderAmount,
      shippingFee,
      totalDue: serverTotalDue !== undefined ? serverTotalDue : shippingFee,
      merchantNet: serverMerchantNet,
      paymentLabel: 'مدفوع مسبقاً (الشحن فقط)',
      dueSubtitle: 'رسوم الشحن فقط',
      isShippingOnMerchant: false,
    };
  }

  if (method === 'prepaid') {
    const due = serverTotalDue !== undefined ? serverTotalDue : 0;
    return {
      orderAmount: rawOrderAmount,
      shippingFee,
      totalDue: due,
      merchantNet: serverMerchantNet,
      paymentLabel: due === 0 ? 'مدفوع بالكامل' : 'مدفوع مسبقاً',
      dueSubtitle: due === 0 ? 'مدفوع بالكامل' : '',
      isShippingOnMerchant: payer === 'merchant' || payer === 'free',
    };
  }

  // Normal COD or store/free shipping
  const inferredMerchantShipping =
    payer === 'merchant' ||
    payer === 'free' ||
    (serverTotalDue !== undefined &&
      rawOrderAmount > 0 &&
      shippingFee > 0 &&
      Math.abs(serverTotalDue - rawOrderAmount) < 0.01);

  const totalDue =
    serverTotalDue !== undefined
      ? serverTotalDue
      : inferredMerchantShipping
      ? rawOrderAmount
      : rawOrderAmount + shippingFee;

  const merchantNet =
    serverMerchantNet !== undefined
      ? serverMerchantNet
      : inferredMerchantShipping
      ? Math.max(0, rawOrderAmount - shippingFee)
      : rawOrderAmount > 0
      ? rawOrderAmount
      : undefined;

  const paymentLabel = inferredMerchantShipping
    ? payer === 'free'
      ? 'الدفع عند الاستلام (شحن مجاني)'
      : 'الدفع عند الاستلام (الشحن على المتجر)'
    : 'الدفع عند الاستلام (COD)';

  return {
    orderAmount: rawOrderAmount,
    shippingFee,
    totalDue,
    merchantNet,
    paymentLabel,
    dueSubtitle: inferredMerchantShipping ? 'قيمة الشحنة فقط' : '',
    isShippingOnMerchant: inferredMerchantShipping,
  };
}

/**
 * Formats API timestamp strings clearly for LTR display (`YYYY-MM-DD HH:mm`).
 */
export function formatTimelineDateTime(raw: string): string {
  const clean = (raw || '').trim();
  if (!clean) return '—';

  // Match common SQL / ISO strings: YYYY-MM-DD[ T]HH:mm(:ss)?
  const sqlMatch = clean.match(/^(\d{4}-\d{2}-\d{2})[T\s]+(\d{2}:\d{2})(?::\d{2})?/);
  if (sqlMatch) {
    return `${sqlMatch[1]} ${sqlMatch[2]}`;
  }

  const parsed = new Date(clean);
  if (!Number.isNaN(parsed.getTime())) {
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    const hh = String(parsed.getHours()).padStart(2, '0');
    const min = String(parsed.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  }

  return clean;
}

export interface CustomerWhatsAppParams {
  phone: string;
  trackingNumber: string;
  customerName?: string;
  contentDescription?: string;
  paymentMethod?: PaymentMethod;
  codAmount?: number;
  shippingFee?: number;
  currencySymbol?: string;
  branding?: TenantBranding | null;
  companyName?: string;
  tenantSlug?: string;
  isSingleMap?: boolean;
}

export function buildCustomerWhatsAppMessage(params: CustomerWhatsAppParams): string {
  const brandName =
    params.branding?.name?.trim() ||
    params.companyName?.trim() ||
    'شركة الشحن';
  const resolvedSlug = params.tenantSlug || params.branding?.slug || getStoredTenantSlug();
  const { trackUrl } = buildTenantLinks(resolvedSlug, params.trackingNumber);
  const currency = params.currencySymbol || params.branding?.currencySymbol || 'ج.م';

  const method = params.paymentMethod || 'cod';
  const shippingFee = Math.max(0, Number(params.shippingFee) || 0);
  const codVal = Math.max(0, Number(params.codAmount) || 0);

  const lines: string[] = [
    `مرحباً${params.customerName?.trim() ? ` ${params.customerName.trim()}` : ''}،`,
    `تم تسجيل شحنتك مع *${brandName}*`,
    `رقم البوليصة: ${params.trackingNumber}`,
  ];

  if (params.contentDescription?.trim()) {
    lines.push(`محتوى الطلب: ${params.contentDescription.trim()}`);
  }

  if (method === 'prepaid_full') {
    lines.push('حالة الدفع: *مدفوع بالكامل*');
    lines.push(`الإجمالي المطلوب من العميل: 0 ${currency} (بدون أي مصاريف عند الاستلام)`);
  } else if (method === 'prepaid_customer_shipping') {
    lines.push('حالة الدفع: قيمة الطلب *مدفوعة مسبقاً*');
    if (shippingFee > 0) {
      lines.push(
        `الإجمالي المطلوب من العميل: ${formatCleanNumber(shippingFee)} ${currency} (رسوم الشحن فقط)`
      );
    } else if (codVal > 0) {
      lines.push(
        `الإجمالي المطلوب من العميل: ${formatCleanNumber(codVal)} ${currency} (رسوم الشحن فقط)`
      );
    } else {
      lines.push('الإجمالي المطلوب من العميل: رسوم الشحن فقط');
    }
  } else if (method === 'prepaid') {
    lines.push(
      codVal > 0
        ? `الإجمالي المطلوب من العميل: ${formatCleanNumber(codVal)} ${currency}`
        : `الإجمالي المطلوب من العميل: 0 ${currency} (مدفوع بالكامل)`
    );
  } else {
    lines.push(
      params.isSingleMap
        ? `الإجمالي المطلوب من العميل: ${formatCleanNumber(codVal)} ${currency}`
        : `المبلغ المطلوب تحصيله: ${formatCleanNumber(codVal)} ${currency}`
    );
  }

  lines.push(`رابط التتبع المباشر: ${trackUrl}`);

  return lines.join('\n');
}

export function buildCustomerWhatsAppUrl(params: CustomerWhatsAppParams): string {
  const normalizedPhone = normalizeWhatsAppPhone(params.phone);
  const message = buildCustomerWhatsAppMessage(params);
  const target = normalizedPhone ? `https://wa.me/${normalizedPhone}` : 'https://wa.me/';
  return `${target}?text=${encodeURIComponent(message)}`;
}

export interface BatchWhatsAppSummaryParams {
  ordersCount: number;
  totalCod: number;
  trackingNumbers: string[];
  currencySymbol?: string;
  branding?: TenantBranding | null;
  companyName?: string;
  tenantSlug?: string;
  summaryText?: string;
}

export function buildBatchSummaryWhatsAppUrl(params: BatchWhatsAppSummaryParams): string {
  const brandName =
    params.branding?.name?.trim() ||
    params.companyName?.trim() ||
    'شركة الشحن';
  const resolvedSlug = params.tenantSlug || params.branding?.slug || getStoredTenantSlug();
  const { appUrl } = buildTenantLinks(resolvedSlug);
  const currency = params.currencySymbol || params.branding?.currencySymbol || 'ج.م';

  const lines: string[] = [
    `ملخص دفعة طلبات — *${brandName}*`,
    `عدد الطلبات: ${params.ordersCount}`,
    `إجمالي التحصيل (COD): ${formatCleanNumber(params.totalCod)} ${currency}`,
  ];

  if (params.summaryText?.trim()) {
    lines.push(params.summaryText.trim());
  }

  if (params.trackingNumbers.length > 0) {
    lines.push('');
    lines.push('أرقام التتبع:');
    params.trackingNumbers.forEach((awb, idx) => {
      lines.push(`${idx + 1}) ${awb}`);
    });
  }

  lines.push('');
  lines.push(`رابط تطبيق ${brandName}:`);
  lines.push(appUrl);

  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}

/**
 * Formats shipment status labels for the merchant UI.
 * Only transforms labels in `single_map` delivery mode; preserves exact labels for `single` and `multi`.
 */
export function formatMerchantStatusLabel(params: {
  isSingleMap: boolean;
  statusKey?: string;
  statusLabel?: string;
  statusId?: number;
  hasCourier?: boolean;
}): string {
  const raw = (params.statusLabel || '').trim();
  if (!params.isSingleMap) {
    return raw;
  }

  const lower = raw.toLowerCase();
  const key = params.statusKey || '';
  const sid = typeof params.statusId === 'number' ? params.statusId : undefined;

  if (sid === 8) {
    return 'تم التسليم';
  }
  if (sid === 10) {
    return 'تسليم جزئي';
  }
  if (sid !== undefined && [9, 11, 12, 13, 14].includes(sid)) {
    return raw || 'مرتجع / مرفوض';
  }
  if (sid === 5 || sid === 6) {
    return 'المندوب استلم الطلب — في طريقه للعميل';
  }
  if (sid === 7) {
    return 'تم الاستلام — في طريقه للعميل';
  }
  if (sid !== undefined && [1, 2, 3, 4].includes(sid)) {
    return params.hasCourier
      ? 'المندوب في طريقه إليك'
      : 'بانتظار مندوب (جاري البحث عن الأقرب)';
  }

  if (key === 'returned' || key === 'cancelled') {
    return raw || (key === 'returned' ? 'مرتجع / مرفوض' : 'ملغي');
  }

  if (key === 'delivered' || lower.includes('تم التسليم') || lower.includes('delivered')) {
    return 'تم التسليم';
  }

  if (
    lower.includes('في طريقه إليك') ||
    lower.includes('في طريقه اليك') ||
    lower.includes('في طريقه للاستلام') ||
    lower.includes('قبل المندوب') ||
    lower.includes('تم التعيين') ||
    lower.includes('assigned')
  ) {
    return 'المندوب في طريقه إليك';
  }

  if (
    key === 'in_transit' ||
    lower.includes('في عهدة المندوب') ||
    lower.includes('تم الاستلام') ||
    lower.includes('في طريقه للعميل') ||
    lower.includes('قيد التوصيل') ||
    lower.includes('خروج للتوصيل') ||
    lower.includes('مع المندوب') ||
    lower.includes('transit') ||
    lower.includes('picked')
  ) {
    return 'المندوب استلم الطلب — في طريقه للعميل';
  }

  if (
    key === 'warehouse' ||
    lower.includes('مخزن') ||
    lower.includes('جديد') ||
    lower.includes('بانتظار') ||
    lower.includes('جاري البحث') ||
    lower.includes('offering') ||
    lower.includes('pending') ||
    lower.includes('warehouse')
  ) {
    return params.hasCourier
      ? 'المندوب في طريقه إليك'
      : 'بانتظار مندوب (جاري البحث عن الأقرب)';
  }

  return raw;
}

