import L from 'leaflet';
import { Shipment } from '../types/logistics';

export interface PinVisualMeta {
  emoji: string;
  color: string;
  title: string;
}

export function createLiveCourierIcon(shipmentsCount = 0): L.DivIcon {
  const countBadge =
    shipmentsCount > 0
      ? `<span class="ws-pin-count-badge">${shipmentsCount}</span>`
      : '';

  return L.divIcon({
    className: '',
    iconSize: [42, 42],
    iconAnchor: [21, 21],
    popupAnchor: [0, -20],
    html: `
      <div class="ws-pin-live-wrap">
        <span class="ws-pin-live-pulse"></span>
        <div class="ws-pin-live-circle">
          <span>🛵</span>
          ${countBadge}
        </div>
      </div>
    `,
  });
}

export function getShipmentPinVisual(
  statusId: number,
  statusKey: Shipment['statusKey']
): PinVisualMeta & { kind: 'drop' | 'badge' | 'partial' } {
  // Exact approved status IDs
  if (statusId === 4 || statusId === 5) {
    return { kind: 'drop', emoji: '🏪', color: '#F59E0B', title: 'بيك أب من التاجر' };
  }
  if (statusId === 7) {
    return { kind: 'drop', emoji: '🚚', color: '#2563EB', title: 'قيد التوصيل للعميل' };
  }
  if (statusId === 15) {
    return { kind: 'drop', emoji: '↩️', color: '#8B5CF6', title: 'مرتجع راجع للتاجر' };
  }
  if (statusId === 8) {
    return { kind: 'badge', emoji: '✅', color: '#108981', title: 'تم التسليم بالكامل' };
  }
  if (statusId === 10) {
    return { kind: 'partial', emoji: '🌓', color: '#108981', title: 'تسليم جزئي' };
  }
  if (statusId === 9) {
    return { kind: 'badge', emoji: '⏳', color: '#EAB308', title: 'مؤجل / إعادة محاولة' };
  }
  if (statusId === 11 || statusId === 12) {
    return { kind: 'badge', emoji: '❌', color: '#EF4444', title: 'مرتجع كلي / فشل' };
  }
  if (statusId === 13 || statusId === 14) {
    return { kind: 'badge', emoji: '🏁', color: '#64748B', title: 'انتهت بالمخزن / سُلمت للتاجر' };
  }

  // Fallback for other status IDs via normalized statusKey
  if (statusKey === 'in_transit') {
    return { kind: 'drop', emoji: '🚚', color: '#2563EB', title: 'قيد التوصيل للعميل' };
  }
  if (statusKey === 'delivered') {
    return { kind: 'badge', emoji: '✅', color: '#108981', title: 'تم التسليم بالكامل' };
  }
  if (statusKey === 'returned' || statusKey === 'cancelled') {
    return { kind: 'badge', emoji: '❌', color: '#EF4444', title: 'مرتجع / ملغي' };
  }
  if (statusKey === 'warehouse') {
    return { kind: 'drop', emoji: '🏪', color: '#F59E0B', title: 'بيك أب / بالمخزن' };
  }
  return { kind: 'badge', emoji: '🏁', color: '#64748B', title: 'متابعة الحالة' };
}

export function createShipmentPinIcon(
  statusId: number,
  statusKey: Shipment['statusKey'],
  isLiveMode = false
): L.DivIcon {
  if (isLiveMode) {
    return createLiveCourierIcon(0);
  }

  const visual = getShipmentPinVisual(statusId, statusKey);

  if (visual.kind === 'drop') {
    return L.divIcon({
      className: '',
      iconSize: [38, 46],
      iconAnchor: [19, 40],
      popupAnchor: [0, -36],
      html: `
        <div class="ws-pin-drop-wrap">
          <div class="ws-pin-drop" style="background:${visual.color};">
            <span class="ws-pin-drop-emoji">${visual.emoji}</span>
          </div>
        </div>
      `,
    });
  }

  const bgStyle =
    visual.kind === 'partial'
      ? 'background:linear-gradient(135deg,#108981 50%,#F59E0B 50%);'
      : `background:${visual.color};`;

  return L.divIcon({
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -18],
    html: `
      <div class="ws-pin-badge" style="${bgStyle}">
        <span>${visual.emoji}</span>
      </div>
    `,
  });
}

export function createClusterCapsuleIcon(count: number): L.DivIcon {
  return L.divIcon({
    className: '',
    iconSize: [64, 32],
    iconAnchor: [32, 16],
    html: `
      <div class="ws-cluster-capsule" dir="rtl">
        <span>📦</span>
        <span>${count}</span>
      </div>
    `,
  });
}

export function createPickerPinIcon(confirmed = false): L.DivIcon {
  const color = confirmed ? '#108981' : '#2563EB';
  const emoji = confirmed ? '✅' : '📍';
  return L.divIcon({
    className: '',
    iconSize: [38, 46],
    iconAnchor: [19, 40],
    popupAnchor: [0, -36],
    html: `
      <div class="ws-pin-drop-wrap">
        <div class="ws-pin-drop" style="background:${color};">
          <span class="ws-pin-drop-emoji">${emoji}</span>
        </div>
      </div>
    `,
  });
}
