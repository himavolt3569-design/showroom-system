// Code 128 barcodes for our labels (T16). Our codes (P0001-1, P0001-1-B1) have
// letters and "-", so they use code set B, which covers printable ASCII. Drawn
// as SVG by the label page, so they print sharp at any size. Phone cameras and
// USB scanners read Code 128 (T17).

/**
 * Bar and space widths (in modules) of each symbol, by value 0–106: bar,
 * space, bar, space, bar, space. 103–105 are Start A/B/C, 106 is the stop
 * (with its final 2-module bar).
 */
export const CODE128_PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

const START_B = 104;
const STOP = 106;

/** The check symbol: start value + each value × its position, mod 103. */
export function code128Checksum(values: readonly number[]): number {
  return values.reduce((sum, v, i) => sum + v * Math.max(i, 1), 0) % 103;
}

/** Symbol values for text in code set B: start, characters, checksum, stop. */
export function code128Values(text: string): number[] {
  if (text.length === 0) throw new Error("Nothing to encode.");
  const values = [START_B];
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 32 || c > 126) throw new Error(`Code 128 can't hold "${ch}".`);
    values.push(c - 32);
  }
  values.push(code128Checksum(values), STOP);
  return values;
}

export type Bar = { x: number; w: number };

/** The black bars, in modules from the left (no quiet zone), and the total width. */
export function code128Bars(text: string): { bars: Bar[]; modules: number } {
  const bars: Bar[] = [];
  let x = 0;
  for (const value of code128Values(text)) {
    [...CODE128_PATTERNS[value]].forEach((digit, i) => {
      const w = Number(digit);
      if (i % 2 === 0) bars.push({ x, w });
      x += w;
    });
  }
  return { bars, modules: x };
}
