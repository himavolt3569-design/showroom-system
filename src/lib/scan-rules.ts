// Scanning (T17): tidying what a camera or USB scanner read, and the small
// rules the scan card and the counter (T23) share. The lookup itself (which
// match wins) is in SQL: find_by_code() in …_scanning.sql.

/** How long the same code is ignored after a read, so a camera held on one item doesn't count it twice. */
export const SAME_CODE_PAUSE_MS = 1500;

const SYMBOLOGY_PREFIX = /^\][A-Za-z][0-9A-Za-z]/;
// Spaces and control characters (GS, CR, LF, tab…) that some scanners add.
const NOISE = /[\s\u0000-\u001f\u007f]/g;
const CODE = /^[0-9A-Z-]{4,40}$/;
const OUR_CODE = /^P\d{4,}(-\d+(-B\d+)?)?$/;

/**
 * What a scanner read, as a code to look up: no symbology prefix, no spaces
 * or control characters, upper case. Null if it can't be one of our codes or
 * a maker's barcode (4–40 letters, digits and dashes).
 */
export function tidyScan(raw: string): string | null {
  const code = raw.trim().replace(SYMBOLOGY_PREFIX, "").replace(NOISE, "").toUpperCase();
  return CODE.test(code) ? code : null;
}

/** One of our own codes: product P0001, size P0001-1 or batch P0001-1-B1. Anything else is a maker's barcode. */
export const isOurCode = (code: string): boolean => OUR_CODE.test(code);

/** Whether to take a read: always a new code; the same code again only after the pause (the camera restarts the pause while the code stays in view). */
export function acceptScan(last: { code: string; at: number } | null, code: string, now: number, pauseMs = SAME_CODE_PAUSE_MS): boolean {
  return !last || last.code !== code || now - last.at >= pauseMs;
}

/** A size's stock in one place: in all, and per batch that has some. */
export type PlaceStock = { place: string; onHand: number; batches: { id: string; qty: number }[] };

/**
 * One size's stock in every place, from one find_by_code() answer per place, so
 * the card never shows warehouse stock as if the counter could sell it. Also
 * the earliest expiry still on a shelf anywhere.
 */
export function stockByPlace(
  sizeId: string,
  answers: readonly { place: string; sizes: readonly { id: string; on_hand: number | null; next_expiry: string | null; batches: readonly { id: string; qty: number | null }[] }[] }[],
): { stock: PlaceStock[]; nextExpiry: string | null } {
  const found = answers.flatMap(({ place, sizes }) => {
    const size = sizes.find((s) => s.id === sizeId);
    return size ? [{ place, size }] : [];
  });
  return {
    // on_hand is null for people who may not see stock.
    stock: found.filter(({ size }) => size.on_hand !== null).map(({ place, size }) => ({
      place,
      onHand: Number(size.on_hand),
      batches: size.batches.filter((b) => Number(b.qty) > 0).map((b) => ({ id: b.id, qty: Number(b.qty) })),
    })),
    nextExpiry: found.flatMap(({ size }) => size.next_expiry ?? []).sort()[0] ?? null,
  };
}

/**
 * The expiry a scan card shows (AD "2027-06-30" or null): a scanned batch's
 * own; for a size, the earliest expiry among its batches that still have
 * stock (find_by_code's next_expiry).
 */
export function cardExpiry(found: {
  batchId: string | null;
  nextExpiry: string | null;
  batches: readonly { id: string; expiresOn: string | null }[];
}): string | null {
  if (found.batchId) return found.batches.find((b) => b.id === found.batchId)?.expiresOn ?? null;
  return found.nextExpiry;
}
