/**
 * Stock rules (T13). No server-only imports, so they can be tested.
 *
 * Stock is a ledger (spec section 5): every in and out is one line that is
 * never changed. Stock on hand at a place = the sum of its lines, per size and
 * per batch ("no batch" is a pile of its own). It never goes below zero.
 * Counted in each size's own unit ("Sold by": bottle, carton…), whole numbers.
 */

/** A size is "low" at or below this many, unless its product says otherwise. */
export const DEFAULT_LOW_STOCK = 10;
export const MAX_MOVE_QTY = 1_000_000;

export type StockState = "out" | "low" | "ok";

export function sumMovements(moves: readonly { qty: number }[]): number {
  return moves.reduce((sum, m) => sum + m.qty, 0);
}

type Move = { variantId: string; batchId: string | null; qty: number };

/** On hand per size and batch, in the order each pile first appears. */
export function groupOnHand(moves: readonly Move[]): Move[] {
  const piles = new Map<string, Move>();
  for (const m of moves) {
    const key = `${m.variantId}:${m.batchId ?? ""}`;
    const pile = piles.get(key);
    if (pile) pile.qty += m.qty;
    else piles.set(key, { variantId: m.variantId, batchId: m.batchId, qty: m.qty });
  }
  return [...piles.values()];
}

/** May `qty` go out of a pile that has `onHand`? Whole, positive, and never below zero. */
export function mayTakeOut(onHand: number, qty: number): boolean {
  return Number.isInteger(qty) && qty > 0 && qty <= onHand;
}

export function stockState(onHand: number, lowAt: number): StockState {
  if (onHand <= 0) return "out";
  return onHand <= lowAt ? "low" : "ok";
}

const STATE_RANK: Record<StockState, number> = { out: 0, low: 1, ok: 2 };

/** Out of stock first, then the fewest left, then A–Z. */
export function stockAlertOrder<T extends { state: StockState; onHand: number; name: string }>(a: T, b: T): number {
  return STATE_RANK[a.state] - STATE_RANK[b.state] || a.onHand - b.onHand || a.name.localeCompare(b.name);
}

/**
 * Stock value in paisa: on hand × the unit price (selling price for staff, cost
 * for Prem Sir). `unpriced` counts sizes that have stock but no price.
 */
export function stockValue(rows: readonly { onHand: number; unitPaisa: number | null }[]): { paisa: number; unpriced: number } {
  let paisa = 0;
  let unpriced = 0;
  for (const r of rows) {
    if (r.onHand <= 0) continue;
    if (r.unitPaisa === null) unpriced += 1;
    else paisa += r.onHand * r.unitPaisa;
  }
  return { paisa, unpriced };
}

/** One product's stock at each place (T41): one row per place, in `places` order, 0 where nothing. */
export function placeTotals(
  places: readonly { id: string; name: string }[],
  sizesByPlace: ReadonlyMap<string, readonly { productId: string; onHand: number }[]>,
  productId: string,
): { id: string; name: string; onHand: number }[] {
  return places.map((p) => ({
    id: p.id,
    name: p.name,
    onHand: (sizesByPlace.get(p.id) ?? []).reduce((sum, s) => (s.productId === productId ? sum + s.onHand : sum), 0),
  }));
}
