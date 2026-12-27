/**
 * مدة التحديث التلقائي للـ API بالثواني (لخريطة تتبع الشحنات وشاشة التتبع وقائمة الشحنات).
 * القيمة الحالية (60 ثانية) لتخفيف الضغط على قاعدة البيانات في الاستضافة المجانية.
 * عند النقل إلى VPS: غيّر الرقم أدناه إلى 15 فقط.
 */
export const CLIENT_POLL_SECONDS = 60; // غيّر إلى 15 عند النقل إلى VPS

export const CLIENT_POLL_MS = CLIENT_POLL_SECONDS * 1000;

/** مدة التحديث التلقائي لشاشة التتبع المباشر في وضع single_map أثناء الحالات النشطة */
export const SINGLE_MAP_LIVE_POLL_SECONDS = 12;

export const SINGLE_MAP_LIVE_POLL_MS = SINGLE_MAP_LIVE_POLL_SECONDS * 1000;

/** مدة الحماية (Cooldown) بين طلبات التحديث اليدوي بالمللي ثانية */
export const MANUAL_REFRESH_COOLDOWN_MS = 3000;
