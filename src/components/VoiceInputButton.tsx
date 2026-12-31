import { Mic, MicOff, Settings, Square, X } from 'lucide-react';
import React, { useRef } from 'react';
import {
  canOpenNativeAppSettings,
  dismissVoicePermissionDialog,
  formatSpokenTranscript,
  openAppPermissionSettings,
  stopGlobalVoiceListening,
  toggleGlobalVoiceListening,
  useGlobalVoiceState,
  VoiceInputMode,
} from '../hooks/useVoiceDictation';

export interface VoiceInputButtonProps {
  fieldKey: string;
  value: string;
  onValueChange: (nextValue: string) => void;
  mode?: VoiceInputMode;
  append?: boolean;
  lang?: string;
  size?: 'sm' | 'md';
  label?: string;
  disabled?: boolean;
  className?: string;
  onError?: (message: string) => void;
}

export const VoiceInputButton: React.FC<VoiceInputButtonProps> = ({
  fieldKey,
  value,
  onValueChange,
  mode = 'text',
  append,
  lang = 'ar-EG',
  size = 'md',
  label = 'إملاء صوتي',
  disabled = false,
  className = '',
  onError,
}) => {
  const { listeningField } = useGlobalVoiceState();
  const isListening = listeningField === fieldKey;
  const baseValueRef = useRef<string>('');
  const shouldAppend = append ?? mode === 'text';

  const handleClick = () => {
    if (disabled) return;
    if (!isListening) {
      baseValueRef.current = (value || '').trim();
    }
    void toggleGlobalVoiceListening({
      fieldKey,
      lang,
      prompt: label,
      onError,
      onTranscript: (raw) => {
        const formatted = formatSpokenTranscript(raw, mode);
        if (!formatted) return;

        if (mode === 'phone' || mode === 'number' || !shouldAppend) {
          onValueChange(formatted);
        } else {
          const base = baseValueRef.current;
          onValueChange(base ? `${base} ${formatted}` : formatted);
        }
      },
    });
  };

  const sizeClass =
    size === 'sm' ? 'w-9 h-9 rounded-lg' : 'w-11 h-11 rounded-xl';
  const iconClass = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled}
      aria-label={isListening ? `إيقاف ${label}` : label}
      aria-pressed={isListening}
      title={isListening ? 'اضغط لإيقاف التسجيل' : label}
      className={`relative shrink-0 flex items-center justify-center transition-all active:scale-95 disabled:opacity-45 disabled:pointer-events-none ${sizeClass} ${
        isListening
          ? 'bg-error text-on-error ring-2 ring-error/45 shadow-lg shadow-error/25 animate-pulse'
          : 'bg-surface-container-high hover:bg-surface-bright text-on-surface-variant hover:text-primary border border-outline-variant/20'
      } ${className}`}
    >
      {isListening ? (
        <>
          <MicOff className={iconClass} />
          <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-red-300 border border-error" />
        </>
      ) : (
        <Mic className={iconClass} />
      )}
    </button>
  );
};

export const VoiceAssistantOverlay: React.FC<{ onShowToast?: (msg: string) => void }> = ({
  onShowToast,
}) => {
  const { listeningField, interimText, permissionDenied } = useGlobalVoiceState();
  const canOpenSettings = canOpenNativeAppSettings();

  const handleOpenSettings = () => {
    const opened = openAppPermissionSettings();
    if (!opened) {
      onShowToast?.(
        'افتح إعدادات التطبيقات على جهازك > اختر التطبيق > الصلاحيات > الميكروفون'
      );
    }
    dismissVoicePermissionDialog();
  };

  return (
    <>
      {listeningField && (
        <div
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[95] flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-error text-on-error shadow-2xl border border-white/20 max-w-[92vw]"
          role="status"
          aria-live="polite"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-white animate-ping shrink-0" />
          <span className="text-xs font-bold truncate max-w-[55vw]">
            {interimText ? interimText : 'جاري الاستماع الآن... تحدث بوضوح'}
          </span>
          <button
            type="button"
            onClick={() => void stopGlobalVoiceListening()}
            aria-label="إيقاف التسجيل الصوتي"
            className="w-7 h-7 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center shrink-0"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        </div>
      )}

      {permissionDenied && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mic-permission-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-surface-container border border-error/35 p-5 shadow-2xl text-right space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-error/15 text-error flex items-center justify-center shrink-0">
                  <MicOff className="w-6 h-6" />
                </div>
                <div>
                  <h2 id="mic-permission-title" className="text-base font-bold text-on-surface">
                    صلاحية الميكروفون مطلوبة
                  </h2>
                  <p className="text-[11px] text-on-surface-variant mt-0.5">
                    لتشغيل الإملاء الصوتي داخل حقول الإدخال
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissVoicePermissionDialog}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg bg-surface-container-high text-on-surface-variant hover:text-on-surface flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-on-surface leading-relaxed bg-surface-container-low border border-outline-variant/15 rounded-xl p-3.5">
              {permissionDenied.message}
            </p>

            {permissionDenied.isNative && !canOpenSettings && (
              <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2 leading-relaxed">
                الإعدادات ← التطبيقات ← اختر التطبيق ← الأذونات ← الميكروفون ← السماح أثناء استخدام التطبيق.
              </p>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              {permissionDenied.isNative && (
                <button
                  type="button"
                  onClick={handleOpenSettings}
                  className="flex-1 h-11 rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-bold flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.98]"
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span>فتح إعدادات التطبيق</span>
                </button>
              )}
              <button
                type="button"
                onClick={dismissVoicePermissionDialog}
                className={`${
                  permissionDenied.isNative ? 'px-4' : 'flex-1'
                } h-11 rounded-xl bg-surface-container-high hover:bg-surface-container-highest text-on-surface text-xs font-bold transition-colors shrink-0`}
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
