import { useCallback, useEffect, useRef, useState } from 'react';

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

export function useVoiceDictation(onError?: (message: string) => void) {
  const [supported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [listeningField, setListeningField] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore if already stopped
    }
    recognitionRef.current = null;
    setListeningField(null);
  }, []);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore cleanup errors
      }
      recognitionRef.current = null;
    };
  }, []);

  const toggleListening = useCallback(
    (fieldKey: string, onTranscript: (text: string) => void, lang = 'ar-EG') => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        onError?.('المتصفح لا يدعم الإملاء الصوتي');
        return;
      }

      if (listeningField === fieldKey) {
        stopListening();
        return;
      }

      stopListening();

      try {
        const rec = new Ctor();
        rec.lang = lang;
        rec.continuous = false;
        rec.interimResults = false;
        rec.maxAlternatives = 1;

        rec.onresult = (event) => {
          const parts: string[] = [];
          for (let i = 0; i < event.results.length; i += 1) {
            const alt = event.results[i]?.[0]?.transcript;
            if (alt && alt.trim()) parts.push(alt.trim());
          }
          const combined = parts.join(' ').trim();
          if (combined) {
            onTranscript(combined);
          }
        };

        rec.onerror = (ev) => {
          const errCode = ev?.error || '';
          if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
            onError?.('يرجى السماح بصلاحية الميكروفون للاستفادة من الإملاء الصوتي');
          } else if (errCode === 'no-speech') {
            onError?.('لم يتم التقاط صوت واضح — حاول مرة أخرى');
          } else if (errCode && errCode !== 'aborted') {
            onError?.('تعذر تشغيل الإملاء الصوتي حالياً');
          }
          setListeningField(null);
          recognitionRef.current = null;
        };

        rec.onend = () => {
          setListeningField(null);
          recognitionRef.current = null;
        };

        recognitionRef.current = rec;
        setListeningField(fieldKey);
        rec.start();
      } catch {
        setListeningField(null);
        recognitionRef.current = null;
        onError?.('تعذر بدء تسجيل الصوت');
      }
    },
    [listeningField, onError, stopListening]
  );

  return {
    supported,
    listeningField,
    toggleListening,
    stopListening,
  };
}
