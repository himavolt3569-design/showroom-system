// Agents (T47): small rules the agent's screens share. No database here.

/** What stays in the bag after a bill takes `onBill` pieces: "In my bag: 20 → 10". Never below 0. */
export function bagLeft(inBag: number, onBill: number): number {
  return Math.max(inBag - onBill, 0);
}

/**
 * The agent Home's "Today" (T48): his bills made today, what they sold, and
 * every payment he took today ("Cash taken", any way of paying, any bill's).
 * Cancelled ones are left out. A bill's day is `keyOf(createdAt)` (Nepal's
 * day); a payment's `paidOn` is already a day.
 */
export function agentToday(
  bills: { totalPaisa: number; createdAt: string; cancelled: boolean }[],
  payments: { amountPaisa: number; paidOn: string; cancelled: boolean }[],
  todayKey: string,
  keyOf: (iso: string) => string,
): { bills: number; soldPaisa: number; cashPaisa: number } {
  const todays = bills.filter((b) => !b.cancelled && keyOf(b.createdAt) === todayKey);
  return {
    bills: todays.length,
    soldPaisa: todays.reduce((sum, b) => sum + b.totalPaisa, 0),
    cashPaisa: payments.filter((p) => !p.cancelled && p.paidOn === todayKey).reduce((sum, p) => sum + p.amountPaisa, 0),
  };
}
