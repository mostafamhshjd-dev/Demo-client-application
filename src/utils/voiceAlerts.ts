import { QueueStrategy, TextToSpeech } from '@capacitor-community/text-to-speech';
import { isNativeCapacitorPlatform } from '../hooks/usePWAInstall';

const VOICE_ALERTS_KEY = 'webstack_client_voice_alerts_enabled';
const DEDUPE_COOLDOWN_MS = 60_000;
const recentAlertTimestamps = new Map<string, number>();

export type MerchantVoiceAlertKind =
  | 'accepted'
  | 'delivered'
  | 'pending_return'
  | 'test';

export const VOICE_ALERT_MESSAGES: Record<MerchantVoiceAlertKind, string> = {
  accepted: 'تم قبول طلبك والمندوب في الطريق للاستلام',
  delivered: 'تم تسليم الشحنة بنجاح',
  pending_return: 'لديك مرتجع بانتظار تأكيد الاستلام',
  test: 'مرحباً بك، التنبيهات الصوتية مفعلة وتعمل بوضوح',
};

export function isVoiceAlertsEnabled(): boolean {
  try {
    const raw = localStorage.getItem(VOICE_ALERTS_KEY);
    if (raw === null) return true;
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function setVoiceAlertsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(VOICE_ALERTS_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function playLoudAlertChime(kind: MerchantVoiceAlertKind = 'accepted'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const pattern: Array<{ freq: number; start: number; dur: number; gain: number }> =
      kind === 'pending_return'
        ? [
            { freq: 987.77, start: 0.0, dur: 0.16, gain: 0.55 },
            { freq: 783.99, start: 0.18, dur: 0.16, gain: 0.55 },
            { freq: 1046.5, start: 0.36, dur: 0.28, gain: 0.65 },
          ]
        : kind === 'delivered'
        ? [
            { freq: 783.99, start: 0.0, dur: 0.14, gain: 0.5 },
            { freq: 987.77, start: 0.15, dur: 0.14, gain: 0.55 },
            { freq: 1318.51, start: 0.3, dur: 0.3, gain: 0.6 },
          ]
        : [
            { freq: 880, start: 0.0, dur: 0.14, gain: 0.55 },
            { freq: 1174.66, start: 0.16, dur: 0.14, gain: 0.6 },
            { freq: 1318.51, start: 0.32, dur: 0.28, gain: 0.65 },
          ];

    const now = ctx.currentTime;
    pattern.forEach(({ freq, start, dur, gain }) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = kind === 'pending_return' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      g.gain.setValueAtTime(0.001, now + start);
      g.gain.exponentialRampToValueAtTime(gain, now + start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.03);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // ignore audio synthesis failures
  }
}

export function triggerStrongVibration(kind: MerchantVoiceAlertKind = 'accepted'): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
      return;
    }
    const pattern =
      kind === 'pending_return'
        ? [300, 110, 300, 110, 420]
        : [220, 100, 220, 100, 320];
    navigator.vibrate(pattern);
  } catch {
    // ignore vibration errors
  }
}

function speakWithWebSpeech(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ar-EG';
    utterance.rate = 0.98;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    const voices = synth.getVoices();
    const arabicVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('ar-eg')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('ar'));
    if (arabicVoice) {
      utterance.voice = arabicVoice;
      utterance.lang = arabicVoice.lang;
    }

    synth.speak(utterance);
  } catch {
    // ignore speech synthesis failures
  }
}

export async function speakArabicText(text: string): Promise<void> {
  const clean = text.trim();
  if (!clean) return;

  if (isNativeCapacitorPlatform()) {
    try {
      await TextToSpeech.stop().catch(() => {});
      await TextToSpeech.speak({
        text: clean,
        lang: 'ar-EG',
        rate: 0.98,
        pitch: 1.0,
        volume: 1.0,
        queueStrategy: QueueStrategy.Flush,
      });
      return;
    } catch {
      // fallback to ar then browser Web Speech API
      try {
        await TextToSpeech.speak({
          text: clean,
          lang: 'ar',
          rate: 0.98,
          pitch: 1.0,
          volume: 1.0,
          queueStrategy: QueueStrategy.Flush,
        });
        return;
      } catch {
        // fallback below
      }
    }
  }

  speakWithWebSpeech(clean);
}

export function announceMerchantAlert(options: {
  message?: string;
  kind?: MerchantVoiceAlertKind;
  dedupeKey?: string;
  force?: boolean;
}): boolean {
  const kind = options.kind ?? 'accepted';
  const message = (options.message || VOICE_ALERT_MESSAGES[kind]).trim();
  if (!message) return false;

  if (!options.force && !isVoiceAlertsEnabled()) {
    return false;
  }

  if (options.dedupeKey && !options.force) {
    const now = Date.now();
    const prev = recentAlertTimestamps.get(options.dedupeKey);
    if (prev && now - prev < DEDUPE_COOLDOWN_MS) {
      return false;
    }
    recentAlertTimestamps.set(options.dedupeKey, now);
    if (recentAlertTimestamps.size > 100) {
      for (const [k, ts] of recentAlertTimestamps.entries()) {
        if (now - ts > DEDUPE_COOLDOWN_MS) {
          recentAlertTimestamps.delete(k);
        }
      }
    }
  }

  playLoudAlertChime(kind);
  triggerStrongVibration(kind);

  window.setTimeout(() => {
    void speakArabicText(message);
  }, 380);

  return true;
}
