import { Printer, RefreshCw, X } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ApiError,
  fetchShipmentDetails,
  getStoredMerchant,
  getStoredTenantBranding,
} from '../services/api';
import { MerchantProfile, Shipment, TenantBranding } from '../types/logistics';
import { SafeImage } from './SafeImage';

interface WaybillPrintModalProps {
  shipmentId: string;
  fallbackShipment?: Partial<Shipment> | null;
  merchant?: MerchantProfile | null;
  branding?: TenantBranding | null;
  isSingleBranch?: boolean;
  currencySymbol?: string;
  onClose: () => void;
}

function formatReceiptDate(rawDate?: string): string {
  if (rawDate) {
    const trimmed = rawDate.trim();
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    }
    const slashMatch = trimmed.match(/^(\d{1,2}\/\d{1,2}\/\d{4})/);
    if (slashMatch) {
      return slashMatch[1];
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const dd = String(parsed.getDate()).padStart(2, '0');
      const mm = String(parsed.getMonth() + 1).padStart(2, '0');
      const yyyy = parsed.getFullYear();
      return `${dd}/${mm}/${yyyy}`;
    }
  }
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export const WaybillPrintModal: React.FC<WaybillPrintModalProps> = ({
  shipmentId,
  fallbackShipment,
  merchant,
  branding,
  isSingleBranch,
  onClose,
}) => {
  const [shipment, setShipment] = useState<Partial<Shipment> | null>(
    fallbackShipment || null
  );
  const [loading, setLoading] = useState(Boolean(shipmentId));
  const [error, setError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const activeMerchant = useMemo(
    () => merchant || getStoredMerchant(),
    [merchant]
  );

  const activeBranding = useMemo(
    () => branding || getStoredTenantBranding(activeMerchant?.tenantSlug),
    [branding, activeMerchant?.tenantSlug]
  );

  const hideBranch =
    isSingleBranch ??
    activeMerchant?.isSingleBranch ??
    activeBranding?.isSingleBranch ??
    (activeBranding?.branchMode === 'single' || activeBranding?.branchMode === 'single_map'
      ? true
      : false);

  useEffect(() => {
    document.body.classList.add('waybill-modal-open');
    return () => {
      document.body.classList.remove('waybill-modal-open');
    };
  }, []);

  useEffect(() => {
    if (!shipmentId) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchShipmentDetails(shipmentId)
      .then((detail) => {
        if (cancelled) return;
        setShipment((prev) => {
          if (!prev) return detail;
          const prevContent = prev.contentDescription?.trim();
          const detailContent = detail.contentDescription?.trim();
          const resolvedContent =
            prevContent && (!detailContent || detailContent === 'بضاعة عامة')
              ? prevContent
              : detailContent || prevContent;

          return {
            ...prev,
            ...detail,
            contentDescription: resolvedContent,
            notes: detail.notes?.trim() || prev.notes?.trim() || '',
            customerName: detail.customerName || prev.customerName,
            customerPhone: detail.customerPhone || prev.customerPhone,
            governorate: detail.governorate || prev.governorate,
            area: detail.area || prev.area,
            fullAddress: detail.fullAddress || prev.fullAddress,
            pieces: detail.pieces ?? prev.pieces,
            allowExchange: detail.allowExchange ?? prev.allowExchange,
            allowOpen: detail.allowOpen ?? prev.allowOpen,
            merchantCode: detail.merchantCode || prev.merchantCode,
            merchantName: detail.merchantName || prev.merchantName,
            merchantPhone: detail.merchantPhone || prev.merchantPhone,
            branchName: detail.branchName || prev.branchName,
            companyName: detail.companyName || prev.companyName,
          };
        });
      })
      .catch((err) => {
        if (!cancelled && !fallbackShipment) {
          setError(
            err instanceof ApiError ? err.message : 'تعذر تحميل بيانات البوليصة'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [shipmentId]);

  const trackingNumber = shipment?.trackingNumber || shipmentId || '—';

  useEffect(() => {
    let cancelled = false;
    if (!trackingNumber || trackingNumber === '—') {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(trackingNumber, {
      width: 140,
      margin: 0,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [trackingNumber]);

  const totalAmount =
    shipment?.totalAmount ??
    (shipment?.shipmentValue ?? 0) + (shipment?.shippingFee ?? 0);

  const merchantCode = shipment?.merchantCode || activeMerchant?.code || '—';
  const branchName =
    shipment?.branchName || activeMerchant?.branchName || 'الفرع الرئيسي';
  const companyName =
    shipment?.companyName ||
    activeBranding?.name ||
    activeMerchant?.companyName ||
    'شركة الشحن';
  const companyLogo =
    shipment?.companyLogoUrl ||
    activeBranding?.logoUrl ||
    activeMerchant?.companyLogoUrl ||
    '';
  const senderName =
    shipment?.merchantName || activeMerchant?.storeName || 'حساب التاجر';
  const senderPhone = shipment?.merchantPhone || activeMerchant?.phone || '—';

  const destinationSummary =
    [shipment?.governorate, shipment?.area].filter(Boolean).join(' ') ||
    shipment?.fullAddress ||
    '—';
  const recipientAddress =
    shipment?.fullAddress ||
    [shipment?.governorate, shipment?.area].filter(Boolean).join(' ') ||
    '—';
  const formattedDate = formatReceiptDate(shipment?.createdAt);
  const shipmentContent = shipment?.contentDescription?.trim() || 'بضاعة عامة';
  const piecesCount = shipment?.pieces ?? 1;
  const allowExchangeLabel = shipment?.allowExchange ? 'نعم' : 'لا';
  const allowOpenLabel = shipment?.allowOpen ? 'نعم' : 'لا';
  const notesText = shipment?.notes?.trim() || '—';

  const handlePrint = () => {
    window.print();
  };

  return createPortal(
    <div
      className="waybill-print-portal fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2.5 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="معاينة وطباعة البوليصة"
    >
      <div className="w-full max-w-2xl bg-surface-container rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Modal Controls (hidden on print) */}
        <div className="waybill-no-print flex items-center justify-between px-4 py-3 bg-surface-container-low border-b border-outline-variant/20 shrink-0">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-secondary" />
            <h3 className="text-sm font-bold text-on-surface">
              معاينة وطباعة البوليصة
            </h3>
            {loading && (
              <RefreshCw className="w-3.5 h-3.5 text-primary animate-spin" />
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-1.5 rounded-lg bg-secondary text-on-secondary text-xs font-bold flex items-center gap-1.5 hover:opacity-95 transition-opacity"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة الآن</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="w-8 h-8 rounded-lg bg-surface-container-high text-on-surface-variant hover:text-on-surface flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Waybill Sheet (Matches System Receipt Layout) */}
        <div className="p-2.5 sm:p-5 overflow-y-auto bg-slate-200/80">
          {error && !shipment ? (
            <div className="p-6 text-center space-y-3 bg-surface-container rounded-xl">
              <p className="text-xs font-bold text-error">{error}</p>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-surface-container-high text-on-surface text-xs font-bold"
              >
                إغلاق
              </button>
            </div>
          ) : (
            <div
              dir="rtl"
              className="waybill-sheet bg-white text-black border-2 border-black p-3 sm:p-5 mx-auto shadow-lg"
            >
              {/* Header: Right = Logo + Brand | Center = Title + Tracking Number | Left = QR */}
              <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2 sm:gap-4 mb-3">
                {/* Brand Block (Right in RTL) */}
                <div className="flex flex-col items-center justify-center text-center min-w-[54px] sm:min-w-[78px]">
                  <div className="w-9 h-9 sm:w-12 sm:h-12 flex items-center justify-center">
                    <SafeImage
                      src={companyLogo}
                      alt={companyName}
                      className="w-full h-full object-contain"
                      fallbackIcon="local_shipping"
                    />
                  </div>
                  <span className="mt-1 text-[10px] sm:text-xs font-extrabold text-black leading-tight">
                    {companyName}
                  </span>
                </div>

                {/* Title & Tracking Number (Center) */}
                <div className="flex flex-col items-center justify-center text-center">
                  <h2 className="text-sm sm:text-xl font-extrabold text-black border-b-2 border-black pb-1 px-2 sm:px-6 leading-tight">
                    إيصال استلام شحنة
                  </h2>
                  <div className="mt-2 flex items-center justify-center gap-1.5 sm:gap-2 flex-wrap">
                    <span className="text-[11px] sm:text-base font-extrabold text-black">
                      رقم التتبع:
                    </span>
                    <span
                      dir="ltr"
                      className="inline-block bg-slate-100 px-2 sm:px-3 py-0.5 sm:py-1 rounded font-telemetry text-xs sm:text-lg font-extrabold text-black tracking-wide"
                    >
                      {trackingNumber}
                    </span>
                  </div>
                </div>

                {/* QR Code (Left in RTL) */}
                <div className="flex items-center justify-center min-w-[54px] sm:min-w-[78px]">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR ${trackingNumber}`}
                      className="w-14 h-14 sm:w-20 sm:h-20 object-contain block"
                    />
                  ) : (
                    <div className="w-14 h-14 sm:w-20 sm:h-20 border border-black flex items-center justify-center text-[9px] font-bold">
                      QR
                    </div>
                  )}
                </div>
              </div>

              {/* Meta Strip (3 columns in single-branch modes, 4 in multi-branch) */}
              <div
                className={`grid ${
                  hideBranch ? 'grid-cols-3' : 'grid-cols-4'
                } border border-black mb-2.5 text-center text-[10px] sm:text-[13px] font-bold text-black leading-snug`}
              >
                <div className="border-l border-black p-1.5 sm:p-2 flex items-center justify-center break-words">
                  <span>كود التاجر: {merchantCode}</span>
                </div>
                {!hideBranch && (
                  <div className="border-l border-black p-1.5 sm:p-2 flex items-center justify-center break-words">
                    <span>الفرع: {branchName}</span>
                  </div>
                )}
                <div className="border-l border-black p-1.5 sm:p-2 flex items-center justify-center break-words">
                  <span>إلى: {destinationSummary}</span>
                </div>
                <div className="p-1.5 sm:p-2 flex items-center justify-center break-words">
                  <span>
                    التاريخ:{' '}
                    <span className="font-telemetry" dir="ltr">
                      {formattedDate}
                    </span>
                  </span>
                </div>
              </div>

              {/* Main Receipt Grid Table */}
              <table className="w-full border-collapse border border-black mb-2.5 text-black text-[10px] sm:text-[13px]">
                <tbody>
                  <tr>
                    {/* Rightmost COD Total Column spanning 3 rows */}
                    <td
                      rowSpan={3}
                      className="w-[27%] border border-black p-1.5 sm:p-3 text-center align-middle"
                    >
                      <div className="font-extrabold text-[11px] sm:text-[15px] leading-snug">
                        إجمالي المبلغ المطلوب
                      </div>
                      <div
                        className="font-telemetry font-extrabold text-base sm:text-3xl mt-1.5 sm:mt-2.5 text-black"
                        dir="ltr"
                      >
                        {totalAmount.toLocaleString('en-US')}
                      </div>
                    </td>

                    {/* Recipient Cell */}
                    <td className="w-[41%] border border-black p-1.5 sm:p-2.5 text-center align-middle font-bold space-y-1">
                      <div>المستلم: {shipment?.customerName || '—'}</div>
                      <div className="break-words">العنوان: {recipientAddress}</div>
                      <div>
                        الهاتف:{' '}
                        <span className="font-telemetry" dir="ltr">
                          {shipment?.customerPhone || '—'}
                        </span>
                      </div>
                    </td>

                    {/* Sender Cell */}
                    <td className="w-[32%] border border-black p-1.5 sm:p-2.5 text-center align-middle font-bold space-y-1">
                      <div className="break-words">المرسل: {senderName}</div>
                      <div>
                        الهاتف:{' '}
                        <span className="font-telemetry" dir="ltr">
                          {senderPhone}
                        </span>
                      </div>
                    </td>
                  </tr>

                  {/* Row 2: Shipment Contents */}
                  <tr>
                    <td
                      colSpan={2}
                      className="border border-black p-1.5 sm:p-2.5 text-center font-bold break-words"
                    >
                      محتويات الشحنة: {shipmentContent}
                    </td>
                  </tr>

                  {/* Row 3: Quantity & Exchange/Open Rules */}
                  <tr>
                    <td className="border border-black p-1.5 sm:p-2.5 text-center font-bold">
                      الكمية:{' '}
                      <span className="font-telemetry">{piecesCount}</span>
                    </td>
                    <td className="border border-black p-1.5 sm:p-2.5 text-center font-bold leading-relaxed">
                      استبدال الشحنة: {allowExchangeLabel} | السماح بفتح الشحنة:{' '}
                      {allowOpenLabel}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Bottom Notes Box */}
              <div className="border border-black px-2 sm:px-3 py-1.5 sm:py-2.5 text-right text-[10px] sm:text-[13px] font-bold text-black break-words">
                ملاحظات: {notesText}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
