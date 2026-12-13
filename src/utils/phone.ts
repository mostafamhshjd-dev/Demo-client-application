export function formatTelHref(phone: string): string {
  const cleaned = phone.trim().replace(/[^\d+]/g, '');
  return `tel:${cleaned}`;
}

export function formatWhatsAppHref(phone: string): string {
  let digits = phone.trim().replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Normalize Egyptian 11-digit local numbers (01xxxxxxxxx -> 201xxxxxxxxx)
  if (digits.startsWith('01') && digits.length === 11) {
    digits = `2${digits}`;
  }
  return `https://wa.me/${digits}`;
}
