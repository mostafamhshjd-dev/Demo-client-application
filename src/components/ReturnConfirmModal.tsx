import { AlertCircle, PackageCheck, RotateCcw, X } from 'lucide-react';
import React from 'react';
import { Shipment } from '../types/logistics';

interface ReturnConfirmModalProps {
  shipment: Shipment;
  isSubmitting: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

export const ReturnConfirmModal: React.FC<ReturnConfirmModalProps> = ({
  shipment,
  isSubmitting,
  error,
  onConfirm,
  onClose,
}) => {
  const isPartial = shipment.returnType === 'partial';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-surface-container-lowest/90"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-return-modal-title"
    >
      <div className="w-full max-w-md bg-surface-container-high rounded-2xl p-5 shadow-2xl flex flex-col gap-4 text-right border border-outline-variant/20">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="confirm-return-modal-title"
                className="text-base font-bold text-on-surface"
              >
                تأكيد استلام المرتجع
              </h3>
              <p className="text-[11px] text-on-surface-variant">
                إسقاط المرتجع من عهدة المندوب وتسجيله كمستلَم
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="إغلاق"
            className="w-8 h-8 rounded-lg bg-surface-container hover:bg-surface-bright text-on-surface-variant flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-surface-container rounded-xl p-3.5 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-on-surface-variant">رقم الشحنة:</span>
            <span className="font-telemetry font-bold text-primary" dir="ltr">
              {shipment.trackingNumber}
            </span>
          </div>

          {shipment.courierName && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant">المندوب:</span>
              <span className="font-bold text-on-surface">{shipment.courierName}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-on-surface-variant">نوع المرتجع:</span>
            <span
              className={`font-bold px-2 py-0.5 rounded-md text-[11px] ${
                isPartial
                  ? 'bg-amber-500/15 text-amber-400'
                  : 'bg-error/15 text-error'
              }`}
            >
              {isPartial ? 'مرتجع جزئي' : 'مرتجع كلي'}
            </span>
          </div>

          {shipment.returnDetails && (
            <div className="pt-2 border-t border-outline-variant/15 space-y-0.5">
              <span className="text-[11px] font-semibold text-error block">
                الجزء المرتجع:
              </span>
              <p className="text-on-surface leading-relaxed">{shipment.returnDetails}</p>
            </div>
          )}

          {isPartial && shipment.deliveredDetails && (
            <div className="pt-2 border-t border-outline-variant/15 space-y-0.5">
              <span className="text-[11px] font-semibold text-secondary block">
                الجزء المُسلّم للعميل:
              </span>
              <p className="text-on-surface leading-relaxed">{shipment.deliveredDetails}</p>
            </div>
          )}
        </div>

        <p className="text-xs text-on-surface-variant leading-relaxed bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
          بتأكيدك، سيتم إسقاط المرتجع من عهدة المندوب وتسجيل حالة الشحنة كـ{' '}
          <strong className="text-on-surface">«تم الاستلام»</strong>. تأكد من فحص
          واستلام المرتجع فعلياً من المندوب قبل المتابعة.
        </p>

        {error && (
          <div className="flex items-start gap-2 text-xs text-error bg-error-container/25 border border-error/20 rounded-xl p-3 font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="flex-1 h-11 rounded-xl bg-secondary hover:bg-secondary/90 text-on-secondary text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60 transition-colors"
          >
            {isSubmitting ? (
              <span>جاري التأكيد...</span>
            ) : (
              <>
                <PackageCheck className="w-4 h-4" />
                <span>تأكيد استلام المرتجع</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="flex-1 h-11 rounded-xl bg-surface-container hover:bg-surface-bright text-on-surface text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60 transition-colors"
          >
            <span>تراجع</span>
          </button>
        </div>
      </div>
    </div>
  );
};
