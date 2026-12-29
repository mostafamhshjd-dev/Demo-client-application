import { AreaOption, GovernorateOption, NeighborhoodOption } from '../types/logistics';
import { parseCoordinatesFromInput } from './esriGeocoder';

export interface ParsedWhatsAppOrder {
  phone?: string;
  secondaryPhone?: string;
  name?: string;
  address?: string;
  governorateId?: string;
  areaId?: string;
  neighborhoodId?: string;
  neighborhoodMatchedFromText?: boolean;
  regionMatchedFromText?: boolean;
  contentDescription?: string;
  quantity?: number;
  codAmount?: number;
  paymentMethod?: 'cod' | 'prepaid';
  prepaidHint?: boolean;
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
 * Checks whether an ID represents a valid positive numeric identifier.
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
 * Full Arabic normalization:
 * - Arabic/Persian digits -> English
 * - Remove tashkeel & tatweel
 * - أ/إ/آ/ٱ -> ا, ة -> ه, ى -> ي
 * - Remove symbols/punctuation and collapse whitespace
 */
export function normalizeArabicText(input: string): string {
  return normalizeDigits(input)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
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

function stripCommonAreaPrefixes(phrase: string): string {
  return phrase
    .replace(/^(?:مدينه|مدينة|منطقه|منطقة|حي|مركز)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .map(stripLeadingAlFromWord)
    .join(' ')
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsArabicTerm(haystackNorm: string, haystackBare: string, term: string): boolean {
  const normTerm = normalizeArabicText(term);
  if (normTerm.length < 2) return false;
  const bareTerm = stripCommonAreaPrefixes(normTerm);

  const testWordBounded = (hay: string, needle: string): boolean => {
    if (!needle || needle.length < 2) return false;
    const boundaryRe = new RegExp(`(?:^|\\s)${escapeRegExp(needle)}(?:$|\\s)`);
    if (boundaryRe.test(hay)) return true;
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
  /https?:\/\/(?:www\.)?(?:maps\.google\.[^\s]+|google\.[^\s/]+\/maps[^\s]*|goo\.gl\/maps[^\s]*|maps\.app\.goo\.gl[^\s]*)/gi;

// Matches Egyptian mobile numbers even with +20 / 0020 / 20 prefix and internal spaces or dashes
const EG_PHONE_GLOBAL_REGEX =
  /(?:\+?20|0020|\b20)?[\s\-()]*?(0?1[0125](?:[\s\-]?\d){8})\b/g;

const PHONE_REGEXES = [
  /(?:\+?20|0020|\b20)?[\s\-()]*?(0?1[0125](?:[\s\-]?\d){8})\b/,
  /(?:\+?966|00966)?[\s-]*?(0?5\d[\s-]?\d{3}[\s-]?\d{4})\b/,
  /(?:\+?971|00971)?[\s-]*?(0?5\d[\s-]?\d{3}[\s-]?\d{4})\b/,
  /(?:\+?962|00962)?[\s-]*?(0?7[789]\d{7})\b/,
  /(?:\+?965|00965)?[\s-]*?([569]\d{7})\b/,
  /\b(\+?\d{10,13})\b/,
];

const SECONDARY_PHONE_CUE_REGEX =
  /(?:تاني|ثاني|بديل|اخر|آخر|احتياطي|واتس(?:اب)?|للتواصل|اضافي|إضافي|رقم\s*2|رقم\s*آخر|رقم\s*تاني|رقم\s*ثاني|alternative|backup|whatsapp)/i;

const PREPAID_HINT_REGEX =
  /(?:مدفوع(?:\s*مسبقا|\s*بالكامل|\s*اون\s*لاين|\s*أون\s*لاين)?|خالص|تم\s*الدفع|محول|تم\s*التحويل|تحويل|انستا\s*باي|انستاباي|instapay|فودافون\s*كاش|vodafone\s*cash|prepaid|\bpaid\b)/i;

const LABELED_PATTERNS: Array<{
  key: 'name' | 'phone' | 'secondaryPhone' | 'address' | 'price' | 'content' | 'notes' | 'quantity';
  regex: RegExp;
}> = [
  {
    key: 'name',
    regex:
      /^(?:الاسم(?:\s*بالكامل|\s*الثلاثي)?|اسم(?:\s*العميل|\s*المستلم)?|المستلم|مستلم|العميل|باسم|استلام|name|customer|receiver)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'secondaryPhone',
    regex:
      /^(?:رقم\s*(?:تاني|ثاني|بديل|اخر|آخر|احتياطي|إضافي|اضافي|2|الواتس|واتس)|موبايل\s*(?:تاني|ثاني|بديل|احتياطي)|هاتف\s*بديل|بديل|احتياطي)\s*[:\-–—=]+\s*(.+)$/i,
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
      /^(?:السعر|سعر|المبلغ(?:\s*المطلوب|\s*للتخصيل|\s*للتحصيل)?|الحساب|حساب|الاجمالي|الإجمالي|إجمالي|اجمالي|التحصيل|مطلوب(?:\s*تحصيل)?|كاش|شامل|الدفع|cod|price|total|amount)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'content',
    regex:
      /^(?:الطلب|الأوردر|الاوردر|اوردر|أوردر|محتوي(?:\s*الطلب)?|محتوى(?:\s*الطلب)?|المحتوي|المحتوى|الاصناف|الأصناف|الصنف|المنتجات|المنتج|الوصف|التفاصيل|تفاصيل(?:\s*الطلب)?|عباره\s*عن|عبارة\s*عن|order|item|items|product|content|contents|description)\s*[:\-–—=]+\s*(.+)$/i,
  },
  {
    key: 'notes',
    regex:
      /^(?:ملاحظات|ملاحظة|ملاحظه|ملحوظة|ملحوظه|ملاحظات\s*للمندوب|العلامه|العلامة|علامه\s*مميزه|علامة\s*مميزة|قبل\s*الوصول|اتصل\s*قبلها|تنبيه|note|notes)\s*[:\-–—=]+\s*(.+)$/i,
  },
];

const ADDRESS_KEYWORDS_REGEX =
  /(?:شارع|ش\.|ش\s|عماره|عمارة|برج|عقار|دور|الدور|شقه|شقة|بجوار|جنب|امام|أمام|مقابل|ورا|خلف|ميدان|حي|مدينه|مدينة|منطقه|منطقة|كمبوند|تجمع|محور|طريق|كوبري|ناصيه|ناصية|مول|مسجد|كنيسه|كنيسة|مستشفي|مستشفى|مدرسه|مدرسة|جامعه|جامعة|مترو|محطه|محطة|مجاورة|مجاوره|فيلات|فيلا|بلوك|قطعه|قطعة|street|st\.?|bldg|apt|floor)/i;

const ORDER_KEYWORDS_REGEX =
  /(?:تيشيرت|قميص|بنطلون|فستان|جاكت|هودي|حذاء|شوز|كوتشي|شنطه|شنطة|ساعه|ساعة|عطر|برفان|كريم|شامبو|علبه|علبة|طرد|كارتونه|كرتونه|كرتونة|بوكس|مقاس|لون|قطع|قطعه|قطعة|عدد|جهاز|موبايل|سماعه|سماعة|كتاب|اكسسوار|طقم|بيجامه|بيجامة|عبايه|عباية|خاتم|سلسله|سلسلة|وجبه|وجبة|وجبات|ساندوتش|بيتزا|كريب|برجر|بطاطس|شاورما|فراخ|كيلو|صنف|مشروب|كيس|اوردر|أوردر)/i;

const INLINE_NOTES_REGEX =
  /(?:لو\s*(?:الرقم\s*)?مقفول(?:\s*واتس(?:اب)?)?|لو\s*مردش|ابعت(?:\s*لي|\s*له)?\s*واتس(?:اب)?|اتصل(?:\s*قبل(?:\s*ما)?\s*(?:توصل|الوصول|المجيء|ها))?|قبل\s*(?:الوصول|المغرب|العصر|الظهر|الساعة\s*\d+|الساعه\s*\d+|\d+\s*(?:م|ص|مساءً?|صباحاً?))|بعد\s*(?:المغرب|العصر|الظهر|الساعة\s*\d+|الساعه\s*\d+|\d+\s*(?:م|ص|مساءً?|صباحاً?))|لا\s*(?:ترن|تضرب)\s*الجرس|بدون\s*رن|علامه\s*مميزه|علامة\s*مميزة|يسلم\s*ل(?:لأمن|لامن|لحارس|لبواب)|مع\s*(?:الحارس|البواب|الامن|الأمن))/i;

const QUANTITY_UNIT_PATTERN =
  '(?:قطع|قطعه|قطعة|علب|علبه|علبة|بوكسات|بوكس|وجبات|وجبه|وجبة|ساندوتشات|ساندوتش|سندوتش|اكواب|أكواب|اكياس|أكياس|كيس|شنط|شنطه|شنطة|كراتين|كرتونه|كرتونة|طرود|طرد|كيلو|كجم|اصناف|أصناف|صنف|اطقم|أطقم|طقم|حبات|حبه|حبة|زجاجات|زجاجه|زجاجة|عبوات|عبوه|عبوة|برجر|بطاطس|بيتزا|كريب|شاورما|كانز|بيبسي|مشروب|pcs?|pieces?)';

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
    return `0${digits.slice(2)}`;
  }
  if (/^1[0125]\d{8}$/.test(digits)) {
    return `0${digits}`;
  }
  return digits.replace(/^\+/, '');
}

/**
 * Extracts all distinct normalized Egyptian mobile numbers (`01[0125]\d{8}`) from a string.
 */
function extractEgyptianPhonesFromLine(line: string): Array<{ raw: string; normalized: string; index: number }> {
  const clean = normalizeDigits(line);
  const found: Array<{ raw: string; normalized: string; index: number }> = [];
  const regex = new RegExp(EG_PHONE_GLOBAL_REGEX.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = regex.exec(clean)) !== null) {
    const norm = cleanStandalonePhone(m[0]);
    if (/^01[0125]\d{8}$/.test(norm)) {
      found.push({ raw: m[0], normalized: norm, index: m.index });
    }
  }
  return found;
}

/**
 * Removes Google Maps URLs, phone numbers, address unit numbers (building/floor/apt/etc.),
 * and quantities before price detection so non-price numbers never get confused with COD.
 */
function maskNonPriceNumbers(text: string): string {
  return text
    .replace(MAPS_URL_REGEX, ' ')
    // Mask Egyptian & Gulf phone numbers (including spaced/dashed 010 1234 5678)
    .replace(/(?:\+?20|0020|\b20)?[\s\-()]*0?1[0125](?:[\s\-]?\d){8}/g, ' ')
    .replace(/\b\+?\d{9,13}\b/g, ' ')
    // Mask building / floor / apt / block / plot / neighborhood / villa / street numbers
    .replace(
      /(?:عماره|عمارة|برج|عقار|دور|الدور|شقه|شقة|فيلا|وحده|وحدة|بوابه|بوابة|مجاورة|مجاوره|بلوك|مربع|قطعه\s*ارض|قطعة\s*أرض|قطعه|قطعة|حي|بدروم|منزل|بيت|رقم|ش\.|شارع|bldg|floor|apt|unit|no\.?)\s*[:\-–—#.]*\s*\d{1,5}(?:\s*[أ-يa-z])?/gi,
      ' '
    )
    // Mask explicit quantities (e.g. "عدد 2", "2 قطعة", "x3", "2 برجر")
    .replace(/(?:عدد|العدد|كميه|كمية|الكميه|الكمية|qty|quantity)\s*[:\-–—=]*\s*\d{1,3}/gi, ' ')
    .replace(
      new RegExp(`(?<!\\d)\\d{1,3}\\s*${QUANTITY_UNIT_PATTERN}(?=$|[\\s.,،؛\\-–—/+)])`, 'gi'),
      ' '
    )
    .replace(/(?:^|\s)[x×*]\s*\d{1,3}(?=\s|$)/gi, ' ')
    .replace(/\b\d{1,3}\s*[x×](?=\s|$)/gi, ' ')
    // Mask time tokens like "الساعة 5" or "5 م" or "17:30"
    .replace(/(?:الساعه|الساعة)\s*\d{1,2}(?::\d{2})?/gi, ' ')
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ');
}

/**
 * Extracts total quantity from text, including summing multiple item quantities
 * like "2 برجر + 1 بطاطس" -> 3.
 */
function extractQuantityFromText(raw: string): number | undefined {
  const clean = normalizeDigits(raw).replace(MAPS_URL_REGEX, ' ');

  // Explicit labeled total quantity first (e.g. "العدد: 3" or "كمية 2")
  const labeledQty = clean.match(
    /(?:عدد(?:\s*القطع)?|العدد|كميه|كمية|الكميه|الكمية|qty|quantity|pieces)\s*[:\-–—=\s]\s*(\d{1,3})\b/i
  );
  if (labeledQty) {
    const val = parseInt(labeledQty[1], 10);
    if (val >= 1 && val <= 500) return val;
  }

  // Sum multiple item quantities joined with "+" / "و" / "," (e.g. "2 برجر + 1 بطاطس")
  const multiRe = new RegExp(
    `(?<!\\d)(\\d{1,3})\\s*${QUANTITY_UNIT_PATTERN}(?=$|[\\s.,،؛\\-–—/+)])`,
    'gi'
  );
  let totalSum = 0;
  let matchCount = 0;
  let m: RegExpExecArray | null;
  while ((m = multiRe.exec(clean)) !== null) {
    const v = parseInt(m[1], 10);
    if (v >= 1 && v <= 200) {
      totalSum += v;
      matchCount += 1;
    }
  }
  if (matchCount >= 2 && totalSum > 0 && totalSum <= 500) {
    return totalSum;
  }
  if (matchCount === 1 && totalSum > 0) {
    return totalSum;
  }

  // Dual Arabic words ("قطعتين", "علبتين", "وجبتين")
  if (/(?:قطعتين|علبتين|حبتين|طقمين|بوكسين|وجبتين|كيسين|شنطتين)/.test(clean)) {
    return 2;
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
  const clean = normalizeDigits(raw).replace(MAPS_URL_REGEX, ' ');

  // Priority 1: Explicit labeled price (mask phone/address words on the remaining tail only)
  const labeledMatch = clean.match(
    /(?:السعر|سعر|المطلوب|التحصيل|الإجمالي|الاجمالي|اجمالي|مبلغ|المبلغ(?:\s*المطلوب|\s*للتحصيل)?|حساب|الحساب|cod|total|price|amount|كاش|شامل|بـ)\s*[:\-–—=\s]\s*(\d{2,6}(?:\.\d{1,2})?)(?!\d)/i
  );
  if (labeledMatch) {
    const val = parseFloat(labeledMatch[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  // Priority 2: Number before/after currency on strictly masked text
  const safe = maskNonPriceNumbers(clean);

  const currencyAfterMatch = safe.match(
    /(?<!\d)(\d{2,6}(?:\.\d{1,2})?)\s*(?:ج\.?م\.?|جنيهات|جنيه|جنبه|جنية|ج(?=$|[\s.,،؛\-–—/+)])|egp|l\.?e\.?|le\b|ر\.?س\.?|ريال|sar|د\.?إ\.?|درهم|aed|د\.?ك|kwd|كاش)/i
  );
  if (currencyAfterMatch) {
    const val = parseFloat(currencyAfterMatch[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  const currencyBeforeMatch = safe.match(
    /(?:egp|l\.?e\.?|le\b|sar|aed|kwd|ج\.?م\.?|جنيهات|جنيه)\s*(\d{2,6}(?:\.\d{1,2})?)/i
  );
  if (currencyBeforeMatch) {
    const val = parseFloat(currencyBeforeMatch[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  const safeLabeled = safe.match(
    /(?:السعر|سعر|المطلوب|التحصيل|الإجمالي|الاجمالي|اجمالي|مبلغ|المبلغ|حساب|الحساب|cod|total|price|amount|كاش|شامل)\s*[:\-–—=\s]*(\d{2,6}(?:\.\d{1,2})?)/i
  );
  if (safeLabeled) {
    const val = parseFloat(safeLabeled[1]);
    if (!Number.isNaN(val) && val > 0 && val < 200000) return val;
  }

  return undefined;
}

/**
 * Matches governorate & area STRICTLY against the merchant's active package (`meta.php`).
 * Longest area name first, supporting shortcuts like stripping "ال" and "مدينة".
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
  const bareText = stripCommonAreaPrefixes(normText);

  let matchedArea: AreaOption | undefined;
  let matchedGov: GovernorateOption | undefined;

  // 1. Longest area name first across merchant's allowed package areas
  const sortedAreas = [...validAreas].sort(
    (a, b) => normalizeArabicText(b.name).length - normalizeArabicText(a.name).length
  );
  for (const area of sortedAreas) {
    if (containsArabicTerm(normText, bareText, area.name)) {
      matchedArea = area;
      break;
    }
  }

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

  // 4. Single-governorate package: automatically select it
  if (!matchedGov && validGovs.length === 1) {
    matchedGov = validGovs[0];
  }

  // 5. Single-area under matched governorate: automatically select it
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

function stripNeighborhoodPrefixes(phrase: string): string {
  return phrase
    .replace(/^(?:الحي|حي|المجاوره|المجاورة|مجاوره|مجاورة|المنطقه|المنطقة|منطقه|منطقة)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .map(stripLeadingAlFromWord)
    .join(' ')
    .trim();
}

const GENERIC_ORDINAL_WORDS = new Set([
  'اول',
  'ثاني',
  'تاني',
  'ثالث',
  'تالت',
  'رابع',
  'خامس',
  'سادس',
  'سابع',
  'ثامن',
  'تامن',
  'تاسع',
  'عاشر',
  'حادي',
  'شرقي',
  'غربي',
  'بحري',
  'قبلي',
  'جديد',
  'قديم',
  'شمالي',
  'جنوبي',
]);

function normalizeNoAl(input: string): string {
  return normalizeArabicText(input)
    .split(/\s+/)
    .filter(Boolean)
    .map(stripLeadingAlFromWord)
    .join(' ')
    .trim();
}

/**
 * Matches a neighborhood strictly inside the already-matched `areaId` using
 * Arabic normalization (hamzas, ta marbuta, ya, digits, spaces, and `ال` / `حي` / `مجاورة`)
 * plus optional English `nameEn` matching. Never blocks submission if unmatched.
 */
export function matchAreaNeighborhood(
  rawText: string,
  areaId: string | undefined,
  neighborhoods: NeighborhoodOption[] = [],
  neighborhoodsByArea: Record<string, NeighborhoodOption[]> = {},
  matchedAreaName?: string
): NeighborhoodOption | undefined {
  if (!isPositiveId(areaId) || !rawText || !rawText.trim()) return undefined;
  const areaKey = String(areaId).trim();
  const fromMap = neighborhoodsByArea[areaKey];
  const candidates = (
    Array.isArray(fromMap) && fromMap.length > 0
      ? fromMap
      : neighborhoods.filter((n) => String(n.areaId).trim() === areaKey)
  ).filter((n) => isPositiveId(n.id) && (n.name || n.nameEn));

  if (candidates.length === 0) return undefined;

  const normText = normalizeArabicText(rawText);
  const normTextNoAl = normalizeNoAl(rawText);
  const areaNoAlTokens = new Set(
    matchedAreaName ? normalizeNoAl(matchedAreaName).split(/\s+/).filter(Boolean) : []
  );

  const testBounded = (hay: string, needle: string): boolean => {
    if (!hay || !needle || needle.length < 2) return false;
    const re = new RegExp(`(?:^|\\s)${escapeRegExp(needle)}(?:$|\\s)`);
    return re.test(hay);
  };

  // Match longest candidate name first to prefer specific neighborhood names
  const sorted = [...candidates].sort((a, b) => {
    const lenA = Math.max(
      normalizeArabicText(a.name || '').length,
      normalizeArabicText(a.nameEn || '').length
    );
    const lenB = Math.max(
      normalizeArabicText(b.name || '').length,
      normalizeArabicText(b.nameEn || '').length
    );
    return lenB - lenA;
  });

  // Pass 1: Strict normalized match keeping structural prefixes (حي / مجاورة) intact
  // Handles hamzas, ة/ه, ى/ي, Arabic/English digits, and leading ال (e.g. "مجاوره ١٤" -> "المجاورة 14")
  for (const nb of sorted) {
    if (nb.name) {
      const normTerm = normalizeArabicText(nb.name);
      const normTermNoAl = normalizeNoAl(nb.name);
      if (
        (normTerm.length >= 2 && testBounded(normText, normTerm)) ||
        (normTermNoAl.length >= 2 && testBounded(normTextNoAl, normTermNoAl))
      ) {
        return nb;
      }
    }
    if (nb.nameEn) {
      const normEn = normalizeArabicText(nb.nameEn);
      if (normEn.length >= 2 && testBounded(normText, normEn)) {
        return nb;
      }
    }
  }

  // Pass 2: Fallback stripping prefix (حي / مجاورة) ONLY for distinctive non-numeric,
  // non-ordinal words that do NOT collide with the matched area's own name
  // (prevents "الحي العاشر" from matching "العاشر من رمضان" or "مجاورة 14" from matching "عمارة 14")
  for (const nb of sorted) {
    if (!nb.name) continue;
    const normTerm = normalizeArabicText(nb.name);
    const bareTerm = stripNeighborhoodPrefixes(normTerm);
    if (
      bareTerm.length >= 4 &&
      bareTerm !== normalizeNoAl(nb.name) &&
      !/\d/.test(bareTerm) &&
      !GENERIC_ORDINAL_WORDS.has(bareTerm) &&
      !areaNoAlTokens.has(bareTerm) &&
      testBounded(normTextNoAl, bareTerm)
    ) {
      return nb;
    }
  }

  return undefined;
}

function isLikelyShortNameLine(line: string): boolean {
  const trimmed = line.replace(/^[•*\-–—✅📍📞📱💰📦📝🔹🔸👉🟢🔵🟡⭐]+\s*/u, '').trim();
  if (!trimmed) return false;
  if (/^(?:الاسم|اسم|العميل|باسم|المستلم|مستلم|استلام)\s*[:\-–—=]/i.test(trimmed)) return true;
  if (/\d/.test(trimmed)) return false;
  if (trimmed.length > 36) return false;
  if (ADDRESS_KEYWORDS_REGEX.test(trimmed)) return false;
  if (ORDER_KEYWORDS_REGEX.test(trimmed)) return false;
  if (PREPAID_HINT_REGEX.test(trimmed)) return false;
  if (INLINE_NOTES_REGEX.test(trimmed)) return false;
  if (/^(?:العنوان|المبلغ|السعر|الطلب|ملاحظ|الكمية|العدد|الإجمالي|الاجمالي)/i.test(trimmed)) {
    return false;
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= 4;
}

/**
 * Splits a single chunk containing multiple distinct Egyptian mobile numbers
 * using Phone-Anchor Segmentation, keeping secondary/backup phones inside the same order.
 */
function segmentBlockByPhoneAnchor(block: string): string[] {
  const lines = block
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length <= 1) return [block];

  // Quick check: distinct Egyptian mobiles inside this block
  const distinctPhones = new Set<string>();
  lines.forEach((l) => {
    extractEgyptianPhonesFromLine(l).forEach((p) => distinctPhones.add(p.normalized));
  });
  if (distinctPhones.size <= 1) {
    return [block];
  }

  const segments: string[][] = [];
  let current: string[] = [];
  let currentPrimaryPhone: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const phonesInLine = extractEgyptianPhonesFromLine(line);

    if (phonesInLine.length === 0) {
      current.push(line);
      continue;
    }

    const firstPhone = phonesInLine[0].normalized;

    // First phone encountered in current order
    if (!currentPrimaryPhone) {
      currentPrimaryPhone = firstPhone;
      current.push(line);
      continue;
    }

    // Same phone repeated -> keep in same order
    if (firstPhone === currentPrimaryPhone) {
      current.push(line);
      continue;
    }

    // Check whether this phone is clearly a secondary/backup phone for the SAME order
    const prevLine = current.length > 0 ? current[current.length - 1] : '';
    const isSecondaryByCue =
      SECONDARY_PHONE_CUE_REGEX.test(line) ||
      (prevLine && /[:\-–—]\s*$/.test(prevLine) && SECONDARY_PHONE_CUE_REGEX.test(prevLine));
    const hasPhoneSepOnSameLine =
      phonesInLine.length >= 2 && /[/\-–|،,]|(?:\s+و\s+)/.test(line);

    if (isSecondaryByCue || hasPhoneSepOnSameLine) {
      current.push(line);
      continue;
    }

    // Otherwise, this starts a NEW order! Pull preceding short customer name line if present.
    let carriedNameLine: string | null = null;
    if (current.length > 0 && isLikelyShortNameLine(current[current.length - 1])) {
      // Ensure we don't steal the only line if it already belongs to the previous order
      if (current.length >= 2) {
        carriedNameLine = current.pop()!;
      }
    }

    if (current.length > 0) {
      segments.push(current);
    }

    current = carriedNameLine ? [carriedNameLine, line] : [line];
    currentPrimaryPhone = firstPhone;
  }

  if (current.length > 0) {
    segments.push(current);
  }

  return segments.map((seg) => seg.join('\n').trim()).filter(Boolean);
}

export function parseWhatsAppOrderText(
  rawText: string,
  governorates: GovernorateOption[] = [],
  areas: AreaOption[] = [],
  neighborhoods: NeighborhoodOption[] = [],
  neighborhoodsByArea: Record<string, NeighborhoodOption[]> = {}
): ParsedWhatsAppOrder {
  const result: ParsedWhatsAppOrder = { extractedFields: [] };
  if (!rawText || !rawText.trim()) return result;

  let working = normalizeDigits(rawText).replace(/\r/g, '\n').trim();

  // 1. Extract Google Maps URL if present (preserving links)
  const urlMatches = working.match(MAPS_URL_REGEX);
  if (urlMatches && urlMatches.length > 0) {
    result.mapsUrl = urlMatches[0].trim();
    const coords = parseCoordinatesFromInput(result.mapsUrl);
    if (coords) {
      result.lat = coords.lat;
      result.lng = coords.lng;
    }
    working = working.replace(MAPS_URL_REGEX, ' ');
  }

  // 2. Detect explicit prepaid hint (visual review alert — never blindly force COD to 0 if a price exists)
  if (PREPAID_HINT_REGEX.test(working)) {
    result.prepaidHint = true;
  }

  // 3. Split lines (also split on inline separators when multiple labeled fields share one line)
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
    .map((l) => l.replace(/^[•*\-–—✅📍📞📱💰📦📝🔹🔸👉🟢🔵🟡⭐]+\s*/u, '').trim())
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
          case 'secondaryPhone': {
            const sp = cleanStandalonePhone(val);
            if (sp.length >= 8 && !result.secondaryPhone && sp !== result.phone) {
              result.secondaryPhone = sp;
            }
            break;
          }
          case 'phone': {
            const egPhones = extractEgyptianPhonesFromLine(val);
            if (egPhones.length > 0) {
              if (!result.phone) result.phone = egPhones[0].normalized;
              else if (!result.secondaryPhone && egPhones[0].normalized !== result.phone) {
                result.secondaryPhone = egPhones[0].normalized;
              }
              if (egPhones.length >= 2 && !result.secondaryPhone) {
                const second = egPhones.find((p) => p.normalized !== result.phone);
                if (second) result.secondaryPhone = second.normalized;
              }
            } else {
              const p = cleanStandalonePhone(val);
              if (p.length >= 8) {
                if (!result.phone) result.phone = p;
                else if (!result.secondaryPhone && p !== result.phone) result.secondaryPhone = p;
              }
            }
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
            if (PREPAID_HINT_REGEX.test(val) && !/\d{2,}/.test(val)) {
              result.prepaidHint = true;
            } else {
              const extracted = extractPriceFromText(val);
              const fallbackNum = parseFloat(normalizeDigits(val).replace(/[^\d.]/g, ''));
              const pNum = extracted !== undefined ? extracted : fallbackNum;
              if (!Number.isNaN(pNum) && pNum >= 0 && pNum < 200000) {
                result.codAmount = pNum;
                if (pNum === 0 && result.prepaidHint) {
                  result.paymentMethod = 'prepaid';
                } else if (pNum > 0) {
                  result.paymentMethod = 'cod';
                }
              }
            }
            break;
          }
          case 'content': {
            result.contentDescription = result.contentDescription
              ? `${result.contentDescription}، ${val}`
              : val;
            const q = extractQuantityFromText(val);
            if (q && q >= 1 && (!result.quantity || q > result.quantity)) {
              result.quantity = q;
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

  // 4. Extract primary & secondary phones from unlabeled lines
  const leftoversAfterPhone: string[] = [];
  for (const line of unlabeledLines) {
    let remaining = line;
    const egPhones = extractEgyptianPhonesFromLine(remaining);
    if (egPhones.length > 0) {
      for (const ep of egPhones) {
        if (!result.phone) {
          result.phone = ep.normalized;
        } else if (!result.secondaryPhone && ep.normalized !== result.phone) {
          result.secondaryPhone = ep.normalized;
        }
        remaining = remaining.replace(ep.raw, ' ');
      }
      remaining = remaining
        .replace(SECONDARY_PHONE_CUE_REGEX, ' ')
        .replace(/[/\-–—،,|()]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    } else if (!result.phone) {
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
    if (remaining && remaining.length >= 2) {
      leftoversAfterPhone.push(remaining);
    }
  }

  // 5. Extract inline courier notes (e.g. "لو مقفول واتساب", "قبل الوصول")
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

  // 6. Extract price from unlabeled lines (strictly masked against phones, address units, quantities)
  const leftoversAfterPrice: string[] = [];
  for (const line of leftoversAfterNotes) {
    let remaining = line;
    if (result.codAmount === undefined) {
      const priceVal = extractPriceFromText(remaining);
      if (priceVal !== undefined) {
        result.codAmount = priceVal;
        result.paymentMethod = 'cod';
        const stripped = remaining
          .replace(
            /(?:السعر|سعر|المبلغ(?:\s*المطلوب|\s*للتحصيل)?|الحساب|حساب|الاجمالي|الإجمالي|إجمالي|اجمالي|التحصيل|مطلوب|cod|price|total|amount|كاش|شامل)?\s*[:\-–—=]?\s*\d{2,6}(?:\.\d{1,2})?\s*(?:ج\.?م\.?|جنيهات|جنيه|جنبه|جنية|ج(?=$|[\s.,،؛\-–—/+)])|egp|l\.?e\.?|le\b|ر\.?س\.?|ريال|sar|د\.?إ\.?|درهم|aed|كاش)/gi,
            ''
          )
          .replace(
            /(?:السعر|سعر|المطلوب|التحصيل|الإجمالي|الاجمالي|اجمالي|مبلغ|المبلغ|حساب|الحساب|cod|total|price|amount|كاش|شامل|بـ)\s*[:\-–—=\s]\s*\d{2,6}(?:\.\d{1,2})?/gi,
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
    if (remaining && !PREPAID_HINT_REGEX.test(remaining)) {
      leftoversAfterPrice.push(remaining);
    } else if (remaining && remaining.length > 20) {
      leftoversAfterPrice.push(remaining);
    }
  }

  // 7. Classify remaining lines into name / address / content
  const addressParts: string[] = [];
  const contentParts: string[] = result.contentDescription ? [result.contentDescription] : [];
  const unknownParts: string[] = [];

  for (const line of leftoversAfterPrice) {
    if (ADDRESS_KEYWORDS_REGEX.test(line)) {
      addressParts.push(line);
      continue;
    }
    if (ORDER_KEYWORDS_REGEX.test(line)) {
      contentParts.push(line);
      continue;
    }
    if (!result.name && isLikelyShortNameLine(line)) {
      result.name = line;
      continue;
    }
    unknownParts.push(line);
  }

  if (addressParts.length > 0) {
    result.address = result.address
      ? `${result.address}، ${addressParts.join('، ')}`
      : addressParts.join('، ');
  }
  if (contentParts.length > 0) {
    result.contentDescription = Array.from(new Set(contentParts)).join('، ');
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

  // 8. Calculate total quantity across content (summing multi-item lines like "2 برجر + 1 بطاطس")
  const qtySource = [result.contentDescription, ...contentParts].filter(Boolean).join(' + ');
  if (!result.quantity) {
    const q = extractQuantityFromText(qtySource || rawText);
    if (q && q >= 1) result.quantity = q;
  }

  // 9. Append secondary phone to notes cleanly
  if (result.secondaryPhone) {
    const altNote = `هاتف بديل: ${result.secondaryPhone}`;
    result.notes = result.notes
      ? result.notes.includes(result.secondaryPhone)
        ? result.notes
        : `${result.notes} | ${altNote}`
      : altNote;
  }

  // 10. Match governorate & area STRICTLY from merchant's active package (`meta.php`)
  if (governorates.length > 0 || areas.length > 0) {
    const regionSearchSource = [result.address, rawText].filter(Boolean).join(' ');
    const matched = matchPackageRegion(regionSearchSource, governorates, areas);
    if (matched.governorateId) result.governorateId = matched.governorateId;
    if (matched.areaId) result.areaId = matched.areaId;
    result.regionMatchedFromText = matched.matchedFromText;

    // 10b. Optional neighborhood match strictly inside the matched area (never blocks submission)
    if (
      isPositiveId(result.areaId) &&
      (neighborhoods.length > 0 || Object.keys(neighborhoodsByArea).length > 0)
    ) {
      const matchedAreaName = areas.find((a) => a.id === result.areaId)?.name;
      const matchedNb = matchAreaNeighborhood(
        regionSearchSource,
        result.areaId,
        neighborhoods,
        neighborhoodsByArea,
        matchedAreaName
      );
      if (matchedNb) {
        result.neighborhoodId = matchedNb.id;
        result.neighborhoodMatchedFromText = true;
      }
    }
  }

  // 11. Summary of extracted fields
  if (result.name) result.extractedFields.push('الاسم');
  if (result.phone) result.extractedFields.push('الموبايل');
  if (result.regionMatchedFromText) result.extractedFields.push('المنطقة');
  if (result.neighborhoodMatchedFromText) result.extractedFields.push('الحي / المجاورة');
  if (result.address) result.extractedFields.push('العنوان');
  if (result.contentDescription) result.extractedFields.push('محتوى الطلب');
  if (result.quantity && result.quantity > 1) result.extractedFields.push(`العدد (${result.quantity})`);
  if (result.codAmount !== undefined) result.extractedFields.push('المبلغ');
  if (result.prepaidHint) result.extractedFields.push('إشارة دفع مسبق');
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
 * Multi-Order Bulk Smart Paste using:
 * 1) Explicit dividers (`---`, `===`, `***`, `///`, blank lines, numbered items)
 * 2) Phone-Anchor Segmentation for chunks that still contain multiple distinct Egyptian mobiles
 */
export function parseBulkWhatsAppOrders(
  rawText: string,
  governorates: GovernorateOption[] = [],
  areas: AreaOption[] = [],
  neighborhoods: NeighborhoodOption[] = [],
  neighborhoodsByArea: Record<string, NeighborhoodOption[]> = {}
): BulkParsedOrder[] {
  const normalized = normalizeDigits(rawText || '').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  let initialBlocks: string[] = [];

  // Strategy 1: Explicit divider lines (---, ===, ***, ///)
  if (/^\s*[-=*_/]{3,}\s*$/m.test(normalized)) {
    initialBlocks = normalized
      .split(/^\s*[-=*_/]{3,}\s*$/m)
      .map((b) => b.trim())
      .filter(Boolean);
  }
  // Strategy 2: Blank-line separated multi-line messages
  else if (/\n\s*\n/.test(normalized)) {
    initialBlocks = normalized
      .split(/\n\s*\n+/)
      .map((b) => b.trim())
      .filter(Boolean);
  }
  // Strategy 3: Numbered blocks ("1)", "1.", "1-", "أوردر 1", "طلب 1")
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
    initialBlocks = parts.map((b) => b.trim()).filter(Boolean);
  } else {
    initialBlocks = [normalized];
  }

  // Strategy 4: Phone-Anchor Segmentation on any block containing multiple distinct Egyptian mobiles
  const finalBlocks = initialBlocks.flatMap((blk) => segmentBlockByPhoneAnchor(blk));

  return finalBlocks
    .map((block, idx) => {
      const cleanedBlock = block
        .replace(/^\s*(?:\d+[).\-:]|(?:اوردر|أوردر|طلب)\s*\d+\s*[:\-]?)\s*/i, '')
        .trim();
      const parsed = parseWhatsAppOrderText(
        cleanedBlock,
        governorates,
        areas,
        neighborhoods,
        neighborhoodsByArea
      );
      const cleanPhone = (parsed.phone || '').replace(/\D/g, '');
      const hasValidGov = isPositiveId(parsed.governorateId);
      const govAreas = hasValidGov
        ? areas.filter((a) => !a.governorateId || a.governorateId === parsed.governorateId)
        : [];
      const hasValidArea = govAreas.length === 0 || isPositiveId(parsed.areaId);

      return {
        ...parsed,
        localId: `bulk-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        rawBlock: cleanedBlock,
        missingPhone: !/^01[0125]\d{8}$/.test(cleanPhone) && cleanPhone.length < 10,
        missingAddress: !parsed.address || parsed.address.trim().length < 3,
        missingRegion: !hasValidGov || !hasValidArea,
      };
    })
    .filter((entry) => entry.rawBlock.length > 0);
}

/**
 * Ready-to-copy multi-line WhatsApp order template for merchants to share with customers.
 */
export const WHATSAPP_ORDER_TEMPLATE = `الاسم: 
الموبايل: 
المحافظة والمنطقة: 
العنوان بالتفصيل: 
الطلب: 
العدد: 1
المبلغ: 
ملاحظات: `;
