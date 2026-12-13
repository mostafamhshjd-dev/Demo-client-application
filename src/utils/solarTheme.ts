const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export interface SolarThemeState {
  isNight: boolean;
  label: string;
}

/**
 * Computes whether the sun is below the horizon at the given date and coordinates
 * using standard NOAA solar declination & hour angle equations.
 */
export function isSolarNight(
  date: Date = new Date(),
  lat = 30.0444,
  lng = 31.2357
): boolean {
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
  const currentUtc = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate()
  );
  const dayOfYear = Math.floor((currentUtc - startOfYear) / 86400000) + 1;

  const utcHours =
    date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcHours - 12) / 24);

  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const latRad = lat * RAD;
  const cosHa =
    Math.cos(90.833 * RAD) / (Math.cos(latRad) * Math.cos(decl)) -
    Math.tan(latRad) * Math.tan(decl);

  if (cosHa > 1) return true; // polar night
  if (cosHa < -1) return false; // midnight sun

  const haDeg = Math.acos(cosHa) * DEG;
  const solarNoonMin = 720 - 4 * lng - eqTime;
  const sunriseMin = solarNoonMin - 4 * haDeg;
  const sunsetMin = solarNoonMin + 4 * haDeg;

  const nowUtcMin = utcHours * 60;
  const isDay =
    (nowUtcMin >= sunriseMin && nowUtcMin < sunsetMin) ||
    (nowUtcMin + 1440 >= sunriseMin && nowUtcMin + 1440 < sunsetMin) ||
    (nowUtcMin - 1440 >= sunriseMin && nowUtcMin - 1440 < sunsetMin);

  return !isDay;
}

export function getSolarThemeState(lat = 30.0444, lng = 31.2357): SolarThemeState {
  const night = isSolarNight(new Date(), lat, lng);
  return {
    isNight: night,
    label: night ? '🌙 ليل تلقائي' : '☀️ نهار تلقائي',
  };
}
