import { CircleAlert, CircleCheck, Clock } from "lucide-react";
import type { ExpiryState } from "@/lib/expiry";
import { fill, type Messages } from "@/lib/i18n";

// Where a batch stands (T12): Expired (red), Expiring soon (amber) or OK
// (green), always with an icon and words, never colour alone.

type Text = Messages["expiry"];

export function expiryWords(state: ExpiryState, daysLeft: number, text: Text): string {
  if (state === "expired") {
    return daysLeft === -1 ? text.expiredYesterday : fill(text.expiredDaysAgo, { days: -daysLeft });
  }
  if (daysLeft === 0) return text.today;
  return daysLeft === 1 ? text.oneDayLeft : fill(text.daysLeft, { days: daysLeft });
}

export function ExpiryBadge({ state, daysLeft, text }: { state: ExpiryState; daysLeft: number; text: Text }) {
  const [Icon, tone] =
    state === "expired" ? [CircleAlert, "bg-danger-bg text-danger"]
      : state === "soon" ? [Clock, "bg-warning-bg text-warning"]
        : [CircleCheck, "bg-good-bg text-good"];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-caption font-medium whitespace-nowrap ${tone}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {expiryWords(state, daysLeft, text)}
    </span>
  );
}
