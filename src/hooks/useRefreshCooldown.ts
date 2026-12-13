import { useCallback, useEffect, useRef, useState } from 'react';
import { MANUAL_REFRESH_COOLDOWN_MS } from '../config/polling';

export function useRefreshCooldown(cooldownMs = MANUAL_REFRESH_COOLDOWN_MS) {
  const [cooldownLeftMs, setCooldownLeftMs] = useState(0);
  const lastTriggeredAtRef = useRef<number>(0);

  useEffect(() => {
    if (cooldownLeftMs <= 0) return;

    const timerId = window.setTimeout(() => {
      const elapsed = Date.now() - lastTriggeredAtRef.current;
      const remaining = Math.max(0, cooldownMs - elapsed);
      setCooldownLeftMs(remaining);
    }, 250);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [cooldownLeftMs, cooldownMs]);

  const runWithCooldown = useCallback(
    (action: () => void | Promise<void>): boolean => {
      const now = Date.now();
      const elapsed = now - lastTriggeredAtRef.current;
      if (elapsed < cooldownMs) {
        setCooldownLeftMs(cooldownMs - elapsed);
        return false;
      }
      lastTriggeredAtRef.current = now;
      setCooldownLeftMs(cooldownMs);
      void action();
      return true;
    },
    [cooldownMs]
  );

  const cooldownSeconds = Math.ceil(cooldownLeftMs / 1000);
  const isCoolingDown = cooldownLeftMs > 0;

  return {
    isCoolingDown,
    cooldownSeconds,
    runWithCooldown,
  };
}
