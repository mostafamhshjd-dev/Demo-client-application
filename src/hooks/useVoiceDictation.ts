import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { useCallback, useEffect, useState } from 'react';
import { isNativeCapacitorPlatform } from './usePWAInstall';
import { normalizeDigits } from '../utils/whatsappParser';

export type VoiceInputMode = 'text' | 'phone' | 'number';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

const SPOKEN_DIGIT_WORDS: Array<[RegExp, string]> = [
  [/(?:^|\s)(?:زيرو|صفر|zero)(?=\s|$)/gi, ' 0 '],
  [/(?:^|\s)(?:واحد|one)(?=\s|$)/gi, ' 1 '],
  [/(?:^|\s)(?:اتنين|إثنين|اثنين|تنين|two)(?=\s|$)/gi, ' 2 '],
  [/(?:^|\s)(?:تلاتة|تلاته|ثلاثة|ثلاثه|three)(?=\s|$)/gi, ' 3 '],
  [/(?:^|\s)(?:أربعة|أربعه|اربعة|اربعه|four)(?=\s|$)/gi, ' 4 '],
  [/(?:^|\s)(?:خمسة|خمسه|five)(?=\s|$)/gi, ' 5 '],
  [/(?:^|\s)(?:ستة|سته|six)(?=\s|$)/gi, ' 6 '],
  [/(?:^|\s)(?:سبعة|سبعه|seven)(?=\s|$)/gi, ' 7 '],
  [/(?:^|\s)(?:تمانية|تمانيه|ثمانية|ثمانيه|eight)(?=\s|$)/gi, ' 8 '],
  [/(?:^|\s)(?:تسعة|تسعه|nine)(?=\s|$)/gi, ' 9 '],
];

const ARABIC_WORD_VALUES: Record<string, number> = {
  صفر: 0,
  زيرو: 0,
  واحد: 1,
  واحده: 1,
  اتنين: 2,
  اثنين: 2,
  تنين: 2,
  تلاته: 3,
  ثلاثه: 3,
  اربعه: 4,
  خمسه: 5,
  سته: 6,
  سبعه: 7,
  تمانيه: 8,
  ثمانيه: 8,
  تسعه: 9,
  عشره: 10,
  احداشر: 11,
  حداشر: 11,
  اتناشر: 12,
  اثناشر: 12,
  تلتاشر: 13,
  ثلاثتاشر: 13,
  اربعتاشر: 14,
  خمستاشر: 15,
  ستاشر: 16,
  سبعتاشر: 17,
  تمنتاشر: 18,
  ثمنتاشر: 18,
  تسعتاشر: 19,
  عشرين: 20,
  تلاتين: 30,
  ثلاثين: 30,
  اربعين: 40,
  خمسين: 50,
  ستين: 60,
  سبعين: 70,
  تمانين: 80,
  ثمانين: 80,
  تسعين: 90,
  ميه: 100,
  مائه: 100,
  مئتين: 200,
  ميتين: 200,
  مائتين: 200,
  تلاتميه: 300,
  ثلاثميه: 300,
  ثلاثمائه: 300,
  تلتميه: 300,
  اربعميه: 400,
  اربعمائه: 400,
  خمسميه: 500,
  خمسمائه: 500,
  ستميه: 600,
  ستمائه: 600,
  سبعميه: 700,
  سبعمائه: 700,
  تمنميه: 800,
  ثمانميه: 800,
  ثمانمائه: 800,
  تسعميه: 900,
  تسعمائه: 900,
};

function normalizeWordForNumber(word: string): string {
  return normalizeDigits(word)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/^و(?=.{2,})/, '')
    .trim();
}

export function normalizeSpokenPhone(raw: string): string {
  let working = normalizeDigits(raw || '');
  for (let pass = 0; pass < 2; pass += 1) {
    SPOKEN_DIGIT_WORDS.forEach(([regex, digit]) => {
      working = working.replace(regex, digit);
    });
  }
  const digits = working.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('00201') && digits.length >= 14) {
    return '0' + digits.slice(4);
  }
  if (digits.startsWith('201') && digits.length === 12) {
    return '0' + digits.slice(2);
  }
  return digits;
}

export function normalizeSpokenNumber(raw: string): string {
  const normalized = normalizeDigits(raw || '')
    .replace(/[,،]/g, '')
    .replace(/(?:جنيه|جنية|ج\.م|مصري|ريال|درهم|دولار|فقط|لا غير|تقريبا|تقريباً|حوالي)/gi, ' ')
    .trim();

  if (!normalized) return '';

  const directMatch = normalized.match(/\d+(?:\.\d+)?/);
  if (directMatch) {
    const num = Math.round(parseFloat(directMatch[0]));
    if (Number.isFinite(num) && num >= 0) {
      return String(num);
    }
  }

  const tokens = normalized
    .split(/\s+/)
    .map(normalizeWordForNumber)
    .filter(Boolean);

  let total = 0;
  let current = 0;
  let matched = false;

  for (const tok of tokens) {
    if (tok === 'الف') {
      current = current === 0 ? 1 : current;
      total += current * 1000;
      current = 0;
      matched = true;
    } else if (tok === 'الفين') {
      total += 2000;
      current = 0;
      matched = true;
    } else if (tok === 'الاف') {
      if (current > 0) {
        total += current * 1000;
        current = 0;
        matched = true;
      }
    } else if (tok === 'ميه' || tok === 'مائه') {
      current = current > 0 && current < 10 ? current * 100 : current + 100;
      matched = true;
    } else if (tok in ARABIC_WORD_VALUES) {
      current += ARABIC_WORD_VALUES[tok];
      matched = true;
    }
  }

  if (matched) {
    return String(Math.round(total + current));
  }

  return '';
}

export function formatSpokenTranscript(raw: string, mode: VoiceInputMode = 'text'): string {
  if (mode === 'phone') return normalizeSpokenPhone(raw);
  if (mode === 'number') return normalizeSpokenNumber(raw);
  return (raw || '').replace(/\s+/g, ' ').trim();
}

export function canOpenNativeAppSettings(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    AndroidBridge?: { openAppSettings?: () => void };
    Capacitor?: {
      Plugins?: {
        NativeSettings?: {
          openAndroid?: (opts: { option: string }) => Promise<unknown>;
        };
      };
    };
  };
  return Boolean(
    typeof win.AndroidBridge?.openAppSettings === 'function' ||
      typeof win.Capacitor?.Plugins?.NativeSettings?.openAndroid === 'function'
  );
}

export function openAppPermissionSettings(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    AndroidBridge?: { openAppSettings?: () => void };
    Capacitor?: {
      Plugins?: {
        NativeSettings?: {
          openAndroid?: (opts: { option: string }) => Promise<unknown>;
        };
      };
    };
  };
  try {
    if (typeof win.AndroidBridge?.openAppSettings === 'function') {
      win.AndroidBridge.openAppSettings();
      return true;
    }
    if (typeof win.Capacitor?.Plugins?.NativeSettings?.openAndroid === 'function') {
      void win.Capacitor.Plugins.NativeSettings.openAndroid({ option: 'application_details' });
      return true;
    }
  } catch {
    // ignore errors
  }
  return false;
}

// ---------------------------------------------------------------------------
// Global shared dictation controller (one active mic across all tabs/modals)
// ---------------------------------------------------------------------------

export interface VoicePermissionDeniedInfo {
  isNative: boolean;
  message: string;
  detail?: string;
}

export interface VoiceErrorBannerInfo {
  message: string;
  detail?: string;
  isPermissionError?: boolean;
  isNative?: boolean;
}

interface VoiceGlobalState {
  openingField: string | null;
  listeningField: string | null;
  errorBanner: VoiceErrorBannerInfo | null;
  permissionDenied: VoicePermissionDeniedInfo | null;
  interimText: string;
}

let globalState: VoiceGlobalState = {
  openingField: null,
  listeningField: null,
  errorBanner: null,
  permissionDenied: null,
  interimText: '',
};

const listeners = new Set<() => void>();
let activeWebRec: SpeechRecognitionLike | null = null;
let nativePopupActive = false;
let activeSessionId = 0;
let lastOptions: StartVoiceOptions | null = null;
let errorAutoDismissTimer: number | null = null;

function emit() {
  listeners.forEach((fn) => fn());
}

function updateGlobalState(patch: Partial<VoiceGlobalState>) {
  globalState = { ...globalState, ...patch };
  emit();
}

function clearErrorTimer() {
  if (errorAutoDismissTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(errorAutoDismissTimer);
    errorAutoDismissTimer = null;
  }
}

function extractErrorText(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err.trim();
  if (err instanceof Error) return (err.message || err.name || '').trim();
  if (typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const raw = rec.message ?? rec.error ?? rec.errorMessage ?? rec.code;
    if (typeof raw === 'string' || typeof raw === 'number') return String(raw).trim();
  }
  return String(err).trim();
}

function showTopError(info: VoiceErrorBannerInfo) {
  clearErrorTimer();
  updateGlobalState({
    openingField: null,
    listeningField: null,
    interimText: '',
    errorBanner: info,
  });
  if (typeof window !== 'undefined' && !info.isPermissionError) {
    errorAutoDismissTimer = window.setTimeout(() => {
      updateGlobalState({ errorBanner: null });
      errorAutoDismissTimer = null;
    }, 9000);
  }
}

export function dismissVoiceErrorBanner(): void {
  clearErrorTimer();
  updateGlobalState({ errorBanner: null });
}

export function dismissVoicePermissionDialog(): void {
  updateGlobalState({ permissionDenied: null });
}

export function retryLastVoiceAction(): void {
  const opts = lastOptions;
  dismissVoiceErrorBanner();
  dismissVoicePermissionDialog();
  if (opts) {
    void toggleGlobalVoiceListening(opts);
  }
}

export function stopGlobalVoiceListening(): void {
  activeSessionId += 1;

  if (activeWebRec) {
    const rec = activeWebRec;
    activeWebRec = null;
    try {
      rec.stop();
    } catch {
      // ignore
    }
  }

  // IMPORTANT: Do NOT `await SpeechRecognition.stop()`!
  // On @capacitor-community/speech-recognition Android Java, stop() never calls call.resolve(),
  // so awaiting it causes an infinite deadlock that freezes the button permanently.
  if (isNativeCapacitorPlatform() && nativePopupActive) {
    nativePopupActive = false;
    try {
      void SpeechRecognition.stop().catch(() => {});
    } catch {
      // ignore
    }
  }

  if (
    globalState.openingField !== null ||
    globalState.listeningField !== null ||
    globalState.interimText !== ''
  ) {
    updateGlobalState({ openingField: null, listeningField: null, interimText: '' });
  }
}

export interface StartVoiceOptions {
  fieldKey: string;
  onTranscript: (text: string) => void;
  lang?: string;
  prompt?: string;
  onError?: (message: string) => void;
}

export async function toggleGlobalVoiceListening(options: StartVoiceOptions): Promise<void> {
  const { fieldKey, onTranscript, lang = 'ar-EG', prompt = 'تحدث الآن...', onError } = options;
  lastOptions = options;

  // Immediate tactile feedback so user knows the tap registered
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(35);
    }
  } catch {
    // ignore vibration failures
  }

  if (globalState.listeningField === fieldKey || globalState.openingField === fieldKey) {
    stopGlobalVoiceListening();
    return;
  }

  stopGlobalVoiceListening();
  dismissVoiceErrorBanner();
  const sessionId = ++activeSessionId;

  const notifyError = (message: string, detail?: string, isPermissionError = false, isNative = false) => {
    showTopError({ message, detail, isPermissionError, isNative });
    onError?.(detail ? `${message} (${detail})` : message);
  };

  // 1) Native Android / iOS via direct @capacitor-community/speech-recognition import
  if (isNativeCapacitorPlatform()) {
    updateGlobalState({
      openingField: fieldKey,
      listeningField: null,
      interimText: '',
      permissionDenied: null,
      errorBanner: null,
    });

    try {
      // Step 1: Check and request RECORD_AUDIO permission explicitly on tap
      let permState: string | undefined;
      try {
        const current = await SpeechRecognition.checkPermissions();
        permState = current?.speechRecognition;
      } catch (permCheckErr) {
        const checkMsg = extractErrorText(permCheckErr);
        notifyError(
          'تعذر فحص صلاحية الميكروفون على هذا الجهاز',
          checkMsg || undefined,
          false,
          true
        );
        return;
      }

      if (sessionId !== activeSessionId) return;

      if (permState !== 'granted') {
        try {
          const requested = await SpeechRecognition.requestPermissions();
          permState = requested?.speechRecognition;
        } catch (permReqErr) {
          const reqMsg = extractErrorText(permReqErr);
          updateGlobalState({
            openingField: null,
            listeningField: null,
            permissionDenied: {
              isNative: true,
              message:
                'تعذر طلب صلاحية الميكروفون تلقائياً. افتح إعدادات التطبيق وفعّل إذن الميكروفون ثم أعد المحاولة.',
              detail: reqMsg || undefined,
            },
          });
          notifyError(
            'صلاحية الميكروفون مطلوبة للإملاء الصوتي',
            reqMsg || undefined,
            true,
            true
          );
          return;
        }
      }

      if (sessionId !== activeSessionId) return;

      if (permState !== 'granted') {
        updateGlobalState({
          openingField: null,
          listeningField: null,
          interimText: '',
          permissionDenied: {
            isNative: true,
            message:
              'تم رفض صلاحية الميكروفون. لاستخدام الإملاء الصوتي، افتح إعدادات التطبيق وفعّل إذن الميكروفون ثم عد للمحاولة.',
          },
        });
        notifyError(
          'تم رفض صلاحية الميكروفون — افتح إعدادات التطبيق لتفعيلها',
          undefined,
          true,
          true
        );
        return;
      }

      // Step 2: Launch Google's official speech popup directly (do NOT gate silently behind available()).
      // popup: true + partialResults: false shows Google's mic dialog with beep & waveform on all Android OEMs.
      updateGlobalState({
        openingField: null,
        listeningField: fieldKey,
        interimText: 'جاري فتح نافذة الميكروفون...',
      });
      nativePopupActive = true;

      const result = await SpeechRecognition.start({
        language: lang,
        maxResults: 3,
        prompt,
        partialResults: false,
        popup: true,
      });

      nativePopupActive = false;
      if (sessionId !== activeSessionId) return;

      const match = result?.matches?.find((m) => Boolean(m && m.trim()))?.trim();
      updateGlobalState({ openingField: null, listeningField: null, interimText: '' });

      if (match) {
        onTranscript(match);
      } else {
        notifyError('لم يتم التقاط صوت واضح — اضغط إعادة المحاولة وتحدث بالقرب من الميكروفون', undefined, false, true);
      }
      return;
    } catch (startErr) {
      nativePopupActive = false;
      if (sessionId !== activeSessionId) return;

      const rawDetail = extractErrorText(startErr);
      const lower = rawDetail.toLowerCase();

      // Android Activity.RESULT_CANCELED === "0" (user closed popup intentionally)
      if (rawDetail === '0' || lower === 'canceled' || lower === 'cancelled' || lower.includes('user cancelled')) {
        updateGlobalState({ openingField: null, listeningField: null, interimText: '' });
        return;
      }

      if (lower.includes('permission') || lower.includes('denied') || lower.includes('missing')) {
        updateGlobalState({
          openingField: null,
          listeningField: null,
          interimText: '',
          permissionDenied: {
            isNative: true,
            message:
              'يرجى السماح بصلاحية الميكروفون من إعدادات التطبيق لتفعيل الإملاء الصوتي.',
            detail: rawDetail || undefined,
          },
        });
        notifyError('صلاحية الميكروفون مرفوضة أو ناقصة', rawDetail || undefined, true, true);
        return;
      }

      if (lower.includes('not available') || lower.includes('unavailable') || lower.includes('no activity')) {
        notifyError(
          'خدمة التعرف الصوتي من Google غير مفعلة أو غير مثبتة على هذا الهاتف. تأكد من تفعيل تطبيق Google / Speech Services.',
          rawDetail || undefined,
          false,
          true
        );
        return;
      }

      notifyError(
        'تعذر تشغيل الإملاء الصوتي على الهاتف — حاول مرة أخرى',
        rawDetail || undefined,
        false,
        true
      );
      return;
    }
  }

  // 2) Web Browser Fallback via SpeechRecognition / webkitSpeechRecognition
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    notifyError('المتصفح الحالي لا يدعم الإملاء الصوتي المباشر', undefined, false, false);
    return;
  }

  try {
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      if (sessionId !== activeSessionId) return;
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i += 1) {
        const alt = event.results[i]?.[0]?.transcript;
        if (alt && alt.trim()) parts.push(alt.trim());
      }
      const combined = parts.join(' ').trim();
      if (combined) {
        updateGlobalState({ interimText: combined });
        onTranscript(combined);
      }
    };

    rec.onerror = (ev) => {
      if (sessionId !== activeSessionId) return;
      const errCode = ev?.error || '';
      activeWebRec = null;
      if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
        updateGlobalState({
          openingField: null,
          listeningField: null,
          interimText: '',
          permissionDenied: {
            isNative: false,
            message:
              'يرجى السماح بصلاحية الميكروفون من إعدادات المتصفح (أيقونة القفل بجانب العنوان) لتفعيل الإملاء الصوتي.',
            detail: errCode,
          },
        });
        notifyError('تم رفض صلاحية الميكروفون في المتصفح', errCode, true, false);
      } else if (errCode === 'no-speech') {
        notifyError('لم يتم التقاط صوت واضح — حاول مرة أخرى', errCode, false, false);
      } else if (errCode && errCode !== 'aborted') {
        notifyError('تعذر تشغيل الإملاء الصوتي حالياً', errCode, false, false);
      } else {
        updateGlobalState({ openingField: null, listeningField: null, interimText: '' });
      }
    };

    rec.onend = () => {
      if (sessionId !== activeSessionId) return;
      activeWebRec = null;
      updateGlobalState({ openingField: null, listeningField: null, interimText: '' });
    };

    activeWebRec = rec;
    updateGlobalState({
      openingField: null,
      listeningField: fieldKey,
      interimText: '',
      errorBanner: null,
      permissionDenied: null,
    });
    rec.start();
  } catch (webErr) {
    activeWebRec = null;
    notifyError('تعذر بدء تسجيل الصوت', extractErrorText(webErr) || undefined, false, false);
  }
}

export function useGlobalVoiceState(): VoiceGlobalState {
  const [state, setState] = useState<VoiceGlobalState>(globalState);

  useEffect(() => {
    const onChange = () => setState(globalState);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  return state;
}

export function useVoiceDictation(onError?: (message: string) => void) {
  const state = useGlobalVoiceState();
  const [supported] = useState<boolean>(
    () => isNativeCapacitorPlatform() || Boolean(getSpeechRecognitionCtor())
  );

  const stopListening = useCallback(() => {
    stopGlobalVoiceListening();
  }, []);

  const toggleListening = useCallback(
    (fieldKey: string, onTranscript: (text: string) => void, lang = 'ar-EG') => {
      void toggleGlobalVoiceListening({
        fieldKey,
        onTranscript,
        lang,
        onError,
      });
    },
    [onError]
  );

  return {
    supported,
    openingField: state.openingField,
    listeningField: state.listeningField,
    interimText: state.interimText,
    errorBanner: state.errorBanner,
    permissionDenied: state.permissionDenied,
    toggleListening,
    stopListening,
    dismissErrorBanner: dismissVoiceErrorBanner,
    dismissPermissionDialog: dismissVoicePermissionDialog,
    retryLastVoiceAction,
    openAppSettings: openAppPermissionSettings,
  };
}
