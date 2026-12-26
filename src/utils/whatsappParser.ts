import { AreaOption, GovernorateOption } from '../types/logistics';
import { parseCoordinatesFromInput } from './esriGeocoder';

export interface ParsedWhatsAppOrder {
  phone?: string;
  name?: string;
  address?: string;
  governorateId?: string;
  areaId?: string;
  contentDescription?: string;
  codAmount?: number;
  paymentMethod?: 'cod' | 'prepaid';
  notes?: string;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
  extractedFields: string[];
}

const ARABIC_DIGITS_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGITS_MAP[ch] ?? ch);
}

function normalizeArabicText(input: string): string {
  return normalizeDigits(input)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip tashkeel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingAl(word: string): string {
  return word.length > 3 && word.startsWith('ال') ? word.slice(2) : word;
}

const MAPS_URL_REGEX =
  /https?:\/\/(?:www\.)?(?:maps\.google\.[^\s]+|google\.[^\s/]+\/maps[^\s]*|goo\.gl\/maps[^\s]*|maps\.app\.goo\.gl[^\s]*)/i;

const PHONE_REGEXES = [
  /(?:\+?20|0020)?[\s-]*(0?1[0125][\s-]?\d{4}[\s-]?\d{4})\b/,
  /(?:\+?966|00966)?[\s-]*(0?5\d[\s-]?\d{3}[\s-]?\d{4})\b/,
  /(?:\+?971|00971)?[\s-]*(0?5\d[\s-]?\d{3}[\s-]?\d{4})\b/,
  /(?:\+?962|00962)?[\s-]*(0?7[789]\d{7})\b/,
  /(?:\+?965|00965)?[\s-]*([569]\d{7})\b/,
  /\b(\+?\d{10,13})\b/,
];

const PREPAID_REGEX =
  /(?:مدفوع(?:\s*مسبقا|\s*بالكامل)?|خالص|تم\s*الدفع|محول|تم\s*التحويل|انستا\s*باي|instapay|prepaid|\bpaid\b)/i;

const LABELED_PATTERNS: Array<{
  key: 'name' | 'phone' | 'address' | 'price' | 'content' | 'notes';
  regex: RegExp;
}> = [
  {
    key: 'name',
    regex:
      /^(?:الاسم(?:\s*بالكامل|\s*الثلاثي)?|اسم(?:\s*العميل|\s*المستلم)?|المستلم|العميل|name|customer|receiver)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'phone',
    regex:
      /^(?:رقم(?:\s*الهاتف|\s*الموبايل|\s*التليفون|\s*الفون|\s*الواتس)?|الموبايل|موبايل|الهاتف|هاتف|تليفون|فون|ت|phone|mobile|tel|whatsapp)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'address',
    regex:
      /^(?:العنوان(?:\s*بالتفصيل|\s*التفصيلي)?|عنوان|المكان|الموقع|لوكيشن|العنوان\/الموقع|address|location)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'price',
    regex:
      /^(?:السعر|المبلغ(?:\s*المطلوب|\s*للتخصيل|\s*للتحصيل)?|الحساب|الاجمالي|الإجمالي|إجمالي|اجمالي|التحصيل|مطلوب(?:\s*تحصيل)?|الدفع|cod|price|total|amount)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'content',
    regex:
      /^(?:الطلب|الأوردر|الاوردر|اوردر|أوردر|محتوي(?:\s*الطلب)?|محتوى(?:\s*الطلب)?|المحتوي|المحتوى|الصنف|المنتج|الوصف|التفاصيل|تفاصيل(?:\s*الطلب)?|order|item|items|product|content|contents)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'notes',
    regex:
      /^(?:ملاحظات|ملاحظة|ملاحظه|ملحوظة|ملحوظه|ملاحظات\s*للمندوب|تنبيه|note|notes)\s*[:\-–—=]+\s*(.+)$/i,
  },
];

const ADDRESS_KEYWORDS_REGEX =
  /(?:شارع|ش\.|ش\s|عماره|عمارة|برج|عقار|دور|الدور|شقه|شقة|بجوار|جنب|امام|أمام|مقابل|ورا|خلف|ميدان|حي|مدينه|مدينة|منطقه|منطقة|كمبوند|تجمع|محور|طريق|كوبري|ناصيه|ناصية|مول|مسجد|كنيسه|كنيسة|مستشفي|مستشفى|مدرسه|مدرسة|جامعه|جامعة|مترو|محطه|محطة|street|st\.?|bldg|apt|floor)/i;

const ORDER_KEYWORDS_REGEX =
  /(?:تيشيرت|قميص|بنطلون|فستان|جاكت|هودي|حذاء|شوز|كوتشي|شنطه|شنطة|ساعه|ساعة|عطر|برفان|كريم|شامبو|علبه|علبة|طرد|كارتونه|كرتونه|كرتونة|بوكس|مقاس|لون|قطع|قطعه|قطعة|عدد|جهاز|موبايل|سماعه|سماعة|كتاب|اكسسوار|طقم|بيجامه|بيجامة|عبايه|عباية|خاتم|سلسله|سلسلة|اوردر|أوردر)/i;

function extractPriceFromText(raw: string): number | undefined {
  const clean = normalizeDigits(raw);

  // Explicit labeled price inside inline text (e.g. "السعر 250" or "المبلغ: 1500 ج")
  const labeledMatch = clean.match(
    /(?:السعر|المبلغ(?:\s*المطلوب|\s*للتحصيل)?|الحساب|الاجمالي|الإجمالي|إجمالي|اجمالي|التحصيل|مطلوب|cod|price|total|amount)\s*[:\-–—=\s]\s*(\d{2,6}(?:\.\d{1,2})?)/i
  );
  if (labeledMatch) {
    const val = parseFloat(labeledMatch[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  // Price with currency token right after or before (e.g. "250 ج" / "300 جنيه" / "EGP 450")
  const currencyAfterMatch = clean.match(
    /(?<!\d)(\d{2,6}(?:\.\d{1,2})?)\s*(?:ج\.?م\.?|جنيه|جنبه|جنية|ج\b|egp|l\.?e\.?|ر\.?س\.?|ريال|sar|د\.?إ\.?|درهم|aed|د\.?ك|kwd|كاش)/i
  );
  if (currencyAfterMatch) {
    const val = parseFloat(currencyAfterMatch[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  const currencyBeforeMatch = clean.match(
    /(?:egp|l\.?e\.?|sar|aed|kwd|ج\.?م\.?|جنيه)\s*(\d{2,6}(?:\.\d{1,2})?)/i
  );
  if (currencyBeforeMatch) {
    const val = parseFloat(currencyBeforeMatch[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  return undefined;
}

function matchRegionByText(
  normalizedText: string,
  governorates: GovernorateOption[],
  areas: AreaOption[]
): { governorateId?: string; areaId?: string } {
  let matchedArea: AreaOption | undefined;
  let matchedGov: GovernorateOption | undefined;

  // Match longest area name first to avoid partial collisions
  const sortedAreas = [...areas].sort((a, b) => b.name.length - a.name.length);
  for (const area of sortedAreas) {
    const normArea = normalizeArabicText(area.name);
    const bareArea = stripLeadingAl(normArea);
    if (normArea.length >= 2 && normalizedText.includes(normArea)) {
      matchedArea = area;
      break;
    }
    if (bareArea.length >= 3 && normalizedText.includes(bareArea)) {
      matchedArea = area;
      break;
    }
  }

  if (matchedArea?.governorateId) {
    matchedGov = governorates.find((g) => g.id === matchedArea!.governorateId);
  }

  if (!matchedGov) {
    const sortedGovs = [...governorates].sort((a, b) => b.name.length - a.name.length);
    for (const gov of sortedGovs) {
      const normGov = normalizeArabicText(gov.name);
      const bareGov = stripLeadingAl(normGov);
      if (normGov.length >= 2 && normalizedText.includes(normGov)) {
        matchedGov = gov;
        break;
      }
      if (bareGov.length >= 3 && normalizedText.includes(bareGov)) {
        matchedGov = gov;
        break;
      }
    }
  }

  // If gov matched but area didn't, search areas strictly inside that gov
  if (matchedGov && !matchedArea) {
    const govAreas = areas
      .filter((a) => !a.governorateId || a.governorateId === matchedGov!.id)
      .sort((a, b) => b.name.length - a.name.length);
    for (const area of govAreas) {
      const normArea = normalizeArabicText(area.name);
      const bareArea = stripLeadingAl(normArea);
      if (normArea.length >= 2 && normalizedText.includes(normArea)) {
        matchedArea = area;
        break;
      }
      if (bareArea.length >= 3 && normalizedText.includes(bareArea)) {
        matchedArea = area;
        break;
      }
    }
  }

  return {
    governorateId: matchedGov?.id,
    areaId: matchedArea?.id,
  };
}

function cleanStandalonePhone(raw: string): string {
  const digits = normalizeDigits(raw).replace(/[^\d+]/g, '');
  if (digits.startsWith('+20')) {
    const rest = digits.slice(3);
    return rest.startsWith('0') ? rest : `0${rest}`;
  }
  if (digits.startsWith('0020')) {
    const rest = digits.slice(4);
    return rest.startsWith('0') ? rest : `0${rest}`;
  }
  if (/^1[0125]\d{8}$/.test(digits)) {
    return `0${digits}`;
  }
  return digits.replace(/^\+/, '');
}

export function parseWhatsAppOrderText(
  rawText: string,
  governorates: GovernorateOption[] = [],
  areas: AreaOption[] = []
): ParsedWhatsAppOrder {
  const result: ParsedWhatsAppOrder = { extractedFields: [] };
  if (!rawText || !rawText.trim()) return result;

  let working = normalizeDigits(rawText).replace(/\r/g, '\n').trim();

  // 1. Extract Google Maps URL if present
  const urlMatch = working.match(MAPS_URL_REGEX);
  if (urlMatch) {
    result.mapsUrl = urlMatch[0].trim();
    const coords = parseCoordinatesFromInput(result.mapsUrl);
    if (coords) {
      result.lat = coords.lat;
      result.lng = coords.lng;
    }
    working = working.replace(urlMatch[0], ' ');
  }

  // 2. Detect prepaid wording
  if (PREPAID_REGEX.test(working)) {
    result.paymentMethod = 'prepaid';
    result.codAmount = 0;
  }

  // 3. Split lines (also split on common single-line separators like " - " only when labeled)
  const rawLines = working
    .split(/\n+/)
    .flatMap((line) => {
      const trimmed = line.trim();
      if (!trimmed) return [];
      // If a single line has multiple Arabic/English labels separated by " - " or " | " or "، "
      if (/\s[-–|]\s+(?:الاسم|رقم|الموبايل|موبايل|الهاتف|العنوان|السعر|المبلغ|الطلب|الأوردر|الاوردر|ملاحظات|name|phone|address|price|order|note)/i.test(trimmed)) {
        return trimmed.split(/\s*[-–|]\s+/);
      }
      return [trimmed];
    })
    .map((l) => l.replace(/^[•*\-–—✅📍📞📱💰📦📝🔹🔸👉]\s*/u, '').trim())
    .filter(Boolean);

  const unlabeledLines: string[] = [];

  for (const line of rawLines) {
    let matchedLabel = false;
    for (const def of LABELED_PATTERNS) {
      const m = line.match(def.regex);
      if (m) {
        const val = m[1].trim();
        matchedLabel = true;
        if (!val) break;

        switch (def.key) {
          case 'name':
            if (!result.name) result.name = val;
            break;
          case 'phone': {
            const p = cleanStandalonePhone(val);
            if (p.length >= 8 && !result.phone) result.phone = p;
            break;
          }
          case 'address':
            result.address = result.address ? `${result.address}، ${val}` : val;
            break;
          case 'price': {
            if (PREPAID_REGEX.test(val)) {
              result.paymentMethod = 'prepaid';
              result.codAmount = 0;
            } else {
              const pNum = parseFloat(val.replace(/[^\d.]/g, ''));
              if (!Number.isNaN(pNum) && pNum >= 0 && pNum < 200000) {
                result.codAmount = pNum;
                result.paymentMethod = pNum === 0 ? 'prepaid' : 'cod';
              }
            }
            break;
          }
          case 'content':
            result.contentDescription = result.contentDescription
              ? `${result.contentDescription}، ${val}`
              : val;
            break;
          case 'notes':
            result.notes = result.notes ? `${result.notes}، ${val}` : val;
            break;
        }
        break;
      }
    }
    if (!matchedLabel) {
      unlabeledLines.push(line);
    }
  }

  // 4. Extract phone from unlabeled lines if not already extracted
  const leftoversAfterPhone: string[] = [];
  for (const line of unlabeledLines) {
    let remaining = line;
    if (!result.phone) {
      for (const regex of PHONE_REGEXES) {
        const m = remaining.match(regex);
        if (m) {
          const candidate = cleanStandalonePhone(m[1] || m[0]);
          if (candidate.length >= 8 && candidate.length <= 13) {
            result.phone = candidate;
            remaining = remaining.replace(m[0], ' ').replace(/\s+/g, ' ').trim();
            break;
          }
        }
      }
    }
    if (remaining) leftoversAfterPhone.push(remaining);
  }

  // 5. Extract price from unlabeled lines if not already extracted
  const leftoversAfterPrice: string[] = [];
  for (const line of leftoversAfterPhone) {
    let remaining = line;
    if (result.codAmount === undefined && result.paymentMethod !== 'prepaid') {
      const priceVal = extractPriceFromText(remaining);
      if (priceVal !== undefined) {
        result.codAmount = priceVal;
        result.paymentMethod = 'cod';
        // Only remove line if the line is essentially just the price
        const stripped = remaining
          .replace(
            /(?:السعر|المبلغ|الحساب|الاجمالي|الإجمالي|إجمالي|اجمالي|التحصيل|مطلوب|cod|price|total|amount)?\s*[:\-–—=]?\s*\d{2,6}(?:\.\d{1,2})?\s*(?:ج\.?م\.?|جنيه|جنية|ج\b|egp|l\.?e\.?|ر\.?س\.?|ريال|sar|د\.?إ\.?|درهم|aed|كاش)?/i,
            ''
          )
          .trim();
        remaining = stripped.length >= 3 ? stripped : '';
      } else if (/^\d{2,5}(?:\.\d{1,2})?$/.test(remaining)) {
        const numOnly = parseFloat(remaining);
        if (numOnly >= 10 && numOnly < 100000) {
          result.codAmount = numOnly;
          result.paymentMethod = 'cod';
          remaining = '';
        }
      }
    }
    if (remaining && !PREPAID_REGEX.test(remaining)) {
      leftoversAfterPrice.push(remaining);
    } else if (remaining && remaining.length > 18) {
      leftoversAfterPrice.push(remaining);
    }
  }

  // 6. Classify remaining lines into name / address / content
  const addressParts: string[] = [];
  const unknownParts: string[] = [];

  for (const line of leftoversAfterPrice) {
    if (ADDRESS_KEYWORDS_REGEX.test(line)) {
      addressParts.push(line);
      continue;
    }
    if (!result.contentDescription && ORDER_KEYWORDS_REGEX.test(line)) {
      result.contentDescription = line;
      continue;
    }
    const wordCount = line.split(/\s+/).filter(Boolean).length;
    const hasDigits = /\d/.test(line);
    if (!result.name && !hasDigits && wordCount >= 2 && wordCount <= 4 && line.length <= 36) {
      result.name = line;
      continue;
    }
    unknownParts.push(line);
  }

  if (!result.address && addressParts.length > 0) {
    result.address = addressParts.join('، ');
  } else if (addressParts.length > 0) {
    result.address = `${result.address}، ${addressParts.join('، ')}`;
  }

  for (const line of unknownParts) {
    if (!result.address && (line.length >= 12 || /\d/.test(line))) {
      result.address = line;
    } else if (!result.name && !/\d/.test(line) && line.length <= 28) {
      result.name = line;
    } else if (!result.contentDescription) {
      result.contentDescription = line;
    } else if (!result.address) {
      result.address = line;
    } else {
      result.notes = result.notes ? `${result.notes}، ${line}` : line;
    }
  }

  // 7. Match governorate & area from full normalized text (preferring address text first)
  if (governorates.length > 0 || areas.length > 0) {
    const regionSearchSource = normalizeArabicText(
      [result.address, rawText].filter(Boolean).join(' ')
    );
    const matched = matchRegionByText(regionSearchSource, governorates, areas);
    if (matched.governorateId) result.governorateId = matched.governorateId;
    if (matched.areaId) result.areaId = matched.areaId;
  }

  // 8. Build concise extracted fields summary for user feedback
  if (result.name) result.extractedFields.push('الاسم');
  if (result.phone) result.extractedFields.push('الموبايل');
  if (result.governorateId || result.areaId) result.extractedFields.push('المنطقة');
  if (result.address) result.extractedFields.push('العنوان');
  if (result.contentDescription) result.extractedFields.push('محتوى الطلب');
  if (result.paymentMethod === 'prepaid') {
    result.extractedFields.push('مدفوع مسبقاً');
  } else if (result.codAmount !== undefined) {
    result.extractedFields.push('المبلغ');
  }
  if (result.mapsUrl) result.extractedFields.push('رابط خريطة');
  if (result.notes) result.extractedFields.push('ملاحظات');

  return result;
}

export interface BulkParsedOrder extends ParsedWhatsAppOrder {
  localId: string;
  rawBlock: string;
  missingPhone: boolean;
  missingAddress: boolean;
}

/**
 * Splits a pasted WhatsApp message list (one line per order, numbered list,
 * `---` dividers, or blank-line separated blocks) and parses each entry locally.
 */
export function parseBulkWhatsAppOrders(
  rawText: string,
  governorates: GovernorateOption[] = [],
  areas: AreaOption[] = []
): BulkParsedOrder[] {
  const normalized = normalizeDigits(rawText || '').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  let blocks: string[] = [];

  // Strategy 1: Explicit divider lines (---, ===, ***)
  if (/^\s*[-=*_]{3,}\s*$/m.test(normalized)) {
    blocks = normalized
      .split(/^\s*[-=*_]{3,}\s*$/m)
      .map((b) => b.trim())
      .filter(Boolean);
  }
  // Strategy 2: Blank-line separated multi-line messages
  else if (/\n\s*\n/.test(normalized)) {
    blocks = normalized
      .split(/\n\s*\n+/)
      .map((b) => b.trim())
      .filter(Boolean);
  }
  // Strategy 3: Numbered blocks ("1)", "1.", "أوردر 1")
  else if (normalized.split('\n').filter((l) => /^\s*(?:\d+[).\-:]|(?:اوردر|أوردر|طلب)\s*\d+)/i.test(l)).length >= 2) {
    const parts: string[] = [];
    let current: string[] = [];
    for (const line of normalized.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^(?:\d+[).\-:]|(?:اوردر|أوردر|طلب)\s*\d+)/i.test(trimmed) && current.length > 0) {
        parts.push(current.join('\n'));
        current = [trimmed.replace(/^(?:\d+[).\-:]\s*|(?:اوردر|أوردر|طلب)\s*\d+\s*[:\-]?\s*)/i, '')];
      } else {
        current.push(
          current.length === 0
            ? trimmed.replace(/^(?:\d+[).\-:]\s*|(?:اوردر|أوردر|طلب)\s*\d+\s*[:\-]?\s*)/i, '')
            : trimmed
        );
      }
    }
    if (current.length > 0) parts.push(current.join('\n'));
    blocks = parts.map((b) => b.trim()).filter(Boolean);
  }
  // Strategy 4: Multiple phone numbers across lines -> treat each line containing a phone (or single-line list) as an order
  else {
    const lines = normalized
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const phoneLineCount = lines.filter((l) => /(?:0?1[0125]\d{8}|0?5\d{8}|\d{10,13})/.test(l.replace(/[\s-]/g, ''))).length;

    if (lines.length >= 2 && phoneLineCount >= 2) {
      blocks = lines;
    } else {
      blocks = [normalized];
    }
  }

  return blocks
    .map((block, idx) => {
      const cleanedBlock = block
        .replace(/^\s*(?:\d+[).\-:]|(?:اوردر|أوردر|طلب)\s*\d+\s*[:\-]?)\s*/i, '')
        .trim();
      const parsed = parseWhatsAppOrderText(cleanedBlock, governorates, areas);
      const cleanPhone = (parsed.phone || '').replace(/\D/g, '');
      return {
        ...parsed,
        localId: `bulk-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        rawBlock: cleanedBlock,
        missingPhone: cleanPhone.length < 8,
        missingAddress: !parsed.address || parsed.address.trim().length < 3,
      };
    })
    .filter((entry) => entry.rawBlock.length > 0);
}

