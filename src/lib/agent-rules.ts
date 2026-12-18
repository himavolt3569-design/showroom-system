// Agents (T47): small rules the agent's screens share. No database here.

/** What stays in the bag after a bill takes `onBill` pieces: "In my bag: 20 → 10". Never below 0. */
export function bagLeft(inBag: number, onBill: number): number {
  return Math.max(inBag - onBill, 0);
}
