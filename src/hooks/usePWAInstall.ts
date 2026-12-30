import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type DevicePlatform = 'android' | 'ios' | 'desktop';

export function detectDevicePlatform(): DevicePlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent.toLowerCase();
  const isIOSDevice =
    /iphone|ipad|ipod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOSDevice) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'desktop';
}

export function detectInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|WhatsApp|Snapchat|Line|Twitter|MicroMessenger|Telegram|; wv\)/i.test(
    ua
  );
}

export function detectIOSSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIOS = detectDevicePlatform() === 'ios';
  if (!isIOS) return false;
  const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
  const isInApp = detectInAppBrowser();
  return /Safari/i.test(ua) && !isOtherBrowser && !isInApp;
}

export function isNativeCapacitorPlatform(): boolean {
  try {
    if (Capacitor.isNativePlatform()) {
      return true;
    }
  } catch {
    // ignore if native bridge unavailable
  }
  if (typeof window !== 'undefined') {
    const cap = (
      window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }
    ).Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
      return true;
    }
  }
  return false;
}

export function isAndroidNativePlatform(): boolean {
  if (!isNativeCapacitorPlatform()) return false;
  try {
    return Capacitor.getPlatform() === 'android';
  } catch {
    return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || '');
  }
}

export function isRunningAsApp(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeCapacitorPlatform()) return true;
  const standaloneMedia =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches;
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const androidTwa = document.referrer.startsWith('android-app://');
  const params = new URLSearchParams(window.location.search);
  const explicitAppParam =
    params.get('source') === 'pwa' ||
    params.get('app') === '1' ||
    params.get('mode') === 'app';

  return standaloneMedia || iosStandalone || androidTwa || explicitAppParam;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    isNativeCapacitorPlatform() ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isNative, setIsNative] = useState<boolean>(() => isNativeCapacitorPlatform());
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isStandaloneMode());
  const [platform, setPlatform] = useState<DevicePlatform>('desktop');
  const [isInAppBrowser, setIsInAppBrowser] = useState(false);
  const [isIOSSafari, setIsIOSSafari] = useState(false);

  useEffect(() => {
    const native = isNativeCapacitorPlatform();
    setIsNative(native);
    setIsInstalled(isStandaloneMode());
    setPlatform(detectDevicePlatform());
    setIsInAppBrowser(detectInAppBrowser());
    setIsIOSSafari(detectIOSSafari());

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isNative,
    isIOS: platform === 'ios',
    isAndroid: platform === 'android',
    platform,
    isInAppBrowser,
    isIOSSafari,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
