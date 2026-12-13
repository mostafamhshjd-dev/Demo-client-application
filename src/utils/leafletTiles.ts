import L from 'leaflet';

export const ESRI_WORLD_STREET_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
export const OSM_FALLBACK_TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

/**
 * Attaches Esri ArcGIS World Street Map as the primary tile layer with automatic
 * fallback to OpenStreetMap on tileerror, and attribution completely disabled.
 */
export function attachEsriWithOsmFallback(map: L.Map): () => void {
  let fallbackActive = false;
  let errorCount = 0;

  const esriLayer = L.tileLayer(ESRI_WORLD_STREET_TILES, {
    maxZoom: 19,
    attribution: '',
  });

  let osmLayer: L.TileLayer | null = null;

  const activateFallback = () => {
    if (fallbackActive) return;
    fallbackActive = true;
    osmLayer = L.tileLayer(OSM_FALLBACK_TILES, {
      maxZoom: 19,
      attribution: '',
    }).addTo(map);
    if (map.hasLayer(esriLayer)) {
      map.removeLayer(esriLayer);
    }
  };

  esriLayer.on('tileerror', () => {
    errorCount += 1;
    if (errorCount >= 1) {
      activateFallback();
    }
  });

  esriLayer.addTo(map);

  return () => {
    esriLayer.off();
    if (map.hasLayer(esriLayer)) {
      map.removeLayer(esriLayer);
    }
    if (osmLayer && map.hasLayer(osmLayer)) {
      map.removeLayer(osmLayer);
    }
  };
}
