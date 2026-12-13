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
