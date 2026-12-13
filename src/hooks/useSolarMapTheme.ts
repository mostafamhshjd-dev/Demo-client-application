import { useEffect, useState } from 'react';
import { getSolarThemeState, SolarThemeState } from '../utils/solarTheme';

/**
 * Tracks actual sunrise/sunset day/night state every 60 seconds,
 * completely independent from the app's light/dark theme toggle.
 */
export function useSolarMapTheme(lat = 30.0444, lng = 31.2357): SolarThemeState {
  const [solarState, setSolarState] = useState<SolarThemeState>(() =>
    getSolarThemeState(lat, lng)
  );

  useEffect(() => {
    setSolarState(getSolarThemeState(lat, lng));
    let timerId: number | null = null;

    const startTimer = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
      if (!document.hidden) {
        timerId = window.setInterval(() => {
          setSolarState(getSolarThemeState(lat, lng));
        }, 60_000);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
      } else {
        setSolarState(getSolarThemeState(lat, lng));
        startTimer();
      }
    };

    startTimer();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [lat, lng]);

  return solarState;
}
