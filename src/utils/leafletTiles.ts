import L from 'leaflet';

export const ESRI_WORLD_STREET_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
export const ESRI_WORLD_IMAGERY_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const OSM_FALLBACK_TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

export type BaseMapStyle = 'streets' | 'satellite';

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

/**
 * Attaches two ready Leaflet base layers for `single_map` screens:
 * - streets: Esri World Street Map with automatic OpenStreetMap fallback
 * - satellite: Esri World Imagery (`maxNativeZoom: 17`, `maxZoom: 19`)
 */
export function attachDualBaseLayers(
  map: L.Map,
  initialStyle: BaseMapStyle = 'streets'
): { setStyle: (style: BaseMapStyle) => void; detach: () => void } {
  let fallbackActive = false;
  let currentStyle: BaseMapStyle = initialStyle;

  const streetEsriLayer = L.tileLayer(ESRI_WORLD_STREET_TILES, {
    maxZoom: 19,
    attribution: '',
  });

  const streetOsmLayer = L.tileLayer(OSM_FALLBACK_TILES, {
    maxZoom: 19,
    attribution: '',
  });

  const satelliteLayer = L.tileLayer(ESRI_WORLD_IMAGERY_TILES, {
    maxNativeZoom: 17,
    maxZoom: 19,
    attribution: '',
  });

  const removeLayerIfPresent = (layer: L.TileLayer) => {
    if (map.hasLayer(layer)) {
      map.removeLayer(layer);
    }
  };

  const applyStyle = (style: BaseMapStyle) => {
    currentStyle = style;
    if (style === 'satellite') {
      removeLayerIfPresent(streetEsriLayer);
      removeLayerIfPresent(streetOsmLayer);
      if (!map.hasLayer(satelliteLayer)) {
        satelliteLayer.addTo(map);
        satelliteLayer.bringToBack();
      }
    } else {
      removeLayerIfPresent(satelliteLayer);
      const activeStreet = fallbackActive ? streetOsmLayer : streetEsriLayer;
      const otherStreet = fallbackActive ? streetEsriLayer : streetOsmLayer;
      removeLayerIfPresent(otherStreet);
      if (!map.hasLayer(activeStreet)) {
        activeStreet.addTo(map);
        activeStreet.bringToBack();
      }
    }
  };

  streetEsriLayer.on('tileerror', () => {
    if (fallbackActive) return;
    fallbackActive = true;
    if (currentStyle === 'streets') {
      applyStyle('streets');
    }
  });

  applyStyle(initialStyle);

  return {
    setStyle: applyStyle,
    detach: () => {
      streetEsriLayer.off();
      streetOsmLayer.off();
      satelliteLayer.off();
      removeLayerIfPresent(streetEsriLayer);
      removeLayerIfPresent(streetOsmLayer);
      removeLayerIfPresent(satelliteLayer);
    },
  };
}
