import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import type { PluginListenerHandle } from '@capacitor/core';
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
  // Apply digit words twice in case two words are adjacent
  for (let pass = 0; pass < 2; pass += 1) {
    SPOKEN_DIGIT_WORDS.forEach(([regex, digit]) => {
      working = working.replace(regex, digit);
    });
  }
  const digits = working.replace(/\D+/g, '');
  if (!digits) return '';
  // Normalize 00201xxxxxxxxx -> 01xxxxxxxxx for convenience
  if (digits.startsWith('00201') && digits.length >= 14) {
    return '0' + digits.slice(4);
  }
  if (digits.startsWith('201') && digits.length === 12) {
    return '0' + digits.slice(2);
  }
  return digits;
}

export function normalizeSpokenNumber(raw: string): string {
  let normalized = normalizeDigits(raw || '')
    .replace(/[,،]/g, '')
    .replace(/(?:جنيه|جنية|ج\.م|مصري|ريال|درهم|دولار|فقط|لا غير|تقريبا|تقريباً|حوالي)/gi, ' ')
    .trim();

  if (!normalized) return '';

  // Direct numeric match first (handles "350", "350.00", "1250 ج")
  const directMatch = normalized.match(/\d+(?:\.\d+)?/);
  if (directMatch) {
    const num = Math.round(parseFloat(directMatch[0]));
    if (Number.isFinite(num) && num >= 0) {
      return String(num);
    }
  }

  // Fallback: parse common spoken Arabic number words (e.g. "مية وخمسين", "ألفين ومية")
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
}

interface VoiceGlobalState {
  listeningField: string | null;
  lastError: string | null;
  permissionDenied: VoicePermissionDeniedInfo | null;
  interimText: string;
}

let globalState: VoiceGlobalState = {
  listeningField: null,
  lastError: null,
  permissionDenied: null,
  interimText: '',
};

const listeners = new Set<() => void>();
let activeWebRec: SpeechRecognitionLike | null = null;
let activeNativeHandles: PluginListenerHandle[] = [];
let activeSessionId = 0;

function emit() {
  listeners.forEach((fn) => fn());
}

function updateGlobalState(patch: Partial<VoiceGlobalState>) {
  globalState = { ...globalState, ...patch };
  emit();
}

export function dismissVoicePermissionDialog(): void {
  updateGlobalState({ permissionDenied: null });
}

export function clearVoiceError(): void {
  updateGlobalState({ lastError: null });
}

async function cleanupNativeListeners(): Promise<void> {
  const handles = activeNativeHandles;
  activeNativeHandles = [];
  for (const h of handles) {
    try {
      await h.remove();
    } catch {
      // ignore
    }
  }
}

export async function stopGlobalVoiceListening(): Promise<void> {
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

  if (isNativeCapacitorPlatform()) {
    try {
      await SpeechRecognition.stop();
    } catch {
      // ignore if not started
    }
    await cleanupNativeListeners();
  }

  if (globalState.listeningField !== null || globalState.interimText !== '') {
    updateGlobalState({ listeningField: null, interimText: '' });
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

  if (globalState.listeningField === fieldKey) {
    await stopGlobalVoiceListening();
    return;
  }

  await stopGlobalVoiceListening();
  const sessionId = ++activeSessionId;

  const notifyError = (msg: string) => {
    updateGlobalState({ lastError: msg });
    onError?.(msg);
  };

  // 1) Native Android / iOS via @capacitor-community/speech-recognition
  if (isNativeCapacitorPlatform()) {
    try {
      const avail = await SpeechRecognition.available();
      if (!avail?.available) {
        notifyError(
          'خدمة التعرف الصوتي غير متاحة على هذا الجهاز (تأكد من تفعيل خدمات Google الصوتية)'
        );
        return;
      }

      let perm = await SpeechRecognition.checkPermissions();
      if (perm.speechRecognition !== 'granted') {
        perm = await SpeechRecognition.requestPermissions();
      }

      if (perm.speechRecognition !== 'granted') {
        updateGlobalState({
          listeningField: null,
          interimText: '',
          permissionDenied: {
            isNative: true,
            message:
              'تم رفض صلاحية الميكروفون. لاستخدام الإملاء الصوتي، يرجى فتح إعدادات التطبيق وتفعيل إذن الميكروفون ثم المحاولة مرة أخرى.',
          },
        });
        return;
      }

      if (sessionId !== activeSessionId) return;

      updateGlobalState({ listeningField: fieldKey, interimText: '', lastError: null, permissionDenied: null });

      let receivedAny = false;
      const partialHandle = await SpeechRecognition.addListener('partialResults', (data) => {
        if (sessionId !== activeSessionId) return;
        const first = data?.matches?.find((m) => Boolean(m && m.trim()))?.trim();
        if (first) {
          receivedAny = true;
          updateGlobalState({ interimText: first });
          onTranscript(first);
        }
      });

      const stateHandle = await SpeechRecognition.addListener('listeningState', (data) => {
        if (sessionId !== activeSessionId) return;
        if (data?.status === 'stopped') {
          void cleanupNativeListeners();
          updateGlobalState({ listeningField: null, interimText: '' });
        }
      });

      activeNativeHandles = [partialHandle, stateHandle];

      try {
        const result = await SpeechRecognition.start({
          language: lang,
          maxResults: 3,
          prompt,
          partialResults: true,
          popup: false,
        });
        if (sessionId !== activeSessionId) return;
        const match = result?.matches?.find((m) => Boolean(m && m.trim()))?.trim();
        if (match && !receivedAny) {
          onTranscript(match);
        }
      } catch (startErr) {
        if (sessionId !== activeSessionId) return;
        const errMsg = startErr instanceof Error ? startErr.message.toLowerCase() : String(startErr).toLowerCase();
        if (errMsg.includes('permission') || errMsg.includes('denied')) {
          await cleanupNativeListeners();
          updateGlobalState({
            listeningField: null,
            interimText: '',
            permissionDenied: {
              isNative: true,
              message:
                'يرجى السماح بصلاحية الميكروفون من إعدادات التطبيق لاستخدام الإملاء الصوتي.',
            },
          });
          return;
        }
        // Fallback: try Android popup speech dialog if inline recognizer fails on OEM devices
        try {
          const popupRes = await SpeechRecognition.start({
            language: lang,
            maxResults: 3,
            prompt,
            partialResults: false,
            popup: true,
          });
          if (sessionId !== activeSessionId) return;
          const match = popupRes?.matches?.find((m) => Boolean(m && m.trim()))?.trim();
          if (match) {
            onTranscript(match);
          }
          await cleanupNativeListeners();
          updateGlobalState({ listeningField: null, interimText: '' });
        } catch {
          await cleanupNativeListeners();
          updateGlobalState({ listeningField: null, interimText: '' });
          notifyError('تعذر تشغيل الإملاء الصوتي — تأكد من وضوح الصوت أو اتصال الإنترنت');
        }
      }
      return;
    } catch {
      await cleanupNativeListeners();
      updateGlobalState({ listeningField: null, interimText: '' });
      notifyError('تعذر طلب صلاحية الميكروفون أو بدء التعرف الصوتي');
      return;
    }
  }

  // 2) Web Browser Fallback via SpeechRecognition / webkitSpeechRecognition
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    notifyError('المتصفح الحالي لا يدعم الإملاء الصوتي المباشر — يمكنك التحدث داخل تطبيق أندرويد');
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
      if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
        updateGlobalState({
          listeningField: null,
          interimText: '',
          permissionDenied: {
            isNative: false,
            message:
              'يرجى السماح بصلاحية الميكروفون من إعدادات المتصفح (أيقونة القفل بجانب العنوان) لتفعيل الإملاء الصوتي.',
          },
        });
      } else if (errCode === 'no-speech') {
        notifyError('لم يتم التقاط صوت واضح — حاول مرة أخرى');
        updateGlobalState({ listeningField: null, interimText: '' });
      } else if (errCode && errCode !== 'aborted') {
        notifyError('تعذر تشغيل الإملاء الصوتي حالياً');
        updateGlobalState({ listeningField: null, interimText: '' });
      } else {
        updateGlobalState({ listeningField: null, interimText: '' });
      }
      activeWebRec = null;
    };

    rec.onend = () => {
      if (sessionId !== activeSessionId) return;
      activeWebRec = null;
      updateGlobalState({ listeningField: null, interimText: '' });
    };

    activeWebRec = rec;
    updateGlobalState({ listeningField: fieldKey, interimText: '', lastError: null, permissionDenied: null });
    rec.start();
  } catch {
    activeWebRec = null;
    updateGlobalState({ listeningField: null, interimText: '' });
    notifyError('تعذر بدء تسجيل الصوت');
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
    void stopGlobalVoiceListening();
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
    listeningField: state.listeningField,
    interimText: state.interimText,
    permissionDenied: state.permissionDenied,
    toggleListening,
    stopListening,
    dismissPermissionDialog: dismissVoicePermissionDialog,
    openAppSettings: openAppPermissionSettings,
  };
}
