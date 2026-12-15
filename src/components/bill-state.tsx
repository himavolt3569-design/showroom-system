import { CircleCheck, CircleX, Clock, HandCoins, TriangleAlert } from "lucide-react";
import { fill } from "@/lib/i18n";
import type { BillState } from "@/lib/shop-bill-rules";

// A shop bill's state (T37): Paid, Part paid, Baki, "N days late" or Cancelled.
// On a shop's page, the bills list and the Sales page (T38).

const STATE_LOOK: Record<BillState, { icon: typeof CircleCheck; look: string }> = {
  paid: { icon: CircleCheck, look: "bg-good-bg text-good" },
  part: { icon: HandCoins, look: "bg-surface-muted text-charcoal" },
  baki: { icon: Clock, look: "bg-surface-muted text-charcoal" },
  late: { icon: TriangleAlert, look: "bg-danger-bg text-danger" },
  cancelled: { icon: CircleX, look: "bg-surface-muted text-text-muted" },
};

export function StatePill({ bill, text }: {
  bill: { state: BillState; lateDays: number }; text: { states: Record<BillState, string>; daysLate: string };
}) {
  const { icon: Icon, look } = STATE_LOOK[bill.state];
  const label = bill.state === "late" ? fill(text.daysLate, { days: bill.lateDays }) : text.states[bill.state];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-caption font-medium whitespace-nowrap ${look}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {label}
    </span>
  );
}
