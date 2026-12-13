// Standard Code-39 barcode pattern generator ('1' = narrow, '2' = wide)
const CODE39_MAP: Record<string, string> = {
  '0': '111221211',
  '1': '211211112',
  '2': '112211112',
  '3': '212211111',
  '4': '111221112',
  '5': '211221111',
  '6': '112221111',
  '7': '111211212',
  '8': '211211211',
  '9': '112211211',
  A: '211112112',
  B: '112112112',
  C: '212112111',
  D: '111122112',
  E: '211122111',
  F: '112122111',
  G: '111112212',
  H: '211112211',
  I: '112112211',
  J: '111122211',
  K: '211111122',
  L: '112111122',
  M: '212111121',
  N: '111121122',
  O: '211121121',
  P: '112121121',
  Q: '111111222',
  R: '211111221',
  S: '112111221',
  T: '111121221',
  U: '221111112',
  V: '122111112',
  W: '222111111',
  X: '121121112',
  Y: '221121111',
  Z: '122121111',
  '-': '121111212',
  '.': '221111211',
  ' ': '122111211',
  $: '121212111',
  '/': '121211121',
  '+': '121112121',
  '%': '111212121',
  '*': '121121211',
};

export interface BarcodeRect {
  x: number;
  width: number;
}

export function buildCode39Bars(rawValue: string): {
  bars: BarcodeRect[];
  totalWidth: number;
} {
  const sanitized = rawValue
    .toUpperCase()
    .replace(/[^0-9A-Z\-. $/+%]/g, '')
    .trim();
  const text = `*${sanitized || '0000'}*`;

  const narrow = 2;
  const wide = 5;
  const gap = 2;

  const bars: BarcodeRect[] = [];
  let cursor = 0;

  for (let c = 0; c < text.length; c += 1) {
    const pattern = CODE39_MAP[text[c]] || CODE39_MAP['-'];
    for (let i = 0; i < pattern.length; i += 1) {
      const w = pattern[i] === '2' ? wide : narrow;
      const isBar = i % 2 === 0;
      if (isBar) {
        bars.push({ x: cursor, width: w });
      }
      cursor += w;
    }
    if (c < text.length - 1) {
      cursor += gap;
    }
  }

  return { bars, totalWidth: cursor };
}
