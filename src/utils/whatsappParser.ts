import { AreaOption, GovernorateOption } from '../types/logistics';
import { parseCoordinatesFromInput } from './esriGeocoder';

export interface ParsedWhatsAppOrder {
  phone?: string;
  name?: string;
  address?: string;
  governorateId?: string;
  areaId?: string;
  regionMatchedFromText?: boolean;
  contentDescription?: string;
  quantity?: number;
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
  return (input || '').replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGITS_MAP[ch] ?? ch);
}

/**
 * Checks whether an ID represents a valid positive numeric identifier (or non-empty positive string).
 */
export function isPositiveId(id: string | number | undefined | null): boolean {
  if (id === undefined || id === null) return false;
  const s = String(id).trim();
  if (!s || s === '0') return false;
  if (/^\d+$/.test(s)) {
    return parseInt(s, 10) > 0;
  }
  return false;
}

/**
 * Normalizes Arabic text for fuzzy region and name matching:
 * - Arabic-Indic digits -> English
 * - Remove tashkeel & punctuation symbols
 * - أ/إ/آ -> ا, ة -> ه, ى -> ي
 */
export function normalizeArabicText(input: string): string {
  return normalizeDigits(input)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // strip tashkeel & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingAlFromWord(word: string): string {
  return word.length > 3 && word.startsWith('ال') ? word.slice(2) : word;
}

function stripLeadingAlPhrase(phrase: string): string {
  return phrase
    .split(/\s+/)
    .filter(Boolean)
    .map(stripLeadingAlFromWord)
    .join(' ');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsArabicTerm(haystackNorm: string, haystackBare: string, term: string): boolean {
  const normTerm = normalizeArabicText(term);
  if (normTerm.length < 2) return false;

  const bareTerm = stripLeadingAlPhrase(normTerm);

  const testWordBounded = (hay: string, needle: string): boolean => {
    if (!needle || needle.length < 2) return false;
    // Prefer whole-word boundary match to avoid false positives inside longer words
    const boundaryRe = new RegExp(`(?:^|\\s)${escapeRegExp(needle)}(?:$|\\s)`);
    if (boundaryRe.test(hay)) return true;
    // Allow substring match for multi-word or long distinctive names (>= 5 chars)
    if (needle.includes(' ') || needle.length >= 5) {
      return hay.includes(needle);
    }
    return false;
  };

  if (testWordBounded(haystackNorm, normTerm)) return true;
  if (bareTerm.length >= 3 && testWordBounded(haystackBare, bareTerm)) return true;
  return false;
}

const MAPS_URL_REGEX =
  /https?:\/\/(?:www\.)?(?:maps\.google\.[^\s]+|google\.[^\s/]+\/maps[^\s]*|goo\.gl\/maps[^\s]*|maps\.app\.goo\.gl[^\s]*)/i;

const PHONE_REGEXES = [
  /(?:\+?20|0020)?[\s\-()]*?(0?1[0125][\s-]?\d{3,4}[\s-]?\d{4,5})\b/,
  /(?:\+?966|00966)?[\s-]*?(0?5\d[\s-]?\d{3}[\s-]?\d{4})\b/,
  /(?:\+?971|00971)?[\s-]*?(0?5\d[\s-]?\d{3}[\s-]?\d{4})\b/,
  /(?:\+?962|00962)?[\s-]*?(0?7[789]\d{7})\b/,
  /(?:\+?965|00965)?[\s-]*?([569]\d{7})\b/,
  /\b(\+?\d{10,13})\b/,
];

const PREPAID_REGEX =
  /(?:مدفوع(?:\s*مسبقا|\s*بالكامل|\s*اون\s*لاين|\s*أون\s*لاين)?|خالص|تم\s*الدفع|محول|تم\s*التحويل|انستا\s*باي|instapay|vodafone\s*cash|فودافون\s*كاش|prepaid|\bpaid\b)/i;

const LABELED_PATTERNS: Array<{
  key: 'name' | 'phone' | 'address' | 'price' | 'content' | 'notes' | 'quantity';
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
    key: 'quantity',
    regex: /^(?:الكمية|الكميه|العدد|عدد(?:\s*القطع)?|quantity|qty|pieces|count)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'price',
    regex:
      /^(?:السعر|المبلغ(?:\s*المطلوب|\s*للتخصيل|\s*للتحصيل)?|الحساب|الاجمالي|الإجمالي|إجمالي|اجمالي|التحصيل|مطلوب(?:\s*تحصيل)?|الدفع|cod|price|total|amount)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'content',
    regex:
      /^(?:الطلب|الأوردر|الاوردر|اوردر|أوردر|محتوي(?:\s*الطلب)?|محتوى(?:\s*الطلب)?|المحتوي|المحتوى|الصنف|المنتج|الوصف|التفاصيل|تفاصيل(?:\s*الطلب)?|order|item|items|product|content|contents|description)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'notes',
    regex:
      /^(?:ملاحظات|ملاحظة|ملاحظه|ملحوظة|ملحوظه|ملاحظات\s*للمندوب|علامه\s*مميزه|علامة\s*مميزة|تنبيه|note|notes)\s*[:\-–—=]+\s*(.+)$/i,
  },
];

const ADDRESS_KEYWORDS_REGEX =
  /(?:شارع|ش\.|ش\s|عماره|عمارة|برج|عقار|دور|الدور|شقه|شقة|بجوار|جنب|امام|أمام|مقابل|ورا|خلف|ميدان|حي|مدينه|مدينة|منطقه|منطقة|كمبوند|تجمع|محور|طريق|كوبري|ناصيه|ناصية|مول|مسجد|كنيسه|كنيسة|مستشفي|مستشفى|مدرسه|مدرسة|جامعه|جامعة|مترو|محطه|محطة|مجاورة|مجاوره|فيلات|فيلا|street|st\.?|bldg|apt|floor)/i;

const ORDER_KEYWORDS_REGEX =
  /(?:تيشيرت|قميص|بنطلون|فستان|جاكت|هودي|حذاء|شوز|كوتشي|شنطه|شنطة|ساعه|ساعة|عطر|برفان|كريم|شامبو|علبه|علبة|طرد|كارتونه|كرتونه|كرتونة|بوكس|مقاس|لون|قطع|قطعه|قطعة|عدد|جهاز|موبايل|سماعه|سماعة|كتاب|اكسسوار|طقم|بيجامه|بيجامة|عبايه|عباية|خاتم|سلسله|سلسلة|وجبه|وجبة|ساندوتش|بيتزا|كريب|اوردر|أوردر)/i;

const INLINE_NOTES_REGEX =
  /(?:لو\s*(?:الرقم\s*)?مقفول(?:\s*واتس(?:اب)?)?|لو\s*مردش|ابعت(?:\s*لي|\s*له)?\s*واتس(?:اب)?|اتصل(?:\s*قبل\s*(?:ما\s*)?(?:توصل|الوصول|المجيء))?|قبل\s*(?:المغرب|العصر|الظهر|الساعة\s*\d+|الساعه\s*\d+|\d+\s*(?:م|ص|مساءً?|صباحاً?))|بعد\s*(?:المغرب|العصر|الظهر|الساعة\s*\d+|الساعه\s*\d+|\d+\s*(?:م|ص|مساءً?|صباحاً?))|لا\s*(?:ترن|تضرب)\s*الجرس|بدون\s*رن|علامه\s*مميزه|علامة\s*مميزة|يسلم\s*ل(?:لأمن|لامن|لحارس|لبواب)|مع\s*(?:الحارس|البواب|الامن|الأمن))/i;

/**
 * Strips phone numbers, building/floor/apt/unit numbers, and quantity expressions
 * before scanning for COD price so numbers never get confused.
 */
function maskNonPriceNumbers(text: string): string {
  return text
    // Mask Egyptian & Gulf phone numbers (10-13 digits or spaced 01x xxxx xxxx)
    .replace(/(?:\+?20|0020)?[\s\-()]*0?1[0125][\s-]?\d{3,4}[\s-]?\d{4,5}/g, ' ')
    .replace(/\b\+?\d{9,13}\b/g, ' ')
    // Mask building / floor / apt / villa / street numbers
    .replace(
      /(?:عماره|عمارة|برج|عقار|دور|الدور|شقه|شقة|فيلا|وحده|وحدة|بوابه|بوابة|مجاورة|مجاوره|بلوك|مربع|قطعة\s*أرض|قطعه\s*ارض|بدروم|منزل|بيت|رقم|ش|شارع|bldg|floor|apt|unit|no\.?)\s*[:\-–—#.]*\s*\d{1,5}(?:\s*[أ-يa-z])?/gi,
      ' '
    )
    // Mask explicit quantities (e.g., "عدد 2", "2 قطعة", "x3")
    .replace(/(?:عدد|العدد|كمية|الكمية|كميه|الكميه|qty|quantity)\s*[:\-–—=]*\s*\d{1,3}/gi, ' ')
    .replace(/\b\d{1,3}\s*(?:قطع|قطعه|قطعة|علب|علبه|علبة|بوكس|وجبه|وجبة|طقم|حبه|حبة|زجاجه|زجاجة|كيس|عبوه|عبوة|pcs?|pieces?)\b/gi, ' ')
    .replace(/(?:^|\s)[x×*]\s*\d{1,3}(?=\s|$)/gi, ' ')
    .replace(/\b\d{1,3}\s*[x×](?=\s|$)/gi, ' ')
    // Mask time tokens like "الساعة 5" or "5 م"
    .replace(/(?:الساعه|الساعة)\s*\d{1,2}(?::\d{2})?/gi, ' ')
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ');
}

function extractQuantityFromText(raw: string): number | undefined {
  const clean = normalizeDigits(raw);

  // "قطعتين" / "علبتين" / "حبتين"
  if (/(?:قطعتين|علبتين|حبتين|طقمين|بوكسين|وجبتين)/.test(clean)) {
    return 2;
  }

  // "عدد 2" / "الكمية: 3"
  const labeledQty = clean.match(
    /(?:عدد(?:\s*القطع)?|العدد|كميه|كمية|الكميه|الكمية|qty|quantity|pieces)\s*[:\-–—=\s]\s*(\d{1,3})\b/i
  );
  if (labeledQty) {
    const val = parseInt(labeledQty[1], 10);
    if (val >= 1 && val <= 500) return val;
  }

  // "2 قطعة" / "3 علب" / "2 pcs"
  const beforeUnit = clean.match(
    /(?<!\d)(\d{1,3})\s*(?:قطع|قطعه|قطعة|علب|علبه|علبة|بوكسات|بوكس|وجبات|وجبه|وجبة|اطقم|أطقم|طقم|حبات|حبه|حبة|زجاجات|زجاجه|زجاجة|اكواب|أكواب|اكياس|أكياس|كيس|عبوات|عبوه|عبوة|pcs?|pieces?)\b/i
  );
  if (beforeUnit) {
    const val = parseInt(beforeUnit[1], 10);
    if (val >= 1 && val <= 500) return val;
  }

  // "x3" / "×2" / "2x"
  const xPrefix = clean.match(/(?:^|\s)[x×]\s*(\d{1,3})(?=\s|$|[.,،\-])/i);
  if (xPrefix) {
    const val = parseInt(xPrefix[1], 10);
    if (val >= 1 && val <= 500) return val;
  }
  const xSuffix = clean.match(/(?:^|\s)(\d{1,3})\s*[x×](?=\s|$|[.,،\-])/i);
  if (xSuffix) {
    const val = parseInt(xSuffix[1], 10);
    if (val >= 1 && val <= 500) return val;
  }

  return undefined;
}

function extractPriceFromText(raw: string): number | undefined {
  const clean = normalizeDigits(raw);

  // 1. Explicit labeled price inside inline text (e.g. "السعر 250" or "الإجمالي: 1500 ج")
  const labeledMatch = clean.match(
    /(?:السعر|سعر|المبلغ(?:\s*المطلوب|\s*للتحصيل)?|الحساب|الاجمالي|الإجمالي|إجمالي|اجمالي|التحصيل|مطلوب(?:\s*تحصيل)?|بـ|ب|cod|price|total|amount)\s*[:\-–—=\s]\s*(\d{2,6}(?:\.\d{1,2})?)(?!\d)/i
  );
  if (labeledMatch) {
    const val = parseFloat(labeledMatch[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  // Mask out phones, building/floor/apt, and quantities before currency/bare-number scan
  const safe = maskNonPriceNumbers(clean);

  // 2. Price with currency token right after (e.g. "250 ج" / "300 جنيه" / "450 egp")
  const currencyAfterMatch = safe.match(
    /(?<!\d)(\d{2,6}(?:\.\d{1,2})?)\s*(?:ج\.?م\.?|جنيه|جنبه|جنية|ج\b|egp|l\.?e\.?|ر\.?س\.?|ريال|sar|د\.?إ\.?|درهم|aed|د\.?ك|kwd|كاش)/i
  );
  if (currencyAfterMatch) {
    const val = parseFloat(currencyAfterMatch[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  // 3. Price with currency token right before (e.g. "EGP 450")
  const currencyBeforeMatch = safe.match(
    /(?:egp|l\.?e\.?|sar|aed|kwd|ج\.?م\.?|جنيه)\s*(\d{2,6}(?:\.\d{1,2})?)/i
  );
  if (currencyBeforeMatch) {
    const val = parseFloat(currencyBeforeMatch[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  // 4. Re-check labeled price on safe string just in case
  const safeLabeled = safe.match(
    /(?:السعر|سعر|المبلغ|الحساب|الاجمالي|الإجمالي|إجمالي|اجمالي|التحصيل|مطلوب|cod|price|total|amount)\s*[:\-–—=\s]*(\d{2,6}(?:\.\d{1,2})?)/i
  );
  if (safeLabeled) {
    const val = parseFloat(safeLabeled[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  return undefined;
}

/**
 * Matches governorate & area STRICTLY against the merchant's package (`meta.php`).
 * Sorts longest area name first so phrases like "العاشر من رمضان" or "مدينة نصر"
 * match accurately before shorter partial words.
 */
export function matchPackageRegion(
  rawText: string,
  governorates: GovernorateOption[],
  areas: AreaOption[]
): { governorateId?: string; areaId?: string; matchedFromText: boolean } {
  const validGovs = governorates.filter((g) => isPositiveId(g.id));
  const validGovIds = new Set(validGovs.map((g) => g.id));
  const validAreas = areas.filter(
    (a) =>
      isPositiveId(a.id) &&
      (!a.governorateId || validGovIds.size === 0 || validGovIds.has(a.governorateId))
  );

  const normText = normalizeArabicText(rawText);
  const bareText = stripLeadingAlPhrase(normText);

  let matchedArea: AreaOption | undefined;
  let matchedGov: GovernorateOption | undefined;

  // 1. Longest area name first across the merchant's allowed package areas
  const sortedAreas = [...validAreas].sort(
    (a, b) => normalizeArabicText(b.name).length - normalizeArabicText(a.name).length
  );
  for (const area of sortedAreas) {
    if (containsArabicTerm(normText, bareText, area.name)) {
      matchedArea = area;
      break;
    }
  }

  // Infer parent governorate from matched area
  if (matchedArea?.governorateId) {
    matchedGov = validGovs.find((g) => g.id === matchedArea!.governorateId);
  }

  // 2. If no governorate yet, match longest governorate name first
  if (!matchedGov) {
    const sortedGovs = [...validGovs].sort(
      (a, b) => normalizeArabicText(b.name).length - normalizeArabicText(a.name).length
    );
    for (const gov of sortedGovs) {
      if (containsArabicTerm(normText, bareText, gov.name)) {
        matchedGov = gov;
        break;
      }
    }
  }

  // 3. If governorate matched without area, check areas strictly inside that governorate
  if (matchedGov && !matchedArea) {
    const govAreas = validAreas
      .filter((a) => !a.governorateId || a.governorateId === matchedGov!.id)
      .sort((a, b) => normalizeArabicText(b.name).length - normalizeArabicText(a.name).length);
    for (const area of govAreas) {
      if (containsArabicTerm(normText, bareText, area.name)) {
        matchedArea = area;
        break;
      }
    }
  }

  const matchedFromText = Boolean(matchedGov || matchedArea);

  // 4. Single-governorate package: automatically select it even if omitted in text
  if (!matchedGov && validGovs.length === 1) {
    matchedGov = validGovs[0];
  }

  // 5. Single-area under matched governorate: automatically select it as well
  if (matchedGov && !matchedArea) {
    const govAreas = validAreas.filter(
      (a) => !a.governorateId || a.governorateId === matchedGov!.id
    );
    if (govAreas.length === 1) {
      matchedArea = govAreas[0];
    }
  }

  return {
    governorateId: matchedGov?.id,
    areaId: matchedArea?.id,
    matchedFromText: matchedFromText || Boolean(matchedGov && validGovs.length === 1),
  };
}

export function cleanStandalonePhone(raw: string): string {
  const digits = normalizeDigits(raw).replace(/[^\d+]/g, '');
  if (digits.startsWith('+20')) {
    const rest = digits.slice(3);
    return rest.startsWith('0') ? rest : `0${rest}`;
  }
  if (digits.startsWith('0020')) {
    const rest = digits.slice(4);
    return rest.startsWith('0') ? rest : `0${rest}`;
  }
  if (/^201[0125]\d{8}$/.test(digits)) {
    return digits.slice(2);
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

  // 3. Split lines (also split on common single-line separators like " - " or " | ")
  const rawLines = working
    .split(/\n+/)
    .flatMap((line) => {
      const trimmed = line.trim();
      if (!trimmed) return [];
      if (/\s[-–|]\s+/.test(trimmed)) {
        const hasLabelsOrMulti =
          /\s[-–|]\s+(?:الاسم|رقم|الموبايل|موبايل|الهاتف|العنوان|السعر|المبلغ|الإجمالي|الاجمالي|الطلب|الأوردر|الاوردر|الكمية|العدد|ملاحظات|name|phone|address|price|order|note)/i.test(
            trimmed
          ) || trimmed.split(/\s+[-–|]\s+/).length >= 3;
        if (hasLabelsOrMulti) {
          return trimmed.split(/\s*[-–|]\s+/);
        }
      }
      return [trimmed];
    })
    .map((l) => l.replace(/^[•*\-–—✅📍📞📱💰📦📝🔹🔸👉🟢🔵🟡⭐]\s*/u, '').trim())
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
          case 'quantity': {
            const q = parseInt(normalizeDigits(val).replace(/[^\d]/g, ''), 10);
            if (!Number.isNaN(q) && q >= 1 && q <= 500) {
              result.quantity = q;
            }
            break;
          }
          case 'price': {
            if (PREPAID_REGEX.test(val)) {
              result.paymentMethod = 'prepaid';
              result.codAmount = 0;
            } else {
              const extracted = extractPriceFromText(val);
              const fallbackNum = parseFloat(normalizeDigits(val).replace(/[^\d.]/g, ''));
              const pNum = extracted !== undefined ? extracted : fallbackNum;
              if (!Number.isNaN(pNum) && pNum >= 0 && pNum < 200000) {
                result.codAmount = pNum;
                result.paymentMethod = pNum === 0 ? 'prepaid' : 'cod';
              }
            }
            break;
          }
          case 'content': {
            result.contentDescription = result.contentDescription
              ? `${result.contentDescription}، ${val}`
              : val;
            if (!result.quantity) {
              const q = extractQuantityFromText(val);
              if (q && q > 1) result.quantity = q;
            }
            break;
          }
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

  // 5. Extract inline quantity (e.g. "عدد 2" / "2 قطعة" / "x3")
  if (!result.quantity) {
    for (const line of leftoversAfterPhone) {
      const q = extractQuantityFromText(line);
      if (q && q >= 1) {
        result.quantity = q;
        break;
      }
    }
  }

  // 6. Extract inline courier notes (e.g. "لو مقفول واتساب", "قبل المغرب")
  const leftoversAfterNotes: string[] = [];
  for (const line of leftoversAfterPhone) {
    const noteMatch = line.match(INLINE_NOTES_REGEX);
    if (noteMatch) {
      const isPureNote =
        !ADDRESS_KEYWORDS_REGEX.test(line) &&
        !ORDER_KEYWORDS_REGEX.test(line) &&
        extractPriceFromText(line) === undefined;
      if (isPureNote) {
        result.notes = result.notes ? `${result.notes}، ${line}` : line;
        continue;
      }
      result.notes = result.notes ? `${result.notes}، ${noteMatch[0].trim()}` : noteMatch[0].trim();
      const cleaned = line.replace(noteMatch[0], ' ').replace(/\s+/g, ' ').trim();
      if (cleaned) leftoversAfterNotes.push(cleaned);
    } else {
      leftoversAfterNotes.push(line);
    }
  }

  // 7. Extract price from unlabeled lines (strictly ignoring phones, building/apt, and quantities)
  const leftoversAfterPrice: string[] = [];
  for (const line of leftoversAfterNotes) {
    let remaining = line;
    if (result.codAmount === undefined && result.paymentMethod !== 'prepaid') {
      const priceVal = extractPriceFromText(remaining);
      if (priceVal !== undefined) {
        result.codAmount = priceVal;
        result.paymentMethod = 'cod';
        const stripped = remaining
          .replace(
            /(?:السعر|سعر|المبلغ(?:\s*المطلوب|\s*للتحصيل)?|الحساب|الاجمالي|الإجمالي|إجمالي|اجمالي|التحصيل|مطلوب|cod|price|total|amount)?\s*[:\-–—=]?\s*\d{2,6}(?:\.\d{1,2})?\s*(?:ج\.?م\.?|جنيه|جنبه|جنية|ج\b|egp|l\.?e\.?|ر\.?س\.?|ريال|sar|د\.?إ\.?|درهم|aed|كاش)/gi,
            ''
          )
          .replace(
            /(?:السعر|سعر|المبلغ(?:\s*المطلوب|\s*للتحصيل)?|الحساب|الاجمالي|الإجمالي|إجمالي|اجمالي|التحصيل|مطلوب|cod|price|total|amount)\s*[:\-–—=\s]\s*\d{2,6}(?:\.\d{1,2})?/gi,
            ''
          )
          .replace(/^[:\-–—،,\s]+|[:\-–—،,\s]+$/g, '')
          .trim();
        remaining = stripped.length >= 2 ? stripped : '';
      } else if (/^\d{2,5}(?:\.\d{1,2})?$/.test(remaining)) {
        const numOnly = parseFloat(remaining);
        if (numOnly >= 15 && numOnly < 100000) {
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

  // 8. Classify remaining lines into name / address / content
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

  // If quantity was not explicitly detected yet, inspect contentDescription
  if (!result.quantity && result.contentDescription) {
    const q = extractQuantityFromText(result.contentDescription);
    if (q && q > 1) result.quantity = q;
  }

  // 9. Match governorate & area STRICTLY from merchant's package (meta.php)
  if (governorates.length > 0 || areas.length > 0) {
    const regionSearchSource = [result.address, rawText].filter(Boolean).join(' ');
    const matched = matchPackageRegion(regionSearchSource, governorates, areas);
    if (matched.governorateId) result.governorateId = matched.governorateId;
    if (matched.areaId) result.areaId = matched.areaId;
    result.regionMatchedFromText = matched.matchedFromText;
  }

  // 10. Build concise extracted fields summary for user feedback
  if (result.name) result.extractedFields.push('الاسم');
  if (result.phone) result.extractedFields.push('الموبايل');
  if (result.regionMatchedFromText) result.extractedFields.push('المنطقة');
  if (result.address) result.extractedFields.push('العنوان');
  if (result.contentDescription) result.extractedFields.push('محتوى الطلب');
  if (result.quantity && result.quantity > 1) result.extractedFields.push(`العدد (${result.quantity})`);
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
  missingRegion: boolean;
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
  else if (
    normalized
      .split('\n')
      .filter((l) => /^\s*(?:\d+[).\-:]|(?:اوردر|أوردر|طلب)\s*\d+)/i.test(l)).length >= 2
  ) {
    const parts: string[] = [];
    let current: string[] = [];
    for (const line of normalized.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^(?:\d+[).\-:]|(?:اوردر|أوردر|طلب)\s*\d+)/i.test(trimmed) && current.length > 0) {
        parts.push(current.join('\n'));
        current = [
          trimmed.replace(/^(?:\d+[).\-:]\s*|(?:اوردر|أوردر|طلب)\s*\d+\s*[:\-]?\s*)/i, ''),
        ];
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
  // Strategy 4: Multiple phone numbers across lines -> treat each line as an order
  else {
    const lines = normalized
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const phoneLineCount = lines.filter((l) =>
      /(?:0?1[0125]\d{8}|0?5\d{8}|\d{10,13})/.test(l.replace(/[\s-]/g, ''))
    ).length;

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
      const hasValidGov = isPositiveId(parsed.governorateId);
      return {
        ...parsed,
        localId: `bulk-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        rawBlock: cleanedBlock,
        missingPhone: cleanPhone.length < 8,
        missingAddress: !parsed.address || parsed.address.trim().length < 3,
        missingRegion: !hasValidGov || (governorates.length > 1 && !parsed.regionMatchedFromText),
      };
    })
    .filter((entry) => entry.rawBlock.length > 0);
}
