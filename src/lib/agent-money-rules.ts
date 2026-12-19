// Agent money (step C), the pure part: an agent's list of what happened to his
// cash, how long he has held it, and whether a hand-over matched. Paisa.

export type CashPayment = { id: string; at: string; amount: number; code: string | null; shop: string; cancelled: boolean };
export type BillEarned = { code: string; shop: string; earned: number; lastPaidAt: string | null };
export type Handover = {
  id: string; direction: "to_office" | "to_agent"; status: "waiting" | "confirmed" | "withdrawn";
  sent: number; counted: number | null; should: number | null; note: string | null;
  at: string; decidedAt: string | null; by: string | null; startedBy: string | null; startedById: string | null;
};

export type MoneyLine = {
  kind: "cash" | "commission" | "to_office" | "to_agent" | "waiting" | "withdrawn" | "cancelled";
  at: string;
  /** What it did to "with you": + adds, − takes away. Waiting, withdrawn and cancelled lines change nothing. */
  amount: number;
  /** "With you" after this line; null when the line changes nothing. */
  left: number | null;
  code: string | null;
  shop: string | null;
  handover: Handover | null;
};

/**
 * Every line, newest first, with the running number after each. The newest
 * counted line's `left` is what he holds now (cash − earned − handed over +
 * paid to him), the same sum agent_balances() makes.
 */
export function moneyLines(input: { payments: CashPayment[]; bills: BillEarned[]; handovers: Handover[] }): MoneyLine[] {
  const lines: MoneyLine[] = [];
  for (const p of input.payments) {
    lines.push({ kind: p.cancelled ? "cancelled" : "cash", at: p.at, amount: p.cancelled ? 0 : p.amount, left: null, code: p.code, shop: p.shop, handover: null });
  }
  for (const b of input.bills) {
    if (b.earned > 0) lines.push({ kind: "commission", at: b.lastPaidAt ?? "", amount: -b.earned, left: null, code: b.code, shop: b.shop, handover: null });
  }
  for (const h of input.handovers) {
    const kind = h.status === "confirmed" ? h.direction : h.status;
    const counted = h.counted ?? 0;
    const amount = h.status !== "confirmed" ? 0 : h.direction === "to_office" ? -counted : counted;
    lines.push({ kind, at: h.decidedAt ?? h.at, amount, left: null, code: null, shop: null, handover: h });
  }
  // Oldest first to add up; a line with no date (shouldn't happen) counts first.
  lines.sort((a, b) => a.at.localeCompare(b.at));
  let left = 0;
  for (const l of lines) {
    if (l.kind === "waiting" || l.kind === "withdrawn" || l.kind === "cancelled") continue;
    left += l.amount;
    l.left = left;
  }
  return lines.reverse();
}

/** Whole days he has held cash since his last confirmed hand-over (or his first cash); 0 when he holds nothing. */
export function daysHolding(b: { holds: number; lastHandoverAt: string | null; firstCashAt: string | null }, now: Date): number {
  const since = b.lastHandoverAt ?? b.firstCashAt;
  if (b.holds <= 0 || !since) return 0;
  return Math.max(Math.floor((now.getTime() - new Date(since).getTime()) / 86_400_000), 0);
}

/** A confirmed hand-over that doesn't match: counted less than sent (`short`), or sent more than he held (`over`). */
export function handoverMismatch(h: { sent: number; counted: number; should: number }): { short: number; over: boolean } | null {
  const short = Math.max(h.sent - h.counted, 0);
  const over = h.sent > h.should;
  return short > 0 || over || h.counted > h.sent ? { short, over } : null;
}
