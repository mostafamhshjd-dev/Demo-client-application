import React, { useEffect, useRef } from 'react';
import { CLIENT_POLL_MS } from '../config/polling';

interface UseVisibilityPollingOptions {
  enabled: boolean;
  onPoll: () => void | Promise<void>;
  lastFetchAtRef: React.MutableRefObject<number>;
  intervalMs?: number;
}

/**
 * يدير التحديث التلقائي مع إيقاف أي setInterval تماماً عند وجود التطبيق في الخلفية
 * (document.hidden === true)، وإجراء تحديث واحد عند العودة إذا مرّت مدة التحديث.
 */
export function useVisibilityPolling({
  enabled,
  onPoll,
  lastFetchAtRef,
  intervalMs = CLIENT_POLL_MS,
}: UseVisibilityPollingOptions) {
  const onPollRef = useRef(onPoll);
  onPollRef.current = onPoll;

  useEffect(() => {
    if (!enabled) return;

    let intervalId: number | null = null;
    let resumeTimeoutId: number | null = null;

    const clearTimers = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
      if (resumeTimeoutId !== null) {
        window.clearTimeout(resumeTimeoutId);
        resumeTimeoutId = null;
      }
    };

    const startInterval = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
      intervalId = window.setInterval(() => {
        if (!document.hidden) {
          void onPollRef.current();
        }
      }, intervalMs);
    };

    const startPollingSchedule = () => {
      clearTimers();
      if (document.hidden) return;

      const lastFetch = lastFetchAtRef.current || 0;
      const elapsed = Date.now() - lastFetch;

      if (lastFetch > 0 && elapsed >= intervalMs) {
        void onPollRef.current();
        startInterval();
      } else {
        const remaining = lastFetch > 0 ? Math.max(0, intervalMs - elapsed) : intervalMs;
        resumeTimeoutId = window.setTimeout(() => {
          resumeTimeoutId = null;
          if (!document.hidden) {
            void onPollRef.current();
            startInterval();
          }
        }, remaining);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearTimers();
      } else {
        startPollingSchedule();
      }
    };

    startPollingSchedule();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearTimers();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enabled, intervalMs, lastFetchAtRef]);
}
