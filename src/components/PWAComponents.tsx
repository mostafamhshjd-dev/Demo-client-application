import { Smartphone, WifiOff } from 'lucide-react';
import React, { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallRowProps {
  appName?: string;
}

export const PWAInstallRow: React.FC<PWAInstallRowProps> = ({ appName }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (!isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isInstallable) {
            void install();
          } else if (isIOS) {
            setShowIOSGuide(true);
          }
        }}
        className="w-full p-3.5 flex items-center justify-between text-right hover:bg-surface-container-high transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-surface-container-highest text-secondary flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-bold text-on-surface">
              تثبيت تطبيق {appName || 'WebStack Client'}
            </span>
            <span className="text-[11px] text-on-surface-variant">
              تشغيل سريع كتطبيق مستقل على الجهاز
            </span>
          </div>
        </div>
        <span className="text-xs font-bold text-secondary">تثبيت</span>
      </button>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-surface-container-lowest/90 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-surface-container-high p-5 shadow-2xl text-right space-y-3">
            <h3 className="text-base font-bold text-on-surface">تثبيت التطبيق على iPhone / iPad</h3>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط متصفح Safari.
              <br />
              2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full h-10 rounded-xl bg-secondary text-on-secondary text-xs font-bold"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-tertiary text-on-tertiary px-3 py-2 text-xs font-bold shadow-lg"
    >
      <WifiOff className="w-4 h-4" />
      <span>لا يوجد اتصال بالإنترنت حالياً</span>
    </div>
  );
};
