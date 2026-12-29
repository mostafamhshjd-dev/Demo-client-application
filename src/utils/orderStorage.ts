import { getStoredTenantSlug } from '../services/api';
import { IntakeType, PaymentMethod } from '../types/logistics';
import { normalizePhoneDigits } from './formatters';

function getTenantScopedKey(suffix: string): string {
  const slug = (getStoredTenantSlug() || 'default').trim().toLowerCase();
  return `webstack_order_${suffix}_${slug}`;
}

export interface SmartOrderDefaults {
  governorateId?: string;
  areaId?: string;
  intakeType?: IntakeType;
  weight?: number;
  allowOpen?: boolean;
}

export function loadSmartDefaults(): SmartOrderDefaults {
  try {
    const raw = localStorage.getItem(getTenantScopedKey('defaults'));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SmartOrderDefaults;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveSmartDefaults(defaults: SmartOrderDefaults): void {
  try {
    const prev = loadSmartDefaults();
    localStorage.setItem(
      getTenantScopedKey('defaults'),
      JSON.stringify({ ...prev, ...defaults })
    );
  } catch {
    // ignore storage quota errors
  }
}

export interface SmartUsageEntry {
  value: string;
  label?: string;
  count: number;
  lastUsed: number;
}

export interface SmartChipsHistory {
  prices: SmartUsageEntry[];
  contents: SmartUsageEntry[];
  areas: SmartUsageEntry[];
}

function loadChipsHistoryRaw(): SmartChipsHistory {
  try {
    const raw = localStorage.getItem(getTenantScopedKey('chips'));
    if (!raw) return { prices: [], contents: [], areas: [] };
    const parsed = JSON.parse(raw) as Partial<SmartChipsHistory>;
    return {
      prices: Array.isArray(parsed.prices) ? parsed.prices : [],
      contents: Array.isArray(parsed.contents) ? parsed.contents : [],
      areas: Array.isArray(parsed.areas) ? parsed.areas : [],
    };
  } catch {
    return { prices: [], contents: [], areas: [] };
  }
}

function bumpEntry(
  list: SmartUsageEntry[],
  value: string,
  label?: string,
  maxItems = 10
): SmartUsageEntry[] {
  const clean = value.trim();
  if (!clean) return list;
  const idx = list.findIndex((item) => item.value === clean);
  const next = [...list];
  if (idx >= 0) {
    next[idx] = {
      ...next[idx],
      label: label || next[idx].label,
      count: next[idx].count + 1,
      lastUsed: Date.now(),
    };
  } else {
    next.push({ value: clean, label, count: 1, lastUsed: Date.now() });
  }
  return next
    .sort((a, b) => b.count - a.count || b.lastUsed - a.lastUsed)
    .slice(0, maxItems);
}

export function loadSmartChips(): SmartChipsHistory {
  return loadChipsHistoryRaw();
}

export function recordOrderSmartChips(params: {
  price?: number;
  content?: string;
  areaId?: string;
  areaName?: string;
}): SmartChipsHistory {
  const current = loadChipsHistoryRaw();
  const next: SmartChipsHistory = {
    prices:
      typeof params.price === 'number' && params.price > 0
        ? bumpEntry(current.prices, String(Math.round(params.price * 100) / 100))
        : current.prices,
    contents: params.content?.trim()
      ? bumpEntry(current.contents, params.content.trim())
      : current.contents,
    areas:
      params.areaId?.trim() && params.areaName?.trim()
        ? bumpEntry(current.areas, params.areaId.trim(), params.areaName.trim())
        : current.areas,
  };
  try {
    localStorage.setItem(getTenantScopedKey('chips'), JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export interface LocalRecipientRecord {
  phone: string;
  name: string;
  governorateId?: string;
  areaId?: string;
  streetAddress?: string;
  addressDetail?: string;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
  ordersCount: number;
  updatedAt: number;
}

function loadRecipientsMap(): Record<string, LocalRecipientRecord> {
  try {
    const raw = localStorage.getItem(getTenantScopedKey('recipients'));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LocalRecipientRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalRecipient(record: Omit<LocalRecipientRecord, 'ordersCount' | 'updatedAt'>): void {
  const cleanPhone = normalizePhoneDigits(record.phone);
  if (cleanPhone.length < 8) return;
  try {
    const map = loadRecipientsMap();
    const existing = map[cleanPhone];
    map[cleanPhone] = {
      phone: cleanPhone,
      name: record.name?.trim() || existing?.name || '',
      governorateId: record.governorateId || existing?.governorateId,
      areaId: record.areaId || existing?.areaId,
      streetAddress: record.streetAddress?.trim() || existing?.streetAddress,
      addressDetail: record.addressDetail?.trim() || existing?.addressDetail,
      mapsUrl: record.mapsUrl?.trim() || existing?.mapsUrl,
      lat: typeof record.lat === 'number' && record.lat !== 0 ? record.lat : existing?.lat,
      lng: typeof record.lng === 'number' && record.lng !== 0 ? record.lng : existing?.lng,
      ordersCount: (existing?.ordersCount || 0) + 1,
      updatedAt: Date.now(),
    };
    // Keep at most 150 most recent customers locally
    const entries = Object.entries(map).sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, 150);
    localStorage.setItem(getTenantScopedKey('recipients'), JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota errors
  }
}

export function findLocalRecipient(phone: string): LocalRecipientRecord | null {
  const cleanPhone = normalizePhoneDigits(phone);
  if (cleanPhone.length < 8) return null;
  const map = loadRecipientsMap();
  return map[cleanPhone] || null;
}

export function loadAllLocalRecipients(): LocalRecipientRecord[] {
  const map = loadRecipientsMap();
  return Object.values(map).sort(
    (a, b) => (b.ordersCount || 0) - (a.ordersCount || 0) || (b.updatedAt || 0) - (a.updatedAt || 0)
  );
}

export function searchLocalRecipients(query: string, limit = 12): LocalRecipientRecord[] {
  const all = loadAllLocalRecipients();
  const raw = (query || '').trim();
  if (!raw) return all.slice(0, limit);

  const normalizeText = (s: string) =>
    normalizePhoneDigits(s)
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim();

  const digitNeedle = normalizePhoneDigits(raw).replace(/\D/g, '');
  const textNeedle = normalizeText(raw);

  return all
    .filter((rec) => {
      const recPhone = normalizePhoneDigits(rec.phone).replace(/\D/g, '');
      const recName = normalizeText(rec.name || '');
      const recAddr = normalizeText(
        [rec.streetAddress, rec.addressDetail].filter(Boolean).join(' ')
      );
      if (digitNeedle.length >= 2 && recPhone.includes(digitNeedle)) return true;
      if (textNeedle.length >= 2 && (recName.includes(textNeedle) || recAddr.includes(textNeedle))) {
        return true;
      }
      return false;
    })
    .slice(0, limit);
}

export interface SingleOrderDraft {
  customerName: string;
  customerPhone: string;
  governorateId: string;
  areaId: string;
  neighborhoodId?: string;
  streetAddress: string;
  addressDetail: string;
  intakeType: IntakeType;
  serviceId: string;
  weight: number;
  pieces: number;
  paymentMethod: PaymentMethod;
  shipmentValue: string;
  contentDescription: string;
  allowExchange: boolean;
  allowOpen: boolean;
  notes: string;
  mapsLinkInput: string;
  confirmedCoords?: { lat: number; lng: number } | null;
}

export function loadOrderDraft(): Partial<SingleOrderDraft> | null {
  try {
    const raw = localStorage.getItem(getTenantScopedKey('draft'));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SingleOrderDraft>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveOrderDraft(draft: SingleOrderDraft): void {
  try {
    localStorage.setItem(getTenantScopedKey('draft'), JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

export function clearOrderDraft(): void {
  try {
    localStorage.removeItem(getTenantScopedKey('draft'));
  } catch {
    // ignore storage quota errors
  }
}

export interface MultiOrderCartItem {
  localId: string;
  customerName: string;
  customerPhone: string;
  governorateId: string;
  areaId: string;
  neighborhoodId?: string;
  streetAddress: string;
  addressDetail: string;
  intakeType: IntakeType;
  serviceId?: string;
  weight: number;
  pieces: number;
  paymentMethod: PaymentMethod;
  codAmount: number;
  shippingFee?: number;
  contentDescription: string;
  allowExchange: boolean;
  allowOpen: boolean;
  notes: string;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
  isDraft?: boolean;
}

export function loadMultiOrderCart(): MultiOrderCartItem[] {
  try {
    const raw = localStorage.getItem(getTenantScopedKey('cart'));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MultiOrderCartItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMultiOrderCart(items: MultiOrderCartItem[]): void {
  try {
    if (items.length === 0) {
      localStorage.removeItem(getTenantScopedKey('cart'));
      return;
    }
    localStorage.setItem(getTenantScopedKey('cart'), JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}
