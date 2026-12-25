export interface EsriSuggestion {
  text: string;
  magicKey: string;
  isCollection?: boolean;
}

export interface GeocodedPoint {
  lat: number;
  lng: number;
  addressLabel?: string;
}

const ESRI_GEOCODE_BASE =
  'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer';

export function parseCoordinatesFromInput(raw: string): { lat: number; lng: number } | null {
  const input = raw.trim();
  if (!input) return null;

  const patterns = [
    /@(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/,
    /[?&](?:q|query|ll|center|destination)=(-?\d{1,3}(?:\.\d+)?)(?:,|%2C)\s*(-?\d{1,3}(?:\.\d+)?)/i,
    /!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/,
    /^(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/,
  ];

  for (const regex of patterns) {
    const match = input.match(regex);
    if (match) {
      const lat = parseFloat(match[1]);
      const lng = parseFloat(match[2]);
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
    }
  }

  return null;
}

export async function fetchEsriSuggestions(
  query: string,
  near?: { lat: number; lng: number },
  signal?: AbortSignal
): Promise<EsriSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const url = new URL(`${ESRI_GEOCODE_BASE}/suggest`);
  url.searchParams.set('text', trimmed);
  url.searchParams.set('f', 'json');
  url.searchParams.set('maxSuggestions', '6');
  url.searchParams.set('langCode', 'ar');
  if (near) {
    url.searchParams.set('location', `${near.lng},${near.lat}`);
  }

  const res = await fetch(url.toString(), { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    suggestions?: Array<{ text?: string; magicKey?: string; isCollection?: boolean }>;
  };

  return (data.suggestions || [])
    .filter((s) => s.text && s.magicKey)
    .map((s) => ({
      text: s.text!,
      magicKey: s.magicKey!,
      isCollection: s.isCollection,
    }));
}

export async function resolveEsriSuggestion(
  text: string,
  magicKey?: string
): Promise<GeocodedPoint | null> {
  const url = new URL(`${ESRI_GEOCODE_BASE}/findAddressCandidates`);
  url.searchParams.set('SingleLine', text);
  if (magicKey) {
    url.searchParams.set('magicKey', magicKey);
  }
  url.searchParams.set('f', 'json');
  url.searchParams.set('maxLocations', '1');
  url.searchParams.set('langCode', 'ar');

  const res = await fetch(url.toString());
  if (!res.ok) return null;
  const data = (await res.json()) as {
    candidates?: Array<{ address?: string; location?: { x?: number; y?: number } }>;
  };

  const first = data.candidates?.[0];
  if (!first?.location || typeof first.location.y !== 'number' || typeof first.location.x !== 'number') {
    return null;
  }

  return {
    lat: Number(first.location.y.toFixed(6)),
    lng: Number(first.location.x.toFixed(6)),
    addressLabel: first.address || text,
  };
}

export async function reverseGeocodeEsri(
  lat: number,
  lng: number
): Promise<string | null> {
  try {
    const url = new URL(`${ESRI_GEOCODE_BASE}/reverseGeocode`);
    url.searchParams.set('location', `${lng},${lat}`);
    url.searchParams.set('f', 'json');
    url.searchParams.set('langCode', 'ar');

    const res = await fetch(url.toString());
    if (!res.ok) return null;
    const data = (await res.json()) as {
      address?: { LongLabel?: string; Match_addr?: string; Address?: string };
    };
    return (
      data.address?.LongLabel ||
      data.address?.Match_addr ||
      data.address?.Address ||
      null
    );
  } catch {
    return null;
  }
}

export const REGION_FALLBACK_NOTICE =
  'تم تقريب الخريطة إلى المنطقة — اسحب الدبوس لتحديد نقطتك بالضبط';

const CURRENCY_COUNTRY_MAP: Record<string, string> = {
  'ج.م': 'مصر',
  'جنيه': 'مصر',
  'EGP': 'Egypt',
  'ر.س': 'السعودية',
  'ريال': 'السعودية',
  'SAR': 'Saudi Arabia',
  'د.إ': 'الإمارات',
  'AED': 'United Arab Emirates',
  'د.ك': 'الكويت',
  'KWD': 'Kuwait',
  'ر.ق': 'قطر',
  'QAR': 'Qatar',
  'د.ب': 'البحرين',
  'BHD': 'Bahrain',
  'د.أ': 'الأردن',
  'JOD': 'Jordan',
  'د.ع': 'العراق',
  'IQD': 'Iraq',
  'ل.ل': 'لبنان',
  'LBP': 'Lebanon',
  'د.م': 'المغرب',
  'MAD': 'Morocco',
  'د.ت': 'تونس',
  'TND': 'Tunisia',
  'د.ج': 'الجزائر',
  'DZD': 'Algeria',
  'د.ل': 'ليبيا',
  'LYD': 'Libya',
  'ج.س': 'السودان',
  'SDG': 'Sudan',
  'ر.ع': 'عمان',
  'OMR': 'Oman',
  'ر.ي': 'اليمن',
  'YER': 'Yemen',
};

export function inferCountryName(
  currencySymbol?: string,
  explicitCountry?: string
): string {
  const cleanExplicit = explicitCountry?.trim();
  if (cleanExplicit) return cleanExplicit;
  const cleanCurrency = currencySymbol?.trim();
  if (cleanCurrency) {
    if (CURRENCY_COUNTRY_MAP[cleanCurrency]) {
      return CURRENCY_COUNTRY_MAP[cleanCurrency];
    }
    const upper = cleanCurrency.toUpperCase();
    if (CURRENCY_COUNTRY_MAP[upper]) {
      return CURRENCY_COUNTRY_MAP[upper];
    }
  }
  return 'مصر';
}

export type CascadeMatchLevel = 'exact' | 'area' | 'governorate';

export interface CascadeGeocodeResult {
  lat: number;
  lng: number;
  label: string;
  matchLevel: CascadeMatchLevel;
  zoom: number;
  notice?: string;
}

export interface SmartCascadeGeocodeParams {
  address?: string;
  area?: string;
  governorate?: string;
  country?: string;
  currencySymbol?: string;
  /** When true, skips the detailed address step and searches only area → governorate. */
  regionOnly?: boolean;
  /** Optional server-side search callback used for the exact address step. */
  serverSearchFn?: (query: string, signal?: AbortSignal) => Promise<{
    primary?: { lat: number; lng: number; label: string } | null;
    center?: { lat: number; lng: number } | null;
  } | null>;
  signal?: AbortSignal;
}

async function searchEsriDirect(
  query: string,
  signal?: AbortSignal
): Promise<GeocodedPoint | null> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return null;
  try {
    const url = new URL(`${ESRI_GEOCODE_BASE}/findAddressCandidates`);
    url.searchParams.set('SingleLine', trimmed);
    url.searchParams.set('f', 'json');
    url.searchParams.set('maxLocations', '1');
    url.searchParams.set('langCode', 'ar');

    const res = await fetch(url.toString(), { signal });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{
        address?: string;
        score?: number;
        location?: { x?: number; y?: number };
      }>;
    };
    const first = data.candidates?.[0];
    if (
      !first?.location ||
      typeof first.location.y !== 'number' ||
      typeof first.location.x !== 'number' ||
      (first.location.y === 0 && first.location.x === 0)
    ) {
      return null;
    }
    return {
      lat: Number(first.location.y.toFixed(6)),
      lng: Number(first.location.x.toFixed(6)),
      addressLabel: first.address || trimmed,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return null;
  }
}

export async function searchNominatim(
  query: string,
  signal?: AbortSignal
): Promise<GeocodedPoint | null> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return null;
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '1');
    url.searchParams.set('accept-language', 'ar');
    url.searchParams.set('q', trimmed);

    const res = await fetch(url.toString(), {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
    }>;
    const first = data?.[0];
    if (!first?.lat || !first?.lon) return null;
    const lat = parseFloat(first.lat);
    const lng = parseFloat(first.lon);
    if (
      Number.isNaN(lat) ||
      Number.isNaN(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      (lat === 0 && lng === 0)
    ) {
      return null;
    }
    return {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      addressLabel: first.display_name || trimmed,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return null;
  }
}

function isAborted(signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted);
}

export async function smartCascadeGeocode(
  params: SmartCascadeGeocodeParams
): Promise<CascadeGeocodeResult | null> {
  const address = (params.address || '').trim();
  const area = (params.area || '').trim();
  const governorate = (params.governorate || '').trim();
  const country = inferCountryName(params.currencySymbol, params.country);
  const { signal, serverSearchFn, regionOnly = false } = params;

  let serverFallbackCenter: { lat: number; lng: number } | null = null;

  // Step 1: Detailed address + area + governorate + country
  if (!regionOnly && address.length >= 2) {
    const exactQuery = [address, area, governorate, country].filter(Boolean).join(', ');

    if (serverSearchFn && !isAborted(signal)) {
      try {
        const srv = await serverSearchFn(address, signal);
        if (srv?.primary) {
          return {
            lat: Number(srv.primary.lat.toFixed(6)),
            lng: Number(srv.primary.lng.toFixed(6)),
            label: srv.primary.label || exactQuery,
            matchLevel: 'exact',
            zoom: 16,
          };
        }
        if (srv?.center) {
          serverFallbackCenter = srv.center;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
      }
    }

    if (!isAborted(signal)) {
      const nomExact = await searchNominatim(exactQuery, signal);
      if (nomExact) {
        return {
          lat: nomExact.lat,
          lng: nomExact.lng,
          label: nomExact.addressLabel || exactQuery,
          matchLevel: 'exact',
          zoom: 16,
        };
      }
    }

    if (!isAborted(signal)) {
      const esriExact = await searchEsriDirect(exactQuery, signal);
      if (esriExact) {
        return {
          lat: esriExact.lat,
          lng: esriExact.lng,
          label: esriExact.addressLabel || exactQuery,
          matchLevel: 'exact',
          zoom: 16,
        };
      }
    }
  }

  // Step 2: Area + governorate + country (fallback)
  if (area.length >= 2 && !isAborted(signal)) {
    const areaQuery = [area, governorate, country].filter(Boolean).join(', ');

    const nomArea = await searchNominatim(areaQuery, signal);
    if (nomArea) {
      return {
        lat: nomArea.lat,
        lng: nomArea.lng,
        label: nomArea.addressLabel || areaQuery,
        matchLevel: 'area',
        zoom: 14,
        notice: REGION_FALLBACK_NOTICE,
      };
    }

    if (!isAborted(signal)) {
      const esriArea = await searchEsriDirect(areaQuery, signal);
      if (esriArea) {
        return {
          lat: esriArea.lat,
          lng: esriArea.lng,
          label: esriArea.addressLabel || areaQuery,
          matchLevel: 'area',
          zoom: 14,
          notice: REGION_FALLBACK_NOTICE,
        };
      }
    }

    if (serverFallbackCenter) {
      return {
        lat: Number(serverFallbackCenter.lat.toFixed(6)),
        lng: Number(serverFallbackCenter.lng.toFixed(6)),
        label: areaQuery,
        matchLevel: 'area',
        zoom: 14,
        notice: REGION_FALLBACK_NOTICE,
      };
    }
  }

  // Step 3: Governorate + country (fallback)
  if (governorate.length >= 2 && !isAborted(signal)) {
    const govQuery = [governorate, country].filter(Boolean).join(', ');

    const nomGov = await searchNominatim(govQuery, signal);
    if (nomGov) {
      return {
        lat: nomGov.lat,
        lng: nomGov.lng,
        label: nomGov.addressLabel || govQuery,
        matchLevel: 'governorate',
        zoom: 11,
        notice: REGION_FALLBACK_NOTICE,
      };
    }

    if (!isAborted(signal)) {
      const esriGov = await searchEsriDirect(govQuery, signal);
      if (esriGov) {
        return {
          lat: esriGov.lat,
          lng: esriGov.lng,
          label: esriGov.addressLabel || govQuery,
          matchLevel: 'governorate',
          zoom: 11,
          notice: REGION_FALLBACK_NOTICE,
        };
      }
    }

    if (serverFallbackCenter) {
      return {
        lat: Number(serverFallbackCenter.lat.toFixed(6)),
        lng: Number(serverFallbackCenter.lng.toFixed(6)),
        label: govQuery,
        matchLevel: 'governorate',
        zoom: 11,
        notice: REGION_FALLBACK_NOTICE,
      };
    }
  }

  return null;
}

