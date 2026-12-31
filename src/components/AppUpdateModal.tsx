import { Browser } from '@capacitor/browser';
import { Download, Sparkles, X } from 'lucide-react';
import React from 'react';
import { isNativeCapacitorPlatform } from '../hooks/usePWAInstall';
import { ClientAppVersionInfo } from '../types/logistics';

interface AppUpdateModalProps {
  update: ClientAppVersionInfo;
  currentVersionName?: string;
  currentVersionCode?: number;
  fallbackApkUrl: string;
  onDismiss: () => void;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  update,
  currentVersionName,
  currentVersionCode,
  fallbackApkUrl,
  onDismiss,
}) => {
  const targetUrl = (update.apkUrl || fallbackApkUrl).trim();
  const isForced = update.forceUpdate === true;
  const formattedVersion = update.versionName.startsWith('v')
    ? update.versionName
    : `v${update.versionName}`;

  const handleUpdateClick = async () => {
    if (!targetUrl) return;
    if (isNativeCapacitorPlatform()) {
      try {
        await Browser.open({ url: targetUrl });
        return;
      } catch {
        // Fallback below if Browser plugin fails
      }
      try {
        const opened = window.open(targetUrl, '_system');
        if (opened) return;
      } catch {
        // Fallback below
      }
    }
    const link = document.createElement('a');
    link.href = targetUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-surface-container border border-secondary/35 p-5 shadow-2xl text-right space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-secondary/20 text-secondary flex items-center justify-center shrink-0">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h2 id="app-update-title" className="text-base font-bold text-on-surface">
                يتوفر تحديث جديد ({formattedVersion})
              </h2>
              <p className="text-[11px] text-on-surface-variant font-telemetry mt-0.5">
                {currentVersionName
                  ? `نسختك الحالية: v${currentVersionName}${
                      currentVersionCode ? ` (${currentVersionCode})` : ''
                    }`
                  : currentVersionCode
                  ? `رقم البناء الحالي: ${currentVersionCode}`
                  : 'تم إصدار نسخة أحدث من التطبيق'}
              </p>
            </div>
          </div>

          {!isForced && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="إغلاق"
              className="w-8 h-8 rounded-lg bg-surface-container-high text-on-surface-variant hover:text-on-surface flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="rounded-xl bg-surface-container-low border border-outline-variant/15 p-3.5 space-y-1.5">
          <span className="text-[11px] font-bold text-secondary">ملاحظات التحديث</span>
          <p className="text-xs text-on-surface leading-relaxed whitespace-pre-line">
            {update.releaseNotes?.trim() ||
              'تحسينات في السرعة والاستقرار، مع ميزات جديدة لتجربة أفضل لإدارة شحناتك.'}
          </p>
        </div>

        {isForced && (
          <p className="text-[11px] font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
            هذا التحديث إجباري للاستمرار في استخدام التطبيق بأمان.
          </p>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleUpdateClick}
            className="flex-1 h-11 rounded-xl bg-secondary hover:bg-secondary/90 text-on-secondary text-sm font-bold flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.98]"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>تحديث الآن</span>
          </button>

          {!isForced && (
            <button
              type="button"
              onClick={onDismiss}
              className="h-11 px-4 rounded-xl bg-surface-container-high hover:bg-surface-container-highest text-on-surface text-xs font-bold transition-colors shrink-0"
            >
              لاحقاً
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
