import {
  AlertCircle,
  Building2,
  Clock,
  Eye,
  EyeOff,
  Headphones,
  IdCard,
  KeyRound,
  Lock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Store,
  Truck,
  UserPlus,
} from 'lucide-react';
import React, { useRef, useState } from 'react';
import { ASSETS } from '../data/assets';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  ApiError,
  getStoredTenantSlug,
  loginMerchant,
  setStoredTenantSlug,
} from '../services/api';
import { MerchantProfile, TenantBranding } from '../types/logistics';
import { SafeImage } from './SafeImage';

interface LoginScreenProps {
  branding?: TenantBranding | null;
  onTenantSlugChange?: (slug: string) => void;
  onLoginSuccess: (merchant: MerchantProfile) => void;
  onGoToRegister: () => void;
  onShowToast: (msg: string) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  branding,
  onTenantSlugChange,
  onLoginSuccess,
  onGoToRegister,
  onShowToast,
}) => {
  const { isInstalled } = usePWAInstall();
  const [tenantSlug, setTenantSlug] = useState(() => getStoredTenantSlug());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const tenantInputRef = useRef<HTMLInputElement | null>(null);

  const isPendingError =
    !!errorMsg &&
    (errorMsg.includes('مراجعة') ||
      errorMsg.includes('انتظار') ||
      errorMsg.includes('اعتماد') ||
      errorMsg.includes('موافقة') ||
      errorMsg.toLowerCase().includes('pending'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanTenantSlug = tenantSlug.trim();
    if (!cleanTenantSlug) {
      setErrorMsg('اكتب كود الشركة');
      tenantInputRef.current?.focus();
      return;
    }

    if (!username.trim() || !password.trim()) {
      setErrorMsg('يرجى إدخال اسم المستخدم وكلمة المرور');
      return;
    }

    setIsLoggingIn(true);
    try {
      const { merchant } = await loginMerchant(
        username.trim(),
        password,
        cleanTenantSlug
      );
      onShowToast(`مرحباً بك، ${merchant.storeName}`);
      onLoginSuccess(merchant);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        setErrorMsg('اكتب كود الشركة');
        tenantInputRef.current?.focus();
        return;
      }
      const msg =
        err instanceof ApiError
          ? err.message
          : 'تعذر تسجيل الدخول، يرجى التأكد من البيانات والمحاولة مرة أخرى';
      setErrorMsg(msg);
    } finally {
      setIsLoggingIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col justify-center px-4 py-8">
      <div className="w-full max-w-md mx-auto flex flex-col text-right">
        {/* Status Bar */}
        <div className="flex items-center justify-between py-2 mb-4 text-xs">
          <span className="text-secondary font-medium">بوابة التجار المعتمدة</span>
          <div className="flex items-center gap-1 text-on-surface-variant">
            <ShieldCheck className="w-4 h-4 text-secondary" />
            <span>اتصال مشفر آمن</span>
          </div>
        </div>

        {/* Hero Identity Block */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="relative mb-3">
            <div className="w-20 h-20 rounded-2xl bg-white p-2 shadow-xl flex items-center justify-center relative overflow-hidden">
              <SafeImage
                src={branding?.logoUrl || ASSETS.webstackLogo}
                fallbackSrc={ASSETS.webstackLogo}
                alt={branding?.name || 'WebStack Client'}
                className="w-16 h-16 object-contain relative z-10"
                fallbackIcon="local_shipping"
              />
            </div>
            <div className="absolute -bottom-1 -left-1 bg-primary text-on-primary rounded-full p-1.5 shadow-md flex items-center justify-center">
              <Truck className="w-3.5 h-3.5" />
            </div>
          </div>
          <h1 className="text-2xl font-bold text-on-surface mb-1">
            {branding?.name || 'WebStack Client'}
          </h1>
          <p className="text-sm text-on-surface-variant">
            بوابة التجار والمرسلين المعتمدة لإدارة وتوجيه الشحنات
          </p>
        </div>

        {/* Main Login Card */}
        <div className="bg-surface-container rounded-xl p-5 shadow-md flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-on-surface flex items-center gap-2">
              <LogIn className="w-5 h-5 text-primary" />
              <span>دخول لوحة القيادة</span>
            </h2>
            <span className="text-xs text-primary font-semibold">جلسة آمنة</span>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className={`p-3 rounded-lg text-xs font-semibold flex items-start gap-2 ${
                isPendingError
                  ? 'bg-tertiary-container/40 border border-tertiary/30 text-tertiary'
                  : 'bg-error-container/30 text-error'
              }`}
            >
              {isPendingError ? (
                <Clock className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-primary" />
                <span>كود الشركة</span>
              </label>
              <div className="relative flex items-center bg-surface-container-lowest rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-primary/40">
                <input
                  ref={tenantInputRef}
                  type="text"
                  autoComplete="organization"
                  dir="ltr"
                  value={tenantSlug}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTenantSlug(val);
                    setStoredTenantSlug(val);
                    onTenantSlugChange?.(val);
                  }}
                  placeholder="أدخل كود الشركة (مثال: company-slug)"
                  className="w-full bg-transparent px-3 py-3 text-sm font-telemetry text-on-surface placeholder:text-outline focus:outline-none text-left"
                />
                <div className="pl-3 pr-1 text-on-surface-variant flex items-center">
                  <Building2 className="w-5 h-5" />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1.5">
                <IdCard className="w-4 h-4 text-primary" />
                <span>اسم المستخدم أو رقم الهاتف</span>
              </label>
              <div className="relative flex items-center bg-surface-container-lowest rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-primary/40">
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="أدخل اسم المستخدم الخاص بحساب التاجر"
                  className="w-full bg-transparent px-3 py-3 text-sm text-on-surface placeholder:text-outline focus:outline-none text-right"
                />
                <div className="pl-3 pr-1 text-on-surface-variant flex items-center">
                  <Store className="w-5 h-5" />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-on-surface-variant flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-primary" />
                <span>كلمة المرور</span>
              </label>
              <div className="relative flex items-center bg-surface-container-lowest rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-primary/40">
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label="تبديل إظهار كلمة المرور"
                  className="px-3 py-3 text-on-surface-variant hover:text-on-surface transition-colors flex items-center"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full bg-transparent px-3 py-3 text-sm text-on-surface placeholder:text-outline focus:outline-none text-left"
                />
                <div className="pr-3 pl-1 text-on-surface-variant flex items-center">
                  <Lock className="w-5 h-5" />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoggingIn}
              className="w-full mt-1 py-3.5 px-4 rounded-lg bg-gradient-to-r from-primary-container via-inverse-primary to-on-primary-container text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg hover:opacity-95 active:scale-[0.99] transition-all disabled:opacity-70"
            >
              {isLoggingIn ? (
                <RefreshCw className="w-5 h-5 animate-spin" />
              ) : (
                <LogIn className="w-5 h-5" />
              )}
              <span>{isLoggingIn ? 'جارِ التحقق ومزامنة الحساب...' : 'تسجيل الدخول إلى حساب التاجر'}</span>
            </button>
          </form>

          {/* Switch to Client Registration */}
          <div className="pt-3 border-t border-outline-variant/15 flex flex-col gap-2">
            <button
              type="button"
              onClick={onGoToRegister}
              className="w-full py-3 px-4 rounded-lg bg-surface-container-high hover:bg-surface-bright text-secondary text-xs font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              <span>تاجر جديد؟ إنشاء حساب تاجر جديد</span>
            </button>
          </div>
        </div>

        {/* Support Card */}
        <div className="mt-4 bg-surface-container-low rounded-xl p-4 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-primary-container text-primary shrink-0">
            <Headphones className="w-5 h-5" />
          </div>
          <div className="flex flex-col text-right">
            <p className="text-sm font-bold text-on-surface">تحتاج مساعدة في تفعيل حساب متجرك؟</p>
            <p className="text-xs text-on-surface-variant mt-0.5 leading-relaxed">
              تواصل مع إدارة الدعم الفني لتفعيل بيانات الدخول ومتابعة حالة طلبات التسجيل الجديدة.
            </p>
          </div>
        </div>

        {!isInstalled && (
          <a
            href={
              tenantSlug.trim()
                ? `./download.html?c=${encodeURIComponent(tenantSlug.trim())}`
                : './download.html'
            }
            className="mt-3 w-full py-2.5 px-4 rounded-xl bg-surface-container border border-outline-variant/25 hover:bg-surface-container-high text-secondary text-xs font-bold flex items-center justify-center gap-2 transition-colors"
          >
            <Smartphone className="w-4 h-4 shrink-0" />
            <span>تحميل تطبيق الهاتف (أندرويد APK / آيفون)</span>
          </a>
        )}
      </div>
    </div>
  );
};
