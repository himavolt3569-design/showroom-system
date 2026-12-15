// Product and price rules (T9), shared by the product form, the server and,
// later, the counter (T23). No server-only imports, so they can be unit-tested.
// Money is whole paisa (Rs 150 = 15000), as in the database.

/** How a size is sold (product_variants.unit in supabase/migrations/*_products.sql). */
export const UNITS = ["piece", "bottle", "packet", "box", "carton", "dozen", "kg", "g", "litre", "ml", "metre"] as const;
export type Unit = (typeof UNITS)[number];

/** Units that hold several pieces, so the pack size matters (a dozen is always 12). */
export const PACK_UNITS: readonly Unit[] = ["packet", "box", "carton", "dozen"];

export const isUnit = (value: unknown): value is Unit => typeof value === "string" && (UNITS as readonly string[]).includes(value);

/** A set price: `qty` pieces together for `price` paisa. */
export type QtyPrice = { qty: number; price: number };

export const MAX_SET_QTY = 1000;
export const MAX_SETS = 10;
/** Rs 100 crore: far above anything he sells, and safe in a JavaScript number. */
export const MAX_PAISA = 100_000_000_000;

/**
 * Rupees typed by a person → paisa. "150" → 15000, "1,500.5" → 150050,
 * "Rs 99.99" → 9999. Empty → null. Anything else, or more than 2 decimals → NaN.
 */
export function rsToPaisa(text: string): number | null {
  const clean = text.replace(/^\s*(rs\.?|रु\.?)\s*/i, "").replace(/[,\s]/g, "");
  if (!clean) return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return NaN;
  const paisa = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return paisa <= MAX_PAISA ? paisa : NaN;
}

/** Paisa → what goes back into a form field: 15000 → "150", 15050 → "150.50". */
export function paisaToText(paisa: number | null): string {
  if (paisa === null) return "";
  const whole = Math.floor(paisa / 100);
  const rest = paisa % 100;
  return rest ? `${whole}.${String(rest).padStart(2, "0")}` : String(whole);
}

/**
 * The discount a saved price gives, as the form shows it: "" with no price, "0"
 * at MRP, otherwise % off MRP to 2 decimals (Rs 150 of Rs 160 → "6.25").
 */
export function discountText(mrp: number | null, price: number | null): string {
  if (!mrp || price === null || !Number.isFinite(price)) return "";
  if (price >= mrp) return "0";
  return String(Math.round(((mrp - price) * 10_000) / mrp) / 100);
}

/**
 * The selling price: MRP minus a discount typed as text (empty = 0%, so the
 * counter sells at MRP). Null without an MRP; NaN unless 0 to 99.99, 2 decimals
 * at most. Whole numbers only; half a paisa goes up.
 */
export function priceAfterDiscount(mrp: number | null, text: string): number | null {
  if (!mrp || !Number.isFinite(mrp)) return null;
  const clean = text.trim().replace(/%$/, "").trim();
  if (!clean) return mrp;
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(clean)) return NaN;
  return Math.floor((mrp * (10_000 - Math.round(Number(clean) * 100)) + 5_000) / 10_000);
}

/** Paisa → rupees, for formatRs. */
export const paisaToRs = (paisa: number) => paisa / 100;

/** Discount from MRP, in % with one decimal: MRP 160, price 150 → 6.3. */
export function discountPct(mrp: number | null, price: number | null): number | null {
  if (!mrp || price === null || price >= mrp) return null;
  return Math.round(((mrp - price) / mrp) * 1000) / 10;
}

export type BestPrice = {
  /** Total in paisa. */
  total: number;
  /** The sets used, biggest first: 5 → [{qty 3, count 1}, {qty 2, count 1}]. Single pieces have qty 1. */
  parts: { qty: number; count: number; price: number }[];
};

/**
 * The cheapest way for the customer to pay for `qty` pieces (client question
 * 11, default answer (a)): any mix of single pieces at `unitPrice` and the set
 * prices. Harpic 1 = Rs 150, 2 = Rs 280, 3 = Rs 400; 5 pieces → 3 + 2 = Rs 680.
 * Never above `mrp` × qty when an MRP is given. Whole paisa only.
 */
export function bestPrice(qty: number, unitPrice: number, sets: readonly QtyPrice[] = [], mrp?: number | null): BestPrice {
  if (!Number.isInteger(qty) || qty < 0) throw new Error(`Bad quantity: ${qty}`);
  if (!Number.isInteger(unitPrice) || unitPrice <= 0) throw new Error(`Bad unit price: ${unitPrice}`);
  if (qty === 0) return { total: 0, parts: [] };

  const options = [{ qty: 1, price: unitPrice }, ...sets.filter((s) => s.qty > 1 && s.qty <= qty && s.price > 0)];
  // cost[n] = cheapest total for n pieces; pick[n] = the set used last.
  const cost = new Array<number>(qty + 1).fill(Infinity);
  const pick = new Array<number>(qty + 1).fill(-1);
  cost[0] = 0;
  for (let n = 1; n <= qty; n++) {
    for (let i = 0; i < options.length; i++) {
      const o = options[i];
      if (o.qty > n) continue;
      const total = cost[n - o.qty] + o.price;
      // On a tie, prefer the bigger set (fewer lines on the bill).
      if (total < cost[n] || (total === cost[n] && o.qty > options[pick[n]].qty)) {
        cost[n] = total;
        pick[n] = i;
      }
    }
  }

  const counts = new Map<number, { qty: number; count: number; price: number }>();
  for (let n = qty; n > 0; n -= options[pick[n]].qty) {
    const o = options[pick[n]];
    const part = counts.get(o.qty) ?? { qty: o.qty, count: 0, price: o.price };
    part.count++;
    counts.set(o.qty, part);
  }
  const parts = [...counts.values()].sort((a, b) => b.qty - a.qty);

  const cap = mrp ? mrp * qty : Infinity;
  if (cost[qty] > cap) return { total: cap, parts: [{ qty: 1, count: qty, price: mrp! }] };
  return { total: cost[qty], parts };
}

const MEASURE = /(\d+(?:\.\d+)?)\s*(ml|millilit(?:er|re)s?|l|ltr|lit(?:er|re)s?|g|gm|grams?|kg|kilos?|kilograms?)\b/i;
const IN_BASE: Record<string, number> = { ml: 1, l: 1000, g: 1, kg: 1000 };

/** "500 ml" → [ml-kind, 500]; "1 liter" → [ml-kind, 1000]; "2kg" → [g-kind, 2000]; anything else → null. */
function measureOf(size: string): { kind: "volume" | "weight"; amount: number } | null {
  const match = MEASURE.exec(size);
  if (!match) return null;
  const unit = match[2].toLowerCase();
  const base = unit.startsWith("m") ? "ml" : unit.startsWith("k") ? "kg" : unit.startsWith("g") ? "g" : "l";
  return { kind: base === "ml" || base === "l" ? "volume" : "weight", amount: Number(match[1]) * IN_BASE[base] };
}

/**
 * Sizes smallest first: 50 ml, 100 ml, 500 ml, 1 liter; grams before
 * kilos the same way. Volumes, then weights, then anything else A–Z
 * (numbers in names compared as numbers).
 */
export function compareSizes(a: string, b: string): number {
  const ma = measureOf(a);
  const mb = measureOf(b);
  const rank = (m: ReturnType<typeof measureOf>) => (m ? (m.kind === "volume" ? 0 : 1) : 2);
  return (
    rank(ma) - rank(mb) ||
    (ma && mb ? ma.amount - mb.amount : 0) ||
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
  );
}

/** Words in a size name that say how it is sold, checked in this order. */
const UNIT_WORDS: [RegExp, Unit][] = [
  [/\d\s*(ml|millilit(er|re)s?)\b/i, "ml"],
  [/\d\s*(l|ltrs?|lit(er|re)s?)\b|\blit(er|re)s?\b/i, "litre"],
  [/\d\s*(kg|kgs|kilos?|kilograms?)\b/i, "kg"],
  [/\d\s*(g|gm|gms|grams?)\b/i, "g"],
  [/\d\s*(m|mtrs?|met(er|re)s?)\b/i, "metre"],
  [/\b(cartons?|ctns?)\b/i, "carton"],
  [/\b(dozens?|doz)\b/i, "dozen"],
  [/\b(box|boxes)\b/i, "box"],
  [/\b(packets?|packs?|pkts?|sachets?)\b/i, "packet"],
  [/\b(bottles?|btls?)\b/i, "bottle"],
  [/\b(pieces?|pcs?)\b/i, "piece"],
];

/**
 * How a size is sold, read from its name, for "Sold by": "500 ml" → ml,
 * "1 liter" → litre, "2kg" → kg, "Carton of 24" → carton (24 pieces inside).
 * Null when the name doesn't say.
 */
export function unitFromSize(size: string): { unit: Unit; packSize?: number } | null {
  const found = UNIT_WORDS.find(([words]) => words.test(size));
  if (!found) return null;
  const unit = found[1];
  if (unit === "dozen") return { unit, packSize: 12 };
  if (PACK_UNITS.includes(unit)) {
    const count = /(?:\bof|[x×])\s*(\d{1,5})\b|\b(\d{1,5})\s*(?:pcs?|pieces?)\b/i.exec(size);
    const packSize = count ? Number(count[1] ?? count[2]) : NaN;
    if (packSize >= 1 && packSize <= 10000) return { unit, packSize };
  }
  return { unit };
}
