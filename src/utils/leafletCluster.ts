import L from 'leaflet';
import { createClusterCapsuleIcon } from './mapMarkers';

export interface ClusterableItem {
  id: string;
  lat: number;
  lng: number;
  icon: L.DivIcon;
  popupHtml?: string;
  onClick?: () => void;
}

interface ClusterGroup {
  centerLat: number;
  centerLng: number;
  items: ClusterableItem[];
}

const CLUSTER_RADIUS_PX = 44;
const SPIDERFY_ZOOM_THRESHOLD = 15;

export class ClusterSpiderfyController {
  private map: L.Map;
  private layerGroup: L.LayerGroup;
  private spiderLayerGroup: L.LayerGroup;
  private items: ClusterableItem[] = [];
  private activeSpiderClusterKey: string | null = null;
  private boundRender: () => void;
  private boundClearSpider: () => void;

  constructor(map: L.Map) {
    this.map = map;
    this.layerGroup = L.layerGroup().addTo(map);
    this.spiderLayerGroup = L.layerGroup().addTo(map);
    this.boundRender = () => {
      this.activeSpiderClusterKey = null;
      this.spiderLayerGroup.clearLayers();
      this.render();
    };
    this.boundClearSpider = () => {
      if (this.activeSpiderClusterKey) {
        this.activeSpiderClusterKey = null;
        this.spiderLayerGroup.clearLayers();
        this.render();
      }
    };

    this.map.on('zoomend', this.boundRender);
    this.map.on('click', this.boundClearSpider);
  }

  public setItems(items: ClusterableItem[]) {
    this.items = items;
    this.activeSpiderClusterKey = null;
    this.spiderLayerGroup.clearLayers();
    this.render();
  }

  public destroy() {
    this.map.off('zoomend', this.boundRender);
    this.map.off('click', this.boundClearSpider);
    this.layerGroup.clearLayers();
    this.spiderLayerGroup.clearLayers();
    this.map.removeLayer(this.layerGroup);
    this.map.removeLayer(this.spiderLayerGroup);
  }

  private render() {
    this.layerGroup.clearLayers();
    if (this.items.length === 0) return;

    // Project all items to pixel coordinates at current zoom
    const projected = this.items.map((item) => ({
      item,
      pt: this.map.latLngToContainerPoint([item.lat, item.lng]),
    }));

    const visited = new Set<number>();
    const clusters: ClusterGroup[] = [];

    for (let i = 0; i < projected.length; i += 1) {
      if (visited.has(i)) continue;
      visited.add(i);

      const groupItems: ClusterableItem[] = [projected[i].item];
      let sumLat = projected[i].item.lat;
      let sumLng = projected[i].item.lng;

      for (let j = i + 1; j < projected.length; j += 1) {
        if (visited.has(j)) continue;
        const dist = projected[i].pt.distanceTo(projected[j].pt);
        if (dist <= CLUSTER_RADIUS_PX) {
          visited.add(j);
          groupItems.push(projected[j].item);
          sumLat += projected[j].item.lat;
          sumLng += projected[j].item.lng;
        }
      }

      clusters.push({
        centerLat: sumLat / groupItems.length,
        centerLng: sumLng / groupItems.length,
        items: groupItems,
      });
    }

    clusters.forEach((cluster) => {
      if (cluster.items.length === 1) {
        const single = cluster.items[0];
        const marker = L.marker([single.lat, single.lng], { icon: single.icon });
        if (single.popupHtml) {
          marker.bindPopup(single.popupHtml);
        }
        if (single.onClick) {
          marker.on('click', () => single.onClick?.());
        }
        marker.addTo(this.layerGroup);
        return;
      }

      const clusterKey = `${cluster.centerLat.toFixed(5)}_${cluster.centerLng.toFixed(5)}_${cluster.items.length}`;
      if (this.activeSpiderClusterKey === clusterKey) {
        // Spiderfied state renders into spiderLayerGroup
        return;
      }

      const clusterMarker = L.marker([cluster.centerLat, cluster.centerLng], {
        icon: createClusterCapsuleIcon(cluster.items.length),
      });

      clusterMarker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);

        const maxSpread = cluster.items.reduce((acc, item) => {
          const d =
            Math.abs(item.lat - cluster.centerLat) + Math.abs(item.lng - cluster.centerLng);
          return Math.max(acc, d);
        }, 0);

        const currentZoom = this.map.getZoom();
        // Spiderfy immediately if items share coordinates (or nearly identical) or zoom is high
        if (maxSpread < 0.00035 || currentZoom >= SPIDERFY_ZOOM_THRESHOLD) {
          this.spiderfyCluster(cluster, clusterKey);
        } else {
          const bounds = L.latLngBounds(
            cluster.items.map((it) => [it.lat, it.lng] as [number, number])
          );
          this.map.fitBounds(bounds, { padding: [48, 48], maxZoom: 16 });
        }
      });

      clusterMarker.addTo(this.layerGroup);
    });
  }

  private spiderfyCluster(cluster: ClusterGroup, clusterKey: string) {
    this.activeSpiderClusterKey = clusterKey;
    this.spiderLayerGroup.clearLayers();
    this.render();

    const centerPt = this.map.latLngToContainerPoint([
      cluster.centerLat,
      cluster.centerLng,
    ]);
    const count = cluster.items.length;
    const useSpiral = count > 8;
    const baseRadiusPx = count <= 4 ? 44 : count <= 8 ? 54 : 46;

    cluster.items.forEach((item, idx) => {
      let angle: number;
      let radius: number;

      if (useSpiral) {
        angle = idx * 0.85;
        radius = baseRadiusPx + idx * 7;
      } else {
        angle = (2 * Math.PI * idx) / count - Math.PI / 2;
        radius = baseRadiusPx;
      }

      const legPt = L.point(
        centerPt.x + radius * Math.cos(angle),
        centerPt.y + radius * Math.sin(angle)
      );
      const legLatLng = this.map.containerPointToLatLng(legPt);

      const legLine = L.polyline(
        [[cluster.centerLat, cluster.centerLng], legLatLng],
        {
          color: '#38bdf8',
          weight: 2,
          opacity: 0.75,
          dashArray: '4, 4',
        }
      );
      legLine.addTo(this.spiderLayerGroup);

      const marker = L.marker(legLatLng, {
        icon: item.icon,
        zIndexOffset: 500 + idx,
      });
      if (item.popupHtml) {
        marker.bindPopup(item.popupHtml);
      }
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        item.onClick?.();
        marker.openPopup();
      });
      marker.addTo(this.spiderLayerGroup);
    });

    // Draw small anchor dot at cluster center
    const centerAnchor = L.circleMarker([cluster.centerLat, cluster.centerLng], {
      radius: 5,
      color: '#ffffff',
      weight: 2,
      fillColor: '#0ea5e9',
      fillOpacity: 1,
    });
    centerAnchor.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      this.activeSpiderClusterKey = null;
      this.spiderLayerGroup.clearLayers();
      this.render();
    });
    centerAnchor.addTo(this.spiderLayerGroup);
  }
}
